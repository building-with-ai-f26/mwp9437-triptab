# Sponsor Memo: TripTab

**From:** Mike Pezza · **Date:** December 14, 2026 · **Product:** [triptab.org](https://triptab.org), one place for a group trip's plan and its money

## My call: continue

Real money already moves through TripTab. Eight friends are planning a February ski trip in it: seven joined, $7,805 of shared costs sit on the trip, and four friends have paid me back through it, $3,246 in all (two logged their payment themselves, with no help from me). After paying, one said "that was quite easy." I want to keep building it past the course.

## The gap

Every group trip has an organizer who becomes the unpaid travel agent and debt collector. The plan lives in a Google Doc, the votes in a group chat, the money in Splitwise, and nothing ties a booking to who owes what. In TripTab, a booking lands on the plan and everyone's share updates.

## Six weeks in

- **Built:** live since November 18, about 164 merged pull requests: itinerary, splits in any currency, deposit and balance schedules, date poll and lodging votes, an Explore map, AI import of booking emails and AI trip ideas.
- **Used:** 13 accounts, 5 trips from 3 organizers, 15 of 17 invited travelers joined, 16 people across 69 sessions in PostHog. $10,142 in costs tracked and $3,309 in payments recorded.

## What I realistically need

Not smarter AI. Claude Haiku 5.5 at low effort passes its 10-case evals at 9 or 10 of 10 per run (Explore 13 of 13) for about a cent a call. I need booking plumbing and real groups: affiliate links for lodging (Stay22, covering Booking.com, Expedia and Vrbo) and activities (Viator, GetYourGuide), a flight search API, a home-screen install for phones, and 2 or 3 spring treks of 10 to 40 people to test what my 8-person trip can't.

## Costs

**Invested so far:** $12 cash (the domain) and about 52 hours. My Claude Max plan ($100 a month, already paid and shared with other work) covered the coding agent and every API call: $6.98 at list price, $1.03 for 112 production calls and $5.95 for evals and tests. Google, Cloudflare, Supabase, Resend and PostHog all stayed on free tiers.

**Fixed, once real groups arrive:** about $50 a month: Supabase Pro $25, Cloudflare Workers Paid $5, Resend Pro $20, the domain $1. Three months: about $150 ($450 counting Claude Max).

**Variable:** about $0.50 per active trip past the free tiers: roughly 20 Haiku 5.5 calls at $0.009 ($0.20) and 10 place searches at $0.032 ($0.32).

## How it makes money

Groups never pay. TripTab earns an affiliate fee when the group books lodging, activities, transit or restaurants from the plan. Published rates: Viator pays 8% on activities (its partner site), GetYourGuide about 8%, and hotel programs about 4% (Expedia's creator program says up to 4%; Booking.com pays 25 to 40% of its own commission). At 4%, a trip like ours ($7,805 on the books) returns about $300 against $0.50 of cost.

## Where I need help

- **Domain expertise:** someone who has run travel affiliate partnerships, on which programs pay for group bookings and how attribution works when one person books for eight.
- **A meeting:** introductions to club and trip leaders across NYU beyond Stern (undergraduate clubs, Greek life, the other graduate schools). I know the Stern trek leaders and can run pilots there myself. Groups outside my network, at 10 to 40 people, test whether organizers who have never met me pick TripTab up, and give me the numbers an affiliate partner will ask for.
