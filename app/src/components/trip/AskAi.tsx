import { useEffect, useRef, useState } from "react";
import { CalendarCheck, ExternalLink, History, MapPin, Plus, Send, Wand2 } from "lucide-react";
import { Button, DarkField, Dialog } from "../ui";
import { askAi, clearAskTurns, myAskTurns, saveAskTurn, type AskOption, type AskTurn } from "../../lib/api";
import { askQueue } from "../../lib/askQueue";
import { dueDayOk, longDay, PART_LABEL, PARTS, tripDays, type DayPart, type Traveler, type Trip } from "../../lib/model";
import { mapsLink } from "../../lib/maps";
import { BookTable } from "./BookTable";
import { GoogleStars } from "./GoogleStars";

export interface AskPick {
  option: AskOption;
  day: string;
  part: DayPart;
  /** "Add Book <place> to Actions", with who and by when (T10). */
  reservation: { assignee: string | null; due: string | null } | null;
}

interface Turn {
  request: string;
  refine: boolean;
  options: AskOption[];
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "the web";
  }
};

/**
 * Ask AI (T10, Mike's C59, C60 and C64; the 11/24 pod's version): ask for ideas and get three option
 * cards (or as many as asked for), each with why it fits, a price range, the best time, whether to book
 * ahead, the place on Google Maps and the page it was found on. Refine your request under the cards
 * sends the ask again ("cheaper", "Italian instead"); new cards come in under the earlier ones. Add
 * puts an option on the trip as Suggested on the day and part picked. The conversation is kept for the
 * person who asked and nobody else (C60).
 */
export function AskAiDialog({
  open,
  trip,
  travelers,
  meId,
  emptySlots,
  initialRequest,
  autoAsk = false,
  onClose,
  onAdd,
  onFillSlots,
}: {
  open: boolean;
  trip: Trip;
  travelers: Traveler[];
  meId: string | null;
  /** The trip's empty slots, "YYYY-MM-DD part", to pre-pick a day and part for each option. */
  emptySlots: string[];
  initialRequest?: string;
  /** Sends initialRequest as soon as the sheet opens (See alternatives on a plan, 12/7). */
  autoAsk?: boolean;
  onClose: () => void;
  onAdd: (pick: AskPick) => Promise<void>;
  /** The older Plan with AI: ideas for every empty slot at once. */
  onFillSlots?: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Ask AI">
      {open && <AskPanel {...{ trip, travelers, meId, emptySlots, initialRequest, autoAsk, onAdd, onFillSlots }} />}
    </Dialog>
  );
}

function AskPanel({
  trip,
  travelers,
  meId,
  emptySlots,
  initialRequest,
  autoAsk = false,
  onAdd,
  onFillSlots,
}: {
  trip: Trip;
  travelers: Traveler[];
  meId: string | null;
  emptySlots: string[];
  initialRequest?: string;
  autoAsk?: boolean;
  onAdd: (pick: AskPick) => Promise<void>;
  onFillSlots?: () => void;
}) {
  const [request, setRequest] = useState(initialRequest ?? "");
  const [count, setCount] = useState(3);
  const [useTastes, setUseTastes] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thread, setThread] = useState<string>(() => crypto.randomUUID());
  const [refine, setRefine] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tastesNote, setTastesNote] = useState<string | null>(null);
  const [added, setAdded] = useState<Record<string, true>>({});

  // Your earlier asks on this trip (kept for you alone, C60). Reopening starts a new ask; the history
  // button lists the earlier ones to open again (Mike's 12/6 session: a reopened sheet stuck on the last
  // ask, and New ask was hard to find).
  const [past, setPast] = useState<AskTurn[]>([]);
  const [showPast, setShowPast] = useState(false);
  const loadPast = () =>
    myAskTurns(trip.id).then((rows) => {
      if (rows) setPast(rows);
    });
  useEffect(() => {
    loadPast();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);
  // One save at a time, in the order asked: Past asks shows a conversation under its first saved turn.
  const [saves] = useState(() =>
    askQueue((t: { id: string; threadId: string; request: string; options: AskOption[] }) => saveAskTurn(trip.id, t.id, t.threadId, t.request, t.options)),
  );
  const [unsaved, setUnsaved] = useState(false);
  const threads = [...new Set(past.map((r) => r.thread_id))]
    .map((id) => past.filter((r) => r.thread_id === id))
    .sort((a, b) => b[0].created_at.localeCompare(a[0].created_at));
  const openThread = (rows: AskTurn[]) => {
    setThread(rows[0].thread_id);
    setRequest(rows[0].request);
    setTurns(rows.map((r, i) => ({ request: r.request, refine: i > 0, options: r.options })));
    setAdded({});
    setError(null);
    setTastesNote(null);
    setShowPast(false);
  };
  const newAsk = () => {
    setTurns([]);
    setRequest("");
    setRefine("");
    setAdded({});
    setError(null);
    setTastesNote(null);
    setThread(crypto.randomUUID());
    setShowPast(false);
  };

  const ask = async (refineText: string | null) => {
    const base = turns.length && refineText != null ? turns[0].request : request.trim();
    if (!base) return;
    setBusy(true);
    setError(null);
    try {
      const refinements = refineText != null ? [...turns.slice(1).map((t) => t.request), refineText] : [];
      const shown = refineText != null ? turns.flatMap((t) => t.options.map((o) => `${o.title}${o.price_level ? ` (${o.price_level})` : ""}`)) : [];
      const r = await askAi(trip.id, base, refinements, shown, count, useTastes);
      setTastesNote(
        !useTastes ? null : r.tastes_used ? `Using ${r.taste_answers} people's preferences.` : "Preferences count once 3 people on the trip have answered.",
      );
      const turn = { request: refineText ?? base, refine: refineText != null, options: r.options };
      const id = refineText != null ? thread : crypto.randomUUID();
      if (refineText == null) setThread(id);
      setTurns((all) => (refineText != null ? [...all, turn] : [turn]));
      setRefine("");
      saves.add({ id: crypto.randomUUID(), threadId: id, request: turn.request, options: r.options }).then((all) => {
        setUnsaved(!all);
        loadPast();
      });
      if (!r.options.length) setError(r.note ?? "No options came back for that. Try saying it another way.");
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  // See alternatives asks right away, once (a second effect run in dev must not ask twice).
  const autoAsked = useRef(false);
  useEffect(() => {
    if (!autoAsk || autoAsked.current || !initialRequest?.trim()) return;
    autoAsked.current = true;
    ask(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAsk]);

  return (
    <div className="space-y-3 text-white" data-testid="ask-ai">
      {threads.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {turns.length > 0 && (
            <button type="button" onClick={newAsk} className="flex min-h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/5 px-3 text-sm hover:bg-white/15">
              <Wand2 className="size-4" aria-hidden /> New ask
            </button>
          )}
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((v) => !v)}
            className="flex min-h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/5 px-3 text-sm hover:bg-white/15"
          >
            <History className="size-4" aria-hidden /> Past asks ({threads.length})
          </button>
        </div>
      )}
      {showPast && (
        <section aria-label="Past asks" className="space-y-1.5 rounded-2xl border border-white/15 bg-white/5 p-2" data-testid="past-asks">
          <ul className="space-y-1">
            {threads.map((rows) => (
              <li key={rows[0].thread_id}>
                <button
                  type="button"
                  onClick={() => openThread(rows)}
                  className={`w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-white/10 ${rows[0].thread_id === thread && turns.length ? "bg-white/10" : ""}`}
                >
                  <span className="block truncate font-semibold">{rows[0].request}</span>
                  <span className="block text-xs text-white/65">
                    {new Date(rows[0].created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} ·{" "}
                    {rows.reduce((n, r) => n + r.options.length, 0)} ideas{rows.length > 1 ? `, refined ${rows.length - 1}x` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="min-h-9 px-3 text-xs text-white/70 underline underline-offset-4"
            onClick={async () => {
              await saves.clear();
              await clearAskTurns(trip.id).catch(() => {});
              setUnsaved(false);
              setPast([]);
              newAsk();
            }}
          >
            Clear my past asks
          </button>
        </section>
      )}
      {turns.length === 0 && (
        <>
          <DarkField label="What would you like ideas for?">
            <textarea
              className="field-dark min-h-20"
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              placeholder="A fondue dinner in Chamonix, a rainy-day museum in Barcelona..."
              aria-label="What would you like ideas for?"
              maxLength={600}
            />
          </DarkField>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              Options
              <select className="field-dark !h-9 !w-16 !py-0" value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many options">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-9 items-center gap-2">
              <input type="checkbox" className="size-5 accent-primary" checked={useTastes} onChange={(e) => setUseTastes(e.target.checked)} />
              Consider group preferences
            </label>
          </div>
          <Button type="button" disabled={busy || !request.trim()} onClick={() => ask(null)}>
            <Wand2 /> {busy ? "Asking..." : "Ask"}
          </Button>
          {onFillSlots && (
            <button type="button" onClick={onFillSlots} className="block text-sm text-white/80 underline underline-offset-4">
              Or fill every empty slot with ideas at once
            </button>
          )}
        </>
      )}

      {turns.map((t, ti) => (
        <section key={ti} aria-label={t.refine ? `Refined: ${t.request}` : `Asked: ${t.request}`} className="space-y-2">
          <p className="text-sm text-white/70">
            {t.refine ? "Refined: " : "You asked: "}
            <span className="font-semibold text-white">{t.request}</span>
          </p>
          <ul className="space-y-2" data-testid="ask-options">
            {t.options.map((o, oi) => (
              <OptionCard
                key={`${ti}-${oi}`}
                option={o}
                trip={trip}
                travelers={travelers}
                meId={meId}
                emptySlots={emptySlots}
                added={Boolean(added[`${ti}-${oi}`])}
                onAdd={async (pick) => {
                  await onAdd(pick);
                  setAdded((a) => ({ ...a, [`${ti}-${oi}`]: true }));
                }}
              />
            ))}
          </ul>
        </section>
      ))}

      {turns.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-white/15 bg-white/5 p-3">
          <DarkField label="Refine your request">
            <div className="flex gap-2">
              <input
                className="field-dark min-w-0 flex-1"
                value={refine}
                onChange={(e) => setRefine(e.target.value)}
                placeholder="Cheaper, Italian instead, closer to the chalet..."
                aria-label="Refine your request"
                maxLength={600}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && refine.trim()) {
                    e.preventDefault();
                    ask(refine.trim());
                  }
                }}
              />
              <Button type="button" disabled={busy || !refine.trim()} onClick={() => ask(refine.trim())} aria-label="Refine">
                <Send />
              </Button>
            </div>
          </DarkField>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/70">
            <label className="flex min-h-9 items-center gap-2">
              <input type="checkbox" className="size-5 accent-primary" checked={useTastes} onChange={(e) => setUseTastes(e.target.checked)} />
              Consider group preferences
            </label>
            <button type="button" className="min-h-9 underline underline-offset-4" onClick={newAsk}>
              New ask
            </button>
          </div>
          {busy && <p className="text-sm text-white/80">Asking...</p>}
        </div>
      )}
      {unsaved && (
        <p role="status" className="text-xs text-white/70" data-testid="ask-unsaved">
          This conversation isn't in Past asks yet. We'll try again with your next ask.
        </p>
      )}
      {tastesNote && <p className="text-xs text-white/70" data-testid="tastes-note">{tastesNote}</p>}
      {error && (
        <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
      <p className="text-xs text-white/60">Your asks are kept for you alone. What you add goes on the trip as Suggested, for everyone to see and vote on.</p>
    </div>
  );
}

function OptionCard({
  option: o,
  trip,
  travelers,
  meId,
  emptySlots,
  added,
  onAdd,
}: {
  option: AskOption;
  trip: Trip;
  travelers: Traveler[];
  meId: string | null;
  emptySlots: string[];
  added: boolean;
  onAdd: (pick: AskPick) => Promise<void>;
}) {
  // An empty slot in its best part, else the first empty slot, else the trip's first day.
  const firstFit = emptySlots.find((s) => s.endsWith(` ${o.best_part}`)) ?? emptySlots[0] ?? `${trip.start_date} ${o.best_part}`;
  const [day, setDay] = useState(firstFit.slice(0, 10));
  const [part, setPart] = useState<DayPart>(o.best_part);
  const [book, setBook] = useState(o.needs_reservation);
  const [assignee, setAssignee] = useState(meId ?? "");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const days = tripDays(trip.start_date, trip.end_date);

  return (
    <li className="rounded-2xl border border-white/15 bg-white/5 p-3" data-testid="ask-option">
      <p className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-display text-lg font-semibold">{o.title}</span>
        {o.price_level && <span className="text-sm font-semibold text-amber-200" aria-label={`Price ${o.price_level}`}>{o.price_level}</span>}
      </p>
      {o.description && <p className="text-sm text-white/85">{o.description}</p>}
      {o.why && <p className="mt-1 text-xs text-white/75">Why: {o.why}</p>}
      <p className="mt-1 text-xs text-white/75">
        Best {PART_LABEL[o.best_part].toLowerCase()}
        {o.best_time ? `, ${o.best_time}` : ""}
        {o.needs_reservation ? " · book ahead" : ""}
      </p>
      <GoogleStars place={o.google} />
      <a href={mapsLink(o.title, o.location, o.google?.maps_uri)} target="_blank" rel="noreferrer" data-testid="maps-link" className="mt-1 flex max-w-full items-center gap-1 text-sm font-semibold text-white underline underline-offset-2">
        <MapPin className="size-3.5 shrink-0" />
        <span className="truncate">Open in Google Maps</span>
      </a>
      {o.kind === "meal" && <BookTable name={o.title} location={o.location} />}
      <a href={o.source_url} target="_blank" rel="noreferrer" className="flex w-fit max-w-full items-center gap-1 text-xs text-amber-200 underline underline-offset-2">
        <ExternalLink className="size-3 shrink-0" />
        <span className="truncate">Found on {hostOf(o.source_url)}</span>
      </a>
      {added ? (
        <p className="mt-2 flex items-center gap-1 text-sm font-semibold text-green-200">
          <CalendarCheck className="size-4" /> Added as Suggested
        </p>
      ) : (
        // One tap adds it (Mike's 12/6 session: a lone Add that only opened these read as done). The day
        // and part start on an empty slot that fits; change them first if you like.
        <div className="mt-2 space-y-2" role="group" aria-label={`Add ${o.title}`}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <select className="field-dark !h-10 !py-0 text-sm" value={day} onChange={(e) => setDay(e.target.value)} aria-label={`Day for ${o.title}`}>
              {days.map((d) => (
                <option key={d} value={d}>
                  {longDay(d)}
                </option>
              ))}
            </select>
            <select className="field-dark !h-10 !w-28 !py-0 text-sm" value={part} onChange={(e) => setPart(e.target.value as DayPart)} aria-label={`Part of the day for ${o.title}`}>
              {PARTS.map((p) => (
                <option key={p} value={p}>
                  {PART_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
          {o.needs_reservation && (
            <div className="space-y-2 rounded-xl bg-white/5 p-2">
              <label className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-primary" checked={book} onChange={(e) => setBook(e.target.checked)} />
                Add "Book {o.title}" to Actions
              </label>
              {book && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select className="field-dark !h-10 !py-0 text-sm" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Who books it">
                    <option value="">Nobody yet</option>
                    {travelers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.id === meId ? " (you)" : ""}
                      </option>
                    ))}
                  </select>
                  <input type="date" className="field-dark !h-10 text-sm" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Book by" />
                </div>
              )}
            </div>
          )}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onAdd({
                  option: o,
                  day,
                  part,
                  reservation: o.needs_reservation && book ? { assignee: assignee || null, due: due && dueDayOk(due, trip.end_date) ? due : null } : null,
                });
              } finally {
                setBusy(false);
              }
            }}
          >
            <Plus /> Add as Suggested
          </Button>
        </div>
      )}
    </li>
  );
}
