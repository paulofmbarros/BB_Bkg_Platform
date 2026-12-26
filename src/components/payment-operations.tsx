import { revalidatePath } from "next/cache";
import { requireMemberManager } from "@/modules/tenancy/context";
import { createSupportClient } from "@/lib/supabase/server";
import { enabled } from "@/modules/connect/staging";
import { reviewPayments } from "@/modules/connect/reconcile";
import { money } from "@/lib/format";
import { z } from "zod";

async function review(slug: string, payment: string, form: FormData) {
  "use server";
  const { tenant, role } = await requireMemberManager(slug);
  if (role !== "owner" || tenant.is_demo || !enabled())
    throw Error("Unavailable");
  await reviewPayments({
    tenant: tenant.id,
    payment: z.uuid().parse(payment),
    expire: form.get("action") === "expire",
  });
  revalidatePath("/workspace/" + slug + "/revenue-protection");
}

export async function PaymentOperations({
  slug,
  pt,
}: {
  slug: string;
  pt: boolean;
}) {
  if (!enabled()) return null;
  const { role, tenant } = await requireMemberManager(slug);
  if (role !== "owner" || tenant.is_demo) return null;
  const db = createSupportClient();
  const [rows, events] = await Promise.all([
    db
      .from("appointment_deposit_payments")
      .select(
        "id,appointment_id,created_at,status,amount_minor,refunded_minor,review_error,reviewed_at",
      )
      .eq("tenant_id", tenant.id)
      .not("stripe_account", "is", null)
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("payment_events")
      .select("event_id,kind,resource,detail,occurred_at")
      .eq("tenant_id", tenant.id)
      .order("occurred_at", { ascending: false })
      .limit(40),
  ]);
  const t = (en: string, port: string) => (pt ? port : en);
  if (rows.error || events.error)
    return (
      <p role="alert">
        {t("Stripe history unavailable.", "Histórico da Stripe indisponível.")}
      </p>
    );
  const time = (stamp: string) =>
    new Date(stamp).toLocaleString(pt ? "pt-PT" : "en-GB", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Europe/Lisbon",
    });
  const amount = (n: number) => money(n, pt ? "pt" : "en");
  const issues = events.data.filter(
    (e) => /failed|dispute|expired/.test(e.kind) || e.detail === "restricted",
  );
  return (
    <section className="panel">
      <h2>{t("Payment activity", "Atividade de pagamentos")} · Sandbox</h2>
      {issues.length > 0 && (
        <div role="status">
          <p>
            {t(
              "Recent alerts · Check current status in Stripe",
              "Alertas recentes · Confirme o estado atual na Stripe",
            )}
          </p>
          {issues.slice(0, 5).map((e) => (
            <p key={e.event_id}>
              {time(e.occurred_at)} · {e.kind} · {e.detail} ·{" "}
              {e.resource.slice(-8)}
            </p>
          ))}
        </div>
      )}
      <p>
        {t(
          "Last 30 online payments. Closing an unpaid Checkout allows a new attempt.",
          "Últimos 30 pagamentos online. Fechar uma sessão não paga permite nova tentativa.",
        )}
      </p>
      {rows.data.map((p) => (
        <article key={p.id}>
          <p>
            <strong>{amount(p.amount_minor)}</strong> · {p.status} ·{" "}
            {time(p.created_at)} · {t("Visit", "Visita")}{" "}
            {p.appointment_id.slice(-8)}
            {p.refunded_minor > 0 && (
              <>
                {" "}
                · {t("Refunded", "Reembolsado")} {amount(p.refunded_minor)}
              </>
            )}
          </p>
          {p.review_error ? (
            <p role="alert">
              {t(
                "Review required. Check Stripe before retrying.",
                "Verificação necessária. Consulte a Stripe antes de repetir.",
              )}
            </p>
          ) : (
            p.reviewed_at && (
              <p>
                {t("Checked", "Verificado")} · {time(p.reviewed_at)}
              </p>
            )
          )}
          {["pending", "paid"].includes(p.status) && (
            <form action={review.bind(null, slug, p.id)}>
              <button
                type="submit"
                className="button secondary"
                name="action"
                value="check"
              >
                {t("Reconcile", "Reconciliar")}
              </button>
              {p.status === "pending" && (
                <button
                  type="submit"
                  className="button secondary"
                  name="action"
                  value="expire"
                >
                  {t("Close unpaid Checkout", "Fechar sessão não paga")}
                </button>
              )}
            </form>
          )}
        </article>
      ))}
      <details>
        <summary>
          {t("Stripe event history", "Histórico de eventos Stripe")}
        </summary>
        {events.data.map((e) => (
          <p key={e.event_id}>
            {time(e.occurred_at)} · {e.kind} · {e.detail} ·{" "}
            {e.resource.slice(-8)}
          </p>
        ))}
      </details>
    </section>
  );
}
