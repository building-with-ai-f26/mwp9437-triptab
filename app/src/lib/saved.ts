/**
 * The copy of your last trip kept on this device, so it opens with no connection (home screen app,
 * 12/22): the last trip that loaded, and the My trips list. Read only, and written only from what
 * the server just sent.
 *
 * It holds a trip's plans and money, so on a shared phone it must not outlive the sign-in:
 * - each copy names the account it belongs to, and is read back only for that account;
 * - signing out, on this tab or another, removes it (lib/auth.tsx), and a load that finishes after
 *   the sign-out can't write it back, because nobody is signed in on the device any more;
 * - people's emails, phone numbers and Venmo or Zelle details, the group link and forwarded emails
 *   are left out.
 */
import type { TripBundle, TripSummary } from "./api";
import type { LogisticsBundle } from "./logistics";
import type { PackingBundle } from "./packing";
import { storedUser } from "./supabase";

const TRIP_KEY = "triptab.saved.trip";
const LIST_KEY = "triptab.saved.trips";
/** Raise this when a screen starts needing something an older copy doesn't have: older copies are then dropped. */
const SHAPE = 1;

export interface SavedTrip {
  id: string;
  at: string;
  bundle: TripBundle;
  packing: PackingBundle | null;
  logistics: LogisticsBundle | null;
}
export interface SavedList {
  at: string;
  trips: TripSummary[];
}

function read<T>(key: string, userId: string | undefined): T | null {
  if (!userId) return null;
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "null") as { shape: number; user: string; data: T } | null;
    return kept?.shape === SHAPE && kept.user === userId ? kept.data : null;
  } catch {
    return null;
  }
}

function write(key: string, userId: string, data: unknown): void {
  if (storedUser()?.id !== userId) return;
  try {
    localStorage.setItem(key, JSON.stringify({ shape: SHAPE, user: userId, data }));
  } catch {
    // Full, or no storage (a private window). An older copy would show the wrong thing, so none is kept.
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing to remove.
    }
  }
}

/** The trip without contact details, the group link or forwarded emails: nothing offline needs them. */
export function withoutContacts(b: TripBundle): TripBundle {
  return {
    ...b,
    travelers: b.travelers.map((t) => {
      const kept = { ...t, email: null, phone: null };
      // Left out, not null: the app then hides how people get paid, rather than saying nobody has.
      delete kept.venmo;
      delete kept.zelle;
      delete kept.pay_locked;
      return kept;
    }),
    link: null,
    inbox: null,
  };
}

export function saveTrip(userId: string, bundle: TripBundle, packing: PackingBundle | null, logistics: LogisticsBundle | null): void {
  const data: SavedTrip = { id: bundle.trip.id, at: new Date().toISOString(), bundle: withoutContacts(bundle), packing, logistics };
  write(TRIP_KEY, userId, data);
}

export const savedTrip = (userId: string | undefined): SavedTrip | null => read<SavedTrip>(TRIP_KEY, userId);

export function saveList(userId: string, trips: TripSummary[]): void {
  write(LIST_KEY, userId, { at: new Date().toISOString(), trips } satisfies SavedList);
}

export const savedList = (userId: string | undefined): SavedList | null => read<SavedList>(LIST_KEY, userId);

/** The trip is gone, or you're no longer on it: its copy goes too. */
export function dropSavedTrip(userId: string | undefined, tripId: string): void {
  if (savedTrip(userId)?.id === tripId) localStorage.removeItem(TRIP_KEY);
}

/** Signing out removes every copy. With `except`, only copies that belong to someone else. */
export function clearSaved(except?: string): void {
  for (const key of [TRIP_KEY, LIST_KEY]) {
    try {
      if (except && read(key, except)) continue;
      localStorage.removeItem(key);
    } catch {
      // No storage, so nothing was kept.
    }
  }
}

/** "today at 3:12 PM", "Dec 20 at 9:05 AM": when the copy was made. */
export function savedWhen(at: string, now = new Date()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${d.toDateString() === now.toDateString() ? "today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${time}`;
}

/** How long a page waits on a slow connection before it shows the saved copy. */
export const SAVED_AFTER_MS = 4000;
/** How often a page showing a saved copy tries the connection again. */
export const RETRY_MS = 15_000;
