// T13 (Mike's C65, 11/24): Google star ratings on AI idea cards, from the Places API (New) Text
// Search. Stars can't come from the AI, which would be guessing; they come from Google, one lookup
// per idea, asking only for the place's id, rating, rating count and Maps link (never reviews,
// which bill at a higher tier). Billed as Text Search Enterprise (SKU E967-44BC-B44D, checked
// 11/29): 1,000 free a month, then $35 per 1,000. The app holds itself to 32 a day (Mike's call,
// 11/29), counted in places_calls; Google won't let this project lower its own quota.
//
// No match, an error, a missing key or the cap reached: that idea gets no stars, and is kept.
// Ratings are shown on idea cards only and never stored (Google's terms); a saved plan keeps the
// place's Maps link.

export const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";
export const PLACES_FIELD_MASK = "places.id,places.rating,places.userRatingCount,places.googleMapsUri";
export const PLACES_DAILY_CAP = 32;
export const PLACES_TIMEOUT_MS = 5000;
export const PLACES_LIST_COST_USD = 0.035;

export interface GooglePlace {
  place_id: string;
  rating: number | null;
  rating_count: number | null;
  maps_uri: string | null;
}

/** "skipped": not sent (no key, or past today's cap), so not logged or counted; "quota": Google said no. */
export type LookupResult = "found" | "no_match" | "error" | "quota" | "skipped";

/** The search text for an idea: its name, and its address unless that already starts with the name. */
export function placeQuery(title: string, location: string | null): string {
  const n = title.trim();
  const a = location?.trim() ?? "";
  return a && a.toLowerCase().startsWith(n.toLowerCase()) ? a : [n, a].filter(Boolean).join(", ");
}

/** Google's reply to one lookup, read defensively: the first place, or null when there's none. */
export function parsePlace(body: unknown): GooglePlace | null {
  const first = (body as { places?: unknown[] } | null)?.places?.[0] as Record<string, unknown> | undefined;
  if (!first || typeof first.id !== "string" || !first.id) return null;
  const rating = typeof first.rating === "number" && first.rating >= 1 && first.rating <= 5 ? Math.round(first.rating * 10) / 10 : null;
  const count = typeof first.userRatingCount === "number" && first.userRatingCount >= 0 ? Math.floor(first.userRatingCount) : null;
  const uri = typeof first.googleMapsUri === "string" && /^https:\/\/(maps\.google\.com|www\.google\.com\/maps|maps\.app\.goo\.gl)\//.test(first.googleMapsUri) ? first.googleMapsUri : null;
  return { place_id: first.id, rating, rating_count: rating == null ? null : count, maps_uri: uri };
}

/** How many lookups may run now, out of how many ideas, given today's count so far. */
export function lookupsAllowed(usedToday: number, ideas: number, cap = PLACES_DAILY_CAP): number {
  return Math.max(0, Math.min(ideas, cap - Math.max(0, usedToday)));
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Looks up each idea, at most `allowed` of them (the rest are "skipped"), in parallel, each with
 * its own timeout. Never throws: a failed lookup is null with result "error".
 */
export async function lookupPlaces(
  ideas: { title: string; location: string | null }[],
  key: string,
  allowed: number,
  doFetch: Fetch = fetch,
): Promise<{ place: GooglePlace | null; result: LookupResult }[]> {
  return await Promise.all(
    ideas.map(async (idea, i) => {
      if (i >= allowed || !key) return { place: null, result: "skipped" as const };
      const signal = AbortSignal.timeout(PLACES_TIMEOUT_MS);
      try {
        const res = await doFetch(PLACES_URL, {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": PLACES_FIELD_MASK },
          body: JSON.stringify({ textQuery: placeQuery(idea.title, idea.location), pageSize: 1 }),
        });
        if (res.status === 429) return { place: null, result: "quota" as const };
        if (!res.ok) return { place: null, result: "error" as const };
        const place = parsePlace(await res.json());
        return { place, result: place ? ("found" as const) : ("no_match" as const) };
      } catch {
        return { place: null, result: "error" as const };
      }
    }),
  );
}

/**
 * Adds stars to a function's ideas: counts today's lookups, looks up what the cap allows, logs each
 * lookup that was sent, and returns each idea with `google` (null when there's nothing to show).
 * Any failure here leaves the ideas as they were.
 */
// deno-lint-ignore no-explicit-any
export async function withGoogle<T extends { title: string; location: string | null }>(admin: any, ideas: T[], opts: {
  key: string;
  since: string;
  feature: "plan" | "ask";
  tripId: string;
  userId: string;
  testRun: boolean;
}): Promise<(T & { google: GooglePlace | null })[]> {
  const none = ideas.map((i) => ({ ...i, google: null }));
  if (!opts.key || ideas.length === 0) return none;
  try {
    const { count, error } = await admin.from("places_calls").select("id", { count: "exact", head: true }).in("feature", ["plan", "ask"]).gte("created_at", opts.since);
    if (error) return none;
    const looked = await lookupPlaces(ideas, opts.key, lookupsAllowed(count ?? 0, ideas.length));
    const sent = looked.filter((l) => l.result !== "skipped");
    if (sent.length) {
      await admin.from("places_calls").insert(
        sent.map((l) => ({ trip_id: opts.tripId, user_id: opts.userId, feature: opts.feature, result: l.result, list_cost_usd: PLACES_LIST_COST_USD, test_run: opts.testRun })),
      );
    }
    return ideas.map((i, k) => ({ ...i, google: looked[k].place }));
  } catch {
    return none;
  }
}

// ---------- Find a place (Mike's 12/6 ask): search Google when adding a plan ----------
//
// A typed, non-exact name ("barmes de l'ours") sent once on a tap of Search, never per keystroke,
// and a short list back to pick from. Only Pro fields (name, short address, kind of place, where it
// is, Maps link): no rating, hours or website, which would bill at Enterprise. Text Search Pro
// (checked 12/6 on Google's pricing page): 5,000 free a month, then $32 per 1,000. Its own daily
// count in places_calls (feature "search"), apart from T13's 32 a day, which is a different SKU.

export const SEARCH_FIELD_MASK =
  "places.id,places.displayName,places.shortFormattedAddress,places.formattedAddress,places.primaryType,places.primaryTypeDisplayName,places.googleMapsUri,places.location";
/** App-wide searches a day: 150 x 31 days = 4,650, inside the 5,000 free a month. */
export const SEARCH_DAILY_CAP = 150;
/** One person's searches a day, so one traveler can't use up the day for everyone. */
export const SEARCH_PERSON_CAP = 30;
export const SEARCH_RESULTS = 6;
export const SEARCH_MAX_CHARS = 120;
export const SEARCH_LIST_COST_USD = 0.032;
/** How far around the day's stop results lean (they can still come from further away). */
export const SEARCH_BIAS_METERS = 30000;

export interface FoundPlace {
  place_id: string;
  name: string;
  /** "Rue du Coin, Val-d'Isère": what tells two places with one name apart. */
  address: string | null;
  /** Google's own label for it, "Restaurant" or "Ski resort". */
  type: string | null;
  /** True for somewhere to eat or drink, so the plan can be a meal. */
  food: boolean;
  /** True for somewhere to sleep. */
  lodging: boolean;
  maps_uri: string | null;
  /** Where it is, for the distance to the trip's lodging (12/7); null when Google gives none. */
  lat: number | null;
  lon: number | null;
}

// Google's place types (primaryType): "restaurant", "french_restaurant", "wine_bar"; never "barber_shop".
const FOOD = /(^|_)(restaurant|cafe|cafeteria|coffee_shop|bakery|bar|pub|bistro|brasserie|pizzeria|diner|food_court|meal_takeaway|meal_delivery|steak_house|brewery|winery|tea_house|deli|ice_cream_shop|dessert_shop|bar_and_grill|confectionery)$/;
const LODGING = /(^|_)(lodging|hotel|motel|hostel|inn|bed_and_breakfast|guest_house|campground|cottage|farmstay|private_guest_room|chalet)$/;
const MAPS = /^https:\/\/(maps\.google\.com|www\.google\.com\/maps|maps\.app\.goo\.gl)\//;

/** The search text, trimmed and squeezed; null when it's too short or too long to send. */
export function searchText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const q = raw.replace(/\s+/g, " ").trim();
  return q.length >= 2 && q.length <= SEARCH_MAX_CHARS ? q : null;
}

/** A point to lean toward, read defensively; null unless it's a real latitude and longitude. */
export function searchNear(raw: unknown): { lat: number; lon: number } | null {
  const r = raw as { lat?: unknown; lon?: unknown } | null;
  const lat = typeof r?.lat === "number" ? r.lat : NaN;
  const lon = typeof r?.lon === "number" ? r.lon : NaN;
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Google's request body for one search. */
export function searchBody(q: string, near: { lat: number; lon: number } | null) {
  return {
    textQuery: q,
    pageSize: SEARCH_RESULTS,
    languageCode: "en",
    ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lon }, radius: SEARCH_BIAS_METERS } } } : {}),
  };
}

/** Google's { latitude, longitude }, read defensively. */
function pointOf(raw: unknown): { lat: number | null; lon: number | null } {
  const p = searchNear({ lat: (raw as { latitude?: unknown } | null)?.latitude, lon: (raw as { longitude?: unknown } | null)?.longitude });
  return p ? { lat: p.lat, lon: p.lon } : { lat: null, lon: null };
}

/** Google's reply as a list to pick from, read defensively: named places only, one row each. */
export function parseFound(body: unknown): FoundPlace[] {
  const raw = (body as { places?: unknown[] } | null)?.places;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: FoundPlace[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const id = typeof r?.id === "string" ? r.id : "";
    const name = typeof (r?.displayName as { text?: unknown })?.text === "string" ? String((r.displayName as { text: string }).text).trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const short = typeof r.shortFormattedAddress === "string" ? r.shortFormattedAddress.trim() : "";
    const long = typeof r.formattedAddress === "string" ? r.formattedAddress.trim() : "";
    const primary = typeof r.primaryType === "string" ? r.primaryType : "";
    const label = typeof (r.primaryTypeDisplayName as { text?: unknown })?.text === "string" ? String((r.primaryTypeDisplayName as { text: string }).text).trim() : "";
    out.push({
      place_id: id,
      name: name.slice(0, 120),
      address: (long || short || null)?.slice(0, 200) ?? null,
      type: label ? label.slice(0, 60) : null,
      food: FOOD.test(primary),
      lodging: !FOOD.test(primary) && LODGING.test(primary),
      maps_uri: typeof r.googleMapsUri === "string" && MAPS.test(r.googleMapsUri) ? r.googleMapsUri : null,
      ...pointOf(r.location),
    });
    if (out.length === SEARCH_RESULTS) break;
  }
  return out;
}

/** Whether one more search may go now: the app's day and this person's day. */
export function searchAllowed(usedToday: number, mineToday: number): "ok" | "app_cap" | "person_cap" {
  if (usedToday >= SEARCH_DAILY_CAP) return "app_cap";
  if (mineToday >= SEARCH_PERSON_CAP) return "person_cap";
  return "ok";
}

/** One search, never throwing: the places, or why there are none. */
export async function findPlaces(
  q: string,
  near: { lat: number; lon: number } | null,
  key: string,
  doFetch: Fetch = fetch,
): Promise<{ places: FoundPlace[]; result: LookupResult }> {
  try {
    const res = await doFetch(PLACES_URL, {
      method: "POST",
      signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": SEARCH_FIELD_MASK },
      body: JSON.stringify(searchBody(q, near)),
    });
    if (res.status === 429) return { places: [], result: "quota" };
    if (!res.ok) return { places: [], result: "error" };
    const places = parseFound(await res.json());
    return { places, result: places.length ? "found" : "no_match" };
  } catch {
    return { places: [], result: "error" };
  }
}
