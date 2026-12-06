/**
 * The packing list and local tips (12/6), against the live database (TripTab dev): Owners add and
 * remove lines; everyone on the trip ticks their own, a Viewer included; nobody ticks for someone
 * else or on another trip's list; tips are written only by the trip-guide function, never by the
 * app; strangers see nothing. Run: npm run test:rls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedIn } from "./test/live";

let owner: SupabaseClient;
let viewer: SupabaseClient;
let stranger: SupabaseClient;
let tripId: string;
let theirTrip: string;
let line: string;
let theirLine: string;
let mike: string;
let vic: string;
let stan: string;

const ticks = async (c: SupabaseClient, id: string) => ((await c.from("packing_marks").select("traveler_id").eq("item_id", id)).data ?? []).map((v) => v.traveler_id).sort();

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
  theirLine = (await stranger.from("packing_items").insert({ trip_id: theirTrip, text: "Stan's goggles", category: "gear" }).select("id").single()).data!.id as string;
});

afterAll(async () => {
  await owner?.from("trips").delete().eq("id", tripId);
  await stranger?.from("trips").delete().eq("id", theirTrip);
});

describe("the packing list", () => {
  it("takes lines from an Owner, and not from a Viewer", async () => {
    const added = await owner.from("packing_items").insert({ trip_id: tripId, text: "Ski socks", category: "clothes" }).select("id").single();
    expect(added.error).toBeNull();
    line = added.data!.id as string;
    expect((await viewer.from("packing_items").insert({ trip_id: tripId, text: "Viewer's line" })).error?.code).toBe("42501");
    expect((await viewer.from("packing_items").select("text").eq("trip_id", tripId)).data).toEqual([{ text: "Ski socks" }]);
  });

  it("refuses an empty line, a made-up kind, and a line on someone else's trip", async () => {
    expect((await owner.from("packing_items").insert({ trip_id: tripId, text: "  " })).error?.code).toBe("23514");
    expect((await owner.from("packing_items").insert({ trip_id: tripId, text: "Snacks", category: "food" })).error?.code).toBe("23514");
    expect((await owner.from("packing_items").insert({ trip_id: theirTrip, text: "Sneaky" })).error?.code).toBe("42501");
  });

  it("is ticked by anyone on the trip for themselves, never for someone else", async () => {
    expect((await viewer.from("packing_marks").insert({ item_id: line, traveler_id: vic })).error).toBeNull();
    expect((await owner.from("packing_marks").insert({ item_id: line, traveler_id: mike })).error).toBeNull();
    expect((await viewer.from("packing_marks").insert({ item_id: line, traveler_id: vic })).error?.code).toBe("23505");
    expect((await viewer.from("packing_marks").delete().eq("item_id", line).eq("traveler_id", mike)).error).toBeNull();
    expect(await ticks(owner, line)).toEqual([mike, vic].sort());
    expect((await viewer.from("packing_marks").delete().eq("item_id", line).eq("traveler_id", vic)).error).toBeNull();
    expect((await owner.from("packing_marks").insert({ item_id: line, traveler_id: vic })).error?.code).toBe("42501");
    expect(await ticks(owner, line)).toEqual([mike]);
  });

  it("can't be ticked on another trip's list, even with your own spot", async () => {
    expect((await owner.from("packing_marks").insert({ item_id: theirLine, traveler_id: mike })).error?.code).toBe("42501");
    expect((await stranger.from("packing_marks").insert({ item_id: line, traveler_id: stan })).error?.code).toBe("42501");
  });

  it("is hidden from strangers", async () => {
    expect((await stranger.from("packing_items").select("id").eq("trip_id", tripId)).data).toEqual([]);
    expect(await ticks(stranger, line)).toEqual([]);
  });

  it("loses a line only to an Owner", async () => {
    expect((await viewer.from("packing_items").delete().eq("id", line).select("id")).data).toEqual([]);
    expect((await stranger.from("packing_items").delete().eq("id", line).select("id")).data).toEqual([]);
    expect((await owner.from("packing_items").delete().eq("id", line).select("id")).data).toEqual([{ id: line }]);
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
