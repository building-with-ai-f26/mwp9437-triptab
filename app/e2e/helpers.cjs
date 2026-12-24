// Shared pieces for the Playwright click-throughs (build4 onward).
// Every run is tagged test_run in PostHog (src/lib/analytics.ts) so dashboards leave it out.
// PostHog drops events from browsers that look automated, so runs present a normal Chrome.
const path = require('path');
const { devices } = require('playwright');

// E2E_SHOTS sends a run's screenshots elsewhere (a full re-run that shouldn't rewrite the committed ones).
const OUT = process.env.E2E_SHOTS || path.join(__dirname, '..', '..', 'docs', 'screenshots');
// E2E_BASE points the flows at another copy of the app, such as a pull request's Preview (which
// uses TripTab dev). Don't point a flow that signs people up at https://triptab.org: production is
// for real users, and the flows make accounts. The one exception is e2e/rls-proof.cjs (C14).
const BASE = process.env.E2E_BASE || 'http://localhost:5173';
const run = Math.random().toString(36).slice(2, 7);
const PW = `demo-${run}-Passw0rd`;
const DESKTOP = {
  viewport: { width: 1280, height: 800 },
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['iPhone 13'].userAgent };
const errors = [];

/** A plan opens to read, with Edit a tap away (12/22). The flows check the form, so an Owner's Edit
 *  is tapped as soon as it shows. */
const autoEdit = (ctx) =>
  ctx.addInitScript(() => {
    const tap = () => document.querySelector('dialog[open] [data-testid="plan-edit"]')?.click();
    new MutationObserver(tap).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  });

/** Pass { readView: true } to see a plan the way a person does, before Edit. */
async function context(browser, opts, { readView = false } = {}) {
  // Against a built copy (E2E_BASE), the home screen app's service worker would answer before a flow's faked replies.
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
  if (!readView) await autoEdit(ctx);
  await ctx.addInitScript(() => {
    try { localStorage.setItem('triptab.test_run', '1'); } catch {}
    // The flows check other things; tour-flow checks Show me around itself.
    try { localStorage.setItem('triptab.tour_seen', '1'); } catch {}
    // Nor the home screen pop-up: home-screen-ask-flow checks that.
    try { if (!localStorage.getItem('triptab.home_screen_ask')) localStorage.setItem('triptab.home_screen_ask', JSON.stringify({ times: 3, last: Date.now() })); } catch {}
    // Settle up asks how people pay you once (C45); first-minute-flow and pay-info-flow check that themselves.
    try { localStorage.setItem('triptab.pay_asked', '1'); } catch {}
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
    Object.defineProperty(navigator, 'userAgentData', { get: () => ({ brands: [{ brand: 'Google Chrome', version: '131' }], mobile: false, platform: 'Windows' }) });
  });
  return ctx;
}

function watch(page, who) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${who}: ${m.text()}`); });
  // A server error names its address (without the query, which can hold a token), so a 502 says where it came from.
  page.on('response', (r) => { if (r.status() >= 500) errors.push(`${who}: ${r.status()} from ${r.url().split('?')[0]}`); });
  // Nothing in TripTab uses the browser's own boxes since 12/22 ("triptab.org says"): one showing up is a bug.
  page.on('dialog', (d) => { errors.push(`${who}: browser ${d.type()} box: ${d.message()}`); d.dismiss().catch(() => {}); });
  page.on('pageerror', (e) => errors.push(`${who}: ${e}`));
  return page;
}

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 80 });
// The open dialog, leaving out the in-app question (below), which opens over it.
const dlg = (page) => page.locator('dialog[open]:not([data-testid="confirm-sheet"])');
/** TripTab's own question sheet (12/22): waits for it, answers it, and returns what it said. */
const sheet = (page) => page.locator('dialog[open][data-testid="confirm-sheet"]');
async function answerSheet(page, button) {
  const s = sheet(page);
  await s.waitFor();
  const said = (await s.innerText()).replace(/\s+/g, ' ').trim();
  await s.getByRole('button', { name: button, exact: true }).click();
  await s.waitFor({ state: 'detached' });
  return said;
}
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/**
 * Where Google sign-in is on, the sign-in form starts with Google and keeps email behind "Use email
 * and a password instead" (Mike's 11/18 call). Opens the email form if it's folded; does nothing if
 * it's already open (or Google is off).
 */
async function withEmail(page) {
  const fold = page.getByRole('button', { name: 'Use email and a password instead' });
  await Promise.race([fold.waitFor(), page.getByLabel('Email').waitFor()]);
  if (await fold.isVisible()) await fold.click();
  await page.getByLabel('Email').waitFor();
}

async function signUp(page, name, who) {
  await withEmail(page);
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(`demo-${run}-${who}@example.com`);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create account' }).click();
}

/** Signs up as the owner and starts the ski trip example; returns the trip URL. */
async function startSkiTrip(page, who = 'owner') {
  await page.goto(`${BASE}/sign-in?next=/trips/new`);
  await signUp(page, 'Mike', who);
  await page.waitForURL(/\/trips\/new/);
  await page.getByRole('button', { name: 'Fill in the ski trip example' }).click();
  await page.getByRole('button', { name: 'Start the trip' }).click();
  await page.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  return page.url();
}

/**
 * The plan dialog folds cost (with who pays and Confirm) and times away until they're used (Mike's
 * 11/19 review). These open a fold if it's shut, and leave it alone if it's open.
 */
async function openFold(d, name) {
  const b = d.getByRole('button', { name });
  // T14: a flight or transfer has no Times fold; its Departs and Lands fields are always shown.
  if (!(await b.count())) return;
  if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
}
const openCost = (d) => openFold(d, /^Cost/);
const openTimes = (d) => openFold(d, /^Times/);

/** On a phone a day with nothing on it is folded to one row (11/23): unfold it to reach its slots. */
async function showDay(page, day) {
  const fold = page.locator(`#day-${day}[data-folded]`).getByRole('button', { name: /^Show / });
  if (await fold.count()) await fold.click();
}

async function addPlan(page, day, slot, f) {
  await showDay(page, day);
  await page.locator(`#day-${day}`).getByRole('button', { name: slot }).click();
  const d = dlg(page);
  await d.getByLabel('What').fill(f.title);
  if (f.kind) await d.getByRole('radio', { name: f.kind }).click();
  if (f.checkout) await d.getByLabel('Check out').selectOption(f.checkout);
  if (f.status) await d.getByRole('radio', { name: f.status }).click();
  // Cost starts folded (11/17): open it only when the plan has one.
  if (f.est || f.perPerson) await openCost(d);
  if (f.est) await d.getByLabel(/Estimated/).fill(f.est);
  if (f.perPerson) await d.getByRole('radio', { name: 'Per person' }).click();
  await d.getByRole('button', { name: 'Add to trip' }).click();
  await page.locator(`#day-${day}`).getByText(f.title).first().waitFor();
}

/**
 * Travel and lodging: in a laptop's Overview sidebar, always open. (It left the top of the itinerary
 * for Logistics on 12/7; a trip without Logistics still has the line there, opened here if it's shut.)
 */
async function openTravel(page) {
  const t = page.locator('section[aria-labelledby="travel-title"]').first().getByTestId('travel-toggle');
  if ((await t.count()) && (await t.getAttribute('aria-expanded')) === 'false') await t.click();
}

/** Signs in to an account an earlier signUp(page, name, who) made, through the Sign in tab. */
/**
 * Lands on the trip after picking a name and signing up. Since C45 (11/23) that joins on its own;
 * someone already signed in whose name was offered ("Join as Julia?") taps Join the trip once.
 * There's no pay step here any more: Settle up asks. Always returns false (no pay step showed).
 */
async function joinTrip(page) {
  const button = page.getByRole('button', { name: 'Join the trip' });
  const landed = /\/trips\/[0-9a-f-]{36}$/;
  await Promise.race([button.waitFor(), page.waitForURL(landed)]);
  if (!landed.test(page.url()) && (await button.isVisible())) await button.click();
  await page.waitForURL(landed);
  return false;
}

/**
 * Three ways to add (T9, Mike's C59, 11/24): on a laptop, Import, Add and Ask AI buttons over the
 * itinerary; on a phone, the floating Add on the itinerary opens a sheet with the three. The old choices still map:
 * 'I have bookings' is Import, 'Give me ideas' is Ask AI.
 */
async function pickAdd(page, name) {
  const buttons = page.locator('[data-tour="add"]');
  if (await buttons.isVisible().catch(() => false)) {
    await buttons.getByRole('button', { name, exact: true }).click();
  } else {
    // A phone's Add floats on the itinerary only (12/13).
    const add = page.getByRole('button', { name: 'Add to the trip' });
    if (!(await add.isVisible().catch(() => false))) await page.getByTestId('bottom-bar').getByRole('tab', { name: 'Itinerary' }).click();
    await add.click();
    await dlg(page).getByTestId('add-choices').getByRole('button', { name: new RegExp(`^${name}`) }).click();
  }
}
async function openAi(page, choice) {
  await pickAdd(page, /^I have bookings/.test(choice) ? 'Import' : /^Give me ideas/.test(choice) ? 'Ask AI' : choice);
}
/** Add a plan by hand (T9's Add): the plan dialog. */
const addByHand = (page) => pickAdd(page, 'Add');

async function signIn(page, who) {
  await withEmail(page);
  await page.getByRole('tab', { name: 'Sign in' }).click();
  await page.getByLabel('Email').fill(`demo-${run}-${who}@example.com`);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/**
 * Actions sits under Logistics (Mike's call, 12/12): open the Logistics tab (bottom bar or top tabs),
 * back to its rows if a page is open, then the Actions row.
 */
async function openActions(page) {
  await openLogistics(page, 'actions');
  await page.locator('section[aria-labelledby="actions-title"]').waitFor();
}

/** A page of the Logistics tab: 'dates', 'transit' (flights and transfers), 'lodging' (stays) or 'actions'. */
async function openLogistics(page, row) {
  const tab = page.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible').getByRole('tab', { name: 'Logistics' });
  await tab.click();
  const back = page.getByTestId('logistics-back');
  if (await back.isVisible().catch(() => false)) await back.click();
  await page.getByTestId(`logistics-row-${row}`).click();
}

/**
 * Trip settings (name, stops and dates): Stops and dates in Travel and lodging on a laptop's
 * Overview; on a phone, its row on the Trip tab (12/13).
 */
async function openStops(page) {
  await page.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible').first().waitFor();
  if (await page.getByTestId('bottom-bar').isVisible()) {
    await openPeople(page);
    await page.getByTestId('more-settings').click();
  } else {
    await page.getByRole('tab', { name: 'Overview' }).click();
    await page.getByRole('button', { name: 'Stops and dates' }).click();
  }
}

/**
 * A due date some days from today, as typed and as the app writes it ("Tue, Dec 15"), so a flow
 * doesn't break when a fixed date passes. It has to stay inside the example trip (through 2/16/2027).
 */
function dueIn(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const short = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return { iso: d.toLocaleDateString('en-CA'), short, long: `${d.toLocaleDateString('en-US', { weekday: 'short' })}, ${short}` };
}

/** People: the People tab on desktop; on a phone, the bottom bar's Trip tab (12/13: the bar keeps five). */
async function openPeople(page) {
  await page.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible').getByRole('tab', { name: /People|Trip/ }).click();
}

/**
 * Which slots a plan's cards cover, as day|part in page order, within a day or the whole page: a card in
 * one slot; one beside others, which lists them in data-slots; or one alone in its block (12/12), which
 * says the parts it runs over in data-span.
 */
const slotsOf = (scope, title) =>
  scope.locator('[data-slot], [data-span]').evaluateAll((els, t) => {
    const parts = ['morning', 'day', 'evening', 'night'];
    return els
      .filter((el) => [...el.querySelectorAll('.item-card')].some((c) => c.innerText.includes(t)))
      .flatMap((el) => {
        const listed = el.getAttribute('data-slots') ?? el.getAttribute('data-slot');
        if (listed) return listed.split(' ');
        const [from, to] = el.getAttribute('data-span').split('-');
        const day = el.closest('[id^="day-"]').id.slice(4);
        return parts.slice(parts.indexOf(from), parts.indexOf(to) + 1).map((x) => `${day}|${x}`);
      });
  }, title);

/**
 * The free place lookup (Photon) answers "nothing found": it turns busy callers away, which fails a
 * flow that isn't about places. Flows that check places can the replies they need themselves.
 */
const noPlaces = (page) =>
  page.route('https://photon.komoot.io/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ features: [] }) }),
  );

module.exports = { noPlaces, slotsOf, autoEdit, sheet, answerSheet, openPeople, openActions, openLogistics, openStops, dueIn, openTravel, addByHand, pickAdd, showDay, openCost, openTimes, run, PW, signIn, joinTrip, withEmail, openAi, OUT, BASE, DESKTOP, PHONE, errors, context, watch, shot, dlg, overflowX, signUp, startSkiTrip, addPlan };
