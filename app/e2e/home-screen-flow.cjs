// The home screen app (12/22), at 390 and 1280 wide: installs, opens with no connection on the last
// trip (read only), never outlives a deploy or a rollback, and leaves nothing behind after sign-out.
// It needs a real build, since the dev server has no service worker: it makes two (as two deploys),
// serves them itself on port 5180, and signs up on TripTab dev. No dev server needed.
// Run: node e2e/home-screen-flow.cjs [phone|desktop]
const { execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const PORT = Number(process.env.E2E_PORT || 5180);
process.env.E2E_BASE = `http://localhost:${PORT}`;
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const APP = path.join(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'triptab-builds-'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const build = (name) =>
  new Promise((ok, no) => execFile('npx', ['vite', 'build', '--outDir', path.join(TMP, name), '--emptyOutDir'], { cwd: APP }, (e, _o, err) => (e ? no(new Error(err)) : ok())));

// What triptab.org serves: a build's folder, or its page for any other address (wrangler.jsonc).
const site = { build: 'one', missing: null, hangPages: false };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  const file = path.join(TMP, site.build, url);
  const found = url !== '/' && !(site.missing && site.missing.test(url)) && fs.existsSync(file) && fs.statSync(file).isFile();
  const send = found ? file : path.join(TMP, site.build, 'index.html');
  if (!found && site.hangPages) return; // A connection that never answers.
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(send)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(send).pipe(res);
});
const entryOf = (name) => /assets\/index-[^"]+\.js/.exec(fs.readFileSync(path.join(TMP, name, 'index.html'), 'utf8'))[0];

const running = (p) => p.evaluate(() => new URL(document.querySelector('script[type=module]').src).pathname.slice(1));
/** True once `want` is the one build kept on the device. (Asked again and again from here: waitForFunction doesn't wait for an async answer.) */
async function keptBuild(p, want) {
  for (let i = 0; i < 60; i++) {
    const kept = await p.evaluate(async () => {
      const names = (await caches.keys()).filter((k) => k.startsWith('triptab-app-'));
      const page = names.length === 1 && (await caches.match('/', { cacheName: names[0] }));
      return page ? page.text() : '';
    });
    if (kept.includes(want)) return true;
    await p.waitForTimeout(250);
  }
  return false;
}
const savedKeys = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('triptab.saved')));
const expireSession = (p) =>
  p.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
    const s = JSON.parse(localStorage.getItem(k));
    s.expires_at = Math.floor(Date.now() / 1000) - 7200;
    localStorage.setItem(k, JSON.stringify(s));
  });

async function run(browser, label, opts, r) {
  const phone = label === 'phone';
  const ctx = await h.context(browser, { ...opts, serviceWorkers: 'allow' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => h.errors.push(`${label}: ${e}`));
  const itinerary = p.getByRole('heading', { name: 'Your Itinerary' });
  const banner = p.getByTestId('saved-copy');
  const nav = p.locator('[data-testid="bottom-bar"]:visible, [data-testid="top-tabs"]:visible');

  site.build = 'one';
  await p.goto(`${h.BASE}/`);
  await p.waitForTimeout(1000);
  r.visitorKeepsNothing = (await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0;

  // Two trips: the second is the last one opened.
  const first = await h.startSkiTrip(p, `home-${label}`);
  await p.goto(`${h.BASE}/trips/new`);
  await p.getByRole('button', { name: 'Fill in the ski trip example' }).click();
  await p.getByRole('button', { name: 'Start the trip' }).click();
  await itinerary.waitFor();
  const url = p.url();
  const day = await p.locator('[id^="day-2"]').first().getAttribute('id');
  await h.addPlan(p, day.slice(4), /Add/, { title: 'Fondue at the hut' }).catch(async () => {
    await h.addByHand(p);
    await h.dlg(p).getByLabel('What').fill('Fondue at the hut');
    await h.dlg(p).getByRole('button', { name: 'Add to trip' }).click();
  });
  await p.getByText('Fondue at the hut').first().waitFor();
  r.keptAfterSignIn = await keptBuild(p, entryOf('one'));
  await p.waitForFunction(() => (localStorage.getItem('triptab.saved.trip') || '').includes('Fondue at the hut'));
  // The list too, and the typeface now that the worker answers.
  await p.goto(`${h.BASE}/trips`);
  await p.getByTestId('trips-upcoming').or(p.getByTestId('trips-now')).or(p.getByTestId('trips-past')).first().waitFor();
  r.hint = await p.getByTestId('home-screen-hint').count();
  if (phone) {
    r.hintText = (await p.getByTestId('home-screen-hint').innerText()).replace(/\s+/g, ' ');
    await p.getByTestId('home-screen-hint').scrollIntoViewIfNeeded();
    await h.shot(p, `home-screen-hint-${label}`);
    await p.getByRole('button', { name: 'Got it' }).click();
    await p.reload();
    await p.getByRole('heading', { name: 'My trips' }).waitFor();
    await p.waitForTimeout(1500);
    r.hintOnce = (await p.getByTestId('home-screen-hint').count()) === 0;
  } else r.hintOnce = true;
  await p.goto(url);
  await itinerary.waitFor();
  await p.waitForTimeout(500);

  // No connection: the same address opens on the saved copy, at once and read only.
  await ctx.setOffline(true);
  let t = Date.now();
  await p.reload();
  await banner.waitFor();
  await itinerary.waitFor();
  r.offlineMs = Date.now() - t;
  r.offlinePlan = (await p.getByText('Fondue at the hut').count()) > 0;
  r.bannerText = (await banner.innerText()).replace(/\s+/g, ' ');
  r.noEditing = (await p.getByRole('button', { name: /^(Add|Add to the trip|Import|Ask AI|Trip settings|Invite the group)$/, disabled: false }).count()) === 0;
  r.noExploreOrMap = (await nav.getByRole('tab', { name: 'Explore' }).count()) === 0 && (await p.getByRole('radio', { name: 'Map' }).count()) === 0;
  r.overflow = await h.overflowX(p);
  await h.shot(p, `home-screen-offline-${label}`);
  await p.getByText('Fondue at the hut').first().click();
  await h.dlg(p).waitFor();
  r.planReadOnly = (await h.dlg(p).locator('input:enabled, textarea:enabled, select:enabled').count()) === 0;
  await p.keyboard.press('Escape');
  for (const tab of ['Logistics', 'Money', phone ? /Trip/ : 'People']) await nav.getByRole('tab', { name: tab }).click();
  await nav.getByRole('tab', { name: 'Money' }).click();
  await p.getByRole('heading', { name: 'Money', exact: true }).first().waitFor();
  r.tabsWork = (await p.getByText('Something went wrong').count()) === 0;

  // Hours later, still no connection: the session can't be renewed, and the trip opens all the same.
  await expireSession(p);
  await p.goto(`${h.BASE}/`);
  await banner.waitFor();
  r.listOffline = (await p.locator('a[href^="/trips/"]').count()) >= 2;
  await h.shot(p, `home-screen-offline-list-${label}`);
  await p.goto(url);
  await banner.waitFor();
  r.expiredOpens = (await p.getByText('Fondue at the hut').count()) > 0;
  await p.goto(first);
  await p.getByRole('heading', { name: 'No connection' }).waitFor();
  r.otherTripSaysSo = true;
  await p.goto(url);
  await banner.waitFor();

  // Back online: the live trip takes over by itself.
  await ctx.setOffline(false);
  await banner.waitFor({ state: 'detached', timeout: 25000 });
  await p.getByRole('button', { name: phone ? 'Add to the trip' : 'Trip settings' }).first().waitFor();
  r.liveAgain = true;

  // A deploy: the next load is the new build, and it's the one kept for offline.
  site.build = 'two';
  await p.reload();
  await itinerary.waitFor();
  r.deployShows = (await running(p)) === entryOf('two');
  r.deployKept = await keptBuild(p, entryOf('two'));
  await ctx.setOffline(true);
  await p.reload();
  await banner.waitFor();
  r.offlineIsNewBuild = (await running(p)) === entryOf('two');
  await ctx.setOffline(false);

  // Rolled back to a site from before the home screen app (no sw.js): online is what's live.
  site.build = 'one';
  site.missing = /sw\.js|manifest/;
  await p.reload();
  await itinerary.waitFor();
  r.rollbackShows = (await running(p)) === entryOf('one');
  site.missing = null;
  await p.reload();
  await itinerary.waitFor();
  r.rollbackKept = await keptBuild(p, entryOf('one'));

  // A deploy caught halfway, one file not there yet: the last whole set stays.
  site.build = 'two';
  site.missing = /assets\/You-/;
  await p.reload();
  await itinerary.waitFor();
  await p.waitForTimeout(2500);
  r.halfDeployKeepsWhole = await keptBuild(p, entryOf('one'));
  site.missing = null;
  await p.reload();
  await itinerary.waitFor();
  r.thenCatchesUp = await keptBuild(p, entryOf('two'));

  // A connection that never answers: the kept page after about four seconds.
  site.hangPages = true;
  t = Date.now();
  await p.reload({ waitUntil: 'commit' });
  await itinerary.waitFor();
  r.slowMs = Date.now() - t;
  site.hangPages = false;
  server.closeAllConnections();

  // Signing out with no connection still signs this phone out and takes the copies with it.
  r.savedBefore = (await savedKeys(p)).length;
  await ctx.setOffline(true);
  await p.goto(`${h.BASE}/trips`);
  await banner.waitFor();
  await p.getByTestId('account-card').getByRole('button', { name: 'Sign out' }).click();
  await p.waitForURL(/sign-in/);
  r.signOutClears = (await savedKeys(p)).length === 0;
  await p.goto(url);
  await p.waitForURL(/sign-in/);
  await p.waitForTimeout(500);
  r.nothingAfter = (await savedKeys(p)).length === 0 && (await p.getByText('Fondue at the hut').count()) === 0;
  // No kept file or reply on the device names the trip either.
  r.nothingInCaches = await p.evaluate(async () => {
    for (const k of await caches.keys()) for (const q of await (await caches.open(k)).keys()) if (/supabase|\/trips\//.test(q.url)) return false;
    return true;
  });
  await ctx.setOffline(false);

  // And signing out online, in one of two tabs, with the trip open in the other.
  await p.goto(`${h.BASE}/sign-in`);
  await h.signIn(p, `home-${label}`);
  await p.waitForURL((u) => !/sign-in/.test(u.pathname));
  await p.goto(url);
  await itinerary.waitFor();
  await p.waitForFunction(() => localStorage.getItem('triptab.saved.trip'));
  const p2 = await ctx.newPage();
  await p2.goto(`${h.BASE}/trips`);
  await p2.getByTestId('account-card').getByRole('button', { name: 'Sign out' }).click();
  await p2.waitForURL(/sign-in/);
  await p.waitForURL(/sign-in/);
  await p.waitForTimeout(1500);
  r.onlineSignOutClears = (await savedKeys(p2)).length === 0;

  // Opened from the home screen, signed out (its sign-in is its own): straight to Sign in, not the
  // pitch or "Create your account"; signing in lands on the trips, and it opens there from then on.
  const app = await h.context(browser, { ...opts, serviceWorkers: 'allow' });
  await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  const a = await app.newPage();
  a.on('pageerror', (e) => h.errors.push(`${label} app: ${e}`));
  await a.goto(`${h.BASE}/`);
  await a.waitForURL(/sign-in/);
  await a.getByRole('heading', { name: 'Welcome back' }).waitFor();
  await h.shot(a, `home-screen-sign-in-${label}`);
  // Google leaves this window and is told to come back to it, with the code challenge kept here.
  const leaving = new Promise((ok) => a.route('**/auth/v1/authorize**', (route) => (ok(new URL(route.request().url())), route.abort())));
  await a.getByRole('button', { name: 'Continue with Google' }).click();
  const google = await leaving;
  r.googleComesBack = google.searchParams.get('redirect_to') === `${h.BASE}/sign-in?next=%2Ftrips` && Boolean(google.searchParams.get('code_challenge')) &&
    google.searchParams.get('prompt') === 'select_account' &&
    (await app.storageState()).origins.some((o) => o.localStorage.some((i) => i.name.endsWith('code-verifier')));
  await a.goto(`${h.BASE}/`);
  await h.signIn(a, `home-${label}`);
  await a.waitForURL(/\/trips$/);
  await a.getByRole('heading', { name: 'My trips' }).waitFor();
  // Wrong account? It says which one this is, on My trips and on You, with the way out (Mike, 12/23).
  const account = a.getByTestId('account-card');
  await a.getByTestId('trips-upcoming').or(a.getByTestId('trips-now')).or(a.getByTestId('trips-past')).first().waitFor();
  await account.scrollIntoViewIfNeeded();
  r.saysWhichAccount = /Signed in as \S+@example\.com/.test(await account.innerText());
  r.accountFits = (await h.overflowX(a)) === 0;
  await h.shot(a, `home-screen-account-${label}`);
  await a.goto(`${h.BASE}/you`);
  await account.getByRole('button', { name: 'Sign out' }).waitFor();
  await a.getByRole('button', { name: 'Save' }).waitFor();
  await h.shot(a, `home-screen-you-${label}`);
  await a.goto(`${h.BASE}/trips`);
  // A Google account goes straight to Google's list of accounts, signed out here first. (The flow can't
  // sign in with Google, so the account's own record says it did.)
  await a.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
    const s = JSON.parse(localStorage.getItem(k));
    s.user.identities = [{ provider: 'google' }];
    localStorage.setItem(k, JSON.stringify(s));
  });
  await a.reload();
  await account.getByRole('button', { name: 'Use another Google account' }).waitFor();
  await a.getByTestId('trips-upcoming').or(a.getByTestId('trips-now')).or(a.getByTestId('trips-past')).first().waitFor();
  await account.scrollIntoViewIfNeeded();
  await a.waitForTimeout(600);
  await h.shot(a, `home-screen-account-google-${label}`);
  await app.setOffline(true);
  await account.getByRole('button', { name: 'Use another Google account' }).click();
  await account.getByRole('alert').waitFor();
  r.switchOfflineStaysIn = (await account.count()) === 1;
  await app.setOffline(false);
  const switching = new Promise((ok) => a.route('**/auth/v1/authorize**', (route) => (ok(new URL(route.request().url())), route.abort())));
  await account.getByRole('button', { name: 'Use another Google account' }).click();
  const other = await switching;
  r.switchAsksWhich = other.searchParams.get('prompt') === 'select_account' && other.searchParams.get('redirect_to') === `${h.BASE}/sign-in?next=%2Ftrips`;
  await a.waitForTimeout(1500); // Google was cut off above; let that settle.
  await a.goto(`${h.BASE}/trips`);
  await a.waitForURL(/sign-in/);
  r.switchSignedOut = true;
  await h.signIn(a, `home-${label}`);
  await a.waitForURL(/\/trips$/);
  await a.getByRole('heading', { name: 'My trips' }).waitFor();
  r.noHintInApp = (await a.getByTestId('home-screen-hint').count()) === 0;
  await a.goto(`${h.BASE}/`);
  await a.getByRole('heading', { name: 'My trips' }).waitFor();
  r.opensSignedIn = true;
  await app.close();
  await ctx.close();

  const quick = ['saysWhichAccount', 'accountFits', 'switchOfflineStaysIn', 'switchAsksWhich', 'switchSignedOut', 'visitorKeepsNothing', 'keptAfterSignIn', 'hintOnce', 'offlinePlan', 'noEditing', 'noExploreOrMap', 'planReadOnly', 'tabsWork', 'listOffline', 'expiredOpens', 'otherTripSaysSo', 'liveAgain',
    'deployShows', 'deployKept', 'offlineIsNewBuild', 'rollbackShows', 'rollbackKept', 'halfDeployKeepsWhole', 'thenCatchesUp', 'signOutClears', 'nothingAfter', 'nothingInCaches', 'onlineSignOutClears', 'googleComesBack', 'noHintInApp', 'opensSignedIn'];
  r.failed = quick.filter((k) => r[k] !== true);
  if (r.overflow > 0) r.failed.push('overflow');
  if (r.hint !== (phone ? 1 : 0)) r.failed.push('hint');
  if (r.savedBefore !== 2) r.failed.push('savedBefore');
  if (r.slowMs > 12000) r.failed.push('slowMs');
}

(async () => {
  const only = process.argv[2];
  await Promise.all([build('one'), build('two')]);
  await new Promise((ok) => server.listen(PORT, ok));
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  for (const [label, opts] of [['phone', h.PHONE], ['desktop', h.DESKTOP]]) {
    if (only && only !== label) continue;
    try {
      await run(browser, label, opts, (result[label] = {}));
    } catch (e) {
      result[label].failed = [String(e).slice(0, 600)];
      for (const c of browser.contexts()) for (const q of c.pages()) result[label].at = [q.url(), (await q.locator('body').innerText().catch(() => '')).slice(0, 400)];
    }
  }
  await browser.close();
  server.closeAllConnections();
  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  result.errors = h.errors;
  console.log(JSON.stringify(result, null, 2));
  if (h.errors.length || Object.values(result).some((r) => r.failed && r.failed.length)) process.exit(1);
})();
