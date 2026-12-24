/**
 * Place suggestions (Build 3). Two free searches, each called from the browser with only what was
 * typed in that box, no key, CORS open. A suggestion is a help, never a gate: any typed text still
 * works, and a failed lookup shows none.
 *
 * - A trip's stops (the 11/17 pod feedback: "stops should autocomplete"): Open-Meteo's geocoding
 *   (GeoNames towns and cities). Bigger places first, so "Barc" gives Barcelona, Spain.
 * - A plan's Where (Mike's 11/19 review: "addresses autocomplete"): Photon, komoot's search over
 *   OpenStreetMap, which knows addresses and places (a ski area, a restaurant), leaning toward the
 *   stop the plan's day is at.
 */
export interface Place {
  name: string;
  /** "Auvergne-Rhône-Alpes, France": what tells two places with one name apart. */
  detail: string;
}

interface Raw {
  name: string;
  admin1?: string;
  country?: string;
  population?: number;
  latitude?: number;
  longitude?: number;
}

const URL_BASE = "https://geocoding-api.open-meteo.com/v1/search";
export const PLACE_LIMIT = 6;

/** Biggest first, one row per name, region and country, at most PLACE_LIMIT. */
export function rankPlaces(results: Raw[] | undefined): Place[] {
  const seen = new Set<string>();
  return [...(results ?? [])]
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
    .map((r) => ({ name: r.name, detail: [r.admin1, r.country].filter(Boolean).join(", ") }))
    .filter((p) => {
      const key = `${p.name}|${p.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, PLACE_LIMIT);
}

export async function searchPlaces(text: string, signal?: AbortSignal): Promise<Place[]> {
  const q = text.trim();
  if (q.length < 2) return [];
  const res = await fetch(`${URL_BASE}?name=${encodeURIComponent(q)}&count=10&language=en&format=json`, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as { results?: Raw[] };
  return rankPlaces(body.results);
}

// ---------- A plan's Where: addresses and places (Photon) ----------

const PHOTON = "https://photon.komoot.io/api/";
/** How long a free lookup (Photon, Open-Meteo) may take before the app moves on without it. */
export const LOOKUP_TIMEOUT_MS = 5000;

export interface PhotonFeature {
  geometry?: { coordinates?: number[] };
  properties: {
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    district?: string;
    state?: string;
    country?: string;
  };
}

/** A place in the Where box: the line it fills in, and the line under it that tells two apart. */
export interface AddressPlace extends Place {
  /** What goes in the box when it's picked: "Loon Mountain Resort, Lincoln", "12 Rue du Lac, Annecy". */
  value: string;
}

/** Photon's answer as suggestions: a named place or a street address, with its town, one row each. */
export function toAddresses(features: PhotonFeature[] | undefined): AddressPlace[] {
  const seen = new Set<string>();
  const out: AddressPlace[] = [];
  for (const f of features ?? []) {
    const p = f.properties ?? {};
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const town = p.city ?? p.district;
    const name = p.name ?? (street || town);
    if (!name) continue;
    const detail = [p.name && street ? street : null, town !== name ? town : null, p.state, p.country].filter(Boolean).join(", ");
    const value = town && town !== name ? `${name}, ${town}` : name;
    const key = `${name}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, detail, value });
    if (out.length === PLACE_LIMIT) break;
  }
  return out;
}

export interface StopPlace extends Place {
  lat: number;
  lon: number;
}

const plain = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * Which place a stop's name means: of those with exactly that name, the biggest, which is also the
 * first one the stops box suggests. (Open-Meteo's own first answer for "Andorra" is a town in
 * Aragon, not the country.) With no exact name, its first answer.
 */
export function pickPlace(results: Raw[] | undefined, name: string): StopPlace | null {
  const found = (results ?? []).filter((r) => r.latitude != null && r.longitude != null);
  const wanted = plain(name.split(",")[0]);
  const exact = found.filter((r) => plain(r.name) === wanted).sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
  const r = exact[0] ?? found[0];
  if (!r) return null;
  const detail = [r.admin1, r.country].filter((x) => x && x !== r.name).join(", ");
  return { name: r.name, detail, lat: r.latitude!, lon: r.longitude! };
}

/** Where a stop is, from its name, once per name per visit (Open-Meteo): for its forecast, and to lean Where's search toward it. */
const centers = new Map<string, Promise<StopPlace | null>>();
export function stopPlace(name: string): Promise<StopPlace | null> {
  const key = name.trim().toLowerCase();
  if (!key) return Promise.resolve(null);
  if (!centers.has(key)) {
    centers.set(
      key,
      fetch(`${URL_BASE}?name=${encodeURIComponent(name.trim())}&count=10&language=en&format=json`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { results?: Raw[] } | null) => pickPlace(b?.results, name))
        .catch(() => {
          centers.delete(key);
          return null;
        }),
    );
  }
  return centers.get(key)!;
}
export const stopCenter = (name: string): Promise<{ lat: number; lon: number } | null> => stopPlace(name);

/** Addresses and places for a plan's Where, leaning toward `near` (the stop's name) when given. */
export async function searchAddresses(text: string, near: string | null, signal?: AbortSignal): Promise<AddressPlace[]> {
  const q = text.trim();
  if (q.length < 3) return [];
  const at = near ? await stopCenter(near) : null;
  const bias = at ? `&lat=${at.lat}&lon=${at.lon}` : "";
  const res = await fetch(`${PHOTON}?q=${encodeURIComponent(q)}&limit=10&lang=en${bias}`, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as { features?: PhotonFeature[] };
  return toAddresses(fitTyped(body.features, q));
}

const STREETLIKE = /\b(chemin|route|rue|avenue|allee|allée|impasse|boulevard|place|road|street|lane|way|drive|via|calle|carrer|strasse|straße)\b/i;
const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4));

/**
 * Typed a street address ("15 Chem. des Tissourds", Mike's 12/13 chalet): the free map has the street
 * but not the house, so its first answers were the bare street and "15 Route des Combes" down the
 * road, and picking one lost or changed the address. Answers on a street that shares no word with
 * what's typed are dropped, and the bare street keeps the typed house number.
 */
export function fitTyped(features: PhotonFeature[] | undefined, typed: string): PhotonFeature[] {
  const number = typed.trim().match(/^(\d+[a-z]?)\b/i)?.[1];
  if (!number || !features) return features ?? [];
  const mine = words(typed);
  const shares = (s: string | undefined) => Boolean(s) && [...words(s!)].some((w) => mine.has(w));
  return features
    .filter((f) => !f.properties.housenumber || shares(f.properties.street))
    .map((f) => {
      const p = f.properties;
      // A bare street (no number, no street of its own) that matches what's typed: keep the number.
      return !p.housenumber && !p.street && p.name && STREETLIKE.test(p.name) && shares(p.name) ? { ...f, properties: { ...p, name: `${number} ${p.name}` } } : f;
    });
}

/** Where a lodging's address is (Photon, free), once per address per visit; null when it can't be found. */
const spots = new Map<string, Promise<{ lat: number; lon: number } | null>>();
export function addressCenter(text: string): Promise<{ lat: number; lon: number } | null> {
  const key = text.trim().toLowerCase();
  if (key.length < 3) return Promise.resolve(null);
  if (!spots.has(key)) {
    spots.set(
      key,
      // Photon is a free public service that sometimes hangs: give up after a few seconds, so the
      // cards fall back to the stop's center instead of showing no distance at all.
      fetch(`${PHOTON}?q=${encodeURIComponent(text.trim())}&limit=1&lang=en`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((b: { features?: PhotonFeature[] } | null) => {
          const c = b?.features?.[0]?.geometry?.coordinates;
          return c && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lon: c[0] } : null;
        })
        .catch(() => {
          spots.delete(key); // Not kept: a slow moment shouldn't hide the distance for the whole visit.
          return null;
        }),
    );
  }
  return spots.get(key)!;
}

/** Straight-line distance in kilometres (haversine). */
export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "0.4 mi (650 m)" or "3.1 mi (5 km)": miles first for Mike's group, metres or kilometres for the signs there. */
export function distanceLabel(km: number): string {
  const mi = km / 1.609344;
  const miText = mi < 0.05 ? "under 0.1" : mi < 10 ? mi.toFixed(1) : String(Math.round(mi));
  const metric = km < 1 ? `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m` : km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
  return `${miText} mi (${metric})`;
}
