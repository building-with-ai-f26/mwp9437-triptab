// Mike's 12/11 review of the chalet: both payments made, yet the plan sheet still read "Estimated total
// EUR 6947.50" and asked for payment 1's euro amount. At 1280 and 390 wide, against TripTab dev; a
// made-up chalet priced EUR 6,947.50, the euro rate faked at 1.10, both payments logged in dollars only.
// - Deposit paid ($2,768.65), the rest not yet on the schedule: it still asks for payment 1's EUR amount
//   (TripTab can't tell what's left) and still shows the estimate.
// - The rest paid too ($4,835.07): no ask, no estimate. "Total paid $7,603.72", "All 2 payments made.
//   Booked at EUR 6,947.50."
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const card = (p) => p.locator('#day-2027-02-05 .item-card').filter({ hasText: 'Chalet' }).first();
const sched = (p) => h.dlg(p).getByTestId('payment-schedule');
const form = (p) => sched(p).getByTestId('payment-form');

async function close(p) {
  await h.dlg(p).getByRole('button', { name: /^(Done|Close)$/ }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
}
async function addPaid(p, amount, date) {
  await sched(p).getByRole('button', { name: 'Add a payment' }).click();
  await form(p).getByRole('radio', { name: 'Already paid' }).click();
  await form(p).getByLabel('Payment amount').fill(amount);
  await form(p).getByLabel('Payment currency').selectOption('USD');
  await form(p).getByLabel('Paid on').fill(date);
  await form(p).getByRole('button', { name: 'Add payment' }).click();
  await form(p).waitFor({ state: 'detached', timeout: 45000 });
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await h.noPlaces(p);
  await p.route('**/api.frankfurter.dev/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ amount: 1, base: 'EUR', date: '2026-11-24', rates: { USD: 1.1 } }) }),
  );
  await h.startSkiTrip(p, `paidtotal-${label}`);
  await h.addPlan(p, '2027-02-05', "Add where everyone's staying", { title: 'Chalet', kind: 'Stay', checkout: '2027-02-12', status: 'Planned' });
  await card(p).click();
  await h.openCost(h.dlg(p));
  await h.dlg(p).getByLabel(/Estimated/).fill('6947.50');
  await h.dlg(p).getByLabel('Estimate currency').selectOption('EUR');
  await h.dlg(p).getByTestId('fx-est-about').waitFor();
  await p.waitForTimeout(1500);
  await close(p);

  // The deposit only: still an estimate, still asks.
  await card(p).click();
  await h.openCost(h.dlg(p));
  await sched(p).waitFor();
  await addPaid(p, '2768.65', '2026-11-18');
  r.depositAsk = await sched(p).getByTestId('balance-unknown').count();
  r.depositEstimate = await h.dlg(p).getByLabel(/Estimated total/).isVisible();
  r.depositPaidInAll = await h.dlg(p).getByTestId('paid-in-all').count();

  // The rest paid too: what it cost, nothing to work out.
  await addPaid(p, '4835.07', '2026-12-11');
  await sched(p).getByTestId('schedule-summary').filter({ hasText: 'All 2 paid' }).waitFor();
  r.summary = (await sched(p).getByTestId('schedule-summary').innerText()).trim();
  r.finalAsk = await sched(p).getByTestId('balance-unknown').count();
  r.finalEstimate = await h.dlg(p).getByLabel(/Estimated total/).isVisible().catch(() => false);
  r.paidInAll = (await h.dlg(p).getByTestId('paid-in-all').innerText()).trim();
  r.note = (await h.dlg(p).getByTestId('paid-in-all-note').innerText()).trim();
  await sched(p).scrollIntoViewIfNeeded();
  await h.shot(p, `paid-total-${label}`);
  r.overflow = await h.overflowX(p);
  await close(p);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    if (process.env.ONLY !== 'phone') await run(browser, 'desktop', h.DESKTOP, result);
    if (process.env.ONLY !== 'desktop') await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const fail = [];
      const want = (name, ok) => ok || fail.push(name);
      want('deposit only still asks', r.depositAsk === 1 && r.depositEstimate && r.depositPaidInAll === 0);
      want('all paid', /^All 2 paid, \$7,603\.72 in all$/.test(r.summary));
      want('no ask once paid', r.finalAsk === 0);
      want('no estimate once paid', r.finalEstimate === false);
      want('total paid', r.paidInAll === '$7,603.72' && /All 2 payments made\. Booked at EUR 6,947\.50\./.test(r.note));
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
