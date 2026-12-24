/**
 * Payment schedules (T7, Mike's 11/23 ski trip test, C63), against the live database (TripTab dev):
 * an Owner adds, marks paid and removes a plan's payments; everyone on the trip reads them; a Viewer
 * can't change them; nobody puts a payment on another trip's plan, names a payer from another trip
 * or links another trip's to-do (AGENTS.md rule 10); strangers and signed-out visitors see nothing.
 * And the money rules from the 12/23 pressure test: the database keeps a plan's bill equal to its paid
 * payments, whoever saves first. Run: npm run test:rls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { client, signedIn } from "./test/live";

let owner: SupabaseClient;
let viewer: SupabaseClient;
let stranger: SupabaseClient;
let tripId: string;
let theirTrip: string;
let item: string;
let theirItem: string;
let mike: string;
let vic: string;
let stan: string;
let theirTodo: string;

const row = (over: Record<string, unknown> = {}) => ({
  trip_id: tripId,
  item_id: item,
  position: 0,
  amount_cents: 110000,
  currency: "EUR",
  foreign_cents: 100000,
  due_day: null,
  paid: true,
  paid_on: "2026-11-18",
  paid_by: mike,
  ...over,
});
const rows = async (c: SupabaseClient) => (await c.from("plan_payments").select("id, amount_cents, paid").eq("item_id", item).order("position")).data ?? [];

beforeAll(async () => {
  [owner, viewer, stranger] = await Promise.all([signedIn("pp-owner", "Mike"), signedIn("pp-viewer", "Vic"), signedIn("pp-stranger", "Stan")]);
  const trip = async (c: SupabaseClient, name: string, me: string) =>
    (await c.rpc("create_trip", { p_name: name, p_stops: [{ name: "Chamonix", start_date: "2027-02-05", end_date: "2027-02-12" }], p_my_name: me })).data as string;
  const spot = async (c: SupabaseClient, t: string, name: string) => (await c.from("travelers").select("id").eq("trip_id", t).eq("name", name).single()).data!.id as string;
  tripId = await trip(owner, "RLS test: payment schedule", "Mike");
  theirTrip = await trip(stranger, "RLS test: Stan's schedule trip", "Stan");
  vic = (await owner.from("travelers").insert({ trip_id: tripId, name: "Vic", role: "viewer" }).select("id").single()).data!.id as string;
  const { data: link } = await owner.from("trip_links").select("token").eq("trip_id", tripId).single();
  await viewer.rpc("join_trip", { p_token: link!.token, p_traveler_id: vic });
  mike = await spot(owner, tripId, "Mike");
  stan = await spot(stranger, theirTrip, "Stan");
  const stay = async (c: SupabaseClient, t: string) =>
    (await c.from("items").insert({ trip_id: t, kind: "stay", title: "Chalet", day: "2027-02-05", part: "night", end_day: "2027-02-12" }).select("id").single()).data!.id as string;
  item = await stay(owner, tripId);
  theirItem = await stay(stranger, theirTrip);
  theirTodo = (await stranger.from("action_items").insert({ trip_id: theirTrip, title: "Pay Chalet: payment 2" }).select("id").single()).data!.id as string;
});

afterAll(async () => {
  await owner?.from("trips").delete().eq("id", tripId);
  await stranger?.from("trips").delete().eq("id", theirTrip);
});

describe("a plan's payment schedule", () => {
  it("is added, marked paid and read by an Owner; everyone on the trip reads it", async () => {
    expect((await owner.from("plan_payments").insert(row())).error).toBeNull();
    const todo = (await owner.from("action_items").insert({ trip_id: tripId, title: "Pay Chalet: payment 2", assignee: mike, due_day: "2026-12-11" }).select("id").single()).data!.id;
    const second = await owner.from("plan_payments").insert(row({ position: 1, amount_cents: 220000, foreign_cents: 200000, paid: false, paid_on: null, due_day: "2026-12-11", action_id: todo })).select("id").single();
    expect(second.error).toBeNull();
    expect((await rows(viewer)).map((r) => [r.amount_cents, r.paid])).toEqual([[110000, true], [220000, false]]);
    expect((await owner.from("plan_payments").update({ paid: true, paid_on: "2026-12-10" }).eq("id", second.data!.id).select("id")).data).toHaveLength(1);
    expect((await rows(owner)).every((r) => r.paid)).toBe(true);
  });

  it("can't be changed by a Viewer", async () => {
    expect((await viewer.from("plan_payments").insert(row({ paid_by: vic }))).error?.code).toBe("42501");
    const [first] = await rows(owner);
    expect((await viewer.from("plan_payments").update({ amount_cents: 1 }).eq("id", first.id).select("id")).data).toEqual([]);
    await viewer.from("plan_payments").delete().eq("id", first.id);
    expect((await rows(owner)).length).toBe(2);
  });

  it("can't go on another trip's plan, name a payer from another trip or link another trip's to-do", async () => {
    expect((await owner.from("plan_payments").insert(row({ item_id: theirItem }))).error?.code).toBe("42501");
    expect((await owner.from("plan_payments").insert(row({ paid_by: stan }))).error?.code).toBe("42501");
    expect((await owner.from("plan_payments").insert(row({ action_id: theirTodo }))).error?.code).toBe("42501");
    expect((await stranger.from("plan_payments").insert(row({ trip_id: theirTrip, item_id: item, paid_by: stan }))).error?.code).toBe("42501");
  });

  it("is invisible to someone off the trip, and to anyone signed out", async () => {
    expect(await rows(stranger)).toEqual([]);
    expect(((await client().from("plan_payments").select("id")).data ?? []).length).toBe(0);
    expect((await client().from("plan_payments").insert(row())).error).not.toBeNull();
  });

  it("goes when its plan does", async () => {
    await owner.from("items").delete().eq("id", item);
    expect(((await owner.from("plan_payments").select("id").eq("trip_id", tripId)).data ?? []).length).toBe(0);
  });
});

describe("a plan's payments make its bill (12/23)", () => {
  const plan = async (title: string) =>
    (await owner.from("items").insert({ trip_id: tripId, kind: "meal", title, day: "2027-02-06", part: "evening" }).select("id").single()).data!.id as string;
  const pay = (id: string, position: number, cents: number, who: string, paid = true) =>
    row({ item_id: id, position, amount_cents: cents, currency: null, foreign_cents: null, paid, paid_on: paid ? "2027-02-06" : null, paid_by: who });
  const add = async (...rows: ReturnType<typeof pay>[]) => (await owner.from("plan_payments").insert(rows)).error;
  /** The plan's bill: its total, Mike's share and Vic's; null when it has none. */
  const bill = async (id: string) => {
    const { data } = await owner.from("expenses").select("total_cents, expense_shares(traveler_id, amount_cents)").eq("item_id", id).eq("own", false).maybeSingle();
    if (!data) return null;
    const share = (t: string) => (data.expense_shares as { traveler_id: string; amount_cents: number }[]).find((s) => s.traveler_id === t)?.amount_cents ?? 0;
    return [data.total_cents, share(mike), share(vic)];
  };
  const confirm = (id: string, total: number, his: number, theirs: number, by = owner) =>
    by.rpc("confirm_item", { p_item: id, p_total_cents: total, p_paid_by: mike, p_split_mode: "exact", p_shares: [{ traveler_id: mike, amount_cents: his }, { traveler_id: vic, amount_cents: theirs }] });

  it("adds up what several people paid, and keeps a custom split as the total moves", async () => {
    const id = await plan("Dinner and bar");
    expect(await add(pay(id, 0, 10000, mike))).toBeNull();
    expect(await bill(id)).toEqual([10000, 5000, 5000]);
    expect((await confirm(id, 10000, 7500, 2500)).error).toBeNull();
    expect(await add(pay(id, 1, 6000, vic))).toBeNull();
    expect(await bill(id)).toEqual([16000, 12000, 4000]);
    await owner.from("plan_payments").delete().eq("item_id", id);
    expect(await bill(id)).toBeNull();
    expect((await owner.from("items").select("status").eq("id", id).single()).data!.status).toBe("planned");
  });

  it("counts both when two payments land at once", async () => {
    const id = await plan("Two at once");
    expect(await Promise.all([add(pay(id, 0, 10000, mike)), add(pay(id, 1, 6000, vic))])).toEqual([null, null]);
    expect(await bill(id)).toEqual([16000, 8000, 8000]);
  });

  it("leaves a logged cost alone until payments cover it", async () => {
    const id = await plan("Logged first");
    expect((await confirm(id, 30000, 20000, 10000)).error).toBeNull();
    expect(await add(pay(id, 0, 5000, mike, false))).toBeNull();
    expect(await bill(id)).toEqual([30000, 20000, 10000]);
    expect((await add(pay(id, 1, 5000, mike)))?.message).toMatch(/already has a cost/);
    expect(await bill(id)).toEqual([30000, 20000, 10000]);
    expect(await add(pay(id, 1, 25000, mike), pay(id, 2, 5000, vic))).toBeNull();
    expect(await bill(id)).toEqual([30000, 20000, 10000]);
  });

  it("counts only what's paid when part of a logged cost is still to pay", async () => {
    const id = await plan("Part still to pay");
    expect((await confirm(id, 30000, 20000, 10000)).error).toBeNull();
    expect(await add(pay(id, 0, 24000, mike), pay(id, 1, 6000, vic, false))).toBeNull();
    expect(await bill(id)).toEqual([24000, 16000, 8000]);
    await owner.from("plan_payments").update({ paid: true }).eq("item_id", id).eq("position", 1);
    expect(await bill(id)).toEqual([30000, 20000, 10000]);
  });

  it("can't have its bill changed or undone apart from the payments, by an Owner or a Viewer", async () => {
    const id = await plan("Locked");
    expect(await add(pay(id, 0, 10000, mike))).toBeNull();
    expect((await confirm(id, 100, 50, 50)).error?.message).toMatch(/comes from its payments/);
    expect((await owner.rpc("unconfirm_item", { p_item: id })).error?.message).toMatch(/comes from its payments/);
    expect((await owner.from("items").update({ pay_mode: "own" }).eq("id", id).select("id")).error).not.toBeNull();
    expect((await confirm(id, 10000, 0, 10000, viewer)).error?.code).toBe("42501");
    expect((await confirm(id, 10000, 0, 10000, stranger)).error?.code).toBe("42501");
    expect(await bill(id)).toEqual([10000, 5000, 5000]);
  });

  it("keeps someone who made a payment on the trip", async () => {
    const pat = (await owner.from("travelers").insert({ trip_id: tripId, name: "Pat", role: "viewer" }).select("id").single()).data!.id as string;
    const id = await plan("Pat's check");
    // Still to pay, so Pat is on no cost yet: only the payment holds them.
    expect(await add(pay(id, 0, 6000, pat, false))).toBeNull();
    expect((await owner.from("travelers").delete().eq("id", pat)).error?.code).toBe("23503");
    expect((await owner.from("plan_payments").select("id").eq("item_id", id)).data).toHaveLength(1);
  });
});
