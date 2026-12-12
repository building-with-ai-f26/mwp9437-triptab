// Mike's 12/7 Chamonix screenshot: a ski week (Fri to Thu, Morning to Day, 9:00 AM to 3:00 PM) and, on
// Sat, a Suggested plan from Day to Evening beside it. Day 2's line sat in half the width with its
// "Day 2 of 7 · 9:00 AM to 3:00 PM" label taking all of it, so the title vanished. Now the title comes
// first and the label goes under it. At 1280 and 390 wide, against TripTab dev; made-up plans.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');
const env = Object.fromEntries(
  require('fs').readFileSync(require('path').join(__dirname, '..', '.env.local'), 'utf8').split('\n')
    .map((l) => l.match(/^(VITE_[A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);
const SUPABASE = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY;

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await h.startSkiTrip(p, `span-lane-${label}`);

  await h.showDay(p, '2027-02-05');
  await p.locator('#day-2027-02-05').getByRole('button', { name: 'Add to morning' }).click();
  let d = h.dlg(p);
  await d.getByLabel('What').fill('Shred the Grands Montets');
  await d.getByRole('radio', { name: 'Planned' }).click();
  await d.getByRole('group', { name: 'Part of the day' }).getByRole('button', { name: 'Day', exact: true }).click();
  await h.openTimes(d);
  await d.getByLabel('Starts at (optional)').fill('09:00');
  await d.getByLabel('Ends at (optional)').fill('15:00');
  await d.getByRole('button', { name: 'Add to trip' }).click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });
  // The dialog's More days makes separate plans (T6); a week-long span like Mike's comes from an
  // import or a booking. Set its last day straight through the API, as the Owner, then reload.
  const status = await p.evaluate(
    async ({ url, key }) => {
      const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
      const token = JSON.parse(localStorage.getItem(k)).access_token;
      const trip = location.pathname.split('/').filter(Boolean).pop();
      const res = await fetch(`${url}/rest/v1/items?trip_id=eq.${trip}&title=eq.${encodeURIComponent('Shred the Grands Montets')}`, {
        method: 'PATCH',
        headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ end_day: '2027-02-11' }),
      });
      return `${res.status} ${(await res.json()).length}`;
    },
    { url: SUPABASE, key: KEY },
  );
  if (status !== '200 1') throw new Error(`setting the span's last day: ${status}`);
  await p.reload();

  await h.showDay(p, '2027-02-06');
  const sat = p.locator('#day-2027-02-06');
  await sat.locator('.item-card').filter({ hasText: 'Shred' }).first().waitFor();
  await sat.getByRole('button', { name: 'Add to evening' }).click();
  d = h.dlg(p);
  await d.getByLabel('What').fill('Apres at the mountain hut');
  await d.getByRole('radio', { name: 'Suggested' }).click();
  await d.getByRole('group', { name: 'Part of the day' }).getByRole('button', { name: 'Day', exact: true }).click();
  await h.openTimes(d);
  await d.getByLabel('Starts at (optional)').fill('15:00');
  await d.getByLabel('Ends at (optional)').fill('18:00');
  await d.getByRole('button', { name: 'Add to trip' }).click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  // 12/12: skiing 9 to 3 then the hut 3 to 6 don't overlap, so they stack in one column, and
  // Day 2 is its own full card rather than a continuation line.
  const line = sat.locator('[data-stack] .item-card').filter({ hasText: 'Shred' });
  await line.waitFor();
  r.stacked = await sat.locator('[data-stack] [data-span]').count();
  r.continued = await sat.locator('.item-card[data-continued="true"]').count();
  r.lineText = (await line.innerText()).replace(/\s+/g, ' ').trim();
  // The title is drawn, not clipped to nothing: its first line is at least a word wide.
  r.titleWidth = await line.locator('p').first().evaluate((el) => el.getBoundingClientRect().width);
  r.titleClipped = await line.locator('p').first().evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  r.labelShown = await line.getByText(/Day 2 of 7/).isVisible();
  const hut = sat.locator('.item-card').filter({ hasText: 'Apres' });
  r.hutTitleClipped = await hut.locator('p').first().evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  r.overflow = await h.overflowX(p);
  await line.scrollIntoViewIfNeeded();
  await h.shot(p, `span-lane-${label}`);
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
      want('one column, in time order', r.stacked === 2 && r.continued === 0);
      want('day 2 line shows its title and label', /Shred the Grands/.test(r.lineText) && /Day 2 of 7 · 9:00 AM to 3:00 PM/.test(r.lineText) && r.labelShown && r.titleWidth > 60 && !r.titleClipped);
      want('suggested card title not clipped', !r.hutTitleClipped);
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
