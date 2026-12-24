/**
 * The trip map (Mike's call, 12/7: free open map, MapLibre with OpenFreeMap tiles; no key, no
 * account, no bill). Loaded only when someone opens a map, so the rest of the app stays light.
 * Pins: plans with a Where, in the kind's color and numbered in day order; places to stay as a
 * price tag, green once booked. A tap opens a card with the plan, and Open goes to it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Item, Stop } from "../../lib/model";
import { dollars } from "../../lib/model";
import { perPersonCents, type LodgingOption } from "../../lib/logistics";
import { boundsOf, locateAll, pinSources, stopFor, type Pin, type PinSource } from "../../lib/mapPins";
import { stopCenter } from "../../lib/places";
import { shortDate } from "../../lib/schedule";
import { useWide } from "../../lib/useWide";
import { pinSvg } from "../../lib/pinIcons";

const STYLE = "https://tiles.openfreemap.org/styles/positron";

const BOOKED = "#2f5a49";
/**
 * One color and one icon a kind (Mike's ask, 12/13: a fork and knife for restaurants, a home for
 * lodging), the same for a plan and an Explore idea: a planned meal and a restaurant idea match.
 */
const KIND_COLOR: Record<string, string> = {
  eat: "hsl(25 70% 42%)",
  drink: "hsl(280 35% 45%)",
  see: "hsl(200 55% 36%)",
  do: "hsl(350 55% 48%)",
  events: "hsl(150 40% 30%)",
  house: "hsl(30 20% 32%)",
  plane: "hsl(225 35% 42%)",
  car: "hsl(225 35% 42%)",
};
const KIND_LABEL: Record<string, string> = {
  eat: "Food",
  drink: "Bars",
  see: "Sightseeing",
  do: "Activities",
  events: "Events",
  house: "Lodging",
  plane: "Flights",
  car: "Transfers",
};
/** A plan's kind, or an idea's, as its icon. */
const PLAN_ICON: Record<string, string> = { activity: "do", meal: "eat", stay: "house", transport: "car", flight: "plane" };
const iconOf = (p: Pick<Pin, "kind" | "idea">): string =>
  p.kind === "idea" ? (p.idea?.category === "stay" ? "house" : (p.idea?.category ?? "do")) : p.kind === "lodging" ? "house" : (PLAN_ICON[p.kind] ?? "do");

export interface TripMapProps {
  items: Item[];
  stops: Stop[];
  options?: LodgingOption[];
  /** For a place's price a person. */
  people?: number;
  nights?: number;
  /** Only this day's plans (places to stay always show); null for the whole trip. */
  day?: string | null;
  onOpenItem?: (item: Item) => void;
  onOpenOption?: (option: LodgingOption) => void;
  /** Explore's ideas (12/12), drawn as dotted Suggested pins, and what "See the idea" does. */
  extra?: PinSource[];
  onOpenExtra?: (id: string) => void;
  /** Tailwind height classes. */
  className?: string;
  testId?: string;
}

export default function TripMap({ items, stops, options = [], people = 1, nights = 1, day = null, onOpenItem, onOpenOption, extra, onOpenExtra, className = "h-[420px] sm:h-[560px]", testId = "trip-map" }: TripMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const fit = useRef<[[number, number], [number, number]] | null>(null);
  const moved = useRef(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [found, setFound] = useState<{ pins: Pin[]; missing: PinSource[] } | null>(null);

  const sources = useMemo(() => [...pinSources(items, stops, options), ...(extra ?? [])], [items, stops, options, extra]);
  // Look up only when the Wheres change, not on every vote.
  const lookupKey = sources.map((s) => `${s.id}:${s.near}:${s.where}:${s.at ? "at" : ""}`).join("|");

  // Callbacks live in a ref so a new function each render doesn't redraw the pins.
  const open = useRef({ onOpenItem, onOpenOption, onOpenExtra });
  open.current = { onOpenItem, onOpenOption, onOpenExtra };

  useEffect(() => {
    if (!box.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: box.current, style: STYLE, center: [0, 30], zoom: 1, attributionControl: { compact: true }, cooperativeGestures: false });
    } catch {
      // No WebGL (an old phone, a locked-down browser): say so instead of a blank box.
      setFailed(true);
      return;
    }
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("load", () => setReady(true));
    m.on("error", () => undefined);
    // Once someone pans or zooms, the map stays where they put it.
    const touched = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) moved.current = true;
    };
    m.on("dragstart", touched);
    m.on("zoomstart", touched);
    // The box can change size after the map draws (a sticky side panel, a font loading): refit the pins.
    const watch = new ResizeObserver(() => {
      m.resize();
      if (fit.current && !moved.current) m.fitBounds(fit.current, { padding: 48, maxZoom: 15, duration: 0 });
    });
    watch.observe(box.current);
    map.current = m;
    return () => {
      watch.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    let live = true;
    setFound(null);
    locateAll(sources).then((r) => live && setFound(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupKey]);

  const shown = useMemo(() => {
    if (!found) return null;
    const byId = new Map(sources.map((s) => [s.id, s]));
    // Fresh plan and option data (titles, booked) over the looked-up spots.
    const pins = found.pins.filter((p) => byId.has(p.id)).map((p) => ({ ...p, ...byId.get(p.id)! }));
    const onDay = (p: PinSource) => !day || p.kind === "lodging" || p.kind === "idea" || (p.item && p.item.day <= day && day <= (p.item.end_day ?? p.item.day));
    return { pins: pins.filter(onDay), missing: found.missing.filter((s) => byId.has(s.id) && onDay(s)) };
  }, [found, sources, day]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !shown) return;
    for (const mk of markers.current) mk.remove();
    markers.current = [];
    let n = 0;
    // Pins at the same spot (a plan at the place you stay) fan out a little so each can be tapped.
    const seen = new Map<string, number>();
    for (const p of shown.pins) {
      const spot = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
      const twin = seen.get(spot) ?? 0;
      seen.set(spot, twin + 1);
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("data-testid", "map-pin");
      el.setAttribute("data-kind", p.kind);
      const icon = iconOf(p);
      const color = KIND_COLOR[icon] ?? KIND_COLOR.do;
      const base = "min-height:0;padding:0;box-sizing:border-box;box-shadow:0 2px 6px rgba(0,0,0,.3);cursor:pointer;";
      el.setAttribute("data-icon", icon);
      let label: string;
      if (p.kind === "idea") {
        // Suggested, not planned: white, with a dotted ring and the icon in the kind's color (DESIGN.md's dotted Suggested).
        label = "";
        el.style.cssText = `${base}background:#fff;color:${color};border:2.5px dotted ${color};border-radius:999px;width:30px;height:30px;display:grid;place-items:center`;
        el.innerHTML = pinSvg(icon, 15);
      } else if (p.kind === "lodging") {
        const o = p.option!;
        const each = perPersonCents(o, nights, people);
        label = each != null ? `${dollars(Math.round(each / 100) * 100)}` : "Stay";
        el.innerHTML = `${pinSvg("house", 13)}<span>${label}</span>`;
        el.style.cssText = `${base}background:${o.booked_item ? BOOKED : "#fff"};color:${o.booked_item ? "#fff" : KIND_COLOR.house};border:1.5px solid ${o.booked_item ? BOOKED : KIND_COLOR.house};border-radius:999px;padding:2px 8px 2px 6px;display:flex;align-items:center;gap:3px;font:700 12px/1.4 system-ui,sans-serif;white-space:nowrap`;
      } else {
        // Planned: solid in the kind's color, white icon, and its place in day order on a small badge.
        n += 1;
        label = String(n);
        el.style.cssText = `${base}position:relative;background:${color};color:#fff;border:2px solid #fff;border-radius:999px;width:32px;height:32px;display:grid;place-items:center`;
        el.innerHTML = `${pinSvg(icon, 16)}<span style="position:absolute;top:-6px;right:-7px;min-width:16px;height:16px;padding:0 3px;box-sizing:border-box;border-radius:999px;background:#1c1917;color:#fff;border:1.5px solid #fff;font:700 9px/13px system-ui,sans-serif;text-align:center">${label}</span>`;
      }
      el.setAttribute("aria-label", `${p.title}${label ? `, ${p.kind === "lodging" ? label : `pin ${label}`}` : ""}${p.day ? `, ${shortDate(p.day)}` : ""}`);
      const popup = new maplibregl.Popup({ offset: 16, closeButton: true, maxWidth: "240px" }).setDOMContent(card(p, people, nights, open));
      markers.current.push(new maplibregl.Marker({ element: el, offset: [twin * 26, twin * -12] }).setLngLat([p.lon, p.lat]).setPopup(popup).addTo(m));
    }
    const bounds = boundsOf(shown.pins);
    fit.current = bounds;
    moved.current = false;
    if (bounds) {
      m.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 });
    } else {
      const stop = stopFor(day, stops);
      if (stop)
        stopCenter(stop.name).then((c) => {
          if (c && map.current === m) m.jumpTo({ center: [c.lon, c.lat], zoom: 11 });
        });
    }
  }, [ready, shown, stops, day, people, nights]);

  if (failed)
    return (
      <p className="rounded-2xl bg-white/50 p-4 text-sm" data-testid={testId}>
        This browser can't draw the map. The plans are all on Day by day.
      </p>
    );

  return (
    <div data-testid={testId}>
      <div className={`relative overflow-hidden rounded-2xl border border-white/60 ${className}`}>
        {/* MapLibre sets position: relative on this box, so it fills by size, not by inset. */}
        <div ref={box} className="h-full w-full" />
        {!shown && <p className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold shadow">Finding places…</p>}
        {shown && !shown.pins.length && (
          <p className="absolute inset-x-3 top-3 rounded-xl bg-white/90 px-3 py-2 text-xs shadow">
            {sources.length ? "None of these places could be found on the map." : "Give a plan a Where, or a place to stay an area, and it shows up here."}
          </p>
        )}
        {shown && shown.pins.length > 0 && <Legend pins={shown.pins} />}
      </div>
      {shown && shown.missing.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="map-missing">
          Not on the map (couldn't find the place): {shown.missing.map((s) => s.title).join(", ")}
        </p>
      )}
    </div>
  );
}

/** The card a pin opens: what, when, where, and a button to the plan or the place. */
function card(p: Pin, people: number, nights: number, open: { current: { onOpenItem?: (i: Item) => void; onOpenOption?: (o: LodgingOption) => void; onOpenExtra?: (id: string) => void } }): HTMLElement {
  const root = document.createElement("div");
  root.style.cssText = "font:14px/1.35 system-ui,sans-serif;color:#1c1917";
  const h = document.createElement("p");
  h.style.cssText = "font-weight:700;margin:0 16px 2px 0";
  h.textContent = p.title;
  root.appendChild(h);
  const sub = document.createElement("p");
  sub.style.cssText = "margin:0;font-size:12px;color:#57534e";
  if (p.idea) {
    sub.textContent = ["Suggested", p.idea.label, p.where !== p.title ? p.where : null].filter(Boolean).join(" · ");
    root.appendChild(sub);
    if (open.current.onOpenExtra) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "See the idea";
      b.setAttribute("data-testid", "map-see-idea");
      b.style.cssText = "margin-top:8px;border-radius:999px;background:#1c1917;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:8px 12px;cursor:pointer";
      b.onclick = () => open.current.onOpenExtra?.(p.id);
      root.appendChild(b);
    }
    return root;
  }
  if (p.option) {
    const each = perPersonCents(p.option, nights, people);
    sub.textContent = [p.option.booked_item ? "Booked" : "Place to stay", each != null ? `~${dollars(each)} a person` : null, p.where].filter(Boolean).join(" · ");
  } else {
    sub.textContent = [p.day ? shortDate(p.day) : null, p.where].filter(Boolean).join(" · ");
  }
  root.appendChild(sub);
  const go = p.item ? open.current.onOpenItem : open.current.onOpenOption;
  if (go) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = p.item ? "Open plan" : "See the place";
    b.style.cssText = "margin-top:8px;border-radius:999px;background:#1c1917;color:#fff;font:600 12px/1 system-ui,sans-serif;padding:8px 12px;cursor:pointer";
    b.onclick = () => {
      const now = p.item ? open.current.onOpenItem : open.current.onOpenOption;
      if (p.item) (now as ((i: Item) => void) | undefined)?.(p.item);
      else if (p.option) (now as ((o: LodgingOption) => void) | undefined)?.(p.option);
    };
    root.appendChild(b);
  }
  return root;
}

/**
 * The map's key (Mike's asks, 12/13): each kind's icon and color for the pins on the map now, then
 * what solid, dotted and a price tag mean. Open on desktop; a Key button on a phone so it doesn't
 * cover the map.
 */
function Legend({ pins }: { pins: Pin[] }) {
  const wide = useWide();
  const [open, setOpen] = useState<boolean | null>(null);
  const shownOpen = open ?? wide;
  const order = Object.keys(KIND_LABEL);
  const kinds = [...new Set(pins.map(iconOf))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const planned = pins.some((p) => p.item && p.kind !== "idea");
  const ideas = pins.some((p) => p.kind === "idea");
  const lodging = pins.filter((p) => p.kind === "lodging");
  const booked = lodging.some((p) => p.option?.booked_item);
  if (!shownOpen)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="absolute bottom-2 left-2 z-10 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-stone-900 shadow"
        data-testid="map-legend-open"
      >
        Key
      </button>
    );
  const svg = (k: string, size: number) => <span className="contents" dangerouslySetInnerHTML={{ __html: pinSvg(k, size) }} />;
  return (
    <div className="absolute bottom-2 left-2 z-10 max-w-[calc(100%-4rem)] rounded-xl bg-white px-3 py-2 text-2xs leading-tight text-stone-900 shadow" data-testid="map-legend">
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <p className="font-bold">Key</p>
        <button type="button" onClick={() => setOpen(false)} className="!min-h-0 text-2xs font-semibold underline underline-offset-2" aria-label="Hide the key">
          Hide
        </button>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
        {kinds.map((k) => (
          <li key={k} className="flex items-center gap-1.5" data-testid="legend-kind">
            <span className="grid size-5 place-items-center rounded-full text-white" style={{ background: KIND_COLOR[k] }}>
              {svg(k, 11)}
            </span>
            {KIND_LABEL[k]}
          </li>
        ))}
      </ul>
      <ul className="mt-1.5 space-y-1 border-t border-stone-200 pt-1.5 text-stone-700">
        {planned && (
          <li className="flex items-center gap-1.5">
            <span className="relative grid size-4 place-items-center rounded-full bg-stone-500">
              <span className="absolute -right-1.5 -top-1.5 grid size-3 place-items-center rounded-full border border-white bg-stone-900 text-[7px] font-bold text-white">1</span>
            </span>
            <span>Solid: on the itinerary, numbered by day</span>
          </li>
        )}
        {ideas && (
          <li className="flex items-center gap-1.5">
            <span className="size-4 rounded-full border-2 border-dotted border-stone-500 bg-white" />
            <span>Dotted: an idea, not on the itinerary yet</span>
          </li>
        )}
        {lodging.length > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="rounded-full border border-stone-600 bg-white px-1 text-[11px] font-bold">$</span>
            <span>Place to stay, price a person{booked ? "; green once booked" : ""}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
