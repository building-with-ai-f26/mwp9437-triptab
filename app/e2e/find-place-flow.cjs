// Find a place (Mike's 12/6 ask), at 1280 and 390 wide, against TripTab dev's find-place function
// and the real Google search (two searches a width, logged as test runs). Adding a plan to an
// evening: type a word (fondue), tap Search, swipe the cards (each says how far it is from the night's
// lodging), pick the first. What, Where and the
// link fill in, a restaurant becomes a Meal, and the plan lands on the day. A flight has no Search.
// Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

// FIND_PLACE_MOCK=1 answers find-place with made-up Chamonix places (dev is shared, so another pull
// request's build can put an older function there); the live run is the default.
const MOCK = process.env.FIND_PLACE_MOCK === '1';
const fake = (q) => ({
  places: /zzqx/.test(q) ? [] : [
    ['Le Faux Caquelon', 'Fondue restaurant', 45.9248, 6.8700],
    ['La Table Imaginaire', 'French restaurant', 45.9230, 6.8690],
    ['Chez Personne', 'Restaurant', 45.9301, 6.8742],
  ].map(([name, type, lat, lon], i) => ({
    place_id: `fake-${i}`, name, address: `${i + 1} Rue Inventée, 74400 Chamonix-Mont-Blanc, France`, type, food: true, lodging: false,
    maps_uri: `https://maps.google.com/?cid=${i + 1}`, lat, lon, rating: 4.5 - i / 10, rating_count: 200 + i, price: '$'.repeat(i + 1),
    photo: { name: `places/fake${i}xxxx/photos/fakephoto${i}`, by: 'A. Photographer', by_uri: null },
  })),
});

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  if (MOCK) {
    // The lodging's spot too (Photon is a free public service that can be slow): Place du Triangle de l'Amitié.
    await p.route('https://photon.komoot.io/api/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ features: [{ geometry: { coordinates: [6.8696, 45.9238] }, properties: { name: 'Place du Triangle de l\'Amitié', city: 'Chamonix-Mont-Blanc' } }] }) }));
    await p.route('**/functions/v1/find-place', async (route) => {
      if (route.request().method() !== 'POST') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'ok' });
      const body = JSON.parse(route.request().postData() || '{}');
      // A photo: a plain 16:9 picture, drawn here.
      if (body.action === 'photo') {
        r.photoAsks = (r.photoAsks || 0) + 1;
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ uri: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#8c7054"/></svg>') }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(fake(body.query || '')) });
    });
  }
  await h.startSkiTrip(p, `fp-${label}`);
  const dayId = '2027-02-06';
  const d = h.dlg(p);
  // The group's lodging that night, so each result says how far it is (Mike's 12/7 ask).
  await h.showDay(p, '2027-02-05');
  await p.locator('#day-2027-02-05').getByRole('button', { name: /Add where everyone/ }).click();
  await d.getByLabel('What').fill('Test chalet');
  await d.getByLabel('Where (optional)').fill('Place du Triangle de l\'Amitié, Chamonix');
  await d.getByLabel('Check out').selectOption('2027-02-08');
  await d.getByRole('button', { name: 'Add to trip' }).click();
  await d.waitFor({ state: 'hidden' });
  await h.showDay(p, dayId);
  await p.locator(`#day-${dayId}`).getByRole('button', { name: 'Add to evening' }).click();
  await d.getByLabel('What').fill('fondue');
  const search = d.getByTestId('find-place');
  r.tapTarget = Math.round((await search.boundingBox()).height);
  await search.click();
  const list = d.getByTestId('find-place-results');
  await list.waitFor({ timeout: 15000 });
  const cards = list.getByTestId('place-card');
  r.results = await cards.count();
  // Live, Photon (free, public) can hang: after 5 seconds the distance is from the stop's center instead.
  await list.getByTestId('place-distance').first().waitFor({ timeout: 15000 });
  r.distance = (await list.getByTestId('place-distance').first().innerText()).trim();
  // Rich results (Mike's 12/7 call): rating and price, and the first card's photo once it's in view.
  r.rating = (await list.getByTestId('place-rating').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  await list.getByTestId('place-photo').first().locator('img').waitFor({ timeout: 15000 }).catch(() => {});
  r.firstPhoto = await list.getByTestId('place-photo').first().locator('img').count();
  // Every card's photo box is the same 16:9 height, whatever the photo's own shape.
  await p.waitForTimeout(800);
  r.photoHeights = [...new Set(await list.getByTestId('place-photo').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height))))];
  r.photosAskedAtStart = r.photoAsks;
  r.cardTapTarget = Math.round((await cards.first().getByRole('button', { name: /^Pick / }).boundingBox()).height);
  // Swipe: Next brings the second card into view.
  const second = cards.nth(1);
  await list.getByRole('button', { name: 'Next place' }).click();
  await p.waitForTimeout(600);
  const sb = await second.boundingBox();
  const lb = await list.boundingBox();
  r.secondInView = sb.x >= lb.x - 1 && sb.x < lb.x + lb.width / 2;
  await list.getByRole('button', { name: 'Previous place' }).click();
  await p.waitForTimeout(600);
  r.overflow = await h.overflowX(p);
  await p.waitForTimeout(400);
  await h.shot(p, `find-place-${label}`);
  const first = cards.first();
  r.firstName = (await first.getByTestId('place-name').innerText()).trim();
  await first.getByRole('button', { name: /^Pick / }).click();
  r.whatAfter = await d.getByLabel('What').inputValue();
  r.whereAfter = await d.getByLabel('Where (optional)').inputValue();
  r.meal = await d.getByRole('radio', { name: 'Meal' }).getAttribute('aria-checked');
  r.listClosed = (await d.getByTestId('find-place-results').count()) === 0;
  // A meal offers OpenTable and Resy (Mike's 12/6 ask): a search of each site for the place and its town.
  const book = d.getByTestId('book-table');
  r.bookLinks = await book.getByRole('link').evaluateAll((as) => as.map((a) => decodeURIComponent(new URL(a.href).searchParams.get('q') || '')));
  await book.scrollIntoViewIfNeeded();
  await h.shot(p, `book-table-${label}`);
  await d.getByRole('button', { name: 'Add to trip' }).click();
  await p.locator(`#day-${dayId}`).getByText(r.whatAfter).first().waitFor();
  r.added = true;

  // A search for nothing says so, and the box can be closed.
  await h.showDay(p, '2027-02-07');
  await p.locator('#day-2027-02-07').getByRole('button', { name: 'Add to morning' }).click();
  await d.getByLabel('What').fill('zzqx qqzv nonexistent');
  await d.getByTestId('find-place').click();
  await d.getByTestId('find-place-results').waitFor({ timeout: 15000 });
  r.noneText = await d.getByTestId('find-place-results').innerText();
  await d.getByRole('button', { name: 'Close the results' }).click();
  // A flight has no Search.
  await d.getByRole('radio', { name: 'Flight' }).click();
  r.flightSearch = await d.getByTestId('find-place').count();
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok = r.results >= 2 && r.tapTarget >= 44 && r.cardTapTarget >= 44 && (MOCK ? /mi \(.+\) from Test chalet$/ : /mi \(.+\) from (Test chalet|Chamonix center)$/).test(r.distance) && r.secondInView && /\d\.\d/.test(r.rating) && r.firstPhoto === 1 && r.photoHeights.length === 1 && (!MOCK || r.photosAskedAtStart < r.results) && r.overflow <= 0 && r.whatAfter === r.firstName && r.whereAfter.length > 0 &&
        r.listClosed && r.added &&
        r.bookLinks.length === 2 && r.bookLinks[0] === `"${r.firstName}" Chamonix-Mont-Blanc site:opentable.com` && r.bookLinks[1].endsWith('site:resy.com') && /Nothing found/.test(r.noneText) && r.flightSearch === 0;
      if (!ok) result.failure = `${label}: a check failed`;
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
