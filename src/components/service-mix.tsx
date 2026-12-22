"use client";
import { useState } from "react";
import type { Locale } from "@/i18n/locales";
import { money } from "@/lib/format";
import {
  serviceMix,
  type MixRow,
} from "@/modules/revenue-intelligence/performance";

export function ServiceMix({
  rows,
  staff,
  locale,
  period,
  previous,
}: {
  rows: MixRow[];
  staff: { id: string; name: string }[];
  locale: Locale;
  period: string;
  previous: string;
}) {
  const [staffId, setStaffId] = useState("");
  const pt = locale === "pt";
  const title = pt ? "Distribuição dos serviços" : "Service mix";
  const { services, total } = serviceMix(rows, staffId);
  const percent = new Intl.NumberFormat(pt ? "pt-PT" : "en-GB", {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const share = (value: number | null) =>
    value === null ? "—" : percent.format(value);
  const price = (value: number | null) =>
    value === null ? "—" : money(value, locale);
  const completed = pt ? "Concluídas" : "Completed visits";
  const value = pt ? "Valor concluído" : "Completed value";
  const average = pt ? "Valor médio" : "Average ticket";
  const prior = pt ? "Anterior" : "Previous";
  return (
    <section
      id="mix"
      className="panel capacity-team service-mix"
      aria-label={title}
    >
      <header>
        <div>
          <h2>{title}</h2>
          <p>
            {period} · {prior} {previous}
          </p>
        </div>
        <label className="field">
          {pt ? "Filtrar por profissional" : "Filter services by team member"}
          <select
            value={staffId}
            onChange={(event) => setStaffId(event.target.value)}
          >
            <option value="">
              {pt ? "Toda a equipa" : "All team members"}
            </option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
      </header>
      <dl aria-live="polite">
        <div>
          <dt>{completed}</dt>
          <dd>{total.completed}</dd>
        </div>
        <div>
          <dt>{value}</dt>
          <dd>{price(total.value)}</dd>
        </div>
        <div>
          <dt>{average}</dt>
          <dd>{price(total.average)}</dd>
        </div>
        <div>
          <dt>{pt ? "Confirmadas" : "Confirmed"}</dt>
          <dd>{total.confirmed}</dd>
        </div>
      </dl>
      <p className="field-help">
        {pt
          ? "As percentagens usam apenas visitas concluídas no grupo selecionado. O valor por hora de serviço exclui a limpeza."
          : "Shares use completed visits for the selected team or person. Value per service hour excludes cleanup time."}
      </p>
      {!total.completed && (
        <p role="status">
          {pt
            ? "Sem visitas concluídas neste período."
            : "No completed visits in this period."}
        </p>
      )}
      {services.map((service) => (
        <article key={service.id}>
          <div>
            <h3>{service.name}</h3>
            <strong>{price(service.value)}</strong>
          </div>
          <div className="mix-bars">
            {(
              [
                [pt ? "Visitas" : "Visit share", service.volumeShare],
                [pt ? "Valor" : "Value share", service.valueShare],
              ] as const
            ).map(([label, ratio]) => (
              <div key={label}>
                <span>{label}</span>
                <div className="capacity-track" aria-hidden="true">
                  <span style={{ width: 100 * Number(ratio) + "%" }} />
                </div>
                <b>{share(ratio)}</b>
              </div>
            ))}
          </div>
          <dl>
            <div>
              <dt>{completed}</dt>
              <dd>{service.completed}</dd>
            </div>
            <div>
              <dt>{average}</dt>
              <dd>{price(service.average)}</dd>
            </div>
            <div>
              <dt>
                {pt ? "Valor por hora de serviço" : "Value per service hour"}
              </dt>
              <dd>{price(service.perServiceHour)}</dd>
            </div>
            <div>
              <dt>{pt ? "Confirmadas" : "Confirmed"}</dt>
              <dd>{service.confirmed}</dd>
            </div>
            <div>
              <dt>{pt ? "Canceladas / faltas" : "Cancelled / no-shows"}</dt>
              <dd>
                {service.cancelled} / {service.missed}
              </dd>
            </div>
            <div>
              <dt>
                {pt ? "Visitas / valor anteriores" : "Previous visits / value"}
              </dt>
              <dd>
                {service.previous.completed} · {price(service.previous.value)}
              </dd>
            </div>
          </dl>
        </article>
      ))}
    </section>
  );
}
