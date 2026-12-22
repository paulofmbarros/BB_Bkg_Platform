import { EmptyState } from "@/components/feedback";
import { WorkspaceLink as Link } from "@/components/workspace-link";
import { z } from "zod";
import { CalendarDays, ArrowLeft, ArrowRight, Plus } from "lucide-react";
import { getCalendarBusiness } from "@/modules/businesses/queries";
import {
  addDays,
  appointmentDate,
  shopDate,
  slotLabel,
} from "@/modules/bookings/types";
import { publicShopUrl } from "@/modules/bookings/public-context";
import { money } from "@/lib/format";
import { AppointmentControls } from "@/components/appointment-controls";
import { localeOrEnglish, translator } from "@/i18n/locales";

type CustomerBrief = { display_name: string; email: string };
export default async function Calendar({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ day?: string; staff?: string }>;
}) {
  const { slug } = await params,
    search = await searchParams,
    b = await getCalendarBusiness(slug);
  const day = z.iso.date().safeParse(search.day).success
    ? search.day!
    : shopDate();
  const locale = b.supportMode
    ? "en"
    : localeOrEnglish(b.tenant.workspace_locale);
  const t = translator(locale);
  const { data, error } = b.supportMode
    ? await b.db
        .from("appointments")
        .select("*,staff_members(display_name)")
        .eq("tenant_id", b.tenant.id)
        .gte("starts_at", `${addDays(day, -1)}T23:00:00Z`)
        .lt("starts_at", `${addDays(day, 1)}T00:00:00Z`)
        .order("starts_at")
    : await b.db
        .from("appointments")
        .select("*,customers(display_name,email),staff_members(display_name)")
        .eq("tenant_id", b.tenant.id)
        .gte("starts_at", `${addDays(day, -1)}T23:00:00Z`)
        .lt("starts_at", `${addDays(day, 1)}T00:00:00Z`)
        .order("starts_at");
  if (error) throw new Error("Could not load your calendar.");
  const appointments = (data ?? []).filter(
    (a) =>
      shopDate(new Date(a.starts_at)) === day &&
      (!search.staff || a.staff_id === search.staff),
  );
  const confirmed = appointments.filter((a) => a.status === "confirmed");
  const domain = b.domains.find((d) => d.verified_at);
  const path = `/workspace/${slug}/calendar`;
  const dayLink = (offset: number) =>
    `${path}?${new URLSearchParams({ day: addDays(day, offset), ...(search.staff ? { staff: search.staff } : {}) })}`;
  const visibleStaff =
    b.role === "staff"
      ? b.staff.filter((s) => s.user_id === b.user.id)
      : b.staff;
  let nextDay = "";
  if (
    !appointments.length &&
    (!search.staff || visibleStaff.some((member) => member.id === search.staff))
  ) {
    // Lisbon midnight is 23:00 UTC in summer. Skip the remaining winter hour.
    let query = b.db
      .from("appointments")
      .select("starts_at")
      .eq("tenant_id", b.tenant.id)
      .eq("status", "confirmed")
      .gte("starts_at", day + "T23:00:00Z")
      .order("starts_at")
      .limit(1);
    if (search.staff) query = query.eq("staff_id", search.staff);
    let next = await query;
    if (next.data?.[0] && shopDate(new Date(next.data[0].starts_at)) === day)
      next = await query.gte("starts_at", addDays(day, 1) + "T00:00:00Z");
    if (next.error) throw new Error("Could not load upcoming visits.");
    if (next.data?.[0]) nextDay = shopDate(new Date(next.data[0].starts_at));
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t("TIME WELL SPENT")}</span>
          <h1>{t("Your day, in good hands.")}</h1>
          <p>
            {b.role === "staff"
              ? t("Your appointments and the people coming to see you.")
              : t("A clear view of who’s coming in and what’s next.")}
          </p>
        </div>
        {domain && b.role !== "staff" && !b.supportMode && (
          <a
            className="button primary"
            href={`${publicShopUrl(domain.hostname)}/book`}
            target="_blank"
            rel="noreferrer"
          >
            <Plus size={16} />
            {t("New appointment")}
          </a>
        )}
      </div>
      <section className="panel calendar-toolbar">
        <div className="calendar-date">
          <Link
            className="icon-button"
            href={dayLink(-1)}
            aria-label={t("Previous day")}
          >
            <ArrowLeft size={18} />
          </Link>
          <h2>{appointmentDate(`${day}T12:00:00Z`, locale)}</h2>
          <Link
            className="icon-button"
            href={dayLink(1)}
            aria-label={t("Next day")}
          >
            <ArrowRight size={18} />
          </Link>
        </div>
        <form className="calendar-filters">
          <label>
            {t("Date")}
            <input type="date" name="day" defaultValue={day} required />
          </label>
          <label>
            {t("Barber")}
            <select name="staff" defaultValue={search.staff ?? ""}>
              <option value="">
                {b.role === "staff" ? t("My schedule") : t("All barbers")}
              </option>
              {visibleStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.display_name}
                </option>
              ))}
            </select>
          </label>
          <button className="button secondary">{t("Show day")}</button>
          <Link className="text-link" href={path}>
            {t("Today")}
          </Link>
        </form>
      </section>
      <div className="calendar-summary">
        <span>
          <strong>{confirmed.length}</strong> {t("confirmed visits")}
        </span>
        <span>
          <strong>
            {money(
              confirmed.reduce((sum, a) => sum + a.price_minor, 0),
              locale,
            )}
          </strong>{" "}
          {t("scheduled value · unpaid")}
        </span>
        <span>{t("Portugal local time")}</span>
      </div>
      <section
        className="calendar-agenda"
        aria-label={t("Appointments for selected day")}
      >
        {appointments.length === 0 ? (
          <EmptyState icon={CalendarDays}>
            <h2>{t("A little room in the day.")}</h2>
            <p>{t("No appointments for this date and barber.")}</p>
            <p>{t("New bookings will appear here once confirmed.")}</p>
            <div className="jump-links">
              {nextDay && (
                <Link
                  className="button secondary"
                  href={
                    path +
                    "?" +
                    new URLSearchParams({
                      day: nextDay,
                      ...(search.staff ? { staff: search.staff } : {}),
                    })
                  }
                >
                  {locale === "pt"
                    ? "Próximo dia com marcações"
                    : "Next day with bookings"}{" "}
                  · {nextDay}
                </Link>
              )}
              {domain &&
                b.role !== "staff" &&
                !b.supportMode &&
                day >= shopDate() &&
                day <= addDays(shopDate(), 90) && (
                  <a
                    className="button primary"
                    href={
                      publicShopUrl(domain.hostname) +
                      "/book?" +
                      new URLSearchParams({
                        day,
                        ...(search.staff ? { staff: search.staff } : {}),
                      })
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {locale === "pt" ? "Marcar neste dia" : "Book on this date"}
                  </a>
                )}
            </div>
          </EmptyState>
        ) : (
          appointments.map((a) => (
            <article
              className={`panel appointment-card appointment-${a.status}`}
              tabIndex={-1}
              id={`visit-${a.id}`}
              key={a.id}
            >
              <div className="appointment-time">
                <strong>{slotLabel(a.starts_at, locale)}</strong>
                <span>
                  {t("to")} {slotLabel(a.ends_at, locale)}
                </span>
              </div>
              <div className="appointment-detail">
                <span className={`status-badge status-${a.status}`}>
                  {t(a.status.replace("_", " "))}
                </span>
                <h2>
                  {b.supportMode ? (
                    t("Customer details hidden")
                  ) : (
                    <Link
                      href={`/workspace/${slug}/customers/${a.customer_id}`}
                      prefetch={false}
                    >
                      {"customers" in a
                        ? (a.customers as CustomerBrief | null)?.display_name
                        : ""}
                    </Link>
                  )}
                </h2>
                <p>
                  {a.service_name} · {a.staff_members?.display_name}
                </p>
                {!b.supportMode && "customers" in a && (
                  <p className="field-help">
                    {(a.customers as CustomerBrief | null)?.email}
                  </p>
                )}
                <strong>{money(a.price_minor, locale)}</strong>
                {a.status === "confirmed" &&
                  b.role !== "staff" &&
                  !b.supportMode && (
                    <AppointmentControls
                      customer={
                        "customers" in a
                          ? ((a.customers as CustomerBrief | null)
                              ?.display_name ?? a.service_name)
                          : a.service_name
                      }
                      slug={slug}
                      id={a.id}
                      version={a.version}
                      service={a.service_id}
                      staff={a.staff_id}
                      startsAt={a.starts_at}
                      endsAt={a.ends_at}
                    />
                  )}
              </div>
            </article>
          ))
        )}
      </section>
      <p className="field-help">
        {t(
          "Changes to working hours apply to new bookings. Review existing appointments before adding leave or closures.",
        )}
      </p>
    </>
  );
}
