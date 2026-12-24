import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type TouchEvent } from "react";
import { X } from "lucide-react";

type Variant = "primary" | "quiet" | "glass" | "dark" | "ghost" | "light" | "danger";

const VARIANTS: Record<Variant, string> = {
  // Lagoon pill: spring's primary button (lagoon since 12/24, shadow, display-type label) in the header pills' shape.
  primary:
    "bg-primary text-primary-foreground hover:bg-gold-dark shadow-lg shadow-primary/20 font-display font-semibold",
  // On a white surface: outlined, so the one lagoon button stays the main thing to do (12/22).
  quiet: "border border-foreground/20 bg-paper font-semibold text-foreground hover:bg-foreground/5",
  glass: "glass border-white/20 text-foreground hover:bg-white/30",
  dark: "bg-foreground text-background hover:bg-foreground/80",
  ghost: "text-muted-foreground hover:text-foreground hover:bg-white/20",
  // Secondary, on the dark sign-in cards and on a sheet, where white means ink.
  light: "btn-light bg-white/10 text-white hover:bg-white/20 border border-white/15",
  danger: "text-destructive hover:bg-destructive/10",
};

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  const sizes = { sm: "h-9 px-3.5 text-sm", md: "h-11 px-5 text-sm", lg: "h-12 px-7 text-base" };
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&_svg]:size-4 [&_svg]:shrink-0 ${sizes[size]} ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

/** Full-bleed photo behind a screen, with spring's warm overlay so glass stays legible. */
export function PhotoFrame({ src, tone = "soft" }: { src: string; tone?: "soft" | "landing" }) {
  return (
    <div className="fixed inset-0 z-0 overflow-hidden" aria-hidden>
      <img
        src={src}
        alt=""
        className={`h-full w-full object-cover ${tone === "landing" ? "motion-safe:animate-kenburns" : ""}`}
      />
      {tone === "landing" ? (
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.46) 30%, rgba(0,0,0,0.46) 70%, rgba(0,0,0,0.55) 100%)",
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-background/40 via-background/45 to-background/55 backdrop-blur-sm" />
      )}
    </div>
  );
}

/**
 * The one dialog: a native <dialog>, centered on desktop and a sheet at the bottom at phone width,
 * white like the itinerary's cards since 12/22 (.sheet in index.css). On a phone it has a grabber:
 * swipe the top of it down to close, as on any iPhone sheet.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Room for a week of days side by side on desktop (Explore's day picker). */
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Swipe down on the grabber or title: the sheet follows the finger, and closes past 90 px.
  const from = useRef<number | null>(null);
  const pull = (y: number) => {
    if (ref.current) ref.current.style.transform = y > 0 ? `translateY(${y}px)` : "";
  };
  const swipe = {
    onTouchStart: (e: TouchEvent) => {
      from.current = window.matchMedia("(max-width: 639px)").matches ? e.touches[0].clientY : null;
    },
    onTouchMove: (e: TouchEvent) => {
      if (from.current != null) pull(e.touches[0].clientY - from.current);
    },
    onTouchEnd: (e: TouchEvent) => {
      const y = from.current == null ? 0 : e.changedTouches[0].clientY - from.current;
      from.current = null;
      pull(0);
      if (y > 90) onClose();
    },
    onTouchCancel: () => {
      from.current = null;
      pull(0);
    },
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      // !fixed: a modal dialog whose class sets position: relative turns it into
      // absolute, so on a phone it opened at the top of the page and scrolled you up to it (11/17).
      className={`sheet !fixed m-0 mt-auto w-full max-w-none rounded-t-3xl p-0 backdrop:bg-black/50 sm:m-auto sm:rounded-3xl ${wide ? "sm:max-w-4xl" : "sm:max-w-lg"}`}
      aria-label={title}
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col">
          <div className="shrink-0 touch-none border-b border-white/10 px-5 pb-3 pt-2 sm:pt-4" data-testid="sheet-top" {...swipe}>
            <span aria-hidden className="mx-auto mb-1.5 block h-1.5 w-10 rounded-full bg-stone sm:hidden" />
            <div className="flex items-center justify-between gap-3">
            <h2 className="min-w-0 break-words font-display text-xl font-bold text-white">{title}</h2>
            <button
              onClick={onClose}
              className="-mr-2 grid size-10 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
              aria-label="Close"
            >
              <X className="size-5" />
            </button>
            </div>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-white/10 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

/**
 * A labeled field for the dark dialog. `group` is for a row of pill choices: it uses a fieldset,
 * because a <label> around buttons ties the caption to the first button (a tap on "Kind" would
 * pick Activity).
 */
export function DarkField({
  label,
  hint,
  group = false,
  children,
}: {
  label: string;
  hint?: string;
  group?: boolean;
  children: ReactNode;
}) {
  if (group) {
    return (
      <fieldset className="mb-3 block min-w-0">
        <legend className="label-luxury mb-1.5 block text-white/80">{label}</legend>
        {children}
        {hint && <span className="mt-1 block text-xs text-white/70">{hint}</span>}
      </fieldset>
    );
  }
  return (
    <label className="mb-3 block">
      <span className="label-luxury mb-1.5 block text-white/80">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-white/70">{hint}</span>}
    </label>
  );
}

/** A labeled field on light glass. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-4 block">
      <span className="label-luxury mb-1.5 block text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex justify-center py-16" role="status" aria-label={label}>
      <div className="size-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {children}
    </p>
  );
}

/** A row of pill options (one choice), for the dark dialog or light glass. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  dark = true,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  dark?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`min-h-9 rounded-full px-3.5 text-sm transition-colors ${
              on
                ? "bg-primary font-semibold text-primary-foreground"
                : dark
                  ? "border border-white/15 bg-white/5 text-white/80 hover:bg-white/15"
                  : "border border-white/50 bg-white/30 text-foreground hover:bg-white/50"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
