import "server-only";
export const origin = "https://barbershop-os-staging.vercel.app";
export const pilot = "6528010b-08d3-4fbb-acdc-42da573e81f5";

export function enabled() {
  return (
    process.env.APP_ORIGIN?.replace(/\/$/, "") === origin &&
    process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ===
      "https://atliuoyvxnpetqhwfakm.supabase.co" &&
    /^sk_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")
  );
}
