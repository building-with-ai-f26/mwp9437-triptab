// Makes the home screen app's pictures (12/22): the icons in public/icons and the iPhone splash
// screens in public/splash, and writes the splash links into index.html (iPhone needs one picture per
// screen size; Android draws its own splash from the manifest). Run it again after a change to the
// look, or to add a new iPhone size: node scripts/make-app-icons.cjs
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { tile } = require('./mark.cjs');

const APP = path.join(__dirname, '..');

// iPhone screens, portrait: width, height, pixel ratio (Apple's Human Interface Guidelines, Layout).
const PHONES = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2], [414, 736, 3],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2],
];

// Square to the edges: iPhone and Android cut the corners themselves. `k` is the ticket's share of the
// square; a maskable icon keeps it inside the middle circle any Android shape shows.
const icon = (k) => `<style>body{margin:0}svg{display:block}</style>${tile(512, { k })}`;
const splash = `<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@700&display=swap" rel="stylesheet">
<style>body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#f7fafb;color:#181825;font:700 30px 'Schibsted Grotesk',sans-serif;letter-spacing:-0.01em}</style>${tile(96, { radius: 124 })}TripTab`;

async function shoot(browser, html, width, height, scale, file) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(APP, 'public', file), type: 'png' });
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const [name, size, k] of [['icon-192', 192, 0.94], ['icon-512', 512, 0.94], ['icon-maskable-512', 512, 0.74], ['apple-touch-icon', 180, 0.94]]) {
    await shoot(browser, `<!doctype html>${icon(k)}`, 512, 512, size / 512, `icons/${name}.png`);
  }
  // The browser tab's icon: the small drawing, with its own rounded corners.
  fs.writeFileSync(path.join(APP, 'public', 'icons', 'favicon.svg'), tile(32, { radius: 112, k: 1, small: true }) + '\n');
  const links = [];
  for (const [w, h, r] of PHONES) {
    const file = `splash/${w * r}x${h * r}.png`;
    await shoot(browser, `<!doctype html>${splash}`, w, h, r, file);
    links.push(`    <link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)" href="/${file}" />`);
  }
  await browser.close();
  const index = path.join(APP, 'index.html');
  const html = fs.readFileSync(index, 'utf8');
  fs.writeFileSync(index, html.replace(/(<!-- splash:start[^>]*-->\n)[\s\S]*?( *<!-- splash:end -->)/, `$1${links.join('\n')}\n$2`));
  console.log('wrote the icons,', links.length, 'splash screens and their links');
})();
