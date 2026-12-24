// Mike's 12/6 ask: Everyone's travel and lodging has a By person / By plan toggle. By plan lists
// each drive, flight and stay with initials for who's on it, and who has nothing yet. On the
// made-up sample trip (no sign-in), at 1280 and 390 wide. The choice is remembered on the device,
// and tapping a plan opens it. Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  await p.goto(`${h.BASE}/sample`);
  await p.getByTestId('sample-banner').waitFor();
  // A laptop's Overview has flights and stays together behind See everyone's; Logistics' Transit page
  // (12/12), the way there on a phone, lists flights and transfers on the page itself.
  const phone = label === 'phone';
  const open = async () => {
    if (phone) return h.openLogistics(p, 'transit');
    await p.locator('aside section[aria-labelledby="travel-title"]').getByRole('button', { name: "See everyone's" }).click();
  };
  await open();
  const d = phone ? p.getByTestId('everyone-travel') : h.dlg(p);
  r.defaultView = await d.getByRole('radio', { name: 'By person' }).getAttribute('aria-checked');
  r.byPersonRows = await d.getByTestId('everyone-by-person').locator('> li').count();
  await d.getByRole('radio', { name: 'By plan' }).click();
  const plans = d.getByTestId('everyone-by-plan').locator('> li');
  r.planTitles = await plans.getByTestId('plan-title').allInnerTexts();
  r.bubbles = await plans.first().getByTestId('plan-people').locator('span.rounded-full').allInnerTexts();
  r.firstLabel = await plans.first().getByTestId('plan-people').getAttribute('aria-label');
  r.firstCount = (await plans.first().getByTestId('plan-people').innerText()).replace(/\s+/g, ' ').trim();
  await p.waitForTimeout(300);
  await h.shot(p, `everyone-by-plan-${label}`);
  r.overflow = await h.overflowX(p);
  // Tapping a plan opens it.
  await plans.first().getByRole('button').click();
  await h.dlg(p).getByText('Drive up from Boston').first().waitFor();
  r.opened = true;
  await p.keyboard.press('Escape');
  await p.locator('dialog[open]').waitFor({ state: 'detached' });
  // Remembered on this device.
  if (phone) {
    await p.reload();
    await p.getByTestId('sample-banner').waitFor();
  }
  await open();
  r.remembered = await d.getByRole('radio', { name: 'By plan' }).getAttribute('aria-checked');
  if (!phone) await p.keyboard.press('Escape');
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const fail = [];
      if (r.defaultView !== 'true' || r.byPersonRows !== 4) fail.push(`by person: ${r.defaultView}, ${r.byPersonRows}`);
      if (!same(r.planTitles, label === 'phone' ? ['Drive up from Boston', 'Drive home'] : ['Drive up from Boston', 'Slopeside condo', 'Drive home'])) fail.push(`plans: ${r.planTitles}`);
      if (!same(r.bubbles, ['A', 'S', 'J', 'R'])) fail.push(`bubbles: ${r.bubbles}`);
      if (r.firstLabel !== 'On it: Alex, Sam, Jordan, Riley' || !/Everyone$/.test(r.firstCount)) fail.push(`label: ${r.firstLabel} / ${r.firstCount}`);
      if (!r.opened || r.remembered !== 'true') fail.push(`opened ${r.opened}, remembered ${r.remembered}`);
      if (r.overflow > 0) fail.push(`overflow ${r.overflow}`);
      if (fail.length) result.failure = `${label}: ${fail.join('; ')}`;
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
