import { addDays, clock, dayChip, longDay, PART_LABEL, PARTS, tripDays, type DayPart, type Item, type Stop, type Trip } from "./model";

/** A stay as it shows on one day of the timeline. */
export interface StayOnDay {
  item: Item;
  /** "Check in" on the first night, "Night 2 of 3" after, "Check out" on the morning it ends. */
  label: string;
  checkout: boolean;
}

/** One slot a plan covers: a part of a day. */
export interface Slot {
  day: string;
  part: DayPart;
}

/** How a plan shows in one of the slots it covers. */
export interface Placement {
  /** The slot it starts in, where its price and status show: one plan, one cost. */
  first: boolean;
  /** "Day 2 of 6", "continues", "Departs 5:05 PM, lands Fri 7:10 AM", "In the air", "Lands 7:10 AM". */
  label: string | null;
}

const MAX_SLOTS = 400;

/**
 * Every slot a plan covers (stays are laid out apart, by night).
 * - A flight or a transfer runs straight through, from the part it leaves in to the part it
 *   arrives in, across midnight: Thu evening, Thu night, Fri morning.
 * - An activity or a meal over several days covers the same parts each day: skiing every day of a
 *   stop, morning to day, is one plan shown in each of those slots.
 */
export function itemSlots(item: Pick<Item, "kind" | "day" | "part" | "end_day" | "end_part">): Slot[] {
  if (item.kind === "stay") return [];
  const lastDay = item.end_day && item.end_day > item.day ? item.end_day : item.day;
  const from = PARTS.indexOf(item.part);
  const slots: Slot[] = [];
  if (item.kind === "flight" || item.kind === "transport") {
    const to = item.end_part ? PARTS.indexOf(item.end_part) : lastDay > item.day ? 0 : from;
    for (let day = item.day; day <= lastDay && slots.length < MAX_SLOTS; day = addDays(day, 1)) {
      const a = day === item.day ? from : 0;
      const b = day === lastDay ? Math.max(to, day === item.day ? from : 0) : PARTS.length - 1;
      for (let i = a; i <= b; i++) slots.push({ day, part: PARTS[i] });
    }
    return slots;
  }
  const to = item.end_part ? Math.max(PARTS.indexOf(item.end_part), from) : from;
  for (let day = item.day; day <= lastDay && slots.length < MAX_SLOTS; day = addDays(day, 1)) {
    for (let i = from; i <= to; i++) slots.push({ day, part: PARTS[i] });
  }
  return slots;
}

/** Whether a plan covers more than the one slot it starts in. */
export const spansTime = (item: Pick<Item, "kind" | "day" | "part" | "end_day" | "end_part">): boolean => itemSlots(item).length > 1;

/** How a plan reads in one of its slots. */
export function placement(item: Item, slot: Slot): Placement {
  const slots = itemSlots(item);
  const index = slots.findIndex((x) => x.day === slot.day && x.part === slot.part);
  const first = index <= 0;
  const last = index === slots.length - 1;
  if (item.kind === "flight" || item.kind === "transport") {
    const flight = item.kind === "flight";
    const lands = item.end_time ? `${flight ? "lands" : "arrives"} ${item.end_day && item.end_day > item.day ? `${dayChip(item.end_day).weekday} ` : ""}${clock(item.end_time)}` : null;
    if (first) {
      const leaves = item.start_time ? `${flight ? "Departs" : "Leaves"} ${clock(item.start_time)}` : null;
      const both = [leaves, lands].filter(Boolean).join(", ");
      return { first, label: both ? both.charAt(0).toUpperCase() + both.slice(1) : null };
    }
    if (last) return { first, label: item.end_time ? `${flight ? "Lands" : "Arrives"} ${clock(item.end_time)}` : flight ? "Lands" : "Arrives" };
    return { first, label: flight ? "In the air" : "On the way" };
  }
  const days = item.end_day && item.end_day > item.day ? tripDays(item.day, item.end_day) : [item.day];
  const dayNo = days.indexOf(slot.day) + 1;
  const firstOfDay = slot.part === item.part;
  const times = hours(item);
  if (days.length > 1 && firstOfDay) return { first, label: [`Day ${dayNo} of ${days.length}`, times].filter(Boolean).join(" · ") };
  if (!first) return { first, label: "continues" };
  return { first, label: times };
}

/** An activity's or a meal's hours, the same each day it runs: "9:00 AM to 4:00 PM", "From 7:30 PM". */
export function hours(item: Pick<Item, "start_time" | "end_time">): string | null {
  if (item.start_time && item.end_time) return `${clock(item.start_time)} to ${clock(item.end_time)}`;
  if (item.start_time) return `From ${clock(item.start_time)}`;
  if (item.end_time) return `Until ${clock(item.end_time)}`;
  return null;
}

/** When a plan is, in one line: "Sat, Feb 6 to Thu, Feb 11, morning to day" or "Thu, Feb 4, evening. Departs 5:05 PM, lands Fri 7:10 AM". */
export function whenText(item: Item): string {
  if (item.kind === "stay") return `${longDay(item.day)} to ${longDay(item.end_day ?? item.day)}`;
  const part = PART_LABEL[item.part].toLowerCase();
  const lastDay = item.end_day && item.end_day > item.day ? item.end_day : null;
  if (item.kind === "flight" || item.kind === "transport") {
    const label = placement(item, { day: item.day, part: item.part }).label;
    const arrives = lastDay && !item.end_time ? ` ${item.kind === "flight" ? "Lands" : "Arrives"} ${longDay(lastDay)}${item.end_part ? `, ${PART_LABEL[item.end_part].toLowerCase()}` : ""}.` : "";
    return `${longDay(item.day)}, ${part}.${label ? ` ${label}.` : ""}${arrives}`.replace(/\.$/, "");
  }
  const parts = hours(item) ?? (item.end_part && item.end_part !== item.part ? `${part} to ${PART_LABEL[item.end_part].toLowerCase()}` : part);
  return lastDay ? `${longDay(item.day)} to ${longDay(lastDay)}, ${parts} each day` : `${longDay(item.day)}, ${parts}`;
}

export interface TimelineDay {
  date: string;
  chip: { weekday: string; date: string };
  /** Where the group is: "Chamonix", or "Chamonix to Barcelona" on a travel day. */
  title: string;
  parts: Record<DayPart, Item[]>;
  /** For each part, how each plan there shows, by plan id: where it starts, or a continuation. */
  placed: Record<DayPart, Record<string, Placement>>;
  stays: StayOnDay[];
  /** Flights and transfers in the air or on the road across tonight: a red-eye needs no bed (11/17). */
  overnight: Item[];
}

/**
 * Lays a trip out day by day: each day's items sorted into morning, day, evening and night,
 * and where everyone is staying that night (vision, "The itinerary as a timeline").
 */
export function buildTimeline(trip: Pick<Trip, "start_date" | "end_date">, stops: Stop[], items: Item[]): TimelineDay[] {
  const ordered = [...stops].sort((a, b) => a.position - b.position || a.start_date.localeCompare(b.start_date));
  const byCreated = [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));

  return tripDays(trip.start_date, trip.end_date).map((date) => {
    const here = ordered.filter((s) => s.start_date <= date && date <= s.end_date).map((s) => s.name);
    const parts = Object.fromEntries(PARTS.map((p) => [p, [] as Item[]])) as Record<DayPart, Item[]>;
    const placed = Object.fromEntries(PARTS.map((p) => [p, {} as Record<string, Placement>])) as Record<DayPart, Record<string, Placement>>;
    const stays: StayOnDay[] = [];
    const overnight: Item[] = [];

    for (const item of byCreated) {
      if ((item.kind === "flight" || item.kind === "transport") && item.day <= date && item.end_day && item.end_day > date) {
        overnight.push(item);
      }
      if (item.kind !== "stay") {
        // A plan shows in every slot it covers: its own, and any it runs on into.
        for (const slot of itemSlots(item)) {
          if (slot.day !== date) continue;
          parts[slot.part].push(item);
          placed[slot.part][item.id] = placement(item, slot);
        }
        continue;
      }
      const end = item.end_day ?? addDays(item.day, 1);
      if (date === end) {
        stays.push({ item, label: "Check out", checkout: true });
      } else if (item.day <= date && date < end) {
        const nights = tripDays(item.day, addDays(end, -1)).length;
        const night = tripDays(item.day, date).length;
        stays.push({ item, label: night === 1 ? "Check in" : `Night ${night} of ${nights}`, checkout: false });
      }
    }
    // Check-outs first: the morning's departure reads before the night's stay.
    stays.sort((a, b) => Number(b.checkout) - Number(a.checkout));

    return { date, chip: dayChip(date), title: here.join(" to "), parts, placed, stays, overnight };
  });
}

/** Splits the trip into weeks of seven days from its first day, for the week view. */
export function weeks<T>(days: T[], size = 7): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < days.length; i += size) out.push(days.slice(i, i + size));
  return out;
}

/** One plan's run of parts on one day: a card where it starts, a line where it runs on (T5). */
export interface Run {
  item: Item;
  /** Indexes into PARTS, first and last part it covers on this day. */
  from: number;
  to: number;
  /** Where it starts: the card, with its price and status. Otherwise a slim line ("Lands 7:25 AM"). */
  first: boolean;
  label: string | null;
  /**
   * A later day of an activity or meal over several days (skiing all week): drawn as that day's own
   * full card, not a continuation line (Mike, 12/12). Its price still shows only on the first day.
   */
  daily?: boolean;
}

/** Consecutive parts held together by plans that run across them: drawn as one block of rows. */
export interface Segment {
  from: number;
  to: number;
  /** Side by side when two runs overlap: each lane is a column of runs that don't. */
  lanes: Run[][];
  /** Plans that sit in one part inside the segment (lunch while skiing), by part: an extra column. */
  singles: Partial<Record<DayPart, Run[]>>;
  /**
   * Plans in the segment's first part that are over before the span there starts (a flight landing
   * 7:25 AM, then skiing from 10:00 AM): stacked above that span in time order, not beside it (12/11).
   */
  before: Run[];
  /** Plans in the segment's last part that start after the span there ends: stacked under it. */
  after: Run[];
  /**
   * Every plan in the segment, in time order, when their times show none overlap (Mike, 12/12:
   * skiing 9 to 3, then an apres 3 to 6): one column, one after the other. Null when any overlap
   * or any plan has no times.
   */
  stack: Run[] | null;
}

export interface DayLayout {
  /** A part outside every segment: its plans, each in this one part. */
  parts: Partial<Record<DayPart, Run[]>>;
  segments: Segment[];
}

/**
 * T5 (Mike's 11/23 ski trip test, C58): how a day's plans are drawn. A plan covering parts in a row
 * on one day is one card as tall as those rows, not a card plus "continues" rows. Across midnight,
 * a flight is one card on the day it leaves (through Night), and on the arrival day a single line
 * ("Lands 7:25 AM") covers every part from Morning through the part it lands in. A plan in one part
 * is drawn in that part, as before.
 */
export function dayLayout(day: Pick<TimelineDay, "date" | "parts" | "placed">): DayLayout {
  const runs = new Map<string, Run>();
  PARTS.forEach((part, i) => {
    for (const item of day.parts[part]) {
      const run = runs.get(item.id);
      if (run) {
        run.to = i;
        continue;
      }
      const at = day.placed[part][item.id] ?? { first: true, label: null };
      runs.set(item.id, { item, from: i, to: i, first: at.first, label: at.label });
    }
  });
  // A run that carries on from an earlier day is labelled by where it ends today: "Lands 7:25 AM"
  // on the arrival day, "In the air" on a day it's in the air throughout.
  for (const run of runs.values()) {
    const travel = run.item.kind === "flight" || run.item.kind === "transport";
    if (!run.first && travel) run.label = placement(run.item, { day: day.date, part: PARTS[run.to] }).label;
    if (!run.first && !travel && run.from === PARTS.indexOf(run.item.part)) run.daily = true;
  }
  const spans = [...runs.values()].filter((r) => r.to > r.from).sort((a, b) => a.from - b.from || b.to - a.to);
  const segments: Segment[] = [];
  for (const run of spans) {
    const seg = segments[segments.length - 1];
    if (seg && run.from <= seg.to) {
      seg.to = Math.max(seg.to, run.to);
      const lane = seg.lanes.find((l) => l[l.length - 1].to < run.from);
      if (lane) lane.push(run);
      else seg.lanes.push([run]);
    } else {
      segments.push({ from: run.from, to: run.to, lanes: [[run]], singles: {}, before: [], after: [], stack: null });
    }
  }
  const parts: DayLayout["parts"] = {};
  for (const run of runs.values()) {
    if (run.to > run.from) continue;
    const part = PARTS[run.from];
    const seg = segments.find((s) => s.from <= run.from && run.from <= s.to);
    const into = seg ? seg.singles : parts;
    (into[part] ??= []).push(run);
  }
  for (const seg of segments) sequence(seg, day.date);
  return { parts, segments };
}

const toMin = (t: string | null | undefined): number | null => {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};

/** When a run starts on this day, in minutes after midnight; null when its plan has no time. */
export function runStart(run: Run, date: string): number | null {
  const travel = run.item.kind === "flight" || run.item.kind === "transport";
  if (travel && run.item.day < date) return 0;
  return toMin(run.item.start_time);
}

/** When a run ends on this day, in minutes after midnight; null when its plan has no time. */
export function runEnd(run: Run, date: string): number | null {
  const travel = run.item.kind === "flight" || run.item.kind === "transport";
  if (travel && run.item.end_day && run.item.end_day > date) return 24 * 60;
  const end = toMin(run.item.end_time);
  const start = runStart(run, date);
  // An end before the start on a one-day plan is a time past midnight: it runs into tomorrow.
  if (end !== null && start !== null && end < start) return 24 * 60;
  return end;
}

/**
 * Side by side only when the times really overlap (Mike, 12/11): a plan in the segment's first part
 * that ends before the span there starts goes above it, one that starts after the span in the last
 * part ends goes below it. Only when one span holds that part, and only with times on both: without
 * times we can't tell, so they stay side by side.
 */
function sequence(seg: Segment, date: string) {
  const runsIn = seg.lanes.flat();
  const all = [...runsIn, ...Object.values(seg.singles).flat()];
  const timed = all.map((r) => ({ r, start: runStart(r, date), end: runEnd(r, date) }));
  if (timed.every((t) => t.start !== null && t.end !== null)) {
    timed.sort((a, b) => a.start! - b.start! || a.end! - b.end!);
    // Touching is not overlapping: ending at 3 PM and starting at 3 PM is one after the other.
    if (timed.every((t, i) => i === 0 || timed[i - 1].end! <= t.start!)) {
      seg.stack = timed.map((t) => t.r);
      return;
    }
  }
  const first = PARTS[seg.from];
  const opening = runsIn.filter((r) => r.from === seg.from);
  if (opening.length === 1 && seg.singles[first]?.length) {
    const start = runStart(opening[0], date);
    const keep: Run[] = [];
    for (const r of seg.singles[first]) {
      const end = runEnd(r, date);
      if (start !== null && end !== null && end <= start) seg.before.push(r);
      else keep.push(r);
    }
    seg.before.sort((a, b) => (runStart(a, date) ?? 0) - (runStart(b, date) ?? 0));
    if (keep.length) seg.singles[first] = keep;
    else delete seg.singles[first];
  }
  const last = PARTS[seg.to];
  const closing = runsIn.filter((r) => r.to === seg.to);
  if (closing.length === 1 && seg.singles[last]?.length) {
    const end = runEnd(closing[0], date);
    const keep: Run[] = [];
    for (const r of seg.singles[last]) {
      const start = runStart(r, date);
      if (start !== null && end !== null && start >= end) seg.after.push(r);
      else keep.push(r);
    }
    seg.after.sort((a, b) => (runStart(a, date) ?? 0) - (runStart(b, date) ?? 0));
    if (keep.length) seg.singles[last] = keep;
    else delete seg.singles[last];
  }
}
