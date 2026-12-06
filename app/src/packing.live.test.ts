/**
 * Packing lists and local tips (12/6), against the live database (TripTab dev). Each person's own
 * list is theirs alone: only they see, add, tick or remove its lines, a Viewer included. Group lines
 * are added by Owners and ticked ("I'm bringing it") by anyone on the trip. Anyone suggests a line to
 * everyone in their own name; each person says no thanks with their own tick. Nobody ticks for
 * someone else or on another trip. Tips are written only by the trip-guide function; strangers see
 * nothing. Run: npm run test:rls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedIn } from "./test/live";

let owner: SupabaseClient;
let viewer: SupabaseClient;
let stranger: SupabaseClient;
let tripId: string;
let theirTrip: string;
let mike: string;
let vic: string;
let stan: string;
let vicsLine: string;
let groupLine: string;
let suggestion: string;
let theirLine: string;

const ticks = async (c: SupabaseClient, id: string) => ((await c.from("packing_marks").select("traveler_id").eq("item_id", id)).data ?? []).map((v) => v.traveler_id).sort();
const texts = async (c: SupabaseClient, trip: string) => ((await c.from("packing_items").select("text").eq("trip_id", trip)).data ?? []).map((r) => r.text).sort();
const line = (trip: string, text: string, p: Record<string, unknown> = {}) => ({ trip_id: trip, text, category: "gear", ...p });

beforeAll(async () => {
  [owner, viewer, stranger] = await Promise.all([signedIn("pk-owner", "Mike"), signedIn("pk-viewer", "Vic"), signedIn("pk-stranger", "Stan")]);
  const trip = async (c: SupabaseClient, name: string, me: string) =>
    (await c.rpc("create_trip", { p_name: name, p_stops: [{ name: "Chamonix", start_date: "2027-02-05", end_date: "2027-02-08" }], p_my_name: me })).data as string;
  const spot = async (c: SupabaseClient, t: string, name: string) => (await c.from("travelers").select("id").eq("trip_id", t).eq("name", name).single()).data!.id as string;
  tripId = await trip(owner, "RLS test: packing", "Mike");
  theirTrip = await trip(stranger, "RLS test: Stan's packing trip", "Stan");
  vic = (await owner.from("travelers").insert({ trip_id: tripId, name: "Vic", role: "viewer" }).select("id").single()).data!.id as string;
  const { data: link } = await owner.from("trip_links").select("token").eq("trip_id", tripId).single();
  await viewer.rpc("join_trip", { p_token: link!.token, p_traveler_id: vic });
  mike = await spot(owner, tripId, "Mike");
  stan = await spot(stranger, theirTrip, "Stan");
  theirLine = (await stranger.from("packing_items").insert(line(theirTrip, "Stan's speaker", { shared: true })).select("id").single()).data!.id as string;
});

afterAll(async () => {
  await owner?.from("trips").delete().eq("id", tripId);
  await stranger?.from("trips").delete().eq("id", theirTrip);
});

describe("your own packing list", () => {
  it("takes lines from you, a Viewer included, and only on your own spot", async () => {
    const added = await viewer.from("packing_items").insert(line(tripId, "Vic's boxers", { traveler_id: vic, category: "clothes" })).select("id").single();
    expect(added.error).toBeNull();
    vicsLine = added.data!.id as string;
    expect((await owner.from("packing_items").insert(line(tripId, "Mike's boots", { traveler_id: mike }))).error).toBeNull();
    // Nobody adds to someone else's list, an Owner included, and not with a spot from another trip.
    expect((await owner.from("packing_items").insert(line(tripId, "For Vic", { traveler_id: vic }))).error?.code).toBe("42501");
    expect((await stranger.from("packing_items").insert(line(tripId, "Sneaky", { traveler_id: stan }))).error?.code).toBe("42501");
    expect((await owner.from("packing_items").insert(line(theirTrip, "Sneaky", { traveler_id: mike }))).error?.code).toBe("42501");
  });

  it("is seen only by its person", async () => {
    expect(await texts(viewer, tripId)).toEqual(["Vic's boxers"]);
    expect(await texts(owner, tripId)).toEqual(["Mike's boots"]);
    expect(await texts(stranger, tripId)).toEqual([]);
  });

  it("is ticked and removed only by its person", async () => {
    expect((await viewer.from("packing_marks").insert({ item_id: vicsLine, traveler_id: vic })).error).toBeNull();
    expect((await owner.from("packing_marks").insert({ item_id: vicsLine, traveler_id: mike })).error?.code).toBe("42501");
    expect((await owner.from("packing_items").delete().eq("id", vicsLine).select("id")).data).toEqual([]);
    expect((await viewer.from("packing_items").delete().eq("id", vicsLine).select("id")).data).toEqual([{ id: vicsLine }]);
  });

  it("can't be both your own and the group's", async () => {
    expect((await viewer.from("packing_items").insert(line(tripId, "Both", { traveler_id: vic, shared: true }))).error?.code).toMatch(/23514|42501/);
  });
});

describe("group lines", () => {
  it("are added by Owners only, and seen by everyone on the trip", async () => {
    const added = await owner.from("packing_items").insert(line(tripId, "Speaker", { shared: true })).select("id").single();
    expect(added.error).toBeNull();
    groupLine = added.data!.id as string;
    expect((await viewer.from("packing_items").insert(line(tripId, "Viewer's group line", { shared: true }))).error?.code).toBe("42501");
    expect(await texts(viewer, tripId)).toEqual(["Speaker"]);
  });

  it("are ticked by anyone for themselves, never for someone else", async () => {
    expect((await viewer.from("packing_marks").insert({ item_id: groupLine, traveler_id: vic })).error).toBeNull();
    expect((await viewer.from("packing_marks").insert({ item_id: groupLine, traveler_id: vic })).error?.code).toBe("23505");
    expect((await owner.from("packing_marks").insert({ item_id: groupLine, traveler_id: vic })).error?.code).toBe("42501");
    expect((await viewer.from("packing_marks").delete().eq("item_id", groupLine).eq("traveler_id", mike)).error).toBeNull();
    expect(await ticks(owner, groupLine)).toEqual([vic]);
  });

  it("can't be ticked from another trip, and aren't seen by strangers", async () => {
    expect((await owner.from("packing_marks").insert({ item_id: theirLine, traveler_id: mike })).error?.code).toBe("42501");
    expect((await stranger.from("packing_marks").insert({ item_id: groupLine, traveler_id: stan })).error?.code).toBe("42501");
    expect(await ticks(stranger, groupLine)).toEqual([]);
  });
});

describe("suggestions to everyone", () => {
  it("are made by anyone in their own name, and seen by everyone on the trip", async () => {
    const added = await viewer.from("packing_items").insert(line(tripId, "Rain jacket", { suggested_by: vic })).select("id").single();
    expect(added.error).toBeNull();
    suggestion = added.data!.id as string;
    expect((await viewer.from("packing_items").insert(line(tripId, "In Mike's name", { suggested_by: mike }))).error?.code).toBe("42501");
    // Only an Owner adds one from no one (the AI's ideas they kept).
    expect((await viewer.from("packing_items").insert(line(tripId, "From no one"))).error?.code).toBe("42501");
    expect(await texts(owner, tripId)).toEqual(["Mike's boots", "Rain jacket", "Speaker"]);
  });

  it("get a no thanks from each person, for themselves", async () => {
    expect((await owner.from("packing_marks").insert({ item_id: suggestion, traveler_id: mike })).error).toBeNull();
    expect(await ticks(viewer, suggestion)).toEqual([mike]);
  });

  it("are taken back by whoever made them, or an Owner", async () => {
    expect((await stranger.from("packing_items").delete().eq("id", suggestion).select("id")).data).toEqual([]);
    expect((await viewer.from("packing_items").delete().eq("id", suggestion).select("id")).data).toEqual([{ id: suggestion }]);
    expect((await viewer.from("packing_items").delete().eq("id", groupLine).select("id")).data).toEqual([]);
    expect((await owner.from("packing_items").delete().eq("id", groupLine).select("id")).data).toEqual([{ id: groupLine }]);
  });
});

describe("local tips", () => {
  it("can't be written from the app, an Owner included", async () => {
    expect((await owner.from("trip_tips").insert({ trip_id: tripId, tips: [] })).error?.code).toBe("42501");
    expect((await owner.from("trip_tips").select("trip_id").eq("trip_id", tripId)).data).toEqual([]);
  });

  it("is called by an Owner only: the function refuses a Viewer before any AI call", async () => {
    const { error } = await viewer.functions.invoke("trip-guide", { body: { trip_id: tripId } });
    const res = (error as { context?: unknown } | null)?.context;
    expect(res instanceof Response ? res.status : null).toBe(403);
  });
});
