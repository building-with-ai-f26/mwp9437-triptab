// A plan opens to read, not to edit (12/22), at 1280 and 390 wide: its status, when and where come
// first, Edit is one tap away for an Owner, and swiping the sheet down closes it on a phone. The
// Money card fits after a cost is logged (build3-flow checks its filter). Against TripTab dev, with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts, { readView: true })).newPage(), label);
  await h.startSkiTrip(p, `read-${label}`);
  await h.addPlan(p, '2027-02-06', 'Add to evening', { title: 'Fondue night', kind: 'Meal', status: 'Planned', est: '90' });
  if (await h.dlg(p).count()) await h.dlg(p).getByRole('button', { name: 'Close' }).click();
  const card = p.locator('#day-2027-02-06 .item-card').filter({ hasText: 'Fondue night' }).first();

  // Tapping the card shows the plan, with no form fields.
  await card.click();
  const d = h.dlg(p);
  await d.getByTestId('plan-view').waitFor();
  r.heading = await d.getByRole('heading').first().innerText();
  r.status = (await d.getByTestId('plan-status').innerText()).trim();
  r.noForm = (await d.locator('input, textarea, select').count()) === 0;
  r.saysCost = /\$90/.test(await d.getByTestId('plan-view').innerText());
  r.overflow = await h.overflowX(p);
  await h.shot(p, `read-plan-${label}`);

  // A phone: a swipe down on the top of the sheet closes it.
  if (phone) {
    const b = await d.getByTestId('sheet-top').boundingBox();
    const cdp = await p.context().newCDPSession(p);
    const at = (y) => [{ x: 120, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(b.y + 12) });
    for (const dy of [40, 90, 150, 200]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(b.y + 12 + dy) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await d.waitFor({ state: 'detached' });
    r.swiped = true;
    await card.click();
  }

  // Edit opens the form on the same plan, and a change saves.
  await d.getByTestId('plan-edit').click();
  await d.getByRole('heading', { name: 'Edit plan' }).waitFor();
  r.editing = await d.getByLabel('What').first().inputValue();
  await d.getByLabel('What').first().fill('Fondue at Le Cap');
  await d.getByRole('button', { name: 'Close' }).click();
  await p.locator('#day-2027-02-06').getByText('Fondue at Le Cap').first().waitFor();
  r.saved = true;

  // Money: log a cost; the balance leads the card.
  await p.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible').getByRole('tab', { name: 'Money' }).click();
  const money = p.locator('section[aria-labelledby="money-title"]');
  await money.getByRole('button', { name: 'Expense' }).click();
  await d.getByLabel('What for').fill('Groceries');
  await d.getByLabel('Amount').fill('84');
  await d.getByRole('button', { name: 'Add to the tab' }).click();
  await d.waitFor({ state: 'detached' });
  await money.getByTestId('my-balance').waitFor();
  r.moneyOverflow = await h.overflowX(p);
  await h.shot(p, `read-money-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok = /Fondue night/.test(r.heading) && /Planned/.test(r.status) && r.noForm && r.saysCost && r.overflow <= 0 && r.moneyOverflow <= 0 &&
        r.editing === 'Fondue night' && r.saved && (label !== 'phone' || r.swiped);
      if (!ok) result.failure = `${label}: a check failed`;
    }
  } catch (e) {
    result.failure = String(e);
  } finally {
    await browser.close();
  }
  result.errors = h.errors;
  console.log(JSON.stringify(result, null, 1));
  process.exit(result.failure || h.errors.length ? 1 : 0);
})();
