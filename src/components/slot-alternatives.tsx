"use client";
import { useEffect, useState } from "react";
import {
  addDays,
  appointmentDate,
  shopDate,
  slotSchema,
  slotLabel,
} from "@/modules/bookings/types";
import { useLocale } from "@/i18n/provider";

export async function loadSlots(
  api: string,
  service: string,
  staff: string,
  day: string,
  signal: AbortSignal,
) {
  const response = await fetch(
    `${api}?${new URLSearchParams({ service, staff, day })}`,
    { signal },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return slotSchema
    .array()
    .parse(data)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}
export type Alternatives = {
  barbers?: { id: string; display_name: string }[];
  onStaff?: (id: string) => void;
  closed?: boolean;
};
type Suggestion = { start: string; staff: string; day: string };
export function SlotAlternatives({
  api,
  day,
  service,
  staff,
  closed,
  barbers,
  onStaff,
  onDay,
}: {
  api: string;
  day: string;
  service: string;
  staff: string;
  onDay: (day: string) => void;
} & Alternatives) {
  const locale = useLocale(),
    pt = locale === "pt";
  const [next, setNext] = useState<Suggestion | null>();
  const [other, setOther] = useState<Suggestion | null>();
  const [failed, setFailed] = useState(false);
  const ids =
    closed && staff !== "any"
      ? ""
      : (barbers
          ?.filter((b) => b.id !== staff)
          .map((b) => b.id)
          .join(",") ?? "");
  const last = addDays(shopDate(), 90);
  useEffect(() => {
    const controller = new AbortController();
    async function search(
      options: { day: string; staff: string }[],
      set: (s: Suggestion | null) => void,
    ) {
      try {
        for (const choice of options) {
          const [first] = await loadSlots(
            api,
            service,
            choice.staff,
            choice.day,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          if (first) {
            set({ ...choice, start: first.starts_at });
            return;
          }
        }
        set(null);
      } catch {
        if (!controller.signal.aborted) {
          setFailed(true);
          set(null);
        }
      }
    }
    void search(
      Array.from({ length: 7 }, (_, i) => ({
        day: addDays(day, i + 1),
        staff,
      }))
        .filter((d) => d.day <= last)
        .flatMap((d) =>
          staff === "any"
            ? ids.split(",").map((id) => ({ ...d, staff: id }))
            : [d],
        ),
      setNext,
    );
    void search(
      ids && staff !== "any"
        ? ids.split(",").map((staff) => ({ day, staff }))
        : [],
      setOther,
    );
    return () => controller.abort();
  }, [api, service, day, staff, ids, last]);
  return (
    <div className="slot-alternatives">
      <div role="status">
        {closed
          ? pt
            ? "Encerrado neste dia da semana."
            : "The shop is closed on this weekday."
          : pt
            ? "Sem horários disponíveis nesta data para este profissional."
            : "No times available for this barber on this date."}
        {next === undefined || other === undefined ? (
          <p>{pt ? "A procurar alternativas…" : "Checking alternatives…"}</p>
        ) : failed ? (
          <p>
            {pt
              ? "Não foi possível verificar todas as alternativas."
              : "Some alternatives could not be checked."}
          </p>
        ) : !next && !other ? (
          <p>
            {pt
              ? "Experimente outra data dentro do prazo de marcação."
              : "Try another date within the booking window."}
          </p>
        ) : null}
      </div>
      {next && (
        <button
          type="button"
          className="button secondary"
          onClick={() => onDay(next.day)}
        >
          {pt ? "Ver próxima data" : "Show next date"} ·{" "}
          {appointmentDate(next.start, locale)} ·{" "}
          {slotLabel(next.start, locale)}
        </button>
      )}
      {other && onStaff && (
        <button
          type="button"
          className="button secondary"
          onClick={() => onStaff(other.staff)}
        >
          {pt ? "Ver horários de" : "Show times for"}{" "}
          {barbers?.find((b) => b.id === other.staff)?.display_name} ·{" "}
          {slotLabel(other.start, locale)}
        </button>
      )}
    </div>
  );
}
