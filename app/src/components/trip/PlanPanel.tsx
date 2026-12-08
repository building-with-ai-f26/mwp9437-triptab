import { useState } from "react";
import { CalendarPlus, Check, CircleDollarSign, Pencil, Sparkles, ThumbsUp } from "lucide-react";
import { Button, Segmented } from "../ui";
import type { ExpenseRow, ItemPerson, OwnMark } from "../../lib/api";
import { bookedLabel, coveringLineOf, evenParts, isGoing, myShareOf, ownLineOf, ownProgress, statusFor } from "../../lib/ledger";
import { dollars, PAY_MODE_LABEL, STATUS_LABEL, type Item, type PayMode, type Traveler } from "../../lib/model";
import { parseDollars, toCents } from "../../lib/money";
import { downloadIcs, icsForItems } from "../../lib/ics";
import { track } from "../../lib/analytics";

/**
 * Top of a plan's dialog: its money (confirm with the real cost, or what was paid), your own
 * in or out, and who's going. Everyone can set their own in or out; owners can set anyone's.
 */
export function PlanPanel({
  tripName,
  item,
  travelers,
  itemPeople,
  meId,
  expense,
  expenses,
  ownMarks,
  canEdit,
  onGoing,
  onConfirm,
  onPayMode,
  onLogOwn,
  onClearOwn,
  votes,
  onVote,
  section,
}: {
  tripName: string;
  item: Item;
  travelers: Traveler[];
  itemPeople: ItemPerson[];
  meId: string | null;
  /** The plan's one bill, when it's "One bill, split" and confirmed. */
  expense: ExpenseRow | undefined;
  /** Everything on the tab you can read; own lines are found in here. */
  expenses: ExpenseRow[];
  ownMarks: OwnMark[];
  canEdit: boolean;
  onGoing: (travelerId: string, going: boolean) => Promise<void>;
  onConfirm: () => void;
  onPayMode: (mode: PayMode) => Promise<void>;
  /** forIds: anyone else the line covered (bought for part of the group); [] for just them. */
  onLogOwn: (travelerId: string, cents: number, withPoints: boolean, forIds: string[]) => Promise<void>;
  onClearOwn: (travelerId: string) => Promise<void>;
  /** Thumbs up on a Suggested plan: who wants it (11/23 review, item 7). Left out, voting is hidden. */
  votes?: { names: string[]; mine: boolean } | null;
  onVote?: (on: boolean) => Promise<void>;
  /**
   * Which half to show (Mike's 11/19 review: lead with the plan, disclose cost on a tap). "cost" is
   * who pays, Confirm with the real cost and own costs, inside the dialog's Cost and who pays;
   * "going" is who's in and Add to calendar, always in view. Both when left out.
   */
  section?: "cost" | "going";
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const going = travelers.filter((t) => isGoing(item, t.id, itemPeople));
  const flight = item.kind === "flight";
  const meIn = meId ? isGoing(item, meId, itemPeople) : false;
  const share = myShareOf(expense, meId);
  const payer = travelers.find((t) => t.id === expense?.paid_by)?.name;
  const own = item.pay_mode === "own";
  // The plan's one bill is in: who's in is who's on it, changed where the bill is (C47).
  const billed = !own && Boolean(expense);
  const progress = ownProgress(item, travelers, itemPeople, ownMarks);
  const marked = new Set(ownMarks.filter((m) => m.item_id === item.id).map((m) => m.traveler_id));
  const logged = Boolean(expense) || marked.size > 0;
  const [editing, setEditing] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      setEditing(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };

  const set = async (travelerId: string, value: boolean) => {
    setBusy(travelerId);
    setError(null);
    try {
      await onGoing(travelerId, value);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };

  const showCost = section !== "going";
  const showGoing = section !== "cost";
  const calendarButton = (
    <Button
      size="sm"
      variant="light"
      onClick={() => {
        // The status you see (T2), as on the card.
        downloadIcs(`${item.title}.ics`, icsForItems({ name: tripName }, [{ ...item, status: statusFor(item, meId, itemPeople, ownMarks) }]));
        track("calendar downloaded", { scope: "plan", kind: item.kind });
      }}
    >
      <CalendarPlus /> Add to calendar
    </Button>
  );
  return (
    <div className={section === "cost" ? "space-y-3" : "mb-4 space-y-3 border-b border-white/10 pb-4"}>
      {showCost && (
      <>
      <div>
        <p className="label-luxury mb-1.5 text-white/80">Who pays</p>
        {canEdit && !logged ? (
          <Segmented
            label="Who pays"
            value={item.pay_mode}
            onChange={(m) => m !== item.pay_mode && run("mode", () => onPayMode(m))}
            options={[
              { value: "split", label: PAY_MODE_LABEL.split },
              { value: "own", label: PAY_MODE_LABEL.own },
            ]}
          />
        ) : (
          <p className="text-sm text-white">
            {PAY_MODE_LABEL[item.pay_mode]}
            {canEdit && logged && (
              <span className="block text-xs text-white/60">
                {own ? "To make it one bill, clear the costs logged below first." : "To switch, undo the confirmation first (Edit cost)."}
              </span>
            )}
          </p>
        )}
        <p className="mt-1.5 text-xs text-white/60">
          {own
            ? "Each person going logs what they paid. Everyone sees who has booked; a price shows only to that person and whoever entered it, and never goes into Settle up. Bought for some of the others too? Tick them when you log yours: they owe you their part."
            : "One person pays and it's split among who's in: evenly, or by shares, percent or exact amounts."}
        </p>
      </div>

      {!own &&
        (item.status === "confirmed" && expense ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-green-500/10 px-3 py-2.5 text-sm text-white">
            <span>
              <span className="mr-1.5 inline-flex items-center gap-0.5 rounded-full bg-green-500/25 px-1.5 text-[11px] font-bold text-green-200">
                $ <Check className="size-3" strokeWidth={3} />
              </span>
              Paid {dollars(expense.total_cents)}
              {payer ? ` by ${payer}` : ""}
              {share != null ? `. Your share: ${dollars(share)}` : ". You're not in this one"}
            </span>
            {canEdit && (
              <Button size="sm" variant="light" onClick={onConfirm}>
                <Pencil /> Edit cost
              </Button>
            )}
          </div>
        ) : (
          canEdit && (
            <Button className="w-full" onClick={onConfirm}>
              <CircleDollarSign /> {item.status === "confirmed" ? "Add the real cost" : "Confirm with the real cost"}
            </Button>
          )
        ))}

      {own && (
        <div className="space-y-3 rounded-2xl bg-white/5 p-3" data-testid="own-lines">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white" data-testid="own-status">
            {progress.complete ? (
              <>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-green-500/25 px-1.5 text-[11px] font-bold text-green-200">
                  $ <Check className="size-3" strokeWidth={3} />
                </span>
                Confirmed: everyone going has booked
              </>
            ) : (
              // Your own status (T2): Confirmed once you've booked, beside the group's booked count.
              (() => {
                const mine = statusFor(item, meId, itemPeople, ownMarks);
                return `${STATUS_LABEL[mine]}${mine === "confirmed" ? " for you" : ""}, ${bookedLabel(progress)}`;
              })()
            )}
          </p>

          <ul className="divide-y divide-white/10 rounded-2xl border border-white/10">
            {(meId && !progress.going.some((t) => t.id === meId)
              ? [...progress.going, ...travelers.filter((t) => t.id === meId)]
              : progress.going
            ).map((t) => {
              const mine = t.id === meId;
              const line = ownLineOf(expenses, item.id, t.id);
              // Someone else bought theirs (bought for part of the group): booked, and they owe the buyer their part.
              const cover = line ? undefined : coveringLineOf(expenses, item.id, t.id);
              const coverName = cover ? (cover.paid_by === meId ? "you" : (travelers.find((x) => x.id === cover.paid_by)?.name ?? "someone")) : null;
              const coverPart = cover?.expense_shares.find((x) => x.traveler_id === t.id)?.amount_cents;
              const has = marked.has(t.id) || Boolean(cover);
              // You change your own; an owner logs for someone who has none, or edits one they entered.
              // A line someone else bought for you is changed on theirs.
              const mayLog = !cover && (mine || (canEdit && (!has || Boolean(line))));
              const open = editing === t.id;
              return (
                <li key={t.id} className="px-3 py-2">
                  <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white">
                    <span className="min-w-0 flex-1 basis-24 truncate font-medium">
                      {t.name}
                      {mine ? " (you)" : ""}
                    </span>
                    {has ? (
                      <span className="inline-flex items-center gap-1 text-green-200">
                        <Check className="size-3.5" strokeWidth={3} /> Booked
                        {/* Booked with no price (T2): just Booked, never a $0.00. */}
                        {line && (line.total_cents > 0 || line.with_points) && (
                          <span className="text-white">
                            {" · "}
                            {line.with_points ? (
                              <>
                                <Sparkles className="mb-0.5 inline size-3" /> points
                                {line.total_cents > 0 ? `, ${dollars(line.total_cents)} cash` : ""}
                              </>
                            ) : (
                              dollars(line.total_cents)
                            )}
                            {line.covers_others && ` for ${line.expense_shares.length}`}
                          </span>
                        )}
                        {cover && (
                          <span className="text-white" data-testid="covered-by">
                            {" · "}
                            {coverName === "you" ? "you bought it" : `${coverName} bought it`}
                            {coverPart != null && coverPart > 0 ? `, ${mine ? "you owe" : "owes"} ${dollars(coverPart)}` : ""}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-white/60">{progress.going.some((g) => g.id === t.id) ? "Not yet" : flight ? "Not on it" : "Out"}</span>
                    )}
                    {mayLog && !open && (
                      <Button size="sm" variant="light" onClick={() => setEditing(t.id)}>
                        {has ? <Pencil /> : <CircleDollarSign />}
                        {has ? "Edit" : mine ? "Log my cost" : `Log for ${t.name}`}
                      </Button>
                    )}
                  </div>
                  {open && (
                    <OwnLineForm
                      who={mine ? "you" : t.name}
                      line={line}
                      estCents={item.cost_type === "per_person" || flight ? item.est_cents : null}
                      busy={busy === t.id}
                      onCancel={() => setEditing(null)}
                      onSave={(cents, points, forIds) => run(t.id, () => onLogOwn(t.id, cents, points, forIds))}
                      onClear={has ? () => run(t.id, () => onClearOwn(t.id)) : undefined}
                      buyerId={t.id}
                      others={travelers.filter((x) => x.id !== t.id)}
                      meId={meId}
                      taken={
                        new Set(
                          travelers
                            .filter((x) => x.id !== t.id && !line?.expense_shares.some((sh) => sh.traveler_id === x.id))
                            .filter((x) => marked.has(x.id) || Boolean(coveringLineOf(expenses, item.id, x.id)))
                            .map((x) => x.id),
                        )
                      }
                    />
                  )}
                  {has && !line && !cover && !mine && canEdit && (
                    <p className="text-xs text-white/70">They logged it themselves, so the price is theirs to see and change.</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      </>
      )}

      {showGoing && item.status === "suggested" && votes && onVote && meId && (
        <div data-testid="vote">
          <p className="label-luxury mb-1.5 text-white/80">Want this one?</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              aria-pressed={votes.mine}
              disabled={busy === "vote"}
              onClick={() => run("vote", () => onVote(!votes.mine))}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors ${
                votes.mine ? "bg-primary text-primary-foreground" : "border border-white/25 text-white hover:bg-white/10"
              }`}
            >
              <ThumbsUp className="size-4" /> {votes.mine ? "You want this" : "I want this"}
            </button>
            <p className="text-sm text-white/80">
              {votes.names.length === 0
                ? "Nobody's voted yet. A thumbs up helps the group pick."
                : `${votes.names.length === 1 ? votes.names[0] : `${votes.names.slice(0, -1).join(", ")} and ${votes.names[votes.names.length - 1]}`} ${votes.names.length === 1 && votes.names[0] !== "You" ? "wants" : "want"} this.`}
            </p>
          </div>
        </div>
      )}
      {showGoing && billed && (
        <p className="rounded-2xl bg-white/5 px-3 py-2.5 text-sm text-white" data-testid="bill-sets-in">
          {meId ? (share != null ? `You're in: your share is ${dollars(share)}. ` : "You're not on this bill. ") : ""}
          <span className="text-white/70">
            Who's in follows the bill, split {going.length} {going.length === 1 ? "way" : "ways"}.
            {canEdit ? "" : " An Owner can change who's on it."}
          </span>
        </p>
      )}
      {showGoing && meId && !billed && (
        <div>
          <p className="label-luxury mb-1.5 text-white/80">{flight ? "Are you on this flight?" : "Are you in?"}</p>
          <Segmented
            label={flight ? "Are you on this flight?" : "Are you in?"}
            value={meIn ? "in" : "out"}
            onChange={(v) => set(meId, v === "in")}
            options={[
              { value: "in", label: flight ? "I'm on it" : "I'm in" },
              { value: "out", label: flight ? "Not me" : "I'm out" },
            ]}
          />
        </div>
      )}

      {showGoing && (
      <div>
        <p className="label-luxury mb-1.5 text-white/80">
          {flight ? "On this flight" : "Who's in"} ({going.length} of {travelers.length})
        </p>
        {billed ? (
          <div className="space-y-2">
            <p className="text-sm text-white/80">{going.length ? going.map((t) => t.name).join(", ") : "Nobody yet"}</p>
            {/* Side by side, not stacked (Mike's 11/29 review). */}
            <div className="flex flex-wrap gap-2" data-testid="going-buttons">
              {canEdit && (
                <Button size="sm" variant="light" onClick={onConfirm}>
                  <Pencil /> Change who's in
                </Button>
              )}
              {calendarButton}
            </div>
          </div>
        ) : canEdit ? (
          <div className="flex flex-wrap gap-1.5">
            {travelers.map((t) => {
              const on = isGoing(item, t.id, itemPeople);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  disabled={busy === t.id}
                  onClick={() => set(t.id, !on)}
                  className={`min-h-9 rounded-full px-3 text-sm transition-colors ${
                    on ? "bg-white/90 font-medium text-foreground" : "border border-white/15 text-white/55 line-through"
                  }`}
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-white/80">{going.length ? going.map((t) => t.name).join(", ") : "Nobody yet"}</p>
        )}
      </div>
      )}
      {showGoing && !billed && <div>{calendarButton}</div>}
      {error && (
        <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </div>
  );
}

/** One person's own cost: what they paid, or "Paid with points" with an optional cash value. */
function OwnLineForm({
  who,
  line,
  estCents,
  busy,
  onSave,
  onClear,
  onCancel,
  buyerId,
  others,
  meId,
  taken,
}: {
  who: string;
  line: ExpenseRow | undefined;
  estCents: number | null;
  busy: boolean;
  onSave: (cents: number, withPoints: boolean, forIds: string[]) => void;
  onClear?: () => void;
  onCancel: () => void;
  /** Whose line it is: the buyer, always covered by it. */
  buyerId: string;
  /** Everyone else on the trip, who it might also have covered. */
  others: Traveler[];
  meId: string | null;
  /** People already booked another way (their own line, or someone else bought theirs). */
  taken: Set<string>;
}) {
  // Starts blank (T2): the plan's estimate is a hint, never logged as your price unless you type it.
  const [price, setPrice] = useState(line && line.total_cents > 0 ? String(line.total_cents / 100) : "");
  const [points, setPoints] = useState(line?.with_points ?? false);
  const [tried, setTried] = useState(false);
  // One person buying for part of the group (12/7): who else this covered, split evenly.
  const [forIds, setForIds] = useState<string[]>(
    line?.covers_others ? line.expense_shares.map((x) => x.traveler_id).filter((id) => id !== buyerId) : [],
  );
  const [forOpen, setForOpen] = useState(forIds.length > 0);
  // Blank is fine (T2, 11/24): you're booked, and your price can come later or never.
  const typed = price.trim() === "" ? 0 : parseDollars(price);
  const bad = Number.isNaN(typed) || typed < 0;
  const covering = !points && forIds.length > 0;
  const needsPrice = covering && !bad && toCents(typed) === 0;
  const ordered = [buyerId, ...others.filter((t) => forIds.includes(t.id)).map((t) => t.id)];
  const parts = covering && !bad ? evenParts(toCents(typed), ordered) : {};
  const nameOf = (id: string) => (id === meId ? "you" : (others.find((t) => t.id === id)?.name ?? who));

  const submit = () => {
    setTried(true);
    if (bad || needsPrice) return;
    onSave(toCents(typed), points, covering ? forIds : []);
  };

  // A group, not a form: it sits inside the plan dialog's own form (in Cost and who pays, since
  // 11/19), and a form inside a form submits the wrong one. Enter saves it here instead.
  return (
    <div role="group" aria-label={who === "you" ? "Log what you paid" : `Log what ${who} paid`} className="mt-2 space-y-2 pb-1">
      <label className="block">
        <span className="label-luxury mb-1 block text-white/80">
          {points ? "Cash value or fees (optional)" : forOpen ? (who === "you" ? "What you paid in all" : `What ${who} paid in all`) : who === "you" ? "What you paid (optional)" : `What ${who} paid (optional)`}
        </span>
        <input
          className="field-dark"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder={estCents ? `$ (about ${dollars(estCents)})` : "$"}
          autoFocus
          aria-label={who === "you" ? "Your own cost" : `${who}'s own cost`}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            e.stopPropagation();
            submit();
          }}
        />
      </label>
      <label className="flex min-h-9 items-center gap-2.5 text-sm text-white">
        <input type="checkbox" className="size-5 accent-[#8c7054]" checked={points} onChange={(e) => setPoints(e.target.checked)} />
        Paid with points
      </label>
      {points && <p className="text-xs text-white/60">Points only touch your own line; nobody else's numbers change.</p>}
      {!points && others.length > 0 && (
        <div className="rounded-xl border border-white/10" data-testid="bought-for">
          <label className="flex min-h-11 items-center gap-2.5 px-3 text-sm text-white">
            <input
              type="checkbox"
              className="size-5 accent-[#8c7054]"
              checked={forOpen}
              onChange={(e) => {
                setForOpen(e.target.checked);
                if (!e.target.checked) setForIds([]);
              }}
            />
            {who === "you" ? "I bought for some of the others too" : `${who} bought for some of the others too`}
          </label>
          {forOpen && (
            <div className="border-t border-white/10 px-3 pb-2 pt-1.5">
              <p className="mb-1 text-xs text-white/70">Tick who it covered. It's split evenly, and they owe {who === "you" ? "you" : who} their part in Settle up.</p>
              <ul>
                {others.map((t) => {
                  const off = taken.has(t.id);
                  const on = forIds.includes(t.id);
                  return (
                    <li key={t.id}>
                      <label className={`flex min-h-10 items-center gap-2.5 text-sm ${off ? "text-white/50" : "text-white"}`}>
                        <input
                          type="checkbox"
                          className="size-5 accent-[#8c7054]"
                          checked={on}
                          disabled={off}
                          aria-label={`Bought for ${t.name}`}
                          onChange={() => setForIds((prev) => (prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id]))}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {t.name}
                          {t.id === meId ? " (you)" : ""}
                          {off ? " · already booked" : ""}
                        </span>
                        {on && parts[t.id] != null && <span className="tabular-nums text-white/80">{dollars(parts[t.id])}</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
              {covering && !bad && toCents(typed) > 0 && (
                <p className="mt-1 text-xs text-white/80" data-testid="bought-for-summary">
                  {dollars(toCents(typed))} split {ordered.length} ways: {nameOf(buyerId)} {dollars(parts[buyerId] ?? 0)}, and{" "}
                  {forIds.length === 1 ? `${nameOf(forIds[0])} owes` : `${forIds.length} people owe`} {who === "you" ? "you" : who} {dollars(toCents(typed) - (parts[buyerId] ?? 0))}.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {tried && bad && (
        <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          Enter the cost, like 420 or $420.
        </p>
      )}
      {tried && needsPrice && (
        <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          Enter what it cost in all, so it can be split with the people it covered.
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {onClear && (
          <Button type="button" size="sm" variant="light" className="mr-auto text-red-200" disabled={busy} onClick={onClear}>
            Not booked
          </Button>
        )}
        <Button type="button" size="sm" variant="light" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={submit}>
          <Check /> {busy ? "Saving..." : line || onClear ? "Save" : "Mark as booked"}
        </Button>
      </div>
    </div>
  );
}
