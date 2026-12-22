"use server";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";

type State = { id?: string; secret?: string; qrCode?: string; error?: string };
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
    const { id, totp } = enrollment.data;
    // The SDK returns raw SVG in a data URI. Encode it so SVG colors and
    // other reserved characters survive the browser's URL parser.
    const svg = totp.qr_code?.startsWith("data:image/svg+xml;utf-8,")
      ? totp.qr_code.slice(totp.qr_code.indexOf(",") + 1)
      : undefined;
    return {
      id,
      secret: totp.secret,
      qrCode: svg
        ? "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")
        : undefined,
    };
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
