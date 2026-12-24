import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Binoculars, CalendarDays, CalendarPlus, Check, Compass, FileText, FileUp, LayoutDashboard, ListChecks, Pencil, Plus, Settings, Sparkles, Trash2, UserPlus, Users, Wallet } from "lucide-react";
import { PlanWithAiDialog } from "../components/trip/PlanWithAi";
import { TopBar } from "../components/TopBar";
import { ConfirmBanner } from "../components/ConfirmBanner";
import { SavedCopyBanner } from "../components/SavedCopy";
import { dropSavedTrip, RETRY_MS, SAVED_AFTER_MS, savedTrip, saveTrip } from "../lib/saved";
import { hasLiveSession } from "../lib/supabase";
import { Button, ErrorNote, PhotoFrame, Segmented, Spinner } from "../components/ui";
import { WeekView } from "../components/trip/WeekView";
// The map pulls in MapLibre (about 1 MB), so it loads only when someone opens a map.
const TripMap = lazy(() => import("../components/trip/TripMap"));
import { ActionsCard } from "../components/trip/Actions";
import { PackingCards } from "../components/trip/Packing";
import { addPackingItems, loadPacking, makeGuide, removePackingItem, setPacked, type PackingBundle } from "../lib/packing";
import { DatesCard, DoneVoting, LodgingCard, LogisticsBack, LogisticsRows, StaysCard, TravelGaps, type LogisticsPage } from "../components/trip/Logistics";
import { ExplorePane } from "../components/trip/Explore";
import { exploreIdeas, ideaNotes, itemKindFor, loadIdeas, removeIdea, type TripIdea } from "../lib/explore";
import { journeyOrder } from "../lib/journey";
import { actionsSummary, bookedPlans, datesSummary, decideDates, lodgingSummary, reopenDates, setDoneVoting, stayPlans, transitSummary, travelPlans, whoHasTravel } from "../lib/logisticsHub";
import {
  addLodging, bookLodging, clearDatePoll, daysBetween, loadLogistics, lookupListing, type ListingShot, removeLodging, setComment, setDatePoll, setMyDays, setVote as setLodgingVote, stopsForStretch, unbookLodging, updateLodging,
  type LogisticsBundle,
} from "../lib/logistics";
import { CalendarDialog } from "../components/trip/CalendarDialog";
import { TripSettingsDialog } from "../components/trip/TripSettings";
import { DayBlock, DayChips, useActiveDay, type TimelineActions } from "../components/trip/Timeline";
import { MovePlans } from "../components/trip/MovePlans";
import { movePlan, type MovePatch } from "../lib/move";
import { ItemDialog, type AltSeed, type ItemDialogState } from "../components/trip/ItemDialog";
import { splitEqually } from "../lib/money";
import { AddPersonDialog, PeopleCard } from "../components/trip/People";
import { YourPlans } from "../components/trip/YourPlans";
import { InviteCard, InviteDialog } from "../components/trip/Invite";
import { EveryonesTravel, ExpenseDialog, MoneyCard, TravelCard, type ExpenseTarget } from "../components/trip/Money";
import { TrashDialog } from "../components/trip/Trash";
import { HomeScreenPrompt } from "../components/HomeScreen";
import { TripMore } from "../components/trip/TripMore";
import { MoneyList } from "../components/trip/MoneyList";
import { moneyLines, nameOf } from "../lib/moneyLines";
import { useWide } from "../lib/useWide";
import { Tour, type TourStep } from "../components/trip/Tour";
import { HelpButton, HelpFooter, useHelp } from "../components/Help";
import { markTourSeen, tourSeenByAccount, tourSeenHere } from "../lib/tour";
import { goingBadge, personTone } from "../lib/initials";
import { PaidCheckDialog, RecordPaymentDialog, SettleDialog } from "../components/trip/Payments";
import { clearHandoff, noteHandoff, openHandoff, readHandoff, type Handoff } from "../lib/handoff";
import { PayInfoDialog, VenmoForDialog } from "../components/trip/PayInfo";
import { PlanPanel } from "../components/trip/PlanPanel";
import { WhatsNext } from "../components/trip/WhatsNext";
import { TodayCard } from "../components/trip/Today";
import { WeatherCredit } from "../components/trip/Weather";
import { useWeather } from "../lib/useWeather";
import { AiChoiceDialog, type AiChoice } from "../components/trip/AiChoice";
import { AskAiDialog } from "../components/trip/AskAi";
import { ImportDialog } from "../components/trip/Import";
import { ForwardAddress, InboxBanner } from "../components/trip/Inbox";
import type { InboxItem } from "../lib/inbox";
import { atEstimate, costToCome, draftForeign, draftPlacement, draftUsdCents, mergePatch, type Draft } from "../lib/importPlans";
import { splitDays } from "../lib/repeat";
import { shortDate } from "../lib/schedule";
import { confirmFirst } from "../lib/confirm";
import { mapsLink } from "../lib/maps";
import { foreignLabel, toUsdCents, usdRate } from "../lib/rates";
import { balanceOf, loggedRemainder, mergeSchedule, paidInAll, paymentTodoTitle, planPrice, scheduleLabel, summarize, type LoggedAs, type NewPayment, type PlanPayment } from "../lib/schedule";
import { PaymentSchedule } from "../components/trip/PaymentSchedule";
import type { DescribeResult, ItemInput } from "../lib/api";
import type { PaidNow } from "../components/trip/ItemDialog";
import {
  addItem,
  addPlanPayments,
  costUnchanged,
  type PlanPaymentInput,
  updatePlanPayment,
  deletePlanPayment,
  addAction,
  describedKey,
  addTraveler,
  sendInviteEmail,
  clearOwnLine,
  confirmItem,
  logOwnLine,
  deleteAction,
  restoreAction,
  deleteTrip,
  extendTrip,
  deleteExpense,
  deleteItem,
  trashItem,
  listTrash,
  restoreTrash,
  purgeTrash,
  type TrashEntry,
  deletePayment,
  listPayments,
  recordPayment,
  updatePayment,
  setMyPay,
  setMyVenmo,
  setVenmoFor,
  setPayFor,
  inboxReady,
  markInbox,
  readHeldEmail,
  resetTripInbox,
  tripInboxAddress,
  type PaymentDraft,
  loadTrip,
  removeTraveler,
  freeSpot,
  editPerson,
  replacePlaceholder,
  resetLink,
  saveExpense,
  expenseIdForItem,
  setExpenseFx,
  settleFx,
  type ExpenseRow,
  setActionDone,
  setGoing,
  setVote,
  setRole,
  unconfirmItem,
  updateAction,
  updateTrip,
  updateItem,
  updateLink,
  tripTastes,
  type TripBundle,
  type TripTaste,
  UNREACHABLE,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import {
  canEdit,
  clock,
  dateRange,
  dueDayOk,
  cleanLink,
  dollars,
  longDay,
  nightsBetween,
  PART_LABEL,
  PARTS,
  plansOutside,
  ROLE_LABEL,
  priceLabel,
  suggestedBy,
  type DayPart,
  type Item,
  type ItemStatus,
  type Traveler,
  todayIso,
} from "../lib/model";
import { bookedLabel, goingList, isGoing, myNumbers, myShareOf, ownLineOf, ownProgress, sameRecently, settle, statusFor } from "../lib/ledger";
import { buildTimeline } from "../lib/timeline";
import { icsForItems, saveIcs } from "../lib/ics";
import { subscribeToTrip } from "../lib/live";
import { photoFor } from "../lib/photos";
import { track } from "../lib/analytics";

/** Desktop adds Overview: the itinerary with every card beside it. A phone shows it as Itinerary. */
type Tab = "overview" | "itinerary" | "explore" | "logistics" | "money" | "todo" | "people";

/**
 * One trip. With `sample` (C73, 12/5), the made-up sample trip from the landing page: shown from
 * memory, read-only as for someone not on the trip, and nothing is loaded from or saved to the database.
 */
/** See alternatives (12/7): the ask Ask AI sends for other ideas like a plan, same day and part. */
const ALT_NOUN: Record<AltSeed["kind"], string> = {
  activity: "activities",
  meal: "places to eat",
  stay: "places to stay",
  transport: "ways to get around",
  flight: "flights",
};
function altRequest(seed: AltSeed): string {
  // "La Fondue, Chamonix" reads as "near Chamonix" (the plan's own name is already in the ask).
  const place = seed.location?.startsWith(`${seed.title}, `) ? seed.location.slice(seed.title.length + 2) : seed.location;
  const where = place && place !== seed.title ? ` near ${place}` : "";
  return `Alternatives to ${seed.title}${where} for ${longDay(seed.day)}, ${PART_LABEL[seed.part].toLowerCase()}: other ${ALT_NOUN[seed.kind]} like it, not ${seed.title} itself.`;
}

export default function TripPage({ sample }: { sample?: TripBundle } = {}) {
  const params = useParams();
  const id = sample ? sample.trip.id : (params.id ?? "");
  const { user } = useAuth();
  const navigate = useNavigate();
  const [bundle, setBundle] = useState<TripBundle | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setTab] = useState<Tab>("overview");
  const wide = useWide();
  // The section on screen. Desktop has a banner of tabs (Mike's call 11/23): Overview, then one
  // section each. A phone has no Overview: its bottom bar starts on Itinerary.
  const tab: Tab = !wide && chosen === "overview" ? "itinerary" : chosen;
  const overview = wide && tab === "overview";
  // The bottom bar (phones) and the banner (desktop): each section keeps its own place, as tab bars do; tapping the section
  // you're on goes back to its top.
  const scrollOf = useRef<Partial<Record<Tab, number>>>({});
  // Where a pane was left is put back once that pane is on the page and laid out. (Doing it a
  // frame after the tap sometimes ran before the taller pane was there, and the place was lost.)
  const restore = useRef<Tab | null>(null);
  // Logistics (12/12): the three rows, or one of their pages. Tapping the tab again goes back to the rows.
  const [logiPage, setLogiPage] = useState<LogisticsPage | null>(null);
  const hasLogistics = useRef(false);
  const [weighing, setWeighing] = useState(false);
  const pickTab = (next: Tab) => {
    // Actions sits under Logistics (Mike's call, 12/12): a link to Actions opens that page.
    if (next === "todo" && hasLogistics.current) {
      setLogiPage("actions");
      next = "logistics";
      if (tab === "logistics") return window.scrollTo({ top: 0 });
    }
    if (next === tab && next === "logistics" && logiPage) {
      setWeighing(false);
      return setLogiPage(null);
    }
    if (next === tab) return window.scrollTo({ top: 0, behavior: "smooth" });
    scrollOf.current[tab] = window.scrollY;
    restore.current = next;
    setTab(next);
  };
  useLayoutEffect(() => {
    if (restore.current !== tab) return;
    restore.current = null;
    window.scrollTo({ top: scrollOf.current[tab] ?? 0 });
  }, [tab]);
  const help = useHelp();
  // Show me around (the 11/17 pod notes): once per person, the first time a trip opens.
  const [touring, setTouring] = useState(false);
  const [dialog, setDialog] = useState<ItemDialogState | null>(null);
  // Plans save as you go: "plan updated" goes to PostHog once per open dialog, not once per pause.
  const trackedEdit = useRef<string | null>(null);
  const [addingPerson, setAddingPerson] = useState(false);
  // An AI review shut with nothing saved waits here until it's reviewed or discarded (11/23 review, item 9).
  const [parked, setParked] = useState({ ideas: 0, bookings: 0 });
  const [parkNonce, setParkNonce] = useState(0);
  const [inviting, setInviting] = useState(false);
  // How people pay you (your own), and an Owner adding someone's Venmo, from People.
  const [editingPay, setEditingPay] = useState(false);
  const [venmoFor, setVenmoForPerson] = useState<Traveler | null>(null);
  const [expenseTarget, setExpenseTarget] = useState<ExpenseTarget | null>(null);
  const [settling, setSettling] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<Partial<PaymentDraft> | null>(null);
  // Tapping a recorded payment edits it (Mike's 12/11 review): the same form, saved over that one.
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  // Paid on Venmo or Zelle from Settle up, not yet recorded (12/11): asked on return. "Not yet"
  // quiets the question until the next time you come back to the trip.
  const [handoffRaw, setHandoffRaw] = useState<Handoff | null>(() => readHandoff(id));
  const [askPaid, setAskPaid] = useState(true);
  useEffect(() => setHandoffRaw(readHandoff(id)), [id]);
  const [view, setView] = useState<"days" | "week" | "map">("days");
  const [mapDay, setMapDay] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  // Email-in (11/20): the email whose plans are open on import's review.
  const [reviewingInbox, setReviewingInbox] = useState<InboxItem | null>(null);
  const [planning, setPlanning] = useState(false);
  // Ask AI from an empty slot (T9): the ideas dialog opens with that slot written in.
  const [askSlot, setAskSlot] = useState<{ day: string; part: DayPart } | null>(null);
  // Ask AI (T10): three option cards and Refine your request.
  const [asking, setAsking] = useState(false);
  // Import that found nothing hands its words to Ask AI (12/6 session).
  const [askSeed, setAskSeed] = useState<string | null>(null);
  // See alternatives on a plan (12/7): Ask AI asks at once, and its ideas land on that plan's day and part.
  const [askAlt, setAskAlt] = useState(false);
  // One AI button, two choices (Mike's 11/18 call): I have bookings (Import) or Give me ideas (Plan with AI).
  const [choosingAi, setChoosingAi] = useState(false);
  // Describe your trip: what Start a trip found, picked up once when this new trip first loads.
  const [described, setDescribed] = useState<DescribeResult | null>(null);
  const pickedUp = useRef(false);
  // Drag and drop: a moved plan shows in its new slot while it saves, then a note offers Undo.
  const [moving, setMoving] = useState<Record<string, MovePatch>>({});
  const [moveNote, setMoveNote] = useState<{ text: string; undo?: () => void } | null>(null);
  useEffect(() => {
    if (!moveNote) return;
    const t = window.setTimeout(() => setMoveNote(null), 10_000);
    return () => window.clearTimeout(t);
  }, [moveNote]);
  // The trash bin (Mike's 12/11 ask): what was deleted on this trip in the last 30 days.
  const [trash, setTrash] = useState<TrashEntry[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);

  // What people chose to share from their profile's survey (C51), shown in People.
  const [tastes, setTastes] = useState<TripTaste[]>([]);
  useEffect(() => {
    if (sample) return;
    tripTastes(id).then(setTastes);
  }, [id, sample]);

  // The packing list and local tips (12/6), asked apart so a database without them still loads the trip.
  const [packing, setPacking] = useState<PackingBundle | null>(null);
  // Logistics (12/7): when everyone can go and where the group stays, asked apart the same way.
  const [logistics, setLogistics] = useState<LogisticsBundle | null>(null);
  hasLogistics.current = Boolean(logistics);
  // Explore (Mike's ask, 12/12): the trip's ideas, read when the tab is first opened.
  const [ideas, setIdeas] = useState<TripIdea[] | null>(null);
  const [ideasAsked, setIdeasAsked] = useState(false);
  // The copy saved on this device (12/22), shown read only when the trip can't be reached: when it was
  // saved, or null for the live trip. A trip already on screen stays as it is if the connection drops,
  // so nothing half typed is lost.
  const [saved, setSaved] = useState<string | null>(null);
  const userId = user?.id;
  const onScreen = useRef<{ id: string; saved: boolean } | null>(null);
  const showSaved = useCallback(() => {
    if (sample) return false;
    if (onScreen.current?.id === id) return onScreen.current.saved;
    const copy = savedTrip(userId);
    if (copy?.id !== id) return false;
    onScreen.current = { id, saved: true };
    setBundle(copy.bundle);
    setPacking(copy.packing);
    setLogistics(copy.logistics);
    setSaved(copy.at);
    setError(null);
    track("saved copy shown", { what: "trip" });
    return true;
  }, [id, sample, userId]);
  const reload = useCallback(
    () =>
      Promise.all([
        sample ? Promise.resolve(sample) : loadTrip(id),
        sample ? Promise.resolve(sample.packing ?? null) : loadPacking(id).catch(() => null),
        sample ? Promise.resolve(sample.logistics ?? null) : loadLogistics(id).catch(() => null),
      ])
        .then(async ([b, p, l]) => {
          if (!sample && !b) {
            // Asked as nobody, every trip is "not here": that's the connection, not the trip.
            if (!(await hasLiveSession())) throw new Error(UNREACHABLE);
            dropSavedTrip(userId, id);
          }
          if (!sample && b && userId) saveTrip(userId, b, p, l);
          onScreen.current = { id, saved: false };
          setSaved(null);
          setBundle(b);
          setPacking(p);
          // A failed read keeps what was there, so a busy moment doesn't hide the tab.
          setLogistics((prev) => l ?? prev);
          setError(null);
        })
        .catch((e: Error) => {
          if (e.message === UNREACHABLE && showSaved()) return;
          setError(e.message);
        }),
    [id, sample, userId, showSaved],
  );

  useEffect(() => {
    reload();
    // Pick up what others changed when you come back to the tab.
    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      reload();
      setHandoffRaw(readHandoff(id));
      setAskPaid(true);
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [reload, id]);

  // With no connection, the saved copy opens at once; on a slow one, after a few seconds.
  useEffect(() => {
    if (!navigator.onLine) {
      if (!sample && !showSaved()) setError(UNREACHABLE);
      return;
    }
    const timer = window.setTimeout(showSaved, SAVED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [sample, showSaved]);
  // Back online: the live trip takes over.
  useEffect(() => {
    if (sample) return;
    window.addEventListener("online", reload);
    const timer = saved ? window.setInterval(reload, RETRY_MS) : undefined;
    return () => {
      window.removeEventListener("online", reload);
      window.clearInterval(timer);
    };
  }, [reload, sample, saved]);

  // Explore's ideas: read the first time the tab opens, then kept fresh with each reload.
  useEffect(() => {
    if (sample || tab !== "explore" || ideasAsked) return;
    setIdeasAsked(true);
    loadIdeas(id).then((r) => setIdeas(r ?? []));
  }, [tab, ideasAsked, id, sample]);
  const reloadIdeas = useCallback(() => loadIdeas(id).then((r) => r && setIdeas(r)), [id]);

  // Recently deleted follows every reload, so a delete or a restore shows there at once.
  useEffect(() => {
    if (sample || saved || !bundle) return;
    listTrash(id)
      .then(setTrash)
      .catch(() => setTrash([]));
  }, [bundle, id, sample, saved]);
  /** After something goes: a note with Undo, which puts it back as it was. */
  const undoNote = (text: string, what: string, putBack: () => Promise<unknown>) =>
    setMoveNote({
      text,
      undo: async () => {
        setMoveNote({ text: `Putting ${what} back...` });
        try {
          await putBack();
          // Reload first: a to-do ticked right after "Put it back" needs its payment back too.
          await reload();
          setMoveNote({ text: `Put ${what} back.` });
        } catch (e) {
          setMoveNote({ text: `Couldn't put it back: ${(e as Error).message}` });
        }
      },
    });
  const deletedNote = (what: string, trashId: string) =>
    undoNote(`Deleted ${what}. It's in Recently deleted for 30 days.`, what, async () => {
      await restoreTrash(trashId);
      track("trash restored", { from: "undo" });
    });
  // Live updates: reload when anyone on the trip changes something.
  const loaded = Boolean(bundle);
  const paymentsReady = bundle?.payments != null;
  // A database with Zelle and the lock answers pay_locked for every person.
  const zelleReady = (bundle?.travelers ?? []).some((t) => t.pay_locked !== undefined);
  // Emails forwarded to the trip, where the database has email-in.
  const inboxOn = bundle?.inbox != null;
  const inboxAddressHere = useCallback(() => tripInboxAddress(id), [id]);
  const resetInboxHere = useCallback(() => resetTripInbox(id), [id]);
  useEffect(
    () => (loaded && !sample && !saved ? subscribeToTrip(id, reload, { payments: paymentsReady, inbox: inboxOn }) : undefined),
    [id, loaded, reload, paymentsReady, inboxOn, sample, saved],
  );

  // A trip just set up from a description: its follow-up questions become your to-dos, and its
  // plans open on import's review (once; the hand-off is removed as it's read).
  useEffect(() => {
    if (!bundle || saved || pickedUp.current) return;
    pickedUp.current = true;
    let handoff: DescribeResult | null = null;
    try {
      const raw = sessionStorage.getItem(describedKey(id));
      sessionStorage.removeItem(describedKey(id));
      handoff = raw ? (JSON.parse(raw) as DescribeResult) : null;
    } catch {
      handoff = null;
    }
    if (!handoff) return;
    // With plans to review, its questions are asked there, as optional (Mike's 11/18 call, C11).
    if (handoff.plans.length) return setDescribed(handoff);
    const mine = bundle.travelers.find((t) => t.user_id === user?.id) ?? null;
    if (handoff.questions.length && mine) {
      Promise.all(handoff.questions.map((q) => addAction(id, q, mine.id, null)))
        .then(reload)
        .catch(() => {});
    }
  }, [bundle, id, user, reload, saved]);

  // The guide starts on its own the first time a person opens a trip, once nothing else is open (a
  // review of plans from a description, the how-you-get-paid step after joining).
  const accountSawTour = tourSeenByAccount(user);
  useEffect(() => {
    if (!loaded || sample || saved || accountSawTour || tourSeenHere()) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > 120 || tourSeenHere()) return window.clearInterval(timer);
      if (document.querySelector("dialog[open]")) return;
      window.clearInterval(timer);
      setTab("overview");
      setTouring(true);
      track("tour started", { auto: true });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loaded, sample, saved, accountSawTour]);

  // T2: on plans where everyone pays their own, the status you see is yours (statusFor). Display
  // only: dialogs and saves always read the stored plan (openItem finds it in bundle.items).
  const myTravelerId = bundle?.travelers.find((t) => t.user_id === user?.id)?.id ?? null;
  const shownItems = useMemo(
    () => (bundle ? bundle.items.map((i) => ({ ...i, status: statusFor(i, myTravelerId, bundle.itemPeople, bundle.ownMarks) })) : []),
    [bundle, myTravelerId],
  );
  const days = useMemo(
    () => (bundle ? buildTimeline(bundle.trip, bundle.stops, shownItems.map((i) => (moving[i.id] ? { ...i, ...moving[i.id] } : i))) : []),
    [bundle, shownItems, moving],
  );
  const [active, jump] = useActiveDay(days.map((d) => d.date));
  // Each day's forecast, once it's near (12/24).
  const weather = useWeather(bundle?.trip, bundle?.stops);

  if (bundle === undefined && !error) return <Spinner label="Loading trip" />;
  if (!bundle) {
    return (
      <div className="relative min-h-dvh">
        <PhotoFrame src={photoFor("travel")} />
        <main className="relative z-10 mx-auto max-w-md px-4 py-20">
          <div className="glass-card-solid rounded-3xl p-7 text-center">
            <h1 className="mb-2 font-display text-2xl font-bold italic">{error === UNREACHABLE ? "No connection" : "This trip isn't here"}</h1>
            <p className="mb-5 text-sm text-muted-foreground">
              {error === UNREACHABLE
                ? "TripTab keeps the last trip you opened on this device, and this isn't it. It opens once you're back online."
                : (error ?? "It may have been deleted, or you're not on it. Ask someone on the trip for the group link.")}
            </p>
            <Link to="/trips" className="font-semibold text-foreground underline underline-offset-4">
              Back to my trips
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const { trip, stops, travelers, link, expenses, itemPeople, ownMarks, items, actions: todos, payments, votes, planPayments } = bundle;
  /** A plan's payment schedule (T7), in order; empty when it has none or the database has none yet. */
  const scheduleOf = (itemId: string) => (planPayments ?? []).filter((r) => r.item_id === itemId);
  const me = travelers.find((t) => t.user_id === user?.id) ?? null;
  const meId = me?.id ?? null;
  const editable = canEdit(me?.role) && !saved;
  /** Nothing here can be changed: the sample trip, or a saved copy with no connection. */
  const readOnly = Boolean(sample || saved);
  /** Your Venmo and Zelle, on all your trips; a database without Zelle yet saves the Venmo only. */
  const saveMyPay = async (venmo: string, zelle: string, where: string) => {
    if (zelleReady) await setMyPay(venmo, zelle);
    else await setMyVenmo(venmo);
    track("pay info saved", { where, has_venmo: Boolean(venmo.trim()), has_zelle: Boolean(zelle.trim()) });
    await reload();
  };
  const photo = photoFor(`${stops.map((s) => s.name).join(" ")} ${trip.name}`);
  // A plan's one bill. Own lines are kept apart: several per plan, and only some are readable.
  const expenseByItem = new Map(expenses.filter((e) => e.item_id && !e.own).map((e) => [e.item_id as string, e]));
  const { balances, transfers } = settle(expenses, travelers, payments ?? []);
  const handoff = readOnly || !paymentsReady ? null : openHandoff(handoffRaw, meId, transfers);
  const openSettleUp = (from: "money" | "what's next") => {
    setSettling(true);
    track("settle up viewed", { transfers: transfers.length, people: travelers.length, from });
  };
  const forgetHandoff = () => {
    clearHandoff(trip.id);
    setHandoffRaw(null);
  };
  /**
   * Before a payment is recorded (12/23): the same one may already be in, from the other person or a
   * second tap, and it would count twice; and one for more than is owed is often a typo. Asks first:
   * "already" means it was in, "no" that they changed their mind.
   */
  const okToRecord = async (d: Pick<PaymentDraft, "from" | "to" | "cents" | "paidOn">): Promise<"yes" | "no" | "already"> => {
    const latest = (await listPayments(trip.id)) ?? payments ?? [];
    const who = (id: string) => nameOf(travelers, id, meId);
    const twin = sameRecently(latest, d);
    if (twin) {
      const another = await confirmFirst({
        title: "Is this a second payment?",
        body: `${who(d.from)} paying ${who(d.to) === "You" ? "you" : who(d.to)} ${dollars(d.cents)} is already recorded for ${longDay(twin.paid_on)}. Recording it again counts it twice.`,
        action: "Yes, record another",
      });
      return another ? "yes" : "already";
    }
    const owed = -(settle(expenses, travelers, latest).balances[d.from] ?? 0);
    if (owed > 0 && d.cents > owed) {
      const sure = await confirmFirst({
        title: `Record ${dollars(d.cents)}?`,
        body: `${who(d.from) === "You" ? "You owe" : `${who(d.from)} owes`} ${dollars(owed)} in all, so this is ${dollars(d.cents - owed)} more than that.`,
        action: `Record ${dollars(d.cents)}`,
      });
      return sure ? "yes" : "no";
    }
    return "yes";
  };
  const recordHandoff = async (h: Handoff) => {
    const draft = { from: h.from, to: h.to, cents: h.cents, paidOn: todayIso() };
    const ok = await okToRecord(draft);
    if (ok !== "yes") {
      // Already in: the question is answered for good.
      if (ok === "already") forgetHandoff();
      setAskPaid(false);
      await reload();
      return;
    }
    await recordPayment(trip.id, { from: h.from, to: h.to, cents: h.cents, paidOn: todayIso(), method: h.method, note: "" });
    track("payment check answered", { answer: "paid", method: h.method });
    track("payment recorded", { method: h.method, from_settle_up: true, via: "paid check" });
    forgetHandoff();
    await reload();
  };
  const notYet = () => {
    if (handoff) track("payment check answered", { answer: "not yet", method: handoff.method });
    setAskPaid(false);
  };
  const openItem = dialog?.item ? (items.find((i) => i.id === dialog.item!.id) ?? dialog.item) : null;

  /**
   * T7: a booking's payment schedule, from import, as the plan's payments: each in dollars at today's
   * rate when it's in another currency, an unpaid one with a date on the payer's Actions list. The
   * database sets the plan's bill to what's been paid. The payer is whoever saved the review.
   */
  const saveImportedSchedule = async (item: Item, schedule: { amount_cents: number; due_day: string | null; paid: boolean }[], currency: string, payer: string) => {
    const rate = currency === "USD" ? 1 : ((await usdRate(currency))?.rate ?? null);
    const rows: PlanPaymentInput[] = [];
    for (const [position, p] of schedule.entries()) {
      const usd = rate == null ? p.amount_cents : toUsdCents(p.amount_cents, rate);
      const action =
        !p.paid && p.due_day ? await addAction(trip.id, paymentTodoTitle(item.title, position), payer, dueDayOk(p.due_day, trip.end_date) ? p.due_day : null) : null;
      rows.push({
        position,
        amount_cents: usd,
        currency: currency === "USD" ? null : currency,
        foreign_cents: currency === "USD" ? null : p.amount_cents,
        due_day: p.paid ? null : p.due_day,
        paid: p.paid,
        paid_on: p.paid ? p.due_day : null,
        paid_by: payer,
        action_id: action,
      });
    }
    await addPlanPayments(trip.id, item.id, rows);
    track("payment scheduled", { paid: rows.some((r) => r.paid), has_due: rows.some((r) => r.due_day), foreign: currency !== "USD", payments: rows.length, via: "import" });
  };

  /**
   * A booking's schedule onto a plan already on the trip (mergeSchedule): a payment the plan has keeps
   * its dollars and gains the booking's amount; the rest are added, the plan's bill standing in for
   * the deposit's charge when it has no schedule yet.
   */
  const mergeImportedSchedule = async (item: Item, schedule: { amount_cents: number; due_day: string | null; paid: boolean }[], currency: string, payer: string) => {
    const have = scheduleOf(item.id);
    const bill = expenseByItem.get(item.id);
    const steps = mergeSchedule(have, schedule, currency, bill?.total_cents ?? null);
    if (!steps.length) return;
    const rate = currency === "USD" ? 1 : ((await usdRate(currency))?.rate ?? null);
    const rows: PlanPaymentInput[] = [];
    for (const step of steps) {
      if (step.op === "label") {
        await updatePlanPayment(step.id, { currency: step.currency, foreign_cents: step.foreign_cents });
        continue;
      }
      const p = step.payment;
      const usd = step.dollars ?? (rate == null ? p.amount_cents : toUsdCents(p.amount_cents, rate));
      const action =
        !p.paid && p.due_day ? await addAction(trip.id, paymentTodoTitle(item.title, step.position), payer, dueDayOk(p.due_day, trip.end_date) ? p.due_day : null) : null;
      rows.push({
        position: step.position,
        amount_cents: usd,
        currency: currency === "USD" ? null : currency,
        foreign_cents: currency === "USD" ? null : p.amount_cents,
        due_day: p.paid ? null : p.due_day,
        paid: p.paid,
        paid_on: p.paid ? p.due_day : null,
        paid_by: bill?.paid_by ?? payer,
        action_id: action,
      });
    }
    // Together, so the database sets the bill from all of them at once.
    if (rows.length) await addPlanPayments(trip.id, item.id, rows);
    track("payment scheduled", { paid: schedule.some((r) => r.paid), has_due: schedule.some((r) => r.due_day), foreign: currency !== "USD", payments: have.length + rows.length, via: "merge" });
  };

  /** Saves the plans kept on import's review (an import, or a trip's description), with what was paid. */
  const saveImported = async (kept: Draft[], via: "import" | "description" | "email" = "import") => {
    for (const d of kept) {
      // T15: the cost in dollars (at today's rate for another currency), and as typed in that currency.
      const cents = draftUsdCents(d);
      const typedForeign = draftForeign(d);
      const stay = d.kind === "stay";
      // Paid with the amount to come (C27); a leg whose fare is on another (C26); a price in another
      // currency, converted at the day's rate and pending the card's charge (C28).
      const later = costToCome(d);
      const onFare = d.fareOn != null;
      const pending = atEstimate(d);
      // A payment schedule on the booking (T7): saved as the plan's payments instead of one paid bill.
      const schedule = d.source.payment_schedule ?? [];
      const scheduled = planPayments != null && d.payMode === "split" && schedule.length >= 2 && !d.mergeInto;
      // The same booking forwarded onto a plan already on the trip (Mike's 11/29 review): its schedule joins the plan's.
      const mergeScheduled = planPayments != null && schedule.length >= 2 && d.mergeInto != null && d.mergeInto.pay_mode === "split";
      const paid: PaidNow | undefined =
        !scheduled && !mergeScheduled && !onFare && d.paid && cents != null && meId
          ? d.payMode === "own"
            ? // An award ticket (T8): the cash part, marked with points.
              // T15: a booking in another currency keeps it on your own line, as written.
              { mode: "own", cents, withPoints: d.source.with_points === true, foreign: typedForeign ?? null }
            : {
                mode: "split",
                totalCents: d.perPerson && !stay ? cents * travelers.length : cents,
                paidBy: meId,
                // C28's converted price, marked pending on the expense the same way a typed one is (C33).
                foreign: pending && typedForeign ? { currency: typedForeign.currency, cents: d.perPerson && !stay ? typedForeign.cents * travelers.length : typedForeign.cents } : null,
              }
          : undefined;
      const notes = [
        d.notes.trim(),
        onFare ? `Fare paid with ${d.fareTitle ?? "the other leg"}: one cost for the round trip.` : "",
        pending && typedForeign && d.converted && cents != null
          ? `Priced ${foreignLabel(typedForeign.currency, typedForeign.cents)}: about ${dollars(cents)} at ${d.converted.rate} (European Central Bank, ${d.converted.date}). ${d.paid ? "Check what your card was charged." : "An estimate until it's paid."}`
          : "",
      ].filter(Boolean);
      // T1: the confirmation's times and the arrival day's part, whatever the review did to the day.
      const at = draftPlacement(d, trip);
      const input: ItemInput = {
        kind: d.kind,
        title: d.title.trim(),
        ...at,
        location: d.location.trim() || null,
        // The booking's or listing's page (C32); one that isn't a web address is left off.
        link: cleanLink(d.link).value,
        notes: notes.join("\n") || null,
        // Booked: Confirmed now, its cost to come (C21 lets a plan be Confirmed without one).
        // From the group chat (T11): talked about, not booked, so Suggested.
        status: d.source.from_chat ? "suggested" : later || (onFare && d.paid) ? "confirmed" : "planned",
        est_cents: paid || onFare ? null : cents,
        cost_type: d.perPerson && !stay ? "per_person" : "total",
        pay_mode: d.payMode,
      };
      // Already on the trip: fill in what it's missing instead of adding a second one (C25).
      const existing = d.mergeInto ? items.find((i) => i.id === d.mergeInto!.id) : undefined;
      let title = input.title;
      if (existing) {
        const patch = mergePatch(existing, input);
        // An each-pays-their-own plan with some costs in confirms itself once everyone's booked.
        if (patch.status === "confirmed" && existing.pay_mode === "own" && ownMarks.some((m) => m.item_id === existing.id)) delete patch.status;
        if (Object.keys(patch).length) await updateItem(existing.id, patch);
        track("plan merged", { kind: existing.kind, fields: Object.keys(patch).length, paid: Boolean(paid), renamed: Boolean(patch.title), via });
        if (paid && !costIsIn(existing)) await applyPaid({ ...existing, ...patch } as Item, paid, existing.status);
        if (mergeScheduled && meId) await mergeImportedSchedule({ ...existing, ...patch } as Item, schedule, d.currency, meId);
        // A general name ("Airbnb") takes the booking's (C34); the to-dos below use whichever it ends up with.
        title = patch.title ?? existing.title;
      } else {
        const added = await createPlan(input, paid, via);
        if (scheduled && meId) await saveImportedSchedule(added, schedule, d.currency, meId);
      }
      if (later && meId) {
        await addAction(trip.id, todoTitle("Add what you paid for ", title, ""), meId, null);
        track("cost to come", { kind: d.kind, via });
      }
      // A split bill's to-do comes with its pending mark (applyPaid); an own price or a leg on a fare gets it here.
      if (pending && d.paid && typedForeign && cents != null && meId && !(paid?.mode === "split" && paid.foreign)) {
        await addAction(trip.id, todoTitle("Check what your card was charged for ", title, ` (${foreignLabel(typedForeign.currency, typedForeign.cents)}, about ${dollars(cents)})`), meId, null);
      }
    }
    await reload();
  };

  /** Saves a move (or its Undo), showing the plan in its new slot until the trip reloads. */
  const applyMove = async (item: Item, patch: MovePatch) => {
    setMoving((m) => ({ ...m, [item.id]: patch }));
    try {
      await updateItem(item.id, patch);
      await reload();
    } finally {
      setMoving((m) => {
        const next = { ...m };
        delete next[item.id];
        return next;
      });
    }
  };

  /** Drag and drop: an Owner drops a plan on another part of the day, or on a day chip. */
  const moveItem = async (item: Item, day: string, part: DayPart) => {
    const move = movePlan(item, day, part, trip);
    if (!move) return;
    if ("error" in move) {
      setMoveNote({ text: `${item.title} can't go there: ${move.error}` });
      return;
    }
    // Until this save lands, no Undo is offered: an earlier note's Undo would undo the wrong move.
    setMoveNote({ text: `Moving ${item.title}...` });
    try {
      await applyMove(item, move.patch);
      track("plan moved", {
        kind: item.kind,
        days: nightsBetween(item.day, day),
        part_changed: move.patch.part !== move.before.part,
        time_cleared: Boolean(move.clearedTime),
      });
      setMoveNote({
        text: `Moved ${item.title} to ${longDay(day)}, ${PART_LABEL[part].toLowerCase()}.${move.clearedTime ? ` Its ${clock(move.clearedTime)} time was cleared.` : ""}`,
        undo: async () => {
          setMoveNote({ text: `Putting ${item.title} back...` });
          try {
            await applyMove(item, move.before);
            setMoveNote({ text: `Put ${item.title} back.` });
            track("plan move undone", { kind: item.kind });
          } catch (e) {
            setMoveNote({ text: `Couldn't undo: ${(e as Error).message}` });
          }
        },
      });
    } catch (e) {
      setMoveNote({ text: `Couldn't move ${item.title}: ${(e as Error).message}` });
    }
  };

  const actions: TimelineActions = {
    canEdit: editable,
    onMove: moveItem,
    onAdd: (day, part, kind = "activity") => setDialog({ item: null, day, part, kind }),
    onOpen: (item) => setDialog({ item, day: item.day, part: item.part, kind: item.kind }),
    exactCents: (item) => {
      // A payment schedule (T7): the whole price, paid and to come.
      const sched = scheduleOf(item.id);
      if (item.pay_mode !== "own" && sched.length) return summarize(sched).totalCents;
      if (item.pay_mode !== "own") return expenseByItem.get(item.id)?.total_cents ?? null;
      // Booked with no price (T2) has no price to show: never "$0".
      const line = ownLineOf(expenses, item.id, meId);
      return line && (line.total_cents > 0 || line.with_points) ? line.total_cents : null;
    },
    isOut: (item) => (meId ? !isGoing(item, meId, itemPeople) : false),
    // The green "$ ✓": on own-pay plans, your own cost is in (T2); a split bill, the group's bill is.
    paid: (item) => {
      // A payment schedule (T7): the green "$ ✓" only once every payment is paid.
      const sched = scheduleOf(item.id);
      if (item.pay_mode !== "own" && sched.length) return summarize(sched).allPaid;
      if (item.pay_mode !== "own" || !meId || !isGoing(item, meId, itemPeople)) return costIsIn(item);
      const mine = ownLineOf(expenses, item.id, meId);
      return Boolean(mine && (mine.total_cents > 0 || mine.with_points));
    },
    suggestedBy: (item) => suggestedBy(item, travelers, user?.id ?? null),
    aboard: (item) => {
      const on = goingList(item, travelers, itemPeople);
      return { names: on.map((t) => (t.id === meId ? "you" : t.name)), everyone: on.length === travelers.length && travelers.length > 0 };
    },
    schedule: (item) => (item.pay_mode !== "own" ? scheduleLabel(scheduleOf(item.id)) : null),
    note: (item) => {
      // "1 of 2 paid · next due Dec 11" (T7).
      const sched = item.pay_mode !== "own" ? scheduleLabel(scheduleOf(item.id)) : null;
      if (sched) return sched;
      if (item.pay_mode === "own") {
        // Everyone pays their own: "Planned, 2 of 5 booked" until everyone going has logged theirs.
        const p = ownProgress(item, travelers, itemPeople, ownMarks);
        const line = ownLineOf(expenses, item.id, meId);
        // Booked with no price (T2) shows no "yours $0.00".
        const mine = line && (line.total_cents > 0 || line.with_points) ? line : undefined;
        if (p.complete) return mine ? `Your own price${mine.with_points ? ": points + " + dollars(mine.total_cents) : ""} · everyone's booked` : "Everyone's booked";
        // A booked count only means something once there's a price to book (Mike's 11/19 review:
        // "0 of 1 booked" on a drive with no cost was confusing): someone has booked, the plan has
        // an estimate, or it's a flight.
        if (p.booked.size > 0 || (item.status === "planned" && (item.est_cents != null || item.kind === "flight"))) {
          // An award ticket (T8): "points + $42.39".
          return `${bookedLabel(p)}${mine ? ` · yours ${mine.with_points ? "points + " : ""}${dollars(mine.total_cents)}` : ""}`;
        }
      }
      const share = myShareOf(expenseByItem.get(item.id), meId);
      if (item.status === "confirmed" && share != null) return `Your share ${dollars(share)}`;
      // With two or more on the trip, the initials on the card say who's in (11/19).
      if (travelers.length > 1) return null;
      const n = goingList(item, travelers, itemPeople).length;
      if (item.kind === "flight") return `${n} on it`;
      return null;
    },
    going: (item) => goingBadge(goingList(item, travelers, itemPeople), travelers.length, meId),
    colorOf: (id) => personTone(travelers.findIndex((t) => t.id === id)),
    // An open part of a day is an invitation (12/7): Ask AI for that exact slot.
    onAsk: editable && !sample ? (day, part) => pickAdd("ideas", "slot", { day, part }) : undefined,
    votes: (item) => {
      if (!votes) return null;
      const on = votes.filter((v) => v.item_id === item.id);
      return { count: on.length, mine: on.some((v) => v.traveler_id === meId) };
    },
  };

  /** Dollars for a payment: as typed, or another currency at today's rate (the day it's marked paid). */
  const paymentDollars = async (cents: number, currency: string): Promise<number> => {
    if (currency === "USD") return cents;
    const rate = await usdRate(currency);
    if (!rate) throw new Error(`Couldn't get today's rate for ${currency}. Try again, or enter it in USD.`);
    return toUsdCents(cents, rate.rate);
  };

  /** A payment's dollars: what the card charged when it's paid and known, else as typed, or today's rate. */
  const newPaymentDollars = async (p: NewPayment): Promise<number> => (p.paid && p.charged_cents != null ? p.charged_cents : paymentDollars(p.amount, p.currency));

  /** A payment as its row, with its to-do made: one still to pay, with a date, goes on its payer's list, due that day. */
  const paymentRow = async (item: Item, p: NewPayment, position: number, usd: number): Promise<PlanPaymentInput> => ({
    position,
    amount_cents: usd,
    currency: p.currency === "USD" ? null : p.currency,
    foreign_cents: p.currency === "USD" ? null : p.amount,
    due_day: p.paid ? null : p.due_day,
    paid: p.paid,
    paid_on: p.paid ? (p.due_day ?? new Date().toISOString().slice(0, 10)) : null,
    paid_by: p.paid_by,
    action_id:
      !p.paid && p.due_day
        ? await addAction(trip.id, paymentTodoTitle(item.title, position), p.paid_by, dueDayOk(p.due_day, trip.end_date) ? p.due_day : null)
        : null,
  });

  /**
   * A payment added to a plan; the database then sets the plan's bill to what's been paid. A cost
   * already logged stays, as payment 1: whole when the new payment is on top of it, or less the new one
   * when that's part of it (12/23). It used to be replaced by the new payment without a word.
   */
  const addPayment = async (item: Item, p: NewPayment, as?: LoggedAs) => {
    const rows = scheduleOf(item.id);
    const usd = await newPaymentDollars(p);
    const bill = rows.length ? undefined : expenseByItem.get(item.id);
    const kept: PlanPaymentInput[] = [];
    if (bill && bill.total_cents > 0) {
      if (!as) throw new Error(`${dollars(bill.total_cents)} is already logged. Say if this payment is part of it or on top of it.`);
      const rest = loggedRemainder(bill.total_cents, usd, as);
      if (rest == null) throw new Error(`That's as much as the ${dollars(bill.total_cents)} already logged, or more. If it's a separate payment, pick On top of it.`);
      // Its amount in another currency is still right only when the whole of it stays.
      const whole = as === "extra" && bill.currency && bill.foreign_cents != null;
      kept.push({
        position: 0,
        amount_cents: rest,
        currency: whole ? bill.currency! : null,
        foreign_cents: whole ? bill.foreign_cents! : null,
        due_day: null,
        paid: true,
        paid_on: null,
        paid_by: bill.paid_by,
        action_id: null,
      });
    }
    const position = rows.length ? Math.max(...rows.map((r) => r.position)) + 1 : kept.length;
    await addPlanPayments(trip.id, item.id, [...kept, await paymentRow(item, p, position, usd)]);
    track("payment scheduled", { paid: p.paid, has_due: Boolean(p.due_day), foreign: p.currency !== "USD", charged: p.charged_cents != null, payments: rows.length + kept.length + 1, ...(kept.length ? { logged_as: as } : {}) });
    await reload();
  };

  /** A payment changed in the schedule (Mike's 11/29 review): its amount, currency, day, payer or paid; its to-do follows. */
  const editPayment = async (item: Item, row: PlanPayment, p: NewPayment) => {
    const foreignSame = (row.currency ?? "USD") === p.currency && (row.currency ? row.foreign_cents === p.amount : row.amount_cents === p.amount);
    // Unchanged amount on a paid payment keeps its dollars unless a card charge is typed.
    const usd = p.paid && p.charged_cents != null ? p.charged_cents : foreignSame && row.paid === p.paid ? row.amount_cents : await newPaymentDollars(p);
    let action = row.action_id;
    const title = paymentTodoTitle(item.title, row.position);
    const due = dueDayOk(p.due_day ?? "", trip.end_date) ? p.due_day : null;
    if (!p.paid && p.due_day) {
      if (action && todos.some((a) => a.id === action)) {
        await updateAction(action, { assignee: p.paid_by, due_day: due });
        await setActionDone(action, false);
      } else action = await addAction(trip.id, title, p.paid_by, due);
    } else if (action && todos.some((a) => a.id === action)) {
      if (p.paid) await setActionDone(action, true);
      else {
        await deleteAction(action);
        action = null;
      }
    }
    const patch = {
      amount_cents: usd,
      currency: p.currency === "USD" ? null : p.currency,
      foreign_cents: p.currency === "USD" ? null : p.amount,
      due_day: p.paid ? null : p.due_day,
      paid: p.paid,
      paid_on: p.paid ? (p.due_day ?? row.paid_on ?? new Date().toISOString().slice(0, 10)) : null,
      paid_by: p.paid_by,
      action_id: action,
    };
    await updatePlanPayment(row.id, patch);
    track("payment edited", { paid: p.paid, foreign: p.currency !== "USD", charged: p.charged_cents != null });
    await reload();
  };

  /** Marks a payment paid or not; its to-do follows (unless the to-do is what was just ticked). */
  const setPaymentPaid = async (row: PlanPayment, paid: boolean, fromTodo = false, chargedCents: number | null = null) => {
    const usd =
      paid && chargedCents != null ? chargedCents : paid && row.currency && row.foreign_cents != null ? await paymentDollars(row.foreign_cents, row.currency) : row.amount_cents;
    const patch = { paid, paid_on: paid ? new Date().toISOString().slice(0, 10) : null, amount_cents: usd };
    await updatePlanPayment(row.id, patch);
    if (row.action_id && !fromTodo) await setActionDone(row.action_id, paid);
    track("payment marked", { paid, from: fromTodo ? "todo" : "schedule", charged: chargedCents != null });
    await reload();
  };

  const removePayment = async (item: Item, row: PlanPayment) => {
    if (
      row.paid &&
      !(await confirmFirst({
        title: `Remove this ${dollars(row.amount_cents)} payment?`,
        body: `${item.title}'s cost goes down by that much and balances change. This can't be undone.`,
        action: "Remove payment",
        danger: true,
      }))
    )
      return;
    await deletePlanPayment(row.id);
    const todo = row.action_id ? todos.find((a) => a.id === row.action_id) : undefined;
    if (todo && !todo.done) await deleteAction(todo.id);
    await reload();
  };

  /**
   * In or out of a plan. Dropping yourself from a plan where everyone pays their own takes your own
   * line with you (T2, 11/24): only yours, so whoever booked keeps theirs and stays Confirmed. An
   * Owner taking someone else out leaves that person's line alone.
   */
  const changeGoing = async (item: Pick<Item, "id" | "pay_mode">, travelerId: string, going: boolean) => {
    if (!going && travelerId === meId && item.pay_mode === "own" && ownMarks.some((m) => m.item_id === item.id && m.traveler_id === travelerId)) {
      await clearOwnLine(item.id, travelerId);
    }
    await setGoing(item.id, travelerId, going);
  };

  /** PostHog: an own line was logged; and the plan's status, which follows the lines, if it moved. */
  const trackOwn = (item: Item, travelerId: string, cents: number, withPoints: boolean, before: ItemStatus, after: ItemStatus) => {
    track("own cost logged", {
      kind: item.kind,
      for_self: travelerId === meId,
      with_points: withPoints,
      has_amount: cents > 0,
      plan_status: after,
    });
    if (after !== before) {
      track("plan status changed", { kind: item.kind, from: before, to: after, who_pays: "own" });
      if (after === "confirmed") track("plan confirmed", { kind: item.kind, who_pays: "own", from_status: before });
    }
  };

  /**
   * Adds a plan, and when it's already paid logs the one bill (split evenly among who's in) or
   * your own line in the same step. Used by Add a plan and by AI import.
   */
  const createPlan = async (input: ItemInput, paid: PaidNow | undefined, via: "form" | "import" | "ai plan" | "description" | "email") => {
    // Rates are looked up before anything is saved, so one that fails doesn't leave half a plan.
    const partsUsd = paid?.mode === "parts" ? await Promise.all(paid.payments.map(newPaymentDollars)) : [];
    const added = await addItem(trip.id, input);
    // Flights are per person: whoever adds one is on it.
    if (added.kind === "flight" && meId) await setGoing(added.id, meId, true);
    track("plan added", {
      kind: input.kind,
      status: input.status,
      part: input.part,
      has_estimate: input.est_cents != null,
      who_pays: added.pay_mode,
      already_paid: Boolean(paid) && (paid?.mode !== "parts" || paid.payments.some((p) => p.paid)),
      via,
    });
    if (paid?.mode === "parts") {
      const rows: PlanPaymentInput[] = [];
      for (const [i, p] of paid.payments.entries()) rows.push(await paymentRow(added, p, i, partsUsd[i]));
      // The database makes the plan's bill from the ones already paid.
      await addPlanPayments(trip.id, added.id, rows);
      track("payment scheduled", { paid: rows.some((r) => r.paid), has_due: rows.some((r) => r.due_day), foreign: rows.some((r) => r.currency), payments: rows.length, payers: new Set(rows.map((r) => r.paid_by)).size, via: "add a plan" });
    } else if (paid) await applyPaid(added, paid, "new");
    return added;
  };

  /** Logs what was paid on a plan: the one bill (split evenly among who's in), or your own line. */
  /**
   * A cost in another currency (C33, Mike's call 11/21): the expense keeps the amount as written and is
   * an estimate until whoever paid enters what their card charged; that goes on their Actions list.
   * Only when the foreign amount changed, so re-saving doesn't mark a settled cost pending again.
   */
  const markForeign = async (
    expenseId: string | null,
    foreign: { currency: string; cents: number } | null | undefined,
    before: ExpenseRow | undefined,
    title: string,
    payer: string,
    usdCents: number,
  ) => {
    if (!expenseId) return;
    if (foreign && before?.currency === foreign.currency && before?.foreign_cents === foreign.cents) return;
    if (!foreign && !before?.currency) return;
    await setExpenseFx(expenseId, foreign ?? null);
    if (foreign) {
      await addAction(trip.id, todoTitle("Check what your card was charged for ", title, ` (${foreignLabel(foreign.currency, foreign.cents)}, about ${dollars(usdCents)})`), payer, null);
      track("foreign cost", { currency: foreign.currency });
    }
  };

  const applyPaid = async (item: Item, paid: PaidNow, from: Item["status"] | "new") => {
    if (paid.mode === "split") {
      const inIds = item.kind === "flight" ? (meId ? [meId] : []) : travelers.map((t) => t.id);
      const parts = splitEqually(paid.totalCents, inIds);
      await confirmItem(item.id, paid.totalCents, paid.paidBy, "even", inIds.map((id) => ({ traveler_id: id, amount_cents: parts[id] })), travelers.map((t) => t.id));
      if (paid.foreign) await markForeign(await expenseIdForItem(item.id), paid.foreign, undefined, item.title, paid.paidBy, paid.totalCents);
      track("plan confirmed", { kind: item.kind, split: "even", people: inIds.length, from_status: from, who_pays: "split" });
      track("plan status changed", { kind: item.kind, from: from === "new" ? "planned" : from, to: "confirmed", who_pays: "split" });
    } else if (paid.mode === "own" && meId) {
      const after = await logOwnLine(item.id, meId, paid.cents, paid.withPoints, [], paid.foreign);
      trackOwn(item, meId, paid.cents, paid.withPoints, from === "new" ? "planned" : from, after);
    } else if (paid.mode === "later" && meId) {
      // Paid, the amount to come (C27): the plan is already Confirmed; adding it waits on your Actions list.
      await addAction(trip.id, todoTitle("Add what you paid for ", item.title, ""), meId, null);
      track("cost to come", { kind: item.kind, via: "form" });
    }
  };

  /** T9: Import, Add or Ask AI, from the laptop's buttons, the phone's + sheet, or an empty slot. */
  const pickAdd = (choice: AiChoice, from: "buttons" | "sheet" | "slot", slot?: { day: string; part: DayPart }) => {
    track("add picked", { choice, from });
    if (choice === "bookings") setImporting(true);
    else if (choice === "hand") setDialog({ item: null, day: active ?? trip.start_date, part: "day", kind: "activity" });
    else {
      // T10: Ask AI, with the slot written in when it came from one.
      setAskSlot(slot ?? null);
      setAskSeed(null);
      setAskAlt(false);
      setAsking(true);
    }
  };

  /** To a day in the itinerary, from the cards above it, whichever view it's in. */
  const jumpToDay = (day: string) => {
    if (view === "days") return jump(day);
    setView("days");
    window.setTimeout(() => jump(day), 50);
  };
  const openPlan = (item: Item) => setDialog({ item, day: item.day, part: item.part, kind: item.kind });
  /** Its cost is in: one bill logged, or everyone going has logged their own (the $ check, C21). */
  function costIsIn(item: Item): boolean {
    return item.pay_mode === "own" ? ownProgress(item, travelers, itemPeople, ownMarks).complete : expenseByItem.has(item.id);
  }
  const lineCount = moneyLines(expenses, payments, meId).length;
  // Each renders once, where the layout puts it: a phone shows the list under the Money summary and
  // Travel and lodging atop the itinerary; desktop shows them in the main column and the sidebar.
  const moneyList = (id: string) => (
    <MoneyList
      id={id}
      expenses={expenses}
      payments={payments}
      items={items}
      travelers={travelers}
      meId={meId}
      myUserId={saved ? null : (user?.id ?? null)}
      canEdit={editable}
      onOpenPlan={openPlan}
      onOpenExpense={(e) => setExpenseTarget({ kind: "general", expense: e })}
      onEditPayment={(p) => {
        setEditingPaymentId(p.id);
        setPaymentTarget({ from: p.from_traveler, to: p.to_traveler, cents: p.amount_cents, paidOn: p.paid_on, method: p.method, note: p.note ?? "" });
      }}
    />
  );
  const firstPlan = () => document.querySelector('main .item-card:not([data-continued="true"])');
  const startTour = () => {
    // Desktop: the tour runs on Overview, where every section is on the page at once.
    if (wide) setTab("overview");
    setTouring(true);
    track("tour started", { auto: false });
  };
  const tourSteps: TourStep<Tab>[] = [
    {
      id: "itinerary",
      tab: "itinerary",
      title: "Your itinerary",
      body: "Each day runs morning to night, with where you're staying at the end. Suggested plans are dotted, Planned ones are solid, and the green $ check means paid. What's next says what's worth doing now, and Week and Map show the whole trip.",
      target: () => document.querySelector('[data-tour="itinerary"]'),
    },
    ...(editable
      ? [
          {
            id: "add",
            tab: "itinerary" as Tab,
            title: "Add plans",
            body: wide
              ? "Three ways to add a plan: Import turns a booking (an email, a PDF, a screenshot) into plans, Add is by hand, and Ask AI finds ideas. Or tap Add or Ideas on any open part of a day. Import also has this trip's own email address: forward a booking there."
              : "Add, at the bottom of the itinerary, adds a plan three ways: Import a booking (an email, a PDF, a screenshot), Add one by hand, or Ask AI for ideas. Or tap Add or Ideas on any open part of a day.",
            // T9: the three buttons on a laptop, the floating Add on a phone.
            target: () => document.querySelector(wide ? '[data-tour="add"]' : '[data-tour="add-phone"]'),
          },
        ]
      : []),
    ...(items.length
      ? [
          {
            id: "plan",
            tab: "itinerary" as Tab,
            title: "Tap a plan",
            body: `See who's going and say I'm in or I'm out; its cost and who pays are inside. On a Suggested plan, I want this tells the group you'd like it.${editable ? (wide ? " Drag a plan to move it to another day or part of the day." : " Press and hold a plan to drag it to another day or part of the day.") : ""}`,
            target: firstPlan,
          },
        ]
      : []),
    // Logistics (12/7): only where the trip has the tab. A laptop's tour stays on Overview, so it rings the tab.
    ...(logistics
      ? [
          {
            id: "logistics",
            tab: "logistics" as Tab,
            title: "Logistics",
            body: "Dates, transit, lodging and actions, each in a line: what's settled, or what's still waiting on you. Open one for the detail: mark the days you're free on a calendar, see everyone's flights, vote on places to stay, and the to-dos, local tips and packing list.",
            target: () => document.querySelector(wide ? '[data-tour="tab-logistics"]' : '[data-testid="logistics-pane"]'),
          },
        ]
      : []),
    {
      id: "money",
      tab: "money",
      title: "Money",
      body: `Your balance and everyone's. ${editable ? "When a plan is booked, open it and tap Confirm and log the cost. " : ""}Costs can be in any currency. Settle up shows the fewest payments to even out, with Pay with Venmo, and every cost and payment is a tap away. TripTab never moves money itself.`,
      target: () => document.querySelector('section[aria-labelledby="money-title"]'),
    },
    {
      id: "todo",
      tab: "todo",
      title: "Actions",
      body: "What still needs doing before the trip, who's on it and by when, with local tips and your own packing list.",
      target: () => document.querySelector('section[aria-labelledby="actions-title"]'),
    },
    {
      id: "people",
      tab: "people",
      title: "People",
      body: editable
        ? "Tap Invite, or copy the group link here, and drop it in your group chat: each person picks their name and they're on the trip. Your Venmo, Zelle and phone come from Your profile."
        : "Everyone on the trip, and how each of them gets paid back. Your own Venmo, Zelle and phone come from Your profile.",
      target: () => document.querySelector('section[aria-labelledby="people-title"]'),
    },
    {
      id: "help",
      tab: "itinerary",
      title: "Help, any time",
      body: "This line is at the bottom of every page: Show me around replays this tour, Guide explains each part of TripTab, and Send feedback is for a bug or something you'd like added.",
      target: () => document.querySelector('[data-tour="help"]'),
    },
  ];

  const travelCard = (
    <TravelCard
      items={items}
      travelers={travelers}
      itemPeople={itemPeople}
      meId={meId}
      compact={!wide}
      onOpen={openPlan}
      onStops={editable ? () => setSettingsOpen(true) : undefined}
      collapsible={!overview}
    />
  );
  /** A plan's panel, in its two halves, to read (brief) or in the form. */
  const planPanel = (item: Item, section: "going" | "cost", brief: boolean) => (
    // Locked on a saved copy (no connection), to look at only.
    <SavedLock on={Boolean(saved)}>
    <PlanPanel
              section={section}
              brief={brief}
              votes={
                votes
                  ? {
                      names: travelers.filter((t) => votes.some((v) => v.item_id === item.id && v.traveler_id === t.id)).map((t) => (t.id === meId ? "You" : t.name)),
                      mine: votes.some((v) => v.item_id === item.id && v.traveler_id === meId),
                    }
                  : null
              }
              onVote={
                meId
                  ? async (on) => {
                      await setVote(item.id, meId, on);
                      track(on ? "plan voted" : "plan vote removed", { kind: item.kind });
                      await reload();
                    }
                  : undefined
              }
              tripName={trip.name}
              item={item}
              travelers={travelers}
              itemPeople={itemPeople}
              meId={meId}
              expense={expenseByItem.get(item.id)}
              expenses={expenses}
              ownMarks={ownMarks}
              canEdit={editable}
              hasPayments={scheduleOf(item.id).length > 0}
              onPayMode={async (mode) => {
                await updateItem(item.id, { pay_mode: mode });
                track("plan updated", { kind: item.kind, status: item.status, who_pays: mode });
                await reload();
              }}
              onLogOwn={async (travelerId, cents, withPoints, forIds, foreign) => {
                const after = await logOwnLine(item.id, travelerId, cents, withPoints, forIds, foreign);
                trackOwn(item, travelerId, cents, withPoints, item.status, after);
                if (forIds.length > 0) track("bought for others", { kind: item.kind, covered: forIds.length + 1 });
                await reload();
              }}
              onClearOwn={async (travelerId) => {
                const after = await clearOwnLine(item.id, travelerId);
                if (after !== item.status) {
                  track("plan status changed", { kind: item.kind, from: item.status, to: after, who_pays: "own" });
                }
                await reload();
              }}
              onGoing={async (travelerId, going) => {
                await changeGoing(item, travelerId, going);
                if (travelerId === meId) track(going ? "opted in" : "opted out", { kind: item.kind });
                await reload();
              }}
              onConfirm={() => {
                setExpenseTarget({ kind: "item", item: item, expense: expenseByItem.get(item.id) });
                setDialog(null);
              }}
            />
    </SavedLock>
  );
  /** A plan's cost logged in full, with no payments yet: the first one added says how it fits. */
  const loggedCost = (item: Item) => {
    const bill = scheduleOf(item.id).length ? undefined : expenseByItem.get(item.id);
    return bill && bill.total_cents > 0 ? { logged: bill.total_cents, loggedBy: bill.paid_by === meId ? "you" : (travelers.find((t) => t.id === bill.paid_by)?.name ?? "someone") } : {};
  };
  const planCost = (item: Item, brief: boolean) => (
    <>
      {planPanel(item, "cost", brief)}
            {/* A payment schedule (T7): one bill, paid in parts. */}
            {planPayments && item.pay_mode === "split" && (!brief || scheduleOf(item.id).length > 0 || item.status !== "suggested") && (
              <PaymentSchedule
                item={item}
                rows={scheduleOf(item.id)}
                travelers={travelers}
                meId={meId}
                canEdit={editable}
                brief={brief}
                {...loggedCost(item)}
                price={planPrice(item)}
                onAdd={(p, as) => addPayment(item, p, as)}
                onEdit={(row, p) => editPayment(item, row, p)}
                onPaid={(row, paid, charged) => setPaymentPaid(row, paid, false, charged ?? null)}
                onRemove={(row) => removePayment(item, row)}
              />
            )}
    </>
  );

  const sections = (
    [
      ["itinerary", "Itinerary", CalendarDays],
      // Logistics (12/7): only where the database has it, so the bar never shows an empty tab.
      // Explore (Mike's ask, 12/12): ideas to build the itinerary from. Not on the sample trip, or with no connection.
      ...(!readOnly ? ([["explore", "Explore", Binoculars]] as const) : []),
      ...(logistics ? ([["logistics", "Logistics", Compass]] as const) : []),
      ["money", "Money", Wallet],
      // Actions is a row under Logistics now (Mike's call, 12/12), so the bottom bar has room for Explore.
      ...(logistics ? [] : ([["todo", "Actions", ListChecks]] as const)),
      ["people", "People", Users],
    ] as const
  );

  // Your plans, with your own status on them: what the calendar dialog chooses from.
  const myPlans = shownItems.filter((i) => (meId ? isGoing(i, meId, itemPeople) : true));

  // A phone's bottom bar keeps five (Mike's ask, 12/13): Explore in the middle, raised, two on each
  // side, and People becomes Trip (People with the trip's settings). Add floats on the itinerary.
  const BAR_CENTER: Tab = "explore";
  const barLabel = (key: Tab, label: string) => (key === "people" ? "Trip" : label);
  const barRest = sections.filter(([key]) => key !== BAR_CENTER);
  const barCenter = sections.find(([key]) => key === BAR_CENTER);

  const peopleCard = (
    <SavedLock on={Boolean(saved)}>
    <PeopleCard
      trip={trip}
      travelers={travelers}
      link={link}
      meId={me?.id ?? null}
      canEdit={editable}
      onAdd={() => setAddingPerson(true)}
      onRole={async (t, role) => {
        await setRole(t.id, role);
        await reload();
      }}
      onRemove={async (t) => {
        await removeTraveler(t.id);
        await reload();
      }}
      onEditPerson={async (t, p) => {
        await editPerson(t.id, p);
        await reload();
      }}
      onReplace={async (t, w) => {
        await replacePlaceholder(t.id, w.id);
        track("placeholder replaced");
        await reload();
      }}
      onFreeSpot={async (t) => {
        await freeSpot(t.id);
        track("spot freed");
        await reload();
      }}
      tastes={tastes}
      payReady={paymentsReady}
      zelleReady={zelleReady}
      onEditMyPay={() => setEditingPay(true)}
      onVenmoFor={(t) => setVenmoForPerson(t)}
      linkControls={{
        onChange: async (patch) => {
          await updateLink(trip.id, patch);
          await reload();
        },
        onReset: async () => {
          await resetLink(trip.id);
          await reload();
        },
      }}
    />
    </SavedLock>
  );

  return (
    <div className="relative min-h-dvh">
      <PhotoFrame src={photo} />
      <div className="relative z-10">
        <TopBar
          back={sample ? { to: "/", label: "TripTab" } : { to: "/trips", label: "My trips" }}
          title={
            // T3 (Mike's 11/23 test): an Owner renames or deletes the trip where they'd look, its name.
            // The header's Trip settings button is back too (Mike's C62, 11/24).
            editable ? (
              <button
                type="button"
                data-testid="trip-name"
                title="Rename the trip, change its stops and dates, or delete it"
                className="inline-flex max-w-full items-center gap-1.5 rounded-lg text-left hover:underline hover:underline-offset-4"
                onClick={() => {
                  setSettingsOpen(true);
                  track("trip settings opened", { from: "name" });
                }}
              >
                <span className="truncate">{trip.name}</span>
                <Pencil className="size-3.5 shrink-0 opacity-60" aria-hidden />
                <span className="sr-only">: rename, dates or delete</span>
              </button>
            ) : (
              trip.name
            )
          }
          subtitle={`${dateRange(trip.start_date, trip.end_date)}${stops.length ? ` · ${stops.map((s) => s.name).join(", ")}` : ""}`}
        >
          <Button
            variant="glass"
            size="sm"
            className="!hidden lg:!inline-flex"
            aria-label="Add your plans to your calendar"
            title="Add your plans to your calendar"
            onClick={() => setCalendarOpen(true)}
          >
            <CalendarPlus /> <span className="hidden md:inline">Calendar</span>
          </Button>
          {editable && link && (
            <Button
              variant="glass"
              size="sm"
              aria-label="Invite the group"
              title="Invite the group"
              onClick={() => {
                setInviting(true);
                track("invite opened", { from: "header", people: travelers.length });
              }}
            >
              <UserPlus /> <span className="hidden md:inline">Invite</span>
            </Button>
          )}
          {!readOnly && (
          <Button
            variant="glass"
            size="sm"
            className="!hidden lg:!inline-flex"
            aria-label="PDF itinerary"
            title="PDF itinerary"
            onClick={() => navigate(`/trips/${trip.id}/print`)}
          >
            <FileText /> <span className="hidden md:inline">PDF</span>
          </Button>
          )}
          {/* Trip settings for Owners (Mike's C62, 11/24, reversing the 11/23 removal): an icon on a phone. */}
          {editable && (
            <Button
              variant="glass"
              size="sm"
              aria-label="Trip settings"
              title="Trip settings: rename, stops and dates, or delete"
              onClick={() => {
                setSettingsOpen(true);
                track("trip settings opened", { from: "header" });
              }}
            >
              <Settings /> <span className="hidden md:inline">Settings</span>
            </Button>
          )}
          {/* Five buttons don't fit a phone's header; there, Help is the line at the bottom of the page. */}
          <HelpButton help={help} className="!hidden sm:!inline-flex" />
          {me && (
            <span className="hidden rounded-full bg-white/80 px-2.5 py-1 text-xs font-semibold text-gold-dark lg:inline">
              You're {me.role === "owner" ? "an" : "a"} {ROLE_LABEL[me.role]}
            </span>
          )}
        </TopBar>
        {sample ? (
          <SampleBanner />
        ) : saved ? (
          <SavedCopyBanner at={saved}>You can look at everything; changes wait until you're back online.</SavedCopyBanner>
        ) : (
          <ConfirmBanner />
        )}

        {/* Desktop: the trip's sections as a banner under the header (Mike's call, 11/23). Overview is
            the itinerary with every card beside it; each other tab is that section with room to itself. */}
        <nav aria-label="Trip sections" data-testid="top-tabs" className="liquid [--glass-shadow:0_4px_14px_rgb(24_24_37/0.1)] sticky top-16 z-30 hidden border-x-0 border-t-0 lg:block">
          <div className="mx-auto flex h-12 max-w-6xl items-center gap-1.5 px-6" role="tablist">
            {([["overview", "Overview", LayoutDashboard], ...sections] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                data-tour={`tab-${key}`}
                onClick={() => pickTab(key)}
                className={`inline-flex h-9 items-center gap-2 rounded-full px-4 font-display text-sm transition-colors ${
                  tab === key ? "bg-primary font-bold text-primary-foreground shadow-md" : "font-semibold text-foreground hover:bg-white/70"
                }`}
              >
                <Icon className="size-4" /> {label}
                {key === "people" && (
                  <span aria-hidden className={`rounded-full px-1.5 text-2xs font-bold leading-4 ${tab === key ? "bg-white text-foreground" : "bg-foreground text-white"}`}>
                    {travelers.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </nav>

        {/* On a phone the bottom bar covers the last 5.75rem (plus the home indicator), so the page ends above it;
            on the itinerary the floating Add needs 4rem more. */}
        <div className={`mx-auto max-w-6xl px-4 ${editable && tab === "itinerary" ? "pb-[calc(9.5rem+env(safe-area-inset-bottom))]" : "pb-[calc(5.75rem+env(safe-area-inset-bottom))]"} sm:px-6 lg:pb-0 ${overview ? "grid grid-cols-[minmax(0,1fr)_380px] gap-8" : ""}`}>
          <main className={overview || tab === "itinerary" ? "" : "hidden"}>
            <>
            {/* With Logistics (12/7), the travel summary moves there from the top of the itinerary. */}
            {!overview && !logistics && travelCard}
            {(overview || (!wide && tab === "itinerary")) && (
              <>
              <TodayCard
                days={days}
                items={shownItems}
                weather={weather}
                isMine={(item) => !meId || isGoing(item, meId, itemPeople)}
                who={(item) => {
                  const on = goingList(item, travelers, itemPeople).length;
                  return travelers.length < 2 ? null : on === travelers.length ? "Everyone" : `${on} of ${travelers.length} in`;
                }}
                logCost={(item) => {
                  if (!meId || readOnly) return null;
                  // Your own price goes in on the plan; so does a bill paid in parts, on its schedule.
                  if (item.pay_mode === "own") return ownLineOf(expenses, item.id, meId) ? null : () => openPlan(item);
                  if (!editable || expenseByItem.has(item.id)) return null;
                  if (scheduleOf(item.id).length) return () => openPlan(item);
                  return () => {
                    track("confirm opened", { from: "today", kind: item.kind });
                    setExpenseTarget({ kind: "item", item, expense: undefined });
                  };
                }}
                onOpen={openPlan}
                onLogOther={editable ? () => setExpenseTarget({ kind: "general" }) : undefined}
                onAdd={editable ? (day, part) => setDialog({ item: null, day, part, kind: "activity" }) : undefined}
                onSeeDay={jumpToDay}
              />
              <WhatsNext
                compact={!wide}
                days={days}
                items={items}
                travelers={travelers}
                meId={sample ? null : meId}
                votedByMe={(item) => Boolean(votes?.some((v) => v.item_id === item.id && v.traveler_id === meId))}
                transfers={transfers}
                weather={weather}
                onJump={jumpToDay}
                onSettle={() => {
                  // Money sits behind it, so closing Settle up shows what the balance is made of.
                  pickTab("money");
                  openSettleUp("what's next");
                }}
              />
              </>
            )}
            {meId && travelers.length > 1 && items.length > 0 && (
              <YourPlans
                items={shownItems}
                itemPeople={itemPeople}
                expenses={expenses}
                meId={meId}
                share={myNumbers(expenses, meId, payments ?? []).share}
                balance={balances[meId] ?? 0}
                onGoing={saved ? undefined : async (item, going) => {
                  await changeGoing(item, meId, going);
                  track(going ? "opted in" : "opted out", { kind: item.kind, from: "your plans" });
                  await reload();
                }}
                onOpen={openPlan}
              />
            )}
            {editable && bundle.inbox && bundle.inbox.length > 0 && (
              <div className="pt-4 sm:pt-6">
                <InboxBanner
                  items={bundle.inbox}
                  travelers={travelers}
                  onReview={(item) => {
                    track("inbox review opened", { plans: item.plans.length });
                    setReviewingInbox(item);
                  }}
                  onDismiss={async (item) => {
                    await markInbox(item.id, "dismissed");
                    track("inbox dismissed", { status: item.status });
                    await reload();
                  }}
                  onReadHeld={async (item, mine) => {
                    await readHeldEmail(item.id, mine);
                    track("inbox held read", { mine });
                    await reload();
                  }}
                />
              </div>
            )}
            {editable && link && travelers.length === 1 && (
              <InviteCard
                trip={trip}
                link={link}
                onAddPerson={() => setAddingPerson(true)}
                onTurnOn={async () => {
                  await updateLink(trip.id, { enabled: true });
                  await reload();
                }}
              />
            )}
            {editable && (parked.ideas > 0 || parked.bookings > 0) && (
              <div role="status" data-testid="parked-review" className="glass-card-solid mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-4 sm:mt-6">
                <Sparkles className="size-5 shrink-0 text-primary" />
                <p className="min-w-0 flex-1 text-sm text-foreground">
                  <span className="font-semibold">
                    {parked.ideas > 0
                      ? `${parked.ideas} ${parked.ideas === 1 ? "idea" : "ideas"} from AI help ${parked.ideas === 1 ? "is" : "are"} waiting.`
                      : `${parked.bookings} ${parked.bookings === 1 ? "plan" : "plans"} from your bookings ${parked.bookings === 1 ? "is" : "are"} waiting.`}
                  </span>{" "}
                  Nothing is on the trip until you add it.
                </p>
                <Button size="sm" onClick={() => (parked.ideas > 0 ? setPlanning(true) : setImporting(true))}>
                  Review
                </Button>
                <Button
                  size="sm"
                  variant="glass"
                  onClick={() => {
                    // A fresh dialog: the shut one's review goes with it.
                    setParked({ ideas: 0, bookings: 0 });
                    setParkNonce((n) => n + 1);
                  }}
                >
                  Discard
                </Button>
              </div>
            )}
            <div className="pb-3 pt-4 sm:pt-6">
              <div data-tour="itinerary" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <h2 className="font-display text-xl font-bold italic sm:text-2xl">Your Itinerary</h2>
                {/* One row, phones included (Mike's call 11/23): the swatches say dotted and solid. */}
                <p data-testid="legend" className="inline-flex items-center gap-x-2 whitespace-nowrap rounded-full bg-white/45 px-2.5 py-1 text-2xs text-muted-foreground backdrop-blur-sm sm:gap-x-3 sm:px-3">
                  <span className="inline-flex items-center gap-1 font-medium text-foreground/85"><span aria-hidden className="inline-block h-3 w-4 rounded-[4px] border-2 border-dotted border-foreground/55" />Suggested</span>
                  <span className="inline-flex items-center gap-1 font-medium text-foreground/85"><span aria-hidden className="inline-block h-3 w-4 rounded-[4px] border-2 border-foreground/55 bg-white/70" />Planned</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-green-900">
                    Confirmed <span className="inline-flex items-center rounded-full bg-white/75 px-1 text-2xs font-bold text-green-800"><Check className="size-2.5" strokeWidth={3} /></span>
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-green-900">
                    Paid <span className="inline-flex items-center rounded-full bg-white/75 px-1 text-2xs font-bold text-green-800">$<Check className="size-2.5" strokeWidth={3} /></span>
                  </span>
                </p>
              </div>
              {/* One row too: the view on the left, adding on the right. */}
              <div data-testid="itinerary-actions" className="mt-3 flex items-center justify-between gap-2">
                <div className="shrink-0 [&>div]:flex-nowrap max-sm:[&_button]:px-3">
                <Segmented
                  dark={false}
                  label="Itinerary view"
                  value={view}
                  onChange={(v) => {
                    setView(v);
                    if (v === "week") track("week view opened", { days: days.length });
                    if (v === "map") track("map opened", { where: "itinerary" });
                  }}
                  options={[
                    { value: "days", label: wide ? "Day by day" : "Days" },
                    { value: "week", label: "Week" },
                    // The map draws nothing without a connection, and its code isn't kept on the device.
                    ...(saved ? [] : [{ value: "map" as const, label: "Map" }]),
                  ]}
                />
                </div>
                {/* T9 (Mike's C59, 11/24): three ways to add, on a laptop. A phone has them under the bottom bar's +. */}
                {editable && wide && (
                  <div className="flex shrink-0 gap-2" data-tour="add">
                    <Button size="sm" variant="glass" className="!bg-white/60 font-semibold" onClick={() => pickAdd("bookings", "buttons")}>
                      <FileUp /> Import
                    </Button>
                    <Button size="sm" onClick={() => pickAdd("hand", "buttons")}>
                      <Plus /> Add
                    </Button>
                    <Button size="sm" variant="glass" className="!bg-white/60 font-semibold" onClick={() => pickAdd("ideas", "buttons")}>
                      <Sparkles /> Ask AI
                    </Button>
                  </div>
                )}
              </div>
            </div>
            {error && <ErrorNote>{error}</ErrorNote>}
            {view === "map" && !saved ? (
              <div className="pb-16">
                <div className="mb-2 flex items-center gap-2">
                  <select className="field !h-9 !w-auto text-sm" value={mapDay ?? ""} onChange={(e) => setMapDay(e.target.value || null)} aria-label="Map day">
                    <option value="">All days</option>
                    {days.map((d) => (
                      <option key={d.date} value={d.date}>
                        {shortDate(d.date)}
                      </option>
                    ))}
                  </select>
                </div>
                <Suspense fallback={<Spinner />}>
                  <TripMap items={items} stops={stops} options={logistics?.options ?? []} people={travelers.length} day={mapDay} onOpenItem={openPlan} onOpenOption={() => pickTab("logistics")} />
                </Suspense>
              </div>
            ) : view === "week" ? (
              <WeekView days={days} actions={actions} />
            ) : (
              <MovePlans onMove={moveItem}>
                <DayChips days={days} active={active} onPick={jump} />
                <div className="divide-y divide-foreground/10 pb-6">
                  {days.map((d, i) => (
                    <DayBlock key={d.date} day={d} last={i === days.length - 1} actions={actions} weather={weather[d.date]} foldEmpty={!wide} startOpen={i === 0 && items.length === 0} />
                  ))}
                </div>
                <div className="pb-10">
                  <WeatherCredit weather={weather} />
                </div>
              </MovePlans>
            )}
            </>
          </main>

          <aside
            className={`pb-16 pt-4 sm:pt-6 ${
              overview
                ? "sticky top-28 max-h-[calc(100dvh-7rem)] space-y-4 self-start overflow-y-auto"
                : wide && tab === "money"
                  ? "grid grid-cols-[380px_minmax(0,1fr)] items-start gap-8"
                  : wide && tab === "logistics"
                    ? ""
                  : wide && tab === "explore"
                    ? ""
                  : `space-y-4 ${wide ? "mx-auto max-w-2xl" : ""}`
            } ${tab === "itinerary" ? "hidden" : ""}`}
          >
            {!readOnly && !overview && tab === "explore" && (
              <ExplorePane
                trip={trip}
                stops={stops}
                items={items}
                ideas={ideas}
                canEdit={editable}
                canVoteLodging={Boolean(logistics && meId)}
                lodgingTitles={(logistics?.options ?? []).map((o) => o.title)}
                tastesShared={tastes.length}
                onFind={async (where, category, ask) => {
                  const r = await exploreIdeas(trip.id, where, category, ask);
                  track("explore ideas found", { category: ask ? "ask" : (category ?? "all"), ideas: r.ideas.length, tastes: r.tastes_used, cost_usd: r.usage?.cost_usd ?? null });
                  await reloadIdeas();
                  return r;
                }}
                onAdd={async (idea, day, part) => {
                  await createPlan(
                    {
                      kind: itemKindFor(idea.category),
                      title: idea.title,
                      day,
                      part,
                      end_day: null,
                      location: idea.location,
                      link: mapsLink(idea.title, idea.location),
                      notes: ideaNotes(idea),
                      status: "suggested",
                      est_cents: null,
                      cost_type: "total",
                      ...(idea.best_time && /^([01]?\d|2[0-3]):[0-5]\d$/.test(idea.best_time) ? { start_time: idea.best_time } : {}),
                    },
                    undefined,
                    "ai plan",
                  );
                  track("explore idea added", { category: idea.category, price_level: idea.price_level, event: Boolean(idea.best_day) });
                  await reload();
                }}
                onAddStay={async (idea) => {
                  if (!meId) return;
                  await addLodging(trip.id, meId, {
                    title: idea.title,
                    url: idea.source_url,
                    photo_url: null,
                    price_cents: null,
                    price_basis: "total",
                    notes: [idea.description, idea.why].filter(Boolean).join(" ").slice(0, 500) || null,
                    place: idea.location,
                  });
                  track("explore idea added", { category: "stay", price_level: idea.price_level, event: false });
                  await reload();
                }}
                onRemove={async (idea) => {
                  await removeIdea(idea.id);
                  track("explore idea removed", { category: idea.category });
                  await reloadIdeas();
                }}
                onOpenPlan={openPlan}
              />
            )}
            {logistics && (
              <div
                className={`${!overview && tab === "logistics" ? "" : "hidden"} space-y-4 ${wide ? "mx-auto max-w-2xl" : ""}`}
                data-testid="logistics-pane"
              >
                {!logiPage && (
                  <LogisticsRows
                    onOpen={(p) => {
                      setLogiPage(p);
                      track("logistics opened", { page: p });
                      window.scrollTo({ top: 0 });
                    }}
                    rows={[
                      { page: "dates", summary: datesSummary(trip, stops, logistics, travelers, sample ? null : meId) },
                      { page: "transit", summary: transitSummary(items, itemPeople, travelers, sample ? null : meId, new Date().toLocaleDateString("en-CA")) },
                      { page: "lodging", summary: lodgingSummary(items, logistics, travelers, sample ? null : meId) },
                      { page: "actions", summary: actionsSummary(todos, sample ? null : meId) },
                    ]}
                  />
                )}
                {logiPage && (
                  <LogisticsBack
                    page={logiPage}
                    onBack={() => {
                      setLogiPage(null);
                      setWeighing(false);
                    }}
                  />
                )}
                {logiPage === "dates" && (
                <DatesCard
                  trip={trip}
                  stops={stops}
                  bundle={logistics}
                  travelers={travelers}
                  meId={readOnly ? null : meId}
                  canEdit={editable}
                  onStops={editable ? () => setSettingsOpen(true) : undefined}
                  booked={bookedPlans(items, [...expenses, ...(planPayments ?? []).filter((r) => r.paid)], ownMarks).length}
                  onAsk={async (from, to, nights) => {
                    await setDatePoll(trip.id, from, to, nights);
                    track("dates asked", { nights, window_days: daysBetween(from, to) + 1, again: Boolean(logistics.poll) });
                    await reload();
                  }}
                  onClear={async () => {
                    const was = logistics.poll;
                    await clearDatePoll(trip.id);
                    track("dates poll cleared");
                    await reload();
                    if (was)
                      undoNote("Stopped asking. The trip keeps its dates, and everyone's answers are kept.", "the calendar", async () => {
                        await setDatePoll(trip.id, was.from_day, was.to_day, was.nights);
                        track("dates poll restored");
                      });
                  }}
                  onDays={async (days) => {
                    if (!meId) return;
                    await setMyDays(trip.id, meId, days);
                    track("availability saved", { days: days.length });
                    await reload();
                  }}
                  onUse={async (s) => {
                    await updateTrip(trip.id, trip.name, stopsForStretch(trip, stops, s));
                    await decideDates(trip.id);
                    track("dates used", { from: "logistics", nights: daysBetween(s.start, s.end) });
                    await reload();
                  }}
                  onReopen={async () => {
                    await reopenDates(trip.id);
                    track("dates poll reopened");
                    await reload();
                  }}
                />
                )}
                {logiPage === "transit" && (
                  <>
                    <TravelGaps
                      missing={travelers.filter((t) => !whoHasTravel(items, itemPeople, travelers).has(t.id)).map((t) => t.id)}
                      travelers={travelers}
                      meId={sample ? null : meId}
                      onAdd={readOnly || !meId ? undefined : () => setDialog({ item: null, day: trip.start_date, part: "morning", kind: "flight" })}
                    />
                    <section className="glass-card-solid rounded-2xl p-4" aria-labelledby="everyone-travel-title" data-testid="everyone-travel">
                      <h2 id="everyone-travel-title" className="mb-3 font-display text-lg font-bold">
                        Everyone's flights and transfers
                      </h2>
                      <EveryonesTravel
                        dark={false}
                        without="No flight or transfer yet"
                        travel={journeyOrder(travelPlans(items))}
                        travelers={travelers}
                        itemPeople={itemPeople}
                        meId={meId}
                        onOpen={openPlan}
                      />
                    </section>
                  </>
                )}
                {logiPage === "lodging" && (
                  <>
                    {stayPlans(items).length > 0 && <StaysCard stays={stayPlans(items)} travelers={travelers} itemPeople={itemPeople} meId={meId} onOpen={openPlan} />}
                    {stayPlans(items).length > 0 && !weighing ? (
                      // Decided (12/12): the vote steps back; the places weighed are a tap away.
                      <Button variant="glass" size="sm" onClick={() => setWeighing(true)} data-testid="weigh-another">
                        {logistics.options.length ? (
                          <>See the {logistics.options.length} place{logistics.options.length === 1 ? "" : "s"} you weighed</>
                        ) : (
                          <>
                            <Plus /> Weighing another place? Add it for a vote
                          </>
                        )}
                      </Button>
                    ) : (
                      <LodgingCard
                        trip={trip}
                        stops={stops}
                        bundle={logistics}
                        travelers={travelers}
                        meId={readOnly ? null : meId}
                        onLookup={readOnly ? undefined : (src: string | ListingShot) => lookupListing(trip.id, src, { check_in: trip.start_date, check_out: trip.end_date, adults: travelers.length })}
                        renderMap={saved ? undefined : (nights: number) => (
                          <Suspense fallback={<Spinner />}>
                            <TripMap
                              items={items.filter((i) => i.kind === "stay")}
                              stops={stops}
                              options={logistics.options}
                              people={travelers.length}
                              nights={nights}
                              className="h-[320px] sm:h-[380px]"
                              testId="lodging-map"
                              onOpenOption={(o) => document.getElementById(`lodging-${o.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                            />
                          </Suspense>
                        )}
                        canEdit={editable}
                        onAdd={async (input) => {
                          if (!meId) return;
                          await addLodging(trip.id, meId, input);
                          track("lodging added", { link: Boolean(input.url), photo: Boolean(input.photo_url), price: input.price_cents != null, basis: input.price_basis });
                          await reload();
                        }}
                        onUpdate={async (o, input) => {
                          await updateLodging(o.id, input);
                          await reload();
                        }}
                        onRemove={async (o) => {
                          await removeLodging(o.id);
                          track("lodging removed");
                          await reload();
                        }}
                        onVote={async (o, vote) => {
                          if (!meId) return;
                          await setLodgingVote(o.id, meId, vote);
                          track("lodging voted", { vote: vote ?? "none" });
                          await reload();
                        }}
                        onComment={async (o, body) => {
                          if (!meId) return;
                          await setComment(o.id, meId, body);
                          track("lodging commented", { cleared: !body.trim() });
                          await reload();
                        }}
                        onBook={async (o) => {
                          await bookLodging(o, trip, travelers.length);
                          track("lodging booked", { options: logistics.options.length });
                          await reload();
                        }}
                        onUnbook={async (o) => {
                          await unbookLodging(o.id);
                          await reload();
                        }}
                      />
                    )}
                    {logistics.options.some((o) => !o.booked_item) && stayPlans(items).length === 0 && (
                      <DoneVoting
                        bundle={logistics}
                        travelers={travelers}
                        meId={readOnly ? null : meId}
                        onDone={async (done) => {
                          if (!meId) return;
                          await setDoneVoting(trip.id, meId, done);
                          track("lodging done voting", { done });
                          await reload();
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            )}
            {/* Money first: it is what most people open the trip for (12/22). */}
            <div className={`space-y-4 ${overview || tab === "money" ? "" : "hidden"}`}>
              <MoneyCard
                travelers={travelers}
                expenses={expenses}
                balances={balances}
                transfers={transfers}
                meId={meId}
                canEdit={editable}
                payments={payments}
                comingUpCents={(planPayments ?? []).filter((r) => !r.paid).reduce((n, r) => n + r.amount_cents, 0)}
                lineCount={lineCount}
                onShowAll={overview ? () => {
                  pickTab("money");
                  track("money list opened", { lines: lineCount });
                } : undefined}
                onAdd={() => setExpenseTarget({ kind: "general" })}
                onSettleFx={saved ? undefined : async (e, cents) => {
                  await settleFx(e.id, cents);
                  track("fx settled", { kept: cents == null, currency: e.currency });
                  await reload();
                }}
                onSettle={() => openSettleUp("money")}
              />
              {!wide && moneyList("money-lines-title")}
            </div>
            {wide && tab === "money" && <div>{moneyList("money-lines-title")}</div>}
            {/* Actions: a card on Overview, and the Actions page under Logistics (Mike's call, 12/12). */}
            <div className={overview || tab === "todo" || (tab === "logistics" && logiPage === "actions") ? (!overview && wide && tab === "logistics" ? "mx-auto max-w-2xl" : "") : "hidden"}>
              <SavedLock on={Boolean(saved)}>
              <ActionsCard
                trip={trip}
                actions={todos}
                travelers={travelers}
                meId={meId}
                canEdit={editable}
                onAdd={async (title, assignee, due) => {
                  await addAction(trip.id, title, assignee, due);
                  track("action item added", { assigned: Boolean(assignee), to_self: assignee === meId, has_due: Boolean(due) });
                  await reload();
                }}
                onDone={async (a, done) => {
                  await setActionDone(a.id, done);
                  if (done) track("action item done", { own: a.assignee === meId });
                  // A "Pay <plan>: payment 2" to-do ticked by an Owner marks that payment paid (T7).
                  const row = editable ? (planPayments ?? []).find((r) => r.action_id === a.id) : undefined;
                  const plan = row ? items.find((i) => i.id === row.item_id) : undefined;
                  if (row && plan && row.paid !== done) await setPaymentPaid(row, done, true);
                  else await reload();
                }}
                onAssign={async (a, assignee) => {
                  await updateAction(a.id, { assignee });
                  await reload();
                }}
                onDelete={async (a) => {
                  const payment = (planPayments ?? []).find((r) => r.action_id === a.id);
                  await deleteAction(a.id);
                  await reload();
                  undoNote(`Deleted ${a.title}.`, a.title, async () => {
                    await restoreAction(a, payment?.id);
                    track("action item restored");
                  });
                }}
              />
              </SavedLock>
              {/* Tips and packing have their own page under Logistics, so Overview stays short (12/22). */}
              {packing && !(overview && logistics) && (
                <div className="mt-4">
                  <SavedLock on={Boolean(saved)}>
                  <PackingCards
                    bundle={packing}
                    travelers={travelers}
                    // The sample shows its first person's list (Alex), read-only.
                    meId={sample ? (travelers[0]?.id ?? null) : meId}
                    canEdit={editable}
                    sample={Boolean(sample)}
                    onSuggest={async () => {
                      const g = await makeGuide(trip.id);
                      track("guide made", { places: g.places.length, packing: g.packing.length, cost_usd: g.usage.cost_usd });
                      await reload();
                      return g;
                    }}
                    onAdd={async (lines) => {
                      await addPackingItems(trip.id, meId, lines);
                      track("packing added", { lines: lines.length, ai: lines.some((l) => l.ai), kinds: [...new Set(lines.map((l) => l.kind))] });
                      await reload();
                    }}
                    onRemove={async (i) => {
                      await removePackingItem(i.id);
                      await reload();
                    }}
                    onPacked={async (i, packed) => {
                      if (!meId) return;
                      await setPacked(i.id, meId, packed);
                      if (packed) track("packing ticked", { shared: i.shared });
                      await reload();
                    }}
                  />
                  </SavedLock>
                </div>
              )}
            </div>
            {overview && travelCard}
            <div className={`space-y-4 ${overview || tab === "people" ? "" : "hidden"}`}>
            {peopleCard}
            {/* Phone: People is the Trip page (12/13), with what the header can't fit. */}
            {!wide && (
              <TripMore
                onSettings={editable ? () => {
                  setSettingsOpen(true);
                  track("trip settings opened", { from: "trip page" });
                } : undefined}
                onCalendar={() => setCalendarOpen(true)}
                onPdf={readOnly ? undefined : () => navigate(`/trips/${trip.id}/print`)}
                onTrash={readOnly ? undefined : () => {
                  setTrashOpen(true);
                  track("trash opened", { from: "trip page", count: trash.length });
                }}
                trashCount={trash.length}
              />
            )}
            {!editable && !saved && (
              <section className="surface rounded-2xl p-4 text-sm text-muted-foreground">
                You're a viewer on this trip: you see every plan and who's going, you can opt in or out, and you can log your own cost on plans where everyone pays their own. Ask an owner
                if you need to add or change something.
              </section>
            )}
            </div>
          </aside>
          <div className={overview ? "col-span-2" : ""}>
            {!readOnly && trash.length > 0 && (
              <p className="mt-6 text-center">
                <button
                  type="button"
                  data-testid="trash-open"
                  onClick={() => {
                    setTrashOpen(true);
                    track("trash opened", { from: "page", count: trash.length });
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-foreground underline underline-offset-4"
                >
                  <Trash2 className="size-4" aria-hidden /> Recently deleted ({trash.length})
                </button>
              </p>
            )}
            <HelpFooter help={help} onTour={startTour} />
          </div>
        </div>
      </div>

      {editable && link && (
        <InviteDialog
          open={inviting}
          onClose={() => setInviting(false)}
          trip={trip}
          link={link}
          people={travelers.length}
          onAddPerson={() => {
            setInviting(false);
            setAddingPerson(true);
          }}
          onTurnOn={async () => {
            await updateLink(trip.id, { enabled: true });
            await reload();
          }}
        />
      )}
      {/* Phone: the trip's sections along the bottom, always in reach of a thumb (Mike's call, 11/23),
          one pane at a time. Dialogs and sheets open in the browser's top layer, above it. */}
      <nav
        aria-label="Trip sections"
        data-testid="bottom-bar"
        className="liquid fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-md px-1.5 [--glass-r:2rem] liquid-bottom lg:hidden"
      >
        <div className="mx-auto flex max-w-md" role="tablist">
          {[...barRest.slice(0, 2), ...(barCenter ? [barCenter] : []), ...barRest.slice(2)].map(([key, label, Icon]) =>
            key === BAR_CENTER ? (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                data-testid="bar-center"
                onClick={() => pickTab(key)}
                className="flex min-h-14 flex-1 flex-col items-center justify-end gap-0.5 pb-1 text-foreground"
              >
                <span
                  className={`-mt-6 grid size-14 place-items-center relative rounded-full text-primary-foreground ${
                    tab === key ? "border border-white/45 bg-foreground shadow-lg" : "liquid liquid-lead [--glass-r:1.75rem]"
                  }`}
                >
                  <Icon className="size-6" />
                </span>
                <span className={`font-display text-2xs ${tab === key ? "font-bold" : "font-semibold"}`}>{label}</span>
              </button>
            ) : (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                aria-label={key === "people" ? `Trip: people (${travelers.length}) and settings` : undefined}
                onClick={() => pickTab(key)}
                className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 pb-1 pt-1.5 text-foreground"
              >
                <span className={`relative grid h-7 w-14 place-items-center rounded-full transition-colors ${tab === key ? "bg-primary text-primary-foreground shadow-md" : ""}`}>
                  <Icon className="size-5" />
                  {/* The head count, drawn from an attribute so the tab's text stays just "Trip". */}
                  {key === "people" && (
                    <span
                      aria-hidden
                      data-count={travelers.length}
                      className={`absolute -top-1 right-1 min-w-4 rounded-full px-1 text-center text-[11px] font-bold leading-4 after:content-[attr(data-count)] ${tab === key ? "bg-white text-foreground" : "bg-foreground text-white"}`}
                    />
                  )}
                </span>
                <span className={`font-display text-2xs ${tab === key ? "font-bold" : "font-semibold"}`}>{barLabel(key, label)}</span>
              </button>
            ),
          )}
        </div>
      </nav>
      {/* T9: Add (Import, Add, Ask AI) floats above the bar on a phone's itinerary, for Owners (12/13). */}
      {!wide && editable && tab === "itinerary" && (
        <button
          type="button"
          data-tour="add-phone"
          aria-label="Add to the trip"
          onClick={() => {
            setChoosingAi(true);
            track("add opened", { from: "floating add" });
          }}
          className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-40 inline-flex h-13 items-center gap-1.5 liquid liquid-lead [--glass-r:1.625rem] pl-4 pr-5 font-display text-base font-bold text-primary-foreground lg:hidden"
        >
          <Plus className="size-5" aria-hidden /> Add
        </button>
      )}

      {touring && (
        <Tour
          // With Actions under Logistics (12/12), the Logistics step covers it.
          steps={logistics ? tourSteps.filter((t) => t.id !== "todo") : tourSteps}
          onTab={(t) => setTab(wide ? "overview" : t)}
          onClose={(finished, step) => {
            setTouring(false);
            markTourSeen(user);
            setTab("overview");
            track(finished ? "tour finished" : "tour skipped", { step: step + 1, steps: tourSteps.length - (logistics ? 1 : 0) });
          }}
        />
      )}

      <ItemDialog
        state={dialog}
        trip={trip}
        weekDays={days}
        hasCost={openItem ? costIsIn(openItem) : false}
        scheduleCents={openItem && openItem.pay_mode !== "own" && scheduleOf(openItem.id).length ? summarize(scheduleOf(openItem.id)).totalCents : null}
        paidTotal={openItem && openItem.pay_mode !== "own" ? paidInAll(expenseByItem.get(openItem.id), scheduleOf(openItem.id), balanceOf(planPrice(openItem), scheduleOf(openItem.id), openItem.est_cents)) : null}
        confirmsItself={
          openItem?.pay_mode === "own" && ownMarks.some((m) => m.item_id === openItem.id) && !costIsIn(openItem)
        }
        onConfirmCost={
          openItem && editable && scheduleOf(openItem.id).length === 0
            ? () => {
                track("confirm opened", { from: "plan top", kind: openItem.kind });
                setExpenseTarget({ kind: "item", item: openItem, expense: expenseByItem.get(openItem.id) });
                setDialog(null);
              }
            : undefined
        }
        stopOn={(day) => (stops.find((s) => day >= s.start_date && day < s.end_date) ?? stops[stops.length - 1])?.name ?? null}
        lodgingOn={(day) => {
          // The stay that night, else the one checked out of that morning; one with a Where first.
          const stays = items.filter((i) => i.kind === "stay" && i.day <= day && day <= (i.end_day ?? i.day));
          const pick = [...stays].sort((a, b) => Number(Boolean(b.location)) - Number(Boolean(a.location)) || Number((b.end_day ?? b.day) > day) - Number((a.end_day ?? a.day) > day))[0];
          return pick ? { name: pick.title, location: pick.location } : null;
        }}
        travelers={travelers}
        meId={meId}
        canEdit={editable}
        onSeeAlternatives={
          editable
            ? (seed) => {
                track("alternatives asked", { kind: seed.kind });
                setDialog(null);
                setAskSlot({ day: seed.day, part: seed.part });
                setAskSeed(altRequest(seed));
                setAskAlt(true);
                setAsking(true);
              }
            : undefined
        }
        onAskAi={
          editable
            ? (day, part) => {
                setDialog(null);
                pickAdd("ideas", "slot", { day, part });
              }
            : undefined
        }
        onImport={
          editable
            ? () => {
                setDialog(null);
                track("import opened", { from: "add a plan" });
                setImporting(true);
              }
            : undefined
        }
        extras={openItem && planPanel(openItem, "going", false)}
        costExtras={openItem && planCost(openItem, false)}
        view={openItem ? { going: planPanel(openItem, "going", true), cost: planCost(openItem, true), saved: Boolean(saved) } : undefined}
        by={openItem ? (actions.suggestedBy?.(openItem) ?? null) : null}
        price={openItem ? priceLabel(openItem, actions.exactCents?.(openItem)) : null}
        onClose={() => {
          setDialog(null);
          trackedEdit.current = null;
        }}
        onSave={async (input, existing, paid, patch) => {
          // A day just outside the trip stretches the trip first (the dialog says so before saving).
          if (input.day < trip.start_date || input.day > trip.end_date) {
            await extendTrip(trip.id, input.day);
            track("trip extended", { via: "plan", kind: input.kind, side: input.day < trip.start_date ? "before" : "after" });
          }
          if (existing) {
            // As saved last, which a save a moment ago may have changed.
            const current = items.find((i) => i.id === existing.id) ?? existing;
            await updateItem(existing.id, patch ?? input);
            if (trackedEdit.current !== existing.id) {
              track("plan updated", { kind: input.kind, status: input.status });
              trackedEdit.current = existing.id;
            }
            if ((patch ? patch.status !== undefined : true) && current.status !== input.status) {
              track("plan status changed", { kind: input.kind, from: current.status, to: input.status });
            }
          } else {
            // "Already booked and paid?" logs the one bill, or your own line, in the same step.
            await createPlan(input, paid, "form");
          }
          await reload();
        }}
        onDelete={async (item) => {
          const trashId = await trashItem(item.id);
          track("plan deleted", { kind: item.kind });
          await reload();
          deletedNote(item.title, trashId);
        }}
        onAddMany={async (plans) => {
          // T6: one plan per day picked, each its own plan; the first day may stretch the trip.
          for (const day of [plans[0]?.input.day, plans[plans.length - 1]?.input.day]) {
            if (day && (day < trip.start_date || day > trip.end_date)) {
              await extendTrip(trip.id, day);
              track("trip extended", { via: "plan", kind: plans[0].input.kind, side: day < trip.start_date ? "before" : "after" });
            }
          }
          for (const p of plans) await createPlan(p.input, p.paid, "form");
          track("plans repeated", { kind: plans[0]?.input.kind, days: plans.length });
          await reload();
        }}
        onSplit={async (item) => {
          // T6: an activity or meal over several days becomes one plan per day; who's in carries over.
          const people = itemPeople.filter((x) => x.item_id === item.id);
          const days = splitDays(item);
          // The plan's estimate was for all its days: each day gets its share, to the cent.
          const est = item.est_cents != null ? Object.values(splitEqually(item.est_cents, days)) : null;
          for (const [i, day] of days.entries()) {
            const added = await addItem(trip.id, {
              kind: item.kind,
              title: item.title,
              day,
              part: item.part,
              end_day: null,
              end_part: item.end_part,
              start_time: item.start_time,
              end_time: item.end_time,
              location: item.location,
              link: item.link ?? null,
              notes: item.notes,
              status: item.status,
              est_cents: est ? est[i] : null,
              cost_type: item.cost_type,
              pay_mode: item.pay_mode,
            });
            for (const x of people) await setGoing(added.id, x.traveler_id, x.going);
          }
          await deleteItem(item.id);
          track("plan split", { kind: item.kind, days: days.length });
          await reload();
        }}
      />
      {/* Never while they're paying: Settle up, a payment they haven't confirmed, or Money with something to pay. */}
      {!sample && (
        <HomeScreenPrompt
          busy={Boolean(saved || touring || moveNote || settling || handoff) || (tab === "money" && transfers.some((t) => t.from === meId))}
          lifted={!wide && editable && tab === "itinerary"}
        />
      )}
      {moveNote && (
        <div
          role="status"
          data-testid="move-note"
          className="glass-card-solid fixed inset-x-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl lg:bottom-4"
        >
          <p className="min-w-0 flex-1 text-foreground">{moveNote.text}</p>
          {moveNote.undo && (
            <button type="button" onClick={moveNote.undo} className="shrink-0 font-semibold text-foreground underline underline-offset-4">
              Undo
            </button>
          )}
          <button type="button" onClick={() => setMoveNote(null)} className="shrink-0 text-xs text-muted-foreground" aria-label="Close">
            Close
          </button>
        </div>
      )}
      {editable && described && (
        <ImportDialog
          key="described"
          open
          initial={described}
          heading="Plans from your description"
          trip={trip}
          items={items}
          onClose={() => setDescribed(null)}
          onExtend={async (day) => {
            await extendTrip(trip.id, day);
            track("trip extended", { via: "description", side: day < trip.start_date ? "before" : "after" });
            await reload();
          }}
          onSave={(kept) => saveImported(kept, "description")}
          onDone={(result, keptCount) => track("described plans reviewed", { plans_proposed: result.plans.length, plans_kept: keptCount })}
          questions={described.questions}
          onQuestions={(parked) => {
            // The questions left ticked wait on the Actions list of the person who described the trip.
            track("described questions parked", { asked: described.questions.length, parked: parked.length });
            if (!parked.length || !meId) return;
            Promise.all(parked.map((q) => addAction(trip.id, q, meId, null)))
              .then(reload)
              .catch((e: Error) => setError(e.message));
          }}
        />
      )}
      {editable && (
        <AskAiDialog
          key={`ask-${askSlot ? `${askSlot.day}-${askSlot.part}` : ""}-${askSeed ?? ""}-${askAlt}`}
          open={asking}
          trip={trip}
          travelers={travelers}
          meId={meId}
          emptySlots={
            askAlt && askSlot
              ? [`${askSlot.day} ${askSlot.part}`]
              : days.flatMap((d) => PARTS.filter((p) => d.parts[p].length === 0).map((p) => `${d.date} ${p}`))
          }
          autoAsk={askAlt}
          initialRequest={askSeed ?? (askSlot ? `Ideas for ${longDay(askSlot.day)}, ${PART_LABEL[askSlot.part].toLowerCase()}: ` : undefined)}
          onClose={() => setAsking(false)}
          onFillSlots={() => {
            setAsking(false);
            setPlanning(true);
          }}
          onAdd={async ({ option, day, part, reservation }) => {
            await createPlan(
              {
                kind: option.kind,
                title: option.title,
                day,
                part,
                end_day: null,
                location: option.location,
                // The place on Google Maps (T12); its description, why, best time and source in the notes.
                link: mapsLink(option.title, option.location, option.google?.maps_uri),
                notes: [
                  option.description,
                  option.why && `Why: ${option.why}`,
                  [option.price_level, option.best_time && `best at ${option.best_time}`, option.needs_reservation && "book ahead"].filter(Boolean).join(" · "),
                  `Found on: ${option.source_url}`,
                ]
                  .filter(Boolean)
                  .join("\n"),
                status: "suggested",
                est_cents: null,
                cost_type: "total",
              },
              undefined,
              "ai plan",
            );
            if (reservation) await addAction(trip.id, todoTitle("Book ", option.title, ""), reservation.assignee, reservation.due);
            track("ask option added", { kind: option.kind, price_level: option.price_level, reservation: Boolean(reservation) });
            await reload();
          }}
        />
      )}
      {editable && (
        <AiChoiceDialog
          open={choosingAi}
          onClose={() => setChoosingAi(false)}
          onPick={(choice) => {
            setChoosingAi(false);
            pickAdd(choice, "sheet");
          }}
        />
      )}
      {editable && (
        <ImportDialog
          key={`import-${parkNonce}`}
          open={importing}
          trip={trip}
          items={items}
          onClose={() => setImporting(false)}
          onPark={(n) => setParked((p) => ({ ...p, bookings: n }))}
          onExtend={async (day) => {
            await extendTrip(trip.id, day);
            track("trip extended", { via: "import", side: day < trip.start_date ? "before" : "after" });
            await reload();
          }}
          onSave={saveImported}
          onAskInstead={(request) => {
            track("import to ask");
            setAskSlot(null);
            setAskSeed(request);
            setAskAlt(false);
            setAsking(true);
          }}
          forward={<ForwardAddress ready={inboxReady} getAddress={inboxAddressHere} resetAddress={resetInboxHere} />}
          onDone={(result, keptCount) =>
            track("ai import", {
              plans_proposed: result.plans.length,
              plans_kept: keptCount,
              cost_usd: result.usage.cost_usd,
              searches: result.usage.searches,
              model: result.usage.model,
              effort: result.usage.effort,
              latency_ms: result.usage.latency_ms,
            })
          }
        />
      )}
      {editable && reviewingInbox && (
        <ImportDialog
          key={reviewingInbox.id}
          open
          initial={{
            plans: reviewingInbox.plans,
            note: reviewingInbox.note,
            call_id: reviewingInbox.call_id,
            usage: { cost_usd: 0, searches: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0, model: "", effort: "" },
          }}
          heading={inboxHeading(reviewingInbox, travelers)}
          trip={trip}
          items={items}
          onClose={() => setReviewingInbox(null)}
          onExtend={async (day) => {
            await extendTrip(trip.id, day);
            track("trip extended", { via: "email", side: day < trip.start_date ? "before" : "after" });
            await reload();
          }}
          onSave={async (kept) => {
            await saveImported(kept, "email");
            await markInbox(reviewingInbox.id, "saved");
            await reload();
          }}
          onDone={(result, keptCount) => track("inbox reviewed", { plans_proposed: result.plans.length, plans_kept: keptCount })}
        />
      )}
      {editable && (
        <PlanWithAiDialog
          key={`plan-${parkNonce}-${askSlot ? `${askSlot.day}-${askSlot.part}` : ""}`}
          open={planning}
          trip={trip}
          initialRequest={askSlot ? `Ideas for ${longDay(askSlot.day)}, ${PART_LABEL[askSlot.part].toLowerCase()}: ` : undefined}
          onClose={() => setPlanning(false)}
          onPark={(n) => setParked((p) => ({ ...p, ideas: n }))}
          onSave={async (kept) => {
            // Ideas come in as Suggested, with why and where they were found in the notes.
            for (const idea of kept) {
              await createPlan(
                {
                  kind: idea.kind,
                  title: idea.title,
                  day: idea.day,
                  part: idea.part,
                  end_day: null,
                  location: idea.location,
                  // T12: the plan's Link is the place on Google Maps; where it was found stays in the notes.
                  link: mapsLink(idea.title, idea.location, idea.google?.maps_uri),
                  notes: [idea.why, `Found on: ${idea.source_url}`].filter(Boolean).join("\n"),
                  status: "suggested",
                  est_cents: idea.est_cents,
                  cost_type: idea.est_cents != null ? "per_person" : "total",
                },
                undefined,
                "ai plan",
              );
            }
            await reload();
          }}
          onDone={(result, keptCount) =>
            track("ai plan", {
              ideas_proposed: result.suggestions.length,
              ideas_kept: keptCount,
              dropped_by_code: result.dropped,
              cost_usd: result.usage.cost_usd,
              searches: result.usage.searches,
              model: result.usage.model,
              effort: result.usage.effort,
              latency_ms: result.usage.latency_ms,
            })
          }
        />
      )}
      <ExpenseDialog
        target={expenseTarget}
        trip={trip}
        travelers={travelers}
        itemPeople={itemPeople}
        meId={meId}
        onClose={() => setExpenseTarget(null)}
        onSubmit={async (target, input) => {
          // Someone else logged or changed it while this was open: say so rather than save over it.
          if (!(await costUnchanged(target.kind === "item" ? target.item.id : null, target.expense))) {
            await reload();
            throw new Error("Someone else just changed this cost. Close this and open it again to see theirs first.");
          }
          if (target.kind === "item") {
            await confirmItem(target.item.id, input.total, input.paidBy, input.mode, input.shares, travelers.map((t) => t.id));
            if (input.foreign || target.expense?.currency) {
              await markForeign(await expenseIdForItem(target.item.id), input.foreign, target.expense, target.item.title, input.paidBy, input.total);
            }
            track(target.expense ? "plan updated" : "plan confirmed", {
              kind: target.item.kind,
              split: input.mode,
              people: input.shares.length,
              from_status: target.item.status,
              who_pays: "split",
            });
            if (!target.expense) {
              track("plan status changed", { kind: target.item.kind, from: target.item.status, to: "confirmed", who_pays: "split" });
            }
          } else {
            const id = await saveExpense(trip.id, target.expense?.id ?? null, input.description, input.day, input.total, input.paidBy, input.mode, input.shares);
            await markForeign(id ?? target.expense?.id ?? null, input.foreign, target.expense, input.description.trim(), input.paidBy, input.total);
            if (!target.expense) track("expense added", { split: input.mode, people: input.shares.length });
          }
          await reload();
        }}
        onUndo={async (item) => {
          await unconfirmItem(item.id);
          track("plan status changed", { kind: item.kind, from: "confirmed", to: "planned", who_pays: "split" });
          await reload();
        }}
        onDelete={async (e) => {
          const trashId = await deleteExpense(e.id);
          await reload();
          deletedNote(e.description, trashId);
        }}
      />
      <TrashDialog
        open={trashOpen}
        entries={trash}
        onClose={() => setTrashOpen(false)}
        onRestore={async (e) => {
          await restoreTrash(e.id);
          track("trash restored", { from: "list", kind: e.kind });
          await reload();
        }}
        onPurge={async (e) => {
          await purgeTrash(e.id);
          track("trash purged", { kind: e.kind });
          setTrash((t) => t.filter((x) => x.id !== e.id));
        }}
      />
      <CalendarDialog
        open={calendarOpen}
        trip={trip}
        items={myPlans}
        onClose={() => setCalendarOpen(false)}
        onDownload={async (picked) => {
          if (!(await saveIcs(`${trip.name}.ics`, icsForItems(trip, picked)))) return;
          track("calendar downloaded", { scope: "trip", plans: picked.length, filtered: picked.length < myPlans.length });
          setCalendarOpen(false);
        }}
      />
      <TripSettingsDialog
        open={settingsOpen}
        trip={trip}
        stops={stops}
        onClose={() => setSettingsOpen(false)}
        onSave={async (name, newStops) => {
          // Say which plans are in the way, rather than only that some are.
          const start = newStops.map((s) => s.start_date).sort()[0];
          const end = newStops.map((s) => s.end_date).sort().reverse()[0];
          const blocking = start && end ? plansOutside(items, start, end) : [];
          if (blocking.length > 0) {
            const named = blocking.slice(0, 4).map((i) => `${i.title} (${longDay(i.day)})`);
            const more = blocking.length > 4 ? ` and ${blocking.length - 4} more` : "";
            throw new Error(`These plans fall outside the new dates: ${named.join(", ")}${more}. Move or remove them first, or keep the dates wider.`);
          }
          await updateTrip(trip.id, name, newStops);
          await reload();
        }}
        onDelete={async () => {
          const trashId = await deleteTrip(trip.id);
          track("trip deleted", { plans: items.length });
          navigate("/trips", { replace: true, state: { deletedTrip: { trashId, name: trip.name } } });
        }}
        onTrash={() => {
          setSettingsOpen(false);
          setTrashOpen(true);
        }}
      />
      <SettleDialog
        open={settling}
        transfers={transfers}
        travelers={travelers}
        meId={meId}
        canEdit={editable}
        tripName={trip.name}
        // On a saved copy it only lists who pays whom.
        paymentsReady={paymentsReady && !saved}
        zelleReady={zelleReady}
        onRecord={(prefill) => {
          setSettling(false);
          setPaymentTarget(prefill);
        }}
        onSaveMyPay={(v, z) => saveMyPay(v, z, "settle up")}
        handoff={askPaid ? handoff : null}
        onHandoff={(t, method) => {
          noteHandoff(trip.id, { from: t.from, to: t.to, cents: t.amountCents, method });
          setHandoffRaw(readHandoff(trip.id));
          setAskPaid(true);
          track("pay handoff", { method });
        }}
        onPaid={recordHandoff}
        onNotYet={notYet}
        onSaveVenmoFor={async (travelerId, handle) => {
          await setVenmoFor(travelerId, handle);
          track("venmo added", { whose: "someone else" });
          await reload();
        }}
        onClose={() => setSettling(false)}
      />
      <PaidCheckDialog
        handoff={askPaid && !settling && !paymentTarget ? handoff : null}
        toName={handoff ? (travelers.find((t) => t.id === handoff.to)?.name ?? "them") : ""}
        onPaid={recordHandoff}
        onNotYet={notYet}
        onOther={() => {
          if (!handoff) return;
          setPaymentTarget({ from: handoff.from, to: handoff.to, cents: handoff.cents, method: handoff.method });
        }}
      />
      <RecordPaymentDialog
        prefill={paymentTarget}
        travelers={travelers}
        meId={meId}
        canEdit={editable}
        editing={editingPaymentId !== null}
        removeOnly={!editable && editingPaymentId !== null && payments?.find((p) => p.id === editingPaymentId)?.created_by !== user?.id}
        onClose={() => {
          setPaymentTarget(null);
          setEditingPaymentId(null);
        }}
        onDelete={
          editingPaymentId
            ? async () => {
                const pid = editingPaymentId;
                const p = payments?.find((x) => x.id === pid);
                const trashId = await deletePayment(pid);
                track("payment removed", { method: p?.method ?? paymentTarget?.method });
                setPaymentTarget(null);
                setEditingPaymentId(null);
                await reload();
                deletedNote(`the ${dollars(p?.amount_cents ?? paymentTarget?.cents ?? 0)} payment`, trashId);
              }
            : undefined
        }
        onSave={async (draft) => {
          if (editingPaymentId) {
            await updatePayment(editingPaymentId, draft);
            track("payment changed", { method: draft.method });
            await reload();
            setPaymentTarget(null);
            setEditingPaymentId(null);
            return;
          }
          if ((await okToRecord(draft)) !== "yes") return false;
          await recordPayment(trip.id, draft);
          // Recording the one you went off to pay ends the question.
          if (handoff && draft.from === handoff.from && draft.to === handoff.to) forgetHandoff();
          track("payment recorded", { method: draft.method, from_settle_up: Boolean(paymentTarget?.cents) });
          await reload();
          setPaymentTarget(null);
          setSettling(true);
        }}
      />
      <PayInfoDialog
        open={editingPay}
        me={me}
        zelleReady={zelleReady}
        onSave={(v, z) => saveMyPay(v, z, "people")}
        onClose={() => setEditingPay(false)}
      />
      <VenmoForDialog
        person={venmoFor}
        zelleReady={zelleReady}
        onSave={async (travelerId, venmo, zelle) => {
          if (zelleReady) await setPayFor(travelerId, venmo, zelle);
          else await setVenmoFor(travelerId, venmo);
          track("venmo added", { whose: "someone else", where: "people", has_zelle: Boolean(zelle.trim()) });
          await reload();
        }}
        onClose={() => setVenmoForPerson(null)}
      />
      <AddPersonDialog
        open={addingPerson}
        defaultRole={link?.default_role ?? "owner"}
        canInvite={Boolean(link?.enabled)}
        zelleReady={zelleReady}
        onClose={() => setAddingPerson(false)}
        onAdd={async (p, invite) => {
          const added = await addTraveler(trip.id, p);
          track("person added", { method: "direct", role: p.role, has_email: Boolean(p.email.trim()), has_phone: Boolean(p.phone.trim()), has_venmo: Boolean(p.venmo?.trim()), has_zelle: Boolean(p.zelle?.trim()), invited: invite });
          let note: string | null = null;
          if (invite) {
            const r = await sendInviteEmail(trip.id, added.id);
            track("invite emailed", { ok: r.ok, when: "added", ...(r.ok ? {} : { code: r.code }) });
            note = r.ok ? "We emailed them their invite." : `Their invite didn't go out: ${r.error}`;
          }
          await reload();
          return note;
        }}
      />
    </div>
  );
}

/** "From Vic's email", for import's review of what an email brought in. */
function inboxHeading(item: InboxItem, travelers: Traveler[]): string {
  const who = travelers.find((t) => t.id === item.from_traveler)?.name;
  return who ? `From ${who}'s email` : "From an email";
}

/** A to-do's title, kept to the 140 characters a to-do holds by shortening the plan's name. */
function todoTitle(before: string, plan: string, after: string): string {
  const room = 140 - before.length - after.length;
  const name = plan.length > room ? `${plan.slice(0, Math.max(1, room - 3)).trimEnd()}...` : plan;
  return `${before}${name}${after}`;
}

/** On a saved copy (no connection), your own buttons on a card show where things stand but can't be pressed. */
function SavedLock({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={on} className="contents">
      {children}
    </fieldset>
  );
}

/** Over the sample trip (C73): what it is, and the way to start your own. */
function SampleBanner() {
  const { user } = useAuth();
  const navigate = useNavigate();
  useEffect(() => track("sample trip opened"), []);
  return (
    <div className="mx-auto mt-3 max-w-6xl px-4" data-testid="sample-banner">
      <div className="glass-card-solid flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <p className="text-sm text-foreground">
          <b>A sample trip.</b> Four made-up friends on a ski weekend: look around, nothing here is saved.
        </p>
        <Button
          size="sm"
          onClick={() => {
            track("landing start", { where: "sample" });
            navigate(user ? "/trips/new" : "/sign-in?next=/trips/new");
          }}
        >
          Start your own trip
        </Button>
      </div>
    </div>
  );
}
