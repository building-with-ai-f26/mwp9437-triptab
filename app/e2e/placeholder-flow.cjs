// Placeholder people (Mike's ask, 12/13): an Owner adds "8th man" so a cost splits the right way,
// fills the spot with a new person's name and gets their invite; and when the real friend joined on
// their own through the group link after the placeholder was added, hands the spot to them instead. The placeholder's share of the cost
// moves to the friend and the placeholder comes off the trip. At 1280 and 390 wide, on TripTab dev.
// Run with `npm run dev` going (and the 20261213170000_replace_placeholder migration on TripTab dev).
// All made up.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const people = (page) => page.locator('section[aria-labelledby="people-title"]');
const money = (page) => page.locator('section[aria-labelledby="money-title"]');
const balance = async (page) => (await money(page).getByTestId('my-balance').innerText()).trim();

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const tab = async (page, name) => {
    if (phone) await page.getByRole('tab', { name }).click();
  };
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `owner-${label}`);
  const url = await h.startSkiTrip(o, `ph-owner-${label}`);

  // The placeholder.
  if (phone) await h.openPeople(o);
  await people(o).getByRole('button', { name: 'Add', exact: true }).click();
  r.addHint = await h.dlg(o).getByText(/Add a\s+placeholder/).isVisible();
  await h.dlg(o).getByLabel('Name').fill('8th man');
  await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
  await h.dlg(o).getByText('Added 8th man').waitFor();
  await h.dlg(o).getByRole('button', { name: 'Done' }).click();
  const groupUrl = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();

  // A $90 dinner, split evenly between Mike and the placeholder.
  await tab(o, /Money/);
  await o.getByRole('button', { name: 'Expense', exact: true }).click();
  await h.dlg(o).getByLabel('What for').fill('Welcome dinner');
  await h.dlg(o).getByLabel('Amount').fill('90');
  await h.dlg(o).getByText('split 2 ways').waitFor();
  await h.dlg(o).getByRole('button', { name: 'Add to the tab' }).click();
  await h.dlg(o).waitFor({ state: 'detached' });
  r.balanceBefore = await balance(o);

  // Remove is blocked, and says what to do instead.
  if (phone) await h.openPeople(o);
  const row = () => people(o).locator('li').filter({ hasText: /8th man|Eighth spot/ });
  await row().getByRole('button', { name: 'Remove' }).click();
  await h.answerSheet(o, 'Take off the trip');
  r.removeNote = (await people(o).getByRole('alert').innerText()).trim();
  // That refusal is the database's 409 on purpose; it isn't an error of the flow.
  h.errors.splice(0, h.errors.length, ...h.errors.filter((e) => !/status of 409/.test(e)));

  // Jo joins on their own, with a new name, after the placeholder was added.
  const j = h.watch(await (await h.context(browser, h.DESKTOP)).newPage(), `jo-${label}`);
  await j.goto(groupUrl);
  await j.getByRole('button', { name: 'Not on the list? Add your name' }).click();
  await j.getByLabel('Your name').fill('Jo');
  await j.getByRole('button', { name: 'Next' }).click();
  await h.signUp(j, 'Jo', `ph-jo-${label}`);
  await h.joinTrip(j);
  await j.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  r.joBefore = await balance(j);

  // Fill this spot: a new person's name and their invite. Only Jo (joined later) is offered as a merge.
  await o.goto(url);
  await o.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  if (phone) await h.openPeople(o);
  await row().getByRole('button', { name: 'Fill this spot' }).click();
  await h.dlg(o).getByRole('heading', { name: "Who's taking 8th man's spot?" }).waitFor();
  const later = h.dlg(o).getByTestId('later-joiners');
  r.laterJoiners = (await later.getByRole('button').allInnerTexts()).map((t) => t.trim());
  await h.dlg(o).getByLabel('Name').fill('Eighth spot');
  await h.dlg(o).getByLabel('Phone (optional)').fill('555 010 0199');
  await h.shot(o, `placeholder-fill-${label}`);
  r.fillOverflow = await h.overflowX(o);
  await h.dlg(o).getByRole('button', { name: 'Save' }).click();
  await h.dlg(o).getByTestId('spot-filled').waitFor();
  r.inviteButtons = (await h.dlg(o).getByRole('button', { name: 'Copy invite' }).count()) + (await h.dlg(o).getByRole('link', { name: 'Text' }).count());
  await h.shot(o, `placeholder-filled-${label}`);
  await h.dlg(o).getByRole('button', { name: 'Done' }).click();
  await h.dlg(o).waitFor({ state: 'detached' });
  await people(o).getByText('Eighth spot').waitFor();
  r.renamed = true;

  // Jo turns out to be that person: hand the spot over.
  await row().getByRole('button', { name: 'Fill this spot' }).click();
  await h.dlg(o).getByTestId('later-joiners').getByRole('button', { name: 'Jo' }).click();
  await h.shot(o, `placeholder-replace-${label}`);
  await h.dlg(o).getByRole('button', { name: 'Give the spot to Jo' }).click();
  await h.dlg(o).waitFor({ state: 'detached' });
  await people(o).getByText('Eighth spot').waitFor({ state: 'detached' });
  r.peopleAfter = (await people(o).locator('li p.truncate').allInnerTexts()).map((t) => t.trim());
  r.overflow = await h.overflowX(o);
  await h.shot(o, `placeholder-after-${label}`);
  await tab(o, /Money/);
  r.balanceAfter = await balance(o);

  await j.reload();
  await j.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  r.joAfter = await balance(j);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok =
        r.addHint && /Fill this spot/.test(r.removeNote) && r.renamed && r.laterJoiners.join() === 'Jo' && r.inviteButtons === 2 && r.fillOverflow <= 0 &&
        /\$45/.test(r.balanceBefore) && /\$45/.test(r.balanceAfter) && /\$45/.test(r.joAfter) && !/\$45/.test(r.joBefore) &&
        r.peopleAfter.length === 2 && r.peopleAfter.some((n) => /^Jo/.test(n)) && r.overflow <= 0;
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
