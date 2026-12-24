/**
 * The trash bin (Mike's 12/11 ask), against the live database (TripTab dev): deleting a plan,
 * a payment, a cost or a whole trip from the app keeps it for 30 days, and restoring puts it back
 * as it was, with everything attached (a plan's bill and shares, who's in, its payment schedule
 * in euros, the place it was booked from). Who can delete is who could before; a Viewer only
 * sees and restores what they deleted themselves; strangers see nothing. Run: npm run test:rls.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedIn } from "./test/live";

let owner: SupabaseClient;
let viewer: SupabaseClient;
let stranger: SupabaseClient;
let tripId: string;
let mike: string;
let vic: string;
let chalet: string;
let payment: string;
let cost: string;
const trashIds: string[] = [];

const trash = async (c: SupabaseClient, kind: string, id: string) => {
  const r = await c.rpc("trash_delete", { p_kind: kind, p_id: id });
  if (typeof r.data === "string") trashIds.push(r.data);
  return r;
};
/** Everything about the chalet that a restore has to bring back. */
const chaletState = async () => {
  const [item, people, bill, schedule, place] = await Promise.all([
    owner.from("items").select("id, title, day, end_day, status, pay_mode, created_by").eq("id", chalet).maybeSingle(),
    owner.from("item_people").select("traveler_id, going").eq("item_id", chalet).order("traveler_id"),
    owner.from("expenses").select("id, total_cents, paid_by, expense_shares(traveler_id, amount_cents)").eq("item_id", chalet).order("traveler_id", { referencedTable: "expense_shares" }),
    owner.from("plan_payments").select("id, position, amount_cents, currency, foreign_cents, paid").eq("item_id", chalet).order("position"),
    owner.from("lodging_options").select("booked_item").eq("trip_id", tripId).maybeSingle(),
  ]);
  return { item: item.data, people: people.data, bill: bill.data, schedule: schedule.data, place: place.data };
};

beforeAll(async () => {
  [owner, viewer, stranger] = await Promise.all([signedIn("t-owner", "Mike"), signedIn("t-viewer", "Vic"), signedIn("t-stranger", "Stan")]);
  tripId = (await owner.rpc("create_trip", { p_name: "RLS test: trash", p_stops: [{ name: "Verbier", start_date: "2027-01-10", end_date: "2027-01-17" }], p_my_name: "Mike" }))
    .data as string;
  vic = (await owner.from("travelers").insert({ trip_id: tripId, name: "Vic", role: "viewer" }).select("id").single()).data!.id as string;
  const { data: link } = await owner.from("trip_links").select("token").eq("trip_id", tripId).single();
  await viewer.rpc("join_trip", { p_token: link!.token, p_traveler_id: vic });
  mike = (await owner.from("travelers").select("id").eq("trip_id", tripId).eq("name", "Mike").single()).data!.id as string;

  chalet = (await owner.from("items").insert({ trip_id: tripId, kind: "stay", title: "Chalet", day: "2027-01-10", end_day: "2027-01-17", part: "evening" }).select("id").single())
    .data!.id as string;
  const going = await owner.from("item_people").upsert([{ item_id: chalet, traveler_id: mike, going: true }, { item_id: chalet, traveler_id: vic, going: true }]);
  expect(going.error).toBeNull();
  const bill = await owner.rpc("confirm_item", {
    p_item: chalet,
    p_total_cents: 300000,
    p_paid_by: mike,
    p_split_mode: "even",
    p_shares: [{ traveler_id: mike, amount_cents: 150000 }, { traveler_id: vic, amount_cents: 150000 }],
  });
  if (bill.error) throw new Error(`confirm_item: ${bill.error.message}`);
  const sched = await owner.from("plan_payments").insert([
    { trip_id: tripId, item_id: chalet, position: 1, amount_cents: 276865, currency: "EUR", foreign_cents: 251125, paid: true, paid_by: mike },
    { trip_id: tripId, item_id: chalet, position: 2, amount_cents: 23135, paid: true, paid_by: vic },
    { trip_id: tripId, item_id: chalet, position: 3, amount_cents: 10000, paid: false, paid_by: mike },
  ]);
  expect(sched.error).toBeNull();
  const place = await owner.from("lodging_options").insert({ trip_id: tripId, title: "Chalet option", added_by: mike }).select("id").single();
  expect((await owner.from("lodging_options").update({ booked_item: chalet }).eq("id", place.data!.id)).error).toBeNull();
  payment = (await viewer.from("payments").insert({ trip_id: tripId, from_traveler: vic, to_traveler: mike, amount_cents: 39552, method: "venmo" }).select("id").single()).data!
    .id as string;
  const general = await owner.rpc("save_expense", {
    p_trip: tripId,
    p_expense: null,
    p_description: "Groceries",
    p_day: "2027-01-11",
    p_total_cents: 9000,
    p_paid_by: vic,
    p_split_mode: "even",
    p_shares: [{ traveler_id: mike, amount_cents: 4500 }, { traveler_id: vic, amount_cents: 4500 }],
  });
  if (general.error) throw new Error(`save_expense: ${general.error.message}`);
  cost = (await owner.from("expenses").select("id").eq("trip_id", tripId).eq("description", "Groceries").single()).data!.id as string;
});

afterAll(async () => {
  for (const id of trashIds) await owner?.rpc("purge_trash", { p_id: id });
  await owner?.from("trips").delete().eq("id", tripId);
});

describe("deleting a plan", () => {
  it("is refused for a Viewer and a stranger, as before", async () => {
    expect((await trash(viewer, "plan", chalet)).error?.code).toBe("42501");
    expect((await trash(stranger, "plan", chalet)).error?.code).toBe("42501");
  });

  it("puts it back with its bill, shares, who's in, euro schedule and booked place", async () => {
    const before = await chaletState();
    expect(before.schedule).toHaveLength(3);
    const del = await trash(owner, "plan", chalet);
    expect(del.error).toBeNull();
    expect((await chaletState()).item).toBeNull();
    expect((await owner.from("plan_payments").select("id").eq("item_id", chalet)).data).toEqual([]);

    const list = await owner.rpc("trash_list", { p_trip: tripId });
    expect(list.data).toEqual([expect.objectContaining({ kind: "plan", label: "Chalet", deleted_by_name: "Mike" })]);
    expect((await stranger.rpc("trash_list", { p_trip: tripId })).data).toEqual([]);
    expect((await viewer.rpc("trash_list", { p_trip: tripId })).data).toEqual([]);
    expect((await stranger.rpc("restore_trash", { p_id: del.data })).error?.code).toBe("42501");

    expect((await owner.rpc("restore_trash", { p_id: del.data })).error).toBeNull();
    expect(await chaletState()).toEqual(before);
    expect((await owner.rpc("trash_list", { p_trip: tripId })).data).toEqual([]);
  });
});

describe("deleting a payment", () => {
  it("is done by whoever recorded it, who sees and restores it", async () => {
    const del = await trash(viewer, "payment", payment);
    expect(del.error).toBeNull();
    expect((await owner.from("payments").select("id").eq("id", payment)).data).toEqual([]);
    expect((await viewer.rpc("trash_list", { p_trip: tripId })).data).toEqual([expect.objectContaining({ kind: "payment", label: "Vic paid Mike", detail: "$395.52" })]);
    expect((await viewer.rpc("restore_trash", { p_id: del.data })).error).toBeNull();
    expect((await owner.from("payments").select("amount_cents, created_by").eq("id", payment).single()).data?.amount_cents).toBe(39552);
  });
});

describe("deleting a general cost", () => {
  it("brings its shares back, so balances are as they were", async () => {
    const shares = async () => (await owner.from("expense_shares").select("traveler_id, amount_cents").eq("expense_id", cost).order("traveler_id")).data;
    const before = await shares();
    const del = await trash(owner, "expense", cost);
    expect(del.error).toBeNull();
    expect(await shares()).toEqual([]);
    expect((await owner.rpc("restore_trash", { p_id: del.data })).error).toBeNull();
    expect(await shares()).toEqual(before);
  });
});

describe("deleting the whole trip", () => {
  it("can be undone by its Owner, with everything on it; a Viewer can't delete or see it", async () => {
    const before = await chaletState();
    expect((await trash(viewer, "trip", tripId)).error?.code).toBe("42501");
    const del = await trash(owner, "trip", tripId);
    expect(del.error).toBeNull();
    expect((await owner.from("trips").select("id").eq("id", tripId)).data).toEqual([]);
    expect((await owner.rpc("trash_list")).data).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "trip", trip_id: tripId, label: "RLS test: trash" })]));
    expect(((await viewer.rpc("trash_list")).data as { trip_id: string }[]).some((t) => t.trip_id === tripId)).toBe(false);
    expect((await viewer.rpc("restore_trash", { p_id: del.data })).error?.code).toBe("42501");

    expect((await owner.rpc("restore_trash", { p_id: del.data })).error).toBeNull();
    expect(await chaletState()).toEqual(before);
    expect((await viewer.from("travelers").select("name").eq("trip_id", tripId).order("name")).data).toEqual([{ name: "Mike" }, { name: "Vic" }]);
    expect((await owner.from("payments").select("id").eq("trip_id", tripId)).data).toHaveLength(1);
  });
});
