import { expect, it } from "vitest";
import {
  breakEven,
  costInput,
} from "../../src/modules/revenue-intelligence/break-even";
it("accepts Portuguese amounts and rejects invalid margins and costs", () => {
  expect(
    costInput.parse({ fixed_minor: "2400,50", variable_bps: "20.01" }),
  ).toEqual({ fixed_minor: 240050, variable_bps: 2001 });
  for (const [fixed_minor, variable_bps] of [
    ["-1", "0"],
    ["", "0"],
    ["1", "100"],
    ["1", "0.001"],
  ])
    expect(costInput.safeParse({ fixed_minor, variable_bps }).success).toBe(
      false,
    );
});
it("covers variable costs and rounds up daily appointments", () => {
  expect(
    breakEven({ fixed_minor: 240000, variable_bps: 2000 }, 180000, 60, 9),
  ).toEqual({
    target: 300000,
    gap: 120000,
    progress: 0.6,
    visits: 40,
    perDay: 5,
  });
});
it("handles no sales, closed months, and zero targets", () => {
  const costs = { fixed_minor: 100, variable_bps: 1000 };
  expect(breakEven(costs, 0, 2, 3)).toMatchObject({
    target: 112,
    visits: null,
    perDay: null,
  });
  expect(breakEven(costs, 50, 1, 0)).toMatchObject({ visits: 2, perDay: null });
  expect(breakEven({ ...costs, fixed_minor: 0 }, 10, 1, 0)).toMatchObject({
    progress: null,
    gap: 0,
    perDay: 0,
  });
  expect(breakEven(costs, 200, 1, 3)).toMatchObject({
    gap: 0,
    visits: 0,
    perDay: 0,
  });
});
