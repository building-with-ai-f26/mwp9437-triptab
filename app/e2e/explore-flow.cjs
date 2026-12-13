// Explore (Mike's ask, 12/12), at 1280 and then 390 wide on the same trip. Mike starts the Euro ski
// trip (Chamonix, Barcelona, Andorra) and opens Explore: ideas for Chamonix are found by themselves
// (one real AI call with web search on TripTab dev, about $0.05), grouped by kind. He filters to one
// kind, adds an idea to the itinerary by picking its day in the week pop-up (it's then marked On the itinerary, and the plan is
// Suggested), takes another off ("Not for us"), and checks Actions now sits under Logistics. On a
// phone the same trip shows the saved ideas (no second call) with Explore in the bottom bar.
// Needs the explore migration and explore-ideas on TripTab dev. Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function run(browser, result) {
  const r = (result.desktop = {});
  const ctx = await h.context(browser, h.DESKTOP);
  const o = h.watch(await ctx.newPage(), 'owner-desktop');
  const url = await h.startSkiTrip(o, 'explore-owner');
  r.tabs = (await o.getByTestId('top-tabs').getByRole('tab').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join('|');
  await o.getByTestId('top-tabs').getByRole('tab', { name: 'Explore' }).click();
  await o.getByTestId('explore-finding').waitFor({ timeout: 15_000 });
  r.findingShown = true;
  await h.shot(o, 'explore-finding-desktop');
  await o.getByTestId('idea-card').first().waitFor({ timeout: 150_000 });
  await o.getByTestId('explore-finding').waitFor({ state: 'detached' });
  const ex = o.getByTestId('explore');
  r.groups = await ex.locator('[data-testid^="explore-group-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace('explore-group-', '')));
  r.cards = await o.getByTestId('idea-card').count();
  r.stops = await ex.getByRole('tablist', { name: 'Stops' }).getByRole('tab').count();
  r.overflow = await h.overflowX(o);
  await h.shot(o, 'explore-all-desktop');

  // Filter to restaurants (or the first kind found), add the first idea in one tap.
  const kind = r.groups.includes('eat') ? 'eat' : r.groups[0];
  const chip = { stay: 'Stay', eat: 'Restaurants', drink: 'Bars', see: 'Sightseeing', do: 'Activities', events: 'Events' }[kind];
  await o.getByTestId('explore-kinds').getByRole('button', { name: new RegExp(`^${chip}`) }).click();
  r.filtered = await ex.locator('[data-testid^="explore-group-"]').count();
  const card = o.getByTestId('idea-card').first();
  const title = (await card.locator('.font-display').first().innerText()).trim();
  r.addLabel = (await card.getByTestId('idea-add').innerText()).trim();
  await card.getByTestId('idea-add').click();
  // Add opens the week (Mike's 12/13 ask): tap an evening, then Add.
  await o.locator('[data-testid="pick-slot"][data-slot$=" evening"]').nth(2).click();
  await o.getByTestId('pick-add').click();
  await card.getByText(/On the itinerary/).waitFor({ timeout: 20_000 });
  r.added = title;
  await h.shot(o, 'explore-added-desktop');

  // Not for us: the second idea goes.
  const before = await o.getByTestId('idea-card').count();
  await o.getByTestId('idea-card').nth(1).getByRole('button', { name: /^Not for us/ }).click();
  await o.waitForFunction((n) => document.querySelectorAll('[data-testid="idea-card"]').length === n - 1, before, { timeout: 15_000 });
  r.removed = true;

  // The plan is on the itinerary as Suggested.
  await o.getByTestId('top-tabs').getByRole('tab', { name: 'Itinerary' }).click();
  r.onItinerary = await o.getByText(title, { exact: false }).first().isVisible();

  // Actions under Logistics.
  await h.openActions(o);
  r.actionsUnderLogistics = true;
  await o.getByTestId('logistics-back').click();
  r.logisticsRows = await o.getByTestId('logistics-rows').locator('li').count();
  await h.shot(o, 'explore-logistics-rows-desktop');

  // Phone, same person, same trip: the saved ideas, no new call.
  const p2 = (result.phone = {});
  const storage = await ctx.storageState();
  const pctx = await browser.newContext({ ...h.PHONE, storageState: storage });
  const p = h.watch(await pctx.newPage(), 'owner-phone');
  await p.goto(url);
  await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  const bar = p.getByTestId('bottom-bar');
  p2.bar = (await bar.locator('button').allInnerTexts()).map((t) => t.trim().split(/\s/)[0]).join('|');
  await bar.getByRole('tab', { name: 'Explore' }).click();
  await p.getByTestId('idea-card').first().waitFor({ timeout: 20_000 });
  p2.noNewCall = !(await p.getByTestId('explore-finding').isVisible());
  p2.cards = await p.getByTestId('idea-card').count();
  p2.overflow = await h.overflowX(p);
  p2.minChip = await p.getByTestId('explore-kinds').locator('button').evaluateAll((els) => Math.min(...els.map((e) => Math.round(e.getBoundingClientRect().height))));
  await h.shot(p, 'explore-all-phone');
  await p.getByTestId('idea-card').first().scrollIntoViewIfNeeded();
  await h.shot(p, 'explore-card-phone');
  await h.openActions(p);
  await h.shot(p, 'explore-actions-phone');
  p2.errors = h.errors.slice(0, 10);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, result);
    const d = result.desktop;
    const ph = result.phone;
    const ok =
      d.tabs === 'Overview|Itinerary|Explore|Logistics|Money|People 1' && d.findingShown && d.cards >= 6 && d.groups.length >= 4 &&
      d.stops === 3 && d.filtered === 1 && d.added && d.removed && d.onItinerary && d.actionsUnderLogistics && d.logisticsRows === 4 && d.overflow <= 0 &&
      ph.bar === 'Itinerary|Explore|Add|Logistics|Money|People' && ph.noNewCall && ph.cards === d.cards - 1 && ph.overflow <= 0;
    if (!ok) result.failure = 'a check failed';
  } catch (e) {
    result.failure = e.message;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failure ? 1 : 0);
})();
