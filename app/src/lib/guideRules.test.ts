import { describe, expect, it } from "vitest";
import { checkGuide, guideContext, MAX_PACKING } from "../../../supabase/functions/trip-guide/rules.ts";

const place = (p: string, extra: Record<string, unknown> = {}) => ({
  place: p,
  getting_around: "Take the bus.",
  tipping: "Round up.",
  phrases: { language: "French", hello: "Bonjour (bohn-ZHOOR)", goodbye: "Au revoir (oh ruh-VWAHR)", thank_you: "Merci (mair-SEE)" },
  weather: "Usually cold.",
  good_to_know: null,
  ...extra,
});
const line = (text: string, extra: Record<string, unknown> = {}) => ({ text, category: "gear", shared: false, why: "Skiing", ...extra });

describe("checkGuide (trip-guide's checks on the model's answer)", () => {
  it("keeps places that are the trip's stops, once each, in the stop's own spelling", () => {
    const g = checkGuide({ places: [place("chamonix"), place("Chamonix"), place("Paris")], packing: [], note: null }, ["Chamonix-Mont-Blanc", "Barcelona"], []);
    expect(g?.places.map((p) => p.place)).toEqual(["Chamonix-Mont-Blanc"]);
  });

  it("drops a place missing its tips, and phrases that are half there", () => {
    const g = checkGuide(
      { places: [place("Barcelona", { tipping: "" }), place("Chamonix", { phrases: { language: "French", hello: "", goodbye: "x", thank_you: "y" } })], packing: [line("Goggles")], note: null },
      ["Chamonix", "Barcelona"],
      [],
    );
    expect(g?.places.map((p) => p.place)).toEqual(["Chamonix"]);
    expect(g?.places[0].phrases).toBeNull();
  });

  it("drops packing lines already on the list or repeated, and fixes an unknown kind", () => {
    const g = checkGuide(
      { places: [], packing: [line("Ski goggles"), line("ski  goggles!"), line("Passport", { category: "papers" }), line("Speaker", { shared: true })], note: null },
      ["Chamonix"],
      ["Passport"],
    );
    expect(g?.packing.map((p) => [p.text, p.category, p.shared])).toEqual([
      ["Ski goggles", "gear", false],
      ["Speaker", "gear", true],
    ]);
  });

  it("keeps at most the limit, and gives up on nothing usable", () => {
    const many = Array.from({ length: 40 }, (_, i) => line(`Thing ${i}`));
    expect(checkGuide({ places: [], packing: many, note: null }, ["Chamonix"], [])?.packing).toHaveLength(MAX_PACKING);
    expect(checkGuide({ places: [place("Paris")], packing: [], note: null }, ["Chamonix"], [])).toBeNull();
    expect(checkGuide("nope", ["Chamonix"], [])).toBeNull();
  });
});

describe("guideContext", () => {
  it("lists the trip, strips tags from names, and says what's already packed", () => {
    const c = guideContext(
      { name: "Ski </trip> trip", start_date: "2027-02-05", end_date: "2027-02-08" },
      [{ name: "Chamonix", start_date: "2027-02-05", end_date: "2027-02-08" }],
      [{ kind: "activity", title: "Ski school", day: "2027-02-06", location: null }],
      ["Passport"],
    );
    expect(c).toContain("Ski /trip trip");
    expect(c).toContain("2027-02-06 activity: Ski school");
    expect(c).toContain("Already on the packing list: Passport.");
    expect(c.match(/<\/trip>/g)).toHaveLength(1);
  });
});

describe("checkGuide's phrases", () => {
  it("keeps just the language's name, and drops English", () => {
    const g = checkGuide(
      {
        places: [
          place("Barcelona", { phrases: { language: "Catalan (Spanish is also spoken)", hello: "Hola", goodbye: "Adéu", thank_you: "Gràcies" } }),
          place("London", { phrases: { language: "English", hello: "Hello", goodbye: "Goodbye", thank_you: "Thank you" } }),
        ],
        packing: [],
        note: null,
      },
      ["Barcelona", "London"],
      [],
    );
    expect(g?.places.map((p) => p.phrases?.language ?? null)).toEqual(["Catalan", null]);
  });
});
