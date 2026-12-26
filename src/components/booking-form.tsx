"use client";
import { useEffect, useRef, useState } from "react";
import { VisitReview } from "./visit-review";
import {
  loadSlots,
  SlotAlternatives,
  type Alternatives,
} from "./slot-alternatives";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PublicShop } from "@/modules/businesses/public-shop";
import {
  addDays,
  shopDate,
  slotLabel,
  type Slot,
} from "@/modules/bookings/types";
import { money } from "@/lib/format";
import { useLocale, useTranslations } from "@/i18n/provider";

export function SlotPicker({
  service,
  staff,
  day,
  onDay,
  selected,
  onSelect,
  refresh = 0,
  api = "/api/booking",
  ...alternatives
}: {
  service: string;
  staff: string;
  day: string;
  onDay: (day: string) => void;
  selected: string;
  onSelect: (slot: string, end?: string, staffId?: string) => void;
  refresh?: number;
  api?: string;
} & Alternatives) {
  const t = useTranslations();
  const locale = useLocale();
  const ids =
    staff === "any"
      ? (alternatives.barbers?.map((b) => b.id).join(",") ?? "")
      : staff;
  const requestKey = JSON.stringify([service, ids, day, refresh, api]);
  const [result, setResult] = useState<{
    key: string;
    slots: (Slot & { barber: string })[];
    error: string;
  } | null>(null);
  const today = shopDate();
  const lastDay = addDays(today, 90);
  const validDay = !!day && day >= today && day <= lastDay;
  const loading =
    !!service && !!staff && validDay && result?.key !== requestKey;
  const slots = result?.key === requestKey ? result.slots : [];
  const error = result?.key === requestKey ? result.error : "";
  useEffect(() => {
    if (!service || !staff || !validDay) return;
    const controller = new AbortController();
    Promise.all(
      ids
        .split(",")
        .map(async (id) =>
          (await loadSlots(api, service, id, day, controller.signal)).map(
            (slot) => ({ ...slot, barber: id }),
          ),
        ),
    )
      .then((lists) => {
        const sorted = lists
          .flat()
          .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
        const slots = sorted.filter(
          (slot, i) => !i || slot.starts_at !== sorted[i - 1].starts_at,
        );
        if (!controller.signal.aborted)
          setResult({ key: requestKey, slots, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({
            key: requestKey,
            slots: [],
            error:
              error instanceof Error
                ? t(error.message)
                : t("Unable to load times."),
          });
      });
    return () => controller.abort();
  }, [ids, service, staff, day, refresh, api, requestKey, t, validDay]);
  const pt = locale === "pt";
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Lisbon",
    hour: "2-digit",
    minute: "2-digit",
  });
  const groups = Object.groupBy(slots, (slot) => {
    const h = Number(clock.format(new Date(slot.starts_at)).slice(0, 2));
    return h < 12
      ? pt
        ? "Manhã"
        : "Morning"
      : h < 18
        ? pt
          ? "Tarde"
          : "Afternoon"
        : pt
          ? "Noite"
          : "Evening";
  });
  const times = slots.map((slot) => clock.format(new Date(slot.starts_at)));
  const repeat = new Set(times).size !== times.length;
  return (
    <div className="slot-picker">
      <label className="field">
        {t("Date")}
        <input
          type="date"
          required
          value={day}
          min={today}
          max={lastDay}
          onChange={(e) => {
            onDay(e.target.value);
            onSelect("");
          }}
        />
      </label>
      <p className="field-help">
        {t("Times in Portugal · Book 30 minutes to 90 days ahead.")}
      </p>
      {loading ? (
        <p role="status">{t("Finding available times…")}</p>
      ) : error ? (
        <p role="alert" className="notice failure">
          {error}
        </p>
      ) : !service || !staff ? (
        <p>{t("Choose your service and barber first.")}</p>
      ) : !validDay ? (
        <p role="status">{t("Choose a service, barber and valid date.")}</p>
      ) : slots.length === 0 ? (
        <SlotAlternatives
          key={requestKey}
          {...alternatives}
          api={api}
          staff={staff}
          service={service}
          day={day}
          onDay={(d) => {
            onSelect("");
            onDay(d);
          }}
        />
      ) : (
        <fieldset className="slot-fieldset">
          <legend>{t("Available times")}</legend>
          {Object.entries(groups).map(([label, group]) => (
            <div key={label} className="time-group">
              <strong>{label}</strong>
              <div className="slot-grid">
                {group?.map((slot) => (
                  <button
                    key={slot.starts_at}
                    type="button"
                    className={`time-slot ${selected === slot.starts_at ? "selected" : ""}`}
                    aria-pressed={selected === slot.starts_at}
                    onClick={() =>
                      onSelect(slot.starts_at, slot.ends_at, slot.barber)
                    }
                  >
                    {repeat
                      ? slotLabel(slot.starts_at, locale)
                      : clock.format(new Date(slot.starts_at))}
                    {staff === "any" && (
                      <small>
                        {
                          alternatives.barbers?.find(
                            (b) => b.id === slot.barber,
                          )?.display_name
                        }
                      </small>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}{" "}
        </fieldset>
      )}
    </div>
  );
}
export function BookingForm({
  shop,
  initialDay,
  initialStaff,
  initialService = "",
}: {
  shop: PublicShop;
  initialDay?: string;
  initialStaff?: string;
  initialService?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [service, setService] = useState(
    shop.services.some((s) => s.id === initialService)
      ? initialService
      : (shop.staff
          .find((b) => b.id === initialStaff)
          ?.service_ids.find((id) =>
            shop.services.some((service) => service.id === id),
          ) ??
          shop.services[0]?.id ??
          ""),
  );
  const barbers = shop.staff.filter((s) => s.service_ids.includes(service));
  const [staff, setStaff] = useState(initialStaff ?? "");
  const [assigned, assign] = useState("");
  const preference =
    staff === "any" && barbers.length > 1
      ? "any"
      : barbers.some((s) => s.id === staff)
        ? staff
        : (barbers[0]?.id ?? "");
  const selectedStaff = preference === "any" ? assigned : preference;
  const [day, setDay] = useState(
      initialDay &&
        /^\d{4}-\d{2}-\d{2}$/.test(initialDay) &&
        initialDay >= shopDate() &&
        initialDay <= addDays(shopDate(), 90) &&
        Number.isFinite(Date.parse(initialDay)) &&
        shopDate(new Date(initialDay)) === initialDay
        ? initialDay
        : shopDate(),
    ),
    [start, setStart] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const attempt = useRef<{ signature: string; token: string } | null>(null);
  const selectedService = shop.services.find((s) => s.id === service);
  return (
    <form
      className="booking-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !start) return;
        const form = new FormData(event.currentTarget);
        const details = {
          action: "create",
          quote: {
            price_minor: selectedService?.price_minor,
            duration_minutes: selectedService?.duration_minutes,
          },
          service,
          staff: selectedStaff,
          start,
          name: String(form.get("name")),
          email: String(form.get("email")),
        };
        const signature = JSON.stringify(details);
        if (attempt.current?.signature !== signature)
          attempt.current = {
            signature,
            token: Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join(""),
          };
        const token = attempt.current.token;
        setBusy(true);
        setError("");
        try {
          const response = await fetch("/api/booking", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...details, token }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error);
          router.push(`/manage#${token}`);
        } catch (error) {
          setError(
            error instanceof Error
              ? t(error.message)
              : t("Couldn’t book. Please try again."),
          );
          setRefresh((n) => n + 1);
          setBusy(false);
        }
      }}
    >
      <div className="booking-step">
        <span className="eyebrow">{t("01 · YOUR VISIT")}</span>
        <label className="field">
          {t("Service")}
          <select
            value={service}
            onChange={(e) => {
              setService(e.target.value);
              setStart("");
            }}
          >
            {shop.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {money(s.price_minor, locale)} · {s.duration_minutes}{" "}
                min
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          {t("Barber")}
          <select
            value={preference}
            onChange={(e) => {
              setStaff(e.target.value);
              setStart("");
            }}
          >
            {barbers.length > 1 && (
              <option value="any">
                {locale === "pt"
                  ? "Qualquer barbeiro disponível"
                  : "Any available barber"}
              </option>
            )}
            {barbers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="booking-step">
        <span className="eyebrow">{t("02 · MAKE TIME FOR YOURSELF")}</span>
        <SlotPicker
          service={service}
          staff={preference}
          day={day}
          onDay={setDay}
          selected={start}
          onSelect={(start, _, id) => {
            setStart(start);
            assign(id ?? "");
          }}
          refresh={refresh}
          barbers={barbers}
          closed={shop.hours.some(
            (h) =>
              h.weekday === new Date(day + "T12:00Z").getUTCDay() && !h.enabled,
          )}
          onStaff={(id) => {
            setStart("");
            setStaff(id);
          }}
        />
      </div>
      <div className="booking-step">
        <span className="eyebrow">{t("03 · A FEW DETAILS")}</span>
        <label className="field">
          {t("Your name")}
          <input
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
          />
        </label>
        <label className="field">
          {t("Email address")}
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
          />
        </label>
        <p className="field-help">
          {t(
            "We use these details for your appointment. You are not signing up for marketing.",
          )}
        </p>
      </div>
      <div className="booking-summary">
        <VisitReview
          service={selectedService}
          barber={barbers.find((b) => b.id === selectedStaff)?.display_name}
          start={start}
        />
        {shop.protection_policy.enabled &&
        shop.protection_policy.deposit_rule !== "none" ? (
          <p>
            {shop.protection_policy.deposit_percent === 100
              ? shop.protection_policy.deposit_rule === "all"
                ? locale === "pt"
                  ? "Pagamento integral após a confirmação."
                  : "Full payment is required after confirmation."
                : locale === "pt"
                  ? "O histórico de comparência pode exigir pagamento integral."
                  : "Full payment may be required based on attendance history."
              : shop.protection_policy.deposit_rule === "all"
                ? locale === "pt"
                  ? `É necessário um depósito de ${money(Math.ceil(((selectedService?.price_minor ?? 0) * shop.protection_policy.deposit_percent) / 100), locale)} após a confirmação.`
                  : `A ${money(Math.ceil(((selectedService?.price_minor ?? 0) * shop.protection_policy.deposit_percent) / 100), locale)} deposit is required after confirmation.`
                : locale === "pt"
                  ? `Poderá ser necessário um depósito de ${shop.protection_policy.deposit_percent}% com base no histórico de comparência.`
                  : `A ${shop.protection_policy.deposit_percent}% deposit may be required based on prior attendance.`}{" "}
            {locale === "pt"
              ? `Os depósitos são reembolsáveis até ${shop.protection_policy.cancellation_window_hours} horas antes da marcação.`
              : `Deposits are refundable until ${shop.protection_policy.cancellation_window_hours} hours before the appointment.`}
          </p>
        ) : (
          <p>
            {t(
              "Pay at the shop. Cancel or reschedule free before your appointment starts using your private link.",
            )}
          </p>
        )}
        {shop.is_demo && (
          <p>
            {t(
              shop.protection_policy.enabled
                ? "Fictional shop: use made-up contact details. Deposit decisions are simulated; no payment is processed."
                : "Fictional shop: use made-up contact details. No email or payment is sent.",
            )}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="notice failure">
          {error}
        </p>
      )}
      <button className="button shop-button" disabled={busy || !start}>
        {t(busy ? "Booking your visit…" : "Confirm appointment")}
      </button>
      <Link href="/" className="text-link">
        {t("Back to the shop")}
      </Link>
    </form>
  );
}
