/** TripTab on a phone's home screen (12/22): whether it's there, how to put it there, and the offline part. */
import { track } from "./analytics";

const HINT_SEEN = "triptab.home_screen_hint";

/** Chrome and Edge offer their own install dialog; Safari has none, so an iPhone gets the steps in words. */
interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
let offer: InstallPrompt | null = null;
const waiting = new Set<() => void>();

/** Opened from the home screen, full screen, rather than in a browser tab. */
export const onHomeScreen = (): boolean =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** An iPhone or iPad (an iPad says it's a Mac, but a Mac has no touch screen). */
export function isApple(ua = navigator.userAgent, touch = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
}

/** Called once as the app starts: the browser's offer to install comes early, before any screen asks for it. */
export function watchForInstall(): void {
  if (onHomeScreen()) track("home screen opened", { apple: isApple() });
  window.addEventListener("beforeinstallprompt", (e) => {
    // Phones only: Chrome's own button in the address bar covers laptops.
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    offer = e as InstallPrompt;
    waiting.forEach((fn) => fn());
  });
}

export type HintKind = "steps" | "button" | null;
/** What to show under My trips: the iPhone steps, an Android button, or nothing (there already, or answered). */
export function hintKind(): HintKind {
  try {
    if (localStorage.getItem(HINT_SEEN)) return null;
  } catch {
    return null;
  }
  if (onHomeScreen()) return null;
  return offer ? "button" : isApple() ? "steps" : null;
}
export function onInstallOffer(fn: () => void): () => void {
  waiting.add(fn);
  return () => void waiting.delete(fn);
}
export function hintAnswered(answer: "got it" | "added" | "not now"): void {
  track("home screen hint", { answer });
  try {
    localStorage.setItem(HINT_SEEN, "1");
  } catch {
    // It shows again next time.
  }
}
/** Opens Android's install dialog; true when it was added. */
export async function install(): Promise<boolean> {
  if (!offer) return false;
  const asked = offer;
  offer = null;
  await asked.prompt();
  return (await asked.userChoice).outcome === "accepted";
}

let asked = false;
/**
 * Keeps this build's files on the device (sw/sw.js), so the app opens with no connection. Only for
 * someone signed in, who has a trip to open: a visitor to the landing page downloads nothing extra.
 */
export function keepAppForOffline(): void {
  if (asked || !import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  asked = true;
  const register = () => navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
