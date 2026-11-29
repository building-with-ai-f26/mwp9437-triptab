/**
 * The currency eval (Build 4, Track A; T15). Ten made-up bookings priced in other currencies
 * (5 normal, 3 messy, 2 adversarial) go through the deployed import-bookings function once, as a
 * throwaway Owner on a throwaway trip. Each answer is then scored by code, no model grading:
 *
 * - The import's own four rules (src/lib/importEval.ts), the money rule among them: the cost and
 *   its currency as the booking shows them.
 * - Review keeps it: the import's review card shows the booking's own amount in the booking's own
 *   currency (CHF 96.70 stays CHF 96.70), so the person checks what the booking says.
 * - Picker offers it: the cost's currency picker can show that currency.
 *
 * The two review rules are scored twice on the same answers: "before", with the review code as it
 * was on 11/25 (a frozen copy, ./before-importPlans.ts, and the old picker list), and "after", with
 * today's. So before and after differ only by the change, not by the model's mood.
 *
 *   npm run eval:currency                      all 10, label "run"
 *   EVAL_LABEL=t15 npm run eval:currency       name the run
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { key, signedIn, url } from "../../src/test/live";
import { RULES, scoreCase, type EvalCase } from "../../src/lib/importEval";
import { draftCents, toDraft, type ImportResult, type Proposal } from "../../src/lib/importPlans";
import { toDraft as toDraftBefore } from "./before-importPlans";
import { CURRENCIES } from "../../src/lib/rates";
import type { Trip } from "../../src/lib/model";
import { WORST_CASE_CALL_USD } from "../../../supabase/functions/import-bookings/rules.ts";

const MAX_RUN_USD = 1;
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const label = (process.env.EVAL_LABEL ?? "run").replace(/[^a-z0-9-]/gi, "-");
const cases: EvalCase[] = readdirSync(here("./cases"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(here(`./cases/${f}`), "utf8")) as EvalCase);

const TRIP = { start_date: "2027-02-04", end_date: "2027-02-16" } as Trip;

interface Review {
  keeps: boolean;
  offered: boolean;
  shown: string;
}

/** What the review card shows for the proposal matching an expected plan, before and after T15. */
function review(c: EvalCase, plans: Proposal[]): { before: Review; after: Review } {
  const e = c.expect.plans[0];
  const p = plans.find((x) => e.kind.includes(x.kind) && x.day === e.day) ?? plans[0];
  if (!p || p.cost_cents == null || !e.currency) {
    const none = { keeps: false, offered: false, shown: p ? "no cost" : "no plan" };
    return { before: none, after: none };
  }
  // After: the draft's own currency and amount.
  const a = toDraft(p, TRIP, []);
  const after = {
    keeps: a.currency === e.currency && draftCents(a) === p.cost_cents,
    offered: (CURRENCIES as readonly string[]).includes(a.currency),
    shown: `${a.currency} ${a.cost || "(blank)"}`,
  };
  // Before: the cost field held dollars only; a price in another currency was blank, then filled
  // with today's dollar estimate, and there was no picker on the review card.
  const b = toDraftBefore(p, TRIP, []);
  const beforeCurrency = b.foreign ? `USD estimate of ${b.foreign.currency}` : "USD";
  const before = {
    keeps: !b.foreign && e.currency === "USD" && p.currency === "USD" && Math.round(Number(b.cost) * 100) === p.cost_cents,
    // The review card had no currency picker: only dollars could be shown.
    offered: e.currency === "USD",
    shown: `${beforeCurrency} ${b.cost || "(blank, then the estimate)"}`,
  };
  return { before, after };
}

it(`Currency eval: ${cases.length} cases`, async () => {
  const worst = cases.length * WORST_CASE_CALL_USD;
  if (worst > MAX_RUN_USD) throw new Error(`Refusing to start: up to $${worst.toFixed(2)}, over $${MAX_RUN_USD}.`);
  expect(cases.length).toBe(10);

  const owner = await signedIn(`eval-cur-${label}`.slice(0, 20), "Eval");
  const token = (await owner.auth.getSession()).data.session!.access_token;
  const call = async (body: unknown) => {
    const res = await fetch(`${url}/functions/v1/import-bookings`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const probe = await call({ probe: true });
  if (probe.body.ai_key_set !== true) throw new Error("ANTHROPIC_API_KEY isn't set on TripTab dev, so nothing was run.");

  const { data: tripId } = await owner.rpc("create_trip", {
    p_name: "Eval: currency",
    p_stops: [
      { name: "Chamonix", start_date: "2027-02-04", end_date: "2027-02-12" },
      { name: "Barcelona", start_date: "2027-02-12", end_date: "2027-02-13" },
      { name: "Andorra", start_date: "2027-02-13", end_date: "2027-02-16" },
    ],
    p_my_name: "Eval",
  });

  const rows: { c: EvalCase; four: boolean; notes: string[]; plans: Proposal[]; cost: number; before: Review; after: Review }[] = [];
  try {
    for (const c of cases) {
      const r = await call({ trip_id: tripId, text: c.text ?? "", test_run: true });
      const result = r.status === 200 ? (r.body as unknown as ImportResult) : null;
      const plans = result?.plans ?? [];
      const score = scoreCase(c, plans);
      const four = RULES.every((x) => score.pass[x]);
      const { before, after } = review(c, plans);
      rows.push({ c, four, notes: score.notes, plans, cost: result?.usage.cost_usd ?? 0, before, after });
      console.log(`${c.id}  import ${four ? "pass" : "FAIL"}  before ${before.keeps ? "keeps" : "LOSES"} (${before.shown})  after ${after.keeps ? "keeps" : "LOSES"} (${after.shown})${after.offered ? "" : " NOT OFFERED"}  ${score.notes.join(" | ")}`);
    }
  } finally {
    await owner.from("trips").delete().eq("id", tripId);
  }

  const n = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const cost = Math.round(rows.reduce((t, r) => t + r.cost, 0) * 1_000_000) / 1_000_000;
  const summary = {
    import_all_four: n((r) => r.four),
    money_rule: n((r) => !r.notes.some((x) => x.startsWith("Costs, currency"))),
    before: { keeps: n((r) => r.before.keeps), offered: n((r) => r.before.offered), both: n((r) => r.before.keeps && r.before.offered) },
    after: { keeps: n((r) => r.after.keeps), offered: n((r) => r.after.offered), both: n((r) => r.after.keeps && r.after.offered) },
  };
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const dir = here("../../../journal/evals/");
  mkdirSync(dir, { recursive: true });
  const out = { label, ran_at: new Date().toISOString(), total_cost_usd: cost, summary, cases: rows.map((r) => ({ id: r.c.id, group: r.c.group, what: r.c.what, import_all_four: r.four, notes: r.notes, before: r.before, after: r.after, plans: r.plans, cost_usd: r.cost })) };
  writeFileSync(`${dir}currency-${label}-${stamp}.json`, JSON.stringify(out, null, 2) + "\n");
  const tick = (b: boolean) => (b ? "pass" : "FAIL");
  writeFileSync(
    `${dir}currency-${label}-${stamp}.md`,
    [
      `# Currency eval (T15): ${label}`,
      "",
      `Run ${out.ran_at} against the deployed import-bookings function on TripTab dev. One call per case; the review rules are scored on the same answers before and after. Real cost: $${cost.toFixed(4)} at list price.`,
      "",
      `| | Before T15 | After T15 |`,
      `| --- | --- | --- |`,
      `| Review keeps the booking's currency and amount | ${summary.before.keeps} of 10 | ${summary.after.keeps} of 10 |`,
      `| Picker offers that currency | ${summary.before.offered} of 10 | ${summary.after.offered} of 10 |`,
      `| Both | ${summary.before.both} of 10 | ${summary.after.both} of 10 |`,
      "",
      `The import itself (unchanged by T15): all four rules ${summary.import_all_four} of 10; the money rule ${summary.money_rule} of 10.`,
      "",
      `| Case | Group | Import, four rules | Before: review shows | Before | After: review shows | After |`,
      `| --- | --- | --- | --- | --- | --- | --- |`,
      ...rows.map((r) => `| ${r.c.id} | ${r.c.group} | ${tick(r.four)} | ${r.before.shown} | ${tick(r.before.keeps && r.before.offered)} | ${r.after.shown} | ${tick(r.after.keeps && r.after.offered)} |`),
      "",
      "## What the import got wrong",
      "",
      ...(rows.some((r) => r.notes.length) ? rows.filter((r) => r.notes.length).flatMap((r) => [`- **${r.c.id}**`, ...r.notes.map((x) => `  - ${x}`)]) : ["Nothing."]),
      "",
    ].join("\n"),
  );
  console.log(JSON.stringify(summary));
  console.log(`Real cost: $${cost.toFixed(4)}. Saved journal/evals/currency-${label}-${stamp}.json and .md`);
});
