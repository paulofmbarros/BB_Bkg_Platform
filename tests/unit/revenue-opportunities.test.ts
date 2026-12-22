import { expect, it } from "vitest";
import {
  bestOpening,
  detectServices,
} from "../../src/modules/revenue-intelligence/opportunities";
const cut = {
  id: "cut",
  name: "Cut",
  price_minor: 1800,
  duration_minutes: 30,
  category: "Hair",
};
const style = {
  ...cut,
  id: "style",
  name: "Style",
  price_minor: 4000,
  duration_minutes: 60,
};
const menu = [cut, style];
function row(service_id: string, completed: number, prior = false) {
  return {
    service_id,
    completed,
    prior,
    staff_id: "a",
    staff: "A",
    service: service_id,
    confirmed: 20,
    missed: 4,
    cancelled: 10,
    seconds: 0,
    value: 0,
  };
}
it("includes a ten percent hourly gap at five visits and uses current prices", () => {
  const rows = [row("cut", 5), row("style", 5)];
  expect(detectServices(rows, menu).review).toMatchObject({
    id: "cut",
    equivalent: 2000,
    potential: 1000,
  });
  expect(
    detectServices(rows, [{ ...cut, price_minor: 1801 }, style]).review,
  ).toBeUndefined();
  expect(
    detectServices(rows, [cut, { ...style, category: "Other" }]).review,
  ).toBeUndefined();
});
it("excludes prior, free and inactive services and ignores small peer samples", () => {
  const rows = [
    row("cut", 3),
    row("cut", 3),
    row("style", 4),
    row("style", 50, true),
    row("inactive", 80),
  ];
  expect(detectServices(rows, menu).popular?.id).toBe("cut");
  expect(detectServices(rows, menu).review).toBeUndefined();
  expect(
    detectServices(rows, [{ ...cut, price_minor: 0 }, style]).popular?.id,
  ).toBe("style");
  expect(detectServices([row("cut", 0)], menu).popular).toBeUndefined();
});
it("weights peer prices by service minutes at observed volume", () => {
  const longer = {
    ...style,
    id: "long",
    duration_minutes: 120,
    price_minor: 10000,
  };
  const result = detectServices(
    [row("cut", 10), row("style", 10), row("long", 5)],
    [...menu, longer],
  );
  // Style's peers earn €680 in 15 hours. Matching €45.33 for ten
  // visits adds €53.30, more than the cut's €45 opportunity.
  expect(result.review).toMatchObject({
    id: "style",
    equivalent: 4533,
    potential: 5330,
  });
});
it("picks one day, breaking ties by earliest date and respecting timezone offsets", () => {
  const starts = ["2026-10-25T01:15:00Z", "2026-10-25T01:45:00+01:00"];
  expect(
    bestOpening(
      [
        { day: "2026-10-26", starts: starts.map((s) => s.replace("25", "26")) },
        { day: "2026-10-25", starts },
      ],
      1800,
    ),
  ).toEqual({ day: "2026-10-25", count: 2, potential: 3600, first: starts[1] });
  expect(bestOpening([{ day: "2026-10-24", starts: [] }], 1800)).toBeNull();
});
