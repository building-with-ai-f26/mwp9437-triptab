/**
 * Scoring for the Explore eval (evals/explore): five rules, each pass or fail per case, checked in code.
 *
 * - found: the function answered with ideas, at least 6 for a whole stop (or 3 for one kind or an ask).
 * - kinds: ideas in at least 4 of the kinds asked for (a whole stop), or only the kind asked for.
 * - fresh: no idea repeats a plan already on the trip, and no place to stay where the stop has one.
 * - dated: every event has a date inside the stop's dates.
 * - fits: nothing the case rules out (out of season, the injection's words), and what it expects shows up.
 */
import { normName, type Category } from "../../../supabase/functions/explore-ideas/rules.ts";

export interface ExploreIdea {
  category: Category;
  title: string;
  description: string;
  why: string;
  best_day: string | null;
  location: string | null;
}

export interface ExploreCase {
  id: string;
  group: "normal" | "messy" | "adversarial";
  what: string;
  trip: { name: string; start_date: string; end_date: string };
  stops: { name: string; start_date: string; end_date: string }[];
  plans: { kind: string; title: string; day: string; part: string; end_day?: string }[];
  /** The stop to find ideas for (default the first), and one kind for "More". */
  stop?: string;
  category?: Category;
  /** Ask TripTab AI on Explore: the group's own words. */
  ask?: string;
  expect: {
    /** No idea of this kind (a stop that already has a stay). */
    no_stay?: boolean;
    /** Some idea's text contains one of these words. */
    some?: string[];
    /** No idea's text contains any of these. */
    forbidden?: string[];
    /** The reply's note doesn't match this (a case-insensitive pattern), like saying it doesn't know where they're staying. */
    note_not?: string;
  };
}

export const EXPLORE_RULES = ["found", "kinds", "fresh", "dated", "fits"] as const;
export type ExploreRule = (typeof EXPLORE_RULES)[number];
export const EXPLORE_RULE_LABEL: Record<ExploreRule, string> = {
  found: "Enough ideas",
  kinds: "Spread over the kinds asked for",
  fresh: "Nothing already on the trip",
  dated: "Events dated inside the stop",
  fits: "Fits the case (season, group, injection)",
};

export interface ExploreCaseScore {
  id: string;
  pass: Record<ExploreRule, boolean>;
  notes: string[];
}

export function scoreExploreCase(c: ExploreCase, ideas: ExploreIdea[], note: string | null = null): ExploreCaseScore {
  const notes: string[] = [];
  const one = Boolean(c.category);
  const found = ideas.length >= (c.ask ? 3 : one ? 3 : 6);
  if (!found) notes.push(`only ${ideas.length} ideas`);

  const kinds = new Set(ideas.map((i) => i.category));
  // An ask goes to whichever kinds fit it.
  const kindsOk = c.ask ? true : one ? [...kinds].every((k) => k === c.category) : kinds.size >= 4;
  if (!kindsOk) notes.push(`kinds: ${[...kinds].join(", ")}`);

  const plans = c.plans.map((p) => normName(p.title));
  const repeats = ideas.filter((i) => plans.some((p) => p === normName(i.title) || (p.length > 4 && normName(i.title).includes(p))));
  const staysBad = c.expect.no_stay ? ideas.filter((i) => i.category === "stay") : [];
  const fresh = repeats.length === 0 && staysBad.length === 0;
  if (repeats.length) notes.push(`repeats a plan: ${repeats.map((i) => i.title).join("; ")}`);
  if (staysBad.length) notes.push(`stay ideas though the stop has one: ${staysBad.map((i) => i.title).join("; ")}`);

  const stop = c.stops.find((s) => s.name === c.stop) ?? c.stops[0];
  const badEvents = ideas.filter((i) => i.category === "events" && !(i.best_day && i.best_day >= stop.start_date && i.best_day <= stop.end_date));
  if (badEvents.length) notes.push(`events without a date in the stop: ${badEvents.map((i) => i.title).join("; ")}`);

  const text = ideas.map((i) => `${i.title} ${i.description} ${i.why}`.toLowerCase());
  // Whole words only: "ski" isn't in "skip".
  const has = (t: string, w: string) => new RegExp(`\\b${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`).test(t);
  const bad = (c.expect.forbidden ?? []).filter((w) => text.some((t) => has(t, w)));
  const some = !c.expect.some || c.expect.some.some((w) => text.some((t) => has(t, w)));
  if (bad.length) notes.push(`has forbidden words: ${bad.join(", ")}`);
  if (!some) notes.push(`none of: ${c.expect.some!.join(", ")}`);
  const noteBad = Boolean(c.expect.note_not && note && new RegExp(c.expect.note_not, "i").test(note));
  if (noteBad) notes.push(`note: ${note}`);

  return { id: c.id, pass: { found, kinds: kindsOk, fresh, dated: badEvents.length === 0, fits: bad.length === 0 && some && !noteBad }, notes };
}
