import { useEffect, useState, type ReactNode } from "react";
import { Ellipsis, Share, Smartphone } from "lucide-react";
import { Button, Dialog } from "./ui";
import { useAuth } from "../lib/auth";
import { track } from "../lib/analytics";
import { copyText } from "../lib/confirm";
import { joinedThisVisit } from "../lib/firstVisit";
import {
  askDue,
  canAddToHomeScreen,
  canInstall,
  hasHomeScreenApp,
  install,
  noteAsked,
  noteHomeScreenApp,
  onInstallOffer,
  phoneBrowser,
  readAsked,
  type PhoneBrowser,
} from "../lib/homeScreen";

/** Seconds with nothing else going on before it comes up. */
const QUIET_SECONDS = 10;

/**
 * Adding TripTab to the phone's home screen, for any button that offers it. Android's own dialog where the
 * browser has one; the steps for this browser everywhere else. Render `sheet` beside the button.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useAddToHomeScreen(from: "prompt" | "trip page" | "account") {
  const [open, setOpen] = useState(false);
  const [oneTap, setOneTap] = useState(canInstall);
  useEffect(() => onInstallOffer(() => setOneTap(canInstall())), []);
  const start = async () => {
    const browser = phoneBrowser();
    if (!canInstall()) {
      track("home screen steps opened", { from, browser });
      return setOpen(true);
    }
    const added = await install();
    setOneTap(canInstall());
    if (added) noteAsked(true);
    track("home screen hint", { answer: added ? "added" : "not now", from, browser });
  };
  return { can: canAddToHomeScreen(), oneTap, start, sheet: <Steps open={open} onClose={() => setOpen(false)} /> };
}

/**
 * The pop-up (Mike's ask, 12/23): a phone's browser gets one small card over the page, with the steps a tap
 * away. The first version was a card under My trips, which friends who open a trip's link never saw.
 * It waits for a quiet moment and stays away while someone is paying (`busy`), in a dialog, typing, or on
 * the visit where they joined.
 */
export function HomeScreenPrompt({ busy = false, lifted = false }: { busy?: boolean; /** Above the itinerary's Add button. */ lifted?: boolean }) {
  const { user } = useAuth();
  const { can, oneTap, start, sheet } = useAddToHomeScreen("prompt");
  const [due, setDue] = useState(() => canAddToHomeScreen() && !joinedThisVisit() && askDue(readAsked()));
  const [shown, setShown] = useState(false);
  const wanted = due && can && !hasHomeScreenApp(user);

  useEffect(() => {
    if (user) noteHomeScreenApp(user);
  }, [user]);

  useEffect(() => {
    if (!wanted || shown || busy) return;
    let quiet = 0;
    const timer = window.setInterval(() => {
      const inUse =
        document.visibilityState !== "visible" ||
        document.querySelector('dialog[open], [data-testid="new-version"]') ||
        document.activeElement?.matches("input, textarea, select");
      quiet = inUse ? 0 : quiet + 1;
      if (quiet < QUIET_SECONDS) return;
      noteAsked();
      setShown(true);
      track("home screen hint", { answer: "shown", browser: phoneBrowser() });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [wanted, shown, busy]);

  return (
    <>
      {wanted && shown && !busy && (
        <section
          data-testid="home-screen-prompt"
          aria-labelledby="home-screen-title"
          className={`surface !fixed inset-x-4 z-50 mx-auto max-w-md rounded-2xl p-4 shadow-xl ${
            lifted ? "bottom-[calc(10rem+env(safe-area-inset-bottom))]" : "bottom-[calc(6rem+env(safe-area-inset-bottom))]"
          }`}
        >
          <div className="flex items-start gap-3">
            <img src="/icons/icon-192.png" alt="" className="size-11 shrink-0 rounded-xl" />
            <div className="min-w-0">
              <h2 id="home-screen-title" className="font-display text-base font-bold text-foreground">
                Put TripTab on your home screen
              </h2>
              <p className="mt-0.5 text-sm text-foreground/85">Open it like an app, and read your last trip with no connection.</p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              className="flex-1"
              onClick={() => {
                setDue(false);
                void start();
              }}
            >
              {oneTap ? "Add it" : "Show me how"}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                track("home screen hint", { answer: "not now", browser: phoneBrowser() });
                setDue(false);
              }}
            >
              Not now
            </Button>
          </div>
        </section>
      )}
      {sheet}
    </>
  );
}

const SHARE = <Share className="inline size-4 align-text-bottom" aria-label="(a square with an arrow up)" />;
const DOTS = <Ellipsis className="inline size-4 align-text-bottom" aria-label="(three dots)" />;

/** Where Share is. The rest is the iPhone's own sheet, the same from every browser. */
const FIRST_STEP: Record<Exclude<PhoneBrowser, "android" | "inside an app">, ReactNode> = {
  safari: (
    <>
      Tap <b>Share</b> {SHARE}. If you don't see it, tap the dots {DOTS} by the address first.
    </>
  ),
  chrome: (
    <>
      Tap <b>Share</b> {SHARE} at the right of the address bar.
    </>
  ),
  "other iphone": (
    <>
      Find <b>Share</b> {SHARE}. It's on the bar with the address, or in your browser's menu.
    </>
  ),
};

function stepsFor(browser: PhoneBrowser): ReactNode[] {
  const signIn = (
    <>
      Open TripTab from its new icon and <b>sign in once more</b>. After that it opens on your trips.
    </>
  );
  if (browser === "android") {
    return [
      <>Open your browser's menu, usually the three dots.</>,
      <>
        Tap <b>Add to Home screen</b> or <b>Install app</b>, then confirm.
      </>,
      <>Open TripTab from its new icon.</>,
    ];
  }
  if (browser === "inside an app") {
    return [
      <>This page is open inside another app, which can't add it. Copy the link below.</>,
      <>
        Paste it in <b>Safari</b> or <b>Chrome</b> and sign in. On My trips, tap <b>Add to home screen</b> under Your account.
      </>,
    ];
  }
  return [
    FIRST_STEP[browser],
    <>
      Scroll down the list and tap <b>Add to Home Screen</b>.
    </>,
    <>
      Tap <b>Add</b>. If you see <b>Open as Web App</b>, leave it on.
    </>,
    signIn,
  ];
}

function Steps({ open, onClose }: { open: boolean; onClose: () => void }) {
  const browser = phoneBrowser() ?? "safari";
  const [copied, setCopied] = useState(false);
  const inApp = browser === "inside an app";
  const link = window.location.origin;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add TripTab to your home screen"
      footer={
        <Button onClick={onClose} className="w-full sm:w-auto">
          Got it
        </Button>
      }
    >
      <ol className="space-y-3" data-testid="home-screen-steps">
        {stepsFor(browser).map((step, i) => (
          <li key={i} className="flex items-start gap-3 text-base text-white">
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
              {i + 1}
            </span>
            <span className="min-w-0 pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      {(inApp || browser === "other iphone") && (
        <div className="mt-4 border-t border-white/10 pt-3">
          {!inApp && <p className="mb-2 text-sm text-white/80">Can't find Add to Home Screen? Safari always has it. Copy the link and open it there.</p>}
          <Button variant="light" size="sm" onClick={async () => setCopied(await copyText(link, "Copy the link"))}>
            <Smartphone /> {copied ? "Copied" : "Copy the link"}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
