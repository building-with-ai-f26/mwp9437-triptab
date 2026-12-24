// Who can undo a wrong payment, charge or claimed name (Mike's yes, 12/24), against TripTab dev.
// WIDTH=phone|desktop runs one; Mike (an Owner) and Vic (a Viewer) both use that width.
// - Mike records that Vic paid $50. Vic, named in it, opens it from Money: Delete, no fields to change.
// - Vic logs lift tickets that charge Mike. Mike clears it, after a question.
// - Someone joined as Vic by mistake: Mike taps Wrong person? The spot stays, not joined.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const h = require('./helpers.cjs');

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split('\n').map((l) => l.match(/^(VITE_[A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);
async function api(p) {
  const token = await p.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)))).access_token);
  return async (method, at, body) => {
    const res = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/${at}`, {
      method,
      headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json', prefer: 'return=representation' },
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${at.split('?')[0]}: ${text}`);
    return text ? JSON.parse(text) : null;
  };
}

async function run(browser, label, opts, r) {
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `${label} owner`);
  const v = h.watch(await (await h.context(browser, opts)).newPage(), `${label} vic`);
  for (const p of [o, v]) p.setDefaultTimeout(20000);
  const url = await h.startSkiTrip(o, `undo-${label}`);
  const trip = url.match(/[0-9a-f-]{36}/)[0];
  const db = await api(o);
  const mike = (await db('GET', `travelers?trip_id=eq.${trip}&select=id`))[0].id;
  const [vic] = await db('POST', 'travelers?select=id', { trip_id: trip, name: 'Vic', role: 'viewer' });
  const [link] = await db('GET', `trip_links?trip_id=eq.${trip}&select=token`);
  await v.goto(`${h.BASE}/join/${link.token}`);
  await v.getByRole('button', { name: 'Vic' }).click();
  await h.signUp(v, 'Vic', `undo-vic-${label}`);
  await h.joinTrip(v);

  // A payment Vic never made.
  await db('POST', 'payments', { trip_id: trip, from_traveler: vic.id, to_traveler: mike, amount_cents: 5000, method: 'cash' });
  await v.goto(url);
  await v.getByRole('tab', { name: /Money/ }).click();
  const money = v.locator('section[aria-labelledby="money-title"]');
  const more = money.getByRole('button', { name: /Every cost and payment/ });
  if (await more.isVisible().catch(() => false)) await more.click();
  await v.getByRole('button', { name: /Open the \$50 payment/ }).click();
  const only = h.dlg(v).getByTestId('payment-remove-only');
  r.payment = (await only.innerText()).replace(/\s+/g, ' ');
  r.fields = await only.locator('input, select').count();
  await h.shot(v, `undo-payment-${label}`);
  await only.getByRole('button', { name: 'Delete payment' }).click();
  await h.answerSheet(v, 'Delete payment');
  await only.waitFor({ state: 'detached' });
  r.paymentsLeft = (await db('GET', `payments?trip_id=eq.${trip}&select=id`)).length;

  // Vic's cost that charges Mike.
  const [lift] = await db('POST', 'items', { trip_id: trip, kind: 'activity', title: 'Lift tickets', day: '2027-02-06', part: 'day', pay_mode: 'own' });
  await (await api(v))('POST', 'rpc/log_own_line', { p_item: lift.id, p_traveler: vic.id, p_cents: 400000, p_with_points: false, p_for: [mike] });
  await o.goto(url);
  await o.locator('.item-card').filter({ hasText: 'Lift tickets' }).first().click();
  await h.openCost(h.dlg(o));
  const clear = h.dlg(o).getByRole('button', { name: 'Clear', exact: true });
  await clear.scrollIntoViewIfNeeded();
  await h.shot(o, `undo-charge-${label}`);
  await clear.click();
  r.clearAsks = await h.answerSheet(o, 'Clear cost');
  await clear.waitFor({ state: 'detached' });
  r.costsLeft = (await db('GET', `expenses?trip_id=eq.${trip}&select=id`)).length;

  // The wrong person joined as Vic.
  await o.goto(url);
  await h.openPeople(o);
  const wrong = o.getByRole('button', { name: 'Wrong person?' });
  await wrong.scrollIntoViewIfNeeded();
  await h.shot(o, `undo-spot-${label}`);
  await wrong.click();
  r.spotAsks = await h.answerSheet(o, 'Free this spot');
  await wrong.waitFor({ state: 'detached' });
  r.spot = (await db('GET', `travelers?id=eq.${vic.id}&select=name,user_id`))[0];
  await v.goto(url);
  r.vicLosesTrip = await v.getByRole('heading', { name: 'Your Itinerary' }).waitFor({ timeout: 4000 }).then(() => false, () => true);
  r.overflow = await h.overflowX(o);
  await db('DELETE', `trips?id=eq.${trip}`);

  const fail = [];
  const want = (name, ok) => ok || fail.push(`${label}: ${name}`);
  want('payment reads, nothing to change', /You paid Mike \$50/.test(r.payment) && r.fields === 0);
  want('payment gone', r.paymentsLeft === 0);
  want('clearing says who it charges', /Clear Vic's \$4,000 cost\? It charges 1 other person/.test(r.clearAsks) && r.costsLeft === 0);
  want('spot freed and kept', /wrong person join as Vic/.test(r.spotAsks) && r.spot?.name === 'Vic' && r.spot.user_id === null);
  want('they lose the trip', r.vicLosesTrip);
  want('no sideways scroll', r.overflow <= 0);
  return fail;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  const failures = [];
  for (const [label, opts] of [['desktop', h.DESKTOP], ['phone', h.PHONE]]) {
    if (process.env.WIDTH && process.env.WIDTH !== label) continue;
    result[label] = {};
    try {
      failures.push(...(await run(browser, label, opts, result[label])));
    } catch (e) {
      failures.push(`${label}: ${String(e).slice(0, 600)}`);
    }
  }
  if (failures.length) result.failure = failures;
  result.errors = h.errors;
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  if (failures.length || h.errors.length) process.exit(1);
})();
