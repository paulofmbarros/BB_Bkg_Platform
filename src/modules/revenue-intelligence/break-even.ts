import { z } from "zod";

const hundredths = z
  .string()
  .trim()
  .regex(/^\d{1,7}([.,]\d{1,2})?$/)
  .transform((value) => Math.round(Number(value.replace(",", ".")) * 100));
export const costInput = z.object({
  fixed_minor: hundredths,
  variable_bps: hundredths.pipe(z.number().max(9999)),
});
export type Costs = z.infer<typeof costInput>;

export function breakEven(
  costs: Costs,
  earned: number,
  completed: number,
  openDays: number,
) {
  const target = Math.ceil(
    (costs.fixed_minor * 10000) / (10000 - costs.variable_bps),
  );
  const gap = Math.max(0, target - earned);
  // Use the unrounded average ticket and round required visits up only once.
  const visits =
    gap === 0
      ? 0
      : earned && completed
        ? Math.ceil((gap * completed) / earned)
        : null;
  return {
    target,
    gap,
    progress: target ? earned / target : null,
    visits,
    perDay:
      visits === 0
        ? 0
        : visits !== null && openDays
          ? Math.ceil(visits / openDays)
          : null,
  };
}
