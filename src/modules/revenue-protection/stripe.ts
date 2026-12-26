import Stripe from "stripe";

export function validStripeSignature(
  payload: string,
  header: string,
  secret: string,
  nowSeconds = Date.now() / 1000,
) {
  const timestamps = header.split(",").filter((part) => part.startsWith("t="));
  if (
    timestamps.length !== 1 ||
    !/^t=\d+$/.test(timestamps[0]) ||
    Math.abs(nowSeconds - Number(timestamps[0].slice(2))) > 300
  )
    return false;
  try {
    return Stripe.webhooks.signature!.verifyHeader(
      payload,
      header,
      secret,
      300,
      undefined,
      nowSeconds * 1000,
    );
  } catch {
    return false;
  }
}

export async function sandboxEvent(
  request: Request,
  secret: string | undefined,
  connected = false,
) {
  const payload = await request.text();
  if (
    !secret ||
    !validStripeSignature(
      payload,
      request.headers.get("stripe-signature") ?? "",
      secret,
    )
  )
    return null;
  try {
    const event = JSON.parse(payload) as Stripe.Event;
    if (
      event.object !== "event" ||
      event.livemode !== false ||
      (connected
        ? !/^acct_[a-zA-Z0-9]+$/.test(event.account ?? "")
        : !!event.account) ||
      !event.id ||
      typeof event.type !== "string" ||
      !event.data?.object ||
      !("id" in event.data.object) ||
      !event.data.object.id
    )
      return null;
    return event;
  } catch {
    return null;
  }
}
