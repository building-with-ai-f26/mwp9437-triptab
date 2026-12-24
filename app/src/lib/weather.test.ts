import { describe, expect, it } from "vitest";
import { pickPlace } from "./places";
import { bigWeather, readForecast, skyOf, stopsInReach, weatherByDay, weatherNote, weatherStop, weatherWords, type DayWeather } from "./weather";

const stop = (name: string, start_date: string, end_date: string, position: number) => ({ id: name, trip_id: "t", name, start_date, end_date, position });
const STOPS = [stop("Chamonix", "2027-02-04", "2027-02-12", 0), stop("Andorra", "2027-02-12", "2027-02-16", 1)];
const w = (p: Partial<DayWeather>): DayWeather => ({ sky: "cloud", high: 30, low: 20, snow: 0, chance: 0, ...p });

describe("which place a stop is", () => {
  const at = { latitude: 1, longitude: 2 };
  it("takes the biggest place with that name, not the first answer", () => {
    // Open-Meteo's real order for "Andorra" on 12/24.
    const answer = [
      { name: "Andorra", admin1: "Aragon", country: "Spain", population: 7890, ...at },
      { name: "Andorra", country: "Andorra", population: 82904, ...at },
    ];
    expect(pickPlace(answer, "Andorra")).toMatchObject({ name: "Andorra", detail: "" });
  });
  it("never swaps in a bigger place with another name", () => {
    const answer = [
      { name: "Stowe", admin1: "Vermont", country: "United States", population: 4314, ...at },
      { name: "Stow", admin1: "Ohio", country: "United States", population: 34797, ...at },
    ];
    expect(pickPlace(answer, "stowe, VT")?.detail).toBe("Vermont, United States");
    expect(pickPlace([], "Nowhere")).toBeNull();
    expect(pickPlace(undefined, "Nowhere")).toBeNull();
  });
});

describe("the forecast", () => {
  it("asks only for stops within 10 days", () => {
    expect(stopsInReach(STOPS, "2027-01-20")).toEqual([]);
    expect(stopsInReach(STOPS, "2027-01-25")).toEqual(["Chamonix"]);
    expect(stopsInReach(STOPS, "2027-02-06")).toEqual(["Chamonix", "Andorra"]);
    expect(stopsInReach(STOPS, "2027-02-18")).toEqual([]);
  });
  it("is for where you arrive on a travel day", () => {
    expect(weatherStop("2027-02-11", STOPS)?.name).toBe("Chamonix");
    expect(weatherStop("2027-02-12", STOPS)?.name).toBe("Andorra");
    expect(weatherStop("2027-03-01", STOPS)).toBeNull();
  });
  it("leaves out days with no numbers", () => {
    const f = readForecast({
      timezone: "Europe/Paris",
      daily: { time: ["2027-02-04", "2027-02-05"], weather_code: [73, null], temperature_2m_max: [24.4, null], temperature_2m_min: [11.6, null], snowfall_sum: [6.1, null], precipitation_probability_max: [90, null] },
    });
    expect(f.days).toEqual({ "2027-02-04": { sky: "snow", high: 24, low: 12, snow: 6.1, chance: 90 } });
    const byDay = weatherByDay("2027-02-04", "2027-02-16", STOPS, { Chamonix: { place: { name: "Chamonix", detail: "France", lat: 1, lon: 2 }, forecast: f } });
    expect(Object.keys(byDay)).toEqual(["2027-02-04"]);
    expect(weatherWords(byDay["2027-02-04"])).toBe("Forecast for Chamonix, France: snow, high 24°F, low 12°F, 6 in new snow");
    expect(readForecast({}).days).toEqual({});
  });
  it("notes snow and likely rain, and calls out only the big days", () => {
    expect([skyOf(0), skyOf(3), skyOf(61), skyOf(75), skyOf(80), skyOf(86), skyOf(95)]).toEqual(["sun", "cloud", "rain", "snow", "rain", "snow", "storm"]);
    expect(weatherNote(w({ snow: 0.2 }))).toBeNull();
    expect(weatherNote(w({ sky: "rain", chance: 80 }))).toBe("80% chance of rain");
    expect(weatherNote(w({ sky: "cloud", chance: 80 }))).toBeNull();
    expect([bigWeather(w({ snow: 6 })), bigWeather(w({ snow: 1 })), bigWeather(w({ sky: "rain", chance: 80 })), bigWeather(w({ sky: "rain", chance: 40 }))]).toEqual(["snow", null, "rain", null]);
  });
});
