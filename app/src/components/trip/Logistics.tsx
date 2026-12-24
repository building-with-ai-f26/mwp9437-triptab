import { useEffect, useMemo, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from "react";
import { BedDouble, CalendarRange, ListChecks, ChevronLeft, ChevronRight, Plane, ImageUp, Map as MapIcon, Sparkles, Check, ExternalLink, MessageCircle, Pencil, Plus, ThumbsDown, ThumbsUp, Trash2, Undo2, X } from "lucide-react";
import { Button } from "../ui";
import { initials, personTone } from "../../lib/initials";
import { isGoing } from "../../lib/ledger";
import type { ItemPerson } from "../../lib/api";
import { dateRange, dollars, longDay, nightsBetween, STATUS_LABEL, type Item, type Stop, type Traveler, type Trip } from "../../lib/model";
import {
  DEFAULT_NIGHTS, MAX_MONTHS, askDatesFirst, defaultWindow, nextMonth, prevMonth, type RowState, type RowSummary, daySpan, monthEnd, monthOf, monthsFrom, monthsOf, monthsProblem, pollOpen, shortDay, shortRange, stretchNights, stretchTiers, toRuns, windowForMonths,
} from "../../lib/logisticsHub";
import { specialDays } from "../../lib/specialDays";
import {
  cleanLodging, dayCounts, fromShareText, perPersonCents, pollProblem, rankOptions, searchLinks, siteOf, tally, windowDays,
  type Availability, type DatePoll, type LodgingInput, type LodgingOption, type LogisticsBundle, type PriceBasis, type Vote,
  type ListingDetails, type ListingShot, shrinkShot,
} from "../../lib/logistics";
import { confirmFirst } from "../../lib/confirm";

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
 * Dates (Mike's asks, 12/7 and 12/12). Once the trip's dates are settled, this shows them, not a
 * poll. When an Owner isn't sure yet, they offer whole months; everyone taps or drags across every
 * day they're free on a month calendar (as many days and blocks as they like, saved as they go), and
 * the group's results list each stretch long enough by how many can go, with a heat calendar and
 * each person's days. An Owner uses a stretch, or any first and last day they tap, and that locks in
 * the dates: the trip moves there and the poll closes, its answers kept.
 */
export function DatesCard({
  trip,
  stops,
  bundle,
  travelers,
  meId,
  canEdit,
  onAsk,
  onClear,
  onDays,
  onUse,
  onReopen,
  onStops,
  booked,
}: {
  trip: Trip;
  stops: Stop[];
  bundle: LogisticsBundle;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onAsk: (from: string, to: string, nights: number) => Promise<void>;
  onClear: () => Promise<void>;
  onDays: (days: string[]) => Promise<void>;
  /** Move the trip to these days and lock them in. */
  onUse: (s: { start: string; end: string }) => Promise<void>;
  onReopen: () => Promise<void>;
  /** Owners: the trip's stops and dates by hand. */
  onStops?: () => void;
  /** How many plans are booked: with any, asking for dates asks first. */
  booked: number;
}) {
  const poll = bundle.poll;
  const [asking, setAsking] = useState(false);
  const open = pollOpen(poll);
  return (
    <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="dates-title" data-testid="dates-card">
      <h2 id="dates-title" className="flex items-center gap-2 font-display text-lg font-bold">
        <CalendarRange className="size-4 text-primary" /> {open || asking ? "When can everyone go?" : "The trip's dates"}
      </h2>
      {asking && canEdit ? (
        <AskForm
          trip={trip}
          poll={poll}
          onCancel={() => setAsking(false)}
          onAsk={async (f, t, n) => {
            await onAsk(f, t, n);
            setAsking(false);
          }}
        />
      ) : open ? (
        <PollView
          trip={trip}
          poll={poll as DatePoll}
          bundle={bundle}
          travelers={travelers}
          meId={meId}
          canEdit={canEdit}
          onDays={onDays}
          onUse={onUse}
          onChange={() => setAsking(true)}
          onWindow={canEdit ? (from, to) => onAsk(from, to, (poll as DatePoll).nights) : undefined}
          onClear={onClear}
        />
      ) : (
        <DecidedDates
          trip={trip}
          stops={stops}
          poll={poll}
          bundle={bundle}
          travelers={travelers}
          meId={meId}
          canEdit={canEdit}
          onAsk={() => {
            // Straight to the calendar (12/12): the owner can change the months from there.
            const w = defaultWindow(trip, todayIso());
            return onAsk(w.from, w.to, DEFAULT_NIGHTS);
          }}
          onReopen={onReopen}
          onStops={onStops}
          booked={booked}
        />
      )}
    </section>
  );
}

/** The settled dates: the range, the nights, the stops; how the group picked them, if it did. */
function DecidedDates({
  trip,
  stops,
  poll,
  bundle,
  travelers,
  meId,
  canEdit,
  onAsk,
  onReopen,
  onStops,
  booked,
}: {
  trip: Trip;
  stops: Stop[];
  poll: DatePoll | null;
  bundle: LogisticsBundle;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onAsk: () => Promise<void>;
  onReopen: () => Promise<void>;
  onStops?: () => void;
  booked: number;
}) {
  const nights = nightsBetween(trip.start_date, trip.end_date);
  const [answersOpen, setAnswersOpen] = useState(false);
  const { error, busy, run } = useRun();
  const askGroup = async (go: () => Promise<void>) => {
    const first = askDatesFirst(trip, travelers.length, booked);
    if (first && !(await confirmFirst(first))) return;
    await run(go);
  };
  const people = travelers.map((t) => t.id);
  const answered = bundle.answers.filter((a) => people.includes(a.traveler_id));
  const tripDays = windowDays({ from_day: trip.start_date, to_day: trip.end_date });
  const can = answered.filter((a) => tripDays.every((d) => a.days.includes(d))).map((a) => a.traveler_id);
  return (
    <div className="mt-2" data-testid="dates-decided">
      <p className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-900">
        <Check className="size-3.5" /> Set
      </p>
      <p className="mt-1 font-display text-2xl font-bold">{dateRange(trip.start_date, trip.end_date)}</p>
      <p className="text-sm">
        {longDay(trip.start_date)} to {longDay(trip.end_date)} · {nights} night{nights === 1 ? "" : "s"}
      </p>
      {stops.length > 1 && (
        <ul className="mt-2 space-y-0.5 text-sm">
          {stops.map((s) => (
            <li key={s.id}>
              <b>{s.name}</b> <span className="text-muted-foreground">· {shortRange(s.start_date, s.end_date)}</span>
            </li>
          ))}
        </ul>
      )}
      {poll && answered.length > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          Picked with the group: {can.length} of {answered.length} who answered can make every day
          {can.length < answered.length ? ` (not ${names(answered.map((a) => a.traveler_id).filter((id) => !can.includes(id)), travelers, meId)})` : ""}.
        </p>
      )}
      {poll && answersOpen && (
        <div className="mt-2">
          <GroupResults poll={poll} answers={bundle.answers} travelers={travelers} meId={meId} trip={trip} canEdit={false} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {poll && (
          <Button size="sm" variant="glass" aria-expanded={answersOpen} onClick={() => setAnswersOpen((v) => !v)}>
            {answersOpen ? "Hide everyone's days" : "See everyone's days"}
          </Button>
        )}
        {canEdit && onStops && (
          <Button size="sm" variant="glass" onClick={onStops}>
            <Pencil /> Change the dates
          </Button>
        )}
        {canEdit &&
          (poll ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => askGroup(onReopen)}>
              <Undo2 /> Ask the group again
            </Button>
          ) : (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => askGroup(onAsk)}>
              <CalendarRange /> Not set yet? Find dates with the group
            </Button>
          ))}
      </div>
      <Alert>{error}</Alert>
    </div>
  );
}

/** An Owner offers the months that could work (whole months, next to each other) and the shortest trip. */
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
  const thisMonth = monthOf(todayIso());
  const choices = monthsFrom(thisMonth < monthOf(trip.start_date) ? thisMonth : monthOf(trip.start_date), 15);
  const [months, setMonths] = useState<string[]>(() =>
    poll ? monthsOf(poll).filter((m) => choices.includes(m)) : monthsOf({ from_day: trip.start_date, to_day: trip.end_date }),
  );
  const nights = String(poll?.nights ?? DEFAULT_NIGHTS);
  const { error, busy, run, setError } = useRun();
  const toggle = (m: string) => {
    setError(null);
    if (months.includes(m)) {
      // Taking one off the end keeps the rest together; from the middle, start again from it.
      const sorted = [...months].sort();
      setMonths(m === sorted[0] || m === sorted[sorted.length - 1] ? sorted.filter((x) => x !== m) : [m]);
      return;
    }
    const next = [...months, m].sort();
    // Fill the gap, so a tap on March after January offers February too.
    const filled = next.length ? monthsFrom(next[0], choices.indexOf(next[next.length - 1]) - choices.indexOf(next[0]) + 1) : [m];
    setMonths(filled.length > MAX_MONTHS ? [m] : filled);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(nights);
    const problem = monthsProblem(months);
    if (problem) return setError(problem);
    const { from, to } = windowForMonths(months);
    const p = pollProblem(from, to, n);
    if (p) return setError(p);
    run(() => onAsk(from, to, n));
  };
  return (
    <form onSubmit={submit} className="mt-1 space-y-3" data-testid="ask-dates">
      <p className="text-sm text-muted-foreground">
        Which months should the calendar show? Everyone's days are kept.
      </p>
      <fieldset>
        <legend className="text-xs font-semibold">Months that could work</legend>
        <div className="mt-1 grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {choices.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={months.includes(m)}
              onClick={() => toggle(m)}
              className={`h-10 rounded-xl text-sm font-semibold transition-colors ${months.includes(m) ? "bg-primary text-primary-foreground" : "bg-white/60 hover:bg-white"}`}
            >
              {MONTHS[Number(m.slice(5)) - 1].slice(0, 3)} {m.slice(2, 4) !== thisMonth.slice(2, 4) ? `’${m.slice(2, 4)}` : ""}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          Show these months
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

const todayIso = () => new Date().toLocaleDateString("en-CA");

/** One month as a calendar grid; each day is drawn by `cell`. */
function MonthGrid({ month, cell, gridProps }: { month: string; cell: (day: string) => ReactNode; gridProps?: HTMLAttributes<HTMLDivElement> }) {
  const days = windowDays({ from_day: `${month}-01`, to_day: monthEnd(month) });
  const lead = new Date(`${days[0]}T00:00:00Z`).getUTCDay();
  const label = `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
  return (
    <div>
      <h3 className="mb-1 text-sm font-bold">{label}</h3>
      <div className="grid grid-cols-7 gap-1 text-center" role="group" aria-label={label} {...gridProps}>
        {WEEKDAYS.map((w, i) => (
          <span key={i} aria-hidden className="text-2xs font-semibold text-muted-foreground">
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`b${i}`} aria-hidden />
        ))}
        {days.map((d) => cell(d))}
      </div>
    </div>
  );
}

/**
 * Add a month before or after the calendar (Mike's 12/12 ask: Dec '26 or May '27 too). Six months
 * show at most (what the database holds); then the far end drops off, so the calendar moves along.
 */
function MonthStep({ poll, side, busy, onWindow }: { poll: DatePoll; side: "earlier" | "later"; busy: boolean; onWindow: (from: string, to: string) => void }) {
  const months = monthsOf(poll);
  const now = monthOf(todayIso());
  const next = side === "earlier" ? prevMonth(months[0]) : nextMonth(months[months.length - 1]);
  if (side === "earlier" && next < now) return null;
  const grown = side === "earlier" ? [next, ...months] : [...months, next];
  // Past six, the far end drops off.
  const kept = grown.length > MAX_MONTHS ? (side === "earlier" ? grown.slice(0, MAX_MONTHS) : grown.slice(-MAX_MONTHS)) : grown;
  const w = windowForMonths(kept);
  const label = `${MONTHS[Number(next.slice(5)) - 1]} ${next.slice(0, 4)}`;
  return (
    <div className={`flex ${side === "earlier" ? "mt-3 justify-start" : "mt-3 justify-end"}`}>
      <Button size="sm" variant="glass" disabled={busy} onClick={() => onWindow(w.from, w.to)} data-testid={`month-${side}`}>
        {side === "earlier" ? <ChevronLeft /> : null}
        {side === "earlier" ? `Show ${label}` : `Show ${label}`}
        {side === "later" ? <ChevronRight /> : null}
      </Button>
    </div>
  );
}

/** What the calendar's colors mean. */
function HeatLegend() {
  const sw = (cls: string, label: string) => (
    <span className="inline-flex items-center gap-1">
      <span aria-hidden className={`inline-block size-3.5 rounded ${cls}`} /> {label}
    </span>
  );
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground" data-testid="heat-legend">
      {sw("bg-[#d5e5dd]", "a few")}
      {sw("bg-[#9fc2b3]", "half")}
      {sw("bg-[#4a7a66]", "most")}
      {sw("bg-[#2f5a49]", "everyone")}
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="grid size-3.5 place-items-center rounded-full bg-[#c08a2e] text-white">
          <Check className="size-2.5" strokeWidth={4} />
        </span>
        your days
      </span>
    </p>
  );
}

/** The special days in the window, under a calendar. */
function SpecialDays({ poll }: { poll: Pick<DatePoll, "from_day" | "to_day"> }) {
  const special = [...specialDays(poll.from_day, poll.to_day)];
  if (!special.length) return null;
  return (
    <p className="mt-2 text-xs text-muted-foreground" data-testid="special-days">
      <span className="mr-1 inline-block size-1.5 rounded-full bg-gold-dark align-middle" aria-hidden /> {special.map(([d, l]) => `${shortDay(d)} ${l.join(", ")}`).join(" · ")}
    </p>
  );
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
  onWindow,
}: {
  trip: Trip;
  poll: DatePoll;
  bundle: LogisticsBundle;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onDays: (days: string[]) => Promise<void>;
  onUse: (s: { start: string; end: string }) => Promise<void>;
  onChange: () => void;
  onClear: () => Promise<void>;
  /** Owners: show a month earlier or later (12/12). Everyone's days are kept. */
  onWindow?: (from: string, to: string) => Promise<void>;
}) {
  const people = travelers.map((t) => t.id);
  const mine = bundle.answers.find((a) => a.traveler_id === meId);
  // Your taps show at once; they're saved a moment after the last one.
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const myDays = useMemo(() => draft ?? new Set(mine?.days ?? []), [draft, mine]);
  const [peek, setPeek] = useState<string | null>(null);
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
    [bundle.answers, meId, draft, mine, trip.id, myDays],
  );
  const answered = new Set(answers.filter((a) => people.includes(a.traveler_id)).map((a) => a.traveler_id));
  const waiting = travelers.filter((t) => !answered.has(t.id));
  const counts = useMemo(() => dayCounts(poll, answers, people), [poll, answers, people]);

  const save = (next: Set<string>) => {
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

  return (
    <div className="mt-1">
      <p className="text-xs text-muted-foreground">
        {(() => {
          const ms = monthsOf(poll);
          const name = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
          return ms.length === 1 ? name(ms[0]) : `${name(ms[0])} to ${name(ms[ms.length - 1])}`;
        })()}{" "}
        · {answered.size} of {travelers.length} answered
        {waiting.length > 0 && waiting.length <= 6 ? `, waiting on ${names(waiting.map((t) => t.id), travelers, meId)}` : ""}
      </p>

      {/* One calendar (Mike's 12/12 call, after WhenWorks): the group's heat map, and the days you tap or drag are yours. */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">{meId ? "Tap or drag across every day you can go" : "Who's free, day by day"}</p>
        {saved && (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {saved === "saving" ? "Saving…" : "Saved"}
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {meId ? "Pick as many days and stretches as you like; tap again to unselect. " : ""}Darker green means more people are free; the number is how many.
      </p>
      <HeatLegend />
      {onWindow && <MonthStep poll={poll} side="earlier" busy={busy} onWindow={(f, t) => run(() => onWindow(f, t))} />}
      <MarkCalendar poll={poll} myDays={myDays} counts={counts} total={travelers.length} onChange={meId ? save : undefined} onPeek={setPeek} />
      {onWindow && <MonthStep poll={poll} side="later" busy={busy} onWindow={(f, t) => run(() => onWindow(f, t))} />}
      <SpecialDays poll={poll} />
      {peek && (
        <p className="mt-2 rounded-xl bg-white/60 p-2.5 text-sm" data-testid="who-free">
          <b>{longDay(peek)}:</b> {counts.get(peek)?.length ? `${names(counts.get(peek) ?? [], travelers, meId)} can go.` : "nobody has said they can go yet."}
        </p>
      )}
      {meId && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm">{myDays.size ? `${myDays.size} day${myDays.size === 1 ? "" : "s"} marked` : "No days marked yet"}</span>
          <Button size="sm" variant="glass" disabled={busy} onClick={() => save(new Set())}>
            {myDays.size ? "Clear my days" : "I can't make any of these"}
          </Button>
        </div>
      )}
      <GroupResults poll={poll} answers={answers} travelers={travelers} meId={meId} trip={trip} canEdit={canEdit} busy={busy} calendar={false} onUse={(s) => run(() => onUse(s))} />

      {canEdit && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-foreground/10 pt-3">
          <Button size="sm" variant="ghost" onClick={onChange}>
            <Pencil /> Change the months
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => run(onClear)}
          >
            Stop asking
          </Button>
        </div>
      )}
      <Alert>{error}</Alert>
    </div>
  );
}

/**
 * Your days, on every month of the window. Tap a day to switch it; press and drag across days to
 * set them all the way the first one went (on a phone, a sideways drag selects and an up or down
 * swipe scrolls). Keyboard: Enter or Space on a day.
 */
function MarkCalendar({
  poll,
  myDays,
  counts,
  total,
  onChange,
  onPeek,
}: {
  poll: DatePoll;
  myDays: Set<string>;
  /** Who is free each day (yours included, as you tap). */
  counts: Map<string, string[]>;
  total: number;
  /** Missing: look only (no spot on the trip). */
  onChange?: (next: Set<string>) => void;
  onPeek?: (day: string) => void;
}) {
  const drag = useRef<{ from: string; on: boolean; base: Set<string>; moved: boolean } | null>(null);
  const [preview, setPreview] = useState<Set<string> | null>(null);
  const shown = preview ?? myDays;
  const inWindow = (d: string) => d >= poll.from_day && d <= poll.to_day;
  const special = useMemo(() => specialDays(poll.from_day, poll.to_day), [poll.from_day, poll.to_day]);

  const dayAt = (x: number, y: number) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-mark-day]")?.dataset.markDay ?? null;
  const spread = (to: string) => {
    const g = drag.current;
    if (!g) return;
    const next = new Set(g.base);
    for (const d of daySpan(g.from, to)) {
      if (!inWindow(d)) continue;
      if (g.on) next.add(d);
      else next.delete(d);
    }
    setPreview(next);
  };
  const end = (commit: boolean) => {
    const g = drag.current;
    drag.current = null;
    const next = preview;
    setPreview(null);
    if (commit && g && next) onChange?.(next);
  };

  return (
    <div
      className="mt-2 grid gap-4 select-none sm:grid-cols-2"
      data-testid="mark-calendar"
      onPointerMove={(e) => {
        if (!drag.current) return;
        const d = dayAt(e.clientX, e.clientY);
        if (d && (d !== drag.current.from || drag.current.moved)) {
          drag.current.moved = true;
          spread(d);
        }
      }}
      onPointerUp={() => end(true)}
      onPointerLeave={() => end(true)}
      onPointerCancel={() => end(false)}
    >
      {monthsOf(poll).map((m) => (
        <MonthGrid
          key={m}
          month={m}
          gridProps={{ style: { touchAction: "pan-y" } }}
          cell={(d) => {
            if (!inWindow(d)) return <span key={d} aria-hidden className="flex h-11 items-center justify-center text-sm text-foreground/25">{Number(d.slice(8))}</span>;
            const on = shown.has(d);
            const note = special.get(d);
            // Your own tap shows in the count at once.
            const base = counts.get(d) ?? [];
            const free = base.length + (on && !myDays.has(d) ? 1 : 0) - (!on && myDays.has(d) ? 1 : 0);
            return (
              <button
                key={d}
                type="button"
                data-day={d}
                data-mark-day={d}
                aria-pressed={on}
                title={note?.join(", ")}
                aria-label={`${longDay(d)}${note ? ` (${note.join(", ")})` : ""}: ${free} of ${total} free${on ? ", you're free" : ""}`}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  onPeek?.(d);
                  if (!onChange) return;
                  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
                  const base = new Set(myDays);
                  drag.current = { from: d, on: !base.has(d), base, moved: false };
                  spread(d);
                }}
                onClick={(e) => {
                  // A keyboard press (a pointer's tap was handled on the way down and up).
                  if (e.detail !== 0) return;
                  onPeek?.(d);
                  if (!onChange) return;
                  const next = new Set(myDays);
                  if (next.has(d)) next.delete(d);
                  else next.add(d);
                  onChange(next);
                }}
                className={`relative flex h-11 flex-col items-center justify-center rounded-lg text-sm font-semibold leading-none transition-colors ${heat(Math.max(0, free), total)} ${
                  on ? "ring-[3px] ring-inset ring-[#c08a2e]" : ""
                }`}
              >
                {Number(d.slice(8))}
                <span className="mt-0.5 text-2xs font-bold">{free > 0 ? free : ""}</span>
                {on && (
                  <span aria-hidden className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-[#c08a2e] text-white shadow">
                    <Check className="size-2.5" strokeWidth={4} />
                  </span>
                )}
                {note && <span aria-hidden className="absolute bottom-1 left-1 size-1.5 rounded-full bg-gold-dark" />}
              </button>
            );
          }}
        />
      ))}
    </div>
  );
}

/**
 * What the group's answers add up to (the friend's app's three views): the best stretches by how many
 * can go, the heat calendar (tap a first and last day to see who can make all of it), and each
 * person's days.
 */
function GroupResults({
  poll,
  answers,
  travelers,
  meId,
  trip,
  canEdit,
  busy,
  onUse,
  calendar = true,
}: {
  /** False under the one calendar you mark on (the poll); true on its own (a decided trip's answers). */
  calendar?: boolean;
  poll: DatePoll;
  answers: Availability[];
  travelers: Traveler[];
  meId: string | null;
  trip: Trip;
  canEdit: boolean;
  busy?: boolean;
  onUse?: (s: { start: string; end: string }) => void;
}) {
  const people = travelers.map((t) => t.id);
  const counts = useMemo(() => dayCounts(poll, answers, people), [poll, answers, people]);
  const tiers = useMemo(() => stretchTiers(poll, answers, people, poll.nights + 1), [poll, answers, people]);
  const special = useMemo(() => specialDays(poll.from_day, poll.to_day), [poll.from_day, poll.to_day]);
  const [range, setRange] = useState<[string, string | null] | null>(null);
  const answered = answers.filter((a) => people.includes(a.traveler_id));
  const isTrip = (s: { start: string; end: string }) => s.start === trip.start_date && s.end === trip.end_date;
  const use = async (s: { start: string; end: string }) => {
    const yes = await confirmFirst({
      title: `Set the trip to ${dateRange(s.start, s.end)}?`,
      body: "Its stops move with it, and the poll closes.",
      action: "Use these dates",
    });
    if (yes) onUse?.(s);
  };
  const tap = (d: string) => setRange(!range || range[1] ? [d, null] : d === range[0] ? null : [range[0], d]);
  const span = range ? daySpan(range[0], range[1] ?? range[0]) : [];
  const spanStart = span[0];
  const spanEnd = span[span.length - 1];
  const canAll = range ? answered.filter((a) => span.every((d) => a.days.includes(d))).map((a) => a.traveler_id) : [];

  const pickButton = (s: { start: string; end: string }, primary: boolean) =>
    isTrip(s) ? (
      <span className="inline-flex items-center gap-1 self-start rounded-full bg-white/70 px-2.5 py-1 text-xs font-semibold text-green-800 sm:self-auto">
        <Check className="size-3.5" /> The trip's dates
      </span>
    ) : (
      canEdit &&
      onUse && (
        <Button size="sm" variant={primary ? "primary" : "glass"} disabled={busy} onClick={() => use(s)}>
          Use these dates
        </Button>
      )
    );

  return (
    <div className="mt-3">
      <h3 className="font-display text-base font-bold">Best stretches</h3>
      <p className="text-xs text-muted-foreground">
        Runs of {poll.nights + 1}+ days where most of the group is free, longest first.
      </p>
      {tiers.length ? (
        <div className="mt-2 space-y-3" data-testid="best-stretches">
          {tiers.map((t, ti) => (
            <div key={t.count}>
              <h4 className="text-xs font-bold uppercase tracking-wide text-gold-dark">
                {t.count === t.of ? `All ${t.of} who answered are free` : `${t.count} of ${t.of} free`}
              </h4>
              <ul className="mt-1 space-y-1.5">
                {t.stretches.map((s, si) => (
                  <li key={`${s.start}-${s.end}`} className={`rounded-xl p-3 ${ti === 0 && si === 0 ? "bg-gold-light" : "bg-white/50"}`}>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">
                          {shortRange(s.start, s.end)} · {s.days} days{" "}
                          <span className="font-normal text-muted-foreground">
                            ({longDay(s.start).slice(0, 3)} to {longDay(s.end).slice(0, 3)}, {stretchNights(s)} nights)
                          </span>
                        </p>
                        <p className="text-xs">
                          <Check className="inline size-3 text-green-800" aria-label="Free" /> {names(s.can, travelers, meId)}
                          {s.cant.length > 0 && (
                            <>
                              {" "}
                              · <X className="inline size-3 text-destructive" aria-label="Not free" /> {names(s.cant, travelers, meId)}
                            </>
                          )}
                        </p>
                      </div>
                      {pickButton(s, ti === 0 && si === 0)}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 rounded-xl bg-white/50 p-3 text-sm">
          {answered.length === 0
            ? "No answers yet. Mark your days to be the first."
            : `No run of ${poll.nights + 1}+ days yet where most of the ${answered.length} who answered are free.`}
        </p>
      )}

      {calendar && (
        <>
      <h3 className="mt-4 font-display text-base font-bold">By date</h3>
      <p className="text-xs text-muted-foreground">
        Darker means more people free; the number is how many; a green ring means everyone. Tap a day to see who, then another to see who can make all of them.
      </p>
      <div className="mt-2 grid gap-4 sm:grid-cols-2" data-testid="group-calendar">
        {monthsOf(poll).map((m) => (
          <MonthGrid
            key={m}
            month={m}
            cell={(d) => {
              if (d < poll.from_day || d > poll.to_day) return <span key={d} aria-hidden />;
              const free = counts.get(d)?.length ?? 0;
              const everyone = free > 0 && free === travelers.length;
              const inRange = span.includes(d);
              const note = special.get(d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => tap(d)}
                  aria-pressed={inRange}
                  aria-label={`${longDay(d)}${note ? ` (${note.join(", ")})` : ""}: ${free} of ${travelers.length} free`}
                  title={note?.join(", ")}
                  data-group-day={d}
                  className={`relative flex h-11 flex-col items-center justify-center rounded-lg text-sm font-semibold leading-none transition-colors ${heat(free, travelers.length)} ${
                    everyone ? "ring-2 ring-inset ring-[#7fd1a4]" : ""
                  } ${inRange ? "outline-2 outline-offset-1 outline-primary" : ""}`}
                >
                  {Number(d.slice(8))}
                  <span className="mt-0.5 text-2xs font-bold">{free || ""}</span>
                  {note && <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-gold-dark" />}
                </button>
              );
            }}
          />
        ))}
      </div>
      <SpecialDays poll={poll} />
      {range && (
        <div className="mt-2 rounded-xl bg-white/60 p-3 text-sm" data-testid="who-free">
          {range[1] === null ? (
            <p>
              <b>{longDay(range[0])}:</b> {counts.get(range[0])?.length ? `${names(counts.get(range[0]) ?? [], travelers, meId)} can go.` : "nobody has said they can go."}{" "}
              <span className="text-muted-foreground">Tap a last day to see a stretch.</span>
            </p>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <p className="min-w-0 flex-1">
                <b>
                  {shortRange(spanStart, spanEnd)} ({span.length - 1} night{span.length === 2 ? "" : "s"}):
                </b>{" "}
                {canAll.length ? `${names(canAll, travelers, meId)} can make all of it` : "nobody can make all of it"}
                {canAll.length < answered.length ? ` · not ${names(answered.map((a) => a.traveler_id).filter((id) => !canAll.includes(id)), travelers, meId)}` : ""}.
              </p>
              {span.length > 1 && pickButton({ start: spanStart, end: spanEnd }, true)}
            </div>
          )}
        </div>
      )}

        </>
      )}
      <h3 className="mt-4 font-display text-base font-bold">By person</h3>
      <ul className="mt-1 space-y-1 text-sm" data-testid="by-person">
        {travelers.map((t) => {
          const a = answers.find((x) => x.traveler_id === t.id);
          return (
            <li key={t.id}>
              <b>{t.id === meId ? "You" : t.name}:</b>{" "}
              {!a ? (
                <span className="text-muted-foreground">hasn't answered</span>
              ) : a.days.length ? (
                toRuns(a.days)
                  .map(([x, y]) => shortRange(x, y))
                  .join(", ")
              ) : (
                <span className="text-muted-foreground">can't make any of it</span>
              )}
            </li>
          );
        })}
      </ul>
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
  // While the group is still picking dates, the shortest trip asked; after that, the trip's own nights.
  const nights = pollOpen(bundle.poll) ? bundle.poll.nights : Math.max(1, nightsBetween(trip.start_date, trip.end_date));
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
                onClick={async () => {
                  const yes = await confirmFirst({
                    title: `Make ${o.title} the trip's stay?`,
                    body: "It goes on the itinerary as Planned, for every night. TripTab doesn't book it with the site; that part is yours.",
                    action: "Book this one",
                  });
                  if (yes) run(() => onBook(o));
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
                  onClick={async () => {
                    const yes = await confirmFirst({
                      title: `Remove ${o.title}?`,
                      body: "Its votes and comments go too, and this can't be undone.",
                      action: "Remove place",
                      danger: true,
                    });
                    if (yes) run(() => onRemove(o));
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

// ---------------------------------------------------------------------------------------------
// The tab itself (Mike's ask, 12/12): Dates, Transit and Lodging as three rows, each a summary of
// what's settled or what's still open, opening a page with the full detail.

export type LogisticsPage = "dates" | "transit" | "lodging" | "actions";

const ROW_ICON: Record<LogisticsPage, typeof BedDouble> = { dates: CalendarRange, transit: Plane, lodging: BedDouble, actions: ListChecks };
// Actions (to-dos, local tips, packing) moved here from its own tab (Mike's call, 12/12), freeing the bottom bar for Explore.
const ROW_LABEL: Record<LogisticsPage, string> = { dates: "Dates", transit: "Transit", lodging: "Lodging", actions: "Actions" };

function StateChip({ state }: { state: RowState }) {
  if (state === "set")
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-2xs font-semibold text-green-900">
        <Check className="size-3" /> Set
      </span>
    );
  if (state === "you") return <span className="shrink-0 rounded-full bg-gold-light px-2 py-0.5 text-2xs font-semibold text-gold-dark">Needs you</span>;
  return <span className="shrink-0 rounded-full bg-white/70 px-2 py-0.5 text-2xs font-semibold text-muted-foreground">Open</span>;
}

export function LogisticsRows({ rows, onOpen }: { rows: { page: LogisticsPage; summary: RowSummary }[]; onOpen: (p: LogisticsPage) => void }) {
  return (
    <nav aria-label="Logistics" className="glass-card-solid overflow-hidden rounded-2xl" data-testid="logistics-rows">
      <ul className="divide-y divide-foreground/10">
        {rows.map(({ page, summary }) => {
          const Icon = ROW_ICON[page];
          return (
            <li key={page}>
              <button
                type="button"
                onClick={() => onOpen(page)}
                data-testid={`logistics-row-${page}`}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${summary.state === "you" ? "bg-gold-light text-gold-dark" : "bg-white/70 text-primary"}`}>
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="font-display text-base font-bold">{ROW_LABEL[page]}</span>
                    <StateChip state={summary.state} />
                  </span>
                  <span className={`block truncate text-sm ${summary.state === "you" ? "font-semibold" : ""}`}>{summary.line}</span>
                  {summary.detail && <span className="block truncate text-xs text-muted-foreground">{summary.detail}</span>}
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A Logistics page's top: back to the three rows, and its name. */
export function LogisticsBack({ page, onBack }: { page: LogisticsPage; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="glass" onClick={onBack} data-testid="logistics-back">
        <ChevronLeft /> Logistics
      </Button>
      <h2 className="sr-only">{ROW_LABEL[page]}</h2>
    </div>
  );
}

/** Where the group is staying: the stays on the itinerary, booked or planned. Tap one to open it. */
export function StaysCard({
  stays,
  travelers,
  itemPeople,
  meId,
  onOpen,
}: {
  stays: Item[];
  travelers: Traveler[];
  itemPeople: ItemPerson[];
  meId: string | null;
  onOpen: (i: Item) => void;
}) {
  return (
    <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="stays-title" data-testid="stays-card">
      <h2 id="stays-title" className="flex items-center gap-2 font-display text-lg font-bold">
        <BedDouble className="size-4 text-primary" /> Where you're staying
      </h2>
      <ul className="mt-2 space-y-2">
        {stays.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onOpen(s)} className="flex w-full items-start gap-3 rounded-xl bg-white/50 p-3 text-left hover:bg-white/70">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{s.title}</span>
                <span className="block text-sm">
                  {dateRange(s.day, s.end_day ?? s.day)} · {nightsBetween(s.day, s.end_day ?? s.day)} night{nightsBetween(s.day, s.end_day ?? s.day) === 1 ? "" : "s"}
                </span>
                {s.location && s.location !== s.title && <span className="block truncate text-xs text-muted-foreground">{s.location}</span>}
                <StayPeople stay={s} travelers={travelers} itemPeople={itemPeople} meId={meId} />
              </span>
              {s.status === "confirmed" ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900">
                  <Check className="size-3" /> Booked
                </span>
              ) : (
                <span className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 text-xs font-semibold">{STATUS_LABEL[s.status]}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "I'm done voting" (from the friend's app), and who has said so. */
export function DoneVoting({ bundle, travelers, meId, onDone }: { bundle: LogisticsBundle; travelers: Traveler[]; meId: string | null; onDone: (done: boolean) => Promise<void> }) {
  const { error, busy, run } = useRun();
  const done = bundle.done.filter((d) => travelers.some((t) => t.id === d.traveler_id));
  const mine = done.some((d) => d.traveler_id === meId);
  const waiting = travelers.filter((t) => !done.some((d) => d.traveler_id === t.id));
  return (
    <section className="glass-card-solid rounded-2xl p-4" data-testid="done-voting">
      {meId &&
        (mine ? (
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Check className="size-4 text-green-800" /> You're done voting. Thanks!
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => onDone(false))}>
              Undo
            </Button>
          </p>
        ) : (
          <Button className="w-full" disabled={busy} onClick={() => run(() => onDone(true))}>
            <Check /> I'm done voting
          </Button>
        ))}
      <p className="mt-2 text-xs text-muted-foreground">
        Done voting ({done.length} of {travelers.length}): {done.length ? names(done.map((d) => d.traveler_id), travelers, meId) : "no one yet"}
        {waiting.length > 0 && waiting.length <= 8 ? ` · waiting on ${names(waiting.map((t) => t.id), travelers, meId)}` : ""}
      </p>
      <Alert>{error}</Alert>
    </section>
  );
}

/** Who hasn't put a flight or transfer on the trip yet, with a button to add yours. */
export function TravelGaps({ missing, travelers, meId, onAdd }: { missing: string[]; travelers: Traveler[]; meId: string | null; onAdd?: () => void }) {
  const meMissing = meId ? missing.includes(meId) : false;
  return (
    <section className="glass-card-solid rounded-2xl p-4" data-testid="travel-gaps">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold">
        <Plane className="size-4 text-primary" /> Getting there
      </h2>
      <p className="mt-1 text-sm">
        {missing.length === 0
          ? `All ${travelers.length} have a flight or transfer on the trip.`
          : `${travelers.length - missing.length} of ${travelers.length} have added how they're getting there. Not yet: ${names(missing, travelers, meId)}.`}
      </p>
      {onAdd && (
        <Button size="sm" className="mt-3" variant={meMissing ? "primary" : "glass"} onClick={onAdd}>
          <Plus /> {meMissing ? "Add your flight" : "Add a flight or transfer"}
        </Button>
      )}
    </section>
  );
}

/** Who's staying at a place, as initials in each person's color (like the flights on Transit, 12/12). */
function StayPeople({ stay, travelers, itemPeople, meId }: { stay: Item; travelers: Traveler[]; itemPeople: ItemPerson[]; meId: string | null }) {
  const on = travelers.filter((t) => isGoing(stay, t.id, itemPeople));
  const name = (t: Traveler) => (t.id === meId ? "You" : t.name);
  const label = on.length ? `Staying: ${on.map(name).join(", ")}` : "Nobody on it yet";
  return (
    <span className="mt-2 flex flex-wrap items-center gap-1.5" role="img" aria-label={label} title={label} data-testid="stay-people">
      {on.map((t) => (
        <span
          key={t.id}
          title={name(t)}
          className="grid size-7 place-items-center rounded-full bg-[#efe6da] text-[11px] font-bold tracking-tight text-foreground"
          style={{ background: personTone(travelers.findIndex((x) => x.id === t.id)) ?? undefined }}
        >
          {initials(t.name)}
        </span>
      ))}
      {on.length === 0 && <span className="text-sm italic text-muted-foreground">Nobody on it yet</span>}
      {on.length > 0 && travelers.length > 1 && (
        <span className="ml-1 text-xs text-muted-foreground">{on.length === travelers.length ? "Everyone" : `${on.length} of ${travelers.length}`}</span>
      )}
    </span>
  );
}
