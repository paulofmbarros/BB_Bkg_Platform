import { z } from "zod";

const count = z.number().int().nonnegative();
export const performanceSchema = z.object({
  mix: z.array(
    z.object({
      staff_id: z.uuid(),
      staff: z.string(),
      service_id: z.uuid(),
      service: z.string(),
      prior: z.boolean(),
      completed: count,
      confirmed: count,
      cancelled: count,
      missed: count,
      value: count,
      seconds: z.number().nonnegative(),
    }),
  ),
});
export type MixRow = z.infer<typeof performanceSchema>["mix"][number];

export function outcomes(rows: MixRow[]) {
  let completed = 0,
    confirmed = 0,
    cancelled = 0,
    missed = 0,
    value = 0,
    seconds = 0;
  for (const row of rows) {
    completed += row.completed;
    confirmed += row.confirmed;
    cancelled += row.cancelled;
    missed += row.missed;
    value += row.value;
    seconds += row.seconds;
  }
  return {
    completed,
    confirmed,
    cancelled,
    missed,
    value,
    average: completed ? Math.round(value / completed) : null,
    perServiceHour: seconds ? Math.round((value * 3600) / seconds) : null,
    attendance: completed + missed ? completed / (completed + missed) : null,
  };
}

export function serviceMix(rows: MixRow[], staffId: string) {
  const filtered = rows.filter((r) => !staffId || r.staff_id === staffId);
  const current = filtered.filter((r) => !r.prior);
  const total = outcomes(current);
  const names = new Map(filtered.map((r) => [r.service_id, r.service]));
  const services = Array.from(names, ([id, name]) => {
    const service = outcomes(current.filter((r) => r.service_id === id));
    const previous = outcomes(
      filtered.filter((r) => r.prior && r.service_id === id),
    );
    return {
      id,
      name,
      ...service,
      previous,
      volumeShare: total.completed ? service.completed / total.completed : null,
      valueShare: total.value ? service.value / total.value : null,
    };
  }).sort(
    (a, b) =>
      b.value - a.value ||
      b.completed - a.completed ||
      a.name.localeCompare(b.name),
  );
  return { services, total };
}
