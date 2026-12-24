// The money rules from Mike's 12/23 pressure test, at 1280 and 390 wide, against TripTab dev. A made-up
// night out, with Sam and Pat added:
// - Mike pays $100 of it and Sam $60: Mike is owed $20 with an even split by two (it said $80), and
//   the 75/25 split Mike set on the first $100 still holds after Sam's check.
// - A dinner logged at $300, split 200/100: a $50 payment asks if it's part of it or on top of it.
//   Part keeps $300; on top makes $350. The split keeps its proportions both times.
// - An amount typed 12,50 is $12.50. Removing a paid payment asks first.
// - Recording the same payment twice asks, and so does one for more than is owed.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const h = require('./helpers.cjs');

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8').split('\n').filter((l) => l.includes('=') && !l.trim().startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const card = (p, title) => p.locator('.item-card').filter({ hasText: title }).first();
const sched = (p) => h.dlg(p).getByTestId('payment-schedule');
const form = (p) => sched(p).getByTestId('payment-form');
const flat = async (l) => (await l.innerText()).replace(/\s+/g, ' ').trim();

/** The signed-in person's own requests, to set up plans and read the saved bill. */
async function api(p) {
  const token = await p.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'));
    return JSON.parse(localStorage.getItem(k)).access_token;
  });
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

async function openPlan(p, url, title) {
  await p.goto(url);
  await card(p, title).waitFor();
  await card(p, title).click();
  await h.openCost(h.dlg(p));
  await sched(p).waitFor();
}
async function addPaid(p, amount, { payer, as } = {}) {
  await sched(p).getByRole('button', { name: 'Add a payment' }).click();
  await form(p).getByRole('radio', { name: 'Already paid' }).click();
  if (as) await form(p).getByTestId('logged-as').getByRole('radio', { name: as }).click();
  await form(p).getByLabel('Payment amount').fill(amount);
  if (payer) await form(p).getByLabel('Who pays this payment').selectOption({ label: payer });
  await form(p).getByRole('button', { name: 'Add payment' }).click();
  await form(p).waitFor({ state: 'detached' });
}

async function run(browser, label, opts, r) {
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  p.setDefaultTimeout(20000);
  const url = await h.startSkiTrip(p, `rules-${label}`);
  const trip = url.match(/[0-9a-f-]{36}/)[0];
  const db = await api(p);
  const mike = (await db('GET', `travelers?trip_id=eq.${trip}&select=id,name`))[0].id;
  const [sam] = await db('POST', 'travelers?select=id', { trip_id: trip, name: 'Sam', role: 'viewer' });
  const plan = async (title) => (await db('POST', 'items', { trip_id: trip, kind: 'meal', title, day: '2027-02-06', part: 'evening' }))[0].id;
  const log = (item, cents, mine, sams) =>
    db('POST', 'rpc/confirm_item', { p_item: item, p_total_cents: cents, p_paid_by: mike, p_split_mode: 'exact', p_shares: [{ traveler_id: mike, amount_cents: mine }, { traveler_id: sam.id, amount_cents: sams }] });
  /** "160: 120/40": the saved bill, Mike's share then Sam's. */
  const bill = async (item) => {
    const [e] = await db('GET', `expenses?item_id=eq.${item}&own=eq.false&select=total_cents,expense_shares(traveler_id,amount_cents)`);
    if (!e) return 'none';
    const s = (id) => (e.expense_shares.find((x) => x.traveler_id === id)?.amount_cents ?? 0) / 100;
    return `${e.total_cents / 100}: ${s(mike)}/${s(sam.id)}`;
  };

  // Two people, two checks, one plan.
  const night = await plan('Dinner and bar');
  await openPlan(p, url, 'Dinner and bar');
  await addPaid(p, '100');
  await addPaid(p, '60', { payer: 'Sam' });
  r.night = await bill(night);
  await sched(p).scrollIntoViewIfNeeded();
  await h.shot(p, `money-rules-payers-${label}`);
  await p.goto(url);
  await p.getByRole('tab', { name: /Money/ }).click();
  const money = p.locator('section[aria-labelledby="money-title"]');
  r.balance = await flat(money.getByTestId('my-balance'));

  // Sam pays Mike back $20; the same again asks first, and so would more than Sam owes.
  await money.getByRole('button', { name: 'Settle up' }).click();
  const record = async (amount) => {
    await h.dlg(p).getByLabel('Amount').fill(amount);
    await h.dlg(p).getByRole('button', { name: 'Record payment' }).click();
  };
  await h.dlg(p).getByTestId('transfer').first().getByRole('button', { name: 'Mark received' }).click();
  await record('2000');
  r.tooMuch = await h.answerSheet(p, 'Cancel');
  await record('20');
  await h.dlg(p).getByText("Everyone's even.").waitFor();
  r.recorded = (await db('GET', `payments?trip_id=eq.${trip}&select=amount_cents`)).map((x) => x.amount_cents);

  // A custom split holds as the next check comes in, and removing a paid one asks.
  const split = await plan('Custom split');
  await db('POST', 'plan_payments', { trip_id: trip, item_id: split, position: 0, amount_cents: 10000, paid: true, paid_by: mike });
  await log(split, 10000, 7500, 2500);
  await openPlan(p, url, 'Custom split');
  await addPaid(p, '12,50');
  r.comma = await bill(split);
  await sched(p).getByRole('button', { name: /Remove payment 2/i }).click();
  r.removeAsks = await h.answerSheet(p, 'Remove payment');
  await sched(p).getByTestId('schedule-summary').filter({ hasText: 'All 1 paid' }).waitFor().catch(() => {});
  await p.waitForTimeout(500);
  r.removed = await bill(split);

  // A cost already logged: part of it, then on top of it.
  const part = await plan('Logged, part');
  const extra = await plan('Logged, on top');
  await log(part, 30000, 20000, 10000);
  await log(extra, 30000, 20000, 10000);
  await openPlan(p, url, 'Logged, part');
  await sched(p).getByRole('button', { name: 'Add a payment' }).click();
  r.asks = await flat(form(p).getByTestId('logged-as'));
  await form(p).scrollIntoViewIfNeeded();
  await h.shot(p, `money-rules-logged-${label}`);
  await form(p).getByRole('button', { name: 'Cancel' }).click();
  await addPaid(p, '50', { payer: 'Sam', as: 'Part of it' });
  r.part = await bill(part);
  await openPlan(p, url, 'Logged, on top');
  await addPaid(p, '50', { as: 'On top of it' });
  r.extra = await bill(extra);
  r.overflow = await h.overflowX(p);

  // The same payment again: asks before it counts twice.
  await p.goto(url);
  await p.getByRole('tab', { name: /Money/ }).click();
  await money.getByRole('button', { name: 'Settle up' }).click();
  await h.dlg(p).getByTestId('transfer').first().getByRole('button', { name: 'Mark received' }).click();
  await record('20');
  r.twice = await h.answerSheet(p, 'Cancel');
  r.still = (await db('GET', `payments?trip_id=eq.${trip}&select=amount_cents`)).length;
  await db('DELETE', `trips?id=eq.${trip}`);

  const fail = [];
  const want = (name, ok) => ok || fail.push(name);
  want('two payers add up', r.night === '160: 80/80');
  want('Mike is owed $20', /owed \$20\b/.test(r.balance));
  want('more than owed asks', /Record \$2,000\.?.*\$20/.test(r.tooMuch) && r.recorded.join() === '2000');
  want('12,50 is $12.50 and the split holds', r.comma === '112.5: 84.38/28.12' || r.comma === '112.5: 84.37/28.13');
  want('removing asks, then the bill drops', /balances change/.test(r.removeAsks) && r.removed === '100: 75/25');
  want('a logged cost asks how it fits', /\$300 is already logged/.test(r.asks));
  want('part of it keeps the total', r.part === '300: 200/100');
  want('on top of it adds', r.extra === '350: 233.33/116.67');
  want('the same payment twice asks', /second payment/.test(r.twice) && r.still === 1);
  want('no sideways scroll', r.overflow <= 0);
  return fail;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  const failures = [];
  for (const [label, opts] of [['desktop', h.DESKTOP], ['phone', h.PHONE]]) {
    if (process.env.ONLY && process.env.ONLY !== label) continue;
    result[label] = {};
    try {
      failures.push(...(await run(browser, label, opts, result[label])).map((f) => `${label}: ${f}`));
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
