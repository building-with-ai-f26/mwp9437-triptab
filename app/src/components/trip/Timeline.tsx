import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { BedDouble, Bus, Check, ChevronDown, CornerDownRight, MapPin, Palmtree, Plane, Plus, Sparkles, ThumbsUp, UtensilsCrossed, type LucideIcon } from "lucide-react";
import {
  clock,
  dayChip,
  longDay,
  PART_LABEL,
  PARTS,
  priceLabel,
  STATUS_LABEL,
  type DayPart,
  type Item,
  type ItemKind,
} from "../../lib/model";
import { dayLayout, type Placement, type Run, type Segment, type TimelineDay, type StayOnDay } from "../../lib/timeline";
import { canDrag, chipId, foldId, justDropped, slotId, quietPress } from "../../lib/move";
import type { GoingBadge } from "../../lib/initials";
import { nowSlot } from "../../lib/nowSlot";
import type { TripDayWeather } from "../../lib/weather";
import { WeatherChip } from "./Weather";

export const KIND_ICON: Record<ItemKind, LucideIcon> = {
  activity: Palmtree,
  meal: UtensilsCrossed,
  transport: Bus,
  flight: Plane,
  stay: BedDouble,
};

export interface TimelineActions {
  canEdit: boolean;
  /** T7: a plan's payment schedule, "1 of 2 paid · next due Dec 11", for the stay row (other cards use note). */
  schedule?: (item: Item) => string | null;
  onAdd: (day: string, part: DayPart, kind?: ItemKind) => void;
  onOpen: (item: Item) => void;
  /** Exact price for a confirmed item, when it has one (Build 3). */
  exactCents?: (item: Item) => number | null;
  /** Its cost is in (a bill, or everyone's own line): the green $ check (C21: Confirmed alone is a plain check). */
  paid?: (item: Item) => boolean;
  /** Whether the viewer has opted out of this item (Build 3). */
  isOut?: (item: Item) => boolean;
  /** A short line on the card: "Your share $40", or "3 of 4 in" (Build 3). */
  note?: (item: Item) => string | null;
  /** Who's on a flight or transfer, and whether that's the whole group: on an overnight one, they need no bed. */
  aboard?: (item: Item) => { names: string[]; everyone: boolean };
  /** Who's in, as initials on the card, or Everyone (Mike's 11/19 review); null on a trip of one. */
  going?: (item: Item) => GoingBadge | null;
  /** Thumbs up on a Suggested plan: how many, and whether yours is one (11/23 review, item 7). Null hides it. */
  votes?: (item: Item) => { count: number; mine: boolean } | null;
  /** On a Suggested plan: "Suggested by Jordan", or "AI idea, kept by you". */
  suggestedBy?: (item: Item) => string | null;
  /** An open part of a day: ask AI for ideas to fill it (gaps are invitations, Mike's 12/7 call). */
  onAsk?: (day: string, part: DayPart) => void;
  /** Each person's own color, the same everywhere they appear (12/7). */
  colorOf?: (personId: string) => string | null;
  /** Drag and drop (Owners, Day by day view): move a plan to a day and part. */
  onMove?: (item: Item, day: string, part: DayPart) => void;
}

/** Opens a plan, unless the tap was the end of a drag. */
const open = (actions: TimelineActions, item: Item) => {
  if (!justDropped()) actions.onOpen(item);
};

/** "Everyone's on it" covers tonight: no prompt for a stay. */
const nightCovered = (overnight: Item[], actions: TimelineActions): boolean =>
  overnight.some((i) => actions.aboard?.(i).everyone);

/** Which parts of a day hold a plan; a plan running on into a part fills it too. */
export function filledParts(day: TimelineDay): Record<DayPart, boolean> {
  return Object.fromEntries(PARTS.map((p) => [p, day.parts[p].length > 0])) as Record<DayPart, boolean>;
}

/** How many plans start on this day (a plan running on from yesterday isn't counted again). */
export function plansOn(day: TimelineDay): number {
  const ids = new Set<string>();
  for (const p of PARTS) for (const i of day.parts[p]) if (day.placed[p][i.id]?.first ?? true) ids.add(i.id);
  return ids.size;
}

/** "3 plans · evening and night open": what a day holds, in words, with no money (Mike's 12/7 call). */
export function daySummary(day: TimelineDay): string {
  const n = plansOn(day);
  const filled = filledParts(day);
  const open = PARTS.filter((p) => !filled[p]).map((p) => PART_LABEL[p].toLowerCase());
  const plans = n === 0 ? "Nothing planned yet" : `${n} ${n === 1 ? "plan" : "plans"}`;
  if (n === 0) return plans;
  if (open.length === 0) return `${plans} · every part planned`;
  const list = open.length === 1 ? open[0] : `${open.slice(0, -1).join(", ")} and ${open[open.length - 1]}`;
  return `${plans} · ${list} open`;
}

/** The time of day, as a tone on the rail: warm morning, through dusk, to indigo night. */
const PART_TONE: Record<DayPart, string> = {
  morning: "var(--color-primary)",
  day: "color-mix(in oklab, var(--color-primary) 45%, var(--color-rose))",
  evening: "var(--color-rose)",
  night: "var(--color-indigo)",
};

/**
 * The trip strip: sticky, horizontally scrolling day chips, "Thu" over "2/5", grouped under the
 * stop the group is at, with four dots for the parts of each day, filled where something's
 * planned. The gaps in the whole trip show at a glance (12/7).
 */
export function DayChips({ days, active, onPick }: { days: TimelineDay[]; active: string | null; onPick: (d: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Sideways only: scrollIntoView also moves the page, which cut short a jump to a day from the
    // cards above the strip (12/24).
    const strip = ref.current;
    const el = strip?.querySelector<HTMLElement>(`[data-day="${active}"]`);
    if (!strip || !el) return;
    const chip = el.getBoundingClientRect();
    const box = strip.getBoundingClientRect();
    if (chip.left < box.left) strip.scrollLeft -= box.left - chip.left + 16;
    else if (chip.right > box.right) strip.scrollLeft += chip.right - box.right + 16;
  }, [active]);
  // Consecutive days at the same stop sit together under its name.
  const groups: { title: string; days: TimelineDay[] }[] = [];
  for (const d of days) {
    const last = groups[groups.length - 1];
    if (last && last.title === d.title) last.days.push(d);
    else groups.push({ title: d.title, days: [d] });
  }

  return (
    // The glass stays put on the nav; the days scroll sideways inside it.
    <nav aria-label="Days" className="liquid sticky top-14 z-30 -mx-4 border-x-0 border-t-0 sm:top-16 sm:mx-0 sm:border sm:[--glass-r:1rem] lg:top-28">
      <div ref={ref} className="flex gap-4 overflow-x-auto px-4 pb-2 pt-1.5 sm:gap-5 sm:px-3">
      {groups.map((g, gi) => (
        <div key={`${g.title}-${gi}`} className="flex shrink-0 flex-col gap-1">
          <span className="truncate px-1 text-xs font-semibold text-foreground">{g.title || "\u00a0"}</span>
          <div className="flex gap-1.5">
            {g.days.map((d) => (
              <DayChip key={d.date} day={d} on={d.date === active} onPick={onPick} />
            ))}
          </div>
        </div>
      ))}
      </div>
    </nav>
  );
}

function DayChip({ day, on, onPick }: { day: TimelineDay; on: boolean; onPick: (d: string) => void }) {
  // A drop target while a plan is dragged: drop it here to move it to this day.
  const { setNodeRef, isOver } = useDroppable({ id: chipId(day.date) });
  const filled = filledParts(day);
  return (
    <button
      ref={setNodeRef}
      data-day={day.date}
      data-over={isOver || undefined}
      onClick={() => onPick(day.date)}
      aria-current={on ? "date" : undefined}
      // Opens with the words on the chip, so "Tap Fri" works in Voice Control (12/22).
      aria-label={`${day.chip.weekday} ${day.chip.date}: ${daySummary(day).toLowerCase()}`}
      className={`flex min-w-[48px] shrink-0 flex-col items-center rounded-2xl px-2 pb-1.5 pt-1 transition-colors ${
        on ? "bg-primary text-primary-foreground shadow-md shadow-primary/25" : "glass hover:bg-primary/15"
      } ${isOver ? "ring-2 ring-primary ring-offset-2 ring-offset-white/60" : ""}`}
    >
      <span className={`font-display text-xs font-bold ${on ? "text-white" : "text-foreground"}`}>{day.chip.weekday}</span>{" "}
      <span className="text-sm font-semibold">{day.chip.date}</span>
      {/* Morning, day, evening, night: filled where something's planned, a ring where it's open. */}
      <span className="mt-1 flex gap-[3px]" aria-hidden data-testid="part-dots">
        {PARTS.map((p) => (
          <span
            key={p}
            className={`size-[5px] rounded-full ${
              filled[p] ? (on ? "bg-white" : "bg-gold-dark") : on ? "ring-1 ring-white/70" : "ring-1 ring-foreground/35"
            }`}
          />
        ))}
      </span>
    </button>
  );
}

/** A slot a plan runs on into: the same plan, shown lightly, with no price or status of its own. */
function ContinuedCard({ item, label, actions, tall = false }: { item: Item; label: string | null; actions: TimelineActions; tall?: boolean }) {
  const out = actions.isOut?.(item) ?? false;
  return (
    <button
      type="button"
      className={`item-card !py-2 ${tall ? "h-full" : ""}`}
      data-kind={item.kind}
      data-status={item.status}
      data-out={out}
      data-continued="true"
      onClick={() => open(actions, item)}
    >
      {/* The title first, its "Day 2 of 7 · 9:00 AM to 3:00 PM" under it, so a narrow lane (a plan
          side by side) never squeezes the title out (Mike's 12/7 Chamonix screenshot). */}
      <div className="flex items-start gap-2.5">
        <CornerDownRight className="mt-0.5 size-3.5 shrink-0 opacity-60" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words text-sm">{item.title}</p>
          {label ? <p className="text-xs text-foreground/75">{label}</p> : <span className="sr-only">continues</span>}
        </div>
      </div>
    </button>
  );
}

function ItemCard({ item, placed, actions, tall = false }: { item: Item; placed?: Placement; actions: TimelineActions; tall?: boolean }) {
  // A later day of a plan over several days isn't dragged: moving it would move the whole plan.
  return actions.onMove && actions.canEdit && canDrag(item) && placed?.first !== false ? (
    <DraggableCard item={item} placed={placed} actions={actions} tall={tall} />
  ) : (
    <CardButton item={item} placed={placed} actions={actions} tall={tall} />
  );
}

/** One plan's run of parts on a day (T5): the card where it starts, a slim line where it runs on. */
function RunView({ run, actions, tall = false }: { run: Run; actions: TimelineActions; tall?: boolean }) {
  return run.first || run.daily ? (
    <ItemCard item={run.item} placed={{ first: run.first, label: run.label }} actions={actions} tall={tall} />
  ) : (
    <ContinuedCard item={run.item} label={run.label} actions={actions} tall={tall} />
  );
}

/**
 * Parts held together by plans that run across them (T5): one block over those rows. Each run is
 * one card (or line) as tall as the parts it covers; overlapping runs sit side by side, and a plan
 * in one part inside the block gets a column of its own, unless its times put it before or after
 * the span (then it stacks above or under it). Each part keeps its own drop target.
 */
function SegmentBlock({ day, seg, actions }: { day: string; seg: Segment; actions: TimelineActions }) {
  const rows = PARTS.slice(seg.from, seg.to + 1);
  if (seg.stack) {
    // None of them overlap: one column, in time order, each as tall as the parts it covers.
    return (
      <div
        className="grid min-w-0"
        data-segment={`${PARTS[seg.from]}-${PARTS[seg.to]}`}
        style={{ gridColumn: 2, gridRow: `${seg.from + 1} / ${seg.to + 2}`, gridTemplateRows: "subgrid" }}
      >
        {rows.map((part, r) => (
          <Slot key={part} day={day} part={part} style={{ gridRow: r + 1, gridColumn: 1 }} />
        ))}
        <div className="relative z-10 flex min-w-0 flex-col gap-2" data-stack style={{ gridColumn: 1, gridRow: `1 / ${rows.length + 1}` }}>
          {seg.stack.map((run) => (
            <div
              key={run.item.id}
              className="min-w-0"
              data-span={`${PARTS[run.from]}-${PARTS[run.to]}`}
              style={{ flexGrow: run.to - run.from + 1, flexBasis: 0 }}
            >
              <RunView run={run} actions={actions} tall />
            </div>
          ))}
        </div>
      </div>
    );
  }
  const singles = rows.some((p) => (seg.singles[p] ?? []).length > 0);
  const cols = seg.lanes.length + (singles ? 1 : 0);
  return (
    <div
      className="grid min-w-0 gap-x-2"
      data-segment={`${PARTS[seg.from]}-${PARTS[seg.to]}`}
      style={{ gridColumn: 2, gridRow: `${seg.from + 1} / ${seg.to + 2}`, gridTemplateRows: "subgrid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {rows.map((part, r) => (
        <Slot key={part} day={day} part={part} style={{ gridRow: r + 1, gridColumn: singles ? cols : "1 / -1" }}>
          {(seg.singles[part] ?? []).map((run) => (
            <RunView key={run.item.id} run={run} actions={actions} />
          ))}
        </Slot>
      ))}
      {seg.lanes.map((lane, li) =>
        lane.map((run) => (
          <div
            key={run.item.id}
            className="relative z-10 min-w-0"
            data-span={`${PARTS[run.from]}-${PARTS[run.to]}`}
            data-slots={PARTS.slice(run.from, run.to + 1)
              .map((p) => slotId(day, p))
              .join(" ")}
            style={{ gridColumn: li + 1, gridRow: `${run.from - seg.from + 1} / ${run.to - seg.from + 2}` }}
          >
            {(() => {
              // Plans over before this span starts, or starting after it ends, stack above or under
              // it in time order (12/11): a flight landing 7:25 AM, then skiing from 10:00 AM.
              const before = run.from === seg.from ? seg.before : [];
              const after = run.to === seg.to ? seg.after : [];
              if (!before.length && !after.length) return <RunView run={run} actions={actions} tall />;
              return (
                <div className="flex h-full flex-col gap-2">
                  {before.map((r) => (
                    <div key={r.item.id} data-before={r.item.id}>
                      <RunView run={r} actions={actions} />
                    </div>
                  ))}
                  <div className="min-h-0 flex-1">
                    <RunView run={run} actions={actions} tall />
                  </div>
                  {after.map((r) => (
                    <div key={r.item.id} data-after={r.item.id}>
                      <RunView run={r} actions={actions} />
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )),
      )}
    </div>
  );
}

/** A plan an Owner can drag: press and hold on a phone, or drag a few pixels with a mouse. */
function DraggableCard({ item, placed, actions, tall }: { item: Item; placed?: Placement; actions: TimelineActions; tall?: boolean }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: item.id, data: { item } });
  return <CardButton item={item} placed={placed} actions={actions} tall={tall} drag={{ ref: setNodeRef, listeners, isDragging }} />;
}

interface Drag {
  ref: (el: HTMLElement | null) => void;
  listeners: ReturnType<typeof useDraggable>["listeners"];
  isDragging: boolean;
}

/** Confirmed: the green "$ ✓" once its cost is in, a plain green check before (C21, 11/20). */
function ConfirmedBadge({ paid, className = "" }: { paid: boolean; className?: string }) {
  return (
    <span
      className={`flex h-5 items-center gap-0.5 rounded-full bg-green-500/20 px-1.5 text-2xs font-bold text-green-800 ${className}`}
      role="img"
      aria-label={paid ? "Confirmed and paid" : "Confirmed"}
      title={paid ? "Confirmed and paid" : "Confirmed"}
      data-testid={paid ? "badge-paid" : "badge-confirmed"}
    >
      {paid && "$ "}
      <Check className="size-3" strokeWidth={3} />
    </span>
  );
}

/** Who's in, at the end of a card's details: a few initials and +N, or Everyone. */
function GoingFaces({ badge, colorOf }: { badge: GoingBadge; colorOf?: (id: string) => string | null }) {
  return (
    <span className="ml-auto flex items-center" role="img" aria-label={badge.label} title={badge.label} data-testid="going">
      {badge.everyone ? (
        <span className="text-xs font-medium text-foreground/75">Everyone</span>
      ) : (
        <span className="flex -space-x-0.5">
          {badge.shown.map((p) => (
            <span
              key={p.id}
              className="grid size-6 place-items-center rounded-full bg-[#efe6da] text-[11px] font-bold tracking-tight text-foreground ring-2 ring-white"
              style={colorOf?.(p.id) ? { background: colorOf(p.id)! } : undefined}
            >
              {p.initials}
            </span>
          ))}
          {badge.more > 0 && (
            <span className="grid h-6 min-w-6 place-items-center rounded-full bg-[#e9e7e3] px-1 text-[11px] font-bold text-foreground ring-2 ring-white">
              +{badge.more}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/** Where a plan stands, in plain words, with the legend's own mark in front of it. */
function StatusWord({ item, paid, by }: { item: Item; paid: boolean; by: string | null }) {
  if (item.status === "confirmed")
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700" data-testid="status-word">
        <Check className="size-3" strokeWidth={3} aria-hidden />
        {paid ? "Paid" : "Confirmed"}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground/80" data-testid="status-label">
      <span
        aria-hidden
        className={`inline-block h-2.5 w-3 rounded-[3px] border-[1.5px] ${item.status === "suggested" ? "border-dotted border-foreground/60" : "border-foreground/55 bg-white"}`}
      />
      {by || STATUS_LABEL[item.status]}
    </span>
  );
}

function CardButton({ item, placed, actions, drag, tall = false }: { item: Item; placed?: Placement; actions: TimelineActions; drag?: Drag; tall?: boolean }) {
  const Icon = item.status === "suggested" ? Sparkles : KIND_ICON[item.kind];
  // One plan, one cost: a later day of a plan over several days doesn't repeat its price.
  const price = placed?.first === false ? null : priceLabel(item, actions.exactCents?.(item));
  const out = actions.isOut?.(item) ?? false;
  const confirmed = item.status === "confirmed";
  const going = actions.going?.(item) ?? null;
  const votes = item.status === "suggested" ? (actions.votes?.(item) ?? null) : null;
  const note = out ? null : (actions.note?.(item) ?? null);
  // A status footer only when there's something besides who's in; otherwise who's in ends the
  // place-and-price row, so a confirmed card doesn't grow an empty line.
  // Every card says where it stands in words, in the same spot (12/7: a new user shouldn't have to
  // decode dotted versus solid): "Suggested by Jordan", "Planned", "Confirmed" or "Paid".
  const footer = true;
  const paid = confirmed && (actions.paid?.(item) ?? true);

  // No aria-label: a screen reader reads the card itself, place, price and times included, and
  // Voice Control answers to any words on it (12/22).
  return (
    <button
      type="button"
      ref={drag?.ref}
      {...drag?.listeners}
      onTouchStart={
        drag
          ? (e) => {
              quietPress();
              drag.listeners?.onTouchStart?.(e);
            }
          : undefined
      }
      className={`item-card @container ${tall ? "h-full" : ""} ${drag ? "draggable-card" : ""} ${drag?.isDragging ? "opacity-40" : ""}`}
      data-kind={item.kind}
      data-status={item.status}
      data-out={out}
      data-draggable={drag ? "true" : undefined}
      onClick={() => open(actions, item)}
    >
      {/* One grid, two layouts (the card measures itself, so the same plan reads right in the
          narrow Overview column and the wide Itinerary tab):
          narrow: title / place | price and badge / status | who's in
          wide:   title and place | status | price and badge over who's in */}
      <div className="flex items-start gap-2.5">
        <Icon
          className={`mt-0.5 size-4 shrink-0 ${item.status === "suggested" ? "text-primary" : "opacity-70"}`}
          aria-hidden
        />
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_8.5rem] @2xl:gap-x-6">
          <p className="col-start-1 row-start-1 line-clamp-2 break-words text-sm font-medium">
            {item.title}
          </p>
          <div className={`${going && !footer ? "" : "col-span-2"} col-start-1 row-start-2 flex min-w-0 items-center gap-1 text-xs text-muted-foreground @2xl:col-span-1`}>
            {item.location && (
              <>
                <MapPin className="size-3 shrink-0" />
                <span className="truncate">{item.location}</span>
              </>
            )}
          </div>
          {(price || confirmed) && (
            <div className="col-start-2 row-start-1 flex h-5 items-center justify-end gap-1.5 text-xs @2xl:col-start-3">
              {price && (
                <span className={`whitespace-nowrap ${confirmed ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{price}</span>
              )}
              {/* The status line below says Paid or Confirmed, so this mark is for the eye only. */}
              {confirmed && (
                <span aria-hidden className="shrink-0">
                  <ConfirmedBadge paid={paid} />
                </span>
              )}
            </div>
          )}
          {footer && (
            <div className="col-start-1 row-start-3 flex min-w-0 flex-wrap items-center gap-x-2 @2xl:gap-x-3 gap-y-1 pt-0.5 text-xs text-muted-foreground @2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1 @2xl:self-center @2xl:pt-0">
              <StatusWord item={item} paid={paid} by={item.status === "suggested" ? (actions.suggestedBy?.(item) ?? null) : null} />
              {placed?.label && <span className="text-xs font-medium text-foreground/80">{placed.label}</span>}
              {out && <span>{item.kind === "flight" ? "Not your flight" : "You're out"}</span>}
              {note && <span className="text-foreground/75">{note}</span>}
              {votes && votes.count > 0 && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-2xs font-semibold ${votes.mine ? "bg-primary text-primary-foreground" : "bg-[#efe6da] text-foreground"}`}
                  data-testid="votes"
                  role="img"
                  aria-label={`${votes.count} ${votes.count === 1 ? "person wants" : "people want"} this${votes.mine ? ", you included" : ""}`}
                >
                  <ThumbsUp className="size-3" aria-hidden /> {votes.count}
                </span>
              )}
            </div>
          )}
          {going && (
            <div className={`col-start-2 flex justify-end self-center ${footer ? "row-start-3" : "row-start-2"} @2xl:col-start-3 @2xl:row-start-2`}>
              <GoingFaces badge={going} colorOf={actions.colorOf} />
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

function StayRow({ stay, actions }: { stay: StayOnDay; actions: TimelineActions }) {
  const { item } = stay;
  const suggested = item.status === "suggested";
  const price = priceLabel(item, actions.exactCents?.(item));
  // The stay as one band (12/7): the full card where it starts, then one slim line on each later
  // night and on the morning you leave, so one condo isn't three cards.
  if (!stay.label.startsWith("Check in"))
    return (
      <button
        type="button"
        className="item-card !py-1.5"
        data-kind="stay"
        data-status={item.status}
        data-band="true"
        onClick={() => open(actions, item)}
      >
        <span className="flex items-center gap-2 text-xs">
          <BedDouble className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="label-luxury shrink-0 text-foreground/70">{stay.label}</span>
          <span className="truncate font-medium text-foreground">{item.title}</span>
        </span>
      </button>
    );
  return (
    <button type="button" className="item-card" data-kind="stay" data-status={item.status} onClick={() => open(actions, item)}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10">
          {suggested ? <Sparkles className="size-4 text-primary" /> : <BedDouble className="size-4 text-primary" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="label-luxury text-foreground/70">{stay.label}</p>
          <p className={`truncate text-sm ${"font-medium"}`}>{item.title}</p>
          {item.location && (
            <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
              <MapPin className="size-3 shrink-0" /> {item.location}
            </p>
          )}
          {!stay.checkout && actions.schedule?.(item) && (
            <p className="text-xs text-foreground/75" data-testid="schedule-note">
              {actions.schedule(item)}
            </p>
          )}
        </div>
        {!stay.checkout && price && (
          <span className={`shrink-0 text-xs ${item.status === "confirmed" ? "font-semibold" : "text-muted-foreground"}`}>
            {price}
          </span>
        )}
        {item.status === "confirmed" && !stay.checkout && <ConfirmedBadge paid={actions.paid?.(item) ?? true} className="shrink-0" />}
      </div>
    </button>
  );
}

/** A red-eye or a night train in the stay row: who's on it needs no bed tonight (11/17 pod feedback). */
function OvernightRow({ item, actions }: { item: Item; actions: TimelineActions }) {
  const Icon = KIND_ICON[item.kind];
  const aboard = actions.aboard?.(item);
  const lands = item.end_day ? `${item.kind === "flight" ? "Lands" : "Arrives"} ${dayChip(item.end_day).weekday}${item.end_time ? ` ${clock(item.end_time)}` : ""}` : null;
  const who = !aboard
    ? null
    : aboard.everyone
      ? "Everyone's on it, so no stay needed tonight"
      : aboard.names.length
        ? `No stay needed for ${aboard.names.join(", ")}`
        : "No one's on it yet";
  return (
    <button type="button" className="item-card" data-kind={item.kind} data-status={item.status} data-testid="overnight" onClick={() => open(actions, item)}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-indigo/10">
          <Icon className="size-4 text-indigo" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="label-luxury text-foreground/70">Overnight{lands ? ` · ${lands}` : ""}</p>
          <p className="truncate text-sm font-medium">{item.title}</p>
          {who && <p className="text-xs text-foreground/75">{who}</p>}
        </div>
      </div>
    </button>
  );
}

function EmptySlot({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 w-full items-center gap-2 rounded-2xl border-2 border-dashed border-white/55 bg-white/25 px-3 text-left text-sm italic text-foreground transition-colors hover:border-primary/50 hover:text-primary"
    >
      <Plus className="size-4 shrink-0" /> {label}
    </button>
  );
}

/**
 * An open part of a day, as an invitation (12/7: the itinerary is there to show the gaps and help
 * fill them): "Evening is open", with Add and, for Owners, AI ideas for that exact slot. The slot
 * itself stays, so a plan can still be dragged into it.
 */
function OpenPart({ day, part, actions }: { day: string; part: DayPart; actions: TimelineActions }) {
  const name = PART_LABEL[part];
  if (!actions.canEdit) return <p className="py-2.5 text-xs italic text-foreground/70">{name} is open</p>;
  return (
    <div className="flex min-h-11 items-center gap-1.5 rounded-2xl border-2 border-dashed border-foreground/20 bg-white/40 py-1 pl-3 pr-1.5">
      {/* The rail already names the part, so a phone says just "Open" and keeps room for both buttons. */}
      <span className="min-w-0 flex-1 truncate text-sm italic text-foreground/80">
        <span className="sm:hidden">Open</span>
        <span className="hidden sm:inline">{name} is open</span>
      </span>
      <button
        type="button"
        onClick={() => actions.onAdd(day, part)}
        aria-label={`Add to ${name.toLowerCase()}`}
        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-white/80 px-3 text-xs font-semibold text-foreground shadow-sm transition-colors hover:bg-white hover:text-primary"
      >
        <Plus className="size-3.5" aria-hidden /> Add
      </button>
      {actions.onAsk && (
        <button
          type="button"
          onClick={() => actions.onAsk?.(day, part)}
          aria-label={`Ideas for ${name.toLowerCase()} on ${longDay(day)}`}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary/12 px-3 text-xs font-semibold text-gold-dark transition-colors hover:bg-primary/20"
        >
          <Sparkles className="size-3.5" aria-hidden /> Ideas
        </button>
      )}
    </div>
  );
}

/** A part of a day, as a drop target while a plan is dragged. */
function Slot({ day, part, children, style, className = "" }: { day: string; part: DayPart; children?: ReactNode; style?: CSSProperties; className?: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: slotId(day, part) });
  return (
    <div
      ref={setNodeRef}
      data-slot={slotId(day, part)}
      data-over={isOver || undefined}
      style={style}
      className={`min-w-0 space-y-2 rounded-2xl transition-colors ${isOver ? "bg-primary/15 outline-2 outline-offset-4 outline-dashed outline-primary" : ""} ${className}`}
    >
      {children}
    </div>
  );
}

/** An empty day on a phone: one row. Tap it to see its slots; a plan dragged onto it moves to that day. */
function FoldedDay({ day, actions, weather, onOpen }: { day: TimelineDay; actions: TimelineActions; weather?: TripDayWeather; onOpen: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: foldId(day.date) });
    return (
      <section
        ref={setNodeRef}
        id={`day-${day.date}`}
        data-date={day.date}
        data-folded
        data-over={isOver || undefined}
        className={`scroll-mt-36 rounded-2xl py-2 transition-colors lg:scroll-mt-48 ${isOver ? "bg-primary/15 outline-2 outline-dashed outline-primary" : ""}`} aria-label={longDay(day.date)}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-expanded={false}
            aria-label={`Show ${longDay(day.date)}, ${day.title || "Free day"}: nothing planned yet`}
            onClick={onOpen}
            className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl text-left"
          >
            <span className="glass grid size-11 shrink-0 place-items-center rounded-2xl !bg-white/85">
              <span className="font-display text-base font-bold lining-nums tabular-nums text-gold-dark">{dayChip(day.date).date.split("/")[1]}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-base font-semibold">{day.title || "Free day"}</span>
              <span className="label-luxury block text-foreground">
                {longDay(day.date)} · <span className="normal-case tracking-normal">nothing planned yet</span>
              </span>
              {weather && <WeatherChip w={weather} className="mt-1" />}
            </span>
            <ChevronDown className="size-5 shrink-0 text-foreground/70" />
          </button>
          {actions.canEdit && (
            <button
              type="button"
              onClick={() => actions.onAdd(day.date, "day")}
              className="glass grid size-11 shrink-0 place-items-center rounded-full border-white/30 text-muted-foreground transition-all hover:bg-primary/15 hover:text-primary"
              aria-label={`Add a plan on ${longDay(day.date)}`}
            >
              <Plus className="size-4" />
            </button>
          )}
        </div>
      </section>
    );
}

export function DayBlock({
  day,
  last,
  actions,
  weather,
  foldEmpty = false,
  startOpen = false,
}: {
  day: TimelineDay;
  last: boolean;
  actions: TimelineActions;
  /** The day's forecast, once it's within 10 days (12/24). */
  weather?: TripDayWeather;
  /**
   * A phone: a day with nothing on it folds to one row (11/23 review, item 9: 12 empty days were
   * about 4,900 px of scrolling). A day with any plan or stay always shows whole, so a gap like
   * Thursday night still stands out. Laptops keep every slot in view.
   */
  foldEmpty?: boolean;
  /** Start this day unfolded even though it's empty (the first day of a trip with no plans yet). */
  startOpen?: boolean;
}) {
  const nights = day.stays.filter((s) => !s.checkout);
  const covered = nightCovered(day.overnight, actions);
  const layout = dayLayout(day);
  const [open, setOpen] = useState(startOpen);
  const empty = PARTS.every((p) => day.parts[p].length === 0) && day.stays.length === 0 && day.overnight.length === 0;
  const folded = foldEmpty && empty && !open;
  const here = nowSlot();
  const now = here.day === day.date ? here : null;
  if (folded) return <FoldedDay day={day} actions={actions} weather={weather} onOpen={() => setOpen(true)} />;
  return (
    <section id={`day-${day.date}`} data-date={day.date} className="scroll-mt-36 py-4 lg:scroll-mt-48" aria-label={longDay(day.date)}>
      {/* The day opens like a page in a travel journal: the date as a large italic display numeral
          (the same voice as "Your Itinerary"), sitting on the timeline rail that runs down the day. */}
      <header className="mb-2 grid grid-cols-[76px_minmax(0,1fr)_auto] items-end gap-x-3">
        <span
          className="text-center font-display text-[2.75rem] font-bold italic leading-none lining-nums tabular-nums text-gold-dark"
          aria-hidden
        >
          {dayChip(day.date).date.split("/")[1]}
        </span>
        <div className="min-w-0 pb-0.5">
          <p className="label-luxury text-foreground">{longDay(day.date)}</p>
          <h3 className="truncate font-display text-lg font-semibold leading-tight sm:text-xl">{day.title || "Free day"}</h3>
          <p className="mt-0.5 text-xs text-foreground" data-testid="day-summary">{daySummary(day)}</p>
          {weather && <WeatherChip w={weather} className="mt-1.5" />}
        </div>
        {actions.canEdit && (
          <button
            type="button"
            onClick={() => actions.onAdd(day.date, "day")}
            className="glass grid size-10 shrink-0 place-items-center rounded-full border-white/30 text-muted-foreground transition-all hover:bg-primary/15 hover:text-primary"
            aria-label={`Add a plan on ${longDay(day.date)}`}
          >
            <Plus className="size-4" />
          </button>
        )}
      </header>

      {/* One row per part of the day. A plan running across parts is one card over those rows (T5). */}
      <div className="relative grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2 py-1">
        {/* The rail: one line down the middle of the label column; each part of the day is a stop on it. */}
        <div
          className="absolute bottom-0 left-[37px] top-0 w-[2px] rounded-full opacity-45"
          style={{ background: `linear-gradient(to bottom, ${PART_TONE.morning}, ${PART_TONE.day} 38%, ${PART_TONE.evening} 66%, ${PART_TONE.night})` }}
          aria-hidden
        />
        {PARTS.map((part, i) => (
          // A faint light backing: on darker photos the bare label fell just under 4.5:1.
          <div key={`label-${part}`} className="relative flex flex-col items-center gap-1 pt-3" style={{ gridColumn: 1, gridRow: i + 1 }}>
            <span
              className={`label-luxury inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 !tracking-[0.04em] shadow-[0_1px_4px_rgba(0,0,0,0.08)] ${
                now?.part === part ? "bg-foreground text-white" : "bg-white text-foreground"
              }`}
              style={{ boxShadow: `0 0 0 1px color-mix(in oklab, ${PART_TONE[part]} 45%, transparent), 0 1px 4px rgba(0,0,0,0.08)` }}
            >
              {PART_LABEL[part]}
            </span>
            {now?.part === part && (
              <span className="rounded-full bg-primary px-1.5 text-2xs font-bold text-primary-foreground" data-testid="now">
                Now
              </span>
            )}
          </div>
        ))}
        {PARTS.map((part, i) => {
          const seg = layout.segments.find((g) => g.from <= i && i <= g.to);
          if (seg) return seg.from === i ? <SegmentBlock key={`seg-${part}`} day={day.date} seg={seg} actions={actions} /> : null;
          const runs = layout.parts[part] ?? [];
          return (
            <Slot key={part} day={day.date} part={part} style={{ gridColumn: 2, gridRow: i + 1 }}>
              {runs.map((run) => (
                <RunView key={run.item.id} run={run} actions={actions} />
              ))}
              {runs.length === 0 && <OpenPart day={day.date} part={part} actions={actions} />}
            </Slot>
          );
        })}
      </div>

      <div className="mt-3 space-y-2 sm:ml-[88px] border-t border-foreground/10 pt-3">
        {day.stays.map((s) => (
          <StayRow key={`${s.item.id}-${s.label}`} stay={s} actions={actions} />
        ))}
        {day.overnight.map((i) => (
          <OvernightRow key={`overnight-${i.id}`} item={i} actions={actions} />
        ))}
        {nights.length === 0 && !last && actions.canEdit && !covered && (
          <EmptySlot
            label={day.overnight.length ? "Add a stay for the others" : "Add where everyone's staying"}
            onClick={() => actions.onAdd(day.date, "night", "stay")}
          />
        )}
        {nights.length === 0 && !last && !actions.canEdit && !covered && day.overnight.length === 0 && (
          <p className="text-xs italic text-foreground/70">No stay added for tonight</p>
        )}
      </div>
    </section>
  );
}

/** Tracks which day is at the top of the screen, for the day chips. */
export function useActiveDay(dates: string[]): [string | null, (d: string) => void] {
  const [active, setActive] = useState<string | null>(dates[0] ?? null);
  const key = dates.join(",");
  useEffect(() => {
    const sections = dates
      .map((d) => document.getElementById(`day-${d}`))
      .filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive((top.target as HTMLElement).dataset.date ?? null);
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const jump = (d: string) => {
    setActive(d);
    document.getElementById(`day-${d}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return [active, jump];
}
