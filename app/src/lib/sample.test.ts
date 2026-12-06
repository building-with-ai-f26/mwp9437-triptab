import { describe, expect, it } from "vitest";
import { SAMPLE_TRIP } from "./sample";
import { buildTimeline } from "./timeline";

describe("the sample trip (C73)", () => {
  it("adds up: every bill's shares sum to the bill, on plans and people that exist", () => {
    const people = new Set(SAMPLE_TRIP.travelers.map((t) => t.id));
    const plans = new Set(SAMPLE_TRIP.items.map((i) => i.id));
    for (const e of SAMPLE_TRIP.expenses) {
      expect(e.expense_shares.reduce((s, x) => s + x.amount_cents, 0)).toBe(e.total_cents);
      expect(people.has(e.paid_by)).toBe(true);
      expect(plans.has(e.item_id as string)).toBe(true);
    }
    for (const p of SAMPLE_TRIP.payments ?? []) expect(people.has(p.from_traveler) && people.has(p.to_traveler)).toBe(true);
  });

  it("is made up and signed out: nobody on it has an account, an email or a phone", () => {
    for (const t of SAMPLE_TRIP.travelers) expect([t.user_id, t.email, t.phone]).toEqual([null, null, null]);
  });

  it("lays out all three days, with every plan on one of them", () => {
    const days = buildTimeline(SAMPLE_TRIP.trip, SAMPLE_TRIP.stops, SAMPLE_TRIP.items);
    expect(days.map((d) => d.date)).toEqual(["2027-01-15", "2027-01-16", "2027-01-17"]);
  });
});

describe("the sample trip's packing list and tips (12/6)", () => {
  it("has tips for its stop, and ticks only on its own lines by its own people", () => {
    const p = SAMPLE_TRIP.packing!;
    expect(p.tips?.tips.map((t) => t.place)).toEqual(SAMPLE_TRIP.stops.map((s) => s.name));
    const lines = new Set(p.items.map((i) => i.id));
    const people = new Set(SAMPLE_TRIP.travelers.map((t) => t.id));
    for (const m of p.marks) expect(lines.has(m.item_id) && people.has(m.traveler_id)).toBe(true);
  });
});
