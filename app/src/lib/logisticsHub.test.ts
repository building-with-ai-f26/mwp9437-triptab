import { describe, expect, it } from "vitest";
import {
  askDatesFirst, bookedPlans, datesSummary, daySpan, lodgingSummary, monthsOf, monthsProblem, stretchTiers, toRuns, transitSummary, windowForMonths,
} from "./logisticsHub";
import { specialDays } from "./specialDays";
import type { Availability, DatePoll, LodgingOption } from "./logistics";
import type { Item } from "./model";

const span = (a: string, b: string) => daySpan(a, b);
const ans = (id: string, days: string[]): Availability => ({ traveler_id: id, trip_id: "t", days, updated_at: "" });
const poll: DatePoll = { trip_id: "t", from_day: "2027-01-01", to_day: "2027-02-28", nights: 3, updated_at: "" };
const item = (id: string, p: Partial<Item>): Item =>
  ({ id, trip_id: "t", kind: "activity", title: id, day: "2027-02-04", part: "day", end_day: null, end_part: null, start_time: null, end_time: null, location: null, notes: null, status: "planned", est_cents: null, cost_type: "total", pay_mode: "split", created_by: null, created_at: "", ...p }) as Item;

describe("the window in whole months", () => {
  it("runs from the first month's first day to the last month's last day", () => {
    expect(windowForMonths(["2027-02", "2027-01"])).toEqual({ from: "2027-01-01", to: "2027-02-28" });
    expect(monthsOf(poll)).toEqual(["2027-01", "2027-02"]);
  });
  it("wants months next to each other, six at most", () => {
    expect(monthsProblem([])).toMatch(/Pick/);
    expect(monthsProblem(["2027-01", "2027-03"])).toMatch(/run on/);
    expect(monthsProblem(["2026-12", "2027-01"])).toBeNull();
    expect(monthsProblem(["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06", "2027-07"])).toMatch(/Six/);
  });
});

describe("stretches, by how many can go", () => {
  it("lists every run long enough, everyone first, longest first, with who's out", () => {
    const answers = [
      ans("a", [...span("2027-01-08", "2027-01-17"), ...span("2027-02-04", "2027-02-09")]),
      ans("b", [...span("2027-01-10", "2027-01-14"), ...span("2027-02-04", "2027-02-09")]),
      ans("c", span("2027-01-08", "2027-01-20")),
    ];
    const tiers = stretchTiers(poll, answers, ["a", "b", "c", "d"], 4);
    expect(tiers[0].count).toBe(3);
    expect(tiers[0].stretches.map((s) => [s.start, s.end])).toEqual([["2027-01-10", "2027-01-14"]]);
    expect(tiers[1].count).toBe(2);
    // a and c share Jan 8 to 17 (10 days), longer than a and b's Feb 4 to 9 (6 days).
    expect(tiers[1].stretches.map((s) => [s.start, s.end, s.cant])).toEqual([
      ["2027-01-08", "2027-01-17", ["b"]],
      ["2027-02-04", "2027-02-09", ["c"]],
    ]);
  });
  it("skips runs shorter than the shortest trip, and has nothing without answers", () => {
    expect(stretchTiers(poll, [ans("a", span("2027-01-08", "2027-01-09"))], ["a"], 4)).toEqual([]);
    expect(stretchTiers(poll, [], ["a"], 4)).toEqual([]);
  });
  it("turns a person's days into runs, and a drag into a span either way", () => {
    expect(toRuns(["2027-01-10", "2027-01-08", "2027-01-09", "2027-01-15"])).toEqual([
      ["2027-01-08", "2027-01-10"],
      ["2027-01-15", "2027-01-15"],
    ]);
    expect(daySpan("2027-01-03", "2027-01-01")).toEqual(["2027-01-01", "2027-01-02", "2027-01-03"]);
  });
});

describe("special days", () => {
  it("knows the long weekends and the days people plan around", () => {
    const s = specialDays("2027-01-01", "2027-12-31");
    expect(s.get("2027-01-18")).toEqual(["MLK Day"]);
    expect(s.get("2027-02-14")).toEqual(["Super Bowl", "Valentine's Day"]);
    expect(s.get("2027-02-15")).toEqual(["Presidents Day"]);
    expect(s.get("2027-03-28")).toEqual(["Easter"]);
    expect(s.get("2027-05-31")).toEqual(["Memorial Day"]);
    expect(s.get("2027-11-25")).toEqual(["Thanksgiving"]);
  });
});

describe("the three rows", () => {
  const trip = { start_date: "2027-02-04", end_date: "2027-02-16" };
  const people = [{ id: "me" }, { id: "b" }];
  it("dates: shows the trip's dates once set, and asks you while the group answers", () => {
    expect(datesSummary(trip, [{ name: "Chamonix" }, { name: "Andorra" }], { poll: null, answers: [] }, people, "me")).toEqual({
      state: "set",
      line: "Feb 4 to 16, 2027",
      detail: "12 nights · Chamonix, Andorra",
    });
    expect(datesSummary(trip, [], { poll: { ...poll, decided_at: "x" }, answers: [] }, people, "me").state).toBe("set");
    expect(datesSummary(trip, [], { poll, answers: [ans("b", [])] }, people, "me")).toMatchObject({ state: "you", line: "Select the dates that work for you", detail: "1 of 2 answered" });
    expect(datesSummary(trip, [], { poll, answers: [ans("me", [])] }, people, "me")).toMatchObject({ state: "open", line: "Dates not set yet" });
  });
  it("transit: your next flight, or a nudge to add yours", () => {
    const flight = item("UA 956 Newark to Geneva", { kind: "flight", day: "2027-02-03" });
    const going = [{ item_id: flight.id, traveler_id: "me", going: true }];
    expect(transitSummary([flight], going as never, people, "me", "2026-12-12")).toMatchObject({ state: "open", line: "UA 956 Newark to Geneva · Feb 3", detail: "1 of 2 have added travel" });
    expect(transitSummary([flight], [], people, "me", "2026-12-12")).toMatchObject({ state: "you", line: "Add how you're getting there" });
  });
  it("lodging: the stays once picked; otherwise the vote", () => {
    const stays = [
      item("Chalet Les Tissourds", { kind: "stay", day: "2027-02-04", end_day: "2027-02-11", status: "confirmed" }),
      item("Hotel EuroSki", { kind: "stay", day: "2027-02-11", end_day: "2027-02-16", status: "confirmed" }),
    ];
    expect(lodgingSummary(stays, { options: [], votes: [], done: [] }, people, "me")).toMatchObject({ state: "set", line: "Chalet Les Tissourds, then Hotel EuroSki" });
    const opt = { id: "o", booked_item: null, title: "Flat", created_at: "" } as LodgingOption;
    expect(lodgingSummary([], { options: [opt], votes: [], done: [] }, people, "me")).toMatchObject({ state: "you", line: "Vote on the place to stay" });
    expect(lodgingSummary([], { options: [opt], votes: [{ option_id: "o", traveler_id: "me", vote: "yes" }], done: [] }, people, "me")).toMatchObject({ state: "open", line: "Leading: Flat (1 yes)" });
  });
});

describe("asking for dates on a booked trip", () => {
  it("counts a plan as booked once it's confirmed or has money in, once each", () => {
    const items = [item("a", { status: "confirmed" }), item("b", {}), item("c", {}), item("d", {}), item("e", { status: "suggested" })];
    expect(bookedPlans(items, [{ item_id: "a" }, { item_id: "b" }, { item_id: null }], [{ item_id: "c" }, { item_id: "c" }])).toEqual(["a", "b", "c"]);
    expect(bookedPlans(items.slice(3), [], [])).toEqual([]);
  });
  it("asks first with the dates and how many people, and only when something is booked", () => {
    const trip = { start_date: "2027-02-04", end_date: "2027-02-16" };
    expect(askDatesFirst(trip, 8, 0)).toBeNull();
    const q = askDatesFirst(trip, 8, 1);
    expect(q?.body).toMatch(/Feb 4 .*16.* 1 plan already booked.* all 8 people/);
    expect(askDatesFirst(trip, 1, 2)?.body).toMatch(/2 plans already booked.*everyone on the trip/);
  });
});
