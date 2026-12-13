// Explore (Mike's ask, 12/12): a tab of ideas for the trip, so the group builds the itinerary without
// having to search. Reads and writes for the trip page's Explore tab, and the plain logic behind it
// (tested in explore.test.ts). The ideas are found by the explore-ideas Edge Function and saved in
// trip_ideas (supabase/migrations/20261212230000_explore_ideas.sql).
import { supabase } from "./supabase";
import { friendly, type FoundPlace } from "./api";
import { PARTS, tripDays, type DayPart, type Item, type ItemKind, type Stop } from "./model";
import { CATEGORIES, CATEGORY_LABEL, normName, type Category } from "../../../supabase/functions/explore-ideas/rules.ts";

export { CATEGORIES, CATEGORY_LABEL, type Category };

export interface TripIdea {
  id: string;
  trip_id: string;
  stop: string;
  category: Category;
  title: string;
  description: string;
  why: string;
  price_level: "$" | "$$" | "$$$" | "$$$$" | null;
  best_part: DayPart;
  best_day: string | null;
  best_time: string | null;
  needs_reservation: boolean;
  location: string | null;
  source_url: string;
  position: number;
  made_at: string;
}

/** Short names for the filter chips. */
export const CATEGORY_CHIP: Record<Category, string> = {
  stay: "Stay",
  eat: "Restaurants",
  drink: "Bars",
  see: "Sightseeing",
  do: "Activities",
  events: "Events",
};

/** "More restaurants" under each kind. */
export const CATEGORY_MORE: Record<Category, string> = {
  stay: "More places to stay",
  eat: "More restaurants",
  drink: "More bars",
  see: "More to see",
  do: "More activities",
  events: "More events",
};

/** The trip's ideas, oldest first. Null on a database that doesn't have Explore yet. */
export async function loadIdeas(tripId: string): Promise<TripIdea[] | null> {
  const { data, error } = await supabase.from("trip_ideas").select("*").eq("trip_id", tripId).order("made_at").order("position");
  return error ? null : (data as TripIdea[]);
}

export interface ExploreResult {
  ideas: TripIdea[];
  stop: string;
  note: string | null;
  tastes_used: boolean;
  usage?: { cost_usd: number; latency_ms: number; searches: number };
}

/** Finds ideas for one stop: every kind, or more of one. Saved on the trip by the function. */
export async function exploreIdeas(tripId: string, stop: string, category?: Category, ask?: string): Promise<ExploreResult> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("explore-ideas", {
    body: { trip_id: tripId, stop, category: category ?? null, ask: ask ?? null, test_run: testRun },
  });
  if (error) {
    let message = "Can't reach Explore right now. Check your connection and try again.";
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
  return data as ExploreResult;
}

/** "Not for us": an Owner takes an idea off for everyone. */
export async function removeIdea(id: string): Promise<void> {
  const { data, error } = await supabase.from("trip_ideas").delete().eq("id", id).select("id");
  if (error) throw new Error(friendly(error));
  if (!data?.length) throw new Error("Only the trip's owners can take ideas off.");
}

// ---------- Plain logic ----------

/** The kind a plan of this idea is on the itinerary. Bars and events are activities; restaurants meals. */
export function itemKindFor(c: Category): ItemKind {
  return c === "eat" ? "meal" : c === "stay" ? "stay" : "activity";
}

/** The plan already on the trip with this idea's name, if any (so the card says it's on the itinerary). */
export function onTrip(idea: Pick<TripIdea, "title">, items: Pick<Item, "id" | "title" | "day" | "part">[]): Pick<Item, "id" | "title" | "day" | "part"> | null {
  const n = normName(idea.title);
  if (!n) return null;
  return items.find((i) => {
    const t = normName(i.title);
    return t === n || (n.length > 4 && t.includes(n)) || (t.length > 4 && n.includes(t));
  }) ?? null;
}

/** The days an idea for a stop can go on: the stop's days, or the trip's when the stop isn't found. */
export function stopDays(stopName: string, stops: Pick<Stop, "name" | "start_date" | "end_date">[], trip: { start_date: string; end_date: string }): string[] {
  const s = stops.find((x) => x.name === stopName);
  return s ? tripDays(s.start_date, s.end_date) : tripDays(trip.start_date, trip.end_date);
}

/**
 * Where an idea goes first: an event on its date; otherwise the first open slot in its best part,
 * on the stop's days; otherwise the stop's first day in its best part.
 */
export function firstSlot(
  idea: Pick<TripIdea, "best_part" | "best_day">,
  days: string[],
  taken: Set<string>,
): { day: string; part: DayPart } {
  if (idea.best_day && days.includes(idea.best_day)) return { day: idea.best_day, part: idea.best_part };
  const open = days.find((d) => !taken.has(`${d} ${idea.best_part}`));
  if (open) return { day: open, part: idea.best_part };
  return { day: days[0], part: idea.best_part };
}

/** The slots ("YYYY-MM-DD part") that already have a plan in them. */
export function takenSlots(items: Pick<Item, "day" | "part" | "end_day" | "end_part" | "kind">[]): Set<string> {
  const out = new Set<string>();
  for (const i of items) {
    if (i.kind === "stay" || i.kind === "flight" || i.kind === "transport") continue;
    const last = i.end_day ?? i.day;
    for (const d of tripDays(i.day, last)) {
      const from = d === i.day ? PARTS.indexOf(i.part) : 0;
      const to = d === last && i.end_part ? PARTS.indexOf(i.end_part) : d === last ? PARTS.indexOf(i.part) : PARTS.length - 1;
      for (let p = from; p <= Math.max(from, to); p++) out.add(`${d} ${PARTS[p]}`);
    }
  }
  return out;
}

/** The ideas for one stop, grouped by kind in the six kinds' order, each kind's in the order found. */
/**
 * The overview shows this many of each kind (Mike's 12/13 call: 9 restaurants next to 3 bars read as
 * random); the rest are a tap away, on that kind's own view, where "More" finds new ones.
 */
export const OVERVIEW_PER_KIND = 4;

export function groupIdeas(ideas: TripIdea[], stop: string, only: Category | "all"): { category: Category; ideas: TripIdea[]; total: number }[] {
  const mine = ideas.filter((i) => i.stop === stop);
  return CATEGORIES.filter((c) => only === "all" || c === only)
    .map((category) => {
      const all = mine.filter((i) => i.category === category);
      return { category, ideas: only === "all" ? all.slice(0, OVERVIEW_PER_KIND) : all, total: all.length };
    })
    .filter((g) => only !== "all" || g.total > 0);
}

/** How many ideas of each kind a stop has, for the chips. */
export function kindCounts(ideas: TripIdea[], stop: string): Record<Category, number> {
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const i of ideas) if (i.stop === stop) out[i.category]++;
  return out;
}

/** The notes a plan made from an idea carries: what it is, why, the price range and the source. */
export function ideaNotes(i: Pick<TripIdea, "description" | "why" | "price_level" | "best_time" | "needs_reservation" | "source_url">): string {
  return [
    i.description,
    i.why && `Why: ${i.why}`,
    [i.price_level, i.best_time && `best at ${i.best_time}`, i.needs_reservation && "book ahead"].filter(Boolean).join(" · "),
    `Found on: ${i.source_url}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * One idea's Google place (Mike's 12/12 ask: photos and reviews like search), asked for only when its
 * card comes into view, one at a time, and once a page visit. "cap": today's free lookups are used;
 * null: Google has no place by that name. Nothing is kept past the visit (Google's terms).
 */
export type IdeaPlace = FoundPlace | null | "cap";
const placeAsked = new Map<string, Promise<IdeaPlace>>();
let placeLine: Promise<unknown> = Promise.resolve();
let placeCapped = false;
export function ideaPlace(tripId: string, ideaId: string): Promise<IdeaPlace> {
  if (!placeAsked.has(ideaId)) {
    const run = placeLine.then(async (): Promise<IdeaPlace> => {
      if (placeCapped) return "cap";
      let testRun = false;
      try {
        testRun = localStorage.getItem("triptab.test_run") === "1";
      } catch {
        // storage can be unavailable
      }
      const { data, error } = await supabase.functions.invoke("find-place", { body: { trip_id: tripId, action: "idea", idea_id: ideaId, test_run: testRun } });
      if (error) {
        const res = (error as { context?: unknown }).context;
        if (res instanceof Response && res.status === 429) {
          placeCapped = true;
          return "cap";
        }
        placeAsked.delete(ideaId); // a hiccup: ask again next time the card shows
        return null;
      }
      return ((data as { place?: FoundPlace | null } | null)?.place ?? null) as IdeaPlace;
    });
    placeLine = run.catch(() => null);
    placeAsked.set(ideaId, run.catch(() => null));
  }
  return placeAsked.get(ideaId)!;
}

/** What's already known about an idea's place, without asking: for the map's pins. */
export function knownIdeaPlace(ideaId: string): Promise<IdeaPlace> | null {
  return placeAsked.get(ideaId) ?? null;
}
