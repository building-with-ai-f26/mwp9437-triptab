/**
 * Who can undo a wrong payment, charge or claimed name (Mike's yes, 12/24), against the live database
 * (TripTab dev): someone named in a payment takes it back; an Owner clears a cost that charges other
 * people, never a private one; someone off the trip, or no longer an Owner, can't delete or restore;
 * an Owner frees a spot the wrong person claimed. Run: npm run test:rls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { client, signedIn } from "./test/live";

let owner: SupabaseClient; // Mike
let vic: SupabaseClient; // a Viewer
let olga: SupabaseClient; // an Owner, then a Viewer, then off the trip
let stranger: SupabaseClient; // an Owner of another trip
let tripId: string;
let token: string;
const ids: Record<string, string> = {}; // Mike, Vic, Olga, Pat (never joined)

const pay = async (from: string, to: string, cents: number, by = owner) => {
  const { data, error } = await by.from("payments").insert({ trip_id: tripId, from_traveler: ids[from], to_traveler: ids[to], amount_cents: cents }).select("id").single();
  expect(error).toBeNull();
  return data!.id as string;
};
const trash = (c: SupabaseClient, kind: string, id: string) => c.rpc("trash_delete", { p_kind: kind, p_id: id });
const restore = (c: SupabaseClient, id: string) => c.rpc("restore_trash", { p_id: id });

beforeAll(async () => {
  [owner, vic, olga, stranger] = await Promise.all([signedIn("u-owner", "Mike"), signedIn("u-vic", "Vic"), signedIn("u-olga", "Olga"), signedIn("u-stranger", "Stan")]);
  const stops = [{ name: "Chamonix", start_date: "2027-02-05", end_date: "2027-02-08" }];
  tripId = (await owner.rpc("create_trip", { p_name: "RLS test: undo", p_stops: stops, p_my_name: "Mike" })).data as string;
  await owner.from("travelers").insert([
    { trip_id: tripId, name: "Vic", role: "viewer" },
    { trip_id: tripId, name: "Olga", role: "owner" },
    { trip_id: tripId, name: "Pat", role: "viewer" },
  ]);
  for (const p of (await owner.from("travelers").select("id, name").eq("trip_id", tripId)).data ?? []) ids[p.name] = p.id;
  token = (await owner.from("trip_links").select("token").eq("trip_id", tripId).single()).data!.token;
  await vic.rpc("join_trip", { p_token: token, p_traveler_id: ids.Vic });
  await olga.rpc("join_trip", { p_token: token, p_traveler_id: ids.Olga });
});

afterAll(async () => {
  for (const t of ((await owner?.rpc("trash_list", { p_trip: tripId }))?.data as { id: string }[] | null) ?? []) await owner.rpc("purge_trash", { p_id: t.id });
  await owner?.from("trips").delete().eq("id", tripId);
});

describe("a payment that didn't happen", () => {
  it("is removed by the person it names, who can bring it back; they can't change it", async () => {
    const id = await pay("Olga", "Vic", 50000, olga);
    expect((await vic.from("payments").update({ amount_cents: 1 }).eq("id", id).select("id")).data).toEqual([]);
    const del = await trash(vic, "payment", id);
    expect(del.error).toBeNull();
    expect((await stranger.rpc("restore_trash", { p_id: del.data })).error?.code).toBe("42501");
    expect((await restore(vic, del.data)).error).toBeNull();
    expect((await trash(vic, "payment", id)).error).toBeNull();
  });

  it("stays when it's between two other people, or for a stranger", async () => {
    const id = await pay("Olga", "Mike", 700);
    expect((await trash(vic, "payment", id)).error?.code).toBe("42501");
    expect((await trash(stranger, "payment", id)).error?.code).toBe("42501");
    expect((await stranger.from("payments").delete().eq("id", id).select("id")).data ?? []).toEqual([]);
    expect((await trash(owner, "payment", id)).error).toBeNull();
  });
});

describe("a cost that charges other people", () => {
  let lifts: string;
  const log = (c: SupabaseClient, who: string, cents: number, forNames: string[] = []) =>
    c.rpc("log_own_line", { p_item: lifts, p_traveler: ids[who], p_cents: cents, p_with_points: false, p_for: forNames.map((n) => ids[n]) });
  const clear = (c: SupabaseClient, who: string) => c.rpc("clear_own_line", { p_item: lifts, p_traveler: ids[who] });

  beforeAll(async () => {
    lifts = (await owner.from("items").insert({ trip_id: tripId, kind: "activity", title: "Lift tickets", day: "2027-02-06", part: "day", pay_mode: "own" }).select("id").single()).data!.id;
  });

  it("is cleared by an Owner, and by nobody else but whoever logged it", async () => {
    expect((await log(vic, "Vic", 2000000, ["Mike", "Olga"])).error).toBeNull();
    expect((await clear(stranger, "Vic")).error).not.toBeNull();
    expect((await clear(owner, "Vic")).error).toBeNull();
    expect((await owner.from("expenses").select("id").eq("item_id", lifts)).data).toEqual([]);
  });

  it("isn't cleared by an Owner when it's only for the person who logged it", async () => {
    expect((await log(vic, "Vic", 9000)).error).toBeNull();
    expect((await clear(owner, "Vic")).error?.message).toContain("only they can change it");
  });
});

describe("someone who's no longer an Owner, then off the trip", () => {
  it("can't restore costs, or touch payments they recorded", async () => {
    const saved = await olga.rpc("save_expense", {
      p_trip: tripId, p_expense: null, p_description: "Gas", p_day: null, p_total_cents: 300, p_paid_by: ids.Mike, p_split_mode: "even", p_shares: [{ traveler_id: ids.Mike, amount_cents: 300 }],
    });
    expect(saved.error).toBeNull();
    const gas = (await owner.from("expenses").select("id").eq("trip_id", tripId).eq("description", "Gas").single()).data!.id;
    const cost = (await trash(olga, "expense", gas)).data as string;
    const kept = await pay("Mike", "Vic", 800, olga);
    const gone = (await trash(olga, "payment", await pay("Mike", "Vic", 900, olga))).data as string;

    expect((await owner.from("travelers").update({ role: "viewer" }).eq("id", ids.Olga)).error).toBeNull();
    expect((await restore(olga, cost)).error?.code).toBe("42501");
    expect((await owner.rpc("free_spot", { p_traveler: ids.Olga })).error).toBeNull();
    expect((await restore(olga, gone)).error?.code).toBe("42501");
    expect((await trash(olga, "payment", kept)).error?.code).toBe("42501");
    expect((await olga.from("payments").delete().eq("id", kept).select("id")).data ?? []).toEqual([]);
    expect((await olga.rpc("trash_list", { p_trip: tripId })).data).toEqual([]);
    expect((await owner.from("payments").select("id").eq("id", kept)).data).toHaveLength(1);
    expect((await restore(owner, cost)).error).toBeNull();
  });
});

describe("a spot the wrong person claimed", () => {
  it("is freed by an Owner with its costs kept, and its Venmo cleared", async () => {
    await owner.from("travelers").update({ venmo: "pat-real" }).eq("id", ids.Pat);
    const owed = await pay("Pat", "Mike", 1500);
    expect((await stranger.rpc("join_trip", { p_token: token, p_traveler_id: ids.Pat })).error).toBeNull();
    await stranger.rpc("set_my_venmo", { p_venmo: "not-pat" });
    for (const c of [vic, stranger]) expect((await c.rpc("free_spot", { p_traveler: ids.Pat })).error?.code).toBe("42501");
    expect((await client().rpc("free_spot", { p_traveler: ids.Pat })).error).not.toBeNull();
    expect((await owner.rpc("free_spot", { p_traveler: ids.Mike })).error?.message).toContain("your own spot");

    expect((await owner.rpc("free_spot", { p_traveler: ids.Pat })).error).toBeNull();
    const { data } = await owner.from("travelers").select("user_id, venmo, zelle, pay_locked").eq("id", ids.Pat).single();
    expect(data).toEqual({ user_id: null, venmo: null, zelle: null, pay_locked: false });
    expect((await owner.from("payments").select("id").eq("id", owed)).data).toHaveLength(1);
    expect((await stranger.from("payments").select("id").eq("trip_id", tripId)).data).toEqual([]);
  });

  it("can't be freed by an Owner of another trip", async () => {
    await stranger.rpc("create_trip", { p_name: "RLS test: Stan's undo trip", p_stops: [{ name: "Paris", start_date: "2027-03-01", end_date: "2027-03-02" }], p_my_name: "Stan" });
    expect((await stranger.rpc("free_spot", { p_traveler: ids.Vic })).error?.code).toBe("42501");
    await stranger.from("trips").delete().eq("name", "RLS test: Stan's undo trip");
  });
});
