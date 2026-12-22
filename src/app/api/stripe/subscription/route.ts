import { validStripeSignature } from "@/modules/revenue-protection/stripe";
import { createSupportClient } from "@/lib/supabase/server";
import { sync } from "@/modules/billing/provider";
import { z } from "zod";
export async function POST(request: Request) {
  const body = await request.text(),
    secret = process.env.BILLING_WEBHOOK_SECRET;
  if (
    !secret ||
    !validStripeSignature(
      body,
      request.headers.get("stripe-signature") ?? "",
      secret,
    )
  )
    return new Response(null, { status: 400 });
  const event = z
    .object({
      id: z.string(),
      type: z.string(),
      data: z.object({ object: z.object({ customer: z.string().nullish() }) }),
    })
    .safeParse(JSON.parse(body));
  if (!event.success) return new Response(null, { status: 400 });
  const {
    id,
    type,
    data: { object },
  } = event.data;
  if (
    !object.customer ||
    !/^(customer\.subscription\.|invoice\.|checkout\.session\.|charge\.refunded)/.test(
      type,
    )
  )
    return new Response(null, { status: 204 });
  const db = createSupportClient();
  const { data: a } = await db
    .from("billing_accounts")
    .select("tenant_id")
    .eq("customer_id", object.customer)
    .maybeSingle()
    .throwOnError();
  if (a) {
    await db
      .from("billing_events")
      .upsert({ id, tenant_id: a.tenant_id }, { ignoreDuplicates: true })
      .throwOnError();
    const { data: row } = await db
      .from("billing_events")
      .select("processed_at")
      .eq("id", id)
      .single()
      .throwOnError();
    if (!row.processed_at) await sync(a.tenant_id);
  }
  return Response.json({ received: true });
}
