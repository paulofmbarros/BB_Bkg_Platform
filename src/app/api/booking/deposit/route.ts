import { allowed } from "@/modules/connect/controls";
import { merchant } from "@/modules/connect/merchant";
import { type NextRequest } from "next/server";
import { z } from "zod";
import { createPublicClient, createSupportClient } from "@/lib/supabase/server";
import { normalizeHost } from "@/modules/tenancy/host";

const input = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) });
const detailsSchema = z.object({
  appointment_id: z.uuid(),
  tenant_id: z.uuid(),
  price_minor: z.number().int().nonnegative(),
  customer_email: z.email(),
  business_name: z.string(),
  is_demo: z.boolean(),
  service_name: z.string(),
  starts_at: z.string(),
  appointment_status: z.string(),
  deposit_required_minor: z.number().int().nonnegative(),
  deposit_paid_minor: z.number().int().nonnegative(),
  pending_session: z.string().nullable(),
});

const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });

export async function POST(request: NextRequest) {
  const hostHeader = request.headers.get("host") ?? "";
  let origin: URL;
  try {
    origin = new URL(request.headers.get("origin") ?? "");
  } catch {
    return reply({ error: "Invalid request origin." }, 403);
  }
  if (
    origin.host !== hostHeader ||
    !["http:", "https:"].includes(origin.protocol)
  )
    return reply({ error: "Invalid request origin." }, 403);
  if (Number(request.headers.get("content-length")) > 1024)
    return reply({ error: "Request too large." }, 413);

  const parsed = input.safeParse(await request.json().catch(() => null));
  const host = normalizeHost(hostHeader);
  if (!parsed.success || !host)
    return reply({ error: "Check your booking details." }, 400);

  const db = createPublicClient();
  const response = await db.rpc("booking_deposit_details", {
    p_host: host,
    p_token: parsed.data.token,
  });
  const details = detailsSchema.safeParse(response.data);
  if (response.error || !details.success)
    return reply({ error: "Booking not found." }, 404);
  if (details.data.is_demo)
    return reply(
      { error: "Payments are disabled for this fictional shop." },
      409,
    );
  if (
    details.data.appointment_status !== "confirmed" ||
    new Date(details.data.starts_at) <= new Date()
  )
    return reply({ error: "This appointment cannot accept a deposit." }, 409);
  const remaining =
    details.data.deposit_required_minor - details.data.deposit_paid_minor;
  if (remaining <= 0)
    return reply({ error: "The deposit is already paid." }, 409);

  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret)
    return reply({ error: "Online deposit payments are not configured." }, 503);

  try {
    const full =
      details.data.deposit_required_minor === details.data.price_minor;
    if (
      !(await allowed(
        details.data.tenant_id,
        full ? "prepayments" : "deposits",
      ))
    )
      return reply({ error: "Online payment is paused for this shop." }, 503);
    const { stripe, stripeAccount } = await merchant(details.data.tenant_id);
    const support = createSupportClient();
    const appointment = details.data.appointment_id;
    const source = "noma_revenue_protection";
    const pending = details.data.pending_session;
    const conflict = () =>
      reply(
        {
          error:
            "Payment is being confirmed. Check your booking before retrying.",
        },
        409,
      );
    if (pending) {
      const session = await stripe.checkout.sessions.retrieve(
        pending,
        {},
        { stripeAccount },
      );
      if (
        session.livemode ||
        session.mode !== "payment" ||
        session.metadata?.source !== source ||
        session.metadata.appointment_id !== appointment ||
        session.metadata.tenant_id !== details.data.tenant_id
      )
        return conflict();
      if (
        session.status === "open" &&
        session.url &&
        session.amount_total === remaining &&
        session.currency === "eur"
      )
        return reply({ url: session.url });
      // Completed sessions may be awaiting a delayed payment or webhook.
      if (session.status !== "expired") return conflict();
      const { error } = await support.rpc("finalize_stripe_deposit", {
        p_session: pending,
        p_payment_intent: null as unknown as string,
        p_paid: false,
      });
      if (error) return conflict();
    }
    // Advance the attempt only after the previous session is durably closed.
    const { data: previous } = await support
      .from("appointment_deposit_payments")
      .select("id,status")
      .eq("appointment_id", appointment)
      .eq("provider", "stripe")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .throwOnError();
    if (previous?.status === "pending" || previous?.status === "paid")
      return conflict();
    const returnUrl = `${origin.origin}/manage#${parsed.data.token}`;
    const metadata = {
      appointment_id: appointment,
      source,
      tenant_id: details.data.tenant_id,
      kind: full ? "full" : "deposit",
    };
    const checkout = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        ...{ payment_method_types: ["card"] }, // Pinned 2024 Checkout API.

        success_url: returnUrl,
        cancel_url: returnUrl,
        customer_email: details.data.customer_email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "eur",
              unit_amount: remaining,
              product_data: {
                name: `${full ? "Full payment" : "Deposit"} · ${details.data.service_name}`,
              },
            },
          },
        ],
        metadata,
        payment_intent_data: { metadata },
      },
      {
        stripeAccount,
        idempotencyKey: `deposit-${appointment}-${previous?.id ?? "initial"}`,
      },
    );
    if (checkout.livemode || checkout.status !== "open" || !checkout.url)
      return conflict();
    const registration = await support.rpc("register_stripe_deposit_checkout", {
      p_account: stripeAccount,
      p_amount: remaining,
      p_host: host,
      p_token: parsed.data.token,
      p_session: checkout.id,
    });
    if (registration.error) return conflict();
    return reply({ url: checkout.url });
  } catch {
    return reply(
      { error: "Unable to confirm the payment session. Please retry." },
      503,
    );
  }
}
