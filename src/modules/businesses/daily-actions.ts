import { appointmentDate, shopDate, slotLabel } from "../bookings/types";
import { money } from "../../lib/format";

type Visit = { starts_at: string; service_name: string };
type Protection = Visit & {
  appointment_id: string;
  deposit_state: string;
  reminder_state: string;
  deposit_required_minor: number;
  deposit_paid_minor: number;
  deposit_refunded_minor: number;
};
type Release = Visit & {
  source_appointment_id: string;
  waitlist_entry_id: string;
  price_minor: number;
};
export type DailySignals = {
  protection: Protection | null;
  release: Release | null;
  outcome: (Visit & { id: string }) | null;
  refund: Protection | null;
  incomplete: boolean;
};
type Rebooking = { count: number; potential_value_minor: number };

export function dailyActions(
  signals: DailySignals,
  rebooking: Rebooking,
  locale: "en" | "pt",
) {
  const pt = locale === "pt";
  const actions: {
    label: string;
    detail: string;
    path: string;
    priority: number;
  }[] = [];
  const { protection, release, outcome, refund } = signals;
  const describe = (v: Visit) =>
    [
      v.service_name,
      appointmentDate(v.starts_at, locale),
      slotLabel(v.starts_at, locale),
    ].join(" · ");
  const price = (v: number) => money(v, locale);
  const balance = (v: Protection) =>
    Math.max(0, v.deposit_paid_minor - v.deposit_refunded_minor);
  if (protection) {
    const tasks = [];
    if (protection.reminder_state === "due")
      tasks.push(pt ? "Lembrete em falta" : "Reminder due");
    if (protection.deposit_state === "pending")
      tasks.push(
        (pt ? "Sinal em falta" : "Deposit due") +
          " " +
          price(
            Math.max(
              0,
              protection.deposit_required_minor - balance(protection),
            ),
          ),
      );
    if (tasks.length)
      actions.push({
        label: pt ? "Rever marcação" : "Review upcoming booking",
        detail: [describe(protection), ...tasks].join(" · "),
        path: "/revenue-protection#visit-" + protection.appointment_id,
        priority: Date.parse(protection.starts_at),
      });
  }
  if (release)
    actions.push({
      label: pt ? "Rever pedido em lista de espera" : "Review waitlist match",
      detail:
        describe(release) +
        " · " +
        price(release.price_minor) +
        (pt ? " potenciais" : " potential value"),
      path:
        "/revenue-recovery#match-" +
        release.waitlist_entry_id +
        "-" +
        release.source_appointment_id,
      priority: Date.parse(release.starts_at) - 30 * 60000,
    });
  actions.sort((a, b) => a.priority - b.priority);
  if (refund)
    actions.push({
      label: pt ? "Verificar reembolso" : "Review refund due",
      detail: describe(refund) + " · " + price(balance(refund)),
      path: "/revenue-protection#visit-" + refund.appointment_id,
      priority: Infinity,
    });
  if (outcome)
    actions.push({
      label: pt ? "Registar resultado da visita" : "Record visit outcome",
      detail: describe(outcome),
      path:
        "/calendar?day=" +
        shopDate(new Date(outcome.starts_at)) +
        "#visit-" +
        outcome.id,
      priority: Infinity,
    });
  if (rebooking.count)
    actions.push({
      label: pt ? "Rever remarcações" : "Review rebooking list",
      detail:
        (pt
          ? "Clientes sem próxima marcação"
          : "Customers without a next visit") +
        " · " +
        rebooking.count +
        " · " +
        price(rebooking.potential_value_minor) +
        (pt ? " potenciais" : " potential value"),
      path: "/opportunities/rebooking",
      priority: Infinity,
    });
  return actions;
}
