// Makes public/email/header.jpg, the banner on top of every TripTab email (supabase/functions/_shared/email.ts):
// the landing photo with the TripTab mark and "Plan it. Split it. Live it." 1200 by 400.
// Run it again after a change to the look: node scripts/make-email-header.cjs
const path = require('path');
const { chromium } = require('playwright');
const { tile } = require('./mark.cjs');

const PHOTO = 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=1400&q=80&auto=format&fit=crop';

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:ital,wght@0,500;0,700;1,800&display=swap" rel="stylesheet">
<style>
  html, body { margin: 0; width: 1200px; height: 400px; overflow: hidden; }
  body { background: #181825 url('${PHOTO}') center 60% / cover no-repeat; font-family: 'Schibsted Grotesk', sans-serif; color: #fff; }
  .shade { position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(0,0,0,0.25), rgba(0,0,0,0.35)); }
  .mark { position: absolute; left: 64px; top: 46px; display: flex; align-items: center; gap: 24px; }
  .name { font-weight: 700; font-size: 46px; line-height: 1; letter-spacing: -0.01em; margin: 0; }
  .tag { margin: 10px 0 0; font-weight: 500; font-size: 19px; letter-spacing: 0.15em; text-transform: uppercase; }
  .line { position: absolute; left: 64px; bottom: 54px; margin: 0; font: italic 800 58px/1 'Schibsted Grotesk', sans-serif; letter-spacing: -0.01em; text-shadow: 0 2px 16px rgba(0,0,0,0.25); }
</style></head><body>
  <div class="shade"></div>
  <div class="mark">${tile(94, { radius: 124 })}<div><p class="name">TripTab</p><p class="tag">Group trips, settled</p></div></div>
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
