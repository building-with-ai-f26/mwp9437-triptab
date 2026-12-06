// TripTab Find a place (Mike's 12/6 ask): adding a plan, an Owner types part of a name ("barmes"),
// taps Search, and picks the place from a short list. One Google Places Text Search per tap, never
// per keystroke, asking only for Pro fields (_shared/places.ts). Nothing is saved here: the pick
// fills the plan's What, Where and link, and the Owner saves it as usual.
//
// Guard rails: signed in, an Owner on the trip, the text 2 to 120 characters, the key set, and
// today's searches counted in places_calls (feature "search"): 150 a day for the app, 30 a person.
// Each search sent is logged there with its list price; the search text and results are not kept.
import { createClient } from "npm:@supabase/supabase-js@2";
import { nyDayStart } from "../plan-with-ai/rules.ts";
import { findPlaces, SEARCH_LIST_COST_USD, searchAllowed, searchNear, searchText } from "../_shared/places.ts";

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
  if (me?.role !== "owner") return fail(403, "not_owner", "Only the trip's owners can add plans.");

  const q = searchText(body.query);
  if (!q) return fail(400, "bad_request", "Type at least 2 letters of the place's name.");
  const near = searchNear(body.near);
  const key = Deno.env.get("GOOGLE_PLACES_KEY") ?? "";
  if (!key) return fail(503, "not_set_up", "Search isn't set up yet. Type the name and Where by hand.");

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const since = nyDayStart();
  const [all, mine] = await Promise.all([
    admin.from("places_calls").select("id", { count: "exact", head: true }).eq("feature", "search").gte("created_at", since),
    admin.from("places_calls").select("id", { count: "exact", head: true }).eq("feature", "search").eq("user_id", user.id).gte("created_at", since),
  ]);
  if (all.error || mine.error) return fail(500, "error", "Couldn't check today's searches, so nothing was sent. Try again.");
  const allowed = searchAllowed(all.count ?? 0, mine.count ?? 0);
  if (allowed !== "ok") {
    return fail(429, allowed, allowed === "person_cap"
      ? "That's today's searches for you. Type the name and Where by hand, or search again tomorrow."
      : "Search is resting until tomorrow. Type the name and Where by hand for now.");
  }

  const found = await findPlaces(q, near, key);
  await admin.from("places_calls").insert({
    trip_id: tripId, user_id: user.id, feature: "search", result: found.result, list_cost_usd: SEARCH_LIST_COST_USD, test_run: body.test_run === true,
  });
  if (found.result === "error" || found.result === "quota") return fail(502, "error", "Google didn't answer. Try again, or type it by hand.");
  return json({ places: found.places });
});
