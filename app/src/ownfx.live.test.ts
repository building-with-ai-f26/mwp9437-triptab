/**
 * T15, the rest (12/7): your own cost in another currency, against the real database. An own line
 * keeps the amount as written beside its dollars, is never marked FX pending, goes back to plain
 * dollars when re-logged in USD, still reads only for you, and the four-argument call still works.
 * Run: npm run test:rls (needs app/.env.local).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { signedIn } from "./test/live";

let owner: SupabaseClient; // Mike, an owner
let vic: SupabaseClient; // a viewer
let tripId: string;
const ids: Record<string, string> = {};
let lift: string;

const line = async (c: SupabaseClient, who: string) => {
  const { data } = await c
    .from("expenses")
    .select("total_cents, currency, foreign_cents, fx_pending, own, expense_shares(amount_cents)")
    .eq("item_id", lift)
    .eq("paid_by", ids[who])
    .maybeSingle();
  return data;
};

beforeAll(async () => {
  [owner, vic] = await Promise.all([signedIn("of-owner", "Mike"), signedIn("of-vic", "Vic")]);
  const { data } = await owner.rpc("create_trip", {
    p_name: "RLS test: own cost in another currency",
    p_stops: [{ name: "Verbier", start_date: "2027-02-05", end_date: "2027-02-08" }],
    p_my_name: "Mike",
  });
  tripId = data as string;
  await owner.from("travelers").insert([{ trip_id: tripId, name: "Vic", role: "viewer" }]);
  const { data: people } = await owner.from("travelers").select("id, name").eq("trip_id", tripId);
  for (const p of people ?? []) ids[p.name] = p.id;
  const { data: link } = await owner.from("trip_links").select("token").eq("trip_id", tripId).single();
  await vic.rpc("join_trip", { p_token: link!.token, p_traveler_id: ids.Vic });
  const { data: items, error } = await owner
    .from("items")
    .insert([{ trip_id: tripId, kind: "activity", title: "Lift passes", day: "2027-02-06", part: "morning", status: "planned", pay_mode: "own" }])
    .select("id");
  expect(error).toBeNull();
  lift = items![0].id;
});

afterAll(async () => {
  await owner.from("trips").delete().eq("id", tripId);
});

describe("your own cost in another currency", () => {
  it("keeps CHF 128.40 as written beside its dollars, never pending", async () => {
    const { error } = await vic.rpc("log_own_line", {
      p_item: lift, p_traveler: ids.Vic, p_cents: 15328, p_with_points: false, p_currency: "chf", p_foreign_cents: 12840,
    });
    expect(error).toBeNull();
    expect(await line(vic, "Vic")).toMatchObject({
      total_cents: 15328, currency: "CHF", foreign_cents: 12840, fx_pending: false, own: true, expense_shares: [{ amount_cents: 15328 }],
    });
  });

  it("still reads only for you, not an owner", async () => {
    expect(await line(owner, "Vic")).toBeNull();
  });

  it("goes back to plain dollars when logged in USD, or with the old four-argument call", async () => {
    await vic.rpc("log_own_line", { p_item: lift, p_traveler: ids.Vic, p_cents: 15000, p_with_points: false, p_currency: "USD", p_foreign_cents: 12840 });
    expect(await line(vic, "Vic")).toMatchObject({ total_cents: 15000, currency: null, foreign_cents: null });
    await vic.rpc("log_own_line", { p_item: lift, p_traveler: ids.Vic, p_cents: 13000, p_with_points: false, p_currency: "EUR", p_foreign_cents: 12000 });
    const { error } = await vic.rpc("log_own_line", { p_item: lift, p_traveler: ids.Vic, p_cents: 14000, p_with_points: false });
    expect(error).toBeNull();
    expect(await line(vic, "Vic")).toMatchObject({ total_cents: 14000, currency: null, foreign_cents: null });
  });

  it("refuses a currency without its amount, or a made-up code", async () => {
    const a = await vic.rpc("log_own_line", { p_item: lift, p_traveler: ids.Vic, p_cents: 100, p_with_points: false, p_currency: "EUR", p_foreign_cents: null });
    expect(a.error?.message).toMatch(/Pick a currency and the amount in it/);
    const b = await vic.rpc("log_own_line", { p_item: lift, p_traveler: ids.Vic, p_cents: 100, p_with_points: false, p_currency: "EURO", p_foreign_cents: 100 });
    expect(b.error?.message).toMatch(/Pick a currency and the amount in it/);
  });

  it("an owner logs Mike's own in EUR the same way", async () => {
    const { error } = await owner.rpc("log_own_line", {
      p_item: lift, p_traveler: ids.Mike, p_cents: 10990, p_with_points: true, p_currency: "EUR", p_foreign_cents: 10000,
    });
    expect(error).toBeNull();
    expect(await line(owner, "Mike")).toMatchObject({ total_cents: 10990, currency: "EUR", foreign_cents: 10000 });
  });
});
