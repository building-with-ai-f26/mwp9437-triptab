// TripTab Explore (Mike's ask, 12/12): ideas for one stop of a trip, found before anyone searches.
// For a whole stop, about three of each of six kinds (places to stay, restaurants, bars and
// nightlife, sightseeing, activities, events and shows); for "More" on one kind, six more of it.
// Each is a real place or event found with web search, picked for the group's preferences, the
// place, the dates and what's already on the itinerary. They're saved on the trip (trip_ideas), so
// everyone on it sees the same ideas; adding one to the itinerary happens in the app, as Suggested.
//
// Same guard rails as Ask AI: signed in, an Owner on the trip, the key set, today's caps from
// ai_calls (the daily spend cap and 20 AI calls a person a day). One call to Claude Haiku 5.5 at low
// effort with at most 5 web searches. Every call is logged to ai_calls (feature "explore").
import Anthropic from "npm:@anthropic-ai/sdk@^1.9.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  askText, capDecision, checkIdeas, costUsd, countFor, EFFORT, EXPLORE_SYSTEM_PROMPT, EXPLORE_TOOL, explorePrompt, kindsFor, MAX_STOPS, MAX_TOKENS, MODEL,
  nyDayStart, readCap, SEARCHES_ALL, SEARCHES_ONE, staysFor, tastesLine, TIMEOUT_MS, wantedFor, WORST_CASE_CALL_USD, type TasteCounts, type Usage,
} from "./rules.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (status: number, code: string, error: string) => json({ code, error }, status);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Plan with AI's cap check allows for a $0.06 call; an Explore call can cost up to this much more. */
const EXTRA_HEADROOM_USD = Math.max(0, WORST_CASE_CALL_USD - 0.06);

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
  if (!user) return fail(401, "signed_out", "Sign in to explore ideas.");

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(400, "bad_request", "Bad request.");
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
  const cap = readCap(Deno.env.get("AI_DAILY_CAP_USD"));
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  if (body.probe === true) return json({ ai_key_set: apiKey.length > 0 });

  const tripId = String(body.trip_id ?? "");
  if (!UUID.test(tripId)) return fail(400, "bad_request", "Which trip?");
  const { data: me } = await asCaller.from("travelers").select("role").eq("trip_id", tripId).eq("user_id", user.id).maybeSingle();
  if (me?.role !== "owner") return fail(403, "not_owner", "Only the trip's owners can find new ideas.");
  if (!apiKey) return fail(503, "not_set_up", "Explore isn't set up yet. Add plans by hand for now.");

  const [{ data: trip }, { data: stops }, { data: items }, { data: people }, { data: existing }] = await Promise.all([
    asCaller.from("trips").select("name, start_date, end_date").eq("id", tripId).single(),
    asCaller.from("stops").select("name, start_date, end_date").eq("trip_id", tripId).order("position"),
    asCaller.from("items").select("kind, title, day, end_day, part, location, link").eq("trip_id", tripId).order("day"),
    asCaller.from("travelers").select("id").eq("trip_id", tripId),
    admin.from("trip_ideas").select("title").eq("trip_id", tripId),
  ]);
  if (!trip) return fail(404, "bad_request", "That trip wasn't found.");
  const stopList = (stops ?? []).slice(0, MAX_STOPS) as { name: string; start_date: string; end_date: string }[];
  if (stopList.length === 0) return fail(422, "no_stops", "Add where you're going first (Stops and dates), so Explore knows where to look.");
  const stop = stopList.find((s) => s.name === body.stop) ?? stopList[0];
  const plans = (items ?? []) as { kind: string; title: string; day: string; end_day: string | null; part: string; location: string | null; link: string | null }[];
  // A stop that already has somewhere to stay doesn't get places to stay (unless asked for more of them).
  const hasStay = plans.some((p) => p.kind === "stay" && p.day <= stop.end_date && p.day >= stop.start_date);
  const stays = staysFor(plans, stop);
  // Ask TripTab AI on Explore (Mike's 12/12 ask): the group's own words, six ideas in any kinds.
  const ask = askText(body.ask);
  const kinds = kindsFor(ask ? null : body.category, hasStay);
  const searches = ask || kinds.length === 1 ? SEARCHES_ONE : SEARCHES_ALL;

  const testRun = body.test_run === true;
  const log = (result: string, usage: Usage | null, ms: number | null, ideas: number | null) =>
    admin.from("ai_calls").insert({
      trip_id: tripId, user_id: user.id, feature: "explore", model: MODEL, effort: EFFORT, input_kind: "text",
      input_chars: ask?.length ?? 0, input_tokens: usage?.input_tokens ?? 0, output_tokens: usage?.output_tokens ?? 0,
      cache_read_tokens: usage?.cache_read_tokens ?? 0, cache_write_tokens: usage?.cache_write_tokens ?? 0,
      searches: usage?.searches ?? 0, cost_usd: usage ? costUsd(usage) : 0, latency_ms: ms, result, plans_proposed: ideas, test_run: testRun,
    }).select("id").single();

  // Counted in the database (security audit, 11/22), the same caps every AI feature shares.
  const { data: today, error: capError } = await admin.rpc("ai_spend_today", { p_since: nyDayStart(), p_user: user.id }).single<{ spent: number; mine: number }>();
  if (capError || !today) return fail(500, "error", "Couldn't check today's AI budget, so nothing was sent. Try again.");
  const blocked = capDecision(cap, Number(today.spent) + EXTRA_HEADROOM_USD, Number(today.mine));
  if (blocked) {
    await log(blocked.code, null, null, null);
    return fail(429, blocked.code, blocked.message);
  }

  // The group's tastes as counts with no names (C51), only once 3 or more have answered (C53).
  let tastes: string | null = null;
  const { data: tasteCounts, error: tasteError } = await admin.rpc("trip_taste_counts", { p_trip: tripId });
  if (!tasteError) tastes = tastesLine(tasteCounts as TasteCounts | null);

  const shown = (existing ?? []).map((r) => r.title as string);
  const prompt = explorePrompt({ trip, stop, people: (people ?? []).length, plans, shown, kinds, tastes, ask, stays });

  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: TIMEOUT_MS });
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const usage: Usage = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, searches: 0 };
  const searchUrls: string[] = [];
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  const started = Date.now();
  let proposed: unknown = undefined;
  let refused = false;
  let retried = false;
  const taken = [...plans.map((p) => p.title), ...shown];
  const wanted = wantedFor(kinds, ask);
  // The fullest answer so far, by how many ideas pass the checks.
  let best: { raw: unknown; kept: number } | null = null;

  try {
    for (let turn = 0; turn < 4; turn++) {
      const response = await client.messages.create(
        {
          model: MODEL,
          max_tokens: MAX_TOKENS,
          output_config: { effort: EFFORT },
          system: EXPLORE_SYSTEM_PROMPT,
          tools: [
            { type: "web_search_20250305", name: "web_search", max_uses: searches },
            EXPLORE_TOOL as unknown as Anthropic.Tool,
          ],
          messages,
        },
        { signal },
      );
      usage.input_tokens += response.usage.input_tokens;
      usage.output_tokens += response.usage.output_tokens;
      usage.cache_read_tokens += response.usage.cache_read_input_tokens ?? 0;
      usage.cache_write_tokens += response.usage.cache_creation_input_tokens ?? 0;
      usage.searches += response.usage.server_tool_use?.web_search_requests ?? 0;
      let callId: string | null = null;
      // Every client tool call needs its own answer on a retry, even a second offer_ideas.
      const callIds: string[] = [];
      for (const block of response.content) {
        if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          for (const r of block.content) if (r.type === "web_search_result") searchUrls.push(r.url);
        }
        if (block.type === "tool_use" && block.name === EXPLORE_TOOL.name) {
          proposed = block.input;
          callId = block.id;
          callIds.push(block.id);
        }
      }
      if (response.stop_reason === "refusal") refused = true;
      // At low effort the model sometimes hands back an empty or thin list after searching (the 12/12
      // eval: 4 of 10 empty, then 1 of 10 with one idea). Once, it's told what was kept and why, and
      // asked again with what it already found: no new searches needed, about half a cent.
      if (callId !== null) {
        const check = checkIdeas(proposed, searchUrls, taken, kinds, stop, ask);
        const kept = check?.ideas.length ?? 0;
        if (!best || kept > best.kept) best = { raw: proposed, kept };
        if (kept * 2 < wanted && !retried && searchUrls.length > 0) {
          retried = true;
          proposed = undefined;
          const have = new Map<string, number>();
          for (const i of check?.ideas ?? []) have.set(i.category, (have.get(i.category) ?? 0) + 1);
          const short = ask ? "" : kinds.filter((k) => (have.get(k) ?? 0) < countFor(kinds)).join(", ");
          const why = Object.entries(check?.reasons ?? {}).map(([r, n]) => `${n} ${r === "source" ? "had a source_url that wasn't one of your search results" : r === "repeat" ? "repeated a plan or an idea already shown" : r === "event_date" ? "were events without a date inside the stop" : `failed (${r})`}`).join("; ");
          messages.push({ role: "assistant", content: response.content });
          messages.push({
            role: "user",
            content: callIds.map((id) => ({
              type: "tool_result" as const, tool_use_id: id, is_error: true,
              content: `Only ${kept} of the ${wanted} ideas asked for could be kept${why ? ` (${why})` : ""}. Kinds still short: ${short || "none"}. Call offer_ideas once more with the full set, using the places in your search results above, each with the exact source_url of the result that names it.`,
            })),
          });
          continue;
        }
      }
      if (response.stop_reason !== "pause_turn" || proposed !== undefined) break;
      messages.push({ role: "assistant", content: response.content });
    }
  } catch (error) {
    const ms = Date.now() - started;
    const timedOut = signal.aborted || error instanceof Anthropic.APIConnectionTimeoutError;
    await log(timedOut ? "timeout" : "error", usage, ms, null);
    if (timedOut) return fail(504, "timeout", "Finding ideas took too long, so it was stopped. Try again.");
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      return fail(503, "not_set_up", "TripTab's AI key isn't working. Add plans by hand, and let Mike know.");
    }
    if (error instanceof Anthropic.RateLimitError) return fail(429, "busy", "The AI is busy right now. Try again in a minute.");
    if (error instanceof Anthropic.APIError && (error.status === 402 || error.type === "billing_error" || /credit|spend limit|usage limit/i.test(error.message))) {
      return fail(429, "credit_used", "TripTab's AI credit for the month is used up. Add plans by hand; it comes back when the credit resets.");
    }
    if (error instanceof Anthropic.APIError) {
      console.error("claude api error", error.status, error.type, retried ? "on the retry" : "first call", error.message.slice(0, 200));
      return fail(502, "error", "The AI couldn't find ideas just now. Try again.");
    }
    console.error("explore error", error instanceof Error ? error.name : "unknown");
    return fail(500, "error", "Something went wrong. Nothing was saved; try again.");
  }

  const ms = Date.now() - started;
  if (refused) {
    await log("refused", usage, ms, null);
    return fail(422, "refused", "The AI declined that. Add plans by hand.");
  }
  if (best && (proposed === undefined || (checkIdeas(proposed, searchUrls, taken, kinds, stop, ask)?.ideas.length ?? 0) < best.kept)) proposed = best.raw;
  const checked = proposed === undefined ? null : checkIdeas(proposed, searchUrls, taken, kinds, stop, ask);
  if (!checked || checked.ideas.length === 0) {
    await log(proposed === undefined ? "no_plans" : checked ? "no_plans" : "invalid_output", usage, ms, 0);
    // A test run says why, so the eval can tell a thin search from ideas that failed the checks.
    const debug = testRun ? { proposed: proposed !== undefined, raw: Array.isArray((proposed as { ideas?: unknown[] } | undefined)?.ideas) ? (proposed as { ideas: unknown[] }).ideas.length : null, reasons: checked?.reasons ?? null, searched: searchUrls.length } : undefined;
    return json({ code: "no_ideas", error: "The AI couldn't find ideas for that just now. Try again.", debug, cost_usd: costUsd(usage) }, 422);
  }
  const { data: saved, error: saveError } = await admin
    .from("trip_ideas")
    .insert(checked.ideas.map((i, n) => ({ ...i, trip_id: tripId, stop: stop.name, position: n, made_by: user.id })))
    .select("*");
  if (saveError) {
    await log("error", usage, ms, checked.ideas.length);
    return fail(saveError.code === "23514" ? 409 : 500, "error", saveError.code === "23514" ? "This trip has all the ideas it can hold. Take some off first." : "Couldn't save the ideas. Try again.");
  }
  const { data: row } = await log("ok", usage, ms, checked.ideas.length);
  return json({
    ideas: saved ?? [],
    stop: stop.name,
    kinds,
    note: checked.note,
    dropped: checked.dropped,
    reasons: checked.reasons,
    tastes_used: Boolean(tastes),
    call_id: row?.id ?? null,
    usage: { ...usage, cost_usd: costUsd(usage), latency_ms: ms, model: MODEL, effort: EFFORT },
  });
});
