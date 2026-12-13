// Explore's overview keeps 4 ideas of each kind, with "See all N" opening that kind (Mike's 12/13
// call: 9 restaurants next to 3 bars read as random), and the map stops saying "Finding places…"
// even when the free geocoder never answers. At 1280 and then 390 wide. The script starts the ski
// trip, prints "SEED <trip id>" and waits for /tmp/explore-overview-seeded: the runner adds 9
// restaurants and 3 bars with SQL (no AI call), then touches the file.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function check(page, r, label, phone) {
  // Every geocoder lookup hangs: the map must still draw (with the ideas listed as not on the map).
  await page.route('https://photon.komoot.io/**', () => {});
  const tabs = phone ? page.getByTestId('bottom-bar') : page.getByTestId('top-tabs');
  await tabs.getByRole('tab', { name: 'Explore' }).click();
  await page.getByTestId('idea-card').first().waitFor({ timeout: 30_000 });
  r.eatOverview = await page.getByTestId('explore-group-eat').getByTestId('idea-card').count();
  r.drinkOverview = await page.getByTestId('explore-group-drink').getByTestId('idea-card').count();
  r.seeAll = (await page.getByTestId('explore-all-eat').innerText()).trim();
  r.drinkMore = await page.getByTestId('explore-more-drink').isVisible();
  r.overflow = await h.overflowX(page);
  await h.shot(page, `explore-overview-${label}`);
  await page.getByTestId('explore-all-eat').click();
  await page.waitForTimeout(600);
  r.eatAll = await page.getByTestId('explore-group-eat').getByTestId('idea-card').count();
  r.moreOnKind = await page.getByTestId('explore-more-eat').isVisible();
  if (phone) await page.getByTestId('explore-view').getByRole('button', { name: 'Map' }).click();
  const map = page.getByTestId('explore-trip-map');
  await map.waitFor({ timeout: 20_000 });
  const t0 = Date.now();
  await page.waitForFunction(() => !/Finding places/.test(document.querySelector('[data-testid="explore-trip-map"]')?.textContent || ''), null, { timeout: 40_000 });
  r.mapDrawnAfterS = Math.round((Date.now() - t0) / 1000);
  await h.shot(page, `explore-overview-map-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = { desktop: {}, phone: {} };
  try {
    const ctx = await h.context(browser, h.DESKTOP);
    const o = h.watch(await ctx.newPage(), 'owner-desktop');
    const url = await h.startSkiTrip(o, 'explore-overview');
    console.error(`SEED ${url.match(/trips\/([0-9a-f-]{36})/)[1]}`);
    const fs = require('fs');
    for (let i = 0; i < 120 && !fs.existsSync('/tmp/explore-overview-seeded'); i++) await o.waitForTimeout(5000);
    await o.reload();
    await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(o, result.desktop, 'desktop', false);
    const pctx = await browser.newContext({ ...h.PHONE, storageState: await ctx.storageState() });
    const p = h.watch(await pctx.newPage(), 'owner-phone');
    await p.goto(url);
    await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(p, result.phone, 'phone', true);
    const good = (r) => r.eatOverview === 4 && r.drinkOverview === 3 && r.seeAll === 'See all 9' && r.drinkMore && r.eatAll === 9 && r.moreOnKind && r.overflow <= 0;
    if (!good(result.desktop) || !good(result.phone)) result.failure = 'a check failed';
  } catch (e) {
    result.failure = e.message;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failure ? 1 : 0);
})();
