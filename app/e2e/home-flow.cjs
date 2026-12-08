// The signed-in home (Mike's ask, 12/7), at 1280 and 390 wide, on TripTab dev. A new account
// gets five made-up trips (one under way, two coming up, two past) through the same create_trip
// call the app uses; then triptab.org's front door shows them grouped Happening now, Coming up and
// Past trips, in that order, each sorted, and a tap opens the trip. Signed out, the front door is
// still the landing page. Run with `npm run dev` going.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split('\n')
    .map((l) => l.match(/^(VITE_[A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const TRIPS = [
  { name: 'Lisbon long weekend', from: -40, to: -37, stop: 'Lisbon' },
  { name: 'Ski week in Verbier', from: 60, to: 66, stop: 'Verbier' },
  { name: 'Tahoe cabin', from: -1, to: 2, stop: 'Lake Tahoe' },
  { name: 'Austin birthday', from: 18, to: 20, stop: 'Austin' },
  { name: 'Montreal jazz fest', from: -200, to: -197, stop: 'Montreal' },
];

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);

  // Signed out: the landing page, as before.
  await p.goto(`${h.BASE}/`);
  await p.getByRole('heading', { name: /Plan it\. Split it\./ }).waitFor();
  r.signedOutLanding = true;

  await p.goto(`${h.BASE}/sign-in?next=/`);
  await h.signUp(p, 'Mike', `home-${label}`);
  await p.waitForURL((u) => new URL(u).pathname === '/');
  await p.getByRole('heading', { name: 'No trips yet' }).waitFor();
  r.empty = true;

  r.made = await p.evaluate(async ({ trips, url, key }) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('sb-') && x.endsWith('-auth-token'));
    const token = JSON.parse(localStorage.getItem(k)).access_token;
    let n = 0;
    for (const t of trips) {
      const res = await fetch(`${url}/rest/v1/rpc/create_trip`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_name: t.name, p_stops: [{ name: t.stop, start_date: t.start, end_date: t.end }], p_my_name: 'Mike' }),
      });
      if (!res.ok) throw new Error(`create_trip ${res.status} ${await res.text()}`);
      n++;
    }
    return n;
  }, { trips: TRIPS.map((t) => ({ name: t.name, stop: t.stop, start: day(t.from), end: day(t.to) })), url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_PUBLISHABLE_KEY });

  await p.goto(`${h.BASE}/`);
  await p.getByTestId('trips-now').waitFor();
  const names = (id) => p.getByTestId(`trips-${id}`).locator('h3, li a span.font-display').allInnerTexts();
  r.now = await names('now');
  r.upcoming = await names('upcoming');
  r.past = await names('past');
  r.order = await p.locator('[data-testid^="trips-"]').evaluateAll((els) => els.map((e) => e.dataset.testid));
  r.nowLabel = await p.getByTestId('trips-now').getByText('Day 2 of 4').count();
  r.overflow = await h.overflowX(p);
  await h.shot(p, `home-${label}`);
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(300);
  await h.shot(p, `home-past-${label}`);

  // /trips is the same screen, and a tap opens the trip.
  await p.goto(`${h.BASE}/trips`);
  await p.getByTestId('trips-past').getByRole('link', { name: /Lisbon long weekend/ }).click();
  await p.waitForURL(/\/trips\/[0-9a-f-]{36}$/);
  await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  r.opens = true;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok = r.signedOutLanding && r.empty && r.made === 5 &&
        JSON.stringify(r.now) === JSON.stringify(['Tahoe cabin']) &&
        JSON.stringify(r.upcoming) === JSON.stringify(['Austin birthday', 'Ski week in Verbier']) &&
        JSON.stringify(r.past) === JSON.stringify(['Lisbon long weekend', 'Montreal jazz fest']) &&
        JSON.stringify(r.order) === JSON.stringify(['trips-now', 'trips-upcoming', 'trips-past']) &&
        r.nowLabel === 1 && r.overflow <= 0 && r.opens;
      if (!ok) result.failure = `${label}: a check failed`;
    }
  } catch (e) {
    result.failure = String(e.message).split('\n')[0];
  } finally {
    await browser.close();
  }
  result.errors = h.errors;
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.failure ? 1 : 0);
})();
