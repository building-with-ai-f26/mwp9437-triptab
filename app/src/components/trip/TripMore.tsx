import { CalendarPlus, ChevronRight, FileText, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

/** One row of the phone's Trip page: a big tap target with an icon, a label and a chevron. */
function Row({ icon, label, onClick, testId }: { icon: ReactNode; label: string; onClick: () => void; testId: string }) {
  return (
    <li>
      <button
        type="button"
        data-testid={testId}
        onClick={onClick}
        className="flex min-h-12 w-full items-center gap-3 border-b border-foreground/10 py-2 text-left text-[15px] font-medium last:border-b-0"
      >
        <span className="grid size-5 place-items-center [&_svg]:size-[18px]" aria-hidden>
          {icon}
        </span>
        <span className="flex-1">{label}</span>
        <ChevronRight className="size-4 opacity-60" aria-hidden />
      </button>
    </li>
  );
}

/**
 * The phone's Trip page (Mike's ask, 12/13): People folds in with the trip's settings, so the
 * bottom bar keeps five. What a phone's header can't fit lives here: rename, calendar, PDF, trash.
 */
export function TripMore({
  onSettings,
  onCalendar,
  onPdf,
  onTrash,
  trashCount,
}: {
  onSettings?: () => void;
  onCalendar: () => void;
  onPdf?: () => void;
  onTrash?: () => void;
  trashCount: number;
}) {
  return (
    <section data-testid="trip-more" className="glass-card-solid rounded-2xl p-4" aria-labelledby="trip-more-title">
      <h2 id="trip-more-title" className="font-display text-lg font-bold">
        Trip settings
      </h2>
      <ul className="mt-1">
        {onSettings && <Row testId="more-settings" icon={<Pencil />} label="Name, stops and dates" onClick={onSettings} />}
        <Row testId="more-calendar" icon={<CalendarPlus />} label="Add your plans to your calendar" onClick={onCalendar} />
        {onPdf && <Row testId="more-pdf" icon={<FileText />} label="PDF itinerary" onClick={onPdf} />}
        {onTrash && trashCount > 0 && (
          <Row testId="more-trash" icon={<Trash2 />} label={`Recently deleted (${trashCount})`} onClick={onTrash} />
        )}
      </ul>
    </section>
  );
}
