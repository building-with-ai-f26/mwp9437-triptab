import type { TripBundle, ExpenseRow } from "./api";
import type { Item } from "./model";
import type { Category, PackingItem } from "./packing";
import type { LodgingOption } from "./logistics";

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
    item("sample-condo", { kind: "stay", title: "Slopeside condo", day: "2027-01-15", part: "day", end_day: "2027-01-17", status: "confirmed", location: "Spruce Peak, Stowe", est_cents: 72000 }),
    item("sample-pizza", { kind: "meal", title: "Pizza and après", day: "2027-01-15", part: "evening", status: "confirmed", location: "Mountain Road, Stowe", est_cents: 9600 }),
    item("sample-lifts", { kind: "activity", title: "Lift tickets", day: "2027-01-16", part: "morning", end_part: "day", status: "confirmed", location: "Stowe Mountain Resort", est_cents: 13900, cost_type: "per_person" }),
    item("sample-fondue", { kind: "meal", title: "Fondue night in town", day: "2027-01-16", part: "evening", status: "suggested", location: "Main Street, Stowe", est_cents: 4500, cost_type: "per_person", created_by: null }),
    item("sample-hottub", { kind: "activity", title: "Hot tub and stars", day: "2027-01-16", part: "night", status: "suggested", location: "Spruce Peak, Stowe" }),
    item("sample-lesson", { kind: "activity", title: "Morning ski lesson", day: "2027-01-17", part: "morning", status: "planned", location: "Stowe Mountain Resort", est_cents: 9500, cost_type: "per_person" }),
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
  // Local tips and the packing list (12/6). Made up for the sample, in the shape the AI writes.
  packing: {
    tips: {
      made_at: T,
      tips: [
        {
          place: "Stowe",
          getting_around:
            "Drive: the mountain is about 7 miles up the road from the village. A free shuttle usually runs between the village and the lifts in ski season, so one car can stay parked.",
          tipping: "As anywhere in the US: 18 to 20% at restaurants and bars, a few dollars a day for housekeeping, and $10 to $20 for a ski instructor.",
          phrases: null,
          weather: "Usually cold and snowy in mid-January: highs in the 20s °F, nights near 0 °F, colder with wind at the summit.",
          good_to_know: "Route 108 through Smugglers' Notch closes in winter, so come in from Route 100.",
        },
      ],
    },
    items: [
      pack("sample-pack-1", "Ski jacket and pants", "clothes", ALEX),
      pack("sample-pack-2", "Base layers", "clothes", ALEX),
      pack("sample-pack-3", "Warm gloves and a hat", "clothes", ALEX),
      pack("sample-pack-4", "Goggles", "gear", ALEX),
      pack("sample-pack-5", "Swimsuit for the hot tub", "clothes", ALEX),
      pack("sample-pack-6", "Lift ticket or pass", "documents", ALEX),
      pack("sample-pack-7", "Sunscreen and lip balm", "toiletries", ALEX),
      pack("sample-pack-8", "Speaker", "gear", null, { shared: true }),
      pack("sample-pack-9", "Card games", "other", null, { shared: true }),
      // Sam suggested hand warmers to everyone; Alex hasn't answered yet. Alex suggested the swimsuit.
      pack("sample-pack-10", "Hand warmers", "gear", null, { suggested_by: SAM }),
      pack("sample-pack-11", "Swimsuit for the hot tub", "clothes", null, { suggested_by: ALEX }),
    ],
    marks: [
      { item_id: "sample-pack-1", traveler_id: ALEX },
      { item_id: "sample-pack-4", traveler_id: ALEX },
      { item_id: "sample-pack-8", traveler_id: SAM },
    ],
  },
  // Logistics (12/7): how the group picked the weekend and the condo. Made up for the sample.
  logistics: {
    // Decided (12/12): the sample shows the settled state, with the answers behind it a tap away.
    poll: { trip_id: TRIP, from_day: "2027-01-01", to_day: "2027-01-31", nights: 2, updated_at: T, decided_at: T },
    answers: [
      { traveler_id: ALEX, trip_id: TRIP, days: [...days("2027-01-08", "2027-01-10"), ...days("2027-01-15", "2027-01-17"), ...days("2027-01-22", "2027-01-24")], updated_at: T },
      { traveler_id: SAM, trip_id: TRIP, days: days("2027-01-14", "2027-01-18"), updated_at: T },
      { traveler_id: JORDAN, trip_id: TRIP, days: [...days("2027-01-08", "2027-01-10"), ...days("2027-01-15", "2027-01-17")], updated_at: T },
      { traveler_id: RILEY, trip_id: TRIP, days: days("2027-01-15", "2027-01-24"), updated_at: T },
    ],
    options: [
      stay("sample-stay-condo", "Slopeside condo", "Two bedrooms and a loft, a walk to the lift, shared hot tub.", 72000, "total", ALEX, "sample-condo", "Spruce Peak, Stowe"),
      stay("sample-stay-cabin", "Cabin on the Mountain Road", "Wood stove and a big kitchen, 10 minutes' drive to the lifts.", 31000, "night", SAM, null, "Mountain Road, Stowe"),
    ],
    votes: [
      { option_id: "sample-stay-condo", traveler_id: ALEX, vote: "yes" },
      { option_id: "sample-stay-condo", traveler_id: SAM, vote: "yes" },
      { option_id: "sample-stay-condo", traveler_id: RILEY, vote: "yes" },
      { option_id: "sample-stay-cabin", traveler_id: SAM, vote: "yes" },
      { option_id: "sample-stay-cabin", traveler_id: JORDAN, vote: "maybe" },
      { option_id: "sample-stay-cabin", traveler_id: RILEY, vote: "no" },
    ],
    comments: [
      { option_id: "sample-stay-condo", traveler_id: RILEY, body: "Walking to the lift beats scraping the car every morning.", updated_at: T },
      { option_id: "sample-stay-cabin", traveler_id: JORDAN, body: "Love the stove, but the drive adds up.", updated_at: T },
    ],
    done: [ALEX, SAM, RILEY].map((traveler_id) => ({ traveler_id, trip_id: TRIP, done_at: T })),
  },
};

function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

function stay(id: string, title: string, notes: string, cents: number, basis: LodgingOption["price_basis"], by: string, booked: string | null = null, place: string | null = null): LodgingOption {
  return { id, trip_id: TRIP, title, url: null, photo_url: null, price_cents: cents, price_basis: basis, notes, place, added_by: by, booked_item: booked, created_at: T };
}

function pack(id: string, text: string, category: Category, owner: string | null, p: Partial<PackingItem> = {}): PackingItem {
  return { id, trip_id: TRIP, text, category, shared: false, ai: false, traveler_id: owner, suggested_by: null, created_at: T, ...p };
}
