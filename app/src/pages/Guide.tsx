import type { ReactNode } from "react";
import { Link } from "react-router";
import { TopBar } from "../components/TopBar";
import { PhotoFrame } from "../components/ui";
import { useAuth } from "../lib/auth";
import { LANDING_PHOTO } from "../lib/photos";

/**
 * How TripTab works: the written guide (Mike's call 11/23), open to anyone and one tap away on
 * every signed-in page through Help. It says what the app does today: change it with the features
 * it describes, the same as the privacy page. Show me around, on a trip, is the short tour of the
 * same things.
 */
const UPDATED = "December 24, 2026";

const SECTIONS: { id: string; title: string; body: ReactNode }[] = [
  {
    id: "start",
    title: "Start a trip and get everyone in",
    body: (
      <ul>
        <li>
          <b>Start a trip</b> with its stops and dates, or describe it in your own words and let TripTab set it up for
          you to check. Not sure of the dates yet? Pick rough ones and ask the group on Logistics.
        </li>
        <li>
          <b>Your trips</b> are sorted into Happening now, Coming up and Past trips. To look around first, open{" "}
          <Link to="/sample">the sample trip</Link>: nothing there is saved.
        </li>
        <li>
          <b>Invite the group:</b> tap Invite and drop the group link in your group chat, where it shows the trip's name,
          dates, photo and who's in, never a cost. Before signing up, a friend
          sees who invited them, who's coming and the next few plans. They pick their name, make an account and they're
          on the trip.
        </li>
        <li>
          <b>Owners and Viewers:</b> Owners add and change plans, costs and people. Viewers see everything, say whether
          they're in, vote, and check off their own to-dos.
        </li>
      </ul>
    ),
  },
  {
    id: "plans",
    title: "Plans",
    body: (
      <ul>
        <li>
          <b>What's next</b>, at the top, says what's worth doing now: a vote to cast, a night with nowhere to stay, an
          open part of a day, a snow or rain day coming, or what you owe.
        </li>
        <li>
          <b>Today</b> takes the top while the trip is on: what's happening now and next, where you're staying tonight,
          directions, and the cost form a tap away. TripTab opens on it if you have one trip under way.
        </li>
        <li>
          <b>The weather</b> shows on each day once it's within 10 days: the high and low in °F, and any new snow or
          likely rain. It's the forecast for the stop's town, so expect it colder up a mountain.
        </li>
        <li>
          <b>The itinerary</b> runs day by day, morning to night, with where everyone's staying. Each day says what's
          planned and what's still open, and an open part of a day has Add (and Ideas, for Owners) right there.
          Week shows the whole trip at once, and Map puts the plans and places to stay on a map.
        </li>
        <li>
          <b>Suggested, Planned, Confirmed:</b> a Suggested plan has a dotted outline and says who suggested it, a
          Planned one is solid, a Confirmed one has a green check, and a paid one a green $ check.
        </li>
        <li>
          <b>Tap a plan</b> to see its details; owners tap <b>Edit</b> there to change it. Say <b>I'm in</b> or <b>I'm out</b>, so the plan and its bill only count
          the people going. The strip at the top of a trip lists every plan with where you stand, <b>You're in</b> or{" "}
          <b>You're out</b>, and a <b>Join</b> or <b>Drop</b> button to change it. On a Suggested plan, tap <b>I want this</b> so the group can see which ideas are popular.
        </li>
        <li>
          <b>Add a plan</b> with Add (on a phone, the + in the bottom bar), or tap Add on any open part of a day. Type
          part of a place's name and tap Search to fill in where it is. Owners can drag a plan to another day or part
          of the day (on a phone, press and hold first).
        </li>
        <li>
          <b>Import</b> reads a pasted booking email, a PDF or a screenshot and turns it into plans. <b>Ask AI</b>{" "}
          suggests ideas for the trip in your own words, and Past asks keeps what you asked before. On a plan,{" "}
          <b>See alternatives</b> asks for other ideas like it, same day and time. Nothing is added until you've looked
          it over; if you close the review, it waits on the trip.
        </li>
        <li>
          <b>Forward bookings by email:</b> each trip has its own address (under Import). Forward a confirmation to it
          and the plans wait for an Owner to review. To forward from another address of yours, add it under Also
          forward from on your profile.
        </li>
        <li>
          <b>Calendar and PDF:</b> add your plans to your own calendar (all of them, or just the
          types, statuses and days you choose), or print the trip.
        </li>
        <li>
          <b>Trip settings:</b> an Owner taps the trip's name at the top (it has a pencil), or Settings beside it, to rename
          the trip, change its stops and dates, or delete it. Stops and dates, in Travel and lodging, opens the same place.
        </li>
        <li>
          <b>Recently deleted:</b> deleted something by mistake? Tap Undo on the note that comes up, or find it for 30 days
          in Recently deleted: at the bottom of the trip for plans, payments and costs, and at the bottom of My trips for
          whole trips. Restore puts it back as it was, with its bill, payments and who's in. A deleted to-do has Undo on
          its note, but isn't kept in Recently deleted.
        </li>
        <li>
          <b>Something looks wrong:</b> a payment that names you, but didn't happen? Tap it in Money and delete it. An Owner
          can also clear a cost that charges other people, and tap Wrong person? in People if someone joined as somebody else.
        </li>
      </ul>
    ),
  },
  {
    id: "logistics",
    title: "Logistics",
    body: (
      <ul>
        <li>
          <b>When can everyone go?</b> An Owner picks a few weeks that could work and how many nights. Each person marks
          the days they can go, and TripTab ranks the dates that suit the most people. Use these dates moves the trip
          there.
        </li>
        <li>
          <b>Where we stay:</b> Search opens Airbnb or Vrbo for the stop and dates. Paste a listing's link and TripTab
          fills in what it can, such as the name, photo and price; if the price is missing, set your dates on the listing, take a screenshot
          and use Fill in from a screenshot. Everyone votes Yes, Maybe or No and can comment, and an Owner taps Book this
          one to put the winner on the itinerary.
        </li>
        <li>
          <b>Travel and lodging</b> shows everyone's flights and stays, by person or by plan, so you can see who's on
          which flight and who still has nothing booked.
        </li>
      </ul>
    ),
  },
  {
    id: "money",
    title: "Money",
    body: (
      <ul>
        <li>
          <b>Confirm and log the cost:</b> when a plan is booked, an Owner enters what it cost, who paid and who's in.
          TripTab splits it. A plan where everyone pays their own keeps each person's cost to themselves; if you bought
          for some of the others too, select them when you log yours and they owe you their part.
        </li>
        <li>
          <b>Your balance</b> is on Money: what you owe or are owed, and everyone else's.
        </li>
        <li>
          <b>Settle up</b> shows the fewest payments that make everyone even. Pay with Venmo opens Venmo with the amount
          filled in; for Zelle, copy their number or email. Record a payment once it's made. TripTab never moves money itself.
        </li>
        <li>
          <b>Paying in parts:</b> a deposit now and the rest later can be added as separate payments, with when each is
          due. The ones still to come show on Money and Actions.
        </li>
        <li>
          <b>Other currencies:</b> enter any cost, your own included, in euros or another currency. It's shown in
          dollars at that day's rate, or at what your card actually charged if you add it.
        </li>
      </ul>
    ),
  },
  {
    id: "todo",
    title: "Actions",
    body: (
      <ul>
        <li>What still needs doing before the trip, who's on it and by when. Check yours off when it's done.</li>
        <li>
          Local tips for each place you stay (getting around, tipping, hello and thank you, the usual weather) and your own
          packing list, which only you see. An Owner taps Get tips and packing ideas; the ideas they keep are
          suggested to everyone, and each person adds them to their list or says no thanks. Check off what you've packed, and
          suggest any line of yours to everyone with the megaphone. Group things like a speaker sit apart: check one if you're bringing it.
        </li>
      </ul>
    ),
  },
  {
    id: "you",
    title: "You: your profile",
    body: (
      <ul>
        <li>
          <b>Fill it in once:</b> your name, Venmo, Zelle and phone go on every trip you're on and every trip you join.
        </li>
        <li>
          <b>The lock:</b> locked, only you can change your Venmo, Zelle and phone. Unlocked, an Owner of a trip you're
          on can add or fix them for that trip.
        </li>
        <li>
          <b>What you like:</b> an optional list of foods and things to do. It's private unless you share it, and it
          helps AI help suggest plans the group will like.
        </li>
      </ul>
    ),
  },
  {
    id: "home-screen",
    title: "On your phone's home screen",
    body: (
      <ul>
        <li>
          <b>iPhone:</b> tap Share in your browser (in Safari it can be behind the ... button), then Add to Home Screen. Under
          Trip, on a phone, Add TripTab to your home screen shows the steps. The home screen app keeps its own sign-in, so you sign in there once.
        </li>
        <li>
          <b>Android:</b> open triptab.org in Chrome, open its menu, then Add to Home screen or Install app.
        </li>
        <li>
          <b>With no connection,</b> the last trip you opened is there to read: plans, people and money. Adding or
          changing anything waits until you're back online. Signing out removes it from the phone.
        </li>
      </ul>
    ),
  },
  {
    id: "phone",
    title: "On a phone or a computer",
    body: (
      <ul>
        <li>
          The bar along the bottom switches between Itinerary, Logistics, Money, Actions and People, with + in the
          middle to add a plan. Each one keeps its place when you come back to it.
        </li>
        <li>
          On a computer the same sections are tabs across the top, after <b>Overview</b>, which shows What's next and
          the itinerary with Money, Actions and People beside it.
        </li>
      </ul>
    ),
  },
  {
    id: "help",
    title: "Help and feedback",
    body: (
      <ul>
        <li>
          <b>Show me around</b> is a one-minute tour of a trip. Open it any time from Help on a trip.
        </li>
        <li>
          <b>Send feedback</b> from Help to report a bug or ask for a feature. It goes to the person who builds TripTab.
        </li>
        <li>
          <Link to="/privacy">How TripTab uses your data</Link> says what TripTab keeps and who sees it.
        </li>
      </ul>
    ),
  },
];

export default function Guide() {
  const { user } = useAuth();
  return (
    <div className="relative min-h-dvh">
      <PhotoFrame src={LANDING_PHOTO} tone="landing" />
      <div className="relative z-10">
        <TopBar
          back={user ? { to: "/trips", label: "My trips" } : { to: "/", label: "Home" }}
          title="Guide"
          subtitle={`Updated ${UPDATED}`}
        />
        <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
          <article className="glass-card-solid rounded-3xl !bg-foam/94 p-6 text-foreground sm:p-10">
            <h1 className="mb-2 font-display text-3xl font-bold italic sm:text-4xl">How TripTab works</h1>
            <p className="mb-6 text-base">
              One place to plan a group trip, run it and settle it. Here's what each part does.
            </p>
            <nav aria-label="In this guide" className="mb-8 flex flex-wrap gap-2">
              {SECTIONS.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-foreground/15 bg-white/60 px-3.5 text-sm font-semibold text-foreground hover:bg-white"
                >
                  {s.title}
                </a>
              ))}
            </nav>
            {SECTIONS.map((s) => (
              <section key={s.id} id={s.id} className="mb-7 scroll-mt-20 last:mb-0">
                <h2 className="mb-2 font-display text-xl font-bold">{s.title}</h2>
                <div className="space-y-2 text-sm leading-relaxed sm:text-base [&_a]:font-semibold [&_a]:underline [&_a]:underline-offset-4 [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_ul]:space-y-2">
                  {s.body}
                </div>
              </section>
            ))}
          </article>
        </main>
      </div>
    </div>
  );
}
