"use server";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";

type State = { id?: string; secret?: string; error?: string };
export async function verifyFactor(
  previous: State,
  form: FormData,
): Promise<State> {
  const db = await createSessionClient();
  if (!(await db.rpc("platform_mfa_required")).data) redirect("/");
  const { data, error } = await db.auth.mfa.listFactors();
  if (error)
    return { error: "Cannot load authentication methods. Reload and retry." };
  const verified = data.totp[0];
  if (!verified && form.get("setup") === "yes") {
    const enrollment = await db.auth.mfa.enroll({
      factorType: "totp",
      issuer: "Barbershop OS",
    });
    if (enrollment.error)
      return { error: "Cannot set up your authenticator. Contact support." };
    return { id: enrollment.data.id, secret: enrollment.data.totp.secret };
  }
  const factorId =
    verified?.id ??
    data.all.find((f) => f.factor_type === "totp" && f.id === previous.id)?.id;
  const code = String(form.get("code") ?? "").trim();
  if (
    !factorId ||
    !/^\d{6}$/.test(code) ||
    (await db.auth.mfa.challengeAndVerify({ factorId, code })).error
  )
    return {
      ...previous,
      error: "Verification failed. Try the next six-digit code.",
    };
  redirect("/admin");
}
