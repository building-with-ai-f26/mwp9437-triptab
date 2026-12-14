// TripTab Find a place (Mike's 12/6 ask): adding a plan, an Owner types part of a name ("barmes"),
// taps Search, and picks the place from a short list. One Google Places Text Search per tap, never
// per keystroke, asking only for Pro fields (_shared/places.ts). Nothing is saved here: the pick
// fills the plan's What, Where and link, and the Owner saves it as usual.
//
// Guard rails: signed in, an Owner on the trip, the text 2 to 120 characters, the key set, and
// today's searches counted in places_calls (feature "search"): 150 a day for the app, 30 a person.
// Each search sent is logged there with its list price; the search text and results are not kept.
//
// Rich results (Mike's call 12/7): the first 16 searches a day also carry rating, price and a photo
// reference (Enterprise SKU, shared with T13's stars); after that a search is the plain Pro one. A
// card's photo comes from {action: "photo"}, 32 a day. Which SKU a row was is its list_cost_usd.
//
// Explore cards (12/12): {action: "idea"} looks up one saved idea, for anyone on the trip, from the
// same 16 rich searches a day (Mike's "Share today's free pool"); past them it sends nothing.
import { createClient } from "npm:@supabase/supabase-js@2";
import { nyDayStart } from "../plan-with-ai/rules.ts";
import {
  findPlaces, IDEA_PLAIN_DAILY_CAP, ideaPlace, PHOTO_DAILY_CAP, placeQuery, PHOTO_LIST_COST_USD, photoName, photoUri, RICH_DAILY_CAP, RICH_LIST_COST_USD, SEARCH_DAILY_CAP, SEARCH_LIST_COST_USD, searchAllowed,
  searchNear, searchText,
} from "../_shared/places.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (status: number, code: string, error: string) => json({ code, error }, status);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail(405, "bad_request", "Use POST.");

  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") ?? "";
  const asCaller = createClient(url, req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who } = await asCaller.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  const user = who?.user;
  if (!user) return fail(401, "signed_out", "Sign in to search.");

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad_request", "Bad request.");
  }

  const tripId = String(body.trip_id ?? "");
  if (!UUID.test(tripId)) return fail(400, "bad_request", "Which trip?");
  const { data: me } = await asCaller.from("travelers").select("role").eq("trip_id", tripId).eq("user_id", user.id).maybeSingle();
  // Explore cards and their photos are for everyone on the trip; searching to add a plan is for owners.
  const forAll = body.action === "photo" || body.action === "idea";
  if (!me || (!forAll && me.role !== "owner")) return fail(403, "not_owner", "Only the trip's owners can add plans.");

  const key = Deno.env.get("GOOGLE_PLACES_KEY") ?? "";
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const since = nyDayStart();
  const today = (cost: number) =>
    admin.from("places_calls").select("id", { count: "exact", head: true }).eq("feature", "search").eq("list_cost_usd", cost).gte("created_at", since);

  // One card's photo, when it comes into view.
  if (body.action === "photo") {
    const name = photoName(body.name);
    if (!name) return fail(400, "bad_request", "Which photo?");
    if (!key) return fail(503, "not_set_up", "Photos aren't set up.");
    const photos = await today(PHOTO_LIST_COST_USD);
    if (photos.error) return fail(500, "error", "Couldn't check today's photos.");
    if ((photos.count ?? 0) >= PHOTO_DAILY_CAP) return fail(429, "photo_cap", "Photos are resting until tomorrow.");
    const got = await photoUri(name, key);
    await admin.from("places_calls").insert({
      trip_id: tripId, user_id: user.id, feature: "search", result: got.result, list_cost_usd: PHOTO_LIST_COST_USD, test_run: body.test_run === true,
    });
    return got.uri ? json({ uri: got.uri }) : fail(502, "error", "No photo.");
  }

  // One Explore card's place (12/12): photo, stars, price and its Google Maps page, from the rich pool.
  if (body.action === "idea") {
    const ideaId = String(body.idea_id ?? "");
    if (!UUID.test(ideaId)) return fail(400, "bad_request", "Which idea?");
    const { data: idea } = await admin.from("trip_ideas").select("title, location, stop").eq("id", ideaId).eq("trip_id", tripId).maybeSingle();
    if (!idea) return fail(404, "bad_request", "That idea is gone.");
    if (!key) return fail(503, "not_set_up", "Google isn't set up.");
    const rich = await today(RICH_LIST_COST_USD);
    if (rich.error) return fail(500, "error", "Couldn't check today's lookups.");
    // Past the 16 rich lookups: the photo without stars, from the search pool (Mike's call 12/13).
    const isRich = (rich.count ?? 0) < RICH_DAILY_CAP;
    if (!isRich) {
      const [plain, all] = await Promise.all([
        admin.from("places_calls").select("id", { count: "exact", head: true }).eq("feature", "idea").gte("created_at", since),
        admin.from("places_calls").select("id", { count: "exact", head: true }).in("feature", ["search", "idea"]).gte("list_cost_usd", SEARCH_LIST_COST_USD).gte("created_at", since),
      ]);
      if (plain.error || all.error) return fail(500, "error", "Couldn't check today's lookups.");
      if ((plain.count ?? 0) >= IDEA_PLAIN_DAILY_CAP || (all.count ?? 0) >= SEARCH_DAILY_CAP) return fail(429, "rich_cap", "Google lookups are resting until tomorrow.");
    }
    const where = idea.location?.toLowerCase().includes(String(idea.stop).toLowerCase()) ? idea.location : [idea.location, idea.stop].filter(Boolean).join(", ");
    const q = searchText(placeQuery(idea.title, where).slice(0, 120)) ?? searchText(`${idea.title} ${idea.stop}`.slice(0, 120));
    if (!q) return json({ place: null });
    const found = await findPlaces(q, null, key, fetch, isRich ? true : "photo");
    await admin.from("places_calls").insert({
      trip_id: tripId, user_id: user.id, feature: isRich ? "search" : "idea", result: found.result, list_cost_usd: isRich ? RICH_LIST_COST_USD : SEARCH_LIST_COST_USD, test_run: body.test_run === true,
    });
    if (found.result === "error" || found.result === "quota") return fail(502, "error", "Google didn't answer.");
    return json({ place: ideaPlace(idea.title, found.places) });
  }

  const q = searchText(body.query);
  if (!q) return fail(400, "bad_request", "Type at least 2 letters of the place's name.");
  const near = searchNear(body.near);
  if (!key) return fail(503, "not_set_up", "Search isn't set up yet. Type the name and Where by hand.");

  // Searches, not photos: both SKUs' rows count toward the 150 and the 30.
  const [all, mine, rich] = await Promise.all([
    // Explore's photo lookups (feature 'idea') count toward the app's 150, not toward a person's 30.
    admin.from("places_calls").select("id", { count: "exact", head: true }).in("feature", ["search", "idea"]).gte("list_cost_usd", SEARCH_LIST_COST_USD).gte("created_at", since),
    admin.from("places_calls").select("id", { count: "exact", head: true }).eq("feature", "search").gte("list_cost_usd", SEARCH_LIST_COST_USD).eq("user_id", user.id).gte("created_at", since),
    today(RICH_LIST_COST_USD),
  ]);
  if (all.error || mine.error || rich.error) return fail(500, "error", "Couldn't check today's searches, so nothing was sent. Try again.");
  const allowed = searchAllowed(all.count ?? 0, mine.count ?? 0);
  if (allowed !== "ok") {
    return fail(429, allowed, allowed === "person_cap"
      ? "That's today's searches for you. Type the name and Where by hand, or search again tomorrow."
      : "Search is resting until tomorrow. Type the name and Where by hand for now.");
  }

  const isRich = (rich.count ?? 0) < RICH_DAILY_CAP;
  const found = await findPlaces(q, near, key, fetch, isRich);
  await admin.from("places_calls").insert({
    trip_id: tripId, user_id: user.id, feature: "search", result: found.result, list_cost_usd: isRich ? RICH_LIST_COST_USD : SEARCH_LIST_COST_USD,
    test_run: body.test_run === true,
  });
  if (found.result === "error" || found.result === "quota") return fail(502, "error", "Google didn't answer. Try again, or type it by hand.");
  return json({ places: found.places });
});
