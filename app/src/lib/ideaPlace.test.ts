/** Explore cards' Google lookup (12/12): is Google's first answer the idea's place? Made-up places. */
import { describe, expect, it } from "vitest";
import { ideaPlace, matchesIdea, type FoundPlace } from "../../../supabase/functions/_shared/places.ts";

const place = (name: string): FoundPlace => ({ place_id: name, name, address: null, type: null, food: false, lodging: false, maps_uri: null, lat: null, lon: null });

describe("matchesIdea", () => {
  it("matches a shared word of the name, accents and case aside", () => {
    expect(matchesIdea("Le Café des Glaciers", "Cafe des Glaciers Chamonix")).toBe(true);
    expect(matchesIdea("Aiguille du Midi cable car", "Téléphérique de l'Aiguille du Midi")).toBe(true);
  });
  it("doesn't match on filler words alone", () => {
    expect(matchesIdea("The Bar", "The Other Bar")).toBe(false);
    expect(matchesIdea("Hotel Alpina", "Hotel Mont Blanc")).toBe(false);
  });
  it("falls back to the whole name when every word is filler", () => {
    expect(matchesIdea("The Bar", "the bar")).toBe(true);
  });
});

describe("ideaPlace", () => {
  it("takes the first answer that carries the name, or none", () => {
    expect(ideaPlace("Moo Bar", [place("Chamonix Sud"), place("MOO Bar Chamonix")])?.name).toBe("MOO Bar Chamonix");
    expect(ideaPlace("Moo Bar", [place("Chamonix Sud")])).toBeNull();
  });
});
