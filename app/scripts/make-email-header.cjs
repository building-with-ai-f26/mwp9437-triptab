// Makes public/email/header.jpg, the banner on top of every TripTab email (supabase/functions/_shared/email.ts):
// the landing photo with the TripTab mark and "Plan it. Split it. Live it." 1200 by 400.
// Run it again after a change to the look: node scripts/make-email-header.cjs
const path = require('path');
const { chromium } = require('playwright');

const PHOTO = 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1400&q=80&auto=format&fit=crop';
const PLANE = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>';

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:ital,wght@0,500;0,700;1,800&display=swap" rel="stylesheet">
<style>
  html, body { margin: 0; width: 1200px; height: 400px; overflow: hidden; }
  body { background: #181825 url('${PHOTO}') center 60% / cover no-repeat; font-family: 'Schibsted Grotesk', sans-serif; color: #fff; }
  .shade { position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(0,0,0,0.25), rgba(0,0,0,0.35)); }
  .mark { position: absolute; left: 64px; top: 46px; display: flex; align-items: center; gap: 24px; }
  .tile { width: 90px; height: 90px; border-radius: 24px; border: 2px solid rgba(255,255,255,0.35); background: rgba(255,255,255,0.12); display: grid; place-items: center; }
  .name { font-weight: 700; font-size: 46px; line-height: 1; letter-spacing: -0.01em; margin: 0; }
  .tag { margin: 10px 0 0; font-weight: 500; font-size: 19px; letter-spacing: 0.15em; text-transform: uppercase; }
  .line { position: absolute; left: 64px; bottom: 54px; margin: 0; font: italic 800 58px/1 'Schibsted Grotesk', sans-serif; letter-spacing: -0.01em; text-shadow: 0 2px 16px rgba(0,0,0,0.25); }
</style></head><body>
  <div class="shade"></div>
  <div class="mark"><div class="tile">${PLANE}</div><div><p class="name">TripTab</p><p class="tag">Group trips, settled</p></div></div>
  <p class="line">Plan it. Split it. Live it.</p>
</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 400 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const out = path.join(__dirname, '..', 'public', 'email', 'header.jpg');
  await page.screenshot({ path: out, type: 'jpeg', quality: 85 });
  await browser.close();
  console.log('wrote', out);
})();
