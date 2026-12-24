import { useState } from "react";
import { CalendarClock, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, DarkField, Segmented } from "../ui";
import { CurrencySelect } from "./Currency";
import { dollars, type Item, type Traveler } from "../../lib/model";
import { parseDollars, toCents } from "../../lib/money";
import { foreignLabel, toUsdCents } from "../../lib/rates";
import { useUsdRate } from "../../lib/useUsdRate";
import { balanceOf, shortDate, summarize, type LoggedAs, type PlanPayment, type Priced } from "../../lib/schedule";

export interface NewPayment {
  /** In `currency`'s cents, as written on the booking. */
  amount: number;
  currency: string;
  /** Paid: the day it was paid; not yet: the day it's due. */
  due_day: string | null;
  paid: boolean;
  paid_by: string;
  /** Paid in another currency: what the card charged, in US cents, when it's known. */
  charged_cents: number | null;
}

/** "EUR 4,436.25" or "$2,768.65". */
const asWritten = (currency: string, cents: number) => (currency === "USD" ? dollars(cents) : foreignLabel(currency, cents));

/**
 * T7 (Mike's 11/23 ski trip test, C63), reworked from his 11/29 review of the chalet: a plan's payment
 * schedule, for a deposit now and the rest later. Each payment is paid (on a day, and in another
 * currency with what the card charged) or still to pay (due on a day, and in another currency an
 * estimate at today's rate until it's paid). What's left of the plan's price is offered as the next
 * payment. The plan's bill is what's been paid; the rest is "coming up". Owners change it.
 */
export function PaymentSchedule({
  item,
  rows,
  price,
  travelers,
  meId,
  canEdit,
  logged = null,
  onAdd,
  onEdit,
  onPaid,
  onRemove,
}: {
  item: Item;
  rows: PlanPayment[];
  /** The plan's whole price as written (planPrice), to offer what's left. */
  price: Priced | null;
  travelers: Traveler[];
  meId: string | null;
  canEdit: boolean;
  /** A cost logged on the plan before any payment, in cents: the first payment says how it fits. */
  logged?: number | null;
  onAdd: (p: NewPayment, as?: LoggedAs) => Promise<void>;
  onEdit: (row: PlanPayment, p: NewPayment) => Promise<void>;
  onPaid: (row: PlanPayment, paid: boolean, chargedCents?: number | null) => Promise<void>;
  onRemove: (row: PlanPayment) => Promise<void>;
}) {
  /** "new", a payment's id being edited, or a payment's id being marked paid (asking what the card charged). */
  // An edit may start in another currency: a dollars-only payment on a euro booking, getting its euro amount.
  const [open, setOpen] = useState<
    { mode: "add"; preset?: Partial<NewPayment> } | { mode: "edit"; id: string; currency?: string } | { mode: "pay"; id: string } | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = summarize(rows);
  const balance = balanceOf(price, rows, item.est_cents);
  const name = (id: string) => (id === meId ? "you" : (travelers.find((t) => t.id === id)?.name ?? "someone"));
  const defaultPayer = rows[rows.length - 1]?.paid_by ?? meId ?? travelers[0]?.id ?? "";

  if (!canEdit && rows.length === 0) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setOpen(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <div className="space-y-2 rounded-2xl bg-white/5 p-3" data-testid="payment-schedule">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <CalendarClock className="size-4" /> Payment schedule
        </p>
        {rows.length > 0 && (
          <p className="text-sm text-white/70" data-testid="schedule-summary">
            {s.allPaid ? `All ${s.count} paid, ${dollars(s.totalCents)} in all` : `${s.paidCount} of ${s.count} paid, about ${dollars(s.dueCents)} to come`}
          </p>
        )}
      </div>
      {rows.length === 0 && (
        <p className="text-xs text-white/70">Paying in parts, like a deposit now and the rest later? Add each payment: the ones made, and the ones still to come with when they're due.</p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-white/10 rounded-xl border border-white/10" data-testid="schedule-rows">
          {rows.map((r, i) => {
            const foreign = r.currency && r.foreign_cents != null ? { currency: r.currency, cents: r.foreign_cents } : null;
            const when = r.paid ? `Paid${r.paid_on ? ` ${shortDate(r.paid_on)}` : ""}` : r.due_day ? `Due ${shortDate(r.due_day)}` : "To pay, no date yet";
            return (
              <li key={r.id} className="px-3 py-2 text-sm text-white">
                <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">
                      Payment {i + 1} · {when}
                    </span>
                    {!r.paid && foreign && <span className="ml-2 rounded-full border border-dashed border-white/40 px-2 py-0.5 text-2xs text-white/80">estimate</span>}
                    <span className="block" data-testid="payment-amount">
                      {foreign ? asWritten(foreign.currency, foreign.cents) : dollars(r.amount_cents)}
                      {foreign && (
                        <span className="text-white/70">{r.paid ? ` · card charged ${dollars(r.amount_cents)}` : ` · about ${dollars(r.amount_cents)}`}</span>
                      )}
                    </span>
                    <span className="block text-xs text-white/60">{r.paid ? `Paid by ${name(r.paid_by)}` : name(r.paid_by) === "you" ? "You pay" : `${name(r.paid_by)} pays`}</span>
                  </span>
                  {canEdit ? (
                    <span className="flex items-center gap-1">
                      <label className="flex min-h-9 items-center gap-2 pr-1 text-xs">
                        <input
                          type="checkbox"
                          className="size-5 accent-[#8c7054]"
                          checked={r.paid}
                          disabled={busy}
                          onChange={(e) => {
                            // Paid in another currency: ask what the card charged first.
                            if (e.target.checked && foreign) setOpen({ mode: "pay", id: r.id });
                            else run(() => onPaid(r, e.target.checked));
                          }}
                          aria-label={`Payment ${i + 1} paid`}
                        />
                        Paid
                      </label>
                      <button
                        type="button"
                        className="grid size-9 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
                        aria-label={`Edit payment ${i + 1}`}
                        disabled={busy}
                        onClick={() => setOpen({ mode: "edit", id: r.id })}
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        className="grid size-9 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
                        aria-label={`Remove payment ${i + 1}`}
                        disabled={busy}
                        onClick={() => run(() => onRemove(r))}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </span>
                  ) : (
                    r.paid && <Check className="size-4 text-green-200" aria-label="Paid" />
                  )}
                </div>
                {open?.mode === "pay" && open.id === r.id && foreign && (
                  <ChargedPrompt
                    estimate={r.amount_cents}
                    label={asWritten(foreign.currency, foreign.cents)}
                    busy={busy}
                    onCancel={() => setOpen(null)}
                    onSave={(cents) => run(() => onPaid(r, true, cents))}
                  />
                )}
                {open?.mode === "edit" && open.id === r.id && (
                  <PaymentForm
                    initial={
                      open.currency && !foreign
                        ? // Its amount on the booking is the one to type; what it cost in dollars is what the card charged.
                          { amount: null, currency: open.currency, due_day: r.paid ? r.paid_on : r.due_day, paid: r.paid, paid_by: r.paid_by, charged_cents: r.paid ? r.amount_cents : null }
                        : {
                            amount: foreign ? foreign.cents : r.amount_cents,
                            currency: foreign ? foreign.currency : "USD",
                            due_day: r.paid ? r.paid_on : r.due_day,
                            paid: r.paid,
                            paid_by: r.paid_by,
                            charged_cents: r.paid && foreign ? r.amount_cents : null,
                          }
                    }
                    autoFocus={Boolean(open.currency && !foreign)}
                    travelers={travelers}
                    meId={meId}
                    busy={busy}
                    submit="Save payment"
                    onCancel={() => setOpen(null)}
                    onSave={(p) => run(() => onEdit(r, p))}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canEdit && !open && (
        <div className="flex flex-wrap items-center gap-2">
          {balance.kind === "left" && (
            <Button
              type="button"
              size="sm"
              onClick={() => setOpen({ mode: "add", preset: { amount: balance.cents, currency: balance.currency, paid: false } })}
              data-testid="add-rest"
            >
              <Plus /> Add the rest: {asWritten(balance.currency, balance.cents)}
            </Button>
          )}
          <Button type="button" size="sm" variant="light" onClick={() => setOpen({ mode: "add", preset: { currency: price?.currency } })}>
            <Plus /> Add a payment
          </Button>
        </div>
      )}
      {canEdit && !open && balance.kind === "unknown" && (
        <div className="space-y-2 rounded-xl bg-white/5 p-3" data-testid="balance-unknown">
          <p className="text-xs text-white/70">
            This booking is priced in {balance.currency}. Add payment {balance.position + 1}'s {balance.currency} amount and TripTab works out what's left to pay.
          </p>
          <Button
            type="button"
            size="sm"
            variant="light"
            onClick={() => {
              const row = rows[balance.position];
              if (row) setOpen({ mode: "edit", id: row.id, currency: balance.currency });
            }}
            data-testid="add-foreign-amount"
          >
            <Pencil /> Add payment {balance.position + 1}'s {balance.currency} amount
          </Button>
        </div>
      )}
      {canEdit && open?.mode === "add" && (
        <PaymentForm
          initial={{
            amount: open.preset?.amount ?? null,
            currency: open.preset?.currency ?? "USD",
            due_day: null,
            paid: open.preset?.paid ?? rows.length === 0,
            paid_by: defaultPayer,
            charged_cents: null,
          }}
          travelers={travelers}
          meId={meId}
          busy={busy}
          submit="Add payment"
          logged={logged}
          onCancel={() => setOpen(null)}
          onSave={(p, as) => run(() => onAdd(p, as))}
        />
      )}
      {rows.length > 0 && !s.allPaid && (
        <p className="text-xs text-white/60">
          {item.title} counts as {dollars(s.paidCents)} paid so far; the rest shows as coming up in Money until it's paid. Each payment still to pay with a date is
          on its payer's Actions list.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </div>
  );
}

/** Typed dollars as cents, or NaN; empty is null. */
const typedCents = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = parseDollars(v);
  return Number.isNaN(n) ? NaN : toCents(n);
};
const centsText = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));

/** Adding or editing one payment: paid or still to pay, the amount as written, the day, who pays. */
function PaymentForm({
  initial,
  autoFocus = false,
  travelers,
  meId,
  busy,
  submit,
  logged = null,
  onCancel,
  onSave,
}: {
  initial: Omit<NewPayment, "amount"> & { amount: number | null };
  /** Start in the amount: the one thing left to type. */
  autoFocus?: boolean;
  travelers: Traveler[];
  meId: string | null;
  busy: boolean;
  submit: string;
  logged?: number | null;
  onCancel: () => void;
  onSave: (p: NewPayment, as?: LoggedAs) => void;
}) {
  const [paid, setPaid] = useState(initial.paid);
  const [amount, setAmount] = useState(centsText(initial.amount));
  const [currency, setCurrency] = useState(initial.currency);
  const [day, setDay] = useState(initial.due_day ?? "");
  const [payer, setPayer] = useState(initial.paid_by);
  const [charged, setCharged] = useState(centsText(initial.charged_cents));
  const asks = logged != null && logged > 0;
  const [as, setAs] = useState<LoggedAs>("part");
  const rate = useUsdRate(currency);
  const cents = typedCents(amount);
  const chargedCents = typedCents(charged);
  const foreign = currency !== "USD";
  const about = foreign && rate && cents != null && !Number.isNaN(cents) ? toUsdCents(cents, rate.rate) : null;
  const ok = cents != null && !Number.isNaN(cents) && cents > 0 && Boolean(payer) && !(chargedCents != null && (Number.isNaN(chargedCents) || chargedCents <= 0));

  return (
    <div role="group" aria-label={submit === "Add payment" ? "New payment" : "Edit payment"} className="mt-2 space-y-2 rounded-xl bg-white/5 p-3" data-testid="payment-form">
      <Segmented
        label="This payment is"
        value={paid ? "paid" : "due"}
        onChange={(v) => setPaid(v === "paid")}
        options={[
          { value: "paid", label: "Already paid" },
          { value: "due", label: "Still to pay" },
        ]}
      />
      {asks && (
        <div data-testid="logged-as">
          <p className="mb-1 text-xs text-white/70">{dollars(logged!)} is already logged on this plan. This payment is:</p>
          <Segmented
            label="How this payment fits the cost already logged"
            value={as}
            onChange={setAs}
            options={[
              { value: "part", label: "Part of it" },
              { value: "extra", label: "On top of it" },
            ]}
          />
        </div>
      )}
      <DarkField label={foreign && !paid ? "Amount on the booking (estimate)" : "Amount on the booking"}>
        <span className="flex gap-2">
          <input
            className="field-dark min-w-0 flex-1"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={foreign ? currency : "$"}
            aria-label="Payment amount"
            autoFocus={autoFocus}
          />
          <CurrencySelect value={currency} onChange={setCurrency} label="Payment currency" />
        </span>
        {foreign && !paid && about != null && (
          <span className="mt-1 block text-xs text-white/70" data-testid="payment-about">
            About {dollars(about)} at today's rate. Until it's paid that's the estimate; when it hits your card, check Paid and enter what was charged.
          </span>
        )}
      </DarkField>
      {foreign && paid && (
        <DarkField label="What your card charged, in USD (optional)">
          <input
            className="field-dark"
            inputMode="decimal"
            value={charged}
            onChange={(e) => setCharged(e.target.value)}
            placeholder={about != null ? centsText(about) : "$"}
            aria-label="Card charged"
          />
          <span className="mt-1 block text-xs text-white/60">Leave it empty and today's rate stands in until you add it.</span>
        </DarkField>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <DarkField label={paid ? "Paid on" : "Due on (optional)"}>
          <input type="date" className="field-dark" value={day} onChange={(e) => setDay(e.target.value)} aria-label={paid ? "Paid on" : "Due on"} />
        </DarkField>
        <DarkField label="Who pays">
          <select className="field-dark" value={payer} onChange={(e) => setPayer(e.target.value)} aria-label="Who pays this payment">
            {travelers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.id === meId ? " (you)" : ""}
              </option>
            ))}
          </select>
        </DarkField>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="light" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || !ok}
          onClick={() =>
            onSave(
              {
                amount: cents as number,
                currency,
                due_day: day || null,
                paid,
                paid_by: payer,
                charged_cents: paid && foreign && chargedCents != null && !Number.isNaN(chargedCents) ? chargedCents : null,
              },
              asks ? as : undefined,
            )
          }
        >
          <Check /> {submit}
        </Button>
      </div>
    </div>
  );
}

/** Marking a payment in another currency paid: what did the card charge? The estimate to start. */
function ChargedPrompt({ estimate, label, busy, onCancel, onSave }: { estimate: number; label: string; busy: boolean; onCancel: () => void; onSave: (cents: number) => void }) {
  const [v, setV] = useState(centsText(estimate));
  const c = typedCents(v);
  return (
    <div role="group" aria-label="Mark paid" className="mt-2 space-y-2 rounded-xl bg-white/5 p-3">
      <DarkField label={`What did your card charge for ${label}? (USD)`}>
        <input className="field-dark" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} aria-label="Card charged" />
      </DarkField>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="light" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={busy || c == null || Number.isNaN(c) || c <= 0} onClick={() => onSave(c as number)}>
          <Check /> Mark paid
        </Button>
      </div>
    </div>
  );
}
