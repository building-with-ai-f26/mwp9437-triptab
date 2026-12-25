// T10 (Mike's C59, C60 and C64; the 11/24 pod's version; journal/pm-review/spec-11-23.md): Ask AI,
// three option cards and Refine your request. At 1280 and 390 wide, against TripTab dev, with canned
// replies (no cost; the eval covers the model; `--live` makes one real call per width).
// - Ask: three cards, each with a price range, the best time, Open in Google Maps and Found on.
// - Refine "cheaper": the ask goes again with the refinement and the options shown; three new cards
//   come in under the first three.
// - Add the first (it needs a booking) on Sat evening with "Book ..." on the Actions list for you: it's
//   on the trip as Suggested with the Maps link, and the to-do is there.
// - Consider group preferences starts on (C64) and is sent off when unticked.
// - Reopened, Ask AI starts a new ask; Past asks opens your last conversation (kept for you alone, C60; 12/6).
// - The first ask's save is slowed, and the refinement's isn't: Past asks still names the first ask (12/24).
// - Import that finds nothing offers Ask AI instead, with the same words written in (12/6 session).
// - See alternatives on a plan (12/7): Ask AI opens and asks at once for others like it, and each
//   idea is set to that plan's day and part.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');
const LIVE = process.argv.includes('--live');
const BOOK_BY = h.dueIn(14);

const opt = (title, price, extra = {}) => ({
  kind: 'meal', title, description: `${title}: a made-up Savoyard restaurant`, why: 'Fondue for the group in Chamonix', price_level: price,
  best_part: 'evening', best_time: '7:30 PM', needs_reservation: false, location: `${title}, Chamonix`, source_url: `https://example.com/${encodeURIComponent(title)}`, ...extra,
});
const FIRST = [opt('La Fondue Test', '$$$', { needs_reservation: true }), opt('Chalet Test', '$$$'), opt('Le Caquelon Test', '$$')];
const CHEAPER = [opt('Bistrot Test', '$'), opt('Crêperie Test', '$'), opt('Pizzeria Test', '$$')];
const reply = (options) => ({ options, note: null, dropped: 0, tastes_used: false, taste_answers: 1, usage: { cost_usd: 0, searches: 0, latency_ms: 0 } });

async function run(browser, label, opts, result) {
  const r = (result[label] = { bodies: [] });
  const phone = label === 'phone';
  const p = h.watch(await (await h.context(browser, opts)).newPage(), label);
  if (!LIVE) {
    await p.route('**/functions/v1/ask-ai', (route) => {
      if (route.request().method() !== 'POST') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'ok' });
      const body = JSON.parse(route.request().postData() || '{}');
      r.bodies.push(body);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply(body.refinements?.length ? CHEAPER : FIRST)) });
    });
  }
  // The first save takes 4 s, longer than refining does.
  r.saves = [];
  let slowed = false;
  await p.route('**/rest/v1/ask_turns*', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const said = JSON.parse(route.request().postData() || '{}').request;
    if (!slowed) {
      slowed = true;
      await new Promise((done) => setTimeout(done, 4000));
    }
    r.saves.push(said);
    return route.fallback();
  });
  await h.startSkiTrip(p, `ask-${label}`);
  await h.pickAdd(p, 'Ask AI');
  const d = h.dlg(p);
  r.toggleOn = await d.getByLabel('Consider group preferences').isChecked();
  await d.getByLabel('What would you like ideas for?').fill('A fondue dinner in Chamonix');
  await d.getByRole('button', { name: 'Ask', exact: true }).click();
  const cards = d.getByTestId('ask-option');
  await cards.first().waitFor({ timeout: 70000 });
  r.firstCount = await cards.count();
  r.firstCard = (await cards.first().innerText()).replace(/\s+/g, ' ');
  r.mapsLinks = await d.getByTestId('maps-link').evaluateAll((els) => els.map((e) => e.href));
  // Restaurants offer OpenTable and Resy (Mike's 12/6 ask).
  r.bookRows = await cards.getByTestId('book-table').count();
  r.tastesNote = (await d.getByTestId('tastes-note').innerText().catch(() => '')).trim();
  await h.shot(p, `ask-cards-${label}`);
  if (LIVE) return;

  // Refine: cheaper.
  await d.getByLabel('Refine your request').fill('cheaper');
  await d.getByRole('button', { name: 'Refine' }).click();
  await d.getByText('Bistrot Test', { exact: true }).first().waitFor();
  r.afterRefine = await cards.count();
  r.sections = await d.locator('section[aria-label^="Refined"]').count();
  const refineBody = r.bodies[r.bodies.length - 1];
  r.refineSent = JSON.stringify({ request: refineBody.request, refinements: refineBody.refinements, shown: refineBody.shown });
  await d.getByLabel('Refine your request').scrollIntoViewIfNeeded();
  await h.shot(p, `ask-refined-${label}`);

  // Add the first: Sat evening, Book it on your Actions list.
  await cards.first().getByLabel('Day for La Fondue Test', { exact: true }).selectOption('2027-02-06');
  await cards.first().getByLabel('Part of the day for La Fondue Test').selectOption('evening');
  r.bookTicked = await cards.first().getByLabel(/Add "Book La Fondue Test" to Actions/).isChecked();
  await cards.first().getByLabel('Who books it').selectOption({ label: 'Mike (you)' });
  await cards.first().getByLabel('Book by').fill(BOOK_BY.iso);
  await h.shot(p, `ask-add-${label}`);
  await cards.first().getByRole('button', { name: 'Add as Suggested' }).click();
  await cards.first().getByText('Added as Suggested').waitFor();

  // The toggle is sent off when unticked.
  await d.getByLabel('Consider group preferences').uncheck();
  await d.getByLabel('Refine your request').fill('closer to the chalet');
  await d.getByRole('button', { name: 'Refine' }).click();
  await p.waitForTimeout(800);
  r.toggleSentOff = r.bodies[r.bodies.length - 1].use_tastes === false;
  await d.getByRole('button', { name: 'Close' }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  // On the trip, Suggested, with the Maps link; and the to-do.
  if (phone) await p.getByRole('tab', { name: /Itinerary/ }).click().catch(() => {});
  await h.showDay(p, '2027-02-06');
  const card = p.locator('#day-2027-02-06 .item-card').filter({ hasText: 'La Fondue Test' }).first();
  await card.waitFor();
  r.planStatus = await card.getAttribute('data-status');
  await card.click();
  r.planLink = await h.dlg(p).getByLabel('Link').inputValue().catch(() => null);
  await h.dlg(p).getByRole('button', { name: /^(Done|Close)$/ }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
  await h.openActions(p);
  r.todo = (await p.locator('section[aria-labelledby="actions-title"] li', { hasText: 'Book La Fondue Test' }).innerText().catch(() => '')).replace(/\s+/g, ' ');

  // Reopened: a new ask (12/6 session), with your last conversation under Past asks.
  await p.getByRole('tab', { name: phone ? /Itinerary/ : 'Overview' }).click();
  await h.pickAdd(p, 'Ask AI');
  const past = h.dlg(p).getByRole('button', { name: /^Past asks \(1\)/ });
  await past.waitFor({ timeout: 15000 });
  r.freshOnReopen = (await h.dlg(p).getByLabel('What would you like ideas for?').inputValue()) === '' && (await h.dlg(p).getByTestId('ask-option').count()) === 0;
  await past.click();
  await h.shot(p, `ask-past-${label}`);
  await h.dlg(p).getByTestId('past-asks').getByRole('button', { name: /A fondue dinner in Chamonix/ }).click();
  await h.dlg(p).getByText('Bistrot Test', { exact: true }).first().waitFor({ timeout: 15000 });
  r.restored = await h.dlg(p).getByTestId('ask-option').count();
  await h.dlg(p).getByRole('button', { name: 'New ask' }).first().click();
  r.newAskBlank = (await h.dlg(p).getByTestId('ask-option').count()) === 0;
  r.overflow = await h.overflowX(p);
  await h.dlg(p).getByRole('button', { name: 'Close' }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  // Import that finds nothing (Mike's 12/6 session): Ask AI instead, with the same words written in.
  await p.route('**/functions/v1/import-bookings', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ plans: [], note: 'No bookings in that.', call_id: null, usage: { cost_usd: 0, searches: 0, input_tokens: 0, output_tokens: 0, latency_ms: 0, model: '', effort: '' } }) })
      : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: 'ok' }),
  );
  await h.pickAdd(p, 'Import');
  await h.dlg(p).getByLabel('Paste it here').fill('Apres ski bars near the chalet');
  await h.dlg(p).getByRole('button', { name: 'Find the plans' }).click();
  await h.dlg(p).getByTestId('ask-instead').click();
  const seeded = h.dlg(p).getByLabel('What would you like ideas for?');
  await seeded.waitFor();
  r.askSeeded = await seeded.inputValue();
  await h.shot(p, `import-to-ask-${label}`);
  await h.dlg(p).getByRole('button', { name: 'Close' }).first().click();
  await p.locator('dialog[open]').waitFor({ state: 'detached' });

  // See alternatives (12/7): from the plan's sheet, Ask AI asks at once for others like it.
  if (phone) await p.getByRole('tab', { name: /Itinerary/ }).click().catch(() => {});
  await h.showDay(p, '2027-02-06');
  const before = r.bodies.length;
  await p.locator('#day-2027-02-06 .item-card').filter({ hasText: 'La Fondue Test' }).first().click();
  const alt = h.dlg(p).getByTestId('see-alternatives');
  await alt.waitFor();
  await h.shot(p, `alt-button-${label}`);
  await alt.click();
  const altCards = h.dlg(p).getByTestId('ask-option');
  await altCards.first().waitFor({ timeout: 15000 });
  r.altCalls = r.bodies.length - before;
  r.altRequest = r.bodies[r.bodies.length - 1]?.request ?? '';
  r.altCount = await altCards.count();
  r.altDay = await altCards.nth(1).getByLabel('Day for Chalet Test', { exact: true }).inputValue();
  r.altPart = await altCards.nth(1).getByLabel('Part of the day for Chalet Test').inputValue();
  r.altOverflow = await h.overflowX(p);
  await h.shot(p, `alt-cards-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const fail = [];
      const want = (name, ok) => ok || fail.push(name);
      want('toggle starts on', r.toggleOn);
      want('three cards', r.firstCount === 3);
      want('maps links', r.mapsLinks.length >= 3 && r.mapsLinks.every((u) => u.startsWith('https://www.google.com/maps/search/?api=1&query=')));
      want('book a table on each restaurant', r.bookRows === r.firstCount);
      if (!LIVE) {
        want('card details', /\$\$\$/.test(r.firstCard) && /7:30 PM/.test(r.firstCard) && /book ahead/.test(r.firstCard) && /Found on/.test(r.firstCard));
        want('tastes note', /once 3 people/.test(r.tastesNote));
        want('refine adds three under', r.afterRefine === 6 && r.sections === 1);
        want('refine sends ask, refinement and shown', /"request":"A fondue dinner in Chamonix"/.test(r.refineSent) && /"refinements":\["cheaper"\]/.test(r.refineSent) && /La Fondue Test \(\$\$\$\)/.test(r.refineSent));
        want('book ticked for a reservation', r.bookTicked);
        want('toggle sent off', r.toggleSentOff);
        want('added as suggested with maps link', r.planStatus === 'suggested' && /^https:\/\/www\.google\.com\/maps\/search\//.test(r.planLink ?? ''));
        want('reservation to-do', /Book La Fondue Test/.test(r.todo) && r.todo.includes(`by ${BOOK_BY.long}`));
        want('conversation kept', r.restored >= 6);
        want('saved in the order asked', r.saves.slice(0, 3).join() === 'A fondue dinner in Chamonix,cheaper,closer to the chalet');
        want('reopens on a new ask', r.freshOnReopen);
        want('New ask clears the cards', r.newAskBlank);
        want('no sideways scroll', r.overflow <= 0);
        want('import that finds nothing hands its words to Ask AI', r.askSeeded === 'Apres ski bars near the chalet');
        want('see alternatives asks once, at once', r.altCalls === 1 && r.altCount === 3);
        want('see alternatives names the plan, day and part', /^Alternatives to La Fondue Test/.test(r.altRequest) && /Sat, Feb 6/.test(r.altRequest) && /evening/.test(r.altRequest));
        want('alternatives land on the same day and part', r.altDay === '2027-02-06' && r.altPart === 'evening');
        want('no sideways scroll with alternatives', r.altOverflow <= 0);
      }
      if (fail.length) result.failure = `${result.failure ? `${result.failure} | ` : ''}${label}: ${fail.join('; ')}`;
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
