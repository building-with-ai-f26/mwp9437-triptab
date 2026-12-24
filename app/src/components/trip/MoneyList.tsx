import { useState } from "react";
import { Banknote, Receipt, type LucideIcon } from "lucide-react";
import type { ExpenseRow, Payment } from "../../lib/api";
import { dollars, longDay, type Item, type Traveler } from "../../lib/model";
import { filterLines, METHOD_LABEL, MONEY_KIND_SHORT, MONEY_KINDS, moneyLines, nameOf, paidByNames, yourPart, type MoneyKind, type MoneyLine } from "../../lib/moneyLines";
import { KIND_ICON } from "./Timeline";

/**
 * Every cost and payment on the trip in one list, by date, with a row that shows all of it, or just plans,
 * other expenses or payments (Mike's 11/19 review, after Splitwise). Each line says who paid and
 * what it means for you. On a phone it sits under the Money summary; on desktop it takes the main
 * column, so a trip with a hundred lines doesn't push the sidebar out of sight.
 */
export function MoneyList({
  id,
  expenses,
  payments,
  items,
  travelers,
  meId,
  myUserId,
  canEdit,
  onOpenPlan,
  onOpenExpense,
  onEditPayment,
}: {
  /** The heading's id, for the section's label. */
  id: string;
  expenses: ExpenseRow[];
  payments: Payment[] | null;
  items: Item[];
  travelers: Traveler[];
  meId: string | null;
  myUserId: string | null;
  canEdit: boolean;
  onOpenPlan: (item: Item) => void;
  onOpenExpense: (e: ExpenseRow) => void;
  /**
   * Tap a payment you recorded (or any, as an Owner) to change or delete it (Mike's 12/11 review).
   * No X on the row: it was too easy to delete by accident (Mike's 12/12 review).
   */
  onEditPayment: (p: Payment) => void;
}) {
  const [show, setShow] = useState<MoneyKind | "all">("all");
  const all = moneyLines(expenses, payments, meId);
  const shown = filterLines(all, new Set(show === "all" ? MONEY_KINDS : [show]));
  const name = (tid: string) => nameOf(travelers, tid, meId);
  const open = (l: MoneyLine) => {
    if (l.kind === "payments") return;
    if (l.kind === "expenses") return onOpenExpense(l.expense);
    const item = items.find((i) => i.id === l.expense.item_id);
    if (item) onOpenPlan(item);
  };

  return (
    <section className="surface rounded-2xl p-4 sm:p-5" aria-labelledby={id}>
      <h2 id={id} className="font-display text-lg font-bold">
        Every cost and payment
      </h2>
      <p className="mb-3 text-xs text-muted-foreground">By date. Tap a cost or payment to see or change it.</p>

      {/* One choice in one row (12/22): three filled pills read as buttons, and you couldn't tell which was on. */}
      {all.length > 0 && (
        <div className="mb-2 flex rounded-full bg-mist p-1" role="radiogroup" aria-label="Show">
          {(["all", ...MONEY_KINDS] as const).map((k) => {
            const on = show === k;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setShow(k)}
                className={`min-h-9 min-w-0 flex-auto whitespace-nowrap rounded-full px-2 text-sm transition-colors ${
                  on ? "bg-white font-bold text-foreground shadow-sm" : "font-medium text-foreground/80 hover:text-foreground"
                }`}
              >
                {k === "all" ? "All" : MONEY_KIND_SHORT[k]}{" "}
                <span className="tabular-nums">{k === "all" ? all.length : all.filter((l) => l.kind === k).length}</span>
              </button>
            );
          })}
        </div>
      )}

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing on the tab yet. Confirm a plan with its cost, or add an expense.</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">None of these yet.</p>
      ) : (
        <ul className="divide-y divide-foreground/10" data-testid="money-lines">
          {shown.map((l) => {
            const part = yourPart(l, meId);
            const tone = part.tone === "lent" ? "text-green-800" : part.tone === "borrowed" ? "text-red-700" : "text-muted-foreground";
            const when = l.day ? longDay(l.day) : "No particular day";
            if (l.kind === "payments") {
              const p = l.payment;
              // Someone it names can open it too, to take it back if it's wrong (12/24).
              const canChange = canEdit || (myUserId != null && p.created_by === myUserId);
              const named = meId != null && (p.from_traveler === meId || p.to_traveler === meId);
              const paymentBody = (
                <>
                    <LineIcon Icon={Banknote} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {name(p.from_traveler)} paid {name(p.to_traveler) === "You" ? "you" : name(p.to_traveler)}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {when} · {METHOD_LABEL[p.method]}
                        {p.note ? ` · ${p.note}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">{dollars(l.cents)}</span>
                      <span className={`block text-xs ${tone}`}>{part.text}</span>
                    </span>
                </>
              );
              return (
                <li key={l.id} className="flex items-center gap-3 py-2.5 text-sm" data-testid="payment" data-kind="payments">
                  {canChange || named ? (
                    <button
                      type="button"
                      onClick={() => onEditPayment(p)}
                      aria-label={`${canChange ? "Edit" : "Open"} the ${dollars(p.amount_cents)} payment from ${name(p.from_traveler)}`}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left hover:bg-foreground/[0.03]"
                    >
                      {paymentBody}
                    </button>
                  ) : (
                    paymentBody
                  )}
                </li>
              );
            }
            const item = l.kind === "plans" ? items.find((i) => i.id === l.expense.item_id) : undefined;
            const Icon = item ? KIND_ICON[item.kind] : Receipt;
            return (
              <li key={l.id} data-kind={l.kind}>
                <button type="button" onClick={() => open(l)} className="flex w-full items-center gap-3 rounded-xl py-2.5 text-left text-sm hover:bg-foreground/[0.03]">
                  <LineIcon Icon={Icon} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{l.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {when} · {paidByNames(l.expense, travelers, meId)} paid
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums">{l.expense.with_points && !l.cents ? "Points" : dollars(l.cents)}</span>
                    <span className={`block text-xs ${tone}`}>{part.text}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LineIcon({ Icon }: { Icon: LucideIcon }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10" aria-hidden>
      <Icon className="size-4 text-gold-dark" />
    </span>
  );
}
