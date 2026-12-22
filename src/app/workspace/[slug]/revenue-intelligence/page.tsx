import { BreakEven } from "@/components/break-even";
import { RetentionIndicators } from "@/components/retention-indicators";
import { ServiceMix } from "@/components/service-mix";
import { DemandHeatmap } from "@/components/demand-heatmap";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireTenant } from "@/modules/tenancy/context";
import { localeOrEnglish, translator } from "@/i18n/locales";
import { money } from "@/lib/format";
import { shopDate, addDays } from "@/modules/bookings/types";
import { capacityReport } from "@/modules/revenue-intelligence/model";

export default async function Intelligence({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    date?: string | string[];
    period?: string | string[];
  }>;
}) {
  const { slug } = await params;
  const { db, tenant, access, supportMode, role } = await requireTenant(slug);
  if (!access.includes("intelligence") || supportMode || role === "staff")
    notFound();
  const filters = await searchParams;
  const period = z
    .enum(["day", "week", "month"])
    .catch("week")
    .parse(filters.period);
  const today = shopDate();
  const date = z.iso
    .date()
    .refine((value) => value >= "1900-01-01" && value <= "9998-12-31")
    .catch(today)
    .parse(filters.date);
  const { data, error } = await db.rpc("intelligence_report", {
    p_tenant: tenant.id,
    p_date: date,
    p_period: period,
  });
  if (error?.code === "42501") notFound();
  if (error) throw new Error("Could not load capacity.");
  const { current, prior, team, days, start, end, previous, demand, mix } =
    capacityReport(data);
  const locale = localeOrEnglish(tenant.workspace_locale);
  const pt = locale === "pt";
  const t = translator(locale);
  const lang = pt ? "pt-PT" : "en-GB";
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(lang, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const calendar = new Intl.DateTimeFormat(lang, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const short = new Intl.DateTimeFormat(lang, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const stamp = (day: string) => new Date(day + "T12:00Z");
  const range = (from: string, to: string) =>
    calendar.formatRange(stamp(from), stamp(to));
  const hours = (seconds: number) => number.format(seconds / 3600) + " h";
  const rate = (value: number | null) =>
    value === null ? "—" : percent.format(value);
  const price = (value: number | null) =>
    value === null ? "—" : money(value, locale);
  const available = pt ? "Horas disponíveis" : "Available hours";
  const utilization = pt ? "Ocupação" : "Utilization";
  const perHour = pt
    ? "Receita por hora disponível"
    : "Revenue per available hour";
  const unused = pt ? "Horas livres" : "Unused hours";
  const completed = pt
    ? "Valor dos serviços concluídos"
    : "Completed service value";
  const booked = pt ? "Horas ocupadas" : "Booked hours";
  const metrics = [
    [utilization, rate(current.utilization), rate(prior.utilization)],
    [perHour, price(current.perHour), price(prior.perHour)],
    [unused, hours(current.unused), hours(prior.unused)],
  ];
  const previousLabel = pt ? "Anterior" : "Previous";
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t("Revenue intelligence")}</span>
          <h1>{pt ? "Ocupação e receita" : "Capacity and revenue"}</h1>
          <p>
            {pt
              ? "Veja quanto tempo a equipa tem disponível e o valor dos serviços concluídos."
              : "See how much team time is booked and what completed services are worth."}
          </p>
        </div>
      </div>
      <nav
        className="jump-links"
        aria-label={pt ? "Secções" : "Report sections"}
      >
        {[
          ["demand", pt ? "Procura" : "Demand"],
          ["retention", pt ? "Retenção" : "Retention"],
          ["mix", pt ? "Serviços" : "Services"],
          ["team", pt ? "Equipa" : "Team"],
          ["daily", pt ? "Dias" : "Daily capacity"],
        ].map(([id, label]) => (
          <a key={id} href={"#" + id} className="button secondary">
            {label}
          </a>
        ))}
      </nav>
      <div className="capacity-report">
        <section
          className="panel recovery-dashboard"
          aria-label={t("Revenue intelligence")}
        >
          <header>
            <div>
              <h2>{range(start, end)}</h2>
              <p className="field-help">
                {previousLabel} · {range(previous, addDays(start, -1))}
              </p>
            </div>
            <form method="get" key={period + date}>
              <label className="field">
                {pt ? "Período" : "Period"}
                <select name="period" defaultValue={period}>
                  <option value="day">{pt ? "Dia" : "Day"}</option>
                  <option value="week">{pt ? "Semana" : "Week"}</option>
                  <option value="month">{pt ? "Mês" : "Month"}</option>
                </select>
              </label>
              <label className="field">
                {t("Date")}
                <input
                  type="date"
                  min="1900-01-01"
                  max="9998-12-31"
                  required
                  name="date"
                  defaultValue={date}
                />
              </label>
              <button className="button secondary" type="submit">
                {pt ? "Ver relatório" : "View report"}
              </button>
            </form>
          </header>
          <div className="recovery-metrics">
            {metrics.map(([name, value, before]) => (
              <article key={name}>
                <h3>{name}</h3>
                <strong>{value}</strong>
                <p>
                  {previousLabel} · {before}
                </p>
              </article>
            ))}
          </div>
          <dl>
            {[
              [available, hours(current.available)],
              [booked, hours(current.booked)],
              [completed, price(current.earned)],
              [
                pt ? "Valor por concluir" : "Confirmed service value",
                price(current.pending),
              ],
            ].map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {!current.available && (
            <p role="status">
              {pt
                ? "Sem horas disponíveis. As taxas não se aplicam."
                : "No available hours. Rates are unavailable."}
            </p>
          )}
          <p className="field-help">
            {pt
              ? "A ocupação inclui marcações confirmadas e concluídas e tempo de limpeza. A receita por hora divide o valor dos serviços concluídos por todas as horas disponíveis do período, incluindo horas futuras. Não confirma pagamentos."
              : "Utilization includes confirmed and completed appointments plus cleanup. Revenue per hour divides completed service prices by all available hours in the period, including future hours. It does not confirm payment."}
          </p>
          <p className="field-help">
            {pt
              ? "Estimativa com os horários atuais de Lisboa, descontando pausas, folgas e encerramentos. Alterações aos horários podem afetar o histórico."
              : "Estimates use current Lisbon schedules, excluding breaks, leave and closures. Schedule changes can affect past results."}
          </p>
          {current.outside > 0 && (
            <p>
              {hours(current.outside)}{" "}
              {pt
                ? "fora do horário atual. O valor dos serviços mantém-se, mas estas horas não contam para a ocupação."
                : "outside current hours. Service values are included, but this time is excluded from utilization."}
            </p>
          )}
        </section>
        <BreakEven
          slug={slug}
          pt={pt}
          date={date}
          monthly={period === "month"}
          earned={current.earned}
          completed={team.reduce((n, m) => n + m.performance.completed, 0)}
          openDays={
            days.filter((d) => d.day >= today && d.available > 0).length
          }
        />
        <DemandHeatmap
          key={start + end}
          cells={demand}
          locale={locale}
          period={range(start, end)}
        />
        <RetentionIndicators
          data={data}
          pt={pt}
          slug={slug}
          dates={range(start, end)}
          previousDates={range(previous, addDays(start, -1))}
        />
        <ServiceMix
          key={start + end + "mix"}
          rows={mix}
          staff={team.map(({ id, name }) => ({ id, name }))}
          locale={locale}
          period={range(start, end)}
          previous={range(previous, addDays(start, -1))}
        />
        <section
          id="team"
          className="panel capacity-team"
          aria-label={pt ? "Desempenho da equipa" : "Staff performance"}
        >
          <h2>{pt ? "Desempenho da equipa" : "Staff performance"}</h2>
          <p className="field-help">
            {pt
              ? "A comparência divide as visitas concluídas pelo total de visitas concluídas e faltas. O valor médio usa apenas visitas concluídas."
              : "Attendance is completed visits divided by completed visits plus no-shows. Average ticket uses completed visits only."}
          </p>
          {!team.length && (
            <p>
              {pt
                ? "Sem horários ou marcações neste período."
                : "No shifts or appointments in this period."}
            </p>
          )}
          {team.map((member) => (
            <article key={member.id}>
              <div>
                <h3>{member.name}</h3>
                <strong>{rate(member.utilization)}</strong>
              </div>
              <div className="capacity-track" aria-hidden="true">
                <span
                  style={{ width: 100 * (member.utilization ?? 0) + "%" }}
                />
              </div>
              <dl>
                {[
                  [available, hours(member.available)],
                  [booked, hours(member.booked)],
                  [unused, hours(member.unused)],
                  [completed, price(member.earned)],
                  [perHour, price(member.perHour)],
                  [
                    pt ? "Concluídas" : "Completed visits",
                    String(member.performance.completed),
                  ],
                  [
                    pt ? "Valor médio" : "Average ticket",
                    price(member.performance.average),
                  ],
                  [
                    pt ? "Confirmadas" : "Confirmed",
                    String(member.performance.confirmed),
                  ],
                  [
                    pt ? "Canceladas / faltas" : "Cancelled / no-shows",
                    member.performance.cancelled +
                      " / " +
                      member.performance.missed,
                  ],
                  [
                    pt ? "Comparência" : "Attendance",
                    rate(member.performance.attendance),
                  ],
                ].map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="field-help">
                {previousLabel} · {range(previous, addDays(start, -1))} ·{" "}
                {member.previous.completed}{" "}
                {pt ? "visitas concluídas" : "completed visits"} ·{" "}
                {price(member.previous.value)} · {utilization}{" "}
                {rate(member.previousCapacity.utilization)} · {perHour}{" "}
                {price(member.previousCapacity.perHour)}
              </p>
            </article>
          ))}
        </section>
        <section
          className="panel recovery-dashboard"
          id="daily"
          aria-label={pt ? "Ocupação diária" : "Daily capacity"}
        >
          <h2>{pt ? "Ocupação diária" : "Daily capacity"}</h2>
          <p className="field-help">
            {pt
              ? "Selecione um dia futuro com tempo livre para procurar vagas por serviço."
              : "Select an upcoming day with unused hours to check which services fit."}
          </p>
          <table>
            <thead>
              <tr>
                {[t("Date"), utilization, unused, perHour].map((key) => (
                  <th key={key} scope="col">
                    {key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((row) => {
                const dayLabel = short.format(stamp(row.day));
                return (
                  <tr key={row.day}>
                    <th scope="row">
                      {row.day >= today &&
                      row.day <= addDays(today, 90) &&
                      row.unused > 0 ? (
                        <Link
                          href={`/workspace/${slug}/revenue-recovery?day=${row.day}`}
                        >
                          {dayLabel} ↗
                        </Link>
                      ) : (
                        dayLabel
                      )}
                    </th>
                    <td>
                      {rate(row.utilization)}
                      <span aria-hidden="true">
                        <i
                          style={{ width: 100 * (row.utilization ?? 0) + "%" }}
                        />
                      </span>
                    </td>
                    <td>{hours(row.unused)}</td>
                    <td>{price(row.perHour)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
