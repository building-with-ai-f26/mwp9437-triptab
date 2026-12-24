// Makes the home screen app's pictures (12/22): the icons in public/icons and the iPhone splash
// screens in public/splash, and writes the splash links into index.html (iPhone needs one picture per
// screen size; Android draws its own splash from the manifest). Run it again after a change to the
// look, or to add a new iPhone size: node scripts/make-app-icons.cjs
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const APP = path.join(__dirname, '..');
const plane = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>`;

// iPhone screens, portrait: width, height, pixel ratio (Apple's Human Interface Guidelines, Layout).
const PHONES = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2], [414, 736, 3],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2],
];

// Square to the edges: iPhone and Android cut the corners themselves. `mark` is the plane's share of
// the width; a maskable icon keeps it inside the middle 80% any Android shape shows.
const icon = (mark) => `<style>body{margin:0;width:512px;height:512px;display:grid;place-items:center;background:#8c7054}</style>${plane(512 * mark)}`;
const splash = `<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@700&display=swap" rel="stylesheet">
<style>body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#f9f8f5;color:#181825;font:700 30px 'Schibsted Grotesk',sans-serif;letter-spacing:-0.01em}
i{display:grid;place-items:center;width:92px;height:92px;border-radius:24px;background:#8c7054}</style><i>${plane(54)}</i>TripTab`;

async function shoot(browser, html, width, height, scale, file) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(APP, 'public', file), type: 'png' });
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const [name, size, mark] of [['icon-192', 192, 0.6], ['icon-512', 512, 0.6], ['icon-maskable-512', 512, 0.5], ['apple-touch-icon', 180, 0.6]]) {
    await shoot(browser, `<!doctype html>${icon(mark)}`, 512, 512, size / 512, `icons/${name}.png`);
  }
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
