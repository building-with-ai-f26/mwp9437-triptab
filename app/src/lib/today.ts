/**
 * The Today view (12/24): while a trip is on, what's happening now and what's next.
 *
 * Everything compares wall clocks. A plan's times are local to where it is, and a phone shows local
 * time wherever it is, so the two match on the ground without knowing any time zone. The one gap is
 * in the air: a flight west can read as landed until the phone picks up the new time.
 */
import { nowSlot } from "./nowSlot";
import { addDays, clock, dayChip, PART_LABEL, type DayPart, type Item } from "./model";
import type { StayOnDay, TimelineDay } from "./timeline";

/** Minutes since a fixed day, by the clock on the wall. */
const dayMinutes = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 60_000;
const timeMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const wallMinutes = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()) / 60_000;

const DAY = 24 * 60;
/** After midnight is still last night, until 5 AM (as nowSlot has it). */
const DAY_STARTS = 5 * 60;
const BAND: Record<DayPart, [number, number]> = {
  morning: [DAY_STARTS, 12 * 60],
  day: [12 * 60, 17 * 60],
  evening: [17 * 60, 21 * 60],
  night: [21 * 60, DAY + DAY_STARTS],
};
/** How long a plan with a start and no end counts as on, at least. */
const AT_LEAST = 90;

interface Run {
  item: Item;
  start: number;
  end: number;
  /** It has a clock time to start at, rather than just a part of the day. */
  timed: boolean;
}

/** Each stretch of time a plan is on: one for a flight, one a day for skiing Friday to Sunday. Stays have none. */
export function runsOf(item: Item): Run[] {
  if (item.kind === "stay") return [];
  const lastDay = item.end_day && item.end_day > item.day ? item.end_day : item.day;
  const timed = item.start_time !== null;
  if (item.kind === "flight" || item.kind === "transport") {
    const start = dayMinutes(item.day) + (item.start_time ? timeMinutes(item.start_time) : BAND[item.part][0]);
    const endPart = item.end_part ?? (lastDay > item.day ? "morning" : item.part);
    const end = dayMinutes(lastDay) + (item.end_time ? timeMinutes(item.end_time) : BAND[endPart][1]);
    // Flying west can land before it left, by the clock: it still counts for a while.
    return [{ item, start, end: Math.max(end, start + AT_LEAST), timed }];
  }
  const runs: Run[] = [];
  for (let day = item.day; day <= lastDay && runs.length < 100; day = addDays(day, 1)) {
    const base = dayMinutes(day);
    let start = base + BAND[item.part][0];
    if (item.start_time) {
      const t = timeMinutes(item.start_time);
      // "Night, 12:30 AM" is after that day's midnight.
      start = base + t + (item.part === "night" && t < DAY_STARTS ? DAY : 0);
    }
    let end = base + BAND[item.end_part ?? item.part][1];
    if (item.end_time) {
      end = base + timeMinutes(item.end_time);
      while (end <= start) end += DAY;
    } else if (item.start_time) end = Math.max(end, start + AT_LEAST);
    runs.push({ item, start, end, timed });
  }
  return runs;
}

export interface TodayRow {
  item: Item;
  /** "Now", or "This evening" for a plan with no clock time; "Next", or "Tomorrow". */
  kicker: string;
  /** "Until 4:00 PM", "Lands Fri 7:10 AM", "7:30 PM", "Evening". */
  when: string | null;
}

export interface TodayView {
  day: string;
  part: DayPart;
  now: TodayRow[];
  next: TodayRow[];
  /** Tonight's stay, and one to check out of this morning. */
  stays: StayOnDay[];
}

const THIS: Record<DayPart, string> = { morning: "This morning", day: "This afternoon", evening: "This evening", night: "Tonight" };

const travels = (i: Item) => i.kind === "flight" || i.kind === "transport";

function untilText(item: Item): string | null {
  if (!item.end_time) return null;
  if (!travels(item)) return `Until ${clock(item.end_time)}`;
  const day = item.end_day && item.end_day > item.day ? `${dayChip(item.end_day).weekday} ` : "";
  return `${item.kind === "flight" ? "Lands" : "Arrives"} ${day}${clock(item.end_time)}`;
}
const startText = (item: Item): string =>
  item.start_time ? `${item.kind === "flight" ? "Departs " : item.kind === "transport" ? "Leaves " : ""}${clock(item.start_time)}` : PART_LABEL[item.part];

/**
 * What's on now and next, or null when today isn't one of the trip's days. Suggested plans aren't
 * settled, so they don't count, and neither does anything `mine` says you're out of.
 */
export function todayView(days: TimelineDay[], items: Item[], mine: (item: Item) => boolean, at: Date = new Date()): TodayView | null {
  if (days.length === 0) return null;
  const slot = nowSlot(at);
  // Before 5 AM on the first day, "last night" was before the trip: it's still the day you leave.
  const day = days.find((d) => d.date === slot.day) ?? (at.getHours() < 5 ? days.find((d) => d.date === addDays(slot.day, 1)) : undefined);
  if (!day) return null;
  const t = wallMinutes(at);
  const runs = items.filter((i) => i.status !== "suggested" && mine(i)).flatMap(runsOf);

  const on = runs
    .filter((r) => r.start <= t && t < r.end)
    // Clock times first, the one that started last on top; then the shortest, so dinner beats an all-day plan.
    .sort((a, b) => Number(b.timed) - Number(a.timed) || (a.timed ? b.start - a.start : a.end - a.start - (b.end - b.start)));
  const tonight = dayMinutes(day.date) + DAY + DAY_STARTS;
  const coming = runs.filter((r) => r.start > t).sort((a, b) => a.start - b.start);
  const today = coming.filter((r) => r.start < tonight).slice(0, 2);
  const tomorrow = coming.filter((r) => r.start >= tonight && r.start < tonight + DAY).slice(0, 1);
  return {
    day: day.date,
    part: slot.part,
    now: on.map((r) => ({ item: r.item, kicker: r.timed ? "Now" : THIS[slot.part], when: untilText(r.item) })),
    next: today.length
      ? today.map((r) => ({ item: r.item, kicker: "Next", when: startText(r.item) }))
      : tomorrow.map((r) => ({ item: r.item, kicker: "Tomorrow", when: startText(r.item) })),
    stays: day.stays.filter((s) => s.item.status !== "suggested" && mine(s.item) && (!s.checkout || at.getHours() < 12)),
  };
}

/** The confirmation code import keeps in a plan's notes ("Confirmation: ABC123"). */
export const confirmationCode = (notes: string | null): string | null => notes?.match(/^Confirmation:\s*(\S.*)$/im)?.[1].trim() ?? null;

/** "7:10 PM", or "2:10 AM Fri" when it's another day there, in another time zone; null when its clock reads the same as this device's. */
export function clockThere(timeZone: string, at: Date = new Date()): string | null {
  try {
    const read = (zone?: string) => at.toLocaleString("en-US", { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit" });
    const there = read(timeZone);
    const here = read();
    if (there === here) return null;
    const [weekday, time] = there.split(/,?\s(.*)/);
    const clock = time.replace(/\u202f/g, " ");
    return here.startsWith(weekday) ? clock : `${clock} ${weekday}`;
  } catch {
    return null;
  }
}

const OPENED = "triptab.opened";
/**
 * Whether opening TripTab at its front door should go straight to the trip you're on: once per
 * visit, and only with one trip under way, so My trips is always a tap back.
 */
export function openOnTrip<T extends { id: string }>(under: T[]): T | null {
  try {
    if (sessionStorage.getItem(OPENED)) return null;
    sessionStorage.setItem(OPENED, "1");
  } catch {
    return null;
  }
  return under.length === 1 ? under[0] : null;
}
