import "server-only";
import type Stripe from "stripe";
import { createSupportClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { merchant } from "./merchant";
import { enabled } from "./staging";
type Payment =
  Database["public"]["Tables"]["appointment_deposit_payments"]["Row"];
type Identity = Pick<Payment, "tenant_id" | "appointment_id" | "amount_minor">;
export function matches(
  payment: Identity,
  metadata: Stripe.Metadata | null,
  amount: number | null,
  currency: string | null,
) {
  return (
    metadata?.source === "noma_revenue_protection" &&
    metadata.tenant_id === payment.tenant_id &&
    metadata.appointment_id === payment.appointment_id &&
    currency === "eur" &&
    amount === payment.amount_minor
  );
}
export async function inspectIntent(
  stripe: Stripe,
  stripeAccount: string,
  id: string,
  p: Identity,
) {
  const scope = { stripeAccount };
  const intent = await stripe.paymentIntents.retrieve(
    id,
    { expand: ["latest_charge"] },
    scope,
  );
  const charge = intent.latest_charge;
  if (
    intent.livemode ||
    intent.status !== "succeeded" ||
    !matches(p, intent.metadata, intent.amount_received, intent.currency) ||
    !charge ||
    typeof charge === "string" ||
    !charge.paid ||
    !charge.captured ||
    charge.amount_captured !== p.amount_minor ||
    charge.payment_intent !== id
  )
    throw Error("Payment mismatch");
  let refunded = 0,
    reference = "",
    pending = false;
  for await (const refund of stripe.refunds.list(
    { payment_intent: id, limit: 100 },
    scope,
  )) {
    if (refund.currency !== "eur" || refund.payment_intent !== id)
      throw Error("Refund mismatch");
    if (refund.status === "succeeded") {
      refunded += refund.amount;
      reference ||= refund.id;
    } else if (refund.status !== "failed" && refund.status !== "canceled")
      pending = true;
  }
  if (refunded > p.amount_minor || refunded !== charge.amount_refunded)
    pending = true;
  return { refunded, reference, pending, disputed: charge.disputed };
}

async function reconcile(p: Payment, expire: boolean) {
  const db = createSupportClient();
  if (!p.stripe_account) throw Error("Missing merchant");
  const { stripe, stripeAccount } = await merchant(
    p.tenant_id,
    p.stripe_account,
  );
  const scope = { stripeAccount };
  let session = await stripe.checkout.sessions.retrieve(
    p.provider_reference,
    {},
    scope,
  );
  if (
    session.livemode ||
    session.mode !== "payment" ||
    !matches(p, session.metadata, session.amount_total, session.currency)
  )
    throw Error("Session mismatch");
  if (session.status === "open" && p.status === "pending") {
    const { data: visit } = await db
      .from("appointments")
      .select("status,starts_at")
      .eq("tenant_id", p.tenant_id)
      .eq("id", p.appointment_id)
      .single()
      .throwOnError();
    if (
      !expire &&
      visit.status === "confirmed" &&
      Date.parse(visit.starts_at) > Date.now()
    )
      return;
    session = await stripe.checkout.sessions.expire(
      session.id,
      {},
      { ...scope, idempotencyKey: "expire-" + p.id },
    );
  }
  if (session.status === "expired" && p.status === "pending") {
    await db
      .rpc("finalize_stripe_deposit", {
        p_session: session.id,
        p_payment_intent: null as unknown as string,
        p_paid: false,
      })
      .throwOnError();
    return;
  }
  const intent = session.payment_intent;
  if (
    session.status !== "complete" ||
    session.payment_status !== "paid" ||
    typeof intent !== "string" ||
    (p.provider_payment_intent && intent !== p.provider_payment_intent)
  )
    throw Error("Needs review");
  const state = await inspectIntent(stripe, stripeAccount, intent, p);
  if (p.status === "pending")
    await db
      .rpc("finalize_stripe_deposit", {
        p_session: session.id,
        p_payment_intent: intent,
        p_paid: true,
      })
      .throwOnError();
  if (state.refunded > p.refunded_minor)
    await db
      .rpc("finalize_stripe_refund", {
        p_payment_intent: intent,
        p_amount: state.refunded,
        p_refund: state.reference,
      })
      .throwOnError();
  if (state.refunded < p.refunded_minor || state.pending || state.disputed)
    throw Error("Needs review");
}

export async function reviewPayments(filter?: {
  tenant: string;
  payment: string;
  expire: boolean;
}) {
  if (!enabled()) throw Error("Staging only");
  const db = createSupportClient();
  let query = db
    .from("appointment_deposit_payments")
    .select("*")
    .eq("provider", "stripe")
    .not("stripe_account", "is", null)
    .in("status", ["paid", "pending"]);
  if (filter)
    query = query.eq("tenant_id", filter.tenant).eq("id", filter.payment);
  const { data } = await query
    .order("reviewed_at", { nullsFirst: true })
    .order("id")
    .limit(15)
    .throwOnError();
  let failed = 0;
  for (let i = 0; i < data.length; i += 3) {
    await Promise.all(
      data.slice(i, i + 3).map(async (p) => {
        let error = false;
        try {
          await reconcile(p, filter?.expire === true);
        } catch {
          error = true;
          failed++;
          console.warn("Stripe payment review required", p.id);
        }
        await db
          .from("appointment_deposit_payments")
          .update({
            reviewed_at: new Date().toISOString(),
            review_error: error,
          })
          .eq("tenant_id", p.tenant_id)
          .eq("id", p.id)
          .throwOnError();
      }),
    );
  }
  return { checked: data.length, failed };
}
