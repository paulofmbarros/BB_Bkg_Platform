import { serviceMix, type MixRow } from "./performance";

export type MenuItem = {
  id: string;
  name: string;
  category: string;
  price_minor: number;
  duration_minutes: number;
};

export function detectServices(rows: MixRow[], menu: MenuItem[]) {
  const { services } = serviceMix(rows, "");
  const volume = new Map(services.map((s) => [s.id, s.completed]));
  const ranked = menu
    .map((s) => ({ ...s, visits: volume.get(s.id) ?? 0 }))
    .filter((s) => s.price_minor > 0 && s.duration_minutes > 0)
    .sort(
      (a, b) =>
        b.visits - a.visits ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );

  // Compare today's menu at the selected volume so a price already raised
  // after the reporting period does not trigger a stale recommendation.
  const reviews = ranked
    .filter((s) => s.visits >= 5)
    .flatMap((s) => {
      const peers = ranked.filter(
        (p) => p.id !== s.id && p.category === s.category && p.visits >= 5,
      );
      const minutes = peers.reduce(
        (n, p) => n + p.duration_minutes * p.visits,
        0,
      );
      if (!minutes) return [];
      const value = peers.reduce((n, p) => n + p.price_minor * p.visits, 0);
      const equivalent = Math.round((value * s.duration_minutes) / minutes);
      const increase = equivalent - s.price_minor;
      if (
        increase <= 0 ||
        s.price_minor * minutes * 10 > 9 * value * s.duration_minutes
      )
        return [];
      return [{ ...s, equivalent, potential: increase * s.visits }];
    })
    .sort((a, b) => b.potential - a.potential);
  return { popular: ranked.find((s) => s.visits > 0), review: reviews[0] };
}

export function bestOpening(
  days: { day: string; starts: string[] }[],
  price: number,
) {
  const best = days
    .filter((d) => d.starts.length)
    .sort(
      (a, b) => b.starts.length - a.starts.length || a.day.localeCompare(b.day),
    )[0];
  if (!best) return null;
  return {
    day: best.day,
    count: best.starts.length,
    potential: best.starts.length * price,
    first: best.starts.reduce((a, b) =>
      Date.parse(a) < Date.parse(b) ? a : b,
    ),
  };
}
