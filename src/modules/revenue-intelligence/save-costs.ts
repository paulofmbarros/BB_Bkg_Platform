"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireManager } from "@/modules/tenancy/context";
import { costInput } from "./break-even";

export async function saveCosts(
  slug: string,
  month: string,
  _previous: string,
  form: FormData,
) {
  const { db, tenant, supportMode } = await requireManager(slug);
  if (
    supportMode ||
    !z.iso.date().safeParse(month).success ||
    !month.endsWith("-01")
  )
    return "error";
  const input = costInput.safeParse({
    fixed_minor: form.get("fixed"),
    variable_bps: form.get("variable"),
  });
  if (!input.success) return "invalid";
  const { error } = await db
    .from("monthly_costs")
    .upsert({ tenant_id: tenant.id, month_start: month, ...input.data });
  if (error) return "error";
  revalidatePath(`/workspace/${slug}/revenue-intelligence`);
  return "saved";
}
