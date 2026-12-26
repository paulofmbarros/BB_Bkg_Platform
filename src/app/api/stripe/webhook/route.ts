import { createHmac } from "node:crypto";
import { enabled } from "@/modules/connect/staging";
import { createSupportClient } from "@/lib/supabase/server";
import { sandboxEvent } from "@/modules/revenue-protection/stripe";

export async function POST(request: Request) {
  const connected = request.headers.get("x-connect-relay") === "1";
  const base = process.env.STRIPE_WEBHOOK_SECRET;
  if (connected && (!base || !enabled()))
    return new Response(null, { status: 400 });
  const secret = connected
    ? createHmac("sha256", base!).update("connect-staging-v1").digest("hex")
    : base;
  const event = await sandboxEvent(request, secret, connected);
  if (!event) return new Response(null, { status: 400 });
  const ack = () => new Response(null, { status: 204 });
  const retry = () => new Response(null, { status: 503 });
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const session = event.data.object;
      if (
        session.mode !== "payment" ||
        session.metadata?.source !== "noma_revenue_protection"
      )
        return ack();
      const success =
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded";
      if (success && session.payment_status !== "paid")
        return event.type === "checkout.session.completed" ? ack() : retry();
      const intent =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;
      if (success && (!intent || session.status !== "complete")) return retry();
      const db = createSupportClient();
      const { data: payment, error } = await db
        .from("appointment_deposit_payments")
        .select("appointment_id,amount_minor,status,tenant_id,stripe_account")
        .eq("provider", "stripe")
        .eq("provider_reference", session.id)
        .maybeSingle();
      // A delivery can race the registration of the Checkout Session.
      if (error || !payment) return retry();
      if (
        (payment.stripe_account ?? null) !== (event.account ?? null) ||
        (connected && payment.tenant_id !== session.metadata.tenant_id)
      )
        return ack();
      if (payment.status !== "pending") return ack();
      if (
        session.metadata.appointment_id !== payment.appointment_id ||
        session.currency !== "eur" ||
        session.amount_total !== payment.amount_minor
      )
        return retry();
      const result = await db.rpc("finalize_stripe_deposit", {
        p_session: session.id,
        p_payment_intent: success ? intent! : (null as unknown as string),
        p_paid: success,
      });
      return result.error ? retry() : ack();
    }
    case "charge.refunded": {
      const charge = event.data.object;
      const intent =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (!intent || charge.metadata?.source !== "noma_revenue_protection")
        return ack();
      const db = createSupportClient();
      const { data, error } = await db
        .from("appointment_deposit_payments")
        .select("id,stripe_account,tenant_id,appointment_id,amount_minor")
        .eq("provider", "stripe")
        .eq("provider_payment_intent", intent)
        .maybeSingle();
      if (error || !data) return retry();
      if (
        (data.stripe_account ?? null) !== (event.account ?? null) ||
        (connected &&
          (data.tenant_id !== charge.metadata.tenant_id ||
            data.appointment_id !== charge.metadata.appointment_id ||
            charge.currency !== "eur" ||
            charge.amount !== data.amount_minor))
      )
        return ack();
      const result = await db.rpc("finalize_stripe_refund", {
        p_payment_intent: intent,
        p_refund: charge.refunds?.data[0]?.id ?? event.id,
        p_amount: charge.amount_refunded,
      });
      return result.error ? retry() : ack();
    }
    default:
      return ack();
  }
}
