// Paying through the handoff (12/11, two friends paid Mike on Venmo and Zelle from Settle up and
// neither payment was recorded): tapping Pay with Venmo or copying a Zelle number sends you out to
// another app, and nothing brought you back to record it. Now the tap is remembered on this device
// for the trip, and on your return TripTab asks "Did you send it?" with a one-tap Yes. No imports,
// so unit tests (handoff.test.ts) run it as is.

export type HandoffMethod = "venmo" | "zelle";

export interface Handoff {
  from: string;
  to: string;
  cents: number;
  method: HandoffMethod;
  /** When the tap happened, in ms. */
  at: number;
}

/** Asked about for two weeks; after that it's stale and dropped. */
export const HANDOFF_DAYS = 14;
const key = (tripId: string) => `triptab.pay_handoff.${tripId}`;

export function noteHandoff(tripId: string, h: Omit<Handoff, "at">, now = Date.now()): void {
  try {
    localStorage.setItem(key(tripId), JSON.stringify({ ...h, at: now }));
  } catch {
    // storage can be unavailable; then the line's own Record it is still there
  }
}

export function clearHandoff(tripId: string): void {
  try {
    localStorage.removeItem(key(tripId));
  } catch {
    // nothing to clear
  }
}

export function readHandoff(tripId: string): Handoff | null {
  try {
    const raw = localStorage.getItem(key(tripId));
    if (!raw) return null;
    const h = JSON.parse(raw) as Handoff;
    if (!h || typeof h.from !== "string" || typeof h.to !== "string" || !(h.cents > 0) || (h.method !== "venmo" && h.method !== "zelle")) return null;
    return h;
  } catch {
    return null;
  }
}

/**
 * The handoff still worth asking about: made by me, recent, and the same pair still owes on
 * Settle up (so someone else recording it, or the balance squaring up, ends the question).
 */
export function openHandoff(
  h: Handoff | null,
  meId: string | null,
  transfers: { from: string; to: string; amountCents: number }[],
  now = Date.now(),
): Handoff | null {
  if (!h || !meId || h.from !== meId) return null;
  if (now - h.at > HANDOFF_DAYS * 86_400_000) return null;
  return transfers.some((t) => t.from === h.from && t.to === h.to) ? h : null;
}
