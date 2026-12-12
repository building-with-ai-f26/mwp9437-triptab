// Logistics (Mike's asks, 12/7 and 12/12), at 1280 and 390 wide. The tab is three rows, Dates,
// Transit and Lodging, each opening its own page. Mike starts the ski trip, adds Julia, opens Dates
// (set: the trip's own dates) and asks the group anyway, offering February; he marks four days (a
// drag on a laptop, taps on a phone) and adds two places to stay, voting yes on one and saying he's
// done voting. Julia joins: her Dates row asks her to select her dates; she marks the same days,
// votes and comments. Mike sees the best stretch with both of them and uses it: Dates now shows the
// decision, not the poll. He books the favorite: Lodging shows it as where you're staying, the vote
// a tap away, and it lands on the itinerary as a Planned stay. Needs the 12/7 and 12/12 logistics
// migrations (TripTab dev has them once the pull request has built). Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');
// A 1x1 white PNG, standing in for a listing screenshot.
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';

const people = (page) => page.locator('section[aria-labelledby="people-title"]');
const dates = (page) => page.getByTestId('dates-card');
const lodging = (page) => page.getByTestId('lodging-card');
const rows = (page) => page.getByTestId('logistics-rows');
/** From anywhere in Logistics, open one of its three pages. */
async function openPage(page, which) {
  if (await page.getByTestId('logistics-back').count()) await page.getByTestId('logistics-back').click();
  await page.getByTestId(`logistics-row-${which}`).click();
}
const option = (page, name) => lodging(page).getByTestId('lodging-option').filter({ hasText: name });

async function markDays(page, days, drag = false) {
  if (drag) {
    // Press on the first day and drag to the last: every day between is marked.
    const a = await dates(page).locator(`[data-day="${days[0]}"]`).boundingBox();
    const b = await dates(page).locator(`[data-day="${days[days.length - 1]}"]`).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
  } else for (const d of days) await dates(page).locator(`[data-day="${d}"]`).click();
  await dates(page).getByText('Saved').waitFor();
}

/** E2E_STUB_GEOCODER=1: Photon (the free geocoder) answers with a made-up point, for runs where it can't be reached. */
async function stubGeocoder(page) {
  if (process.env.E2E_STUB_GEOCODER !== '1') return;
  await page.route('https://photon.komoot.io/**', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [6.87 + Math.random() / 100, 45.92 + Math.random() / 100] }, properties: { name: 'Made-up' } }] }),
    }),
  );
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `owner-${label}`);
  o.on('dialog', (d) => d.accept());
  await stubGeocoder(o);
  // Fill in from the link reads the page with Claude; here a made-up answer stands in, so the run
  // costs nothing and doesn't depend on the listing site.
  await o.route('**/functions/v1/lodging-lookup', (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } })
      : route.fulfill({
          status: 200,
          headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
          body: JSON.stringify(
            route.request().postDataJSON()?.image
              ? { title: 'Made-up screenshot place', photo_url: null, price_cents: 143000, price_basis: 'total', place: 'Les Praz, Chamonix' }
              : { title: 'Made-up name', photo_url: null, price_cents: 240000, price_basis: 'total', place: 'Chamonix Mont-Blanc' },
          ),
        }),
  );
  await h.startSkiTrip(o, `logi-owner-${label}`);
  if (phone) await o.getByRole('tab', { name: /People/ }).click();
  await people(o).getByRole('button', { name: 'Add', exact: true }).click();
  await h.dlg(o).getByLabel('Name').fill('Julia');
  // Julia is a Viewer: she answers, adds, votes and comments, but doesn't book or move the trip.
  await h.dlg(o).getByRole('radio', { name: 'Viewer' }).click();
  await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
  await h.dlg(o).getByText('Added Julia').waitFor();
  await h.dlg(o).getByRole('button', { name: 'Done' }).click();
  const link = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();

  // The tab sits after Itinerary, as three rows: Dates is set (the trip's own dates) to start.
  r.tabs = (await o.getByRole('tab').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  await o.getByRole('tab', { name: 'Logistics' }).click();
  await rows(o).waitFor();
  r.rowsStart = (await rows(o).innerText()).replace(/\s+/g, ' ');
  await h.shot(o, `logistics-rows-start-${label}`);
  await openPage(o, 'dates');
  await dates(o).getByTestId('dates-decided').waitFor();
  // No setup step (Mike's 12/12 call): one tap opens the calendar, the month before the trip to two after.
  await dates(o).getByRole('button', { name: 'Not set yet? Find dates with the group' }).click();
  await dates(o).locator('[data-day]').first().waitFor();
  const days = await dates(o).locator('[data-day]').evaluateAll((els) => els.map((e) => e.getAttribute('data-day')));
  const pick = days.slice(2, 6);
  r.window = `${days[0]}..${days[days.length - 1]}`;
  await markDays(o, pick, !phone);
  r.ownerMarked = await dates(o).locator('[data-day][aria-pressed="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-day')));
  r.special = await dates(o).getByTestId('special-days').innerText();
  r.legend = await dates(o).getByTestId('heat-legend').count();
  r.ownerHeat = await dates(o).locator(`[data-day="${pick[0]}"]`).getAttribute('aria-label');
  // A month more on either end (Mike's 12/12 ask); the days already marked stay.
  await dates(o).getByTestId('month-later').click();
  await dates(o).getByRole('heading', { name: 'May 2027' }).waitFor();
  await dates(o).getByTestId('month-earlier').click();
  await dates(o).getByRole('heading', { name: 'December 2026' }).waitFor();
  const days2 = await dates(o).locator('[data-day]').evaluateAll((els) => els.map((e) => e.getAttribute('data-day')));
  r.window2 = `${days2[0]}..${days2[days2.length - 1]}`;
  r.keptMarks = await dates(o).locator('[data-day][aria-pressed="true"]').count();
  await h.shot(o, `logistics-mark-${label}`);

  await openPage(o, 'lodging');
  await lodging(o).getByRole('button', { name: 'Add a place' }).click();
  const form = lodging(o).getByTestId('lodging-form');
  // What Airbnb's Share copies: the name fills itself in from it.
  await form.getByLabel('Listing link').fill('Chalet by the lift · ★4.92 · 5 bedrooms https://www.airbnb.com/rooms/123');
  await form.getByText('Filled in from the listing').waitFor();
  r.sharedName = await form.getByLabel('Name').inputValue();
  r.autoPlace = await form.getByLabel('Area or address').inputValue();
  r.autoPrice = await form.getByLabel('Price in dollars').inputValue();
  r.sharedLink = await form.getByLabel('Listing link').inputValue();
  r.search = await lodging(o).getByTestId('lodging-search').getByRole('link', { name: /Airbnb/ }).getAttribute('href');
  await form.getByLabel('Price in dollars').fill('2400');
  await form.getByLabel('Notes').fill('5 bedrooms, hot tub');
  await form.getByRole('button', { name: 'Add it' }).click();
  await option(o, 'Chalet by the lift').waitFor();
  await lodging(o).getByRole('button', { name: 'Add a place' }).click();
  await lodging(o).getByTestId('lodging-form').getByLabel('Name').fill('Flat in town');
  await lodging(o).getByTestId('lodging-form').getByLabel('Price in dollars').fill('180');
  await lodging(o).getByTestId('lodging-form').getByLabel('Area or address').fill('Rue du Docteur Paccard, Chamonix');
  await lodging(o).getByTestId('lodging-form').getByLabel('The price is').selectOption('night');
  await lodging(o).getByTestId('lodging-form').getByRole('button', { name: 'Add it' }).click();
  // Fill in from a screenshot (Airbnb's price): a tiny made-up picture, the same made-up answer.
  await lodging(o).getByRole('button', { name: 'Add a place' }).click();
  const shotForm = lodging(o).getByTestId('lodging-form');
  r.shotButton = await shotForm.getByTestId('listing-shot').boundingBox().then((b) => Math.round(b?.height ?? 0));
  await shotForm.getByTestId('listing-shot-file').setInputFiles({ name: 'listing.png', mimeType: 'image/png', buffer: Buffer.from(TINY_PNG, 'base64') });
  await shotForm.getByText('Filled in from the screenshot').waitFor();
  r.shotName = await shotForm.getByLabel('Name').inputValue();
  r.shotPrice = await shotForm.getByLabel('Price in dollars').inputValue();
  r.shotOverflow = await o.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await shotForm.getByRole('button', { name: 'Cancel' }).click();
  await option(o, 'Flat in town').waitFor();
  // The places on a map: a price tag each, looked up by their area.
  await lodging(o).getByRole('button', { name: 'Map', exact: true }).click();
  await o.getByTestId('lodging-map').getByTestId('map-pin').first().waitFor({ timeout: 30000 });
  r.lodgingPins = await o.getByTestId('lodging-map').getByTestId('map-pin').count();
  await h.shot(o, `logistics-map-${label}`);
  await lodging(o).getByRole('button', { name: 'Hide map' }).click();
  await option(o, 'Chalet by the lift').getByRole('button', { name: /^Yes/ }).click();
  await option(o, 'Chalet by the lift').getByText('Yes: you').waitFor();
  await option(o, 'Flat in town').getByRole('button', { name: /^No/ }).click();
  await option(o, 'Made-up screenshot place').count();
  await o.getByTestId('done-voting').getByRole('button', { name: "I'm done voting" }).click();
  await o.getByTestId('done-voting').getByText("You're done voting").waitFor();

  // Julia joins and answers on her phone or laptop.
  const j = h.watch(await (await h.context(browser, opts)).newPage(), `julia-${label}`);
  j.on('dialog', (d) => d.accept());
  await j.goto(link);
  await j.getByRole('button', { name: 'Julia' }).click();
  await h.signUp(j, 'Julia', `logi-julia-${label}`);
  await h.joinTrip(j);
  await j.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await j.getByRole('tab', { name: 'Logistics' }).click();
  await rows(j).waitFor();
  r.juliaRows = (await rows(j).innerText()).replace(/\s+/g, ' ');
  await h.shot(j, `logistics-rows-julia-${label}`);
  await openPage(j, 'dates');
  await dates(j).locator('[data-day]').first().waitFor();
  // The calendar is the first thing she sees, with Mike's days already on it.
  r.juliaStartsMarking = String(await dates(j).locator(`[data-day="${pick[0]}"]`).getAttribute('aria-label'));
  await markDays(j, pick);
  await openPage(j, 'lodging');
  await option(j, 'Chalet by the lift').getByRole('button', { name: /^Yes/ }).click();
  await option(j, 'Chalet by the lift').getByText('Yes: Mike, you').waitFor();
  await option(j, 'Chalet by the lift').getByRole('button', { name: 'Comment' }).click();
  await option(j, 'Chalet by the lift').getByLabel(/Your comment/).fill('Hot tub sells it');
  await option(j, 'Chalet by the lift').getByRole('button', { name: 'Save' }).click();
  await option(j, 'Chalet by the lift').getByText('You:').waitFor();
  r.juliaDoneList = await j.getByTestId('done-voting').innerText();
  // A Viewer can't book or move the trip.
  r.juliaBook = await lodging(j).getByRole('button', { name: 'Book this one' }).count();
  await openPage(j, 'dates');
  await dates(j).getByTestId('best-stretches').waitFor();
  r.juliaUse = await dates(j).getByRole('button', { name: 'Use these dates' }).count();
  r.juliaOverflow = await h.overflowX(j);
  await h.shot(j, `logistics-julia-${label}`);
  await openPage(j, 'lodging');
  r.juliaTap = Math.round((await option(j, 'Flat in town').getByRole('button', { name: /^Yes/ }).boundingBox()).height);

  // Mike sees both answers, uses the best stretch and books the chalet.
  await o.reload();
  await o.getByRole('tab', { name: 'Logistics' }).click();
  await openPage(o, 'dates');
  const best = dates(o).getByTestId('best-stretches').locator('li').first();
  await best.waitFor();
  r.best = (await dates(o).getByTestId('best-stretches').innerText()).replace(/\s+/g, ' ').trim();
  r.byPerson = (await dates(o).getByTestId('by-person').innerText()).replace(/\s+/g, ' ');
  r.overflow = await h.overflowX(o);
  await h.shot(o, `logistics-owner-${label}`);
  await best.getByRole('button', { name: 'Use these dates' }).click();
  await dates(o).getByTestId('dates-decided').waitFor();
  r.decided = (await dates(o).getByTestId('dates-decided').innerText()).replace(/\s+/g, ' ');
  await h.shot(o, `logistics-dates-decided-${label}`);
  await openPage(o, 'lodging');
  r.perPerson = (await option(o, 'Chalet by the lift').innerText()).includes('~$1,200 a person');
  r.comment = (await option(o, 'Chalet by the lift').innerText()).includes('Julia: Hot tub sells it');
  await option(o, 'Chalet by the lift').getByRole('button', { name: 'Book this one' }).click();
  await o.getByTestId('stays-card').getByText('Chalet by the lift').waitFor();
  r.weighedButton = await o.getByTestId('weigh-another').innerText();
  r.stayPeople = await o.getByTestId('stays-card').getByTestId('stay-people').getAttribute('aria-label');
  await h.shot(o, `logistics-lodging-decided-${label}`);
  await o.getByTestId('logistics-back').click();
  r.rowsEnd = (await rows(o).innerText()).replace(/\s+/g, ' ');
  await h.shot(o, `logistics-rows-end-${label}`);
  await openPage(o, 'transit');
  r.travelHere = await o.getByTestId('travel-gaps').count();
  await o.getByTestId('everyone-travel').getByRole('radio', { name: 'By plan' }).click();
  r.withoutLine = await o.getByTestId('everyone-travel').getByTestId('everyone-without').innerText();
  await h.shot(o, `logistics-transit-${label}`);
  await o.getByRole('tab', { name: 'Itinerary' }).click();
  r.stayOnItinerary = await o.locator('.item-card', { hasText: 'Chalet by the lift' }).count();
  r.firstDay = await o.locator(`#day-${pick[0]}`).count();
  await h.shot(o, `logistics-itinerary-${label}`);
  // The booked stay has the chalet's area, so it's a pin on the trip map.
  await o.getByRole('radio', { name: 'Map' }).click();
  await o.getByTestId('trip-map').getByTestId('map-pin').first().waitFor({ timeout: 30000 });
  r.tripPins = await o.getByTestId('trip-map').getByTestId('map-pin').count();
  r.mapOverflow = await h.overflowX(o);
  await h.shot(o, `trip-map-${label}`);
}

/** The four days marked: the 3rd to the 6th of the window's month. */
function pickOf(window) {
  const m = window.slice(0, 8);
  return ['03', '04', '05', '06'].map((d) => `${m}${d}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok =
        r.tabs.indexOf('Logistics') === r.tabs.indexOf('Itinerary') + 1 &&
        /Dates Set/.test(r.rowsStart) && /Transit/.test(r.rowsStart) && /Lodging/.test(r.rowsStart) &&
        r.window === '2027-01-01..2027-04-30' && r.window2 === '2026-12-01..2027-05-31' && r.keptMarks === 4 && r.legend === 1 && /1 of 2 free, you're free/.test(r.ownerHeat) &&
        JSON.stringify(r.ownerMarked) === JSON.stringify(pickOf(r.window)) && /Valentine/.test(r.special) &&
        /Needs you Select the dates that work for you/.test(r.juliaRows) && /Vote on the places to stay/.test(r.juliaRows) &&
        /Done voting \(1 of 2\): Mike/.test(r.juliaDoneList) &&
        /: 1 of 2 free$/.test(r.juliaStartsMarking) && r.juliaBook === 0 && r.juliaUse === 0 && r.juliaOverflow <= 0 && r.juliaTap >= 36 &&
        /All 2 who answered are free/i.test(r.best) && /(you, Julia|Julia, you)/.test(r.best) && /You: Jan 3 to 6/.test(r.byPerson) &&
        /Set Jan 3 to 6, 2027/.test(r.decided) && /2 of 2 who answered/.test(r.decided) &&
        /See the 2 places you weighed/.test(r.weighedButton) && r.stayPeople === 'Staying: You, Julia' && /Dates Set Jan 3 to 6, 2027/.test(r.rowsEnd) && /Chalet by the lift/.test(r.rowsEnd) &&
        r.perPerson && r.comment && r.overflow <= 0 &&
        r.travelHere >= 1 && /^No flight or transfer yet: /.test(r.withoutLine) && r.sharedName === 'Chalet by the lift' && r.autoPlace === 'Chamonix Mont-Blanc' && r.autoPrice === '2400' &&
        r.shotName === 'Made-up screenshot place' && r.shotPrice === '1430' && r.shotButton >= 32 && r.shotOverflow <= 0 &&
        r.lodgingPins === 2 && r.tripPins >= 1 && r.mapOverflow <= 0 && r.sharedLink === 'https://www.airbnb.com/rooms/123' &&
        /airbnb\.com\/s\/Chamonix\/homes\?checkin=2027-02-05&checkout=.*&adults=2/.test(r.search) && r.stayOnItinerary >= 1 && r.firstDay === 1;
      if (!ok) result.failure = `${label}: a check failed`;
    }
  } catch (e) {
    result.failure = String(e);
  } finally {
    // Photon (the free geocoder behind the map pins) turns away bursts with no CORS header; the map
    // retries and the pins still land (lodgingPins and tripPins above), so its refusals aren't the app's.
    result.errors = h.errors.filter((e, i, all) => !/photon\.komoot\.io/.test(e) && !(/net::ERR_FAILED/.test(e) && /photon\.komoot\.io/.test(all[i - 1] ?? '')));
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    if (result.failure || result.errors.length) process.exit(1);
  }
})();
