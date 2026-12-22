import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, Loader2, MapPin, Search, Star, X } from "lucide-react";
import { findPlace, placePhoto, type FoundPlace } from "../../lib/api";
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
        <div className="mt-2 rounded-2xl border border-white/20 bg-paper text-foreground shadow-lg" data-testid="find-place-results">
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
                  <li key={p.place_id} className="flex w-[78%] shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-border bg-paper sm:w-[46%]" data-testid="place-card">
                    {p.photo && <CardPhoto tripId={tripId} photo={p.photo} root={strip} />}
                    <span className="flex flex-1 flex-col p-3">
                    {p.type && <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">{p.type}</span>}
                    <span className="mt-0.5 line-clamp-2 font-semibold leading-snug" data-testid="place-name">{p.name}</span>
                    {(p.rating != null || p.price) && (
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs" data-testid="place-rating">
                        {p.rating != null && (
                          <span className="flex items-center gap-0.5 font-semibold" aria-label={`Rated ${p.rating} out of 5 on Google${p.rating_count != null ? ` by ${p.rating_count.toLocaleString("en-US")} people` : ""}`}>
                            <Star className="size-3.5 fill-amber-400 text-amber-400" />
                            {p.rating.toFixed(1)}
                            {p.rating_count != null && <span className="font-normal text-muted-foreground">({p.rating_count.toLocaleString("en-US")})</span>}
                          </span>
                        )}
                        {p.rating != null && p.price && <span aria-hidden="true" className="text-muted-foreground">·</span>}
                        {p.price && <span className="font-semibold text-foreground" aria-label={`Price ${p.price}`}>{p.price}</span>}
                      </span>
                    )}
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
                        className="min-h-11 flex-1 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90"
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

/**
 * A card's photo, asked for only once the card is mostly in view (each costs a Google photo call,
 * 32 a day). The photographer's credit sits on it, as Google's terms ask. No photo: a quiet blank.
 */
export function CardPhoto({ tripId, photo, root, className = "" }: { tripId: string; photo: NonNullable<FoundPlace["photo"]>; root?: React.RefObject<HTMLUListElement | null>; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [uri, setUri] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        placePhoto(tripId, photo.name).then(setUri);
      },
      { root: root?.current ?? null, threshold: 0.6 },
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, [tripId, photo.name, root]);
  const none = uri === null || failed;
  return (
    <div ref={box} className={`relative aspect-[16/9] w-full overflow-hidden bg-sand ${className}`} data-testid="place-photo">
      {uri && !failed && <img src={uri} alt="" className="absolute inset-0 size-full object-cover" onError={() => setFailed(true)} referrerPolicy="no-referrer" />}
      {none && (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          <ImageOff className="size-5" aria-label="No photo" />
        </span>
      )}
      {uri && !failed && photo.by && (
        <span className="absolute bottom-0 right-0 max-w-full truncate rounded-tl-md bg-black/55 px-1.5 py-0.5 text-[10px] text-paper">
          Photo:{" "}
          {photo.by_uri ? (
            <a href={photo.by_uri} target="_blank" rel="noopener noreferrer" className="underline">
              {photo.by}
            </a>
          ) : (
            photo.by
          )}
        </span>
      )}
    </div>
  );
}
