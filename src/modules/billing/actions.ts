"use server";
import { allowed } from "@/modules/connect/controls";
import { requirePlatformAdmin } from "@/modules/platform/queries";
import { requireTenant } from "@/modules/tenancy/context";
import { createSupportClient } from "@/lib/supabase/server";
import { redirect, notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { subscriptionCheckout } from "./checkout";
import { features, type Account } from "./model";
import {
  claimAccount,
  checkPrice,
  configured,
  schedule,
  billingClient,
  sync,
} from "./provider";

export async function saveBilling(
  id: string,
  revision: number,
  _previous: string,
  form: FormData,
) {
  const { user } = await requirePlatformAdmin();
  const db = createSupportClient();
  try {
    const { data: a } = await db
      .from("billing_accounts")
      .select()
      .eq("tenant_id", id)
      .eq("revision", revision)
      .single()
      .throwOnError();
    if (form.get("operation") === "sync") {
      await sync(id);
    } else {
      const reason = z
        .string()
        .trim()
        .min(3)
        .max(300)
        .parse(form.get("reason"));
      const change: Partial<Account> = {
        actor: user.id,
        reason,
        enforce: form.has("enforce"),
      };
      const overrides: Record<
        string,
        { enabled: boolean; until: string | null }
      > = {};
      for (const key of Object.keys(features)) {
        const value = z.enum(["inherit", "on", "off"]).parse(form.get(key));
        if (value === "inherit") continue;
        const date = form.get(key + "-until");
        const until = date ? z.iso.date().parse(date) + "T00:00:00Z" : null;
        if (until && Date.parse(until) <= Date.now())
          return "Choose a future expiry date.";
        overrides[key] = { enabled: value === "on", until };
      }
      change.overrides = overrides;
      const mode = z
        .enum([
          "keep",
          "complimentary",
          "trialing",
          "enroll",
          "change",
          "cancel",
        ])
        .parse(form.get("mode"));
      const { data: p } = await db
        .from("billing_plans")
        .select()
        .eq("code", String(form.get("plan")))
        .single()
        .throwOnError();
      if (mode !== "keep" && mode !== "cancel" && p.code === "legacy")
        return "Choose a package.";
      if (
        ["enroll", "change", "cancel"].includes(mode) &&
        !(await allowed(id, "billing"))
      )
        return "Stripe billing is paused.";
      let lease: string | undefined;
      if (mode === "change" || mode === "cancel") {
        if (a.plan === p.code && mode === "change")
          return "Choose a different package.";
        if (a.state === "canceled") return "Subscription already ended.";
        const { until } = await claimAccount(id, revision);
        try {
          await schedule(a, mode === "cancel" ? null : p);
        } catch (error) {
          await db
            .from("billing_accounts")
            .update({
              locked_until: null,
              sync_error: true,
              actor: user.id,
              reason: "Provider change needs review",
            })
            .eq("tenant_id", id)
            .eq("locked_until", until);
          throw error;
        }
        lease = until;
        change.pending = mode === "cancel" ? null : p.code;
        change.cancel_at_end = mode === "cancel";
        change.locked_until = null;
      } else if (mode !== "keep") {
        if (a.subscription_id || a.customer_id)
          return "Reconcile the existing customer before changing enrollment.";
        if (mode === "enroll") {
          await checkPrice(p);
          const { data: shop } = await db
            .from("tenants")
            .select("is_demo,active")
            .eq("id", id)
            .single()
            .throwOnError();
          if (shop.is_demo || !shop.active)
            return "Only active, non-demo shops can enroll.";
          change.pending = p.code;
        } else {
          change.pending = null;
          change.plan = p.code;
          change.state = mode;
          change.period_start = new Date().toISOString();
          change.period_end =
            mode === "trialing"
              ? z.iso.date().parse(form.get("end")) + "T00:00:00Z"
              : null;
          if (change.period_end && Date.parse(change.period_end) <= Date.now())
            return "Choose a future trial end.";
        }
      }
      let query = db
        .from("billing_accounts")
        .update(change)
        .eq("tenant_id", id)
        .eq("revision", revision);
      query = lease
        ? query.eq("locked_until", lease)
        : query.is("locked_until", null);
      await query.select().single().throwOnError();
    }
  } catch {
    return "Could not save. Refresh the account and check the dates and provider status.";
  }
  revalidatePath("/admin", "layout");
  return "Subscription updated.";
}

export async function openBilling(slug: string) {
  const context = await requireTenant(slug);
  if (context.supportMode || context.role !== "owner" || context.tenant.is_demo)
    notFound();
  const id = context.tenant.id;
  if (!(await allowed(id, "billing"))) notFound();
  const db = createSupportClient();
  const { data: a } = await db
    .from("billing_accounts")
    .select()
    .eq("tenant_id", id)
    .single()
    .throwOnError();
  const back = new URL(
    "/workspace/" + encodeURIComponent(slug) + "/settings",
    process.env.APP_ORIGIN,
  ).href;
  if (a.subscription_id && a.customer_id) {
    const portal = await billingClient().billingPortal.sessions.create({
      customer: a.customer_id,
      return_url: back,
    });
    redirect(portal.url);
  }
  if (!a.pending || !configured()) notFound();
  const { data: p } = await db
    .from("billing_plans")
    .select()
    .eq("code", a.pending)
    .single()
    .throwOnError();
  await checkPrice(p);
  const { until } = await claimAccount(id, a.revision);
  const client = billingClient();
  try {
    let customer = a.customer_id;
    if (!customer) {
      customer = (
        await client.customers.create(
          { metadata: { tenant: id }, email: context.user.email! },
          { idempotencyKey: "customer-" + id },
        )
      ).id;
      await db
        .from("billing_accounts")
        .update({
          customer_id: customer,
          actor: context.user.id,
          reason: "Owner started checkout",
        })
        .eq("tenant_id", id)
        .eq("revision", a.revision)
        .eq("locked_until", until)
        .is("customer_id", null)
        .select()
        .single()
        .throwOnError();
    }
    const url = await subscriptionCheckout(client, customer, p.price_id!, back);
    redirect(url);
  } finally {
    await db
      .from("billing_accounts")
      .update({ locked_until: null })
      .eq("tenant_id", id)
      .eq("locked_until", until)
      .throwOnError();
  }
}

export async function dismissBillingNotice(slug: string, invoice: string) {
  const context = await requireTenant(slug);
  if (context.role !== "owner" || context.supportMode) notFound();
  await createSupportClient()
    .from("billing_notices")
    .update({ acknowledged_at: new Date().toISOString() })
    .eq("tenant_id", context.tenant.id)
    .eq("invoice_id", invoice)
    .is("acknowledged_at", null)
    .throwOnError();
  revalidatePath("/workspace/" + slug, "layout");
}
