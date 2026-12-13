/**
 * The trip map (Mike's ask, 12/7: "a map view like Wanderlog"): which plans and places to stay get a
 * pin, and where each one is. Nothing about places is stored in the database: each Where is looked
 * up in the browser on Photon (free, no key), leaning toward the stop it's in, and kept in this
 * browser so a second visit asks nothing.
 */
import type { Item, ItemKind, Stop } from "./model";
import type { LodgingOption } from "./logistics";
import { kmBetween, stopCenter } from "./places";

export type PinKind = ItemKind | "lodging" | "idea";

export interface PinSource {
  /** The plan's or the option's id. */
  id: string;
  kind: PinKind;
  title: string;
  /** What gets looked up: the plan's Where, or the option's area or address. */
  where: string;
  /** The stop's name it leans toward, when there is one. */
  near: string | null;
  /** The plan's day; null for a place to stay that isn't booked. */
  day: string | null;
  item?: Item;
  option?: LodgingOption;
  /** An Explore idea (12/12): its kind's label, for the pin's color and card. */
  idea?: { category: string; label: string };
  /** Already known (Google's answer for an Explore card): no lookup needed. */
  at?: { lat: number; lon: number };
}

export interface Pin extends PinSource {
  lat: number;
  lon: number;
}

/** Flights and transfers go between places, so one pin would mislead: they stay off the map. */
const ON_MAP: ItemKind[] = ["activity", "meal", "stay"];

/** The stop a day falls in; the first stop when none covers it. */
export function stopFor(day: string | null, stops: Stop[]): Stop | null {
  if (!stops.length) return null;
  if (day) {
    const hit = stops.find((s) => s.start_date <= day && day <= s.end_date);
    if (hit) return hit;
  }
  return stops[0];
}

/** Plans with a Where (in day order) and places to stay with an area, each once. */
export function pinSources(items: Item[], stops: Stop[], options: LodgingOption[] = []): PinSource[] {
  const plans = items
    .filter((i) => ON_MAP.includes(i.kind) && i.location?.trim())
    .sort((a, b) => a.day.localeCompare(b.day) || a.created_at.localeCompare(b.created_at))
    .map<PinSource>((i) => ({
      id: i.id,
      kind: i.kind,
      title: i.title,
      where: i.location!.trim(),
      near: stopFor(i.day, stops)?.name ?? null,
      day: i.day,
      item: i,
    }));
  const pinnedPlans = new Set(plans.map((p) => p.id));
  const places = options
    // A booked place with a Where is already on the map as its stay plan.
    .filter((o) => o.place?.trim() && !(o.booked_item && pinnedPlans.has(o.booked_item)))
    .map<PinSource>((o) => ({
      id: o.id,
      kind: "lodging",
      title: o.title,
      where: o.place!.trim(),
      near: stopFor(null, stops)?.name ?? null,
      day: null,
      option: o,
    }));
  return [...plans, ...places];
}

/** A result this far from the stop is some other place with the same name. */
export const MAX_KM_FROM_STOP = 150;

const PHOTON = "https://photon.komoot.io/api/";
const KEY = "triptab.geo.v1:";

function readCache(key: string): { lat: number; lon: number } | null | undefined {
  try {
    const raw = localStorage.getItem(KEY + key);
    if (raw == null) return undefined;
    const v = JSON.parse(raw) as { lat: number; lon: number } | null;
    return v && Number.isFinite(v.lat) && Number.isFinite(v.lon) ? v : null;
  } catch {
    return undefined;
  }
}
function writeCache(key: string, v: { lat: number; lon: number } | null) {
  try {
    localStorage.setItem(KEY + key, JSON.stringify(v));
  } catch {
    // Private mode or a full store: the map still works, it just asks again next visit.
  }
}

const asked = new Map<string, Promise<{ lat: number; lon: number } | null>>();
const LOCATE_TIMEOUT_MS = 5000;
/** The longest the map says "Finding places…" before drawing what it has. */
const LOCATE_ALL_MS = 15000;

/** Where a Where is, near its stop; null when Photon can't find it close by. */
export function locate(where: string, near: string | null): Promise<{ lat: number; lon: number } | null> {
  const key = `${(near ?? "").trim().toLowerCase()}|${where.trim().toLowerCase()}`;
  const cached = readCache(key);
  if (cached !== undefined) return Promise.resolve(cached);
  if (!asked.has(key)) {
    asked.set(
      key,
      (async () => {
        const center = near ? await stopCenter(near) : null;
        const bias = center ? `&lat=${center.lat}&lon=${center.lon}` : "";
        // Photon answers a burst with 429 and no CORS header (a failed fetch): wait a beat and ask again (twice).
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt) await new Promise((r) => setTimeout(r, attempt * 2000));
          try {
            // Photon sometimes hangs for minutes (Mike's 12/13 map sat on "Finding places…"): give up
            // after a few seconds, so one slow answer can't hold every pin.
            const res = await fetch(`${PHOTON}?q=${encodeURIComponent(where.trim())}&limit=1&lang=en${bias}`, { signal: AbortSignal.timeout(LOCATE_TIMEOUT_MS) });
            if (!res.ok) continue;
            const body = (await res.json()) as { features?: { geometry?: { coordinates?: number[] } }[] };
            const c = body.features?.[0]?.geometry?.coordinates;
            let spot = c && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lon: c[0] } : null;
            if (spot && center && kmBetween(spot, center) > MAX_KM_FROM_STOP) spot = null;
            writeCache(key, spot);
            return spot;
          } catch {
            // a network error or a refusal: try again
          }
        }
        asked.delete(key); // Not cached: a busy moment shouldn't hide the pin for good.
        return null;
      })(),
    );
  }
  return asked.get(key)!;
}

/** Looks up every source, a few at a time, so a long trip doesn't flood the free service. */
export async function locateAll(sources: PinSource[], find = locate, atOnce = 3, deadlineMs = LOCATE_ALL_MS): Promise<{ pins: Pin[]; missing: PinSource[] }> {
  const found = new Map<string, { lat: number; lon: number } | null>();
  let next = 0;
  let late = false;
  const worker = async () => {
    while (next < sources.length && !late) {
      const s = sources[next++];
      found.set(s.id, s.at ?? (await find(s.where, s.near)));
    }
  };
  // The map draws what it has by the deadline; what's still out shows in the "not on the map" list.
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(atOnce, sources.length) }, worker)),
    new Promise((r) => setTimeout(r, deadlineMs)).then(() => {
      late = true;
    }),
  ]);
  const pins: Pin[] = [];
  const missing: PinSource[] = [];
  for (const s of sources) {
    const at = found.get(s.id);
    if (at) pins.push({ ...s, ...at });
    else missing.push(s);
  }
  return { pins, missing };
}

/** The box around the pins, padded for a lone pin so the map doesn't zoom to the street. */
export function boundsOf(pins: { lat: number; lon: number }[]): [[number, number], [number, number]] | null {
  if (!pins.length) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of pins) {
    w = Math.min(w, p.lon);
    e = Math.max(e, p.lon);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  const pad = 0.01;
  if (e - w < pad) {
    w -= pad;
    e += pad;
  }
  if (n - s < pad) {
    s -= pad;
    n += pad;
  }
  return [
    [w, s],
    [e, n],
  ];
}
