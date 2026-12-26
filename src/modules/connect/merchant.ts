import "server-only";
import { createSupportClient } from "@/lib/supabase/server";
import { sandboxStripe } from "@/lib/stripe";
import { enabled } from "./staging";

// The appointment capability or authenticated membership supplies the tenant.
// Refunds remain possible when new charges have been disabled.
export async function merchant(tenant: string, original?: string) {
  if (!enabled()) throw Error("Staging only");
  const { data } = await createSupportClient()
    .from("connect_accounts")
    .select("account_id")
    .eq("tenant_id", tenant)
    .single()
    .throwOnError();
  if (
    !data?.account_id ||
    (original !== undefined && original !== data.account_id)
  )
    throw Error("Merchant mismatch");
  const stripe = sandboxStripe(process.env.STRIPE_SECRET_KEY);
  const account = await stripe.accounts.retrieve(data.account_id);
  if (
    account.id !== data.account_id ||
    account.metadata?.tenant_id !== tenant ||
    account.id === "acct_1UfFkg0VMyQe3h72" ||
    account.country !== "PT"
  )
    throw Error("Unexpected merchant");
  if (
    original === undefined &&
    (!account.charges_enabled ||
      !account.payouts_enabled ||
      account.capabilities?.card_payments !== "active")
  )
    throw Error("Merchant unavailable");
  return { stripe, stripeAccount: account.id };
}
