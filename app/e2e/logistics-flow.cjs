// Logistics (Mike's ask, 12/7), at 1280 and 390 wide. Mike starts the ski trip, adds Julia, opens
// Logistics and asks when everyone can go (3 nights); he marks four days and adds two places to
// stay, voting yes on one. Julia joins, marks the same days, votes and comments. Mike sees the best
// stretch with both of them, moves the trip there with Use these dates, and books the favorite: it
// lands on the itinerary as a Planned stay. Needs the logistics migrations (TripTab dev has them
// once the pull request has built). Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');
// A 1x1 white PNG, standing in for a listing screenshot.
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';

const people = (page) => page.locator('section[aria-labelledby="people-title"]');
const dates = (page) => page.getByTestId('dates-card');
const lodging = (page) => page.getByTestId('lodging-card');
const option = (page, name) => lodging(page).getByTestId('lodging-option').filter({ hasText: name });

async function markDays(page, days) {
  for (const d of days) await dates(page).locator(`[data-day="${d}"]`).click();
  await dates(page).getByText('Saved').waitFor();
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `owner-${label}`);
  o.on('dialog', (d) => d.accept());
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

  // The tab sits after Itinerary, and the travel summary is there, not atop the itinerary.
  r.tabs = (await o.getByRole('tab').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  await o.getByRole('tab', { name: 'Logistics' }).click();
  await dates(o).getByRole('button', { name: 'Ask the group' }).waitFor();
  await h.shot(o, `logistics-ask-${label}`);
  await dates(o).getByRole('spinbutton').fill('3');
  await dates(o).getByRole('button', { name: 'Ask the group' }).click();
  await dates(o).locator('[data-day]').first().waitFor();
  const days = await dates(o).locator('[data-day]').evaluateAll((els) => els.map((e) => e.getAttribute('data-day')));
  const pick = days.slice(2, 6);
  r.window = `${days[0]}..${days[days.length - 1]}`;
  await markDays(o, pick);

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

  // Julia joins and answers on her phone or laptop.
  const j = h.watch(await (await h.context(browser, opts)).newPage(), `julia-${label}`);
  j.on('dialog', (d) => d.accept());
  await j.goto(link);
  await j.getByRole('button', { name: 'Julia' }).click();
  await h.signUp(j, 'Julia', `logi-julia-${label}`);
  await h.joinTrip(j);
  await j.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await j.getByRole('tab', { name: 'Logistics' }).click();
  await dates(j).locator('[data-day]').first().waitFor();
  r.juliaStartsMarking = await dates(j).getByRole('radio', { name: 'Mark my days' }).getAttribute('aria-checked');
  await markDays(j, pick);
  await option(j, 'Chalet by the lift').getByRole('button', { name: /^Yes/ }).click();
  await option(j, 'Chalet by the lift').getByText('Yes: Mike, you').waitFor();
  await option(j, 'Chalet by the lift').getByRole('button', { name: 'Comment' }).click();
  await option(j, 'Chalet by the lift').getByLabel(/Your comment/).fill('Hot tub sells it');
  await option(j, 'Chalet by the lift').getByRole('button', { name: 'Save' }).click();
  await option(j, 'Chalet by the lift').getByText('You:').waitFor();
  // A Viewer can't book or move the trip.
  r.juliaBook = await lodging(j).getByRole('button', { name: 'Book this one' }).count();
  r.juliaUse = await dates(j).getByRole('button', { name: 'Use these dates' }).count();
  r.juliaOverflow = await h.overflowX(j);
  r.juliaTap = Math.round((await option(j, 'Flat in town').getByRole('button', { name: /^Yes/ }).boundingBox()).height);
  await h.shot(j, `logistics-julia-${label}`);

  // Mike sees both answers, uses the best stretch and books the chalet.
  await o.reload();
  await o.getByRole('tab', { name: 'Logistics' }).click();
  const best = dates(o).getByTestId('best-stretches').locator('li').first();
  await best.waitFor();
  r.best = (await best.innerText()).replace(/\s+/g, ' ').trim();
  r.perPerson = (await option(o, 'Chalet by the lift').innerText()).includes('~$1,200 a person');
  r.comment = (await option(o, 'Chalet by the lift').innerText()).includes('Julia: Hot tub sells it');
  r.overflow = await h.overflowX(o);
  await h.shot(o, `logistics-owner-${label}`);
  await best.getByRole('button', { name: 'Use these dates' }).click();
  await best.getByText("The trip's dates").waitFor();
  await option(o, 'Chalet by the lift').getByRole('button', { name: 'Book this one' }).click();
  await option(o, 'Chalet by the lift').getByText('Booked', { exact: true }).waitFor();
  r.travelHere = await o.getByTestId('logistics-pane').locator('text=Travel and lodging').count();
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

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok =
        r.tabs.indexOf('Logistics') === r.tabs.indexOf('Itinerary') + 1 &&
        r.juliaStartsMarking === 'true' && r.juliaBook === 0 && r.juliaUse === 0 && r.juliaOverflow <= 0 && r.juliaTap >= 36 &&
        /All 2 who answered can go/.test(r.best) && r.perPerson && r.comment && r.overflow <= 0 &&
        r.travelHere >= 1 && r.sharedName === 'Chalet by the lift' && r.autoPlace === 'Chamonix Mont-Blanc' && r.autoPrice === '2400' &&
        r.shotName === 'Made-up screenshot place' && r.shotPrice === '1430' && r.shotButton >= 32 && r.shotOverflow <= 0 &&
        r.lodgingPins === 2 && r.tripPins >= 1 && r.mapOverflow <= 0 && r.sharedLink === 'https://www.airbnb.com/rooms/123' &&
        /airbnb\.com\/s\/Chamonix\/homes\?checkin=2027-02-05&checkout=.*&adults=2/.test(r.search) && r.stayOnItinerary >= 1 && r.firstDay === 1;
      if (!ok) result.failure = `${label}: a check failed`;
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
