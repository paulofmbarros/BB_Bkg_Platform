import { createHash } from "node:crypto";
import { z } from "zod";
import { createSupportClient } from "@/lib/supabase/server";
import { normalizeHost } from "@/modules/tenancy/host";
import { tokenHash } from "@/modules/revenue-recovery/email";
import { offerQuote } from "@/modules/revenue-recovery/offer";

const token = z.string().regex(/^[a-f0-9]{64}$/);
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("review"), token }),
  z.object({
    action: z.literal("confirm"),
    token,
    quote: offerQuote,
    management: token,
  }),
]);
function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
export async function POST(request: Request) {
  const raw = request.headers.get("host") ?? "";
  const host = normalizeHost(raw);
  const origin = request.headers.get("origin");
  if (
    !host ||
    (origin !== "https://" + raw &&
      !(host.endsWith(".localhost") && origin === "http://" + raw))
  )
    return reply(null, 403);
  if (Number(request.headers.get("content-length")) > 4096)
    return reply(null, 413);
  const body = await request.text();
  if (body.length > 4096) return reply(null, 413);
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return reply(null, 400);
  }
  const parsed = input.safeParse(json);
  if (!parsed.success) return reply(null, 400);
  const value = parsed.data;
  const { data, error } = await createSupportClient().rpc(
    "review_booking_offer",
    {
      p_host: host,
      p_hash: tokenHash(value.token),
      ...(value.action === "confirm"
        ? {
            p_quote: value.quote,
            // Existing guest management capabilities hash the decoded random bytes.
            p_management_hash: createHash("sha256")
              .update(Buffer.from(value.management, "hex"))
              .digest("hex"),
          }
        : {}),
    },
  );
  if (error) return reply(null, 503);
  return data ? reply(data) : reply(null, 409);
}
