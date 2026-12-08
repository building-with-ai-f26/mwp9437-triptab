import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BedDouble, CalendarRange, ImageUp, Map as MapIcon, Sparkles, Check, ExternalLink, MessageCircle, Pencil, Plus, ThumbsDown, ThumbsUp, Trash2, Undo2, X } from "lucide-react";
import { Button, Segmented } from "../ui";
import { addDays, dateRange, dollars, longDay, nightsBetween, type Stop, type Traveler, type Trip } from "../../lib/model";
import {
  bestStretches, cleanLodging, dayCounts, fromShareText, perPersonCents, pollProblem, rankOptions, searchLinks, siteOf, tally, windowDays,
  type DatePoll, type LodgingInput, type LodgingOption, type LogisticsBundle, type PriceBasis, type Stretch, type Vote,
  type ListingDetails, type ListingShot, shrinkShot,
} from "../../lib/logistics";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const firstName = (t: Traveler | undefined) => (t ? t.name.split(" ")[0] : "Someone");
function names(ids: string[], people: Traveler[], meId: string | null): string {
  return ids.map((id) => (id === meId ? "you" : firstName(people.find((p) => p.id === id)))).join(", ");
}

function useRun() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run, setError };
}

function Alert({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {children}
    </p>
  );
}

// ---------------------------------------------------------------------------------------------
// When can everyone go?

/**
 * Availability (Mike's ask, 12/7). An Owner asks once: the window of days that could work and how
 * many nights. Each person taps the days they can go; the calendar shades each day by how many
 * people are free, and the best stretches of the trip's length sit on top, with who can't make them.
 * An Owner can move the trip to one (the plans already on it have to fit, as in Stops and dates).
 */
export function DatesCard({
  trip,
  bundle,
  travelers,
  meId,
  canEdit,
  onAsk,
  onClear,
  onDays,
  onUse,
}: {
  trip: Trip;
  bundle: LogisticsBundle;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onAsk: (from: string, to: string, nights: number) => Promise<void>;
  onClear: () => Promise<void>;
  onDays: (days: string[]) => Promise<void>;
  onUse: (s: Stretch) => Promise<void>;
}) {
  const poll = bundle.poll;
  const [asking, setAsking] = useState(false);
  return (
    <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="dates-title" data-testid="dates-card">
      <h2 id="dates-title" className="flex items-center gap-2 font-display text-lg font-bold">
        <CalendarRange className="size-4 text-primary" /> When can everyone go?
      </h2>
      {!poll || asking ? (
        canEdit ? (
          <AskForm trip={trip} poll={poll} onCancel={poll ? () => setAsking(false) : undefined} onAsk={async (f, t, n) => {
            await onAsk(f, t, n);
            setAsking(false);
          }} />
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            Once an owner picks a few weeks that could work, you'll mark the days you can go here, and everyone sees which dates suit the most people.
          </p>
        )
      ) : (
        <PollView
          trip={trip}
          poll={poll}
          bundle={bundle}
          travelers={travelers}
          meId={meId}
          canEdit={canEdit}
          onDays={onDays}
          onUse={onUse}
          onChange={() => setAsking(true)}
          onClear={onClear}
        />
      )}
    </section>
  );
}

function AskForm({
  trip,
  poll,
  onAsk,
  onCancel,
}: {
  trip: Trip;
  poll: DatePoll | null;
  onAsk: (from: string, to: string, nights: number) => Promise<void>;
  onCancel?: () => void;
}) {
  const [from, setFrom] = useState(poll?.from_day ?? addDays(trip.start_date, -14));
  const [to, setTo] = useState(poll?.to_day ?? addDays(trip.end_date, 14));
  const [nights, setNights] = useState(String(poll?.nights ?? Math.max(1, nightsBetween(trip.start_date, trip.end_date))));
  const { error, busy, run, setError } = useRun();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(nights);
    const problem = pollProblem(from, to, n);
    if (problem) return setError(problem);
    run(() => onAsk(from, to, n));
  };
  return (
    <form onSubmit={submit} className="mt-1 space-y-3" data-testid="ask-dates">
      <p className="text-sm text-muted-foreground">
        Pick the weeks that could work and how long the trip is. Everyone marks the days they can go, and the best dates rise to the top.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-semibold">
          First day that could work
          <input type="date" className="field mt-1 w-full" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="block text-xs font-semibold">
          Last day
          <input type="date" className="field mt-1 w-full" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold">
        Nights
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={30}
          className="field !w-20"
          value={nights}
          onChange={(e) => setNights(e.target.value)}
        />
        <span className="font-normal text-muted-foreground">the trip's length</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          Ask the group
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <Alert>{error}</Alert>
    </form>
  );
}

/** Sage, light to dark, by the share of the group free that day. */
function heat(free: number, people: number): string {
  if (!free) return "bg-white/50 text-foreground/70";
  const share = free / Math.max(1, people);
  if (share >= 1) return "bg-[#2f5a49] text-white";
  if (share >= 0.75) return "bg-[#4a7a66] text-white";
  if (share >= 0.5) return "bg-[#9fc2b3] text-foreground";
  return "bg-[#d5e5dd] text-foreground";
}

function PollView({
  trip,
  poll,
  bundle,
  travelers,
  meId,
  canEdit,
  onDays,
  onUse,
  onChange,
  onClear,
}: {
  trip: Trip;
  poll: DatePoll;
  bundle: LogisticsBundle;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onDays: (days: string[]) => Promise<void>;
  onUse: (s: Stretch) => Promise<void>;
  onChange: () => void;
  onClear: () => Promise<void>;
}) {
  const people = travelers.map((t) => t.id);
  const mine = bundle.answers.find((a) => a.traveler_id === meId);
  // Your taps show at once; they're saved a moment after the last one.
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const myDays = draft ?? new Set(mine?.days ?? []);
  const [mode, setMode] = useState<"mark" | "see">(meId && !mine ? "mark" : "see");
  const [picked, setPicked] = useState<string | null>(null);
  const [saved, setSaved] = useState<"saving" | "saved" | null>(null);
  const { error, busy, run } = useRun();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Everyone's answers, with yours as you're tapping it.
  const answers = useMemo(
    () => [
      ...bundle.answers.filter((a) => a.traveler_id !== meId),
      ...(meId && (draft || mine) ? [{ traveler_id: meId, trip_id: trip.id, days: [...myDays], updated_at: "" }] : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bundle.answers, meId, draft, mine, trip.id],
  );
  const counts = useMemo(() => dayCounts(poll, answers, people), [poll, answers, people]);
  const best = useMemo(() => bestStretches(poll, answers, people), [poll, answers, people]);
  const answered = new Set(answers.filter((a) => people.includes(a.traveler_id)).map((a) => a.traveler_id));
  const waiting = travelers.filter((t) => !answered.has(t.id));

  const toggle = (day: string) => {
    if (mode === "see" || !meId) return setPicked(picked === day ? null : day);
    const next = new Set(myDays);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    setDraft(next);
    setSaved("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      run(async () => {
        await onDays([...next]);
        setSaved("saved");
      });
    }, 700);
  };

  // The window, a month at a time, each starting on its first day's weekday.
  const days = windowDays(poll);
  const months: { key: string; label: string; days: string[] }[] = [];
  for (const d of days) {
    const key = d.slice(0, 7);
    let m = months[months.length - 1];
    if (!m || m.key !== key) {
      m = { key, label: `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`, days: [] };
      months.push(m);
    }
    m.days.push(d);
  }
  const isTrip = (s: Stretch) => s.start === trip.start_date && s.end === trip.end_date;

  return (
    <div className="mt-1">
      <p className="text-xs text-muted-foreground">
        {dateRange(poll.from_day, poll.to_day)} · {poll.nights} night{poll.nights === 1 ? "" : "s"} · {answered.size} of {travelers.length} answered
        {waiting.length > 0 && waiting.length <= 6 ? `, waiting on ${names(waiting.map((t) => t.id), travelers, meId)}` : ""}
      </p>

      {best.length > 0 ? (
        <ol className="mt-3 space-y-2" data-testid="best-stretches">
          {best.map((s, i) => (
            <li key={s.start} className={`rounded-xl p-3 ${i === 0 ? "bg-gold-light" : "bg-white/50"}`}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-gold-dark">{i === 0 ? `Best ${poll.nights} nights` : "Also works"}</p>
                  <p className="font-display text-base font-bold">
                    {longDay(s.start)} to {longDay(s.end)}
                  </p>
                  <p className="text-xs">
                    {s.cant.length === 0
                      ? `All ${s.can.length} who answered can go`
                      : `${s.can.length} of ${s.can.length + s.cant.length} can go · not ${names(s.cant, travelers, meId)}`}
                  </p>
                </div>
                {isTrip(s) ? (
                  <span className="inline-flex items-center gap-1 self-start rounded-full bg-white/70 px-2.5 py-1 text-xs font-semibold text-green-800 sm:self-auto">
                    <Check className="size-3.5" /> The trip's dates
                  </span>
                ) : (
                  canEdit && (
                    <Button
                      size="sm"
                      variant={i === 0 ? "primary" : "glass"}
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Move the trip to ${dateRange(s.start, s.end)}? Its stops shift with it.`)) run(() => onUse(s));
                      }}
                    >
                      Use these dates
                    </Button>
                  )
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 rounded-xl bg-white/50 p-3 text-sm">
          {answered.size === 0 ? "No answers yet. Tap the days you can go to be the first." : `No ${poll.nights}-night stretch works for anyone yet.`}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        {meId ? (
          <Segmented
            dark={false}
            label="Calendar"
            value={mode}
            onChange={(v) => {
              setMode(v);
              setPicked(null);
            }}
            options={[
              { value: "mark", label: "Mark my days" },
              { value: "see", label: "See who's free" },
            ]}
          />
        ) : (
          <span />
        )}
        {saved && (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {saved === "saving" ? "Saving…" : "Saved"}
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {mode === "mark" && meId
          ? "Tap every day you can go. Darker green means more people are free; your days have a dark ring."
          : "Darker green means more people are free. Tap a day to see who."}
      </p>

      {months.map((m) => {
        const lead = new Date(`${m.days[0]}T00:00:00Z`).getUTCDay();
        return (
          <div key={m.key} className="mt-3">
            <h3 className="mb-1 text-sm font-bold">{m.label}</h3>
            <div className="grid grid-cols-7 gap-1 text-center" role="group" aria-label={m.label}>
              {WEEKDAYS.map((w, i) => (
                <span key={i} aria-hidden className="text-[11px] font-semibold text-muted-foreground">
                  {w}
                </span>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <span key={`b${i}`} aria-hidden />
              ))}
              {m.days.map((d) => {
                const free = counts.get(d)?.length ?? 0;
                const me = myDays.has(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggle(d)}
                    aria-pressed={mode === "mark" && meId ? me : picked === d}
                    aria-label={`${longDay(d)}: ${free} of ${travelers.length} free${me ? ", you're free" : ""}`}
                    data-day={d}
                    className={`relative flex h-11 flex-col items-center justify-center rounded-lg text-sm font-semibold leading-none transition-colors ${heat(free, travelers.length)} ${
                      me ? "ring-2 ring-inset ring-foreground" : ""
                    } ${picked === d ? "outline-2 outline-offset-1 outline-primary" : ""}`}
                  >
                    {Number(d.slice(8))}
                    <span className="mt-0.5 text-[11px] font-bold">{free || ""}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      {picked && (
        <p className="mt-2 rounded-xl bg-white/60 p-2.5 text-sm" data-testid="who-free">
          <b>{longDay(picked)}:</b>{" "}
          {counts.get(picked)?.length ? `${names(counts.get(picked) ?? [], travelers, meId)} can go.` : "nobody has said they can go."}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {meId && mode === "mark" && (
          <Button
            size="sm"
            variant="glass"
            disabled={busy}
            onClick={() => {
              setDraft(new Set());
              window.clearTimeout(timer.current);
              run(async () => {
                await onDays([]);
                setSaved("saved");
              });
            }}
          >
            {myDays.size ? "Clear my days" : "I can't make any of these"}
          </Button>
        )}
        {canEdit && (
          <>
            <Button size="sm" variant="ghost" onClick={onChange}>
              <Pencil /> Change the window
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                if (window.confirm("Stop asking? Everyone's answers are kept if you ask again.")) run(onClear);
              }}
            >
              Stop asking
            </Button>
          </>
        )}
      </div>
      <Alert>{error}</Alert>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Where we stay

const BASIS: { value: PriceBasis; label: string }[] = [
  { value: "total", label: "for the whole stay" },
  { value: "night", label: "a night" },
  { value: "person", label: "a person" },
];

/**
 * Lodging (Mike's ask, 12/7): the places the group is weighing, which today live in the group chat.
 * Anyone on the trip adds one (a link, a name, a photo, a price); everyone votes yes, maybe or no and
 * can leave a comment; an Owner books one, and it becomes the trip's stay plan.
 */
export function LodgingCard({
  trip,
  stops,
  bundle,
  travelers,
  meId,
  canEdit,
  onAdd,
  onUpdate,
  onRemove,
  onVote,
  onComment,
  onBook,
  onUnbook,
  renderMap,
  onLookup,
}: {
  trip: Trip;
  stops: Stop[];
  bundle: LogisticsBundle;
  /** The places on a map (loaded only when opened). */
  renderMap?: (nights: number) => ReactNode;
  /** Fill in a place from its link (AI). */
  onLookup?: (src: string | ListingShot) => Promise<ListingDetails>;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onAdd: (input: LodgingInput) => Promise<void>;
  onUpdate: (o: LodgingOption, input: LodgingInput) => Promise<void>;
  onRemove: (o: LodgingOption) => Promise<void>;
  onVote: (o: LodgingOption, vote: Vote | null) => Promise<void>;
  onComment: (o: LodgingOption, body: string) => Promise<void>;
  onBook: (o: LodgingOption) => Promise<void>;
  onUnbook: (o: LodgingOption) => Promise<void>;
}) {
  const people = travelers.map((t) => t.id);
  const ranked = rankOptions(bundle.options, bundle.votes, people);
  const [adding, setAdding] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const nights = bundle.poll?.nights ?? Math.max(1, nightsBetween(trip.start_date, trip.end_date));
  const top = ranked.find((o) => !o.booked_item);
  const topYes = top ? tally(bundle.votes, top.id, people).yes.length : 0;
  return (
    <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="lodging-title" data-testid="lodging-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="lodging-title" className="flex items-center gap-2 font-display text-lg font-bold">
            <BedDouble className="size-4 text-primary" /> Where we stay
          </h2>
          <p className="text-xs text-muted-foreground">
            {bundle.options.length
              ? `${bundle.options.length} place${bundle.options.length === 1 ? "" : "s"} · prices a person are for ${travelers.length} people, ${nights} night${nights === 1 ? "" : "s"}`
              : "Add the places you're weighing: paste a link, and everyone votes."}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {renderMap && (
            <Button size="sm" variant="glass" className="!bg-white/60 font-semibold" aria-pressed={mapOpen} onClick={() => setMapOpen((v) => !v)}>
              <MapIcon /> <span className="max-sm:sr-only">{mapOpen ? "Hide map" : "Map"}</span>
            </Button>
          )}
          {meId && !adding && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add a place
            </Button>
          )}
        </div>
      </div>

      <SearchRow stops={stops} people={travelers.length} />
      {mapOpen && renderMap && <div className="mt-3">{renderMap(nights)}</div>}

      {adding && meId && (
        <LodgingForm
          onLookup={onLookup}
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            await onAdd(input);
            setAdding(false);
          }}
        />
      )}

      {ranked.length > 0 && (
        <ul className="mt-2 divide-y divide-foreground/10" data-testid="lodging-list">
          {ranked.map((o) => (
            <OptionRow
              key={o.id}
              option={o}
              bundle={bundle}
              travelers={travelers}
              meId={meId}
              canEdit={canEdit}
              nights={nights}
              leading={o === top && topYes > 0 && ranked.filter((x) => !x.booked_item).length > 1}
              onUpdate={onUpdate}
              onRemove={onRemove}
              onVote={onVote}
              onComment={onComment}
              onBook={onBook}
              onUnbook={onUnbook}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Opens Airbnb or Vrbo with a stop's town and dates; the group pastes back what they like. */
function SearchRow({ stops, people }: { stops: Stop[]; people: number }) {
  const [at, setAt] = useState(0);
  const stop = stops[Math.min(at, stops.length - 1)];
  if (!stop) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" data-testid="lodging-search">
      <span className="font-semibold">Search</span>
      {searchLinks(stop, people).map((l) => (
        <a
          key={l.site}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-white/70 px-3 text-sm font-semibold hover:bg-white"
        >
          {l.site} <ExternalLink className="size-3.5" />
        </a>
      ))}
      {stops.length > 1 ? (
        <select className="h-9 min-w-0 rounded-full border border-white/50 bg-white/50 px-2 text-xs" value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Search in">
          {stops.map((s, i) => (
            <option key={s.id} value={i}>
              in {s.name}, {dateRange(s.start_date, s.end_date)}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-muted-foreground">
          in {stop.name}, {dateRange(stop.start_date, stop.end_date)}
        </span>
      )}
    </div>
  );
}

function LodgingForm({
  start,
  onSave,
  onCancel,
  onLookup,
}: {
  start?: LodgingOption;
  onSave: (input: LodgingInput) => Promise<void>;
  onCancel: () => void;
  /** Reads the listing (name, photo, price, area) from its link; missing where AI isn't offered. */
  onLookup?: (src: string | ListingShot) => Promise<ListingDetails>;
}) {
  const [url, setUrl] = useState(start?.url ?? "");
  const [title, setTitle] = useState(start?.title ?? "");
  const [photo, setPhoto] = useState(start?.photo_url ?? "");
  const [price, setPrice] = useState(start?.price_cents != null ? String(start.price_cents / 100) : "");
  const [basis, setBasis] = useState<PriceBasis>(start?.price_basis ?? "total");
  const [notes, setNotes] = useState(start?.notes ?? "");
  const [place, setPlace] = useState(start?.place ?? "");
  const { error, busy, run, setError } = useRun();
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const looked = useRef<string | null>(null);
  const canRead = Boolean(onLookup) && /^https?:\/\/\S+\.\S+/i.test(url.trim());
  const shotInput = useRef<HTMLInputElement>(null);
  const [shotName, setShotName] = useState<string | null>(null);
  // Fills only what's still empty, so nothing someone typed is overwritten.
  const readLink = async (link: string | Blob) => {
    if (!onLookup || reading) return;
    const isShot = typeof link !== "string";
    if (!isShot) looked.current = link;
    setReading(true);
    setReadNote(null);
    setError(null);
    try {
      setShotName(isShot ? "screenshot" : null);
      const d = await onLookup(isShot ? await shrinkShot(link) : link);
      if (d.title) setTitle((t) => (t.trim() ? t : d.title!));
      if (d.photo_url) setPhoto((p) => (p.trim() ? p : d.photo_url!));
      if (d.price_cents != null) {
        setPrice((p) => (p.trim() ? p : String(d.price_cents! / 100)));
        if (d.price_basis && !price.trim()) setBasis(d.price_basis);
      }
      if (d.place) setPlace((p) => (p.trim() ? p : d.place!));
      setReadNote(
        d.other_currency
          ? `Filled in from the ${isShot ? "screenshot" : "listing"}. Its price is in ${d.other_currency}: type it in dollars. Check it, then add it.`
          : isShot && d.price_cents == null
            ? "Filled in from the screenshot, but no price showed. Set the dates on the listing first, then try again or type it."
            : `Filled in from the ${isShot ? "screenshot" : "listing"}. Check it, then add it.`,
      );
    } catch (err) {
      setReadNote((err as Error).message);
    } finally {
      setReading(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const dollarsTyped = price.replace(/[$,\s]/g, "");
    if (dollarsTyped && !/^\d+(\.\d{1,2})?$/.test(dollarsTyped)) return setError("Type the price as a number, like 2400.");
    const input: LodgingInput = {
      title,
      url: url || null,
      photo_url: photo || null,
      price_cents: dollarsTyped ? Math.round(Number(dollarsTyped) * 100) : null,
      price_basis: basis,
      notes: notes || null,
      place: place || null,
    };
    try {
      cleanLodging(input);
    } catch (err) {
      return setError((err as Error).message);
    }
    run(() => onSave(input));
  };
  return (
    <form
      onSubmit={submit}
      className="mt-3 space-y-2 rounded-2xl bg-white/40 p-3"
      data-testid="lodging-form"
      onPaste={(e) => {
        const pic = onLookup ? Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/")) : undefined;
        if (pic) {
          e.preventDefault();
          readLink(pic);
        }
      }}
      onDragOver={(e) => {
        if (onLookup && e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        const pic = onLookup ? Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/")) : undefined;
        if (pic) {
          e.preventDefault();
          readLink(pic);
        }
      }}
    >
      <input
        className="field w-full"
        value={url}
        onChange={(e) => {
          // A share button copies the name with the link: the link goes here, the name below.
          const shared = fromShareText(e.target.value);
          const link = shared.url ?? e.target.value.trim();
          if (shared.url && shared.url !== e.target.value.trim()) {
            setUrl(shared.url);
            if (shared.title && !title.trim()) setTitle(shared.title);
          } else setUrl(e.target.value);
          // A whole link arriving at once is a paste: read it once, without a tap.
          if (!start && onLookup && /^https?:\/\/\S+\.\S+/i.test(link) && e.target.value.length - url.length > 10 && looked.current !== link) readLink(link);
        }}
        placeholder="Paste the listing's link (or what Share copies)"
        aria-label="Listing link"
        inputMode="url"
      />
      {onLookup && (
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="listing-read">
          {canRead && (
            <Button type="button" size="sm" variant="glass" className="!bg-white/70 font-semibold" disabled={reading} onClick={() => readLink(url.trim())}>
              <Sparkles /> {reading && !shotName ? "Reading the listing…" : "Fill in from the link"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="glass"
            className="!bg-white/70 font-semibold"
            disabled={reading}
            onClick={() => shotInput.current?.click()}
            data-testid="listing-shot"
            title="Set your dates on the listing, take a screenshot, then pick it here (or paste or drop it on this form)"
          >
            <ImageUp /> {reading && shotName ? "Reading the screenshot…" : "Fill in from a screenshot"}
          </Button>
          <input
            ref={shotInput}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Listing screenshot"
            data-testid="listing-shot-file"
            onChange={(e) => {
              const pic = e.target.files?.[0];
              e.target.value = "";
              if (pic) readLink(pic);
            }}
          />
          {!readNote && !reading && <span className="text-muted-foreground">Airbnb price: set your dates, screenshot the listing, add it here.</span>}
          {readNote && !reading && <span className="text-muted-foreground">{readNote}</span>}
        </div>
      )}
      <input className="field w-full" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name, like Chalet by the lift" aria-label="Name" maxLength={120} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="field !w-32"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="Price, $"
          aria-label="Price in dollars"
          inputMode="decimal"
        />
        <select className="field !w-auto" value={basis} onChange={(e) => setBasis(e.target.value as PriceBasis)} aria-label="The price is">
          {BASIS.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label}
            </option>
          ))}
        </select>
      </div>
      <input className="field w-full" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Area or address, for the map (like Verbier, Rue de Medran)" aria-label="Area or address" maxLength={200} />
      <div className="flex items-center gap-2">
        <input className="field min-w-0 flex-1" value={photo} onChange={(e) => setPhoto(e.target.value)} placeholder="Photo (optional): right-click the listing's photo, Copy image address" aria-label="Photo link" inputMode="url" />
        {/^https:\/\//i.test(photo.trim()) && (
          <img src={photo.trim()} alt="Photo preview" referrerPolicy="no-referrer" className="size-11 shrink-0 rounded-lg object-cover" data-testid="photo-preview" />
        )}
      </div>
      <textarea className="field min-h-16 w-full py-2" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes: bedrooms, hot tub, walk to the lift" aria-label="Notes" maxLength={500} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || !title.trim()}>
          {start ? "Save" : "Add it"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <Alert>{error}</Alert>
    </form>
  );
}

const VOTES: { value: Vote; label: string; Icon?: typeof ThumbsUp }[] = [
  { value: "yes", label: "Yes", Icon: ThumbsUp },
  { value: "maybe", label: "Maybe" },
  { value: "no", label: "No", Icon: ThumbsDown },
];

function OptionRow({
  option: o,
  bundle,
  travelers,
  meId,
  canEdit,
  nights,
  leading,
  onUpdate,
  onRemove,
  onVote,
  onComment,
  onBook,
  onUnbook,
}: {
  option: LodgingOption;
  bundle: LogisticsBundle;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  nights: number;
  leading: boolean;
  onUpdate: (o: LodgingOption, input: LodgingInput) => Promise<void>;
  onRemove: (o: LodgingOption) => Promise<void>;
  onVote: (o: LodgingOption, vote: Vote | null) => Promise<void>;
  onComment: (o: LodgingOption, body: string) => Promise<void>;
  onBook: (o: LodgingOption) => Promise<void>;
  onUnbook: (o: LodgingOption) => Promise<void>;
}) {
  const people = travelers.map((t) => t.id);
  const t = tally(bundle.votes, o.id, people);
  const myVote = bundle.votes.find((v) => v.option_id === o.id && v.traveler_id === meId)?.vote ?? null;
  const comments = bundle.comments.filter((c) => c.option_id === o.id && people.includes(c.traveler_id));
  const myComment = comments.find((c) => c.traveler_id === meId);
  const [editing, setEditing] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [text, setText] = useState(myComment?.body ?? "");
  const [imgOk, setImgOk] = useState(true);
  const { error, busy, run } = useRun();
  const mayChange = canEdit || (meId !== null && o.added_by === meId);
  const each = perPersonCents(o, nights, travelers.length);
  const site = siteOf(o.url);
  const adder = travelers.find((p) => p.id === o.added_by);

  if (editing) {
    return (
      <li className="py-3">
        <LodgingForm
          start={o}
          onCancel={() => setEditing(false)}
          onSave={async (input) => {
            await onUpdate(o, input);
            setEditing(false);
          }}
        />
      </li>
    );
  }

  return (
    <li className="scroll-mt-24 py-3" id={`lodging-${o.id}`} data-testid="lodging-option">
      <div className="flex gap-3">
        <div className="size-20 shrink-0 overflow-hidden rounded-xl bg-sand sm:size-24">
          {o.photo_url && imgOk ? (
            <img src={o.photo_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setImgOk(false)} />
          ) : (
            <div className="grid size-full place-items-center text-stone-dark">
              <BedDouble className="size-7" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="min-w-0 break-words text-[15px] font-bold">
              {o.url ? (
                <a href={o.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                  {o.title} <ExternalLink className="inline size-3.5 align-[-2px] text-muted-foreground" aria-label="(opens the listing)" />
                </a>
              ) : (
                o.title
              )}
            </h3>
            {o.booked_item ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800">
                <Check className="size-3" /> Booked
              </span>
            ) : (
              leading && <span className="rounded-full bg-gold-light px-2 py-0.5 text-xs font-bold text-gold-dark">Most votes</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {[each != null ? `~${dollars(each)} a person` : null, o.place?.trim() || null, site, adder ? `added by ${adder.id === meId ? "you" : firstName(adder)}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {o.notes && <p className="mt-1 whitespace-pre-line text-sm">{o.notes}</p>}
        </div>
      </div>
      <div className="mt-2 sm:pl-[108px]">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Your vote on ${o.title}`}>
            {VOTES.map(({ value, label, Icon }) => {
              const on = myVote === value;
              const n = t[value].length;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={!meId || busy}
                  aria-pressed={on}
                  onClick={() => run(() => onVote(o, on ? null : value))}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors disabled:cursor-default ${
                    on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white/70 text-foreground enabled:hover:bg-white"
                  }`}
                >
                  {Icon && <Icon className="size-3.5" />} {label}
                  <span className="tabular-nums">{n}</span>
                </button>
              );
            })}
          </div>
          {(t.yes.length > 0 || t.maybe.length > 0 || t.no.length > 0) && (
            <p className="mt-1 text-xs text-muted-foreground">
              {(["yes", "maybe", "no"] as const)
                .filter((k) => t[k].length)
                .map((k) => `${k === "yes" ? "Yes" : k === "maybe" ? "Maybe" : "No"}: ${names(t[k], travelers, meId)}`)
                .join(" · ")}
            </p>
          )}

          {comments.length > 0 && (
            <ul className="mt-2 space-y-1" aria-label={`Comments on ${o.title}`}>
              {comments.map((c) => (
                <li key={c.traveler_id} className="text-sm">
                  <b>{c.traveler_id === meId ? "You" : firstName(travelers.find((p) => p.id === c.traveler_id))}:</b> {c.body}
                </li>
              ))}
            </ul>
          )}

          {commenting ? (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await onComment(o, text);
                  setCommenting(false);
                });
              }}
            >
              <input
                className="field min-w-0 flex-1"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Your comment"
                aria-label={`Your comment on ${o.title}`}
                maxLength={500}
                autoFocus
              />
              <Button type="submit" size="sm" className="!h-11" disabled={busy}>
                Save
              </Button>
              <button type="button" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/50" aria-label="Cancel" onClick={() => setCommenting(false)}>
                <X className="size-4" />
              </button>
            </form>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-1">
            {meId && !commenting && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setText(myComment?.body ?? "");
                  setCommenting(true);
                }}
              >
                <MessageCircle /> {myComment ? "Edit your comment" : "Comment"}
              </Button>
            )}
            {canEdit && !o.booked_item && (
              <Button
                size="sm"
                variant="glass"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Book ${o.title}? It goes on the itinerary as the trip's stay, Planned, for every night.`)) run(() => onBook(o));
                }}
              >
                <Check /> Book this one
              </Button>
            )}
            {canEdit && o.booked_item && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => onUnbook(o))}>
                <Undo2 /> Not booked
              </Button>
            )}
            {mayChange && (
              <>
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit ${o.title}`}>
                  <Pencil />
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  aria-label={`Remove ${o.title}`}
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Remove ${o.title} and its votes and comments?`)) run(() => onRemove(o));
                  }}
                >
                  <Trash2 />
                </Button>
              </>
            )}
          </div>
          <Alert>{error}</Alert>
      </div>
    </li>
  );
}
