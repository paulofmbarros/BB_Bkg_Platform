import type { Database } from "@/lib/supabase/database.types";
import { z } from "zod";
type Tables = Database["public"]["Tables"];
export type Account = Tables["billing_accounts"]["Row"];
export type Plan = Tables["billing_plans"]["Row"];
export type Invoice = Tables["billing_invoices"]["Row"];
export const features = {
  booking: "Online booking",
  retention: "Retention & rebooking",
  protection: "Deposit protection",
  recovery: "Revenue recovery",
  intelligence: "Revenue intelligence & daily actions",
};
export const exceptions = z.record(
  z.string(),
  z.object({ enabled: z.boolean(), until: z.string().nullable() }),
);
export const adjustments = z.array(
  z.object({ id: z.string(), amount: z.number(), at: z.string() }),
);
export const euro = (n: number) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(
    n / 100,
  );
export const day = (date: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Lisbon" }).format(
    new Date(date),
  );
export function eligible(
  account: Account,
  plan: Plan,
  key: string,
  now = Date.now(),
) {
  if (!account.enforce) return true;
  if (
    account.state === "canceled" ||
    (account.state === "trialing" && Date.parse(account.period_end!) <= now)
  )
    return false;
  const rule = exceptions.parse(account.overrides)[key];
  return rule && (!rule.until || Date.parse(rule.until) > now)
    ? rule.enabled
    : plan.features.includes(key);
}
export function payment(i: Invoice, now = Date.now()) {
  if (i.status === "void") return "Void";
  if (i.status === "uncollectible" || i.status === "draft") return "Review";
  if (i.balance > 0) return Date.parse(i.due_at) < now ? "Overdue" : "Pending";
  if (adjustments.parse(i.adjustments).length) return "Refunded";
  return i.paid > 0 ? "Paid" : "Credited";
}
export function ledger(
  a: Account,
  all: Invoice[],
  month: string,
  now = Date.now(),
) {
  const invoices = all.filter((i) => i.tenant_id === a.tenant_id);
  const current = invoices.filter((i) => day(i.due_at).startsWith(month));
  const expected =
    a.subscription_id &&
    a.period_start &&
    day(a.period_start).startsWith(month) &&
    ["active", "past_due"].includes(a.state);
  const stale =
    a.customer_id &&
    (a.sync_error ||
      !a.synced_at ||
      now - Date.parse(a.synced_at) > 36 * 3600000);
  const states: string[] = current.map((i) => payment(i, now));
  const status =
    [
      "Overdue",
      "Review",
      "Pending",
      "Refunded",
      "Paid",
      "Credited",
      "Void",
    ].find((s) => states.includes(s)) ?? (expected ? "Review" : "No invoice");
  return {
    status: stale ? "Review" : status,
    overdue: invoices
      .filter((i) => payment(i, now) === "Overdue")
      .reduce((n, i) => n + i.balance, 0),
    balance: invoices
      .filter((i) => i.status === "open")
      .reduce((n, i) => n + i.balance, 0),
    last: invoices
      .flatMap((i) => (i.paid_at && i.paid ? [day(i.paid_at)] : []))
      .sort()
      .at(-1),
    cash: invoices.reduce(
      (n, i) =>
        n +
        (i.paid_at && day(i.paid_at).startsWith(month) ? i.paid : 0) -
        adjustments
          .parse(i.adjustments)
          .filter((r) => day(r.at).startsWith(month))
          .reduce((sum, r) => sum + r.amount, 0),
      0,
    ),
  };
}
