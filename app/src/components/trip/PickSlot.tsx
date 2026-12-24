import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Dialog } from "../ui";
import { longDay, PART_LABEL, PARTS, type DayPart, type Item, type ItemKind } from "../../lib/model";
import { weeks, type TimelineDay } from "../../lib/timeline";
import { useWide } from "../../lib/useWide";

export interface Slot {
  day: string;
  part: DayPart;
}

/**
 * Where an Explore idea goes, or where a plan moves (Mike's asks, 12/13): no day picked for you. Add opens the week, the
 * same days and parts as the itinerary's week view, with what's already planned in each slot, so
 * you can see where the idea fits and tap the slot. Days outside the stop are greyed out. No money
 * against days (Mike's 12/7 call); open slots stay open, as invitations. Desktop: days side by side.
 * Phone: the same week turned on its side (a row a day), so it fits without scrolling sideways.
 */
export function PickSlot({
  open,
  onClose,
  title,
  kind,
  days,
  pickable,
  initial,
  hint,
  onPick,
  skipId,
  heading,
  verb = "Add to",
  intro,
  startDay,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  kind: ItemKind;
  /** The whole trip, day by day, as the itinerary lays it out. */
  days: TimelineDay[];
  /** The days this idea can go on (the stop's days). */
  pickable: string[];
  /** An event on its date: already picked. Otherwise nothing is. */
  initial: Slot | null;
  /** "Best evening", from the idea. */
  hint?: string;
  onPick: (slot: Slot) => Promise<void> | void;
  /** Moving a plan that's already on (Mike's 12/13 ask, from the edit plan card): leave it out of its old slot. */
  skipId?: string;
  /** The pop-up's title; "Add <title>" by default. */
  heading?: string;
  /** The button's verb: "Add to" or "Move to". */
  verb?: string;
  intro?: string;
  /** The week to open on: the plan's own day when moving it. */
  startDay?: string;
}) {
  const wide = useWide();
  const can = useMemo(() => new Set(pickable), [pickable]);
  const all = weeks(days);
  const startWeek = Math.max(
    0,
    all.findIndex((w) => w.some((d) => d.date === (initial?.day ?? startDay ?? pickable[0]))),
  );
  const [w, setW] = useState(startWeek);
  const [chosen, setChosen] = useState<Slot | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const week = all[Math.min(w, all.length - 1)] ?? [];

  const add = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await onPick(chosen);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cell = (d: TimelineDay, part: DayPart, compact: boolean) => {
    const here = d.parts[part].filter((i) => i.id !== skipId);
    const ok = can.has(d.date);
    const on = chosen?.day === d.date && chosen.part === part;
    const label = `${PART_LABEL[part]} on ${d.chip.weekday} ${d.chip.date}${here.length ? `, with ${here.map((i) => i.title).join(", ")}` : ", open"}`;
    const inner = (
      <>
        {here.map((i: Item) => (
          <span key={i.id} className="item-card pointer-events-none !block !w-full !px-1.5 !py-1" data-kind={i.kind} data-status={i.status} title={i.title}>
            <span className="line-clamp-2 text-2xs font-medium leading-snug">{i.title}</span>
          </span>
        ))}
        {on && (
          <span className="item-card pointer-events-none !block !w-full !px-1.5 !py-1" data-kind={kind} data-status="suggested" data-testid="pick-ghost">
            <span className="line-clamp-2 text-2xs font-semibold leading-snug">{title}</span>
          </span>
        )}
        {!on && here.length === 0 && ok && <span className="text-2xs text-muted-foreground/70">Open</span>}
      </>
    );
    return ok ? (
      <button
        key={d.date + part}
        type="button"
        onClick={() => setChosen({ day: d.date, part })}
        aria-pressed={on}
        aria-label={label}
        data-testid="pick-slot"
        data-slot={`${d.date} ${part}`}
        className={`flex min-h-14 w-full min-w-0 flex-col items-stretch justify-start gap-1 rounded-xl p-1 text-left transition ${
          on ? "bg-primary/15 ring-2 ring-primary" : "hover:bg-white"
        } ${compact ? "" : "h-full"}`}
      >
        {inner}
      </button>
    ) : (
      <div key={d.date + part} className="flex min-h-14 min-w-0 flex-col gap-1 rounded-xl p-1 opacity-40" aria-hidden>
        {inner}
      </div>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={heading ?? `Add ${title}`}
      wide
      footer={
        <>
          {error && <p className="mr-auto self-center text-xs font-semibold text-red-300">{error}</p>}
          <Button variant="ghost" onClick={onClose} className="!text-white">
            Cancel
          </Button>
          <Button disabled={!chosen || busy} onClick={() => void add()} data-testid="pick-add">
            <Check /> {chosen ? `${verb} ${longDay(chosen.day).replace(/^(\w+), /, "$1 ")}, ${PART_LABEL[chosen.part].toLowerCase()}` : "Pick a day"}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-white/80">
        {intro ?? `Tap where it fits. It goes on the itinerary as Suggested${hint ? ` (${hint.charAt(0).toLowerCase()}${hint.slice(1)})` : ""}.`}
      </p>
      {all.length > 1 && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <button type="button" onClick={() => setW(Math.max(0, w - 1))} disabled={w === 0} className="grid size-10 place-items-center rounded-full bg-white/10 text-white disabled:opacity-30" aria-label="Previous week">
            <ChevronLeft className="size-4" />
          </button>
          <p className="font-display text-sm font-semibold text-white" data-testid="pick-week">
            {week[0]?.chip.weekday} {week[0]?.chip.date} to {week[week.length - 1]?.chip.weekday} {week[week.length - 1]?.chip.date}
          </p>
          <button
            type="button"
            onClick={() => setW(Math.min(all.length - 1, w + 1))}
            disabled={w >= all.length - 1}
            className="grid size-10 place-items-center rounded-full bg-white/10 text-white disabled:opacity-30"
            aria-label="Next week"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
      <div className="rounded-2xl bg-[#f7f4ef] p-1.5 text-foreground" data-testid="pick-week-grid">
        {wide ? (
          <div className="grid gap-x-0.5" style={{ gridTemplateColumns: `64px repeat(${week.length}, minmax(0, 1fr))` }}>
            <div />
            {week.map((d) => (
              <div key={d.date} className={`min-w-0 px-1 py-1.5 text-center ${can.has(d.date) ? "" : "opacity-40"}`}>
                <p className="font-display text-xs font-bold">{d.chip.weekday}</p>
                <p className="text-sm font-semibold">{d.chip.date}</p>
                <p className="truncate text-2xs text-muted-foreground">{d.title}</p>
              </div>
            ))}
            {PARTS.map((part) => (
              <div key={part} className="contents">
                <div className="label-luxury border-t border-stone-300/70 px-1.5 pt-2.5">{PART_LABEL[part]}</div>
                {week.map((d) => (
                  <div key={d.date} className="min-w-0 border-t border-stone-300/70 py-0.5">
                    {cell(d, part, false)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-x-0.5" style={{ gridTemplateColumns: `52px repeat(${PARTS.length}, minmax(0, 1fr))` }}>
            <div />
            {PARTS.map((part) => (
              <p key={part} className="label-luxury truncate px-1 py-1.5 text-center !text-[11px] !tracking-normal">
                {PART_LABEL[part]}
              </p>
            ))}
            {week.map((d) => (
              <div key={d.date} className="contents">
                <div className={`border-t border-stone-300/70 px-1 pt-2 ${can.has(d.date) ? "" : "opacity-40"}`}>
                  <p className="font-display text-xs font-bold">{d.chip.weekday}</p>
                  <p className="text-xs font-semibold">{d.chip.date}</p>
                </div>
                {PARTS.map((part) => (
                  <div key={part} className="min-w-0 border-t border-stone-300/70 py-0.5">
                    {cell(d, part, true)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
