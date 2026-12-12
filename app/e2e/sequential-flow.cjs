// Mike's 12/11 Chamonix screenshot: on Fri Feb 5 a flight that lands 7:25 AM and a week of skiing,
// 10:00 AM to 3:00 PM, sat side by side as if they overlapped, squeezing the ski card into half the
// width. They're one after the other, so the flight now sits above the ski card, which takes the
// full width. At 1280 and 390 wide, against TripTab dev; made-up plans.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');
const env = Object.fromEntries(
  require('fs').readFileSync(require('path').join(__dirname, '..', '.env.local'), 'utf8').split('\n')
    .map((l) => l.match(/^(VITE_[A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await h.startSkiTrip(p, `sequential-${label}`);
  // Both plans straight through the API, as the Owner: an overnight flight and a week-long span
  // come from an import or a booking, not the add dialog.
  const status = await p.evaluate(
    async ({ url, key }) => {
      const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
      const session = JSON.parse(localStorage.getItem(k));
      const trip = location.pathname.split('/').filter(Boolean).pop();
      const base = { trip_id: trip, created_by: session.user.id, status: 'planned' };
      const headers = { apikey: key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' };
      // The flight leaves the night before the example's first day: start the trip a day earlier.
      const t = await fetch(`${url}/rest/v1/trips?id=eq.${trip}`, { method: 'PATCH', headers, body: JSON.stringify({ start_date: '2027-02-04' }) });
      if (!t.ok) return `trip ${t.status} ${await t.text()}`;
      const res = await fetch(`${url}/rest/v1/items`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify([
          { ...base, kind: 'flight', title: 'UA 956 Newark to Geneva', day: '2027-02-04', part: 'evening', end_day: '2027-02-05', end_part: 'morning', start_time: '17:35', end_time: '07:25' },
          { ...base, kind: 'activity', title: 'Shred the Grands Montets', day: '2027-02-05', part: 'morning', end_day: '2027-02-11', end_part: 'day', start_time: '10:00', end_time: '15:00' },
          { ...base, kind: 'meal', status: 'suggested', title: 'La Folie Douce apres', day: '2027-02-06', part: 'day', end_day: null, end_part: 'evening', start_time: '15:00', end_time: '18:00' },
        ]),
      });
      return `${res.status} ${JSON.stringify(await res.json()).slice(0, 300)}`;
    },
    { url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_PUBLISHABLE_KEY },
  );
  if (!status.startsWith('201')) throw new Error(`adding the plans: ${status}`);
  await p.reload();

  await h.showDay(p, '2027-02-05');
  const fri = p.locator('#day-2027-02-05');
  const ski = fri.locator('[data-stack] .item-card').filter({ hasText: 'Shred' });
  await ski.waitFor();
  const flight = fri.locator('[data-stack] .item-card').filter({ hasText: 'UA 956' });
  r.flightAbove = await flight.count();
  const fb = await flight.boundingBox();
  const sb = await ski.boundingBox();
  const seg = await fri.locator('[data-segment]').boundingBox();
  r.flightBottom = fb && Math.round(fb.y + fb.height);
  r.skiTop = sb && Math.round(sb.y);
  r.skiWidthShare = sb && seg ? +(sb.width / seg.width).toFixed(2) : null;
  r.titleClipped = await ski.locator('p').first().evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  r.overflow = await h.overflowX(p);
  await fri.locator('[data-segment]').scrollIntoViewIfNeeded();
  await p.evaluate(() => window.scrollBy(0, -120));
  await h.shot(p, `sequential-${label}`);

  // Sat: Day 2 of the ski week is its own full card, and the 3 to 6 PM idea goes under it.
  await h.showDay(p, '2027-02-06');
  const sat = p.locator('#day-2027-02-06');
  const ski2 = sat.locator('[data-stack] .item-card').filter({ hasText: 'Shred' });
  const idea = sat.locator('[data-stack] .item-card').filter({ hasText: 'La Folie' });
  await idea.waitFor();
  r.satContinued = await sat.locator('.item-card[data-continued="true"]').count();
  const a = await ski2.boundingBox();
  const b = await idea.boundingBox();
  const segSat = await sat.locator('[data-segment]').boundingBox();
  r.satStacked = a && b ? Math.round(a.y + a.height) <= Math.round(b.y) : false;
  r.ideaWidthShare = b && segSat ? +(b.width / segSat.width).toFixed(2) : null;
  r.ideaTitleClipped = await idea.locator('p').first().evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  await sat.locator('[data-segment]').scrollIntoViewIfNeeded();
  await p.evaluate(() => window.scrollBy(0, -160));
  await h.shot(p, `sequential-sat-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      if (typeof r !== 'object' || !r) continue;
      const fail = [];
      const want = (name, ok) => ok || fail.push(name);
      want('flight stacked above the ski card', r.flightAbove === 1 && r.flightBottom <= r.skiTop);
      want('ski card takes the full width', r.skiWidthShare >= 0.95);
      want('ski title not clipped', !r.titleClipped);
      want('sat: day 2 is a full card, idea stacked under it at full width', r.satContinued === 0 && r.satStacked && r.ideaWidthShare >= 0.95 && !r.ideaTitleClipped);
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
