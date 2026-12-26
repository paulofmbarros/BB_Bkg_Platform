import { allowed } from "@/modules/connect/controls";
import Link from "next/link";
import { createSupportClient } from "@/lib/supabase/server";
import { requireTenant } from "@/modules/tenancy/context";
import { dismissBillingNotice, openBilling } from "@/modules/billing/actions";
import {
  euro,
  day,
  payment,
  adjustments,
  type Account,
  type Plan,
  exceptions,
  features,
} from "@/modules/billing/model";
import type { PlatformClient } from "@/modules/platform/model";
import { subscription } from "@/modules/billing/queries";

import { configured } from "@/modules/billing/provider";
import { SubscriptionEditor } from "./subscription-editor";

export async function SubscriptionPanel({
  target,
  pt = false,
}: {
  target: { client: PlatformClient } | { slug: string };
  pt?: boolean;
}) {
  const {
    account: a,
    plans,
    bills,
    history,
  } = await subscription(
    "client" in target ? { id: target.client.id } : target,
  );
  const active = await allowed(a.tenant_id, "billing");
  const plan = plans.find((p) => p.code === a.plan)!;
  const pending = plans.find((p) => p.code === a.pending);
  const now = new Date().getTime();
  const expired =
    a.state === "trialing" && a.period_end && Date.parse(a.period_end) <= now;
  const words: Record<string, string> = {
    active: "Ativa",
    trialing: "Teste",
    legacy: "Anterior",
    complimentary: "Oferta",
    canceled: "Cancelada",
    past_due: "Em atraso",
    Paid: "Paga",
    Overdue: "Em atraso",
    Pending: "Pendente",
    Refunded: "Reembolso",
    Review: "Verificar",
    Void: "Anulada",
    Credited: "Crédito",
  };
  const translate = (s: string) => (pt ? (words[s] ?? s) : s);
  return (
    <section className="panel billing-panel" id="subscription">
      <h2>{pt ? "Subscrição" : "Subscription"}</h2>
      <p>
        <strong>{plan.label}</strong> ·{" "}
        {expired
          ? pt
            ? "Teste terminado"
            : "Trial ended"
          : translate(a.state)}{" "}
        {a.subscription_id && plan.monthly_minor
          ? " · " + euro(plan.monthly_minor) + (pt ? " / mês" : " / month")
          : ""}
      </p>
      {a.period_end && (
        <p>
          {a.cancel_at_end
            ? pt
              ? "Termina"
              : "Cancels"
            : pt
              ? "Fim do período"
              : "Period ends"}{" "}
          {day(a.period_end)}
        </p>
      )}
      {pending && (
        <p>
          {pt ? "Próximo plano" : "Pending plan"} · {pending.label} ·{" "}
          {euro(pending.monthly_minor!)} {pt ? "/ mês" : "/ month"}
        </p>
      )}
      {active &&
        "slug" in target &&
        (a.subscription_id || (pending && configured())) && (
          <form action={openBilling.bind(null, target.slug)}>
            <button className="button primary">
              {a.subscription_id
                ? pt
                  ? "Gerir pagamentos"
                  : "Manage payments"
                : pt
                  ? "Iniciar subscrição"
                  : "Start subscription"}
            </button>
          </form>
        )}
      {a.sync_error && (
        <p role="alert">
          {pt ? "Pagamento por verificar" : "Payment needs review"}
        </p>
      )}
      {bills.some((i) => i.balance > 0 && i.status === "open") && (
        <p role="alert">
          {pt
            ? "Existe um pagamento pendente. Consulte as faturas."
            : "Outstanding balance. Review the invoices below."}
        </p>
      )}
      <details>
        <summary>
          {pt ? "Faturas" : "Invoices"} ({bills.length})
        </summary>
        {bills.map((i) => (
          <article key={i.id}>
            <strong>
              {day(i.period_start)} – {day(i.period_end)} ·{" "}
              {translate(payment(i, now))}
            </strong>
            <p>
              {pt ? "Vencimento" : "Due"} {day(i.due_at)} · {euro(i.due)} ·{" "}
              {pt ? "Pago" : "Paid"} {euro(i.paid)}{" "}
              {i.paid_at && day(i.paid_at)} · {pt ? "Saldo" : "Balance"}{" "}
              {euro(i.balance)}
            </p>
            {i.failed_at && (
              <p>
                {pt ? "Falha na cobrança" : "Collection failed"}{" "}
                {i.retry_at &&
                  " · " +
                    (pt ? "Nova tentativa " : "Retry ") +
                    day(i.retry_at)}{" "}
                {Date.parse(i.failed_at) < now - 604800000 &&
                  (pt ? " · Verificar" : " · Review after seven days")}
              </p>
            )}
            {adjustments.parse(i.adjustments).map((r) => (
              <p key={r.id}>
                {translate("Refunded")} {euro(r.amount)} · {day(r.at)}
              </p>
            ))}
            {i.url?.startsWith("https://invoice.stripe.com/") && (
              <a className="text-link" href={i.url}>
                {pt ? "Abrir fatura" : "Open invoice"}
              </a>
            )}
          </article>
        ))}
      </details>
      {"client" in target && (
        <>
          {a.customer_id && (
            <p>
              Last sync ·{" "}
              {a.synced_at
                ? new Date(a.synced_at).toLocaleString("en-GB", {
                    timeZone: "Europe/Lisbon",
                  }) + " Lisbon"
                : "Never"}
            </p>
          )}
          <details>
            <summary>Manage plan and features</summary>
            <SubscriptionEditor
              key={a.revision}
              account={a}
              plans={plans}
              ready={active && configured() && !target.client.is_demo}
              active={target.client.active}
              booking={target.client.booking}
              foundation={target.client.foundation}
              now={now}
            />
          </details>
          <details>
            <summary>Change history</summary>
            {history?.map((h) => (
              <article key={h.id}>
                <strong>
                  {day(h.changed_at)} · {h.reason}
                </strong>
                <p>{h.actor ?? "System"}</p>
                <p>
                  {h.before_change &&
                    describeChange(
                      h.before_change as unknown as Account,
                      plans,
                    ) + " → "}
                  {describeChange(h.after_change as unknown as Account, plans)}
                </p>
              </article>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

export async function BillingNotice({
  slug,
  pt,
}: {
  slug: string;
  pt: boolean;
}) {
  const context = await requireTenant(slug);
  if (context.supportMode || context.role !== "owner") return null;
  const { data } = await createSupportClient()
    .from("billing_notices")
    .select("invoice_id")
    .eq("tenant_id", context.tenant.id)
    .is("resolved_at", null)
    .is("acknowledged_at", null)
    .order("first_failed_at")
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return (
    <aside className="panel billing-fields" role="status">
      <strong>
        {pt
          ? "Falha no pagamento da subscrição"
          : "Subscription payment failed"}
      </strong>
      <Link
        className="text-link"
        href={"/workspace/" + slug + "/settings#subscription"}
      >
        {pt ? "Consultar faturas" : "Review invoices"}
      </Link>
      <form action={dismissBillingNotice.bind(null, slug, data.invoice_id)}>
        <button className="button secondary">
          {pt ? "Dispensar" : "Dismiss"}
        </button>
      </form>
    </aside>
  );
}

function describeChange(a: Account, plans: Plan[]) {
  const label = (code: string) =>
    plans.find((p) => p.code === code)?.label ?? code;
  const rules = exceptions.parse(a.overrides);
  return [
    label(a.plan),
    a.state,
    a.enforce ? "Enforced" : "Observation",
    a.cancel_at_end
      ? "Cancel at renewal"
      : a.pending
        ? "Pending " + label(a.pending)
        : "",
    ...Object.entries(features).flatMap(([key, name]) => {
      const r = rules[key];
      return r
        ? [
            name +
              " " +
              (r.enabled ? "on" : "off") +
              (r.until ? " until " + r.until.slice(0, 10) : ""),
          ]
        : [];
    }),
  ]
    .filter(Boolean)
    .join(" · ");
}
