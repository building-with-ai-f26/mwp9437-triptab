// Logistics (Mike's ask, 12/7): when everyone can go, and where the group stays. Reads and writes
// for the trip page's Logistics tab, and the plain math behind it (tested in logistics.test.ts).
// Tables: date_polls, availability, lodging_options, lodging_votes and lodging_comments
// (supabase/migrations/20261207200000_logistics.sql).
import { supabase } from "./supabase";
import { addItem, friendly, type ItemInput } from "./api";
import { addDays, MAX_LINK, type Item, type Trip } from "./model";

/** An Owner's question: which days could work, and how many nights the trip should be. */
export interface DatePoll {
  trip_id: string;
  from_day: string;
  to_day: string;
  nights: number;
  updated_at: string;
  /** An Owner locked in the trip's dates from the answers (12/12); missing on a database without it yet. */
  decided_at?: string | null;
}

/** One person's answer: the days in the window they can go. An empty list means none of them. */
export interface Availability {
  traveler_id: string;
  trip_id: string;
  days: string[];
  updated_at: string;
}

export type PriceBasis = "total" | "night" | "person";
export type Vote = "yes" | "maybe" | "no";

export interface LodgingOption {
  id: string;
  trip_id: string;
  title: string;
  url: string | null;
  photo_url: string | null;
  price_cents: number | null;
  price_basis: PriceBasis;
  notes: string | null;
  /** An area or address for the map (12/7); missing on a database without it yet. */
  place?: string | null;
  added_by: string | null;
  /** The stay plan an Owner made from it ("Book this one"). */
  booked_item: string | null;
  created_at: string;
}

export interface LodgingVote {
  option_id: string;
  traveler_id: string;
  vote: Vote;
}

export interface LodgingComment {
  option_id: string;
  traveler_id: string;
  body: string;
  updated_at: string;
}

export interface LogisticsBundle {
  poll: DatePoll | null;
  answers: Availability[];
  options: LodgingOption[];
  votes: LodgingVote[];
  comments: LodgingComment[];
  /** Who said they're done voting on places (12/12). */
  done: VotingDone[];
}

export interface VotingDone {
  traveler_id: string;
  trip_id: string;
  done_at: string;
}

/** Everything on the Logistics tab. Null when this database doesn't have it yet: the app hides the tab. */
export async function loadLogistics(tripId: string): Promise<LogisticsBundle | null> {
  const [poll, answers, options, votes, comments, done] = await Promise.all([
    supabase.from("date_polls").select("*").eq("trip_id", tripId).maybeSingle(),
    supabase.from("availability").select("*").eq("trip_id", tripId),
    supabase.from("lodging_options").select("*").eq("trip_id", tripId).order("created_at"),
    supabase.from("lodging_votes").select("option_id, traveler_id, vote, lodging_options!inner(trip_id)").eq("lodging_options.trip_id", tripId),
    supabase.from("lodging_comments").select("option_id, traveler_id, body, updated_at, lodging_options!inner(trip_id)").eq("lodging_options.trip_id", tripId).order("updated_at"),
    // 12/12: a database without the table yet still shows the tab, just without "done voting".
    supabase.from("lodging_done").select("*").eq("trip_id", tripId),
  ]);
  if (poll.error || answers.error || options.error || votes.error || comments.error) return null;
  return {
    poll: (poll.data as DatePoll | null) ?? null,
    answers: answers.data as Availability[],
    options: options.data as LodgingOption[],
    votes: (votes.data as (LodgingVote & { lodging_options: unknown })[]).map(({ option_id, traveler_id, vote }) => ({ option_id, traveler_id, vote })),
    comments: (comments.data as (LodgingComment & { lodging_options: unknown })[]).map(({ option_id, traveler_id, body, updated_at }) => ({
      option_id,
      traveler_id,
      body,
      updated_at,
    })),
    done: done.error ? [] : (done.data as VotingDone[]),
  };
}

// ---------- When can everyone go ----------

export const MAX_WINDOW_DAYS = 184;

/** What's wrong with a date question, or null. */
export function pollProblem(from: string, to: string, nights: number): string | null {
  if (!from || !to) return "Pick the first and last day that could work.";
  if (to < from) return "The last day comes before the first.";
  if (daysBetween(from, to) > MAX_WINDOW_DAYS - 1) return "Keep the window to six months at most.";
  if (!Number.isInteger(nights) || nights < 1 || nights > 30) return "A trip here is 1 to 30 nights.";
  if (daysBetween(from, to) < nights) return `A ${nights}-night trip needs at least ${nights + 1} days in the window.`;
  return null;
}

export async function setDatePoll(tripId: string, from: string, to: string, nights: number): Promise<void> {
  const problem = pollProblem(from, to, nights);
  if (problem) throw new Error(problem);
  const { error } = await supabase
    .from("date_polls")
    .upsert({ trip_id: tripId, from_day: from, to_day: to, nights, updated_at: new Date().toISOString(), decided_at: null });
  if (error) throw new Error(friendly(error));
}

export async function clearDatePoll(tripId: string): Promise<void> {
  const { error } = await supabase.from("date_polls").delete().eq("trip_id", tripId);
  if (error) throw new Error(friendly(error));
}

/** Save your own days (sorted, no repeats). */
export async function setMyDays(tripId: string, travelerId: string, days: string[]): Promise<void> {
  const clean = [...new Set(days)].sort().slice(0, MAX_WINDOW_DAYS);
  const { error } = await supabase
    .from("availability")
    .upsert({ trip_id: tripId, traveler_id: travelerId, days: clean, updated_at: new Date().toISOString() });
  if (error) throw new Error(friendly(error));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Every day of the window, in order. */
export function windowDays(poll: Pick<DatePoll, "from_day" | "to_day">): string[] {
  const out: string[] = [];
  for (let d = poll.from_day; d <= poll.to_day && out.length < MAX_WINDOW_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

/** How many people can go on each day of the window (only the people still on the trip). */
export function dayCounts(poll: Pick<DatePoll, "from_day" | "to_day">, answers: Availability[], people: string[]): Map<string, string[]> {
  const on = new Set(people);
  const map = new Map<string, string[]>(windowDays(poll).map((d) => [d, []]));
  for (const a of answers) {
    if (!on.has(a.traveler_id)) continue;
    for (const d of a.days) map.get(d)?.push(a.traveler_id);
  }
  return map;
}

export interface Stretch {
  /** First day (arrive) and last day (leave): a trip of n nights covers n + 1 days. */
  start: string;
  end: string;
  /** Who can go for every day of it. */
  can: string[];
  /** Who answered but can't make every day of it. */
  cant: string[];
}

/**
 * The best stretches of the poll's length: most people free for all of it first, then the most
 * person-days free, then the earliest. Up to `limit`, none overlapping one already picked, so the
 * group sees real alternatives rather than the same week shifted by a day.
 */
export function bestStretches(poll: DatePoll, answers: Availability[], people: string[], limit = 3): Stretch[] {
  const on = new Set(people);
  const answered = answers.filter((a) => on.has(a.traveler_id));
  if (!answered.length) return [];
  const sets = answered.map((a) => ({ id: a.traveler_id, days: new Set(a.days) }));
  const days = windowDays(poll);
  const span = poll.nights + 1;
  const scored: (Stretch & { score: number })[] = [];
  for (let i = 0; i + span <= days.length; i++) {
    const run = days.slice(i, i + span);
    const can: string[] = [];
    const cant: string[] = [];
    let score = 0;
    for (const s of sets) {
      const free = run.filter((d) => s.days.has(d)).length;
      score += free;
      (free === span ? can : cant).push(s.id);
    }
    if (!can.length) continue;
    scored.push({ start: run[0], end: run[run.length - 1], can, cant, score });
  }
  scored.sort((a, b) => b.can.length - a.can.length || b.score - a.score || a.start.localeCompare(b.start));
  const picked: Stretch[] = [];
  for (const s of scored) {
    if (picked.length >= limit) break;
    if (picked.some((p) => s.start <= p.end && s.end >= p.start)) continue;
    picked.push({ start: s.start, end: s.end, can: s.can, cant: s.cant });
  }
  return picked;
}

/**
 * The trip's stops moved to a stretch: every stop shifts by the same number of days, and the last
 * one ends on the stretch's last day (so the trip takes the poll's length). Stops that would start
 * after the new end are dropped; at least the first is kept.
 */
export function stopsForStretch(
  trip: Pick<Trip, "start_date">,
  stops: { name: string; start_date: string; end_date: string }[],
  stretch: Pick<Stretch, "start" | "end">,
): { name: string; start_date: string; end_date: string }[] {
  const shift = daysBetween(trip.start_date, stretch.start);
  const moved = stops
    .map((s) => ({ name: s.name, start_date: addDays(s.start_date, shift), end_date: addDays(s.end_date, shift) }))
    .filter((s, i) => i === 0 || s.start_date <= stretch.end);
  const last = moved[moved.length - 1];
  last.end_date = stretch.end;
  if (last.start_date > last.end_date) last.start_date = last.end_date;
  return moved;
}

// ---------- Where we stay ----------

export interface LodgingInput {
  title: string;
  url: string | null;
  photo_url: string | null;
  price_cents: number | null;
  price_basis: PriceBasis;
  notes: string | null;
  /** An area or address, for the map. */
  place?: string | null;
}

/** Tidies what someone typed; throws with a plain message when it can't be saved. */
export function cleanLodging(input: LodgingInput): LodgingInput {
  const title = input.title.trim().slice(0, 120);
  let url = input.url?.trim() || null;
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  const photo = input.photo_url?.trim() || null;
  if (!title) throw new Error("Give the place a name.");
  if (url && (url.length > 2000 || !isWebLink(url))) throw new Error("That link doesn't look like a web address.");
  if (photo && (photo.length > 2000 || !/^https:\/\//i.test(photo) || !isWebLink(photo))) throw new Error("The photo needs an https:// address.");
  const notes = input.notes?.trim().slice(0, 500) || null;
  const price = input.price_cents != null && input.price_cents >= 0 ? Math.round(input.price_cents) : null;
  const out: LodgingInput = { title, url, photo_url: photo, price_cents: price, price_basis: input.price_basis, notes };
  // Only sent when the form has the field, so a database without the column still saves.
  if (input.place !== undefined) out.place = input.place?.trim().slice(0, 200) || null;
  return out;
}

function isWebLink(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".");
  } catch {
    return false;
  }
}

/** "airbnb.com" from a listing's link. */
export function siteOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A rough price a person, in cents, for the group's size and the trip's nights; null without a price. */
export function perPersonCents(o: Pick<LodgingOption, "price_cents" | "price_basis">, nights: number, people: number): number | null {
  if (o.price_cents == null) return null;
  const n = Math.max(1, people);
  if (o.price_basis === "person") return o.price_cents;
  if (o.price_basis === "night") return Math.round((o.price_cents * Math.max(1, nights)) / n);
  return Math.round(o.price_cents / n);
}

/** The whole stay's cost, in cents, for a plan's estimate. */
export function totalCents(o: Pick<LodgingOption, "price_cents" | "price_basis">, nights: number, people: number): number | null {
  if (o.price_cents == null) return null;
  if (o.price_basis === "total") return o.price_cents;
  if (o.price_basis === "night") return o.price_cents * Math.max(1, nights);
  return o.price_cents * Math.max(1, people);
}

export interface Tally {
  yes: string[];
  maybe: string[];
  no: string[];
}

export function tally(votes: LodgingVote[], optionId: string, people: string[]): Tally {
  const on = new Set(people);
  const t: Tally = { yes: [], maybe: [], no: [] };
  for (const v of votes) if (v.option_id === optionId && on.has(v.traveler_id)) t[v.vote].push(v.traveler_id);
  return t;
}

/** Booked first, then the most yes votes (fewest no as the tie-break), then oldest first. */
export function rankOptions(options: LodgingOption[], votes: LodgingVote[], people: string[]): LodgingOption[] {
  const score = (o: LodgingOption) => {
    const t = tally(votes, o.id, people);
    return t.yes.length * 2 + t.maybe.length - t.no.length * 2;
  };
  return [...options].sort(
    (a, b) => Number(Boolean(b.booked_item)) - Number(Boolean(a.booked_item)) || score(b) - score(a) || a.created_at.localeCompare(b.created_at),
  );
}

export async function addLodging(tripId: string, travelerId: string, input: LodgingInput): Promise<LodgingOption> {
  const clean = cleanLodging(input);
  const { data, error } = await supabase
    .from("lodging_options")
    .insert({ trip_id: tripId, added_by: travelerId, ...clean })
    .select("*")
    .single();
  if (error) throw new Error(friendly(error));
  return data as LodgingOption;
}

export async function updateLodging(id: string, input: LodgingInput): Promise<void> {
  const { data, error } = await supabase.from("lodging_options").update(cleanLodging(input)).eq("id", id).select("id");
  if (error) throw new Error(friendly(error));
  if (!data?.length) throw new Error("Only the person who added it or an owner can change it.");
}

export async function removeLodging(id: string): Promise<void> {
  const { data, error } = await supabase.from("lodging_options").delete().eq("id", id).select("id");
  if (error) throw new Error(friendly(error));
  if (!data?.length) throw new Error("Only the person who added it or an owner can remove it.");
}

/** Your own vote; null takes it back. */
export async function setVote(optionId: string, travelerId: string, vote: Vote | null): Promise<void> {
  const { error } = vote
    ? await supabase.from("lodging_votes").upsert({ option_id: optionId, traveler_id: travelerId, vote, updated_at: new Date().toISOString() })
    : await supabase.from("lodging_votes").delete().eq("option_id", optionId).eq("traveler_id", travelerId);
  if (error) throw new Error(friendly(error));
}

/** Your own comment; empty deletes it. */
export async function setComment(optionId: string, travelerId: string, body: string): Promise<void> {
  const text = body.trim().slice(0, 500);
  const { error } = text
    ? await supabase.from("lodging_comments").upsert({ option_id: optionId, traveler_id: travelerId, body: text, updated_at: new Date().toISOString() })
    : await supabase.from("lodging_comments").delete().eq("option_id", optionId).eq("traveler_id", travelerId);
  if (error) throw new Error(friendly(error));
}

/** A plan's link holds 500 characters (MAX_LINK): a longer listing link loses its query string. */
export function planLink(url: string | null): string | null {
  if (!url) return null;
  if (url.length <= MAX_LINK) return url;
  try {
    const u = new URL(url);
    const bare = `${u.origin}${u.pathname}`;
    return bare.length <= MAX_LINK ? bare : null;
  } catch {
    return null;
  }
}

/** The stay plan "Book this one" makes: the whole trip, Planned, with the link and the price. */
export function stayFromOption(o: LodgingOption, trip: Pick<Trip, "start_date" | "end_date">, people: number): ItemInput {
  const nights = Math.max(1, daysBetween(trip.start_date, trip.end_date));
  return {
    kind: "stay",
    title: o.title,
    day: trip.start_date,
    part: "night",
    end_day: trip.end_date,
    end_part: null,
    start_time: null,
    end_time: null,
    location: o.place?.trim() || null,
    link: planLink(o.url),
    notes: o.notes,
    status: "planned",
    est_cents: totalCents(o, nights, people),
    cost_type: "total",
    pay_mode: "split",
  };
}

/** An Owner books an option: it becomes the trip's stay plan, and the option remembers it. */
export async function bookLodging(o: LodgingOption, trip: Trip, people: number): Promise<Item> {
  const plan = await addItem(trip.id, stayFromOption(o, trip, people));
  const { error } = await supabase.from("lodging_options").update({ booked_item: plan.id }).eq("id", o.id);
  if (error) throw new Error(friendly(error));
  return plan;
}

/** Undo a booking's mark (the plan stays on the itinerary; delete it there). */
export async function unbookLodging(id: string): Promise<void> {
  const { error } = await supabase.from("lodging_options").update({ booked_item: null }).eq("id", id);
  if (error) throw new Error(friendly(error));
}

// ---------- Finding places ----------

/**
 * Search links that open Airbnb or Vrbo with a stop's town, dates and the group's size filled in.
 * TripTab doesn't search them itself: their listings APIs are for partners only, and reading their
 * pages from a server is blocked and against their terms. The group searches there and pastes back.
 */
export function searchLinks(stop: { name: string; start_date: string; end_date: string }, people: number): { site: string; url: string }[] {
  const place = stop.name.trim();
  const adults = String(Math.max(1, Math.min(16, people)));
  const out = stop.end_date > stop.start_date ? stop.end_date : addDays(stop.start_date, 1);
  const airbnb = new URL(`https://www.airbnb.com/s/${encodeURIComponent(place)}/homes`);
  airbnb.search = new URLSearchParams({ checkin: stop.start_date, checkout: out, adults }).toString();
  const vrbo = new URL("https://www.vrbo.com/search");
  vrbo.search = new URLSearchParams({ destination: place, startDate: stop.start_date, endDate: out, adults }).toString();
  return [
    { site: "Airbnb", url: airbnb.toString() },
    { site: "Vrbo", url: vrbo.toString() },
  ];
}

/**
 * What a share button copies ("Chalet Mont Blanc · ★4.9 · 3 bedrooms https://www.airbnb.com/rooms/1")
 * split into the link and a name. A bare link gives no name.
 */
export function fromShareText(text: string): { url: string | null; title: string | null } {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return { url: null, title: null };
  const url = match[0].replace(/[),.]+$/, "");
  const rest = text
    .replace(match[0], " ")
    .replace(/^[^:\n]*\b(airbnb|vrbo)\s*:\s*/i, "")
    .split(/\s[·|]\s|\n/)[0]
    .replace(/\s+/g, " ")
    .replace(/[\s:,-]+$/, "")
    .trim();
  return { url, title: rest ? rest.slice(0, 120) : null };
}

// ---------- Fill in from the link (12/7) ----------

export interface ListingDetails {
  title: string | null;
  photo_url: string | null;
  price_cents: number | null;
  price_basis: PriceBasis | null;
  place: string | null;
  /** The screenshot's price was in this currency, so it wasn't filled in. */
  other_currency?: string;
}

/** A listing screenshot, shrunk in the browser before it goes to the function. */
export interface ListingShot {
  media_type: "image/jpeg" | "image/png";
  data: string;
}

/** The longest side a screenshot is sent at (Claude reads up to about this without scaling). */
export const SHOT_MAX_SIDE = 1568;

/** Shrinks a picture to SHOT_MAX_SIDE on its long side and re-encodes it as JPEG, so a read costs about a tenth of a cent. */
export async function shrinkShot(file: Blob): Promise<ListingShot> {
  if (!file.type.startsWith("image/")) throw new Error("That isn't a picture. Use a screenshot of the listing.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Couldn't open that picture. Try a PNG or JPEG screenshot.");
  });
  const scale = Math.min(1, SHOT_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't open that picture. Try a PNG or JPEG screenshot.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return { media_type: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}

/**
 * Reads a pasted listing link with the lodging-lookup function (Claude's web fetch, Haiku). Anyone
 * on the trip; the function holds the AI caps. Nothing is saved: the form shows it for a check.
 */
export async function lookupListing(
  tripId: string,
  src: string | ListingShot,
  stay?: { check_in: string; check_out: string; adults: number },
): Promise<ListingDetails> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("lodging-lookup", {
    body: { trip_id: tripId, ...(typeof src === "string" ? { url: src, ...stay } : { image: src }), test_run: testRun },
  });
  if (error) {
    let message = typeof src === "string" ? "Couldn't read that listing. Fill it in by hand." : "Couldn't read that screenshot. Fill it in by hand.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return data as ListingDetails;
}
