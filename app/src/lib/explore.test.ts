/** Explore (12/12): the rules in supabase/functions/explore-ideas/rules.ts and the app's logic in explore.ts. */
import { describe, expect, it } from "vitest";
import { checkIdeas, CATEGORIES, countFor, EXPLORE_SYSTEM_PROMPT, explorePrompt, kindsFor, MORE_COUNT, PER_CATEGORY, staysFor } from "../../../supabase/functions/explore-ideas/rules.ts";
import { firstSlot, groupIdeas, ideaNotes, itemKindFor, kindCounts, onTrip, stopDays, takenSlots, type TripIdea } from "./explore";

const STOP = { start_date: "2027-02-04", end_date: "2027-02-12" };
const URL1 = "https://example.com/chamonix-food";
const idea = (o: Record<string, unknown> = {}) => ({
  category: "eat", title: "La Calèche", description: "Savoyard classics", why: "Fondue for a big table", price_level: "$$",
  best_part: "evening", best_day: null, best_time: "19:30", needs_reservation: true, location: "Chamonix", source_url: URL1, ...o,
});

describe("explore rules", () => {
  it("has six kinds that don't overlap, and the prompt names each", () => {
    expect(CATEGORIES).toEqual(["stay", "eat", "drink", "see", "do", "events"]);
    for (const c of CATEGORIES) expect(EXPLORE_SYSTEM_PROMPT).toContain(`- ${c} (`);
  });

  it("skips places to stay where the stop has one, unless asked for more of them", () => {
    expect(kindsFor(null, true)).not.toContain("stay");
    expect(kindsFor(null, false)).toContain("stay");
    expect(kindsFor("stay", true)).toEqual(["stay"]);
    expect(kindsFor("nonsense", false)).toHaveLength(6);
    expect(countFor(["eat"])).toBe(MORE_COUNT);
    expect(countFor(["eat", "drink"])).toBe(PER_CATEGORY);
  });

  it("keeps ideas found by this call's search and drops the rest", () => {
    const r = checkIdeas(
      { note: null, ideas: [idea(), idea({ title: "Made up", source_url: "https://not-searched.com" }), idea({ title: "Bad kind", category: "spa" })] },
      [URL1], [], ["eat", "drink"], STOP,
    )!;
    expect(r.ideas.map((i) => i.title)).toEqual(["La Calèche"]);
    expect(r.dropped).toBe(2);
  });

  it("drops repeats of plans, shown ideas and each other, accents ignored", () => {
    const r = checkIdeas({ note: null, ideas: [idea(), idea({ title: "La Caleche" }), idea({ title: "Aiguille du Midi", category: "see" })] }, [URL1], ["Aiguille du Midi cable car"], ["eat", "see"], STOP)!;
    expect(r.ideas.map((i) => i.title)).toEqual(["La Calèche"]);
  });

  it("keeps an event only with a date inside the stop", () => {
    const r = checkIdeas(
      { note: null, ideas: [idea({ category: "events", title: "Ski race", best_day: "2027-02-06" }), idea({ category: "events", title: "Jazz night", best_day: "2027-03-01" }), idea({ category: "events", title: "Fest", best_day: null })] },
      [URL1], [], ["events"], STOP,
    )!;
    expect(r.ideas.map((i) => [i.title, i.best_day])).toEqual([["Ski race", "2027-02-06"]]);
  });

  it("caps each kind and only sets best_day on events", () => {
    const many = Array.from({ length: 8 }, (_, n) => idea({ title: `Place ${n} name`, best_day: "2027-02-05" }));
    const r = checkIdeas({ note: null, ideas: many }, [URL1], [], ["eat", "drink"], STOP)!;
    expect(r.ideas).toHaveLength(PER_CATEGORY);
    expect(r.ideas.every((i) => i.best_day === null)).toBe(true);
  });

  it("puts the trip, stop, plans, shown ideas and kinds in the prompt, with no tags from names", () => {
    const p = explorePrompt({
      trip: { name: "Ski <b>trip</b>", start_date: "2027-02-04", end_date: "2027-02-16" },
      stop: { name: "Chamonix", start_date: "2027-02-04", end_date: "2027-02-12" },
      people: 8,
      plans: [{ day: "2027-02-05", part: "day", kind: "activity", title: "Ski school" }],
      shown: ["La Calèche"],
      kinds: ["eat", "drink"],
      tastes: "The group's tastes, from 3 of 8 people: cuisines: french (3).",
    });
    expect(p).toContain("8 people");
    expect(p).toContain("Chamonix, 2027-02-04 to 2027-02-12");
    expect(p).toContain("Ski school");
    expect(p).toContain("La Calèche");
    expect(p).toContain("eat, drink");
    expect(p).toContain("french (3)");
    expect(p).not.toContain("<b>");
    expect(p).not.toContain("staying");
  });

  // Mike's 12/13 session: "a public sauna near our Airbnb" got "I don't have your lodging's location".
  it("tells the AI where the group is staying, with the address or else to look the place up", () => {
    const plans = [
      { kind: "stay", title: "Chalet Les Tissourds", day: "2027-02-05", end_day: "2027-02-12", location: "15 Chem. des Tissourds, 74400 Chamonix", link: "https://example.com/chalet" },
      { kind: "stay", title: "Hotel Grandvalira", day: "2027-02-12", end_day: "2027-02-16", location: null, link: null },
    ];
    const cham = { name: "Chamonix", start_date: "2027-02-04", end_date: "2027-02-12" };
    const andorra = { name: "Andorra", start_date: "2027-02-12", end_date: "2027-02-16" };
    expect(staysFor(plans, cham).map((s) => s.title)).toEqual(["Chalet Les Tissourds"]);
    expect(staysFor(plans, andorra).map((s) => s.title)).toEqual(["Hotel Grandvalira"]);
    const base = { trip: { name: "Ski", start_date: "2027-02-04", end_date: "2027-02-16" }, people: 8, plans: [], shown: [], kinds: ["do" as const], tastes: null, ask: "public sauna near our airbnb" };
    const p1 = explorePrompt({ ...base, stop: cham, stays: staysFor(plans, cham) });
    expect(p1).toContain("Where the group is staying");
    expect(p1).toContain("15 Chem. des Tissourds, 74400 Chamonix");
    expect(p1).toContain("listing: https://example.com/chalet");
    const p2 = explorePrompt({ ...base, stop: andorra, stays: staysFor(plans, andorra) });
    expect(p2).toContain("Hotel Grandvalira, 2027-02-12 to 2027-02-16: no address on the trip, so find where it is");
    expect(EXPLORE_SYSTEM_PROMPT).toContain("never say you don't know where they're staying");
    expect(EXPLORE_SYSTEM_PROMPT).toContain("Order the ideas best first");
  });
});

const trip = { start_date: "2027-02-04", end_date: "2027-02-16" };
const stops = [
  { name: "Chamonix", start_date: "2027-02-04", end_date: "2027-02-12" },
  { name: "Andorra", start_date: "2027-02-12", end_date: "2027-02-16" },
];
const row = (o: Partial<TripIdea>): TripIdea => ({
  id: "x", trip_id: "t", stop: "Chamonix", category: "eat", title: "La Calèche", description: "", why: "", price_level: "$$", best_part: "evening",
  best_day: null, best_time: null, needs_reservation: false, location: null, source_url: URL1, position: 0, made_at: "", ...o,
});

describe("explore in the app", () => {
  it("maps kinds to plan kinds", () => {
    expect(itemKindFor("eat")).toBe("meal");
    expect(itemKindFor("drink")).toBe("activity");
    expect(itemKindFor("events")).toBe("activity");
    expect(itemKindFor("stay")).toBe("stay");
  });

  it("finds the plan an idea already is, by name", () => {
    const items = [{ id: "1", title: "Dinner at La Caleche", day: "2027-02-05", part: "evening" as const }];
    expect(onTrip({ title: "La Calèche" }, items)?.id).toBe("1");
    expect(onTrip({ title: "Bar Terrasse" }, items)).toBeNull();
  });

  it("puts an idea on its stop's first open slot in its best part, or an event on its date", () => {
    const days = stopDays("Chamonix", stops, trip);
    expect(days[0]).toBe("2027-02-04");
    expect(days[days.length - 1]).toBe("2027-02-12");
    const taken = takenSlots([
      { day: "2027-02-04", part: "evening", end_day: null, end_part: null, kind: "meal" },
      { day: "2027-02-05", part: "morning", end_day: "2027-02-05", end_part: "evening", kind: "activity" },
      { day: "2027-02-04", part: "day", end_day: "2027-02-12", end_part: null, kind: "stay" },
    ]);
    expect(taken.has("2027-02-05 day")).toBe(true);
    expect(taken.has("2027-02-06 day")).toBe(false);
    expect(firstSlot({ best_part: "evening", best_day: null }, days, taken)).toEqual({ day: "2027-02-06", part: "evening" });
    expect(firstSlot({ best_part: "night", best_day: "2027-02-09" }, days, taken)).toEqual({ day: "2027-02-09", part: "night" });
    expect(stopDays("Nowhere", stops, trip)).toHaveLength(13);
  });

  it("groups a stop's ideas by kind, in order, and counts them", () => {
    const ideas = [row({ id: "a", category: "see" }), row({ id: "b" }), row({ id: "c", stop: "Andorra" }), row({ id: "d", category: "see" })];
    expect(groupIdeas(ideas, "Chamonix", "all").map((g) => [g.category, g.ideas.map((i) => i.id)])).toEqual([["eat", ["b"]], ["see", ["a", "d"]]]);
    expect(groupIdeas(ideas, "Chamonix", "drink")).toEqual([{ category: "drink", ideas: [], total: 0 }]);
    expect(kindCounts(ideas, "Chamonix")).toMatchObject({ eat: 1, see: 2, drink: 0 });
  });

  // Mike's 12/13 call: 9 restaurants beside 3 bars read as random. The overview keeps 4 of each kind.
  it("keeps 4 of each kind on the overview and all of them on the kind's own view", () => {
    const nine = Array.from({ length: 9 }, (_, n) => row({ id: `e${n}` }));
    const [eat] = groupIdeas(nine, "Chamonix", "all");
    expect(eat.ideas.map((i) => i.id)).toEqual(["e0", "e1", "e2", "e3"]);
    expect(eat.total).toBe(9);
    expect(groupIdeas(nine, "Chamonix", "eat")[0].ideas).toHaveLength(9);
  });

  it("writes the plan's notes from the idea", () => {
    const n = ideaNotes({ description: "Fondue", why: "Big tables", price_level: "$$", best_time: "19:30", needs_reservation: true, source_url: URL1 });
    expect(n).toBe(`Fondue\nWhy: Big tables\n$$ · best at 19:30 · book ahead\nFound on: ${URL1}`);
  });
});

describe("Ask TripTab AI on Explore", () => {
  it("tidies the ask and asks for six in any kinds", async () => {
    const { askText, ASK_COUNT, wantedFor } = await import("../../../supabase/functions/explore-ideas/rules.ts");
    expect(askText("  a <b>rooftop</b>   bar ")).toBe("a brooftop/b bar");
    expect(askText("hi")).toBeNull();
    expect(askText(42)).toBeNull();
    expect(askText("x".repeat(300))).toHaveLength(200);
    expect(countFor(["eat", "drink"], "rooftop bars")).toBe(ASK_COUNT);
    expect(wantedFor(["eat", "drink", "see"], "rooftop bars")).toBe(ASK_COUNT);
    expect(wantedFor(["eat", "drink", "see"])).toBe(3 * PER_CATEGORY);
    const p = explorePrompt({
      trip: { name: "T", start_date: "2027-02-04", end_date: "2027-02-16" },
      stop: { name: "Chamonix", start_date: "2027-02-04", end_date: "2027-02-12" },
      people: 4, plans: [], shown: [], kinds: ["eat", "drink"], tastes: null, ask: "rooftop bars",
    });
    expect(p).toContain("<ask>rooftop bars</ask>");
    expect(p).toContain(`Find ${ASK_COUNT} ideas that answer the group's ask`);
    expect(p).not.toContain("of each of these kinds");
    expect(EXPLORE_SYSTEM_PROMPT).toContain("<ask>");
  });
});
