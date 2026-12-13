import { describe, expect, it } from "vitest";
import { fitTyped, PLACE_LIMIT, rankPlaces, toAddresses } from "./places";

describe("place suggestions", () => {
  it("puts the bigger place first", () => {
    const out = rankPlaces([
      { name: "Chamon", admin1: "Centre-Val de Loire", country: "France" },
      { name: "Chamonix", admin1: "Auvergne-Rhône-Alpes", country: "France", population: 10614 },
    ]);
    expect(out[0]).toEqual({ name: "Chamonix", detail: "Auvergne-Rhône-Alpes, France" });
  });

  it("drops repeats and keeps a short list", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `Lisbon ${i}`, country: "US", population: 100 - i }));
    const out = rankPlaces([{ name: "Lisbon", country: "Portugal", population: 517802 }, { name: "Lisbon", country: "Portugal" }, ...many]);
    expect(out).toHaveLength(PLACE_LIMIT);
    expect(out.filter((p) => p.name === "Lisbon")).toHaveLength(1);
  });

  it("copes with no results and missing regions", () => {
    expect(rankPlaces(undefined)).toEqual([]);
    expect(rankPlaces([{ name: "Tulum" }])).toEqual([{ name: "Tulum", detail: "" }]);
  });
});

describe("a plan's Where: addresses and places (Mike's 11/19 review)", () => {
  it("shows a named place with its street and town, and fills in the place and town", () => {
    const [ski] = toAddresses([{ properties: { name: "Loon Mountain Resort", city: "Lincoln", state: "New Hampshire", country: "United States" } }]);
    expect(ski).toEqual({ name: "Loon Mountain Resort", detail: "Lincoln, New Hampshire, United States", value: "Loon Mountain Resort, Lincoln" });
    const [hotel] = toAddresses([{ properties: { name: "La Villa du Lac", housenumber: "12", street: "Rue de la Tournette", city: "Veyrier-du-Lac", country: "France" } }]);
    expect(hotel.detail).toBe("12 Rue de la Tournette, Veyrier-du-Lac, France");
  });

  it("shows a street address as the address, with its town", () => {
    const [home] = toAddresses([{ properties: { housenumber: "12", street: "Rue du Lac", city: "Annecy", state: "Auvergne-Rhône-Alpes", country: "France" } }]);
    expect(home).toEqual({ name: "12 Rue du Lac", detail: "Annecy, Auvergne-Rhône-Alpes, France", value: "12 Rue du Lac, Annecy" });
  });

  it("drops repeats and rows with nothing to show, and keeps a short list", () => {
    const same = { properties: { name: "Loon Mountain", city: "Lincoln" } };
    expect(toAddresses([same, same, { properties: {} }])).toHaveLength(1);
    expect(toAddresses(Array.from({ length: 12 }, (_, i) => ({ properties: { name: `Cafe ${i}` } })))).toHaveLength(PLACE_LIMIT);
    expect(toAddresses(undefined)).toEqual([]);
  });
});

describe("distance to the lodging (12/7)", () => {
  it("measures and labels", async () => {
    const { kmBetween, distanceLabel } = await import("./places");
    const chamonix = { lat: 45.9237, lon: 6.8694 };
    const argentiere = { lat: 45.9833, lon: 6.9306 };
    expect(kmBetween(chamonix, argentiere)).toBeGreaterThan(7.5);
    expect(kmBetween(chamonix, argentiere)).toBeLessThan(8.5);
    expect(distanceLabel(0.62)).toBe("0.4 mi (600 m)");
    expect(distanceLabel(8.1)).toBe("5.0 mi (8.1 km)");
    expect(distanceLabel(30)).toBe("19 mi (30 km)");
    expect(distanceLabel(0.04)).toBe("under 0.1 mi (50 m)");
  });
});

describe("fitTyped (Mike's 12/13 chalet address)", () => {
  const photon = [
    { properties: { name: "Chemin des Tissourds", city: "Chamonix-Mont-Blanc", country: "France" } },
    { properties: { housenumber: "15", street: "Route des Combes", city: "Chamonix-Mont-Blanc", country: "France" } },
    { properties: { name: "Chalet des Tissourds", city: "Chamonix-Mont-Blanc", country: "France" } },
  ];
  it("drops a house on another street and keeps the typed number on the bare street", () => {
    const out = toAddresses(fitTyped(photon, "15 Chem. des Tissourds"));
    expect(out.map((p) => p.value)).toEqual(["15 Chemin des Tissourds, Chamonix-Mont-Blanc", "Chalet des Tissourds, Chamonix-Mont-Blanc"]);
  });
  it("leaves a search without a house number alone", () => {
    expect(fitTyped(photon, "Tissourds")).toBe(photon);
  });
});
