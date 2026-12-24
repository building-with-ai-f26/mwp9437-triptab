// Easy to read and to speak to (12/22), at 390 and 1280 wide, on the sample trip and on an owner's:
// no text under 12 px (11 for initials and counts), every field 16 px on a phone (iPhone Safari zooms
// the page on anything smaller), sticky bars solid or blurred glass, and every control's spoken name holding the words
// on it, so "Tap Fri" works in Voice Control. Run with `npm run dev` going. Exits 1 on any miss.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const scan = (page, phone) => page.evaluate((phone) => {
  const out = new Set();
  const root = document.querySelector('dialog[open]') ?? document.body;
  const shown = (el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
  const px = (el) => parseFloat(getComputedStyle(el).fontSize);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    const text = n.textContent.trim();
    // Map pins and the key's miniature pins are drawings.
    if (!text || el.tagName === 'OPTION' || el.closest('[data-testid="map-pin"], [data-testid="map-legend"]') || !shown(el)) continue;
    const floor = text.length <= 3 ? 11 : 12;
    if (px(el) < floor) out.add(`${px(el)}px text: ${text.slice(0, 30)}`);
  }
  if (phone)
    for (const el of root.querySelectorAll('select, textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])'))
      if (shown(el) && px(el) < 16) out.add(`${px(el)}px field: ${el.getAttribute('aria-label') ?? el.placeholder ?? el.tagName}`);
  // A bar is solid, or it's glass: a blurred, mostly opaque layer (12/24). See-through with no blur is
  // the 12/22 bug, where a plan's title showed through as words.
  for (const el of document.querySelectorAll('header.sticky, nav.sticky, [data-testid="bottom-bar"]')) {
    const alpha = Number(getComputedStyle(el).backgroundColor.match(/^(?:rgba\(.*,|.*\/)\s*([\d.]+)\)$/)?.[1] ?? 1);
    const blur = Number(getComputedStyle(el, '::before').backdropFilter.match(/blur\(([\d.]+)px\)/)?.[1] ?? 0);
    if (shown(el) && alpha < 1 && blur < 8) out.add(`see-through bar with no blur: ${el.getAttribute('aria-label') ?? 'header'}`);
  }
  const words = (s) => s.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}$'/.]+/u).filter(Boolean);
  for (const el of root.querySelectorAll('button[aria-label], a[aria-label], [role="tab"][aria-label], [role="radio"][aria-label]')) {
    if (!shown(el)) continue;
    const copy = el.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"]').forEach((x) => x.remove());
    // Every element's text apart, as a screen reader hears it.
    copy.querySelectorAll('*').forEach((x) => x.append(' '));
    const name = new Set(words(el.getAttribute('aria-label')));
    const missing = words(copy.textContent).filter((w) => !name.has(w));
    if (missing.length) out.add(`spoken name "${el.getAttribute('aria-label')}" lacks: ${missing.join(' ')}`);
  }
  for (const el of root.querySelectorAll('dl > div > *')) if (!['DT', 'DD'].includes(el.tagName)) out.add(`<${el.tagName.toLowerCase()}> in a dl row`);
  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide > 0) out.add(`page ${wide}px too wide`);
  return [...out];
}, phone);

async function run(browser, label, opts, misses) {
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  const check = async (where) => {
    await p.waitForTimeout(250);
    for (const m of await scan(p, phone)) misses.push(`${label}, ${where}: ${m}`);
  };
  const bar = p.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible');
  const sections = async (whose) => {
    await p.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
    for (const name of ['Itinerary', 'Money', phone ? 'Trip' : 'People']) {
      await bar.getByRole('tab', { name }).click();
      await check(`${whose} ${name}`);
      if (name !== 'Itinerary') continue;
      await p.getByRole('button', { name: 'Week', exact: true }).or(p.getByRole('radio', { name: 'Week', exact: true })).or(p.getByRole('tab', { name: 'Week', exact: true })).first().click();
      await check(`${whose} week`);
      await p.getByRole('button', { name: /^Day/ }).or(p.getByRole('radio', { name: /^Day/ })).or(p.getByRole('tab', { name: /^Day/ })).first().click();
    }
    await h.openActions(p);
    await check(`${whose} Actions`);
    await p.getByTestId('logistics-back').click();
    for (const row of ['dates', 'transit', 'lodging']) {
      await p.getByTestId(`logistics-row-${row}`).click();
      await check(`${whose} ${row}`);
      await p.getByTestId('logistics-back').click();
    }
  };

  await p.goto(`${h.BASE}/`);
  await check('landing');
  await p.goto(`${h.BASE}/sample`);
  await sections('sample');

  await h.startSkiTrip(p, `read-${label}`);
  await h.addPlan(p, '2027-02-05', 'Add to evening', { title: 'Dinner at Le Cap', kind: 'Meal', status: 'Planned', est: '380' });
  await sections('owner');
  await bar.getByRole('tab', { name: 'Itinerary' }).click();
  await p.locator('#day-2027-02-05').getByRole('button', { name: 'Add to morning' }).click();
  await h.openTimes(h.dlg(p));
  await h.openCost(h.dlg(p));
  await check('owner add a plan');
  await h.dlg(p).getByRole('button', { name: 'Close' }).click();
  // The card is read whole: the words on it are its name.
  if (!(await p.getByRole('button', { name: /Dinner at Le Cap.*\$380.*Planned/ }).count())) misses.push(`${label}: the plan card's name leaves out its price or status`);
  await p.goto(`${h.BASE}/`);
  await p.getByText('Coming up').first().waitFor();
  await check('my trips');
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const misses = [];
  try {
    await Promise.all([run(browser, 'phone', h.PHONE, misses), run(browser, 'desktop', h.DESKTOP, misses)]);
  } catch (e) {
    misses.push(String(e));
  } finally {
    await browser.close();
  }
  const errors = h.errors.filter((e) => !/photon|ERR_|Failed to load resource/i.test(e));
  console.log(JSON.stringify({ misses, errors }, null, 1));
  if (misses.length || errors.length) process.exit(1);
  console.log('PASS');
})();
