import { Star } from "lucide-react";
import type { GooglePlace } from "../../lib/api";

/**
 * T13: Google's rating for an AI idea, "4.6 (812) on Google Maps", with Google named as the source.
 * Nothing when there's no rating; the idea stays either way.
 */
export function GoogleStars({ place }: { place?: GooglePlace | null }) {
  if (!place || place.rating == null) return null;
  const count = place.rating_count != null ? ` (${place.rating_count.toLocaleString("en-US")})` : "";
  return (
    <span className="mt-1 flex items-center gap-1 text-xs text-white/90" data-testid="google-stars">
      <Star className="size-3.5 shrink-0 fill-amber-300 text-amber-300" aria-hidden />
      <span>
        <strong className="font-semibold">{place.rating.toFixed(1)}</strong>
        {count} on Google Maps
      </span>
    </span>
  );
}
