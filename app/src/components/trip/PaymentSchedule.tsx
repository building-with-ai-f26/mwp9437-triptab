import { useState } from "react";
import { CalendarClock, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, DarkField, Segmented } from "../ui";
import { CurrencySelect } from "./Currency";
import { dollars, type Item, type Traveler } from "../../lib/model";
import { foreignLabel, toUsdCents } from "../../lib/rates";
import { useUsdRate } from "../../lib/useUsdRate";
import {
  balanceOf,
  loggedRemainder,
  readPayment,
  shortDate,
  summarize,
  typedCents,
  type LoggedAs,
  type NewPayment,
  type PaymentDraft,
  type PlanPayment,
  type Priced,
} from "../../lib/schedule";

/** The plan's cost, logged as one bill before any payment was added. */
export interface LoggedCost {
  cents: number;
  /** Who paid it, by name, or "you". */
  payer: string;
}

/** "EUR 4,436.25" or "$2,768.65". */
const asWritten = (currency: string, cents: number) => (currency === "USD" ? dollars(cents) : foreignLabel(currency, cents));

/**
 * T7 (Mike's 11/23 ski trip test, C63), reworked from his 11/29 review of the chalet: a plan's payment
 * schedule, for a deposit now and the rest later. Each payment is paid (on a day, and in another
 * currency with what the card charged) or still to pay (due on a day, and in another currency an
 * estimate at today's rate until it's paid). What's left of the plan's price is offered as the next
 * payment. The plan's bill is what's been paid; the rest is "coming up". Owners change it.
 *
 * Also for several people each picking up a check on one plan (Mike's ask, 12/23): every payment has
 * its own payer, and each gets credit for theirs. On the plan as you read it (brief) an Owner can add
 * a payment and tick one paid; changing or removing one is under Edit.
 */
export function PaymentSchedule({
  item,
  rows,
  price,
  travelers,
  meId,
  canEdit,
  brief = false,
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
  /** On the read view: no pencil or bin. */
  brief?: boolean;
  /** Its cost is logged and it has no payments yet. */
  logged?: LoggedCost | null;
  /** `as`: how the first payment fits a cost already logged. */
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
    <div className="mt-3 space-y-2 rounded-2xl bg-white/5 p-3" data-testid="payment-schedule">
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          <CalendarClock className="size-4" /> Payments
        </p>
        {rows.length > 0 && (
          <p className="text-sm text-white/70" data-testid="schedule-summary">
            {s.allPaid ? `All ${s.count} paid, ${dollars(s.totalCents)} in all` : `${s.paidCount} of ${s.count} paid, about ${dollars(s.dueCents)} to come`}
          </p>
        )}
      </div>
      {rows.length === 0 && (
        <p className="text-sm text-white/70">Paying in parts, or did a few people each pick up a check? Add each payment and who paid it.</p>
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
                      {!brief && (
                      <>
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
                      </>
                      )}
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
      {canEdit && !brief && !open && balance.kind === "unknown" && (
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
          logged={rows.length === 0 ? logged : null}
          travelers={travelers}
          meId={meId}
          busy={busy}
          submit="Add payment"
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

const centsText = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));

/** One payment's fields: paid or still to pay, the amount as written, the day, who pays. */
export function PaymentFields({
  value,
  onChange,
  autoFocus = false,
  travelers,
  meId,
}: {
  value: PaymentDraft;
  onChange: (v: PaymentDraft) => void;
  /** Start in the amount: the one thing left to type. */
  autoFocus?: boolean;
  travelers: Traveler[];
  meId: string | null;
}) {
  const { paid, amount, currency, day, payer, charged } = value;
  const set = (patch: Partial<PaymentDraft>) => onChange({ ...value, ...patch });
  const rate = useUsdRate(currency);
  const cents = typedCents(amount);
  const foreign = currency !== "USD";
  const about = foreign && rate && cents != null && !Number.isNaN(cents) ? toUsdCents(cents, rate.rate) : null;
  return (
    <>
      <Segmented
        label="This payment is"
        value={paid ? "paid" : "due"}
        onChange={(v) => set({ paid: v === "paid" })}
        options={[
          { value: "paid", label: "Already paid" },
          { value: "due", label: "Still to pay" },
        ]}
      />
      <DarkField label={foreign && !paid ? "Amount (estimate)" : "Amount"}>
        <span className="flex gap-2">
          <input
            className="field-dark min-w-0 flex-1"
            inputMode="decimal"
            value={amount}
            onChange={(e) => set({ amount: e.target.value })}
            placeholder={foreign ? currency : "$"}
            aria-label="Payment amount"
            autoFocus={autoFocus}
          />
          <CurrencySelect value={currency} onChange={(c) => set({ currency: c })} label="Payment currency" />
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
            onChange={(e) => set({ charged: e.target.value })}
            placeholder={about != null ? centsText(about) : "$"}
            aria-label="Card charged"
          />
          <span className="mt-1 block text-xs text-white/60">Leave it empty and today's rate stands in until you add it.</span>
        </DarkField>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <DarkField label={paid ? "Paid by" : "Who pays"}>
          <select className="field-dark" value={payer} onChange={(e) => set({ payer: e.target.value })} aria-label="Who pays this payment">
            {travelers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.id === meId ? " (you)" : ""}
              </option>
            ))}
          </select>
        </DarkField>
        <DarkField label={paid ? "Paid on (optional)" : "Due on (optional)"}>
          <input type="date" className="field-dark" value={day} onChange={(e) => set({ day: e.target.value })} aria-label={paid ? "Paid on" : "Due on"} />
        </DarkField>
      </div>
    </>
  );
}

/** Adding or editing one payment. */
function PaymentForm({
  initial,
  logged = null,
  autoFocus = false,
  travelers,
  meId,
  busy,
  submit,
  onCancel,
  onSave,
}: {
  initial: Omit<NewPayment, "amount"> & { amount: number | null };
  /** The plan's cost is already logged as one bill, with no payments yet: say how this one fits it, so its total never moves unasked. */
  logged?: LoggedCost | null;
  autoFocus?: boolean;
  travelers: Traveler[];
  meId: string | null;
  busy: boolean;
  submit: string;
  onCancel: () => void;
  onSave: (p: NewPayment, as?: LoggedAs) => void;
}) {
  const [draft, setDraft] = useState<PaymentDraft>({
    paid: initial.paid,
    amount: centsText(initial.amount),
    currency: initial.currency,
    day: initial.due_day ?? "",
    payer: initial.paid_by,
    charged: centsText(initial.charged_cents),
  });
  const [as, setAs] = useState<LoggedAs | null>(null);
  const rate = useUsdRate(draft.currency);
  const payment = readPayment(draft);
  // This payment in dollars, to say what it does to a total that's already logged.
  const usd = !payment
    ? null
    : (payment.charged_cents ?? (payment.currency === "USD" ? payment.amount : rate ? toUsdCents(payment.amount, rate.rate) : null));
  const rest = logged && as && usd != null ? loggedRemainder(logged.cents, usd, as) : null;
  const fits = !logged || (as != null && usd != null && rest != null);

  return (
    <div role="group" aria-label={submit === "Add payment" ? "New payment" : "Edit payment"} className="mt-2 space-y-2 rounded-xl bg-white/5 p-3" data-testid="payment-form">
      <PaymentFields value={draft} onChange={setDraft} autoFocus={autoFocus} travelers={travelers} meId={meId} />
      {logged && (
        <div className="rounded-xl border border-white/15 p-3" data-testid="logged-already">
          <p className="mb-2 text-sm font-semibold text-white">
            {dollars(logged.cents)} is already logged, paid by {logged.payer}. This payment is:
          </p>
          <Segmented
            label="How this fits the cost already logged"
            value={as ?? ("" as LoggedAs)}
            onChange={setAs}
            options={[
              { value: "part", label: `Part of the ${dollars(logged.cents)}` },
              { value: "extra", label: "On top of it" },
            ]}
          />
          {as && usd != null && (
            <p className="mt-2 text-sm text-white/80" role="status" data-testid="logged-result">
              {rest == null
                ? `That's as much as the ${dollars(logged.cents)} already logged, or more. Enter a smaller amount, or pick On top of it.`
                : as === "part"
                  ? `The total stays ${dollars(logged.cents)}: ${dollars(rest)} paid by ${logged.payer}, and this ${dollars(usd)}${draft.paid ? "" : " still to pay"}.`
                  : `The total goes from ${dollars(logged.cents)} to ${dollars(logged.cents + usd)}${draft.paid ? "" : `, with this ${dollars(usd)} still to pay`}.`}
            </p>
          )}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="light" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={busy || !payment || !fits} onClick={() => payment && onSave(payment, as ?? undefined)}>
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
