// Explore's Add (Mike's ask, 12/13): no day picked for you. Add opens the week, like the itinerary's
// week view with what's already planned, and you tap the slot it fits; then it's on the itinerary as
// Suggested on that day. And the maps have a key (Mike's ask, 12/13), with pins their real size on a
// phone. At 1280 and then 390 wide. The script prints "SEED <trip id>" and waits for ideas (copy a
// dev trip's saved ideas in with SQL, then touch /tmp/explore-seeded), so it makes no AI call.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function check(page, r, label, phone, nth) {
  const tabs = phone ? page.getByTestId('bottom-bar') : page.getByTestId('top-tabs');
  await tabs.getByRole('tab', { name: 'Explore' }).click();
  await page.getByTestId('idea-card').first().waitFor({ timeout: 30_000 });
  const card = page.getByTestId('idea-card').filter({ has: page.getByTestId('idea-add') }).nth(nth);
  const title = (await card.locator('.font-display').first().innerText()).trim();
  await card.scrollIntoViewIfNeeded();
  r.addLabel = (await card.getByTestId('idea-add').innerText()).trim();
  r.noDayOnButton = !/Mon|Tue|Wed|Thu|Fri|Sat|Sun/.test(r.addLabel);
  await card.getByTestId('idea-add').click();
  const grid = page.getByTestId('pick-week-grid');
  await grid.waitFor();
  r.weekShown = (await page.getByTestId('pick-week').count()) ? await page.getByTestId('pick-week').innerText() : 'one week';
  r.slots = await page.getByTestId('pick-slot').count();
  r.noMoney = !/\$/.test(await grid.innerText());
  const addBtn = page.getByTestId('pick-add');
  r.disabledFirst = await addBtn.isDisabled();
  r.dialogOverflow = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    return d ? d.scrollWidth - d.clientWidth : -1;
  });
  // The third pickable day, evening.
  const slot = page.locator('[data-testid="pick-slot"][data-slot$=" evening"]').nth(2);
  const at = await slot.getAttribute('data-slot');
  await slot.click();
  r.ghost = await page.getByTestId('pick-ghost').isVisible();
  r.addReady = (await addBtn.innerText()).trim();
  await h.shot(page, `explore-pick-${label}`);
  await addBtn.click();
  await page.locator('dialog[open]').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
  const done = page.getByTestId('idea-card').filter({ hasText: title }).getByText(/On the itinerary/);
  await done.waitFor({ timeout: 20_000 });
  r.addedOn = (await done.innerText()).trim();
  r.picked = at;
  // The map's key.
  if (phone) await page.getByTestId('explore-view').getByRole('button', { name: 'Map' }).click();
  await page.getByTestId('explore-trip-map').waitFor({ timeout: 20_000 });
  await page.locator('[data-testid="map-pin"]').first().waitFor({ timeout: 60_000 });
  if (phone) {
    await page.getByTestId('map-legend-open').click();
  }
  await page.getByTestId('map-legend').waitFor();
  r.legend = (await page.getByTestId('map-legend').innerText()).replace(/\s+/g, ' ');
  r.pinHeights = await page.locator('[data-testid="map-pin"]').evaluateAll((els) => Math.max(...els.map((e) => Math.round(e.getBoundingClientRect().height))));
  await page.waitForTimeout(1200);
  await h.shot(page, `explore-legend-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = { desktop: {}, phone: {} };
  try {
    const ctx = await h.context(browser, h.DESKTOP);
    const o = h.watch(await ctx.newPage(), 'owner-desktop');
    const url = await h.startSkiTrip(o, 'explore-pick');
    const tripId = url.match(/trips\/([0-9a-f-]{36})/)[1];
    await o.evaluate(() => localStorage.setItem('triptab.test_run', '1'));
    console.error(`SEED ${tripId}`);
    const fs = require('fs');
    for (let i = 0; i < 120 && !fs.existsSync('/tmp/explore-seeded'); i++) await o.waitForTimeout(5000);
    await o.reload();
    await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(o, result.desktop, 'desktop', false, 0);

    const pctx = await browser.newContext({ ...h.PHONE, storageState: await ctx.storageState() });
    const p = h.watch(await pctx.newPage(), 'owner-phone');
    await p.goto(url);
    await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await check(p, result.phone, 'phone', true, 0);
    result.errors = h.errors.filter((e) => !/photon|CORS|places/i.test(e)).slice(0, 10);
    const good = (r) => r.noDayOnButton && r.slots >= 4 && r.noMoney && r.disabledFirst && r.dialogOverflow <= 0 && r.ghost && /On the itinerary/.test(r.addedOn) && /Key/.test(r.legend) && r.pinHeights <= 30;
    if (!good(result.desktop) || !good(result.phone)) result.failure = 'a check failed';
  } catch (e) {
    result.failure = e.message;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failure ? 1 : 0);
})();
