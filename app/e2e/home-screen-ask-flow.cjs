// "Put TripTab on your home screen" in a phone's browser (Mike's ask, 12/23): it comes up on a trip after a
// quiet moment, says how for this browser, and stays away while someone is paying, once it's answered, in
// the home screen app, on the visit where they joined, and on a computer. Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const SAFARI = `${IPHONE} Version/26.1 Mobile/15E148 Safari/604.1`;
const EDGE = `${IPHONE} Version/26.0 EdgiOS/143.0.0.0 Mobile/15E148 Safari/604.1`;
const INSTAGRAM = `${IPHONE} Mobile/22H20 Instagram 400.0.0.0`;
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const QUIET = 14000;
const card = (p) => p.getByTestId('home-screen-prompt');
const steps = (p) => p.getByTestId('home-screen-steps');

(async () => {
  const browser = await chromium.launch();
  const r = {};
  // Mike's trip, and Vic, who owes half of $200.
  const o = h.watch(await (await h.context(browser, h.DESKTOP)).newPage(), 'owner');
  const url = await h.startSkiTrip(o, 'ask');
  await o.locator('section[aria-labelledby="people-title"]').getByRole('button', { name: 'Add', exact: true }).click();
  await h.dlg(o).getByLabel('Name').fill('Vic');
  await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
  await h.dlg(o).getByText('Added Vic').waitFor();
  await h.dlg(o).getByRole('button', { name: 'Done' }).click();
  const group = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();
  await o.getByRole('button', { name: 'Expense' }).click();
  await h.dlg(o).getByLabel('What for').fill('Chalet deposit');
  await h.dlg(o).getByLabel('Amount').fill('200');
  await h.dlg(o).getByRole('button', { name: 'Add to the tab' }).click();
  await h.dlg(o).waitFor({ state: 'detached' });
  const v = h.watch(await (await h.context(browser, h.PHONE)).newPage(), 'vic joining');
  await v.goto(group);
  await v.getByRole('button', { name: 'Vic' }).click();
  await h.signUp(v, 'Vic', 'ask-vic');
  await h.joinTrip(v);
  await v.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  r.joiningIsNoted = await v.evaluate(() => sessionStorage.getItem('triptab.joined_this_visit') === '1');
  const mike = await o.context().storageState();
  const vic = await v.context().storageState();

  /** The same person in another browser that hasn't been asked. */
  const as = async (opts, before, storageState = mike) => {
    const c = await h.context(browser, { ...opts, storageState });
    // helpers.cjs marks it asked for every other flow; here it hasn't been, until the page says so itself.
    await c.addInitScript(() => {
      if (sessionStorage.getItem('fresh')) return;
      sessionStorage.setItem('fresh', '1');
      localStorage.removeItem('triptab.home_screen_ask');
    });
    if (before) await c.addInitScript(before);
    return h.watch(await c.newPage(), opts.userAgent?.slice(-40) ?? 'desktop');
  };
  const quietly = async (q) => {
    await q.waitForTimeout(QUIET);
    return (await card(q).count()) === 0;
  };

  await Promise.all([
    (async () => {
      const q = await as({ ...h.PHONE, userAgent: SAFARI });
      await q.goto(url);
      await card(q).waitFor({ timeout: 25000 }).catch(async (e) => {
        await h.shot(q, 'home-screen-ask-missing');
        console.log(await q.evaluate(() => [document.querySelector('dialog[open]')?.getAttribute('aria-label'), document.activeElement?.tagName, localStorage.getItem('triptab.home_screen_ask'), document.visibilityState, location.href]));
        throw e;
      });
      r.fits = (await h.overflowX(q)) === 0;
      const [a, b] = [await card(q).boundingBox(), await q.getByRole('button', { name: 'Add to the trip' }).boundingBox()];
      r.addStaysInReach = a.y + a.height <= b.y;
      await h.shot(q, 'home-screen-ask-phone');
      await card(q).getByRole('button', { name: 'Show me how' }).click();
      await steps(q).waitFor();
      r.safari = /Share[\s\S]*Add to Home Screen[\s\S]*sign in once more/.test(await steps(q).innerText());
      await q.waitForTimeout(400);
      await h.shot(q, 'home-screen-steps-phone');
      await q.getByRole('button', { name: 'Got it' }).click();
      await q.reload();
      await q.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
      r.askedOnce = await quietly(q);
      // Still a tap away on the Trip page and under Your account.
      await q.locator('[data-testid="bottom-bar"]').getByRole('tab', { name: /Trip/ }).click();
      await q.getByTestId('more-home-screen').click();
      await steps(q).waitFor();
      r.onTripPage = true;
    })(),
    (async () => {
      const q = await as({ ...h.PHONE, userAgent: EDGE });
      await q.goto(`${h.BASE}/trips`);
      await card(q).waitFor({ timeout: 40000 });
      await card(q).getByRole('button', { name: 'Show me how' }).click();
      r.edge = /your browser's menu/.test(await steps(q).innerText()) && (await h.dlg(q).getByText("Can't find Add to Home Screen?").count()) === 1;
      await h.shot(q, 'home-screen-steps-edge-phone');
      await q.getByRole('button', { name: 'Got it' }).click();
      await q.getByTestId('account-card').getByRole('button', { name: 'Add to home screen' }).click();
      await steps(q).waitFor();
      r.onAccount = true;
    })(),
    (async () => {
      const q = await as({ ...h.PHONE, userAgent: INSTAGRAM });
      await q.goto(`${h.BASE}/trips`);
      await card(q).waitFor({ timeout: 40000 });
      await card(q).getByRole('button', { name: 'Show me how' }).click();
      r.insideAnApp = /open inside another app/.test(await steps(q).innerText());
    })(),
    (async () => {
      // Android offers its own dialog.
      const q = await as({ ...h.PHONE, userAgent: ANDROID });
      await q.goto(`${h.BASE}/trips`);
      await q.getByRole('heading', { name: 'My trips' }).waitFor();
      await q.evaluate(() => {
        const e = new Event('beforeinstallprompt', { cancelable: true });
        e.prompt = async () => void (window.asked = true);
        e.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(e);
      });
      await card(q).waitFor({ timeout: 40000 });
      await card(q).getByRole('button', { name: 'Add it' }).click();
      await q.waitForFunction(() => window.asked && JSON.parse(localStorage.getItem('triptab.home_screen_ask')).times === 3);
      r.android = (await steps(q).count()) === 0;
    })(),
    (async () => {
      // Vic owes: nothing on Money, nor with Settle up open. Back on the itinerary it comes up.
      const q = await as({ ...h.PHONE, userAgent: SAFARI }, undefined, vic);
      await q.goto(url);
      const bar = q.locator('[data-testid="bottom-bar"]');
      await bar.getByRole('tab', { name: 'Money' }).click();
      r.notOnMoneyOwing = await quietly(q);
      await q.getByRole('button', { name: /Settle up/ }).first().click();
      await h.dlg(q).getByTestId('transfer').first().waitFor();
      r.notWhilePaying = await quietly(q);
      await q.keyboard.press('Escape');
      await bar.getByRole('tab', { name: 'Itinerary' }).click();
      await card(q).waitFor({ timeout: 40000 });
      await h.shot(q, 'home-screen-ask-friend-phone');
      await card(q).getByRole('button', { name: 'Not now' }).click();
      r.notNow = (await card(q).count()) === 0;
    })(),
    (async () => {
      const q = await as(h.DESKTOP);
      await q.goto(url);
      await q.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
      r.notOnDesktop = await quietly(q);
      r.noButtonOnDesktop = (await q.getByTestId('more-home-screen').count()) === 0;
    })(),
    (async () => {
      const q = await as({ ...h.PHONE, userAgent: SAFARI }, () => sessionStorage.setItem('triptab.joined_this_visit', '1'));
      await q.goto(url);
      await q.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
      r.notOnJoining = await quietly(q);
    })(),
  ]);

  // Opened once as the home screen app, the account remembers, and the browser stops asking.
  const app = await as({ ...h.PHONE, userAgent: SAFARI }, () => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  const told = app.waitForResponse((x) => /auth\/v1\/user/.test(x.url()) && x.request().method() === 'PUT');
  await app.goto(`${h.BASE}/trips`);
  r.appTellsAccount = (await told).ok();
  r.notInApp = await quietly(app);
  const back = await h.context(browser, { ...h.PHONE, userAgent: SAFARI });
  await back.addInitScript(() => localStorage.removeItem('triptab.home_screen_ask'));
  const q = h.watch(await back.newPage(), 'back in Safari');
  await q.goto(`${h.BASE}/sign-in`);
  await h.signIn(q, 'ask');
  await q.waitForURL(/\/trips$/);
  r.notOnceTheyHaveIt = await quietly(q);

  await browser.close();
  const failed = Object.entries(r).filter(([, v]) => v !== true).map(([k, v]) => `${k}: ${v}`);
  console.log(JSON.stringify({ ...r, failed, errors: h.errors }, null, 2));
  process.exit(failed.length || h.errors.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
