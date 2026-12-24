// Show me around: whether this person has seen the guide (src/components/trip/Tour.tsx).
import type { User } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/** Whether this device has seen the guide (or skipped it). The click-throughs set it, so it stays out of their way. */
export const TOUR_SEEN = "triptab.tour_seen";

/**
 * When "seen" started being saved to the account (12/22). Accounts older than this met the guide
 * when only the browser remembered it, so it doesn't start on its own for them again.
 */
const ACCOUNTS_REMEMBER_SINCE = Date.parse("2026-12-22T00:00:00Z");

/** Seen on any device: saved with the account, since a phone's browser can clear its own storage. */
export const tourSeenByAccount = (user: Pick<User, "user_metadata" | "created_at"> | null): boolean =>
  Boolean(user) && (user?.user_metadata?.tour_seen === true || Date.parse(user?.created_at ?? "") < ACCOUNTS_REMEMBER_SINCE);

/** Seen on this device. */
export const tourSeenHere = (): boolean => {
  try {
    return localStorage.getItem(TOUR_SEEN) === "1";
  } catch {
    return true;
  }
};

/** Remembers it here and, signed in, with the account. */
export const markTourSeen = (user: User | null) => {
  try {
    localStorage.setItem(TOUR_SEEN, "1");
  } catch {
    /* private mode: the account remembers it */
  }
  if (!user || user.user_metadata?.tour_seen === true) return;
  // Nothing waits on this: if it fails, this device still remembers.
  void supabase.auth.updateUser({ data: { tour_seen: true } }).catch(() => {});
};
