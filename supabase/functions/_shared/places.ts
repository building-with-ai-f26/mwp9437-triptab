// T13 (Mike's C65, 11/24): Google star ratings on AI idea cards, from the Places API (New) Text
// Search. Stars can't come from the AI, which would be guessing; they come from Google, one lookup
// per idea, asking only for the place's id, rating, rating count and Maps link (never reviews,
// which bill at a higher tier). Billed as Text Search Enterprise (SKU E967-44BC-B44D, checked
// 11/29): 1,000 free a month, then $35 per 1,000. The app holds itself to 16 a day (Mike's call
// 12/7, down from 32 on 11/29: the other 16 go to rich place searches, the same SKU), counted in
// places_calls; Google won't let this project lower its own quota.
//
// No match, an error, a missing key or the cap reached: that idea gets no stars, and is kept.
// Ratings are shown on idea cards only and never stored (Google's terms); a saved plan keeps the
// place's Maps link.

export const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";
export const PLACES_FIELD_MASK = "places.id,places.rating,places.userRatingCount,places.googleMapsUri";
export const PLACES_DAILY_CAP = 16;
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
// count in places_calls (feature "search"). Since Mike's call 12/7 the first 16 searches a day also
// ask for rating, price and photos (Enterprise, sharing its 1,000 free with T13's 16 a day); see
// RICH_FIELD_MASK below.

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

// Rich results (Mike's call 12/7, "Free: share stars' 1,000 a month"): the first 16 searches a day
// also ask for the rating, its count and the price level, which bills that search as Text Search
// Enterprise, the stars' SKU: 16 + 16 a day x 31 = 992, inside its 1,000 free a month. After 16, a
// search is the plain Pro one. Photos: one per card, fetched only when its card comes into view,
// 32 a day (Place Details Photos: 1,000 free a month, then $7 per 1,000; 32 x 31 = 992).
// All logged in places_calls as feature "search"; list_cost_usd tells which SKU each row was, so
// this needs no database change.
export const RICH_FIELD_MASK = `${SEARCH_FIELD_MASK},places.rating,places.userRatingCount,places.priceLevel,places.photos`;
export const RICH_DAILY_CAP = 16;
// Explore cards past the 16 (Mike's call 12/13, "yes"): the place with its photo but no stars. Photos
// are a Text Search Pro field, so this is the search pool's SKU (5,000 free a month), logged as
// feature 'idea': 60 a day for Explore, inside the app's 150, so place search keeps at least 90.
export const PHOTO_FIELD_MASK = `${SEARCH_FIELD_MASK},places.photos`;
export const IDEA_PLAIN_DAILY_CAP = 60;
export const RICH_LIST_COST_USD = 0.035;
export const PHOTO_DAILY_CAP = 32;
export const PHOTO_LIST_COST_USD = 0.007;
export const PHOTO_MAX_PX = 480;

const PRICE: Record<string, string> = {
  PRICE_LEVEL_INEXPENSIVE: "$",
  PRICE_LEVEL_MODERATE: "$$",
  PRICE_LEVEL_EXPENSIVE: "$$$",
  PRICE_LEVEL_VERY_EXPENSIVE: "$$$$",
};
const PHOTO_NAME = /^places\/[A-Za-z0-9_-]{6,300}\/photos\/[A-Za-z0-9_-]{6,600}$/;

/** A photo's name from Google ("places/<id>/photos/<ref>"), or null when it isn't one. */
export function photoName(raw: unknown): string | null {
  return typeof raw === "string" && PHOTO_NAME.test(raw) ? raw : null;
}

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
  /** Rich results only (12/7): Google's rating, its count, "$" to "$$$$", and one photo with its credit. */
  rating?: number | null;
  rating_count?: number | null;
  price?: string | null;
  photo?: { name: string; by: string | null; by_uri: string | null } | null;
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

/** The rich fields of one place, only those Google sent (a plain search sends none). */
function richOf(r: Record<string, unknown>): Partial<FoundPlace> {
  const out: Partial<FoundPlace> = {};
  if (typeof r.rating === "number" && r.rating >= 1 && r.rating <= 5) {
    out.rating = Math.round(r.rating * 10) / 10;
    out.rating_count = typeof r.userRatingCount === "number" && r.userRatingCount >= 0 ? Math.floor(r.userRatingCount) : null;
  }
  if (typeof r.priceLevel === "string" && PRICE[r.priceLevel]) out.price = PRICE[r.priceLevel];
  const first = Array.isArray(r.photos) ? (r.photos[0] as Record<string, unknown> | undefined) : undefined;
  const name = photoName(first?.name);
  if (name) {
    const a = Array.isArray(first?.authorAttributions) ? (first!.authorAttributions[0] as Record<string, unknown> | undefined) : undefined;
    const by = typeof a?.displayName === "string" ? a.displayName.trim().slice(0, 80) : null;
    const rawUri = typeof a?.uri === "string" ? (a.uri.startsWith("//") ? `https:${a.uri}` : a.uri) : null;
    const byUri = typeof rawUri === "string" && /^https:\/\/(maps\.google\.com|www\.google\.com\/maps)\//.test(rawUri) ? rawUri : null;
    out.photo = { name, by: by || null, by_uri: byUri };
  }
  return out;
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
      ...richOf(r),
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
  rich: boolean | "photo" = false,
): Promise<{ places: FoundPlace[]; result: LookupResult }> {
  try {
    const res = await doFetch(PLACES_URL, {
      method: "POST",
      signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": rich === "photo" ? PHOTO_FIELD_MASK : rich ? RICH_FIELD_MASK : SEARCH_FIELD_MASK },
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

/** One photo's address (a short-lived Google link, no key in it), never throwing: null when it can't be had. */
export async function photoUri(name: string, key: string, doFetch: Fetch = fetch): Promise<{ uri: string | null; result: LookupResult }> {
  try {
    const res = await doFetch(`https://places.googleapis.com/v1/${name}/media?maxWidthPx=${PHOTO_MAX_PX}&skipHttpRedirect=true`, {
      method: "GET",
      signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
      headers: { "X-Goog-Api-Key": key },
    });
    if (res.status === 429) return { uri: null, result: "quota" };
    if (!res.ok) return { uri: null, result: "error" };
    const body = (await res.json()) as { photoUri?: unknown };
    const uri = typeof body?.photoUri === "string" && /^https:\/\/[a-z0-9.-]+\.(googleusercontent|ggpht)\.com\//.test(body.photoUri) ? body.photoUri : null;
    return { uri, result: uri ? "found" : "no_match" };
  } catch {
    return { uri: null, result: "error" };
  }
}

// Explore cards (Mike's 12/12 ask: "photos, reviews, etc. like search does"): one rich search per
// idea, sent only when its card comes into view, from the same 16 a day as rich place searches (Mike's
// option "Share today's free pool", so nothing new is billed). Past that, a card keeps its Google Maps
// link and no stars. Nothing from Google is stored.
const SMALL = new Set(["the", "a", "an", "and", "of", "de", "la", "le", "les", "du", "des", "el", "los", "las", "di", "da", "at", "on", "in", "bar", "restaurant", "cafe", "hotel"]);
const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !SMALL.has(w));

/** Whether Google's place is the idea's place: a word of the idea's name, beyond "the" or "bar", is in the place's. */
export function matchesIdea(title: string, placeName: string): boolean {
  const have = new Set(words(placeName));
  const want = words(title);
  if (!want.length) return title.trim().toLowerCase() === placeName.trim().toLowerCase();
  return want.some((w) => have.has(w));
}

/** The place for an idea: the first of Google's answers that carries the idea's name, or null. */
export function ideaPlace(title: string, places: FoundPlace[]): FoundPlace | null {
  return places.find((p) => matchesIdea(title, p.name)) ?? null;
}
