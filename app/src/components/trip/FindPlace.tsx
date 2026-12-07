import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, MapPin, Search, X } from "lucide-react";
import { findPlace, type FoundPlace } from "../../lib/api";
import { addressCenter, distanceLabel, kmBetween, stopCenter } from "../../lib/places";
import { track } from "../../lib/analytics";

/**
 * Find a place (Mike's 12/6 ask): beside a plan's What, a Search button sends what's typed (part of
 * a name is fine: "barmes") to Google once, and a short list comes back to pick from. Picking fills
 * What, Where and the plan's link; nothing is saved until the plan is. One search per tap, never
 * per keystroke, so typing costs nothing. Results lean toward the day's stop when there is one.
 */
export function FindPlace({
  tripId,
  query,
  near,
  lodging = null,
  onPick,
  children,
}: {
  tripId: string;
  query: string;
  /** The day's stop, by name ("Val d'Isère"), to lean results toward. */
  near: string | null;
  /** Where the group sleeps that night (a stay's name and Where), for each place's distance from it. */
  lodging?: { name: string; location: string | null } | null;
  onPick: (place: FoundPlace) => void;
  children: ReactNode;
}) {
  const [places, setPlaces] = useState<FoundPlace[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef("");
  const strip = useRef<HTMLUListElement>(null);
  // The point distances are measured from: the night's lodging when its address can be found, else
  // the middle of the day's stop. Free lookups (Photon, Open-Meteo), once per address per visit.
  const [from, setFrom] = useState<{ at: { lat: number; lon: number }; label: string } | null>(null);
  const lodgingKey = lodging ? `${lodging.name}|${lodging.location ?? ""}` : "";
  useEffect(() => {
    let live = true;
    (async () => {
      const stay = lodging ? (await addressCenter(lodging.location ?? "")) ?? (await addressCenter(lodging.name)) : null;
      if (stay) return live && setFrom({ at: stay, label: lodging!.name });
      const town = near ? await stopCenter(near) : null;
      if (live) setFrom(town ? { at: town, label: `${near} center` } : null);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lodgingKey, near]);
  const scrollBy = (dir: number) => {
    const el = strip.current;
    const card = el?.querySelector("li");
    if (el && card) el.scrollBy({ left: dir * (card.getBoundingClientRect().width + 8), behavior: "smooth" });
  };
  const q = query.replace(/\s+/g, " ").trim();
  const ready = q.length >= 2 && q.length <= 120;

  const search = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    asked.current = q;
    try {
      const at = near ? await stopCenter(near) : null;
      const found = await findPlace(tripId, q, at);
      setPlaces(found);
      track("place searched", { results: found.length, near_stop: Boolean(at) });
    } catch (e) {
      setPlaces(null);
      setError(e instanceof Error ? e.message : "Can't search right now.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex gap-2">
        {children}
        <button
          type="button"
          onClick={search}
          disabled={!ready || busy}
          aria-label="Search Google for this place"
          title={ready ? "Search Google for this place" : "Type part of a name, then search"}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-50"
          data-testid="find-place"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
          <span>Search</span>
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-white/10 px-3 py-2 text-xs text-white/90" data-testid="find-place-error">
          {error}
        </p>
      )}
      {places && (
        <div className="mt-2 rounded-2xl border border-white/20 bg-white/95 text-foreground shadow-lg" data-testid="find-place-results">
          <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2">
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {places.length
                ? `${places.length} for "${asked.current}"${places.length > 1 ? ", swipe for more" : ""}`
                : `Nothing found for "${asked.current}". Try other words, or type it by hand.`}
            </span>
            <span className="flex shrink-0 items-center">
              {places.length > 1 && (
                <>
                  <button type="button" onClick={() => scrollBy(-1)} aria-label="Previous place" className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-sand">
                    <ChevronLeft className="size-4" />
                  </button>
                  <button type="button" onClick={() => scrollBy(1)} aria-label="Next place" className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-sand">
                    <ChevronRight className="size-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setPlaces(null)}
                aria-label="Close the results"
                className="flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-sand"
              >
                <X className="size-4" />
              </button>
            </span>
          </div>
          {places.length > 0 && (
            // Swipe through the places (Mike's 12/7 ask): one card each, snapping into place.
            <ul ref={strip} aria-label="Places found" className="flex snap-x snap-mandatory gap-2 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
              {places.map((p) => {
                const km = from && p.lat != null && p.lon != null ? kmBetween(from.at, { lat: p.lat, lon: p.lon }) : null;
                return (
                  <li key={p.place_id} className="flex w-[78%] shrink-0 snap-start flex-col rounded-xl border border-border bg-white p-3 sm:w-[46%]" data-testid="place-card">
                    {p.type && <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">{p.type}</span>}
                    <span className="mt-0.5 line-clamp-2 font-semibold leading-snug" data-testid="place-name">{p.name}</span>
                    {p.address && <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{p.address}</span>}
                    {km != null && (
                      <span className="mt-1.5 flex items-start gap-1 text-xs font-semibold text-foreground" data-testid="place-distance">
                        <MapPin className="mt-px size-3.5 shrink-0 text-primary" />
                        <span>
                          {distanceLabel(km)} from {from!.label}
                        </span>
                      </span>
                    )}
                    <span className="mt-auto flex items-center gap-2 pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          onPick(p);
                          setPlaces(null);
                          track("place picked", { food: p.food, lodging: p.lodging, distance: km != null });
                        }}
                        className="min-h-11 flex-1 rounded-xl bg-primary px-3 text-sm font-semibold text-white hover:opacity-90"
                        aria-label={`Pick ${p.name}`}
                      >
                        Pick
                      </button>
                      {p.maps_uri && (
                        <a
                          href={p.maps_uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-h-11 items-center gap-1 rounded-xl border border-border px-3 text-sm font-semibold hover:bg-sand"
                          aria-label={`${p.name} on Google Maps`}
                        >
                          Map <ExternalLink className="size-3.5" />
                        </a>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="px-3 pb-1.5 text-[10px] text-muted-foreground">Results from Google Maps{from ? ". Distances are straight-line." : ""}</p>
        </div>
      )}
    </>
  );
}
