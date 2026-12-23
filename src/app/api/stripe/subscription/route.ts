import { sandboxEvent } from "@/modules/revenue-protection/stripe";
import { createSupportClient } from "@/lib/supabase/server";
import { AccountBusy, sync } from "@/modules/billing/provider";
import { setTimeout as delay } from "node:timers/promises";

export async function POST(request: Request) {
  const event = await sandboxEvent(request, process.env.BILLING_WEBHOOK_SECRET);
  if (!event) return new Response(null, { status: 400 });
  const {
    id,
    type,
    data: { object },
  } = event;
  if (
    !/^(customer\.subscription\.|invoice\.|checkout\.session\.|charge\.refunded$)/.test(
      type,
    ) ||
    !("customer" in object) ||
    typeof object.customer !== "string" ||
    ("mode" in object && object.mode !== "subscription")
  )
    return new Response(null, { status: 204 });
  const db = createSupportClient();
  const { data: a } = await db
    .from("billing_accounts")
    .select("tenant_id")
    .eq("customer_id", object.customer)
    .maybeSingle()
    .throwOnError();
  if (!a) return new Response(null, { status: 204 });
  await db
    .from("billing_events")
    .upsert({ id, tenant_id: a.tenant_id }, { ignoreDuplicates: true })
    .throwOnError();
  // Another delivery may finish this event while we wait for its account lease.
  for (const wait of [0, 150, 350, 750, 1500]) {
    if (wait) await delay(wait);
    const { data: row } = await db
      .from("billing_events")
      .select("processed_at")
      .eq("id", id)
      .eq("tenant_id", a.tenant_id)
      .single()
      .throwOnError();
    if (row.processed_at) return new Response(null, { status: 204 });
    try {
      await sync(a.tenant_id, id);
      return new Response(null, { status: 204 });
    } catch (error) {
      if (!(error instanceof AccountBusy)) break;
    }
  }
  // Never acknowledge an unfinished event. Stripe can retry after the lease expires.
  return new Response(null, { status: 503, headers: { "Retry-After": "5" } });
}
