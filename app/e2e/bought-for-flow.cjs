// One person buys for part of the group (12/7): at 1280 and 390 wide, against TripTab dev. Mike's
// ski trip has Ben, Cara and Dan added by name. On "Lift tickets" (everyone pays their own) Mike logs
// $300 and ticks "I bought for some of the others too", Ben and Cara: the form shows the even split,
// the panel shows Ben and Cara booked ("you bought it"), Dan not yet, 3 of 4 booked. Money shows
// Mike owed $200 and Settle up has Ben and Cara paying Mike $100 each, nothing from Dan. All made up.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const DAY = '2027-02-06';
const TITLE = 'Lift tickets';

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const m = h.watch(await (await h.context(browser, opts)).newPage(), `bought-${label}`);
  await h.startSkiTrip(m, `bought-${label}`);
  if (phone) await m.getByRole('tab', { name: /People/ }).click();
  for (const name of ['Ben', 'Cara', 'Dan']) {
    await m.locator('section[aria-labelledby="people-title"]').getByRole('button', { name: 'Add', exact: true }).click();
    await h.dlg(m).getByLabel('Name').fill(name);
    await h.dlg(m).getByRole('button', { name: 'Add to trip' }).click();
    await h.dlg(m).getByText(`Added ${name}`).waitFor();
    await h.dlg(m).getByRole('button', { name: 'Done' }).click();
    await m.locator('dialog[open]').waitFor({ state: 'detached' });
  }
  if (phone) await m.getByRole('tab', { name: /Itinerary/ }).click();

  // The plan: everyone pays their own.
  await h.showDay(m, DAY);
  await m.locator(`#day-${DAY}`).getByRole('button', { name: 'Add to morning' }).click();
  await h.dlg(m).getByLabel('What').fill(TITLE);
  await h.dlg(m).getByRole('radio', { name: 'Activity' }).click();
  await h.openCost(h.dlg(m));
  await h.dlg(m).getByRole('radio', { name: 'Everyone pays their own' }).click();
  await h.dlg(m).getByRole('button', { name: 'Add to trip' }).click();
  const card = m.locator(`#day-${DAY} .item-card`).filter({ hasText: TITLE }).first();
  await card.waitFor();

  // Log mine, bought for Ben and Cara too.
  await card.click();
  await h.openCost(h.dlg(m));
  const panel = h.dlg(m).getByTestId('own-lines');
  await panel.getByRole('button', { name: 'Log my cost' }).click();
  await panel.getByLabel('Your own cost').fill('300');
  await panel.getByText('I bought for some of the others too').click();
  await panel.getByLabel('Bought for Ben').check();
  await panel.getByLabel('Bought for Cara').check();
  r.summary = (await panel.getByTestId('bought-for-summary').innerText()).replace(/\s+/g, ' ');
  await panel.getByTestId('bought-for').scrollIntoViewIfNeeded();
  await h.shot(m, `bought-for-form-${label}`);
  await panel.getByRole('button', { name: /Mark as booked|Save/ }).click();
  await panel.getByTestId('covered-by').first().waitFor();
  r.panel = (await panel.innerText()).replace(/\s+/g, ' ');
  r.status = (await h.dlg(m).getByTestId('own-status').innerText()).replace(/\s+/g, ' ');
  await h.shot(m, `bought-for-panel-${label}`);
  await h.dlg(m).getByRole('button', { name: 'Close' }).first().click();
  await m.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});

  // Money: Mike is owed $200; Ben and Cara pay him $100 each; Dan owes nothing.
  if (phone) await m.getByRole('tab', { name: /Money/ }).click();
  const money = m.getByText(/You're owed|You owe|You're even/).first();
  await money.scrollIntoViewIfNeeded();
  r.balance = await money.innerText();
  r.money = (await m.locator('section', { has: money }).first().innerText()).replace(/\s+/g, ' ');
  await h.shot(m, `bought-for-money-${label}`);
  r.overflow = await h.overflowX(m);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const fail = [];
      const want = (name, ok) => ok || fail.push(name);
      want('form shows the even split', /\$300 split 3 ways: you \$100/.test(r.summary) && /2 people owe you \$200/.test(r.summary));
      want('Ben and Cara covered', (r.panel.match(/you bought it, owes \$100/g) || []).length === 2);
      want('Dan not yet', /Dan Not yet/.test(r.panel));
      want('3 of 4 booked', /3 of 4 booked/.test(r.status));
      want('Mike owed $200', /You're owed \$200/.test(r.balance));
      want('Settle up from Ben and Cara only', /Ben/.test(r.money) && /Cara/.test(r.money) && !/Dan pays/.test(r.money));
      want('no sideways scroll', r.overflow <= 0);
      if (fail.length) result.failure = `${result.failure ? `${result.failure} | ` : ''}${label}: ${fail.join('; ')}`;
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
