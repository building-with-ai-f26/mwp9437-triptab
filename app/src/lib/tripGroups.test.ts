import { describe, expect, it } from "vitest";
import { groupTrips, startsIn, tripDayLabel } from "./tripGroups";

const trip = (id: string, start_date: string, end_date: string) => ({ id, start_date, end_date });

describe("groupTrips", () => {
  const today = "2026-12-08";
  const trips = [
    trip("old", "2026-03-01", "2026-03-05"),
    trip("ski", "2027-02-10", "2027-02-17"),
    trip("now", "2026-12-06", "2026-12-10"),
    trip("ends-today", "2026-12-01", "2026-12-08"),
    trip("starts-today", "2026-12-08", "2026-12-12"),
    trip("soon", "2026-12-20", "2026-12-22"),
    trip("last-week", "2026-11-28", "2026-12-07"),
  ];
  const g = groupTrips(trips, today);

  it("puts a trip that covers today in Now, ending soonest first", () => {
    expect(g.now.map((t) => t.id)).toEqual(["ends-today", "now", "starts-today"]);
  });
  it("lists upcoming trips soonest first", () => {
    expect(g.upcoming.map((t) => t.id)).toEqual(["soon", "ski"]);
  });
  it("lists past trips most recent first", () => {
    expect(g.past.map((t) => t.id)).toEqual(["last-week", "old"]);
  });
  it("keeps every trip exactly once", () => {
    expect(g.now.length + g.upcoming.length + g.past.length).toBe(trips.length);
  });
  it("handles no trips", () => {
    expect(groupTrips([], today)).toEqual({ now: [], upcoming: [], past: [] });
  });
});

describe("tripDayLabel", () => {
  it("counts the day of the trip", () => {
    expect(tripDayLabel(trip("a", "2026-12-06", "2026-12-12"), "2026-12-08")).toBe("Day 3 of 7");
    expect(tripDayLabel(trip("a", "2026-12-06", "2026-12-12"), "2026-12-06")).toBe("Day 1 of 7");
    expect(tripDayLabel(trip("a", "2026-12-06", "2026-12-12"), "2026-12-12")).toBe("Last day");
    expect(tripDayLabel(trip("a", "2026-12-08", "2026-12-08"), "2026-12-08")).toBe("Today");
  });
});

describe("startsIn", () => {
  it("says how far off a trip is", () => {
    expect(startsIn(trip("a", "2026-12-09", "2026-12-10"), "2026-12-08")).toBe("Tomorrow");
    expect(startsIn(trip("a", "2026-12-13", "2026-12-14"), "2026-12-08")).toBe("In 5 days");
    expect(startsIn(trip("a", "2026-12-29", "2026-12-30"), "2026-12-08")).toBe("In 3 weeks");
    expect(startsIn(trip("a", "2027-02-10", "2027-02-17"), "2026-12-08")).toBe("In 2 months");
  });
});
