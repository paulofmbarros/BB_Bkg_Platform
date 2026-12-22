import Link from "next/link";
import { z } from "zod";
import { money } from "@/lib/format";
import { addDays } from "@/modules/bookings/types";

const count = z.number().int().nonnegative();
const schema = z.object({
  today: z.iso.date(),
  bookings: count,
  gross: count,
  outstanding: count,
  attendance: count,
  pending: count,
  due: count,
  customers: count,
  repeat_value: count,
  service: z
    .object({ id: z.uuid(), name: z.string(), price_minor: count })
    .nullable(),
  openings: z.array(
    z.object({ day: z.iso.date(), empty: count, released: count }),
  ),
});

export function RevenueAtRisk({
  data,
  pt,
  slug,
}: {
  data: unknown;
  pt: boolean;
  slug: string;
}) {
  const r = schema.parse(data);
  const { service, openings } = r;
  const title = pt ? "Receita em risco" : "Revenue at risk";
  const price = (v: number) => money(v, pt ? "pt" : "en");
  const date = new Intl.DateTimeFormat(pt ? "pt-PT" : "en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const day = (d: string) => date.format(new Date(d + "T12:00Z"));
  const empty = openings.reduce((n, x) => n + x.empty, 0);
  const released = openings.reduce((n, x) => n + x.released, 0);
  const base = `/workspace/${slug}`;
  const recovery = `${base}/revenue-recovery`;
  return (
    <section className="panel recovery-dashboard" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <strong>
          {pt ? "Próximos 7 dias" : "Next 7 days"} · {day(r.today)} –{" "}
          {day(addDays(r.today, 6))}
        </strong>
      </header>
      <p>
        {pt
          ? "Análise atual, independente do período do relatório. Os valores podem sobrepor-se. Não os some nem os interprete como perdas previstas."
          : "Live outlook, independent of the report dates. These figures can overlap. Read them separately, without treating them as predicted losses."}
      </p>
      <div className="recovery-metrics">
        <article>
          <h3>
            {pt ? "Saldo de marcações sinalizadas" : "Flagged booking balance"}
          </h3>
          <strong>{price(r.outstanding)}</strong>
          <p>
            {pt ? "Marcações" : "Bookings"} · {r.bookings} · {price(r.gross)}{" "}
            {pt ? "antes dos sinais pagos" : "before paid deposits"}
          </p>
          <p>
            {pt ? "Risco de falta" : "Attendance risk"} · {r.attendance}
            <br />
            {pt ? "Sinal pendente" : "Deposit pending"} · {r.pending}
            <br />
            {pt ? "Lembrete em falta" : "Reminder due"} · {r.due}
          </p>
          <p>
            {pt ? "Cada marcação conta uma vez." : "Each booking counts once."}
          </p>
        </article>
        <article>
          <h3>{pt ? "Horários por preencher" : "Unfilled time"}</h3>
          <strong>
            {service ? price((empty + released) * service.price_minor) : "—"}
          </strong>
          {service ? (
            <>
              <p>
                {service.name} · {price(service.price_minor)}
              </p>
              <p>
                {pt ? "Horários livres" : "Empty slots"} · {empty}
                <br />
                {pt ? "Cancelamentos disponíveis" : "Open cancellations"} ·{" "}
                {released}
              </p>
              <p>
                {pt
                  ? "Valor potencial se preencher todos os horários com este serviço."
                  : "Potential list value if every opening fills with this service."}
              </p>
            </>
          ) : (
            <p>{pt ? "Sem serviço disponível." : "No eligible service."}</p>
          )}
        </article>
        <article>
          <h3>{pt ? "Clientes em risco hoje" : "At-risk customers today"}</h3>
          <strong>{price(r.repeat_value)}</strong>
          <p>
            {pt ? "Clientes" : "Customers"} · {r.customers}
          </p>
          <p>
            {pt
              ? "Uma visita ao valor médio de cada cliente sem marcação futura e sem visita há 60–119 dias."
              : "One average visit per customer who last visited 60–119 days ago and has no upcoming booking."}
          </p>
        </article>
      </div>
      <header>
        <Link href={base + "/revenue-protection"}>
          {pt ? "Rever marcações" : "Review flagged bookings"}
        </Link>
        <Link href={base + "/customers?segment=at_risk"}>
          {pt ? "Ver clientes em risco" : "Review at-risk customers"}
        </Link>
      </header>
      {service && openings.length > 0 && (
        <details>
          <summary>
            {pt ? "Ver horários por dia" : "Review openings by day"} ·{" "}
            {empty + released}
          </summary>
          <ul>
            {openings.map((o) => (
              <li key={o.day}>
                <Link href={`${recovery}?service=${service.id}&day=${o.day}`}>
                  {day(o.day)} · {o.empty + o.released}{" "}
                  {pt ? "horários" : "openings"} ·{" "}
                  {price((o.empty + o.released) * service.price_minor)}
                </Link>{" "}
                ({pt ? "cancelamentos" : "cancellations"} · {o.released})
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
