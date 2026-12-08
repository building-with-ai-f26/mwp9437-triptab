// T15, the rest (12/7): your own cost in another currency. At 1280 and 390 wide, against TripTab
// dev, one account, the day's rate canned (CHF 1.1938, EUR 1.099). Mike adds a flight he has
// booked and paid in francs (CHF 128.40): the form shows the dollars underneath, and the plan's
// panel shows "CHF 128.40 (about $153.28)". He edits it from Log my cost: the picker opens on CHF
// with 128.40, he changes it to EUR 120.00 and sees it re-converted; saved, the panel shows EUR.
// Then back to USD 150, plain dollars. All made up.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const DAY = '2027-02-05';
const TITLE = 'ZZ 21 Geneva to Zurich';
const RATES = { CHF: 1.1938, EUR: 1.099 };
const card = (p) => p.locator(`#day-${DAY} .item-card:not([data-continued="true"])`).filter({ hasText: TITLE }).first();
const panel = (p) => h.dlg(p).getByTestId('own-lines');
const flat = async (l) => (await l.innerText()).replace(/\s+/g, ' ');

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const m = h.watch(await (await h.context(browser, opts)).newPage(), `ownfx-${label}`);
  await m.route('**/api.frankfurter.dev/**', (route) => {
    const base = new URL(route.request().url()).searchParams.get('base');
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ amount: 1, base, date: '2026-12-07', rates: { USD: RATES[base] } }) });
  });
  await h.startSkiTrip(m, `ownfx-${label}`);

  // 1. Add the flight, booked and paid in francs.
  await h.showDay(m, DAY);
  await m.locator(`#day-${DAY}`).getByRole('button', { name: 'Add to evening' }).click();
  await h.dlg(m).getByLabel('What').fill(TITLE);
  await h.dlg(m).getByRole('radio', { name: 'Flight' }).click();
  await h.openCost(h.dlg(m));
  await h.dlg(m).getByRole('radio', { name: 'Yes, log it now' }).click();
  await h.dlg(m).getByLabel('What you paid').fill('128.40');
  await h.dlg(m).getByLabel('Currency', { exact: true }).selectOption('CHF');
  await h.dlg(m).getByTestId('fx-about').waitFor();
  r.addNote = await flat(h.dlg(m).getByTestId('fx-about'));
  await h.shot(m, `own-fx-add-${label}`);
  await h.dlg(m).getByRole('button', { name: 'Add to trip' }).click();
  await card(m).locator('[title="Confirmed and paid"]').waitFor();

  // 2. The plan's panel shows the francs with the dollars.
  await card(m).click();
  await h.openCost(h.dlg(m)).catch(() => {});
  await panel(m).waitFor();
  r.panel1 = await flat(panel(m));

  // 3. Edit: the picker opens on CHF 128.40; change to EUR 120.
  await panel(m).locator('li', { hasText: '(you)' }).getByRole('button', { name: 'Edit' }).click();
  r.editStarts = { amount: await panel(m).getByLabel('Your own cost').inputValue(), currency: await panel(m).getByLabel("Your cost's currency").inputValue() };
  r.keptNote = await flat(panel(m).getByTestId('own-fx-note'));
  await panel(m).getByLabel("Your cost's currency").selectOption('EUR');
  await panel(m).getByLabel('Your own cost').fill('120');
  await panel(m).getByTestId('own-fx-note').getByText('at today').waitFor();
  r.editNote = await flat(panel(m).getByTestId('own-fx-note'));
  await h.shot(m, `own-fx-edit-${label}`);
  await panel(m).getByRole('button', { name: 'Save' }).click();
  await panel(m).getByText('EUR 120.00 (about $131.88)').waitFor();
  r.panel2 = await flat(panel(m));

  // 4. Back to dollars.
  await panel(m).locator('li', { hasText: '(you)' }).getByRole('button', { name: 'Edit' }).click();
  await panel(m).getByLabel("Your cost's currency").selectOption('USD');
  await panel(m).getByLabel('Your own cost').fill('150');
  await panel(m).getByRole('button', { name: 'Save' }).click();
  await m.waitForFunction(() => /Booked · \$150\b/.test(document.querySelector('dialog[open] [data-testid="own-lines"]')?.innerText.replace(/\s+/g, ' ') ?? ''), null, { timeout: 30000 }).catch(() => {});
  r.panel3 = await flat(panel(m));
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
      want('add shows CHF and dollars', /CHF 128\.40 is about \$153\.28/.test(r.addNote));
      want('panel shows CHF with dollars', /CHF 128\.40 \(about \$153\.28\)/.test(r.panel1));
      want('edit opens on CHF 128.40', r.editStarts.currency === 'CHF' && Number(r.editStarts.amount) === 128.4);
      want('edit keeps saved dollars', /CHF 128\.40, \$153\.28 in your numbers, as saved/.test(r.keptNote));
      want('EUR re-converted', /EUR 120\.00 is about \$131\.88/.test(r.editNote));
      want('panel shows EUR', /EUR 120\.00 \(about \$131\.88\)/.test(r.panel2) && !/CHF/.test(r.panel2));
      want("back to dollars", /Booked · \$150\b/.test(r.panel3) && !/EUR|CHF/.test(r.panel3));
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
