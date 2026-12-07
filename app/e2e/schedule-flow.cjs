// T7 (Mike's 11/23 ski trip test, C63; journal/pm-review/spec-11-23.md): a payment schedule on a plan,
// reworked from Mike's 11/29 review of the chalet. At 1280 and 390 wide, against TripTab dev; a made-up
// chalet priced EUR 6,947.50, the euro rate faked at 1.10.
// - The deposit logged in dollars only ($2,768.65 paid 11/18): the schedule says it can't work out
//   what's left until payment 1 has its euro amount. Edited to EUR 2,511.25 with the card's $2,768.65,
//   it offers "Add the rest: EUR 4,436.25", added as still to pay, due 12/15: an estimate, about $4,879.88.
// - The card reads "1 of 2 paid · next due Dec 15" with no "$ ✓", a to-do "Pay Chalet: payment 2" is on
//   the payer's list due 12/15, and Money shows $2,768.65 spent and about $4,879.88 coming up.
// - Ticking payment 2 paid asks what the card charged ($4,901.10): the "$ ✓", and its to-do ticked.
// - A third payment's to-do, ticked on the To do list, marks that payment paid.
// - The plan sheet: Change who's in and Add to calendar on one row; Cost and who pays a section with a
//   Show / Hide pill.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const card = (p) => p.locator('#day-2027-02-05 .item-card').filter({ hasText: 'Chalet' }).first();
const sched = (p) => h.dlg(p).getByTestId('payment-schedule');
const form = (p) => sched(p).getByTestId('payment-form');

async function openChalet(p, phone) {
  // Back to the itinerary from Money or To do (a laptop's Overview holds it).
  await p.getByRole('tab', { name: phone ? /Itinerary/ : 'Overview' }).click();
  await h.showDay(p, '2027-02-05');
  await card(p).click();
  await h.openCost(h.dlg(p));
  await sched(p).waitFor();
}
async function close(p) {
  await h.dlg(p).getByRole('button', { name: /^(Done|Close)$/ }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
}
/** Fills the open payment form and saves it. */
async function fill(p, { amount, currency, date, paid, charged, submit = 'Add payment' }) {
  await form(p).getByRole('radio', { name: paid ? 'Already paid' : 'Still to pay' }).click();
  if (amount) await form(p).getByLabel('Payment amount').fill(amount);
  if (currency) await form(p).getByLabel('Payment currency').selectOption(currency);
  if (charged) await form(p).getByLabel('Card charged').fill(charged);
  if (date) await form(p).getByLabel(paid ? 'Paid on' : 'Due on').fill(date);
  await form(p).getByRole('button', { name: submit }).click();
  await form(p).waitFor({ state: 'detached', timeout: 45000 }).catch(async (e) => {
    const alert = await sched(p).getByRole('alert').innerText().catch(() => '');
    await p.screenshot({ path: '/tmp/claude-0/schedule-fail.png' }).catch(() => {});
    const disabled = await form(p).getByRole('button', { name: submit }).isDisabled().catch(() => null);
    throw new Error(`payment form stayed open: ${alert || `(no message; save disabled: ${disabled})`} ${e.message.split('\n')[0]}`);
  });
}
async function addPayment(p, opts) {
  await sched(p).getByRole('button', { name: 'Add a payment' }).click();
  await fill(p, opts);
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await p.route('**/api.frankfurter.dev/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ amount: 1, base: 'EUR', date: '2026-11-24', rates: { USD: 1.1 } }) }),
  );
  await h.startSkiTrip(p, `schedule-${label}`);
  await h.addPlan(p, '2027-02-05', "Add where everyone's staying", { title: 'Chalet', kind: 'Stay', checkout: '2027-02-12', status: 'Planned' });

  // The chalet's price as written: EUR 6,947.50.
  await card(p).click();
  await h.openCost(h.dlg(p));
  await h.dlg(p).getByLabel(/Estimated/).fill('6947.50');
  await h.dlg(p).getByLabel('Estimate currency').selectOption('EUR');
  await h.dlg(p).getByTestId('fx-est-about').waitFor();
  // The fold reads as a section, with a Show / Hide pill.
  r.foldPill = (await h.dlg(p).getByRole('button', { name: /^Cost and who pays/ }).innerText()).replace(/\s+/g, ' ');
  await p.waitForTimeout(1500);
  await close(p);

  // The deposit, logged in dollars only: what's left can't be worked out yet.
  await openChalet(p, phone);
  await addPayment(p, { amount: '2768.65', currency: 'USD', date: '2026-11-18', paid: true });
  r.unknown = (await sched(p).getByTestId('balance-unknown').innerText()).trim();
  // Payment 1 given its euro amount in one tap: the form opens in EUR, the card's charge already in.
  await sched(p).getByTestId('add-foreign-amount').click();
  r.foreignForm = { currency: await form(p).getByLabel('Payment currency').inputValue(), charged: await form(p).getByLabel('Card charged').inputValue() };
  await fill(p, { amount: '2511.25', paid: true, submit: 'Save payment' });
  const rest = sched(p).getByTestId('add-rest');
  r.addRest = (await rest.innerText()).trim();
  await rest.click();
  r.restAbout = (await form(p).getByTestId('payment-about').innerText()).trim();
  await fill(p, { date: '2026-12-15', paid: false });
  r.scheduleRows = (await sched(p).getByTestId('schedule-rows').innerText()).replace(/\s+/g, ' ');
  r.scheduleSummary = (await sched(p).getByTestId('schedule-summary').innerText()).trim();
  r.restAfter = await sched(p).getByTestId('add-rest').count();
  // One total (C69): the fold, the price's "about" and the card all say what's charged plus the rest.
  r.foldTotal = (await h.dlg(p).getByRole('button', { name: /^Cost and who pays/ }).innerText()).replace(/\s+/g, ' ');
  // The price as written on the booking (C68): EUR 6,947.50, not dollars.
  r.price = { amount: await h.dlg(p).getByLabel(/Estimated/).inputValue(), currency: await h.dlg(p).getByLabel('Estimate currency').inputValue() };
  r.priceAbout = (await h.dlg(p).getByTestId('fx-est-about').innerText()).trim();
  await sched(p).scrollIntoViewIfNeeded();
  await h.shot(p, `schedule-dialog-${label}`);
  await close(p);
  r.card = (await card(p).innerText()).replace(/\s+/g, ' ');
  r.cardPaidMark = await card(p).locator('[title="Confirmed and paid"]').count();
  await card(p).scrollIntoViewIfNeeded();
  await h.shot(p, `schedule-card-${label}`);

  // The to-do, and Money.
  await p.getByRole('tab', { name: /Actions/ }).click();
  const todos = p.locator('section[aria-labelledby="actions-title"]');
  const todo = todos.locator('li', { hasText: 'Pay Chalet: payment 2' });
  await todo.waitFor();
  r.todo = (await todo.innerText()).replace(/\s+/g, ' ');
  r.todoAssignee = await todo.locator('select').inputValue().catch(() => null);
  await p.getByRole('tab', { name: /Money/ }).click();
  const money = p.locator('section[aria-labelledby="money-title"]');
  r.money = (await money.locator('p.text-xs').first().innerText()).replace(/\s+/g, ' ');
  r.comingUp = (await money.getByTestId('coming-up').innerText()).replace(/\s+/g, ' ');
  await money.scrollIntoViewIfNeeded();
  await h.shot(p, `schedule-money-${label}`);

  // Payment 2 marked paid: the "$ ✓", and its to-do ticked.
  await openChalet(p, phone);
  await sched(p).getByLabel('Payment 2 paid').click();
  const ask = sched(p).getByRole('group', { name: 'Mark paid' });
  r.askEstimate = await ask.getByLabel('Card charged').inputValue();
  await ask.getByLabel('Card charged').fill('4901.10');
  await ask.getByRole('button', { name: 'Mark paid' }).click();
  await sched(p).getByTestId('schedule-summary').filter({ hasText: 'All 2 paid' }).waitFor();
  r.paidRows = (await sched(p).getByTestId('schedule-rows').innerText()).replace(/\s+/g, ' ');
  // Who's in and Add to calendar, side by side.
  const btns = h.dlg(p).getByTestId('going-buttons');
  const b1 = await btns.getByRole('button', { name: /Change who's in/ }).boundingBox();
  const b2 = await btns.getByRole('button', { name: /Add to calendar/ }).boundingBox();
  r.sideBySide = Boolean(b1 && b2 && Math.abs(b1.y - b2.y) < 4);
  await btns.scrollIntoViewIfNeeded();
  await h.shot(p, `schedule-sheet-${label}`);
  await close(p);
  await card(p).locator('[title="Confirmed and paid"]').waitFor();
  r.cardAfter = (await card(p).innerText()).replace(/\s+/g, ' ');
  await p.getByRole('tab', { name: /Actions/ }).click();
  r.todoTicked = await todos.getByLabel('Mark not done: Pay Chalet: payment 2').count();

  // A third payment, ticked from the To do list: the payment is marked paid.
  await openChalet(p, phone);
  await addPayment(p, { amount: '500', currency: 'USD', date: '2027-01-05', paid: false });
  await close(p);
  await p.getByRole('tab', { name: /Actions/ }).click();
  await todos.getByLabel('Mark done: Pay Chalet: payment 3').click();
  await todos.getByLabel('Mark not done: Pay Chalet: payment 3').waitFor({ state: 'attached' });
  await openChalet(p, phone);
  await sched(p).getByTestId('schedule-summary').filter({ hasText: 'All 3 paid' }).waitFor();
  r.afterTodo = (await sched(p).getByTestId('schedule-summary').innerText()).trim();
  await close(p);
  r.overflow = await h.overflowX(p);
  // The booking forwarded or pasted after the plan was made (Mike's 11/29 review): its schedule
  // joins a plan already on the trip. A made-up ski school has its deposit logged in dollars; the
  // import's euro deposit labels it and its balance is added, due 12/15.
  await addMergeTarget(p);
  await p.route('**/functions/v1/import-bookings', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(MERGE_REPLY) })
      : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'ok' }),
  );
  await h.openAi(p, 'I have bookings');
  await h.dlg(p).getByLabel('Paste it here').fill('Booking confirmation, Ski school Les Houches, made up for a test.');
  await h.dlg(p).getByRole('button', { name: 'Find the plans' }).click();
  await h.dlg(p).getByTestId('import-summary').waitFor({ timeout: 30000 }).catch(async (e) => {
    await p.screenshot({ path: '/tmp/claude-0/schedule-import-fail.png' }).catch(() => {});
    throw e;
  });
  r.mergeNote = (await h.dlg(p).getByTestId('proposal').first().getByTestId('merge-note').innerText()).trim();
  await h.dlg(p).getByRole('button', { name: /Add 1 to the trip|Update 1|Save/ }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
  if (phone) await p.getByRole('tab', { name: /Itinerary/ }).click().catch(() => {});
  await h.showDay(p, '2027-02-07');
  await p.locator('#day-2027-02-07 .item-card').filter({ hasText: 'Ski school' }).first().click();
  await h.openCost(h.dlg(p));
  await sched(p).getByTestId('schedule-rows').waitFor();
  r.mergedRows = (await sched(p).getByTestId('schedule-rows').innerText()).replace(/\s+/g, ' ');
  await sched(p).scrollIntoViewIfNeeded();
  await h.shot(p, `schedule-merge-${label}`);
  await close(p);
}

const MERGE_REPLY = {
  plans: [
    {
      kind: 'activity', title: 'Ski school Les Houches', day: '2027-02-07', part: 'day', end_day: null, depart_time: null, arrive_time: null, times_from: null,
      source_url: null, location: 'Chamonix', confirmation_code: 'TEST123', cost_cents: 694750, currency: 'EUR', cost_is_per_person: false,
      who_pays: 'split', paid: false, unsure: [], link: null, details: null, with_points: false, from_chat: false,
      payment_schedule: [
        { amount_cents: 251125, due_day: '2026-11-18', paid: true },
        { amount_cents: 443625, due_day: '2026-12-15', paid: false },
      ],
    },
  ],
  note: 'One booking found; the deposit was taken and the balance is due 15/12/2026.',
  call_id: null,
  usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, searches: 0, cost_usd: 0, latency_ms: 0, model: 'canned', effort: 'none' },
};

/** A second plan (a made-up ski school) with its deposit logged in dollars only, as Mike's chalet was. */
async function addMergeTarget(p) {
  await h.addPlan(p, '2027-02-07', 'Add to day', { title: 'Ski school Les Houches', kind: 'Activity', status: 'Planned' });
  await p.locator('#day-2027-02-07 .item-card').filter({ hasText: 'Ski school' }).first().click();
  await h.openCost(h.dlg(p));
  await addPayment(p, { amount: '2768.65', currency: 'USD', date: '2026-11-18', paid: true });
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
      want('fold reads as a section', /Cost and who pays/.test(r.foldPill) && /(Show|Hide)$/.test(r.foldPill));
      want('balance unknown in dollars', /priced in EUR/.test(r.unknown));
      want('one tap to the euro amount', r.foreignForm.currency === 'EUR' && r.foreignForm.charged === '2768.65');
      want('summary has no stray dot', /^1 of 2 paid, about \$4,879\.88 to come$/.test(r.scheduleSummary));
      want('one total', /about \$7,648\.53/.test(r.foldTotal) && /About \$7,648\.53/.test(r.priceAbout) && /\$7,648\.53/.test(r.card));
      want('price in EUR', r.price.amount === '6947.50' && r.price.currency === 'EUR');
      want('offers the rest', /Add the rest: EUR 4,436\.25/.test(r.addRest) && /About \$4,879\.88/.test(r.restAbout) && r.restAfter === 0);
      want('schedule rows', /Payment 1 · Paid Nov 18 EUR 2,511\.25 · card charged \$2,768\.65/.test(r.scheduleRows) && /Payment 2 · Due Dec 15 ?estimate EUR 4,436\.25 · about \$4,879\.88/.test(r.scheduleRows));
      want('card 1 of 2 paid, no $', /1 of 2 paid · next due Dec 15/.test(r.card) && r.cardPaidMark === 0);
      want('to-do due 12/15', /by Tue, Dec 15/.test(r.todo));
      want('money spent and coming up', /Trip spend \$2,768\.65/.test(r.money) && /Coming up \$4,879\.88/.test(r.comingUp));
      want('mark paid asks the card charge', r.askEstimate === '4879.88' && /card charged \$4,901\.10/.test(r.paidRows));
      want('all paid shows $', /All 2 paid/.test(r.cardAfter) && r.todoTicked === 1);
      want('buttons side by side', r.sideBySide);
      want('to-do tick marks paid', /^All 3 paid/.test(r.afterTodo));
      want('import merges its schedule', /Updates/.test(r.mergeNote) && /Payment 1 · Paid Nov 18 EUR 2,511\.25 · card charged \$2,768\.65/.test(r.mergedRows) && /Payment 2 · Due Dec 15 ?estimate EUR 4,436\.25/.test(r.mergedRows));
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
