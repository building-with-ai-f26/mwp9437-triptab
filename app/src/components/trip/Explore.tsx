import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BedDouble, Binoculars, CalendarCheck, Check, ChevronRight, ExternalLink, House, Landmark, List, Map as MapIcon, MapPin, Mountain, Plus, RefreshCw, Sparkles, Star, Ticket, UtensilsCrossed, Vote, Wine, X,
} from "lucide-react";
import { Button, Dialog, ErrorNote } from "../ui";
import { dateRange, longDay, PART_LABEL, type DayPart, type Item, type Stop, type Trip } from "../../lib/model";
import { buildTimeline, type TimelineDay } from "../../lib/timeline";
import { PickSlot } from "./PickSlot";
import { mapsLink } from "../../lib/maps";
import {
  CATEGORIES, CATEGORY_CHIP, CATEGORY_LABEL, CATEGORY_MORE, groupIdeas, itemKindFor, kindCounts, onTrip, stopDays,
  ideaPlace, knownIdeaPlace, type Category, type ExploreResult, type IdeaPlace, type TripIdea,
} from "../../lib/explore";
import { CardPhoto } from "./FindPlace";
import { addressCenter, distanceLabel, kmBetween } from "../../lib/places";
import { useWide } from "../../lib/useWide";
import type { PinSource } from "../../lib/mapPins";
import { track } from "../../lib/analytics";

const TripMap = lazy(() => import("./TripMap"));
import { normName } from "../../../../supabase/functions/explore-ideas/rules.ts";

const ICON: Record<Category, typeof BedDouble> = { stay: BedDouble, eat: UtensilsCrossed, drink: Wine, see: Landmark, do: Mountain, events: Ticket };

/** "Feb 5 to 12": the stop's dates without the year, to fit a chip. */
const shortRange = (a: string, b: string) => dateRange(a, b).replace(/, \d{4}$/, "");

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "the web";
  }
};

/**
 * Explore (Mike's ask, 12/12): ideas for each stop, ready before anyone searches, in six kinds that
 * don't overlap (places to stay, restaurants, bars and nightlife, sightseeing, activities, events and
 * shows). Picked for the group's preferences, the place, the dates and what's on the itinerary. Filter
 * by kind or see them all grouped. Add opens the week so you pick the day and part (Mike's ask, 12/13: no
 * day picked for you; an event comes picked on its date); it goes on the itinerary as Suggested; a place to stay goes to the lodging vote. The first time
 * an Owner opens a stop with no ideas, they're found then; anyone else sees what's been found.
 */
export function ExplorePane({
  trip,
  stops,
  items,
  ideas,
  canEdit,
  canVoteLodging,
  lodgingTitles,
  tastesShared,
  onFind,
  onAdd,
  onAddStay,
  onRemove,
  onOpenPlan,
}: {
  trip: Trip;
  stops: Stop[];
  items: Item[];
  /** Null while loading, or on a database without Explore. */
  ideas: TripIdea[] | null;
  /** An Owner: finds ideas, adds them to the itinerary, takes them off. */
  canEdit: boolean;
  /** Anyone on the trip can put a place to stay up for the vote (Logistics). */
  canVoteLodging: boolean;
  lodgingTitles: string[];
  /** How many on the trip shared their preferences (3 or more and the AI uses them). */
  tastesShared: number;
  onFind: (stop: string, category?: Category, ask?: string) => Promise<ExploreResult>;
  onAdd: (idea: TripIdea, day: string, part: DayPart) => Promise<void>;
  onAddStay: (idea: TripIdea) => Promise<void>;
  onRemove: (idea: TripIdea) => Promise<void>;
  onOpenPlan: (item: Item) => void;
}) {
  const [stop, setStop] = useState(stops[0]?.name ?? "");
  const [only, setOnly] = useState<Category | "all">("all");
  const [finding, setFinding] = useState<{ stop: string; category: Category | null; ask?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // List or map (Mike's 12/12 ask). The map is the trip map, with the ideas as dotted Suggested pins.
  const [view, setView] = useState<"list" | "map">("list");
  // Desktop (Mike's 12/12 call, like Booking.com): the list with the map beside it; a phone toggles.
  const wide = useWide();
  // Ask TripTab AI (Mike's 12/12 ask): the group's own words, six ideas that answer them.
  const [ask, setAsk] = useState("");
  const [asked, setAsked] = useState<{ stop: string; q: string; ids: string[] } | null>(null);
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const tried = useRef(new Set<string>());
  useEffect(() => {
    if (!stops.some((s) => s.name === stop)) setStop(stops[0]?.name ?? "");
  }, [stops, stop]);

  const find = async (where: string, category?: Category, q?: string) => {
    setError(null);
    setNote(null);
    setFinding({ stop: where, category: category ?? null, ask: Boolean(q) });
    try {
      const r = await onFind(where, category, q);
      if (r.note) setNote(r.note);
      if (q) {
        setAsked({ stop: where, q, ids: r.ideas.map((i) => i.id) });
        setAsk("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFinding(null);
    }
  };

  // The first time an Owner opens a stop with no ideas, find them (once per stop per visit).
  const mine = useMemo(() => (ideas ?? []).filter((i) => i.stop === stop), [ideas, stop]);
  useEffect(() => {
    if (!canEdit || ideas === null || !stop || mine.length > 0 || finding || tried.current.has(stop)) return;
    tried.current.add(stop);
    void find(stop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, ideas, stop, mine.length, finding]);

  const s = stops.find((x) => x.name === stop);
  const days = stopDays(stop, stops, trip);
  const timeline = useMemo(() => buildTimeline(trip, stops, items), [trip, stops, items]);
  const counts = kindCounts(ideas ?? [], stop);
  const groups = groupIdeas(ideas ?? [], stop, only);
  const hasStay = items.some((i) => i.kind === "stay" && s && i.day >= s.start_date && i.day <= s.end_date);
  const lodging = new Set(lodgingTitles.map(normName));
  const busyHere = finding?.stop === stop;
  const split = wide && mine.length > 0;
  const card = (idea: TripIdea) => (
    <IdeaCard
      key={idea.id}
      tripId={trip.id}
      idea={idea}
      days={days}
      timeline={timeline}
      canEdit={canEdit}
      canVoteLodging={canVoteLodging}
      already={onTrip(idea, items) as Item | null}
      inVote={lodging.has(normName(idea.title))}
      home={home}
      stop={stop}
      onAdd={onAdd}
      onAddStay={onAddStay}
      onRemove={onRemove}
      onOpenPlan={onOpenPlan}
    />
  );
  const showList = wide || view === "list";
  const showMap = wide || view === "map";

  // The map's pins: this stop's ideas in the chosen kind, where Google placed them (a card already
  // seen) or else their address looked up for free. Its plans to sleep show as where you're staying.
  const shown = useMemo(() => groups.flatMap((g) => g.ideas), [groups]);
  const [pins, setPins] = useState<PinSource[] | null>(null);
  const pinKey = showMap ? shown.map((i) => i.id).join(",") : "";
  useEffect(() => {
    if (!showMap) return;
    let live = true;
    Promise.all(
      shown.map(async (i): Promise<PinSource> => {
        const known = await (knownIdeaPlace(i.id) ?? Promise.resolve(null));
        const at = known && known !== "cap" && known.lat != null && known.lon != null ? { lat: known.lat, lon: known.lon } : undefined;
        return { id: i.id, kind: "idea", title: i.title, where: i.location?.trim() || i.title, near: stop, day: null, idea: { category: i.category, label: CATEGORY_CHIP[i.category] }, at };
      }),
    ).then((p) => live && setPins(p));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinKey, stop]);
  const stays = useMemo(() => items.filter((i) => i.kind === "stay" && s && i.day >= s.start_date && i.day <= s.end_date), [items, s]);
  // Where the group sleeps in this stop (Mike's 12/13 ask: a public sauna near our Airbnb): each
  // card says how far it is from there. Free lookup (Photon) of the stay's Where, else its name.
  const home = useHome(stays[0] ?? null, stop);
  useEffect(() => {
    if (!showList || !jumpTo) return;
    document.getElementById(`idea-${jumpTo}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setJumpTo(null);
  }, [showList, jumpTo]);

  return (
    <section aria-labelledby="explore-title" className="space-y-4" data-testid="explore">
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h2 id="explore-title" className="flex min-w-0 items-center gap-2 font-display text-2xl font-bold">
            <Binoculars className="size-5 shrink-0 text-primary" /> <span className="truncate">Explore {stop}</span>
          </h2>
          <div role="group" aria-label="Show as" className="flex shrink-0 lg:hidden rounded-full bg-white/70 p-0.5 text-sm font-semibold shadow-sm" data-testid="explore-view">
            {(["list", "map"] as const).map((v) => {
              const Icon = v === "list" ? List : MapIcon;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 transition-colors ${view === v ? "bg-foreground text-white" : "hover:bg-white"}`}
                >
                  <Icon className="size-4" /> {v === "list" ? "List" : "Map"}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-sm">
          Picked for your dates{s ? ` (${shortRange(s.start_date, s.end_date)})` : ""}, what's on your itinerary{tastesShared >= 3 ? " and the group's tastes" : ""}. Add one and it goes on as Suggested for everyone to weigh in.
        </p>
        {tastesShared < 3 && <p className="text-xs text-muted-foreground">Ideas lean toward the group's tastes once 3 people share them in their profile.</p>}
      </header>

      {stops.length > 1 && (
        <div role="tablist" aria-label="Stops" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {stops.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={x.name === stop}
              onClick={() => {
                setStop(x.name);
                setNote(null);
              }}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors ${x.name === stop ? "bg-primary text-primary-foreground shadow-md" : "bg-white/70 hover:bg-white"}`}
            >
              {x.name} <span className="font-normal opacity-80">· {shortRange(x.start_date, x.end_date)}</span>
            </button>
          ))}
        </div>
      )}

      <div role="group" aria-label="Kinds of ideas" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" data-testid="explore-kinds">
        {(["all", ...CATEGORIES] as const).map((c) => {
          const Icon = c === "all" ? null : ICON[c];
          const n = c === "all" ? mine.length : counts[c];
          return (
            <button
              key={c}
              type="button"
              aria-pressed={only === c}
              onClick={() => setOnly(c)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${
                only === c ? "border-foreground bg-foreground text-white" : "border-foreground/15 bg-white/70 hover:bg-white"
              }`}
            >
              {Icon && <Icon className="size-3.5" />}
              {c === "all" ? "All" : CATEGORY_CHIP[c]}
              {n > 0 && <span className={`text-xs ${only === c ? "text-white/80" : "text-muted-foreground"}`}>{n}</span>}
            </button>
          );
        })}
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      {note && <p className="rounded-xl bg-white/60 px-3 py-2 text-sm">{note}</p>}

      {canEdit && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (ask.trim().length >= 3 && !finding) void find(stop, undefined, ask.trim());
          }}
          data-testid="explore-ask"
        >
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Ask TripTab AI for ideas in {stop}</span>
            <Sparkles className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-primary" />
            <input
              className="field !pl-9"
              value={ask}
              maxLength={200}
              onChange={(e) => setAsk(e.target.value)}
              placeholder={`Ask TripTab AI: a rooftop bar, a rainy-day plan…`}
            />
          </label>
          <Button type="submit" disabled={ask.trim().length < 3 || Boolean(finding)}>
            {busyHere && finding?.ask ? <RefreshCw className="animate-spin" /> : <Sparkles />} {busyHere && finding?.ask ? "Asking…" : "Ask"}
          </Button>
        </form>
      )}

      {busyHere && finding?.category === null && !finding.ask && (
        <div className="glass-card-solid space-y-3 rounded-2xl p-4" role="status" data-testid="explore-finding">
          <p className="flex items-center gap-2 font-semibold">
            <RefreshCw className="size-4 animate-spin text-primary" /> Finding ideas for {stop}…
          </p>
          <p className="text-sm text-muted-foreground">Looking up restaurants, bars, sights, things to do and events on your dates. This takes about a minute.</p>
          <div className="grid gap-3 sm:grid-cols-2" aria-hidden>
            {[0, 1, 2, 3].map((k) => (
              <div key={k} className="h-28 animate-pulse rounded-xl bg-white/60" />
            ))}
          </div>
        </div>
      )}

      {ideas !== null && mine.length === 0 && !busyHere && (
        <div className="glass-card-solid rounded-2xl p-4 text-sm">
          {canEdit ? (
            <>
              <p>No ideas for {stop} yet.</p>
              <Button size="sm" className="mt-2" onClick={() => void find(stop)}>
                <Binoculars /> Find ideas
              </Button>
            </>
          ) : (
            <p>No ideas for {stop} yet. They show up here once one of the trip's owners opens Explore.</p>
          )}
        </div>
      )}


      <div className={split ? "grid grid-cols-[minmax(0,1fr)_minmax(380px,42%)] items-start gap-6" : ""}>
        <div className="min-w-0 space-y-4">
          {asked && asked.stop === stop && (
            <section aria-labelledby="explore-asked" className="space-y-2 rounded-2xl bg-white/40 p-3" data-testid="explore-asked">
              <div className="flex items-start justify-between gap-2">
                <h3 id="explore-asked" className="flex items-center gap-2 font-display text-lg font-bold">
                  <Sparkles className="size-4 shrink-0 text-primary" /> For “{asked.q}”
                </h3>
                <button type="button" onClick={() => setAsked(null)} aria-label="Close these ideas" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/70">
                  <X className="size-4" />
                </button>
              </div>
              {(() => {
                const list = mine.filter((i) => asked.ids.includes(i.id));
                return list.length ? (
                  <ul className="grid gap-3 sm:grid-cols-2">{list.map(card)}</ul>
                ) : (
                  <p className="text-sm">Nothing new turned up for that. Try other words.</p>
                );
              })()}
              <p className="text-xs text-muted-foreground">These are also under their kinds below.</p>
            </section>
          )}
          {showList && groups.map(({ category, ideas: list, total }) => {
            const Icon = ICON[category];
            const moreBusy = busyHere && finding?.category === category;
            return (
              <section key={category} aria-labelledby={`explore-${category}`} data-testid={`explore-group-${category}`} className="space-y-2">
                <h3 id={`explore-${category}`} className="flex items-center gap-2 font-display text-lg font-bold">
                  <Icon className="size-4 text-primary" /> {CATEGORY_LABEL[category]}
                </h3>
                {category === "stay" && hasStay && list.length === 0 && (
                  <p className="text-sm">You already have a place to stay in {stop}, so Explore skipped these.</p>
                )}
                {category !== "stay" && list.length === 0 && !moreBusy && <p className="text-sm">None yet.</p>}
                {list.length > 0 && (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {list.map(card)}
                  </ul>
                )}
                {total > list.length ? (
                  // The overview keeps 4 of each kind; the rest, and "More", are on the kind's own view.
                  <Button
                    size="sm"
                    variant="glass"
                    className="!bg-white/60 font-semibold"
                    onClick={() => {
                      setOnly(category);
                      document.getElementById("explore-title")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    data-testid={`explore-all-${category}`}
                  >
                    See all {total} <ChevronRight />
                  </Button>
                ) : canEdit && (
                  <Button size="sm" variant="glass" className="!bg-white/60 font-semibold" disabled={Boolean(finding)} onClick={() => void find(stop, category)} data-testid={`explore-more-${category}`}>
                    {moreBusy ? <RefreshCw className="animate-spin" /> : <Plus />} {moreBusy ? "Finding…" : category === "stay" && list.length === 0 ? "Find places to stay" : CATEGORY_MORE[category]}
                  </Button>
                )}
              </section>
            );
          })}
        </div>
        {showMap && mine.length > 0 && (
          <div data-testid="explore-map" className={split ? "sticky top-28" : ""}>
            {pins ? (
              <Suspense fallback={<div className="h-[420px] animate-pulse rounded-2xl bg-white/50" />}>
                <TripMap
                  items={stays}
                  stops={stops}
                  extra={pins}
                  onOpenItem={onOpenPlan}
                  onOpenExtra={(id) => {
                    setJumpTo(id);
                    setView("list");
                  }}
                  className={split ? "h-[calc(100dvh-9.5rem)] min-h-[420px]" : "h-[460px] sm:h-[580px]"}
                  testId="explore-trip-map"
                />
              </Suspense>
            ) : (
              <div className="h-[420px] animate-pulse rounded-2xl bg-white/50" />
            )}
            <p className="mt-2 text-xs text-muted-foreground">Dotted pins are ideas; tap one to see it{split ? " in the list" : ""}. {stays.length ? "The numbered pin is where you're staying." : ""}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function IdeaCard({
  tripId,
  idea,
  days,
  timeline,
  canEdit,
  canVoteLodging,
  already,
  inVote,
  home,
  stop,
  onAdd,
  onAddStay,
  onRemove,
  onOpenPlan,
}: {
  tripId: string;
  idea: TripIdea;
  days: string[];
  /** The whole trip, as the itinerary lays it out: the Add pop-up's week (Mike's ask, 12/13). */
  timeline: TimelineDay[];
  canEdit: boolean;
  canVoteLodging: boolean;
  already: Item | null;
  inVote: boolean;
  /** Where the group sleeps in this stop, for "0.4 mi from the chalet"; null when it can't be placed. */
  home: HomePoint | null;
  stop: string;
  onAdd: (idea: TripIdea, day: string, part: DayPart) => Promise<void>;
  onAddStay: (idea: TripIdea) => Promise<void>;
  onRemove: (idea: TripIdea) => Promise<void>;
  onOpenPlan: (item: Item) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Google's photo, stars and page for this idea, asked for once the card is in view.
  const card = useRef<HTMLLIElement>(null);
  const [place, setPlace] = useState<IdeaPlace | undefined>(undefined);
  useEffect(() => {
    const el = card.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let live = true;
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        ideaPlace(tripId, idea.id).then((p) => live && setPlace(p));
      },
      { threshold: 0.3 },
    );
    seen.observe(el);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [tripId, idea.id]);
  const g = place && place !== "cap" ? place : null;
  const km = useKmFromHome(home, g, idea, stop);
  const price = g?.price ?? idea.price_level;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const when = idea.best_day ? `${longDay(idea.best_day)}${idea.best_time ? `, ${idea.best_time}` : ""}` : `Best ${PART_LABEL[idea.best_part].toLowerCase()}${idea.best_time ? `, ${idea.best_time}` : ""}`;

  // On the card and in its details.
  const rating = g?.rating != null && (
    <a
      href={g.maps_uri ?? mapsLink(idea.title, idea.location)}
      target="_blank"
      rel="noreferrer"
      className="mt-0.5 inline-flex w-fit items-center gap-1 text-xs"
      data-testid="idea-rating"
      aria-label={`Rated ${g.rating} out of 5 on Google${g.rating_count != null ? ` by ${g.rating_count.toLocaleString("en-US")} people` : ""}. Read the reviews`}
    >
      <Star className="size-3.5 fill-amber-400 text-amber-400" />
      <span className="font-semibold">{g.rating.toFixed(1)}</span>
      {g.rating_count != null && <span className="text-muted-foreground">({g.rating_count.toLocaleString("en-US")})</span>}
      <span className="text-muted-foreground">on Google</span>
    </a>
  );
  const actions = already ? (
    <button
      type="button"
      onClick={() => {
        setOpen(false);
        onOpenPlan(already);
      }}
      className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900 hover:bg-green-200"
    >
      <CalendarCheck className="size-3.5" /> On the itinerary · {longDay(already.day)}
    </button>
  ) : idea.category === "stay" ? (
    inVote ? (
      <p className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-900">
        <Check className="size-3.5" /> In the lodging vote
      </p>
    ) : canVoteLodging ? (
      <Button size="sm" disabled={busy} onClick={() => void run(() => onAddStay(idea))}>
        <Vote /> Add to the lodging vote
      </Button>
    ) : null
  ) : canEdit ? (
    <Button
      size="sm"
      disabled={busy}
      onClick={() => {
        setOpen(false);
        setPicking(true);
      }}
      data-testid="idea-add"
    >
      <Plus /> Add to itinerary
    </Button>
  ) : null;
  const openDetails = () => {
    setOpen(true);
    track("explore idea opened", { category: idea.category });
  };

  return (
    <li
      ref={card}
      id={`idea-${idea.id}`}
      // A tap anywhere on the card opens its details (12/24: tapping the description did nothing). Its
      // links and buttons do their own thing, and so do the pop-ups inside it. The name is the button
      // for a keyboard or a screen reader.
      onClick={(e) => {
        if (!(e.target as Element).closest("a, button, dialog")) openDetails();
      }}
      className="glass-card-solid relative flex cursor-pointer scroll-mt-24 flex-col overflow-hidden rounded-2xl p-3.5"
      data-testid="idea-card"
    >
      {place === undefined && <div className="-mx-3.5 -mt-3.5 mb-2.5 aspect-[16/9] animate-pulse bg-sand/70" aria-hidden />}
      {g?.photo && <CardPhoto tripId={tripId} photo={g.photo} className="-mx-3.5 -mt-3.5 mb-2.5 !w-[calc(100%+1.75rem)]" />}
      {canEdit && !already && (
        <button
          type="button"
          aria-label={`Not for us: take ${idea.title} off`}
          title="Not for us"
          disabled={busy}
          onClick={() => void run(() => onRemove(idea))}
          className="absolute right-1.5 top-1.5 z-10 grid size-9 place-items-center rounded-full bg-white/80 text-muted-foreground shadow-sm hover:bg-white hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      )}
      <p className="flex flex-wrap items-baseline gap-x-2 pr-8">
        <button type="button" aria-haspopup="dialog" onClick={openDetails} className="!min-h-0 text-left font-display text-base font-bold leading-snug hover:underline">
          {idea.title}
        </button>
        {price && (
          <span className="text-sm font-semibold text-gold-dark" aria-label={`Price ${price}`}>
            {price}
          </span>
        )}
      </p>
      {rating}
      {idea.description && <p className="mt-0.5 text-sm">{idea.description}</p>}
      {idea.why && <p className="mt-1 text-xs text-muted-foreground">{idea.why}</p>}
      {idea.category !== "stay" && (
      <p className="mt-1 text-xs font-semibold">
        {when}
        {idea.needs_reservation ? " · book ahead" : ""}
      </p>
      )}
      {km != null && home && idea.category !== "stay" && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold" data-testid="idea-distance">
          <House className="size-3 shrink-0" /> {distanceLabel(km)} from {home.label}
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <a href={g?.maps_uri ?? mapsLink(idea.title, idea.location)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline underline-offset-2" data-testid="idea-reviews">
          <MapPin className="size-3" /> {g?.maps_uri ? "Reviews and map" : "Map"}
        </a>
        <a href={idea.source_url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 text-muted-foreground underline underline-offset-2">
          <ExternalLink className="size-3 shrink-0" /> <span className="truncate">Found on {hostOf(idea.source_url)}</span>
        </a>
      </div>
      <div className="mt-auto pt-2.5">
        {actions}
        {error && <p className="mt-1 text-xs font-semibold text-red-800">{error}</p>}
      </div>
      {picking && (
        <PickSlot
          open
          onClose={() => setPicking(false)}
          title={idea.title}
          kind={itemKindFor(idea.category)}
          days={timeline}
          pickable={days}
          initial={idea.best_day && days.includes(idea.best_day) ? { day: idea.best_day, part: idea.best_part } : null}
          hint={idea.best_day ? undefined : `Best ${PART_LABEL[idea.best_part].toLowerCase()}`}
          onPick={(slot) => onAdd(idea, slot.day, slot.part)}
        />
      )}
      {open && (
        <Dialog open onClose={() => setOpen(false)} title={idea.title}>
          <div className="text-foreground" data-testid="idea-details">
            {g?.photo && <CardPhoto tripId={tripId} photo={g.photo} className="mb-3 rounded-2xl" />}
            {rating}
            {idea.description && <p className="mt-1 text-base">{idea.description}</p>}
            <dl className="mt-3 divide-y divide-foreground/10 border-y border-foreground/10 text-sm">
              {idea.why && <Detail label="Why">{idea.why}</Detail>}
              {idea.category !== "stay" && <Detail label="When">{when}</Detail>}
              {price && <Detail label="Price">{price}</Detail>}
              {idea.needs_reservation && <Detail label="Booking">Book ahead</Detail>}
              <Detail label="Where">
                <a href={g?.maps_uri ?? mapsLink(idea.title, idea.location)} target="_blank" rel="noreferrer" className="underline decoration-foreground/40 underline-offset-4">
                  {g?.address ?? idea.location ?? stop}
                  <span className="sr-only"> (opens Google Maps)</span>
                </a>
                {km != null && home && idea.category !== "stay" && (
                  <span className="block text-muted-foreground">
                    {distanceLabel(km)} from {home.label}
                  </span>
                )}
              </Detail>
              <Detail label="Found on">
                <a href={idea.source_url} target="_blank" rel="noreferrer" className="underline decoration-foreground/40 underline-offset-4">
                  {hostOf(idea.source_url)} <ExternalLink className="mb-0.5 inline size-3.5" aria-hidden />
                </a>
              </Detail>
            </dl>
            <div className="mt-4">
              {actions}
              {error && <p className="mt-1 text-sm font-semibold text-red-800">{error}</p>}
            </div>
          </div>
        </Dialog>
      )}
    </li>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-medium">{children}</dd>
    </div>
  );
}

/** Where the group sleeps in a stop, placed on the map: its point and the name cards measure from. */
interface HomePoint {
  at: { lat: number; lon: number };
  label: string;
}

/** The stay's Where looked up for free (Photon), else its name with the stop's; null if neither places it. */
function useHome(stay: Item | null, stop: string): HomePoint | null {
  const [home, setHome] = useState<HomePoint | null>(null);
  const key = stay ? `${stay.title}|${stay.location ?? ""}|${stop}` : "";
  useEffect(() => {
    let live = true;
    setHome(null);
    if (!stay) return;
    (async () => {
      const at = (await addressCenter(stay.location ?? "")) ?? (await addressCenter(`${stay.title} ${stop}`));
      if (live && at) setHome({ at, label: stay.title });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return home;
}

/**
 * How far an idea is from where the group sleeps: from Google's point when its card has one, else its
 * Where looked up for free. A Where that's only the stop's name ("Chamonix") would measure to the town
 * center, so it's skipped rather than shown as a wrong distance.
 */
function useKmFromHome(home: HomePoint | null, g: { lat?: number | null; lon?: number | null } | null, idea: TripIdea, stop: string): number | null {
  const [at, setAt] = useState<{ lat: number; lon: number } | null>(null);
  const where = idea.location?.trim() ?? "";
  const vague = !where || normName(where) === normName(stop) || normName(where).split(" ").every((w) => normName(stop).includes(w) || ["near", "valley", "centre", "center", "town", "france", "the"].includes(w));
  useEffect(() => {
    let live = true;
    if (!home || g || vague) return;
    addressCenter(where).then((p) => live && setAt(p));
    return () => {
      live = false;
    };
  }, [home, g, vague, where]);
  if (!home) return null;
  const point = g?.lat != null && g?.lon != null ? { lat: g.lat, lon: g.lon } : g ? null : at;
  return point ? kmBetween(home.at, point) : null;
}
