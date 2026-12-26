import { allowed } from "@/modules/connect/controls";
import { redirect } from "next/navigation";
import {
  enabled,
  owner,
  exercise,
  onboard,
  pilot,
  status,
} from "@/modules/connect/server";

async function start(slug: string, step: "connect" | "charge" | "payout") {
  "use server";
  const ctx = await owner(slug);
  let target = ctx.url;
  try {
    if (!(await allowed(ctx.id, "onboarding"))) throw Error("Paused");
    if (step === "connect") target = await onboard(ctx);
    else await exercise(ctx, step);
  } catch (e) {
    console.warn(
      "Connect sandbox request failed",
      step,
      e instanceof Error ? e.name : "unknown",
      e && typeof e === "object" && "code" in e ? e.code : null,
    );
    target += "?connect=error";
  }
  redirect(target);
}

export async function ConnectPanel({
  slug,
  pt,
  message,
}: {
  slug: string;
  pt: boolean;
  message?: string;
}) {
  if (!enabled()) return null;
  const t = (en: string, portuguese: string) => (pt ? portuguese : en);
  const label = (ok?: boolean) =>
    ok ? t("Enabled", "Ativo") : t("Pending", "Pendente");
  const result = await owner(slug)
    .then(async (ctx) => ({
      active: await allowed(ctx.id, "onboarding"),
      test: ctx.id === pilot,
      state: await status(ctx),
    }))
    .catch(() => null);
  const state = result?.state;
  const ready = state?.charges && state.payouts;
  const button = (step: "connect" | "charge" | "payout", title: string) => (
    <form action={start.bind(null, slug, step)}>
      <button type="submit" className="button primary">
        {title}
      </button>
    </form>
  );
  return (
    <section className="panel">
      <h2>Stripe Connect · Sandbox</h2>
      <p>
        {t(
          "Portugal · EUR · Test data only. This does not enable customer bookings.",
          "Portugal · EUR · Apenas dados de teste. Não ativa as reservas de clientes.",
        )}
      </p>
      {(!result || message === "error") && (
        <p role="alert">
          {t(
            "Could not complete the request. Refresh and check Stripe before retrying.",
            "Não foi possível concluir o pedido. Atualize e consulte a Stripe antes de repetir.",
          )}
        </p>
      )}
      {message === "retry" && (
        <p>
          {t(
            "Link expired. Continue to request a new link.",
            "Ligação expirada. Continue para obter uma nova ligação.",
          )}
        </p>
      )}
      {state && (
        <p>
          {t("Cards", "Cartões")} · {label(state.charges)} /{" "}
          {t("Payouts", "Transferências bancárias")} · {label(state.payouts)}
        </p>
      )}
      {result && !result.active && (
        <p>{t("Onboarding is paused.", "A configuração está em pausa.")}</p>
      )}
      {result?.active &&
        !ready &&
        button(
          "connect",
          state
            ? t("Continue onboarding", "Continuar configuração")
            : t("Connect with Stripe", "Ligar à Stripe"),
        )}
      {state?.payment && (
        <p>
          {t("Test payment", "Pagamento de teste")} · €10 · {state.payment}
        </p>
      )}
      {state?.payout && (
        <p>
          {t("Test payout", "Transferência de teste")} · €5 · {state.payout}
        </p>
      )}
      {ready &&
        result?.active &&
        result.test &&
        !state.payout &&
        (!state.payment
          ? button(
              "charge",
              t("Test €10 direct charge", "Testar cobrança direta de 10 €"),
            )
          : state.payment === "succeeded" &&
            button(
              "payout",
              t("Test €5 payout", "Testar transferência de 5 €"),
            ))}
      <a
        className="button secondary"
        href={"/workspace/" + encodeURIComponent(slug) + "/settings"}
      >
        {t("Refresh status", "Atualizar estado")}
      </a>
    </section>
  );
}
