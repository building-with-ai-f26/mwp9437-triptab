import type { ReactNode } from "react";
import { longDay, PART_LABEL, PARTS, type DayPart } from "../../lib/model";
import { arriveDay, type TravelWhenValue } from "../../lib/travelTimes";

/**
 * T14: when a flight or other travel departs and lands, as a date and a time each. One form, used
 * by Add and Edit plan and by the import review card, so a plan looks the same before and after
 * it's saved. A time left blank shows the part-of-day choice for that end instead.
 */
export function TravelWhen({
  flight,
  value,
  onChange,
  days,
  dayLabel = longDay,
  lastAllowed,
  pickDay,
  flag,
}: {
  flight: boolean;
  value: TravelWhenValue;
  onChange: (v: TravelWhenValue) => void;
  /** The departure dates to pick from. */
  days: string[];
  dayLabel?: (d: string) => string;
  /** The latest landing date offered (the day after the trip). */
  lastAllowed: string;
  /** Offer "Pick a day" when there's no departure date yet (the import review). */
  pickDay?: boolean;
  /** The review card's "check this" marks. */
  flag?: (field: string) => ReactNode;
}) {
  const v = value;
  const set = (patch: Partial<TravelWhenValue>) => onChange({ ...v, ...patch });
  const leave = flight ? "Departs" : "Leaves";
  const land = flight ? "Lands" : "Arrives";
  // Landing the same day or up to two days later, never past the day after the trip.
  const landDays = v.day ? [0, 1, 2].map((n) => arriveDay(v.day, n)).filter((d) => d <= lastAllowed) : [];
  const label = "label-luxury mb-1 block text-white/80";
  return (
    <div className="mb-3" data-testid="travel-when">
      <fieldset className="mb-2">
        <legend className={label}>
          {leave}
          {flag?.("day")}
        </legend>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <select className="field-dark" value={v.day} onChange={(e) => set({ day: e.target.value })} aria-label={`${leave} on`}>
            {pickDay && <option value="">Pick a day</option>}
            {days.map((d) => (
              <option key={d} value={d}>
                {dayLabel(d)}
              </option>
            ))}
          </select>
          <input
            type="time"
            step={60}
            className="field-dark w-36"
            value={v.startTime}
            onChange={(e) => set({ startTime: e.target.value })}
            aria-label={`${leave} at`}
          />
        </div>
        {!v.startTime && <PartPick label={`${leave} in the`} value={v.part} onChange={(p) => p && set({ part: p })} />}
      </fieldset>
      <fieldset className="mb-1">
        <legend className={label}>{land}</legend>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <select
            className="field-dark"
            value={landDays[v.arriveAfter] ?? ""}
            onChange={(e) => set({ arriveAfter: Math.max(0, landDays.indexOf(e.target.value)) })}
            aria-label={`${land} on`}
            disabled={!v.day}
          >
            {(landDays.length ? landDays : [""]).map((d) => (
              <option key={d} value={d}>
                {d ? longDay(d) : "Pick the day it leaves first"}
              </option>
            ))}
          </select>
          <input
            type="time"
            step={60}
            className="field-dark w-36"
            value={v.endTime}
            onChange={(e) => set({ endTime: e.target.value })}
            aria-label={`${land} at`}
          />
        </div>
        {!v.endTime && <PartPick label={`${land} in the`} value={v.endPart} onChange={(p) => set({ endPart: p })} unsure />}
      </fieldset>
      <p className="text-xs text-white/60">Don't know a time yet? Leave it blank and pick the part of the day.</p>
    </div>
  );
}

function PartPick({ label, value, onChange, unsure }: { label: string; value: DayPart | null; onChange: (p: DayPart | null) => void; unsure?: boolean }) {
  const options: { value: DayPart | null; text: string }[] = [...PARTS.map((p) => ({ value: p, text: PART_LABEL[p] })), ...(unsure ? [{ value: null, text: "Not sure" }] : [])];
  return (
    <div className="mt-2">
      <span className="mb-1 block text-xs text-white/70">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.text}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={`min-h-9 rounded-full px-3 text-sm transition-colors ${
                on ? "bg-primary font-semibold text-primary-foreground" : "border border-white/15 bg-white/5 text-white/80 hover:bg-white/15"
              }`}
            >
              {o.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
