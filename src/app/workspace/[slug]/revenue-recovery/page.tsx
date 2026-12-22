import { EmptyState } from "@/components/feedback";
import { RecoveryDashboard } from "@/components/recovery-dashboard";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import {
  CalendarCheck,
  CalendarClock,
  MailCheck,
  Plus,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import { Modal } from "@/components/ui";
import {
  CloseWaitlistForm,
  RecoveryEmailForm,
  RecoveryBookingForm,
  RecoveryContactForm,
  WaitlistForm,
} from "@/components/revenue-recovery";
import { appointmentDate, slotLabel } from "@/modules/bookings/types";
import { emailConfig, offerMessage } from "@/modules/revenue-recovery/email";
import { getRevenueRecovery } from "@/modules/revenue-recovery/queries";
import { money } from "@/lib/format";
import { localeOrEnglish, translator } from "@/i18n/locales";

export default async function RevenueRecovery({
  params,
  searchParams,
}: {
  searchParams: Promise<{
    matched?: string;
    month?: string | string[];
    day?: string | string[];
    service?: string | string[];
  }>;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const paramsQuery = await searchParams;
  const matched = paramsQuery.matched === "1";
  const result = await getRevenueRecovery(slug, paramsQuery);
  const { today, lastDay, day, service, slots, released } = result.capacity;
  const locale = localeOrEnglish(result.tenant.workspace_locale);
  const t = translator(locale);

  const pt = locale === "pt";
  const showSlot = (slot: (typeof released)[number]) =>
    !matched || slot.matches.length > 0;
  const visibleReleased = released.filter(showSlot);
  const visibleSlots = slots?.filter(showSlot);
  const emailEnabled = !!emailConfig(slug, result.tenant.is_demo);
  const statuses = {
    accepted: t("Accepted by provider"),
    failed: t("Rejected by provider"),
    pending: t("Pending confirmation"),
    unknown: t("Check provider status"),
  };
  function recommendations(slot: (typeof released)[number]) {
    const member = result.staff.find((item) => item.id === slot.staff_id);
    return (
      <details className="customer-matches">
        <summary>
          <time dateTime={slot.starts_at}>
            {slotLabel(slot.starts_at, locale)}
          </time>{" "}
          –{" "}
          <time dateTime={slot.ends_at}>{slotLabel(slot.ends_at, locale)}</time>
          <span>
            {t("Recommendations")} ({slot.matches.length})
          </span>
        </summary>
        {!slot.matches.length ? (
          <p>{t("No eligible customers for this time.")}</p>
        ) : (
          <ol>
            {slot.matches.map((match) => {
              const reasons = [
                match.requested && t("Waitlist request +50"),
                match.preferred && t("Requested barber +5"),
                match.due
                  ? t("Due or overdue +20")
                  : match.near_due && t("Due soon +10"),
                match.usual_service && t("Usual service +10"),
                match.usual_staff && t("Usual barber +5"),
                match.usual_day && t("Usual weekday +5"),
                match.usual_time && t("Usual time of day +5"),
              ].filter(Boolean);
              return (
                <li key={match.id}>
                  <Link href={`/workspace/${slug}/customers/${match.id}`}>
                    {match.display_name}
                  </Link>{" "}
                  · <strong>{match.score}/100</strong>
                  <p>{reasons.join(" · ")}</p>
                  {match.cadence !== null && (
                    <p>
                      {locale === "pt"
                        ? `Intervalo habitual de ${match.cadence} dias. Na data escolhida terão passado ${match.elapsed} dias desde a última visita.`
                        : `Usually visits every ${match.cadence} days. At this slot, ${match.elapsed} days since the last visit.`}
                    </p>
                  )}
                  {member && service && (
                    <Modal
                      label={t("Preview email")}
                      title={
                        t("Offer appointment to") + " " + match.display_name
                      }
                    >
                      <RecoveryEmailForm
                        slug={slug}
                        enabled={emailEnabled}
                        slot={{
                          customer: match.id,
                          staff: member.id,
                          service: service.id,
                          start: slot.starts_at,
                        }}
                        message={offerMessage(
                          result.tenant.name,
                          service.name,
                          member.display_name,
                          slot.starts_at,
                          localeOrEnglish(result.tenant.public_locale),
                        )}
                      />
                    </Modal>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </details>
    );
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t("REVENUE RECOVERY")}</span>
          <h1>{t("Put released time back to work.")}</h1>
          <p>
            {t(
              "Match cancelled appointments to consented customer requests, with evidence from contact to outcome.",
            )}
          </p>
        </div>
        <Modal
          label={t("Add waitlist request")}
          title={t("Add a customer to the waitlist")}
          className="button primary"
          icon={<Plus size={16} />}
        >
          <WaitlistForm
            slug={slug}
            customers={result.customers}
            services={result.services}
            staff={result.staff}
          />
        </Modal>
      </div>

      <nav className="jump-links">
        <a className="button secondary" href="#openings">
          {t("Empty slots")} · {slots?.length ?? "—"}
        </a>
        <a className="button secondary" href="#matches">
          {t("Cancellation matches")} · {result.opportunities.length}
        </a>
        <a className="button secondary" href="#results">
          {pt ? "Resultados" : "Results"} · {result.summary.bookings_attributed}
        </a>
      </nav>

      <RecoveryDashboard
        data={result.dashboard}
        locale={locale}
        day={day}
        service={service?.id}
      />
      <h2 className="recovery-ledger-title">
        {locale === "pt"
          ? "Cancelamentos · vagas atuais e histórico total"
          : "Cancellations · current openings and all-time activity"}
      </h2>
      <section className="panel opportunity-summary" aria-label={t("Summary")}>
        <div>
          <CalendarClock size={20} />
          <span>{t("Open cancelled slots")}</span>
          <strong>{result.summary.open_slots}</strong>
        </div>
        <div>
          <UsersRound size={20} />
          <span>{t("Customer matches")}</span>
          <strong>{result.summary.matching_customers}</strong>
        </div>
        <div>
          <MailCheck size={20} />
          <span>{t("Recovery contacts")}</span>
          <strong>{result.summary.contacts_recorded}</strong>
        </div>
        <div>
          <CalendarCheck size={20} />
          <span>{t("Appointments attributed")}</span>
          <strong>{result.summary.bookings_attributed}</strong>
        </div>
      </section>

      <p className="field-help opportunity-guidance">
        {t(
          "Select a time to see up to three customers with email consent and no upcoming booking. Points reflect waitlist requests and visit patterns, not booking probability. Preview an email offer before sending.",
        )}
      </p>

      <section
        id="openings"
        className="panel empty-capacity"
        aria-label={t("Empty slots")}
      >
        <h2>{t("Empty slots")}</h2>
        {service && (
          <Link
            className="button secondary"
            href={
              "?" +
              new URLSearchParams({
                service: service.id,
                day,
                ...(typeof paramsQuery.month === "string"
                  ? { month: paramsQuery.month }
                  : {}),
                matched: matched ? "0" : "1",
              }) +
              "#openings"
            }
          >
            {matched
              ? pt
                ? "Mostrar todas"
                : "Show all slots"
              : pt
                ? "Apenas com sugestões"
                : "Matches only"}
          </Link>
        )}
        {matched &&
          slots &&
          !visibleSlots?.length &&
          !visibleReleased.length && (
            <p role="status">
              {pt
                ? "Sem sugestões para esta data."
                : "No matching customers for this date."}
            </p>
          )}
        {service ? (
          <>
            <form method="get" key={day + service.id}>
              {matched && <input type="hidden" name="matched" value="1" />}
              <input
                type="hidden"
                name="month"
                value={result.dashboard[0].month}
              />
              <label className="field">
                {t("Service")}
                <select name="service" defaultValue={service.id}>
                  {result.services.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                {t("Date")}
                <input
                  name="day"
                  type="date"
                  required
                  min={today}
                  max={lastDay}
                  defaultValue={day}
                />
              </label>
              <button type="submit" className="button primary">
                {t("Check availability")}
              </button>
            </form>
            <p className="field-help">
              {t(
                "One possible schedule, including cleanup time. Cancelled slots are excluded. Potential value assumes every slot fills at the current price.",
              )}
            </p>
            {!slots ? (
              <p role="alert">
                {t("Could not check availability. Please try again.")}
              </p>
            ) : slots.length === 0 ? (
              <p>{t("No empty slots for this service and date.")}</p>
            ) : (
              <>
                <h3>
                  {service.name} · {appointmentDate(slots[0].starts_at, locale)}
                </h3>
                <p>
                  {t("Empty slots")} · {slots.length} ·{" "}
                  <strong>
                    {money(slots.length * service.price_minor, locale)}
                  </strong>{" "}
                  {t("potential service value")}
                </p>
                {result.staff.map((member) => {
                  const times = (visibleSlots ?? []).filter(
                    (slot) => slot.staff_id === member.id,
                  );
                  return times.length ? (
                    <details
                      key={member.id}
                      open={times.some((slot) => slot.matches.length > 0)}
                    >
                      <summary>
                        {member.display_name} ({times.length})
                      </summary>
                      <ul>
                        {times.map((slot) => (
                          <li key={slot.starts_at}>{recommendations(slot)}</li>
                        ))}
                      </ul>
                    </details>
                  ) : null;
                })}
              </>
            )}
            {visibleReleased.length > 0 && (
              <>
                <h3>{t("Cancelled slots for this service and date")}</h3>
                <ul>
                  {visibleReleased.map((slot) => (
                    <li key={slot.staff_id + slot.starts_at}>
                      <strong>
                        {
                          result.staff.find(
                            (member) => member.id === slot.staff_id,
                          )?.display_name
                        }
                      </strong>
                      {recommendations(slot)}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        ) : (
          <p>{t("Add an active service to check availability.")}</p>
        )}
      </section>

      {result.history.length > 0 && (
        <section
          className="panel empty-capacity"
          aria-label={t("Recent email offers")}
        >
          <h2>{t("Recent email offers")}</h2>
          <p>
            {t("Provider acceptance does not confirm delivery or a booking.")}
          </p>
          <ul>
            {result.history.map((item) => (
              <li key={item.id}>
                <strong>
                  {item.display_name} · {item.service}
                </strong>
                <p>
                  {appointmentDate(item.starts_at, locale)} ·{" "}
                  {slotLabel(item.starts_at, locale)}
                </p>
                <p>
                  {item.booked
                    ? t("Booked via email link")
                    : statuses[item.state]}{" "}
                  · {appointmentDate(item.created_at, locale)} ·{" "}
                  {slotLabel(item.created_at, locale)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="recovery-section-heading">
        <div>
          <span className="eyebrow">{t("ACTION QUEUE")}</span>
          <h2 id="matches">{t("Cancellation matches")}</h2>
        </div>
        <span>{result.opportunities.length}</span>
      </div>
      <section
        className="opportunity-list"
        aria-label={t("Cancellation matches")}
      >
        {result.opportunities.length ? (
          result.opportunities.map((opportunity) => {
            const message =
              locale === "pt"
                ? `Olá ${opportunity.customer_name.split(" ")[0]}, surgiu uma vaga para ${opportunity.service_name} em ${appointmentDate(opportunity.starts_at, locale)} às ${slotLabel(opportunity.starts_at, locale)}. Responda se quiser reservar. — ${result.tenant.name}`
                : `Hi ${opportunity.customer_name.split(" ")[0]}, a ${opportunity.service_name} time opened on ${appointmentDate(opportunity.starts_at, locale)} at ${slotLabel(opportunity.starts_at, locale)}. Reply if you would like it. — ${result.tenant.name}`;
            return (
              <article
                className="panel recovery-opportunity"
                tabIndex={-1}
                id={`match-${opportunity.waitlist_entry_id}-${opportunity.source_appointment_id}`}
                key={`${opportunity.waitlist_entry_id}:${opportunity.source_appointment_id}`}
              >
                <div className="recovery-slot">
                  <span className="eyebrow">{t("RELEASED TIME")}</span>
                  <h2>{appointmentDate(opportunity.starts_at, locale)}</h2>
                  <strong>{slotLabel(opportunity.starts_at, locale)}</strong>
                  <p>
                    {opportunity.service_name} · {opportunity.staff_name}
                  </p>
                  <small>
                    {money(opportunity.price_minor, locale)}{" "}
                    {t("current service value")}
                  </small>
                </div>
                <div className="recovery-match">
                  <span className="eyebrow">{t("WAITLIST MATCH")}</span>
                  <h2>{opportunity.customer_name}</h2>
                  <p>{opportunity.customer_email}</p>
                  <small>{t(opportunity.match_reason)}</small>
                </div>
                <div className="opportunity-actions">
                  {opportunity.recovery_action_id ? (
                    <>
                      <p className="outreach-status">
                        {t("Recovery contact recorded")} ·{" "}
                        {opportunity.contacted_at
                          ? appointmentDate(opportunity.contacted_at, locale)
                          : ""}
                      </p>
                      <RecoveryBookingForm
                        slug={slug}
                        actionId={opportunity.recovery_action_id}
                        requestId={randomUUID()}
                      />
                    </>
                  ) : (
                    <Modal
                      label={t("Record contact")}
                      title={
                        locale === "pt"
                          ? `Contactar ${opportunity.customer_name}`
                          : `Contact ${opportunity.customer_name}`
                      }
                      icon={<MailCheck size={16} />}
                    >
                      <RecoveryContactForm
                        slug={slug}
                        entryId={opportunity.waitlist_entry_id}
                        sourceId={opportunity.source_appointment_id}
                        message={message}
                      />
                    </Modal>
                  )}
                </div>
              </article>
            );
          })
        ) : (
          <EmptyState icon={RefreshCw}>
            <h2>{t("No cancellation matches right now.")}</h2>
            <p>
              {t(
                "Future cancellations appear here when they match an active waitlist request.",
              )}
            </p>
          </EmptyState>
        )}
      </section>

      <div className="recovery-section-heading">
        <div>
          <span className="eyebrow">{t("WAITLIST")}</span>
          <h2>{t("Active customer requests")}</h2>
        </div>
        <span>{result.waitlist.length}</span>
      </div>
      <section
        className="recovery-waitlist"
        aria-label={t("Active customer requests")}
      >
        {result.waitlist.length ? (
          result.waitlist.map((entry) => (
            <article className="panel recovery-waitlist-card" key={entry.id}>
              <div>
                <h3>
                  {entry.customer?.display_name ?? t("Customer unavailable")}
                </h3>
                <p>{entry.service?.name ?? t("Service unavailable")}</p>
              </div>
              <div>
                <span>{t("Date window")}</span>
                <strong>
                  {entry.earliest_date} → {entry.latest_date}
                </strong>
              </div>
              <div>
                <span>{t("Team preference")}</span>
                <strong>
                  {entry.preferredStaff?.display_name ??
                    t("Any available team member")}
                </strong>
              </div>
              <CloseWaitlistForm slug={slug} entryId={entry.id} />
            </article>
          ))
        ) : (
          <p className="field-help">{t("No active waitlist requests.")}</p>
        )}
      </section>
    </>
  );
}
