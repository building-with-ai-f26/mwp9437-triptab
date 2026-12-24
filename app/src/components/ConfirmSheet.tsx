import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { answer, asking, onAsking } from "../lib/confirm";
import { Button } from "./ui";

/**
 * The one in-app question (lib/confirm.ts): a light sheet at the bottom of a phone, a small card in
 * the middle on desktop. It's a native modal <dialog>, so it opens over a dialog that's already up,
 * and it's light so it stands apart from the dark one under it.
 */
export function ConfirmSheet() {
  const ask = useSyncExternalStore(onAsking, asking);
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ask && !d.open) d.showModal();
    if (!ask && d.open) d.close();
    // Enter or Space right after a delete button shouldn't go through with it.
    if (ask?.kind === "confirm" && ask.danger) cancel.current?.focus();
  }, [ask]);

  // Going back or on to another page leaves the question behind: that's a no.
  useEffect(() => () => answer(false), [pathname]);

  return (
    <dialog
      ref={ref}
      role={ask?.kind === "confirm" ? "alertdialog" : undefined}
      aria-labelledby="confirm-title"
      aria-describedby={ask?.kind === "confirm" && ask.body ? "confirm-body" : undefined}
      data-testid="confirm-sheet"
      onCancel={(e) => {
        e.preventDefault();
        answer(false);
      }}
      // Closed by the browser itself (a second Esc). The close event comes late, so by then another
      // question may be up: leave that one alone.
      onClose={() => !ref.current?.open && answer(false)}
      onClick={(e) => {
        if (e.target === ref.current) answer(false);
      }}
      className="fixed m-0 mt-auto w-full max-w-none rounded-t-3xl bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 sm:m-auto sm:max-w-sm sm:rounded-3xl"
    >
      {ask && (
        <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-6">
          <h2 id="confirm-title" className="break-words font-display text-xl font-semibold">
            {ask.title}
          </h2>
          {ask.kind === "confirm" ? (
            <>
              {ask.body && (
                <p id="confirm-body" className="mt-2 break-words text-sm text-muted-foreground">
                  {ask.body}
                </p>
              )}
              <div className="mt-5 flex flex-col gap-2.5">
                <Button
                  type="button"
                  size="lg"
                  className={ask.danger ? "!bg-destructive !shadow-none hover:!bg-red-700" : ""}
                  onClick={() => answer(true)}
                >
                  {ask.action}
                </Button>
                <button
                  ref={cancel}
                  type="button"
                  onClick={() => answer(false)}
                  className="h-12 rounded-full border border-border bg-sand text-base hover:bg-gold-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted-foreground">Your browser didn't let TripTab copy it, so copy it from here.</p>
              {/* ph-no-capture: a link's token or a Zelle address stays out of PostHog's replays (analytics.ts). */}
              <textarea
                readOnly
                rows={3}
                aria-label="Text to copy"
                value={ask.text}
                onFocus={(e) => e.currentTarget.select()}
                className="ph-no-capture mt-3 w-full resize-none break-all rounded-xl border border-border bg-white p-3 text-base"
              />
              <Button type="button" size="lg" className="mt-4 w-full" onClick={() => answer(false)}>
                Done
              </Button>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}
