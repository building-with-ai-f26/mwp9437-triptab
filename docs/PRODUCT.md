# Product

<!-- impeccable:product-schema 1 -->

Drafted 12/7 from the repo's own record (docs/PRODUCT_VISION.md, CLAUDE.md, AGENTS.md, SECURITY.md) for Impeccable's init. Mike confirms or corrects it; docs/PRODUCT_VISION.md stays the authority on scope.

## Platform

web

## Users

Any group traveling together: friends, classmates, families, teams. Two roles in every group:

- **The organizer** (an Owner) starts the trip, pulls the group in and keeps it moving, and must never end up maintaining it alone.
- **Everyone else** (Owners or Viewers) joins from one group link, sees the plan, opts in or out, votes, and logs what they paid, mostly on a phone, often from the group chat.

The first real group is Mike's February Euro ski trip (about 7 to 10 friends, several stops, several people booking and paying different pieces).

## Product Purpose

One place to plan a group trip, run it and settle it: before, during and after. The group chat holds the ideas, Splitwise holds the money, and nobody holds the plan; TripTab holds all three, and the tab settles itself. Success is a trip where nobody keeps a spreadsheet or chases friends to join another app.

## Positioning

Plans, bookings and money live together: every plan says who pays (one bill split, or everyone pays their own), so the itinerary and the settle-up are the same data. AI does the typing (importing bookings, forwarded confirmations, ideas for empty slots) but nothing is saved without a person's review.

## Operating Context

- Phones first (390 px), laptops second (1280 px); both are checked for every screen.
- The group link dropped in a group chat is the way in; a friend's first minute is link, name, account, trip.
- Live at triptab.org; a read-only sample trip at /sample for anyone curious.
- Trip sections: Itinerary, Logistics (12/7: when everyone can go, where we stay, travel summary), Money, Actions, People; desktop adds an Overview.

## Capabilities and Constraints

- Timeline by day and part of day (morning, day, evening, night) with stays; plans are Suggested (dotted), Planned (solid card with the kind's stripe) or Confirmed (the green "$ ✓").
- Money in whole cents; fewest-payments settle-up; Venmo and Zelle links; TripTab never moves money.
- Row-level security on every table; per-account and per-trip caps; AI only from Edge Functions behind an Owner check, daily caps and a cost log.
- Budget: $50 beyond Claude Max; free tiers everywhere else.
- Terms: Owner, Viewer, Suggested, Planned, Confirmed, Settle up, Actions (was To do), the group link.

## Brand Commitments

- The name TripTab. The spring app's look, ported value by value (docs/DESIGN.md): Schibsted Grotesk for headings and body (italic for mood; Mike's call 12/12), the brown primary, sage, rose and indigo kind colors, glass over a destination photo.
- Text is always dark and easy to read (Mike's call, 11/16).
- Plain, friendly, short copy in full sentences; no em dashes anywhere.

## Evidence on Hand

- Real use: Mike's ski crew on triptab.org (PostHog replays and the feedback table, private to Mike; never quoted in the repo).
- Screenshots of every flow at 1280 and 390 in docs/screenshots/.
- No testimonials, customer logos or usage numbers to publish: never fabricate them (course integrity rule).

## Product Principles

1. It must never become a chore, for the organizer or anyone else.
2. Everyone on the trip can act on their own part (opt in, vote, log their own cost) without asking the organizer.
3. The plan and the money are one record.
4. AI proposes, people decide: nothing AI made is saved without a review.
5. Private stays private: own costs, packing lists and feedback are seen only by their person.

## Accessibility & Inclusion

Text contrast at least 4.5:1 (3:1 for large text), checked by e2e/contrast-check.cjs over the photo and glass; tap targets at least 44 px on phones.
