import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Snowflake, Sun, type LucideIcon } from "lucide-react";
import { weatherNote, weatherWords, type Sky, type TripDayWeather } from "../../lib/weather";

const SKY_ICON: Record<Sky, LucideIcon> = {
  sun: Sun,
  "part-sun": CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  rain: CloudRain,
  snow: Snowflake,
  storm: CloudLightning,
};

/** A day's forecast in one small line: the sky, the high and low, and any new snow or likely rain (12/24). */
export function WeatherChip({ w, className = "" }: { w: TripDayWeather; className?: string }) {
  const Icon = SKY_ICON[w.sky];
  const note = weatherNote(w);
  return (
    <span
      data-testid="weather"
      title={weatherWords(w)}
      className={`inline-flex w-fit max-w-full items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-2 py-0.5 text-xs font-medium normal-case tracking-normal text-foreground shadow-sm ring-1 ring-foreground/10 ${className}`}
    >
      <Icon className="size-3.5 shrink-0 text-gold-dark" aria-hidden />
      <span className="sr-only">{weatherWords(w)}</span>
      <span aria-hidden className="truncate">
        {w.high}° / {w.low}°{note && ` · ${note}`}
      </span>
    </span>
  );
}

/** Whose forecast it is, and for where: two towns can share a name, so the place is spelled out. */
export function WeatherCredit({ weather }: { weather: Record<string, TripDayWeather> }) {
  const places = [...new Set(Object.values(weather).map((w) => w.place))];
  if (places.length === 0) return null;
  return (
    <p className="pb-4 text-xs text-foreground" data-testid="weather-credit">
      Forecasts are in °F, for {places.join("; ")}. From{" "}
      <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
        Open-Meteo
      </a>
      .
    </p>
  );
}
