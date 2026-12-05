import type { TripBundle, ExpenseRow } from "./api";
import type { Item } from "./model";

/**
 * The sample trip (Mike's C73, 12/5): a made-up ski weekend in Vermont that anyone can open from the
 * landing page, signed in or not, to see TripTab before making an account. It never touches the
 * database: the trip page shows it read-only, as it shows a trip to someone who isn't on it.
 * Everyone and everything here is made up.
 */
export const SAMPLE_TRIP_ID = "sample";

const T = "2026-12-05T12:00:00Z";
const TRIP = SAMPLE_TRIP_ID;
const ALEX = "sample-alex";
const SAM = "sample-sam";
const JORDAN = "sample-jordan";
const RILEY = "sample-riley";
const ALL = [ALEX, SAM, JORDAN, RILEY];

function item(id: string, p: Partial<Item> & Pick<Item, "kind" | "title" | "day" | "part" | "status">): Item {
  return {
    id,
    trip_id: TRIP,
    end_day: null,
    end_part: null,
    start_time: null,
    end_time: null,
    location: "Stowe, VT",
    link: null,
    notes: null,
    est_cents: null,
    cost_type: "total",
    pay_mode: "split",
    created_by: null,
    created_at: T,
    ...p,
  };
}

/** A confirmed plan's bill, split evenly across the four of them. */
function bill(id: string, itemId: string, description: string, day: string, total: number, paidBy: string): ExpenseRow {
  const each = Math.floor(total / ALL.length);
  return {
    id,
    trip_id: TRIP,
    item_id: itemId,
    description,
    day,
    total_cents: total,
    paid_by: paidBy,
    split_mode: "even",
    own: false,
    with_points: false,
    created_at: T,
    // The first share takes the leftover cent, so the shares always add up to the bill.
    expense_shares: ALL.map((t, i) => ({ traveler_id: t, amount_cents: each + (i === 0 ? total - each * ALL.length : 0), weight: null })),
    currency: null,
    foreign_cents: null,
    fx_pending: false,
  };
}

const person = (id: string, name: string, role: "owner" | "viewer") => ({
  id,
  trip_id: TRIP,
  name,
  email: null,
  phone: null,
  role,
  user_id: null,
  claimed_at: T,
  created_at: T,
  venmo: null,
  zelle: null,
  pay_locked: false,
});

export const SAMPLE_TRIP: TripBundle = {
  trip: { id: TRIP, name: "Vermont ski weekend", start_date: "2027-01-15", end_date: "2027-01-17", created_by: null, created_at: T },
  stops: [{ id: "sample-stop", trip_id: TRIP, name: "Stowe", start_date: "2027-01-15", end_date: "2027-01-17", position: 0 }],
  travelers: [person(ALEX, "Alex", "owner"), person(SAM, "Sam", "owner"), person(JORDAN, "Jordan", "viewer"), person(RILEY, "Riley", "viewer")],
  items: [
    item("sample-drive", { kind: "transport", title: "Drive up from Boston", day: "2027-01-15", part: "morning", status: "planned", location: "Boston to Stowe", est_cents: 9000, start_time: "08:00", end_time: "11:30" }),
    item("sample-condo", { kind: "stay", title: "Slopeside condo", day: "2027-01-15", part: "day", end_day: "2027-01-17", status: "confirmed", est_cents: 72000 }),
    item("sample-pizza", { kind: "meal", title: "Pizza and après", day: "2027-01-15", part: "evening", status: "confirmed", est_cents: 9600 }),
    item("sample-lifts", { kind: "activity", title: "Lift tickets", day: "2027-01-16", part: "morning", end_part: "day", status: "confirmed", est_cents: 13900, cost_type: "per_person" }),
    item("sample-fondue", { kind: "meal", title: "Fondue night in town", day: "2027-01-16", part: "evening", status: "suggested", est_cents: 4500, cost_type: "per_person", created_by: null }),
    item("sample-hottub", { kind: "activity", title: "Hot tub and stars", day: "2027-01-16", part: "night", status: "suggested" }),
    item("sample-lesson", { kind: "activity", title: "Morning ski lesson", day: "2027-01-17", part: "morning", status: "planned", est_cents: 9500, cost_type: "per_person" }),
    item("sample-home", { kind: "transport", title: "Drive home", day: "2027-01-17", part: "day", status: "planned", location: "Stowe to Boston" }),
  ],
  link: null,
  expenses: [
    bill("sample-bill-condo", "sample-condo", "Slopeside condo", "2027-01-15", 72000, ALEX),
    bill("sample-bill-pizza", "sample-pizza", "Pizza and après", "2027-01-15", 9600, JORDAN),
    bill("sample-bill-lifts", "sample-lifts", "Lift tickets", "2027-01-16", 55600, SAM),
  ],
  itemPeople: [],
  ownMarks: [],
  votes: [
    { item_id: "sample-fondue", traveler_id: SAM },
    { item_id: "sample-fondue", traveler_id: RILEY },
    { item_id: "sample-hottub", traveler_id: JORDAN },
  ],
  actions: [
    { id: "sample-todo-rentals", trip_id: TRIP, title: "Reserve ski rentals", assignee: RILEY, due_day: "2027-01-08", done: false, done_at: null, created_at: T },
    { id: "sample-todo-groceries", trip_id: TRIP, title: "Groceries for the condo", assignee: JORDAN, due_day: "2027-01-15", done: false, done_at: null, created_at: T },
  ],
  payments: [
    { id: "sample-pay-1", trip_id: TRIP, from_traveler: RILEY, to_traveler: ALEX, amount_cents: 18000, paid_on: "2027-01-10", method: "venmo", note: "Condo", created_by: null, created_at: T },
  ],
  inbox: null,
  planPayments: [],
};
