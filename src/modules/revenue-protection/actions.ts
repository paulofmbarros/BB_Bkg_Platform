"use server";
import { merchant } from "@/modules/connect/merchant";
import { createSupportClient } from "@/lib/supabase/server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/modules/businesses/actions";
import { requireMemberManager } from "@/modules/tenancy/context";
import { depositRuleSchema } from "./model";

const uuid = z.uuid();

function result(
  error: { code?: string; message: string } | null,
  message: string,
) {
  if (!error) return { ok: true, message };
  return {
    ok: false,
    message:
      error.code === "P0001" ? error.message : "The change could not be saved.",
  };
}

function refresh(slug: string) {
  revalidatePath(`/workspace/${slug}/revenue-protection`);
  revalidatePath(`/workspace/${slug}`);
  revalidatePath(`/workspace/${slug}/calendar`);
}

export async function saveProtectionPolicy(
  slug: string,
  _previous: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  void _previous;
  const { db, tenant } = await requireMemberManager(slug);
  const parsed = z
    .object({
      enabled: z.boolean(),
      deposit_rule: depositRuleSchema,
      deposit_percent: z.coerce.number().int().min(10).max(100),
      cancellation_window_hours: z.coerce.number().int().min(0).max(168),
      reminder_lead_hours: z.coerce.number().int().min(1).max(168),
    })
    .safeParse({
      ...Object.fromEntries(form),
      enabled: form.get("enabled") === "on",
    });
  if (!parsed.success)
    return { ok: false, message: "Check the protection policy." };
  const value = parsed.data;
  const { error } = await db.rpc("save_revenue_protection_policy", {
    p_tenant: tenant.id,
    p_enabled: value.enabled,
    p_deposit_rule: value.deposit_rule,
    p_deposit_percent: value.deposit_percent,
    p_cancellation_window_hours: value.cancellation_window_hours,
    p_reminder_lead_hours: value.reminder_lead_hours,
  });
  refresh(slug);
  return result(error, "Revenue protection policy saved.");
}

export async function recordManualDeposit(
  slug: string,
  appointment: string,
  _previous: ActionResult,
  _form?: FormData,
): Promise<ActionResult> {
  void _previous;
  void _form;
  const { db, tenant } = await requireMemberManager(slug);
  const parsed = uuid.safeParse(appointment);
  if (!parsed.success) return { ok: false, message: "Invalid appointment." };
  const { error } = await db.rpc("record_manual_deposit", {
    p_tenant: tenant.id,
    p_appointment: parsed.data,
  });
  refresh(slug);
  return result(error, "Deposit recorded.");
}

export async function recordReminder(
  slug: string,
  appointment: string,
  _previous: ActionResult,
  form: FormData,
): Promise<ActionResult> {
  const { db, tenant } = await requireMemberManager(slug);
  const parsed = uuid.safeParse(appointment);
  if (!parsed.success) return { ok: false, message: "Invalid appointment." };
  const { error } = await db.rpc("record_appointment_reminder", {
    p_tenant: tenant.id,
    p_appointment: parsed.data,
    p_confirmed: form.get("confirmed") === "on",
  });
  refresh(slug);
  return result(error, "Reminder recorded.");
}

export async function refundDeposit(
  slug: string,
  paymentId: string,
  _previous: ActionResult,
  _form?: FormData,
): Promise<ActionResult> {
  void _previous;
  void _form;
  const { db, tenant } = await requireMemberManager(slug);
  const parsed = uuid.safeParse(paymentId);
  if (!parsed.success) return { ok: false, message: "Invalid payment." };
  const payment = await db
    .from("appointment_deposit_payments")
    .select(
      "id,provider,provider_payment_intent,status,stripe_account,amount_minor,refunded_minor",
    )
    .eq("tenant_id", tenant.id)
    .eq("id", parsed.data)
    .single();
  if (payment.error || payment.data.status !== "paid")
    return { ok: false, message: "This deposit cannot be refunded." };

  if (payment.data.provider === "stripe") {
    const secret = process.env.STRIPE_SECRET_KEY;
    if (
      !secret ||
      !payment.data.stripe_account ||
      !payment.data.provider_payment_intent
    )
      return { ok: false, message: "Stripe refunds are not configured." };
    try {
      const { stripe, stripeAccount } = await merchant(
        tenant.id,
        payment.data.stripe_account,
      );
      const intent = payment.data.provider_payment_intent;
      const remaining = payment.data.amount_minor - payment.data.refunded_minor;
      const refund = await stripe.refunds.create(
        { payment_intent: intent, amount: remaining },
        {
          stripeAccount,
          idempotencyKey: `noma-refund-${payment.data.id}-${remaining}`,
        },
      );
      if (
        refund.currency !== "eur" ||
        refund.amount !== remaining ||
        refund.payment_intent !== intent ||
        refund.status !== "succeeded"
      )
        return {
          ok: false,
          message: "Refund not yet confirmed. Check Stripe before retrying.",
        };
      const { error } = await createSupportClient().rpc(
        "finalize_stripe_refund",
        {
          p_payment_intent: intent,
          p_refund: refund.id,
          p_amount: payment.data.amount_minor,
        },
      );
      refresh(slug);
      return result(error, "Payment refunded.");
    } catch {
      return { ok: false, message: "Stripe could not confirm this refund." };
    }
  }
  const { error } = await db.rpc("record_deposit_refund", {
    p_tenant: tenant.id,
    p_payment: payment.data.id,
  });
  refresh(slug);
  return result(error, "Deposit refunded.");
}
