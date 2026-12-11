// The trash bin (Mike's 12/11 ask: "what happens if we accidentally delete the trip? ... We should
// probably have like a trash bin"). At 1280 and 390 wide, against TripTab dev. An Owner removes a
// plan: a note says it's in Recently deleted, and Undo puts it back. Removed again, it's listed in
// Recently deleted at the bottom of the trip (and from Trip settings), and Restore puts it back.
// Then the whole trip is deleted: My trips says so with Undo, which brings it back; deleted again,
// it's under Recently deleted on My trips, and Restore opens it with its plan. All made up.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const PLAN = 'Fondue at La Caleche';
const DAY = '2027-02-06';

async function removePlan(o) {
  o.once('dialog', (x) => x.accept());
  await o.locator(`#day-${DAY}`).getByText(PLAN).first().click();
  await h.dlg(o).getByRole('button', { name: 'Remove' }).click();
  await o.locator('dialog[open]').waitFor({ state: 'detached' });
  await o.locator(`#day-${DAY}`).getByText(PLAN).first().waitFor({ state: 'detached' });
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `owner-${label}`);
  const url = await h.startSkiTrip(o, `trash-owner-${label}`);
  await h.addPlan(o, DAY, 'Add to evening', { title: PLAN, kind: 'Meal', status: 'Planned', est: '40', perPerson: true });

  // 1. Remove, then Undo on the note.
  await removePlan(o);
  const note = o.getByTestId('move-note');
  await note.getByText(/It's in Recently deleted for 30 days/).waitFor();
  r.note = (await note.locator('p').innerText()).trim();
  await h.shot(o, `trash-undo-note-${label}`);
  await note.getByRole('button', { name: 'Undo' }).click();
  await note.getByText(`Put ${PLAN} back.`).waitFor();
  await o.locator(`#day-${DAY}`).getByText(PLAN).first().waitFor();
  r.undoBringsBack = true;

  // 2. Remove again; restore it from Recently deleted at the bottom of the trip.
  await removePlan(o);
  await o.getByTestId('move-note').getByRole('button', { name: 'Close' }).click();
  const open = o.getByTestId('trash-open');
  await open.waitFor();
  r.link = (await open.innerText()).trim();
  await open.scrollIntoViewIfNeeded();
  await open.click();
  const d = h.dlg(o);
  await d.getByRole('heading', { name: 'Recently deleted' }).waitFor();
  const row = d.getByTestId('trash-row').filter({ hasText: PLAN });
  await row.waitFor();
  r.row = (await row.innerText()).replace(/\s+/g, ' ').trim();
  r.dialogOverflow = await h.overflowX(o);
  await h.shot(o, `trash-list-${label}`);
  await row.getByRole('button', { name: 'Restore' }).click();
  await d.getByTestId('trash-empty').waitFor();
  r.emptyAfter = true;
  await d.getByRole('button', { name: 'Close' }).first().click();
  await o.locator('dialog[open]').waitFor({ state: 'detached' });
  await o.locator(`#day-${DAY}`).getByText(PLAN).first().waitFor();
  r.restoredFromList = true;
  r.linkGone = (await o.getByTestId('trash-open').count()) === 0;

  // Trip settings opens the same list.
  await o.getByRole('button', { name: 'Trip settings', exact: true }).click();
  await h.dlg(o).getByTestId('settings-trash').click();
  await h.dlg(o).getByRole('heading', { name: 'Recently deleted' }).waitFor();
  r.fromSettings = true;
  await h.dlg(o).getByRole('button', { name: 'Close' }).first().click();
  await o.locator('dialog[open]').waitFor({ state: 'detached' });

  // 3. Delete the trip; Undo on My trips brings it back.
  const deleteTrip = async () => {
    let confirmed = null;
    o.once('dialog', (x) => {
      confirmed = x.message();
      x.accept();
    });
    await o.getByRole('button', { name: 'Trip settings', exact: true }).click();
    await h.dlg(o).getByRole('button', { name: 'Delete trip' }).click();
    await o.waitForURL(/\/trips$/);
    return confirmed;
  };
  r.tripConfirm = await deleteTrip();
  const tnote = o.getByTestId('trips-note');
  await tnote.getByText(/It's in Recently deleted for 30 days/).waitFor();
  await o.getByTestId('trips-trash').waitFor();
  r.tripsOverflow = await h.overflowX(o);
  await h.shot(o, `trash-trip-deleted-${label}`);
  await tnote.getByRole('button', { name: 'Undo' }).click();
  await tnote.getByText(/back\.$/).waitFor();
  await o.getByTestId('trips-trash').waitFor({ state: 'detached' });
  r.tripUndo = await o.getByRole('link', { name: /Euro Ski Trip|Ski/ }).first().isVisible();

  // 4. Delete again; Restore from My trips' Recently deleted opens the trip with its plan.
  await o.goto(url);
  await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await deleteTrip();
  await o.getByTestId('trips-note').getByRole('button', { name: 'Close' }).click();
  const trow = o.getByTestId('trips-trash').getByTestId('trash-row').first();
  r.tripRow = (await trow.innerText()).replace(/\s+/g, ' ').trim();
  await trow.scrollIntoViewIfNeeded();
  await h.shot(o, `trash-trips-list-${label}`);
  await trow.getByRole('button', { name: 'Restore' }).click();
  await o.waitForURL(url);
  await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await h.showDay(o, DAY);
  await o.locator(`#day-${DAY}`).getByText(PLAN).first().waitFor();
  r.tripRestoredWithPlan = true;

  // Clean up: delete for good from the trash.
  await deleteTrip();
  o.once('dialog', (x) => x.accept());
  await o.getByTestId('trips-trash').getByTestId('trash-row').first().getByRole('button', { name: 'Delete for good' }).click();
  await o.getByTestId('trips-trash').waitFor({ state: 'detached' });
  r.purged = true;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok =
        r.undoBringsBack && r.restoredFromList && r.emptyAfter && r.linkGone && r.fromSettings && /30 days/.test(r.tripConfirm ?? '') && r.tripUndo &&
        r.tripRestoredWithPlan && r.purged && r.dialogOverflow <= 0 && r.tripsOverflow <= 0 && /Plan deleted today by Mike/.test(r.row ?? '');
      if (!ok) result.failure = `${result.failure ? `${result.failure} | ` : ''}${label}: a check failed`;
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
