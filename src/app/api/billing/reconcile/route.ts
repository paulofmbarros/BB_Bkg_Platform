import { createSupportClient } from "@/lib/supabase/server";
import { sync } from "@/modules/billing/provider";
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401 });
  const db = createSupportClient();
  const { data } = await db
    .from("billing_accounts")
    .select("tenant_id")
    .not("customer_id", "is", null)
    .order("synced_at", { nullsFirst: true })
    .throwOnError();
  let failed = 0;
  for (const a of data) {
    try {
      await sync(a.tenant_id);
    } catch {
      failed++;
    }
  }
  return Response.json(
    { accounts: data.length, failed },
    { status: failed ? 503 : 200 },
  );
}
