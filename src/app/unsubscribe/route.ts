import { createSupportClient } from "@/lib/supabase/server";
import { tokenHash } from "@/modules/revenue-recovery/email";

function page(request: Request, confirm: boolean) {
  const pt = new URL(request.url).searchParams.get("lang") === "pt";
  const title = confirm
    ? pt
      ? "Cancelar emails de marketing desta empresa?"
      : "Unsubscribe from this business’s marketing emails?"
    : pt
      ? "Pedido processado."
      : "Request processed.";
  const form = confirm
    ? `<form method="post"><button>${pt ? "Cancelar subscrição" : "Unsubscribe"}</button></form>`
    : "";
  return new Response(
    `<!doctype html><html lang="${pt ? "pt" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><main><h1>${title}</h1>${form}</main></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
      },
    },
  );
}

export function GET(request: Request) {
  return page(request, true);
}
export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  if (!token || !/^[0-9a-f]{64}$/.test(token))
    return new Response(null, { status: 400 });
  const { error } = await createSupportClient().rpc(
    "unsubscribe_recovery_email",
    { p_hash: tokenHash(token) },
  );
  if (error) return new Response("Please try again.", { status: 503 });
  return page(request, false);
}
