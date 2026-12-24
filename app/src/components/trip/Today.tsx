import { BedDouble, ChevronRight, CircleDollarSign, MapPin, Navigation, Plus } from "lucide-react";
import { Button } from "../ui";
import { directionsLink } from "../../lib/maps";
import { longDay, type DayPart, type Item } from "../../lib/model";
import type { TimelineDay } from "../../lib/timeline";
import { clockThere, confirmationCode, todayView, type TodayRow } from "../../lib/today";
import { useNow } from "../../lib/useNow";
import type { TripDayWeather } from "../../lib/weather";
import { KIND_ICON } from "./Timeline";
import { WeatherChip } from "./Weather";

/**
 * Today (12/24): while the trip is on, it opens on what's happening now and next, with directions,
 * the confirmation code and the cost form a tap away. It replaces nothing: the whole itinerary is
 * still under it. No amounts here (Mike's 12/7 call: no money against a day).
 */
export function TodayCard({
  days,
  items,
  weather,
  isMine,
  who,
  logCost,
  onOpen,
  onLogOther,
  onAdd,
  onSeeDay,
}: {
  days: TimelineDay[];
  items: Item[];
  weather: Record<string, TripDayWeather>;
  isMine: (item: Item) => boolean;
  /** "Everyone", or "3 of 8 in"; null on a trip of one. */
  who: (item: Item) => string | null;
  /** Opens this plan's own cost form; null when its cost is in, or isn't yours to log. */
  logCost: (item: Item) => (() => void) | null;
  onOpen: (item: Item) => void;
  /** A cost that isn't a plan, like groceries. Owners only. */
  onLogOther?: () => void;
  onAdd?: (day: string, part: DayPart) => void;
  onSeeDay: (day: string) => void;
}) {
  const now = useNow();
  const view = todayView(days, items, isMine, now);
  if (!view) return null;
  // What's on leads the card; between plans, the next one does.
  const [lead, ...rest] = view.now.length ? [...view.now, ...view.next] : view.next;
  const w = weather[view.day];
  const there = w && clockThere(w.timeZone, now);
  return (
    <section aria-labelledby="today-title" className="surface mt-4 rounded-2xl p-4 sm:mt-6" data-testid="today">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <h2 id="today-title" className="font-display text-lg font-semibold">
          Today <span className="text-sm font-medium text-foreground/80">{longDay(view.day)}</span>
        </h2>
        {w && <WeatherChip w={w} />}
      </div>
      {there && (
        <p className="mt-0.5 text-xs text-foreground/80" data-testid="clock-there">
          It's {there} in {w.stop}.
        </p>
      )}

      {view.now.length === 0 && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-sm text-foreground">{view.next.some((r) => r.kicker === "Next") ? "Nothing on right now." : "Nothing else set for today."}</p>
          {onAdd && (
            <Button size="sm" variant="quiet" onClick={() => onAdd(view.day, view.part)}>
              <Plus /> Add a plan
            </Button>
          )}
        </div>
      )}
      {lead && <Lead row={lead} who={who(lead.item)} logCost={logCost(lead.item)} onOpen={onOpen} />}

      {(rest.length > 0 || view.stays.length > 0) && (
        <ul className="mt-3 divide-y divide-foreground/10 border-t border-foreground/10">
          {rest.map((r) => (
            <Line key={`${r.kicker}-${r.item.id}`} kicker={r.kicker} item={r.item} detail={[r.when, who(r.item)].filter(Boolean).join(" · ")} onOpen={onOpen} />
          ))}
          {view.stays.map((s) => (
            <Line key={`stay-${s.item.id}`} kicker={s.checkout ? "Check out" : "Tonight"} item={s.item} detail={s.item.location ?? ""} onOpen={onOpen} />
          ))}
        </ul>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-x-5 border-t border-foreground/10 pt-1">
        <button type="button" onClick={() => onSeeDay(view.day)} className="min-h-11 text-sm font-semibold text-gold-dark underline-offset-4 hover:underline">
          See the whole day
        </button>
        {onLogOther && (
          <button type="button" onClick={onLogOther} className="min-h-11 text-sm font-semibold text-gold-dark underline-offset-4 hover:underline">
            Log another cost
          </button>
        )}
      </div>
    </section>
  );
}

function Lead({ row, who, logCost, onOpen }: { row: TodayRow; who: string | null; logCost: (() => void) | null; onOpen: (item: Item) => void }) {
  const { item } = row;
  const Icon = KIND_ICON[item.kind];
  const code = confirmationCode(item.notes);
  const directions = directionsLink(item);
  return (
    <div className="mt-2" data-testid="today-lead">
      <button type="button" onClick={() => onOpen(item)} className="flex w-full items-start gap-3 text-left transition-colors hover:text-primary">
        <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10">
          <Icon className="size-5 text-gold-dark" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-foreground/80">{[row.kicker, row.when].filter(Boolean).join(" · ")}</span>{" "}
          <span className="line-clamp-2 break-words font-display text-xl font-bold leading-tight">{item.title}</span>{" "}
          {item.location && (
            <span className="mt-1 flex items-start gap-1 text-sm text-foreground/80">
              <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden /> <span className="min-w-0 break-words">{item.location}</span>
            </span>
          )}{" "}
          {who && <span className="mt-0.5 block text-sm text-foreground/80">{who}</span>}
        </span>
        <ChevronRight className="mt-3 size-4 shrink-0 text-foreground/50" aria-hidden />
      </button>
      {code && (
        <p className="mt-2 text-sm text-foreground sm:pl-13">
          Confirmation <span className="select-all font-semibold">{code}</span>
        </p>
      )}
      {(directions || logCost) && (
        <div className="mt-3 flex flex-wrap gap-2 sm:pl-13">
          {directions && (
            <a
              href={directions}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground sm:flex-none"
            >
              <Navigation className="size-4" aria-hidden /> Directions
              <span className="sr-only"> (opens Google Maps)</span>
            </a>
          )}
          {logCost && (
            <Button variant="quiet" className="min-h-11 flex-1 sm:flex-none" onClick={logCost}>
              <CircleDollarSign /> Log the cost
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Line({ kicker, item, detail, onOpen }: { kicker: string; item: Item; detail: string; onOpen: (item: Item) => void }) {
  const Icon = item.kind === "stay" ? BedDouble : KIND_ICON[item.kind];
  const directions = directionsLink(item);
  return (
    <li className="flex items-center gap-1">
      <button type="button" onClick={() => onOpen(item)} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 text-left transition-colors hover:text-primary">
        <Icon className="size-4 shrink-0 text-gold-dark" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {kicker}: {item.title}
          </span>{" "}
          {detail && <span className="block truncate text-xs text-foreground/80">{detail}</span>}
        </span>
      </button>
      {directions && (
        <a
          href={directions}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Directions to ${item.title}`}
          className="grid size-11 shrink-0 place-items-center rounded-full text-gold-dark hover:bg-primary/10"
        >
          <Navigation className="size-4" aria-hidden />
        </a>
      )}
    </li>
  );
}
