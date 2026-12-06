// Local tips and the packing list (12/6), at 1280 and 390 wide. Mike starts the ski trip, opens To
// do, taps Get tips and a packing list (one real AI call per width on TripTab dev, a tenth of a cent),
// keeps all but one packing idea, and sees the tips for Chamonix. Then he adds a speaker by hand as
// one for the group, ticks it (Bringing it: you) and ticks a line of his own (packed). Needs the
// packing_tips migration and the trip-guide function on TripTab dev. Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `owner-${label}`);
  await h.startSkiTrip(o, `pack-owner-${label}`);
  await o.getByRole('tab', { name: 'To do' }).first().click();
  const tips = o.getByTestId('tips-card');
  const list = o.getByTestId('packing-card');
  await tips.waitFor();
  await tips.getByTestId('guide-ai').click();
  const d = h.dlg(o);
  await d.getByRole('heading', { name: 'Packing ideas' }).waitFor({ timeout: 90_000 });
  const ideas = await d.getByRole('checkbox').count();
  r.ideas = ideas;
  await d.getByRole('checkbox').first().uncheck();
  r.reviewOverflow = await h.overflowX(o);
  await h.shot(o, `packing-review-${label}`);
  await d.getByTestId('packing-keep').click();
  await d.waitFor({ state: 'detached' });
  await list.locator('li').nth(ideas - 2).waitFor();
  r.lines = await list.locator('li').count();
  r.places = await tips.getByTestId('tips-place').allInnerTexts().then((t) => t.map((x) => x.split('\n')[0]));
  r.hasFrench = (await tips.innerText()).includes('French');

  await list.getByLabel('New packing item').fill('Bluetooth speaker');
  await list.getByLabel('Kind of thing').selectOption('gear');
  await list.getByText('One for the group', { exact: true }).click();
  await list.getByRole('button', { name: 'Add', exact: true }).click();
  const speaker = list.locator('li', { hasText: 'Bluetooth speaker' });
  await speaker.getByText("Nobody's bringing it yet").waitFor();
  await speaker.getByRole('checkbox').check();
  await speaker.getByText('Bringing it: you').waitFor();
  const first = list.locator('li').filter({ hasNotText: 'One for the group' }).filter({ hasNotText: 'Bringing it' }).first();
  await first.getByRole('checkbox').check();
  await o.getByText(/You've packed 1 of/).waitFor();
  r.ticked = true;
  r.overflow = await h.overflowX(o);
  await tips.scrollIntoViewIfNeeded();
  await h.shot(o, `packing-tips-${label}`);
  await list.scrollIntoViewIfNeeded();
  await h.shot(o, `packing-list-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok = r.ideas >= 3 && r.lines === r.ideas - 1 && r.places?.includes('Chamonix') && r.hasFrench && r.ticked && r.overflow <= 0 && r.reviewOverflow <= 0;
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
