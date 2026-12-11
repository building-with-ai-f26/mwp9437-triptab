// Paying through the handoff (12/11: two friends paid on Venmo and Zelle from Settle up, and
// neither payment was recorded). An owner at 1280 wide and a viewer on a 390 phone. Mike adds his
// Venmo and Zelle; his Settle up line reads "Mark received". Vic taps Pay with Venmo, and the line
// asks "Did you send Mike $100 on Venmo?"; Not yet quiets it. Vic leaves and opens the trip
// again: the question is back on the trip, Yes records it in one tap, and Mike sees it.
// Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const money = (page) => page.locator('section[aria-labelledby="money-title"]');
const balance = async (page) => (await money(page).locator('.font-display.text-2xl').innerText()).trim();

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    const o = h.watch(await (await h.context(browser, h.DESKTOP)).newPage(), 'owner');
    await h.startSkiTrip(o, 'paidck-owner');

    await o.locator('section[aria-labelledby="people-title"]').getByRole('button', { name: 'Add', exact: true }).click();
    await h.dlg(o).getByLabel('Name').fill('Vic');
    await h.dlg(o).getByRole('radio', { name: 'Viewer' }).click();
    await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
    await h.dlg(o).getByText('Added Vic').waitFor();
    await h.dlg(o).getByRole('button', { name: 'Done' }).click();
    const groupUrl = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();

    await o.getByRole('button', { name: 'Expense' }).click();
    await h.dlg(o).getByLabel('What for').fill('Chalet deposit');
    await h.dlg(o).getByLabel('Amount').fill('200');
    await h.dlg(o).getByRole('button', { name: 'Add to the tab' }).click();
    await h.dlg(o).waitFor({ state: 'detached' });

    await money(o).getByRole('button', { name: 'Settle up' }).click();
    const ask = h.dlg(o).getByTestId('ask-my-pay');
    if (await ask.isVisible().catch(() => false)) await ask.getByRole('button', { name: 'Not now' }).click();
    const mine = h.dlg(o).getByRole('region', { name: 'How people pay you' });
    await mine.getByRole('button', { name: 'Add' }).click();
    await mine.getByLabel('Venmo username').fill('@mike-p-tt');
    await mine.getByRole('button', { name: 'Save' }).click();
    await mine.getByText('Venmo @mike-p-tt').waitFor();
    // The person being paid marks it received, rather than "recording" a payment they didn't make.
    result.ownerButton = (await h.dlg(o).getByTestId('transfer').first().getByRole('button').first().innerText()).trim();
    await h.shot(o, 'paid-check-owner-desktop');
    await h.dlg(o).getByRole('button', { name: 'Done' }).click();

    const v = h.watch(await (await h.context(browser, h.PHONE)).newPage(), 'vic');
    await v.goto(groupUrl);
    await v.getByRole('button', { name: 'Vic' }).click();
    await h.signUp(v, 'Vic', 'paidck-vic');
    await h.joinTrip(v);
    await v.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await v.getByRole('tab', { name: /Money/ }).click();
    result.vicBefore = await balance(v);
    await money(v).getByRole('button', { name: 'Settle up' }).click();
    const vask = h.dlg(v).getByTestId('ask-my-pay');
    if (await vask.isVisible().catch(() => false)) await vask.getByRole('button', { name: 'Not now' }).click();
    const row = h.dlg(v).getByTestId('transfer').first();
    result.checkBefore = await row.getByTestId('paid-check').count();
    // Venmo opens in another tab (the app, on a phone); close it as if coming back.
    const [venmoTab] = await Promise.all([v.context().waitForEvent('page'), row.getByRole('link', { name: 'Pay with Venmo' }).click()]);
    await venmoTab.close();
    await row.getByTestId('paid-check').waitFor();
    result.inline = (await row.getByTestId('paid-check').locator('h3').innerText()).trim();
    result.settleOverflow = await h.overflowX(v);
    await h.shot(v, 'paid-check-line-phone');
    await row.getByRole('button', { name: 'Not yet' }).click();
    await row.getByTestId('paid-check').waitFor({ state: 'detached' });
    await h.dlg(v).getByRole('button', { name: 'Done' }).click();

    // Later: Vic opens the trip again, and TripTab asks on the trip itself.
    await v.reload();
    const check = v.getByTestId('paid-check');
    await check.waitFor();
    result.onReturn = (await check.locator('h3').innerText()).trim();
    await h.shot(v, 'paid-check-return-phone');
    await check.getByRole('button', { name: 'Yes, I paid' }).click();
    await check.waitFor({ state: 'detached' });
    await v.getByRole('tab', { name: /Money/ }).click();
    await money(v).getByText(/even/i).first().waitFor();
    result.vicAfter = await balance(v);
    await v.reload();
    await v.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await v.waitForTimeout(1500);
    result.askedAgain = await v.getByTestId('paid-check').count();

    await money(o).getByText(/even/i).first().waitFor({ timeout: 15000 });
    result.ownerAfter = await balance(o);
    result.ownerOverflow = await h.overflowX(o);

    const ok =
      result.ownerButton === 'Mark received' &&
      /You owe \$100/.test(result.vicBefore) &&
      result.checkBefore === 0 &&
      /Did you send Mike \$100 on Venmo\?/.test(result.inline) &&
      /Did you send Mike \$100 on Venmo\?/.test(result.onReturn) &&
      /even/i.test(result.vicAfter) && result.askedAgain === 0 && /even/i.test(result.ownerAfter) &&
      result.settleOverflow <= 0 && result.ownerOverflow <= 0;
    if (!ok) result.failure = 'a paid-check check failed';
  } catch (e) {
    result.failure = String(e);
  } finally {
    result.errors = h.errors;
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    if (result.failure || result.errors.length) process.exit(1);
  }
})();
