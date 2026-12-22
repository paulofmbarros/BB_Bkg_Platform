import { expect, it } from "vitest";
import {
  ledger,
  payment,
  day,
  eligible,
  type Account,
  type Invoice,
  type Plan,
} from "../../src/modules/billing/model";
const a = {
  tenant_id: "A",
  state: "active",
  enforce: true,
  overrides: {},
} as Account;
const i: Invoice = {
  id: "inv",
  currency: "eur",
  due: 5000,
  failed_at: null,
  retry_at: null,
  url: null,
  period_start: "2026-12-10",
  period_end: "2027-01-10",
  tenant_id: "A",
  status: "paid",
  paid: 5000,
  balance: 0,
  due_at: "2026-12-10",
  paid_at: "2027-01-01",
  adjustments: [{ id: "r", amount: 1000, at: "2027-02-01" }],
};
it("separates anniversary invoices, cash collection and refunds", () => {
  expect(ledger(a, [i], "2026-12").cash).toBe(0);
  expect(ledger(a, [i], "2027-01").cash).toBe(5000);
  expect(ledger(a, [i], "2027-02").cash).toBe(-1000);
  expect(day("2026-06-30T23:10:00Z")).toBe("2026-07-01");
});
it("keeps overdue balances visible alongside another settlement", () => {
  const open = { ...i, status: "open", balance: 1100 };
  const row = ledger(
    a,
    [i, open, { ...open, tenant_id: "B" }],
    "2026-12",
    Date.parse("2027-01-20"),
  );
  expect(row.status).toBe("Overdue");
  expect(row.overdue).toBe(1100);
  expect(payment({ ...open, status: "void" })).toBe("Void");
  expect(
    ledger(
      { ...a, subscription_id: "sub", period_start: i.due_at },
      [],
      "2026-12",
    ).status,
  ).toBe("Review");
});
it("applies access controls without penalizing a failed renewal", () => {
  const plan = { features: ["booking"] } as Plan;
  expect(eligible({ ...a, state: "past_due" }, plan, "booking")).toBe(true);
  expect(eligible({ ...a, state: "canceled" }, plan, "booking")).toBe(false);
  expect(
    eligible(
      { ...a, overrides: { booking: { enabled: false, until: "2000-01-01" } } },
      plan,
      "booking",
    ),
  ).toBe(true);
});
