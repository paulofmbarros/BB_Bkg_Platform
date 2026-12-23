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
    // Previous versions left an unnamed factor when setup was interrupted.
    // Only restart pending app enrollments from this session user's factor list.
    const friendlyName = "Barbershop OS";
    for (const factor of data.all) {
      if (
        factor.factor_type !== "totp" ||
        factor.status !== "unverified" ||
        (factor.friendly_name && factor.friendly_name !== friendlyName)
      )
        continue;
      const { error: removalError } = await db.auth.mfa.unenroll({
        factorId: factor.id,
      });
      if (removalError && removalError.code !== "mfa_factor_not_found") {
        return {
          error: "Could not restart setup. Sign out and sign in again.",
        };
      }
    }
    const enrollment = await db.auth.mfa.enroll({
      friendlyName,
      factorType: "totp",
      issuer: "Barbershop OS",
    });
    if (enrollment.error) {
      if (enrollment.error.code === "mfa_factor_name_conflict")
        return {
          error:
            "Setup is already in progress. Reload this page and use only one tab.",
        };
      if (enrollment.error.status === 429)
        return {
          error: "Too many attempts. Wait a few minutes before trying again.",
        };
      return { error: "Cannot set up your authenticator. Contact support." };
    }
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
