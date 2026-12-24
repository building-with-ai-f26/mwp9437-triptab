import { useState } from "react";
import { LogOut, RefreshCw, Smartphone } from "lucide-react";
import { Button } from "./ui";
import { useAddToHomeScreen } from "./HomeScreen";
import { useAuth } from "../lib/auth";

/**
 * Which account this is, and the way out of it (Mike's 12/23 ask: signed in with the wrong Google
 * account and couldn't undo it). Under My trips and on You. Someone who signed in with Google can go
 * straight to Google's list of accounts; everyone can sign out.
 */
export function AccountCard({ noTrips = false, className = "mt-6" }: { noTrips?: boolean; className?: string }) {
  const { user, hasGoogle, googleEnabled, signOut, switchGoogle } = useAuth();
  const home = useAddToHomeScreen("account");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;
  return (
    <section data-testid="account-card" aria-labelledby="account-title" className={`glass-card-solid rounded-2xl p-5 ${className}`}>
      <h2 id="account-title" className="font-display text-lg font-bold text-foreground">
        Your account
      </h2>
      <p className="mt-1 text-sm text-foreground/85">
        Signed in as <span className="break-all font-semibold text-foreground">{user.email}</span>.
        {noTrips && " Expecting a trip here? It may be on another account."}
      </p>
      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {hasGoogle && googleEnabled && (
          <Button
            variant="glass"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              const err = await switchGoogle();
              if (err) {
                setError(err);
                setBusy(false);
              }
            }}
          >
            <RefreshCw /> {busy ? "Opening Google..." : "Use another Google account"}
          </Button>
        )}
        <Button variant="glass" disabled={busy} onClick={signOut}>
          <LogOut /> Sign out
        </Button>
        {home.can && (
          <Button variant="glass" onClick={home.start}>
            <Smartphone /> Add to home screen
          </Button>
        )}
      </div>
      {home.sheet}
    </section>
  );
}
