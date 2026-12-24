import { useState } from "react";
import { BedDouble, ChevronDown, ChevronRight, CloudRain, Snowflake, Sparkles, ThumbsUp, Wallet, type LucideIcon } from "lucide-react";
import { dayChip, dollars, PART_LABEL, PARTS, type DayPart, type Item } from "../../lib/model";
import type { TimelineDay } from "../../lib/timeline";
import type { Traveler, Transfer } from "../../types";
import { nowSlot } from "../../lib/nowSlot";
import { bigWeather, type TripDayWeather } from "../../lib/weather";
import { filledParts } from "./Timeline";

interface Line {
  key: string;
  icon: LucideIcon;
  text: string;
  onClick: () => void;
}

const dayName = (date: string) => {
  const c = dayChip(date);
  return `${c.weekday} ${c.date}`;
};

/**
 * What's next (12/7), at the top of the Overview: the one to three things worth doing now, so a
 * new person always has a next step: anything you owe, a snow or rain day coming, the votes, the
 * nights with no stay and the open parts of the days. What's on now is the Today card's (12/24).
 */
export function WhatsNext({
  days,
  items,
  travelers,
  meId,
  votedByMe,
  transfers,
  weather,
  onJump,
  onSettle,
  compact = false,
}: {
  days: TimelineDay[];
  items: Item[];
  travelers: Traveler[];
  meId: string | null;
  votedByMe: (item: Item) => boolean;
  transfers: Transfer[];
  weather: Record<string, TripDayWeather>;
  onJump: (day: string) => void;
  /** "You owe Jordan $40": straight to Settle up, where paying is. */
  onSettle: () => void;
  /** A phone, atop the Itinerary tab (Mike's call 12/7: no Overview tab on phones): the first line, the rest a tap away. */
  compact?: boolean;
}) {
  const [more, setMore] = useState(false);
  const lines: Line[] = [];
  const now = nowSlot();

  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? "someone";
  for (const t of transfers.filter((t) => meId && t.from === meId).slice(0, 1))
    lines.push({ key: `owe-${t.to}`, icon: Wallet, text: `You owe ${name(t.to)} ${dollars(t.amountCents)}`, onClick: onSettle });

  const upcoming = days.filter((d) => d.date >= now.day);
  // The first day the weather changes: a powder day to plan around, or likely rain.
  const big = upcoming.find((d) => d.date > now.day && weather[d.date] && bigWeather(weather[d.date]));
  if (big) {
    const w = weather[big.date];
    const snow = bigWeather(w) === "snow";
    lines.push({
      key: "weather",
      icon: snow ? Snowflake : CloudRain,
      text: snow ? `Snow day ${dayName(big.date)}: ${Math.round(w.snow)} in expected in ${w.stop}` : `Rain likely ${dayName(big.date)} in ${w.stop}`,
      onClick: () => onJump(big.date),
    });
  }

  const noStay = upcoming.filter((d, i) => i < upcoming.length - 1 && d.stays.every((s) => s.checkout) && d.overnight.length === 0);
  if (noStay.length && days.length > 1)
    lines.push({
      key: "stay",
      icon: BedDouble,
      text: noStay.length === 1 ? `${dayName(noStay[0].date)} has no place to stay yet` : `${noStay.length} nights have no place to stay yet`,
      onClick: () => onJump(noStay[0].date),
    });

  const waiting = items.filter((i) => i.status === "suggested" && (!meId || !votedByMe(i)));
  if (waiting.length)
    lines.push({
      key: "votes",
      icon: ThumbsUp,
      text: meId
        ? `${waiting.length} suggested ${waiting.length === 1 ? "plan wants" : "plans want"} your vote`
        : `${waiting.length} suggested ${waiting.length === 1 ? "plan is" : "plans are"} waiting on votes`,
      onClick: () => onJump(waiting[0].day),
    });

  const open: { day: string; part: DayPart }[] = upcoming.flatMap((d) => {
    const f = filledParts(d);
    return PARTS.filter((p) => !f[p]).map((part) => ({ day: d.date, part }));
  });
  if (open.length)
    lines.push({
      key: "open",
      icon: Sparkles,
      text: `${open.length} open ${open.length === 1 ? "part" : "parts"} of the trip to fill. First: ${dayName(open[0].day)}, ${PART_LABEL[open[0].part]}`,
      onClick: () => onJump(open[0].day),
    });

  if (lines.length === 0) return null;
  const shown = lines.slice(0, compact && !more ? 1 : 3);
  const hidden = Math.min(lines.length, 3) - shown.length;
  return (
    <section aria-labelledby="whats-next-title" className={`surface mt-4 rounded-2xl sm:mt-6 ${compact ? "px-4 py-2" : "p-4"}`} data-testid="whats-next">
      <div className="flex items-center justify-between gap-2">
        <h2 id="whats-next-title" className="font-display text-lg font-semibold">
          What's next
        </h2>
        {compact && (hidden > 0 || more) && (
          <button
            type="button"
            onClick={() => setMore(!more)}
            aria-expanded={more}
            className="-mr-1 inline-flex min-h-11 items-center gap-1 px-1 text-xs font-semibold text-gold-dark"
          >
            {more ? "Less" : `${hidden} more`}
            <ChevronDown className={`size-3.5 transition-transform ${more ? "rotate-180" : ""}`} aria-hidden />
          </button>
        )}
      </div>
      <ul className="mt-1 divide-y divide-foreground/10">
        {shown.map((l) => (
          <li key={l.key}>
            <button
              type="button"
              onClick={l.onClick}
              className="flex min-h-11 w-full items-center gap-3 py-2 text-left text-sm text-foreground transition-colors hover:text-primary"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10">
                <l.icon className="size-4 text-gold-dark" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">{l.text}</span>
              <ChevronRight className="size-4 shrink-0 text-foreground/50" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
