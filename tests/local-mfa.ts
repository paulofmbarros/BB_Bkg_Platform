import { TOTP } from "otpauth";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function enrollTestFactor(client: SupabaseClient) {
  const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  const {
    data: { user },
  } = await client.auth.getUser();
  if (
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    user?.email !== "platform@barbershop-os.example"
  )
    throw new Error("Local platform fixture required");
  const { data, error } = await client.auth.mfa.enroll({ factorType: "totp" });
  if (error) throw error;
  const { error: failure } = await client.auth.mfa.challengeAndVerify({
    factorId: data.id,
    code: new TOTP({ secret: data.totp.secret }).generate(),
  });
  if (failure) throw failure;
  return async () => {
    const result = await client.auth.mfa.unenroll({ factorId: data.id });
    if (result.error) throw result.error;
  };
}
