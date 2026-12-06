import { useRef, useState, type ReactNode } from "react";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { findPlace, type FoundPlace } from "../../lib/api";
import { stopCenter } from "../../lib/places";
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
  onPick,
  children,
}: {
  tripId: string;
  query: string;
  /** The day's stop, by name ("Val d'Isère"), to lean results toward. */
  near: string | null;
  onPick: (place: FoundPlace) => void;
  children: ReactNode;
}) {
  const [places, setPlaces] = useState<FoundPlace[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef("");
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
        <div className="mt-2 overflow-hidden rounded-2xl border border-white/20 bg-white/95 text-foreground shadow-lg" data-testid="find-place-results">
          <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2">
            <span className="text-xs text-muted-foreground">
              {places.length ? `Pick one for "${asked.current}"` : `Nothing found for "${asked.current}". Try other words, or type it by hand.`}
            </span>
            <button
              type="button"
              onClick={() => setPlaces(null)}
              aria-label="Close the results"
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-sand"
            >
              <X className="size-4" />
            </button>
          </div>
          {places.length > 0 && (
            <ul aria-label="Places found" className="pb-1">
              {places.map((p) => (
                <li key={p.place_id}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(p);
                      setPlaces(null);
                      track("place picked", { food: p.food, lodging: p.lodging });
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm hover:bg-sand"
                  >
                    <MapPin className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{p.name}</span>
                      {(p.type || p.address) && (
                        <span className="block truncate text-xs text-muted-foreground">{[p.type, p.address].filter(Boolean).join(" · ")}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="px-3 pb-1.5 text-[10px] text-muted-foreground">Results from Google Maps</p>
        </div>
      )}
    </>
  );
}
