// Cache Rider's service worker: the app and the timetable kept on the phone,
// the map's tiles kept as they are seen, or all at once from the About page.
// The phone answers from what it keeps, never waiting on the network: the app
// as this version installed it (a deploy is a new version, and the page offers
// a reload), the data files as last fetched, each checked behind the page.
const VERSION = 'cr-v601';
// The app's page is './' alone: Cloudflare Pages answers './index.html' with a redirect to './', and an answer kept
// from a redirect can't be given to a navigation (the browser fails it outright, and every page the app's stood in
// for, /privacy, /index.html, failed so, online or not, once the app was installed).
const SHELL = [
  './', './manifest.webmanifest', './css/app.css',
  './app/main.js', './app/wide.js', './app/data.js', './app/time.js', './app/ui.js', './app/icons.js', './app/holiday.js', './app/towns.js',
  './app/views/home.js', './app/views/stop.js', './app/views/hub.js', './app/views/about.js', './app/views/test.js', './app/views/map.js', './app/views/ustop.js', './app/views/uroute.js', './app/views/routes.js', './app/views/stopwide.js', './app/views/holiday-art.js', './app/views/strip.js','./app/geo.js', './app/usu.js', './app/rt.js', './app/pointer.js', './app/plan.js', './app/views/go.js', './app/views/pumpkin.js', './app/views/pumpkin-art.js', './app/views/find.js', './app/share.js', './app/places.js', './app/ink.js', './app/walknet.js', './app/push.js', './app/roads.js',
  './vendor/qrcodegen.mjs', './vendor/maplibre-gl.mjs', './vendor/maplibre-gl-shared.mjs', './vendor/maplibre-gl-worker.mjs', './vendor/maplibre-gl.css', './vendor/basemaps.mjs',
  './fonts/barlow-condensed-400.woff2', './fonts/barlow-condensed-600.woff2',
  './icons/icon.svg', './icons/icon-96.png', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './favicon.ico',
];
// The data, kept apart from the app, in a cache of its own that outlasts a version: a deploy brings new code, not
// a megabyte of timetable the phone already has (each file's checked behind the page, as ever). The tiles' index too:
// no map is drawn till it's in, and kept with the app it was gone with every update.
const DATA = ['./data/cvtd.json', './data/cvtd-shapes.json', './data/crossings.json', './data/grid.json', './data/usu.json', './data/alerts.json', './data/places.json', './data/osm-places.json', './data/pool.json', './data/elevation.json', './data/gone-stops.json', './data/walks.json', './data/walknet.json', './data/towns.json', './tiles/tiles.json'];
const DATA_CACHE = 'cr-data';
const scope = new URL('./', self.location).href;
// Every download goes through here, so the page can have them all dropped at once ('let-go', below). A browser won't
// let a new version take over while this one has a download running: on a weak signal one hung, and Reload did nothing
// for as long as it did. The page's own giving up on a request (a map tile gone out of view) still ends it.
let going = new AbortController();
const net = (req, init) => fetch(req, { ...init, signal: AbortSignal.any ? AbortSignal.any([req.signal, going.signal]) : going.signal });

self.addEventListener('install', e => {
  // Straight from the server, never the HTTP cache: a fresh worker means a fresh shell.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'no-cache' }))))
    // the data only where the phone hasn't it yet (a first install, or the old shared cache's from before)
    .then(() => caches.open(DATA_CACHE)).then(async d => { for (const u of DATA) if (!await d.match(u, { ignoreSearch: true })) { const res = await fetch(new Request(u, { cache: 'no-cache' })); if (res.ok) await d.put(u, res); } })
    // Not taking over: a page open on the old version keeps running it, whole, till it reloads (its Reload, or the app
    // opened afresh: main.js). Taking over at once left an open page with half of each, its map code loaded after the
    // switch from the new version and the rest from the old; POOL's pickups went missing on a phone until it was closed.
  );
});
// The page's word to take over: its Reload tapped, or the app just opened with this version waiting.
self.addEventListener('message', e => {
  if (e.data === 'skip-waiting') self.skipWaiting();
  // The page is going over to the version waiting: this one's downloads dropped, so nothing holds the change up.
  else if (e.data === 'let-go') { going.abort(); going = new AbortController(); }
  // The version this worker serves, for Settings: the one the page is running, not the newest on the phone.
  else if (e.data === 'version' && e.ports[0]) e.ports[0].postMessage(VERSION);
  // The app back in view after a while (main.js): the timetable asked for again, as an open asks for it.
  else if (e.data === 'check-data') e.waitUntil(caches.open(DATA_CACHE).then(c => Promise.all(NEWS.map(u => c.match(scope + u).then(hit => hit && refresh(c, new Request(scope + u)))))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'cr-map' && k !== 'cr-assets' && k !== DATA_CACHE).map(k => caches.delete(k))))
    // The index once kept among the tiles, where a map merely opened left it looking saved: the mark is its own now.
    .then(() => caches.open('cr-map')).then(c => c.delete(scope + 'tiles/tiles.json'))
    .then(() => self.clients.claim()));
});

// A new service alert, sent by the relay to a phone that turned notifications on (app/push.js, worker/src/push.js):
// { alerts: [{ id, title, body }] }, newest first, each its own notification (the alert's id its tag, so one sent
// twice shows once). A tap opens the alerts on About, in the app if it's open.
self.addEventListener('push', e => {
  let list = [];
  try { list = (e.data && e.data.json().alerts) || []; } catch { /* nothing readable: the plain notice below */ }
  if (!list.length) list = [{ id: 'alert', title: 'New service alert', body: '' }];
  e.waitUntil(Promise.all(list.map(a => self.registration.showNotification(a.title, {
    body: a.body, tag: a.id, icon: scope + 'icons/icon-192.png', data: { url: scope + '#/about/alerts' },
  }))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(c => c.url.startsWith(scope));
    if (c) return c.focus().then(c => c && c.navigate ? c.navigate(url) : null).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(scope)) return;
  const path = url.href.slice(scope.length);
  if (path === 'tiles/tiles.json') return e.respondWith(tileIndex(e));
  if (path.startsWith('tiles/')) return e.respondWith(cacheFirst(e.request, 'cr-map'));
  if (path.startsWith('vendor/basemaps-assets/')) return e.respondWith(cacheFirst(e.request, 'cr-assets'));
  // The timetable is dated inside (the app picks each day's services), so the one kept is right today; a newer one
  // is fetched behind it for the next time the app opens.
  if (path.startsWith('data/')) return e.respondWith(keptThenChecked(e));
  e.respondWith(shell(e.request));
});

/** The app itself, as this version installed it: all its files from one deploy. Its page, './' (index.html is the
 *  same page); another page of the site (the privacy policy) from the network, kept as it's seen, the app's page in
 *  its place offline where it never was. Every navigation had the app's page, the privacy policy too. */
async function shell(req) {
  const c = await caches.open(VERSION);
  if (req.mode === 'navigate') {
    const path = req.url.slice(scope.length).split(/[?#]/)[0];
    return (path === '' || path === 'index.html') && await c.match('./') || networkFirst(req);
  }
  return await c.match(req, { ignoreSearch: true }) || networkFirst(req);
}

// The timetable, and the stops out of it: a newer one in, the open pages are told (main.js takes it at once in an app
// just opened, and offers it in one that's been open a while, as a new version). Kept for the next open alone, the
// app opened on the Pumpkin Walk's first day ran the day before's timetable, without it, and one left open, for days.
const NEWS = ['data/cvtd.json', 'data/gone-stops.json'];
const sameFeed = (a, b) => a.replace(/"built":\s*"[^"]*"/, '') === b.replace(/"built":\s*"[^"]*"/, '');   // built nightly, most nights from the same feed

/** A data file as last fetched, at once, and the network asked behind it; the network waited on only with nothing kept. */
async function keptThenChecked(e) {
  const c = await caches.open(DATA_CACHE);
  const hit = await c.match(e.request, { ignoreSearch: true });
  if (!hit) return networkFirst(e.request, DATA_CACHE);
  e.waitUntil(refresh(c, e.request));
  return hit;
}
/** A data file fetched again and kept; the timetable's pages told when it's another. */
async function refresh(c, req) {
  try {
    const res = await net(req, { cache: 'no-cache' });
    if (!res.ok) return;
    const path = req.url.slice(scope.length).split('?')[0];
    if (!NEWS.includes(path)) return c.put(req, res);
    const was = await c.match(req, { ignoreSearch: true }), text = await res.clone().text();
    await c.put(req, res);
    if (was && !sameFeed(await was.text(), text)) for (const w of await self.clients.matchAll({ type: 'window' })) w.postMessage({ type: 'data', file: path });
  } catch { /* kept as it is */ }
}

async function cacheFirst(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await net(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

async function networkFirst(req, name = VERSION) {
  const c = await caches.open(name);
  try {
    const res = await net(req, { cache: 'no-cache' });
    if (res.ok && !res.redirected) c.put(req, res.clone());   // a redirect's answer can't be given to a navigation
    return res;
  } catch {
    const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('./') : null);
    return hit || new Response('Offline', { status: 503 });
  }
}

/** The tiles' index, as last fetched, at once, and the network asked behind it, as the timetable is. The map waits on
 *  it: asked of the network first, on a signal that hung the Transit Center stood blank. A save for offline asks for
 *  the newest (about.js, no-store), and is given it. */
async function tileIndex(e) {
  const hit = e.request.cache !== 'no-store' && await (await caches.open(DATA_CACHE)).match(e.request, { ignoreSearch: true });
  if (!hit) return newIndex(e.request);
  e.waitUntil(newIndex(e.request));
  return hit;
}
/** The index from the network when there is one: a new cut of the map (tools/tiles.py, a few times a year) puts away
 *  the tiles kept from the last, saved for offline or seen, or they'd be served as they were for good. */
async function newIndex(req) {
  const res = await networkFirst(req, DATA_CACHE);
  if (!res.ok) return res;
  try {
    const build = String((await res.clone().json()).build || ''), c = await caches.open('cr-map'), key = scope + 'tiles/.build';
    const kept = await c.match(key), was = kept ? await kept.text() : null;
    if (build && was !== build) {
      if (was !== null) for (const k of await c.keys()) await c.delete(k);
      await c.put(key, new Response(build));
    }
  } catch { /* the tiles kept as they are */ }
  return res;
}
