import "server-only";
import { createSupportClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { enabled } from "./staging";
type Control = Database["public"]["Tables"]["payment_controls"]["Row"];
type Feature =
  "billing" | "onboarding" | "deposits" | "prepayments" | "refunds";
export function permitted(
  feature: Feature,
  global: Control | null,
  shop: Control | null,
) {
  return (
    !!global &&
    !!shop &&
    global.paused === false &&
    shop.paused === false &&
    global[feature] === true &&
    shop[feature] === true
  );
}
export async function allowed(tenant: string, feature: Feature) {
  if (
    !enabled() ||
    process.env.STRIPE_EMERGENCY_STOP === "1" ||
    tenant === "global"
  )
    return false;
  const db = createSupportClient();
  const read = async (scope: string) =>
    (
      await db
        .from("payment_controls")
        .select("*")
        .eq("scope", scope)
        .maybeSingle()
        .throwOnError()
    ).data;
  const [global, shop] = await Promise.all([read("global"), read(tenant)]);
  return permitted(feature, global, shop);
}
