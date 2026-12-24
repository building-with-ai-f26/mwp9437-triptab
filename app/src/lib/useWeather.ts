import { useEffect, useMemo, useState } from "react";
import { todayIso, type Stop, type Trip } from "./model";
import { loadWeather, stopsInReach, weatherByDay, type TripDayWeather } from "./weather";

/** The trip's forecast by day, once it's within reach; empty until then, or when there's no answer. */
export function useWeather(trip: Pick<Trip, "start_date" | "end_date"> | undefined, stops: Stop[] | undefined): Record<string, TripDayWeather> {
  const [places, setPlaces] = useState<Awaited<ReturnType<typeof loadWeather>>>({});
  const names = stops ? stopsInReach(stops, todayIso()).join("\n") : "";
  useEffect(() => {
    if (!names) return;
    let here = true;
    const ask = () => {
      if (document.visibilityState === "visible") loadWeather(names.split("\n")).then((p) => here && setPlaces(p));
    };
    ask();
    // Coming back to the app asks again; an answer under an hour old is reused.
    document.addEventListener("visibilitychange", ask);
    return () => {
      here = false;
      document.removeEventListener("visibilitychange", ask);
    };
  }, [names]);
  const start = trip?.start_date;
  const end = trip?.end_date;
  return useMemo(() => (start && end && stops ? weatherByDay(start, end, stops, places) : {}), [start, end, stops, places]);
}
