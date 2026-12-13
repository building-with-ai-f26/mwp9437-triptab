import { describe, expect, it } from "vitest";
import { boundsOf, locateAll, pinSources, stopFor } from "./mapPins";
import type { Item, Stop } from "./model";
import type { LodgingOption } from "./logistics";

const stops: Stop[] = [
  { id: "a", trip_id: "t", name: "Zermatt", start_date: "2027-02-01", end_date: "2027-02-04", position: 0 },
  { id: "b", trip_id: "t", name: "Verbier", start_date: "2027-02-04", end_date: "2027-02-08", position: 1 },
];
const item = (id: string, p: Partial<Item>): Item =>
  ({ id, trip_id: "t", kind: "activity", title: id, day: "2027-02-02", part: "day", end_day: null, end_part: null, start_time: null, end_time: null, location: null, notes: null, status: "planned", est_cents: null, cost_type: "total", pay_mode: "split", created_by: null, created_at: "2026-12-01T00:00:00Z", ...p }) as Item;
const option = (id: string, p: Partial<LodgingOption>): LodgingOption =>
  ({ id, trip_id: "t", title: id, url: null, photo_url: null, price_cents: null, price_basis: "total", notes: null, place: null, added_by: null, booked_item: null, created_at: "2026-12-01T00:00:00Z", ...p }) as LodgingOption;

describe("trip map pins", () => {
  it("finds the stop a day falls in, else the first", () => {
    expect(stopFor("2027-02-06", stops)?.name).toBe("Verbier");
    expect(stopFor("2027-03-01", stops)?.name).toBe("Zermatt");
    expect(stopFor(null, [])).toBeNull();
  });

  it("pins plans with a Where, in day order, and leaves flights and transfers off", () => {
    const s = pinSources(
      [
        item("ski", { day: "2027-02-05", location: "Medran lift" }),
        item("dinner", { kind: "meal", day: "2027-02-02", location: "Bahnhofstrasse" }),
        item("flight", { kind: "flight", location: "GVA" }),
        item("nowhere", { location: "  " }),
      ],
      stops,
    );
    expect(s.map((p) => p.id)).toEqual(["dinner", "ski"]);
    expect(s[1].near).toBe("Verbier");
  });

  it("pins places to stay with an area, once when booked", () => {
    const s = pinSources(
      [item("stay", { kind: "stay", location: "Rue de Medran" })],
      stops,
      [option("booked", { place: "Rue de Medran", booked_item: "stay" }), option("other", { place: "Le Chable" }), option("blank", {})],
    );
    expect(s.map((p) => `${p.kind}:${p.id}`)).toEqual(["stay:stay", "lodging:other"]);
  });

  it("splits found and missing, asking a few at a time", async () => {
    let busy = 0;
    let most = 0;
    const find = async (where: string) => {
      busy++;
      most = Math.max(most, busy);
      await new Promise((r) => setTimeout(r, 5));
      busy--;
      return where === "lost" ? null : { lat: 46, lon: 7 };
    };
    const s = pinSources([1, 2, 3, 4, 5].map((n) => item(`p${n}`, { location: n === 3 ? "lost" : `spot ${n}` })), stops);
    const r = await locateAll(s, find, 2);
    expect(r.pins).toHaveLength(4);
    expect(r.missing.map((m) => m.id)).toEqual(["p3"]);
    expect(most).toBeLessThanOrEqual(2);
  });

  // Mike's 12/13 map sat on "Finding places…": a lookup that never answers can't hold the map.
  it("draws what it has once the deadline passes", async () => {
    const find = async (where: string) => (where === "spot 2" ? new Promise<null>(() => {}) : { lat: 46, lon: 7 });
    const s = pinSources([1, 2, 3].map((n) => item(`p${n}`, { location: `spot ${n}` })), stops);
    const r = await locateAll(s, find, 1, 50);
    expect(r.pins.map((p) => p.id)).toEqual(["p1"]);
    expect(r.missing.map((m) => m.id)).toEqual(["p2", "p3"]);
  });

  it("pads the box around a lone pin", () => {
    expect(boundsOf([])).toBeNull();
    const [[w, s], [e, n]] = boundsOf([{ lat: 46, lon: 7 }])!;
    expect(e - w).toBeGreaterThan(0.01);
    expect(n - s).toBeGreaterThan(0.01);
  });
});
