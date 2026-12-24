# TripTab design: the spring look, ported

The rebuild keeps the spring app's look (confirmed 11/9) and none of its data model. Every value below comes from the spring code at [github.com/mwp9437/triptab-RETIRED](https://github.com/mwp9437/triptab-RETIRED); the file it comes from is named on each section so the two can be compared line by line. Where the rebuild changes something, the change and the reason are marked **Rebuild:**.

## 1. Colors (palette)

From [spring `index.css`](https://github.com/mwp9437/triptab-RETIRED/blob/main/src/index.css) (the `:root` block of CSS variables, written as HSL) and `tailwind.config.ts` (which maps them to Tailwind color names). Hex values are converted from the HSL.

**Rebuild: lagoon and coral, and the split ticket (Mike's call, 12/24),** replacing spring's brown and ivory ("more modern, fun, mass appeal yet elegant"; no bronze). The token names are spring's, so `gold-dark`, `gold-light` and `sand` now hold blues. The status styling (section 7) didn't change.

| Token | Hex | Spring's | Used for |
| --- | --- | --- | --- |
| `background` | #f7fafb | #f9f8f5 | Page background behind the photo overlay |
| `foreground` (ink) | #181825 | same | Body text, the dark pill buttons in the landing header |
| `primary` (lagoon) | #006584 | #8c7054 | Primary buttons, links, where you are, focus rings, icon accents |
| `gold-dark` (deep lagoon) | #004d66 | #6a5239 | Day numbers, small colored text, pressed and hover |
| `gold-light`, `sand` | #e0eff3 | #ebe6e0, #f1ece4 | Tinted chips, secondary fills |
| `coral` | #ff8a70 | none | The logo's stub and small highlights (the morning end of the day line). Never words, never a button: white on it is under 3:1 |
| `foam` | #f1f7f9 | #f6f1e9 | The sticky bars and the phone's bottom bar |
| `tile` | #f4f9fa | #f7f4ef | A box inside a white card |
| `mist` | #dcecf1 | #efe6da | Initials, vote chips, the money filter's track |
| `muted` | #eef3f5 | #f2f0ed | Quiet fills |
| `muted-foreground` | hsl(225 16% 22%) | #6a7181 | Labels, times (darkened 11/16) |
| `border` | #dfe6e9 | #e5e1dc | Hairlines on solid surfaces |
| `stone` | #c3ced3 | #d2c7bc | The grabber on a phone sheet |
| `stone-dark` | #7c8a90 | #9d8c7b | Left stripe on stays |
| `meal` | #c8702a | primary | Left stripe on meals |
| `indigo` | #6d5ba8 | #506295 | Left stripe on transport: violet, since slate blue read as lagoon |
| `rose` | #d27988 | same | Left stripe on activities |
| `sage` | #75a390 | same | Left stripe on free time; the `$` expense badge |
| green-500 / green-600 (Tailwind defaults) | #22c55e / #16a34a | same | The confirmed check badge |
| `destructive` | #dc2828 | same | Delete |

Measured 12/24: white on lagoon 6.6:1 (white on the brown was 4.6), deep lagoon on mist 7.7:1. In a simulation of red-green color blindness, lagoon stays well apart from the green that means paid; the brown nearly matched it.

**The logo:** a trip ticket with a T cut through it, its stub torn off and lifted in coral, tilted 12 degrees. White ticket and coral stub on lagoon is the icon; on a white page the ticket is lagoon. `app/scripts/mark.cjs` holds the drawing (with a bolder one for 32px and under), `Brand.tsx` the same paths for the app. After a change to it, run `make-app-icons.cjs`, `make-og-image.cjs` and `make-email-header.cjs`. The email colors are in `supabase/functions/_shared/email.ts`.

`--radius` is `1rem` (16px). Cards and chips use `rounded-2xl` (16px) or `rounded-xl` (12px).

Spring also defined a `.dark` palette; it was never switched on in the app, so the rebuild leaves it out.

## 2. Typography

From [spring `index.css`](https://github.com/mwp9437/triptab-RETIRED/blob/main/src/index.css) (the Google Fonts `@import`, the `body` and `h1`..`h6` rules, `.font-display`, `.tracking-luxury`) and `tailwind.config.ts` (`fontFamily`).

- **Schibsted Grotesk** (Google Fonts, 400 to 900, with true italics) for everything: headings, body, inputs and buttons (Mike's call, 12/12, replacing spring's Playfair Display and DM Sans, which read as generic). Headings (`h1` to `h4` and `.font-display`) use it bold with `letter-spacing: -0.01em`. Headings that set the mood are italic: "Plan it. Split it. Live it." on the landing page, "Your Itinerary" and "My Trips".
- **Small uppercase labels:** `label-luxury`, 12px uppercase with `letter-spacing: 0.1em` (10px at 0.15em until 12/22). Used for the date under each day title and the section labels in the sidebar (`Dashboard.tsx`).
- Sizes: landing headline `text-3xl sm:text-4xl md:text-5xl font-bold italic`; page title `font-display font-bold text-lg`; item titles `font-body text-sm` (medium weight when solid, italic when suggested); meta lines `text-xs text-muted-foreground`.
- **Small text has a floor (12/22):** `text-xs` is 13px and carries every meta line; `text-2xs` is 12px, for tags, tab names and the week's narrow columns. Only initials in a circle and counts on a badge go to 11px. On a phone every field and dropdown is 16px, so iPhone Safari doesn't zoom the page. `app/e2e/readable-flow.cjs` checks all of it.
- **Names for Voice Control and screen readers (12/22):** a control's spoken name holds the words you see on it ("Fri 1/15: 2 plans"), and a plan card has no `aria-label`, so all of it is read.

## 3. Glass recipes

All from the `@layer utilities` block in [spring `index.css`](https://github.com/mwp9437/triptab-RETIRED/blob/main/src/index.css). The glass only works over a photo, so every screen sits on one (section 4).

| Class | Background | Blur | Border | Shadow | Used for |
| --- | --- | --- | --- | --- | --- |
| `.glass` | white 50% to 26%, top to bottom (8% until 12/24) | 10px, saturate 1.7 | white 55% | `0 2px 8px rgba(24,24,37,.08)`, lit top edge | Header pills, icon tiles, round buttons |
| `.glass-dark` | black 12% | `blur(8px) saturate(1.3)` | white 8% | inset white 10% | Dark chips (rare) |
| `.glass-card` | white 12% | `blur(12px) saturate(1.4) brightness(1.05)` | white 25% | `0 8px 32px rgba(0,0,0,.08)` plus inset highlights | Landing entry cards, trip cards |
| `.liquid` | `foam` at 70%, thicker toward the screen's edge | 11 to 20px, saturate 1.8, on a layer taller than the bar and clipped to it (Chrome leaves words sharp under a short blurred box) | white 70% | `0 8px 28px rgba(24,24,37,.16)`, lit top edge | **Rebuild (12/24):** the top bar, day strip, section tabs and the phone's floating bottom bar. Never a card with words or amounts |
| `.liquid-lead` | the lead color at 90% (from `--color-primary`, so a new palette carries over) | as `.liquid` | white 45% | lead color, 40% | The floating Add and the bottom bar's middle button |
| `.sheet-glass` | solid white inside a 7px rim of white 42% | 9px on the page behind, never inside the dialog | white 55% | `0 16px 48px rgba(0,0,0,.3)` | Every pop-up's edge; on a phone it floats 8px in |
| `.glass-card-solid` | white 25% | `blur(16px) saturate(1.4) brightness(1.05)` | white 30% | same as `.glass-card` | Sidebar cards (the readable layer); itinerary items were glass until 11/19 and are opaque white now (section 7) |
| `.glass-card-readable` | rgb(30,30,30) at 88% | `blur(20px) saturate(1.3)` | white 15% | `0 8px 32px rgba(0,0,0,.3)` | Dialogs and drawers: dark glass with white text |

**`.surface` (12/22, Mike OK'd 12/23):** Money, Actions, People and the Overview cards are opaque white like the itinerary's cards (black 7% border, `0 4px 16px rgba(0,0,0,.08)`), with `tile` for a box inside a card. `.glass-card-solid` stays on Logistics and Explore.

All four transition `all 0.3s cubic-bezier(0.4, 0, 0.2, 1)`.

**Spring's mobile fix, kept:** inside dialogs and drawers, `backdrop-filter` breaks on mobile WebKit, so `.glass-card-readable` falls back to a fully opaque `rgb(30,30,30)` there ([spring `index.css`](https://github.com/mwp9437/triptab-RETIRED/blob/main/src/index.css), the `[role="dialog"]` rules). The rebuild's one dialog uses the opaque version from the start.

**Inputs on glass** ([spring `ExistingTripSetup.tsx`](https://github.com/mwp9437/triptab-RETIRED)): `rounded-xl border-border/50 bg-white/50 backdrop-blur-sm`, going to `bg-white/80` on focus.

## 4. Photography and page frame

- **Landing:** full-bleed golden-hour beach (`photo-1507525428034-b723cf961d3e` on Unsplash) with a slow Ken Burns zoom (`.bg-kenburns`: scale 1.00 to 1.04 over 25s, [spring `index.css`](https://github.com/mwp9437/triptab-RETIRED/blob/main/src/index.css)) and a top-and-bottom dark gradient, `rgba(0,0,0,.35)` at the edges to clear at the middle (`LandingHub.tsx`). Text on it is white with `drop-shadow`.
- **Trip screens:** a destination photo, fixed behind everything, picked by matching the destination against a list of curated Unsplash photo ids (Paris, Barcelona, Switzerland and about 45 more), else one of three travel fallbacks chosen by a hash of the name (`Dashboard.tsx`, `DESTINATION_PHOTOS`, `getDestinationImageUrl`). Over it: `bg-gradient-to-b from-background/40 via-background/45 to-background/55 backdrop-blur-sm`, so the photo reads as a warm, soft wash and the glass stays legible.
- **My Trips:** the same frame with a bundled resort photo and a slightly heavier overlay (`/50 via /55 to /65`, `MyTrips.tsx`).

**Rebuild:** the same photo list and overlay. The rebuild adds Chamonix, Andorra and an Alps fallback for the ski trip, since the spring list had none of its stops.

## 5. Components: buttons

- **Primary** ([spring `ExistingTripSetup.tsx`](https://github.com/mwp9437/triptab-RETIRED), the submit button): `bg-primary text-primary-foreground h-11 px-6 shadow-lg shadow-primary/20 font-display font-semibold`, brown with white text, the display weight on the label.
- **Header pills** (`LandingHub.tsx`, `WizardContainer.tsx`): `rounded-full bg-foreground text-background`, charcoal pills.
- **Glass buttons** (`Dashboard.tsx` header, `InviteModal.tsx`): `rounded-xl border-white/20 glass hover:bg-white/30`.
- **Small action buttons on items** (`Dashboard.tsx`): `px-2.5 py-1.5 min-h-[36px] min-w-[44px] rounded-lg border border-white/20 text-xs`, turning `bg-primary/15 text-primary` on hover. The 44px minimum is a phone tap target.

**Rebuild:** the vision calls for pill buttons, so the primary button keeps spring's shadow (brown until 12/24, lagoon since) and bold label and takes the header pills' `rounded-full` shape. Header actions stay glass. On a white surface the second button is `quiet` (white, thin dark outline, 12/22), so each card has one lagoon button.

## 6. The itinerary timeline

From `Dashboard.tsx` (the "Left: Itinerary" column).

- **Layout:** two columns at `lg` (1024px) and up: the itinerary on the left (`flex-1`) and a 380px glass sidebar on the right with actions and money. On phones, a three-way tab toggle (Schedule, Details, Expenses) sits under the header: `flex-1 py-2 rounded-xl text-sm font-display font-semibold`, the active tab as `glass-card shadow-md`.
- **Sticky header:** `liquid` (spring: `glass-card`), trip name in `font-display font-bold`.
- **Day chips:** a sticky, horizontally scrolling row (`sticky top-0 z-30 glass-card overflow-x-auto`). Each chip is `glass rounded-2xl min-w-[36px] sm:min-w-[40px]` with the weekday in bold over the date number; tapping scrolls to that day. **Rebuild:** the chip shows the actual day, "Thu" over "2/5", per the vision (spring showed only "T" over "5").
- **Day header:** a 40px `glass rounded-2xl` tile with the day number in brown bold (deep lagoon since 12/24), then the day title in semibold and the date as a small uppercase `tracking-luxury` label, then a round glass `+` button.
- **Items:** indented 52px from the day header, over a vertical hairline (`absolute left-4 w-px bg-border/40`). Each item is a `glass-card-solid rounded-2xl p-3.5` card with a 4px left stripe colored by kind (indigo transport, rose activity, gold meal, sage free time). Height scales with duration (56 to 140px). A meta line under the title shows a clock with the times and a pin with the place.
- **Stays:** after the day's items, separated by `border-t border-border/30`: a `glass rounded-2xl p-3` row with a 32px `bg-primary/10` bed tile, "Check in: Name @ 3 PM" on the first night, "Check out: Name @ 11 AM" on the last, the place, and the price "/night". A day with no stay shows a dashed "Add lodging" placeholder with a sparkle.
- **Empty slots:** spring guessed missing slots from clock times (Morning Activity 9 to 12, Evening Plans 18 to 21) and drew a dashed placeholder for each: `rounded-2xl border-2 border-dashed border-white/20 bg-white/5`, italic muted title, two buttons ("Add to itinerary" in `bg-primary/15 text-primary`, "See alternatives" ghost).

**Rebuild:** the vision replaces clock times with four named parts of the day. Morning, Day, Evening and Night run down the left of each day as small uppercase `tracking-luxury` labels, and each part holds that part's items, so the day reads without timestamps. An empty part shows a faint dashed "+ Add" slot in the spring placeholder style. The stay row closes each day as in spring. Item times are optional.

**Spans (T5, 11/24, C58):** a plan that runs across parts of one day is one card as tall as those rows (spring's "height scales with duration"), not a card plus "continues" rows; the labels on the left stay where they are, and the parts it covers have no "+ Add" slot. Two plans that overlap sit side by side, and a plan in one part inside a span gets a column beside it. A flight across midnight is one card on the day it leaves, through Night; on the arrival day a single slim line ("Lands 7:25 AM": the white card without its shadow, text at 75%) covers Morning through the part it lands in. The week view draws the same.

## 7. Status styling

From `Dashboard.tsx` (the item card and the stay row) and `EditablePrice.tsx`.

| State | Spring styling |
| --- | --- |
| Suggested | Faint on purpose: `!bg-white/10` instead of the solid glass, a dashed 4px left border `border-l-muted-foreground/30` instead of the kind color, a brown sparkle icon at 50% (`text-primary/50`) instead of the kind icon, the title in `italic text-muted-foreground`, and the price as `~$25 est.` in `text-muted-foreground/70`. Confirm, Remix and Remove buttons under it. |
| Confirmed | Solid: `glass-card-solid`, the kind's colored left stripe, the kind icon at 70%, the title `font-medium`, the exact price with no tilde and no "est.", and a 20px green check badge in the top right (`bg-green-500/20 text-green-600`). |
| Expense logged | A 20px sage `$` badge (`bg-sage/20 text-sage text-[10px] font-bold`), next to the check. The vision's green "$ ✓" is these two badges side by side. |
| Opted out | The whole card at `opacity-50`. |
| Price | `EditablePrice.tsx`: an estimate shows `~` before the dollar sign and a small "est." after; an exact price shows neither. |

**Rebuild:** three statuses instead of two (the vision: Suggested, Planned, Confirmed, and Confirmed means paid).

- **Suggested:** changed 11/16 (Mike's walkthrough: faint text was hard to read). The same glass and dark text as Planned, marked by a 2px dotted outline in the text color at 55% and no kind stripe, with the lagoon sparkle icon. The price keeps `~` and "est.".
- **Planned:** new. Solid glass and the kind's stripe, so it reads as decided, but the price keeps `~` and "est." and there is no badge yet.
- **Confirmed:** changed 11/20 (C21, Mike's call): Confirmed means it's happening, with or without a cost. A confirmed plan whose cost isn't in yet (a christening, a car rental before its price is known) shows a plain green check (`bg-green-500/20 text-green-700`, no "$") and keeps its "~$45 est."; once its cost is in (the bill, or everyone's own line) it shows the green "$ ✓" and the exact price. The legend reads "Confirmed ✓ · Paid $✓".
- Opted out: what's on the card fades to 50%; the card itself stays opaque (since 11/19).
- **Every plan card is opaque white (Mike's 11/19 review),** across the board: the day view, stays, overnight rows, the week view and the card you drag. `.item-card` is `#fff` with a hairline `rgba(0,0,0,.07)` border, the kind's 4px stripe and a soft `0 4px 16px rgba(0,0,0,.08)` shadow; no backdrop blur, so the trip photo never shows through. A slot a plan runs on into keeps the white, drops the shadow and sets its text at 75%.
- **Who's going (11/19):** on a trip of two or more, each card ends with the initials of who's in, as 24px opaque circles (`mist`, 9px bold, a 2px white ring, overlapping by 2px), you first, up to four, or three and a `+N`. When the whole group is in it says Everyone instead. The card's label reads the names ("You, Test Traveler and Vic are in"). The old "3 of 4 in" and "1 on it" counts are gone on those trips.

## 8. Dialogs

Spring used a centered Radix dialog on desktop and a bottom drawer on phones, both `glass-card-readable` (`AddActivityModal.tsx`, `AccommodationHub.tsx`), and the phone version broke through four fix attempts (the vision's "rules for the rebuild"). **Rebuild:** one dialog component, the opaque dark version of `glass-card-readable`, centered on desktop and pinned to the bottom of the screen at phone width with its own scroll, checked at 390px on every build.

**Light sheets (12/22, Mike OK'd 12/23):** every dialog is now an opaque white sheet with dark text (`.sheet` in `index.css`, which turns the old white tints dark inside a sheet), with a grabber on phones and swipe down to close. A plan opens to read first (`PlanView.tsx`): status in words, when, where, cost, who's going, then Edit for owners. The sign-in, join and password cards over a photo stay `glass-card-readable`.

**Questions (12/22):** TripTab asks its own, never the browser's "triptab.org says" box. `ConfirmSheet` is a light sheet (`background`, dark text) like the other sheets: at the bottom on phones, a small card in the middle on desktop. The title names the thing ("Remove Chalet?"), one line says what happens and whether it comes back, and the button names the act: `destructive` red when something goes, lagoon otherwise, with Cancel under it. Anything Undo can put straight back (a to-do, asking for dates) skips the question and shows the note with Undo.

## 9. Pod feedback

The pod's 11/10 feedback (less glass, darker text, the popup's position) was about the broken spring app, so it was never applied as such. Text went dark on 11/16 (section 7). The pod tried this build on 11/17; their notes are on the runbook's Product Vision tab under Raised 11/17, and one changes section 8 when it is built: on a phone the Add a plan dialog should open where you are.
