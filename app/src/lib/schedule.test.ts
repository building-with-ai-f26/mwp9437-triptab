import { describe, expect, it } from "vitest";
import { balanceOf, carrySplit, evenShares, loggedRemainder, mergeSchedule, paidInAll, payersOf, paymentLine, paymentTodoTitle, planPrice, readPayment, scheduleLabel, summarize } from "./schedule";

// A made-up chalet: 3,000 EUR as 1,000 paid on 11/18 and 2,000 due 12/11, at 1.10 dollars a euro.
const deposit = { amount_cents: 110000, paid: true, due_day: "2026-11-18", position: 0 };
const balance = { amount_cents: 220000, paid: false, due_day: "2026-12-11", position: 1 };

describe("payment schedule (T7)", () => {
  it("adds up exactly: paid is the bill, unpaid is coming up", () => {
    expect(summarize([deposit, balance])).toEqual({ count: 2, paidCount: 1, paidCents: 110000, dueCents: 220000, totalCents: 330000, allPaid: false, nextDue: "2026-12-11" });
    expect(summarize([deposit, { ...balance, paid: true }]).allPaid).toBe(true);
  });

  it("reads 1 of 2 paid · next due Dec 11, then All 2 paid", () => {
    expect(scheduleLabel([deposit, balance])).toBe("1 of 2 paid · next due Dec 11");
    expect(scheduleLabel([deposit, { ...balance, paid: true }])).toBe("All 2 paid");
    expect(scheduleLabel([])).toBeNull();
    expect(scheduleLabel([deposit])).toBeNull();
    expect(scheduleLabel([balance])).toBe("0 of 1 paid · next due Dec 11");
  });

  it("the soonest unpaid due date is next, and one with no date is never next", () => {
    const rows = [
      { ...balance, due_day: null },
      { ...balance, due_day: "2027-01-05" },
      { ...balance, due_day: "2026-12-20" },
    ];
    expect(summarize(rows).nextDue).toBe("2026-12-20");
  });

  it("splits each paid total evenly to the cent", () => {
    const shares = evenShares(110001, ["a", "b", "c"]);
    expect(shares.map((s) => s.amount_cents)).toEqual([36667, 36667, 36667]);
    expect(shares.reduce((n, s) => n + s.amount_cents, 0)).toBe(110001);
  });

  it("each foreign payment shows as written, with its own date", () => {
    const eur = (c: string, cents: number) => c + " " + (cents / 100).toLocaleString("en-US");
    const usd = (cents: number) => "$" + cents / 100;
    expect(paymentLine({ ...deposit, currency: "EUR", foreign_cents: 100000, paid_on: "2026-11-18" }, usd, eur)).toBe("EUR 1,000 paid Nov 18");
    expect(paymentLine({ ...balance, currency: "EUR", foreign_cents: 200000, paid_on: null }, usd, eur)).toBe("EUR 2,000 due Dec 11");
    expect(paymentTodoTitle("Chalet ", 1)).toBe("Pay Chalet: payment 2");
  });
});

describe("planPrice and balanceOf (Mike's 11/29 review: a euro chalet, a deposit paid and the rest to come)", () => {
  const chalet = { notes: "4*, central, hot tub\nPriced EUR 6,947.50: about $7,599.87 at 1.0939 (European Central Bank, 2026-11-23).", est_cents: 759987 };
  const usdRow = { amount_cents: 276865, currency: null, foreign_cents: null, paid: true };
  const eurRow = { amount_cents: 276865, currency: "EUR", foreign_cents: 251125, paid: true };

  it("reads the price as written from the Priced line, else the dollar estimate", () => {
    expect(planPrice(chalet)).toEqual({ currency: "EUR", cents: 694750 });
    expect(planPrice({ notes: "Book early", est_cents: 50000 })).toEqual({ currency: "USD", cents: 50000 });
    expect(planPrice({ notes: null, est_cents: null })).toBeNull();
  });

  it("takes the payments off in the booking's currency", () => {
    expect(balanceOf(planPrice(chalet), [eurRow])).toEqual({ kind: "left", currency: "EUR", cents: 443625 });
    expect(balanceOf(planPrice(chalet), [eurRow, { amount_cents: 485000, currency: "EUR", foreign_cents: 443625, paid: false }])).toEqual({ kind: "covered" });
  });

  it("can't work it out while a payment is only in dollars on a euro booking", () => {
    expect(balanceOf(planPrice(chalet), [usdRow])).toEqual({ kind: "unknown", currency: "EUR", position: 0 });
    // A deposit paid in dollars is far short of the whole price: still unknown, even with the estimate.
    expect(balanceOf(planPrice(chalet), [usdRow], chalet.est_cents)).toEqual({ kind: "unknown", currency: "EUR", position: 0 });
  });

  it("is paid off once every payment is made and they come to about the price, even in dollars only (12/11)", () => {
    const rest = { amount_cents: 483507, currency: null, foreign_cents: null, paid: true };
    expect(balanceOf(planPrice(chalet), [usdRow, rest], chalet.est_cents)).toEqual({ kind: "covered" });
    // Not while the second payment is still to come.
    expect(balanceOf(planPrice(chalet), [usdRow, { ...rest, paid: false }], chalet.est_cents)).toEqual({ kind: "unknown", currency: "EUR", position: 0 });
  });

  it("works in dollars for a dollar price, and is none with no schedule or price", () => {
    expect(balanceOf({ currency: "USD", cents: 100000 }, [usdRow])).toEqual({ kind: "covered" });
    expect(balanceOf({ currency: "USD", cents: 500000 }, [usdRow])).toEqual({ kind: "left", currency: "USD", cents: 223135 });
    expect(balanceOf(null, [usdRow])).toEqual({ kind: "none" });
    expect(balanceOf(planPrice(chalet), [])).toEqual({ kind: "none" });
  });
});

describe("mergeSchedule (a booking's schedule onto a plan already on the trip)", () => {
  const deposit = { amount_cents: 251125, due_day: "2026-11-18", paid: true };
  const rest = { amount_cents: 443625, due_day: "2026-12-15", paid: false };

  it("labels the payment already logged in dollars with its euro amount and adds the rest", () => {
    const steps = mergeSchedule([{ id: "p1", position: 0, currency: null, foreign_cents: null }], [deposit, rest], "EUR", 276865);
    expect(steps).toEqual([
      { op: "label", id: "p1", currency: "EUR", foreign_cents: 251125 },
      { op: "add", position: 1, payment: rest, dollars: null },
    ]);
  });

  it("with no schedule yet, the plan's bill is what the deposit charged", () => {
    expect(mergeSchedule([], [deposit, rest], "EUR", 276865)).toEqual([
      { op: "add", position: 0, payment: deposit, dollars: 276865 },
      { op: "add", position: 1, payment: rest, dollars: null },
    ]);
  });

  it("leaves a schedule that already matches alone", () => {
    expect(mergeSchedule([{ id: "p1", position: 0, currency: "EUR", foreign_cents: 251125 }, { id: "p2", position: 1, currency: "EUR", foreign_cents: 443625 }], [deposit, rest], "EUR", 276865)).toEqual([]);
  });
});

describe("paidInAll (Mike's 12/11 review: both chalet payments made, no more estimate)", () => {
  const bill = { total_cents: 760372, currency: null, foreign_cents: null };
  const usd = (amount_cents: number, paid = true) => ({ amount_cents, paid, currency: null, foreign_cents: null });
  const eur = (foreign_cents: number, paid = true) => ({ paid, currency: "EUR", foreign_cents });

  it("is the bill once every payment is made, in dollars when that's all that's known", () => {
    expect(paidInAll(bill, [usd(276865), usd(483507)])).toEqual({ cents: 760372, foreign: null, parts: 2 });
  });

  it("is null while a payment is still to come, or with no bill", () => {
    expect(paidInAll(bill, [usd(276865), usd(483507, false)])).toBeNull();
    expect(paidInAll(null, [usd(276865)])).toBeNull();
    // A deposit paid with the rest not on the schedule yet isn't paid off.
    expect(paidInAll(bill, [usd(276865)], { kind: "unknown", currency: "EUR", position: 0 })).toBeNull();
    expect(paidInAll(bill, [usd(276865)], { kind: "left", currency: "USD", cents: 100 })).toBeNull();
    expect(paidInAll(bill, [usd(276865), usd(483507)], { kind: "covered" })?.cents).toBe(760372);
  });

  it("adds the booking's amounts when every payment has one, and only then", () => {
    expect(paidInAll(bill, [eur(251125), eur(443625)])?.foreign).toEqual({ currency: "EUR", cents: 694750 });
    expect(paidInAll(bill, [eur(251125), { paid: true, currency: null, foreign_cents: null }])?.foreign).toBeNull();
  });

  it("is a plan paid in one go, as written on its bill", () => {
    expect(paidInAll({ total_cents: 55000, currency: "EUR", foreign_cents: 50000 }, [])).toEqual({ cents: 55000, foreign: { currency: "EUR", cents: 50000 }, parts: 0 });
  });
});

describe("several people paying on one plan (Mike's ask, 12/23)", () => {
  const pay = (paid_by: string, amount_cents: number, paid = true) => ({ paid_by, amount_cents, paid });

  it("credits each payer for their paid payments only, and always adds up to the bill", () => {
    expect(payersOf(16000, [pay("mike", 10000), pay("sam", 6000), pay("vic", 9900, false)])).toEqual([
      { traveler_id: "mike", amount_cents: 10000 },
      { traveler_id: "sam", amount_cents: 6000 },
    ]);
    expect(payersOf(5000, [pay("mike", 9900, false)])).toBeNull();
    const moved = payersOf(10001, [pay("mike", 10000), pay("sam", 6000)])!;
    expect(moved.reduce((n, p) => n + p.amount_cents, 0)).toBe(10001);
  });

  it("carries a split to a new total, and leaves it alone when the total stays", () => {
    const bill = { split_mode: "exact" as const, total_cents: 10000, expense_shares: [{ traveler_id: "mike", amount_cents: 7500 }, { traveler_id: "sam", amount_cents: 2500 }] };
    expect(carrySplit(10000, bill).shares.map((x) => x.amount_cents)).toEqual([7500, 2500]);
    expect(carrySplit(16001, bill).shares.reduce((n, x) => n + x.amount_cents, 0)).toBe(16001);
    expect(carrySplit(20000, bill).shares.map((x) => x.amount_cents)).toEqual([15000, 5000]);
  });

  it("keeps a cost already logged as payment 1: less the new one when that's part of it, whole when it's on top", () => {
    expect(loggedRemainder(200000, 100000, "part")).toBe(100000);
    expect(loggedRemainder(200000, 200000, "part")).toBeNull();
    expect(loggedRemainder(10000, 6000, "extra")).toBe(10000);
  });

  it("reads a payment once its amount is a number and someone paid", () => {
    const d = { paid: true, amount: "$60", currency: "USD", day: "", payer: "sam", charged: "" };
    expect(readPayment(d)).toMatchObject({ amount: 6000, paid: true, paid_by: "sam", due_day: null });
    for (const amount of ["", "0", "-5", "sixty"]) expect(readPayment({ ...d, amount })).toBeNull();
  });
});
