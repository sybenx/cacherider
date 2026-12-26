// Boot, the hash router, and the pieces every screen shares: the tab bar, the
// desktop header, the location sheet, the minute tick.
import { D, load, BASE, pref, loadAlerts, loadPlaces, loadPool, A, distance, familyOf, familyNow, family } from './data.js';
import { now, is24, set24, isKm, setKm, clock, dayFrom, MON_SHORT } from './time.js';
import { html, icon } from './ui.js';
import { loadGrid , loadElevation, loadWalks, loadWalkNet, spotKey } from './geo.js';
import { WIDE_MQ, isWide } from './wide.js';
import * as home from './views/home.js';
import * as stopView from './views/stop.js';
import * as hub from './views/hub.js';
import * as about from './views/about.js';
import * as testView from './views/test.js';
import * as ustop from './views/ustop.js';
import * as uroute from './views/uroute.js';
import * as routesView from './views/routes.js';
import * as go from './views/go.js';
import * as pumpkin from './views/pumpkin.js';
import { dress } from './holiday.js';
import { loadUSU, setWanted, onLive, U } from './usu.js';
import { setRtWanted, onRt } from './rt.js';

const side = document.getElementById('side');
const body = document.getElementById('body');
const TABS = [
  { href: '#/', label: 'Stops', icon: 'stops', match: h => !stopOfMap && /^#\/(stop|search|about|test|usu|go|routes|$)/.test(h) && !seasonOwns(h) },
  { href: '#/map', label: 'Map', icon: 'map', match: h => stopOfMap || h.startsWith('#/map') },
  { href: '#/hub', label: 'Transit Center', icon: 'hub', match: h => h.startsWith('#/hub') },
];
// A tab for the season's own: the Pumpkin Walk's while its shuttle has a night still to come (views/pumpkin.js), gone
// by itself after the last, its page still there at its address.
const SEASON_TABS = [
  // its own directions too (its 'How to get to Greenville'): they lit Stops, the rider seemingly off the Pumpkin Walk
  { href: '#/pumpkin', label: 'Pumpkin Walk', icon: 'pumpkin', match: h => h.startsWith('#/pumpkin') || pumpkin.directionsTo(h), on: () => pumpkin.pumpkinOn() },
];
/** An address a season's tab, while it's up, has for its own: not Stops' then. */
const seasonOwns = h => SEASON_TABS.some(t => { try { return t.on() && t.match(h); } catch { return false; } });
const tabsNow = () => D ? [...TABS, ...SEASON_TABS.filter(t => { try { return t.on(); } catch { return false; } })] : TABS;

export const app = {
  installPrompt: null,  // Chrome's deferred beforeinstallprompt, when it offers one
  editSaved: false,     // the home screen's saved list in edit mode
  geo: null,            // { lat, lon, at } once the rider has shared their position
  mapMod: null,         // the map module, once loaded
  route: null,          // current { name, params }
};

function renderTabs() {
  const h = location.hash || '#/';
  // A tap on the Map tab (or, wider, the Map link at the top) while already on the map puts it back to the whole of Logan: the phone's habit for a
  // tab tapped twice. (Set once: the tabs are redrawn on every page.)
  if (!renderTabs.wired) {
    renderTabs.wired = true;
    // The Map tab from the Transit Center, which is the map too, goes back to the map as it was before the Center:
    // the Center's close-up and its turn put away, a tab's place kept. A second tap is the reset.
    const again = e => {
      const a = e.target.closest('a[href="#/map"]'), h = location.hash || '';
      // With a fix, from another tab it's the near view (the reset), not the place the tab was left: done once the
      // Map tab is drawn. Not from the Center, which is the map too: back to the map as it was before it.
      if (a && app.geo && app.mapMod && !h.startsWith('#/map') && !h.startsWith('#/hub')) { app.mapMod.resetView(app, true); return; }
      if (!a || !(h.startsWith('#/map') || h.startsWith('#/hub')) || !app.mapMod) return;
      e.preventDefault();
      if (h.startsWith('#/hub')) { app.mapMod.leaveHub(); location.hash = '#/map'; return; }   // once the Map tab is drawn
      // A wide screen's Map link again is the link: the near view and the town are the map's own buttons there.
      if (isDesktop()) { if (h !== '#/map') location.hash = '#/map'; return; }
      if (h !== '#/map') history.replaceState(history.state, '', '#/map');
      app.mapMod.resetView(app);
    };
    for (const id of ['tabs', 'topnav']) document.getElementById(id).addEventListener('click', again);
    // The Transit Center tab tapped at the Center: the Center framed again, however far the map has been moved.
    const hubAgain = e => {
      if (!e.target.closest('a[href="#/hub"]') || !(location.hash || '').startsWith('#/hub') || !app.mapMod) return;
      e.preventDefault();
      if (location.hash !== '#/hub') location.hash = '#/hub';   // a route picked on the board: the whole board again
      if (!isDesktop()) app.mapMod.hubAgain(app);   // a wide screen's link again is only the link
    };
    for (const id of ['tabs', 'topnav']) document.getElementById(id).addEventListener('click', hubAgain);
    // The Pumpkin Walk's tab tapped on its page: the page as it opens, its map framed again (a phone's card raised to
    // the walk, the page beside the map at its top).
    const pumpkinAgain = e => {
      if (!e.target.closest('a[href="#/pumpkin"]') || !(location.hash || '').startsWith('#/pumpkin') || !app.mapMod) return;
      e.preventDefault();
      app.mapMod.pumpkinAgain();
      const side = document.getElementById('side'); if (side) side.scrollTop = 0;
      if (location.hash !== '#/pumpkin') location.hash = '#/pumpkin'; else render();
    };
    for (const id of ['tabs', 'topnav']) document.getElementById(id).addEventListener('click', pumpkinAgain);
    // The same for the home page beside the map: the wordmark (or the Stops link) tapped while already home.
    // The home view back, the same each time: not the Map tab's second tap, which turns between the town and the near
    // view (tapped over and over, the map flipped between the two).
    const home = e => {
      if (!['', '#', '#/'].includes(location.hash) || !app.mapMod || !isDesktop()) return;
      e.preventDefault();
      app.mapMod.resetView(app, false, null, false, true);
    };
    document.querySelector('.wordmark').addEventListener('click', home);
    document.getElementById('topnav').addEventListener('click', e => { if (e.target.closest('a[href="#/"]')) home(e); });
  }
  for (const id of ['tabs', 'topnav']) {
    document.getElementById(id).innerHTML = tabsNow().map(t => html`<a href="${t.href}" ${t.match(h) ? html.raw('aria-current="page"') : ''}>${icon(t.icon, id === 'tabs' ? 22 : 18)}${t.label}</a>`).join('');
  }
}

/** A piece of the address as written: a link cut short mid-escape (%E0) is read as it stands, not thrown on. */
const dec = s => { try { return decodeURIComponent(s); } catch { return s; } };
let lastHash = null, stopOfMap = false;   // the address drawn last (the next new entry's `prev`); a stop up as the map's sheet
let lastPrev = null, lastAt = -1;         // that entry's own `prev`, and its place in the history where the browser says (the Navigation API)

function parse() {
  const h = (location.hash || '#/').slice(1);
  const [path, qs] = h.split('?');
  const seg = path.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  return { seg, q, path };
}

export const isDesktop = isWide;
/** The files past the timetable (search's, the shuttle's, POOL's, walks'), in: the map waits for them. */
let extrasReady = false, extras = null;
/** Wide enough for a page to take the whole width, in columns (the Transit Center). */

async function ensureMap() {
  if (!app.mapMod) app.mapMod = await import('./views/map.js');
  return app.mapMod;
}

/** On a sheet page, a swipe down from the top follows the finger, then goes back to the map's card or springs
 *  home. Claimed on the first move only at the top of the page with the finger heading down, like the map card. */
function wireSheet() {
  let y0 = null, x0 = 0, t0 = 0, claimed = false;
  side.addEventListener('touchstart', e => {
    if (side.dataset.sheet !== '1' || e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = e.timeStamp; claimed = false;
  }, { passive: true });
  side.addEventListener('touchmove', e => {
    if (y0 === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    if (!claimed) {
      if (side.scrollTop > 0 || dy <= 0 || Math.abs(dx) > Math.abs(dy)) { y0 = null; return; }
      claimed = true; side.classList.remove('sheet-in');
    }
    e.preventDefault();
    side.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = e => {
    if (y0 === null) return;
    const dy = (e.changedTouches[0] ? e.changedTouches[0].clientY : y0) - y0, dt = e.timeStamp - t0;
    y0 = null;
    if (!claimed) return;
    side.classList.add('sheet-in');
    if (dy > 70 || (dy > 24 && dy / Math.max(dt, 1) > 0.5)) {
      side.style.transform = 'translateY(100%)';
      const back = () => { side.classList.remove('sheet-in'); side.style.transform = ''; history.back(); };
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) back(); else setTimeout(back, 260);
    } else {
      side.style.transform = '';
      side.addEventListener('transitionend', () => side.classList.remove('sheet-in'), { once: true });
    }
  };
  side.addEventListener('touchend', end); side.addEventListener('touchcancel', end);
}

/** Beside the map on a tablet or wider, a page came in from the left: a swipe left follows the finger and sends it
 *  back there, to wherever the rider was, or springs home. Not the tabs' own pages (Stops, the Transit Center),
 *  which have nowhere to go back to. Claimed on the first move only when it's sideways and leftward, and not on the
 *  small map or anything else that drags or scrolls sideways. */
function wireSwipeBack() {
  let x0 = null, y0 = 0, t0 = 0, claimed = false;
  side.addEventListener('touchstart', e => {
    x0 = null;
    if (!isDesktop() || !app.route || ['home', 'hub', 'map'].includes(app.route.name) || e.touches.length !== 1) return;
    if (e.target.closest('.maplibregl-map, input, .hours')) return;
    for (let el = e.target; el && el !== side; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = e.timeStamp; claimed = false;
  }, { passive: true });
  side.addEventListener('touchmove', e => {
    if (x0 === null || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (!claimed) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dx >= 0 || Math.abs(dy) > Math.abs(dx)) { x0 = null; return; }
      claimed = true; side.style.transition = 'none';
    }
    e.preventDefault();
    side.style.transform = `translateX(${Math.min(0, dx)}px)`;
  }, { passive: false });
  const end = e => {
    if (x0 === null) return;
    const dx = (e.changedTouches[0] ? e.changedTouches[0].clientX : x0) - x0, dt = e.timeStamp - t0;
    x0 = null;
    if (!claimed) return;
    side.style.transition = ''; side.style.transform = '';
    // Far enough: the page it goes back to is simply there. Not far enough: the panel is back where it was.
    // Back only to a page of the app's own (each entry knows the one before it, render() below): opened from a search
    // or a link in a chat, the tab's history goes on past the app, and the swipe left it for the page before.
    if (-dx > side.offsetWidth * 0.3 || (-dx > 30 && -dx / Math.max(dt, 1) > 0.5)) { if (history.state && history.state.prev) history.back(); else location.hash = '#/'; }
  };
  side.addEventListener('touchend', end); side.addEventListener('touchcancel', end);
}

/** Make a drawn page match new markup in place, changing only what differs: text that changed, an attribute that
 *  changed, a row added or gone. Nodes match by position, which holds for a page redrawn from the same template.
 *  The small map's slot keeps its children (the map lives there, put in by the map module). */
export function morph(el, markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup;
  sync(el, tpl.content);
}
function sync(a, b) {
  const ac = [...a.childNodes], bc = [...b.childNodes];
  for (let i = 0; i < Math.max(ac.length, bc.length); i++) {
    const x = ac[i], y = bc[i];
    if (!y) { x.remove(); continue; }
    if (!x) { a.appendChild(y); continue; }
    if (x.nodeType !== y.nodeType || (x.nodeType === 1 && x.tagName !== y.tagName)) { x.replaceWith(y); continue; }
    if (x.nodeType !== 1) { if (x.data !== y.data) x.data = y.data; continue; }
    // The box with the focus not even its attributes: a value the markup sets is the box's until it's typed in (a time
    // being picked on the directions page).
    if ((x.tagName === 'INPUT' || x.tagName === 'TEXTAREA') && x === document.activeElement) continue;
    // A fold the rider opened (<details>) stays open: the markup never says so.
    for (const at of [...x.attributes]) if (!y.hasAttribute(at.name) && !(x.tagName === 'DETAILS' && at.name === 'open')) x.removeAttribute(at.name);
    for (const at of y.attributes) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
    if (x.tagName === 'INPUT' || x.tagName === 'TEXTAREA') continue;   // a box being typed in is left be
    sync(x, y);
  }
}

export async function render(tick = false) {
  // The route page is the map's now: an old address lands there, in place of itself in the history.
  if (/^#\/route\//.test(location.hash)) history.replaceState(history.state, '', location.hash.replace(/^#\/route\//, '#/map/route/'));
  // Each entry in the history knows the address before it, stamped the first time it's drawn: a sheet put away steps
  // Back to the map it came from (ui.js closeTo) instead of adding the map again.
  // An address put in place of the one drawn last (location.replace, which leaves no state) is the same step, and keeps
  // that one's: stamped with the address it replaced, a second stop tapped on the map and its sheet swiped away left
  // the map twice in the history, the first Back doing nothing. In place is told by the entry's index where the browser
  // has one; ui.js replaceTo keeps the state everywhere.
  const at = window.navigation && navigation.currentEntry ? navigation.currentEntry.index : -1;
  if (!history.state || !('prev' in history.state)) history.replaceState({ prev: at >= 0 && at === lastAt ? lastPrev : lastHash }, '');
  lastHash = location.hash || '#/'; lastPrev = history.state.prev; lastAt = at;
  const { seg, q } = parse();
  // A stop opened from the map on a phone is the map with the stop as its sheet: the Map tab lit while it's up, not
  // Stops (from the Stops tab's list, Stops).
  const pageNow = (seg[0] === 'stop' || seg[0] === 'usu') && !isDesktop();
  stopOfMap = pageNow && !!app.route && (app.route.name === 'map' || (stopOfMap && (app.route.name === 'stop' || app.route.name === 'usu')));
  renderTabs();
  // A route on a wide screen is a page beside the map, as a stop is; on a phone, the Map tab with its stops as the card.
  const clockNow = now();
  // A route by its number where the timetable splits it in halves ('#/map/route/16', a badge's or a tile's): the half on
  // the road now or next, at the stop it was opened from one that calls there. Each half's own address stays its own.
  const halfOf = (short, at) => { const fam = D.routeByShort[short] === undefined ? familyOf(short) : []; return fam.length ? D.routes[familyNow(fam[0], clockNow, D.stopById[at])].short : short; };
  const routeArgs = seg[0] === 'map' && seg[1] === 'route' ? { short: halfOf(dec(seg[2] || ''), seg[4]), dir: seg[3], at: seg[4], full: q.all === '1', bus: q.bus, every: q.every === '1', day: q.day === '1' ? true : q.day === '0' ? false : null, on: q.on || '' } : null;
  // The Transit Center on a phone is the map too, at the Center, the board its card; on a wide screen a page beside it.
  const hubMap = seg[0] === 'hub' && !isDesktop();
  // Directions: on a wide screen the page beside the map, the way drawn there.
  const goArgs = seg[0] === 'go' ? { to: seg[1], from: seg[2] === 'at' ? undefined : seg[2], at: seg[2] === 'at' && seg[3] ? { lat: +seg[3].split(',')[0], lon: +seg[3].split(',')[1], label: dec(seg[4] || '') } : null } : null;
  // Directions are the map: on a phone, whenever there's a way to draw, the map with it drawn and the ways as its card.
  // Before a start is chosen, or with no way by bus, the page as it is.
  const goJ = goArgs && goArgs.to !== '-' && !isDesktop() ? go.journey({ ...goArgs, t: q.t }, q.plan, clockNow) : null;
  const goMap = !!goJ;
  const name = routeArgs && isDesktop() ? 'route' : hubMap || goMap ? 'map' : seg[0] || 'home';
  let view;
  try {
    if (name === 'home') view = home.render({ q: q.q || '', page: 'home' }, clockNow);
    else if (name === 'search') view = home.render({ q: q.q || '', page: 'search', pick: q.for || '', from: q.from || '' }, clockNow);
    else if (name === 'go') view = go.render({ ...goArgs, plan: q.plan, t: q.t }, clockNow);
    else if (name === 'stop') view = stopView.render({ id: seg[1], full: seg[2] === 'all', run: q.run, on: q.on }, clockNow);
    else if (name === 'hub') view = hub.render({ bay: seg[1], day: q.day === '1' ? '' : null, on: q.on }, clockNow);
    else if (name === 'route') view = (await ensureMap()).routePage(routeArgs, clockNow);
    else if (name === 'about') view = about.render({ section: seg[1] }, clockNow);
    else if (name === 'test') view = testView.render();
    else if (name === 'routes') view = routesView.render({}, clockNow);
    else if (name === 'pumpkin') view = pumpkin.render({}, clockNow);
    else if (name === 'usu' && seg[1] === 'route') view = uroute.render({ id: seg[2] }, clockNow);
    else if (name === 'usu') view = ustop.render({ id: seg[1] }, clockNow);
    else if (name === 'map') view = null;
    else view = home.render({}, clockNow);
  } catch (e) {
    console.error(e);
    // The page that broke has a way out: the error's own words are the console's, and no use to a rider. No way home
    // from home itself.
    view = { html: html`<div class="empty"><h2>This page didn't load</h2><button class="btn btn-primary" type="button" onclick="location.reload()">Reload</button>${name === 'home' ? '' : html`<a class="btn btn-secondary" href="#/">Go to the home page</a>`}</div>` };
  }
  // A stop page reached from the Map tab on a phone is a sheet over the map: a swipe down at its top sends it back. The mark survives the minute's redraws of the same page.
  // a stop, a shuttle stop, a shuttle route; and the Pumpkin Walk's, on a phone the map of the walk with the page its card
  const isPage = name === 'stop' || name === 'usu' || name === 'pumpkin';
  // A stop on a phone or a portrait tablet is the map with the page as its sheet, as a route and the Transit Center
  // are: the address stays the stop's (#/stop/…, #/usu/…), so links, bookmarks and the offline shell are as ever.
  const stopMap = isPage && !isDesktop() && !!view && !!view.mount;
  const fromMap = !!app.route && app.route.name === 'map' && isPage && !isDesktop();
  app.route = { name, seg, q };
  syncHeader(name, q);
  const mapOpen = name === 'map' || stopMap;
  setWanted(!!(view && view.live) || mapOpen || (isDesktop() && !!U) || (name === 'search' && !!U) || (name === 'home' && !!U) || (name === 'go' && !!U));   // directions: the shuttle is in the planner
  setRtWanted(mapOpen || isDesktop() || ['home', 'search', 'stop', 'hub', 'route', 'go', 'pumpkin'].includes(name));
  body.classList.toggle('map-open', mapOpen);
  body.classList.toggle('pk-on', name === 'pumpkin');   // the Pumpkin Walk's vine under the map's search (views/pumpkin.js), while it's up
  dress(clockNow);   // the season's dressing: Thanksgiving's garland, Christmas's lights (holiday.js), by the date
  if (view && !stopMap) {
    // A page is the same page across its own picks (the Transit Center's routes): `view.key` says so, and the
    // rider's place is kept.
    const key = view.key || name + (seg[1] || '');
    const same = side.dataset.view === key;
    const keepScroll = (tick || view.keepScroll) && same;
    // The same page again with nothing changed (the feed's poll, most of the time): left alone, so nothing blinks.
    const markup = String(view.html), unchanged = tick && same && side.lastHtml === markup;
    const y = side.scrollTop;
    if (!unchanged && same && side.lastHtml) {
      // The same page, redrawn for the minute or the feed: only what differs is touched, so the small map, the
      // compass, the scroll and everything else on screen stay exactly as they were, and nothing blinks.
      morph(side, markup); side.lastHtml = markup;
    } else if (!unchanged) {
      side.innerHTML = markup; side.lastHtml = markup;
    }
    side.dataset.view = key;
    side.dataset.sheet = fromMap || (same && isPage && side.dataset.sheet === '1') ? '1' : '';
    // Written only when it has to move: setting it, even to where it is, stops a phone's fling dead, and the feed
    // redraws a live page every few seconds.
    if (!keepScroll) { if (side.scrollTop) side.scrollTop = 0; } else if (side.scrollTop !== y) side.scrollTop = y;
    // A page that names a part of itself to open at (anchor) lands on it, the first time only: a tick keeps the rider's place.
    if (!keepScroll && view.anchor) { const a = side.querySelector('#' + view.anchor); if (a) a.scrollIntoView({ block: view.anchorBlock || 'start' }); }
    runSheetOf(view);
    if (!unchanged) view.mount && view.mount(side, app);
  } else runSheetOf(view);   // a stop as the map's sheet: its run sheet here too, before the sheet's mount wires it
  // The map is drawn for the Map tab (a phone's stop and its run are the map with a sheet) and beside a wide screen's pages,
  // once the shuttle, places and the rest it draws are in: beside a first page drawn without them, a moment after it.
  // A phone's map page asked for in the moment before they're in (the home page's stop tapped at once) waits for them.
  if (mapOpen && !extrasReady && extras) await extras;
  if ((mapOpen || isDesktop()) && extrasReady) {
    const m = await ensureMap();
    dress(clockNow);   // the map's, once it's there
    const at = name === 'map' && seg[1] === 'at' && seg[2] ? { lat: +seg[2].split(',')[0], lon: +seg[2].split(',')[1], label: dec(seg[3] || ''), road: q.road ? q.road.split(',').map(dec) : null } : null;
    const mapU = name === 'map' && seg[1] === 'usu', mapR = name === 'map' && seg[1] === 'route', mapUR = name === 'map' && seg[1] === 'uroute', mapA = name === 'map' && seg[1] === 'alert', mapB = name === 'map' && seg[1] === 'bus';
    const from = name === 'map' && seg[1] === 'from' ? seg[2] || null : null;   // the map asked where the rider will start from, for directions to this stop
    const to = name === 'map' && seg[1] === 'to' ? seg[2] || null : null;   // or where they're going, for directions from this spot
    const me = name === 'map' && seg[1] === 'me';   // or where the rider is, with no location to be had
    // The Pumpkin Walk's page beside a wide screen's map: its route drawn there, as a route's own page draws it.
    const pkRi = name === 'pumpkin' ? pumpkin.pumpkinRoute() : -1;
    const seasonRoute = pkRi >= 0 ? { short: D.routes[pkRi].short } : null;
    m.show({
      stopId: name === 'map' && !hubMap && !goMap && !at && !from && !mapU && !mapR && !mapUR && !mapA && !mapB && seg[1] !== 'to' && seg[1] !== 'from' && !me ? seg[1] : name === 'stop' ? seg[1] : null, from, to, me,
      uRoute: mapUR ? seg[2] : name === 'usu' && seg[1] === 'route' ? seg[2] : null,
      ustopId: mapU ? seg[2] : name === 'usu' && seg[1] !== 'route' ? seg[1] : null,
      campus: mapU && !seg[2],   // the home page's shuttle line: campus, its loops drawn
      routeShort: routeArgs ? routeArgs.short : seasonRoute ? seasonRoute.short : null, routeArgs: routeArgs || seasonRoute,
      alertId: mapA ? seg[2] : null, alertTap: mapA && q.tap === '1', run: view && view.run, at, focus: name === 'map' || name === 'stop' || name === 'usu' || name === 'route' || name === 'pumpkin', hub: seg[0] === 'hub', hubPick: seg[0] === 'hub' ? seg[1] || null : null, hubDay: seg[0] === 'hub' && q.day === '1' ? '' : null, hubOnDay: q.on || null, tick,
      bus: routeArgs ? routeArgs.bus || null : null,   // a route's bus, from its row or a bus card: ringed on the map
      busId: mapB && seg[2] ? dec(seg[2]) : null,   // a bus from the Transit Center's board: it, on its way in
      busTap: mapB && q.tap === '1',   // or tapped on the map: its card, the map left where it is
      // Beside a wide screen's directions, the map picks the other end with a click: where from, for directions to a
      // stop or spot; where to, for directions from a spot.
      goPick: isDesktop() && name === 'go' && goArgs && goArgs.to ? goArgs.to !== '-' ? { for: goArgs.to } : goArgs.at ? { to: spotKey(goArgs.at.lat, goArgs.at.lon, goArgs.at.label) } : null : null,
      journey: goMap ? goJ : view && view.journey || null,   // a way from the directions page, drawn
      // A search in the panel beside the map: its first few stops ringed on the map, and its places' spots.
      searchMarks: isDesktop() && name === 'search' && q.q ? searchMarksOf(side) : null,
      page: stopMap ? { key: [name, seg[1], seg[2]].filter(Boolean).join('/'), html: String(view.html), mount: view.mount, raise: view.raise } : null,   // a stop's page, the map's sheet
    }, app, clockNow);
  }
  if (!(mapOpen || isDesktop()) && app.mapMod && app.mapMod.away) app.mapMod.away();   // the map behind a phone's page: its next address is new to it
  document.title = (view && view.title ? view.title + ' · ' : '') + 'Cache Rider';
}

/** The stops and places a search's results start with, as the panel lists them. */
function searchMarksOf(el) {
  const stops = [...new Set([...el.querySelectorAll('a[href^="#/stop/"]')].map(a => a.getAttribute('href').slice(7).split(/[/?]/)[0]))].slice(0, 6);
  const spots = [...el.querySelectorAll('a[href^="#/map/at/"]')].slice(0, 3).map(a => { const [lat, lon] = a.getAttribute('href').split('/')[3].split(','); return { lat: +lat, lon: +lon }; });
  return { stops, spots };
}
/** A run's sheet over the page (a phone's stop): over the map, its list kept where it was scrolled. Redrawn in place,
 *  and not at all when nothing changed: replaced whole, its list lost the finger scrolling it every time the feed came in. */
function runSheetOf(view) {
  let rs = document.getElementById('runsheet');
  if (view && view.sheet) {
    if (!rs) { rs = document.createElement('div'); rs.id = 'runsheet'; body.appendChild(rs); }
    if (rs.lastHtml !== view.sheet) { if (rs.lastHtml) morph(rs, view.sheet); else rs.innerHTML = view.sheet; rs.lastHtml = view.sheet; }
  } else if (rs) rs.remove();
}

// ---- location: asked for in words first, then of the browser
/** How to let location through once it's been refused, as far as the browser can be told: a browser that was told no
 *  doesn't ask again by itself. An iPhone keeps it in its Settings, under the browser's name; Safari on a Mac in its
 *  own; the rest behind the icon beside the address, which the app on a home screen hasn't got. */
function howToAllow() {
  const ua = navigator.userAgent, tap = navigator.maxTouchPoints ? 'tap' : 'click';
  if (isIOS()) {
    const it = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : 'Safari Websites';
    return `In the Settings app, open Privacy & Security, Location Services, ${it}, and choose While Using the App. Then close Cache Rider and open it again.`;
  }
  if (standalone() || inPlayApp()) return `Open cacherider.com in your browser, ${tap} the icon beside the web address and allow location. Then come back and try again.`;
  if (/Macintosh/.test(ua) && /Version\/[\d.]+ Safari/.test(ua)) return 'In Safari’s Settings, open Websites, then Location, and allow cacherider.com. Then try again.';
  return `${cap(tap)} the icon beside the web address and allow location. Then try again.`;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export function askLocation(onDone) {
  const blocked = pref('near') === 'blocked';
  const sheet = document.createElement('div');
  sheet.innerHTML = html`<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true">
    <div class="grip"></div>
    <div class="title">${icon(blocked ? 'ban' : 'near', 26)}<h2>${blocked ? 'Location is blocked' : 'Use your location?'}</h2></div>
    ${blocked
      ? html`<p>${howToAllow()}</p>`
      : html`<p>It finds the stops near you. Your browser will ask first.</p>`}
    <button class="btn btn-primary btn-lg blueprint" data-act="go"><i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>${blocked ? 'Try again' : 'Use my location'}</button>
    <button class="btn btn-secondary btn-lg" data-act="pick">Pick a spot on the map</button>
    <button class="btn btn-secondary btn-lg" data-act="no">Not now</button>
  </div>`;
  const close = () => sheet.remove();
  sheet.querySelector('.scrim').onclick = close;
  sheet.querySelector('[data-act=no]').onclick = close;
  sheet.querySelector('[data-act=pick]').onclick = () => { close(); location.hash = '#/map/me'; };   // a desk, a tablet without GPS: say where on the map
  sheet.querySelector('[data-act=go]').onclick = () => { close(); locate(onDone); };
  body.appendChild(sheet);
}

export function locate(onDone, fresh = false) {
  if (!navigator.geolocation) { pref('near', 'blocked'); onDone && onDone(null); return; }
  let precise = false, answered = false;
  const take = (p, fine) => {
    // The fix's own time, not when it came: a phone without Google's location service (GrapheneOS, in Vanadium) can
    // answer with its last GPS fix, hours old, and indoors find no newer one. It's still the best there is, so it's
    // used, but marked (stale, over 10 min), and said where it's shown: 'Nearest as of 8:14 AM'. Throwing it away left
    // no location at all. A time that can't be right (none, or ahead of the clock) is taken as now.
    const t = p.timestamp > 1.5e12 && p.timestamp < Date.now() + 60000 ? p.timestamp : Date.now();
    if (app.geo && !app.geo.stale && !app.geo.picked && t < app.geo.at) return true;   // older than the one we have: keep ours (a spot picked gives way to any fix asked for)
    const g = { lat: p.coords.latitude, lon: p.coords.longitude, at: t, acc: p.coords.accuracy, stale: Date.now() - t > 600000 };
    const moved = !app.geo || distance(app.geo.lat, app.geo.lon, g.lat, g.lon) > 30;
    app.geo = g;
    pref('near', 'on');
    pref('lastgeo', JSON.stringify({ lat: g.lat, lon: g.lon, at: g.at, acc: g.acc }));   // on this phone only: the next open starts here
    if (!answered) { answered = true; onDone && onDone(g); }
    if (moved || !fine) render();   // the GPS's fix redraws only where it moves the rider: a page doesn't reshuffle for nothing
    return true;
  };
  // Refused: location off, and the sheet that says how to allow it. Not found (the GPS timing out indoors, or only a
  // stale fix): location stays on, to be tried again, and a place more than 10 minutes old isn't shown as where they
  // are. A timeout had turned it off, and it was never looked for again till a tap.
  const fail = err => {
    if (answered) return;   // the rough fix stands
    const denied = err.code === err.PERMISSION_DENIED;
    // A spot picked on the map stands whatever the browser says: Near me asked and refused, it's still the rider's place.
    if (app.geo && app.geo.picked) { if (denied) askLocation(null); else onDone && onDone(app.geo); return; }
    if (denied) { pref('near', 'blocked'); app.geo = null; }
    else if (app.geo && Date.now() - app.geo.at > 600000 && !app.geo.stale) { app.geo = { ...app.geo, stale: true }; render(); }   // kept, said as old
    onDone && onDone(denied ? null : app.geo);
    if (denied) askLocation(onDone);
  };
  // Where the rider roughly is, at once: the phone's last fix or the network's, good to a block, so the stops near
  // them show now, not after the GPS has warmed up (seconds, on a phone opened after a while). Only for the page's own
  // sorting: a way asked for from here (onDone) waits for the GPS.
  if (!onDone) navigator.geolocation.getCurrentPosition(p => { if (!precise) take(p, false); }, () => { /* the GPS's, then */ }, { enableHighAccuracy: false, maximumAge: 600000, timeout: 4000 });
  // Asked afresh (a tap on the map's button): the GPS's own fix now, not one up to a minute old.
  navigator.geolocation.getCurrentPosition(p => { precise = true; take(p, true); }, fail, { enableHighAccuracy: true, maximumAge: fresh ? 0 : 60000, timeout: 15000 });
}

/** Near me: silent when the browser already allows it, the explaining sheet only when the browser is about to ask. */
export async function nearMe(onDone, fresh = false) {
  // A spot picked on the map is where the rider is, however long ago, till they ask for their location (fresh: Near
  // me): kept between visits, not dropped or swapped for the browser's guess at a desk.
  const picked = app.geo && app.geo.picked;
  if (picked && !fresh) { onDone && onDone(app.geo); return; }
  // A fix from the last two minutes is where the rider is: no browser call, so no prompt.
  const have = !picked && app.geo && Date.now() - app.geo.at < 120000 ? app.geo : null;
  if (have && !fresh) { onDone && onDone(have); return; }
  // Asked afresh (the map's button, a way from where you are): the kept fix at once, where there is one, and the
  // phone asked for its own now; that one again, where it's somewhere else. A tap on the button is a question
  // about now, not two minutes ago (a rider walking, or a spot picked on the map earlier).
  if (have && onDone) { onDone(have); const first = onDone; onDone = g => { if (g && distance(have.lat, have.lon, g.lat, g.lon) > 30) first(g); }; }
  // Allowed before: straight to the browser, without our explaining sheet. (Firefox answers 'prompt' for a
  // permission it has given unless the rider ticked Remember, so its answer isn't trusted here.)
  if (pref('near') === 'on') return locate(onDone, fresh);
  let state = 'prompt';
  try {
    if (navigator.permissions) state = (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch { /* the browser won't say; go by what we remember */ }
  if (state === 'granted') return locate(onDone, fresh);
  if (state === 'denied') pref('near', 'blocked');
  askLocation(onDone);
}

/** 12- or 24-hour, from the About page: every time on screen follows at once. */
export function toggleClock() {
  set24(!is24());
  render();
}

/** Miles or kilometres, from the About page: every distance on screen follows at once. */
export function toggleUnits() {
  setKm(!isKm());
  render();
}

/** Near me, off: forget the fix and stop asking. */
export function nearOff() {
  app.geo = null;
  pref('near', null);
  pref('lastgeo', null);
  render();
}

/** On load, and back to the app with the fix gone stale (two minutes: a phone is mostly resumed, not opened, and the
 *  morning's fix at home was the nearest stop at noon at work), locate only when the browser says it's already
 *  allowed: never a prompt before a tap. The rough fix first, then the GPS's, as ever. */
async function autoLocate() {
  if (pref('near') !== 'on' || !navigator.permissions) return;
  if (app.geo && (app.geo.picked || Date.now() - app.geo.at < 120000)) return;   // a spot picked stands till Near me
  try {
    const st = await navigator.permissions.query({ name: 'geolocation' });
    if (st.state === 'granted') locate();
    else if (app.geo && app.geo.kept) { app.geo = null; render(); }   // no longer allowed: the kept place isn't where they are
  } catch { /* the browser won't say; wait for the tap */ }
}

// ---- install: on a phone's browser, the first ask on home, from the first visit: Add, and Chrome's own prompt where
// there is one, the steps where there isn't. Elsewhere (a computer's Chrome) the card waits at the foot of home until a
// rider has saved a stop. Never in the Play app, never once it's on the home screen, never in an app's own browser that
// can't add to one.
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => !/Android/i.test(navigator.userAgent) && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));   // an iPad says it's a Mac with a touchscreen
/** The Play app opens the site with its own name as the referrer, on the page it opens only: kept for the visit. */
const inPlayApp = () => {
  try { if (document.referrer.startsWith('android-app://')) sessionStorage.setItem('cr-twa', '1'); return sessionStorage.getItem('cr-twa') === '1'; }
  catch { return document.referrer.startsWith('android-app://'); }
};
/** An Android phone's or an iPhone's own browser, the site not on its home screen: where Add to Home Screen is an ask.
 *  Not an app's browser inside Instagram or Facebook (an Android web view says '; wv)'; an iPhone one has no Safari in
 *  its name), which has no home screen to add to. */
export function phoneBrowser() {
  const ua = navigator.userAgent, android = /Android/i.test(ua);
  if (!android && !isIOS()) return false;
  if (standalone() || inPlayApp()) return false;
  if (/FBAN|FBAV|Instagram|; wv\)/.test(ua) || (!android && !/Safari\//.test(ua))) return false;
  return true;
}
/** The foot-of-home card, off a phone: Chrome's prompt, once a stop is saved (home.js). */
export function installCard() {
  if (!app.installPrompt || standalone() || pref('install') || phoneBrowser()) return '';
  return html`<div class="blueprint install" id="install-card">${html.raw('<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>')}
    <div class="who"><img class="cr" src="icons/icon.svg" alt=""><div class="col"><span class="title">Install Cache Rider</span><span class="sub">One tap from your home screen. Works offline.</span></div></div>
    <div class="acts"><button class="btn btn-ghost" data-act="no">Not now</button><button class="btn btn-primary blueprint" data-act="go">${html.raw('<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>')}${icon('install', 18)}Install</button></div></div>`;
}
/** On a phone's browser, the line atop home: one row, Not now or Add. Gone once answered either way, or once the phone
 *  says the app's on it already (the home-screen copy or the Play app: setupInstall). */
export function installTop() {
  if (!phoneBrowser() || pref('install') || app.hasApp) return '';
  return html`<div class="install-top" id="install-card">${icon('install', 20)}<span class="t">Add Cache Rider to your home screen</span>
    <button type="button" class="btn btn-ghost" data-act="no">Not now</button><button type="button" class="btn btn-primary" data-act="go">Add</button></div>`;
}
export function wireInstall(el) {
  const card = el.querySelector('#install-card');
  if (!card) return;
  card.querySelector('[data-act=no]').onclick = () => { pref('install', 'no'); card.remove(); };
  card.querySelector('[data-act=go]').onclick = async () => {
    const p = app.installPrompt;
    if (p) {
      app.installPrompt = null; card.remove();
      p.prompt();
      const r = await p.userChoice.catch(() => null);
      pref('install', r && r.outcome === 'accepted' ? 'done' : 'seen');
    } else if (card.classList.contains('install-top')) {   // no prompt to raise (Safari, Firefox): the steps. An iPhone never says it was added, so shown is answered
      pref('install', 'seen'); card.remove(); installSheet();
    }
  };
}
/** What the About page can offer: Chrome's prompt, the iPhone steps, or nothing because it's already installed. */
export function installState() {
  if (standalone()) return 'installed';
  if (app.installPrompt) return 'prompt';
  if (isIOS()) return 'ios';
  return 'none';
}

/** The steps for a browser with no install prompt a page can raise: Safari's Share, or a menu elsewhere. */
export function installSheet(ios = isIOS()) {
  const android = /Android/i.test(navigator.userAgent);
  const steps = ios
    ? [['Tap <b>Share</b> in Safari\'s toolbar', 'share'], ['Choose <b>Add to Home Screen</b>', 'plusSquare'], ['Tap <b>Add</b>, top right', 'check']]
    : android
      ? [['Open your browser\'s <b>menu</b> (⋮)', 'more'], ['Choose <b>Install</b> or <b>Add to Home screen</b>', 'plusSquare'], ['Confirm', 'check']]
      : [['Open your browser\'s <b>menu</b>', 'more'], ['Choose <b>Install Cache Rider</b> (Safari: <b>File → Add to Dock</b>)', 'plusSquare'], ['Confirm', 'check']];
  const sheet = document.createElement('div');
  sheet.className = 'ios-install';
  sheet.innerHTML = html`<div class="scrim"></div><div class="sheet blueprint" role="dialog" aria-label="Add to Home Screen">${html.raw('<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>')}
    <div class="who"><img class="cr big" src="icons/icon.svg" alt=""><div class="col"><span class="title">Keep Cache Rider on your home screen</span><span class="sub">Opens full screen on your saved stops. Works offline with the last timetable it downloaded.</span></div><button class="btn btn-ghost btn-icon" data-act="no" aria-label="Close">${icon('close', 22)}</button></div>
    <div class="steps">${html.raw(steps.map(([t, ic], i) => `<div class="step"><span class="n">${i + 1}</span><span>${t}</span><span class="ic">${icon(ic, 20).s}</span></div>`).join(''))}</div>
    <button class="btn btn-secondary btn-lg btn-block" data-act="no">Not now</button></div>`;
  const close = () => { pref('install', 'no'); sheet.remove(); };
  sheet.querySelectorAll('[data-act=no]').forEach(b => b.onclick = close);
  sheet.querySelector('.scrim').onclick = close;
  body.appendChild(sheet);
}
function setupInstall() {
  if (standalone()) return;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); app.installPrompt = e; if (app.route && app.route.name === 'home') render(); });
  window.addEventListener('appinstalled', () => { pref('install', 'done'); app.installPrompt = null; const c = document.getElementById('install-card'); if (c) c.remove(); });
  // Already on this phone, as the home-screen copy or the Play app (the manifest's related_applications): no ask.
  if (navigator.getInstalledRelatedApps && phoneBrowser()) navigator.getInstalledRelatedApps().then(a => {
    if (!a || !a.length) return;
    app.hasApp = true; const c = document.getElementById('install-card'); if (c) c.remove();
  }).catch(() => {});
}

/** The look: the phone's by default, or light or dark when the rider picks one; kept on the phone and applied in
 *  index.html before first paint. The pick is data-theme-mode (auto, light, dark); data-theme is always the look
 *  showing, light or dark, the device's when the pick is auto, so the stylesheet has one dark scope. The toggle steps phone → light → dark → phone, and wears the sun-and-moon, the
 *  sun or the moon to say which it's on. */
export const themeMode = () => document.documentElement.dataset.themeMode || 'auto';
const THEME = { auto: ['sunmoon', 'Matches this device'], light: ['sun', 'Light'], dark: ['moon', 'Dark'] };
export function cycleTheme() {
  const next = { auto: 'light', light: 'dark', dark: 'auto' }[themeMode()];
  document.documentElement.dataset.themeMode = next;
  pref('theme', next === 'auto' ? null : next);
  if (window.crTheme) window.crTheme();   // index.html's: data-theme and the browser's bar colour
  window.dispatchEvent(new Event('themechange'));
  paintThemeButtons();
}
export function themeButton(id) {
  const [ic, label] = THEME[themeMode()];
  return html`<button class="btn btn-secondary themebtn" id="${id}" type="button" title="${label}">${icon(ic, 20)}<span>${label}</span></button>`;
}
function paintThemeButtons() {
  const [ic, label] = THEME[themeMode()];
  for (const b of document.querySelectorAll('.themebtn')) { b.innerHTML = icon(ic, 20).s + '<span>' + label + '</span>'; b.title = label; }
}

function wireHeader() {
  const form = document.getElementById('topsearch');
  form.querySelector('.lead').innerHTML = icon('search', 20).s;
  const input = form.querySelector('input');
  // On the Map tab the header's box searches the map, results over it, as the phone's map bar does.
  const onMap = () => app.route && app.route.name === 'map' && app.mapMod;
  // Off it, the one search on a wide screen: its results live in the panel as it's typed in (the panel's own boxes are
  // hidden), no Enter needed. The first keystroke off the search page is a step in the history, so Back and a
  // cleared box go back to where it was; the rest replace it.
  let t;
  input.addEventListener('input', () => {
    if (onMap()) return app.mapMod.mapSearch(input.value);
    if (!isDesktop()) return;
    clearTimeout(t); const was = location.hash; t = setTimeout(() => { if (location.hash === was) panelSearch(input.value); }, 250);   // a result tapped meanwhile is where the rider went
  });
  input.addEventListener('focus', () => { if (onMap() && input.value.trim()) app.mapMod.mapSearch(input.value); });
  form.onsubmit = e => { e.preventDefault(); if (onMap()) return; clearTimeout(t); panelSearch(input.value); };
  // Following the phone, a change of its look reaches the maps too.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (themeMode() === 'auto') window.dispatchEvent(new Event('themechange')); });
}
let searchFrom = null;   // where the header's search was started from, off the search page
function panelSearch(v) {
  const q = v.trim(), { seg, q: params } = parse(), onSearch = seg[0] === 'search';
  // Picking one end of a journey on the search page: the pick goes on with whatever's typed.
  const keep = onSearch ? ['for', 'from'].filter(k => params[k]).map(k => k + '=' + encodeURIComponent(params[k])).join('&') : '';
  const target = q ? '#/search?q=' + encodeURIComponent(q) + (keep ? '&' + keep : '') : keep ? '#/search?' + keep : null;
  if (!target) {   // cleared: back to where it was started from
    if (onSearch && searchFrom !== null) { searchFrom = null; history.back(); } else if (onSearch) location.hash = '#/';
    return;
  }
  if (!onSearch) { searchFrom = location.hash || '#/'; location.hash = target; return; }
  if (location.hash !== target) { history.replaceState(history.state, '', target); window.dispatchEvent(new HashChangeEvent('hashchange')); }
}
/** The header's box on a wide screen follows the page: the search's words on the search page (arriving there, the box
 *  is where to type), empty on any other but the Map tab's, which keeps its own. Not while it's being typed in. */
let syncedName = null;
function syncHeader(name, q) {
  const input = document.querySelector('#topsearch input');
  if (!input || !isDesktop()) return;
  if (name !== 'search') searchFrom = name === 'map' ? searchFrom : null;
  const moved = name !== syncedName;
  syncedName = name;
  if (document.activeElement === input && (name === 'search' || !moved)) return;   // being typed in
  if (name === 'search') { input.value = q.q || ''; if (!q.q) input.focus({ preventScroll: true }); }
  else if (name !== 'map') input.value = '';
}

/** Whether the first page answers from the timetable alone, the rest coming after it: the home page, and beside a wide
 *  screen's map a stop and the Transit Center too (the map waits for the rest instead). A phone's stop and the
 *  Center are the map with a sheet, and search, directions and the shuttle need the rest to say anything. */
function lightFirst() {
  const h = location.hash || '#/';
  return ['#', '#/'].includes(h) || isDesktop() && /^#\/(stop\/|hub(\/|\?|$))/.test(h);
}

/** On a desktop, the panel's badges and stop rows under the pointer lit on the map beside it: a route's badge its line, a
 *  shuttle's chip its loop, a stop's row the stop and its routes. The map's own lines light their badges back (map.js). */
function wireHover() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  let last = null;
  const over = e => {
    if (!isDesktop() || !app.mapMod) return;
    const b = e.target.closest('[data-r], [data-u], a.stoprow[href^="#/stop/"]');
    if (b === last) return;
    last = b;
    if (!b) return app.mapMod.hover();
    if (b.dataset.r !== undefined) return app.mapMod.hover({ rs: family(+b.dataset.r) });   // a 16 badge, both halves' lines
    if (b.dataset.u !== undefined) return app.mapMod.hover({ us: [b.dataset.u] });
    const id = decodeURIComponent((b.getAttribute('href') || '').replace(/^#\/stop\//, '').split(/[/?]/)[0]), si = D.stopById[id];
    app.mapMod.hover(si === undefined ? {} : { stop: id, rs: D.stops[si].routes });
  };
  side.addEventListener('mouseover', over);
  side.addEventListener('mouseleave', () => { last = null; if (app.mapMod) app.mapMod.hover(); });
}

let pageUp;
const firstUp = new Promise(r => { pageUp = r; });   // the first page drawn, its map's code in where it's a map's
async function boot() {
  // The first page asks only for the timetable and the alerts file, both kept on the phone: never the relay, never the
  // files for search, the shuttle, POOL and walks, which follow it.
  try {
    await Promise.all([load(), loadAlerts({ relay: false })]);
    extras = Promise.all([loadGrid(), loadUSU(), loadPlaces(), loadPool(), loadElevation(), loadWalks()]).catch(() => {}).then(() => { extrasReady = true; });   // the lie of the land, for the directions' steep grounds; shared kerbs need the timetable's stops
    // The ways themselves, after: every walk drawn along them once they're in (geo.js), the page drawn again with them.
    // After the first page and its map, not beside them: a quarter of a megabyte, and on a first open on a weak signal
    // the map waited behind it.
    extras.then(() => firstUp).then(() => loadWalkNet()).then(net => { if (net) render(); }).catch(() => {});
    if (!lightFirst()) await extras;
  } catch (e) {
    // Nothing to show without it, and nothing to pull: the page doesn't scroll as a whole (overscroll is off, for the
    // map). It said 'pull to refresh', and a first open on a weak signal sat there, an iPhone's home-screen app above
    // all (it starts with nothing of Safari's). Try again, and again by itself when the phone's back online.
    console.error(e);
    side.innerHTML = html`<div class="empty"><h2>The bus times didn't load</h2><p>Check your connection and try again.</p><button class="btn btn-primary" type="button" id="retry">Try again</button></div>`;
    const again = () => { window.removeEventListener('online', again); side.innerHTML = html`<div class="empty"><p>Loading the bus times…</p></div>`; boot(); };
    side.querySelector('#retry').onclick = again;
    window.addEventListener('online', again);
    return;
  }
  wireHeader();
  setupInstall();
  wireSheet();
  wireSwipeBack();
  wireHover();
  // Not `render` itself: the event would arrive as the tick flag and the map would sit still.
  window.addEventListener('hashchange', () => render());
  matchMedia(WIDE_MQ).addEventListener('change', () => render());
  // Opened with location on: the last place found stands until the new fix comes (or doesn't, and it's said as old),
  // rather than a page without location for the seconds the GPS takes: opened at the Transit Center, its card at once.
  if (pref('near') === 'on' && !app.geo) try { const g = JSON.parse(pref('lastgeo') || 'null'); if (g && isFinite(g.lat) && isFinite(g.lon)) app.geo = { ...g, stale: false, kept: true }; } catch { /* none kept */ }
  render().catch(e => console.error(e)).then(pageUp);
  autoLocate();
  // The rest in, the page again with it (a saved shuttle stop, the map beside a wide screen); then the relay's alerts,
  // fresher than the file by up to an hour, the page again if they say something new.
  extras.then(() => render()).then(() => loadAlerts()).then(() => render());
  // The map built out of sight once the first page is up (on a phone most pages are the map), so its first tap
  // doesn't wait on it; after the page's own work, whenever the phone has a moment.
  extras.then(() => (window.requestIdleCallback || (f => setTimeout(f, 300)))(() => ensureMap().then(m => m.warm(app)), { timeout: 1500 }));
  // The day and time at the right of the desktop header: to the minute, as the buses run.
  const tc = document.getElementById('topclock');
  const tick = () => {
    if (!isDesktop() || document.visibilityState !== 'visible') return;
    const c = now(), d = dayFrom(c.ymd), k = clock(c.min);
    tc.innerHTML = html`<span>${d.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} <span class="md">${MON_SHORT[d.date.getUTCMonth()]} ${d.date.getUTCDate()}</span></span><span class="hm">${k.h}${k.ap ? html`<small>${k.ap}</small>` : ''}</span>`;
  };
  tick(); setInterval(tick, 5000);
  // Relative times drift by the minute: redraw when the minute turns. A box being typed in is left as it is (morph()
  // doesn't touch one, nor do the pages' mounts), so the minute and the feed redraw with the focus in it too. They
  // didn't, from when a redraw was the whole page anew: a box left with the focus (the map's search on a phone, its
  // keyboard put away with Back; the app left and come back to so) froze the page while the map's buses moved on. 20
  // Oct's feed replayed so, the board kept Route 7's 3:30 'Live · 2 min late', at its bay, from 3:32 on, its bus 4004
  // on the map off to 240 North 100 East.
  let lastMin = now().min;
  setInterval(() => {
    const m = now().min;
    if (m === lastMin || document.visibilityState !== 'visible' || !app.route) return;   // the Map tab too: its cards count down
    lastMin = m;
    render(true);
  }, 5000);
  // Back to the app: drawn again at once, by the clock and the timetable (the feed's old word is past trusting by now),
  // and again as the feed and the notices come in. It waited on the notices after ten minutes away, and the page as it
  // was left, its countdown running on, stood there till they came.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; autoLocate(); render(); if (Date.now() - A.loadedAt > 600e3) loadAlerts().then(() => render()); });
  setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - A.loadedAt > 600e3) loadAlerts().then(() => render()); }, 60e3);   // a notice posted while the app is open shows within minutes
  // Fresh bus positions redraw a live screen in place, a box with the focus in it too (as the minute's, above): the
  // page's words and the map's buses are the one feed's.
  window.addEventListener('cr-towns', () => { if (app.route) render(true); });   // a route's day, its towns come (towns.js)
  onLive(() => { if (app.route) render(true); if (app.mapMod) app.mapMod.liveUpdate(app); });
  onRt(() => { if (app.route) render(true); if (app.mapMod) app.mapMod.liveUpdate(app); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(BASE + 'sw.js').then(reg => {
    // A new version waits (sw.js) and never takes over a page that's running: this one runs one version whole, start
    // to finish. It took over at once, and a page open then ran its map code from the new version and the rest from
    // the old (POOL's pickups gone till the app was closed). Waiting, it's offered by the quiet bar, its Reload the word
    // to take over; and the app opened afresh with one waiting (the first seconds, nothing done yet) takes it at once.
    // The check runs on coming back to the app and hourly, since the browser's own only runs on a navigation.
    const opened = Date.now();
    let reloading = false, controlled = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const was = controlled; controlled = true;
      if (reloading) return location.reload();
      // Another window of the app took the update: this one's version is gone from the phone (sw.js keeps one), and
      // what it loads from now on comes from the new one, half of each. Reloaded where it isn't being looked at, else
      // offered; its own bar's Reload had told a worker already running to take over, and nothing came of it.
      if (!was) return;   // the first worker, taking a page that had none: nothing changed under it
      if (document.visibilityState !== 'visible') location.reload(); else updateBar();
    });
    // The one running is told to drop its downloads as the one waiting is told to take over: the browser holds the change
    // till they end, and with one hung on a weak signal Reload did nothing.
    const take = w => {
      reloading = true;
      if (w.state !== 'installed') return location.reload();
      w.postMessage('skip-waiting');
      for (let t = 0; t < 3000; t += 500) setTimeout(() => navigator.serviceWorker.controller?.postMessage('let-go'), t);   // again and again: the page still up may ask for more
    };
    // Tapped, and the change still not come in three seconds: reloaded regardless, and the page opened afresh takes it.
    const tapped = w => { take(w); setTimeout(() => location.reload(), 3000); };
    const waiting = w => { if (!navigator.serviceWorker.controller) return; if (Date.now() - opened < 4000) take(w); else updateBar(() => tapped(w)); };
    if (reg.waiting) waiting(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') waiting(w); });
    });
    // And the timetable, asked for again once the app's been open a while (sw.js tells the page when it's another, as
    // below): an app left open ran the one it was opened with, for days.
    let asked = Date.now();
    const askData = () => { const c = navigator.serviceWorker.controller; if (c && document.visibilityState === 'visible' && Date.now() - asked > 15 * 60e3) { asked = Date.now(); c.postMessage('check-data'); } };
    const check = () => { reg.update().catch(() => {}); askData(); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 3600e3);
  }).catch(() => {});
}
// A newer timetable in on the phone (sw.js): taken at once in an app just opened (its first seconds, nothing done yet,
// the page drawn from the one kept before), else offered as a new version is. Kept for the next open alone, the app
// opened on the Pumpkin Walk's first day ran the day before's. Once a minute at most by itself, lest a file that's new
// every time reload the app over and over. Listened for from the start: a word sent before is lost.
const pageAt = Date.now();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => {
    if (!e.data || e.data.type !== 'data') return;
    let last = 0;
    try { last = +sessionStorage.getItem('cr-news') || 0; } catch { /* storage refused: offered, not taken */ last = Date.now(); }
    if (Date.now() - pageAt < 4000 && Date.now() - last > 60e3) { try { sessionStorage.setItem('cr-news', String(Date.now())); } catch { /* as above */ } location.reload(); }
    else updateBar(() => location.reload(), 'A new timetable is ready');
  });
  if (navigator.serviceWorker.startMessages) navigator.serviceWorker.startMessages();
}
/** A new version is in, waiting: a strip in the layout, above the tabs (a wide screen's bottom edge), the page and
 *  the map drawn smaller to make room, so it covers nothing. Put away with its ×, it comes back with the next update.
 *  A newer timetable is offered the same way. */
function updateBar(go = () => location.reload(), say = 'A new version of Cache Rider is ready') {
  if (document.querySelector('.updatebar')) return;
  const bar = document.createElement('div');
  bar.className = 'updatebar'; bar.setAttribute('role', 'status');
  bar.innerHTML = html`<span>${say}</span><button class="btn btn-primary" type="button" data-reload>Reload</button><button class="btn btn-ghost btn-icon" type="button" data-close aria-label="Not now">${icon('close', 20)}</button>`;
  const fit = () => window.dispatchEvent(new Event('resize'));   // the map measures its new room
  // The waiting version told to take over; the page reloads when it has, and the button says so till then.
  bar.querySelector('[data-reload]').onclick = e => { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Reloading…'; go(); };
  bar.querySelector('[data-close]').onclick = () => { bar.remove(); fit(); };
  document.getElementById('tabs').before(bar);
  fit();
}
boot();
