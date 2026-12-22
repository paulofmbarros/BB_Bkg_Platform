import Link from "next/link";
import { money } from "@/lib/format";
import { requireTenant } from "@/modules/tenancy/context";
import { breakEven } from "@/modules/revenue-intelligence/break-even";
import { MonthlyCosts } from "./monthly-costs";

export async function BreakEven({
  slug,
  pt,
  date,
  monthly,
  earned,
  completed,
  openDays,
}: {
  slug: string;
  pt: boolean;
  date: string;
  monthly: boolean;
  earned: number;
  completed: number;
  openDays: number;
}) {
  const month = date.slice(0, 7) + "-01";
  const lang = pt ? "pt-PT" : "en-GB";
  const label = new Intl.DateTimeFormat(lang, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(month + "T12:00Z"));
  const title = pt ? "Ponto de equilíbrio mensal" : "Monthly break-even";
  if (!monthly)
    return (
      <section className="panel recovery-dashboard">
        <header>
          <h2>{title}</h2>
          <Link
            href={`/workspace/${slug}/revenue-intelligence?period=month&date=${date}#break-even`}
          >
            {pt ? "Ver mês" : "View month"} · {label}
          </Link>
        </header>
      </section>
    );
  const { db, tenant } = await requireTenant(slug);
  const { data: costs, error } = await db
    .from("monthly_costs")
    .select("fixed_minor,variable_bps")
    .eq("tenant_id", tenant.id)
    .eq("month_start", month)
    .maybeSingle();
  const result = costs ? breakEven(costs, earned, completed, openDays) : null;
  const price = (v: number) => money(v, pt ? "pt" : "en");
  return (
    <section
      id="break-even"
      aria-label={title}
      className="panel recovery-dashboard"
    >
      <header>
        <h2>{title}</h2>
        <strong>{label}</strong>
      </header>
      {error ? (
        <p role="alert">
          {pt ? "Erro ao carregar custos." : "Could not load monthly costs."}
        </p>
      ) : (
        <>
          <p>
            {pt
              ? "Indique os custos fixos deste mês, como renda e salários, e a percentagem das vendas usada em consumíveis e comissões (0–99,99%)."
              : "Enter this month’s fixed costs, such as rent and salaries, and the share of sales spent on supplies and commissions (0–99.99%)."}
          </p>
          <MonthlyCosts
            key={month}
            slug={slug}
            month={month}
            pt={pt}
            costs={costs}
          />
          {result && (
            <>
              <div className="recovery-metrics">
                <article>
                  <h3>{pt ? "Receita necessária" : "Break-even revenue"}</h3>
                  <strong>{price(result.target)}</strong>
                  <p>
                    {pt
                      ? "Custos fixos a dividir pela margem de contribuição."
                      : "Fixed costs divided by the share of sales left after variable costs."}
                  </p>
                </article>
                <article>
                  <h3>{pt ? "Serviços concluídos" : "Completed services"}</h3>
                  <strong>{price(earned)}</strong>
                  {result.progress !== null && (
                    <>
                      <progress
                        aria-label={pt ? "Progresso" : "Break-even progress"}
                        max={1}
                        value={Math.min(1, result.progress)}
                        style={{ width: "100%" }}
                      />
                      <p>
                        {result.progress.toLocaleString(lang, {
                          style: "percent",
                          maximumFractionDigits: 1,
                        })}
                      </p>
                    </>
                  )}
                </article>
                <article>
                  <h3>
                    {result.gap
                      ? pt
                        ? "Receita em falta"
                        : "Revenue still needed"
                      : pt
                        ? "Acima do objetivo"
                        : "Above target"}
                  </h3>
                  <strong>{price(Math.abs(result.target - earned))}</strong>
                  {!result.gap && (
                    <p>{pt ? "Objetivo atingido" : "Target reached"}</p>
                  )}
                </article>
              </div>
              <dl>
                {[
                  [
                    pt ? "Valor médio" : "Average ticket",
                    completed ? price(Math.round(earned / completed)) : "—",
                  ],
                  [
                    pt ? "Visitas em falta" : "Additional visits needed",
                    result.visits ?? "—",
                  ],
                  [
                    pt ? "Dias de trabalho restantes" : "Open days left",
                    openDays,
                  ],
                  [
                    pt ? "Visitas por dia de trabalho" : "Visits per open day",
                    result.perDay ?? "—",
                  ],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="field-help">
                {pt
                  ? "Estimativa com o valor dos serviços concluídos, sem verificar pagamentos. As visitas usam o valor médio deste mês e os dias com horário de trabalho a partir de hoje."
                  : "Estimates use completed service value without verifying payments. Visit targets use this month’s average ticket and scheduled working days from today, including fully booked days."}{" "}
                {result.visits === null &&
                  (pt
                    ? "É necessário um valor médio positivo."
                    : "A positive average ticket is needed to estimate visits.")}
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
