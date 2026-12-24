// TripTab asks its own questions (12/22, tracker "In-app confirms and Undo"): no "triptab.org says"
// box anywhere, which helpers.watch now fails any flow for. At 1280 and 390 wide, against TripTab dev:
// - Removing a plan opens a sheet named for the plan, focus on Cancel; Cancel, Esc and a tap outside
//   keep it, and the plan's own dialog stays open. A new group link and Remove on a person ask too.
// - Deleting a to-do doesn't ask: it goes, and Undo puts it back. A "Pay Chalet: payment 1" to-do comes
//   back still tied to its payment, so ticking it marks the payment paid.
// - Stop asking for dates doesn't ask either: Undo brings the calendar back with the same months.
// - Where the browser won't copy, the sheet shows the link to copy by hand. All made up.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const DAY = '2027-02-05';
const card = (p) => p.locator(`#day-${DAY} .item-card`).filter({ hasText: 'Chalet' }).first();
const todos = (p) => p.locator('section[aria-labelledby="actions-title"]');

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  // The map's place lookup isn't part of this, and refuses bursts.
  await p.route('https://photon.komoot.io/**', (route) =>
    route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: '{"type":"FeatureCollection","features":[]}' }),
  );
  await h.startSkiTrip(p, `sheet-${label}`);
  await h.addPlan(p, DAY, "Add where everyone's staying", { title: 'Chalet', kind: 'Stay', checkout: '2027-02-12', status: 'Planned', est: '900' });

  // 1. Remove a plan: three ways to say no.
  await card(p).click();
  const remove = h.dlg(p).getByRole('button', { name: 'Remove' });
  await remove.click();
  await h.sheet(p).waitFor();
  r.focus = await p.evaluate(() => document.activeElement?.textContent);
  r.role = await h.sheet(p).getAttribute('role');
  const box = await h.sheet(p).boundingBox();
  const { width, height } = p.viewportSize();
  // A phone's sheet floats 8px in from the bottom and sides since 12/24, for its glass edge.
  r.placed = phone ? Math.round(box.y + box.height) === height - 8 && Math.round(box.width) === width - 16 : Math.abs(box.x + box.width / 2 - width / 2) < 2;
  r.smallestButton = Math.min(...(await h.sheet(p).getByRole('button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))));
  await h.shot(p, `confirm-remove-plan-${label}`);
  r.removeSays = await h.answerSheet(p, 'Cancel');
  await remove.click();
  await h.sheet(p).waitFor();
  await p.keyboard.press('Escape');
  await h.sheet(p).waitFor({ state: 'detached' });
  await remove.click();
  await h.sheet(p).waitFor();
  await p.mouse.click(width / 2, 20);
  await h.sheet(p).waitFor({ state: 'detached' });
  r.dialogStays = await h.dlg(p).getByRole('button', { name: 'Remove' }).isVisible();

  // 2. A payment still to make puts a to-do on the list; delete it, undo, tick it: the payment is paid.
  await h.openCost(h.dlg(p));
  const sched = h.dlg(p).getByTestId('payment-schedule');
  await sched.getByRole('button', { name: 'Add a payment' }).click();
  const form = sched.getByTestId('payment-form');
  await form.getByRole('radio', { name: 'Still to pay' }).click();
  await form.getByLabel('Payment amount').fill('900');
  await form.getByLabel('Due on').fill('2027-01-15');
  await form.getByRole('button', { name: 'Add payment' }).click();
  await form.waitFor({ state: 'detached' });
  await h.dlg(p).getByRole('button', { name: /^(Done|Close)$/ }).first().click();
  await h.dlg(p).waitFor({ state: 'detached' });
  await h.openActions(p);
  const todo = todos(p).locator('li', { hasText: 'Pay Chalet: payment 1' });
  await todo.waitFor();
  const before = (await todo.innerText()).replace(/\s+/g, ' ');
  await todo.getByRole('button', { name: /^Delete/ }).click();
  await todo.waitFor({ state: 'detached' });
  const note = p.getByTestId('move-note');
  r.todoNote = (await note.locator('p').innerText()).trim();
  r.todoAsked = await h.sheet(p).count();
  await h.shot(p, `confirm-todo-undo-${label}`);
  await note.getByRole('button', { name: 'Undo' }).click();
  await todo.waitFor();
  await note.getByText(/^Put Pay Chalet: payment 1 back/).waitFor();
  r.todoSame = (await todo.innerText()).replace(/\s+/g, ' ') === before;
  await todos(p).getByLabel('Mark done: Pay Chalet: payment 1').click();
  await todos(p).getByLabel('Mark not done: Pay Chalet: payment 1').waitFor({ state: 'attached' });
  await p.getByRole('tab', { name: phone ? /Itinerary/ : 'Overview' }).click();
  await h.showDay(p, DAY);
  await card(p).click();
  await h.openCost(h.dlg(p));
  await sched.getByTestId('schedule-summary').filter({ hasText: 'All 1 paid' }).waitFor();
  r.paidAfterUndo = (await sched.getByTestId('schedule-summary').innerText()).trim();
  await h.dlg(p).getByRole('button', { name: /^(Done|Close)$/ }).first().click();
  await h.dlg(p).waitFor({ state: 'detached' });

  // 3. Stop asking for dates, then Undo.
  await p.getByRole('tab', { name: 'Logistics' }).click();
  const back = p.getByTestId('logistics-back');
  if (await back.isVisible()) await back.click();
  await p.getByTestId('logistics-row-dates').click();
  await p.getByRole('button', { name: 'Not set yet? Find dates with the group' }).click();
  // The chalet is paid, so it asks first (12/24).
  await h.answerSheet(p, 'Ask the group');
  const days = p.getByTestId('dates-card').locator('[data-day]');
  await days.first().waitFor();
  const first = await days.first().getAttribute('data-day');
  const count = await days.count();
  await p.getByRole('button', { name: 'Stop asking' }).click();
  await p.getByTestId('dates-decided').waitFor();
  r.datesNote = (await note.locator('p').innerText()).trim();
  await note.getByRole('button', { name: 'Undo' }).click();
  await p.getByRole('button', { name: 'Stop asking' }).waitFor();
  r.datesBack = (await days.first().getAttribute('data-day')) === first && (await days.count()) === count;

  // 4. The group link: a new one asks first; and a browser that won't copy shows it to copy by hand.
  await h.openPeople(p);
  const link = p.locator('section[aria-labelledby="link-title"]');
  const code = () => link.locator('code').innerText();
  const old = await code();
  await link.getByRole('button', { name: 'Link settings' }).click();
  await link.getByRole('button', { name: 'New link' }).click();
  r.linkSays = await h.answerSheet(p, 'Cancel');
  r.linkKept = (await code()) === old;
  await link.getByRole('button', { name: 'New link' }).click();
  await h.answerSheet(p, 'Make a new link');
  await p.waitForFunction((o) => document.querySelector('section[aria-labelledby="link-title"] code')?.textContent !== o, old);
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('refused')) } }));
  await link.getByRole('button', { name: /Copy/ }).first().click();
  await h.sheet(p).waitFor();
  r.copyHolds = (await h.sheet(p).getByLabel('Text to copy').inputValue()).includes('/join/');
  r.copyMasked = await h.sheet(p).locator('textarea.ph-no-capture').count();
  await h.shot(p, `confirm-copy-by-hand-${label}`);
  await h.answerSheet(p, 'Done');
  r.saysCopied = await link.getByRole('button', { name: 'Copied' }).count();
  r.overflow = await h.overflowX(p);

  const ok =
    r.focus === 'Cancel' && r.role === 'alertdialog' && r.placed && r.smallestButton >= 44 && /^Remove Chalet\?.*Remove plan Cancel$/.test(r.removeSays) &&
    r.dialogStays && r.todoNote === 'Deleted Pay Chalet: payment 1.' && r.todoAsked === 0 && r.todoSame && /^All 1 paid/.test(r.paidAfterUndo) &&
    /^Stopped asking/.test(r.datesNote) && r.datesBack && /old one stops working/.test(r.linkSays) && r.linkKept && r.copyHolds && r.copyMasked === 1 &&
    r.saysCopied === 0 && r.overflow <= 0;
  if (!ok) result.failure = `${result.failure ? `${result.failure} | ` : ''}${label}: a check failed`;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    // `node e2e/confirm-sheet-flow.cjs phone` runs one width.
    const only = process.argv[2];
    if (only !== 'phone') await run(browser, 'desktop', h.DESKTOP, result);
    if (only !== 'desktop') await run(browser, 'phone', h.PHONE, result);
  } catch (e) {
    result.failure = String(e);
  } finally {
    result.errors = h.errors;
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    if (result.failure || result.errors.length) process.exit(1);
  }
})();
