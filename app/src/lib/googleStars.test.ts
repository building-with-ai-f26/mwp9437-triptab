/** T13's Google star ratings (supabase/functions/_shared/places.ts), offline with a fake fetch. */
import { describe, expect, it } from "vitest";
import { lookupPlaces, lookupsAllowed, parsePlace, placeQuery, PLACES_FIELD_MASK } from "../../../supabase/functions/_shared/places.ts";
import { mapsLink } from "./maps";

// A made-up place, shaped like the Places API (New) reply.
const REPLY = { places: [{ id: "ChIJ-made-up", rating: 4.63, userRatingCount: 812, googleMapsUri: "https://maps.google.com/?cid=123" }] };
const ok = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe("Google star ratings (T13)", () => {
  it("asks only for the id, rating, rating count and Maps link (no reviews)", async () => {
    expect(PLACES_FIELD_MASK.split(",").sort()).toEqual(["places.googleMapsUri", "places.id", "places.rating", "places.userRatingCount"]);
    const sent: RequestInit[] = [];
    await lookupPlaces([{ title: "La Caleche", location: "Chamonix" }], "k", 1, async (_u, init) => {
      sent.push(init);
      return new Response(JSON.stringify(REPLY));
    });
    expect((sent[0].headers as Record<string, string>)["X-Goog-FieldMask"]).toBe(PLACES_FIELD_MASK);
    expect(JSON.parse(String(sent[0].body))).toEqual({ textQuery: "La Caleche, Chamonix", pageSize: 1 });
  });

  it("reads a match: rating to one decimal, the count, Google's own link", () => {
    expect(parsePlace(REPLY)).toEqual({ place_id: "ChIJ-made-up", rating: 4.6, rating_count: 812, maps_uri: "https://maps.google.com/?cid=123" });
    expect(placeQuery("La Caleche", "La Caleche, 18 Rue X")).toBe("La Caleche, 18 Rue X");
  });

  it("no match, an error, a refusal or a timeout shows no stars and keeps the idea", async () => {
    const idea = [{ title: "Somewhere", location: null }];
    expect(await lookupPlaces(idea, "k", 1, ok({}))).toEqual([{ place: null, result: "no_match" }]);
    expect(await lookupPlaces(idea, "k", 1, ok({ error: "x" }, 500))).toEqual([{ place: null, result: "error" }]);
    expect(await lookupPlaces(idea, "k", 1, ok({ error: "quota" }, 429))).toEqual([{ place: null, result: "quota" }]);
    expect(await lookupPlaces(idea, "k", 1, async () => { throw new Error("timeout"); })).toEqual([{ place: null, result: "error" }]);
    expect(parsePlace({ places: [{ id: "x", rating: 9, googleMapsUri: "https://evil.example/" }] })).toEqual({ place_id: "x", rating: null, rating_count: null, maps_uri: null });
  });

  it("holds to 16 lookups a day (Mike's 12/7 call; 32 until then); past it, the rest aren't sent", async () => {
    expect(lookupsAllowed(0, 3)).toBe(3);
    expect(lookupsAllowed(14, 3)).toBe(2);
    expect(lookupsAllowed(16, 3)).toBe(0);
    let calls = 0;
    const r = await lookupPlaces([{ title: "A", location: null }, { title: "B", location: null }], "k", 1, async () => {
      calls++;
      return new Response(JSON.stringify(REPLY));
    });
    expect(calls).toBe(1);
    expect(r.map((x) => x.result)).toEqual(["found", "skipped"]);
    expect(await lookupPlaces([{ title: "A", location: null }], "", 5, ok(REPLY))).toEqual([{ place: null, result: "skipped" }]);
  });

  it("the Maps link is Google's exact place when there is one, else T12's search", () => {
    expect(mapsLink("La Caleche", "Chamonix", "https://maps.google.com/?cid=123")).toBe("https://maps.google.com/?cid=123");
    expect(mapsLink("La Caleche", "Chamonix", null)).toMatch(/^https:\/\/www\.google\.com\/maps\/search\//);
  });
});
