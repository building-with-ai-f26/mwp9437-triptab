// Coming back to pay (the 12/22 PostHog review), at 1280 and 390 wide. Vic owes Mike and returns on
// a device that remembers nothing, by a personal invite whose spot is taken:
//  - the invite says the spot is taken and leads with Sign in, with no name box; signing in opens the trip;
//  - Show me around doesn't start again: "seen" is kept with the account;
//  - "You owe Mike" opens Settle up, with Money behind it and what's owed above the pay-you-back question;
//  - someone new can still join from that invite; someone already on the trip goes straight to it;
//    and an account that isn't on the trip is told so, and isn't joined without a tap.
// Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const TRIP = /\/trips\/[0-9a-f-]{36}$/;
const itinerary = (p) => p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();

/** A device that remembers nothing. Only the PostHog test tag is set. */
async function freshPage(browser, opts, who) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    try { localStorage.setItem('triptab.test_run', '1'); } catch {}
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });
  return h.watch(await ctx.newPage(), who);
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});

  // Mike's trip, with Vic on it and $200 on the tab.
  const o = h.watch(await (await h.context(browser, h.DESKTOP)).newPage(), `owner-${label}`);
  await h.startSkiTrip(o, `rtp-owner-${label}`);
  await o.locator('section[aria-labelledby="people-title"]').getByRole('button', { name: 'Add', exact: true }).click();
  await h.dlg(o).getByLabel('Name').fill('Vic');
  await h.dlg(o).getByRole('radio', { name: 'Viewer' }).click();
  await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
  await h.dlg(o).getByText('Added Vic').waitFor();
  await h.dlg(o).getByRole('button', { name: 'Done' }).click();
  const groupUrl = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();
  await o.getByRole('button', { name: 'Expense' }).click();
  await h.dlg(o).getByLabel('What for').fill('Chalet deposit');
  await h.dlg(o).getByLabel('Amount').fill('200');
  await h.dlg(o).getByRole('button', { name: 'Add to the tab' }).click();
  await h.dlg(o).waitFor({ state: 'detached' });

  // Vic joins. Picking the name puts it in the link, which is what a personal invite looks like.
  const v = await freshPage(browser, opts, `vic-${label}`);
  await v.goto(groupUrl);
  await v.getByRole('button', { name: 'Vic' }).click();
  await v.waitForURL(/[?&]as=/);
  const invite = v.url();
  await h.signUp(v, 'Vic', `rtp-vic-${label}`);
  await h.joinTrip(v);
  await itinerary(v);
  await v.waitForTimeout(2500);

  // ---------- Vic's invite on a new device ----------
  const n = await freshPage(browser, opts, `vic-new-${label}`);
  await n.goto(invite);
  await n.getByTestId('taken-invite').waitFor();
  r.says = (await n.getByTestId('taken-invite').innerText()).replace(/\s+/g, ' ').trim();
  r.noNameBox = (await n.getByLabel('Your name').count()) === 0 && (await n.getByText('Who are you?').count()) === 0;
  r.inviteOverflow = await h.overflowX(n);
  await h.shot(n, `return-taken-invite-${label}`);
  await h.signIn(n, `rtp-vic-${label}`);
  await n.waitForURL(TRIP);
  await itinerary(n);
  // The guide checks once a second whether to start; give it time not to.
  await n.waitForTimeout(3500);
  r.tourAgain = await n.getByTestId('tour').count();

  // ---------- "You owe Mike" opens Settle up ----------
  await n.getByTestId('whats-next').getByRole('button', { name: /^You owe Mike \$100/ }).click();
  await h.dlg(n).getByRole('heading', { name: 'Settle up' }).waitFor();
  await h.dlg(n).getByTestId('transfer').first().waitFor();
  r.settleOpens = (await h.dlg(n).getByTestId('transfer').first().innerText()).replace(/\s+/g, ' ').trim();
  // What Vic owes comes before "How should people pay you back?".
  r.owedFirst = (await h.dlg(n).getByTestId('transfer').first().boundingBox()).y < (await h.dlg(n).getByTestId('ask-my-pay').boundingBox()).y;
  r.settleOverflow = await h.overflowX(n);
  await h.shot(n, `return-settle-up-${label}`);
  await h.dlg(n).getByRole('button', { name: 'Done' }).click();
  await h.dlg(n).waitFor({ state: 'detached' });
  r.moneyBehind = /Money/.test(await n.getByRole('tab', { selected: true }).first().innerText());

  // Already signed in: back from Google (go=1), or on the used invite, straight to the trip.
  await n.goto(`${groupUrl}?go=1`);
  await n.waitForURL(TRIP);
  await n.goto(invite);
  await n.waitForURL(TRIP);
  r.straightThrough = true;

  // ---------- Someone new, from the same used invite ----------
  const s = await freshPage(browser, opts, `sam-${label}`);
  await s.goto(invite);
  await s.getByRole('button', { name: 'Join as someone new' }).click();
  await s.getByText('Who are you?').waitFor();
  await s.getByLabel('Your name').fill('Sam');
  await s.getByRole('button', { name: 'Next' }).click();
  await h.signUp(s, 'Sam', `rtp-sam-${label}`);
  await h.joinTrip(s);
  await itinerary(s);
  r.newPersonJoins = true;

  // ---------- Signed in with an account that isn't on the trip ----------
  const x = await freshPage(browser, opts, `other-${label}`);
  await x.goto(`${h.BASE}/sign-in`);
  await h.signUp(x, 'Victor', `rtp-other-${label}`);
  await x.waitForURL(/\/trips/);
  await x.goto(`${invite}&go=1`);
  await x.getByTestId('other-account').waitFor();
  await x.waitForTimeout(1500);
  r.notJoinedUnasked = !TRIP.test(x.url()) && (await x.getByRole('button', { name: 'Join as Victor' }).isVisible());
  r.otherOverflow = await h.overflowX(x);
  await h.shot(x, `return-other-account-${label}`);
  await x.getByRole('button', { name: 'Switch accounts' }).click();
  await x.getByTestId('taken-invite').waitFor();
  await h.signIn(x, `rtp-vic-${label}`);
  await x.waitForURL(TRIP);
  await itinerary(x);
  if (label === 'phone') await h.openPeople(x);
  const names = await x.locator('section[aria-labelledby="people-title"]').innerText();
  r.noDuplicate = !/Victor/.test(names) && /Sam/.test(names);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok = /for Vic, and that spot is taken/.test(r.says) && r.noNameBox && r.inviteOverflow <= 0 && r.tourAgain === 0 &&
        /\$100/.test(r.settleOpens) && r.owedFirst && r.settleOverflow <= 0 && r.moneyBehind && r.straightThrough && r.newPersonJoins &&
        r.notJoinedUnasked && r.otherOverflow <= 0 && r.noDuplicate;
      if (!ok) result.failure = `${label}: a check failed`;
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
