import "server-only";
import Stripe from "stripe";
import { requireTenant } from "@/modules/tenancy/context";
import { createSupportClient } from "@/lib/supabase/server";

const origin = "https://barbershop-os-staging.vercel.app";
export const pilot = "6528010b-08d3-4fbb-acdc-42da573e81f5";

export function enabled() {
  return (
    process.env.APP_ORIGIN?.replace(/\/$/, "") === origin &&
    process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ===
      "https://atliuoyvxnpetqhwfakm.supabase.co" &&
    /^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")
  );
}

export async function owner(slug: string) {
  const { tenant, role, supportMode } = await requireTenant(slug);
  if (
    !enabled() ||
    role !== "owner" ||
    supportMode ||
    !tenant.active ||
    tenant.is_demo ||
    tenant.currency.toLowerCase() !== "eur"
  )
    throw Error("Connect unavailable");
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
    timeout: 12000,
    maxNetworkRetries: 2,
  });
  const platform = await stripe.accounts.retrieve(null);
  if (platform.id !== "acct_1UfFkg0VMyQe3h72") throw Error("Wrong sandbox");
  const table = createSupportClient().from("connect_accounts");
  const id = tenant.id;
  const { data: row } = await table
    .select("*")
    .eq("tenant_id", id)
    .maybeSingle()
    .throwOnError();
  return {
    stripe,
    table,
    id,
    row,
    url: origin + "/workspace/" + encodeURIComponent(tenant.slug) + "/settings",
  };
}
type Context = Awaited<ReturnType<typeof owner>>;

export async function onboard({ stripe, table, id, row, url }: Context) {
  let account = row?.account_id;
  if (!account) {
    const created = await stripe.v2.core.accounts.create(
      {
        identity: { country: "pt" },
        dashboard: "full",
        defaults: {
          currency: "eur",
          responsibilities: {
            fees_collector: "stripe",
            losses_collector: "stripe",
          },
        },
        configuration: {
          merchant: { capabilities: { card_payments: { requested: true } } },
        },
        metadata: { tenant_id: id },
      },
      { idempotencyKey: "connect-pt-" + id },
    );
    if (created.livemode) throw Error("Wrong mode");
    const result = await table.insert({
      tenant_id: id,
      account_id: created.id,
    });
    if (result.error && result.error.code !== "23505") throw result.error;
    const { data } = await table
      .select("account_id")
      .eq("tenant_id", id)
      .single()
      .throwOnError();
    account = data.account_id;
  }
  const link = await stripe.v2.core.accountLinks.create({
    account,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        refresh_url: url + "?connect=retry",
        return_url: url,
      },
    },
  });
  return link.url;
}

export async function status({ row, stripe }: Context) {
  if (!row) return null;
  const a = await stripe.accounts.retrieve(row.account_id);
  if (
    a.id !== row.account_id ||
    a.country !== "PT" ||
    a.controller?.stripe_dashboard?.type !== "full" ||
    a.controller.fees?.payer !== "account" ||
    a.controller.losses?.payments !== "stripe"
  )
    throw Error("Account mismatch");
  const scope = { stripeAccount: a.id };
  const payment = row.pilot_payment
    ? await stripe.paymentIntents.retrieve(row.pilot_payment, {}, scope)
    : null;
  const payout = row.pilot_payout
    ? await stripe.payouts.retrieve(row.pilot_payout, {}, scope)
    : null;
  return {
    charges: a.charges_enabled && a.capabilities?.card_payments === "active",
    payouts: a.payouts_enabled,
    payment: payment?.status,
    payout: payout?.status,
  };
}

// Fixed, single-use sandbox exercise. No arbitrary amount, recipient or card.
export async function exercise(ctx: Context, step: "charge" | "payout") {
  const { stripe, id, row, table } = ctx;
  if (id !== pilot || !row || row.pilot_payout) throw Error("Unavailable");
  const state = await status(ctx);
  if (!state?.charges || !state.payouts) throw Error("Incomplete onboarding");
  const scope = { stripeAccount: row.account_id };
  if (!row.pilot_payment && step === "charge") {
    const pi = await stripe.paymentIntents.create(
      {
        currency: "eur",
        amount: 1000,
        allowed_payment_method_types: ["card"],
        payment_method: "pm_card_bypassPendingInternational",
        confirm: true,
        metadata: { tenant_id: id },
      },
      { ...scope, idempotencyKey: "direct-" + id },
    );
    if (
      pi.livemode ||
      pi.status !== "succeeded" ||
      pi.amount_received !== 1000 ||
      pi.application_fee_amount ||
      pi.transfer_data
    )
      throw Error("Charge failed");
    await table
      .update({ pilot_payment: pi.id })
      .eq("tenant_id", id)
      .is("pilot_payment", null)
      .select()
      .single()
      .throwOnError();
  } else if (step === "payout" && state.payment === "succeeded") {
    const balance = await stripe.balance.retrieve({}, scope);
    if (!balance.available.some((b) => b.currency === "eur" && b.amount >= 500))
      throw Error("Balance pending");
    const payout = await stripe.payouts.create(
      { currency: "eur", amount: 500, metadata: { tenant_id: id } },
      { ...scope, idempotencyKey: "payout-" + id },
    );
    if (payout.livemode) throw Error("Wrong mode");
    await table
      .update({ pilot_payout: payout.id })
      .eq("tenant_id", id)
      .is("pilot_payout", null)
      .select()
      .single()
      .throwOnError();
  }
}
