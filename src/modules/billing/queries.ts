import "server-only";
import { createSupportClient } from "@/lib/supabase/server";
import { requirePlatformAdmin } from "@/modules/platform/queries";
import { requireTenant } from "@/modules/tenancy/context";
import { notFound } from "next/navigation";
import type { Invoice, Account } from "./model";

async function invoices(id?: string) {
  const all: Invoice[] = [];
  for (;;) {
    let query = createSupportClient()
      .from("billing_invoices")
      .select()
      .order("due_at", { ascending: false })
      .order("id")
      .range(all.length, all.length + 499);
    if (id) query = query.eq("tenant_id", id);
    const { data } = await query.throwOnError();
    all.push(...data);
    if (data.length < 500) return all;
  }
}
async function allAccounts() {
  const db = createSupportClient();
  const accounts: Account[] = [];
  for (;;) {
    const { data } = await db
      .from("billing_accounts")
      .select()
      .order("tenant_id")
      .range(accounts.length, accounts.length + 499)
      .throwOnError();
    accounts.push(...data);
    if (data.length < 500) return accounts;
  }
}
export async function directory() {
  await requirePlatformAdmin();
  const db = createSupportClient();
  const [accounts, plans, bills] = await Promise.all([
    allAccounts(),
    db.from("billing_plans").select().throwOnError(),
    invoices(),
  ]);
  return { accounts, plans: plans.data, bills };
}
export async function subscription(target: { id: string } | { slug: string }) {
  let id: string;
  if ("id" in target) {
    await requirePlatformAdmin();
    id = target.id;
  } else {
    const context = await requireTenant(target.slug);
    if (context.supportMode || context.role !== "owner") notFound();
    id = context.tenant.id;
  }
  const db = createSupportClient();
  const [account, plans, bills, history] = await Promise.all([
    db
      .from("billing_accounts")
      .select()
      .eq("tenant_id", id)
      .single()
      .throwOnError(),
    db.from("billing_plans").select().order("code").throwOnError(),
    invoices(id),
    "id" in target
      ? db
          .from("billing_history")
          .select()
          .eq("tenant_id", id)
          .order("id", { ascending: false })
          .limit(30)
          .throwOnError()
      : null,
  ]);
  return {
    account: account.data,
    plans: plans.data,
    bills,
    history: history?.data,
  };
}
