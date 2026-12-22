import { expect, it } from "vitest";
import {
  serviceMix,
  outcomes,
} from "../../src/modules/revenue-intelligence/performance";
import { capacityReport } from "../../src/modules/revenue-intelligence/model";
const cut = {
  staff_id: "30000000-0000-4000-8000-000000000001",
  staff: "Rafael",
  service_id: "10000000-0000-4000-8000-000000000001",
  service: "Cut",
  completed: 2,
  confirmed: 3,
  missed: 1,
  cancelled: 4,
  seconds: 3600,
  value: 6000,
  prior: false,
};
const shave = {
  ...cut,
  service: "Shave",
  service_id: "10000000-0000-4000-8000-000000000002",
  completed: 1,
  value: 2000,
  seconds: 1200,
};
const other = {
  ...cut,
  staff: "Miguel",
  staff_id: "30000000-0000-4000-8000-000000000002",
  completed: 1,
  value: 2000,
  seconds: 1800,
};
it("computes weighted shares across staff and recalculates both denominators for one person", () => {
  const rows = [cut, shave, other, { ...other, prior: true }];
  const shop = serviceMix(rows, "");
  expect(shop.total).toMatchObject({
    completed: 4,
    value: 10000,
    average: 2500,
  });
  expect(shop.services[0]).toMatchObject({
    name: "Cut",
    volumeShare: 0.75,
    valueShare: 0.8,
    previous: { completed: 1, value: 2000 },
  });
  const personal = serviceMix(rows, cut.staff_id);
  expect(personal.services[0]).toMatchObject({
    volumeShare: 2 / 3,
    valueShare: 0.75,
    previous: { completed: 0 },
  });
  expect(personal.total).toMatchObject({ average: 2667, perServiceHour: 6000 });
  expect(outcomes([cut]).attendance).toBeCloseTo(2 / 3);
});
it("distinguishes complimentary visits from missing outcomes", () => {
  const free = serviceMix([{ ...cut, value: 0 }], "");
  expect(free.services[0]).toMatchObject({
    average: 0,
    volumeShare: 1,
    valueShare: null,
  });
  expect(outcomes([])).toMatchObject({
    average: null,
    attendance: null,
    perServiceHour: null,
  });
});
it("retains missed visits for staff without shifts and isolates previous results", () => {
  const report = capacityReport({
    start: "2032-01-05",
    end: "2032-01-05",
    previous: "2032-01-04",
    rows: [],
    demand: [],
    mix: [
      { ...cut, completed: 0, seconds: 0, value: 0 },
      { ...cut, prior: true },
    ],
  });
  expect(report.team[0]).toMatchObject({
    utilization: null,
    performance: { attendance: 0, missed: 1 },
    previous: { completed: 2, value: 6000 },
  });
});
