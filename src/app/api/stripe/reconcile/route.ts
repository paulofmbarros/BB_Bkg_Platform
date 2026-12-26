import { reviewPayments } from "@/modules/connect/reconcile";
import { enabled } from "@/modules/connect/staging";
export const maxDuration = 120;
export async function GET(request: Request) {
  if (!enabled()) return new Response(null, { status: 404 });
  if (
    !process.env.CRON_SECRET ||
    request.headers.get("authorization") !== "Bearer " + process.env.CRON_SECRET
  )
    return new Response(null, { status: 401 });
  const report = await reviewPayments();
  return Response.json(report, {
    status: report.failed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
