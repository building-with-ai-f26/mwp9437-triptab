/**
 * The forecast on each day (12/24): Open-Meteo, free and with no key, asked from the browser with
 * only the stops' coordinates. A help, never a gate: with no answer, the days show without it.
 * Forecasts much past a week are weak, so a day gets one only once it's within 10 days.
 */
import { addDays, nightsBetween, type Stop } from "./model";
import { stopPlace, type StopPlace } from "./places";

export const FORECAST_DAYS = 10;

export type Sky = "sun" | "part-sun" | "cloud" | "fog" | "rain" | "snow" | "storm";

export interface DayWeather {
  sky: Sky;
  /** Whole degrees Fahrenheit. */
  high: number;
  low: number;
  /** New snow, in inches. */
  snow: number;
  /** Chance of rain or snow, in percent. */
  chance: number;
}

/** A day's forecast with where it's for, since two towns can share a name. */
export interface TripDayWeather extends DayWeather {
  stop: string;
  /** "Chamonix, Auvergne-Rhône-Alpes, France". */
  place: string;
  timeZone: string;
}

export interface Forecast {
  timeZone: string;
  days: Record<string, DayWeather>;
}

const SKY_WORD: Record<Sky, string> = { sun: "Sunny", "part-sun": "Partly sunny", cloud: "Cloudy", fog: "Foggy", rain: "Rain", snow: "Snow", storm: "Storms" };

/** WMO weather codes, as Open-Meteo gives them. */
export function skyOf(code: number): Sky {
  if (code <= 1) return "sun";
  if (code === 2) return "part-sun";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "rain";
}

const wet = (w: DayWeather) => w.sky === "rain" || w.sky === "storm";
/** The part worth a word: "6 in new snow", "80% chance of rain"; null on a dry day. */
export function weatherNote(w: DayWeather): string | null {
  if (w.snow >= 0.5) return `${Math.round(w.snow)} in new snow`;
  if (wet(w) && w.chance >= 30) return `${w.chance}% chance of rain`;
  return null;
}

/** The whole forecast in words, for a screen reader and the hover title. */
export function weatherWords(w: TripDayWeather): string {
  const note = weatherNote(w);
  return `Forecast for ${w.place}: ${SKY_WORD[w.sky].toLowerCase()}, high ${w.high}°F, low ${w.low}°F${note ? `, ${note}` : ""}`;
}

/** A day that changes plans: real new snow, or rain that's likely. */
export function bigWeather(w: DayWeather): "snow" | "rain" | null {
  if (w.snow >= 4) return "snow";
  return wet(w) && w.chance >= 60 ? "rain" : null;
}

/** The stop a day's forecast is for: on a travel day, the one you arrive at. */
export function weatherStop(day: string, stops: Stop[]): Stop | null {
  const here = stops.filter((s) => s.start_date <= day && day <= s.end_date);
  return here.sort((a, b) => b.start_date.localeCompare(a.start_date) || b.position - a.position)[0] ?? null;
}

/** The stops with a day inside the forecast, each name once. */
export function stopsInReach(stops: Stop[], today: string): string[] {
  const last = addDays(today, FORECAST_DAYS);
  // A day either side: it can already be tomorrow, or still yesterday, where the stop is.
  return [...new Set(stops.filter((s) => s.end_date >= addDays(today, -1) && s.start_date <= last).map((s) => s.name.trim()))].filter(Boolean);
}

interface RawForecast {
  timezone?: string;
  daily?: {
    time?: string[];
    weather_code?: (number | null)[];
    temperature_2m_max?: (number | null)[];
    temperature_2m_min?: (number | null)[];
    snowfall_sum?: (number | null)[];
    precipitation_probability_max?: (number | null)[];
  };
}

/** One place's answer, leaving out any day it has no numbers for. */
export function readForecast(raw: RawForecast): Forecast {
  const d = raw.daily ?? {};
  const days: Record<string, DayWeather> = {};
  (d.time ?? []).forEach((date, i) => {
    const code = d.weather_code?.[i];
    const high = d.temperature_2m_max?.[i];
    const low = d.temperature_2m_min?.[i];
    if (code == null || high == null || low == null) return;
    days[date] = { sky: skyOf(code), high: Math.round(high), low: Math.round(low), snow: d.snowfall_sum?.[i] ?? 0, chance: d.precipitation_probability_max?.[i] ?? 0 };
  });
  return { timeZone: raw.timezone ?? "UTC", days };
}

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const KEY = "triptab.weather.v1:";
/** Asked again after an hour; with no connection, the last one stands for a day. */
const FRESH_MS = 60 * 60_000;
const STALE_MS = 24 * 60 * 60_000;

type Kept = { at: number; places: Record<string, { place: StopPlace; forecast: Forecast }> };

function readKept(key: string): Kept | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as (Kept & { key: string }) | null;
    return kept?.key === key && Date.now() - kept.at < STALE_MS ? kept : null;
  } catch {
    return null;
  }
}

/** The forecast for each stop, by its name as typed. One request for the whole trip; stops that can't be found are left out. */
export async function loadWeather(names: string[]): Promise<Kept["places"]> {
  if (names.length === 0) return {};
  const key = names.join("|").toLowerCase();
  const kept = readKept(key);
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.places;
  try {
    const found = (await Promise.all(names.map(async (name) => ({ name, place: await stopPlace(name) })))).filter(
      (f): f is { name: string; place: StopPlace } => f.place !== null,
    );
    if (found.length === 0) return kept?.places ?? {};
    const query = new URLSearchParams({
      latitude: found.map((f) => f.place.lat).join(","),
      longitude: found.map((f) => f.place.lon).join(","),
      daily: "weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_probability_max",
      temperature_unit: "fahrenheit",
      precipitation_unit: "inch",
      timezone: "auto",
      forecast_days: String(FORECAST_DAYS + 1),
    });
    const res = await fetch(`${FORECAST_URL}?${query}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return kept?.places ?? {};
    const body = (await res.json()) as RawForecast | RawForecast[];
    const list = Array.isArray(body) ? body : [body];
    const places = Object.fromEntries(found.slice(0, list.length).map((f, i) => [f.name, { place: f.place, forecast: readForecast(list[i]) }]));
    try {
      localStorage.setItem(KEY, JSON.stringify({ key, at: Date.now(), places }));
    } catch {
      // Private mode or a full store: it's asked for again next time.
    }
    return places;
  } catch {
    return kept?.places ?? {};
  }
}

/** Each trip day's forecast, for the days that have one. */
export function weatherByDay(start: string, end: string, stops: Stop[], places: Kept["places"]): Record<string, TripDayWeather> {
  const out: Record<string, TripDayWeather> = {};
  const total = nightsBetween(start, end);
  for (let i = 0; i <= total; i++) {
    const day = addDays(start, i);
    const stop = weatherStop(day, stops);
    const at = stop && places[stop.name.trim()];
    const w = at && at.forecast.days[day];
    if (w) out[day] = { ...w, stop: stop.name, place: [at.place.name, at.place.detail].filter(Boolean).join(", "), timeZone: at.forecast.timeZone };
  }
  return out;
}
