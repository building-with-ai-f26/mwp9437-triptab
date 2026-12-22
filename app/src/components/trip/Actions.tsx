import { useState, type FormEvent } from "react";
import { CalendarDays, ListChecks, Plus, Trash2 } from "lucide-react";
import { Button } from "../ui";
import type { ActionItem } from "../../lib/api";
import { dueDayOk, dueWindow, longDay, type Traveler, type Trip } from "../../lib/model";
import { initials, personTone } from "../../lib/initials";
import { filterTodos, loadView, saveView, sortTodos, type TodoFilter, type TodoSort, type TodoView } from "../../lib/todos";

/**
 * Action items (vision, "Help along the way"): what still needs booking or deciding and who's on
 * it. Owners add and hand them out; whoever has one can tick it off. Filter by who has it and sort
 * by due date (the default), owner or newest (T4, 11/24); the choice is remembered on the device.
 */
export function ActionsCard({
  trip,
  actions,
  travelers,
  meId,
  canEdit,
  onAdd,
  onDone,
  onAssign,
  onDelete,
}: {
  trip: Trip;
  actions: ActionItem[];
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onAdd: (title: string, assignee: string | null, dueDay: string | null) => Promise<void>;
  onDone: (a: ActionItem, done: boolean) => Promise<void>;
  onAssign: (a: ActionItem, assignee: string | null) => Promise<void>;
  onDelete: (a: ActionItem) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState<string>("");
  const [due, setDue] = useState("");
  // Who and when wait until you start typing, so the card opens on the list, not on a form (12/22).
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dueRange = dueWindow(trip.end_date);
  const name = (id: string | null) => (id ? (travelers.find((t) => t.id === id)?.name ?? "?") : null);
  const open = actions.filter((a) => !a.done);
  const [view, setView] = useState<TodoView>(loadView);
  // A person filter from another trip, or someone no longer on this one, shows everyone.
  // Signed out, "Mine" means nobody; with one to-do or none there are no controls, so nothing is hidden.
  const filter: TodoFilter =
    actions.length <= 1 ||
    (view.filter === "mine" && !meId) ||
    (view.filter.startsWith("person:") && !travelers.some((t) => `person:${t.id}` === view.filter))
      ? "everyone"
      : view.filter;
  const pick = (next: Partial<TodoView>) => {
    const v = { ...view, ...next };
    setView(v);
    saveView(v);
  };
  const shown = (list: ActionItem[]) => sortTodos(filterTodos(list, filter, meId), view.sort, name);
  const sorted = shown(open);
  // Done items follow the same filter and sort.
  const done = shown(actions.filter((a) => a.done));

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (due && !dueDayOk(due, trip.end_date)) {
      setError(`Pick a due date from today through ${longDay(trip.end_date)}, the trip's last day.`);
      return;
    }
    setBusy(true);
    await run(async () => {
      await onAdd(title, assignee || null, due || null);
      setTitle("");
      setDue("");
    });
    setBusy(false);
  };

  const today = new Date().toLocaleDateString("en-CA");

  const row = (a: ActionItem) => {
    const who = travelers.findIndex((t) => t.id === a.assignee);
    const late = !a.done && a.due_day !== null && a.due_day < today;
    const mayTick = canEdit || (a.assignee !== null && a.assignee === meId);
    return (
      <li key={a.id} className="flex items-start gap-3 py-3">
        <input
          type="checkbox"
          className="mt-0.5 size-6 shrink-0 accent-[#8c7054]"
          checked={a.done}
          disabled={!mayTick}
          onChange={() => run(() => onDone(a, !a.done))}
          aria-label={`${a.done ? "Mark not done" : "Mark done"}: ${a.title}`}
        />
        <div className="min-w-0 flex-1">
          <p className={`text-[15px] leading-snug ${a.done ? "text-muted-foreground line-through" : "font-semibold"}`}>{a.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground">
            {who >= 0 && (
              <span
                className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold text-foreground"
                style={{ background: personTone(who) ?? undefined }}
                aria-hidden
              >
                {initials(travelers[who].name)}
              </span>
            )}
            {canEdit ? (
              <select
                aria-label={`Who has "${a.title}"`}
                className="h-8 max-w-40 rounded-full border border-foreground/20 bg-white pl-2 pr-0.5 text-[13px] text-foreground"
                value={a.assignee ?? ""}
                onChange={(e) => run(() => onAssign(a, e.target.value || null))}
              >
                <option value="">Nobody yet</option>
                {travelers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.id === meId ? " (you)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <span className={a.assignee === meId ? "font-semibold text-gold-dark" : ""}>
                {a.assignee === meId ? "You" : (name(a.assignee) ?? "Nobody yet")}
              </span>
            )}
            {a.due_day && (
              <span className={`inline-flex items-center gap-1 ${late ? "font-semibold text-red-800" : ""}`}>
                <CalendarDays className="hidden size-3.5 sm:block" aria-hidden /> {late ? "was due" : "by"} {longDay(a.due_day)}
              </span>
            )}
          </div>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Delete "${a.title}"?`)) run(() => onDelete(a));
            }}
            className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            aria-label={`Delete ${a.title}`}
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </li>
    );
  };

  return (
    <section className="surface rounded-2xl p-4 sm:p-5" aria-labelledby="actions-title">
      <h2 id="actions-title" className="flex items-center gap-2 font-display text-lg font-bold">
        <ListChecks className="size-4 text-primary" /> Action items
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">
        {open.length ? `${open.length} open` : "Nothing open"}
        {meId && open.some((a) => a.assignee === meId) ? `, ${open.filter((a) => a.assignee === meId).length} yours` : ""}
      </p>

      {canEdit && (
        <form onSubmit={submit} className="mb-3 space-y-2 border-b border-foreground/10 pb-3">
          <div className="flex gap-2">
            <input
              className="field min-w-0 flex-1"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onFocus={() => setAdding(true)}
              placeholder="Add a to-do"
              aria-label="New action item"
            />
            <Button type="submit" className="!h-11 shrink-0" disabled={busy || !title.trim()}>
              <Plus /> Add
            </Button>
          </div>
          {(adding || title.trim()) && (
          <>
          <div className="flex flex-wrap gap-2">
            <select className="field !w-auto min-w-32 flex-1" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Who's on it">
              <option value="">Who's on it?</option>
              {travelers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.id === meId ? " (you)" : ""}
                </option>
              ))}
            </select>
            <label className="flex min-w-48 flex-1 items-center gap-2 text-xs">
              <span className="shrink-0 font-semibold text-foreground">Due by</span>
              <input
                type="date"
                className="field min-w-0 flex-1"
                value={due}
                min={dueRange.min}
                max={dueRange.max}
                onChange={(e) => setDue(e.target.value)}
                aria-label="Due by (optional)"
                title={`Any day from today through ${longDay(trip.end_date)}`}
              />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">Due any day from today through {longDay(trip.end_date)}, so pre-trip bookings fit too.</p>
          </>
          )}
        </form>
      )}

      {actions.length > 1 && (
        <div className="mb-1 flex flex-wrap items-center gap-3 text-[13px]" data-testid="todo-view">
          <label className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="shrink-0 font-semibold text-foreground">Show</span>
            <select
              className="h-9 min-w-0 flex-1 rounded-full border border-foreground/20 bg-white px-2.5 text-[13px]"
              value={filter}
              onChange={(e) => pick({ filter: e.target.value as TodoFilter })}
              aria-label="Show to-dos for"
            >
              <option value="everyone">Everyone</option>
              {meId && <option value="mine">Mine</option>}
              <option value="nobody">Nobody yet</option>
              {travelers
                .filter((t) => t.id !== meId)
                .map((t) => (
                  <option key={t.id} value={`person:${t.id}`}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="shrink-0 font-semibold text-foreground">Sort</span>
            <select
              className="h-9 min-w-0 flex-1 rounded-full border border-foreground/20 bg-white px-2.5 text-[13px]"
              value={view.sort}
              onChange={(e) => pick({ sort: e.target.value as TodoSort })}
              aria-label="Sort to-dos by"
            >
              <option value="due">Due date</option>
              <option value="owner">Owner</option>
              <option value="newest">Newest</option>
            </select>
          </label>
        </div>
      )}
      {sorted.length > 0 && (
        <ul className="divide-y divide-foreground/10" data-testid="todo-open">
          {sorted.map(row)}
        </ul>
      )}
      {sorted.length === 0 && open.length > 0 && <p className="py-2 text-sm text-muted-foreground">None open for this filter.</p>}
      {sorted.length === 0 && open.length === 0 && !canEdit && <p className="text-sm text-muted-foreground">Nothing to do right now.</p>}
      {done.length > 0 && (
        <details className="mt-2 border-t border-foreground/10 pt-2">
          <summary className="cursor-pointer text-[13px] text-muted-foreground">{done.length} done</summary>
          <ul className="divide-y divide-foreground/10" data-testid="todo-done">
            {done.map(row)}
          </ul>
        </details>
      )}
      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
