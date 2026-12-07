// Local tips and personal packing lists (12/6), at 1280 and 390 wide. Mike starts the ski trip and
// adds Julia. In To do he taps Get tips and packing ideas (one real AI call per width on TripTab dev,
// a tenth of a cent) and keeps all but one idea: they land on his own list and go to everyone as
// suggestions. He adds a lucky red scarf and suggests it to everyone, adds a speaker as one for the group
// and ticks that he's bringing it, and ticks a line of his own. Julia joins from the group link: she
// sees none of Mike's own lines, adds his lucky red scarf to her list, says no thanks to another
// suggestion, and sees Mike is bringing the speaker. Needs the packing migrations and trip-guide on
// TripTab dev. Run with `npm run dev` going.
const { chromium } = require('playwright');
const h = require('./helpers.cjs');

const people = (page) => page.locator('section[aria-labelledby="people-title"]');

async function openTodo(page) {
  await page.getByRole('tab', { name: 'Actions' }).first().click();
  await page.getByTestId('packing-card').waitFor();
}

async function run(browser, label, opts, result) {
  const r = (result[label] = {});
  const phone = label === 'phone';
  const o = h.watch(await (await h.context(browser, opts)).newPage(), `owner-${label}`);
  await h.startSkiTrip(o, `pack-owner-${label}`);
  if (phone) await o.getByRole('tab', { name: /People/ }).click();
  await people(o).getByRole('button', { name: 'Add', exact: true }).click();
  await h.dlg(o).getByLabel('Name').fill('Julia');
  await h.dlg(o).getByRole('button', { name: 'Add to trip' }).click();
  await h.dlg(o).getByText('Added Julia').waitFor();
  await h.dlg(o).getByRole('button', { name: 'Done' }).click();
  const link = (await o.locator('section[aria-labelledby="link-title"] code').textContent()).trim();

  await openTodo(o);
  const tips = o.getByTestId('tips-card');
  const list = o.getByTestId('packing-card');
  await tips.getByTestId('guide-ai').click();
  const d = h.dlg(o);
  await d.getByRole('heading', { name: 'Packing ideas' }).waitFor({ timeout: 90_000 });
  r.ideas = await d.getByRole('checkbox').count();
  const skipped = (await d.locator('li').first().locator('span.block').first().innerText()).replace(/One for the group$/, '').trim();
  await d.getByRole('checkbox').first().uncheck();
  r.reviewOverflow = await h.overflowX(o);
  await h.shot(o, `packing-review-${label}`);
  await d.getByTestId('packing-keep').click();
  await d.waitFor({ state: 'detached' });
  await o.getByText(/You've packed 0 of/).waitFor();
  r.places = await tips.getByTestId('tips-place').allInnerTexts().then((t) => t.map((x) => x.split('\n')[0]));
  r.hasFrench = (await tips.innerText()).includes('French');
  r.mikeSeesOwnSuggestions = await list.getByTestId('packing-suggested').count();

  // A line of his own, suggested to everyone; a group speaker he's bringing; one line packed.
  await list.getByLabel('New packing item').fill('Lucky red scarf');
  await list.getByLabel('Kind of thing').selectOption('clothes');
  await list.getByText('Suggest to everyone', { exact: true }).click();
  await list.getByRole('button', { name: 'Add', exact: true }).click();
  const jacket = list.getByTestId('packing-clothes').locator('li', { hasText: 'Lucky red scarf' });
  await jacket.getByText('Suggested to everyone').waitFor();
  await list.getByLabel('New packing item').fill('Bluetooth speaker');
  await list.getByText('One for the group', { exact: true }).click();
  await list.getByRole('button', { name: 'Add', exact: true }).click();
  const speaker = list.getByTestId('packing-group').locator('li', { hasText: 'Bluetooth speaker' });
  await speaker.getByText("Nobody's bringing it yet.").waitFor();
  await speaker.getByRole('checkbox').check();
  await speaker.getByText('Bringing it: you').waitFor();
  await jacket.getByRole('checkbox').check();
  await o.getByText(/You've packed 1 of/).waitFor();
  r.overflow = await h.overflowX(o);
  await tips.scrollIntoViewIfNeeded();
  await h.shot(o, `packing-tips-${label}`);
  await list.scrollIntoViewIfNeeded();
  await h.shot(o, `packing-list-${label}`);

  // Julia joins and sees only what's meant for her.
  const j = h.watch(await (await h.context(browser, opts)).newPage(), `julia-${label}`);
  await j.goto(link);
  await j.getByRole('button', { name: 'Julia' }).click();
  await h.signUp(j, 'Julia', `pack-julia-${label}`);
  await h.joinTrip(j);
  await j.getByRole('heading', { name: 'Your Itinerary' }).waitFor();
  await openTodo(j);
  const jl = j.getByTestId('packing-card');
  const sugg = jl.getByTestId('packing-suggested');
  await sugg.waitFor();
  const more = sugg.getByRole('button', { name: /^Show \d+ more$/ });
  if (await more.count()) await more.click();
  await sugg.locator('li', { hasText: 'Lucky red scarf' }).getByText('suggested by Mike').waitFor();
  r.addAll = await sugg.getByRole('button', { name: /^Add all \d+$/ }).count();
  r.juliaSuggestions = await sugg.locator('li').count();
  r.juliaSeesSkipped = await sugg.locator('li', { hasText: skipped }).count();
  r.juliaOwnBefore = await jl.locator('[data-testid="packing-clothes"], [data-testid="packing-gear"], [data-testid="packing-documents"], [data-testid="packing-toiletries"], [data-testid="packing-other"]').count();
  await sugg.getByRole('button', { name: 'Add Lucky red scarf to my list' }).click();
  await jl.getByTestId('packing-clothes').locator('li', { hasText: 'Lucky red scarf' }).waitFor();
  const other = sugg.locator('li').first();
  const otherText = (await other.locator('p').first().innerText()).trim();
  await other.getByRole('button', { name: /^No thanks/ }).click();
  await sugg.locator('li', { hasText: otherText }).first().waitFor({ state: 'detached' });
  r.noThanksGone = true;
  r.juliaSpeaker = await jl.getByTestId('packing-group').locator('li', { hasText: 'Bluetooth speaker' }).getByText('Bringing it: Mike').count();
  r.juliaOverflow = await h.overflowX(j);
  await jl.scrollIntoViewIfNeeded();
  await h.shot(j, `packing-friend-${label}`);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-blink-features=AutomationControlled'] });
  const result = {};
  try {
    await run(browser, 'desktop', h.DESKTOP, result);
    await run(browser, 'phone', h.PHONE, result);
    for (const [label, r] of Object.entries(result)) {
      const ok =
        r.ideas >= 3 && r.mikeSeesOwnSuggestions === 0 && r.places?.includes('Chamonix') && r.hasFrench && r.overflow <= 0 && r.reviewOverflow <= 0 &&
        r.juliaSuggestions >= 2 && r.juliaSeesSkipped === 0 && r.juliaOwnBefore === 0 && r.noThanksGone && r.juliaSpeaker === 1 && r.juliaOverflow <= 0 && r.addAll === 1;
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
