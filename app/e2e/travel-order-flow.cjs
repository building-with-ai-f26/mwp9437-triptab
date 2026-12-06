// Mike's 11/29 review: Travel and lodging atop the itinerary is one line until opened, and reads as
// the journey: flight to Chamonix, the Chamonix stay, flight to Andorra, the Andorra stay, flight
// home. The bookings are imported out of order (import's reply canned, made up, no cost), with the
// Andorra stay on the same day as the flight there and no check-in time, which used to put the stay
// first. At 1280 and 390 wide, against TripTab dev. Run with `npm run dev` going.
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
  await p.getByRole('tab', { name: /Itinerary/ }).first().click();

  // Atop the itinerary: shut, one line, with its buttons still there.
  const travel = p.locator('main section[aria-labelledby="travel-title"]');
  const toggle = travel.getByTestId('travel-toggle');
  await toggle.waitFor();
  r.shutExpanded = await toggle.getAttribute('aria-expanded');
  r.shutLine = (await toggle.innerText()).replace(/\s+/g, ' ').trim();
  r.shutItems = await travel.locator('li').count();
  r.shutHeight = (await travel.boundingBox()).height;
  r.titleWidth = (await toggle.boundingBox()).width;
  r.shutButtons = await travel.getByRole('button', { name: /See everyone's|Stops and dates/ }).count();
  await h.shot(p, `travel-shut-${label}`);

  // Opened: the journey, in order.
  await toggle.click();
  r.openExpanded = await toggle.getAttribute('aria-expanded');
  r.openOrder = await titles(travel);
  await travel.scrollIntoViewIfNeeded();
  await h.shot(p, `travel-open-${label}`);

  // Everyone's reads the same way.
  await travel.getByRole('button', { name: "See everyone's" }).click();
  r.everyone = (await h.dlg(p).locator('li').first().locator('p.text-sm').allInnerTexts()).map((t) => t.split(': ').slice(1).join(': '));
  await h.shot(p, `travel-everyone-${label}`);
  // By plan (Mike's 12/6 ask) reads in the same order, each with your initials on it.
  await h.dlg(p).getByRole('radio', { name: 'By plan' }).click();
  r.byPlan = await h.dlg(p).getByTestId('plan-title').allInnerTexts();
  r.byPlanPeople = await h.dlg(p).getByTestId('plan-people').evaluateAll((els) => els.map((e) => e.querySelectorAll('span.rounded-full').length));
  await h.dlg(p).getByRole('radio', { name: 'By person' }).click();
  await p.keyboard.press('Escape');
  await h.dlg(p).waitFor({ state: 'detached' });

  // The choice is remembered on this device, and shutting it again works.
  await p.reload();
  await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await p.getByRole('tab', { name: /Itinerary/ }).first().click();
  r.afterReload = await travel.getByTestId('travel-toggle').getAttribute('aria-expanded');
  await travel.getByTestId('travel-toggle').click();
  r.shutAgain = await travel.getByTestId('travel-toggle').getAttribute('aria-expanded');

  // On a laptop's Overview, the sidebar keeps it open, in the same order.
  if (label === 'desktop') {
    await p.getByRole('tab', { name: 'Overview' }).click();
    const side = p.locator('aside section[aria-labelledby="travel-title"]');
    r.sidebarToggle = await side.getByTestId('travel-toggle').count();
    r.sidebarOrder = await titles(side);
    await h.shot(p, `travel-overview-${label}`);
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
      if (r.shutExpanded !== 'false' || r.shutItems !== 0) fail.push(`not shut: ${r.shutExpanded}, ${r.shutItems} items`);
      if (!/^Travel and lodging · 5 of yours · next Thu, Feb 4: ZZ 110 New York to Geneva/.test(r.shutLine)) fail.push(`line: ${r.shutLine}`);
      // A laptop keeps See everyone's and Stops and dates on the shut line; a phone keeps it to one line.
      if (r.shutButtons !== (label === 'desktop' ? 2 : 0)) fail.push(`buttons: ${r.shutButtons}`);
      if (label === 'phone' && r.shutHeight > 70) fail.push(`phone line height ${r.shutHeight}`);
      if (r.titleWidth < 150) fail.push(`title squeezed to ${r.titleWidth}px`);
      if (r.openExpanded !== 'true' || !same(r.openOrder, ORDER)) fail.push(`open: ${r.openOrder}`);
      if (!same(r.everyone, ORDER)) fail.push(`everyone: ${r.everyone}`);
      if (!same(r.byPlan, ORDER) || !same(r.byPlanPeople, [1, 1, 1, 1, 1])) fail.push(`by plan: ${r.byPlan} / ${r.byPlanPeople}`);
      if (r.afterReload !== 'true' || r.shutAgain !== 'false') fail.push(`remembered: ${r.afterReload}, ${r.shutAgain}`);
      if (label === 'desktop' && (r.sidebarToggle !== 0 || !same(r.sidebarOrder, ORDER))) fail.push(`sidebar: ${r.sidebarToggle}, ${r.sidebarOrder}`);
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
