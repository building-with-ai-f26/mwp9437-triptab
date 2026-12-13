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
import { CATEGORY_CHIP, type Category } from "../../lib/explore";
import { useWide } from "../../lib/useWide";

const STYLE = "https://tiles.openfreemap.org/styles/positron";

/** The card stripes' colors (index.css), so a pin matches its plan. */
const COLOR: Record<string, string> = {
  activity: "hsl(350 50% 52%)",
  meal: "hsl(30 25% 40%)",
  stay: "hsl(30 15% 38%)",
  transport: "hsl(225 30% 45%)",
  flight: "hsl(225 30% 45%)",
};
const BOOKED = "#2f5a49";
/** Explore's six kinds on the map. */
const IDEA_COLOR: Record<string, string> = {
  stay: "hsl(30 15% 38%)",
  eat: "hsl(30 45% 42%)",
  drink: "hsl(280 30% 45%)",
  see: "hsl(200 45% 38%)",
  do: "hsl(350 50% 52%)",
  events: "hsl(150 35% 32%)",
};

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
      let label: string;
      if (p.kind === "idea") {
        // Suggested, not planned: a white pin with a dotted ring in the kind's color (DESIGN.md's dotted Suggested).
        label = "";
        el.style.cssText = `background:#fff;border:2.5px dotted ${IDEA_COLOR[p.idea?.category ?? ""] ?? "#1c1917"};border-radius:999px;width:22px;height:22px;padding:0;box-sizing:border-box;min-height:0;box-shadow:0 2px 6px rgba(0,0,0,.3);cursor:pointer;display:grid;place-items:center`;
        const dot = document.createElement("span");
        dot.style.cssText = `width:9px;height:9px;border-radius:999px;background:${IDEA_COLOR[p.idea?.category ?? ""] ?? "#1c1917"}`;
        el.appendChild(dot);
      } else if (p.kind === "lodging") {
        const o = p.option!;
        const each = perPersonCents(o, nights, people);
        label = each != null ? `${dollars(Math.round(each / 100) * 100)}` : "Stay";
        el.textContent = label;
        el.style.cssText = `background:${o.booked_item ? BOOKED : "#fff"};color:${o.booked_item ? "#fff" : "#1c1917"};border:1.5px solid ${o.booked_item ? BOOKED : "#1c1917"};border-radius:999px;padding:2px 8px;font:700 12px/1.4 system-ui,sans-serif;min-height:0;box-shadow:0 2px 6px rgba(0,0,0,.25);cursor:pointer;white-space:nowrap`;
      } else {
        n += 1;
        label = String(n);
        el.textContent = label;
        el.style.cssText = `background:${COLOR[p.kind] ?? COLOR.activity};color:#fff;border:2px solid #fff;border-radius:999px;width:26px;height:26px;min-height:0;padding:0;box-sizing:border-box;display:grid;place-items:center;font:700 12px/1 system-ui,sans-serif;box-shadow:0 2px 6px rgba(0,0,0,.3);cursor:pointer`;
      }
      el.setAttribute("aria-label", `${p.title}${p.day ? `, ${shortDate(p.day)}` : ""}`);
      const popup = new maplibregl.Popup({ offset: 16, closeButton: true, maxWidth: "240px" }).setDOMContent(card(p, people, nights, open));
      markers.current.push(new maplibregl.Marker({ element: el, offset: [twin * 22, twin * -10] }).setLngLat([p.lon, p.lat]).setPopup(popup).addTo(m));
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

const PLAN_LABEL: Record<string, string> = { activity: "Activity", meal: "Meal", stay: "Stay", transport: "Transfer", flight: "Flight" };

/**
 * The map's key (Mike's ask, 12/13): what each pin means, for the pins on the map now. Solid,
 * numbered pins are plans, in day order, in their kind's color; dotted pins are Suggested ideas,
 * in their kind's color; a price tag is a place to stay, green once booked. Open on desktop, a
 * Key button on a phone so it doesn't cover the map.
 */
function Legend({ pins }: { pins: Pin[] }) {
  const wide = useWide();
  const [open, setOpen] = useState<boolean | null>(null);
  const shownOpen = open ?? wide;
  const planKinds = [...new Set(pins.filter((p) => p.item && p.kind !== "idea" && p.kind !== "lodging").map((p) => (p.kind === "flight" ? "transport" : p.kind)))];
  const ideaKinds = [...new Set(pins.filter((p) => p.kind === "idea").map((p) => p.idea?.category ?? ""))].filter((c) => c in IDEA_COLOR) as Category[];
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
  const row = "flex items-center gap-1.5";
  return (
    <div className="absolute bottom-2 left-2 z-10 max-w-[calc(100%-4rem)] rounded-xl bg-white px-3 py-2 text-[11px] leading-tight text-stone-900 shadow" data-testid="map-legend">
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="font-bold">Key</p>
        <button type="button" onClick={() => setOpen(false)} className="!min-h-0 text-[11px] font-semibold underline underline-offset-2" aria-label="Hide the key">
          Hide
        </button>
      </div>
      <ul className="space-y-1">
        {planKinds.length > 0 && (
          <li className={row}>
            <span className="flex -space-x-1">
              {planKinds.map((k, i) => (
                <span key={k} className="grid size-4 place-items-center rounded-full border border-white text-[9px] font-bold text-white" style={{ background: COLOR[k] ?? COLOR.activity }}>
                  {i + 1}
                </span>
              ))}
            </span>
            <span>Plans, numbered by day: {planKinds.map((k) => PLAN_LABEL[k] ?? k).join(", ")}</span>
          </li>
        )}
        {ideaKinds.length > 0 && (
          <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">Suggested (dotted):</span>
            {ideaKinds.map((c) => (
              <span key={c} className={row}>
                <span className="grid size-3.5 place-items-center rounded-full bg-white" style={{ border: `2px dotted ${IDEA_COLOR[c]}` }}>
                  <span className="size-1.5 rounded-full" style={{ background: IDEA_COLOR[c] }} />
                </span>
                {CATEGORY_CHIP[c]}
              </span>
            ))}
          </li>
        )}
        {lodging.length > 0 && (
          <li className={row}>
            <span className="rounded-full border border-stone-900 bg-white px-1 text-[9px] font-bold">$</span>
            <span>Place to stay, price a person</span>
            {booked && (
              <>
                <span className="ml-1 rounded-full px-1 text-[9px] font-bold text-white" style={{ background: BOOKED }}>
                  $
                </span>
                <span>Booked</span>
              </>
            )}
          </li>
        )}
      </ul>
    </div>
  );
}
