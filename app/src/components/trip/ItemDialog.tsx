import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronRight, CircleDollarSign, Clock, ExternalLink, FileUp, Plus, Shuffle, Sparkles, Trash2 } from "lucide-react";
import { Button, DarkField, Dialog, Segmented } from "../ui";
import {
  addDays,
  nightsBetween,
  cleanLink,
  defaultPayMode,
  dollars,
  KIND_LABEL,
  linkHost,
  longDay,
  PART_LABEL,
  PARTS,
  partOfEndTime,
  partOfTime,
  PAY_MODE_LABEL,
  SPILL_DAYS,
  togglePart,
  tripDays,
  dayChip,
  validateItem,
  widenTrip,
  type CostType,
  type DayPart,
  type Item,
  type ItemKind,
  type ItemStatus,
  type PayMode,
  type Traveler,
  type Trip,
} from "../../lib/model";
import { parseDollars, toCents } from "../../lib/money";
import { foreignLabel, toUsdCents, withoutPricedLine } from "../../lib/rates";
import { CurrencySelect } from "./Currency";
import { useUsdRate } from "../../lib/useUsdRate";
import type { ItemInput } from "../../lib/api";
import type { TimelineDay } from "../../lib/timeline";
import { PickSlot } from "./PickSlot";
import { repeatable, repeatOnDays, splitDays, type RepeatCost } from "../../lib/repeat";
import { PlaceInput } from "../PlaceInput";
import { FindPlace } from "./FindPlace";
import { BookTable } from "./BookTable";
import { TravelWhen } from "./TravelWhen";
import { travelPlacement, type TravelWhenValue } from "../../lib/travelTimes";
import { searchAddresses, type AddressPlace } from "../../lib/places";
import { PlanView } from "./PlanView";
import { track } from "../../lib/analytics";
import { planPrice, readPayment, type NewPayment, type PaidTotal, type PaymentDraft } from "../../lib/schedule";
import { PaymentFields } from "./PaymentSchedule";
import { confirmFirst } from "../../lib/confirm";

export interface ItemDialogState {
  /** The item being edited, or null for a new one. */
  item: Item | null;
  day: string;
  part: DayPart;
  kind: ItemKind;
}

const KINDS: ItemKind[] = ["activity", "meal", "transport", "flight", "stay"];

/**
 * "Already booked and paid?" answered yes while adding a plan: the one bill (who paid it, split
 * evenly among who's in), or your own line on an "everyone pays their own" plan.
 */
export type PaidNow =
  | {
      mode: "split";
      totalCents: number;
      paidBy: string;
      /** Typed in another currency (C33): the amount as written; totalCents is dollars at the day's rate. */
      foreign?: { currency: string; cents: number } | null;
    }
  | { mode: "own"; cents: number; withPoints: boolean; foreign?: { currency: string; cents: number } | null }
  // Paid, the amount not known yet: Confirmed now, and adding it goes on your Actions list (C27).
  | { mode: "later" }
  // Several payments (12/23): a deposit and the rest, or a few people each paying a check.
  | { mode: "parts"; payments: NewPayment[] };

/**
 * Add or edit a plan. Owners only: viewers see the plan read-only (Build 3 adds opting in or out).
 * Confirming with the real cost, who paid and who's in is a separate step (Build 3).
 */
/** What See alternatives asks about: the plan as it reads in the sheet now. */
export interface AltSeed {
  title: string;
  location: string | null;
  kind: ItemKind;
  day: string;
  part: DayPart;
}

export function ItemDialog({
  state,
  trip,
  travelers,
  meId,
  canEdit,
  extras,
  costExtras,
  stopOn,
  lodgingOn,
  hasCost = false,
  scheduleCents = null,
  paidTotal = null,
  confirmsItself = false,
  onImport,
  onAskAi,
  onSeeAlternatives,
  onConfirmCost,
  onClose,
  onSave,
  onDelete,
  onAddMany,
  onSplit,
  weekDays,
  view,
  by = null,
  price = null,
}: {
  state: ItemDialogState | null;
  trip: Trip;
  /** The itinerary's days, for "See the week" by the Date (Mike's 12/13 ask: find an open night). */
  weekDays?: TimelineDay[];
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  /** Shown above the form for an existing plan: its cost, your in or out, who's going (Build 3). */
  extras?: ReactNode;
  /** The cost half of the plan panel, shown inside Cost and who pays. */
  costExtras?: ReactNode;
  /** The stop a day is at, so Where's suggestions lean toward it (11/19). */
  stopOn?: (day: string) => string | null;
  /** The stay that covers a night, for search results' distance from it (12/7). */
  lodgingOn?: (day: string) => { name: string; location: string | null } | null;
  /** The plan's cost is in (its bill, or everyone's own line): Confirmed stays until that's undone. */
  hasCost?: boolean;
  /** A payment schedule's whole price in dollars (paid, plus the rest at today's rate): the plan's one total. */
  scheduleCents?: number | null;
  /** A plan that's fully paid: what it cost in all, shown in place of its estimate (12/11). */
  paidTotal?: PaidTotal | null;
  /** An own-cost plan with some lines in: it confirms itself once everyone going has booked. */
  confirmsItself?: boolean;
  /** A new plan: read it from a confirmation instead (a screenshot, a PDF or pasted text; C22). */
  onImport?: () => void;
  /** T9: an empty slot's Add offers "or Ask AI about this slot". */
  onAskAi?: (day: string, part: DayPart) => void;
  /** An existing plan: Ask AI for others like it on the same day and part (12/7). */
  onSeeAlternatives?: (seed: AltSeed) => void;
  /**
   * A Planned plan on one bill, with no cost in yet: confirming it with what it cost is the main
   * thing to do, so it's the button at the top of the sheet (11/23 review, item 6).
   */
  onConfirmCost?: () => void;
  onClose: () => void;
  /** `patch`, on an existing plan: only the fields changed since it was last saved. */
  onSave: (input: ItemInput, existing: Item | null, paid?: PaidNow, patch?: Partial<ItemInput>) => Promise<void>;
  onDelete: (item: Item) => Promise<void>;
  /** T6: a new plan on several days, saved as one plan per day. */
  onAddMany?: (plans: { input: ItemInput; paid: PaidNow | undefined }[]) => Promise<void>;
  /** T6: an existing activity or meal over several days, split into one plan per day. */
  onSplit?: (item: Item) => Promise<void>;
  /** An existing plan opens to read first (12/22): its who's in and its cost, without the settings. */
  view?: { going: ReactNode; cost: ReactNode; saved: boolean };
  /** "Suggested by Sam", when it's known. */
  by?: string | null;
  /** Its price as on its card. */
  price?: string | null;
}) {
  // Which plan is being edited: a tap on a plan's card opens it to read, and Edit opens the form.
  const [editingId, setEditingId] = useState<string | null>(null);
  const openId = state?.item?.id ?? null;
  useEffect(() => {
    if (!openId) setEditingId(null);
  }, [openId]);
  const editing = canEdit && openId !== null && editingId === openId;
  // Closing (Done, the X, Escape or a tap outside) asks the form first: it saves what's pending,
  // or keeps the dialog open once to show what needs fixing.
  const closer = useRef<(() => Promise<boolean>) | null>(null);
  const requestClose = async () => {
    if (!closer.current || (await closer.current())) onClose();
  };
  return (
    <Dialog
      open={state !== null}
      onClose={requestClose}
      title={state?.item ? (editing ? "Edit plan" : state.item.title) : state?.kind === "stay" ? "Add a stay" : "Add a plan"}
    >
      {state && (
        <ItemForm
          key={state.item?.id ?? `${state.day}-${state.part}-${state.kind}`}
          {...{ state, trip, weekDays, travelers, meId, canEdit, stopOn, lodgingOn, hasCost, scheduleCents, paidTotal, confirmsItself, onImport, onAskAi, onSeeAlternatives, onConfirmCost, onClose, onSave, onDelete, onAddMany, onSplit, view, by, price, editing }}
          onEdit={() => {
            setEditingId(openId);
            track("plan edit opened", { kind: state.item?.kind });
          }}
          goingExtras={state.item ? extras : undefined}
          costExtras={state.item ? costExtras : undefined}
          onRequestClose={requestClose}
          registerClose={(fn) => {
            closer.current = fn;
          }}
        />
      )}
    </Dialog>
  );
}

function ItemForm({
  state,
  trip,
  travelers,
  meId,
  canEdit,
  onClose,
  onSave,
  onDelete,
  onAddMany,
  onSplit,
  onRequestClose,
  registerClose,
  goingExtras,
  costExtras,
  weekDays,
  stopOn,
  lodgingOn,
  hasCost = false,
  scheduleCents = null,
  paidTotal = null,
  confirmsItself = false,
  onImport,
  onAskAi,
  onSeeAlternatives,
  onConfirmCost,
  view,
  by,
  price,
  editing,
  onEdit,
}: {
  state: ItemDialogState;
  trip: Trip;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onClose: () => void;
  onSave: (input: ItemInput, existing: Item | null, paid?: PaidNow, patch?: Partial<ItemInput>) => Promise<void>;
  onDelete: (item: Item) => Promise<void>;
  /** T6: a new plan on several days, saved as one plan per day. */
  onAddMany?: (plans: { input: ItemInput; paid: PaidNow | undefined }[]) => Promise<void>;
  /** T6: an existing activity or meal over several days, split into one plan per day. */
  onSplit?: (item: Item) => Promise<void>;
  onRequestClose: () => void;
  registerClose: (fn: (() => Promise<boolean>) | null) => void;
  /** An existing plan's who's in and Add to calendar (PlanPanel, going): in view, under status. */
  goingExtras?: ReactNode;
  /** An existing plan's who pays, confirm and own costs (PlanPanel, cost): inside the cost section. */
  costExtras?: ReactNode;
  weekDays?: TimelineDay[];
  stopOn?: (day: string) => string | null;
  /** The stay that covers a night, for search results' distance from it (12/7). */
  lodgingOn?: (day: string) => { name: string; location: string | null } | null;
  hasCost?: boolean;
  scheduleCents?: number | null;
  /** A plan that's fully paid: what it cost in all, shown in place of its estimate (12/11). */
  paidTotal?: PaidTotal | null;
  confirmsItself?: boolean;
  onImport?: () => void;
  /** T9: an empty slot's Add offers "or Ask AI about this slot". */
  onAskAi?: (day: string, part: DayPart) => void;
  /** An existing plan: Ask AI for others like it on the same day and part (12/7). */
  onSeeAlternatives?: (seed: AltSeed) => void;
  onConfirmCost?: () => void;
  view?: { going: ReactNode; cost: ReactNode; saved: boolean };
  by: string | null;
  price: string | null;
  /** The form; otherwise an existing plan is shown to read. */
  editing: boolean;
  onEdit: () => void;
}) {
  const it = state.item;
  const [kind, setKind] = useState<ItemKind>(it?.kind ?? state.kind);
  const [title, setTitle] = useState(it?.title ?? "");
  const [day, setDay] = useState(it?.day ?? state.day);
  const [part, setPart] = useState<DayPart>(it?.part ?? state.part);
  const [weekOpen, setWeekOpen] = useState(false);
  const [endDay, setEndDay] = useState(it?.kind === "stay" && it.end_day ? it.end_day : addDays(it?.day ?? state.day, 1));
  // Plans that span time (not stays): the last day and last part covered, and a flight's or transfer's times.
  const [lastDay, setLastDay] = useState(it && it.kind !== "stay" && it.end_day && it.end_day > it.day ? it.end_day : "");
  const [endPart, setEndPart] = useState<DayPart | "">(it?.end_part ?? "");
  const [startTime, setStartTime] = useState(it?.start_time?.slice(0, 5) ?? "");
  const [endTime, setEndTime] = useState(it?.end_time?.slice(0, 5) ?? "");
  const [status, setStatus] = useState<ItemStatus>(it?.status === "confirmed" ? "confirmed" : (it?.status ?? "suggested"));
  // A plan priced in another currency shows that price, as written on the booking (C68, Mike's call 11/30).
  const pricedAs = it ? planPrice(it) : null;
  const pricedForeign = pricedAs && pricedAs.currency !== "USD" ? pricedAs : null;
  const [estimate, setEstimate] = useState(
    pricedForeign ? (pricedForeign.cents / 100).toFixed(2) : it?.est_cents != null ? String(it.est_cents / 100) : "",
  );
  const [costType, setCostType] = useState<CostType>(it?.cost_type ?? "total");
  const [location, setLocation] = useState(it?.location ?? "");
  const [notes, setNotes] = useState(it?.notes ?? "");
  // A web page for it: an Airbnb listing, a booking (C22, Mike's call 11/20).
  const [link, setLink] = useState(it?.link ?? "");
  const [linkLeft, setLinkLeft] = useState(false);
  // New plans only: who pays (a default by kind until you pick), and whether it's already paid.
  const [payMode, setPayMode] = useState<PayMode>(it?.pay_mode ?? defaultPayMode(state.kind));
  const [payPicked, setPayPicked] = useState(false);
  const [paidHow, setPaidHow] = useState<"no" | "yes" | "parts">("no");
  // Several payments go on one bill; each-pays-their-own has a line a person instead.
  const parts = paidHow === "parts" && payMode === "split";
  const paid = paidHow === "yes" || parts;
  const [paidAmount, setPaidAmount] = useState("");
  // A cost typed in another currency (C33, Mike's call 11/21): new plans only; an existing plan's
  // real cost goes in through Confirm, which has its own.
  const [paidCurrency, setPaidCurrency] = useState("USD");
  const [estCurrency, setEstCurrency] = useState(pricedForeign?.currency ?? "USD");
  const paidRate = useUsdRate(paidCurrency);
  const estRate = useUsdRate(estCurrency);
  const [paidBy, setPaidBy] = useState(meId ?? travelers[0]?.id ?? "");
  const blankPart = (isPaid: boolean): PaymentDraft => ({ paid: isPaid, amount: "", currency: "USD", day: "", payer: meId ?? travelers[0]?.id ?? "", charged: "" });
  // A stay's second payment is most often the balance, still to come; a dinner's is someone else's check.
  const [payParts, setPayParts] = useState<PaymentDraft[]>(() => [blankPart(true), blankPart(state.kind !== "stay")]);
  const [points, setPoints] = useState(false);
  // Cost starts folded, so a plan with no cost (skiing on a season pass) doesn't face five
  // money questions (11/17 pod feedback).
  const [costOpen, setCostOpen] = useState(false);
  // Times and more days fold away too, until a plan has them (Mike's 11/19 review: the card was
  // overwhelming; lead with what, when and status, and disclose the rest on a tap).
  const [timesOpen, setTimesOpen] = useState(Boolean(it?.start_time || it?.end_time || (it && it.kind !== "stay" && it.end_day && it.end_day > it.day)));
  // T6: a new activity or meal on more days, as one plan per day; and how a typed cost is shared.
  const [moreDays, setMoreDays] = useState<string[]>([]);
  const [repeatCost, setRepeatCost] = useState<RepeatCost>("each");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A plan may sit a day or two outside the trip (a flight the night before): saving it then
  // stretches the trip to include that day, in the same tap (Mike's call, 11/16).
  const days = tripDays(addDays(trip.start_date, -SPILL_DAYS), addDays(trip.end_date, SPILL_DAYS));
  const outside = day < trip.start_date || day > trip.end_date;
  const tripNow = widenTrip(trip, day);
  const dayLabel = (d: string) => (d < trip.start_date || d > trip.end_date ? `${longDay(d)} (adds it to the trip)` : longDay(d));
  const checkoutDays = tripDays(addDays(day, 1), addDays(tripNow.end_date, 1));
  const typed = estimate.trim() === "" ? null : parseDollars(estimate);
  const typedEst = typed == null || Number.isNaN(typed) ? null : toCents(typed);
  // An estimate in another currency is kept in dollars at today's rate, the amount as written in its notes.
  // T15: on an existing plan too; changing the currency re-converts what's typed at today's rate.
  const estForeign = estCurrency !== "USD" && typedEst != null ? { currency: estCurrency, cents: typedEst } : null;
  // The foreign price as it was opened: kept as saved, not re-converted just by opening the plan.
  const estAsSaved = Boolean(pricedForeign && estForeign && estForeign.currency === pricedForeign.currency && estForeign.cents === pricedForeign.cents);
  const estCents = estAsSaved ? (it?.est_cents ?? null) : estForeign ? (estRate ? toUsdCents(estForeign.cents, estRate.rate) : null) : typedEst;
  const isStay = kind === "stay";
  const travel = kind === "flight" || kind === "transport";
  const flight = kind === "flight";
  const spanLastDay = !isStay && lastDay > day && !(!it && (kind === "activity" || kind === "meal")) ? lastDay : null;
  // The last part only matters when it differs from where the plan starts, or it ends on another day.
  const spanEndPart = isStay || !endPart || (!spanLastDay && endPart === part) ? null : endPart;
  // T14: a flight's or transfer's departure and landing, each a date and a time.
  const travelValue: TravelWhenValue = {
    day,
    part,
    startTime,
    arriveAfter: lastDay && lastDay > day ? nightsBetween(day, lastDay) : 0,
    endTime,
    endPart: endPart || null,
  };
  const setTravel = (v: TravelWhenValue) => {
    setDay(v.day);
    setPart(v.part);
    setStartTime(v.startTime);
    setLastDay(v.arriveAfter > 0 ? addDays(v.day, v.arriveAfter) : "");
    setEndTime(v.endTime);
    setEndPart(v.endPart ?? "");
  };
  // A flight or transfer may arrive the day after the trip ends; an activity stays inside it.
  const lastDays = tripDays(addDays(day, 1), travel ? addDays(tripNow.end_date, 1) : tripNow.end_date).slice(0, travel ? 3 : 60);
  // T6 (11/23 and 11/24): adding an activity or meal picks any set of days; each day is its own plan.
  const repeating = !it && repeatable(kind);
  const pickDays = tripDays(tripNow.start_date, tripNow.end_date);
  const extraDays = repeating ? moreDays.filter((d) => d !== day && pickDays.includes(d)) : [];
  // A stop's days, for "Every day in Chamonix".
  const stopRuns = stopOn
    ? pickDays.reduce<{ name: string; days: string[] }[]>((runs, d) => {
        const name = stopOn(d);
        if (!name) return runs;
        const run = runs.find((r) => r.name === name);
        if (run) run.days.push(d);
        else runs.push({ name, days: [d] });
        return runs;
      }, [])
    : [];
  const paidNow = !it && paid;
  const partsNow = !it && parts;
  // An empty payment is one not used; anything typed in one has to read as a payment.
  const typedParts = payParts.filter((p) => p.amount.trim() !== "");
  const partPayments = typedParts.map(readPayment);
  const partsReady = partPayments.filter((p) => p !== null);
  // Paid with no amount typed is fine: the amount comes later, as a to-do (C27, Mike's call 11/21).
  const amountLater = paidNow && !partsNow && paidAmount.trim() === "" && !(payMode === "own" && points);
  const paidTyped = paidAmount.trim() === "" ? 0 : parseDollars(paidAmount);
  const paidBad = !partsNow && !amountLater && (Number.isNaN(paidTyped) || paidTyped < 0);
  const paidForeign = paidNow && !partsNow && !amountLater && !paidBad && paidTyped > 0 && paidCurrency !== "USD" ? { currency: paidCurrency, cents: toCents(paidTyped) } : null;
  const paidInput: PaidNow | undefined = !paidNow || paidBad || (paidForeign && !paidRate)
    ? undefined
    : partsNow
    ? { mode: "parts", payments: partsReady }
    : amountLater
      ? { mode: "later" }
      : payMode === "own"
        ? paidForeign && paidRate
          ? { mode: "own", cents: toUsdCents(paidForeign.cents, paidRate.rate), withPoints: points, foreign: paidForeign }
          : { mode: "own", cents: toCents(paidTyped), withPoints: points }
        : paidForeign && paidRate
          ? { mode: "split", totalCents: toUsdCents(paidForeign.cents, paidRate.rate), paidBy, foreign: paidForeign }
          : { mode: "split", totalCents: toCents(paidTyped), paidBy };

  const linked = cleanLink(link);
  const input: ItemInput = {
    kind,
    title: title.trim(),
    day,
    part: isStay ? "night" : part,
    end_day: isStay ? endDay : spanLastDay,
    end_part: spanEndPart,
    start_time: !isStay && startTime ? startTime : null,
    end_time: !isStay && endTime ? endTime : null,
    // T14: travel is placed by its departure and landing.
    ...(travel ? travelPlacement(travelValue, addDays(tripNow.end_date, 1)) : {}),
    location: location.trim() || null,
    link: linked.value,
    notes:
      [
        // A re-converted estimate replaces the line an earlier conversion left, rather than stacking another.
        estForeign && !estAsSaved ? withoutPricedLine(notes) : notes.trim(),
        estForeign && !estAsSaved && estRate && estCents != null && !paidNow
          ? `Priced ${foreignLabel(estForeign.currency, estForeign.cents)}: about ${dollars(estCents)} at ${estRate.rate} (European Central Bank, ${estRate.date}).`
          : "",
      ]
        .filter(Boolean)
        .join("\n") || null,
    status: paidNow ? (amountLater ? "confirmed" : "planned") : status,
    est_cents: paidNow ? null : estCents,
    cost_type: isStay ? "total" : costType,
    ...(it ? {} : { pay_mode: payMode }),
  };
  const costProblems = [
    ...(!paidNow && typed != null && Number.isNaN(typed) ? ["Type the estimate as a number, like 45 or $45."] : []),
    ...(paidNow && paidBad ? ["Enter what it cost, like 120 or $120."] : []),
    ...(paidForeign && paidRate === null ? [`Couldn't get today's rate for ${paidCurrency}. Type what it cost in USD for now.`] : []),
    ...(paidForeign && paidRate === undefined ? ["Looking up today's rate..."] : []),
    ...(!paidNow && estForeign && !estAsSaved && estRate === null ? [`Couldn't get today's rate for ${estCurrency}. Type the estimate in USD for now.`] : []),
    ...(!paidNow && estForeign && !estAsSaved && estRate === undefined ? ["Looking up today's rate..."] : []),
    ...(paidNow && !partsNow && !amountLater && payMode === "split" && !paidBy ? ["Pick who paid."] : []),
    ...(partsNow && !typedParts.length ? ["Enter at least one payment's amount."] : []),
    ...(partsNow && partsReady.length < typedParts.length ? ["Check each payment: an amount like 120 or $120, and who paid."] : []),
    ...(partsNow && extraDays.length ? ["Several payments go on one plan: uncheck the other days, or log one cost."] : []),
  ];
  const problems = [...validateItem(input, tripNow), ...(linked.problem ? [linked.problem] : []), ...costProblems];
  // Non-travel plans: the run of parts covered, as indexes into PARTS.
  const fromIdx = PARTS.indexOf(part);
  const toIdx = endPart && PARTS.indexOf(endPart) > fromIdx ? PARTS.indexOf(endPart) : fromIdx;
  const setRun = (from: number, to: number) => {
    setPart(PARTS[from]);
    setEndPart(to > from ? PARTS[to] : "");
  };
  // Plans save as you go (11/17 pod feedback). An existing plan saves each change after a short
  // pause, sending only the fields that changed, so a status set elsewhere (logging costs, say)
  // isn't overwritten by this dialog's older copy. A new plan is added when the dialog closes,
  // however it's closed, once it has a name; Discard throws it away.
  const snapshot = JSON.stringify(input);
  const [savedSnap, setSavedSnap] = useState(snapshot);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const closed = useRef(false);
  const adding = useRef<Promise<boolean> | null>(null);
  const warned = useRef(false);
  const dirty = Boolean(it) && snapshot !== savedSnap;
  const valid = problems.length === 0;

  const saveChanges = (snap: string, full: ItemInput, before: string) => {
    const was = JSON.parse(before) as ItemInput;
    const patch = Object.fromEntries(
      Object.entries(full).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof ItemInput])),
    ) as Partial<ItemInput>;
    setSaveState("saving");
    chain.current = chain.current
      .then(() => onSave(full, it, undefined, patch))
      .then(
        () => {
          setSavedSnap(snap);
          setSaveState("saved");
          setError(null);
          return true;
        },
        (e: Error) => {
          setSaveState("idle");
          setError(e.message);
          return false;
        },
      );
    return chain.current;
  };

  useEffect(() => {
    if (!it || !dirty || !valid || !canEdit) return;
    const timer = window.setTimeout(() => saveChanges(snapshot, input, savedSnap), 800);
    return () => window.clearTimeout(timer);
    // Runs when what's typed changes; the rest is read from that same render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  const closeFn = async (): Promise<boolean> => {
    if (closed.current || !canEdit) return true;
    // A new plan already being added (Add to trip, then the X before it closed): wait for that one
    // rather than adding it again (found 11/21, a second copy of the same plan).
    if (adding.current) return adding.current;
    if (it ? !dirty : !title.trim()) {
      await chain.current;
      return (closed.current = true);
    }
    if (!valid) {
      // The first try shows what needs fixing; a second closes anyway, keeping the last saved version.
      if (warned.current) return (closed.current = true);
      warned.current = true;
      setTried(true);
      if (costProblems.length) setCostOpen(true);
      return false;
    }
    if (it) return (closed.current = await saveChanges(snapshot, input, savedSnap));
    return addOnce(false);
  };

  /** Adds a new plan once, however many taps (Add, Enter, the X) ask for it while it's saving. */
  const addOnce = (closeAfter: boolean): Promise<boolean> => {
    if (adding.current) return adding.current;
    setBusy(true);
    setError(null);
    adding.current = (async () => {
      try {
        if (extraDays.length && onAddMany) await onAddMany(repeatOnDays(input, paidInput, [day, ...extraDays], repeatCost));
        else await onSave(input, null, paidInput);
        closed.current = true;
        if (closeAfter) onClose();
        return true;
      } catch (e) {
        setError((e as Error).message);
        setBusy(false);
        return false;
      } finally {
        adding.current = null;
      }
    })();
    return adding.current;
  };
  useEffect(() => {
    registerClose(closeFn);
    return () => registerClose(null);
  });

  const timesSummary =
    [
      startTime && endTime ? `${startTime} to ${endTime}` : startTime ? `from ${startTime}` : endTime ? `until ${endTime}` : "",
      spanLastDay ? (travel ? `arrives ${longDay(spanLastDay)}` : `every day through ${longDay(spanLastDay)}`) : "",
      extraDays.length ? `on ${extraDays.length + 1} days, one plan each` : "",
    ]
      .filter(Boolean)
      .join(" · ") || (travel ? "Leaves and arrives the same day" : "Just this day, no set times");

  // A plan that's paid in full shows what it cost in place of its estimate.
  const settled = it && hasCost ? paidTotal : null;
  const costSummary = partsNow
    ? `${typedParts.length || "several"} payment${typedParts.length === 1 ? "" : "s"}`
    : paidNow
    ? "paid, logging it now"
    : scheduleCents != null
      ? `about ${dollars(scheduleCents)}`
      : estCents != null
      ? `about ${dollars(estCents)}${!isStay && costType === "per_person" ? " a person" : ""}`
      : "none yet";

  if (it && !editing) {
    return (
      <PlanView
        item={it}
        paid={hasCost}
        by={by}
        price={price}
        near={stopOn?.(it.day) ?? null}
        going={view?.going}
        cost={view?.cost}
        saved={view?.saved ?? false}
        onEdit={canEdit ? onEdit : undefined}
        onConfirmCost={canEdit ? onConfirmCost : undefined}
        onSeeAlternatives={canEdit && onSeeAlternatives ? () => onSeeAlternatives({ title: it.title, location: it.location, kind: it.kind, day: it.day, part: it.part }) : undefined}
      />
    );
  }

  const save = async () => {
    setTried(true);
    if (costProblems.length) setCostOpen(true);
    if (problems.length) return;
    if (!it) {
      await addOnce(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(input, it, paidInput);
      closed.current = true;
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const whatInput = (
    <input
      className="field-dark min-w-0 flex-1"
      value={title}
      onChange={(e) => setTitle(e.target.value)}
      placeholder={isStay ? "Chamonix Airbnb" : travel ? "Ski school" : "Ski school, or search a place"}
      autoFocus={!it}
    />
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // Enter in a field: a new plan is added; an existing one saves now and stays open.
        if (!it) save();
        else if (dirty && valid) saveChanges(snapshot, input, savedSnap);
        else setTried(true);
      }}
    >
      {!it && onImport && (
        // Uploading a confirmation was only under AI help, where Mike didn't find it (his 11/19 review).
        <button
          type="button"
          onClick={() => {
            closed.current = true;
            onImport();
          }}
          className="mb-3 flex w-full items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-left text-sm text-white/85 hover:bg-white/10"
        >
          <FileUp className="size-4 shrink-0" />
          <span>
            Have a confirmation? <span className="font-semibold text-white underline underline-offset-4">Upload a screenshot or PDF</span>, or paste
            it, and TripTab fills the plan in.
          </span>
        </button>
      )}

      {!it && onAskAi && (
        <button
          type="button"
          onClick={() => {
            closed.current = true;
            onAskAi(day, part);
          }}
          className="-mt-1 mb-3 flex min-h-11 w-full items-center gap-2 rounded-xl px-1 text-left text-sm text-white/85 hover:text-white"
        >
          <Sparkles className="size-4 shrink-0" />
          <span>
            Or <span className="font-semibold text-white underline underline-offset-4">Ask AI about this slot</span>: ideas for {longDay(day)}, {PART_LABEL[part].toLowerCase()}.
          </span>
        </button>
      )}

      {it && onSeeAlternatives && !travel && status !== "confirmed" && (
        <button
          type="button"
          disabled={busy}
          data-testid="see-alternatives"
          onClick={async () => {
            // Saves what's typed first, as closing would; a plan that can't save yet stays open.
            if (!(await closeFn())) return;
            onSeeAlternatives({ title: title.trim() || it.title, location: location.trim() || null, kind, day, part });
          }}
          className="mb-3 flex min-h-11 w-full items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-left text-sm text-white/85 hover:bg-white/10"
        >
          <Shuffle className="size-4 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold text-white">See alternatives</span>: Ask AI for other ideas like this one, same day and time.
          </span>
        </button>
      )}

      {it && onConfirmCost && status === "planned" && it.pay_mode === "split" && !hasCost && (
        <div className="mb-4 rounded-2xl border border-white/15 bg-white/5 p-3" data-testid="confirm-first">
          <Button type="button" className="w-full" onClick={onConfirmCost}>
            <CircleDollarSign /> Confirm and log the cost
          </Button>
          <p className="mt-2 text-center text-xs text-white/75">Paid for it? Log what it cost, who paid and who's in, in one step.</p>
        </div>
      )}

      <DarkField label="What">
        {travel ? (
          whatInput
        ) : (
          // Find a place (Mike's 12/6 ask): part of a name, then Search, then pick from Google's list.
          <FindPlace
            tripId={trip.id}
            query={title}
            near={stopOn?.(day) ?? null}
            lodging={lodgingOn?.(day) ?? null}
            onPick={(p) => {
              setTitle(p.name);
              if (p.address) setLocation(p.address);
              if (p.maps_uri && !link.trim()) setLink(p.maps_uri);
              if (p.food && kind === "activity") {
                setKind("meal");
                if (!it && !payPicked) setPayMode(defaultPayMode("meal"));
              }
            }}
          >
            {whatInput}
          </FindPlace>
        )}
      </DarkField>

      <DarkField label="Kind" group>
        <Segmented
          label="Kind"
          value={kind}
          onChange={(k) => {
            setKind(k);
            if (!it && !payPicked) setPayMode(defaultPayMode(k));
          }}
          options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
        />
      </DarkField>

      <DarkField label="Where (optional)">
        {/* Addresses and places as you type, near the day's stop (Mike's 11/19 review). */}
        <PlaceInput<AddressPlace>
          dark
          label="Where (optional)"
          value={location}
          onChange={setLocation}
          onPick={(p) => setLocation(p.value)}
          search={(text, signal) => searchAddresses(text, stopOn?.(day) ?? null, signal)}
          credit="Places from OpenStreetMap, via Photon"
          placeholder="Address or place"
          keepTyped
        />
      </DarkField>

      {kind === "meal" && title.trim() && (
        // Mike's 12/6 ask: a restaurant's OpenTable and Resy pages, a tap away.
        <BookTable name={title} location={location} near={stopOn?.(day) ?? null} className="-mt-1 mb-3" />
      )}

      {isStay ? (
        <>
        <div className="grid grid-cols-2 gap-2">
          <DarkField label="Check in">
            <select
              className="field-dark"
              value={day}
              onChange={(e) => {
                setDay(e.target.value);
                if (endDay <= e.target.value) setEndDay(addDays(e.target.value, 1));
              }}
            >
              {days.map((d) => (
                <option key={d} value={d}>
                  {dayLabel(d)}
                </option>
              ))}
            </select>
          </DarkField>
          <DarkField label="Check out">
            <select className="field-dark" value={endDay} onChange={(e) => setEndDay(e.target.value)}>
              {checkoutDays.map((d) => (
                <option key={d} value={d}>
                  {longDay(d)}
                </option>
              ))}
            </select>
          </DarkField>
        </div>
        {outside && (
          <p className="-mt-1 mb-3 rounded-xl bg-white/10 px-3 py-2 text-xs text-white/85" data-testid="extends-trip">
            {longDay(day)} is {day < trip.start_date ? "before" : "after"} the trip. Saving adds it, so the trip {day < trip.start_date ? "starts" : "ends"} {longDay(day)}.
          </p>
        )}
        </>
      ) : travel ? (
        <>
          <TravelWhen flight={flight} days={days} dayLabel={dayLabel} lastAllowed={addDays(tripNow.end_date, 1)} value={travelValue} onChange={setTravel} />
          {outside && (
            <p className="-mt-1 mb-3 rounded-xl bg-white/10 px-3 py-2 text-xs text-white/85" data-testid="extends-trip">
              {longDay(day)} is {day < trip.start_date ? "before" : "after"} the trip. Saving adds it, so the trip {day < trip.start_date ? "starts" : "ends"} {longDay(day)}.
            </p>
          )}
        </>
      ) : (
        <>
          <DarkField label="Date">
            <div className="flex gap-2">
            <select
              className="field-dark min-w-0 flex-1"
              value={day}
              onChange={(e) => {
                setDay(e.target.value);
                if (lastDay && lastDay <= e.target.value) setLastDay("");
              }}
            >
              {days.map((d) => (
                <option key={d} value={d}>
                  {dayLabel(d)}
                </option>
              ))}
            </select>
            {weekDays && weekDays.length > 0 && canEdit && (
              <button
                type="button"
                onClick={() => setWeekOpen(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-semibold text-white hover:bg-white/15"
                data-testid="see-week"
              >
                <CalendarDays className="size-4" /> See the week
              </button>
            )}
            </div>
          </DarkField>
          {weekOpen && weekDays && (
            <PickSlot
              open
              onClose={() => setWeekOpen(false)}
              title={title.trim() || "This plan"}
              heading={`When: ${title.trim() || "this plan"}`}
              intro="What's on each day. Tap an open slot to move it there."
              verb="Move to"
              kind={kind}
              days={weekDays}
              pickable={weekDays.map((d) => d.date)}
              initial={null}
              skipId={it?.id}
              startDay={day}
              onPick={(slot) => {
                const span = toIdx - fromIdx;
                const from = PARTS.indexOf(slot.part);
                setDay(slot.day);
                if (lastDay && lastDay <= slot.day) setLastDay("");
                setRun(from, Math.min(PARTS.length - 1, from + span));
              }}
            />
          )}
          {outside && (
            <p className="-mt-1 mb-3 rounded-xl bg-white/10 px-3 py-2 text-xs text-white/85" data-testid="extends-trip">
              {longDay(day)} is {day < trip.start_date ? "before" : "after"} the trip. Saving adds it, so the trip {day < trip.start_date ? "starts" : "ends"} {longDay(day)}.
            </p>
          )}
          {travel && spanLastDay ? (
            <DarkField label={flight ? "Departs in the" : "Leaves in the"} group>
              <Segmented label="Part of the day" value={part} onChange={setPart} options={PARTS.map((p) => ({ value: p, label: PART_LABEL[p] }))} />
            </DarkField>
          ) : (
            <DarkField
              label="Part of the day"
              group
              hint={
                travel
                  ? "Pick all that apply, from leaving to arriving. Arriving another day? Open times below."
                  : "Pick all that apply. It covers every part from the first to the last."
              }
            >
              <div role="group" aria-label="Part of the day" className="flex flex-wrap gap-1.5">
                {PARTS.map((p, i) => {
                  const on = i >= fromIdx && i <= toIdx;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        const run = togglePart(fromIdx, toIdx, i);
                        setRun(run.from, run.to);
                      }}
                      className={`min-h-9 rounded-full px-3.5 text-sm transition-colors ${
                        on ? "bg-primary font-semibold text-primary-foreground" : "border border-white/15 bg-white/5 text-white/80 hover:bg-white/15"
                      }`}
                    >
                      {PART_LABEL[p]}
                    </button>
                  );
                })}
              </div>
            </DarkField>
          )}

          <div className="mb-3 rounded-2xl bg-white/[0.07]">
            <FoldHeader
              id="plan-times"
              open={timesOpen}
              onToggle={() => setTimesOpen((o) => !o)}
              icon={<Clock className="size-4" />}
              title={travel ? "Times, or arriving another day" : "Times, or more days"}
              summary={timesSummary}
            />
            {timesOpen && (
            <div id="plan-times" className="border-t border-white/10 px-3 pt-3">
          {travel ? (
            <div className="grid grid-cols-2 gap-x-2">
              <DarkField label={flight ? "Departs at (optional)" : "Leaves at (optional)"}>
                <input
                  type="time"
                  step={60}
                  className="field-dark"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    if (e.target.value) setPart(partOfTime(e.target.value));
                  }}
                />
              </DarkField>
              <DarkField label={flight ? "Lands at (optional)" : "Arrives at (optional)"}>
                <input
                  type="time"
                  step={60}
                  className="field-dark"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    if (e.target.value) setEndPart(partOfTime(e.target.value));
                  }}
                />
              </DarkField>
              <DarkField label={flight ? "Lands on" : "Arrives on"}>
                <select className="field-dark" value={spanLastDay ?? ""} onChange={(e) => setLastDay(e.target.value)}>
                  <option value="">The same day</option>
                  {lastDays.map((d) => (
                    <option key={d} value={d}>
                      {longDay(d)}
                    </option>
                  ))}
                </select>
              </DarkField>
              <DarkField label={flight ? "Lands in the" : "Arrives in the"}>
                <select className="field-dark" value={endPart} onChange={(e) => setEndPart(e.target.value as DayPart | "")}>
                  <option value="">{spanLastDay ? "Morning" : "Same part of the day"}</option>
                  {PARTS.filter((p) => spanLastDay || PARTS.indexOf(p) > PARTS.indexOf(part)).map((p) => (
                    <option key={p} value={p}>
                      {PART_LABEL[p]}
                    </option>
                  ))}
                </select>
              </DarkField>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-2">
              <DarkField label="Starts at (optional)">
                <input
                  type="time"
                  step={900} /* quarter hours (Mike's 11/19 review); a flight keeps its minute */
                  className="field-dark"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    if (!e.target.value) return;
                    const from = PARTS.indexOf(partOfTime(e.target.value));
                    setRun(from, Math.max(from, toIdx));
                  }}
                />
              </DarkField>
              <DarkField label="Ends at (optional)">
                <input
                  type="time"
                  step={900} /* quarter hours (Mike's 11/19 review); a flight keeps its minute */
                  className="field-dark"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    if (!e.target.value) return;
                    const to = PARTS.indexOf(partOfEndTime(e.target.value));
                    setRun(Math.min(fromIdx, to), to);
                  }}
                />
              </DarkField>
              {repeating ? (
                <div className="col-span-2">
                  <DarkField
                    label="More days"
                    group
                    hint="Select any other days. Each day gets its own plan with these details, to change or delete on its own."
                  >
                    <div role="group" aria-label="More days" className="flex flex-wrap gap-1.5" data-testid="more-days">
                      {pickDays.map((d) => {
                        const chip = dayChip(d);
                        const base = d === day;
                        const on = base || extraDays.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            aria-pressed={on}
                            aria-label={`${chip.weekday} ${chip.date}`}
                            disabled={base}
                            onClick={() => setMoreDays((all) => (all.includes(d) ? all.filter((x) => x !== d) : [...all, d]))}
                            className={`flex min-h-11 min-w-11 flex-col items-center justify-center rounded-xl px-1.5 text-xs leading-tight transition-colors ${
                              on ? "bg-primary font-semibold text-primary-foreground" : "border border-white/15 bg-white/5 text-white/80 hover:bg-white/15"
                            } ${base ? "opacity-90" : ""}`}
                          >
                            <span>{chip.weekday}</span>{" "}
                            <span>{chip.date}</span>
                          </button>
                        );
                      })}
                    </div>
                    {stopRuns.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {stopRuns.map((r) => (
                          <button
                            key={r.name}
                            type="button"
                            onClick={() => setMoreDays((all) => [...new Set([...all, ...r.days])])}
                            className="min-h-9 rounded-full border border-white/20 bg-white/5 px-3 text-xs text-white hover:bg-white/15"
                          >
                            Every day in {r.name}
                          </button>
                        ))}
                        {extraDays.length > 0 && (
                          <button type="button" onClick={() => setMoreDays([])} className="min-h-9 rounded-full px-3 text-xs text-white/70 underline underline-offset-4">
                            Just {longDay(day)}
                          </button>
                        )}
                      </div>
                    )}
                  </DarkField>
                  {extraDays.length > 0 && (estCents != null || paidNow) && (
                    <DarkField label={`The cost, on ${extraDays.length + 1} days`} group>
                      <Segmented
                        label="How the cost is shared across the days"
                        value={repeatCost}
                        onChange={setRepeatCost}
                        options={[
                          { value: "each", label: "Each day" },
                          { value: "total", label: "One total, shared" },
                        ]}
                      />
                    </DarkField>
                  )}
                </div>
              ) : (
                (spanLastDay || !it) && (
                  <div className="col-span-2">
                    <DarkField label="Every day through">
                      <select className="field-dark" value={spanLastDay ?? ""} onChange={(e) => setLastDay(e.target.value)}>
                        <option value="">Just {longDay(day)}</option>
                        {lastDays.map((d) => (
                          <option key={d} value={d}>
                            {longDay(d)}
                          </option>
                        ))}
                      </select>
                    </DarkField>
                    {it && onSplit && splitDays(it).length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="light"
                        className="-mt-1 mb-2"
                        disabled={busy || hasCost}
                        onClick={async () => {
                          setBusy(true);
                          setError(null);
                          try {
                            await onSplit(it);
                            closed.current = true;
                            onClose();
                          } catch (e) {
                            setError((e as Error).message);
                            setBusy(false);
                          }
                        }}
                      >
                        Split into separate days
                      </Button>
                    )}
                    {it && onSplit && splitDays(it).length > 0 && hasCost && (
                      <p className="-mt-1 mb-2 text-xs text-white/60">Its cost is in: undo the confirmation to split it into separate days.</p>
                    )}
                  </div>
                )
              )}
            </div>
          )}
          {(spanLastDay || spanEndPart) && (
            <p className="-mt-1 mb-3 text-xs text-white/60">
              {travel
                ? "It shows in every part of the day from leaving to arriving."
                : "One plan with one cost, shown in every slot it covers. Split it to change one day on its own."}
            </p>
          )}
            </div>
            )}
          </div>
        </>
      )}





      {/* Confirmed means it's happening; its cost can come later (C21, Mike's call 11/20). A plan whose
          cost is in stays Confirmed until that's undone. */}
      {paidNow ? null : it?.status === "confirmed" && hasCost ? (
        <p className="mb-3 text-sm text-white/70">Paid. Undo the confirmation to change its status.</p>
      ) : (
        <DarkField
          group
          label="Status"
          hint={
            confirmsItself
              ? "Some people have logged their own cost: it's Confirmed once everyone going has booked."
              : "Suggested has a dotted outline until the group decides. Confirmed means it's happening; add its cost under Cost and who pays whenever you have it."
          }
        >
          <Segmented
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "suggested", label: "Suggested" },
              { value: "planned", label: "Planned" },
              ...(confirmsItself ? [] : [{ value: "confirmed" as ItemStatus, label: "Confirmed" }]),
            ]}
          />
        </DarkField>
      )}

      {goingExtras}

      <div className="mb-3 rounded-2xl bg-white/[0.07]">
        <FoldHeader
          id="plan-cost"
          open={costOpen}
          onToggle={() => setCostOpen((o) => !o)}
          icon={<CircleDollarSign className="size-4" />}
          title={it ? "Cost and who pays" : "Cost"}
          summary={
            it
              ? it.status === "confirmed" && hasCost
                ? "Paid"
                : `${PAY_MODE_LABEL[it.pay_mode]} · ${costSummary}`
              : `${costSummary}${!paidNow ? ` · ${PAY_MODE_LABEL[payMode]}` : ""}`
          }
        />
        {costOpen && (
          <div id="plan-cost" className="border-t border-white/10 px-3 pt-3">
          {costExtras && <div className="mb-3">{costExtras}</div>}
          {!it && (
            <>
              <DarkField
                group
                label="Who pays"
                hint={
                  payMode === "own"
                    ? "Each person going logs their own price (flights, lift passes). Prices stay private and never go into Settle up."
                    : "One person pays, or a few do, and it's split among who's in. If one person buys for only some of the group, pick Everyone pays their own: they select who they bought for when they log their cost."
                }
              >
                <Segmented
                  label="Who pays"
                  value={payMode}
                  onChange={(m) => {
                    setPayMode(m);
                    setPayPicked(true);
                  }}
                  options={[
                    { value: "split", label: PAY_MODE_LABEL.split },
                    { value: "own", label: PAY_MODE_LABEL.own },
                  ]}
                />
              </DarkField>
              <DarkField group label="Already booked and paid?">
                <Segmented
                  label="Already booked and paid?"
                  value={parts ? "parts" : paid ? "yes" : "no"}
                  onChange={setPaidHow}
                  options={[
                    { value: "no", label: "Not yet" },
                    { value: "yes", label: "Yes, log it now" },
                    ...(payMode === "split" ? [{ value: "parts" as const, label: "In several payments" }] : []),
                  ]}
                />
                {payMode === "split" && !paid && (
                  <span className="mt-1.5 block text-xs text-white/70">Several payments: a deposit now and the rest later, or a few people each picking up a check.</span>
                )}
              </DarkField>
            </>
          )}
          {partsNow && (
            <div className="mb-3 space-y-3" data-testid="new-payments">
              {payParts.map((p, i) => (
                <div key={i} role="group" aria-label={`Payment ${i + 1}`} className="space-y-2 rounded-2xl bg-white/5 p-3">
                  <div className="flex min-h-9 items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-white">Payment {i + 1}</p>
                    {payParts.length > 1 && (
                      <button
                        type="button"
                        className="grid size-9 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
                        aria-label={`Remove payment ${i + 1}`}
                        onClick={() => setPayParts((all) => all.filter((_, k) => k !== i))}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  <PaymentFields value={p} onChange={(v) => setPayParts((all) => all.map((x, k) => (k === i ? v : x)))} travelers={travelers} meId={meId} />
                </div>
              ))}
              <Button type="button" size="sm" variant="light" onClick={() => setPayParts((all) => [...all, { ...blankPart(true), currency: all[all.length - 1]?.currency ?? "USD" }])}>
                <Plus /> Another payment
              </Button>
              <p className="text-xs text-white/70">
                What's paid is split evenly among {kind === "flight" ? "whoever is on the flight (you, to start)" : "everyone on the trip"}, and each person gets credit for what they
                paid. What's still to pay waits as coming up. Change the split from the plan afterwards.
              </p>
            </div>
          )}
          {paidNow && !partsNow && (
            <div className="mb-3 rounded-2xl bg-white/5 p-3">
              <DarkField label={payMode === "own" ? (points ? "Cash value or fees (optional)" : "What you paid") : isStay ? "What it cost in total" : "What it cost"}>
                <span className="flex gap-2">
                  <input
                    className="field-dark min-w-0 flex-1"
                    inputMode="decimal"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    placeholder={paidCurrency !== "USD" ? paidCurrency : "$"}
                  />
                  {/* T15: your own cost too, kept as written with its dollars at today's rate. */}
                  <CurrencySelect value={paidCurrency} onChange={setPaidCurrency} />
                </span>
                {paidForeign && paidRate && paidInput?.mode === "split" && (
                  <span className="mt-1 block text-xs text-white/70" data-testid="fx-about">
                    {foreignLabel(paidForeign.currency, paidForeign.cents)} is about {dollars(paidInput.totalCents)} at today's rate ({paidRate.rate} from
                    the European Central Bank). It's split in dollars as an estimate until whoever paid enters what their card charged.
                  </span>
                )}
                {paidForeign && paidRate && paidInput?.mode === "own" && (
                  <span className="mt-1 block text-xs text-white/70" data-testid="fx-about">
                    {foreignLabel(paidForeign.currency, paidForeign.cents)} is about {dollars(paidInput.cents)} at today's rate ({paidRate.rate} from
                    the European Central Bank), in your own numbers only.
                  </span>
                )}
                {amountLater && (
                  <span className="mt-1 block text-xs text-white/60" data-testid="amount-later">
                    Don't know the cost yet? Leave it blank. It saves as Confirmed, with a reminder in Actions to add what was paid.
                  </span>
                )}
              </DarkField>
              {payMode === "own" ? (
                <>
                  <label className="mb-2 flex min-h-9 items-center gap-2.5 text-sm text-white">
                    <input type="checkbox" className="size-5 accent-primary" checked={points} onChange={(e) => setPoints(e.target.checked)} />
                    Paid with points
                  </label>
                  <p className="text-xs text-white/60">
                    Logs your own line. The plan is Confirmed once everyone going has logged theirs
                    {kind === "flight" ? " (on a flight, that's whoever is on it: you, to start)." : "."}
                  </p>
                </>
              ) : (
                <>
                  <DarkField label="Paid by">
                    <select className="field-dark" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                      {travelers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                          {t.id === meId ? " (you)" : ""}
                        </option>
                      ))}
                    </select>
                  </DarkField>
                  <p className="text-xs text-white/60">
                    Saved as Confirmed and split evenly among {kind === "flight" ? "whoever is on the flight (you, to start)" : "everyone on the trip"}.
                    Change the split or who's in from the plan afterwards. Paid with points? Enter what the group should pay.
                  </p>
                </>
              )}
            </div>
          )}
          {settled && (
            // Fully paid (Mike's 12/11 review of the chalet): what it cost, not an estimate.
            <DarkField label={isStay ? "Total paid" : "Paid in all"}>
              <span className="block text-base font-semibold text-white" data-testid="paid-in-all">
                {settled.foreign ? `${foreignLabel(settled.foreign.currency, settled.foreign.cents)} · card charged ${dollars(settled.cents)}` : dollars(settled.cents)}
              </span>
              <span className="mt-1 block text-xs text-white/70" data-testid="paid-in-all-note">
                {settled.parts > 1 ? `All ${settled.parts} payments made.` : "Paid."}
                {!settled.foreign && pricedForeign ? ` Booked at ${foreignLabel(pricedForeign.currency, pricedForeign.cents)}.` : ""}
              </span>
            </DarkField>
          )}
          {/* On a phone, Total or Per person goes under the amount: beside it, the box was too narrow to read. */}
          <div className={`grid grid-cols-1 sm:grid-cols-[1fr_auto] sm:items-end sm:gap-x-2 ${paidNow || settled ? "hidden" : ""}`}>
            <DarkField label={isStay ? "Estimated total" : "Estimated cost"}>
              <span className="flex gap-2">
                <input
                  className="field-dark min-w-0 flex-1"
                  inputMode="decimal"
                  value={estimate}
                  onChange={(e) => setEstimate(e.target.value)}
                  placeholder={estCurrency !== "USD" ? estCurrency : "$"}
                />
                <CurrencySelect value={estCurrency} onChange={setEstCurrency} label="Estimate currency" />
              </span>
              {scheduleCents != null && estAsSaved ? (
                <span className="mt-1 block text-xs text-white/70" data-testid="fx-est-about">
                  About {dollars(scheduleCents)}: what's been charged so far plus the rest at today's rate, as under Payments.
                </span>
              ) : estAsSaved && estCents != null ? (
                <span className="mt-1 block text-xs text-white/70" data-testid="fx-est-about">
                  About {dollars(estCents)}.
                </span>
              ) : (
                estForeign &&
                estRate &&
                estCents != null && (
                  <span className="mt-1 block text-xs text-white/70" data-testid="fx-est-about">
                    {it ? "Re-converted: about" : "About"} {dollars(estCents)} at today's rate; the {estForeign.currency} amount goes in the notes.
                  </span>
                )
              )}
            </DarkField>
            {!isStay && (
              <div className="mb-3">
                <Segmented
                  label="Priced as"
                  value={costType}
                  onChange={setCostType}
                  options={[
                    { value: "total", label: "Total" },
                    { value: "per_person", label: "Per person" },
                  ]}
                />
              </div>
            )}
          </div>
          </div>
        )}
      </div>

      <DarkField label="Link (optional)">
        <span className="flex items-center gap-2">
          <input
            className="field-dark min-w-0 flex-1"
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-label="Link (optional)"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onBlur={() => setLinkLeft(true)}
            placeholder={isStay ? "The Airbnb or hotel page" : "A booking or a page about it"}
          />
          {linked.value && (
            <a
              href={linked.value}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-white underline underline-offset-4"
              aria-label={`Open ${linkHost(linked.value)}`}
            >
              Open <ExternalLink className="size-3.5" />
            </a>
          )}
        </span>
        {linked.problem && (linkLeft || tried) && <span className="mt-1 block text-xs text-red-200">{linked.problem}</span>}
      </DarkField>

      <DarkField label="Notes (optional)">
        <textarea className="field-dark min-h-[72px] resize-y" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </DarkField>

      {tried && problems.length > 0 && (
        <p role="alert" className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {problems.join(" ")}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}

      <div className="sheet-actions flex flex-wrap items-center justify-between gap-2">
        {it ? (
          <Button
            type="button"
            variant="light"
            size="sm"
            className="text-red-200"
            disabled={busy}
            onClick={async () => {
              const yes = await confirmFirst({
                title: `Remove ${it.title}?`,
                body: "It comes off everyone's itinerary, with any cost logged on it. It waits in Recently deleted for 30 days.",
                action: "Remove plan",
                danger: true,
              });
              if (!yes) return;
              setBusy(true);
              try {
                await onDelete(it);
                onClose();
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            <Trash2 /> Remove
          </Button>
        ) : (
          <Button
            type="button"
            variant="light"
            size="sm"
            onClick={() => {
              closed.current = true;
              onClose();
            }}
          >
            Discard
          </Button>
        )}
        <div className="flex items-center gap-3">
          {it && (
            <span className="text-xs text-white/70" role="status" aria-live="polite">
              {saveState === "saving" || (dirty && valid)
                ? "Saving..."
                : dirty
                  ? "Not saved yet: check the fields"
                  : saveState === "saved"
                    ? "Saved"
                    : "Changes save as you go"}
            </span>
          )}
          {it ? (
            <Button type="button" onClick={onRequestClose}>
              Done
            </Button>
          ) : (
            <Button type="submit" disabled={busy}>
              {busy ? "Adding..." : "Add to trip"}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

/**
 * The header of a folded section in the plan dialog (Mike's 11/29 review: the old header, a boxed
 * small-caps label with a down chevron, read as a dropdown menu). A section title with an icon, what's
 * inside in one line, and a Show / Hide pill whose arrow turns, so it reads as more of the form.
 */
function FoldHeader({ id, open, onToggle, icon, title, summary }: { id: string; open: boolean; onToggle: () => void; icon: ReactNode; title: string; summary: string }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-white/5">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-white">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">{title}</span>
        <span className="block truncate text-sm text-white/75">{summary}</span>
      </span>
      <span aria-hidden className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-white/25 px-3 text-xs font-medium text-white">
        {open ? "Hide" : "Show"}
        <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
      </span>
    </button>
  );
}
