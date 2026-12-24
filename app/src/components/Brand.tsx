import { Link } from "react-router";

/**
 * The mark (Mike's pick, 12/24): a trip ticket with a T cut through it, its stub torn off and lifted
 * in coral, on lagoon: the home screen icon at any size. The paths come from scripts/mark.cjs, which
 * draws the icon files.
 */
export function Mark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={`flex-none ${className}`} aria-hidden>
      <rect width="512" height="512" rx="124" className="fill-primary" />
      <g transform="translate(256 256) rotate(-12) scale(0.94) translate(-266 -247)">
        <path
          fill="#fff"
          fillRule="evenodd"
          d="M68 140H296a8 8 0 0 1 8 8V364a8 8 0 0 1 -8 8H68a28 28 0 0 1 -28 -28V298a42 42 0 0 0 0 -84V168a28 28 0 0 1 28 -28zM106 190h156v48h-54v90h-48v-90h-54z"
        />
        <path
          className="fill-coral"
          transform="translate(20 -18)"
          d="M312 140H444a28 28 0 0 1 28 28V214a42 42 0 0 0 0 84V344a28 28 0 0 1 -28 28H312a8 8 0 0 1 -8 -8V148a8 8 0 0 1 8 -8z"
        />
      </g>
    </svg>
  );
}

/**
 * Logo lockup: the mark, display-type name, uppercase label.
 * `home={false}`: the mark alone, not a link home (the invite, where a visitor left mid-join
 * through it in Build 4's sessions).
 */
export function Brand({ light = false, home = true }: { light?: boolean; home?: boolean }) {
  const mark = (
    <>
      <Mark className="size-9 sm:size-10" />
      <span>
        <span className={`block font-display text-lg font-bold leading-tight sm:text-xl ${light ? "text-white" : "text-foreground"}`}>
          TripTab
        </span>{" "}
        <span className={`label-luxury block leading-tight ${light ? "text-white" : "text-muted-foreground"}`}>
          Group trips, settled
        </span>
      </span>
    </>
  );
  return home ? (
    <Link to="/" className="flex items-center gap-2.5" aria-label="TripTab, group trips, settled: home">
      {mark}
    </Link>
  ) : (
    <div className="flex items-center gap-2.5">
      {mark}
    </div>
  );
}
