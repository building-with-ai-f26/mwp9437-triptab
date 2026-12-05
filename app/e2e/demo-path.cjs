// The Build 5 video's path (C72, 12/5), at 1280 and 390 wide, against a local run or a Preview on
// TripTab dev, with the real AI: the landing page, the sample trip, starting a trip by describing it,
// the group link a friend opens, a pasted booking in euros, confirming a plan with who paid, and
// Money. Made-up people and bookings. Each step is shot to E2E_SHOTS (default /tmp/demo-path) and a
// step that fails is reported, then the run goes on, so one run shows every rough spot.
//   node e2e/demo-path.cjs
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const OUT = process.env.E2E_SHOTS || '/tmp/demo-path';
const DESCRIBE =
  'Four of us skiing in Stowe, Vermont from Friday January 15 to Sunday January 17, 2027. We drive up from Boston Friday morning, a condo is booked for two nights, and we want lift tickets Saturday.';
const BOOKING = `Booking confirmed: Stowe ski rentals
Reservation for 4 people, skis, boots and poles
Pick up: Saturday 16 January 2027, 8:00 AM
Location: Mountain Road, Stowe, VT
Total paid: EUR 312.00`;

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const report = {};
  for (const [label, opts] of [['desktop', h.DESKTOP], ['phone', h.PHONE]]) {
    const r = (report[label] = { steps: [], failed: [] });
    const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
    const shot = (name) => p.screenshot({ path: `${OUT}/${name}-${label}.jpg`, type: 'jpeg', quality: 75 });
    const step = async (name, fn) => {
      try {
        await fn();
        r.steps.push(name);
        r[`${name}.overflowX`] = await h.overflowX(p);
      } catch (e) {
        r.failed.push(`${name}: ${String(e.message).split('\n')[0]}`);
        await shot(`FAILED-${name}`).catch(() => {});
        await p.keyboard.press('Escape').catch(() => {});
      }
    };

    await step('landing', async () => {
      await p.goto(`${h.BASE}/`);
      await p.getByRole('button', { name: 'See a sample trip' }).waitFor();
      await shot('01-landing');
    });
    await step('sample', async () => {
      await p.getByRole('button', { name: 'See a sample trip' }).click();
      await p.getByTestId('sample-banner').waitFor();
      await p.waitForTimeout(800);
      await shot('02-sample');
    });
    await step('describe', async () => {
      await p.goto(`${h.BASE}/sign-in?next=/trips/new`);
      await h.signUp(p, 'Mike', `path-${label}`);
      await p.waitForURL(/\/trips\/new/);
      await p.getByRole('radio', { name: 'Describe it' }).click();
      await p.getByLabel("What's planned so far?").fill(DESCRIBE);
      await shot('03-describe-text');
      await p.getByRole('button', { name: 'Set it up' }).click();
      await p.getByTestId('described-note').waitFor({ timeout: 70000 });
      await shot('04-describe-filled');
      r.tripName = await p.getByLabel('Trip name').inputValue();
      await p.getByRole('button', { name: 'Start the trip' }).click();
      await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
      const review = h.dlg(p).getByRole('heading', { name: 'Plans from your description' });
      await review.waitFor({ timeout: 15000 });
      await shot('05-describe-review');
      await h.dlg(p).getByRole('button', { name: /^Add \d+ to the trip/ }).click();
      await p.locator('dialog[open]').waitFor({ state: 'detached', timeout: 30000 });
      await p.waitForTimeout(800);
      await shot('06-itinerary');
    });
    let link = null;
    await step('invite', async () => {
      if (label === 'phone') await p.getByRole('tab', { name: /People/ }).click();
      link = (await p.locator('section[aria-labelledby="link-title"] code').first().textContent()).trim();
      await shot('07-people');
      const friend = h.watch(await (await h.context(browser, opts)).newPage(), `${label}-friend`);
      await friend.goto(link.startsWith('http') ? link.replace(/^https?:\/\/[^/]+/, h.BASE) : `${h.BASE}${link}`);
      await friend.getByText(/TripTab/).first().waitFor();
      await friend.waitForTimeout(1500);
      await friend.screenshot({ path: `${OUT}/08-invite-${label}.jpg`, type: 'jpeg', quality: 75 });
      r.inviteOverflowX = await h.overflowX(friend);
      await friend.context().close();
    });
    await step('import', async () => {
      if (label === 'phone') await p.getByRole('tab', { name: /Itinerary/ }).click();
      await h.pickAdd(p, 'Import');
      await h.dlg(p).getByLabel('Paste it here').fill(BOOKING);
      await h.dlg(p).getByRole('button', { name: 'Find the plans' }).click();
      await h.dlg(p).getByTestId('import-summary').waitFor({ timeout: 70000 });
      await shot('09-import-review');
      r.importCard = (await h.dlg(p).getByTestId('proposal').first().innerText()).replace(/\s+/g, ' ').slice(0, 300);
      await h.dlg(p).getByRole('button', { name: /^Add \d+ to the trip/ }).click();
      await p.locator('dialog[open]').waitFor({ state: 'detached', timeout: 30000 });
      await p.waitForTimeout(800);
      await shot('10-after-import');
    });
    await step('confirm', async () => {
      const card = p.locator('.item-card').filter({ hasText: /condo/i }).first();
      await card.scrollIntoViewIfNeeded();
      await card.click();
      const top = h.dlg(p).getByTestId('confirm-first');
      const button = top.getByRole('button', { name: 'Confirm and log the cost' });
      if (!(await button.count())) {
        // Not Planned yet: plan it first, from the plan's own status.
        await h.dlg(p).getByRole('radio', { name: 'Planned' }).click();
        await p.waitForTimeout(800);
      }
      await button.waitFor();
      await shot('11-plan-open');
      await button.click();
      const c = h.dlg(p);
      await c.getByLabel('What it cost').fill('720');
      await shot('12-confirm');
      await c.getByRole('button', { name: 'Confirm and log' }).click();
      await p.locator('.item-card[data-status="confirmed"]').filter({ hasText: /condo/i }).first().waitFor();
      await p.keyboard.press('Escape').catch(() => {});
      await p.waitForTimeout(800);
      await shot('13-confirmed');
    });
    await step('money', async () => {
      if (label === 'phone') await p.getByRole('tab', { name: /Money/ }).click();
      const money = p.locator('section[aria-labelledby="money-title"]').first();
      await money.scrollIntoViewIfNeeded();
      await shot('14-money');
    });
  }
  console.log(JSON.stringify(report, null, 2));
  console.log('errors:', h.errors);
  await browser.close();
})();
