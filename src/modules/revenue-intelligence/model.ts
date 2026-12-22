import { outcomes, performanceSchema } from "./performance";
import { z } from "zod";
import { addDays } from "../bookings/types";

const amount = z.number().nonnegative();
const row = z.object({
  d: z.iso.date(),
  id: z.uuid(),
  display_name: z.string(),
  available: amount,
  booked: amount,
  scheduled: amount,
  earned: amount.int(),
  pending: amount.int(),
});
type Row = z.infer<typeof row>;
const demandCell = z.object({
  weekday: z.number().int().min(1).max(7),
  hr: z.number().int().min(0).max(23),
  bookings: amount.int(),
  available: amount,
  booked: amount,
  open_days: amount.int(),
});
export type DemandCell = z.infer<typeof demandCell>;

export const capacitySchema = z.object({
  start: z.iso.date(),
  end: z.iso.date(),
  previous: z.iso.date(),
  rows: row.array(),
  demand: demandCell.array(),
});

// Aggregate staff-seconds first. A short shift must not carry the same
// weight as a full day when computing the shop's rates.
export function totals(rows: Row[]) {
  let available = 0,
    booked = 0,
    earned = 0,
    pending = 0,
    scheduled = 0;
  for (const r of rows) {
    available += r.available;
    booked += r.booked;
    earned += r.earned;
    pending += r.pending;
    scheduled += r.scheduled;
  }
  return {
    available,
    booked,
    earned,
    pending,
    unused: Math.max(0, available - booked),
    outside: Math.max(0, scheduled - booked),
    utilization: available ? booked / available : null,
    perHour: available ? Math.round((earned * 3600) / available) : null,
  };
}

export function capacityReport(value: unknown) {
  const { start, end, previous, rows, demand } = capacitySchema.parse(value);
  const { mix } = performanceSchema.parse(value);
  const selected = rows.filter((r) => r.d >= start);
  const names = new Map(selected.map((r) => [r.id, r.display_name]));
  for (const item of mix) names.set(item.staff_id, item.staff);
  const team = Array.from(names, ([id, name]) => ({
    id,
    name,
    ...totals(selected.filter((r) => r.id === id)),
    performance: outcomes(mix.filter((r) => r.staff_id === id && !r.prior)),
    previous: outcomes(mix.filter((r) => r.staff_id === id && r.prior)),
    previousCapacity: totals(rows.filter((r) => r.id === id && r.d < start)),
  })).sort((a, b) => a.name.localeCompare(b.name));
  const days = [];
  for (let day = start; day <= end; day = addDays(day, 1)) {
    days.push({ day, ...totals(selected.filter((r) => r.d === day)) });
  }
  return {
    start,
    end,
    previous,
    team,
    mix,
    days,
    demand,
    current: totals(selected),
    prior: totals(rows.filter((r) => r.d < start)),
  };
}
