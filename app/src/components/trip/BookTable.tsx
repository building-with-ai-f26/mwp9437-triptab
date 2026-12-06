import { UtensilsCrossed } from "lucide-react";
import { BOOKING_SITES, bookingLink } from "../../lib/booking";
import { track } from "../../lib/analytics";

/**
 * "Book a table: OpenTable · Resy" on a restaurant (Mike's 12/6 ask): each opens a search of that
 * site for the restaurant (src/lib/booking.ts). Shown on meals and AI restaurant ideas.
 */
export function BookTable({ name, location, near, className = "" }: { name: string; location?: string | null; near?: string | null; className?: string }) {
  if (!name.trim()) return null;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/85 ${className}`} data-testid="book-table">
      <UtensilsCrossed className="size-3.5 shrink-0" />
      <span>Book a table:</span>
      {BOOKING_SITES.map((s, i) => (
        <span key={s.site} className="inline-flex items-center gap-2">
          {i > 0 && <span aria-hidden="true">·</span>}
          <a
            href={bookingLink(s.site, name, location, near)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => track("book link opened", { site: s.site })}
            className="inline-flex min-h-8 items-center font-semibold text-white underline underline-offset-2"
            aria-label={`Find ${name} on ${s.label}`}
          >
            {s.label}
          </a>
        </span>
      ))}
    </p>
  );
}
