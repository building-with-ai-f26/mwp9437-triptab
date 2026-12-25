import { useState } from "react";
import { personTone } from "../../lib/initials";
import { Check, ChevronDown, List as ListIcon, Luggage, MapPin, Plus, Scale, Undo2 } from "lucide-react";
import { Button, DarkField, Dialog, Segmented } from "../ui";
import type { ExpenseRow, ItemPerson, Payment, ShareInput } from "../../lib/api";
import { KIND_ICON } from "./Timeline";
import { goingList, groupExpenses, isGoing, myNumbers } from "../../lib/ledger";
import { clock, dollars, longDay, tripDays, type CostType, type Item, type Traveler, type Trip } from "../../lib/model";
import { parseDollars, parseNumber, toCents, totalCents } from "../../lib/money";
import { computeSplit, SPLIT_LABEL, type SplitMode } from "../../lib/split";
import { foreignLabel, toUsdCents } from "../../lib/rates";
import { CurrencySelect } from "./Currency";
import { useUsdRate } from "../../lib/useUsdRate";
import { journeyOrder } from "../../lib/journey";
import { initials } from "../../lib/initials";
import type { Transfer } from "../../types";
import { confirmFirst } from "../../lib/confirm";

export type ExpenseTarget = { kind: "item"; item: Item; expense?: ExpenseRow } | { kind: "general"; expense?: ExpenseRow };

export interface ExpenseSubmit {
  description: string;
  day: string | null;
  total: number;
  paidBy: string;
  mode: SplitMode;
  shares: ShareInput[];
  /** Typed in another currency (C33): the amount as written; total is then dollars at the day's rate. */
  foreign: { currency: string; cents: number } | null;
}

const MODES: SplitMode[] = ["even", "shares", "percent", "exact"];

/**
 * Confirm a plan with its real cost, who paid and who's in, or add a general expense. The split
 * is even by default, or by shares, percent or exact amounts (vision, principle 3).
 */
export function ExpenseDialog({
  target,
  trip,
  travelers,
  itemPeople,
  meId,
  onClose,
  onSubmit,
  onUndo,
  onDelete,
}: {
  target: ExpenseTarget | null;
  trip: Trip;
  travelers: Traveler[];
  itemPeople: ItemPerson[];
  meId: string | null;
  onClose: () => void;
  onSubmit: (t: ExpenseTarget, input: ExpenseSubmit) => Promise<void>;
  onUndo: (item: Item) => Promise<void>;
  onDelete: (expense: ExpenseRow) => Promise<void>;
}) {
  const title = !target
    ? ""
    : target.kind === "item"
      ? target.expense
        ? `Edit cost: ${target.item.title}`
        : `Confirm: ${target.item.title}`
      : target.expense
        ? "Edit expense"
        : "Add an expense";
  return (
    <Dialog open={target !== null} onClose={onClose} title={title}>
      {target && (
        <ExpenseForm
          key={target.kind === "item" ? target.item.id : (target.expense?.id ?? "new")}
          {...{ target, trip, travelers, itemPeople, meId, onClose, onSubmit, onUndo, onDelete }}
        />
      )}
    </Dialog>
  );
}

function ExpenseForm({
  target,
  trip,
  travelers,
  itemPeople,
  meId,
  onClose,
  onSubmit,
  onUndo,
  onDelete,
}: {
  target: ExpenseTarget;
  trip: Trip;
  travelers: Traveler[];
  itemPeople: ItemPerson[];
  meId: string | null;
  onClose: () => void;
  onSubmit: (t: ExpenseTarget, input: ExpenseSubmit) => Promise<void>;
  onUndo: (item: Item) => Promise<void>;
  onDelete: (expense: ExpenseRow) => Promise<void>;
}) {
  const ex = target.expense;
  const item = target.kind === "item" ? target.item : null;
  const startIn = ex
    ? ex.expense_shares.map((s) => s.traveler_id)
    : item
      ? goingList(item, travelers, itemPeople).map((t) => t.id)
      : travelers.map((t) => t.id);
  const startValues = Object.fromEntries(
    travelers.map((t) => {
      const s = ex?.expense_shares.find((x) => x.traveler_id === t.id);
      if (ex?.split_mode === "exact" && s) return [t.id, String(s.amount_cents / 100)];
      if (s?.weight != null) return [t.id, String(s.weight)];
      return [t.id, ""];
    }),
  );

  const [description, setDescription] = useState(ex?.description ?? "");
  const [day, setDay] = useState<string>(ex?.day ?? item?.day ?? "");
  const [amount, setAmount] = useState(
    ex?.currency && ex.foreign_cents != null
      ? String(ex.foreign_cents / 100)
      : ex
        ? String(ex.total_cents / 100)
        : item?.est_cents
          ? String(item.est_cents / 100)
          : "",
  );
  const [currency, setCurrency] = useState(ex?.currency ?? "USD");
  const rate = useUsdRate(currency);
  const [costType, setCostType] = useState<CostType>(ex ? "total" : (item?.cost_type ?? "total"));
  const [paidBy, setPaidBy] = useState(ex?.paid_by ?? meId ?? travelers[0]?.id ?? "");
  const [inIds, setInIds] = useState<string[]>(startIn);
  const [mode, setMode] = useState<SplitMode>(ex?.split_mode ?? "even");
  const [values, setValues] = useState<Record<string, string>>(startValues);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Its payments say what it cost and who paid (12/23): only the split is changed here.
  const fromPayments = ex?.payers ?? null;
  const people = travelers.filter((t) => inIds.includes(t.id)).map((t) => t.id);
  const typed = parseDollars(amount);
  const typedTotal = Number.isNaN(typed) || typed < 0 ? NaN : totalCents(typed, costType, people.length);
  // Another currency (C33): the split works in dollars at today's rate. An expense saved before in
  // the same currency and amount keeps the dollars it had, so editing it doesn't move the rate.
  const foreign = currency !== "USD" && !Number.isNaN(typedTotal) ? { currency, cents: typedTotal } : null;
  const keptRate = Boolean(foreign && ex?.currency === foreign.currency && ex.foreign_cents === foreign.cents);
  const total = !foreign ? typedTotal : keptRate ? ex!.total_cents : rate ? toUsdCents(foreign.cents, rate.rate) : NaN;
  const numeric = Object.fromEntries(
    people.map((id) => {
      const v = (mode === "exact" ? parseDollars : parseNumber)(values[id] ?? "");
      if (mode === "exact") return [id, Number.isNaN(v) ? 0 : toCents(v)];
      if (mode === "shares") return [id, Number.isNaN(v) ? 1 : v];
      if (mode === "percent") return [id, Number.isNaN(v) ? 100 / Math.max(people.length, 1) : v];
      return [id, 0];
    }),
  );
  const split = Number.isNaN(total)
    ? { shares: {} as Record<string, number>, error: "Enter the cost, like 120 or $120." }
    : computeSplit({ mode, total, people, values: numeric });
  const descriptionMissing = target.kind === "general" && !description.trim();
  const rateProblem =
    foreign && !keptRate && rate === null ? `Couldn't get today's rate for ${currency}. Type the amount in USD for now.` : null;
  const problem = descriptionMissing ? "Say what it was for." : !paidBy ? "Pick who paid." : (rateProblem ?? split.error);

  const toggle = (id: string) => setInIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    setTried(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(target, {
        description: item ? item.title : description,
        day: day || null,
        total,
        paidBy,
        mode,
        shares: people.map((id) => ({
          traveler_id: id,
          amount_cents: split.shares[id] ?? 0,
          weight: mode === "shares" || mode === "percent" ? numeric[id] : null,
        })),
        foreign,
      });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? "?";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {item ? (
        <p className="mb-4 text-sm text-white/70">
          {fromPayments ? "Change who's in and how it's split." : ex ? "Change what it cost, who paid or who's in." : "Confirmed means paid: this logs the cost on the tab in the same step."}
          {item.est_cents != null && !ex && ` Estimated ${dollars(item.est_cents)}${item.cost_type === "per_person" ? " per person" : ""}.`}
        </p>
      ) : (
        <>
          <DarkField label="What for">
            <input
              className="field-dark"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Groceries for the chalet"
              autoFocus={!ex}
            />
          </DarkField>
          <DarkField label="Day (optional)">
            <select className="field-dark" value={day} onChange={(e) => setDay(e.target.value)}>
              <option value="">No particular day</option>
              {tripDays(trip.start_date, trip.end_date).map((d) => (
                <option key={d} value={d}>
                  {longDay(d)}
                </option>
              ))}
            </select>
          </DarkField>
        </>
      )}

      {fromPayments ? (
        <p className="mb-3 rounded-xl bg-white/5 px-3 py-2 text-sm text-white" data-testid="from-payments">
          {dollars(ex!.total_cents)} paid: {fromPayments.map((p) => `${name(p.traveler_id)} ${dollars(p.amount_cents)}`).join(", ")}.
          <span className="block text-white/70">To change what it cost or who paid, change its payments on the plan.</span>
        </p>
      ) : (
      <>
      {/* On a phone, Total or Per person goes under the amount: beside it, the box was too narrow to read. */}
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] sm:items-end sm:gap-x-2">
        <DarkField label={item ? "What it cost" : "Amount"}>
          <span className="flex gap-2">
            <input
              className="field-dark min-w-0 flex-1"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={currency === "USD" ? "$" : currency}
              autoFocus={Boolean(item)}
              aria-label={item ? "What it cost" : "Amount"}
            />
            <CurrencySelect value={currency} onChange={setCurrency} />
          </span>
          {foreign && (
            <span className="mt-1 block text-xs text-white/70" data-testid="fx-about">
              {keptRate
                ? `${foreignLabel(foreign.currency, foreign.cents)}, ${dollars(ex!.total_cents)} in the split, as saved.`
                : rate
                  ? `${foreignLabel(foreign.currency, foreign.cents)} is about ${dollars(total)} at today's rate (${rate.rate} from the European Central Bank). It's an estimate until whoever paid enters what their card charged.`
                  : rate === undefined
                    ? "Looking up today's rate..."
                    : null}
            </span>
          )}
        </DarkField>
        {item && (
          <div className="mb-3">
            <Segmented
              label="Priced as"
              value={costType}
              onChange={setCostType}
              options={[
                { value: "total", label: "Total" },
                { value: "per_person", label: "Per person" },
              ]}
            />
          </div>
        )}
      </div>

      <DarkField label="Paid by">
        <select className="field-dark" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
          {travelers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.id === meId ? " (you)" : ""}
            </option>
          ))}
        </select>
      </DarkField>
      </>
      )}

      <DarkField label="Split" group>
        <Segmented label="Split" value={mode} onChange={setMode} options={MODES.map((m) => ({ value: m, label: SPLIT_LABEL[m] }))} />
      </DarkField>

      <fieldset className="mb-3">
        <legend className="label-luxury mb-1.5 text-white/80">Who's in</legend>
        <ul className="divide-y divide-white/10 rounded-2xl border border-white/10">
          {travelers.map((t) => {
            const on = inIds.includes(t.id);
            return (
              <li key={t.id} className="flex min-h-12 items-center gap-3 px-3 py-1.5">
                <label className="flex min-w-0 flex-1 items-center gap-2.5 text-sm text-white">
                  <input type="checkbox" className="size-5 accent-primary" checked={on} onChange={() => toggle(t.id)} />
                  <span className="truncate">
                    {t.name}
                    {t.id === meId ? " (you)" : ""}
                  </span>
                </label>
                {on && mode !== "even" && (
                  <input
                    className="field-dark !min-h-9 w-20 !px-2 text-right text-sm"
                    inputMode="decimal"
                    aria-label={`${t.name}'s ${mode === "exact" ? "amount" : mode === "percent" ? "percent" : "shares"}`}
                    placeholder={mode === "shares" ? "1" : mode === "percent" ? "%" : "$"}
                    value={values[t.id] ?? ""}
                    onChange={(e) => setValues({ ...values, [t.id]: e.target.value })}
                  />
                )}
                {on && (
                  <span className="min-w-16 shrink-0 text-right text-sm tabular-nums text-white/80">
                    {split.shares[t.id] != null ? dollars(split.shares[t.id]) : ""}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <p className={`mb-3 rounded-xl px-3 py-2 text-sm ${problem && tried ? "bg-red-500/15 text-red-200" : "bg-white/5 text-white/75"}`} role={problem && tried ? "alert" : undefined}>
        {problem
          ? problem
          : `Logs ${dollars(total)}, paid by ${fromPayments ? fromPayments.map((p) => name(p.traveler_id)).join(" and ") : name(paidBy)}, split ${people.length} ${people.length === 1 ? "way" : "ways"} (${SPLIT_LABEL[mode].toLowerCase()}).`}
      </p>
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}

      <div className="sheet-actions flex flex-wrap items-center justify-between gap-2">
        {ex && !fromPayments ? (
          <Button
            type="button"
            variant="light"
            size="sm"
            className="text-red-200"
            disabled={busy}
            onClick={async () => {
              const yes = await confirmFirst(
                item
                  ? {
                      title: "Undo the confirmation?",
                      body: `The ${dollars(ex.total_cents)} comes off the tab and the plan goes back to Planned.`,
                      action: "Undo confirmation",
                      danger: true,
                    }
                  : {
                      title: `Delete ${ex.description}?`,
                      body: `The ${dollars(ex.total_cents)} comes off the tab and balances change. It waits in Recently deleted for 30 days.`,
                      action: "Delete cost",
                      danger: true,
                    },
              );
              if (!yes) return;
              setBusy(true);
              try {
                if (item) await onUndo(item);
                else await onDelete(ex);
                onClose();
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            <Undo2 /> {item ? "Undo confirmation" : "Delete"}
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="light" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            <Check /> {busy ? "Saving..." : item ? (ex ? "Save" : "Confirm and log") : "Add to the tab"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/**
 * The Money summary (design pass, 12/22): where you stand as the headline, who you pay or who pays
 * you right under it, then Settle up, the one main button. The group's balances and the trip's
 * numbers follow. Every line behind it is in MoneyList; on desktop "Every cost and payment" opens
 * that list in the main column (Mike's 11/19 review: the summary stays a summary).
 */
export function MoneyCard({
  travelers,
  expenses,
  balances,
  transfers,
  meId,
  canEdit,
  payments,
  comingUpCents = 0,
  lineCount,
  onShowAll,
  onAdd,
  onSettle,
  onSettleFx,
}: {
  travelers: Traveler[];
  expenses: ExpenseRow[];
  balances: Record<string, number>;
  /** The fewest payments that square everyone, as in Settle up; yours are named under your balance. */
  transfers: Transfer[];
  meId: string | null;
  canEdit: boolean;
  /** Null on a database without payments yet. */
  payments: Payment[] | null;
  /** Payments still to make on plans' payment schedules (T7): coming up, in no balance yet. */
  comingUpCents?: number;
  /** How many lines the full list has. */
  lineCount: number;
  /** Desktop's Overview only: open the Money tab, where the full list is. Left out where the list is already on the page. */
  onShowAll?: () => void;
  onAdd: () => void;
  onSettle: () => void;
  /** C33: what the card charged for a pending foreign cost (dollars), or null to keep the estimate. */
  onSettleFx?: (expense: ExpenseRow, totalCents: number | null) => Promise<void>;
}) {
  const mine = myNumbers(expenses, meId, payments ?? []);
  const pendingFx = expenses.filter((e) => e.fx_pending && !e.own && e.currency && e.foreign_cents != null);
  const anyMoney = groupExpenses(expenses).length > 0 || (payments?.length ?? 0) > 0;
  const myTransfers = transfers.filter((t) => meId && (t.from === meId || t.to === meId));
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? "someone";

  return (
    <section className="surface rounded-2xl p-4 sm:p-5" aria-labelledby="money-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="money-title" className="font-display text-lg font-bold">
          Money
        </h2>
        {canEdit && (
          <Button size="sm" variant="quiet" onClick={onAdd}>
            <Plus /> Expense
          </Button>
        )}
      </div>

      <p className="label-luxury mt-3 text-2xs text-muted-foreground">Your balance</p>
      <p
        data-testid="my-balance"
        className={`font-display text-[2rem] font-bold leading-tight tabular-nums ${mine.balance > 0 ? "text-green-800" : mine.balance < 0 ? "text-red-700" : ""}`}
      >
        {mine.balance > 0 ? `You're owed ${dollars(mine.balance)}` : mine.balance < 0 ? `You owe ${dollars(-mine.balance)}` : "You're even"}
      </p>
      {myTransfers.length > 0 && (
        <ul className="mt-1.5 space-y-1 text-sm" data-testid="my-transfers">
          {myTransfers.map((t) => (
            <li key={`${t.from}-${t.to}`} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">{t.from === meId ? `You pay ${name(t.to)}` : `${name(t.from)} pays you`}</span>
              <span className="font-semibold tabular-nums">{dollars(t.amountCents)}</span>
            </li>
          ))}
        </ul>
      )}
      <Button className="mt-4 w-full" onClick={onSettle} disabled={!anyMoney}>
        <Scale /> Settle up
      </Button>

      {pendingFx.length > 0 && (
        <div className="mt-4">
          <FxPending expenses={pendingFx} travelers={travelers} meId={meId} canEdit={canEdit} onSettleFx={onSettleFx} />
        </div>
      )}

      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-foreground/10 pt-3">
        {(
          [
            ["Trip spend", mine.tripTotal],
            ["Your share", mine.share],
            ["You paid", mine.paid],
          ] as const
        ).map(([label, cents]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-base font-semibold">{dollars(cents)}</dd>
          </div>
        ))}
      </dl>
      {comingUpCents > 0 && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="coming-up">
          Coming up {dollars(comingUpCents)}: payments still to make on plans, in no balance until they're paid.
        </p>
      )}
      {mine.own > 0 && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="own-spend">
          Includes {dollars(mine.own)} you paid on your own (flights and the like). Own costs are never split and never in Settle up.
        </p>
      )}

      {anyMoney ? (
        <div className="mt-4 border-t border-foreground/10 pt-3">
          <h3 className="label-luxury text-2xs text-muted-foreground">The group</h3>
          <ul className="mt-1.5 text-sm">
            {travelers.map((t, i) => {
              const b = balances[t.id] ?? 0;
              return (
                <li key={t.id} className="flex min-h-10 items-center gap-2.5">
                  {/* The same color and initials as on the itinerary's cards. */}
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold text-foreground"
                    style={{ background: personTone(i) ?? undefined }}
                  >
                    {initials(t.name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {t.name}
                    {t.id === meId ? " (you)" : ""}
                  </span>
                  <span className={`tabular-nums ${b > 0 ? "font-medium text-green-800" : b < 0 ? "font-medium text-red-700" : "text-muted-foreground"}`}>
                    {b > 0 ? `is owed ${dollars(b)}` : b < 0 ? `owes ${dollars(-b)}` : "even"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Nothing on the tab yet. Confirm a plan with its cost, or add an expense.</p>
      )}

      {onShowAll && lineCount > 0 && (
        <Button variant="quiet" className="mt-3 w-full" onClick={onShowAll}>
          <ListIcon /> {`Every cost and payment (${lineCount})`}
        </Button>
      )}
    </section>
  );
}

/**
 * Costs in another currency still at the day's estimate (C33, Mike's call 11/21), shown above Settle
 * up: whoever paid enters what their card charged (everyone's part scales to it) or keeps the
 * estimate. Settle up works with the estimate until then.
 */
function FxPending({
  expenses,
  travelers,
  meId,
  canEdit,
  onSettleFx,
}: {
  expenses: ExpenseRow[];
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  onSettleFx?: (expense: ExpenseRow, totalCents: number | null) => Promise<void>;
}) {
  const [charge, setCharge] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = (id: string) => (id === meId ? "you" : (travelers.find((t) => t.id === id)?.name ?? "whoever paid"));
  const act = async (e: ExpenseRow, cents: number | null) => {
    if (!onSettleFx) return;
    setBusy(e.id);
    setError(null);
    try {
      await onSettleFx(e, cents);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  };
  return (
    <section className="rounded-2xl bg-amber-100/70 p-3 text-sm" aria-labelledby="fx-title" data-testid="fx-pending">
      <h3 id="fx-title" className="font-semibold text-foreground">
        {expenses.length === 1 ? "A cost is still an estimate" : `${expenses.length} costs are still estimates`}
      </h3>
      <ul className="mt-1 space-y-2">
        {expenses.map((e) => {
          const mayAct = Boolean(onSettleFx) && (canEdit || e.paid_by === meId);
          const typed = parseDollars(charge[e.id] ?? "");
          const ok = !Number.isNaN(typed) && typed >= 0 && (charge[e.id] ?? "").trim() !== "";
          return (
            <li key={e.id} data-testid="fx-item">
              <p className="text-foreground">
                <b>{e.description}</b>: {foreignLabel(e.currency!, e.foreign_cents!)}, about {dollars(e.total_cents)} at the day's rate.{" "}
                {e.paid_by === meId ? "Enter what your card charged" : `Waiting for ${name(e.paid_by)} to enter what their card charged`}, or keep
                the estimate.
              </p>
              {mayAct && (
                <form
                  className="mt-1.5 flex flex-wrap items-center gap-2"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    if (ok) act(e, toCents(typed));
                  }}
                >
                  <input
                    className="field w-32"
                    inputMode="decimal"
                    placeholder="$ charged"
                    aria-label={`What the card charged for ${e.description}`}
                    value={charge[e.id] ?? ""}
                    onChange={(ev) => setCharge((c) => ({ ...c, [e.id]: ev.target.value }))}
                  />
                  <Button size="sm" type="submit" disabled={busy != null || !ok}>
                    Save
                  </Button>
                  <Button size="sm" type="button" variant="ghost" disabled={busy != null} onClick={() => act(e, null)}>
                    Keep the estimate
                  </Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 rounded-xl bg-destructive/10 px-3 py-2 text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

const TRAVEL_KINDS = ["flight", "transport", "stay"] as const;

/** "Fri, Feb 5, 9:30 AM", or for a stay "Fri, Feb 5 to Sun, Feb 7". */
function when(i: Item): string {
  if (i.kind === "stay" && i.end_day) return `${longDay(i.day)} to ${longDay(i.end_day)}`;
  const at = i.start_time ? `, ${clock(i.start_time)}` : "";
  const arrive = i.end_day && i.end_day !== i.day ? ` to ${longDay(i.end_day)}${i.end_time ? `, ${clock(i.end_time)}` : ""}` : "";
  return `${longDay(i.day)}${at}${arrive}`;
}

/**
 * Travel and lodging: your flights, cars, trains and stays by date, and everyone's one tap away
 * (vision, principle 6). Was "Your flights" on the Money tab; Mike's 11/19 review: a Thanksgiving
 * drive has car rentals and a stay at his parents', not flights, and it isn't money.
 */
export function TravelCard({
  items,
  travelers,
  itemPeople,
  meId,
  compact = false,
  onOpen,
  onStops,
  collapsible = false,
}: {
  items: Item[];
  travelers: Traveler[];
  itemPeople: ItemPerson[];
  meId: string | null;
  /** A phone, atop the itinerary: nothing on a trip with no travel, one line when none is yours. */
  compact?: boolean;
  onOpen: (item: Item) => void;
  /** Owners: change the trip's name, stops and dates (Mike's call 11/23: it lives here, with where and when). */
  onStops?: () => void;
  /**
   * Atop the itinerary (Mike's 11/29 review): one line until opened, so the days come first.
   * The sidebar on a laptop's overview keeps it open.
   */
  collapsible?: boolean;
}) {
  const [everyone, setEveryone] = useState(false);
  const [open, setOpenState] = useState(readTravelOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(TRAVEL_OPEN_KEY, v ? "1" : "0");
    } catch {
      // Private window or blocked storage: it just isn't remembered.
    }
  };
  // In the order you live it (Mike's 11/29 review): each flight before the stay it takes you to.
  const travel = journeyOrder(items.filter((i) => (TRAVEL_KINDS as readonly string[]).includes(i.kind) && i.status !== "suggested"));
  const mine = travel.filter((f) => meId && isGoing(f, meId, itemPeople));
  if (compact && travel.length === 0 && !onStops) return null;
  const stopsButton = onStops && (
    <Button variant="quiet" size="sm" onClick={onStops}>
      <MapPin /> Stops and dates
    </Button>
  );

  const seeEveryone = (
    <>
      <Button variant="quiet" size="sm" onClick={() => setEveryone(true)} disabled={travel.length === 0}>
        See everyone's
      </Button>
      <Dialog open={everyone} onClose={() => setEveryone(false)} title="Everyone's travel and lodging">
        {everyone && (
          <EveryonesTravel
            travel={travel}
            travelers={travelers}
            itemPeople={itemPeople}
            meId={meId}
            onOpen={(f) => {
              setEveryone(false);
              onOpen(f);
            }}
          />
        )}
      </Dialog>
    </>
  );

  if (compact && mine.length === 0) {
    return (
      <section className="surface mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-2" aria-labelledby="travel-title">
        <h2 id="travel-title" className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Luggage className="size-4 shrink-0 text-primary" />
          <span className="truncate">
            Travel and lodging <span className="font-normal text-muted-foreground">· {travel.length ? "none of yours yet" : "none yet"}</span>
          </span>
        </h2>
        <div className="flex flex-wrap gap-2">
          {travel.length > 0 && seeEveryone}
          {stopsButton}
        </div>
      </section>
    );
  }

  const today = new Date().toLocaleDateString("en-CA");
  const next = mine.find((f) => (f.end_day ?? f.day) >= today) ?? null;
  const shut = collapsible && !open;
  const summary = mine.length
    ? `${mine.length} of yours${next ? ` · next ${longDay(next.day)}: ${next.title}` : ""}`
    : travel.length
      ? "none of yours yet"
      : "none yet";

  return (
    <section className={`surface rounded-2xl ${shut ? "px-4 py-2" : "p-4"} ${compact || collapsible ? "mt-4" : ""}`} aria-labelledby="travel-title">
      {collapsible ? (
        <div className={`flex flex-wrap items-center justify-between gap-2 ${shut ? "" : "mb-2"}`}>
          <h2 id="travel-title" className="min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={open}
              aria-controls="travel-list"
              data-testid="travel-toggle"
              onClick={() => setOpen(!open)}
              className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-xl text-left"
            >
              <Luggage className="size-4 shrink-0 text-primary" />
              <span className={`min-w-0 truncate ${shut ? "text-sm font-semibold" : "font-display text-lg font-bold"}`}>
                Travel and lodging
                {shut && <span className="font-sans font-normal text-muted-foreground"> · {summary}</span>}
              </span>
              <ChevronDown aria-hidden className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
          </h2>
          {/* A phone keeps it to the one line; the buttons are a tap away, inside. */}
          {shut && !compact && (
            <div className="flex flex-wrap gap-2">
              {seeEveryone}
              {stopsButton}
            </div>
          )}
        </div>
      ) : (
        <h2 id="travel-title" className="mb-2 flex items-center gap-2 font-display text-lg font-bold">
          <Luggage className="size-4 text-primary" /> Travel and lodging
        </h2>
      )}
      {shut ? null : (
        <div id="travel-list">
          {mine.length ? (
            <ul className="mb-2 space-y-1">
              {mine.map((f) => {
                const Icon = KIND_ICON[f.kind];
                return (
                  <li key={f.id}>
                    <button type="button" onClick={() => onOpen(f)} className="flex w-full items-start gap-2 rounded-xl px-1 py-1.5 text-left text-sm hover:bg-white/30">
                      <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block font-medium">{f.title}</span>
                        <span className="block text-xs text-muted-foreground">{when(f)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mb-2 text-sm text-muted-foreground">No flight, car or stay of yours on the trip yet.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {seeEveryone}
            {stopsButton}
          </div>
        </div>
      )}
    </section>
  );
}

type EveryoneView = "person" | "plan";
const EVERYONE_VIEW_KEY = "triptab.everyone_view";

function readEveryoneView(): EveryoneView {
  try {
    return localStorage.getItem(EVERYONE_VIEW_KEY) === "plan" ? "plan" : "person";
  } catch {
    return "person";
  }
}

/**
 * Everyone's travel and lodging, two ways (Mike's 12/6 ask): By person, each traveler and their
 * flights and stays; or By plan, each flight and stay with initials for who's on it, so you can see
 * who's on the 6 PM flight and who still has nothing booked. The choice is remembered on this device.
 */
export function EveryonesTravel({
  travel,
  travelers,
  itemPeople,
  meId,
  onOpen,
  dark = true,
  without: withoutLabel = "No travel or lodging yet",
}: {
  /** False on a light card (the Logistics Transit page, 12/12); the dialog is dark. */
  dark?: boolean;
  /** The line naming who has none (the Transit page shows flights and transfers only). */
  without?: string;
  travel: Item[];
  travelers: Traveler[];
  itemPeople: ItemPerson[];
  meId: string | null;
  onOpen: (item: Item) => void;
}) {
  const [view, setViewState] = useState<EveryoneView>(readEveryoneView);
  const setView = (v: EveryoneView) => {
    setViewState(v);
    try {
      localStorage.setItem(EVERYONE_VIEW_KEY, v);
    } catch {
      // Private window or blocked storage: it just isn't remembered.
    }
  };
  // Dark in the dialog; light on a glass card (12/12).
  const tone = dark
    ? { card: "bg-white/5", hover: "hover:bg-white/10", text: "text-white", sub: "text-white/75", icon: "text-white/80" }
    : { card: "bg-tile", hover: "hover:bg-mist", text: "text-foreground", sub: "text-muted-foreground", icon: "text-primary" };
  const name = (t: Traveler) => (t.id === meId ? "You" : t.name);
  // You first, then the trip's order.
  const ordered = [...travelers].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0));
  const without = ordered.filter((t) => !travel.some((f) => isGoing(f, t.id, itemPeople)));

  return (
    <div className="space-y-3">
      <Segmented
        dark={dark}
        label="Show by"
        value={view}
        onChange={setView}
        options={[
          { value: "person", label: "By person" },
          { value: "plan", label: "By plan" },
        ]}
      />
      {view === "person" ? (
        <ul className="space-y-3" data-testid="everyone-by-person">
          {travelers.map((t) => {
            const theirs = travel.filter((f) => isGoing(f, t.id, itemPeople));
            return (
              <li key={t.id} className={`rounded-2xl ${tone.card} px-4 py-3 ${tone.text}`}>
                <p className="font-semibold">
                  {t.name}
                  {t.id === meId ? " (you)" : ""}
                </p>
                {theirs.length ? (
                  theirs.map((f) => (
                    <p key={f.id} className={`text-sm ${tone.sub}`}>
                      {when(f)}: {f.title}
                    </p>
                  ))
                ) : (
                  <p className={`text-sm italic ${tone.sub}`}>Nothing added yet</p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <>
          <ul className="space-y-3" data-testid="everyone-by-plan">
            {travel.map((f) => {
              const Icon = KIND_ICON[f.kind];
              const on = ordered.filter((t) => isGoing(f, t.id, itemPeople));
              const all = travelers.length > 1 && on.length === travelers.length;
              const label = on.length ? `On it: ${on.map(name).join(", ")}` : "Nobody on it yet";
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(f)}
                    className={`flex w-full items-start gap-3 rounded-2xl ${tone.card} px-4 py-3 text-left ${tone.text} ${tone.hover}`}
                  >
                    <Icon className={`mt-0.5 size-4 shrink-0 ${tone.icon}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold" data-testid="plan-title">
                        {f.title}
                      </span>
                      <span className={`block text-sm ${tone.sub}`}>{when(f)}</span>
                      <span className="mt-2 flex flex-wrap items-center gap-1.5" role="img" aria-label={label} title={label} data-testid="plan-people">
                        {on.length ? (
                          on.map((t) => (
                            <span
                              key={t.id}
                              title={name(t)}
                              className="grid size-7 place-items-center rounded-full bg-mist text-[11px] font-bold tracking-tight text-foreground"
                              style={{ background: personTone(travelers.findIndex((x) => x.id === t.id)) ?? undefined }}
                            >
                              {initials(t.name)}
                            </span>
                          ))
                        ) : (
                          <span className={`text-sm italic ${tone.sub}`}>Nobody on it yet</span>
                        )}
                        {on.length > 0 && travelers.length > 1 && (
                          <span className={`ml-1 text-xs ${tone.sub}`}>{all ? "Everyone" : `${on.length} of ${travelers.length}`}</span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {without.length > 0 && (
            <p className={`text-sm ${tone.sub}`} data-testid="everyone-without">
              {withoutLabel}: {without.map(name).join(", ")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

const TRAVEL_OPEN_KEY = "triptab.travel_open";

/** Whether this viewer last left Travel and lodging open; shut by default. */
function readTravelOpen(): boolean {
  try {
    return localStorage.getItem(TRAVEL_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}
