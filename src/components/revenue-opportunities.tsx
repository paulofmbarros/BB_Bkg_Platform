import Link from "next/link";
import { z } from "zod";
import { money } from "@/lib/format";
import { requireTenant } from "@/modules/tenancy/context";
import { addDays, appointmentDate, slotLabel } from "@/modules/bookings/types";
import { opportunitySummarySchema } from "@/modules/customers/opportunity-model";
import {
  bestOpening,
  detectServices,
} from "@/modules/revenue-intelligence/opportunities";
import type { MixRow } from "@/modules/revenue-intelligence/performance";

export async function RevenueOpportunities({
  slug,
  pt,
  today,
  period,
  mix,
}: {
  slug: string;
  pt: boolean;
  today: string;
  period: string;
  mix: MixRow[];
}) {
  const { db, tenant, role, supportMode } = await requireTenant(slug);
  if (supportMode || role === "staff") return null;
  const [menu, summary] = await Promise.all([
    db
      .from("services")
      .select("id,name,category,price_minor,duration_minutes")
      .eq("tenant_id", tenant.id)
      .eq("active", true),
    db.rpc("customer_rebooking_opportunity_summary", { p_tenant: tenant.id }),
  ]);
  const { popular, review } = detectServices(mix, menu.data ?? []);
  const rebook = opportunitySummarySchema.safeParse(summary.data);
  const slots = z.array(
    z.object({ starts_at: z.iso.datetime({ offset: true }) }),
  );
  const days = popular
    ? await Promise.all(
        Array.from({ length: 7 }, async (_, i) => {
          const day = addDays(today, i);
          const result = await db.rpc("empty_slots", {
            p_tenant: tenant.id,
            p_service: popular.id,
            p_day: day,
          });
          const parsed = slots.safeParse(result.data);
          return parsed.success
            ? { day, starts: parsed.data.map((s) => s.starts_at) }
            : null;
        }),
      )
    : [];
  const opening = popular
    ? bestOpening(
        days.filter((d) => d !== null),
        popular.price_minor,
      )
    : null;
  const locale = pt ? "pt" : "en";
  const price = (n: number) => money(n, locale);
  const title = pt ? "Oportunidades de receita" : "Revenue opportunities";
  const base = `/workspace/${slug}`;
  const unavailable = pt ? "Dados indisponíveis." : "Data unavailable.";
  return (
    <section className="panel recovery-dashboard" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <strong>{period}</strong>
      </header>
      <p>
        {pt
          ? "As visitas do período ajudam a escolher o serviço e a rever preços. A disponibilidade e as remarcações são atuais. Os cenários podem sobrepor-se."
          : "The selected period determines service popularity and pricing comparisons. Availability and rebooking are live. These scenarios can overlap, so avoid adding their values."}
      </p>
      <div className="recovery-metrics">
        <article>
          <h3>{pt ? "Preencher horários" : "Fill open slots"}</h3>
          {menu.error || days.some((d) => d === null) ? (
            <p>{unavailable}</p>
          ) : opening && popular ? (
            <>
              <strong>{price(opening.potential)}</strong>
              <p>
                {appointmentDate(opening.first, locale)} ·{" "}
                {slotLabel(opening.first, locale)}
              </p>
              <p>
                {opening.count} × {popular.name} · {price(popular.price_minor)}
              </p>
              <p>
                {pt
                  ? "Dia com mais vagas nos próximos 7 dias para o serviço mais realizado. Hora da primeira vaga."
                  : "Most openings in the next 7 days for the most completed paid service. First opening shown."}
              </p>
              <Link
                style={{ color: "inherit" }}
                href={`${base}/revenue-recovery?service=${popular.id}&day=${opening.day}`}
              >
                {pt ? "Ver horários e clientes" : "Review slots and matches"}
              </Link>
            </>
          ) : (
            <p>
              {popular
                ? pt
                  ? "Sem vagas nos próximos 7 dias para este serviço."
                  : "No empty slots for this service in the next 7 days."
                : pt
                  ? "Sem visitas elegíveis neste período."
                  : "No qualifying visits in this period."}
            </p>
          )}
        </article>
        <article>
          <h3>{pt ? "Incentivar o regresso" : "Rebook returning customers"}</h3>
          {rebook.success ? (
            <>
              <strong>{price(rebook.data.potential_value_minor)}</strong>
              <p>
                {pt
                  ? "Clientes perto ou após a data habitual, sem próxima marcação"
                  : "Customers due soon or overdue without a next booking"}{" "}
                · {rebook.data.count}
              </p>
              <p>
                {pt
                  ? "Uma visita ao preço do último serviço de cada cliente."
                  : "One visit at each customer’s last service price."}
              </p>
              {rebook.data.count > 0 && (
                <Link href={base + "/opportunities/rebooking"}>
                  {pt ? "Rever clientes" : "Review customers"}
                </Link>
              )}
            </>
          ) : (
            <p>{unavailable}</p>
          )}
        </article>
        <article>
          <h3>{pt ? "Rever preços" : "Review pricing"}</h3>
          {menu.error ? (
            <p>{unavailable}</p>
          ) : review ? (
            <>
              <strong>+{price(review.potential)}</strong>
              <p>
                {review.name} · {review.visits} {pt ? "visitas" : "visits"}
              </p>
              <p>
                {price(review.price_minor)} → {price(review.equivalent)}
              </p>
              <p>
                {pt
                  ? "Se mantiver o volume e igualar o valor horário dos outros serviços da categoria."
                  : "If volume holds and the price matches other services’ hourly rate in this category."}
              </p>
              <Link href={base + "/services"}>
                {pt ? "Ver serviços" : "Review services"}
              </Link>
            </>
          ) : (
            <p>
              {pt
                ? "Nenhum serviço cumpre os critérios de comparação."
                : "No service meets the pricing review criteria."}
            </p>
          )}
        </article>
      </div>
      <details>
        <summary>
          {pt
            ? "Como são detetadas as oportunidades?"
            : "How are opportunities detected?"}
        </summary>
        <p>
          {pt
            ? "As vagas excluem cancelamentos e incluem tempo de limpeza. A comparação usa os preços atuais por hora de serviço, ponderados pelas visitas, sem limpeza. Exige pelo menos cinco visitas por serviço e uma diferença mínima de 10%."
            : "Openings allow for cleanup and exclude cancellations. Pricing compares current list prices per service hour, weighted by completed visits, excluding cleanup. Each service needs five visits and the hourly rate must be at least 10% below its peers."}
        </p>
        <p>
          {pt
            ? "São estimativas. Nenhuma mensagem é enviada e nenhum preço é alterado."
            : "Values are estimates. No messages are sent or prices changed."}
        </p>
      </details>
    </section>
  );
}
