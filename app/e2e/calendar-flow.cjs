// Choosing what goes in your calendar (Mike's ask, 12/23), at 1280 and 390 wide: everything is on to
// start; leaving out a type or a status, or picking fewer days, changes the count on the button and
// what's in the file; nothing left turns the button off; a choice is kept while the trip is open.
// In the iPhone home screen app (faked here) the file goes to the share sheet, never a download.
// Against TripTab dev, with `npm run dev` going.
const fs = require('fs');
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function run(browser, label, opts, r) {
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await h.startSkiTrip(p, `cal-${label}`);
  for (const [day, slot, f] of [
    ['2027-02-06', 'Add to morning', { title: 'Ski school', kind: 'Activity', status: 'Planned' }],
    ['2027-02-06', 'Add to evening', { title: 'Fondue night', kind: 'Meal', status: 'Planned' }],
    ['2027-02-07', 'Add to evening', { title: 'Raclette maybe', kind: 'Meal', status: 'Suggested' }],
  ]) {
    await h.addPlan(p, day, slot, f);
    if (await h.dlg(p).count()) await h.dlg(p).getByRole('button', { name: 'Close' }).click();
  }

  if (label === 'phone') await h.openPeople(p);
  const open = () => p.getByRole('button', { name: 'Add your plans to your calendar' }).click();
  const d = h.dlg(p);
  const add = d.getByRole('button', { name: /^(Add \d+ plans?|No plans to add)$/ });
  const chip = (name) => d.getByRole('button', { name, exact: true });
  const count = async () => (await add.innerText()).trim();
  const save = async () => {
    const [file] = await Promise.all([p.waitForEvent('download'), add.click()]);
    await d.waitFor({ state: 'detached' });
    const text = fs.readFileSync(await file.path(), 'utf8');
    return [...text.matchAll(/^SUMMARY:(.*)\r$/gm)].map((m) => m[1]).sort();
  };

  await open();
  await add.waitFor();
  await h.shot(p, `calendar-${label}`);
  r.overflow = await h.overflowX(p);
  r.start = await count();
  r.all = await save();

  await open();
  await chip('Suggested').click();
  r.noSuggested = await count();
  await chip('Meals').click();
  r.noMeals = await count();
  await p.waitForTimeout(400); // the buttons' color fade
  await h.shot(p, `calendar-picked-${label}`);
  r.file = await save();

  // Kept while the trip is open; then a day range on its own.
  await open();
  r.kept = await chip('Meals').getAttribute('aria-pressed');
  await chip('Meals').click();
  await chip('Suggested').click();
  await d.getByLabel('From').selectOption('2027-02-07');
  await d.getByLabel('To').selectOption('2027-02-07');
  r.oneDay = await count();
  r.dayFile = await save();

  await open();
  await chip('Activities').click();
  await chip('Meals').click();
  r.none = await count();
  r.noneOff = await add.isDisabled();

  // The home screen app: shared, backed out of, and refused. A real share sheet needs a real iPhone.
  if (label !== 'phone') return;
  await chip('Meals').click();
  let downloads = 0;
  p.on('download', () => downloads++);
  await p.evaluate(() => {
    const set = (k, value) => Object.defineProperty(navigator, k, { configurable: true, value });
    set('standalone', true);
    set('canShare', () => true);
    set('share', async ({ files }) => {
      if (window.shareFails) throw new DOMException('no', window.shareFails);
      window.shared = { name: files[0].name, type: files[0].type, text: await files[0].text() };
    });
    window.shareFails = 'AbortError';
  });
  await add.click();
  await p.waitForTimeout(300);
  r.backedOut = (await d.count()) === 1 && (await d.getByRole('alert').count()) === 0;
  await p.evaluate(() => { window.shareFails = 'NotAllowedError'; });
  await add.click();
  r.refused = await d.getByRole('alert').innerText();
  await h.shot(p, 'calendar-home-screen-phone');
  await p.evaluate(() => { window.shareFails = null; });
  await add.click();
  await d.waitFor({ state: 'detached' });
  const shared = await p.evaluate(() => window.shared);
  r.shared = `${shared.name} ${shared.type} ${/SUMMARY:Raclette maybe/.test(shared.text)}`;
  r.downloads = downloads;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = { desktop: {}, phone: {} };
  try {
    await Promise.all([run(browser, 'desktop', h.DESKTOP, result.desktop), run(browser, 'phone', h.PHONE, result.phone)]);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const [label, r] of Object.entries(result)) {
      const ok = r.overflow <= 0 && r.start === 'Add 3 plans' && same(r.all, ['Fondue night', 'Raclette maybe', 'Ski school']) &&
        r.noSuggested === 'Add 2 plans' && r.noMeals === 'Add 1 plan' && same(r.file, ['Ski school']) && r.kept === 'false' &&
        r.oneDay === 'Add 1 plan' && same(r.dayFile, ['Raclette maybe']) && r.none === 'No plans to add' && r.noneOff &&
        (label !== 'phone' || (r.backedOut && /couldn't open/.test(r.refused) && r.shared === 'Euro-ski-trip.ics text/calendar true' && r.downloads === 0));
      if (!ok) result.failure = `${label}: a check failed`;
    }
  } catch (e) {
    result.failure = String(e);
  } finally {
    await browser.close();
  }
  result.errors = h.errors;
  console.log(JSON.stringify(result, null, 1));
  process.exit(result.failure || h.errors.length ? 1 : 0);
})();
