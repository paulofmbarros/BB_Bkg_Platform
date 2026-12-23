import "server-only";
import { sandboxStripe } from "@/lib/stripe";
import { createSupportClient } from "@/lib/supabase/server";
import type { Account, Plan, Invoice } from "./model";

export function configured() {
  return Boolean(
    process.env.BILLING_STRIPE_KEY &&
    process.env.BILLING_WEBHOOK_SECRET &&
    process.env.CRON_SECRET &&
    process.env.APP_ORIGIN &&
    process.env.BILLING_ENROLLMENT === "enabled",
  );
}
export function billingClient() {
  return sandboxStripe(process.env.BILLING_STRIPE_KEY);
}
// The SDK's current resource types omit fields used by the pinned billing API.
async function stripe<T>(
  path: string,
  fields?: Record<string, string>,
  key?: string,
): Promise<T> {
  return billingClient().rawRequest(
    fields ? "POST" : "GET",
    "/v1/" + path,
    fields,
    key ? { idempotencyKey: key } : {},
  );
}
type Sub = {
  id: string;
  status: string;
  current_period_start: number;
  current_period_end: number;
  cancel_at_period_end: boolean;
  schedule: string | null;
  items: { data: { quantity: number; price: { id: string } }[] };
};
type Bill = {
  id: string;
  currency: string;
  subscription: string;
  charge: string | null;
  status: string;
  amount_paid: number;
  amount_due: number;
  amount_remaining: number;
  created: number;
  due_date: number | null;
  period_start: number;
  period_end: number;
  hosted_invoice_url: string | null;
  attempt_count: number;
  next_payment_attempt: number | null;
  status_transitions: { paid_at: number | null };
  lines: { data: { type: string; period: { start: number; end: number } }[] };
};
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
async function list<T extends { id: string }>(path: string) {
  const rows: T[] = [];
  for (;;) {
    const page: { data: T[]; has_more: boolean } = await stripe(
      path +
        "&limit=100" +
        (rows.length ? "&starting_after=" + rows.at(-1)!.id : ""),
    );
    rows.push(...page.data);
    if (!page.has_more) return rows;
    if (!page.data.length) throw Error("Incomplete provider response");
  }
}
// Claim by compare-and-set. Only the holder may apply results or release the lease.
export class AccountBusy extends Error {}
export async function claimAccount(id: string, revision?: number) {
  const db = createSupportClient();
  await db
    .from("billing_accounts")
    .update({ locked_until: null })
    .eq("tenant_id", id)
    .lt("locked_until", new Date().toISOString())
    .throwOnError();
  const until = new Date(Date.now() + 120000).toISOString();
  let query = db
    .from("billing_accounts")
    .update({ locked_until: until })
    .eq("tenant_id", id)
    .is("locked_until", null);
  if (revision !== undefined) query = query.eq("revision", revision);
  const { data: account } = await query.select().maybeSingle().throwOnError();
  if (!account) throw new AccountBusy("Account busy or changed");
  return { account, until };
}
export async function sync(id: string, eventId?: string) {
  const db = createSupportClient();
  const { account: a, until } = await claimAccount(id);
  try {
    if (!a.customer_id) throw Error("Missing billing customer");
    // Use database event IDs rather than comparing app and database clocks.
    // Deliveries arriving during the Stripe reads must trigger a later sync.
    const { data: pending } = await db
      .from("billing_events")
      .select("id")
      .eq("tenant_id", id)
      .is("processed_at", null)
      .order("received_at")
      .limit(100)
      .throwOnError();
    if (eventId && !pending.some((row) => row.id === eventId))
      pending.push({ id: eventId });
    const [subs, bills, catalog] = await Promise.all([
      list<Sub>("subscriptions?status=all&customer=" + a.customer_id),
      list<Bill>("invoices?customer=" + a.customer_id),
      db.from("billing_plans").select("*").throwOnError(),
    ]);
    const current = subs.filter(
      (s) =>
        !["canceled", "incomplete_expired", "incomplete"].includes(s.status),
    );
    if (current.length > 1) throw Error("Multiple subscriptions");
    const sub = current[0] ?? subs.find((s) => s.id === a.subscription_id);
    const updates: Partial<Account> = {};
    if (sub) {
      const plan = catalog.data.find(
        (p) => p.price_id === sub.items.data[0]?.price.id,
      );
      if (
        !plan ||
        sub.items.data.length !== 1 ||
        sub.items.data[0].quantity !== 1 ||
        (!a.subscription_id && a.pending !== plan.code) ||
        (a.subscription_id && sub.id !== a.subscription_id)
      )
        throw Error("Unmapped price");
      const canceled = sub.status === "canceled";
      const settled = bills.some(
        (i) =>
          i.subscription === sub.id && i.status === "paid" && i.amount_paid > 0,
      );
      if (settled || a.subscription_id === sub.id) {
        Object.assign(updates, {
          plan: plan.code,
          subscription_id: sub.id,
          state: canceled
            ? "canceled"
            : sub.status === "active"
              ? "active"
              : "past_due",
          period_start: iso(sub.current_period_start),
          period_end: iso(sub.current_period_end),
          cancel_at_end: sub.cancel_at_period_end,
          pending: canceled || plan.code === a.pending ? null : a.pending,
        });
      }
    } else if (a.subscription_id) throw Error("Subscription missing");
    const rows: Invoice[] = [];
    for (const bill of bills) {
      if (!bill.subscription || !subs.some((s) => s.id === bill.subscription))
        continue;
      if (bill.currency !== "eur") throw Error("Unexpected invoice currency");
      const period = bill.lines.data.find(
        (l) => l.type === "subscription",
      )?.period;
      const refunds = bill.charge
        ? await list<{
            id: string;
            created: number;
            amount: number;
            status: string;
          }>("refunds?charge=" + bill.charge)
        : [];
      rows.push({
        id: bill.id,
        tenant_id: id,
        status: bill.status,
        currency: bill.currency,
        paid: bill.amount_paid,
        due: bill.amount_due,
        balance: bill.amount_remaining,
        due_at: iso(bill.due_date ?? bill.created),
        paid_at: bill.status_transitions.paid_at
          ? iso(bill.status_transitions.paid_at)
          : null,
        period_start: iso(period?.start ?? bill.period_start),
        period_end: iso(period?.end ?? bill.period_end),
        failed_at:
          bill.attempt_count && bill.amount_remaining
            ? iso(bill.due_date ?? bill.created)
            : null,
        retry_at: bill.next_payment_attempt
          ? iso(bill.next_payment_attempt)
          : null,
        url: bill.hosted_invoice_url,
        adjustments: refunds
          .filter((r) => r.status === "succeeded")
          .map((r) => ({ id: r.id, amount: r.amount, at: iso(r.created) })),
      });
    }
    if (Date.now() >= Date.parse(until)) throw Error("Lease expired");
    if (rows.length)
      await db.from("billing_invoices").upsert(rows).throwOnError();
    await db
      .from("billing_accounts")
      .update({
        ...updates,
        synced_at: new Date().toISOString(),
        sync_error: false,
        locked_until: null,
        actor: null,
        reason: "Stripe reconciliation",
      })
      .eq("tenant_id", id)
      .eq("revision", a.revision)
      .eq("locked_until", until)
      .select()
      .single()
      .throwOnError();
    if (pending.length)
      await db
        .from("billing_events")
        .update({ processed_at: new Date().toISOString() })
        .eq("tenant_id", id)
        .is("processed_at", null)
        .in(
          "id",
          pending.map((row) => row.id),
        )
        .throwOnError();
  } catch (e) {
    await db
      .from("billing_accounts")
      .update({
        locked_until: null,
        sync_error: true,
        actor: null,
        reason: "Reconciliation failed",
      })
      .eq("tenant_id", id)
      .eq("locked_until", until);
    throw e;
  }
}
export async function checkPrice(p: Plan) {
  if (!configured() || !p.price_id) throw Error("Enrollment unavailable");
  const price = await billingClient().prices.retrieve(p.price_id);
  if (
    !price.active ||
    price.livemode ||
    price.billing_scheme !== "per_unit" ||
    price.recurring?.usage_type !== "licensed" ||
    price.currency !== "eur" ||
    price.unit_amount !== p.monthly_minor ||
    price.recurring.interval !== "month" ||
    price.recurring.interval_count !== 1
  )
    throw Error("Price mismatch");
}
export async function schedule(a: Account, target: Plan | null) {
  if (!configured() || !a.subscription_id || a.pending || a.cancel_at_end)
    throw Error("Unavailable");
  const key = a.tenant_id + "-" + a.revision;
  const path = "subscriptions/" + a.subscription_id;
  if (!target) {
    await stripe(path, { cancel_at_period_end: "true" }, key + "-cancel");
    return;
  }
  await checkPrice(target);
  const sub = await stripe<Sub>(path);
  const schedule =
    sub.schedule ??
    (
      await stripe<{ id: string }>(
        "subscription_schedules",
        { from_subscription: sub.id },
        key + "-create",
      )
    ).id;
  await stripe(
    "subscription_schedules/" + schedule,
    {
      end_behavior: "release",
      proration_behavior: "none",
      "phases[0][start_date]": String(sub.current_period_start),
      "phases[0][end_date]": String(sub.current_period_end),
      "phases[0][items][0][price]": sub.items.data[0].price.id,
      "phases[1][items][0][price]": target.price_id!,
      "phases[1][iterations]": "1",
      "phases[1][proration_behavior]": "none",
    },
    key + "-" + target.code,
  );
}
