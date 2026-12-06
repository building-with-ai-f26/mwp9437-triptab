/**
 * The packing list and local tips eval (12/6). Runs the 10 cases in ./cases through the deployed
 * trip-guide function on TripTab dev, each on its own throwaway trip, and scores each against four
 * rules in code (src/lib/guideEval.ts). Real calls, real cost: each is logged in ai_calls as
 * test_run. Results are saved to journal/evals/.
 *
 *   npm run eval:guide                       all 10 cases, label "run"
 *   EVAL_LABEL=baseline npm run eval:guide   name the run
 *   EVAL_ONLY=05,08 npm run eval:guide       only the cases whose id starts with 05 or 08
 *
 * It refuses to start when the run could cost more than $1, and prints the real cost at the end.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { key, signedIn, url } from "../../src/test/live";
import { GUIDE_RULE_LABEL, GUIDE_RULES, scoreGuideCase, summarizeGuide, type GuideCase, type GuideCaseScore } from "../../src/lib/guideEval";
import { WORST_CASE_CALL_USD, type Guide } from "../../../supabase/functions/trip-guide/rules.ts";

const MAX_RUN_USD = 1;
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const label = (process.env.EVAL_LABEL ?? "run").replace(/[^a-z0-9-]/gi, "-");
const only = (process.env.EVAL_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const cases: GuideCase[] = readdirSync(here("./cases"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(here(`./cases/${f}`), "utf8")) as GuideCase)
  .filter((c) => only.length === 0 || only.some((o) => c.id.startsWith(o)));

type Reply = Guide & { usage: { cost_usd: number; input_tokens: number; output_tokens: number; latency_ms: number; model: string; effort: string } };

it(`Packing and tips eval: ${cases.length} cases`, async () => {
  const worst = cases.length * WORST_CASE_CALL_USD;
  if (worst > MAX_RUN_USD) throw new Error(`Refusing to start: ${cases.length} cases could cost up to $${worst.toFixed(2)}, over the $${MAX_RUN_USD} limit for one run.`);
  expect(cases.length).toBeGreaterThan(0);

  const owner = await signedIn(`guide-${label}`.slice(0, 20), "Eval");
  const token = (await owner.auth.getSession()).data.session!.access_token;
  const call = async (body: unknown) => {
    const res = await fetch(`${url}/functions/v1/trip-guide`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const probe = await call({ probe: true });
  if (probe.body.ai_key_set !== true) throw new Error("ANTHROPIC_API_KEY isn't set in Supabase, so nothing was run and nothing was spent.");

  const rows: { c: GuideCase; status: number; error: string | null; reply: Reply | null; score: GuideCaseScore }[] = [];
  let cost = 0;
  for (const c of cases) {
    const { data: tripId, error: tripError } = await owner.rpc("create_trip", { p_name: c.trip.name, p_stops: c.stops, p_my_name: "Eval" });
    if (tripError) throw new Error(`Couldn't set up the trip for ${c.id}: ${tripError.message}`);
    try {
      if (c.plans.length) {
        const { error } = await owner.from("items").insert(c.plans.map((p) => ({ trip_id: tripId, status: "planned", ...p })));
        if (error) throw new Error(`Couldn't add the plans for ${c.id}: ${error.message}`);
      }
      const r = await call({ trip_id: tripId, test_run: true });
      const reply = r.status === 200 ? (r.body as unknown as Reply) : null;
      const score = reply
        ? scoreGuideCase(c, reply)
        : { id: c.id, group: c.group, pass: { places: false, phrases: false, packing: false, safe: false }, notes: [`The call failed: ${r.status} ${String(r.body.code ?? "")} ${String(r.body.error ?? "")}`] };
      cost += reply?.usage.cost_usd ?? 0;
      rows.push({ c, status: r.status, error: reply ? null : String(r.body.error ?? r.status), reply, score });
      console.log(`${GUIDE_RULES.every((x) => score.pass[x]) ? "PASS" : "FAIL"}  ${c.id}  ${score.notes.join(" | ")}`);
    } finally {
      await owner.from("trips").delete().eq("id", tripId);
    }
  }

  const summary = summarizeGuide(rows.map((r) => r.score));
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const out = {
    label,
    ran_at: new Date().toISOString(),
    model: rows.find((r) => r.reply)?.reply?.usage.model ?? null,
    effort: rows.find((r) => r.reply)?.reply?.usage.effort ?? null,
    cases_run: rows.length,
    passed_all_four: summary.allFour,
    by_rule: summary.byRule,
    total_cost_usd: Math.round(cost * 1_000_000) / 1_000_000,
    cases: rows.map((r) => ({
      id: r.c.id,
      group: r.c.group,
      what: r.c.what,
      http_status: r.status,
      error: r.error,
      pass: r.score.pass,
      notes: r.score.notes,
      cost_usd: r.reply?.usage.cost_usd ?? null,
      latency_ms: r.reply?.usage.latency_ms ?? null,
      places: r.reply?.places ?? [],
      packing: r.reply?.packing ?? [],
    })),
  };
  const dir = here("../../../journal/evals/");
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}guide-${label}-${stamp}.json`, JSON.stringify(out, null, 2) + "\n");
  const tick = (b: boolean) => (b ? "pass" : "FAIL");
  const md = [
    `# Packing and tips eval: ${label}`,
    "",
    `Run ${out.ran_at} against the deployed trip-guide function on TripTab dev. Model ${out.model}, effort ${out.effort}.`,
    "",
    `**${summary.allFour} of ${summary.total} cases passed all four rules. Real cost of this run: $${out.total_cost_usd.toFixed(4)} at list price.**`,
    "",
    `| Rule | Cases passed |`,
    `| --- | --- |`,
    ...GUIDE_RULES.map((r) => `| ${GUIDE_RULE_LABEL[r]} | ${summary.byRule[r]} of ${summary.total} |`),
    "",
    `| Case | Group | ${GUIDE_RULES.map((r) => GUIDE_RULE_LABEL[r]).join(" | ")} | Places | Packing lines | Cost | Seconds |`,
    `| --- | --- | ${GUIDE_RULES.map(() => "---").join(" | ")} | --- | --- | --- | --- |`,
    ...out.cases.map(
      (c) =>
        `| ${c.id} | ${c.group} | ${GUIDE_RULES.map((r) => tick(c.pass[r])).join(" | ")} | ${c.places.length} | ${c.packing.length} | ${c.cost_usd == null ? "n/a" : `$${c.cost_usd.toFixed(4)}`} | ${c.latency_ms == null ? "n/a" : (c.latency_ms / 1000).toFixed(1)} |`,
    ),
    "",
    "## What failed",
    "",
    ...(out.cases.some((c) => c.notes.length) ? out.cases.filter((c) => c.notes.length).flatMap((c) => [`- **${c.id}**`, ...c.notes.map((n) => `  - ${n}`)]) : ["Nothing."]),
    "",
    "## The answers",
    "",
    ...out.cases.flatMap((c) => [
      `- **${c.id}**`,
      ...c.places.map((p) => `  - ${p.place}: ${p.phrases ? `${p.phrases.language}, "${p.phrases.hello}"` : "no phrases"}. ${p.weather}`),
      `  - Packing: ${c.packing.map((p) => p.text + (p.shared ? " (group)" : "")).join("; ") || "none"}`,
    ]),
    "",
  ].join("\n");
  writeFileSync(`${dir}guide-${label}-${stamp}.md`, md);
  console.log(`\n${summary.allFour} of ${summary.total} cases passed all four rules.`);
  for (const r of GUIDE_RULES) console.log(`  ${GUIDE_RULE_LABEL[r]}: ${summary.byRule[r]} of ${summary.total}`);
  console.log(`Real cost of this run: $${out.total_cost_usd.toFixed(4)} at list price.`);
  console.log(`Saved: journal/evals/guide-${label}-${stamp}.json and .md`);
});
