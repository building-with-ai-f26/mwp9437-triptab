import { describe, expect, it } from "vitest";
import { clockThere, confirmationCode, runsOf, todayView } from "./today";
import { directionsLink } from "./maps";
import { buildTimeline } from "./timeline";
import type { Item } from "./model";

const item = (id: string, p: Partial<Item>): Item => ({
  id, trip_id: "t", kind: "activity", title: id, day: "2027-02-05", part: "day", end_day: null, end_part: null, start_time: null, end_time: null,
  location: null, notes: null, status: "planned", est_cents: null, cost_type: "total", pay_mode: "split", created_by: null, created_at: id, ...p,
});
const TRIP = { start_date: "2027-02-04", end_date: "2027-02-08" };
const at = (day: string, time: string) => new Date(`${day}T${time}:00`);
const see = (items: Item[], when: Date, mine: (i: Item) => boolean = () => true) => todayView(buildTimeline(TRIP, [], items), items, mine, when);
const said = (v: ReturnType<typeof see>) => ({ now: v?.now.map((r) => `${r.kicker}: ${r.item.id}`), next: v?.next.map((r) => `${r.kicker}: ${r.item.id}, ${r.when}`) });

const ski = item("ski", { part: "morning", end_part: "day", day: "2027-02-05", end_day: "2027-02-07", start_time: "09:00:00", end_time: "15:30:00" });
const dinner = item("dinner", { kind: "meal", part: "evening", start_time: "19:30" });
const flight = item("flight", { kind: "flight", day: "2027-02-04", part: "evening", start_time: "18:00", end_day: "2027-02-05", end_part: "morning", end_time: "07:10" });

describe("the Today view", () => {
  it("shows only on the trip's days", () => {
    expect(see([ski], at("2027-02-03", "12:00"))).toBeNull();
    expect(see([ski], at("2027-02-09", "12:00"))).toBeNull();
    expect(see([ski], at("2027-02-04", "12:00"))?.day).toBe("2027-02-04");
  });

  it("says what's on and what's next, by the clock", () => {
    expect(said(see([dinner, ski], at("2027-02-05", "10:00")))).toEqual({ now: ["Now: ski"], next: ["Next: dinner, 7:30 PM"] });
    // Between plans there's no "now".
    expect(said(see([dinner, ski], at("2027-02-05", "16:00")))).toEqual({ now: [], next: ["Next: dinner, 7:30 PM"] });
    // Skiing is one plan over three days: on again the next morning.
    expect(see([ski], at("2027-02-06", "09:00"))?.now[0].when).toBe("Until 3:30 PM");
    expect(said(see([dinner, ski], at("2027-02-05", "22:30")))).toEqual({ now: [], next: ["Tomorrow: ski, 9:00 AM"] });
  });

  it("a plan with only a part of the day says so, not Now", () => {
    const market = item("market", { part: "morning" });
    expect(said(see([market], at("2027-02-05", "08:00"))).now).toEqual(["This morning: market"]);
    expect(said(see([item("late", { part: "night" })], at("2027-02-06", "01:00"))).now).toEqual(["Tonight: late"]);
  });

  it("follows an overnight flight across midnight, and ends it when it lands", () => {
    expect(see([flight], at("2027-02-04", "20:00"))?.now[0].when).toBe("Lands Fri 7:10 AM");
    expect(see([flight], at("2027-02-05", "02:00"))?.now[0].item.id).toBe("flight");
    expect(see([flight], at("2027-02-05", "07:10"))?.now).toEqual([]);
  });

  it("finds a flight before dawn on the first day, while it's still last night", () => {
    const early = item("early", { kind: "flight", day: "2027-02-04", part: "morning", start_time: "05:30", end_time: "08:00" });
    const v = see([early], at("2027-02-04", "03:30"));
    expect(v?.day).toBe("2027-02-04");
    expect(said(v).next).toEqual(["Next: early, Departs 5:30 AM"]);
  });

  it("a flight west that lands before it left, by the clock, still counts", () => {
    const [run] = runsOf(item("west", { kind: "flight", start_time: "17:00", end_time: "10:00" }));
    expect(run.end).toBeGreaterThan(run.start);
  });

  it("a plan past midnight belongs to the night before", () => {
    const club = item("club", { part: "night", start_time: "00:30" });
    expect(see([club], at("2027-02-05", "00:40"))?.now).toEqual([]);
    expect(see([club], at("2027-02-06", "00:40"))?.now[0].item.id).toBe("club");
  });

  it("leaves out Suggested plans and ones you're out of", () => {
    const idea = item("idea", { status: "suggested" });
    expect(said(see([idea, ski], at("2027-02-05", "13:00"), (i) => i.id !== "ski"))).toEqual({ now: [], next: [] });
  });

  it("knows tonight's stay, and the one to leave this morning", () => {
    const a = item("a", { kind: "stay", day: "2027-02-04", end_day: "2027-02-06" });
    const b = item("b", { kind: "stay", day: "2027-02-06", end_day: "2027-02-08" });
    const stays = (time: string) => see([a, b], at("2027-02-06", time))?.stays.map((s) => `${s.item.id} ${s.checkout}`).sort();
    expect(stays("09:00")).toEqual(["a true", "b false"]);
    expect(stays("18:00")).toEqual(["b false"]);
  });
});

describe("its details", () => {
  it("reads the confirmation code import keeps", () => {
    expect(confirmationCode("Seat 12A\nConfirmation: TT-4821 \nBring ID")).toBe("TT-4821");
    expect(confirmationCode("Waiting on confirmation from the hotel")).toBeNull();
    expect(confirmationCode(null)).toBeNull();
  });

  it("directions go to the place, never to a flight", () => {
    const to = (p: Partial<Item>) => {
      const url = directionsLink(item("x", p));
      return url && new URL(url).searchParams.get("destination");
    };
    expect(to({ kind: "meal", title: "La Calèche", location: "18 Rue Paccard" })).toBe("La Calèche, 18 Rue Paccard");
    expect(to({ title: "Ski day", location: "Brévent, Chamonix" })).toBe("Brévent, Chamonix");
    expect(to({ kind: "flight", location: "JFK to GVA" })).toBeNull();
    expect(to({ location: null })).toBeNull();
  });

  it("gives the time there only when it differs from here", () => {
    const now = new Date("2027-02-05T01:10:00Z");
    expect(clockThere(Intl.DateTimeFormat().resolvedOptions().timeZone, now)).toBeNull();
    expect(clockThere("Asia/Tokyo", now)).toMatch(/^10:10 AM( Fri)?$/);
    expect(clockThere("Pacific/Kiritimati", new Date("2027-02-05T11:00:00Z"))).toMatch(/^1:00 AM( Sat)?$/);
    expect(clockThere("Not/AZone", now)).toBeNull();
  });
});
