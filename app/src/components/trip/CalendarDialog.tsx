import { CalendarPlus, Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { calendarByShare, pickForCalendar } from "../../lib/ics";
import { longDay, STATUS_LABEL, tripDays, type Item, type ItemKind, type ItemStatus, type Trip } from "../../lib/model";
import { Button, DarkField, Dialog, ErrorNote } from "../ui";

const KINDS: [ItemKind, string][] = [
  ["flight", "Flights"],
  ["transport", "Transport"],
  ["stay", "Stays"],
  ["activity", "Activities"],
  ["meal", "Meals"],
];
const STATUSES: ItemStatus[] = ["confirmed", "planned", "suggested"];

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        on ? "border-primary bg-primary font-semibold text-primary-foreground" : "border-white/25 bg-white/5 text-white/80 hover:bg-white/15"
      }`}
    >
      {on && <Check className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

/**
 * Choose what goes in your calendar (Mike's ask, 12/23): by type, by status and by days. Everything
 * is on to start, so adding it all is still one more tap. What you turned off stays off while the
 * trip is open. `items` are the plans you're in on, with your own status on them.
 */
export function CalendarDialog({
  open,
  trip,
  items,
  onClose,
  onDownload,
}: {
  open: boolean;
  trip: Trip;
  items: Item[];
  onClose: () => void;
  /** Hands the file over, and closes the dialog unless they backed out. Throws with what to tell them. */
  onDownload: (picked: Item[]) => Promise<void>;
}) {
  const [offKinds, setOffKinds] = useState<ItemKind[]>([]);
  const [offStatuses, setOffStatuses] = useState<ItemStatus[]>([]);
  // Null is the trip's own first or last day, so a change of the trip's dates carries over.
  const [pickedFrom, setFrom] = useState<string | null>(null);
  const [pickedTo, setTo] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const days = tripDays(trip.start_date, trip.end_date);
  const from = pickedFrom && days.includes(pickedFrom) ? pickedFrom : trip.start_date;
  const lastDays = days.filter((d) => d >= from);
  const to = pickedTo && lastDays.includes(pickedTo) ? pickedTo : trip.end_date;

  // Only the types and statuses this trip has, so no button does nothing.
  const kinds = KINDS.filter(([k]) => items.some((i) => i.kind === k));
  const statuses = STATUSES.filter((s) => items.some((i) => i.status === s));
  const picked = pickForCalendar(items, { offKinds, offStatuses, from, to });

  const add = async () => {
    setError(null);
    try {
      await onDownload(picked);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add to your calendar"
      footer={
        <Button type="button" size="lg" className="w-full" disabled={picked.length === 0} onClick={add}>
          <CalendarPlus /> {picked.length === 0 ? "No plans to add" : `Add ${picked.length} ${picked.length === 1 ? "plan" : "plans"}`}
        </Button>
      }
    >
      {items.length === 0 ? (
        <p className="text-sm text-white/80">You're not in on any plans yet. Once you are, you can add them to your calendar here.</p>
      ) : (
        <>
          {kinds.length > 1 && (
            <DarkField label="Types" group>
              <div className="flex flex-wrap gap-2">
                {kinds.map(([k, label]) => (
                  <Chip key={k} on={!offKinds.includes(k)} onClick={() => setOffKinds(toggle(offKinds, k))}>
                    {label}
                  </Chip>
                ))}
              </div>
            </DarkField>
          )}
          {statuses.length > 1 && (
            <DarkField label="Status" group>
              <div className="flex flex-wrap gap-2">
                {statuses.map((s) => (
                  <Chip key={s} on={!offStatuses.includes(s)} onClick={() => setOffStatuses(toggle(offStatuses, s))}>
                    {STATUS_LABEL[s]}
                  </Chip>
                ))}
              </div>
            </DarkField>
          )}
          <div className="grid grid-cols-2 gap-2">
            <DarkField label="From">
              <select className="field-dark" value={from} onChange={(e) => setFrom(e.target.value)}>
                {days.map((d) => (
                  <option key={d} value={d}>
                    {longDay(d)}
                  </option>
                ))}
              </select>
            </DarkField>
            <DarkField label="To">
              <select className="field-dark" value={to} onChange={(e) => setTo(e.target.value)}>
                {lastDays.map((d) => (
                  <option key={d} value={d}>
                    {longDay(d)}
                  </option>
                ))}
              </select>
            </DarkField>
          </div>
          <p className="text-xs text-white/70">
            A plan that runs past these days is added whole, and plans you're not in on are left out.{" "}
            {calendarByShare()
              ? "Your phone asks where to send the calendar file. If Calendar isn't listed, email it to yourself and open it from there."
              : "You'll get a calendar file to open."}
          </p>
          {error && <ErrorNote>{error}</ErrorNote>}
        </>
      )}
    </Dialog>
  );
}
