import { describe, expect, it } from "vitest";
import { bookedLabel, coveringLineOf, evenParts, goingList, peopleMatchingBills, groupExpenses, isGoing, myNumbers, myShareOf, ownLineOf, ownProgress, sameRecently, settle, statusFor, venmoLink, venmoNote } from "./ledger";
import type { ExpenseRow, ItemPerson, Payment } from "./api";
import type { Traveler } from "./model";

const t = (id: string): Traveler => ({
  id,
  trip_id: "trip",
  name: id,
  email: null,
  phone: null,
  role: "owner",
  user_id: null,
  claimed_at: null,
  created_at: "",
});
const people = [t("mike"), t("vic"), t("priya")];

const expense = (id: string, paid_by: string, total: number, shares: [string, number][], item_id: string | null = null): ExpenseRow => ({
  id,
  trip_id: "trip",
  item_id,
  description: id,
  day: null,
  total_cents: total,
  paid_by,
  split_mode: "even",
  own: false,
  with_points: false,
  created_at: "",
  expense_shares: shares.map(([traveler_id, amount_cents]) => ({ traveler_id, amount_cents, weight: null })),
});

describe("who's going", () => {
  const dinner = { id: "dinner", kind: "meal" as const };
  const flight = { id: "flight", kind: "flight" as const };
  const rows: ItemPerson[] = [
    { item_id: "dinner", traveler_id: "vic", going: false },
    { item_id: "flight", traveler_id: "mike", going: true },
  ];

  it("everyone's in a plan unless they opted out", () => {
    expect(isGoing(dinner, "mike", rows)).toBe(true);
    expect(isGoing(dinner, "vic", rows)).toBe(false);
    expect(goingList(dinner, people, rows).map((p) => p.id)).toEqual(["mike", "priya"]);
  });

  it("flights are per person: you're only on the ones you're on", () => {
    expect(goingList(flight, people, rows).map((p) => p.id)).toEqual(["mike"]);
  });
});

describe("the tab", () => {
  // Fondue $120: Mike paid, three ways. Groceries $84: Vic paid, Mike counts double.
  const expenses = [
    expense("fondue", "mike", 12000, [["mike", 4000], ["vic", 4000], ["priya", 4000]], "dinner"),
    expense("groceries", "vic", 8400, [["mike", 4200], ["vic", 2100], ["priya", 2100]]),
  ];

  it("balances net to zero and settle in the fewest payments", () => {
    const { balances, transfers } = settle(expenses, people);
    // Mike paid $120 and owes $82; Vic paid $84 and owes $61; Priya paid nothing and owes $61.
    expect(balances).toEqual({ mike: 3800, vic: 2300, priya: -6100 });
    expect(Object.values(balances).reduce((a, b) => a + b, 0)).toBe(0);
    expect(transfers).toEqual([
      { from: "priya", to: "mike", amountCents: 3800 },
      { from: "priya", to: "vic", amountCents: 2300 },
    ]);
  });

  it("your own numbers: what you paid, your share, and what you're owed", () => {
    expect(myNumbers(expenses, "mike")).toEqual({ tripTotal: 20400, paid: 12000, share: 8200, balance: 3800, own: 0, settled: 0 });
    expect(myNumbers(expenses, "priya").balance).toBe(-6100);
    expect(myShareOf(expenses[1], "vic")).toBe(2100);
    expect(myShareOf(expenses[0], "nobody")).toBeNull();
  });
});

describe("recorded payments", () => {
  const expenses = [
    expense("fondue", "mike", 12000, [["mike", 4000], ["vic", 4000], ["priya", 4000]], "dinner"),
    expense("groceries", "vic", 8400, [["mike", 4200], ["vic", 2100], ["priya", 2100]]),
  ];
  const payment = (from_traveler: string, to_traveler: string, amount_cents: number): Payment => ({
    id: `${from_traveler}-${to_traveler}`,
    trip_id: "trip",
    from_traveler,
    to_traveler,
    amount_cents,
    paid_on: "2027-02-06",
    method: "venmo",
    note: null,
    created_by: null,
    created_at: "",
  });

  it("a payment moves both balances at once, and the rest still settles", () => {
    // Priya owed $61: she Venmos Mike his $38.
    const { balances, transfers } = settle(expenses, people, [payment("priya", "mike", 3800)]);
    expect(balances).toEqual({ mike: 0, vic: 2300, priya: -2300 });
    expect(transfers).toEqual([{ from: "priya", to: "vic", amountCents: 2300 }]);
  });

  it("once everyone's paid, everyone's even", () => {
    const { balances, transfers } = settle(expenses, people, [payment("priya", "mike", 3800), payment("priya", "vic", 2300)]);
    expect(Object.values(balances).every((b) => b === 0)).toBe(true);
    expect(transfers).toEqual([]);
  });

  it("your numbers: payments change your balance, not what the trip cost or your share", () => {
    const paid = [payment("priya", "mike", 3800)];
    expect(myNumbers(expenses, "priya", paid)).toMatchObject({ tripTotal: 20400, share: 6100, balance: -2300, settled: 3800 });
    expect(myNumbers(expenses, "mike", paid)).toMatchObject({ balance: 0, settled: -3800 });
  });

  it("an advance before anything is spent shows as owed back", () => {
    // Mike collects $200 from Vic toward the Airbnb before it's booked.
    const { balances } = settle([], people, [payment("vic", "mike", 20000)]);
    expect(balances).toEqual({ mike: -20000, vic: 20000, priya: 0 });
  });

  it("Pay with Venmo fills in the person, the amount and a note", () => {
    const url = new URL(venmoLink("mike-p", 3850, "TripTab: Euro ski trip"));
    expect(url.origin).toBe("https://venmo.com");
    expect(Object.fromEntries(url.searchParams)).toEqual({ txn: "pay", audience: "private", recipients: "mike-p", amount: "38.50", note: "TripTab:\u00a0Euro\u00a0ski\u00a0trip" });
    // Venmo's app shows a "+" for any plain space, so spaces go as no-break spaces (12/19).
    expect(url.search).not.toContain("+");
    expect(url.search).not.toContain("%20");
    expect(url.search).toContain("TripTab%3A%C2%A0Euro%C2%A0ski%C2%A0trip");
  });

  it("a trip name with a + in it keeps its + and no plain spaces", () => {
    const url = new URL(venmoLink("mike-p", 95047, venmoNote("Chamonix + Andorra")));
    expect(url.searchParams.get("note")).toBe("TripTab\u00a0·\u00a0Chamonix\u00a0+\u00a0Andorra");
    expect(url.search).toContain("note=TripTab%C2%A0%C2%B7%C2%A0Chamonix%C2%A0%2B%C2%A0Andorra");
  });
});

/** An own line: one person's own price on a plan, where the payer is the only share. */
const ownLine = (item_id: string, who: string, cents: number, with_points = false): ExpenseRow => ({
  ...expense(`${item_id}-${who}`, who, cents, [[who, cents]], item_id),
  own: true,
  with_points,
});

describe("everyone pays their own", () => {
  const dinner = expense("dinner", "mike", 12000, [["mike", 4000], ["vic", 4000], ["priya", 4000]], "dinner");
  const groceries = expense("groceries", "vic", 6001, [["mike", 2001], ["vic", 2000], ["priya", 2000]]);
  const shared = [dinner, groceries];
  const lines = [ownLine("flight", "mike", 42000), ownLine("flight", "vic", 61550), ownLine("flight", "priya", 0, true)];

  it("own lines never move a balance", () => {
    const before = settle(shared, people);
    const after = settle([...shared, ...lines], people);
    expect(after.balances).toEqual(before.balances);
  });

  it("own lines never appear in settle up", () => {
    expect(settle([...shared, ...lines], people).transfers).toEqual(settle(shared, people).transfers);
    expect(settle(lines, people).transfers).toEqual([]);
    expect(settle(lines, people).balances).toEqual({ mike: 0, vic: 0, priya: 0 });
  });

  it("holds for any mix of amounts, including zero and a points line", () => {
    for (const amounts of [[1, 2, 3], [99999, 0, 1], [33333, 33333, 33334], [0, 0, 0]]) {
      const mixed = [...shared, ...amounts.map((c, i) => ownLine(`plan${i}`, people[i].id, c, c === 0))];
      expect(settle(mixed, people)).toEqual(settle(shared, people));
    }
  });

  it("an own line counts in that person's own spend and trip total, and nobody else's", () => {
    // Mike's view: the database returns only his own line (and any he entered).
    const mine = myNumbers([...shared, lines[0]], "mike");
    expect(mine.own).toBe(42000);
    expect(mine.tripTotal).toBe(12000 + 6001 + 42000);
    expect(mine.paid).toBe(12000 + 42000);
    expect(mine.share).toBe(4000 + 2001 + 42000);
    expect(mine.balance).toBe(myNumbers(shared, "mike").balance);
  });

  it("a line you entered for someone else isn't your spend", () => {
    // Mike, an owner, logged Vic's flight: he can read it, but it's Vic's number.
    const withVics = myNumbers([...shared, lines[0], lines[1]], "mike");
    expect(withVics).toEqual(myNumbers([...shared, lines[0]], "mike"));
  });

  it("the group's tab leaves own lines out", () => {
    expect(groupExpenses([...shared, ...lines])).toEqual(shared);
  });

  it("finds a person's own line on a plan", () => {
    expect(ownLineOf(lines, "flight", "vic")?.total_cents).toBe(61550);
    expect(ownLineOf(lines, "flight", "nobody")).toBeUndefined();
    expect(ownLineOf(shared, "dinner", "mike")).toBeUndefined(); // a shared bill is not an own line
  });

  it("counts who has booked among the people going", () => {
    const lift = { id: "lift", kind: "activity" as const };
    const marks = [{ item_id: "lift", traveler_id: "mike" }, { item_id: "lift", traveler_id: "vic" }, { item_id: "other", traveler_id: "priya" }];
    const p = ownProgress(lift, people, [], marks);
    expect(bookedLabel(p)).toBe("Each pays their own · 2 of 3 booked");
    expect(bookedLabel(ownProgress(lift, people, [], []))).toBe("Each pays their own · nobody's booked yet");
    expect(p.complete).toBe(false);
  });

  it("opting out removes that person from the count", () => {
    const lift = { id: "lift", kind: "activity" as const };
    const marks = [{ item_id: "lift", traveler_id: "mike" }, { item_id: "lift", traveler_id: "vic" }];
    const p = ownProgress(lift, people, [{ item_id: "lift", traveler_id: "priya", going: false }], marks);
    expect(bookedLabel(p)).toBe("Each pays their own · 2 of 2 booked");
    expect(p.complete).toBe(true);
  });

  it("someone who booked and then opted out isn't counted as booked", () => {
    const lift = { id: "lift", kind: "activity" as const };
    const marks = [{ item_id: "lift", traveler_id: "vic" }];
    const p = ownProgress(lift, people, [{ item_id: "lift", traveler_id: "vic", going: false }], marks);
    expect(bookedLabel(p)).toBe("Each pays their own · nobody's booked yet");
  });

  it("a flight counts only the people on it, and nobody going is never complete", () => {
    const flight = { id: "f", kind: "flight" as const };
    expect(ownProgress(flight, people, [], []).complete).toBe(false);
    const p = ownProgress(flight, people, [{ item_id: "f", traveler_id: "mike", going: true }], [{ item_id: "f", traveler_id: "mike" }]);
    expect(bookedLabel(p)).toBe("Each pays their own · 1 of 1 booked");
    expect(p.complete).toBe(true);
  });
});

describe("who's in matches the bill (C47)", () => {
  const four = [{ id: "mike" }, { id: "julia" }, { id: "vic" }, { id: "sam" }];
  const bill = (itemId: string | null, ids: string[], own = false) =>
    ({ id: `e-${itemId}`, item_id: itemId, own, expense_shares: ids.map((id) => ({ traveler_id: id, amount_cents: 100, weight: null })) }) as unknown as Parameters<typeof peopleMatchingBills>[1][number];
  const dinner = { id: "dinner", kind: "meal" as const };

  it("a dinner split 3 ways with Sam left out shows Sam as out, though no row said so", () => {
    const rows = peopleMatchingBills([], [bill("dinner", ["mike", "julia", "vic"])], four);
    expect(goingList(dinner, four as never, rows).map((p) => p.id)).toEqual(["mike", "julia", "vic"]);
    expect(isGoing(dinner, "sam", rows)).toBe(false);
  });

  it("the bill wins over an older in or out row, both ways", () => {
    const before = [
      { item_id: "dinner", traveler_id: "sam", going: true },
      { item_id: "dinner", traveler_id: "vic", going: false },
    ];
    const rows = peopleMatchingBills(before, [bill("dinner", ["mike", "vic"])], four);
    expect(goingList(dinner, four as never, rows).map((p) => p.id)).toEqual(["mike", "vic"]);
  });

  it("leaves plans with no bill, own lines and general expenses alone", () => {
    const before = [{ item_id: "hike", traveler_id: "sam", going: false }];
    const rows = peopleMatchingBills(before, [bill(null, ["mike"]), bill("flight", ["mike"], true)], four);
    expect(rows).toEqual(before);
  });
});

describe("each person's own status on own-pay plans (T2)", () => {
  // Mike booked the flight; Vic joined it (flights are opt-in); Priya isn't on it.
  const flight = { id: "f", kind: "flight" as const, status: "planned" as const, pay_mode: "own" as const };
  const on = [
    { item_id: "f", traveler_id: "mike", going: true },
    { item_id: "f", traveler_id: "vic", going: true },
  ];
  const mikeBooked = [{ item_id: "f", traveler_id: "mike" }];

  it("booked gives Confirmed; joined but not booked gives Planned", () => {
    expect(statusFor(flight, "mike", on, mikeBooked)).toBe("confirmed");
    expect(statusFor(flight, "vic", on, mikeBooked)).toBe("planned");
  });

  it("once the friend books, both see Confirmed", () => {
    const both = [...mikeBooked, { item_id: "f", traveler_id: "vic" }];
    expect(statusFor({ ...flight, status: "confirmed" }, "mike", on, both)).toBe("confirmed");
    expect(statusFor({ ...flight, status: "confirmed" }, "vic", on, both)).toBe("confirmed");
  });

  it("a Suggested plan stays Suggested for both", () => {
    const idea = { ...flight, status: "suggested" as const };
    expect(statusFor(idea, "mike", on, mikeBooked)).toBe("suggested");
    expect(statusFor(idea, "vic", on, mikeBooked)).toBe("suggested");
  });

  it("a split-bill plan is unchanged: one status for the group", () => {
    const split = { ...flight, pay_mode: "split" as const };
    expect(statusFor(split, "mike", on, mikeBooked)).toBe("planned");
    expect(statusFor({ ...split, status: "confirmed" }, "vic", on, [])).toBe("confirmed");
  });

  it("someone not going, or signed out, sees the group's status", () => {
    expect(statusFor(flight, "priya", on, mikeBooked)).toBe("planned");
    expect(statusFor(flight, null, on, mikeBooked)).toBe("planned");
  });

  it("a plan Confirmed by hand with no lines yet stays Confirmed (C21, C26, C27)", () => {
    expect(statusFor({ ...flight, status: "confirmed" }, "vic", on, [])).toBe("confirmed");
  });

  it("dropping out: only your line goes, and the booker still sees Confirmed", () => {
    const vicOut = [on[0], { item_id: "f", traveler_id: "vic", going: false }];
    expect(statusFor(flight, "mike", vicOut, mikeBooked)).toBe("confirmed");
    expect(statusFor(flight, "vic", vicOut, mikeBooked)).toBe("planned");
  });
});

describe("one person buys for part of the group (12/7)", () => {
  // Lift tickets on an each-pays-their-own plan, five on the trip: Alex buys for Alex, Ben and Cara
  // ($300, $100 each); Dan buys his own ($95); Eve hasn't booked. Plus a $150 dinner Eve paid, five ways.
  const crew = ["alex", "ben", "cara", "dan", "eve"].map(t);
  const shared = (id: string, paid_by: string, total: number, ids: string[]): ExpenseRow => ({
    ...expense(id, paid_by, total, Object.entries(evenParts(total, ids)), "lifts"),
    own: true,
    covers_others: ids.length > 1,
  });
  const ownLine = (id: string, who: string, total: number): ExpenseRow => ({ ...expense(id, who, total, [[who, total]], "lifts"), own: true });
  const lifts = shared("lifts-alex", "alex", 30000, ["alex", "ben", "cara"]);
  const dinner = expense("dinner", "eve", 15000, [["alex", 3000], ["ben", 3000], ["cara", 3000], ["dan", 3000], ["eve", 3000]]);
  const all = [lifts, ownLine("lifts-dan", "dan", 9500), dinner];

  it("splits evenly in whole cents, buyer first, and adds back to the total", () => {
    expect(evenParts(30000, ["alex", "ben", "cara"])).toEqual({ alex: 10000, ben: 10000, cara: 10000 });
    expect(evenParts(10000, ["alex", "ben", "cara"])).toEqual({ alex: 3334, ben: 3333, cara: 3333 });
    expect(evenParts(10001, ["a", "b", "c"])).toEqual({ a: 3334, b: 3334, c: 3333 });
    expect(evenParts(500, [])).toEqual({});
  });

  it("only the people it covered owe the buyer; Dan and Eve owe nothing for the tickets", () => {
    const { balances } = settle([lifts], crew);
    expect(balances).toEqual({ alex: 20000, ben: -10000, cara: -10000, dan: 0, eve: 0 });
  });

  it("Settle up pays the buyer back from just those people", () => {
    const { transfers } = settle([lifts], crew);
    expect(transfers).toHaveLength(2);
    expect(transfers.every((x) => x.to === "alex")).toBe(true);
    expect(transfers.map((x) => x.from).sort()).toEqual(["ben", "cara"]);
    expect(transfers.reduce((n, x) => n + x.amountCents, 0)).toBe(20000);
  });

  it("nets with the rest of the tab, and a private own line still moves nothing", () => {
    const { balances, transfers } = settle(all, crew);
    // Alex: +200 lifts -30 dinner; Ben, Cara: -100 -30; Dan: -30 (his own $95 nets out); Eve: +120.
    expect(balances).toEqual({ alex: 17000, ben: -13000, cara: -13000, dan: -3000, eve: 12000 });
    expect(Object.values(balances).reduce((a, b) => a + b, 0)).toBe(0);
    const net: Record<string, number> = Object.fromEntries(crew.map((p) => [p.id, 0]));
    for (const x of transfers) {
      net[x.from] += x.amountCents;
      net[x.to] -= x.amountCents;
    }
    expect(net).toEqual({ alex: -17000, ben: 13000, cara: 13000, dan: 3000, eve: -12000 });
  });

  it("a recorded payment from Ben clears his part", () => {
    const pay: Payment = { id: "p", trip_id: "trip", from_traveler: "ben", to_traveler: "alex", amount_cents: 10000, method: "venmo", paid_on: "2026-12-07", note: null, created_by: null, created_at: "" };
    const { balances } = settle([lifts], crew, [pay]);
    expect(balances).toEqual({ alex: 10000, ben: 0, cara: -10000, dan: 0, eve: 0 });
  });

  it("your numbers: the buyer paid it all and is owed the rest; Ben owes his part; not counted as own spend", () => {
    expect(myNumbers([lifts], "alex")).toMatchObject({ tripTotal: 30000, paid: 30000, share: 10000, balance: 20000, own: 0 });
    expect(myNumbers([lifts], "ben")).toMatchObject({ tripTotal: 30000, paid: 0, share: 10000, balance: -10000, own: 0 });
    // Dan sees the shared line (the whole trip can read it) but has no part in it.
    expect(myNumbers([lifts], "dan")).toMatchObject({ paid: 0, share: 0, balance: 0 });
  });

  it("is on the group's tab, unlike a private own line", () => {
    expect(groupExpenses(all).map((e) => e.id)).toEqual(["lifts-alex", "dinner"]);
  });

  it("finds who bought someone's, and nobody covers the buyer or the person who bought their own", () => {
    expect(coveringLineOf(all, "lifts", "ben")?.id).toBe("lifts-alex");
    expect(coveringLineOf(all, "lifts", "alex")).toBeUndefined();
    expect(coveringLineOf(all, "lifts", "dan")).toBeUndefined();
    expect(coveringLineOf(all, "lifts", "eve")).toBeUndefined();
  });

  it("counts everyone it covered as booked", () => {
    const marks = [
      { item_id: "lifts", traveler_id: "alex" },
      { item_id: "lifts", traveler_id: "ben" },
      { item_id: "lifts", traveler_id: "cara" },
      { item_id: "lifts", traveler_id: "dan" },
    ];
    const p = ownProgress({ id: "lifts", kind: "activity" }, crew, [], marks);
    expect([...p.booked].sort()).toEqual(["alex", "ben", "cara", "dan"]);
    expect(p.complete).toBe(false);
    expect(statusFor({ id: "lifts", kind: "activity", status: "planned", pay_mode: "own" }, "ben", [], marks)).toBe("confirmed");
    expect(statusFor({ id: "lifts", kind: "activity", status: "planned", pay_mode: "own" }, "eve", [], marks)).toBe("planned");
  });
});

describe("a plan several people paid for (Mike's ask, 12/23)", () => {
  // Dinner and bar, $160 split two ways: Mike picked up $100 and Vic $60.
  const night = { ...expense("night", "mike", 16000, [["mike", 8000], ["vic", 8000]], "night"), payers: [{ traveler_id: "mike", amount_cents: 10000 }, { traveler_id: "vic", amount_cents: 6000 }] };

  it("credits each payer in balances, Settle up and your own numbers", () => {
    const { balances, transfers } = settle([night], people);
    expect(balances).toEqual({ mike: 2000, vic: -2000, priya: 0 });
    expect(transfers).toEqual([{ from: "vic", to: "mike", amountCents: 2000 }]);
    expect(myNumbers([night], "vic")).toMatchObject({ paid: 6000, share: 8000, balance: -2000 });
  });
});

describe("the same payment recorded twice (12/23)", () => {
  const paid = { id: "p", trip_id: "t", from_traveler: "vic", to_traveler: "mike", amount_cents: 5000, paid_on: "2026-12-20", method: "venmo", note: null, created_by: null, created_at: "" } as unknown as Payment;
  const d = { from: "vic", to: "mike", cents: 5000, paidOn: "2026-12-22" };

  it("spots the same people and amount within three days, and nothing else", () => {
    expect(sameRecently([paid], d)).toBe(paid);
    expect(sameRecently([paid], { ...d, paidOn: "2026-12-24" })).toBeUndefined();
    expect(sameRecently([paid], { ...d, cents: 5001 })).toBeUndefined();
    expect(sameRecently([paid], { ...d, from: "mike", to: "vic" })).toBeUndefined();
  });
});
