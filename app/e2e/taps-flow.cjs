// Three taps from Mike's 12/23 session, at 1280 and 390 wide: finding dates with the group asks first
// once a plan is booked (and is still one tap before that); a tap on an Explore card's description
// opens its details; and an owner reading a flight taps a friend marked "Not yet" to mark them booked.
// Explore's ideas are made up and Google is off, so nothing here costs a lookup or an AI call.
// Against TripTab dev, with `npm run dev` going. `node e2e/taps-flow.cjs phone` runs one width.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const DAY = '2027-02-05';
const FLIGHT = 'UA 57 to Geneva';

const idea = (tripId, stop, n, o) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, trip_id: tripId, stop, category: 'eat', price_level: '$$', best_part: 'evening', best_day: null,
  best_time: '19:30', needs_reservation: true, location: '12 Rue Example, Chamonix', source_url: 'https://example.com/guide', position: n, made_at: '2026-12-24T00:00:00Z', ...o,
});

let last = null;

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts, { readView: true })).newPage(), label);
  last = p;
  p.setDefaultTimeout(15_000);
  const tab = (name) => p.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible').getByRole('tab', { name });
  const d = h.dlg(p);
  let stop = 'Chamonix';
  await p.route('**/rest/v1/trip_ideas*', (route) => {
    const tripId = p.url().match(/trips\/([0-9a-f-]{36})/)?.[1] ?? '';
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
      body: JSON.stringify([
        idea(tripId, stop, 1, { title: 'Made-up Fondue House', description: 'Cheese fondue in an old barn by the river.', why: 'Easy for a group of eight.' }),
        idea(tripId, stop, 2, { title: 'Made-up Wine Bar', category: 'drink', description: 'Small plates and local wine.', why: 'A short walk from town.' }),
      ]),
    });
  });
  await p.route('**/functions/v1/find-place', (route) =>
    route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' }, body: '{"place":null}' }),
  );
  await p.route('https://photon.komoot.io/**', (route) =>
    route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: '{"type":"FeatureCollection","features":[]}' }),
  );

  await h.startSkiTrip(p, `taps-${label}`);

  // 1. Nothing booked: one tap opens the calendar, no question.
  const openDates = async () => {
    await tab('Logistics').click();
    const back = p.getByTestId('logistics-back');
    if (await back.isVisible()) await back.click();
    await p.getByTestId('logistics-row-dates').click();
  };
  const find = p.getByRole('button', { name: 'Not set yet? Find dates with the group' });
  await openDates();
  await find.click();
  await p.getByRole('button', { name: 'Stop asking' }).waitFor();
  r.askedWithNothingBooked = await h.sheet(p).count();
  await p.getByRole('button', { name: 'Stop asking' }).click();
  await find.waitFor();

  // Julia, and a flight Mike has booked and she hasn't.
  await h.openPeople(p);
  await p.locator('section[aria-labelledby="people-title"]').getByRole('button', { name: 'Add', exact: true }).click();
  await d.getByLabel('Name').fill('Julia');
  await d.getByRole('button', { name: 'Add to trip' }).click();
  await d.getByText('Added Julia').waitFor();
  await d.getByRole('button', { name: 'Done' }).click();
  await tab('Itinerary').click();
  await h.showDay(p, DAY);
  await p.locator(`#day-${DAY}`).getByRole('button', { name: 'Add to evening' }).click();
  await d.getByLabel('What').fill(FLIGHT);
  await d.getByRole('radio', { name: 'Flight' }).click();
  await h.openCost(d);
  await d.getByRole('radio', { name: 'Yes, log it now' }).click();
  await d.getByLabel('What you paid').fill('850');
  await d.getByRole('button', { name: 'Add to trip' }).click();
  const card = p.locator(`#day-${DAY} .item-card`).filter({ hasText: FLIGHT }).first();
  await card.waitFor();
  await d.waitFor({ state: 'detached' });

  // 2. With the flight booked, it asks first; Cancel leaves the dates alone.
  await openDates();
  await find.click();
  await h.sheet(p).waitFor();
  await h.shot(p, `taps-dates-ask-${label}`);
  r.datesSay = await h.answerSheet(p, 'Cancel');
  await p.waitForTimeout(800);
  r.stillDecided = await p.getByTestId('dates-decided').isVisible();
  await find.click();
  await h.answerSheet(p, 'Ask the group');
  await p.getByRole('button', { name: 'Stop asking' }).click();
  await find.waitFor();

  // 3. Reading the flight, a tap on Julia's row opens her cost; blank marks her booked, and it can be undone.
  await tab('Itinerary').click();
  await h.showDay(p, DAY);
  const reads = async () => {
    await card.click();
    // The flight may be Julia's too already, or she joins it here.
    await d.getByTestId('plan-view').waitFor();
  };
  await reads();
  if (!(await d.getByTestId('own-lines').getByText('Julia').count())) {
    await d.getByTestId('plan-edit').click();
    await d.getByRole('button', { name: 'Julia', exact: true }).click();
    // Saved and loaded back, however long dev takes.
    await d.locator('button[aria-pressed="true"]').filter({ hasText: /^Julia$/ }).waitFor();
    await d.getByRole('button', { name: /^(Done|Close)$/ }).first().click();
    await d.waitFor({ state: 'detached' });
    await reads();
  }
  const lines = d.getByTestId('own-lines');
  const row = lines.getByRole('button', { name: /^Julia/ });
  await row.waitFor();
  r.before = (await row.innerText()).replace(/\s+/g, ' ').trim();
  r.rowHeight = Math.round((await row.boundingBox()).height);
  r.hint = await lines.getByText('Tap a name to mark them booked.').count();
  await lines.scrollIntoViewIfNeeded();
  await h.shot(p, `taps-flight-${label}`);
  await lines.getByText('Not yet').click();
  await lines.getByRole('group', { name: 'Log what Julia paid' }).waitFor();
  await h.shot(p, `taps-flight-open-${label}`);
  await lines.getByRole('button', { name: 'Mark as booked' }).click();
  await row.filter({ hasText: 'Booked' }).waitFor();
  r.after = (await row.innerText()).replace(/\s+/g, ' ').trim();
  r.status = (await lines.getByTestId('own-status').innerText()).trim();
  await row.click();
  await lines.getByRole('button', { name: 'Not booked' }).click();
  await row.filter({ hasText: 'Not yet' }).waitFor();
  r.undone = true;
  await d.getByRole('button', { name: 'Close' }).first().click();
  await d.waitFor({ state: 'detached' });

  // 4. Explore: the description opens the details; the links and the X don't; Add goes on to the week.
  await tab('Explore').click();
  const name = await p.locator('#explore-title').innerText();
  stop = name.replace(/^\s*Explore\s+/, '').trim();
  await p.reload();
  await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await tab('Explore').click();
  const ideaCard = p.getByTestId('idea-card').filter({ hasText: 'Made-up Fondue House' });
  await ideaCard.waitFor();
  await ideaCard.getByText('Cheese fondue in an old barn').click();
  const details = d.getByTestId('idea-details');
  await details.waitFor();
  r.details = (await d.innerText()).replace(/\s+/g, ' ').trim();
  r.detailsOverflow = await p.evaluate(() => { const x = document.querySelector('dialog[open]'); return x.scrollWidth - x.clientWidth; });
  await p.waitForTimeout(300);
  await h.shot(p, `taps-explore-details-${label}`);
  // A tap inside, on the text, keeps it open; Close closes it and doesn't open it again.
  await details.getByText('Easy for a group of eight.').click();
  r.staysOpen = await details.isVisible();
  await d.getByRole('button', { name: 'Close' }).click();
  await d.waitFor({ state: 'detached' });
  await p.waitForTimeout(400);
  r.staysClosed = (await d.count()) === 0;
  // A keyboard gets there through the name.
  await ideaCard.getByRole('button', { name: 'Made-up Fondue House', exact: true }).press('Enter');
  await details.waitFor();
  await details.getByTestId('idea-add').click();
  await p.getByTestId('pick-week-grid').waitFor();
  r.oneDialog = await d.count();
  await p.keyboard.press('Escape');
  await d.waitFor({ state: 'detached' });
  await p.waitForTimeout(300);
  r.closedAfterPick = (await d.count()) === 0;
  r.overflow = await h.overflowX(p);

  const ok =
    r.askedWithNothingBooked === 0 && /Feb 5 to 16/.test(r.datesSay) && /1 plan already booked/.test(r.datesSay) && /asks everyone on the trip/.test(r.datesSay) && r.stillDecided &&
    /Not yet/.test(r.before) && r.rowHeight >= 44 && r.hint === 1 && /Booked/.test(r.after) && r.undone &&
    /Book ahead/.test(r.details) && /12 Rue Example/.test(r.details) && r.detailsOverflow <= 0 && r.staysOpen && r.staysClosed && r.oneDialog === 1 && r.closedAfterPick && r.overflow <= 0;
  if (!ok) result.failure = `${result.failure ? `${result.failure} | ` : ''}${label}: a check failed`;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  const only = process.argv[2];
  try {
    if (only !== 'phone') await run(browser, 'desktop', h.DESKTOP, result);
    if (only !== 'desktop') await run(browser, 'phone', h.PHONE, result);
  } catch (e) {
    result.failure = String(e);
    if (last) await h.shot(last, 'taps-failed').catch(() => {});
  } finally {
    await browser.close();
  }
  result.errors = h.errors;
  console.log(JSON.stringify(result, null, 1));
  process.exit(result.failure || h.errors.length ? 1 : 0);
})();
