import { describe, expect, it } from "vitest";
import {
  bestStretches, cleanLodging, dayCounts, perPersonCents, pollProblem, rankOptions, stayFromOption, stopsForStretch, tally, totalCents,
  type Availability, type DatePoll, type LodgingOption, type LodgingVote,
} from "./logistics";

const poll: DatePoll = { trip_id: "t", from_day: "2027-02-01", to_day: "2027-02-14", nights: 3, updated_at: "" };
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `2027-02-${String(a + i).padStart(2, "0")}`);
const ans = (id: string, days: string[]): Availability => ({ traveler_id: id, trip_id: "t", days, updated_at: "" });

describe("when can everyone go", () => {
  it("finds the stretch everyone can make, a trip of n nights covering n + 1 days", () => {
    const answers = [ans("a", range(1, 10)), ans("b", range(5, 14)), ans("c", range(4, 9))];
    const best = bestStretches(poll, answers, ["a", "b", "c"]);
    expect(best[0]).toMatchObject({ start: "2027-02-05", end: "2027-02-08", can: ["a", "b", "c"], cant: [] });
  });

  it("offers alternatives that don't overlap the first pick", () => {
    const answers = [ans("a", range(1, 14)), ans("b", range(1, 14))];
    const best = bestStretches(poll, answers, ["a", "b"]);
    expect(best.map((s) => s.start)).toEqual(["2027-02-01", "2027-02-05", "2027-02-09"]);
  });

  it("ranks by who can make all of it, then by days free, and says who can't", () => {
    const answers = [ans("a", range(1, 4)), ans("b", [...range(1, 3), ...range(10, 13)]), ans("c", range(10, 13))];
    const best = bestStretches(poll, answers, ["a", "b", "c"]);
    expect(best[0]).toMatchObject({ start: "2027-02-10", can: ["b", "c"], cant: ["a"] });
  });

  it("ignores answers from people no longer on the trip, and has nothing without answers", () => {
    expect(bestStretches(poll, [ans("gone", range(1, 14))], ["a"])).toEqual([]);
    expect(bestStretches(poll, [], ["a"])).toEqual([]);
  });

  it("counts who is free each day", () => {
    const counts = dayCounts(poll, [ans("a", ["2027-02-02"]), ans("b", ["2027-02-02", "2027-03-01"])], ["a", "b"]);
    expect(counts.get("2027-02-02")).toEqual(["a", "b"]);
    expect(counts.get("2027-02-01")).toEqual([]);
    expect(counts.has("2027-03-01")).toBe(false);
  });

  it("checks the question an Owner asks", () => {
    expect(pollProblem("2027-02-01", "2027-02-14", 3)).toBeNull();
    expect(pollProblem("2027-02-10", "2027-02-01", 3)).toMatch(/before/);
    expect(pollProblem("2027-02-01", "2027-02-03", 3)).toMatch(/at least 4 days/);
    expect(pollProblem("2027-01-01", "2027-12-01", 3)).toMatch(/six months/);
    expect(pollProblem("2027-02-01", "2027-02-14", 0)).toMatch(/1 to 30/);
  });

  it("moves the trip's stops to a stretch, keeping their shape and ending on its last day", () => {
    const stops = [
      { name: "Geneva", start_date: "2027-03-01", end_date: "2027-03-02" },
      { name: "Verbier", start_date: "2027-03-02", end_date: "2027-03-06" },
    ];
    expect(stopsForStretch({ start_date: "2027-03-01" }, stops, { start: "2027-02-20", end: "2027-02-27" })).toEqual([
      { name: "Geneva", start_date: "2027-02-20", end_date: "2027-02-21" },
      { name: "Verbier", start_date: "2027-02-21", end_date: "2027-02-27" },
    ]);
    // Shorter: a stop that would start after the new end is dropped.
    expect(stopsForStretch({ start_date: "2027-03-01" }, stops, { start: "2027-02-20", end: "2027-02-20" })).toEqual([
      { name: "Geneva", start_date: "2027-02-20", end_date: "2027-02-20" },
    ]);
  });
});

const option = (id: string, p: Partial<LodgingOption> = {}): LodgingOption => ({
  id, trip_id: "t", title: id, url: null, photo_url: null, price_cents: null, price_basis: "total", notes: null, added_by: null, booked_item: null, created_at: `2026-12-07T00:00:0${id.length}Z`, ...p,
});

describe("where we stay", () => {
  it("prices a place a person for the group and the nights", () => {
    expect(perPersonCents({ price_cents: 400000, price_basis: "total" }, 7, 8)).toBe(50000);
    expect(perPersonCents({ price_cents: 50000, price_basis: "night" }, 7, 10)).toBe(35000);
    expect(perPersonCents({ price_cents: 30000, price_basis: "person" }, 7, 10)).toBe(30000);
    expect(perPersonCents({ price_cents: null, price_basis: "total" }, 7, 10)).toBeNull();
    expect(totalCents({ price_cents: 50000, price_basis: "night" }, 7, 10)).toBe(350000);
    expect(totalCents({ price_cents: 30000, price_basis: "person" }, 7, 10)).toBe(300000);
  });

  it("tidies a link and refuses what isn't one", () => {
    const base = { title: " Chalet ", url: "airbnb.com/rooms/1", photo_url: null, price_cents: 100, price_basis: "total" as const, notes: "  " };
    expect(cleanLodging(base)).toMatchObject({ title: "Chalet", url: "https://airbnb.com/rooms/1", notes: null });
    expect(() => cleanLodging({ ...base, title: " " })).toThrow(/name/);
    expect(() => cleanLodging({ ...base, url: "javascript:alert(1)" })).toThrow(/web address/);
    expect(() => cleanLodging({ ...base, photo_url: "http://x.com/a.jpg" })).toThrow(/https/);
  });

  it("tallies votes and ranks the booked place, then the favorite", () => {
    const votes: LodgingVote[] = [
      { option_id: "b", traveler_id: "x", vote: "yes" },
      { option_id: "b", traveler_id: "y", vote: "yes" },
      { option_id: "a", traveler_id: "x", vote: "no" },
      { option_id: "b", traveler_id: "gone", vote: "no" },
    ];
    expect(tally(votes, "b", ["x", "y"])).toEqual({ yes: ["x", "y"], maybe: [], no: [] });
    expect(rankOptions([option("a"), option("b"), option("c")], votes, ["x", "y"]).map((o) => o.id)).toEqual(["b", "c", "a"]);
    expect(rankOptions([option("a"), option("b", {}), option("cc", { booked_item: "i" })], votes, ["x", "y"])[0].id).toBe("cc");
  });

  it("books a place as the trip's stay plan, Planned, with its link and whole price", () => {
    const plan = stayFromOption(option("a", { url: "https://airbnb.com/rooms/1", price_cents: 20000, price_basis: "night" }), { start_date: "2027-02-20", end_date: "2027-02-27" }, 6);
    expect(plan).toMatchObject({ kind: "stay", day: "2027-02-20", end_day: "2027-02-27", part: "night", status: "planned", link: "https://airbnb.com/rooms/1", est_cents: 140000, cost_type: "total" });
  });
});

describe("finding places", () => {
  it("opens Airbnb and Vrbo with the stop's town, dates and the group's size", async () => {
    const { searchLinks } = await import("./logistics");
    const [a, v] = searchLinks({ name: "Chamonix", start_date: "2027-02-05", end_date: "2027-02-12" }, 8);
    expect(a.url).toBe("https://www.airbnb.com/s/Chamonix/homes?checkin=2027-02-05&checkout=2027-02-12&adults=8");
    expect(v.url).toBe("https://www.vrbo.com/search?destination=Chamonix&startDate=2027-02-05&endDate=2027-02-12&adults=8");
    // A one-day stop still asks for a night.
    expect(searchLinks({ name: "Val d'Isère", start_date: "2027-02-05", end_date: "2027-02-05" }, 2)[0].url).toContain("Val%20d'Is%C3%A8re/homes?checkin=2027-02-05&checkout=2027-02-06");
  });

  it("splits what a share button copies into the link and a name", async () => {
    const { fromShareText } = await import("./logistics");
    expect(fromShareText("Chalet Mont Blanc · ★4.92 · 3 bedrooms · 5 beds https://www.airbnb.com/rooms/123?s=1")).toEqual({
      url: "https://www.airbnb.com/rooms/123?s=1",
      title: "Chalet Mont Blanc",
    });
    expect(fromShareText("https://www.vrbo.com/2205839")).toEqual({ url: "https://www.vrbo.com/2205839", title: null });
    expect(fromShareText("Check out this place on Airbnb: Ski flat\nhttps://abnb.me/x")).toEqual({ url: "https://abnb.me/x", title: "Ski flat" });
    expect(fromShareText("no link here")).toEqual({ url: null, title: null });
  });
});
