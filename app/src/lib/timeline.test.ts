/** Plans that span time: one plan, shown in every slot it covers, with one cost. */
import { describe, expect, it } from "vitest";
import { buildTimeline, dayLayout, itemSlots, placement, spansTime, whenText } from "./timeline";
import { clock, partOfTime, validateItem, type Item } from "./model";

const trip = { start_date: "2027-02-04", end_date: "2027-02-16" };

let n = 0;
const item = (over: Partial<Item>): Item => ({
  id: `i${++n}`,
  trip_id: "t",
  kind: "activity",
  title: "Skiing",
  day: "2027-02-06",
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
const slots = (i: Item) => itemSlots(i).map((s) => `${s.day.slice(8)} ${s.part}`);

describe("the slots a plan covers", () => {
  it("an ordinary plan covers the one slot it's in", () => {
    const ski = item({});
    expect(slots(ski)).toEqual(["06 morning"]);
    expect(spansTime(ski)).toBe(false);
  });

  it("an activity can cover several parts of a day", () => {
    expect(slots(item({ end_part: "evening" }))).toEqual(["06 morning", "06 day", "06 evening"]);
  });

  it("skiing every day of a stop is one plan: the same parts on each day", () => {
    const ski = item({ end_day: "2027-02-11", end_part: "day" });
    expect(slots(ski)).toHaveLength(12);
    expect(slots(ski).slice(0, 4)).toEqual(["06 morning", "06 day", "07 morning", "07 day"]);
    expect(slots(ski)[11]).toBe("11 day");
    expect(spansTime(ski)).toBe(true);
  });

  it("a red-eye runs straight through the night into the next morning", () => {
    const flight = item({ kind: "flight", title: "UA 57", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning", start_time: "17:05", end_time: "07:10" });
    expect(slots(flight)).toEqual(["04 evening", "04 night", "05 morning"]);
  });

  it("a flight that lands the next day with no part given is shown through to that morning", () => {
    expect(slots(item({ kind: "flight", day: "2027-02-04", part: "night", end_day: "2027-02-05" }))).toEqual(["04 night", "05 morning"]);
  });

  it("a same-day transfer covers the parts between leaving and arriving", () => {
    expect(slots(item({ kind: "transport", part: "morning", end_part: "day" }))).toEqual(["06 morning", "06 day"]);
  });

  it("a stay is laid out by night, not by slot", () => {
    expect(itemSlots(item({ kind: "stay", part: "night", end_day: "2027-02-12" }))).toEqual([]);
  });
});

describe("how a plan reads in each slot", () => {
  const ski = item({ end_day: "2027-02-08", end_part: "day" });
  it("the price belongs to the slot it starts in, once", () => {
    const firsts = itemSlots(ski).map((s) => placement(ski, s).first);
    expect(firsts).toEqual([true, false, false, false, false, false]);
  });
  it("each day says which day it is; later parts say it continues", () => {
    expect(itemSlots(ski).map((s) => placement(ski, s).label)).toEqual(["Day 1 of 3", "continues", "Day 2 of 3", "continues", "Day 3 of 3", "continues"]);
  });
  it("skiing 9 to 4 every day shows its hours on each day's first slot", () => {
    const timed = item({ end_day: "2027-02-07", end_part: "day", start_time: "09:00:00", end_time: "16:00:00" });
    expect(itemSlots(timed).map((s) => placement(timed, s).label)).toEqual(["Day 1 of 2 · 9:00 AM to 4:00 PM", "continues", "Day 2 of 2 · 9:00 AM to 4:00 PM", "continues"]);
    expect(whenText(timed)).toBe("Sat, Feb 6 to Sun, Feb 7, 9:00 AM to 4:00 PM each day");
  });
  it("a dinner at 7:30 shows its time where it starts", () => {
    const dinner = item({ kind: "meal", part: "evening", start_time: "19:30:00" });
    expect(placement(dinner, { day: dinner.day, part: "evening" }).label).toBe("From 7:30 PM");
  });
  it("a single-day plan over two parts has no label where it starts", () => {
    const lunch = item({ kind: "meal", part: "day", end_part: "evening" });
    expect(itemSlots(lunch).map((s) => placement(lunch, s).label)).toEqual([null, "continues"]);
  });
  it("a red-eye departs, is in the air, then lands", () => {
    const flight = item({ kind: "flight", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning", start_time: "17:05:00", end_time: "07:10:00" });
    expect(itemSlots(flight).map((s) => placement(flight, s).label)).toEqual(["Departs 5:05 PM, lands Fri 7:10 AM", "In the air", "Lands 7:10 AM"]);
  });
  it("without times it still says where it lands", () => {
    const flight = item({ kind: "flight", day: "2027-02-04", part: "night", end_day: "2027-02-05", end_part: "morning" });
    expect(itemSlots(flight).map((s) => placement(flight, s).label)).toEqual([null, "Lands"]);
  });
});

describe("the timeline", () => {
  it("shows a spanning plan in every slot it covers, and still one plan", () => {
    const ski = item({ end_day: "2027-02-07", end_part: "day" });
    const flight = item({ kind: "flight", title: "UA 57", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning" });
    const days = buildTimeline(trip, [], [ski, flight]);
    const day = (d: string) => days.find((x) => x.date === d)!;
    expect(day("2027-02-06").parts.morning.map((i) => i.id)).toEqual([ski.id]);
    expect(day("2027-02-06").parts.day.map((i) => i.id)).toEqual([ski.id]);
    expect(day("2027-02-07").parts.day.map((i) => i.id)).toEqual([ski.id]);
    expect(day("2027-02-08").parts.morning).toEqual([]);
    expect(day("2027-02-06").placed.morning[ski.id]).toEqual({ first: true, label: "Day 1 of 2" });
    expect(day("2027-02-07").placed.morning[ski.id]).toEqual({ first: false, label: "Day 2 of 2" });
    expect(day("2027-02-04").parts.night.map((i) => i.title)).toEqual(["UA 57"]);
    expect(day("2027-02-05").parts.morning.map((i) => i.title)).toEqual(["UA 57"]);
    expect(day("2027-02-05").placed.morning[flight.id].first).toBe(false);
    // One plan each, however many slots it shows in.
    const firsts = days.flatMap((d) => (["morning", "day", "evening", "night"] as const).flatMap((p) => Object.values(d.placed[p]).filter((x) => x.first)));
    expect(firsts).toHaveLength(2);
  });

  it("a red-eye sits in the stay row of the night it's in the air, and no other", () => {
    const redEye = item({ kind: "flight", title: "UA 956", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning", end_time: "06:25:00" });
    const sameDay = item({ kind: "flight", title: "EZY 1", day: "2027-02-12", part: "morning", end_part: "day" });
    const nightTrain = item({ kind: "transport", title: "Night train", day: "2027-02-08", part: "night", end_day: "2027-02-10" });
    const days = buildTimeline(trip, [], [redEye, sameDay, nightTrain]);
    const overnight = (d: string) => days.find((x) => x.date === d)!.overnight.map((i) => i.title);
    expect(overnight("2027-02-04")).toEqual(["UA 956"]);
    expect(overnight("2027-02-05")).toEqual([]);
    expect(overnight("2027-02-12")).toEqual([]);
    expect(overnight("2027-02-08")).toEqual(["Night train"]);
    expect(overnight("2027-02-09")).toEqual(["Night train"]);
    expect(overnight("2027-02-10")).toEqual([]);
  });
});

describe("checking a spanning plan", () => {
  const draft = { kind: "activity" as const, title: "Skiing", day: "2027-02-06", part: "morning" as const, end_day: null, status: "planned" as const, est_cents: null };
  it("accepts several parts and several days inside the trip", () => {
    expect(validateItem({ ...draft, end_day: "2027-02-11", end_part: "day" }, trip)).toEqual([]);
  });
  it("refuses a last day before the first, or after the trip", () => {
    expect(validateItem({ ...draft, end_day: "2027-02-05" }, trip)).toContain("The last day can't be before the first.");
    expect(validateItem({ ...draft, end_day: "2027-02-17" }, trip)).toContain("Pick a last day inside the trip.");
  });
  it("refuses ending in an earlier part of the day than it starts", () => {
    expect(validateItem({ ...draft, part: "evening", end_part: "morning" }, trip)).toContain("It can't end in an earlier part of the day than it starts.");
  });
  it("a flight may land the next morning, and the day after the trip ends, but no later", () => {
    const flight = { ...draft, kind: "flight" as const, day: "2027-02-16", part: "evening" as const };
    expect(validateItem({ ...flight, end_day: "2027-02-17", end_part: "morning" }, trip)).toEqual([]);
    expect(validateItem({ ...flight, end_day: "2027-02-18" }, trip)).toContain("It can't arrive more than a day after the trip ends.");
    expect(validateItem({ ...flight, end_part: "morning" }, trip)).toContain("On the same day it can't arrive earlier than it leaves.");
  });
});

describe("clock times", () => {
  it("read as 12-hour times and fall in a part of the day", () => {
    expect(clock("17:05")).toBe("5:05 PM");
    expect(clock("07:10:00")).toBe("7:10 AM");
    expect(clock("00:30")).toBe("12:30 AM");
    expect(clock("12:00")).toBe("12:00 PM");
    expect(["06:40", "12:00", "17:05", "22:15"].map(partOfTime)).toEqual(["morning", "day", "evening", "night"]);
  });
});

describe("one card per span (T5, C58)", () => {
  const layoutOn = (date: string, items: Item[]) => dayLayout(buildTimeline(trip, [], items).find((d) => d.date === date)!);
  const show = (r: { item: Item; first: boolean; label: string | null; from: number; to: number }) => `${r.item.title}:${r.from}-${r.to}:${r.first ? "card" : "line"}:${r.label ?? ""}`;

  it("skiing Morning to Day is one card over two rows", () => {
    const l = layoutOn("2027-02-06", [item({ title: "Ski", end_part: "day" })]);
    expect(l.segments).toHaveLength(1);
    expect(l.segments[0].lanes.map((lane) => lane.map(show))).toEqual([["Ski:0-1:card:"]]);
    expect(l.parts).toEqual({});
  });

  it("an overnight flight: one card Evening to Night, then one line in Fri Morning", () => {
    const f = item({ kind: "flight", title: "UA 57", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning", start_time: "17:35", end_time: "07:25" });
    const thu = layoutOn("2027-02-04", [f]);
    expect(thu.segments.map((s) => s.lanes.flat().map(show))).toEqual([["UA 57:2-3:card:Departs 5:35 PM, lands Fri 7:25 AM"]]);
    const fri = layoutOn("2027-02-05", [f]);
    expect(fri.segments).toEqual([]);
    expect(fri.parts.morning?.map(show)).toEqual(["UA 57:0-0:line:Lands 7:25 AM"]);
  });

  it("a flight landing at 14:30 the next day: its line covers Fri Morning and Day", () => {
    const f = item({ kind: "flight", title: "LX 8", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "day", start_time: "19:00", end_time: "14:30" });
    const fri = layoutOn("2027-02-05", [f]);
    expect(fri.segments.map((s) => s.lanes.flat().map(show))).toEqual([["LX 8:0-1:line:Lands 2:30 PM"]]);
  });

  it("a plan in one part inside a span sits beside it; two overlapping spans get two lanes", () => {
    const l = layoutOn("2027-02-06", [
      item({ title: "Ski", end_part: "day" }),
      item({ title: "Lunch", kind: "meal", part: "day" }),
      item({ title: "Lesson", part: "day", end_part: "evening" }),
      item({ title: "Fondue", kind: "meal", part: "night" }),
    ]);
    expect(l.segments).toHaveLength(1);
    expect([l.segments[0].from, l.segments[0].to]).toEqual([0, 2]);
    expect(l.segments[0].lanes.map((lane) => lane.map((r) => r.item.title))).toEqual([["Ski"], ["Lesson"]]);
    expect(l.segments[0].singles.day?.map((r) => r.item.title)).toEqual(["Lunch"]);
    expect(l.parts.night?.map((r) => r.item.title)).toEqual(["Fondue"]);
  });

  it("a flight landing 7:25 AM, then skiing 10 to 3 every day: stacked in time order, not side by side (12/11)", () => {
    const f = item({ kind: "flight", title: "UA 956", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning", start_time: "17:35", end_time: "07:25" });
    const shred = item({ title: "Shred", day: "2027-02-05", end_day: "2027-02-11", end_part: "day", start_time: "10:00", end_time: "15:00" });
    const fri = layoutOn("2027-02-05", [f, shred]);
    expect(fri.segments).toHaveLength(1);
    expect(fri.segments[0].stack?.map(show)).toEqual(["UA 956:0-0:line:Lands 7:25 AM", "Shred:0-1:card:Day 1 of 7 · 10:00 AM to 3:00 PM"]);
  });

  it("skiing 9 to 3, then an idea 3 to 6 from Day to Evening: one column, not two lanes (12/12)", () => {
    const shred = item({ title: "Shred", day: "2027-02-05", end_day: "2027-02-11", end_part: "day", start_time: "09:00", end_time: "15:00" });
    const idea = item({ title: "La Folie Douce", status: "suggested", day: "2027-02-06", part: "day", end_part: "evening", start_time: "15:00", end_time: "18:00" });
    const sat = layoutOn("2027-02-06", [shred, idea]);
    expect(sat.segments).toHaveLength(1);
    expect(sat.segments[0].stack?.map((r) => r.item.title)).toEqual(["Shred", "La Folie Douce"]);
    // Day 2 is its own card, not a "continues" line.
    expect(sat.segments[0].stack?.[0].daily).toBe(true);
    expect(sat.segments[0].stack?.[0].first).toBe(false);
  });

  it("overlapping times keep two lanes", () => {
    const sat = layoutOn("2027-02-06", [
      item({ title: "Ski", end_part: "day", start_time: "09:00", end_time: "15:00" }),
      item({ title: "Lesson", part: "day", end_part: "evening", start_time: "14:00", end_time: "17:00" }),
    ]);
    expect(sat.segments[0].stack).toBeNull();
    expect(sat.segments[0].lanes).toHaveLength(2);
  });

  it("a flight that lands after the span starts still sits beside it", () => {
    const f = item({ kind: "flight", title: "UA 956", day: "2027-02-04", part: "evening", end_day: "2027-02-05", end_part: "morning", start_time: "17:35", end_time: "10:30" });
    const shred = item({ title: "Shred", day: "2027-02-05", end_part: "day", start_time: "10:00", end_time: "15:00" });
    const fri = layoutOn("2027-02-05", [f, shred]);
    expect(fri.segments[0].stack).toBeNull();
    expect(fri.segments[0].before).toEqual([]);
    expect(fri.segments[0].singles.morning?.map((r) => r.item.title)).toEqual(["UA 956"]);
  });

  it("a plan after the span ends stacks under it; without times it stays beside", () => {
    const l = layoutOn("2027-02-06", [
      item({ title: "Ski", end_part: "day", start_time: "09:00", end_time: "13:00" }),
      item({ title: "Apres", kind: "meal", part: "day", start_time: "15:00" }),
      item({ title: "Snack", kind: "meal", part: "day" }),
    ]);
    expect(l.segments[0].after.map((r) => r.item.title)).toEqual(["Apres"]);
    expect(l.segments[0].singles.day?.map((r) => r.item.title)).toEqual(["Snack"]);
  });

  it("back-to-back spans that don't share a part are separate blocks", () => {
    const l = layoutOn("2027-02-06", [item({ title: "Ski", end_part: "day" }), item({ title: "Spa", part: "evening", end_part: "night" })]);
    expect(l.segments.map((s) => [s.from, s.to])).toEqual([[0, 1], [2, 3]]);
  });
});
