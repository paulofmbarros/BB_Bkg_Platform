import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import { signOut } from "@/modules/identity/actions";
import { FactorForm } from "./factor-form";

export default async function MFA() {
  const db = await createSessionClient();
  if (!(await db.rpc("platform_mfa_required")).data) redirect("/");
  const { data, error } = await db.auth.mfa.listFactors();
  if (error) throw new Error("Cannot load authentication methods.");
  return (
    <main className="standalone mfa-page">
      <h1>Administrator verification</h1>
      <FactorForm factorId={data.totp[0]?.id} />
      <form action={signOut}>
        <button className="button secondary">Sign out</button>
      </form>
    </main>
  );
}
