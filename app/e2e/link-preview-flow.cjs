// What a group link shows when it's pasted into a group chat (12/23). Chat apps read the page's tags
// and never run the app, so this fetches the page the way they do. It needs the real Worker: it
// builds the app and runs `wrangler dev` itself on port 8799, against TripTab dev. No dev server needed.
// Run: node e2e/link-preview-flow.cjs
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.E2E_PORT || 8799);
process.env.E2E_BASE = `http://localhost:${PORT}`;
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const APP = path.join(__dirname, '..');
const envFile = fs.readFileSync(path.join(APP, '.env.local'), 'utf8');
const env = (k) => new RegExp(`^${k}=(.+)$`, 'm').exec(envFile)[1].trim();

/** The page as a chat app gets it: its headers, whole text and og: tags. */
async function paste(link) {
  const res = await fetch(link, { headers: { 'User-Agent': 'facebookexternalhit/1.1 Facebot Twitterbot/1.0', 'If-None-Match': '"old"' } });
  const html = await res.text();
  const tags = Object.fromEntries([...html.matchAll(/<meta property="(og:[^"]+)" content="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  return { status: res.status, headers: res.headers, html, tags };
}

(async () => {
  execFileSync('npx', ['vite', 'build', '--mode', 'preview'], { cwd: APP, stdio: 'ignore' });
  const worker = spawn('node_modules/.bin/wrangler', ['dev', '--port', String(PORT), '--var', `SUPABASE_URL:${env('VITE_SUPABASE_URL')}`, '--var', `SUPABASE_KEY:${env('VITE_SUPABASE_PUBLISHABLE_KEY')}`], { cwd: APP, detached: true, stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const checks = {};
  const out = { checks };
  try {
    for (let i = 0; ; i++) {
      if (await fetch(process.env.E2E_BASE).then((r) => r.ok, () => false)) break;
      if (i > 60) throw new Error('wrangler dev never answered');
      await new Promise((ok) => setTimeout(ok, 500));
    }
    const own = (await paste(`${process.env.E2E_BASE}/`)).tags;

    const o = h.watch(await (await h.context(browser, h.DESKTOP)).newPage(), 'owner');
    await h.startSkiTrip(o, 'linkpreview');
    await h.addPlan(o, '2027-02-05', 'Add to evening', { title: 'Fondue at La Caleche', kind: 'Meal', status: 'Planned', est: '47', perPerson: true });
    await o.getByRole('tab', { name: /People/ }).click();
    const people = o.locator('section[aria-labelledby="people-title"]');
    await people.getByRole('button', { name: 'Add', exact: true }).click();
    await h.dlg(o).getByLabel('Name').fill('Julia');
    await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
    await h.dlg(o).getByText('Added Julia').waitFor();
    await h.dlg(o).getByRole('button', { name: 'Done' }).click();
    const box = o.locator('section[aria-labelledby="link-title"]');
    const link = (await box.locator('code').textContent()).trim();

    const p = await paste(link);
    out.tags = p.tags;
    checks.title = /^.+ · Feb \d+ to (Feb )?\d+, 2027 · Mike is in$/.test(p.tags['og:title']);
    checks.stops = /Chamonix/.test(p.tags['og:description']);
    const photo = await fetch(p.tags['og:image'].replace(/&amp;/g, '&'));
    const bytes = (await photo.arrayBuffer()).byteLength;
    checks.photo = photo.headers.get('content-type') === 'image/jpeg' && bytes < 600_000; // WhatsApp's limit
    // Nothing past the short list, anywhere in the page.
    checks.nothingElse = !/Julia|Fondue|47|@example|demo-/.test(p.tags['og:title'] + p.tags['og:description'] + p.tags['og:image:alt']) && !/Julia|Fondue|@example/.test(p.html);
    checks.notKept = p.status === 200 && p.headers.get('cache-control') === 'no-store' && !p.headers.get('etag') && p.headers.get('x-robots-tag') === 'noindex';
    checks.guarded = /frame-ancestors/.test(p.headers.get('content-security-policy') ?? '') && p.headers.get('referrer-policy') === 'strict-origin-when-cross-origin';
    // A person's own invite link shows the same, not their name; the trip's private page shows nothing of it.
    checks.personal = JSON.stringify((await paste(`${link}?as=00000000-0000-0000-0000-000000000000`)).tags) === JSON.stringify(p.tags);
    const same = async (url) => JSON.stringify((await paste(url)).tags) === JSON.stringify(own);
    checks.tripPage = await same(o.url());
    checks.madeUp = await same(link.replace(/.{6}$/, '000000'));

    // The invite still opens for a friend, on a phone and a laptop.
    for (const [label, opts] of [['phone', h.PHONE], ['desktop', h.DESKTOP]]) {
      const f = h.watch(await (await h.context(browser, opts)).newPage(), `friend-${label}`);
      await f.goto(link);
      await f.getByText('Who are you?').waitFor();
      checks[`opens-${label}`] = (await h.overflowX(f)) <= 0;
    }

    await box.getByRole('button', { name: 'Link settings' }).click();
    await box.getByRole('button', { name: 'Turn link off' }).click();
    await box.getByRole('button', { name: 'Turn link on' }).waitFor();
    checks.off = await same(link);
    await box.getByRole('button', { name: 'Turn link on' }).click();
    await box.getByRole('button', { name: 'Turn link off' }).waitFor();
    checks.onAgain = (await paste(link)).tags['og:title'] === p.tags['og:title'];
    await box.getByRole('button', { name: 'New link' }).click();
    await h.answerSheet(o, 'Make a new link');
    await o.waitForFunction((old) => document.querySelector('section[aria-labelledby="link-title"] code')?.textContent.trim() !== old, link);
    checks.replaced = (await same(link)) && (await paste((await box.locator('code').textContent()).trim())).tags['og:title'] === p.tags['og:title'];
    if (Object.values(checks).includes(false)) out.failure = 'a check failed';
  } catch (e) {
    out.failure = String(e);
  } finally {
    out.errors = h.errors;
    console.log(JSON.stringify(out, null, 2));
    await browser.close();
    process.kill(-worker.pid);
    if (out.failure || out.errors.length) process.exit(1);
  }
})();
