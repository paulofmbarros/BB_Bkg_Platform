import { createHmac, timingSafeEqual } from "node:crypto";

const origin = "https://barbershop-os-staging.vercel.app";
const project = "https://atliuoyvxnpetqhwfakm.supabase.co";
const respond = (status: number) => new Response(null, { status });

export async function relay(
  request: Request,
  env: (name: string) => string | undefined,
  send = fetch,
) {
  if (env("SUPABASE_URL") !== project) return respond(503);
  const path = new URL(request.url).pathname;
  const billing = path === "/stripe-staging/subscription";
  const connected = path === "/stripe-staging/connect";
  if (!connected && !billing && path !== "/stripe-staging/deposit")
    return respond(404);
  if (request.method !== "POST") return respond(405);

  const signature = request.headers.get("stripe-signature");
  if (!signature || signature.length > 2048) return respond(400);
  const fields = signature.split(",");
  const timestamp = fields.find((s) => s.startsWith("t="))?.slice(2);
  if (
    !timestamp ||
    !/^\d+$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  )
    return respond(400);

  const key = env(
    connected
      ? "CONNECT_WEBHOOK_SECRET"
      : billing
        ? "BILLING_WEBHOOK_SECRET"
        : "STRIPE_WEBHOOK_SECRET",
  );
  const bypass = env("STAGING_VERCEL_BYPASS");
  if (!key?.startsWith("whsec_") || !bypass) return respond(503);
  const limit = 1024 * 1024;
  if (!request.body || Number(request.headers.get("content-length")) > limit)
    return respond(413);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return respond(413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const digest = createHmac("sha256", key)
    .update(timestamp + ".")
    .update(bytes)
    .digest("hex");
  const encoder = new TextEncoder();
  if (
    !fields.some(
      (s) =>
        /^v1=[a-f0-9]{64}$/.test(s) &&
        timingSafeEqual(encoder.encode(s.slice(3)), encoder.encode(digest)),
    )
  )
    return respond(400);

  try {
    const event = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    if (
      event.livemode !== false ||
      (connected
        ? !/^acct_[a-zA-Z0-9]+$/.test(event.account ?? "")
        : !!event.account) ||
      event.object !== "event" ||
      typeof event.type !== "string" ||
      !event.data?.object
    )
      return respond(400);
    const object = event.data.object;
    if (event.type.startsWith("checkout.session.")) {
      if (object.mode !== (billing ? "subscription" : "payment"))
        return respond(204);
      if (
        !billing &&
        (object.metadata?.source !== "noma_revenue_protection" ||
          ([
            "checkout.session.completed",
            "checkout.session.async_payment_succeeded",
          ].includes(event.type) &&
            object.payment_status !== "paid"))
      )
        return respond(204);
    }
  } catch {
    return respond(400);
  }

  try {
    // Authenticate the protected hop with a domain-separated key. Stripe's
    // connected endpoint secret stays in the staging Edge environment.
    let forwarded = signature;
    if (connected) {
      const base = env("STRIPE_WEBHOOK_SECRET");
      if (!base?.startsWith("whsec_")) return respond(503);
      const relayKey = createHmac("sha256", base)
        .update("connect-staging-v1")
        .digest("hex");
      const mac = createHmac("sha256", relayKey)
        .update(timestamp + ".")
        .update(bytes)
        .digest("hex");
      forwarded = "t=" + timestamp + ",v1=" + mac;
    }
    const result = await send(
      origin + (billing ? "/api/stripe/subscription" : "/api/stripe/webhook"),
      {
        method: "POST",
        body: bytes,
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
        headers: {
          "content-type": "application/json",
          "stripe-signature": forwarded,
          ...(connected ? { "x-connect-relay": "1" } : {}),
          "x-vercel-protection-bypass": bypass,
        },
      },
    );
    await result.body?.cancel();
    return respond(result.ok ? 204 : 502);
  } catch {
    return respond(502);
  }
}

if (typeof Deno !== "undefined") {
  Deno.serve((request: Request) =>
    relay(request, (name) => Deno.env.get(name)),
  );
}
