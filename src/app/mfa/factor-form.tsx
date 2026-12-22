"use client";
import { useActionState } from "react";
import { verifyFactor } from "./actions";
export function FactorForm({ factorId }: { factorId?: string }) {
  const [state, action, pending] = useActionState(verifyFactor, {
    id: factorId,
  });
  return (
    <form action={action}>
      {state.secret && (
        <p>
          Enter this time-based setup key in your authenticator app. Keep it
          private.
          <br />
          <code data-factor={state.id}>{state.secret}</code>
        </p>
      )}
      {state.id ? (
        <>
          <label>
            Authenticator code
            <input
              required
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </label>
          <button className="button" disabled={pending}>
            Verify code
          </button>
        </>
      ) : (
        <button className="button" name="setup" value="yes" disabled={pending}>
          Set up authenticator
        </button>
      )}
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
