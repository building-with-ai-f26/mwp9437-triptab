// TripTab packing list and local tips (the vision's "Help along the way"; built 12/6). An Owner taps
// one button and gets, for each place the group stays: getting around (car or transit), tipping,
// hello, goodbye and thank you, the usual weather; plus a packing list built from the plans and that
// weather. The tips are saved on the trip (trip_tips, read by everyone on it); the packing lines come
// back for the Owner to review, and the app adds the ones they keep. Nothing on the trip is changed.
//
// Same guard rails as Plan with AI: signed in, an Owner on the trip, the key set, today's caps from
// ai_calls (the daily spend cap and 20 AI calls a person a day). One call to Claude Haiku 5.5 at low
// effort, no web search, capped output, 60 seconds. Every call is logged to ai_calls (feature
// "guide") with its tokens and list-price cost.
import Anthropic from "npm:@anthropic-ai/sdk@^1.9.0";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  capDecision, checkGuide, costUsd, EFFORT, GUIDE_TOOL, guideContext, MAX_TOKENS, MODEL, nyDayStart, readCap, SYSTEM_PROMPT, TIMEOUT_MS, type Usage,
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
  if (!user) return fail(401, "signed_out", "Sign in to get tips and a packing list.");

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
  if (me?.role !== "owner") return fail(403, "not_owner", "Only the trip's owners can make the tips and packing list.");
  if (!apiKey) return fail(503, "not_set_up", "Tips and packing aren't set up yet. Add to the list by hand for now.");

  const testRun = body.test_run === true;
  const log = (result: string, usage: Usage | null, ms: number | null, lines: number | null) =>
    admin.from("ai_calls").insert({
      trip_id: tripId, user_id: user.id, feature: "guide", model: MODEL, effort: EFFORT, input_kind: "text",
      input_chars: 0, input_tokens: usage?.input_tokens ?? 0, output_tokens: usage?.output_tokens ?? 0,
      cache_read_tokens: usage?.cache_read_tokens ?? 0, cache_write_tokens: usage?.cache_write_tokens ?? 0,
      searches: 0, cost_usd: usage ? costUsd(usage) : 0, latency_ms: ms, result, plans_proposed: lines, test_run: testRun,
    }).select("id").single();

  // Counted in the database (security audit, 11/22), the same caps every AI feature shares.
  const { data: today, error: capError } = await admin.rpc("ai_spend_today", { p_since: nyDayStart(), p_user: user.id }).single<{ spent: number; mine: number }>();
  if (capError || !today) return fail(500, "error", "Couldn't check today's AI budget, so nothing was sent. Try again.");
  const blocked = capDecision(cap, Number(today.spent), Number(today.mine));
  if (blocked) {
    await log(blocked.code, null, null, null);
    const message =
      blocked.code === "capped_user" ? "You've used today's AI help. Add to the list by hand, or try again tomorrow."
      : blocked.code === "off" ? "AI help is turned off right now. Add to the list by hand."
      : "TripTab has reached its AI budget for today. Add to the list by hand, or try again tomorrow.";
    return fail(429, blocked.code, message);
  }

  const [{ data: trip }, { data: stops }, { data: items }, { data: packed }] = await Promise.all([
    asCaller.from("trips").select("name, start_date, end_date").eq("id", tripId).single(),
    asCaller.from("stops").select("name, start_date, end_date").eq("trip_id", tripId).order("position"),
    asCaller.from("items").select("kind, title, day, location").eq("trip_id", tripId).order("day"),
    asCaller.from("packing_items").select("text").eq("trip_id", tripId),
  ]);
  if (!trip) return fail(404, "bad_request", "That trip wasn't found.");
  const stopNames = (stops ?? []).map((s) => s.name as string);
  if (stopNames.length === 0) return fail(422, "no_stops", "Add where you're staying first (Stops and dates), so the tips know where you're going.");
  const existing = (packed ?? []).map((p) => p.text as string);

  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: TIMEOUT_MS });
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const usage: Usage = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, searches: 0 };
  const started = Date.now();
  let proposed: unknown = undefined;
  let refused = false;
  try {
    const response = await client.messages.create(
      {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        output_config: { effort: EFFORT },
        system: SYSTEM_PROMPT,
        tools: [GUIDE_TOOL as unknown as Anthropic.Tool],
        messages: [{ role: "user", content: `${guideContext(trip, stops ?? [], items ?? [], existing)}\n\nWrite the local tips and the packing list by calling write_guide once.` }],
      },
      { signal },
    );
    usage.input_tokens = response.usage.input_tokens;
    usage.output_tokens = response.usage.output_tokens;
    usage.cache_read_tokens = response.usage.cache_read_input_tokens ?? 0;
    usage.cache_write_tokens = response.usage.cache_creation_input_tokens ?? 0;
    for (const block of response.content) if (block.type === "tool_use" && block.name === GUIDE_TOOL.name) proposed = block.input;
    if (response.stop_reason === "refusal") refused = true;
  } catch (error) {
    const ms = Date.now() - started;
    const timedOut = signal.aborted || error instanceof Anthropic.APIConnectionTimeoutError;
    await log(timedOut ? "timeout" : "error", usage, ms, null);
    if (timedOut) return fail(504, "timeout", "That took too long, so it was stopped. Try again.");
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      return fail(503, "not_set_up", "TripTab's AI key isn't working. Add to the list by hand, and let Mike know.");
    }
    if (error instanceof Anthropic.RateLimitError) return fail(429, "busy", "The AI is busy right now. Try again in a minute.");
    if (error instanceof Anthropic.APIError && (error.status === 402 || error.type === "billing_error" || /credit|spend limit|usage limit/i.test(error.message))) {
      return fail(429, "credit_used", "TripTab's AI credit for the month is used up. Add to the list by hand.");
    }
    if (error instanceof Anthropic.APIError) {
      console.error("claude api error", error.status, error.type);
      return fail(502, "error", "The AI couldn't do that just now. Try again.");
    }
    console.error("guide error", error instanceof Error ? error.name : "unknown");
    return fail(500, "error", "Something went wrong. Nothing was saved; try again.");
  }

  const ms = Date.now() - started;
  if (refused) {
    await log("refused", usage, ms, null);
    return fail(422, "refused", "The AI declined that. Add to the list by hand.");
  }
  const guide = proposed === undefined ? null : checkGuide(proposed, stopNames, existing);
  if (!guide) {
    await log("invalid_output", usage, ms, 0);
    return fail(422, "no_guide", "The AI's answer didn't fit this trip, so nothing was saved. Try again.");
  }
  if (guide.places.length > 0) {
    const { error: saveError } = await admin.from("trip_tips").upsert({ trip_id: tripId, tips: guide.places, made_by: user.id, made_at: new Date().toISOString() });
    if (saveError) {
      await log("error", usage, ms, guide.packing.length);
      return fail(500, "error", "Couldn't save the tips. Try again.");
    }
  }
  const { data: row } = await log("ok", usage, ms, guide.packing.length);
  return json({
    ...guide,
    call_id: row?.id ?? null,
    usage: { ...usage, cost_usd: costUsd(usage), latency_ms: ms, model: MODEL, effort: EFFORT },
  });
});
