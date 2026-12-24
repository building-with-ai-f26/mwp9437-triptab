/** TripTab on a phone's home screen (12/22): whether it's there, how to put it there, and the offline part. */
import type { User } from "@supabase/supabase-js";
import { track } from "./analytics";
import { supabase } from "./supabase";

/** On this device: how often it has been asked, and when last. */
const ASKED = "triptab.home_screen_ask";
/** "Not now" is good for two weeks, and after three times it isn't asked again. */
const ASK_AGAIN_MS = 14 * 24 * 60 * 60_000;
const MOST_ASKS = 3;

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
  window.addEventListener("appinstalled", () => noteAsked(true));
}

/** Whose steps to show. Apple lets any iPhone browser add to the home screen, but each keeps Share somewhere else. */
export type PhoneBrowser = "safari" | "chrome" | "other iphone" | "inside an app" | "android";
export function phoneBrowser(ua = navigator.userAgent, touch = navigator.maxTouchPoints): PhoneBrowser | null {
  if (/Android/.test(ua)) return /; wv\)|FBAN|FBAV|Instagram/.test(ua) ? "inside an app" : "android";
  if (!isApple(ua, touch)) return null;
  // A page opened inside Instagram and the like has no way to add anything: it isn't a browser.
  if (/FBAN|FBAV|Instagram|Line\//.test(ua) || !/Safari\//.test(ua)) return "inside an app";
  if (/CriOS/.test(ua)) return "chrome";
  return /EdgiOS|FxiOS|OPT\/|OPiOS|DuckDuckGo|Brave|GSA\//.test(ua) ? "other iphone" : "safari";
}

/** A phone or tablet's browser, where adding it is possible: the home screen app itself has nothing to add. */
export const canAddToHomeScreen = (): boolean => !onHomeScreen() && phoneBrowser() !== null;

export interface Asked {
  times: number;
  last: number;
}
/** Whether to bring it up again. */
export const askDue = (asked: Asked | null, now = Date.now()): boolean =>
  !asked || (asked.times < MOST_ASKS && now - asked.last > ASK_AGAIN_MS);

export function readAsked(): Asked | null {
  try {
    const v = JSON.parse(localStorage.getItem(ASKED) ?? "null") as Asked | null;
    return v && typeof v.times === "number" && typeof v.last === "number" ? v : null;
  } catch {
    return null;
  }
}
/** Counted when it's shown, so leaving without answering counts too. `forGood`: it's on the phone now. */
export function noteAsked(forGood = false): void {
  try {
    localStorage.setItem(ASKED, JSON.stringify({ times: forGood ? MOST_ASKS : (readAsked()?.times ?? 0) + 1, last: Date.now() }));
  } catch {
    // It asks again next time.
  }
}

export function onInstallOffer(fn: () => void): () => void {
  waiting.add(fn);
  return () => void waiting.delete(fn);
}
/** The browser can add it by itself, with its own dialog (Chrome and Edge on Android). */
export const canInstall = (): boolean => offer !== null;
/** Opens Android's install dialog; true when it was added. */
export async function install(): Promise<boolean> {
  if (!offer) return false;
  const asked = offer;
  offer = null;
  await asked.prompt();
  return (await asked.userChoice).outcome === "accepted";
}

/**
 * The account remembers that its home screen app has been opened. An iPhone's browser can't tell that the
 * app is there, so without this it would go on asking someone who has it.
 */
export const hasHomeScreenApp = (user: Pick<User, "user_metadata"> | null): boolean => user?.user_metadata?.home_screen === true;
export function noteHomeScreenApp(user: User): void {
  if (!onHomeScreen() || hasHomeScreenApp(user) || !navigator.onLine) return;
  void supabase.auth.updateUser({ data: { home_screen: true } }).catch(() => {});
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
