import { useEffect, useState } from "react";
import { Share, Smartphone } from "lucide-react";
import { Button } from "./ui";
import { hintAnswered, hintKind, install, onInstallOffer } from "../lib/homeScreen";

/**
 * "Put TripTab on your home screen" (12/22), under My trips on a phone, until it's answered once.
 * An iPhone can only do it from the Share menu, so it gets the steps; Android gets a button.
 */
export function HomeScreenHint() {
  const [kind, setKind] = useState(hintKind);
  useEffect(() => onInstallOffer(() => setKind(hintKind())), []);
  if (!kind) return null;
  const done = (answer: "got it" | "added" | "not now") => {
    hintAnswered(answer);
    setKind(null);
  };
  return (
    <section data-testid="home-screen-hint" aria-labelledby="home-screen-title" className="glass-card-solid mt-10 rounded-2xl p-5">
      <h2 id="home-screen-title" className="flex items-center gap-2 font-display text-lg font-bold text-foreground">
        <Smartphone className="size-5 text-primary" aria-hidden /> Put TripTab on your home screen
      </h2>
      <p className="mt-1.5 text-sm text-foreground/85">
        {kind === "steps" && (
          <>
            In Safari, tap Share <Share className="inline size-4 align-text-bottom" aria-hidden /> (on some iPhones it's behind the ... button), then <b>Add to Home Screen</b>.{" "}
          </>
        )}
        It opens full screen, and your last trip is there to read with no connection.{kind === "steps" && " You sign in there once more."}
      </p>
      <div className="mt-3 flex gap-2">
        {kind === "button" && <Button onClick={async () => done((await install()) ? "added" : "not now")}>Add it</Button>}
        <Button variant="glass" onClick={() => done(kind === "steps" ? "got it" : "not now")}>
          {kind === "steps" ? "Got it" : "Not now"}
        </Button>
      </div>
    </section>
  );
}
