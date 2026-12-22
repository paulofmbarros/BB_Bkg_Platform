import { checkBotId } from "botid/server";

export async function verifiedBookingRequest() {
  // Offline fixtures must never opt a hosted deployment out of verification.
  if (
    !process.env.VERCEL &&
    process.env.LOCAL_DEMO === "true" &&
    ["127.0.0.1", "localhost"].includes(
      new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname,
    )
  )
    return true;
  try {
    const verdict = await checkBotId({
      developmentOptions: { isDevelopment: false },
    });
    return (
      verdict.isHuman === true &&
      verdict.isBot === false &&
      !verdict.bypassed &&
      !verdict.isVerifiedBot
    );
  } catch {
    return false;
  }
}
