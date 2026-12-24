import { CloudOff } from "lucide-react";
import type { ReactNode } from "react";
import { savedWhen } from "../lib/saved";

/** Over a copy saved on this device (12/22): what it is, how old, and that it can't be changed. */
export function SavedCopyBanner({ at, children }: { at: string; children: ReactNode }) {
  return (
    <div className="mx-auto my-3 max-w-6xl px-4" role="status" data-testid="saved-copy">
      <p className="glass-card-solid flex items-start gap-3 rounded-2xl px-4 py-3 text-sm text-foreground">
        <CloudOff className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <b>No connection.</b> Saved {savedWhen(at)}. {children}
        </span>
      </p>
    </div>
  );
}
