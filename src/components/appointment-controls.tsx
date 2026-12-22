"use client";
import { Notice } from "@/components/feedback";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { changeAppointment } from "@/modules/bookings/actions";
import { shopDate, slotLabel, appointmentDate } from "@/modules/bookings/types";
import { RescheduleReview } from "./visit-review";
import type { Slot } from "@/modules/bookings/types";
import { SlotPicker } from "./booking-form";
import { useLocale, useTranslations } from "@/i18n/provider";
export function AppointmentControls({
  customer,
  slug,
  id,
  version,
  service,
  staff,
  startsAt,
  endsAt,
}: {
  customer: string;
  slug: string;
  id: string;
  version: number;
  service: string;
  staff: string;
  startsAt: string;
  endsAt: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const confirmVisit = (question: string) =>
    window.confirm(
      [
        question,
        customer,
        appointmentDate(startsAt, locale),
        slotLabel(startsAt, locale),
      ].join("\n"),
    );
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [ok, setOk] = useState(false),
    [editing, setEditing] = useState(false),
    [day, setDay] = useState(shopDate()),
    [proposed, setProposed] = useState<Slot | null>(null);
  const start = proposed?.starts_at ?? "";
  async function change(action: string) {
    setBusy(true);
    setNotice("");
    try {
      const result = await changeAppointment(slug, {
        id,
        version,
        action,
        ...(action === "reschedule" ? { start } : {}),
      });
      setOk(result.ok);
      setNotice(t(result.message));
      if (result.ok) {
        setEditing(false);
        router.refresh();
      }
    } catch {
      setOk(false);
      setNotice(t("Couldn’t save the change. Reload and try again."));
    } finally {
      setBusy(false);
    }
  }
  const future = new Date(startsAt) > new Date();
  return (
    <div className="appointment-controls">
      {notice && <Notice ok={ok}>{notice}</Notice>}
      <div className="booking-actions">
        {future ? (
          <>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setDay(shopDate(new Date(startsAt)));
                setProposed(null);
                setEditing(!editing);
              }}
            >
              {t("Reschedule")}
            </button>
            <button
              disabled={busy}
              className="button secondary danger-text"
              onClick={() => {
                if (
                  confirmVisit(
                    t("Cancel this appointment and release the time?"),
                  )
                )
                  void change("cancel");
              }}
            >
              {t("Cancel")}
            </button>
          </>
        ) : (
          <>
            <button
              disabled={busy || new Date(endsAt) > new Date()}
              className="button secondary"
              onClick={() => {
                if (
                  confirmVisit(
                    locale === "pt"
                      ? "Marcar como concluída?"
                      : "Mark this visit completed?",
                  )
                )
                  void change("complete");
              }}
            >
              {t("Mark completed")}
            </button>
            <button
              disabled={busy}
              className="button secondary"
              onClick={() => {
                if (confirmVisit(t("Mark this customer as a no-show?")))
                  void change("no_show");
              }}
            >
              {t("Mark no-show")}
            </button>
          </>
        )}
      </div>
      {editing && (
        <div className="booking-step">
          <SlotPicker
            api={`/api/workspace/${slug}/slots`}
            service={service}
            staff={staff}
            day={day}
            onDay={setDay}
            selected={start}
            onSelect={(starts_at, ends_at) =>
              setProposed(ends_at ? { starts_at, ends_at } : null)
            }
          />
          <RescheduleReview
            original={{ starts_at: startsAt, ends_at: endsAt }}
            proposed={proposed}
          />
          <button
            className="button primary"
            disabled={!start || busy}
            onClick={() => void change("reschedule")}
          >
            {t("Save new time")}
          </button>
        </div>
      )}
    </div>
  );
}
