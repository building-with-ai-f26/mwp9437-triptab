/**
 * Logistics (12/7), against the live database (TripTab dev): when everyone can go, and where the
 * group stays. Only Owners set the date question; each person answers, votes and comments only as
 * themselves, a Viewer included, never as someone else and never with a spot from another trip.
 * Anyone on the trip adds a place; the person who added it or an Owner changes or removes it; only
 * an Owner books one, and only as a plan on the same trip. Strangers see nothing. Run: npm run test:rls.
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
let vicsPlace: string;
let mikesPlace: string;
let theirPlan: string;

const place = (trip: string, by: string, title: string, p: Record<string, unknown> = {}) => ({ trip_id: trip, added_by: by, title, ...p });

beforeAll(async () => {
  [owner, viewer, stranger] = await Promise.all([signedIn("lg-owner", "Mike"), signedIn("lg-viewer", "Vic"), signedIn("lg-stranger", "Stan")]);
  const trip = async (c: SupabaseClient, name: string, me: string) =>
    (await c.rpc("create_trip", { p_name: name, p_stops: [{ name: "Verbier", start_date: "2027-02-20", end_date: "2027-02-27" }], p_my_name: me })).data as string;
  const spot = async (c: SupabaseClient, t: string, name: string) => (await c.from("travelers").select("id").eq("trip_id", t).eq("name", name).single()).data!.id as string;
  tripId = await trip(owner, "RLS test: logistics", "Mike");
  theirTrip = await trip(stranger, "RLS test: Stan's logistics trip", "Stan");
  vic = (await owner.from("travelers").insert({ trip_id: tripId, name: "Vic", role: "viewer" }).select("id").single()).data!.id as string;
  const { data: link } = await owner.from("trip_links").select("token").eq("trip_id", tripId).single();
  await viewer.rpc("join_trip", { p_token: link!.token, p_traveler_id: vic });
  mike = await spot(owner, tripId, "Mike");
  stan = await spot(stranger, theirTrip, "Stan");
  theirPlan = (
    await stranger
      .from("items")
      .insert({ trip_id: theirTrip, kind: "stay", title: "Stan's chalet", day: "2027-02-20", part: "night", end_day: "2027-02-27", status: "planned", cost_type: "total" })
      .select("id")
      .single()
  ).data!.id as string;
});

afterAll(async () => {
  await owner?.from("trips").delete().eq("id", tripId);
  await stranger?.from("trips").delete().eq("id", theirTrip);
});

describe("when can everyone go", () => {
  it("is asked by an Owner only", async () => {
    const poll = { trip_id: tripId, from_day: "2027-02-01", to_day: "2027-03-15", nights: 7 };
    expect((await viewer.from("date_polls").insert(poll)).error?.code).toBe("42501");
    expect((await stranger.from("date_polls").insert(poll)).error?.code).toBe("42501");
    expect((await owner.from("date_polls").insert(poll)).error).toBeNull();
    expect((await viewer.from("date_polls").update({ nights: 2 }).eq("trip_id", tripId).select("trip_id")).data).toEqual([]);
    expect((await owner.from("date_polls").update({ nights: 6 }).eq("trip_id", tripId).select("nights")).data).toEqual([{ nights: 6 }]);
  });

  it("refuses a window over six months or a stretch past 30 nights", async () => {
    expect((await owner.from("date_polls").update({ to_day: "2027-12-01" }).eq("trip_id", tripId)).error?.code).toBe("23514");
    expect((await owner.from("date_polls").update({ nights: 31 }).eq("trip_id", tripId)).error?.code).toBe("23514");
  });

  it("takes each person's own days, a Viewer included, and only as themselves", async () => {
    expect((await viewer.from("availability").insert({ trip_id: tripId, traveler_id: vic, days: ["2027-02-20", "2027-02-21"] })).error).toBeNull();
    expect((await owner.from("availability").insert({ trip_id: tripId, traveler_id: mike, days: ["2027-02-20"] })).error).toBeNull();
    // Nobody answers for someone else, an Owner included, or with a spot from another trip.
    expect((await owner.from("availability").update({ days: [] }).eq("traveler_id", vic).select("traveler_id")).data).toEqual([]);
    expect((await stranger.from("availability").insert({ trip_id: tripId, traveler_id: stan, days: [] })).error?.code).toBe("42501");
    expect((await owner.from("availability").insert({ trip_id: theirTrip, traveler_id: mike, days: [] })).error?.code).toBe("42501");
  });

  it("is read by the people on the trip, never by strangers", async () => {
    const ids = async (c: SupabaseClient) => ((await c.from("availability").select("traveler_id").eq("trip_id", tripId)).data ?? []).map((r) => r.traveler_id).sort();
    expect(await ids(viewer)).toEqual([mike, vic].sort());
    expect(await ids(stranger)).toEqual([]);
    expect((await stranger.from("date_polls").select("trip_id").eq("trip_id", tripId)).data).toEqual([]);
  });
});

describe("where we stay", () => {
  it("takes places from anyone on the trip, in their own name, unbooked", async () => {
    const added = await viewer.from("lodging_options").insert(place(tripId, vic, "Vic's chalet", { url: "https://www.airbnb.com/rooms/1", price_cents: 300000 })).select("id").single();
    expect(added.error).toBeNull();
    vicsPlace = added.data!.id as string;
    mikesPlace = (await owner.from("lodging_options").insert(place(tripId, mike, "Mike's flat")).select("id").single()).data!.id as string;
    expect((await owner.from("lodging_options").insert(place(tripId, vic, "As Vic"))).error?.code).toBe("42501");
    expect((await stranger.from("lodging_options").insert(place(tripId, stan, "Sneaky"))).error?.code).toBe("42501");
    expect((await viewer.from("lodging_options").insert(place(tripId, vic, "Pre-booked", { booked_item: theirPlan }))).error?.code).toBe("42501");
    expect((await viewer.from("lodging_options").insert(place(tripId, vic, "Bad link", { url: "javascript:alert(1)" }))).error?.code).toBe("23514");
  });

  it("is changed or removed by whoever added it, or an Owner", async () => {
    expect((await viewer.from("lodging_options").update({ notes: "Hot tub" }).eq("id", vicsPlace).select("id")).data).toEqual([{ id: vicsPlace }]);
    expect((await owner.from("lodging_options").update({ notes: "Hot tub, 6 rooms" }).eq("id", vicsPlace).select("id")).data).toEqual([{ id: vicsPlace }]);
    expect((await viewer.from("lodging_options").update({ notes: "Mine now" }).eq("id", mikesPlace).select("id")).data).toEqual([]);
    expect((await viewer.from("lodging_options").delete().eq("id", mikesPlace).select("id")).data).toEqual([]);
    expect((await stranger.from("lodging_options").select("id").eq("trip_id", tripId)).data).toEqual([]);
  });

  it("takes one vote and one comment a person, only as themselves", async () => {
    expect((await viewer.from("lodging_votes").insert({ option_id: vicsPlace, traveler_id: vic, vote: "yes" })).error).toBeNull();
    expect((await viewer.from("lodging_votes").upsert({ option_id: vicsPlace, traveler_id: vic, vote: "maybe" })).error).toBeNull();
    expect((await owner.from("lodging_votes").insert({ option_id: vicsPlace, traveler_id: vic, vote: "no" })).error?.code).toMatch(/42501|23505/);
    expect((await stranger.from("lodging_votes").insert({ option_id: vicsPlace, traveler_id: stan, vote: "no" })).error?.code).toBe("42501");
    expect((await viewer.from("lodging_votes").insert({ option_id: mikesPlace, traveler_id: vic, vote: "sure" })).error?.code).toBe("23514");
    expect((await viewer.from("lodging_comments").insert({ option_id: vicsPlace, traveler_id: vic, body: "Love the hot tub" })).error).toBeNull();
    expect((await owner.from("lodging_comments").insert({ option_id: vicsPlace, traveler_id: vic, body: "As Vic" })).error?.code).toMatch(/42501|23505/);
    expect((await owner.from("lodging_comments").update({ body: "Changed" }).eq("option_id", vicsPlace).eq("traveler_id", vic).select("body")).data).toEqual([]);
    const votes = (await owner.from("lodging_votes").select("traveler_id, vote").eq("option_id", vicsPlace)).data;
    expect(votes).toEqual([{ traveler_id: vic, vote: "maybe" }]);
    expect((await stranger.from("lodging_comments").select("body").eq("option_id", vicsPlace)).data).toEqual([]);
  });

  it("is booked only by an Owner, and only as a plan on the same trip", async () => {
    const ours = (
      await owner
        .from("items")
        .insert({ trip_id: tripId, kind: "stay", title: "Vic's chalet", day: "2027-02-20", part: "night", end_day: "2027-02-27", status: "planned", cost_type: "total" })
        .select("id")
        .single()
    ).data!.id as string;
    expect((await viewer.from("lodging_options").update({ booked_item: ours }).eq("id", vicsPlace)).error?.code).toBe("42501");
    expect((await owner.from("lodging_options").update({ booked_item: theirPlan }).eq("id", vicsPlace)).error?.code).toBe("42501");
    expect((await owner.from("lodging_options").update({ booked_item: ours }).eq("id", vicsPlace).select("booked_item")).data).toEqual([{ booked_item: ours }]);
    // The person who added it can still edit it, but not unbook it.
    expect((await viewer.from("lodging_options").update({ notes: "Booked!" }).eq("id", vicsPlace).select("id")).data).toEqual([{ id: vicsPlace }]);
    expect((await viewer.from("lodging_options").update({ booked_item: null }).eq("id", vicsPlace)).error?.code).toBe("42501");
  });

  it("goes with its votes and comments when removed", async () => {
    expect((await viewer.from("lodging_options").delete().eq("id", vicsPlace).select("id")).data).toEqual([{ id: vicsPlace }]);
    expect((await owner.from("lodging_votes").select("vote").eq("option_id", vicsPlace)).data).toEqual([]);
    expect((await owner.from("lodging_comments").select("body").eq("option_id", vicsPlace)).data).toEqual([]);
  });
});
