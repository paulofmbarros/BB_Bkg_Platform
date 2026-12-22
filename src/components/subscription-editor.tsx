"use client";
import { useActionState, useState } from "react";
import {
  features,
  exceptions,
  euro,
  eligible,
  type Account,
  type Plan,
} from "@/modules/billing/model";
import { saveBilling } from "@/modules/billing/actions";
export function SubscriptionEditor({
  account: a,
  plans,
  ready,
  booking,
  foundation,
  active,
  now,
}: {
  account: Account;
  plans: Plan[];
  ready: boolean;
  booking: boolean;
  foundation: boolean;
  active: boolean;
  now: number;
}) {
  const [message, action, busy] = useActionState(
    saveBilling.bind(null, a.tenant_id, a.revision),
    "",
  );
  const [code, setCode] = useState(a.plan);
  const [mode, setMode] = useState("keep");
  const [rules, setRules] = useState(() =>
    Object.fromEntries(
      Object.entries(exceptions.parse(a.overrides)).filter(
        ([, r]) => !r.until || Date.parse(r.until) > now,
      ),
    ),
  );
  const [enforce, setEnforce] = useState(a.enforce);
  const current = plans.find((p) => p.code === a.plan)!;
  const next =
    mode === "keep" || mode === "cancel"
      ? current
      : plans.find((p) => p.code === code)!;
  const preview = {
    ...a,
    enforce,
    overrides: rules,
    state:
      mode === "cancel"
        ? "canceled"
        : mode !== "keep"
          ? "complimentary"
          : a.state,
  };
  return (
    <form action={action} className="billing-form">
      <div className="billing-fields">
        <label>
          Action
          <select
            name="mode"
            value={mode}
            onChange={(e) => {
              const value = e.target.value;
              setMode(value);
              if (value === "keep" || value === "cancel") setCode(a.plan);
              else if (code === "legacy")
                setCode(
                  plans.find(
                    (p) =>
                      p.code !== "legacy" &&
                      (!["change", "enroll"].includes(value) || p.price_id),
                  )?.code ?? a.plan,
                );
            }}
          >
            <option value="keep">Edit access only</option>
            {!a.customer_id && (
              <>
                <option value="complimentary">Complimentary access</option>
                <option value="trialing">Start a trial</option>
                {ready && <option value="enroll">Offer paid checkout</option>}
              </>
            )}
            {ready &&
              a.subscription_id &&
              !a.pending &&
              !a.cancel_at_end &&
              a.state !== "canceled" && (
                <>
                  <option value="change">Change at renewal</option>
                  <option value="cancel">Cancel at renewal</option>
                </>
              )}
          </select>
        </label>
        <label>
          Package
          {["keep", "cancel"].includes(mode) && (
            <input type="hidden" name="plan" value={a.plan} />
          )}
          <select
            disabled={["keep", "cancel"].includes(mode)}
            name="plan"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          >
            {plans.map((p) => (
              <option
                key={p.code}
                value={p.code}
                disabled={
                  !["keep", "cancel"].includes(mode) &&
                  ((!p.price_id && ["change", "enroll"].includes(mode)) ||
                    p.code === "legacy")
                }
              >
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {mode === "trialing" && (
          <label>
            Trial ends (UTC)
            <input type="date" name="end" required />
          </label>
        )}
      </div>
      <label>
        <input
          type="checkbox"
          name="enforce"
          checked={enforce}
          onChange={(e) => setEnforce(e.target.checked)}
        />{" "}
        Enforce subscription rules
      </label>
      <p>
        {enforce
          ? "Exceptions apply immediately. Expiries are midnight UTC."
          : "Observation only. Shops keep their existing operational access."}
      </p>
      <strong>
        Preview · {next.label} ·{" "}
        {mode === "cancel"
          ? "Ends at renewal"
          : mode === "complimentary" ||
              mode === "trialing" ||
              (mode === "keep" && !a.subscription_id)
            ? "No charge"
            : next.monthly_minor
              ? euro(next.monthly_minor) + " / month"
              : "Unpriced"}
      </strong>
      {Object.entries(features).map(([key, label]) => {
        const rule = rules[key];
        const operational = !active
          ? "Suspended"
          : key === "booking" && !booking
            ? "Booking off"
            : key !== "booking" && !foundation
              ? "Foundation off"
              : null;
        const result =
          operational ??
          (eligible(preview, next, key, now) ? "Enabled" : "Disabled");
        return (
          <div key={key} className="billing-fields">
            <label>
              {label}
              <small>
                {next.features.includes(key) ? "Included" : "Excluded"} ·{" "}
                {result}{" "}
                {!enforce &&
                  " · would be " +
                    (eligible({ ...preview, enforce: true }, next, key, now)
                      ? "enabled"
                      : "disabled")}
              </small>
              <select
                name={key}
                value={!rule ? "inherit" : rule.enabled ? "on" : "off"}
                onChange={(e) => {
                  const updated = { ...rules };
                  if (e.target.value === "inherit") delete updated[key];
                  else
                    updated[key] = {
                      enabled: e.target.value === "on",
                      until: rule?.until ?? null,
                    };
                  setRules(updated);
                }}
              >
                <option value="inherit">Inherit</option>
                <option value="on">Enable</option>
                <option value="off">Disable</option>
              </select>
            </label>
            {rule && (
              <label>
                Expires (optional)
                <input
                  type="date"
                  name={key + "-until"}
                  value={rule.until?.slice(0, 10) ?? ""}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      [key]: {
                        ...rule,
                        until: e.target.value
                          ? e.target.value + "T00:00:00Z"
                          : null,
                      },
                    })
                  }
                />
              </label>
            )}
          </div>
        );
      })}
      <p>
        Changes affect new operations. Existing appointments, outstanding
        deposits and refunds remain on record.
      </p>
      <label>
        Reason for change
        <input required name="reason" minLength={3} maxLength={300} />
      </label>
      <div className="billing-fields">
        <button className="button primary" disabled={busy}>
          Save subscription
        </button>
        {a.customer_id && (
          <button
            className="button secondary"
            disabled={busy}
            name="operation"
            value="sync"
            formNoValidate
          >
            Reconcile now
          </button>
        )}
      </div>
      <p role="status">{message}</p>
    </form>
  );
}
