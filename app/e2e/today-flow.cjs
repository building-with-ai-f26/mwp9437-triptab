// The Today view and the weather on each day (12/24), at 1280 and 390 wide, on TripTab dev. A new
// account gets a trip that's under way, with plans around the current time, and the forecast is a
// canned Open-Meteo reply (no outside call). Checks: the front door opens on the trip once, then My
// trips stays; now, next and tonight; the directions link, the confirmation code, no amounts on the
// card; Log the cost opens the plan's own form, and the button goes once the cost is in; each day's
// forecast, with where it's for; no forecast when Open-Meteo is down. Run with `npm run dev` going.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split('\n')
    .map((l) => l.match(/^(VITE_[A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);
// The browser sits in the time zone where it's early afternoon now, so "now" is never near midnight.
const ahead = 13 - new Date().getUTCHours();
const timezoneId = `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
const today = new Date(Date.now() + ahead * 3600_000).toISOString().slice(0, 10);
const day = (n) => new Date(Date.parse(today) + n * 86400_000).toISOString().slice(0, 10);

let down = false;
async function fakeWeather(ctx) {
  await ctx.route('https://geocoding-api.open-meteo.com/**', (r) =>
    r.fulfill({ json: { results: [{ name: 'Chamonix', admin1: 'Auvergne-Rhône-Alpes', country: 'France', population: 10614, latitude: 45.92, longitude: 6.87 }] } }));
  await ctx.route('https://api.open-meteo.com/**', (r) => {
    if (down) return r.abort();
    const time = Array.from({ length: 11 }, (_, i) => day(i));
    const row = (f) => time.map((_, i) => f(i));
    return r.fulfill({ json: { timezone: 'Pacific/Kiritimati', daily: {
      time, weather_code: row((i) => [2, 75, 61][i] ?? 0), temperature_2m_max: row((i) => 30 - i), temperature_2m_min: row((i) => 12 - i),
      snowfall_sum: row((i) => (i === 1 ? 6.2 : 0)), precipitation_probability_max: row((i) => [0, 90, 70][i] ?? 0),
    } } });
  });
}

async function run(browser, label, opts, r) {
  const ctx = await h.context(browser, { ...opts, timezoneId }, { readView: true });
  await fakeWeather(ctx);
  const p = h.watch(await ctx.newPage(), label);
  await p.goto(`${h.BASE}/sign-in?next=/trips`);
  await h.signUp(p, 'Mike', `today-${label}`);
  await p.getByRole('heading', { name: 'No trips yet' }).waitFor();

  const id = await p.evaluate(async ({ url, key, days }) => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('sb-') && x.endsWith('-auth-token'));
    const headers = { apikey: key, Authorization: `Bearer ${JSON.parse(localStorage.getItem(k)).access_token}`, 'Content-Type': 'application/json' };
    const post = async (at, body) => {
      const res = await fetch(`${url}/rest/v1/${at}`, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`${at} ${res.status} ${await res.text()}`);
      return res.status === 201 ? null : res.json();
    };
    const made = await post('rpc/create_trip', { p_name: 'Chamonix ski week', p_stops: [{ name: 'Chamonix', start_date: days[0], end_date: days[3] }], p_my_name: 'Mike' });
    const trip_id = typeof made === 'string' ? made : (made.trip_id ?? made.id);
    const plan = (x) => ({ trip_id, end_day: null, end_part: null, start_time: null, end_time: null, location: null, notes: null, status: 'planned', est_cents: null, cost_type: 'total', pay_mode: 'split', ...x });
    await post('items', [
      plan({ kind: 'activity', title: 'Skiing at Brévent', day: days[1], part: 'day', start_time: '12:00', end_time: '16:00', location: 'Brévent, Chamonix', notes: 'Confirmation: TT-4821', est_cents: 21000 }),
      plan({ kind: 'meal', title: 'La Calèche', day: days[1], part: 'evening', start_time: '19:30', location: '18 Rue du Docteur Paccard, Chamonix' }),
      plan({ kind: 'activity', title: 'Ice climbing idea', day: days[1], part: 'day', status: 'suggested' }),
      plan({ kind: 'stay', title: 'Chalet Tissourds', day: days[0], end_day: days[3], part: 'night', status: 'confirmed', location: '15 Chemin des Tissourds' }),
    ]);
    return trip_id;
  }, { url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_PUBLISHABLE_KEY, days: [-1, 0, 1, 2].map(day) });

  // The front door opens on the trip, once; Back shows My trips, which then stays put.
  await p.evaluate(() => sessionStorage.removeItem('triptab.opened'));
  await p.goto(`${h.BASE}/`);
  await p.waitForURL(`**/trips/${id}`);
  r.opensOnTrip = true;
  await p.goBack();
  await p.getByTestId('trips-now').waitFor();
  await p.reload();
  await p.getByTestId('trips-now').waitFor();
  r.thenStays = new URL(p.url()).pathname === '/';
  await p.goto(`${h.BASE}/trips/${id}`);

  const card = p.getByTestId('today');
  await card.getByTestId('weather').waitFor();
  const text = (await card.innerText()).replace(/\s+/g, ' ');
  r.now = /Now · Until 4:00 PM Skiing at Brévent/.test(text);
  r.next = /Next: La Calèche 7:30 PM/.test(text);
  r.tonight = /Tonight: Chalet Tissourds/.test(text);
  r.code = text.includes('Confirmation TT-4821');
  r.noSuggested = !text.includes('Ice climbing');
  r.noMoney = !text.includes('$');
  r.clockThere = /It's \d+:\d\d [AP]M( \w{3})? in Chamonix/.test(text);
  r.directions = (await card.getByRole('link', { name: /^Directions \(/ }).getAttribute('href')) === `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('Brévent, Chamonix')}`;
  r.overflow = await h.overflowX(p);
  await p.waitForTimeout(600);
  await h.shot(p, `today-${label}`);

  // The forecast on each day, with where it's for; the snow day is in What's next.
  r.dayWeather = (await p.locator(`#day-${day(1)}`).getByTestId('weather').innerText()).includes('29° / 11° · 6 in new snow');
  r.yesterdayHasNone = (await p.locator(`#day-${day(-1)}`).getByTestId('weather').count()) === 0;
  r.credit = (await p.getByTestId('weather-credit').innerText()).includes('Chamonix, Auvergne-Rhône-Alpes, France');
  r.snowDay = /Snow day .*6 in expected in Chamonix/.test(await p.getByTestId('whats-next').innerText());
  await card.getByRole('button', { name: 'See the whole day' }).click();
  await p.waitForTimeout(1200);
  r.jumped = await p.locator(`#day-${day(0)}`).evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 260);
  await h.shot(p, `today-day-weather-${label}`);

  // Logging goes through the plan's own cost form, and the button goes once it's in.
  await p.evaluate(() => window.scrollTo({ top: 0 }));
  await card.getByRole('button', { name: 'Log the cost' }).click();
  const d = h.dlg(p);
  await d.getByRole('heading', { name: 'Confirm: Skiing at Brévent' }).waitFor();
  await h.shot(p, `today-log-cost-${label}`);
  await d.locator('button[type=submit]').click();
  await d.waitFor({ state: 'detached' }).catch(async () => { throw new Error(`cost form still open: ${(await d.innerText()).slice(-300)}`); });
  await card.getByRole('button', { name: 'Log the cost' }).waitFor({ state: 'detached' });
  r.logged = true;
  await card.getByRole('button', { name: 'Log another cost' }).click();
  await d.getByRole('heading', { name: 'Add an expense' }).waitFor();
  await p.keyboard.press('Escape');

  // Open-Meteo down, and nothing kept: the page is whole, just without a forecast.
  down = true;
  await p.evaluate(() => localStorage.removeItem('triptab.weather.v1:'));
  const before = h.errors.length;
  await p.reload();
  await card.waitFor();
  await p.waitForTimeout(1500);
  r.noWeatherWhenDown = (await p.getByTestId('weather').count()) === 0 && (await card.innerText()).includes('Skiing at Brévent');
  // The browser logs the refused request itself.
  h.errors.splice(before, h.errors.length, ...h.errors.slice(before).filter((e) => !/Failed to load resource/.test(e)));
  down = false;
  await ctx.close();
}

const only = process.argv[2]; // desktop or phone, for one width
const WIDTHS = [['desktop', h.DESKTOP], ['phone', h.PHONE]].filter(([l]) => !only || l === only);

(async () => {
  const browser = await chromium.launch();
  const result = {};
  for (const [label, opts] of WIDTHS) {
    try {
      await run(browser, label, opts, (result[label] = {}));
    } catch (e) {
      result[label].failed = String(e).split('\n').slice(0, 6).join(' | ');
    }
  }
  await browser.close();
  console.log(JSON.stringify({ ...result, errors: h.errors }, null, 1));
  const ok = WIDTHS.every(([l]) => Object.entries(result[l]).every(([k, v]) => (k === 'overflow' ? v <= 0 : k !== 'failed' && v === true)));
  process.exit(ok && h.errors.length === 0 ? 0 : 1);
})();
