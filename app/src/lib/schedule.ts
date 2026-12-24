/**
 * T7 (Mike's 11/23 ski trip test, C63): a payment schedule on a plan, for deposits and installments.
 * Several payments, each with an amount, a due date, paid or not, and who pays. The plan's one bill
 * is the sum of the payments marked paid; unpaid ones are "coming up" and stay out of every balance.
 * Pure functions, tested offline (schedule.test.ts).
 */
import { longDay } from "./model";
import { parseDollars, toCents } from "./money";
import { splitByWeight, type SplitMode } from "./split";

export interface PlanPayment {
  id: string;
  trip_id: string;
  item_id: string;
  position: number;
  /** Dollars: as paid, or an estimate at the day's rate while a foreign payment is still to come. */
  amount_cents: number;
  currency: string | null;
  foreign_cents: number | null;
  due_day: string | null;
  paid: boolean;
  paid_on: string | null;
  paid_by: string;
  action_id: string | null;
  created_at?: string;
}

type Row = Pick<PlanPayment, "amount_cents" | "paid" | "due_day" | "position">;

export interface ScheduleSummary {
  count: number;
  paidCount: number;
  /** Paid so far, in cents: the plan's bill. */
  paidCents: number;
  /** Still to pay, in cents. */
  dueCents: number;
  totalCents: number;
  allPaid: boolean;
  /** The soonest unpaid due date, if any. */
  nextDue: string | null;
}

export function summarize(rows: Row[]): ScheduleSummary {
  const paid = rows.filter((r) => r.paid);
  const unpaid = rows.filter((r) => !r.paid);
  const paidCents = paid.reduce((n, r) => n + r.amount_cents, 0);
  const dueCents = unpaid.reduce((n, r) => n + r.amount_cents, 0);
  const dues = unpaid.map((r) => r.due_day).filter((d): d is string => Boolean(d)).sort();
  return {
    count: rows.length,
    paidCount: paid.length,
    paidCents,
    dueCents,
    totalCents: paidCents + dueCents,
    allPaid: rows.length > 0 && unpaid.length === 0,
    nextDue: dues[0] ?? null,
  };
}

/** "1 of 2 paid · next due Dec 11", or "All 2 paid". Null for a plan with no schedule. */
export function scheduleLabel(rows: Row[]): string | null {
  // No schedule, or one payment already made: the plan reads like any other paid plan.
  if (rows.length === 0 || (rows.length === 1 && rows[0].paid)) return null;
  const s = summarize(rows);
  if (s.allPaid) return `All ${s.count} paid`;
  const next = s.nextDue ? ` · next due ${shortDate(s.nextDue)}` : "";
  return `${s.paidCount} of ${s.count} paid${next}`;
}

/** "Dec 11" from "2026-12-11". */
export function shortDate(day: string): string {
  return longDay(day).replace(/^[A-Za-z]{3}, /, "");
}

/** The to-do for an unpaid payment: "Pay Chalet: payment 2". */
export const paymentTodoTitle = (planTitle: string, position: number): string => `Pay ${planTitle.trim()}: payment ${position + 1}`;

/**
 * Each person's share of a bill of `total` cents, split evenly among `ids` (whole cents, the first
 * people take any leftover cent), as the shares confirm_item takes.
 */
export function evenShares(total: number, ids: string[]): { traveler_id: string; amount_cents: number }[] {
  if (ids.length === 0) return [];
  const base = Math.floor(total / ids.length);
  let left = total - base * ids.length;
  return ids.map((id) => {
    const extra = left > 0 ? 1 : 0;
    left -= extra;
    return { traveler_id: id, amount_cents: base + extra };
  });
}

/** What a payment reads as in the schedule: "€1,000 paid Nov 18" or "€2,000 due Dec 11". */
export function paymentLine(p: Pick<PlanPayment, "amount_cents" | "currency" | "foreign_cents" | "paid" | "paid_on" | "due_day">, money: (cents: number) => string, foreign: (currency: string, cents: number) => string): string {
  const amount = p.currency && p.foreign_cents != null ? foreign(p.currency, p.foreign_cents) : money(p.amount_cents);
  if (p.paid) return `${amount} paid${p.paid_on ? ` ${shortDate(p.paid_on)}` : ""}`;
  return `${amount} ${p.due_day ? `due ${shortDate(p.due_day)}` : "to pay"}`;
}

/** A price as written on the booking: its currency and amount in that currency's cents. */
export interface Priced {
  currency: string;
  cents: number;
}

/**
 * A plan's whole price as written (Mike's 11/29 review): the converted estimate's "Priced EUR 6,947.50"
 * line in its notes when there is one, else its estimate in dollars. Null when it has neither.
 */
export function planPrice(item: { notes: string | null; est_cents: number | null }): Priced | null {
  const m = (item.notes ?? "").match(/^Priced ([A-Z]{3}) ([\d,]+(?:\.\d{1,2})?):/m);
  if (m) return { currency: m[1], cents: Math.round(Number(m[2].replace(/,/g, "")) * 100) };
  return item.est_cents != null && item.est_cents > 0 ? { currency: "USD", cents: item.est_cents } : null;
}

/** A payment's amount in a currency: as written on the booking, or its dollars; null if it isn't in that currency. */
export function amountIn(row: Pick<PlanPayment, "amount_cents" | "currency" | "foreign_cents">, currency: string): number | null {
  if (row.currency && row.foreign_cents != null) return row.currency === currency ? row.foreign_cents : null;
  return currency === "USD" ? row.amount_cents : null;
}

export type Balance =
  | { kind: "left"; currency: string; cents: number }
  | { kind: "covered" }
  /** A payment has no amount in the price's currency (paid in dollars on a euro booking): position of the first. */
  | { kind: "unknown"; currency: string; position: number }
  | { kind: "none" };

/**
 * What's left to schedule on a plan: its price as written less every payment already on its schedule,
 * in the price's currency. A payment logged only in dollars on a booking priced in euros can't be taken
 * off, so the balance is unknown until that payment's euro amount is added.
 */
export function balanceOf(
  price: Priced | null,
  rows: Pick<PlanPayment, "amount_cents" | "currency" | "foreign_cents" | "paid">[],
  /** The whole price's estimate in dollars (the plan's est_cents), to tell a finished schedule from a deposit. */
  estUsdCents: number | null = null,
): Balance {
  if (!price || rows.length === 0) return { kind: "none" };
  let sum = 0;
  for (const [i, r] of rows.entries()) {
    const a = amountIn(r, price.currency);
    if (a == null) {
      // Every payment made, in dollars, and they come to about the whole price (Mike's 12/11 chalet: both
      // paid, neither with its euro amount): it's paid off, so there's nothing left to work out. Exchange
      // rates move, so within a tenth of the estimate counts.
      const paidUsd = rows.reduce((n, x) => n + x.amount_cents, 0);
      if (rows.every((x) => x.paid) && estUsdCents != null && estUsdCents > 0 && paidUsd >= estUsdCents * 0.9) return { kind: "covered" };
      return { kind: "unknown", currency: price.currency, position: i };
    }
    sum += a;
  }
  const left = price.cents - sum;
  // A cent or two of rounding is no balance.
  return left > 2 ? { kind: "left", currency: price.currency, cents: left } : { kind: "covered" };
}

/** What a finished plan cost: its bill in dollars, and as written on the booking when that's known. */
export interface PaidTotal {
  cents: number;
  /** The whole bill in the booking's currency, when every part of it has that amount. */
  foreign: Priced | null;
  /** Payments on its schedule; 0 for a plan paid in one go. */
  parts: number;
}

/**
 * A plan that's fully paid (Mike's 12/11 review of the chalet: both payments made, yet it still read
 * "Estimated total"): its bill, once there's one and nothing on its schedule is still to pay. Null while
 * any payment is still to come, or some of the price isn't on the schedule yet, so the estimate keeps
 * showing then.
 */
export function paidInAll(
  bill: { total_cents: number; currency?: string | null; foreign_cents?: number | null } | null | undefined,
  rows: Pick<PlanPayment, "paid" | "currency" | "foreign_cents">[],
  /** What's left of the booking's price (balanceOf): a deposit with the rest not yet scheduled isn't paid off. */
  balance: Balance = { kind: "none" },
): PaidTotal | null {
  if (!bill) return null;
  if (rows.some((r) => !r.paid)) return null;
  if (balance.kind === "left" || balance.kind === "unknown") return null;
  let foreign: Priced | null = bill.currency && bill.currency !== "USD" && bill.foreign_cents != null ? { currency: bill.currency, cents: bill.foreign_cents } : null;
  const cur = rows[0]?.currency;
  if (!foreign && cur && cur !== "USD" && rows.every((r) => r.currency === cur && r.foreign_cents != null)) {
    foreign = { currency: cur, cents: rows.reduce((n, r) => n + (r.foreign_cents ?? 0), 0) };
  }
  return { cents: bill.total_cents, foreign, parts: rows.length };
}

export interface ImportedPayment {
  amount_cents: number;
  due_day: string | null;
  paid: boolean;
}

export type ScheduleMergeStep =
  /** A payment already on the plan, given the booking's currency and amount; its dollars stay as they are. */
  | { op: "label"; id: string; currency: string; foreign_cents: number }
  /** A payment the plan doesn't have yet. `dollars` is a paid one's known charge (the plan's bill), if any. */
  | { op: "add"; position: number; payment: ImportedPayment; dollars: number | null };

/**
 * A booking's payment schedule, imported onto a plan already on the trip (Mike's 11/29 review: the
 * chalet's euro deposit and balance, forwarded after the plan was made). Payments line up in order:
 * one the plan already has keeps its dollars (what the card charged) and gains the booking's amount if
 * it was only in dollars; the rest are added. A plan with a bill and no schedule yet: its bill is what
 * the first paid payment charged, when it's the only paid one.
 */
export function mergeSchedule(
  existing: Pick<PlanPayment, "id" | "position" | "currency" | "foreign_cents">[],
  incoming: ImportedPayment[],
  currency: string,
  billCents: number | null,
): ScheduleMergeStep[] {
  const have = [...existing].sort((a, b) => a.position - b.position);
  const steps: ScheduleMergeStep[] = [];
  const onlyPaid = incoming.filter((p) => p.paid).length === 1;
  const nextPos = have.length ? Math.max(...have.map((r) => r.position)) + 1 : 0;
  incoming.forEach((p, i) => {
    const row = have[i];
    if (row) {
      if (currency !== "USD" && !row.currency) steps.push({ op: "label", id: row.id, currency, foreign_cents: p.amount_cents });
      return;
    }
    const dollars = have.length === 0 && p.paid && onlyPaid && billCents != null && billCents > 0 ? billCents : null;
    steps.push({ op: "add", position: nextPos + (i - have.length), payment: p, dollars });
  });
  return steps;
}

// ---------- Several people paying on one plan (Mike's ask, 12/23) ----------

/** Who paid what toward a plan's one bill. */
export interface Payer {
  traveler_id: string;
  amount_cents: number;
}

/**
 * Who gets credit for a bill: each person who made a paid payment, for what they paid (a dinner Mike
 * picked up and a bar tab Sam did). Always adds up to the bill: if the bill was changed apart from its
 * payments, each payer's part moves in proportion. Null with no paid payments: the bill's own payer.
 */
export function payersOf(billCents: number, rows: Pick<PlanPayment, "amount_cents" | "paid" | "paid_by">[]): Payer[] | null {
  const by: Record<string, number> = {};
  for (const r of rows) if (r.paid && r.amount_cents > 0) by[r.paid_by] = (by[r.paid_by] ?? 0) + r.amount_cents;
  const ids = Object.keys(by);
  if (!ids.length) return null;
  const sum = ids.reduce((n, id) => n + by[id], 0);
  const parts = sum === billCents ? by : splitByWeight(billCents, by);
  return ids.map((id) => ({ traveler_id: id, amount_cents: parts[id] }));
}

/** The bills with who paid each one, from the plans' payments. */
export function withPayers<E extends { item_id: string | null; own?: boolean; total_cents: number }>(expenses: E[], rows: PlanPayment[]): (E & { payers?: Payer[] })[] {
  return expenses.map((e) => {
    if (!e.item_id || e.own) return e;
    const payers = payersOf(e.total_cents, rows.filter((r) => r.item_id === e.item_id));
    return payers ? { ...e, payers } : e;
  });
}

export interface BillShare {
  traveler_id: string;
  amount_cents: number;
  weight?: number | null;
}

/**
 * A plan's split carried over to a new total: by shares or percent stays by the same shares, exact
 * amounts keep their proportions (and stay as they are when the total hasn't moved), and an even
 * split stays even.
 */
export function carrySplit(total: number, bill: { split_mode: SplitMode; total_cents: number; expense_shares: BillShare[] }): { mode: SplitMode; shares: BillShare[] } {
  const was = bill.expense_shares;
  if (total === bill.total_cents) return { mode: bill.split_mode, shares: was.map(({ traveler_id, amount_cents, weight }) => ({ traveler_id, amount_cents, weight: weight ?? null })) };
  const ids = was.map((x) => x.traveler_id);
  if (bill.split_mode === "even") return { mode: "even", shares: evenShares(total, ids) };
  const weights = Object.fromEntries(was.map((x) => [x.traveler_id, Number((bill.split_mode === "exact" ? x.amount_cents : x.weight) ?? 0)]));
  if (!ids.some((id) => weights[id] > 0)) return { mode: "even", shares: evenShares(total, ids) };
  const parts = splitByWeight(total, weights);
  return { mode: bill.split_mode, shares: was.map((x) => ({ traveler_id: x.traveler_id, amount_cents: parts[x.traveler_id] ?? 0, weight: x.weight ?? null })) };
}

/** A cost logged in full before its first payment is added: the new payment is part of it, or on top of it. */
export type LoggedAs = "part" | "extra";

/** What stays as payment 1 of a cost already logged, once another payment of `cents` is added. Null when that doesn't fit inside it. */
export function loggedRemainder(billCents: number, cents: number, as: LoggedAs): number | null {
  if (as === "extra") return billCents;
  return cents < billCents ? billCents - cents : null;
}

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

/** A payment as it's being typed. */
export interface PaymentDraft {
  paid: boolean;
  amount: string;
  currency: string;
  day: string;
  payer: string;
  charged: string;
}

/** Typed dollars as cents, or NaN; empty is null. */
export const typedCents = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = parseDollars(v);
  return Number.isNaN(n) ? NaN : toCents(n);
};

/** What's typed as a payment, or null while something's missing or wrong. */
export function readPayment(d: PaymentDraft): NewPayment | null {
  const cents = typedCents(d.amount);
  const charged = typedCents(d.charged);
  if (cents == null || Number.isNaN(cents) || cents <= 0 || !d.payer) return null;
  if (charged != null && (Number.isNaN(charged) || charged <= 0)) return null;
  return {
    amount: cents,
    currency: d.currency,
    due_day: d.day || null,
    paid: d.paid,
    paid_by: d.payer,
    charged_cents: d.paid && d.currency !== "USD" ? charged : null,
  };
}
