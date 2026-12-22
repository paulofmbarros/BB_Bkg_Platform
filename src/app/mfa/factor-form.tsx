"use client";
import Image from "next/image";
import { useActionState } from "react";
import { verifyFactor } from "./actions";
export function FactorForm({ factorId }: { factorId?: string }) {
  const [state, action, pending] = useActionState(verifyFactor, {
    id: factorId,
  });
  return (
    <form action={action} className="edit-form">
      {state.secret && (
        <div className="mfa-setup">
          {state.qrCode && (
            <>
              <p>
                Open your authenticator app, add an account and scan this QR
                code.
              </p>
              <Image
                unoptimized
                loading="eager"
                src={state.qrCode}
                width={256}
                height={256}
                alt="Authenticator setup QR code for Barbershop OS"
              />
            </>
          )}
          <details open={!state.qrCode}>
            <summary>
              {state.qrCode
                ? "Can’t scan? Enter a setup key"
                : "Manual setup key"}
            </summary>
            <p>Choose a time-based account and enter this private key.</p>
            <code data-factor={state.id}>{state.secret}</code>
          </details>
          <p>
            Enter the six-digit code from your app below. Keep your setup
            details private.
          </p>
        </div>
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
