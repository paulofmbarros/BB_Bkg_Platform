"use client";
import { useLocale } from "@/i18n/provider";
import { shopDate, slotLabel, type Slot } from "@/modules/bookings/types";
import { money } from "@/lib/format";

function TimeRange({ starts_at, ends_at }: Slot) {
  const locale = useLocale();
  const date = new Intl.DateTimeFormat(locale === "pt" ? "pt-PT" : "en-GB", {
    dateStyle: "full",
    timeZone: "Europe/Lisbon",
  }).format(new Date(starts_at));
  return (
    <span>
      {date} · {slotLabel(starts_at, locale)} – {slotLabel(ends_at, locale)}
    </span>
  );
}

export function RescheduleReview({
  original,
  proposed,
}: {
  original: Slot;
  proposed: Slot | null;
}) {
  const pt = useLocale() === "pt";
  const changed =
    proposed &&
    shopDate(new Date(original.starts_at)) !==
      shopDate(new Date(proposed.starts_at));
  return (
    <div className="visit-review" aria-live="polite" aria-atomic="true">
      <div>
        <strong>{pt ? "Marcação atual" : "Current appointment"}</strong>
        <TimeRange {...original} />
      </div>
      {proposed && (
        <div>
          <strong>{pt ? "Novo horário" : "Proposed appointment"}</strong>
          <TimeRange {...proposed} />
        </div>
      )}
      {changed && (
        <strong>
          {pt
            ? "Atenção — a data da marcação vai mudar."
            : "The appointment date will change."}
        </strong>
      )}
    </div>
  );
}

export function VisitReview({
  service,
  barber,
  start,
}: {
  service:
    { name: string; price_minor: number; duration_minutes: number } | undefined;
  barber?: string;
  start: string;
}) {
  const locale = useLocale();
  if (!service) return null;
  return (
    <div aria-live="polite" aria-atomic="true">
      <strong>
        {service.name} · {money(service.price_minor, locale)}
      </strong>
      <p>
        {barber} · {service.duration_minutes} min
      </p>
      <p>
        {start ? (
          <TimeRange
            starts_at={start}
            ends_at={new Date(
              Date.parse(start) + service.duration_minutes * 60000,
            ).toISOString()}
          />
        ) : locale === "pt" ? (
          "Escolha uma hora disponível para continuar."
        ) : (
          "Choose an available time to continue."
        )}
      </p>
    </div>
  );
}
