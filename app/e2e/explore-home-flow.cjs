// Explore cards say how far each idea is from where the group sleeps (Mike's 12/13 PostHog session:
// a public sauna near "our Airbnb" was hard to find), at 1280 and then 390 wide. The script starts
// the ski trip, prints "SEED <trip id>" and waits for /tmp/explore-home-seeded: the runner adds a
// stay with an address and some ideas with SQL (no AI call), then touches the file.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function check(page, r, label, phone) {
  const tabs = phone ? page.getByTestId('bottom-bar') : page.getByTestId('top-tabs');
  await tabs.getByRole('tab', { name: 'Explore' }).click();
  await page.getByTestId('idea-card').first().waitFor({ timeout: 30_000 });
  r.cards = await page.getByTestId('idea-card').count();
  await page.getByTestId('idea-distance').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(5000); // each card's lookup comes back on its own
  r.distances = await page.getByTestId('idea-distance').allInnerTexts();
  r.photos = await page.locator('[data-testid="idea-card"] [data-testid="place-photo"] img').count();
  r.overflow = await h.overflowX(page);
  await page.getByTestId('idea-distance').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await h.shot(page, `explore-home-${label}`);
}

// The chalet's Where (Mike's 12/13 try): type a street address the free map only knows the street of.
// The list offers "Use what I typed" first and no house on another street; keeping it saves it as typed.
async function address(page, r) {
  // Photon's real answer for this address (12/13), stubbed because the free service sometimes drops a request.
  await page.route(/photon\.komoot\.io\/api\/\?q=15(%20|\+)Chem/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'FeatureCollection', features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [6.8634, 45.914] }, properties: { name: 'Chemin des Tissourds', city: 'Chamonix-Mont-Blanc', state: 'Auvergne-Rhône-Alpes', country: 'France' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [6.8557, 45.9145] }, properties: { housenumber: '15', street: 'Route des Combes', city: 'Chamonix-Mont-Blanc', state: 'Auvergne-Rhône-Alpes', country: 'France' } },
      ] }),
    }),
  );
  await page.getByText('Chalet Les Tissourds').first().click();
  const d = page.getByRole('dialog');
  const where = d.getByLabel('Where (optional)');
  await where.fill('');
  await where.pressSequentially('15 Chem. des Tissourds, Chamonix', { delay: 30 });
  await page.getByTestId('place-keep-typed').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  r.options = await page.getByRole('option').allInnerTexts();
  await h.shot(page, 'explore-home-where');
  await page.getByTestId('place-keep-typed').dispatchEvent('mousedown');
  r.kept = await where.inputValue();
  await page.waitForTimeout(2500); // plans save as you go
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await page.getByText('Chalet Les Tissourds').first().click();
  r.afterReopen = await page.getByRole('dialog').getByLabel('Where (optional)').inputValue();
  await page.keyboard.press('Escape');
  r.ok = r.kept === '15 Chem. des Tissourds, Chamonix' && r.afterReopen === r.kept && !r.options.some((o) => /Route des Combes/.test(o));
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = { address: {}, desktop: {}, phone: {} };
  try {
    const ctx = await h.context(browser, h.DESKTOP);
    const o = h.watch(await ctx.newPage(), 'owner-desktop');
    const url = await h.startSkiTrip(o, 'explore-home');
    console.error(`SEED ${url.match(/trips\/([0-9a-f-]{36})/)[1]}`);
    const fs = require('fs');
    for (let i = 0; i < 120 && !fs.existsSync('/tmp/explore-home-seeded'); i++) await o.waitForTimeout(5000);
    await o.reload();
    await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await address(o, result.address);
    await check(o, result.desktop, 'desktop', false);
    const pctx = await browser.newContext({ ...h.PHONE, storageState: await ctx.storageState() });
    const p = h.watch(await pctx.newPage(), 'owner-phone');
    await p.goto(url);
    await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(p, result.phone, 'phone', true);
    result.errors = h.errors.filter((e) => !/photon|CORS|find-place/i.test(e)).slice(0, 10);
    const good = (r) => r.cards >= 3 && r.distances.length >= 2 && r.distances.every((d) => / from Chalet/.test(d)) && r.overflow <= 0;
    if (!result.address.ok || !good(result.desktop) || !good(result.phone)) result.failure = 'a check failed';
  } catch (e) {
    result.failure = e.message;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failure ? 1 : 0);
})();
