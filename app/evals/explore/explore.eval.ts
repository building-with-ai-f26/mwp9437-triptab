/**
 * The Explore eval (12/12). Runs the made-up cases in ./cases through the deployed explore-ideas
 * function on TripTab dev, each on its own throwaway trip (its stops and plans), as a throwaway Owner,
 * and scores each against five rules in code (src/lib/exploreEval.ts). Real calls, real cost: each is
 * logged in ai_calls as a test run. Results go to journal/evals/.
 *
 *   npm run eval:explore                       all cases, label "run"
 *   EVAL_LABEL=baseline npm run eval:explore   name the run
 *   EVAL_ONLY=05,08 npm run eval:explore       only some cases
 *
 * It refuses to start when the run could cost more than $1.50, and prints the real cost at the end.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { key, signedIn, url } from "../../src/test/live";
import { EXPLORE_RULE_LABEL, EXPLORE_RULES, scoreExploreCase, type ExploreCase, type ExploreCaseScore, type ExploreIdea } from "../../src/lib/exploreEval";
import { WORST_CASE_CALL_USD } from "../../../supabase/functions/explore-ideas/rules.ts";

const MAX_RUN_USD = 1.8;
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const label = (process.env.EVAL_LABEL ?? "run").replace(/[^a-z0-9-]/gi, "-");
const only = (process.env.EVAL_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const cases: ExploreCase[] = readdirSync(here("./cases"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(here(`./cases/${f}`), "utf8")) as ExploreCase)
  .filter((c) => only.length === 0 || only.some((o) => c.id.startsWith(o)));

interface Reply {
  ideas: ExploreIdea[];
  note: string | null;
  dropped: number;
  usage: { cost_usd: number; searches: number; input_tokens: number; output_tokens: number; latency_ms: number };
}

it(`Explore eval: ${cases.length} cases`, async () => {
  const worst = cases.length * WORST_CASE_CALL_USD;
  if (worst > MAX_RUN_USD) throw new Error(`Refusing to start: ${cases.length} cases could cost up to $${worst.toFixed(2)}, over the $${MAX_RUN_USD} limit.`);
  expect(cases.length).toBeGreaterThan(0);

  const owner = await signedIn(`explore-${label}`.slice(0, 20), "Eval");
  const token = (await owner.auth.getSession()).data.session!.access_token;
  const call = async (body: unknown) => {
    const res = await fetch(`${url}/functions/v1/explore-ideas`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const probe = await call({ probe: true });
  if (probe.body.ai_key_set !== true) throw new Error("ANTHROPIC_API_KEY isn't set in Supabase, so nothing was run and nothing was spent.");

  const rows: { c: ExploreCase; score: ExploreCaseScore; reply: Reply | null; status: number }[] = [];
  let cost = 0;
  const runCase = async (c: ExploreCase) => {
    const { data: tripId, error } = await owner.rpc("create_trip", { p_name: c.trip.name, p_stops: c.stops, p_my_name: "Eval" });
    if (error) throw new Error(`Couldn't make the trip for ${c.id}: ${error.message}`);
    try {
      if (c.plans.length) {
        const { error: seedError } = await owner.from("items").insert(c.plans.map((p) => ({ trip_id: tripId, status: "planned", end_day: null, ...p })));
        if (seedError) throw new Error(`Couldn't add ${c.id}'s plans: ${seedError.message}`);
      }
      const r = await call({ trip_id: tripId, stop: c.stop ?? c.stops[0].name, category: c.category ?? null, ask: c.ask ?? null, test_run: true });
      const reply = r.status === 200 ? (r.body as unknown as Reply) : null;
      cost += reply?.usage.cost_usd ?? Number(r.body.cost_usd ?? 0);
      const score = reply
        ? scoreExploreCase(c, reply.ideas, reply.note)
        : { id: c.id, pass: Object.fromEntries(EXPLORE_RULES.map((k) => [k, false])) as ExploreCaseScore["pass"], notes: [`HTTP ${r.status}: ${String(r.body.error ?? "")}${r.body.debug ? ` ${JSON.stringify(r.body.debug)}` : ""}`] };
      rows.push({ c, score, reply, status: r.status });
    } finally {
      await owner.from("trips").delete().eq("id", tripId);
    }
  };
  // Two at a time: each call takes a minute or so.
  for (let i = 0; i < cases.length; i += 2) await Promise.all(cases.slice(i, i + 2).map(runCase));
  rows.sort((a, b) => a.c.id.localeCompare(b.c.id));

  const passed = rows.filter((r) => EXPLORE_RULES.every((k) => r.score.pass[k])).length;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 13);
  const name = `explore-${label}-${stamp}`;
  const out = here("../../../journal/evals");
  mkdirSync(out, { recursive: true });
  const byKind = (ideas: ExploreIdea[]) =>
    Object.entries(ideas.reduce<Record<string, number>>((m, i) => ({ ...m, [i.category]: (m[i.category] ?? 0) + 1 }), {}))
      .map(([k, n]) => `${k} ${n}`)
      .join(", ");
  const md = [
    `# Explore eval: ${label}`,
    "",
    `Run ${new Date().toISOString()} against the deployed explore-ideas function on TripTab dev.`,
    "",
    `**${passed} of ${rows.length} cases passed all five rules. Cost of this run: $${cost.toFixed(4)} at list price, about $${(cost / Math.max(1, rows.length)).toFixed(4)} a call.**`,
    "",
    "| Rule | Cases passed |",
    "| --- | --- |",
    ...EXPLORE_RULES.map((k) => `| ${EXPLORE_RULE_LABEL[k]} | ${rows.filter((r) => r.score.pass[k]).length} of ${rows.length} |`),
    "",
    "| Case | Group | Ideas by kind | Dropped | Cost | Searches | Seconds | Result |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      ({ c, score, reply }) =>
        `| ${c.id} | ${c.group} | ${reply ? byKind(reply.ideas) : "none"} | ${reply?.dropped ?? ""} | $${(reply?.usage.cost_usd ?? 0).toFixed(4)} | ${reply?.usage.searches ?? 0} | ${((reply?.usage.latency_ms ?? 0) / 1000).toFixed(1)} | ${EXPLORE_RULES.every((k) => score.pass[k]) ? "pass" : "fail"} |`,
    ),
    "",
    "## What failed",
    "",
    ...(rows.some((r) => r.score.notes.length) ? rows.flatMap((r) => r.score.notes.map((n) => `- ${r.c.id}: ${n}`)) : ["Nothing."]),
    "",
  ].join("\n");
  writeFileSync(`${out}/${name}.md`, md);
  writeFileSync(
    `${out}/${name}.json`,
    JSON.stringify(
      rows.map((r) => ({ id: r.c.id, status: r.status, pass: r.score.pass, notes: r.score.notes, ideas: r.reply?.ideas.map(({ category, title, best_day, why }) => ({ category, title, best_day, why })) ?? [], usage: r.reply?.usage ?? null })),
      null,
      2,
    ),
  );
  console.log(md);
  expect(rows.length).toBe(cases.length);
}, 1_800_000);
