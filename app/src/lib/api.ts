/**
 * Every read and write the app makes. Each call goes to Supabase with the signed-in person's
 * token, and row-level security decides what it can see or change (supabase/migrations).
 */
import { withPayers, type Payer, type PlanPayment } from "./schedule";
import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { CostType, DayPart, GroupLink, Item, ItemKind, ItemStatus, PayMode, Role, Stop, StopDraft, Traveler, Trip } from "./model";
import type { SplitMode } from "./split";
import type { ImportResult } from "./importPlans";
import { cleanVenmo, cleanZelle, VENMO_FORMAT, venmoLooksRight, ZELLE_FORMAT, zelleLooksRight } from "./pay";
import { inboxAddressFor, type InboxItem } from "./inbox";
import { peopleMatchingBills } from "./ledger";

export { cleanVenmo, venmoLooksRight, zelleLabel, zelleLooksRight } from "./pay";

/** Every traveler column a member may read; email and phone come from tripContacts (owners only). */
const TRAVELER_COLUMNS = "id, trip_id, name, role, user_id, claimed_at, added_by, created_at";

/** What every read and write says when it got no answer. Screens with a saved copy show that instead. */
export const UNREACHABLE = "Can't reach TripTab. Check your connection and try again.";
/** A request that never got an answer, in Chrome's, Safari's and Firefox's words. */
const NO_ANSWER = /Failed to fetch|Load failed|NetworkError|network connection was lost|Internet connection appears to be offline/i;

/** Turns a database error into a sentence a traveler can act on. */
export function friendly(error: PostgrestError | Error | null | undefined): string {
  if (!error) return "Something went wrong. Try again.";
  const msg = error.message ?? "";
  if (msg.includes("travelers_trip_name_idx") || msg.includes("already on the trip")) {
    return "Someone with that name is already on the trip.";
  }
  if (msg.includes("row-level security") || msg.includes("permission denied")) {
    return "Only the trip's owners can do that.";
  }
  if (msg.includes("plan_payments_paid_by_fkey")) return "They're down for a payment on a plan. Change who pays it, or remove it, first.";
  if (msg.includes("payments_from_traveler_fkey") || msg.includes("payments_to_traveler_fkey")) return "There's a payment recorded with them. Remove it first.";
  if (msg.includes("expenses_paid_by_fkey") || msg.includes("expense_shares_traveler_id_fkey")) {
    return "They're on a cost. To give their spot to someone, tap \"Fill this spot\" on their row; otherwise change or remove that cost first.";
  }
  if (NO_ANSWER.test(msg)) return UNREACHABLE;
  const known = [
    "Pick a day inside the trip",
    "It can't arrive more than a day after the trip ends",
    "Pick a last day inside the trip",
    "Check-out can't be more than a day after the trip ends",
    "A trip needs at least one owner",
    "That name was already claimed",
    "This link isn't active",
    "Pick your name or add it",
    "Only owners can do that",
    "Confirm a plan with its cost, who paid and who's in",
    "Undo the confirmation to change its status",
    "The split has to add up to the cost",
    "Everyone in the split has to be on the trip",
    "Pick who paid from the trip",
    "Pick at least one person",
    "Assign it to someone on the trip",
    "Some plans fall outside the new dates; move or remove them first",
    "Only owners or the person it's assigned to can do that",
    "You can log your own cost; owners can log anyone's",
    "They logged this one themselves, so only they can change it",
    "This plan is one bill, split. Switch it to everyone pays their own first",
    "People have logged their own costs on this plan. Clear those to make it one bill",
    "Clear what's logged on this plan before switching who pays",
    "Remove this plan's payments before switching who pays",
    "This plan's cost comes from its payments. Change those instead",
    "This plan already has a cost logged. Reload TripTab, then say if this payment is part of it or on top of it",
    "On this plan each person clears their own line",
    "It's confirmed once everyone going has logged their own cost",
    "Everyone going has booked, so it stays confirmed until a line is cleared",
    "Nothing is logged for them on this plan",
    "Enter the cost",
    "Pick a currency and the amount in it",
  ];
  const hit = known.find((k) => msg.includes(k));
  return hit ? `${hit}.` : msg || "Something went wrong. Try again.";
}

function must<T>(data: T | null, error: PostgrestError | null): T {
  if (error) throw new Error(friendly(error));
  return data as T;
}

// ---------- Trips ----------

export interface TripSummary extends Trip {
  stops: Pick<Stop, "name" | "position">[];
  travelers: Pick<Traveler, "id" | "user_id" | "role">[];
}

export async function listMyTrips(): Promise<TripSummary[]> {
  const { data, error } = await supabase
    .from("trips")
    .select("*, stops(name, position), travelers(id, user_id, role)")
    .order("start_date");
  return must(data as TripSummary[] | null, error) ?? [];
}

export async function createTrip(name: string, stops: StopDraft[], myName: string): Promise<string> {
  const { data, error } = await supabase.rpc("create_trip", {
    p_name: name.trim(),
    p_stops: stops.map((s) => ({ name: s.name.trim(), start_date: s.start_date, end_date: s.end_date })),
    p_my_name: myName.trim(),
  });
  return must(data as string | null, error);
}

export interface ExpenseShare {
  traveler_id: string;
  amount_cents: number;
  weight: number | null;
}

/** A recorded payment between two people on the trip (Build 3). TripTab never moves the money. */
export type PaymentMethod = "venmo" | "cash" | "zelle" | "other";
export interface Payment {
  id: string;
  trip_id: string;
  from_traveler: string;
  to_traveler: string;
  amount_cents: number;
  paid_on: string;
  method: PaymentMethod;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

/** Money that changed hands: a confirmed plan's cost (item_id set) or a general expense. */
export interface ExpenseRow {
  id: string;
  trip_id: string;
  item_id: string | null;
  description: string;
  day: string | null;
  total_cents: number;
  paid_by: string;
  /**
   * Who paid it, when its plan has payments marked paid (12/23): worked out from those as the trip
   * loads, never stored. Balances credit each of them; paid_by is then only the first.
   */
  payers?: Payer[];
  split_mode: SplitMode;
  /**
   * An own line: one person's own price on an "everyone pays their own" plan. Its payer is its
   * only share, so it never moves a balance. The database only returns it to that person and to
   * whoever entered it.
   */
  own: boolean;
  /** Own lines only: paid with points; total_cents is then the optional cash value. */
  with_points: boolean;
  /**
   * An own line that also covered other people (one person buying for part of the group, 12/7):
   * one share per person it covers, so it moves balances like any shared cost, and the whole trip
   * can read it. Undefined on a database without the column yet.
   */
  covers_others?: boolean;
  /** Whoever entered it (an account, not a spot on the trip). */
  created_by?: string | null;
  created_at: string;
  expense_shares: ExpenseShare[];
  /**
   * A cost in another currency (C33, Mike's call 11/21): the amount as written. total_cents is then
   * dollars at the day's rate, an estimate while fx_pending, until whoever paid enters the card's
   * charge or keeps it. Undefined on a database without the columns yet.
   */
  currency?: string | null;
  foreign_cents?: number | null;
  fx_pending?: boolean;
}

/** Someone has logged their own line on a plan (booked). Everyone on the trip sees this, never the price. */
export interface OwnMark {
  item_id: string;
  traveler_id: string;
}

/** Someone's in or out of a plan; no row means the default (in, except flights). */
export interface ItemPerson {
  item_id: string;
  traveler_id: string;
  going: boolean;
}

/** A thumbs up on a plan from someone on the trip (11/23 review, item 7). */
export interface ItemVote {
  item_id: string;
  traveler_id: string;
}

/** Something that still needs doing, and who's on it (Build 4). */
export interface ActionItem {
  id: string;
  trip_id: string;
  title: string;
  assignee: string | null;
  due_day: string | null;
  done: boolean;
  done_at: string | null;
  created_at: string;
}

export interface TripBundle {
  trip: Trip;
  stops: Stop[];
  travelers: Traveler[];
  items: Item[];
  /** Only owners can read the group link; null for viewers. */
  link: GroupLink | null;
  expenses: ExpenseRow[];
  itemPeople: ItemPerson[];
  ownMarks: OwnMark[];
  /** Thumbs up on plans. Null when this database doesn't have votes yet: the app then hides them. */
  votes: ItemVote[] | null;
  actions: ActionItem[];
  /**
   * Recorded payments, oldest first. Null when this database doesn't have them yet (production
   * until its migration is OK'd): the app then hides payments rather than failing to load.
   */
  payments: Payment[] | null;
  /**
   * Emails forwarded to the trip's address that wait for a look (new, or unreadable), newest first.
   * Owners only (everyone else gets none). Null when this database doesn't have email-in yet.
   */
  inbox: InboxItem[] | null;
  /** Payment schedules on plans (T7), in order. Null when this database doesn't have them yet. */
  planPayments: PlanPayment[] | null;
  /** Only the sample trip carries its packing list and tips here; real trips load them apart (lib/packing.ts). */
  packing?: import("./packing").PackingBundle | null;
  /** Only the sample trip carries its logistics here; real trips load them apart (lib/logistics.ts). */
  logistics?: import("./logistics").LogisticsBundle | null;
}

export async function loadTrip(id: string): Promise<TripBundle | null> {
  const [trip, stops, travelers, items, link, expenses, people, actions, contacts, marks, payments, venmo, pay, inbox, votes, planPayments] = await Promise.all([
    supabase.from("trips").select("*").eq("id", id).maybeSingle(),
    supabase.from("stops").select("*").eq("trip_id", id).order("position"),
    supabase.from("travelers").select(TRAVELER_COLUMNS).eq("trip_id", id).order("created_at"),
    supabase.from("items").select("*").eq("trip_id", id).order("created_at"),
    supabase.from("trip_links").select("*").eq("trip_id", id).maybeSingle(),
    supabase.from("expenses").select("*, expense_shares(traveler_id, amount_cents, weight)").eq("trip_id", id).order("created_at"),
    supabase.from("item_people").select("item_id, traveler_id, going, items!inner(trip_id)").eq("items.trip_id", id),
    supabase.from("action_items").select("*").eq("trip_id", id).order("created_at"),
    supabase.rpc("trip_contacts", { p_trip: id }),
    supabase.rpc("own_marks", { p_trip: id }),
    // Asked apart, so a database without payments yet still loads the trip.
    supabase.from("payments").select("*").eq("trip_id", id).order("paid_on").order("created_at"),
    supabase.from("travelers").select("id, venmo").eq("trip_id", id),
    supabase.from("travelers").select("id, zelle, pay_locked").eq("trip_id", id),
    // Asked apart too, so a database without email-in still loads the trip.
    supabase.from("inbox_items").select("*").eq("trip_id", id).in("status", ["new", "failed", "held"]).order("received_at", { ascending: false }),
    // Asked apart as well, so a database without votes yet still loads the trip.
    supabase.from("item_votes").select("item_id, traveler_id, items!inner(trip_id)").eq("items.trip_id", id),
    // And payment schedules (T7), so a database without them yet still loads the trip.
    supabase.from("plan_payments").select("*").eq("trip_id", id).order("position").order("created_at"),
  ]);
  if (trip.error) throw new Error(friendly(trip.error));
  if (!trip.data) return null;
  return {
    trip: trip.data as Trip,
    stops: must(stops.data, stops.error) as Stop[],
    travelers: withContacts(
      must(travelers.data, travelers.error) as Omit<Traveler, "email" | "phone">[],
      (contacts.data as { traveler_id: string; email: string | null; phone: string | null }[] | null) ?? [],
    ).map((t) => {
      const v = venmo.error ? undefined : (venmo.data as { id: string; venmo: string | null }[]).find((x) => x.id === t.id);
      const z = pay.error ? undefined : (pay.data as { id: string; zelle: string | null; pay_locked: boolean }[]).find((x) => x.id === t.id);
      return {
        ...t,
        venmo: venmo.error ? undefined : (v?.venmo ?? null),
        // Asked apart again, so a database without Zelle yet keeps Venmo working.
        ...(pay.error ? {} : { zelle: z?.zelle ?? null, pay_locked: z?.pay_locked ?? false }),
      };
    }),
    items: must(items.data, items.error) as Item[],
    link: (link.data as GroupLink | null) ?? null,
    expenses: withPayers(must(expenses.data, expenses.error) as ExpenseRow[], (planPayments.data as PlanPayment[] | null) ?? []),
    // Who's in follows a plan's bill once it has one (C47), so every screen reads the same people.
    itemPeople: peopleMatchingBills(
      (must(people.data, people.error) as (ItemPerson & { items: unknown })[]).map(({ item_id, traveler_id, going }) => ({ item_id, traveler_id, going })),
      must(expenses.data, expenses.error) as ExpenseRow[],
      must(travelers.data, travelers.error) as { id: string }[],
    ),
    ownMarks: (marks.data as OwnMark[] | null) ?? [],
    votes: votes.error ? null : (votes.data as (ItemVote & { items: unknown })[]).map(({ item_id, traveler_id }) => ({ item_id, traveler_id })),
    actions: must(actions.data, actions.error) as ActionItem[],
    payments: payments.error ? null : (payments.data as Payment[]),
    inbox: inbox.error ? null : (inbox.data as InboxItem[]),
    planPayments: planPayments.error ? null : (planPayments.data as PlanPayment[]),
  };
}

// ---------- Email-in (Mike's call, 11/20) ----------

/** Whether email-in takes mail: on production once INBOX_SECRET is set (by name only), on dev always. */
export async function inboxReady(): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke("inbox-email", { body: { probe: true } });
  return !error && (data as { ready?: unknown } | null)?.ready === true;
}

/** The trip's own address for forwarding bookings, made the first time an Owner asks. */
export async function tripInboxAddress(tripId: string): Promise<string> {
  const { data, error } = await supabase.rpc("inbox_address", { p_trip: tripId });
  return inboxAddressFor(must(data as string | null, error));
}

/** A new address in place of the old one, which stops taking email at once. */
export async function resetTripInbox(tripId: string): Promise<string> {
  const { data, error } = await supabase.rpc("reset_inbox", { p_trip: tripId });
  return inboxAddressFor(must(data as string | null, error));
}

/** An Owner marks an email's plans saved (kept on the trip) or dismisses it. */
/**
 * An Owner reads a held email (C36): the AI reads it now, billed to them. With mine, its address
 * counts as theirs from then on (Also forward from), so their next forward from it isn't held.
 */
export async function readHeldEmail(itemId: string, mine: boolean): Promise<void> {
  const { error } = await supabase.functions.invoke("inbox-email", { body: { action: "read_held", item_id: itemId, mine } });
  if (!error) return;
  const res = (error as { context?: unknown }).context;
  const code = res instanceof Response ? ((await res.json().catch(() => ({}))) as { code?: string }).code : undefined;
  if (code === "not_held") throw new Error("Someone already read or dismissed that email.");
  if (code === "not_owner") throw new Error("Only the trip's Owners can read it.");
  throw new Error("Couldn't read that email just now. Try again.");
}

export async function markInbox(id: string, status: "saved" | "dismissed"): Promise<void> {
  const { data, error } = await supabase.from("inbox_items").update({ status }).eq("id", id).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

// ---------- Payments ----------

export interface PaymentDraft {
  from: string;
  to: string;
  cents: number;
  paidOn: string;
  method: PaymentMethod;
  note: string;
}

/** Anyone on the trip records a payment they made or got; an Owner records any. */
export async function recordPayment(tripId: string, p: PaymentDraft): Promise<void> {
  const { error } = await supabase.from("payments").insert({
    trip_id: tripId,
    from_traveler: p.from,
    to_traveler: p.to,
    amount_cents: p.cents,
    paid_on: p.paidOn,
    method: p.method,
    note: p.note.trim() || null,
  });
  if (error) throw new Error(error.code === "42501" ? "You can record a payment you made or got. An owner can record any." : friendly(error));
}

/** A trip's recorded payments as they are now, or null if they can't be read. */
export async function listPayments(tripId: string): Promise<Payment[] | null> {
  const { data, error } = await supabase.from("payments").select("*").eq("trip_id", tripId);
  return error ? null : (data as Payment[]);
}

/** Whoever recorded a payment, or an Owner, can change it (12/11); it still has to pass the recording rule. */
export async function updatePayment(id: string, p: PaymentDraft): Promise<void> {
  const { data, error } = await supabase
    .from("payments")
    .update({ from_traveler: p.from, to_traveler: p.to, amount_cents: p.cents, paid_on: p.paidOn, method: p.method, note: p.note.trim() || null })
    .eq("id", id)
    .select("id");
  if (error) throw new Error(error.code === "42501" ? "A payment is between you and someone else, unless you're an owner." : friendly(error));
  if (!data?.length) throw new Error("Only whoever recorded it, or an owner, can change it.");
}

/** Whoever recorded a payment, or an Owner, can remove it. It goes to the trash; returns the trash id. */
export async function deletePayment(id: string): Promise<string> {
  try {
    return await moveToTrash("payment", id);
  } catch (e) {
    if ((e as Error).message === "Only the trip's owners can do that.") throw new Error("Only whoever recorded it, or an owner, can remove it.");
    throw e;
  }
}

/**
 * An Owner adds or fixes someone's Venmo username on this trip, until that person sets their own
 * (then the database refuses it, and says so).
 */
export async function setVenmoFor(travelerId: string, handle: string): Promise<void> {
  const { data, error } = await supabase.from("travelers").update({ venmo: cleanVenmo(handle) }).eq("id", travelerId).select("id");
  if (error?.code === "42501" && /set their own Venmo/.test(error.message)) throw new Error(error.message);
  if (error) throw new Error(error.code === "23514" ? VENMO_FORMAT : friendly(error));
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

/**
 * An Owner adds or fixes someone's Venmo and Zelle (C20, Mike's call 11/20), until that person sets
 * their own. Blank clears either one.
 */
export async function setPayFor(travelerId: string, venmo: string, zelle: string): Promise<void> {
  if (!venmoLooksRight(venmo)) throw new Error(VENMO_FORMAT);
  if (!zelleLooksRight(zelle)) throw new Error(ZELLE_FORMAT);
  const { data, error } = await supabase
    .from("travelers")
    .update({ venmo: cleanVenmo(venmo), zelle: cleanZelle(zelle) })
    .eq("id", travelerId)
    .select("id");
  if (error?.code === "42501" && /set their own/.test(error.message)) throw new Error(error.message);
  if (error?.code === "23514") throw new Error(error.message.includes("zelle") ? ZELLE_FORMAT : VENMO_FORMAT);
  if (error) throw new Error(friendly(error));
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

/** Your Venmo username, on all your trips at once. Blank clears it. (Databases without Zelle yet.) */
export async function setMyVenmo(handle: string): Promise<void> {
  const { error } = await supabase.rpc("set_my_venmo", { p_venmo: handle });
  if (error) throw new Error(error.code === "23514" ? VENMO_FORMAT : friendly(error));
}

/**
 * How people pay you: your Venmo and Zelle, on all your trips at once, and locked to you (only you
 * can change them). Blank clears one.
 */
export async function setMyPay(venmo: string, zelle: string): Promise<void> {
  if (!venmoLooksRight(venmo)) throw new Error(VENMO_FORMAT);
  if (!zelleLooksRight(zelle)) throw new Error(ZELLE_FORMAT);
  const { error } = await supabase.rpc("set_my_pay", { p_venmo: cleanVenmo(venmo) ?? "", p_zelle: cleanZelle(zelle) ?? "" });
  if (error?.code === "23514") throw new Error(error.message.includes("zelle") ? ZELLE_FORMAT : VENMO_FORMAT);
  if (error) throw new Error(friendly(error));
}

// ---------- Your profile (C50, Mike's call 11/23) ----------

/** Venmo, Zelle and phone kept once and put on every trip you join, with the lock you set. */
export interface Profile {
  venmo: string | null;
  zelle: string | null;
  phone: string | null;
  /** Locked: no Owner can change your Venmo, Zelle or phone on any trip. */
  locked: boolean;
  /** False until you've saved it once; it then starts from what your trips hold. */
  saved: boolean;
  /** The preferences survey (C51). Left out by a database that doesn't have it yet. */
  cuisines?: string[];
  activities?: string[];
  /** Shared with the people on your trips, or private (the default). Plan with AI counts both, with no names. */
  prefs_shared?: boolean;
}

/** Saves your preferences and whether the group sees them. */
export async function saveMyPrefs(cuisines: string[], activities: string[], shared: boolean): Promise<void> {
  const { error } = await supabase.rpc("save_my_prefs", { p_cuisines: cuisines, p_activities: activities, p_shared: shared });
  if (error) throw new Error(friendly(error));
}

/** What the people on a trip chose to share, by traveler. Empty on a database without preferences yet. */
export interface TripTaste {
  traveler_id: string;
  cuisines: string[];
  activities: string[];
}
export async function tripTastes(tripId: string): Promise<TripTaste[]> {
  const { data, error } = await supabase.rpc("trip_tastes", { p_trip: tripId });
  return error ? [] : ((data as TripTaste[] | null) ?? []);
}

/** Your profile, or null on a database that doesn't have profiles yet. */
export async function myProfile(): Promise<Profile | null> {
  const { data, error } = await supabase.rpc("my_profile");
  if (error) return null;
  return data as Profile;
}

/** Saves your profile and puts it on every trip you're on. Blank clears Venmo or Zelle. */
export async function saveMyProfile(p: { venmo: string; zelle: string; phone: string; locked: boolean }): Promise<void> {
  if (!venmoLooksRight(p.venmo)) throw new Error(VENMO_FORMAT);
  if (!zelleLooksRight(p.zelle)) throw new Error(ZELLE_FORMAT);
  if (p.phone.trim().length > 32) throw new Error("That phone number is too long.");
  const { error } = await supabase.rpc("save_my_profile", {
    p_venmo: cleanVenmo(p.venmo) ?? "",
    p_zelle: cleanZelle(p.zelle) ?? "",
    p_phone: p.phone.trim(),
    p_locked: p.locked,
  });
  if (error?.code === "23514") throw new Error(error.message.includes("zelle") ? ZELLE_FORMAT : error.message.includes("phone") ? "That phone number is too long." : VENMO_FORMAT);
  if (error) throw new Error(friendly(error));
}

/** Your own Venmo, Zelle and lock on one trip (after joining it), or null if this database has no Zelle yet. */
export async function myPayOn(tripId: string, userId: string): Promise<{ venmo: string | null; zelle: string | null; pay_locked: boolean } | null> {
  const { data, error } = await supabase.from("travelers").select("venmo, zelle, pay_locked").eq("trip_id", tripId).eq("user_id", userId).maybeSingle();
  if (error || !data) return null;
  return data as { venmo: string | null; zelle: string | null; pay_locked: boolean };
}

// ---------- People ----------

export interface PersonDraft {
  name: string;
  email: string;
  phone: string;
  role: Role;
  /** Their Venmo username, so people can pay them from Settle up (optional). */
  venmo?: string;
  /** Their Zelle phone or email (optional; C20). */
  zelle?: string;
}

/** Owners get each person's email and phone; everyone else gets null for both. */
function withContacts(
  travelers: Omit<Traveler, "email" | "phone">[],
  contacts: { traveler_id: string; email: string | null; phone: string | null }[],
): Traveler[] {
  const byId = new Map(contacts.map((c) => [c.traveler_id, c]));
  return travelers.map((t) => ({ ...t, email: byId.get(t.id)?.email ?? null, phone: byId.get(t.id)?.phone ?? null }));
}

export async function addTraveler(tripId: string, p: PersonDraft): Promise<Traveler> {
  const { data, error } = await supabase
    .from("travelers")
    .insert({
      trip_id: tripId,
      name: p.name.trim(),
      email: p.email.trim() || null,
      phone: p.phone.trim() || null,
      role: p.role,
      // Only when given, so a database without Venmo names still adds people.
      ...(cleanVenmo(p.venmo ?? "") ? { venmo: cleanVenmo(p.venmo ?? "") } : {}),
      ...(cleanZelle(p.zelle ?? "") ? { zelle: cleanZelle(p.zelle ?? "") } : {}),
    })
    .select(TRAVELER_COLUMNS)
    .single();
  if (error?.code === "23514") throw new Error(error.message.includes("zelle") ? ZELLE_FORMAT : VENMO_FORMAT);
  const row = must(data as Omit<Traveler, "email" | "phone"> | null, error);
  return { ...row, email: p.email.trim() || null, phone: p.phone.trim() || null };
}

export async function setRole(travelerId: string, role: Role): Promise<void> {
  const { data, error } = await supabase.from("travelers").update({ role }).eq("id", travelerId).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

/** An Owner fixes the name, email or phone of someone who hasn't joined yet (a placeholder, 12/13). */
export async function editPerson(travelerId: string, p: { name: string; email: string; phone: string }): Promise<void> {
  if (!p.name.trim()) throw new Error("Add their name.");
  if (p.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim())) throw new Error("That email doesn't look right.");
  const { data, error } = await supabase
    .from("travelers")
    .update({ name: p.name.trim(), email: p.email.trim() || null, phone: p.phone.trim() || null })
    .eq("id", travelerId)
    .select("id");
  if (error?.code === "42501" && /locked/.test(error.message)) throw new Error(error.message);
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

/**
 * Swaps a placeholder for a real person who joined (Mike's ask, 12/13): their cost shares, bills,
 * payments, plans, votes and the rest move to that person, then the placeholder is removed.
 */
export async function replacePlaceholder(placeholderId: string, withId: string): Promise<void> {
  const { error } = await supabase.rpc("replace_placeholder", { p_placeholder: placeholderId, p_with: withId });
  if (error) throw new Error(error.code === "42501" || error.code === "22023" || error.code === "23505" ? error.message.replace(/\.?$/, ".") : friendly(error));
}

/**
 * Frees a spot the wrong person claimed (12/24): that account loses the trip, how to pay it is
 * cleared, and the spot keeps its costs and plans for the right person to join as.
 */
export async function freeSpot(travelerId: string): Promise<void> {
  const { error } = await supabase.rpc("free_spot", { p_traveler: travelerId });
  if (error) throw new Error(error.code === "42501" || error.code === "22023" ? error.message.replace(/\.?$/, ".") : friendly(error));
}

export async function removeTraveler(travelerId: string): Promise<void> {
  const { data, error } = await supabase.from("travelers").delete().eq("id", travelerId).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

// ---------- Group link ----------

/**
 * The online build (GitHub Pages, `npm run build:pages`) uses hash URLs like /app/#/join/abc,
 * because Pages serves files and can't route a deep link to the app. Local dev uses plain paths.
 */
export const HASH_ROUTES = import.meta.env.MODE === "pages";

/** A full link to a screen of the app, for sharing outside it (invites). */
export const appUrl = (path: string) =>
  HASH_ROUTES ? `${window.location.origin}${import.meta.env.BASE_URL}#${path}` : `${window.location.origin}${path}`;

export const inviteUrl = (token: string, travelerId?: string) =>
  appUrl(`/join/${token}${travelerId ? `?as=${travelerId}` : ""}`);

export type InviteResult = { ok: true } | { ok: false; code: string; error: string };

/**
 * Emails someone their invite from invites@triptab.org (the send-invite Edge Function, Owners only,
 * rate-limited there). `not_set_up` means the project has no email key yet: send it yourself instead.
 */
export async function sendInviteEmail(tripId: string, travelerId: string): Promise<InviteResult> {
  const { error } = await supabase.functions.invoke("send-invite", { body: { trip_id: tripId, traveler_id: travelerId } });
  if (!error) return { ok: true };
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    // A project without the function yet (production before its rollout) behaves like no email key:
    // the Owner sends the invite from their own mail app, as before.
    if (response.status === 404) return { ok: false, code: "not_set_up", error: "Invite emails aren't set up yet." };
    try {
      const body = (await response.json()) as { code?: string; error?: string };
      if (body?.code) return { ok: false, code: body.code, error: body.error ?? "The email didn't go out." };
    } catch {
      // not JSON; fall through
    }
  }
  return { ok: false, code: "error", error: "Can't reach TripTab's email right now. Send the invite yourself for now." };
}

export async function updateLink(tripId: string, patch: Partial<Pick<GroupLink, "default_role" | "enabled">>) {
  const { data, error } = await supabase.from("trip_links").update(patch).eq("trip_id", tripId).select("*").single();
  return must(data as GroupLink | null, error);
}

export async function resetLink(tripId: string): Promise<string> {
  const { data, error } = await supabase.rpc("reset_group_link", { p_trip: tripId });
  return must(data as string | null, error);
}

export interface JoinPreview {
  trip_id: string;
  name: string;
  start_date: string;
  end_date: string;
  default_role: Role;
  stops: string[];
  people: { id: string; name: string; claimed: boolean }[];
  my_traveler_id: string | null;
  /**
   * The trip before sign-up (C45, 11/23): who started it, how many plans it has and the next 3.
   * Left out by a database that doesn't have that migration yet; the invite then shows as before.
   */
  invited_by?: string | null;
  plan_count?: number;
  plans?: { title: string; kind: ItemKind; day: string; part: DayPart; start_time: string | null; status: ItemStatus }[];
}

export async function joinPreview(token: string): Promise<JoinPreview | null> {
  const { data, error } = await supabase.rpc("join_preview", { p_token: token });
  return must(data as JoinPreview | null, error);
}

export async function joinTrip(token: string, pick: { travelerId?: string; newName?: string }): Promise<string> {
  const { data, error } = await supabase.rpc("join_trip", {
    p_token: token,
    p_traveler_id: pick.travelerId ?? null,
    p_new_name: pick.newName ?? null,
  });
  return must(data as string | null, error);
}

// ---------- Itinerary items ----------

export interface ItemInput {
  kind: ItemKind;
  title: string;
  day: string;
  part: DayPart;
  end_day: string | null;
  location: string | null;
  /** A web page for it, such as an Airbnb listing (C22). */
  link?: string | null;
  notes: string | null;
  status: ItemStatus;
  est_cents: number | null;
  cost_type: CostType;
  /** Left out, the database picks by kind: flights are their own, the rest one bill. */
  pay_mode?: PayMode;
  /** Plans that span time: the last part covered, and a flight's departure and arrival times ("HH:MM"). */
  end_part?: DayPart | null;
  start_time?: string | null;
  end_time?: string | null;
}

export async function addItem(tripId: string, input: ItemInput): Promise<Item> {
  const { data, error } = await supabase
    .from("items")
    .insert({ trip_id: tripId, ...input })
    .select("*")
    .single();
  return must(data as Item | null, error);
}

export async function updateItem(id: string, patch: Partial<ItemInput>): Promise<Item> {
  const { data, error } = await supabase.from("items").update(patch).eq("id", id).select("*").maybeSingle();
  if (!error && !data) throw new Error("Only the trip's owners can do that.");
  return must(data as Item | null, error);
}

/** Delete a plan for the person deleting it: it goes to the trash (Undo, Recently deleted). Returns the trash id. */
export async function trashItem(id: string): Promise<string> {
  return moveToTrash("plan", id);
}

/** Delete a plan for good, with no trash: for the app's own steps, like splitting a plan into days. */
export async function deleteItem(id: string): Promise<void> {
  const { data, error } = await supabase.from("items").delete().eq("id", id).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

// ---------- Money (Build 3) ----------

export interface ShareInput {
  traveler_id: string;
  amount_cents: number;
  weight?: number | null;
}

/** Confirm a plan: its real cost, who paid, who's in and the split, all in one transaction. */
export async function confirmItem(
  itemId: string,
  total: number,
  paidBy: string,
  mode: SplitMode,
  shares: ShareInput[],
  /** Everyone on the trip, so the people left off the bill are marked out of the plan too (C47). */
  everyone: string[] = [],
) {
  const { error } = await supabase.rpc("confirm_item", {
    p_item: itemId,
    p_total_cents: total,
    p_paid_by: paidBy,
    p_split_mode: mode,
    p_shares: shares,
  });
  if (error) throw new Error(friendly(error));
  // Who's in follows the bill (C47): the same people stay in or out if the bill is undone later.
  if (everyone.length) {
    const on = new Set(shares.map((s) => s.traveler_id));
    const { error: e2 } = await supabase
      .from("item_people")
      .upsert(everyone.map((id) => ({ item_id: itemId, traveler_id: id, going: on.has(id) })));
    if (e2) throw new Error(friendly(e2));
  }
}

/** Undo a confirmation: the expense goes and the plan is Planned again. */
export async function unconfirmItem(itemId: string) {
  const { error } = await supabase.rpc("unconfirm_item", { p_item: itemId });
  if (error) throw new Error(friendly(error));
}

/** Add or edit a general expense (not tied to a plan). */
export async function saveExpense(
  tripId: string,
  expenseId: string | null,
  description: string,
  day: string | null,
  total: number,
  paidBy: string,
  mode: SplitMode,
  shares: ShareInput[],
): Promise<string> {
  const { data, error } = await supabase.rpc("save_expense", {
    p_trip: tripId,
    p_expense: expenseId,
    p_description: description.trim(),
    p_day: day,
    p_total_cents: total,
    p_paid_by: paidBy,
    p_split_mode: mode,
    p_shares: shares,
  });
  if (error) throw new Error(friendly(error));
  return data as string;
}

// ---------- A cost in another currency (C33, Mike's call 11/21) ----------

/**
 * True when a cost is still as it was when its form opened: the plan has no bill yet (`before` left
 * out), or the same total and payer. A failed look says true: the save itself then says what's wrong.
 */
export async function costUnchanged(itemId: string | null, before: ExpenseRow | undefined): Promise<boolean> {
  if (!itemId && !before) return true;
  const q = supabase.from("expenses").select("id, total_cents, paid_by, split_mode, expense_shares(traveler_id, amount_cents, weight)");
  const { data, error } = await (before ? q.eq("id", before.id) : q.eq("item_id", itemId!).eq("own", false)).maybeSingle();
  if (error) return true;
  if (!before) return data === null;
  if (!data) return false;
  const parts = (e: Pick<ExpenseRow, "expense_shares">) =>
    e.expense_shares.map((x) => `${x.traveler_id}:${x.amount_cents}`).sort().join();
  return data.total_cents === before.total_cents && data.paid_by === before.paid_by && data.split_mode === before.split_mode && parts(data as Pick<ExpenseRow, "expense_shares">) === parts(before);
}

/** The split bill's expense on a plan, once it's confirmed. */
export async function expenseIdForItem(itemId: string): Promise<string | null> {
  const { data, error } = await supabase.from("expenses").select("id").eq("item_id", itemId).eq("own", false).maybeSingle();
  if (error) throw new Error(friendly(error));
  return (data?.id as string | undefined) ?? null;
}

/** Owners: mark an expense as priced in another currency (an estimate, pending), or clear that with a null currency. */
export async function setExpenseFx(expenseId: string, foreign: { currency: string; cents: number } | null) {
  const { error } = await supabase.rpc("set_expense_fx", {
    p_expense: expenseId,
    p_currency: foreign?.currency ?? null,
    p_foreign_cents: foreign?.cents ?? null,
  });
  if (error) throw new Error(friendly(error));
}

/** Whoever paid, or an Owner: what the card charged in dollars (everyone's part scales to it), or null to keep the estimate. */
export async function settleFx(expenseId: string, totalCents: number | null) {
  const { error } = await supabase.rpc("settle_fx", { p_expense: expenseId, p_total_cents: totalCents });
  if (error) throw new Error(friendly(error));
}

/** A general cost goes to the trash; returns the trash id. */
export async function deleteExpense(id: string): Promise<string> {
  return moveToTrash("expense", id);
}

/**
 * Log (or change) one person's own line on an "everyone pays their own" plan: what they paid, or
 * the cash value if it was points. Anyone logs their own; owners can log anyone's. Returns the
 * plan's status afterwards, which follows the lines.
 */
export async function logOwnLine(
  itemId: string,
  travelerId: string,
  cents: number,
  withPoints: boolean,
  /** Anyone else it covered (bought for part of the group): split evenly with them, and they owe their part. */
  forIds: string[] = [],
  /** T15: typed in another currency, the amount as written; cents is then dollars at the day's rate. */
  foreign?: { currency: string; cents: number } | null,
): Promise<ItemStatus> {
  const { data, error } = await supabase.rpc("log_own_line", {
    p_item: itemId,
    p_traveler: travelerId,
    p_cents: cents,
    p_with_points: withPoints,
    // Sent only when it covers others, so a plain line still works against a database without p_for.
    ...(forIds.length > 0 ? { p_for: forIds } : {}),
    // T15: sent only for another currency; left out, the line saves (or goes back to) plain dollars.
    ...(foreign ? { p_currency: foreign.currency, p_foreign_cents: foreign.cents } : {}),
  });
  if (error) throw new Error(friendly(error));
  return data as ItemStatus;
}

/** Remove an own line (not booked after all). Returns the plan's status afterwards. */
export async function clearOwnLine(itemId: string, travelerId: string): Promise<ItemStatus> {
  const { data, error } = await supabase.rpc("clear_own_line", { p_item: itemId, p_traveler: travelerId });
  if (error) throw new Error(friendly(error));
  return data as ItemStatus;
}

/** In or out of a plan. You can set your own; owners can set anyone's. */
/** Your thumbs up on a plan, on or off. Only your own. */
export async function setVote(itemId: string, travelerId: string, on: boolean): Promise<void> {
  const q = on
    ? supabase.from("item_votes").upsert({ item_id: itemId, traveler_id: travelerId }, { ignoreDuplicates: true })
    : supabase.from("item_votes").delete().eq("item_id", itemId).eq("traveler_id", travelerId);
  const { error } = await q;
  if (error) throw new Error(friendly(error));
}

export async function setGoing(itemId: string, travelerId: string, going: boolean) {
  const { error } = await supabase.from("item_people").upsert({ item_id: itemId, traveler_id: travelerId, going });
  if (error) throw new Error(friendly(error));
}

// ---------- Action items (Build 4) ----------

export async function addAction(tripId: string, title: string, assignee: string | null, dueDay: string | null): Promise<string | null> {
  const { data, error } = await supabase
    .from("action_items")
    .insert({ trip_id: tripId, title: title.trim(), assignee, due_day: dueDay })
    .select("id")
    .maybeSingle();
  if (error) throw new Error(friendly(error));
  return (data as { id: string } | null)?.id ?? null;
}

// ---------- Payment schedules (T7) ----------

export type PlanPaymentInput = Pick<PlanPayment, "position" | "amount_cents" | "currency" | "foreign_cents" | "due_day" | "paid" | "paid_on" | "paid_by" | "action_id">;

/** Several payments on one plan, all of them or none. */
export async function addPlanPayments(tripId: string, itemId: string, inputs: PlanPaymentInput[]): Promise<PlanPayment[]> {
  const { data, error } = await supabase.from("plan_payments").insert(inputs.map((x) => ({ trip_id: tripId, item_id: itemId, ...x }))).select("*").order("position");
  return must(data as PlanPayment[] | null, error);
}

export async function updatePlanPayment(id: string, patch: Partial<PlanPaymentInput>): Promise<void> {
  const { data, error } = await supabase.from("plan_payments").update(patch).eq("id", id).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

export async function deletePlanPayment(id: string): Promise<void> {
  const { error } = await supabase.from("plan_payments").delete().eq("id", id);
  if (error) throw new Error(friendly(error));
}

export async function updateAction(id: string, patch: Partial<Pick<ActionItem, "title" | "assignee" | "due_day">>) {
  const { data, error } = await supabase.from("action_items").update(patch).eq("id", id).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

/** Tick off (or back on): owners, or whoever it's assigned to. */
export async function setActionDone(id: string, done: boolean) {
  const { error } = await supabase.rpc("set_action_done", { p_id: id, p_done: done });
  if (error) throw new Error(friendly(error));
}

export async function deleteAction(id: string) {
  const { data, error } = await supabase.from("action_items").delete().eq("id", id).select("id");
  must(data, error);
  if (!data?.length) throw new Error("Only the trip's owners can do that.");
}

/**
 * Undo for a deleted to-do: puts it back as it was, id included, so its place in the list and the
 * payment it stood for (T7) come back with it. To-dos aren't in the trash bin; this is their Undo.
 */
export async function restoreAction(a: ActionItem, paymentId?: string): Promise<void> {
  const { id, trip_id, title, assignee, due_day, done, created_at } = a;
  const { error } = await supabase.from("action_items").insert({ id, trip_id, title, assignee, due_day, done, created_at });
  if (error) throw new Error(friendly(error));
  if (paymentId) await updatePlanPayment(paymentId, { action_id: id });
}

// ---------- Trip settings ----------

/** Rename a trip and replace its stops (which set its dates), in one step. Owners only. */
export async function updateTrip(tripId: string, name: string, stops: StopDraft[]) {
  const { error } = await supabase.rpc("update_trip", {
    p_trip: tripId,
    p_name: name.trim(),
    p_stops: stops.map((s) => ({ name: s.name.trim(), start_date: s.start_date, end_date: s.end_date })),
  });
  if (error) throw new Error(friendly(error));
}

/** Stretch the trip to include a day up to a week before or after it (the first stop starts earlier
 *  or the last one ends later). Never shrinks it. Owners only. */
export async function extendTrip(tripId: string, day: string) {
  const { error } = await supabase.rpc("extend_trip", { p_trip: tripId, p_day: day });
  if (error) throw new Error(friendly(error));
}

/** Delete the whole trip: plans, people, money and all. Owners only. It waits in the trash for 30 days; returns the trash id. */
export async function deleteTrip(tripId: string): Promise<string> {
  return moveToTrash("trip", tripId);
}

// ---------- The trash bin (Mike's 12/11 ask) ----------

export type TrashKind = "trip" | "plan" | "payment" | "expense";
export type TrashEntry = {
  id: string;
  kind: TrashKind;
  trip_id: string;
  label: string;
  detail: string | null;
  deleted_at: string;
  deleted_by_name: string | null;
  /** The day it goes for good: 30 days after it was deleted. */
  purge_on: string;
};

/**
 * Deletes a trip, plan, payment or general cost, keeping a copy of it and everything attached for
 * 30 days (trash_delete). Who can delete is the same as before.
 */
export async function moveToTrash(kind: TrashKind, id: string): Promise<string> {
  const { data, error } = await supabase.rpc("trash_delete", { p_kind: kind, p_id: id });
  if (error) throw new Error(error.code === "42501" ? "Only the trip's owners can do that." : friendly(error));
  return data as string;
}

/** Your deleted trips (no trip id), or one trip's deleted plans, payments and costs. Newest first. */
export async function listTrash(tripId?: string): Promise<TrashEntry[]> {
  const { data, error } = await supabase.rpc("trash_list", tripId ? { p_trip: tripId } : {});
  if (error) throw new Error(friendly(error));
  return (data ?? []) as TrashEntry[];
}

/** Puts it back as it was, with everything that went with it. */
export async function restoreTrash(id: string): Promise<{ kind: TrashKind; trip_id: string; row_id: string }> {
  const { data, error } = await supabase.rpc("restore_trash", { p_id: id });
  if (error) throw new Error(error.code === "42501" ? "Only the trip's owners can do that." : error.message || friendly(error));
  return data as { kind: TrashKind; trip_id: string; row_id: string };
}

/** Deletes it for good now, rather than in 30 days. */
export async function purgeTrash(id: string): Promise<void> {
  const { error } = await supabase.rpc("purge_trash", { p_id: id });
  if (error) throw new Error(friendly(error));
}

// ---------- AI import (Build 4) ----------

/**
 * Asks the import-bookings Edge Function to propose plans from pasted text or an attached file.
 * Owners only; the function checks. Nothing is saved by this call: the review step saves what
 * the Owner keeps. Automated click-throughs mark their calls test_run in the cost log.
 */
/** One idea from Plan with AI (supabase/functions/plan-with-ai). */
export interface PlanIdea {
  kind: "activity" | "meal";
  title: string;
  day: string;
  part: DayPart;
  location: string | null;
  est_cents: number | null;
  why: string;
  source_url: string;
  /** T13: Google's stars and the place's Maps link; null when there's no match or none today. */
  google?: GooglePlace | null;
}
/** One place from Google's Places API (supabase/functions/_shared/places.ts). Shown, never stored. */
export interface GooglePlace {
  place_id: string;
  rating: number | null;
  rating_count: number | null;
  maps_uri: string | null;
}
export interface PlanAiResult {
  suggestions: PlanIdea[];
  note: string | null;
  dropped: number;
  call_id: string | null;
  usage: { cost_usd: number; searches: number; latency_ms: number; model: string; effort: string };
}

/** Ask Plan with AI for ideas for the trip's empty slots. Nothing is saved until the Owner keeps them. */
export async function planWithAi(tripId: string, request: string): Promise<PlanAiResult> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("plan-with-ai", { body: { trip_id: tripId, request, test_run: testRun } });
  if (error) {
    let message = "Can't reach Plan with AI right now. Check your connection and try again.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return data as PlanAiResult;
}

/** One place from Find a place (supabase/functions/find-place), to fill a plan's What, Where and link. */
export interface FoundPlace {
  place_id: string;
  name: string;
  address: string | null;
  type: string | null;
  food: boolean;
  lodging: boolean;
  maps_uri: string | null;
  /** Where it is (12/7), for the distance to the trip's lodging. */
  lat?: number | null;
  lon?: number | null;
  /** Rich results (Mike's call 12/7, the first 16 searches a day): Google's rating, price and a photo. */
  rating?: number | null;
  rating_count?: number | null;
  price?: string | null;
  photo?: { name: string; by: string | null; by_uri: string | null } | null;
}

/** One search card's photo, asked for only when the card comes into view (32 a day); null when there's none. */
const photoCache = new Map<string, Promise<string | null>>();
export function placePhoto(tripId: string, name: string): Promise<string | null> {
  if (!photoCache.has(name)) {
    photoCache.set(
      name,
      supabase.functions
        .invoke("find-place", { body: { trip_id: tripId, action: "photo", name } })
        .then(({ data, error }) => (error ? null : ((data as { uri?: string } | null)?.uri ?? null)))
        .catch(() => null),
    );
  }
  return photoCache.get(name)!;
}

/**
 * Find a place (Mike's 12/6 ask): one Google search for part of a place's name, leaning toward
 * `near` (the day's stop) when known. Owners only; the function checks and holds the daily caps.
 */
export async function findPlace(tripId: string, query: string, near: { lat: number; lon: number } | null): Promise<FoundPlace[]> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("find-place", { body: { trip_id: tripId, query, near, test_run: testRun } });
  if (error) {
    let message = "Can't search right now. Type the name and Where by hand, or try again.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return ((data as { places?: FoundPlace[] } | null)?.places ?? []) as FoundPlace[];
}

/** What describing a trip hands back: the trip's name and stops, plans in import's format, and follow-up questions. */
export interface DescribeResult extends ImportResult {
  trip: { name: string; stops: { name: string; start_date: string; end_date: string }[] };
  questions: string[];
}

/**
 * Describe your trip (Start a trip): the person's own words become a trip, its plans and a few
 * questions. Nothing is saved; the app shows it all for review first.
 */
/** Where Start a trip leaves a description's plans and questions for the new trip's page, which picks them up once. */
export const describedKey = (tripId: string) => `triptab.described.${tripId}`;

export async function describeTrip(text: string): Promise<DescribeResult> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("describe-trip", { body: { text, test_run: testRun } });
  if (error) {
    let message = "Can't reach TripTab right now. Check your connection and try again, or fill in the form.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return data as DescribeResult;
}

export async function importBookings(
  tripId: string,
  text: string,
  file: { media_type: string; data: string } | null,
): Promise<ImportResult> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("import-bookings", {
    body: { trip_id: tripId, text, file, test_run: testRun },
  });
  if (error) {
    // The function answers refusals with a sentence for the traveler in `error`.
    let message = "Can't reach TripTab's import right now. Check your connection and try again.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return data as ImportResult;
}

// ---------- Also forward from (C31, Mike's call 11/21) ----------
// More addresses an account forwards bookings from, each confirmed by a code emailed there. The
// confirm-email Edge Function adds them and checks codes; a person reads and removes their own.

export interface ForwardFrom {
  id: string;
  email: string;
  confirmed_at: string | null;
  created_at: string;
}

/** The function's own message when it refused, else a general one. */
async function functionMessage(error: unknown, fallback: string): Promise<string> {
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) return body.error;
    } catch {
      // not JSON
    }
  }
  return fallback;
}

export async function myForwardAddresses(): Promise<ForwardFrom[]> {
  const { data, error } = await supabase.from("forward_addresses").select("id, email, confirmed_at, created_at").order("created_at");
  return must(data as ForwardFrom[] | null, error) ?? [];
}

/** Sends a code to an address (a new one, or a fresh code for one still waiting). Dev test addresses get the code back. */
export async function addForwardAddress(email: string): Promise<{ id: string; confirmed: boolean; devCode: string | null }> {
  const { data, error } = await supabase.functions.invoke("confirm-email", { body: { action: "forward_add", email } });
  if (error) throw new Error(await functionMessage(error, "Couldn't send a code just now. Try again in a bit."));
  const d = data as { id: string; confirmed?: boolean; dev_code?: string };
  return { id: d.id, confirmed: Boolean(d.confirmed), devCode: d.dev_code ?? null };
}

export async function confirmForwardAddress(id: string, code: string): Promise<void> {
  const { error } = await supabase.functions.invoke("confirm-email", { body: { action: "forward_confirm", id, code } });
  if (error) throw new Error(await functionMessage(error, "Couldn't check that code just now. Try again."));
}

export async function removeForwardAddress(id: string): Promise<void> {
  const { data, error } = await supabase.from("forward_addresses").delete().eq("id", id).select("id");
  if (!must(data, error)?.length) throw new Error("Couldn't remove that address. Try again.");
}

// ---------- Ask AI (T10) ----------

export interface AskOption {
  kind: "activity" | "meal";
  title: string;
  description: string;
  why: string;
  price_level: "$" | "$$" | "$$$" | "$$$$" | null;
  best_part: DayPart;
  best_time: string | null;
  needs_reservation: boolean;
  location: string | null;
  source_url: string;
  /** T13: as on Plan with AI's ideas. Stripped of the rating before a turn is kept. */
  google?: GooglePlace | null;
}
export interface AskResult {
  options: AskOption[];
  note: string | null;
  dropped: number;
  tastes_used: boolean;
  taste_answers: number;
  usage: { cost_usd: number; searches: number; latency_ms: number };
}
export interface AskTurn {
  id: string;
  thread_id: string;
  request: string;
  options: AskOption[];
  created_at: string;
}

/** One turn of Ask AI: the ask, its refinements so far, and what's been shown ("Name ($$)"). */
export async function askAi(tripId: string, request: string, refinements: string[], shown: string[], count: number, useTastes: boolean): Promise<AskResult> {
  let testRun = false;
  try {
    testRun = localStorage.getItem("triptab.test_run") === "1";
  } catch {
    // storage can be unavailable
  }
  const { data, error } = await supabase.functions.invoke("ask-ai", {
    body: { trip_id: tripId, request, refinements, shown, count, use_tastes: useTastes, test_run: testRun },
  });
  if (error) {
    let message = "Can't reach Ask AI right now. Check your connection and try again.";
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // not JSON; keep the general message
      }
    }
    throw new Error(message);
  }
  return data as AskResult;
}

/** Your own Ask AI turns on a trip (C60: nobody else can read them). Null on a database without them. */
export async function myAskTurns(tripId: string): Promise<AskTurn[] | null> {
  const { data, error } = await supabase.from("ask_turns").select("id, thread_id, request, options, created_at").eq("trip_id", tripId).order("created_at");
  return error ? null : (data as AskTurn[]);
}
/** Throws when the turn isn't saved. The caller makes the id, so a second try of one that did land counts as saved. */
export async function saveAskTurn(tripId: string, id: string, threadId: string, request: string, options: AskOption[]): Promise<void> {
  // T13: Google's ratings are shown, never stored (its terms); a kept turn keeps only the place's link.
  const kept = options.map(({ google, ...o }) => (google ? { ...o, google: { place_id: google.place_id, rating: null, rating_count: null, maps_uri: google.maps_uri } } : o));
  const { error } = await supabase.from("ask_turns").insert({ id, trip_id: tripId, thread_id: threadId, request: request.slice(0, 600), options: kept });
  if (error && error.code !== "23505") throw new Error(friendly(error));
}
export async function clearAskTurns(tripId: string): Promise<void> {
  const { error } = await supabase.from("ask_turns").delete().eq("trip_id", tripId);
  if (error) throw new Error(friendly(error));
}
