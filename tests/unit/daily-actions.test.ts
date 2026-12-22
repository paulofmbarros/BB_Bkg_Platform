import { it, expect } from "vitest";
import {
  dailyActions,
  type DailySignals,
} from "../../src/modules/businesses/daily-actions";

const empty: DailySignals = {
  protection: null,
  release: null,
  outcome: null,
  refund: null,
  incomplete: false,
};
const none = { count: 0, potential_value_minor: 0 };
const visit = {
  starts_at: "2026-07-12T10:00:00Z",
  service_name: "Cut",
  appointment_id: "one",
  deposit_state: "pending",
  reminder_state: "due",
  deposit_required_minor: 1500,
  deposit_paid_minor: 800,
  deposit_refunded_minor: 300,
};
const match = {
  starts_at: "2026-07-12T10:15:00Z",
  service_name: "Trim",
  source_appointment_id: "two",
  waitlist_entry_id: "list",
  price_minor: 2500,
};

it("uses the waitlist cutoff and combines deposit and reminder work", () => {
  const items = dailyActions(
    { ...empty, protection: visit, release: match },
    none,
    "en",
  );
  expect(items.map((i) => i.path)).toEqual([
    "/revenue-recovery#match-list-two",
    "/revenue-protection#visit-one",
  ]);
  expect(items[1].detail).toContain("Reminder due · Deposit due €10");
  expect(items[0].detail).toContain("€25 potential value");
  expect(
    dailyActions(
      {
        ...empty,
        protection: visit,
        release: { ...match, starts_at: "2026-07-12T11:00:00Z" },
      },
      none,
      "en",
    )[0].path,
  ).toContain("protection");
});

it("links to the correct Lisbon date and prioritizes outstanding refunds", () => {
  const items = dailyActions(
    {
      ...empty,
      refund: { ...visit, deposit_state: "refund_due" },
      outcome: {
        id: "past",
        starts_at: "2026-07-11T23:15:00Z",
        service_name: "Trim",
      },
    },
    { count: 2, potential_value_minor: 4500 },
    "en",
  );
  expect(items.map((i) => i.path)).toEqual([
    "/revenue-protection#visit-one",
    "/calendar?day=2026-07-12#visit-past",
    "/opportunities/rebooking",
  ]);
  expect(items[0].detail).toContain("€5");
  expect(items[2].detail).toContain("€45 potential value");
});

it("omits resolved work and translates action labels", () => {
  expect(dailyActions(empty, none, "en")).toEqual([]);
  expect(
    dailyActions(
      {
        ...empty,
        protection: { ...visit, deposit_state: "paid", reminder_state: "sent" },
      },
      none,
      "en",
    ),
  ).toEqual([]);
  expect(dailyActions({ ...empty, release: match }, none, "pt")[0].label).toBe(
    "Rever pedido em lista de espera",
  );
});
