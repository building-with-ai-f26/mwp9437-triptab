// TripTab's service worker (home screen app, 12/22): what lets the app open with no connection.
// vite.config.ts fills in the build's id and its files and writes this to /sw.js on every build.
//
// The rules that keep an old version from outliving a deploy:
// - Online, a page always comes from triptab.org first. The kept copy is used only when the network
//   fails, or hasn't answered in PAGE_WAIT_MS. So a deploy, or a rollback, shows at the next load.
// - Files are kept only here, at install, as one complete set for one build, each checked. Nothing is
//   added while the app runs, so two builds never mix. The one exception is Google's font files.
// - A new build's worker takes over at once and deletes the older set.
// - version.json is never answered from here, so "A new version of TripTab is ready" still works.
//
// No trip data is kept here. The last trip is saved by src/lib/saved.ts, which sign-out clears.
//
// To retire it: ship a sw.js whose activate step deletes every "triptab-" cache and calls
// self.registration.unregister(). Just removing the file leaves the last worker in place.
const BUILD = "__BUILD__";
/** This build's entry file: the page we keep has to be the one that loads it. */
const ENTRY = "__ENTRY__";
const FILES = __FILES__;

const CACHE = `triptab-app-${BUILD}`;
const FONTS = "triptab-fonts";
const PAGE = "/";
const PAGE_WAIT_MS = 4000;

self.addEventListener("install", (event) => {
  event.waitUntil(keepBuild().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("triptab-app-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** All of the build or none of it: a half-kept build would open to a blank screen offline. */
async function keepBuild() {
  try {
    const cache = await caches.open(CACHE);
    const page = await fetch(PAGE, { cache: "reload" });
    if (!page.ok || !(await page.clone().text()).includes(ENTRY)) throw new Error("The page isn't this build's yet");
    await cache.put(PAGE, page);
    await Promise.all(
      FILES.map(async (file) => {
        // A name in /assets/ holds a hash of what's in it, so one an older build kept is the same file.
        // The icon and the manifest keep their names when they change, so they're always asked for:
        // reusing them left the old plane logo on phones after the 12/24 rebrand.
        const had = file.startsWith("/assets/") ? await caches.match(file) : undefined;
        const res = had ?? (await fetch(file, file.startsWith("/assets/") ? {} : { cache: "reload" }));
        // A missing file is answered with the app's page (wrangler.jsonc): never keep that as a script.
        if (!res.ok || (res.headers.get("content-type") ?? "").includes("text/html")) throw new Error(`${file} isn't there yet`);
        await cache.put(file, res);
      }),
    );
  } catch (e) {
    await caches.delete(CACHE);
    throw e; // The browser drops this worker and tries again at a later visit.
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") event.respondWith(openPage(request));
    else if (FILES.includes(url.pathname)) event.respondWith(fromBuild(request));
  } else if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(font(event));
  }
});

async function openPage(request) {
  const kept = await caches.match(PAGE, { cacheName: CACHE });
  if (!kept) return fetch(request);
  let timer;
  const tooSlow = new Promise((resolve) => {
    timer = setTimeout(() => resolve(kept), PAGE_WAIT_MS);
  });
  const live = fetch(request).then(
    (res) => (res.status >= 500 ? kept : res),
    () => kept,
  );
  const page = await Promise.race([live, tooSlow]);
  clearTimeout(timer);
  return page;
}

async function fromBuild(request) {
  return (await caches.match(request.url, { cacheName: CACHE })) ?? fetch(request);
}

/** The typeface. A font file never changes at its address; the stylesheet that names it is refreshed behind the kept one. */
async function font(event) {
  const cache = await caches.open(FONTS);
  const kept = await cache.match(event.request);
  if (kept && new URL(event.request.url).hostname === "fonts.gstatic.com") return kept;
  const fresh = fetch(event.request).then(async (res) => {
    if (res.ok || res.type === "opaque") await cache.put(event.request, res.clone());
    return res;
  });
  if (!kept) return fresh;
  event.waitUntil(fresh.catch(() => undefined));
  return kept;
}
