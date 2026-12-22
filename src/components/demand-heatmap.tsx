"use client";
import { useState } from "react";
import type { DemandCell } from "@/modules/revenue-intelligence/model";
import type { Locale } from "@/i18n/locales";

const hour = (h: number) => String(h).padStart(2, "0") + ":00";
const key = (d: number, h: number) => d * 24 + h;

export function DemandHeatmap({
  cells,
  locale,
  period,
}: {
  cells: DemandCell[];
  locale: Locale;
  period: string;
}) {
  const pt = locale === "pt";
  const title = pt ? "Procura por dia e hora" : "Demand by weekday and hour";
  const days = pt
    ? ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const [utilization, setUtilization] = useState(false);
  const [selection, select] = useState<number | null>(null);
  const lookup = new Map(cells.map((c) => [key(c.weekday, c.hr), c]));
  const hours = [...new Set(cells.map((c) => c.hr))].sort((a, b) => a - b);
  const peak = Math.max(0, ...cells.map((c) => c.bookings));
  const byStarts = [...cells].sort((a, b) => b.bookings - a.bookings);
  const byUnused = [...cells].sort(
    (a, b) => b.available - b.booked - (a.available - a.booked),
  );
  const busiest = byStarts[0];
  const quiet = byUnused[0];
  const chosen = lookup.get(selection ?? -1) ?? (peak ? busiest : quiet);
  const lang = pt ? "pt-PT" : "en-GB";
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(lang, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const label = (c: DemandCell) =>
    days[c.weekday - 1] + " · " + hour(c.hr) + "–" + hour(c.hr + 1);
  const starts = pt ? "Inícios de marcações" : "Appointment starts";
  const rate = pt ? "Ocupação" : "Utilization";
  const info = (c: DemandCell) => [
    [starts, c.bookings],
    [rate, c.available ? percent.format(c.booked / c.available) : "—"],
    [
      pt ? "Horas ocupadas" : "Booked staff-hours",
      number.format(c.booked / 3600),
    ],
    [
      pt ? "Horas disponíveis" : "Available staff-hours",
      number.format(c.available / 3600),
    ],
    [pt ? "Dias com horário" : "Days open", c.open_days],
  ];
  return (
    <section id="demand" className="panel demand" aria-label={title}>
      <header>
        <div>
          <h2>{title}</h2>
          <p>
            {period} · {pt ? "Hora de Lisboa" : "Lisbon time"}
          </p>
        </div>
        <div className="demand-toggle">
          {[starts, rate].map((name, i) => (
            <button
              type="button"
              key={name}
              aria-pressed={utilization === (i === 1)}
              onClick={() => setUtilization(i === 1)}
            >
              {name}
            </button>
          ))}
        </div>
      </header>
      {!chosen ? (
        <p>
          {pt
            ? "Sem horários ou marcações neste período."
            : "No shifts or appointments in this period."}
        </p>
      ) : (
        <>
          <p>
            {utilization
              ? pt
                ? "Tempo ocupado, incluindo limpeza, dividido pelas horas disponíveis da equipa."
                : "Booked time including cleanup divided by available staff hours."
              : pt
                ? "Cada marcação confirmada ou concluída conta uma vez, na hora de início. Exclui faltas e cancelamentos."
                : "Each confirmed or completed visit counts once in its starting hour. Cancellations and no-shows are excluded."}
          </p>
          <div className="demand-highlights">
            {peak > 0 ? (
              <button
                type="button"
                onClick={() => select(key(busiest.weekday, busiest.hr))}
              >
                {pt ? "Mais inícios" : "Most starts"} ·{" "}
                <b>
                  {label(busiest)} · {peak}
                </b>
              </button>
            ) : (
              <p>
                {pt
                  ? "Sem marcações neste período."
                  : "No bookings in this period."}
              </p>
            )}
            {quiet.available > quiet.booked && (
              <button
                type="button"
                onClick={() => select(key(quiet.weekday, quiet.hr))}
              >
                {pt ? "Mais horas livres" : "Most unused time"} ·{" "}
                <b>
                  {label(quiet)} ·{" "}
                  {number.format((quiet.available - quiet.booked) / 3600)} h
                </b>
              </button>
            )}
          </div>
          <div aria-live="polite" className="demand-detail">
            <strong>{label(chosen)}</strong>
            <dl>
              {info(chosen).map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <details className="demand-list">
            <summary>{pt ? "Lista por hora" : "Hourly list"}</summary>
            <ul>
              {[...cells]
                .sort((a, b) => key(a.weekday, a.hr) - key(b.weekday, b.hr))
                .map((cell) => (
                  <li key={key(cell.weekday, cell.hr)}>
                    <strong>{label(cell)}</strong> · {starts} {cell.bookings} ·{" "}
                    {rate}{" "}
                    {cell.available
                      ? percent.format(cell.booked / cell.available)
                      : "—"}
                  </li>
                ))}
            </ul>
          </details>
          <p className="scroll-hint">
            {pt
              ? "Deslize para ver a semana →"
              : "Scroll sideways for the full week →"}
          </p>
          <div
            className="demand-scroll"
            tabIndex={0}
            role="region"
            aria-label={pt ? "Mapa de procura" : "Demand heatmap"}
          >
            <table aria-label={utilization ? rate : starts}>
              <thead>
                <tr>
                  <th scope="col">{pt ? "Hora" : "Hour"}</th>
                  {days.map((day) => (
                    <th key={day} scope="col">
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hours.map((h) => (
                  <tr key={h}>
                    <th scope="row">{hour(h)}</th>
                    {days.map((day, i) => {
                      const id = key(i + 1, h);
                      const cell = lookup.get(id);
                      if (!cell || (utilization && !cell.available))
                        return <td key={day}>—</td>;
                      const intensity = utilization
                        ? cell.booked / cell.available
                        : cell.bookings / (peak || 1);
                      const value = utilization
                        ? percent.format(intensity)
                        : String(cell.bookings);
                      return (
                        <td key={day}>
                          <button
                            type="button"
                            data-level={Math.ceil(intensity * 4)}
                            aria-pressed={cell === chosen}
                            aria-label={
                              label(cell) +
                              " · " +
                              (utilization ? rate : starts) +
                              " · " +
                              value
                            }
                            onClick={() => select(id)}
                          >
                            {value}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {pt
              ? "Selecione uma célula para ver os totais. Tons mais escuros indicam valores mais altos. O traço indica ausência de dados."
              : "Select a cell for totals. Darker shades indicate higher values. A dash means no data."}
          </p>
        </>
      )}
    </section>
  );
}
