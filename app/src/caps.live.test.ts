/**
 * How many trips, plans and to-dos one account can make (migration 20261130170000_account_write_caps.sql,
 * SECURITY.md section 7). The 11/22 audit put 1,100 to-dos in with one request; these check that
 * request is now refused whole, and that the caps leave normal use alone. Run: npm run test:rls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedIn } from "./test/live";

let owner: SupabaseClient;
let other: SupabaseClient;
let tripId: string;
let otherTrip: string;
const madeTrips: string[] = [];

const newTrip = (c: SupabaseClient, name: string) =>
  c.rpc("create_trip", {
    p_name: name,
    p_stops: [{ name: "Chamonix", start_date: "2027-02-05", end_date: "2027-02-08" }],
    p_my_name: "Olive",
  });

const todos = (trip: string, n: number) => Array.from({ length: n }, (_, i) => ({ trip_id: trip, title: `To-do ${i + 1}` }));

beforeAll(async () => {
  [owner, other] = await Promise.all([signedIn("cap-owner", "Olive"), signedIn("cap-other", "Otto")]);
  tripId = (await newTrip(owner, "RLS test: caps")).data as string;
  otherTrip = (await newTrip(other, "RLS test: caps, a second account")).data as string;
  madeTrips.push(tripId);
});

afterAll(async () => {
  for (const id of madeTrips) await owner.from("trips").delete().eq("id", id);
  await other.from("trips").delete().eq("id", otherTrip);
});

describe("to-dos: 300 a day per account", () => {
  it("the audit's 1,100 to-dos in one request are refused, and none go in", async () => {
    const { error } = await owner.from("action_items").insert(todos(tripId, 1100));
    expect(error?.message).toMatch(/TripTab allows 300 new to-dos a day per account/);
    const { count } = await owner.from("action_items").select("id", { count: "exact", head: true }).eq("trip_id", tripId);
    expect(count).toBe(0);
  });

  it("300 go in, the 301st is refused", async () => {
    expect((await owner.from("action_items").insert(todos(tripId, 300))).error).toBeNull();
    const { error } = await owner.from("action_items").insert({ trip_id: tripId, title: "One more" });
    expect(error?.message).toMatch(/Try again tomorrow/);
  });

  it("another account isn't affected", async () => {
    const { error } = await other.from("action_items").insert({ trip_id: otherTrip, title: "Book the chalet" });
    expect(error).toBeNull();
  });
});

describe("plans: 500 a day per account", () => {
  it("501 plans in one request are refused whole; 20 go in", async () => {
    const plans = (n: number) => Array.from({ length: n }, (_, i) => ({ trip_id: tripId, title: `Plan ${i + 1}`, day: "2027-02-06", part: "day" }));
    const { error } = await owner.from("items").insert(plans(501));
    expect(error?.message).toMatch(/TripTab allows 500 new plans a day per account/);
    expect((await owner.from("items").insert(plans(20))).error).toBeNull();
  });
});

describe("trips: 20 a day per account", () => {
  it("the 21st trip in a day is refused", async () => {
    for (let i = 2; i <= 20; i++) {
      const { data, error } = await newTrip(owner, `RLS test: caps ${i}`);
      expect(error, `trip ${i}`).toBeNull();
      madeTrips.push(data as string);
    }
    const { data, error } = await newTrip(owner, "RLS test: caps 21");
    if (data) madeTrips.push(data as string);
    expect(error?.message).toMatch(/TripTab allows 20 new trips a day per account/);
  });
});
