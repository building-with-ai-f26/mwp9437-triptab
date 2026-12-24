// Several payments on one plan, easy to find (Mike's 12/23 ask: "an Airbnb with 2 payments", and a
// dinner and bar where a few people each pick up a check). At 1280 and 390 wide, on TripTab dev.
// - Add a plan: "In several payments" takes both checks with who paid each, in one step.
// - Add a stay: a deposit paid and the balance still to come.
// - A saved plan, as you read it (no Edit): "Add a payment" is right there. Its cost already logged
//   in full, the form asks if the payment is part of that or on top, and says what the total becomes.
// - Money gives each payer credit for what they paid.
// Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const DAY = '2027-02-06';
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const card = (p, title) => p.locator('.item-card').filter({ hasText: title }).first();
const sched = (p) => h.dlg(p).getByTestId('payment-schedule');
const people = (p) => p.locator('section[aria-labelledby="people-title"]');

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts, { readView: true })).newPage(), label);
  p.setDefaultTimeout(15000);
  // The map's place lookup isn't what's tested here, and it can't be reached from every machine.
  await p.route('**/photon.komoot.io/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"type":"FeatureCollection","features":[]}' }),
  );
  await h.startSkiTrip(p, `several-${label}`);
  if (phone) await h.openPeople(p);
  await people(p).getByRole('button', { name: 'Add', exact: true }).click();
  await h.dlg(p).getByLabel('Name').fill('Sam');
  await h.dlg(p).getByRole('button', { name: 'Add to trip' }).click();
  await h.dlg(p).getByText('Added Sam').waitFor();
  await h.dlg(p).getByRole('button', { name: 'Done' }).click();
  const itinerary = () => p.getByRole('tab', { name: phone ? /Itinerary/ : 'Overview' }).click();
  await itinerary();

  const startPlan = async (slot, title, kind) => {
    await h.showDay(p, DAY);
    await p.locator(`#day-${DAY}`).getByRole('button', { name: slot }).click();
    const d = h.dlg(p);
    await d.getByLabel('What').first().fill(title);
    await d.getByRole('radio', { name: kind }).click();
    await h.openCost(d);
    return d;
  };
  const payment = (d, n) => d.getByTestId('new-payments').getByRole('group', { name: `Payment ${n}`, exact: true });
  const save = async (d, title) => {
    await d.getByRole('button', { name: 'Add to trip' }).click();
    await p.locator('dialog[open]').waitFor({ state: 'detached', timeout: 45000 });
    await card(p, title).waitFor();
  };

  // A dinner and a bar: two checks, two people, in one step.
  let d = await startPlan('Add to evening', 'Dinner and bar', 'Meal');
  await d.getByRole('radio', { name: 'In several payments' }).click();
  await payment(d, 1).getByLabel('Payment amount').fill('100');
  await payment(d, 2).getByLabel('Payment amount').fill('60');
  await payment(d, 2).getByLabel('Who pays this payment').selectOption({ label: 'Sam' });
  r.addOverflow = await h.dlg(p).evaluate((el) => el.scrollWidth - el.clientWidth);
  await payment(d, 1).scrollIntoViewIfNeeded();
  await h.shot(p, `several-payments-add-${label}`);
  await save(d, 'Dinner and bar');
  await card(p, 'Dinner and bar').click();
  await sched(p).waitFor();
  r.night = flat(await h.dlg(p).innerText());
  await sched(p).scrollIntoViewIfNeeded();
  await h.shot(p, `several-payments-read-${label}`);
  await p.keyboard.press('Escape');
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  await p.getByRole('tab', { name: /Money/ }).click();
  r.balance = flat(await p.getByTestId('my-balance').first().innerText());
  r.line = flat(await p.getByTestId('money-lines').first().locator('li', { hasText: 'Dinner and bar' }).innerText());
  await itinerary();

  // A lunch logged in full, then a payment added from the plan as you read it.
  d = await startPlan('Add to day', 'Long lunch', 'Meal');
  await d.getByRole('radio', { name: 'Yes, log it now' }).click();
  await d.getByLabel('What it cost').fill('90');
  await save(d, 'Long lunch');
  await card(p, 'Long lunch').click();
  await sched(p).waitFor();
  r.emptyRead = flat(await sched(p).innerText());
  await h.shot(p, `several-payments-empty-${label}`);
  await sched(p).getByRole('button', { name: 'Add a payment' }).click();
  const form = sched(p).getByTestId('payment-form');
  await form.getByLabel('Payment amount').fill('30');
  await form.getByLabel('Who pays this payment').selectOption({ label: 'Sam' });
  const add = form.getByRole('button', { name: 'Add payment' });
  r.mustChoose = await add.isDisabled();
  await form.getByRole('radio', { name: 'On top of it' }).click();
  r.onTop = flat(await form.getByTestId('logged-result').innerText());
  await form.getByRole('radio', { name: 'Part of the $90' }).click();
  r.partOf = flat(await form.getByTestId('logged-result').innerText());
  await form.scrollIntoViewIfNeeded();
  await h.shot(p, `several-payments-logged-${label}`);
  await add.click();
  await sched(p).getByTestId('schedule-summary').filter({ hasText: 'All 2 paid' }).waitFor();
  r.lunch = flat(await sched(p).innerText());
  await p.keyboard.press('Escape');
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  // An Airbnb: the deposit paid, the balance still to come.
  d = await startPlan("Add where everyone's staying", 'Chamonix Airbnb', 'Stay');
  await d.getByRole('radio', { name: 'In several payments' }).click();
  await payment(d, 1).getByLabel('Payment amount').fill('500');
  await payment(d, 2).getByLabel('Payment amount').fill('700');
  await payment(d, 2).getByLabel('Due on').fill('2027-01-15');
  await save(d, 'Chamonix Airbnb');
  await card(p, 'Chamonix Airbnb').click();
  await sched(p).waitFor();
  r.stay = flat(await sched(p).innerText());
  await p.keyboard.press('Escape');
  r.overflow = await h.overflowX(p);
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
      want('both payers named', /Paid \$160: Mike \$100, Sam \$60/.test(r.night) && /Paid by Sam/.test(r.night));
      want('each payer credited', r.balance === "You're owed $20" && /You and Sam paid/.test(r.line) && /you lent \$20/.test(r.line));
      want('read view offers a payment', /few people each pick up a check/.test(r.emptyRead) && /Add a payment/.test(r.emptyRead));
      want('must say how it fits', r.mustChoose);
      want('says what the total becomes', /from \$90 to \$120/.test(r.onTop) && /total stays \$90: \$60 paid by you, and this \$30/.test(r.partOf));
      want('total kept', /All 2 paid, \$90 in all/.test(r.lunch));
      want('deposit and balance', /1 of 2 paid, about \$700 to come/.test(r.stay) && /Due Jan 15/.test(r.stay));
      want('no sideways scroll', r.overflow <= 0 && r.addOverflow <= 0);
      if (fail.length) result.failure = `${result.failure ? `${result.failure} | ` : ''}${label}: ${fail.join('; ')}`;
    }
  } catch (e) {
    result.failure = String(e);
    for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: `${h.OUT}/several-payments-fail.jpg`, type: 'jpeg' }).catch(() => {});
  } finally {
    result.errors = h.errors;
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    if (result.failure || result.errors.length) process.exit(1);
  }
})();
