import Link from "next/link";
import { z } from "zod";

const count = z.number().int().nonnegative();
const period = z.object({
  customers: count,
  returning: count,
  baseline: count,
  retained: count,
  rebooked: count,
  averageDays: z.number().nullable(),
});
const schema = z.object({
  retention: z.object({ current: period, previous: period }),
  segments: z.array(z.object({ segment: z.string(), count })),
});

export function RetentionIndicators({
  data,
  pt,
  slug,
  dates,
  previousDates,
}: {
  data: unknown;
  pt: boolean;
  slug: string;
  dates: string;
  previousDates: string;
}) {
  const {
    retention: { current, previous },
    segments,
  } = schema.parse(data);
  const title = pt ? "Remarcação e retenção" : "Rebooking and retention";
  const prior = pt ? "Anterior" : "Previous";
  const lang = pt ? "pt-PT" : "en-GB";
  const percent = new Intl.NumberFormat(lang, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const ratio = (n: number, d: number) => (d ? percent.format(n / d) : "—");
  const days = (n: number | null) =>
    n === null ? "—" : n.toLocaleString(lang, { maximumFractionDigits: 1 });
  const metrics = (p: z.infer<typeof period>) => [
    [
      pt ? "Retenção" : "Retention rate",
      ratio(p.retained, p.baseline),
      pt
        ? `${p.retained} de ${p.baseline} clientes do período anterior regressaram`
        : `${p.retained} of ${p.baseline} customers from the preceding period returned`,
    ],
    [
      pt ? "Remarcação em 60 dias" : "60-day rebooking",
      ratio(p.rebooked, p.customers),
      pt
        ? `${p.rebooked} de ${p.customers} clientes com outra visita`
        : `${p.rebooked} of ${p.customers} customers with another visit`,
    ],
    [
      pt ? "Média de dias entre visitas" : "Average days between visits",
      days(p.averageDays),
      pt
        ? "Intervalos entre dias de visita consecutivos"
        : "Gaps between consecutive visit days",
    ],
  ];
  const before = metrics(previous);
  const risk = (segment: string) =>
    segments.find((s) => s.segment === segment)?.count ?? 0;
  return (
    <section
      id="retention"
      className="panel recovery-dashboard"
      aria-label={title}
    >
      <header>
        <div>
          <h2>{title}</h2>
          <p>
            {dates} · {prior} {previousDates}
          </p>
        </div>
      </header>
      <div className="recovery-metrics">
        {metrics(current).map(([label, value, detail], i) => (
          <article key={label}>
            <h3>{label}</h3>
            <strong>{value}</strong>
            <p>{detail}</p>
            <p>
              {prior} · {before[i][1]}
            </p>
          </article>
        ))}
      </div>
      <dl>
        {[
          [
            pt ? "Novos clientes" : "New customers",
            current.customers - current.returning,
            previous.customers - previous.returning,
          ],
          [
            pt ? "Clientes que regressaram" : "Returning customers",
            current.returning,
            previous.returning,
          ],
        ].map(([label, n, old]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {n} · {prior} {old}
            </dd>
          </div>
        ))}
      </dl>
      <p className="field-help">
        {pt
          ? "Cada cliente conta uma vez por período. Uma visita concluída antes do período identifica um cliente que regressou. A remarcação inclui uma visita concluída ou futura confirmada nos 60 dias após a última visita concluída do período. Os resultados recentes ainda podem mudar."
          : "Each customer counts once per period. Returning customers visited before the period began. Rebooking counts a completed or upcoming confirmed visit within 60 days after the last completed visit in the period. Recent results can still change."}
      </p>
      <h3>
        {pt
          ? "Clientes sem próxima marcação hoje"
          : "Customers without a next booking today"}
      </h3>
      <p>
        <Link href={`/workspace/${slug}/customers?segment=at_risk`}>
          {pt ? "Em risco" : "At risk"} · {risk("at_risk")} (60–119{" "}
          {pt ? "dias" : "days"})
        </Link>
        {" · "}
        <Link href={`/workspace/${slug}/customers?segment=inactive`}>
          {pt ? "Inativos" : "Inactive"} · {risk("inactive")} (120+{" "}
          {pt ? "dias" : "days"})
        </Link>
      </p>
    </section>
  );
}
