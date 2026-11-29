/** Travel and lodging read as a journey: each flight before the stay it takes you to. */
import { describe, expect, it } from "vitest";
import { journeyOrder } from "./journey";
import type { Item } from "./model";

let n = 0;
const item = (over: Partial<Item>): Item => ({
  id: `i${++n}`,
  trip_id: "t",
  kind: "flight",
  title: "Flight",
  day: "2027-02-04",
  part: "morning",
  end_day: null,
  end_part: null,
  start_time: null,
  end_time: null,
  location: null,
  notes: null,
  status: "planned",
  est_cents: null,
  cost_type: "total",
  pay_mode: "split",
  created_by: null,
  created_at: String(n).padStart(4, "0"),
  ...over,
});

describe("journey order", () => {
  // A made-up two-stop ski trip, added out of order.
  const home = item({ title: "Flight home", day: "2027-02-14", start_time: "11:00" });
  const andorra = item({ kind: "stay", title: "Andorra chalet", day: "2027-02-09", end_day: "2027-02-14", part: "night", start_time: "15:00" });
  const toAndorra = item({ title: "Flight to Andorra", day: "2027-02-09", start_time: "17:30" });
  const chamonix = item({ kind: "stay", title: "Chamonix chalet", day: "2027-02-05", end_day: "2027-02-09", part: "night" });
  const toChamonix = item({ title: "Flight to Chamonix", day: "2027-02-04", start_time: "18:00", end_day: "2027-02-05" });

  it("puts each flight before the stay it leads to", () => {
    expect(journeyOrder([home, andorra, toAndorra, chamonix, toChamonix]).map((i) => i.title)).toEqual([
      "Flight to Chamonix",
      "Chamonix chalet",
      "Flight to Andorra",
      "Andorra chalet",
      "Flight home",
    ]);
  });

  it("keeps the flight first when the stay has no check-in time", () => {
    const stay = item({ kind: "stay", title: "Stay", day: "2027-02-09", part: "night" });
    const flight = item({ title: "Flight", day: "2027-02-09", start_time: "17:30", part: "evening" });
    expect(journeyOrder([stay, flight]).map((i) => i.title)).toEqual(["Flight", "Stay"]);
  });

  it("puts a train or car the same day before the stay too", () => {
    const stay = item({ kind: "stay", title: "Stay", day: "2027-02-09", start_time: "14:00" });
    const car = item({ kind: "transport", title: "Car to Andorra", day: "2027-02-09", start_time: "16:00" });
    expect(journeyOrder([stay, car]).map((i) => i.title)).toEqual(["Car to Andorra", "Stay"]);
  });

  it("orders flights on one day by departure, then by part of the day", () => {
    const late = item({ title: "Late", day: "2027-02-04", start_time: "20:00" });
    const early = item({ title: "Early", day: "2027-02-04", start_time: "07:00" });
    const evening = item({ title: "Evening, no time", day: "2027-02-05", part: "evening" });
    const morning = item({ title: "Morning, no time", day: "2027-02-05", part: "morning" });
    expect(journeyOrder([late, evening, early, morning]).map((i) => i.title)).toEqual(["Early", "Late", "Morning, no time", "Evening, no time"]);
  });

  it("leaves the list it was given as it was", () => {
    const list = [home, toChamonix];
    journeyOrder(list);
    expect(list.map((i) => i.title)).toEqual(["Flight home", "Flight to Chamonix"]);
  });
});
