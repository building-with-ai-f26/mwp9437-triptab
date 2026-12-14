/** Find a place (Mike's 12/6 ask; supabase/functions/_shared/places.ts), offline with a fake fetch. Made-up places. */
import { describe, expect, it } from "vitest";
import {
  findPlaces, IDEA_PLAIN_DAILY_CAP, parseFound, PHOTO_FIELD_MASK, PLACES_FIELD_MASK, RICH_FIELD_MASK, SEARCH_DAILY_CAP, SEARCH_FIELD_MASK, SEARCH_PERSON_CAP, searchAllowed, searchBody, searchNear, searchText,
} from "../../../supabase/functions/_shared/places.ts";

const REPLY = {
  places: [
    {
      id: "ChIJ-made-up-1", displayName: { text: "Le Petit Ours" }, shortFormattedAddress: "Rue Fictive 1, Val-d'Isère",
      formattedAddress: "Rue Fictive 1, 73150 Val-d'Isère, France", primaryType: "french_restaurant",
      primaryTypeDisplayName: { text: "French Restaurant" }, googleMapsUri: "https://maps.google.com/?cid=1",
      location: { latitude: 45.45, longitude: 6.98 },
    },
    { id: "ChIJ-made-up-2", displayName: { text: "Chalet Imaginaire" }, primaryType: "hotel", googleMapsUri: "https://evil.example/x" },
    { id: "ChIJ-made-up-3", displayName: { text: "Coupe Nord" }, primaryType: "barber_shop" },
    { id: "ChIJ-made-up-1", displayName: { text: "Le Petit Ours" } },
    { id: "", displayName: { text: "No id" } },
    { id: "ChIJ-made-up-4" },
  ],
};

describe("Find a place", () => {
  it("asks only for Pro fields, never rating, hours or website (Enterprise)", () => {
    const fields = SEARCH_FIELD_MASK.split(",");
    for (const f of ["places.rating", "places.userRatingCount", "places.websiteUri", "places.regularOpeningHours", "places.priceLevel", "places.reviews"]) {
      expect(fields).not.toContain(f);
    }
    expect(fields).toContain("places.displayName");
    expect(PLACES_FIELD_MASK).not.toBe(SEARCH_FIELD_MASK);
  });

  it("reads Google's list: named places once each, food and lodging told apart, only Google's own links", () => {
    expect(parseFound(REPLY)).toEqual([
      { place_id: "ChIJ-made-up-1", name: "Le Petit Ours", address: "Rue Fictive 1, 73150 Val-d'Isère, France", type: "French Restaurant", food: true, lodging: false, maps_uri: "https://maps.google.com/?cid=1", lat: 45.45, lon: 6.98 },
      { place_id: "ChIJ-made-up-2", name: "Chalet Imaginaire", address: null, type: null, food: false, lodging: true, maps_uri: null, lat: null, lon: null },
      { place_id: "ChIJ-made-up-3", name: "Coupe Nord", address: null, type: null, food: false, lodging: false, maps_uri: null, lat: null, lon: null },
    ]);
    expect(parseFound(null)).toEqual([]);
    expect(parseFound({ places: "x" })).toEqual([]);
  });

  it("sends only sensible text and a real point", () => {
    expect(searchText("  petit   ours ")).toBe("petit ours");
    expect(searchText("a")).toBeNull();
    expect(searchText("x".repeat(121))).toBeNull();
    expect(searchText(42)).toBeNull();
    expect(searchNear({ lat: 45.45, lon: 6.98 })).toEqual({ lat: 45.45, lon: 6.98 });
    expect(searchNear({ lat: 95, lon: 6 })).toBeNull();
    expect(searchNear({ lat: "45", lon: 6 })).toBeNull();
    expect(searchBody("petit ours", { lat: 45.45, lon: 6.98 })).toEqual({
      textQuery: "petit ours", pageSize: 6, languageCode: "en",
      locationBias: { circle: { center: { latitude: 45.45, longitude: 6.98 }, radius: 30000 } },
    });
    expect(searchBody("petit ours", null)).toEqual({ textQuery: "petit ours", pageSize: 6, languageCode: "en" });
  });

  it("holds the app's day and each person's day", () => {
    expect(SEARCH_DAILY_CAP * 31).toBeLessThanOrEqual(5000);
    expect(searchAllowed(0, 0)).toBe("ok");
    expect(searchAllowed(SEARCH_DAILY_CAP, 0)).toBe("app_cap");
    expect(searchAllowed(10, SEARCH_PERSON_CAP)).toBe("person_cap");
  });

  it("one request per search, with the Pro field mask; a refusal or failure gives no places", async () => {
    const sent: RequestInit[] = [];
    const out = await findPlaces("petit ours", null, "k", async (_u, init) => {
      sent.push(init);
      return new Response(JSON.stringify(REPLY));
    });
    expect(sent).toHaveLength(1);
    expect((sent[0].headers as Record<string, string>)["X-Goog-FieldMask"]).toBe(SEARCH_FIELD_MASK);
    expect(out.result).toBe("found");
    expect(out.places).toHaveLength(3);
    expect(await findPlaces("x y", null, "k", async () => new Response("{}"))).toEqual({ places: [], result: "no_match" });
    expect(await findPlaces("x y", null, "k", async () => new Response("{}", { status: 429 }))).toEqual({ places: [], result: "quota" });
    expect(await findPlaces("x y", null, "k", async () => { throw new Error("down"); })).toEqual({ places: [], result: "error" });
  });
});

describe("rich results (Mike's call 12/7)", () => {
  it("rating, price and a photo bill as Enterprise and Photos, kept inside both free tiers", async () => {
    const m = await import("../../../supabase/functions/_shared/places.ts");
    for (const f of ["places.rating", "places.userRatingCount", "places.priceLevel", "places.photos"]) expect(m.RICH_FIELD_MASK.split(",")).toContain(f);
    expect(m.SEARCH_FIELD_MASK).not.toContain("rating");
    // Stars and rich searches share Text Search Enterprise's 1,000 free a month.
    expect((m.PLACES_DAILY_CAP + m.RICH_DAILY_CAP) * 31).toBeLessThanOrEqual(1000);
    expect(m.PHOTO_DAILY_CAP * 31).toBeLessThanOrEqual(1000);
    // Each SKU's rows are told apart by their list price.
    expect(new Set([m.SEARCH_LIST_COST_USD, m.RICH_LIST_COST_USD, m.PHOTO_LIST_COST_USD]).size).toBe(3);
    expect(m.PHOTO_LIST_COST_USD).toBeLessThan(m.SEARCH_LIST_COST_USD);
  });

  it("reads rating, price and the first photo with its credit", async () => {
    const { parseFound } = await import("../../../supabase/functions/_shared/places.ts");
    const [p] = parseFound({
      places: [{
        id: "ChIJ-made-up-9", displayName: { text: "Le Faux Caquelon" }, rating: 4.56, userRatingCount: 321, priceLevel: "PRICE_LEVEL_MODERATE",
        photos: [{ name: "places/ChIJ-made-up-9/photos/AbCdEf123456", authorAttributions: [{ displayName: "A. Photographer", uri: "//maps.google.com/maps/contrib/123" }] }],
      }],
    });
    expect(p).toMatchObject({ rating: 4.6, rating_count: 321, price: "$$", photo: { name: "places/ChIJ-made-up-9/photos/AbCdEf123456", by: "A. Photographer", by_uri: "https://maps.google.com/maps/contrib/123" } });
    const [plain] = parseFound({ places: [{ id: "ChIJ-made-up-8", displayName: { text: "Plain" }, photos: [{ name: "../../etc" }] }] });
    expect(plain.rating).toBeUndefined();
    expect(plain.photo).toBeUndefined();
  });

  it("a photo is one GET for a Google image address, never anything else", async () => {
    const { photoUri, photoName } = await import("../../../supabase/functions/_shared/places.ts");
    expect(photoName("places/ChIJ-made-up-9/photos/AbCdEf123456")).toBeTruthy();
    expect(photoName("places/x/../../v1/places:searchText")).toBeNull();
    const urls: string[] = [];
    const ok = await photoUri("places/ChIJ-made-up-9/photos/AbCdEf123456", "k", async (u) => {
      urls.push(u);
      return new Response(JSON.stringify({ photoUri: "https://lh3.googleusercontent.com/made-up" }));
    });
    expect(ok).toEqual({ uri: "https://lh3.googleusercontent.com/made-up", result: "found" });
    expect(urls[0]).toContain("/media?maxWidthPx=480&skipHttpRedirect=true");
    expect(await photoUri("places/a/photos/b", "k", async () => new Response(JSON.stringify({ photoUri: "https://evil.example/x" })))).toEqual({ uri: null, result: "no_match" });
    expect(await photoUri("places/a/photos/b", "k", async () => new Response("{}", { status: 429 }))).toEqual({ uri: null, result: "quota" });
  });

  // Mike's 12/13 call: past the 16 rich lookups, Explore cards still get a photo (no stars), from the search pool.
  it("asks for the photo but not the stars past the rich pool, within 60 a day", async () => {
    const masks: string[] = [];
    const grab = async (_u: string, init: RequestInit) => {
      masks.push((init.headers as Record<string, string>)["X-Goog-FieldMask"]);
      return new Response(JSON.stringify(REPLY));
    };
    await findPlaces("petit ours", null, "k", grab, "photo");
    await findPlaces("petit ours", null, "k", grab, true);
    expect(masks[0]).toBe(PHOTO_FIELD_MASK);
    expect(masks[0]).toContain("places.photos");
    expect(masks[0]).not.toMatch(/rating|priceLevel|userRatingCount/);
    expect(masks[1]).toBe(RICH_FIELD_MASK);
    expect(IDEA_PLAIN_DAILY_CAP).toBe(60);
    expect(SEARCH_DAILY_CAP - IDEA_PLAIN_DAILY_CAP).toBeGreaterThanOrEqual(90);
  });
});
