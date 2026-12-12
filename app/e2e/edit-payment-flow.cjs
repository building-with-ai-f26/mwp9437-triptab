// Editing a recorded payment (Mike's 12/11 review: tapping a payment did nothing; only its X
// showed). Mike on a 390 phone, Vic at 1280. Mike marks Vic's payment received but types $90;
// he taps it in Every cost and payment, makes it $100 by Zelle, and everyone's even. Vic, a
// Viewer who didn't record it, sees it without an edit button. Then Mike deletes it from inside
// Edit payment (no X on the row, Mike's 12/12 review): Cancel on the question keeps it, OK sends
// it to Recently deleted with Undo, and Undo puts it back.
// Run with `npm run dev` going (and the 20261211193000_edit_payments migration on TripTab dev).
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const money = (page) => page.locator('section[aria-labelledby="money-title"]');
const lines = (page) => page.locator('section[aria-labelledby="money-lines-title"]');
const balance = async (page) => (await money(page).locator('.font-display.text-2xl').innerText()).trim();

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    const o = h.watch(await (await h.context(browser, h.PHONE)).newPage(), 'owner');
    await h.startSkiTrip(o, 'editpay-owner');
    await o.getByRole('tab', { name: /People/ }).click();
    await o.locator('section[aria-labelledby="people-title"]').getByRole('button', { name: 'Add', exact: true }).click();
    await h.dlg(o).getByLabel('Name').fill('Vic');
    await h.dlg(o).getByRole('radio', { name: 'Viewer' }).click();
    await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
    await h.dlg(o).getByText('Added Vic').waitFor();
    await h.dlg(o).getByRole('button', { name: 'Done' }).click();
    const groupUrl = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();

    await o.getByRole('tab', { name: /Money/ }).click();
    await o.getByRole('button', { name: 'Expense', exact: true }).click();
    await h.dlg(o).getByLabel('What for').fill('Chalet deposit');
    await h.dlg(o).getByLabel('Amount').fill('200');
    await h.dlg(o).getByRole('button', { name: 'Add to the tab' }).click();
    await h.dlg(o).waitFor({ state: 'detached' });

    // Mark received, with the wrong amount.
    await money(o).getByRole('button', { name: 'Settle up' }).click();
    const ask = h.dlg(o).getByTestId('ask-my-pay');
    if (await ask.isVisible().catch(() => false)) await ask.getByRole('button', { name: 'Not now' }).click();
    await h.dlg(o).getByTestId('transfer').first().getByRole('button', { name: 'Mark received' }).click();
    await h.dlg(o).getByLabel('Amount').fill('90');
    await h.dlg(o).getByRole('button', { name: 'Record payment' }).click();
    await h.dlg(o).getByRole('heading', { name: 'Settle up' }).waitFor();
    await h.dlg(o).getByRole('button', { name: 'Done' }).click();
    result.ownerBefore = await balance(o);

    // Tap the payment to edit it.
    const listBtn = money(o).getByRole('button', { name: /Every cost and payment/ });
    if (await listBtn.isVisible().catch(() => false)) await listBtn.click();
    const row = lines(o).getByTestId('payment').first();
    await row.waitFor();
    await row.getByRole('button', { name: /Edit the \$90 payment from Vic/ }).click();
    await h.dlg(o).getByRole('heading', { name: 'Edit payment' }).waitFor();
    result.prefilled = await h.dlg(o).getByLabel('Amount').inputValue();
    await h.dlg(o).getByLabel('Amount').fill('100');
    await h.dlg(o).getByRole('radio', { name: 'Zelle' }).click();
    await h.shot(o, 'edit-payment-phone');
    result.editOverflow = await h.overflowX(o);
    await h.dlg(o).getByRole('button', { name: 'Save changes' }).click();
    await h.dlg(o).waitFor({ state: 'detached' });
    await lines(o).getByTestId('payment').filter({ hasText: '$100' }).waitFor();
    result.ownerSees = (await lines(o).getByTestId('payment').first().innerText()).replace(/\s+/g, ' ');
    result.ownerAfter = await balance(o);
    result.paymentCount = await lines(o).getByTestId('payment').count();

    // Vic sees it, and can't edit what Mike recorded.
    const v = h.watch(await (await h.context(browser, h.DESKTOP)).newPage(), 'vic');
    await v.goto(groupUrl);
    await v.getByRole('button', { name: 'Vic' }).click();
    await h.signUp(v, 'Vic', 'editpay-vic');
    await h.joinTrip(v);
    await v.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    await money(v).getByRole('button', { name: /Every cost and payment/ }).click();
    await lines(v).getByTestId('payment').first().waitFor();
    result.vicSees = (await lines(v).getByTestId('payment').first().innerText()).replace(/\s+/g, ' ');
    result.vicCanEdit = await lines(v).getByRole('button', { name: /Edit the/ }).count();
    result.vicBalance = await balance(v);
    result.vicOverflow = await h.overflowX(v);

    // Delete lives inside Edit payment; the row has no X.
    result.rowRemoveButtons = await lines(o).getByRole('button', { name: /Remove the/ }).count();
    await lines(o).getByRole('button', { name: /Edit the \$100 payment from Vic/ }).click();
    await h.dlg(o).getByRole('heading', { name: 'Edit payment' }).waitFor();
    await h.shot(o, 'edit-payment-delete-phone');
    o.once('dialog', (d) => d.dismiss());
    await h.dlg(o).getByRole('button', { name: 'Delete payment' }).click();
    result.cancelKeeps = await h.dlg(o).getByRole('heading', { name: 'Edit payment' }).isVisible();
    o.once('dialog', (d) => { result.confirmText = d.message(); d.accept(); });
    await h.dlg(o).getByRole('button', { name: 'Delete payment' }).click();
    await h.dlg(o).waitFor({ state: 'detached' });
    await lines(o).getByTestId('payment').waitFor({ state: 'detached' });
    const note = o.getByTestId('move-note');
    await note.getByText(/Deleted the \$100 payment\. It's in Recently deleted/).waitFor();
    result.afterDelete = await balance(o);
    await note.getByRole('button', { name: 'Undo' }).click();
    await lines(o).getByTestId('payment').filter({ hasText: '$100' }).waitFor();
    result.undoBack = await balance(o);

    const ok =
      result.rowRemoveButtons === 0 && result.cancelKeeps && /Delete this \$100 payment/.test(result.confirmText ?? '') &&
      /owed \$100/.test(result.afterDelete) && /even/i.test(result.undoBack) &&
      /owed \$10$/.test(result.ownerBefore) && result.prefilled === '90.00' &&
      /Vic paid you.*Zelle.*\$100/.test(result.ownerSees) && /even/i.test(result.ownerAfter) && result.paymentCount === 1 &&
      /You paid Mike.*Zelle.*\$100/.test(result.vicSees) && result.vicCanEdit === 0 && /even/i.test(result.vicBalance) &&
      result.editOverflow <= 0 && result.vicOverflow <= 0;
    if (!ok) result.failure = 'an edit-payment check failed';
  } catch (e) {
    result.failure = String(e);
  } finally {
    result.errors = h.errors;
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    if (result.failure || result.errors.length) process.exit(1);
  }
})();
