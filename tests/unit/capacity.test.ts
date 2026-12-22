import { expect, it } from "vitest";
import {
  capacityReport,
  totals,
} from "../../src/modules/revenue-intelligence/model";
const row = {
  id: "30000000-0000-4000-8000-000000000001",
  display_name: "Rafael",
  d: "2026-12-21",
  available: 28800,
  booked: 25200,
  scheduled: 25200,
  earned: 35000,
  pending: 0,
};
it("computes hourly value from completed services and all available staff hours", () => {
  const data = totals([
    row,
    { ...row, booked: 18000, scheduled: 18000, earned: 25000 },
    { ...row, booked: 14400, scheduled: 14400, earned: 20000 },
  ]);
  expect(data.utilization).toBeCloseTo(2 / 3);
  expect(data.unused).toBe(28800);
  expect(data.perHour).toBe(3333);
});
it("weights unequal shifts, separates pending value and reports out-of-hours time", () => {
  const result = totals([
    row,
    {
      ...row,
      available: 7200,
      booked: 0,
      scheduled: 1800,
      earned: 0,
      pending: 5000,
    },
  ]);
  expect(result.utilization).toBe(0.7);
  expect(result.perHour).toBe(3500);
  expect(result.outside).toBe(1800);
});
it("preserves closed days and isolates the preceding period", () => {
  const report = capacityReport({
    demand: [],
    mix: [],
    start: row.d,
    end: "2026-12-27",
    previous: "2026-12-14",
    rows: [row, { ...row, d: "2026-12-20", earned: 0 }],
  });
  expect(report.current.earned).toBe(35000);
  expect(report.prior.perHour).toBe(0);
  expect(report.team).toHaveLength(1);
  expect(report.days).toHaveLength(7);
  expect(report.days[6]).toMatchObject({
    available: 0,
    utilization: null,
    perHour: null,
  });
});
