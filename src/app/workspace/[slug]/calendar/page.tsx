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
          <div className="panel calendar-empty">
            <CalendarDays size={34} />
            <h2>{t("A little room in the day.")}</h2>
            <p>{t("No appointments for this date and barber.")}</p>
            <p>{t("New bookings will appear here once confirmed.")}</p>
          </div>
        ) : (
          appointments.map((a) => (
            <article
              className={`panel appointment-card appointment-${a.status}`}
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
