import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { CalendarDays, ChevronRight, LogOut, MapPin, Plus, UserRound, Users } from "lucide-react";
import type { ReactNode } from "react";
import { TopBar } from "../components/TopBar";
import { ConfirmBanner } from "../components/ConfirmBanner";
import { HelpButton, HelpFooter, useHelp } from "../components/Help";
import { AccountCard } from "../components/AccountCard";
import { LinkGoogle } from "../components/LinkGoogle";
import { HomeScreenPrompt } from "../components/HomeScreen";
import { SavedCopyBanner } from "../components/SavedCopy";
import { RETRY_MS, SAVED_AFTER_MS, savedList, savedTrip, saveList } from "../lib/saved";
import { hasLiveSession } from "../lib/supabase";
import { Button, ErrorNote, PhotoFrame, Spinner } from "../components/ui";
import { listMyTrips, listTrash, purgeTrash, restoreTrash, UNREACHABLE, type TrashEntry, type TripSummary } from "../lib/api";
import { TrashRow } from "../components/trip/Trash";
import { track } from "../lib/analytics";
import { useAuth } from "../lib/auth";
import { dateRange, ROLE_LABEL, todayIso } from "../lib/model";
import { groupTrips, startsIn, tripDayLabel } from "../lib/tripGroups";
import { openOnTrip } from "../lib/today";
import { photoFor } from "../lib/photos";

const RESORT = photoFor("resort lisbon");

export default function Trips() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const help = useHelp();
  const location = useLocation();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Trips deleted in the last 30 days (Mike's 12/11 ask: a trash bin), and the note with Undo
  // right after deleting one.
  const [trash, setTrash] = useState<TrashEntry[]>([]);
  const [note, setNote] = useState<{ text: string; undo?: () => void } | null>(null);

  const today = todayIso();
  const groups = trips && trips.length > 0 ? groupTrips(trips, today) : null;

  // The list saved on this device (12/22), shown when TripTab can't be reached: when it was saved.
  const [saved, setSaved] = useState<string | null>(null);
  const userId = user?.id;
  const live = useRef(false);
  const showSaved = useCallback(() => {
    const copy = live.current ? null : savedList(userId);
    if (!copy) return false;
    setTrips(copy.trips);
    setSaved(copy.at);
    setError(null);
    return true;
  }, [userId]);

  const load = useCallback(
    () =>
      Promise.all([listMyTrips(), listTrash().catch(() => [] as TrashEntry[])])
        .then(async ([t, bin]) => {
          // Asked as nobody, the list is empty: that's the connection, not your trips.
          if (t.length === 0 && !(await hasLiveSession())) throw new Error(UNREACHABLE);
          if (userId) saveList(userId, t);
          live.current = true;
          setSaved(null);
          setError(null);
          setTrips(t);
          setTrash(bin);
        })
        .catch((e: Error) => {
          if (e.message === UNREACHABLE && showSaved()) return;
          setError(e.message);
        }),
    [userId, showSaved],
  );

  useEffect(() => {
    load();
    // With no connection, the saved list shows at once; on a slow one, after a few seconds.
    if (!navigator.onLine) return void showSaved();
    const timer = window.setTimeout(showSaved, SAVED_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [load, showSaved]);
  // Back online: the live list takes over.
  useEffect(() => {
    window.addEventListener("online", load);
    const timer = saved || error ? window.setInterval(load, RETRY_MS) : undefined;
    return () => {
      window.removeEventListener("online", load);
      window.clearInterval(timer);
    };
  }, [load, saved, error]);
  const kept = saved ? savedTrip(userId)?.bundle.trip.name : undefined;

  // During a trip, opening TripTab at its front door goes straight to that trip (12/24), once a visit:
  // Back, or My trips on the trip's page, shows this list. A saved list opens only the trip kept with it.
  useEffect(() => {
    if (!trips || location.pathname !== "/") return;
    const trip = openOnTrip(groupTrips(trips).now);
    if (!trip || (saved && savedTrip(userId)?.id !== trip.id)) return;
    track("trip opened on today", { saved: Boolean(saved) });
    navigate(`/trips/${trip.id}`);
  }, [trips, saved, userId, location.pathname, navigate]);

  const restore = async (trashId: string) => {
    const back = await restoreTrash(trashId);
    await load();
    return back.trip_id;
  };

  // Just deleted a trip on its page: say so here, with Undo.
  useEffect(() => {
    const deleted = (location.state as { deletedTrip?: { trashId: string; name: string } } | null)?.deletedTrip;
    if (!deleted) return;
    navigate(".", { replace: true, state: null });
    setNote({
      text: `Deleted ${deleted.name}. It's in Recently deleted for 30 days.`,
      undo: async () => {
        setNote({ text: `Putting ${deleted.name} back...` });
        try {
          await restore(deleted.trashId);
          track("trash restored", { from: "undo", kind: "trip" });
          setNote({ text: `Put ${deleted.name} back.` });
        } catch (e) {
          setNote({ text: `Couldn't put it back: ${(e as Error).message}` });
        }
      },
    });
    // Runs once per hand-off from a trip page; load and navigate are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(null), 10_000);
    return () => window.clearTimeout(t);
  }, [note]);

  return (
    <div className="relative min-h-dvh">
      <PhotoFrame src={RESORT} />
      <div className="relative z-10">
        <TopBar title={<span className="italic">My trips</span>}>
          <Button variant="glass" size="sm" onClick={() => navigate("/trips/new")}>
            <Plus /> <span className="hidden sm:inline">New trip</span>
          </Button>
          <Button variant="glass" size="sm" onClick={() => navigate("/you")} aria-label="You: your profile">
            <UserRound /> You
          </Button>
          <HelpButton help={help} />
          {/* On a phone this was a bare icon nobody could place (Mike, 12/23): there it's in Your account, below. */}
          <span className="hidden sm:contents">
            <Button variant="ghost" size="sm" onClick={signOut}>
              <LogOut /> Sign out
            </Button>
          </span>
        </TopBar>
        {saved ? (
          <SavedCopyBanner at={saved}>{kept ? <>{kept} opens, to read. The others open once you're back online.</> : "Your trips open once you're back online."}</SavedCopyBanner>
        ) : (
          <ConfirmBanner />
        )}

        <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          {error && <ErrorNote>{error}</ErrorNote>}
          {!trips && !error && <Spinner label="Loading trips" />}
          {trips && trips.length === 0 && (
            <div className="glass-card-solid mx-auto max-w-md rounded-3xl p-8 text-center">
              <h2 className="mb-2 font-display text-2xl font-bold italic">No trips yet</h2>
              <p className="mb-6 text-sm text-muted-foreground">
                Start one with its dates and stops, then pull the group in with one link.
              </p>
              <Button onClick={() => navigate("/trips/new")}>
                <Plus /> Start a trip
              </Button>
              <p className="mt-4 text-sm">
                <Link to="/sample" className="font-medium underline underline-offset-4">
                  See a sample trip
                </Link>
              </p>
            </div>
          )}
          {groups && (
            <div className="space-y-10">
              {groups.now.length > 0 && (
                <TripSection id="now" title="Happening now" count={groups.now.length}>
                  <ul className="grid gap-4">
                    {groups.now.map((t) => (
                      <li key={t.id}>
                        <TripCard trip={t} userId={user?.id} big when={tripDayLabel(t, today)} />
                      </li>
                    ))}
                  </ul>
                </TripSection>
              )}
              {groups.upcoming.length > 0 && (
                <TripSection id="upcoming" title="Coming up" count={groups.upcoming.length}>
                  <ul className="grid gap-4 sm:grid-cols-2">
                    {groups.upcoming.map((t, i) => (
                      <li key={t.id} className={i === 0 && groups.now.length === 0 ? "sm:col-span-2" : ""}>
                        <TripCard
                          trip={t}
                          userId={user?.id}
                          big={i === 0 && groups.now.length === 0}
                          when={startsIn(t, today)}
                        />
                      </li>
                    ))}
                  </ul>
                </TripSection>
              )}
              {groups.past.length > 0 && (
                <TripSection id="past" title="Past trips" count={groups.past.length}>
                  <ul className="glass-card-solid divide-y divide-foreground/10 overflow-hidden rounded-2xl">
                    {groups.past.map((t) => (
                      <li key={t.id}>
                        <PastRow trip={t} />
                      </li>
                    ))}
                  </ul>
                </TripSection>
              )}
            </div>
          )}
          {trash.length > 0 && (
            <section aria-labelledby="trips-trash" data-testid="trips-trash" className="mt-10">
              <h2 id="trips-trash" className="mb-1 flex items-baseline gap-2 font-display text-xl font-bold text-foreground sm:text-2xl">
                Recently deleted
                <span className="font-sans text-sm font-medium text-foreground/70">{trash.length}</span>
              </h2>
              <p className="mb-3 text-sm text-foreground/80">Deleted trips wait here for 30 days. Restore brings one back for everyone on it, with all its plans, people and money.</p>
              <ul className="glass-card-solid divide-y divide-foreground/10 rounded-2xl px-4">
                {trash.map((e) => (
                  <TrashRow
                    key={e.id}
                    entry={e}
                    light
                    onRestore={async (x) => {
                      const tripId = await restore(x.id);
                      track("trash restored", { from: "list", kind: "trip" });
                      navigate(`/trips/${tripId}`);
                    }}
                    onPurge={async (x) => {
                      await purgeTrash(x.id);
                      track("trash purged", { kind: "trip" });
                      setTrash((t) => t.filter((y) => y.id !== x.id));
                    }}
                  />
                ))}
              </ul>
            </section>
          )}
          <LinkGoogle />
          <AccountCard noTrips={trips?.length === 0} />
        </main>
        <HelpFooter help={help} />
      </div>
      <HomeScreenPrompt busy={Boolean(saved || note) || !trips?.length} />
      {note && (
        <div
          role="status"
          data-testid="trips-note"
          className="glass-card-solid fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-sm shadow-xl"
        >
          <p className="min-w-0 flex-1 text-foreground">{note.text}</p>
          {note.undo && (
            <button type="button" onClick={note.undo} className="shrink-0 font-semibold text-foreground underline underline-offset-4">
              Undo
            </button>
          )}
          <button type="button" onClick={() => setNote(null)} className="shrink-0 text-xs text-muted-foreground" aria-label="Close">
            Close
          </button>
        </div>
      )}
    </div>
  );
}

function TripSection({ id, title, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  return (
    <section aria-labelledby={`trips-${id}`} data-testid={`trips-${id}`}>
      <h2 id={`trips-${id}`} className="mb-3 flex items-baseline gap-2 font-display text-xl font-bold text-foreground sm:text-2xl">
        {title}
        <span className="font-sans text-sm font-medium text-foreground/70">{count}</span>
      </h2>
      {children}
    </section>
  );
}

const stopNames = (t: TripSummary) => [...t.stops].sort((a, b) => a.position - b.position).map((s) => s.name);

/** A trip still to come or under way: its photo, name, when, and who's on it. */
function TripCard({ trip: t, userId, big = false, when }: { trip: TripSummary; userId?: string; big?: boolean; when: string }) {
  const stops = stopNames(t);
  const me = t.travelers.find((p) => p.user_id === userId);
  return (
    <Link
      to={`/trips/${t.id}`}
      className="glass-card-solid group block overflow-hidden rounded-2xl transition-shadow hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <div className="relative">
        <img
          src={photoFor(`${stops.join(" ")} ${t.name}`, big ? 1200 : 800)}
          alt=""
          className={`w-full object-cover ${big ? "h-40 sm:h-56" : "h-28"}`}
        />
        <span className="absolute top-3 left-3 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-foreground shadow-sm">
          {when}
        </span>
      </div>
      <div className={big ? "p-5 sm:p-6" : "p-5"}>
        <div className="flex items-start justify-between gap-3">
          <h3 className={`font-display font-bold ${big ? "text-xl sm:text-2xl" : "text-lg"}`}>{t.name}</h3>
          {me && (
            <span className="shrink-0 rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-semibold text-gold-dark">
              {ROLE_LABEL[me.role]}
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <CalendarDays className="size-3.5" /> {dateRange(t.start_date, t.end_date)}
          </span>
          <span className="flex items-center gap-1">
            <Users className="size-3.5" /> {t.travelers.length} {t.travelers.length === 1 ? "person" : "people"}
          </span>
        </div>
        {stops.length > 0 && (
          <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" /> <span className="truncate">{stops.join(", ")}</span>
          </p>
        )}
      </div>
    </Link>
  );
}

/** A finished trip: one quiet row, since you mostly come back to settle up or look something up. */
function PastRow({ trip: t }: { trip: TripSummary }) {
  const stops = stopNames(t);
  return (
    <Link
      to={`/trips/${t.id}`}
      className="flex min-h-16 items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-4"
    >
      <img src={photoFor(`${stops.join(" ")} ${t.name}`, 160)} alt="" className="size-12 shrink-0 rounded-xl object-cover" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-base font-bold text-foreground">{t.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {dateRange(t.start_date, t.end_date)}
          {stops.length > 0 && ` · ${stops.join(", ")}`}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-foreground/60" />
    </Link>
  );
}
