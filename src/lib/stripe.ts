import "server-only";
import Stripe from "stripe";

// Keep the API contract used by the existing invoice and schedule adapters.
export function sandboxStripe(key: string | undefined) {
  if (!key || !/^[sr]k_test_/.test(key))
    throw Error("Stripe sandbox key required");
  return new Stripe(key, {
    apiVersion: "2024-06-20" as Stripe.StripeConfig["apiVersion"],
    maxNetworkRetries: 2,
    timeout: 12000,
  });
}
