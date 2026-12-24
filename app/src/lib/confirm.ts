/**
 * TripTab's own "are you sure" (tracker, 12/22), in place of the browser's confirm and prompt boxes,
 * which on an iPhone are headed "triptab.org says" and look like something went wrong. One question
 * at a time; ConfirmSheet, mounted once in main.tsx, shows it over whatever is open.
 *
 * Anything Undo can put straight back (a to-do, asking for dates) skips the question instead.
 */
export interface Ask {
  /** The question: "Remove Snowshoe tour?" */
  title: string;
  /** What happens, and whether it can be put back. */
  body?: string;
  /** The button that does it, named for what it does: "Remove plan", never "OK". */
  action: string;
  /** Red, and Cancel gets the focus: for anything that takes something away. */
  danger?: boolean;
}

/** Text to copy by hand, when the browser won't let the app copy it. */
export interface CopyAsk {
  title: string;
  text: string;
}

export type Asking = ({ kind: "confirm" } & Ask) | ({ kind: "copy" } & CopyAsk);

let current: { ask: Asking; done: (yes: boolean) => void } | null = null;
const listeners = new Set<() => void>();

function set(next: typeof current) {
  current = next;
  listeners.forEach((l) => l());
}

function show(ask: Asking): Promise<boolean> {
  // A second question answers the first one no.
  current?.done(false);
  return new Promise((resolve) => set({ ask, done: resolve }));
}

export const asking = (): Asking | null => current?.ask ?? null;

export function onAsking(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Answers the question on screen. Does nothing when there isn't one. */
export function answer(yes: boolean): void {
  const was = current;
  if (!was) return;
  set(null);
  was.done(yes);
}

/** Asks, and resolves true only when they tap the action. Cancel, Esc and tapping outside are no. */
export const confirmFirst = (ask: Ask): Promise<boolean> => show({ kind: "confirm", ...ask });

/** Copies text; where the browser refuses, shows it to copy by hand. True when it was copied. */
export async function copyText(text: string, title: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    void show({ kind: "copy", title, text });
    return false;
  }
}
