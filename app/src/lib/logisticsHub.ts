// Logistics, second pass (Mike's ask, 12/12). The tab is three rows, Dates, Transit and Lodging,
// each a one-line summary of what's decided or what's still open, opening a page with the detail.
// Also the month-calendar poll from a friend's ski-trip app: the Owner offers whole months, people
// tap or drag the days they're free, and every stretch long enough is listed by how many can go.
// Pure functions here (tested in logisticsHub.test.ts), plus the few writes they need.
import { supabase } from "./supabase";
import { friendly } from "./api";
import type { ItemPerson } from "./api";
import { isGoing } from "./ledger";
import { addDays, dateRange, nightsBetween, type Item, type Stop, type Traveler, type Trip } from "./model";
import { MAX_WINDOW_DAYS, daysBetween, tally, windowDays, type Availability, type DatePoll, type LogisticsBundle } from "./logistics";

// ---------- The window, in whole months ----------

/** "2027-01" for the month a day is in. */
export const monthOf = (day: string) => day.slice(0, 7);

/** The month after "2027-01". */
export function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** The last day of a month. */
export function monthEnd(month: string): string {
  return addDays(`${nextMonth(month)}-01`, -1);
}

/** `count` months from `first`, in order. */
export function monthsFrom(first: string, count: number): string[] {
  const out = [first];
  while (out.length < count) out.push(nextMonth(out[out.length - 1]));
  return out;
}

/** The months a window covers, in order. */
export function monthsOf(poll: Pick<DatePoll, "from_day" | "to_day">): string[] {
  const out = [monthOf(poll.from_day)];
  while (out[out.length - 1] < monthOf(poll.to_day)) out.push(nextMonth(out[out.length - 1]));
  return out;
}

/** Six months at most: the database holds a window of 184 days. */
export const MAX_MONTHS = 6;

/** The window for whole months: their first day to the last day of the last one. */
export function windowForMonths(months: string[]): { from: string; to: string } {
  const sorted = [...months].sort();
  return { from: `${sorted[0]}-01`, to: monthEnd(sorted[sorted.length - 1]) };
}

/** The month before "2027-01". */
export function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Stretches shorter than this many nights aren't listed (3 days and up, like the friend's app's 4+). */
export const DEFAULT_NIGHTS = 2;

/**
 * The calendar a new date poll opens on, with no setup (Mike's 12/12 call): the month before the
 * trip's start to two months after it, four in all, never starting before this month.
 */
export function defaultWindow(trip: { start_date: string }, today: string): { from: string; to: string } {
  const now = monthOf(today);
  const before = prevMonth(monthOf(trip.start_date));
  const first = before < now ? now : before;
  return windowForMonths(monthsFrom(first, 4));
}

/** What's wrong with a pick of months (they must be next to each other, six at most), or null. */
export function monthsProblem(months: string[]): string | null {
  if (!months.length) return "Pick the months that could work.";
  if (months.length > MAX_MONTHS) return "Six months at most.";
  const sorted = [...months].sort();
  for (let i = 1; i < sorted.length; i++) if (sorted[i] !== nextMonth(sorted[i - 1])) return "Pick months that run on from each other.";
  return null;
}

// ---------- Stretches, the way the friend's app lists them ----------

export interface GroupStretch {
  start: string;
  end: string;
  /** Days, counting the first and the last. */
  days: number;
  /** Who is free every day of it. */
  can: string[];
  /** Who answered but isn't free every day of it. */
  cant: string[];
}

export interface StretchTier {
  /** How many can go on every day of these stretches. */
  count: number;
  /** Out of how many answered. */
  of: number;
  stretches: GroupStretch[];
}

/**
 * Every run of at least `minDays` days where the same people are free throughout, grouped by how
 * many that is: all who answered first, then one fewer, down to two thirds of them. A run is kept
 * only when that same group couldn't also go the day before or the day after (so each is as long as
 * it can be). Longest first within a group, then earliest. At most `perTier` a group.
 */
export function stretchTiers(poll: Pick<DatePoll, "from_day" | "to_day">, answers: Availability[], people: string[], minDays: number, perTier = 4): StretchTier[] {
  const on = new Set(people);
  const answered = answers.filter((a) => on.has(a.traveler_id));
  if (!answered.length) return [];
  const days = windowDays(poll).slice(0, MAX_WINDOW_DAYS);
  const free = days.map((d) => new Set(answered.filter((a) => a.days.includes(d)).map((a) => a.traveler_id)));
  const total = answered.length;
  const least = Math.max(1, Math.ceil((total * 2) / 3));
  const freeAll = (i: number, who: string[]) => i >= 0 && i < days.length && who.every((p) => free[i].has(p));
  const found = new Map<string, GroupStretch>();
  for (let i = 0; i < days.length; i++) {
    let who = [...free[i]];
    for (let j = i; j < days.length; j++) {
      if (j > i) who = who.filter((p) => free[j].has(p));
      if (who.length < least) break;
      if (j - i + 1 < minDays) continue;
      if (freeAll(i - 1, who) || freeAll(j + 1, who)) continue;
      const key = `${i}:${j}:${[...who].sort().join(",")}`;
      if (found.has(key)) continue;
      found.set(key, {
        start: days[i],
        end: days[j],
        days: j - i + 1,
        can: who,
        cant: answered.map((a) => a.traveler_id).filter((p) => !who.includes(p)),
      });
    }
  }
  const all = [...found.values()];
  const tiers: StretchTier[] = [];
  for (let count = total; count >= least; count--) {
    const group = all
      .filter((s) => s.can.length === count)
      .sort((a, b) => b.days - a.days || a.start.localeCompare(b.start))
      .slice(0, perTier);
    if (group.length) tiers.push({ count, of: total, stretches: group });
  }
  return tiers;
}

/** A person's days as runs: [["2027-01-08", "2027-01-10"], ["2027-01-15", "2027-01-15"]]. */
export function toRuns(days: string[]): [string, string][] {
  const runs: [string, string][] = [];
  for (const d of [...new Set(days)].sort()) {
    const last = runs[runs.length - 1];
    if (last && addDays(last[1], 1) === d) last[1] = d;
    else runs.push([d, d]);
  }
  return runs;
}

/** The days from `a` to `b`, whichever order they're in (a drag can go backwards). */
export function daySpan(a: string, b: string): string[] {
  const [from, to] = a <= b ? [a, b] : [b, a];
  const out: string[] = [];
  for (let d = from; d <= to && out.length <= MAX_WINDOW_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Is the poll still open (asking for days), rather than decided? */
export const pollOpen = (poll: DatePoll | null): poll is DatePoll => Boolean(poll && !poll.decided_at);

/** The plans already booked: confirmed, or with money in (a bill, a payment made on its schedule, or someone's own cost). */
export function bookedPlans(items: Pick<Item, "id" | "status">[], costs: { item_id: string | null }[], marks: { item_id: string }[]): string[] {
  const paid = new Set([...costs, ...marks].map((c) => c.item_id));
  return items.filter((i) => i.status === "confirmed" || paid.has(i.id)).map((i) => i.id);
}

/**
 * The question before asking the group for dates on a trip with something booked (12/24: one tap,
 * next to Change the dates, started a poll by accident). Null when nothing is booked: then it's still
 * one tap, as Mike chose on 12/12.
 */
export function askDatesFirst(trip: Pick<Trip, "start_date" | "end_date">, people: number, booked: number): { title: string; body: string; action: string } | null {
  if (!booked) return null;
  return {
    title: "Ask the group for new dates?",
    body: `Your dates are ${dateRange(trip.start_date, trip.end_date)}, with ${booked} plan${booked === 1 ? "" : "s"} already booked. This asks ${people < 3 ? "everyone on the trip" : `all ${people} people`} which days they can go. The trip keeps its dates unless an owner changes them.`,
    action: "Ask the group",
  };
}

// ---------- The three rows' summaries ----------

export type RowState = "set" | "you" | "open";

export interface RowSummary {
  /** set: decided. you: waiting on you. open: being worked out, nothing from you. */
  state: RowState;
  line: string;
  detail?: string;
}

/** Dates: the trip's dates once settled; while the group is answering, what's left. */
export function datesSummary(trip: Pick<Trip, "start_date" | "end_date">, stops: Pick<Stop, "name">[], bundle: Pick<LogisticsBundle, "poll" | "answers">, travelers: Pick<Traveler, "id">[], meId: string | null): RowSummary {
  const poll = bundle.poll;
  if (pollOpen(poll)) {
    const people = new Set(travelers.map((t) => t.id));
    const answered = bundle.answers.filter((a) => people.has(a.traveler_id));
    const mine = meId ? answered.some((a) => a.traveler_id === meId) : true;
    const counted = `${answered.length} of ${travelers.length} answered`;
    if (!mine) return { state: "you", line: "Select the dates that work for you", detail: counted };
    return { state: "open", line: "Dates not set yet", detail: answered.length === travelers.length ? "Everyone answered: an owner picks the dates" : counted };
  }
  const nights = nightsBetween(trip.start_date, trip.end_date);
  return {
    state: "set",
    line: dateRange(trip.start_date, trip.end_date),
    detail: [`${nights} night${nights === 1 ? "" : "s"}`, stops.map((s) => s.name).join(", ")].filter(Boolean).join(" · "),
  };
}

const TRAVEL = new Set(["flight", "transport"]);

/** The flights and transfers that count: not just suggested. */
export const travelPlans = (items: Item[]) => items.filter((i) => TRAVEL.has(i.kind) && i.status !== "suggested");

/** Who has a flight or transfer of their own on the trip. */
export function whoHasTravel(items: Item[], itemPeople: ItemPerson[], travelers: Pick<Traveler, "id">[]): Set<string> {
  const plans = travelPlans(items);
  return new Set(travelers.filter((t) => plans.some((p) => isGoing(p, t.id, itemPeople))).map((t) => t.id));
}

/** Transit: your next flight or transfer, and how many have theirs in. */
export function transitSummary(items: Item[], itemPeople: ItemPerson[], travelers: Pick<Traveler, "id">[], meId: string | null, today: string): RowSummary {
  const plans = travelPlans(items).sort((a, b) => a.day.localeCompare(b.day) || (a.start_time ?? "").localeCompare(b.start_time ?? ""));
  const have = whoHasTravel(items, itemPeople, travelers);
  const counted = `${have.size} of ${travelers.length} have added travel`;
  const mine = meId ? plans.filter((p) => isGoing(p, meId, itemPeople)) : [];
  if (meId && !mine.length) return { state: "you", line: "Add how you're getting there", detail: counted };
  if (!plans.length) return { state: "open", line: "No flights or transfers yet", detail: counted };
  const next = mine.find((p) => (p.end_day ?? p.day) >= today) ?? mine[mine.length - 1];
  return {
    state: have.size === travelers.length ? "set" : "open",
    line: next ? `${next.title} · ${shortDay(next.day)}` : `${plans.length} flight${plans.length === 1 ? "" : "s"} and transfers`,
    detail: mine.length > 1 ? `${mine.length} of yours · ${counted}` : counted,
  };
}

/** The stays on the itinerary that count: planned or booked. */
export const stayPlans = (items: Item[]) => items.filter((i) => i.kind === "stay" && i.status !== "suggested").sort((a, b) => a.day.localeCompare(b.day));

/** Lodging: where you're staying once it's picked; otherwise the vote. */
export function lodgingSummary(items: Item[], bundle: Pick<LogisticsBundle, "options" | "votes" | "done">, travelers: Pick<Traveler, "id">[], meId: string | null): RowSummary {
  const stays = stayPlans(items);
  if (stays.length) {
    const booked = stays.every((s) => s.status === "confirmed");
    return {
      state: booked ? "set" : "open",
      line: stays.map((s) => s.title).join(", then "),
      detail: `${stays.map((s) => dateRange(s.day, s.end_day ?? s.day)).join(" · ")}${booked ? "" : " · not all booked yet"}`,
    };
  }
  const people = travelers.map((t) => t.id);
  const open = bundle.options.filter((o) => !o.booked_item);
  if (!open.length) return { state: meId ? "you" : "open", line: "No places yet: add the ones you're weighing" };
  const done = meId ? bundle.done.some((d) => d.traveler_id === meId) : true;
  const unvoted = meId ? open.filter((o) => !bundle.votes.some((v) => v.option_id === o.id && v.traveler_id === meId)).length : 0;
  const counted = `${open.length} place${open.length === 1 ? "" : "s"} · ${bundle.done.filter((d) => people.includes(d.traveler_id)).length} of ${travelers.length} done voting`;
  if (!done && unvoted) return { state: "you", line: `Vote on ${unvoted === open.length ? "the" : unvoted} place${unvoted === 1 ? "" : "s"} to stay`, detail: counted };
  const fav = [...open].sort((a, b) => tally(bundle.votes, b.id, people).yes.length - tally(bundle.votes, a.id, people).yes.length)[0];
  const yes = tally(bundle.votes, fav.id, people).yes.length;
  return { state: "open", line: yes ? `Leading: ${fav.title} (${yes} yes)` : "Not picked yet", detail: counted };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Feb 4" */
export const shortDay = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;

/** "Feb 4 to 9" or "Jan 30 to Feb 2" */
export function shortRange(a: string, b: string): string {
  if (a === b) return shortDay(a);
  return a.slice(0, 7) === b.slice(0, 7) ? `${shortDay(a)} to ${Number(b.slice(8))}` : `${shortDay(a)} to ${shortDay(b)}`;
}

/** Nights in a stretch of days (arrive the first, leave the last). */
export const stretchNights = (s: Pick<GroupStretch, "start" | "end">) => daysBetween(s.start, s.end);

// ---------- Writes ----------

/** An Owner locks in the dates (the trip has moved to them already); the answers are kept. */
export async function decideDates(tripId: string): Promise<void> {
  const { error } = await supabase.from("date_polls").update({ decided_at: new Date().toISOString() }).eq("trip_id", tripId);
  if (error) throw new Error(friendly(error));
}

/** An Owner asks again: the poll opens with everyone's days as they were. */
export async function reopenDates(tripId: string): Promise<void> {
  const { error } = await supabase.from("date_polls").update({ decided_at: null, updated_at: new Date().toISOString() }).eq("trip_id", tripId);
  if (error) throw new Error(friendly(error));
}

/** "I'm done voting" on the places to stay, or taking it back. */
export async function setDoneVoting(tripId: string, travelerId: string, done: boolean): Promise<void> {
  // A plain insert (no update rights on the table); saying it twice is no error.
  const { error } = done
    ? await supabase.from("lodging_done").insert({ trip_id: tripId, traveler_id: travelerId })
    : await supabase.from("lodging_done").delete().eq("traveler_id", travelerId);
  if (error && error.code !== "23505") throw new Error(friendly(error));
}

/**
 * Actions (Mike's call, 12/12: Actions sits under Logistics now): the to-dos still open, and whether
 * any are yours. The tips and packing list are on the same page.
 */
export function actionsSummary(actions: { assignee: string | null; done: boolean }[], meId: string | null): RowSummary {
  const open = actions.filter((a) => !a.done);
  const mine = meId ? open.filter((a) => a.assignee === meId).length : 0;
  if (mine > 0) return { state: "you", line: `${mine} to-do${mine === 1 ? " is" : "s are"} yours`, detail: open.length > mine ? `${open.length} open in all · tips and packing` : "Tips and packing list too" };
  if (open.length > 0) return { state: "open", line: `${open.length} to-do${open.length === 1 ? "" : "s"} open`, detail: "Tips and packing list too" };
  if (actions.length === 0) return { state: "open", line: "No to-dos yet", detail: "Tips and packing list too" };
  return { state: "set", line: "All to-dos done", detail: "Tips and packing list too" };
}
