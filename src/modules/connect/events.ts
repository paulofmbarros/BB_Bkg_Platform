import "server-only";
import type Stripe from "stripe";
import { createSupportClient } from "@/lib/supabase/server";
export function describe(event: Stripe.Event) {
  switch (event.type) {
    case "payment_intent.payment_failed":
      return event.data.object.metadata?.source === "noma_revenue_protection"
        ? (event.data.object.last_payment_error?.code ?? "failed")
        : null;
    case "account.updated": {
      const a = event.data.object;
      if (a.id !== event.account) return null;
      return a.charges_enabled &&
        a.payouts_enabled &&
        a.capabilities?.card_payments === "active"
        ? "enabled"
        : "restricted";
    }
    case "payout.failed":
    case "payout.paid":
      return event.data.object.failure_code ?? event.data.object.status;
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed":
    case "charge.dispute.funds_withdrawn":
    case "charge.dispute.funds_reinstated":
      return event.data.object.status;
    case "refund.failed":
    case "refund.updated":
      return event.data.object.status ?? "unknown";
    default:
      return null;
  }
}
export async function logEvent(
  event: Stripe.Event,
  tenant: string,
  detail: string,
) {
  if (!event.account || !("id" in event.data.object)) return;
  await createSupportClient()
    .from("payment_events")
    .upsert(
      {
        event_id: event.id,
        tenant_id: tenant,
        stripe_account: event.account,
        resource: event.data.object.id,
        kind: event.type,
        detail,
        occurred_at: new Date(event.created * 1000).toISOString(),
      },
      { onConflict: "event_id", ignoreDuplicates: true },
    )
    .throwOnError();
}
export async function notice(event: Stripe.Event) {
  if (!event.account) return;
  const detail = describe(event);
  if (!detail) return;
  const { data } = await createSupportClient()
    .from("connect_accounts")
    .select("tenant_id")
    .eq("account_id", event.account)
    .maybeSingle()
    .throwOnError();
  if (data) await logEvent(event, data.tenant_id, detail);
}
