// Mike's 11/29 review: travel and lodging reads as the journey: flight to Chamonix, the Chamonix
// stay, flight to Andorra, the Andorra stay, flight
// home. The bookings are imported out of order (import's reply canned, made up, no cost), with the
// Andorra stay on the same day as the flight there and no check-in time, which used to put the stay
// first. Checked where it lives since 12/12: Logistics' Transit and Lodging pages at both widths, and a
// laptop's Overview sidebar with See everyone's. At 1280 and 390 wide, against TripTab dev. Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const plan = (over) => ({
  kind: 'flight', title: '', day: null, part: null, end_day: null, depart_time: null, arrive_time: null, times_from: 'input',
  source_url: null, location: null, confirmation_code: null, cost_cents: null, currency: null, cost_is_per_person: false,
  who_pays: 'own', paid: false, unsure: [], ...over,
});
const CANNED = {
  plans: [
    plan({ title: 'ZZ 220 Geneva to New York', day: '2027-02-16', depart_time: '10:00', arrive_time: '13:00' }),
    plan({ kind: 'stay', title: 'Andorra chalet', day: '2027-02-13', end_day: '2027-02-16', times_from: null, who_pays: 'split' }),
    plan({ title: 'ZZ 330 Geneva to Andorra', day: '2027-02-13', depart_time: '16:00', arrive_time: '17:10' }),
    plan({ kind: 'stay', title: 'Chamonix chalet', day: '2027-02-05', end_day: '2027-02-12', times_from: null, who_pays: 'split' }),
    plan({ title: 'ZZ 110 New York to Geneva', day: '2027-02-04', end_day: '2027-02-05', depart_time: '18:00', arrive_time: '08:00' }),
  ],
  note: null,
  call_id: null,
  usage: { input_tokens: 0, output_tokens: 0, searches: 0, cost_usd: 0, latency_ms: 0, model: 'canned', effort: 'none' },
};
const ORDER = ['ZZ 110 New York to Geneva', 'Chamonix chalet', 'ZZ 330 Geneva to Andorra', 'Andorra chalet', 'ZZ 220 Geneva to New York'];

const FLIGHTS = ORDER.filter((t) => t.startsWith('ZZ'));
const STAYS = ORDER.filter((t) => !t.startsWith('ZZ'));

/** What By person lists for the first traveler: each plan, without its date. */
const byPerson = async (scope) =>
  (await scope.getByTestId('everyone-by-person').locator('> li').first().locator('p.text-sm').allInnerTexts()).map((t) => t.split(': ').slice(1).join(': '));
const titles = (section) => section.locator('li .font-medium').allInnerTexts();

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await h.startSkiTrip(p, `travel-order-${label}`);
  await p.route('**/functions/v1/import-bookings', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(CANNED) })
      : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'ok' }),
  );
  await h.openAi(p, 'I have bookings');
  await h.dlg(p).getByLabel('Paste it here').fill('Five made-up bookings for the test.');
  await h.dlg(p).getByRole('button', { name: 'Find the plans' }).click();
  await h.dlg(p).getByTestId('proposal').first().waitFor();
  // The first flight leaves the day before the trip starts: add that day, as Mike would.
  await h.dlg(p).getByRole('button', { name: /Add Thu, Feb 4 to the trip/ }).click();
  await p.waitForFunction(() => [...document.querySelectorAll('[data-testid="proposal"] select[aria-label="Departs on"]')].some((s) => s.value === '2027-02-04'));
  await h.dlg(p).getByRole('button', { name: /^Add 5 to the trip$/ }).click();
  await p.locator('dialog[open]').waitFor({ state: 'detached', timeout: 30000 });

  // Logistics' Transit page (12/12): everyone's flights, in the order you live them.
  await h.openLogistics(p, 'transit');
  const transit = p.getByTestId('everyone-travel');
  await transit.getByText('ZZ 110 New York to Geneva').first().waitFor();
  r.transitPerson = await byPerson(transit);
  await transit.getByRole('radio', { name: 'By plan' }).click();
  r.transitPlan = await transit.getByTestId('plan-title').allInnerTexts();
  await transit.getByRole('radio', { name: 'By person' }).click();
  await h.shot(p, `travel-transit-${label}`);
  // Its Lodging page: the stays, in order.
  await h.openLogistics(p, 'lodging');
  const stays = p.getByTestId('stays-card');
  await stays.waitFor();
  r.stays = await stays.locator('li button span.font-semibold.block').allInnerTexts();
  await h.shot(p, `travel-lodging-${label}`);

  // A laptop's Overview keeps flights and stays together in the sidebar: always open, the whole journey in order.
  if (label === 'desktop') {
    await p.getByRole('tab', { name: 'Overview' }).click();
    const side = p.locator('aside section[aria-labelledby="travel-title"]');
    r.sidebarToggle = await side.getByTestId('travel-toggle').count();
    r.sidebarOrder = await titles(side);
    await h.shot(p, `travel-overview-${label}`);
    // Everyone's reads the same way.
    await side.getByRole('button', { name: "See everyone's" }).click();
    r.everyone = await byPerson(h.dlg(p));
    await h.shot(p, `travel-everyone-${label}`);
    // By plan (Mike's 12/6 ask) reads in the same order, each with your initials on it.
    await h.dlg(p).getByRole('radio', { name: 'By plan' }).click();
    r.byPlan = await h.dlg(p).getByTestId('plan-title').allInnerTexts();
    r.byPlanPeople = await h.dlg(p).getByTestId('plan-people').evaluateAll((els) => els.map((e) => e.querySelectorAll('span.rounded-full').length));
    await p.keyboard.press('Escape');
    await h.dlg(p).waitFor({ state: 'detached' });
  }
  r.overflow = await h.overflowX(p);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const fail = [];
      if (!same(r.transitPerson, FLIGHTS) || !same(r.transitPlan, FLIGHTS)) fail.push(`transit: ${r.transitPerson} / ${r.transitPlan}`);
      if (!same(r.stays, STAYS)) fail.push(`stays: ${r.stays}`);
      if (label === 'desktop') {
        if (r.sidebarToggle !== 0 || !same(r.sidebarOrder, ORDER)) fail.push(`sidebar: ${r.sidebarToggle}, ${r.sidebarOrder}`);
        if (!same(r.everyone, ORDER)) fail.push(`everyone: ${r.everyone}`);
        if (!same(r.byPlan, ORDER) || !same(r.byPlanPeople, [1, 1, 1, 1, 1])) fail.push(`by plan: ${r.byPlan} / ${r.byPlanPeople}`);
      }
      if (r.overflow > 0) fail.push(`overflow ${r.overflow}`);
      if (fail.length) result.failure = `${label}: ${fail.join('; ')}`;
    }
  } catch (e) {
    result.failure = String(e);
  } finally {
    result.errors = h.errors;
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    if (result.failure || result.errors.length) process.exit(1);
  }
})();
