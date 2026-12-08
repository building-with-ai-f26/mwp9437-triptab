import { nightsBetween, todayIso } from "./model";

/** What a trip needs for sorting into Now, Coming up and Past. */
export interface Dated {
  start_date: string;
  end_date: string;
}

export interface TripGroups<T extends Dated> {
  /** Today falls inside the trip, first to end first. */
  now: T[];
  /** Starts after today, soonest first. */
  upcoming: T[];
  /** Ended before today, most recent first. */
  past: T[];
}

/**
 * The home screen for a signed-in person (Mike's ask, 12/7): their trips sorted by where today
 * falls, so the one they want is the first thing they see. Dates are calendar days on this device.
 */
export function groupTrips<T extends Dated>(trips: T[], today: string = todayIso()): TripGroups<T> {
  const now: T[] = [];
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const t of trips) {
    if (t.end_date < today) past.push(t);
    else if (t.start_date > today) upcoming.push(t);
    else now.push(t);
  }
  now.sort((a, b) => a.end_date.localeCompare(b.end_date));
  upcoming.sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date));
  past.sort((a, b) => b.end_date.localeCompare(a.end_date) || b.start_date.localeCompare(a.start_date));
  return { now, upcoming, past };
}

/** "Day 3 of 7", "Last day" or "One day" for a trip under way. */
export function tripDayLabel(t: Dated, today: string = todayIso()): string {
  const total = nightsBetween(t.start_date, t.end_date) + 1;
  if (total === 1) return "Today";
  const day = nightsBetween(t.start_date, today) + 1;
  if (day >= total) return "Last day";
  return `Day ${day} of ${total}`;
}

/** "Tomorrow", "In 5 days", "In 3 weeks", "In 4 months" for a trip that hasn't started. */
export function startsIn(t: Dated, today: string = todayIso()): string {
  const days = nightsBetween(today, t.start_date);
  if (days <= 1) return "Tomorrow";
  if (days < 14) return `In ${days} days`;
  if (days < 60) return `In ${Math.round(days / 7)} weeks`;
  return `In ${Math.round(days / 30.4)} months`;
}
