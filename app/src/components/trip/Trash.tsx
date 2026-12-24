import { useState } from "react";
import { CalendarDays, Receipt, RotateCcw, Trash2, Wallet } from "lucide-react";
import { Button, Dialog } from "../ui";
import type { TrashEntry, TrashKind } from "../../lib/api";
import { longDay } from "../../lib/model";
import { deletedWhen } from "../../lib/trash";
import { confirmFirst } from "../../lib/confirm";

const ICON: Record<TrashKind, typeof CalendarDays> = { trip: CalendarDays, plan: CalendarDays, payment: Wallet, expense: Receipt };
const WHAT: Record<TrashKind, string> = { trip: "Trip", plan: "Plan", payment: "Payment", expense: "Cost" };

/**
 * One deleted thing, with Restore and Delete for good (Mike's 12/11 ask: a trash bin). Used in a
 * trip's Recently deleted and in My trips' Recently deleted trips.
 */
export function TrashRow({
  entry: e,
  onRestore,
  onPurge,
  light = false,
}: {
  entry: TrashEntry;
  onRestore: (e: TrashEntry) => Promise<void>;
  onPurge: (e: TrashEntry) => Promise<void>;
  /** On the photo (My trips), not in a dark dialog. */
  light?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = ICON[e.kind];
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const muted = light ? "text-muted-foreground" : "text-white/70";
  return (
    <li data-testid="trash-row" className="py-3">
      <div className="flex items-start gap-3">
        <Icon className={`mt-0.5 size-4 shrink-0 ${muted}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className={`truncate font-medium ${light ? "text-foreground" : "text-white"}`}>
            <span className="sr-only">{WHAT[e.kind]}: </span>
            {e.label}
            {e.detail && <span className={`font-normal ${muted}`}> · {e.detail}</span>}
          </p>
          <p className={`text-xs ${muted}`}>
            {WHAT[e.kind]} deleted {deletedWhen(e.deleted_at)}
            {e.deleted_by_name ? ` by ${e.deleted_by_name}` : ""}. Gone for good {longDay(e.purge_on)}.
          </p>
          {error && (
            <p role="alert" className={`mt-1 text-xs ${light ? "text-destructive" : "text-red-200"}`}>
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-2 pl-7">
        <Button
          type="button"
          size="sm"
          variant={light ? "ghost" : "light"}
          disabled={busy}
          className={light ? "text-destructive" : "text-red-200"}
          onClick={async () => {
            const yes = await confirmFirst({ title: `Delete ${e.label} for good?`, body: "This can't be undone.", action: "Delete for good", danger: true });
            if (yes) run(() => onPurge(e));
          }}
        >
          <Trash2 /> Delete for good
        </Button>
        <Button type="button" size="sm" variant={light ? "dark" : "primary"} disabled={busy} onClick={() => run(() => onRestore(e))}>
          <RotateCcw /> {busy ? "Restoring..." : "Restore"}
        </Button>
      </div>
    </li>
  );
}

/** A trip's Recently deleted: its deleted plans, payments and costs, for 30 days. */
export function TrashDialog({
  open,
  entries,
  onClose,
  onRestore,
  onPurge,
}: {
  open: boolean;
  entries: TrashEntry[];
  onClose: () => void;
  onRestore: (e: TrashEntry) => Promise<void>;
  onPurge: (e: TrashEntry) => Promise<void>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Recently deleted">
      <p className="text-sm text-white/80">
        Deleted plans, payments and costs wait here for 30 days. Restore puts one back as it was, with its bill, payments and who's in.
      </p>
      {entries.length === 0 ? (
        <p className="mt-4 rounded-xl bg-white/10 px-3 py-3 text-sm text-white/80" data-testid="trash-empty">
          Nothing deleted in the last 30 days.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-white/10">
          {entries.map((e) => (
            <TrashRow key={e.id} entry={e} onRestore={onRestore} onPurge={onPurge} />
          ))}
        </ul>
      )}
    </Dialog>
  );
}
