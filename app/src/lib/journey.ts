import { PARTS, type Item } from "./model";

/**
 * Travel and lodging in the order you live it (Mike's 11/29 review): flight to Chamonix, the
 * Chamonix stay, flight to Andorra, the Andorra stay, flight home. By day first. On the day a
 * stay starts, the flight, train or car that day comes before it, since you travel there and then
 * check in; a stay's check-in time, or a missing one, never puts it ahead of the trip there.
 * Then by clock time, then by part of the day.
 */
export function journeyOrder<T extends Pick<Item, "kind" | "day" | "part" | "start_time" | "created_at">>(items: T[]): T[] {
  const lodging = (i: T) => (i.kind === "stay" ? 1 : 0);
  return [...items].sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      lodging(a) - lodging(b) ||
      (a.start_time ?? "").localeCompare(b.start_time ?? "") ||
      PARTS.indexOf(a.part) - PARTS.indexOf(b.part) ||
      a.created_at.localeCompare(b.created_at),
  );
}
