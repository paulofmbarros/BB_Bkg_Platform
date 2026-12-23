import type Stripe from "stripe";

export async function subscriptionCheckout(
  client: Stripe,
  customer: string,
  price: string,
  back: string,
) {
  const expire = (id: string) =>
    client.checkout.sessions.expire(id, {}, { idempotencyKey: "expire-" + id });
  let reusable: { id: string; url: string } | undefined;
  let previous: string | undefined;
  // Stripe lists newest first. An expired session advances the retry key.
  for await (const session of client.checkout.sessions.list({
    customer,
    limit: 100,
    expand: ["data.line_items"],
  })) {
    if (
      session.mode !== "subscription" ||
      session.customer !== customer ||
      session.livemode ||
      session.success_url !== back ||
      session.cancel_url !== back
    )
      continue;
    previous ??= session.id;
    if (session.status !== "open") continue;
    const lines = session.line_items;
    if (
      !reusable &&
      session.url &&
      lines &&
      !lines.has_more &&
      lines.data.length === 1 &&
      lines.data[0].price?.id === price &&
      lines.data[0].quantity === 1
    ) {
      reusable = { id: session.id, url: session.url };
    } else {
      await expire(session.id);
    }
  }
  // Check after retiring stale offers in case Checkout completed during the scan.
  for await (const subscription of client.subscriptions.list({
    customer,
    status: "all",
    limit: 100,
  })) {
    if (!["canceled", "incomplete_expired"].includes(subscription.status)) {
      if (reusable) await expire(reusable.id);
      return back;
    }
  }
  if (reusable) return reusable.url;
  const session = await client.checkout.sessions.create(
    {
      mode: "subscription",
      customer,
      line_items: [{ price, quantity: 1 }],
      success_url: back,
      cancel_url: back,
    },
    {
      idempotencyKey: `checkout-${customer}-${price}-${previous ?? "initial"}`,
    },
  );
  if (!session.url || session.status !== "open" || session.livemode)
    throw Error("Checkout unavailable");
  return session.url;
}
