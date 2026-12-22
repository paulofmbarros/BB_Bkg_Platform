import { money } from "@/lib/format";
import type { Locale } from "@/i18n/locales";
import type { RecoveryDashboardData } from "@/modules/revenue-recovery/model";

export function RecoveryDashboard({
  data,
  locale,
  day,
  service,
}: {
  data: RecoveryDashboardData;
  locale: Locale;
  day: string;
  service?: string;
}) {
  const pt = locale === "pt";
  const current = data[0];
  const formatMonth = new Intl.DateTimeFormat(pt ? "pt-PT" : "en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const label = (month: string) =>
    formatMonth.format(new Date(month + "-01T12:00:00Z"));
  const series = [
    {
      key: "recovered",
      title: pt ? "Valor recuperado" : "Recovered value",
      count: current.filled,
      description: pt
        ? "Serviços concluídos no horário oferecido após cancelamento ou numa vaga livre."
        : "Completed services at the exact cancelled or empty time offered.",
    },
    {
      key: "protected",
      title: pt ? "Valor protegido" : "Protected value",
      count: current.retained,
      description: pt
        ? "Depósitos retidos após faltas ou cancelamentos tardios, deduzidos os reembolsos."
        : "Deposits retained after no-shows or late cancellations, less refunds.",
    },
    {
      key: "influenced",
      title: pt ? "Valor influenciado" : "Influenced value",
      count: current.completed - current.filled,
      description: pt
        ? "Outros serviços concluídos após contacto de retenção ou reagendamento de uma oferta."
        : "Other completed visits linked to retention outreach or a rescheduled offer.",
    },
  ] as const;
  const peak = Math.max(
    1,
    ...data.flatMap((row) => series.map(({ key }) => row[key])),
  );
  const outcomes = [
    [pt ? "Marcações atribuídas" : "Attributed bookings", current.bookings],
    [pt ? "Concluídas" : "Completed", current.completed],
    [pt ? "Confirmadas" : "Confirmed", current.pending],
    [pt ? "Canceladas" : "Cancelled", current.cancelled],
    [pt ? "Faltas" : "No-shows", current.no_shows],
  ];
  const title = pt ? "Resultados mensais" : "Monthly results";
  return (
    <section
      id="results"
      className="panel recovery-dashboard"
      aria-label={title}
    >
      <header>
        <h2>
          {title} · {label(current.month)}
        </h2>
        <form method="get" key={current.month}>
          <input type="hidden" name="day" value={day} />
          {service && <input type="hidden" name="service" value={service} />}
          <label className="field">
            {pt ? "Mês da marcação" : "Appointment month"}
            <input
              name="month"
              type="month"
              defaultValue={current.month}
              required
              pattern="[0-9]{4}-(0[1-9]|1[0-2])"
            />
          </label>
          <button className="button secondary" type="submit">
            {pt ? "Ver mês" : "View month"}
          </button>
        </form>
      </header>
      <div className="recovery-metrics">
        {series.map(({ key, title, count, description }) => (
          <article key={key}>
            <h3>{title}</h3>
            <strong>{money(current[key], locale)}</strong>
            <p>
              {count}{" "}
              {pt
                ? count === 1
                  ? "marcação"
                  : "marcações"
                : count === 1
                  ? "appointment"
                  : "appointments"}{" "}
              · {description}
            </p>
          </article>
        ))}
      </div>
      <p className="field-help">
        {pt
          ? "Por data da marcação em Lisboa. Os valores dos serviços são preços registados e não comprovam pagamentos ou ganhos adicionais."
          : "By appointment date in Lisbon. Service values use quoted prices and do not establish payment or additional revenue."}
      </p>
      <dl>
        {outcomes.map(([name, count]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <p>
        {pt
          ? "Valor das marcações confirmadas por concluir"
          : "Confirmed service value awaiting completion"}{" "}
        · <b>{money(current.pending_value, locale)}</b>
      </p>
      <details open>
        <summary>
          {pt ? "Comparação de seis meses" : "Six-month comparison"}
        </summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{pt ? "Mês" : "Month"}</th>
              {series.map((s) => (
                <th key={s.key} scope="col">
                  {s.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.month}>
                <th scope="row">{label(row.month)}</th>
                {series.map(({ key }) => (
                  <td key={key}>
                    {money(row[key], locale)}
                    <span aria-hidden="true">
                      <i style={{ width: (100 * row[key]) / peak + "%" }} />
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
