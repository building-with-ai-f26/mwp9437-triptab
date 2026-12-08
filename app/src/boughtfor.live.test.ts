/**
 * One person buys for part of the group (12/7), checked against the real database: on an "everyone
 * pays their own" plan, Vic buys lift tickets for Vic, Sam and Priya while Mike buys his own. The
 * people it covers count as booked, owe Vic their even part in everyone's Settle up, and can't be
 * covered twice. Run: npm run test:rls (needs app/.env.local, TripTab dev).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedIn } from "./test/live";
import { settle } from "./lib/ledger";
import type { ExpenseRow } from "./lib/api";
import type { Traveler } from "./lib/model";

let owner: SupabaseClient; // Mike, an owner
let vic: SupabaseClient; // a viewer, the buyer
let sam: SupabaseClient; // a viewer Vic buys for
let stranger: SupabaseClient;
let tripId: string;
const ids: Record<string, string> = {}; // Mike, Vic, Sam, Priya (added by name, never signed in)
let lifts: string;

const log = (c: SupabaseClient, who: string, cents: number, forNames: string[] = [], points = false) =>
  c.rpc("log_own_line", {
    p_item: lifts,
    p_traveler: ids[who],
    p_cents: cents,
    p_with_points: points,
    ...(forNames.length ? { p_for: forNames.map((n) => ids[n]) } : {}),
  });
const nameOf = (id: string) => Object.keys(ids).find((n) => ids[n] === id);
const marks = async (c: SupabaseClient) => {
  const { data } = await c.rpc("own_marks", { p_trip: tripId });
  return ((data as { item_id: string; traveler_id: string }[] | null) ?? [])
    .filter((m) => m.item_id === lifts)
    .map((m) => nameOf(m.traveler_id))
    .sort();
};
const status = async () => (await owner.from("items").select("status").eq("id", lifts).single()).data!.status;
const tab = async (c: SupabaseClient) =>
  ((await c.from("expenses").select("*, expense_shares(traveler_id, amount_cents, weight)").eq("trip_id", tripId)).data ?? []) as ExpenseRow[];
const travelers = () => Object.values(ids).map((id) => ({ id }) as Traveler);
const byName = (b: Record<string, number>) => Object.fromEntries(Object.entries(b).map(([id, v]) => [nameOf(id), v]));

beforeAll(async () => {
  [owner, vic, sam, stranger] = await Promise.all([
    signedIn("b-owner", "Mike"),
    signedIn("b-vic", "Vic"),
    signedIn("b-sam", "Sam"),
    signedIn("b-stranger", "Stan"),
  ]);
  const { data } = await owner.rpc("create_trip", {
    p_name: "RLS test: bought for others",
    p_stops: [{ name: "Verbier", start_date: "2027-02-05", end_date: "2027-02-08" }],
    p_my_name: "Mike",
  });
  tripId = data as string;
  await owner.from("travelers").insert([
    { trip_id: tripId, name: "Vic", role: "viewer" },
    { trip_id: tripId, name: "Sam", role: "viewer" },
    { trip_id: tripId, name: "Priya", role: "owner" },
  ]);
  const { data: people } = await owner.from("travelers").select("id, name").eq("trip_id", tripId);
  for (const p of people ?? []) ids[p.name] = p.id;
  const { data: link } = await owner.from("trip_links").select("token").eq("trip_id", tripId).single();
  await vic.rpc("join_trip", { p_token: link!.token, p_traveler_id: ids.Vic });
  await sam.rpc("join_trip", { p_token: link!.token, p_traveler_id: ids.Sam });
  const { data: item, error } = await owner
    .from("items")
    .insert({ trip_id: tripId, kind: "activity", title: "Lift tickets", day: "2027-02-06", part: "morning", status: "planned", pay_mode: "own" })
    .select("id")
    .single();
  expect(error).toBeNull();
  lifts = item!.id;
});

afterAll(async () => {
  if (tripId) await owner.from("trips").delete().eq("id", tripId);
});

describe("buying for part of the group", () => {
  it("Vic logs $300 for Vic, Sam and Priya: all three are booked, Mike isn't yet", async () => {
    const { data, error } = await log(vic, "Vic", 30000, ["Sam", "Priya"]);
    expect(error).toBeNull();
    expect(data).toBe("planned");
    expect(await marks(sam)).toEqual(["Priya", "Sam", "Vic"]);
    expect(await status()).toBe("planned");
  });

  it("splits evenly in whole cents, and the whole trip reads it; a stranger doesn't", async () => {
    for (const c of [owner, vic, sam]) {
      const line = (await tab(c)).find((e) => e.own && e.paid_by === ids.Vic)!;
      expect(line).toBeTruthy();
      expect(line.covers_others).toBe(true);
      expect(line.total_cents).toBe(30000);
      expect(Object.fromEntries(line.expense_shares.map((s) => [nameOf(s.traveler_id), s.amount_cents]))).toEqual({ Vic: 10000, Sam: 10000, Priya: 10000 });
    }
    expect(await tab(stranger)).toEqual([]);
  });

  it("everyone's Settle up matches: Sam and Priya each owe Vic $100, Mike owes nothing", async () => {
    const results = await Promise.all([owner, vic, sam].map(async (c) => settle(await tab(c), travelers())));
    for (const r of results) {
      expect(byName(r.balances)).toEqual({ Mike: 0, Vic: 20000, Sam: -10000, Priya: -10000 });
      expect(r.transfers.map((x) => [nameOf(x.from), nameOf(x.to), x.amountCents]).sort()).toEqual([
        ["Priya", "Vic", 10000],
        ["Sam", "Vic", 10000],
      ]);
    }
  });

  it("someone covered can't log a line of their own, and an owner can't log one for them", async () => {
    const own = await log(sam, "Sam", 9500);
    expect(own.error?.message).toMatch(/Vic already covered this one/);
    const forPriya = await log(owner, "Priya", 9500);
    expect(forPriya.error?.message).toMatch(/Vic already covered this one/);
  });

  it("Mike buys his own (the old four-argument call): everyone going is booked, so it's Confirmed, and his price stays private", async () => {
    const { data, error } = await owner.rpc("log_own_line", { p_item: lifts, p_traveler: ids.Mike, p_cents: 9500, p_with_points: false });
    expect(error).toBeNull();
    expect(data).toBe("confirmed");
    expect((await tab(sam)).some((e) => e.paid_by === ids.Mike)).toBe(false);
    const r = settle(await tab(sam), travelers());
    expect(byName(r.balances)).toEqual({ Mike: 0, Vic: 20000, Sam: -10000, Priya: -10000 });
  });

  it("nobody is covered twice: Mike can't add Vic or Sam to his", async () => {
    const { error } = await log(owner, "Mike", 19000, ["Sam"]);
    expect(error?.message).toMatch(/Sam is already booked on this plan/);
    const again = await log(owner, "Mike", 19000, ["Vic"]);
    expect(again.error?.message).toMatch(/Vic is already booked on this plan/);
  });

  it("covering others needs a price, and not points", async () => {
    expect((await log(owner, "Mike", 0, ["Priya"])).error?.message).toMatch(/Enter what it cost/);
    expect((await log(owner, "Mike", 9500, ["Priya"], true)).error?.message).toMatch(/Points stay on your own line/);
    // Someone not on this trip (a made-up id) is refused.
    const outsider = await owner.rpc("log_own_line", {
      p_item: lifts,
      p_traveler: ids.Mike,
      p_cents: 9500,
      p_with_points: false,
      p_for: ["00000000-0000-4000-8000-000000000001"],
    });
    expect(outsider.error?.message).toMatch(/Pick people on the trip/);
  });

  it("only the buyer (or an owner who entered it) changes it; a stranger can't log at all", async () => {
    expect((await log(sam, "Vic", 30000, ["Sam"])).error).not.toBeNull();
    expect((await log(stranger, "Vic", 30000, ["Sam"])).error).not.toBeNull();
  });

  it("Vic takes Priya off: she's no longer booked, the plan goes back to Planned, and the split follows", async () => {
    const { data, error } = await log(vic, "Vic", 20001, ["Sam"]);
    expect(error).toBeNull();
    expect(data).toBe("planned");
    expect(await marks(owner)).toEqual(["Mike", "Sam", "Vic"]);
    const line = (await tab(owner)).find((e) => e.own && e.paid_by === ids.Vic)!;
    expect(Object.fromEntries(line.expense_shares.map((s) => [nameOf(s.traveler_id), s.amount_cents]))).toEqual({ Vic: 10001, Sam: 10000 });
    expect(byName(settle(await tab(owner), travelers()).balances)).toEqual({ Mike: 0, Vic: 10000, Sam: -10000, Priya: 0 });
  });

  it("dropping everyone else makes it a private own line again", async () => {
    expect((await log(vic, "Vic", 10000)).error).toBeNull();
    expect((await tab(sam)).some((e) => e.paid_by === ids.Vic)).toBe(false);
    expect(await marks(owner)).toEqual(["Mike", "Vic"]);
  });

  it("clearing the buyer's line clears everyone it covered", async () => {
    expect((await log(vic, "Vic", 30000, ["Sam", "Priya"])).error).toBeNull();
    expect((await vic.rpc("clear_own_line", { p_item: lifts, p_traveler: ids.Vic })).error).toBeNull();
    expect(await marks(owner)).toEqual(["Mike"]);
    expect(byName(settle(await tab(owner), travelers()).balances)).toEqual({ Mike: 0, Vic: 0, Sam: 0, Priya: 0 });
  });
});
