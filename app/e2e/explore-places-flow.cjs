// Explore cards with Google's photo, stars and reviews, the map beside the list on desktop and a
// List | Map toggle on phones, and the Ask TripTab AI box (Mike's 12/12 asks),
// at 1280 and then 390 wide. Mike starts the ski trip; the script prints "SEED <trip id>" and waits
// for ideas to appear on it (finding them costs an AI call, so copy a dev trip's saved ideas in with
// SQL instead, then touch /tmp/explore-seeded).
// Then Explore: cards in view get a real Google lookup on TripTab dev (from the 16 a day), a rating
// and photo show, the Map view draws the ideas as dotted pins, and "See the idea" jumps back to the card.
// E2E_STUB_GEOCODER=1 answers Photon with made-up points when it can't be reached.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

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

async function check(page, r, label, phone) {
  const tabs = phone ? page.getByTestId('bottom-bar') : page.getByTestId('top-tabs');
  await tabs.getByRole('tab', { name: 'Explore' }).click();
  await page.getByTestId('idea-card').first().waitFor({ timeout: 30_000 });
  r.cards = await page.getByTestId('idea-card').count();
  // The first card is in view: Google's answer comes back (stars and photo, or none for that name).
  await page.waitForFunction(() => !document.querySelector('[data-testid="idea-card"]')?.querySelector('.animate-pulse'), null, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  r.ratings = await page.getByTestId('idea-rating').count();
  r.photos = await page.locator('[data-testid="idea-card"] [data-testid="place-photo"] img').count();
  r.reviewLinks = await page.getByTestId('idea-reviews').filter({ hasText: 'Reviews and map' }).count();
  r.overflow = await h.overflowX(page);
  await h.shot(page, `explore-places-${label}`);

  r.askBox = await page.getByTestId('explore-ask').isVisible();
  if (phone) {
    await page.getByTestId('explore-view').getByRole('button', { name: 'Map' }).click();
  } else {
    // Desktop: the map sits beside the list, no toggle (Mike's 12/12 call, like Booking.com).
    r.toggleHidden = !(await page.getByTestId('explore-view').isVisible());
  }
  await page.getByTestId('explore-trip-map').waitFor({ timeout: 20_000 });
  if (!phone) {
    const cardBox = await page.getByTestId('idea-card').first().boundingBox();
    const mapBox = await page.getByTestId('explore-trip-map').boundingBox();
    r.mapBeside = Boolean(cardBox && mapBox && mapBox.x > cardBox.x + cardBox.width && mapBox.y < cardBox.y + cardBox.height);
  }
  await page.locator('[data-testid="map-pin"][data-kind="idea"]').first().waitFor({ timeout: 60_000 });
  r.ideaPins = await page.locator('[data-testid="map-pin"][data-kind="idea"]').count();
  r.mapOverflow = await h.overflowX(page);
  await page.waitForTimeout(1500);
  await h.shot(page, `explore-map-${label}`);
  const pin = page.locator('[data-testid="map-pin"][data-kind="idea"]').first();
  const name = (await pin.getAttribute('aria-label')) || '';
  await pin.dispatchEvent('click'); // pins at one spot overlap; a person zooms in
  await page.getByTestId('map-see-idea').click();
  await page.getByTestId('idea-card').first().waitFor();
  await page.waitForTimeout(900);
  const card = page.getByTestId('idea-card').filter({ hasText: name.split(',')[0] }).first();
  r.jumpedBack = (await card.count()) > 0 && (await card.isVisible());
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = { desktop: {}, phone: {} };
  try {
    const ctx = await h.context(browser, h.DESKTOP);
    const o = h.watch(await ctx.newPage(), 'owner-desktop');
    await stubGeocoder(o);
    const url = await h.startSkiTrip(o, 'explore-places');
    const tripId = url.match(/trips\/([0-9a-f-]{36})/)[1];
    await o.evaluate(() => localStorage.setItem('triptab.test_run', '1'));
    console.error(`SEED ${tripId}`);
    // Wait for the ideas to be copied in (up to 10 minutes): the runner touches /tmp/explore-seeded.
    const fs = require('fs');
    for (let i = 0; i < 120 && !fs.existsSync('/tmp/explore-seeded'); i++) await o.waitForTimeout(5000);
    await o.reload();
    await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(o, result.desktop, 'desktop', false);

    const pctx = await browser.newContext({ ...h.PHONE, storageState: await ctx.storageState() });
    const p = h.watch(await pctx.newPage(), 'owner-phone');
    await stubGeocoder(p);
    await p.goto(url);
    await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(p, result.phone, 'phone', true);
    result.errors = h.errors.filter((e) => !/photon|CORS/i.test(e)).slice(0, 10);
    const good = (r, phone) => (phone || (r.toggleHidden && r.mapBeside)) && r.askBox && r.cards >= 6 && r.ratings >= 1 && r.photos >= 1 && r.reviewLinks >= 1 && r.overflow <= 0 && r.ideaPins >= 3 && r.mapOverflow <= 0 && r.jumpedBack;
    if (!good(result.desktop, false) || !good(result.phone, true)) result.failure = 'a check failed';
  } catch (e) {
    result.failure = e.message;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failure ? 1 : 0);
})();
