// The schedule, loaded once, and the questions the screens ask of it.
import { now, dayFrom, dayDiff, setZone, dayName, fmtDay, clockText, isGone } from './time.js';

export let D = null;           // the reduced feed
export const BASE = new URL('..', import.meta.url).href;   // the app's root, wherever it is served from

// Once, however many ask at the same time (the alerts wait on it for the stops and routes they name).
let loading = null;
export function load() {
  return loading ??= (async () => {
    const gone = fetch(BASE + 'data/gone-stops.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const r = await fetch(BASE + 'data/cvtd.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('schedule ' + r.status);
    D = await r.json(); requests = null;
    setZone(D.agency.tz);
    D.routeByShort = Object.fromEntries(D.routes.map((r, i) => [r.short, i]));
    // Stops out of the timetable for a while (a detour's, tools/gone.py): kept as closed stops, after the timetable's
    // own, with no departures. Taken out, a rider's saved one vanished from home, its notice marked nothing, and one
    // standing at it found no stop at all. A route by its short name ('3'), or each half of one split by time ('16').
    const g = await gone;
    const have = new Set(D.stops.map(s => s.id));
    for (const x of (g && g.stops) || []) if (!have.has(x.id)) {
      const ris = x.routes.flatMap(sh => D.routeByShort[sh] !== undefined ? [D.routeByShort[sh]] : D.routes.map((r, i) => r.short.split(' ')[0] === sh ? i : -1).filter(i => i >= 0));
      if (!ris.length) continue;   // no route of today's to draw it in or say it's skipped by
      D.stops.push({ id: x.id, code: x.code || '', name: x.name, town: x.town || '', lat: x.lat, lon: x.lon, routes: ris, hub: false, by: '', twin: null, out: true });
    }
    D.stopById = Object.fromEntries(D.stops.map((s, i) => [s.id, i]));
    oneColour(D.routes); apart(D.routes); oneColour(D.routes);   // its halves one colour, drawn apart from the rest as one
    for (const r of D.routes) r.tpSet = new Set(r.tp || []);
    // The feed's long names pad the number ('Route 03'): said as riders say it, 'Route 3'.
    for (const r of D.routes) if (r.long) r.long = r.long.replace(/^(Route\s+)0+(?=\d)/i, '$1');
    groups();
    return D;
  })().catch(e => { loading = null; throw e; });
}
/** A timepoint of a route's: a stop its timetable is kept to, where an early bus waits for its time (the feed's
 *  own mark, stop_times' timepoint, the same stops on every trip of a route). */
export const timed = (si, ri) => !!(D.routes[ri] && D.routes[ri].tpSet && D.routes[ri].tpSet.has(si));
/** A route on an old timetable: the feed lists it with no trips, and the nightly put its last back (tools/keeproute.py,
 *  the Blue Loop from 22 Oct 2026, on a detour). Its day, 'YYYY-MM-DD', or null. Against its minutes a bus can't be
 *  called early or late, nor held to them: the user, who dispatches, 'our times are old, so we don't know actually
 *  whether the bus is departing early on purpose or not', and not to be worded to blame the driver. */
export const keptOn = ri => (D.routes[ri] && D.routes[ri].kept) || null;
/** Whose a route is when it isn't the agency's: a route no feed has, kept by hand from its operator's timetable
 *  (tools/prt.json, Pocatello Regional Transit's Preston / Logan Commuter), as { name, short, url, phone, fare,
 *  timetable, checked }. No live feed has its buses: its times are always its timetable's. Null for the agency's own. */
export const opOf = ri => (D.routes[ri] && D.routes[ri].op) || null;

/** Route colours a rider can tell apart. Every route meets at the Transit Center, and an agency's colours can sit
 *  side by side all but the same (Connect's Route 8 and Green Loop, 9 and 11): any two nearer than NEED (ΔE, CIELAB)
 *  are drawn apart in lightness, the lighter lighter and the darker darker, each hue kept, a step at a time till
 *  they're far enough. Two halves of one route (16 AM and PM, never out together) are left be. The badge's text
 *  turns black or white if the new shade needs it; the feed's own colour is kept as `gtfsColor`. */
const NEED = 22, NEED_DARK = 30;
/** A colour lightened toward white just till it stands off the dark map (relative luminance 0.2); bright ones as they are. */
export function liftHex(hex) {
  const c = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = v => { const [r, g, b] = v.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  let t = 0, v = c;
  while (lum(v) < 0.2 && t < 1) { t += 0.05; v = c.map(x => Math.round(x + (255 - x) * t)); }
  return v.map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function apart(routes) {
  const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4, gam = c => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116, fi = t => t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787;
  const toLab = hex => {
    const [r, g, b] = [0, 2, 4].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
    const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = f(r * 0.2126 + g * 0.7152 + b * 0.0722), z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const toHex = ([L, A, B]) => {
    const y = (L + 16) / 116, x = fi(A / 500 + y) * 0.95047, z = fi(y - B / 200) * 1.08883, Y = fi(y);
    const rgb = [3.2406 * x - 1.5372 * Y - 0.4986 * z, -0.9689 * x + 1.8758 * Y + 0.0415 * z, 0.0557 * x - 0.2040 * Y + 1.0570 * z];
    return rgb.map(c => Math.round(Math.max(0, Math.min(255, gam(Math.max(0, c))))).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  const lum = hex => { const [r, g, b] = [0, 2, 4].map(i => lin(parseInt(hex.slice(i, i + 2), 16))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const same = (a, b) => a.short.split(' ')[0] === b.short.split(' ')[0];
  const alike = new Set();   // the pairs that had to be drawn apart
  const spread = (L, need, floor, ceil, only) => {
    for (let pass = 0; pass < 24; pass++) {
      let moved = false;
      for (let i = 0; i < routes.length; i++) for (let j = i + 1; j < routes.length; j++) {
        if (only && !only.has(i + ',' + j)) continue;
        if (!L[i] || !L[j] || same(routes[i], routes[j]) || Math.hypot(L[i][0] - L[j][0], L[i][1] - L[j][1], L[i][2] - L[j][2]) >= need) continue;
        if (!only) alike.add(i + ',' + j);
        const [lo, hi] = L[i][0] <= L[j][0] ? [i, j] : [j, i];
        L[lo][0] = Math.max(floor, L[lo][0] - 1); L[hi][0] = Math.min(ceil, L[hi][0] + 1);
        moved = true;
      }
      if (!moved) break;
    }
  };
  const L = routes.map(r => /^[0-9a-f]{6}$/i.test(r.color || '') ? toLab(r.color) : null);
  spread(L, NEED, 8, 92);
  // On the dark map every line is lifted till it stands off the paper, and bright colours glow alike there: two
  // greens that read apart on the light map (8 and Green) didn't on the dark. So the pairs that had to be drawn apart
  // are drawn further apart for the dark map (`dcolor`), from their lifted shades; the rest are only lifted.
  const DL = routes.map((r, i) => L[i] && toLab(liftHex(toHex(L[i]))));
  spread(DL, NEED_DARK, 52, 95, alike);
  routes.forEach((r, i) => { if (DL[i]) r.dcolor = toHex(DL[i]); });
  for (const r of routes) r.gtfsText = r.text;   // the feed's own, kept: a line may be drawn in it (ink.js lightInks)
  routes.forEach((r, i) => {
    if (!L[i]) return;
    const hex = toHex(L[i]);
    if (hex === r.color.toUpperCase()) return;
    r.gtfsColor = r.color; r.color = hex;
    // The agency's text kept unless the new shade reads worse under it than the old did (and than is easy to read).
    if (!/^[0-9a-f]{6}$/i.test(r.text || '') || (contrast(hex, r.text) < 4.5 && contrast(hex, r.text) < contrast(r.gtfsColor, r.text))) r.text = contrast(hex, '000000') >= contrast(hex, 'FFFFFF') ? '000000' : 'FFFFFF';
  });
  // And any badge whose text can't be read on it at all, whatever the shade (under 3:1: the Pumpkin Walk's purple on its
  // orange, 1.8), black or white, whichever reads.
  for (const r of routes) if (/^[0-9a-f]{6}$/i.test(r.color || '') && /^[0-9a-f]{6}$/i.test(r.text || '') && contrast(r.color, r.text) < 3) r.text = contrast(r.color, '000000') >= contrast(r.color, 'FFFFFF') ? '000000' : 'FFFFFF';
}
/** One colour for a route's halves (16 AM and PM: one route to a rider, one badge, one line): the half's whose colour
 *  stands off both the light map's land and the dark map's paper the better (the lesser of its two contrasts the
 *  greater). 16 AM's navy was 1.5:1 on the dark paper, its badge all but lost there, and its runs are before dawn, when
 *  a phone is likeliest dark; 16 PM's blue reads on both. Before apart(), so it's that colour that's drawn apart from
 *  the rest; after, so the halves come out of it the same (each moved apart from the others on its own). */
function oneColour(routes) {
  const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const lum = hex => { const [r, g, b] = [0, 2, 4].map(i => lin(parseInt(hex.slice(i, i + 2), 16))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const reads = r => Math.min(contrast(r.color, 'EFEEEA'), contrast(r.color, '101214'));
  const fams = new Map();
  routes.forEach((r, i) => { if (/^[0-9a-f]{6}$/i.test(r.color || '') && !r.op) { const k = familyKey(i); (fams.get(k) || fams.set(k, []).get(k)).push(r); } });
  for (const rs of fams.values()) {
    if (rs.length < 2) continue;
    const best = rs.reduce((a, b) => reads(b) > reads(a) ? b : a);
    for (const r of rs) if (r !== best) for (const k of ['color', 'text', 'dcolor', 'gtfsColor', 'gtfsText']) { if (best[k] === undefined) delete r[k]; else r[k] = best[k]; }
  }
}

// ---- service alerts: detours, closed stops, late starts, from data/alerts.json (hourly)
export let A = { fetched: null, alerts: [], byStop: {}, byRoute: {}, seen: [], loadedAt: 0 };
// ---- places riders go, found by name in search, each with its nearest stops. Two lists, both on the device: the
// pamphlet's (tools/places.py), trusted, with Pool and CVTD's categories; and every named place in the valley from
// OpenStreetMap (tools/osmplaces.py). Nothing is looked up elsewhere while a rider searches.
export let P = [], O = [];
export async function loadPlaces() {
  const get = async f => { try { const r = await fetch(BASE + 'data/' + f, { cache: 'no-cache' }); return r.ok ? await r.json() : {}; } catch { return {}; } };
  const [pj, oj] = await Promise.all([get('places.json'), get('osm-places.json')]);
  P = pj.places || [];
  O = (oj.places || []).map(([name, lat, lon, word, area, also]) => ({ name, lat, lon, word, area, also: also || '', osm: true }));   // `also`: names it goes by, searched, not shown
  O.campus = oj.campus || '';   // the university's initials, the word its buildings are listed under
  AREAS = (oj.areas || []).map(a => ({ ...a, forms: a.names.map(n => wordsOf(n).filter(w => !AREA_FILLER.includes(w))).filter(f => f.length) }));
  STREETS = Object.entries(oj.streets || {}).map(([said, [is, town]]) => ({ said, is, town, re: new RegExp('\\b' + said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i') })).sort((a, b) => b.said.length - a.said.length);
}
/** What the town calls a long stretch of a grid street (tools/osmplaces.py, from OpenStreetMap's loc_name): '10th West'
 *  is Logan's 1000 West, 'Mendon Road' Logan's 600 South. */
let STREETS = [];
/** A search in the grid's words: '10th west 400 north' → '1000 West Logan 400 North', for the stops and addresses on
 *  it (a place called by it, the 10th West Scarehouse, is found by the words as typed). Its town, unless one's named.
 *  And which were said, for the results to say what they were taken as. */
export function sayStreets(q) {
  const said = [];
  for (const s of STREETS) if (s.re.test(q)) {
    const named = q.replace(s.re, ' ').split(/[\s,]+/).some(w => w && townish(w));
    q = q.replace(s.re, s.is + (named ? '' : ' ' + s.town)); said.push(s);
  }
  return { q: q.replace(/\s+/g, ' ').trim(), said };
}
/** Areas a search can name (tools/osmplaces.py): USU's campus, a college, a hospital's grounds, a mall, a neighbourhood,
 *  each by its names, as words. A name's 'the' and 'neighborhood' aren't needed to name it ('island', 'hillcrest'). */
let AREAS = [];
// and what kind of place it is ('Logan Regional' is the hospital, 'Bridgerland' the college).
const AREA_FILLER = ['the', 'neighborhood', 'neighbourhood', 'at', 'of', 'hospital', 'medical', 'center', 'college', 'technical', 'applied', 'technology', 'university', 'estates'];
// ---- POOL, Connect's on-demand ride: its zone and its pickup points (tools/pool.py), an optional file; the app
// is whole without it. A pickup that is also a bus stop is marked on that stop.
export let POOL = null;
export async function loadPool() {
  try {
    const r = await fetch(BASE + 'data/pool.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const j = await r.json();
    // A pickup at a bus stop is that stop by its id: the file's index into the timetable's stops is the one its build
    // read (tools/pool.py), and a timetable a day on, a stop added before it (the Pumpkin Walk's), or the two files
    // kept on the phone from different days, put the POOL notice on another stop. Not in the timetable: none.
    await load();
    for (const s of j.stops) if (s.stop !== null && s.stop !== undefined) s.stop = D.stopById[s.id] ?? null;
    j.byStop = new Map(j.stops.filter(s => s.stop !== null && s.stop !== undefined).map(s => [s.stop, s]));
    j.byId = new Map(j.stops.map(s => [s.id, s]));
    POOL = j;
  } catch { /* no POOL file: no POOL */ }
}
/** POOL's hours on a day as [from, to] in minutes: those of its weekday (tools/pool.py, from Connect's POOL page), done
 *  with the buses on a day they end early (Christmas Eve's 7 PM); null on a day it doesn't run (a holiday off for the
 *  buses is off for it). */
export function poolSpan(ymd) {
  const span = POOL && POOL.week && POOL.week[(dayFrom(ymd).dow + 6) % 7], short = D.short && D.short[ymd];
  return !span || !agencyRuns(ymd) ? null : short ? [span[0], Math.min(span[1], short.end)] : span;
}
/** POOL's hours in words: the week's, as Connect gives them, or that day's own on one that ends early. */
export function poolHours(ymd = now().ymd) {
  const span = D.short && D.short[ymd] && poolSpan(ymd);
  return !span ? POOL.hours : `${clockText(span[0])} to ${clockText(span[1])} ${ymd === now().ymd ? 'today' : fmtDay(ymd)}, ${D.short[ymd].name}`;
}
/** Whether a point is inside POOL's zone. */
export function inPool(lat, lon) {
  if (!POOL) return false;
  const ring = POOL.zone; let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** The POOL pickup at a bus stop, if it is one. */
export const poolAt = si => POOL ? POOL.byStop.get(si) || null : null;
const wordsOf = s => norm(s.replace(/'/g, '').replace(/[()&/·;,-]/g, ' ')).split(' ').filter(Boolean);   // Miller's is millers, as it's typed; other names come semicolon-joined
/** A place's words, as a search reads them: its own name's; with its town, its other names and a church's kind; and its
 *  kind's with its town. Kept once worked out: a couple of thousand places were read afresh at every letter typed. */
const placeSaid = new WeakMap();
function placeWords(p) {
  let w = placeSaid.get(p);
  if (!w) {
    const town = (p.area || '').split(' · ')[0];
    placeSaid.set(p, w = { own: wordsOf(p.name), name: wordsOf(p.name + ' ' + town + ' ' + (p.also || '') + (p.word === 'Church' ? ' church' : '')), kind: wordsOf((p.word || '') + ' ' + town) });
  }
  return w;
}
/** Places with every word of the query at the start of a word of its name or its town: 'walmart', 'regional hosp',
 *  'church hyrum'. The pamphlet's first; OpenStreetMap's after, less any a pamphlet place already stands for. */
/** Whether a query reads as a street or an address ('500 north', 'main st, hyrum', '1400 N 500 E'): then the stops
 *  come first in the results, else the places ('walmart', 'library') do. */
let townSet = null;
/** A town's name alone ('Smithfield', 'hyde park'): the search puts the town's stops first, as it does a street's. */
export const townish = q => { townSet = townSet || new Set(D.stops.map(s => norm(s.town))); return townSet.has(norm(q)); };
export const streetish = q => /\d/.test(q) || /\b(main|center|st|street|ave|avenue|rd|road|dr|drive|blvd|hwy|highway|north|south|east|west|n|s|e|w)\b/i.test(q.replace(/['’]s\b/gi, ''));   // the s of 'Macey's' isn't south
export function searchPlaces(q, limit = 8, within = null) {
  const words = wordsOf(q.replace(/\bbook\s+(store|shop)\b/gi, 'book$1'));   // 'book store', as 'bookstore': a shop of books
  if (!words.length) return { list: [], more: 0 };
  // A word may stand for its kind: 'chapel' or 'ward' for a church ('Middle Earth Chapel', the Middle Earth Building).
  const alts = words.map(w => [w, ...(SAME_AS[w] || [])]);
  const hit = nw => alts.every(a => a.some(w => nw.some(x => x.startsWith(w))));
  const inside = p => !within || (p.lat >= within[1] && p.lat <= within[3] && p.lon >= within[0] && p.lon <= within[2]);
  // Its name and its town ('church hyrum'); not the stop it's by, or '500 north' would find the shops there. Then its
  // kind ('dentist', 'pharmacy'), after the places named so. A church's kind goes with its name ('aztec church').
  const mine = P.filter(p => inside(p) && hit(placeWords(p).own));
  const fresh = p => !mine.some(m => distance(m.lat, m.lon, p.lat, p.lon) < 150);
  const named = O.filter(p => inside(p) && hit(placeWords(p).name) && fresh(p));
  // A place that goes by its initials ('IDRPP') is found by them; by its long name, after the rest ('USU Institute'
  // is the Institute of Religion, not the Institute for Disability Research, Policy & Practice).
  const initials = p => (p.also.match(/\b[A-Z]{3,6}\b/g) || []).some(a => !words.includes(a.toLowerCase()));
  named.sort((a, b) => initials(a) - initials(b));
  const isNamed = new Set(named), kind = O.filter(p => inside(p) && !isNamed.has(p) && hit(placeWords(p).kind) && fresh(p));
  // POOL's pickup points by name, after the pamphlet's places: each a place served by POOL, with its nearest stops.
  const pool = POOL ? POOL.stops.filter(s => inside(s) && hit(placeWords(s).own)).map(s => ({ name: s.name, lat: s.lat, lon: s.lon, word: 'POOL pickup', area: '', osm: true, pool: true, pickup: true })) : [];
  const all = [...mine, ...pool, ...named, ...kind];
  // An area named with other words ('USU institute', 'island pizza', 'hillcrest park'): those words inside it, after
  // whatever has every word in it. The longest name it's called by that the words hold, and the rest searched within.
  if (!within) {
    let best = null;
    // Two of a name (Hillcrest as a point and as its outline): the bigger.
    const size = a => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    for (const a of AREAS) for (const f of a.forms) if (f.every(w => words.includes(w)) && (!best || f.length > best.f.length || (f.length === best.f.length && size(a) > size(best.a)))) best = { a, f };
    // The rest: the words not in any of its names ('university' of University Village, though it isn't needed to name it).
    const areaWords = best ? new Set(best.a.names.flatMap(wordsOf)) : null;
    const rest = best ? words.filter(w => !areaWords.has(w)) : [];
    if (rest.length) {
      const own = O.campus && best.f.includes(O.campus.toLowerCase());   // USU's own places, wherever they are
      for (const p of searchPlaces(rest.join(' '), 40, best.a.box).list.concat(own ? searchPlaces(rest.join(' '), 40).list.filter(p => p.word === O.campus) : []))
        if (!all.some(x => x.name === p.name && distance(x.lat, x.lon, p.lat, p.lon) < 150)) all.push(p);
    }
  }
  return { list: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}
const SAME_AS = { chapel: ['church'], ward: ['church'], meetinghouse: ['church'], stake: ['church'], bookstore: ['books'], bookshop: ['books'], food: ['restaurant', 'cafe', 'bakery'], apts: ['apartments'], apt: ['apartments'], dorms: ['dorm'], dormitory: ['dorm'], housing: ['apartments', 'dorm'] };   // 'food': somewhere to eat, as a rider means it
/** The live relay, which serves the agency's notices minutes after they're posted; data/alerts.json (fetched by
 *  GitHub every so often) stands in when it can't be reached. The first page is drawn from the file alone, kept on
 *  the phone, and never waits on the relay: `relay: false`. */
export const LIVE_URL = 'https://live.cacherider.com/';
export async function loadAlerts({ relay = true } = {}) {
  try {
    let j = null;
    // The ways round the buses have been taking (the relay's watch of their tracks, worker/src/detours.js), beside the notices.
    const seen = relay ? loadSeen() : Promise.resolve(A.seen);
    if (relay) try { const r = await fetch(LIVE_URL + 'alerts', { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }); if (r.ok) j = await r.json(); } catch { /* the file, then */ }
    // The file's too, beside the relay's: it keeps an alert two days after the agency drops it at its posted end
    // ('lapsed', tools/alerts.py), and the relay has only what the agency lists now.
    const heard = !!j && Array.isArray(j.alerts);   // the relay answered: only then can 'none' be said
    let file = null;
    try { const r = await fetch(BASE + 'data/alerts.json', { cache: 'no-cache' }); if (r.ok) file = await r.json(); } catch { /* the relay's alone */ }
    if (!j || !Array.isArray(j.alerts)) { if (!file) return; j = file; }
    else if (file) {
      const have = new Set(j.alerts.map(a => a.id)), fileUrl = new Map((file.alerts || []).filter(a => a.url).map(a => [a.id, a.url]));
      // A notice's link from whichever read has it (a relay a deploy behind the file reads none).
      for (const a of j.alerts) if (!a.url && fileUrl.has(a.id)) a.url = fileUrl.get(a.id);
      j = { ...j, alerts: [...j.alerts, ...(file.alerts || []).filter(a => a.lapsed && !have.has(a.id))] };
    }
    await load();   // the stops and routes the alerts name
    const byStop = {}, byRoute = {};
    for (const a of j.alerts) {
      if (!/^https?:\/\//i.test(a.url || '')) a.url = '';   // a link out, and only that: never a script's
      a.ri = (a.routes || []).map(s => D.routeByShort[s]).filter(x => x !== undefined);
      if (!(a.stops || []).length) a.stops = namedStops(a);
      a.names = namedDay(a.title || '', a.start);
      for (const id of a.stops || []) (byStop[id] ||= []).push(a);
      for (const ri of a.ri) (byRoute[ri] ||= []).push(a);
    }
    A = { ...j, byStop, byRoute, heard, seen: await seen, loadedAt: relay ? Date.now() : A.loadedAt };   // the file alone is no check of the relay
  } catch { /* the app is fine without alerts */ }
}
/** When the relay's ways round were last heard. */
export let waysAt = 0;
/** The relay's ways round asked again (a bus just back on its line: its run is written within a minute). */
export async function refreshSeen() { const seen = await loadSeen(); A = { ...A, seen }; }
/** A detour seen from the buses: two of a route's runs in a row off its line the same way are a detour, whatever
 *  Connect has said (the user, 4 Dec 2026: 'assume it's never driver habit'). The relay keeps each way round with its
 *  run (worker/src/detours.js); a bus back along the line ends it, and one round half a route isn't one. Only the
 *  way drawn: a report is twenty to forty seconds apart, so no stop is said closed or served from them. Kept as
 *  they were when the relay can't be reached. */
async function loadSeen() {
  try {
    const r = await fetch(LIVE_URL + 'detours', { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined });
    if (!r.ok) return A.seen;
    const j = await r.json();
    await load();
    const riOf = key => D.routeByShort[key] ?? D.routes.findIndex(x => x.short.split(' ')[0] === key);
    waysAt = Date.now();
    // A run of one: one bus round that way, its trail kept till the next bus by (the user: 'breadcrumbs should last
    // until another bus comes by'); two or more: a detour. Over (a bus back along the line, 0): nothing.
    return (j.detours || []).filter(d => d.streak >= 1 && Array.isArray(d.path) && d.path.length >= 2)
      .map(d => ({ id: 'seen' + d.id, ri: [riOf(d.route)], stops: [], seen: true, runs: d.streak, last: d.last, path: d.path }))
      .filter(d => d.ri[0] >= 0);
  } catch { return A.seen; }
}
/** Metres from a point to a path of [lat, lon] points. */
export function pathDistance(lat, lon, path) {
  const k = 111320 * Math.cos(lat * Math.PI / 180), xy = ([a, b]) => [(b - lon) * k, (a - lat) * 110540];
  let best = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, ay] = xy(path[i]), [bx, by] = xy(path[i + 1]), dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy;
    const f = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0;
    best = Math.min(best, Math.hypot(ax + f * dx, ay + f * dy));
  }
  return path.length === 1 ? distance(lat, lon, path[0][0], path[0][1]) : best;
}
// A notice that closes a stop but assigns none ('Due to construction, the stop at 355 North Main St. in Logan is
// closed', put on its routes alone): the stops whose names read in its words, up to where it offers alternatives,
// so the alternatives don't count as closed too.
const ADDR = { n: 'north', s: 'south', e: 'east', w: 'west', st: '', street: '', ave: 'avenue', rd: 'road', dr: 'drive', blvd: 'boulevard' };
const addrWords = s => s.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean).map(x => ADDR[x] !== undefined ? ADDR[x] : x).filter(Boolean);
const phraseIn = (hay, needle) => hay.some((_, i) => needle.every((x, j) => hay[i + j] === x));
function namedStops(a) {
  const words = (a.title || '') + '. ' + (a.text || '');
  // ('will not be able to service the stop at 950 South Main St', the Blue Loop's detour, 2026-10-15: missed)
  if (!/\b(closed|closure|missed|not (?:be )?(?:able to )?servic|unable to servic|skip|temporar)/i.test(words)) return [];
  const hay = addrWords(words.split(/\b(?:please use|alternate|alternative|instead|use the stops?\b)/i)[0]);
  const out = [];
  for (const s of D.stops) { if (s.hub) continue; const n = addrWords(s.name); if (n.length >= 2 && phraseIn(hay, n)) out.push(s.id); }
  return out;
}
let ymdFmt = null;
const ymdOf = epoch => (ymdFmt ||= new Intl.DateTimeFormat('en-CA', { timeZone: D.agency.tz, year: 'numeric', month: '2-digit', day: '2-digit' })).format(new Date(epoch * 1000)).replace(/-/g, '');
/** Connect sometimes runs a notice for a day's change up to the day before it and no further ("USU Homecoming
 *  Parade Saturday 9/26/2026", shown until the Friday). An alert naming a date in its title stays up through it. */
/** When the last of some alerts ends, as ymd, for 'the detour ends Tue 29 Sep'; null when none says. An
 *  alert naming a day in its title ends that day. */
export function alertsUntil(alerts) {
  let last = null;
  for (const a of alerts) { const e = a.names && (!a.end || a.names > endDay(a)) ? a.names : a.end ? endDay(a) : null; if (e && (!last || e > last)) last = e; }
  return last;
}
/** The day an alert ends. Posted to end at midnight (the last minute of a day), it ends some time the next day, the
 *  hour not said: the Route 2 and 5 detours on 200 East were posted to end Tue 29 Sep 11:59 PM, dropped from the
 *  notices at midnight, and the stops were still closed Wednesday afternoon ('ending Wednesday' is some time
 *  Wednesday). Closed through that day, as 'until the detour ends, later today'; one ending at an hour ends then. */
const endDay = a => {
  const e = ymdOf(a.end), t = (hmFmt ||= new Intl.DateTimeFormat('en-GB', { timeZone: D.agency.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })).format(new Date(a.end * 1000));
  return t === '23:59' && !systemWide(a) ? dayFrom(e, 1).ymd : e;
};
// A notice about no stop and no route ('Connect Transit Closed Thanksgiving Day', posted to end Thu 26 Nov 11:59 PM)
// is about its days, not a road: it ends when it says. It stood all the Friday after, the buses running (Aaron: 'Why
// are Thanksgiving alerts up today?').
const systemWide = a => !(a.stops || []).length && !(a.routes || []).length && !(a.routeIds || []).length && !alertRoutes(a).length;
let hmFmt = null;
// A notice past its end the buses are still keeping to (renew(), below) is in force: no end known.
export const alertOn = (a, ymd) => (!a.start || ymdOf(a.start) <= ymd) && (!a.end || endDay(a) >= ymd || (a.names && a.names >= ymd)) && !doneToday(a, ymd);
/** On its last day an alert is over when its buses are: a day's detour posted until midnight stops marking stops
 *  after its routes' last trips have run (the whole system's, for an alert naming none), with time for a late one:
 *  a route's last run is on time, near enough, but a loop's can be half an hour behind. */
function doneToday(a, ymd) {
  if (!a.end) return false;
  const e = endDay(a), last = a.names && a.names > e ? a.names : e;
  if (last !== ymd) return false;
  const c = now();
  if (c.ymd !== ymd || finding) return false;
  let ris = alertRoutes(a);
  if (!ris.length) ris = D.routes.map((_, ri) => ri);
  finding = true;
  let end;
  try { end = Math.max(...ris.map(ri => dayEnd(ri, ymd))); } finally { finding = false; }
  const late = ris.some(ri => (D.hub.loops || []).includes(ri)) ? 35 : 10;
  return end >= 0 && c.min > end + late;
}
/** The routes an alert is about: those it names, else one its title names ('Route 11 Detour: …'), else those at
 *  its stops. */
export function alertRoutes(a) {
  if (a.ri.length) return a.ri;
  const m = /\b(?:route|rt)\.?\s*(\d+)\b/i.exec(a.title || ''), ri = m ? D.routeByShort[m[1]] : undefined;
  if (ri !== undefined) return [ri];
  return [...new Set((a.stops || []).flatMap(id => D.stopById[id] !== undefined ? D.stops[D.stopById[id]].routes : []))];
}
const dayEnds = new Map();
let finding = false;   // a route's trips look at the day's alerts (a closed stop drops its times): all on meanwhile
/** When a route's last trip of the day reaches its last stop, in the day's minutes; -1 when it doesn't run. */
function dayEnd(ri, ymd) {
  const k = ri + ':' + ymd;
  if (!dayEnds.has(k)) { const t = lastTripOn(ri, ymd); dayEnds.set(k, t ? t.end[0] : -1); }
  return dayEnds.get(k);
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The date a title names, as ymd: '9/26/2026', '9/26', 'Sept 26', 'September 26th'. Null when it names none. */
function namedDay(title, start) {
  const year0 = start ? +ymdOf(start).slice(0, 4) : new Date().getFullYear();
  let y, mo, d, m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(title);
  if (m) { mo = +m[1]; d = +m[2]; y = m[3] ? +(m[3].length === 2 ? '20' + m[3] : m[3]) : year0; }
  else if ((m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(title))) { mo = MONTHS.indexOf(m[1].toLowerCase()) + 1; d = +m[2]; y = year0; }
  else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return String(y) + String(mo).padStart(2, '0') + String(d).padStart(2, '0');
}
/** A system-wide alert (no stops or routes named) about this very day, for the day's heading in a list. */
export function dayAlert(ymd) { return A.alerts.find(a => a.names === ymd && !(a.stops || []).length && !(a.routes || []).length && !(a.routeIds || []).length) || null; }
export function stopAlerts(si, ymd) { return (A.byStop[D.stops[si].id] || []).filter(a => alertOn(a, ymd)); }
export function routeAlerts(ri, ymd) { return (A.byRoute[ri] || []).filter(a => alertOn(a, ymd)); }
export function systemAlerts(ymd) { return A.alerts.filter(a => !(a.stops || []).length && !(a.routes || []).length && !(a.routeIds || []).length && alertOn(a, ymd)); }
export function activeAlerts(ymd) { return A.alerts.filter(a => alertOn(a, ymd)); }
/** A stop every route of it skips today, by the agency's notices (closed for construction, a detour round it): the
 *  last day the notices close it ('20261010', a notice to Sat 11:59 PM closed through Saturday), or '' where one has
 *  no end. Null when a route still stops. */
export function closedThrough(si, ymd) {
  const s = D.stops[si], shut = closedRoutes(si, ymd);
  if (!s.routes.length || !s.routes.every(ri => shut.has(ri))) return null;
  const alerts = stopAlerts(si, ymd);
  if (alerts.some(a => !a.end && !a.names)) return '';
  return alerts.reduce((m, a) => { const e = a.names || ymdOf(a.end); return e > m ? e : m; }, '');
}
/** Routes that skip a stop on a day: an alert naming both the route and the stop. */
export function closedRoutes(si, ymd) {
  const out = new Set();
  for (const a of stopAlerts(si, ymd)) for (const ri of a.ri) out.add(ri);
  return out;
}

export const route = i => D.routes[i];
export const stop = i => D.stops[i];
export const stopIndex = id => D.stopById[id];

/** Which services run on a day: the calendar's rows, then the exceptions. */
/** When a day's buses run, from its timetable: [first departure, last] in that day's minutes (past 1440 after
 *  midnight), or null when nothing runs. */
const spans = new Map();
export function serviceSpan(ymd) {
  if (!spans.has(ymd)) {
    const on = servicesOn(ymd); let lo = Infinity, hi = -Infinity;
    for (const per of Object.values(D.times)) for (const sid in per) if (on.has(sid)) for (const t of per[sid]) { if (t[0] < lo) lo = t[0]; if (t[0] > hi) hi = t[0]; }
    spans.set(ymd, lo <= hi ? [lo, hi] : null);
  }
  return spans.get(ymd);
}
/** Whether the agency's own buses run on a day: its calendars, not another operator's kept by hand (opOf: the Preston
 *  commuter's), which keeps its own days off. The 'no buses today', 'resumes' and quiet-day words are the agency's. */
let opServices = null;
export function agencyRuns(ymd) {
  opServices ??= new Set(D.routes.filter(r => r.op).map(r => r.op.service));
  for (const sid of servicesOn(ymd)) if (!opServices.has(sid)) return true;
  return false;
}
/** The days ahead the agency's buses don't run though they do that day of the week: its holidays, and whatever else
 *  its timetable takes off, from tomorrow for `within` days, each { ymd, name } (name
 *  '' where the timetable gives the date alone). Not a Sunday, which never runs: that's no news. */
export function daysOff(ymd, within) {
  opServices ??= new Set(D.routes.filter(r => r.op).map(r => r.op.service));
  const out = [];
  for (let k = 1; k <= within; k++) {
    const d = dayFrom(ymd, k).ymd, dow = (dayFrom(d).dow + 6) % 7;
    if (D.services.some(s => !opServices.has(s.id) && s.days[dow] && s.start <= d && d <= s.end) && !agencyRuns(d)) out.push({ ymd: d, name: holidayOn(d) });
  }
  return out;
}
/** The agency's holiday on a day, by name ('Thanksgiving Day'), or '': its feed doesn't carry them, so the timetable
 *  takes them off by hand (tools/reduce.py, hints' holidays). */
export const holidayOn = ymd => (D.holidays && D.holidays[ymd]) || '';
/** Why the agency's buses aren't running on a day with none: 'Connect doesn't run on Sundays', or on its holiday
 *  ('… on Thanksgiving Day'), which falls on a weekday it otherwise runs; a day the feed takes off unnamed by its date
 *  ('… on Fri 27 Nov', the day after Thanksgiving in the feed of 2026-11-19: it had said 'on Fridays'). */
export function offDayWords(ymd) {
  opServices ??= new Set(D.routes.filter(r => r.op).map(r => r.op.service));
  const dow = (dayFrom(ymd).dow + 6) % 7, runsThatDay = D.services.some(s => !opServices.has(s.id) && s.days[dow] && s.start <= ymd && ymd <= s.end);
  return `${D.agency.brand} doesn't run on ${holidayOn(ymd) || (runsThatDay ? fmtDay(ymd) : dayName(ymd) + 's')}.`;
}
export function servicesOn(ymd) {
  const d = dayFrom(ymd);
  const dow = (d.dow + 6) % 7;   // GTFS counts from Monday
  const on = new Set();
  for (const s of D.services) if (s.days[dow] && s.start <= ymd && ymd <= s.end) on.add(s.id);
  for (const [date, sid, type] of D.exceptions) if (date === ymd) (type === 1 ? on.add(sid) : on.delete(sid));
  return on;
}

/** Calendars for the same kind of day that start soon after: where a route missing from today's may still be found. */
export function upcomingServices(ymd, within = 45) {
  const d = dayFrom(ymd);
  const dow = (d.dow + 6) % 7;
  return D.services.filter(s => s.days[dow] && s.start > ymd && dayDiff(ymd, s.start) <= within).map(s => s.id);
}

/** Departures at a stop on a service day, sorted, as { min, r, h, dir }.
    A route the stop serves that today's calendar leaves out entirely, but an upcoming one lists, is filled in
    from that one and marked prov: the feed sometimes publishes a new timetable without the current week's. */
/** A loop bus starts its day at the Transit Center, but the feed cuts loop trips elsewhere (switching trips at the
 *  Transit Center, with its layovers, breaks things), so each bus's first trip lists stops before the Transit Center
 *  that it never runs. Those rows are left out; every later one is the end of the run before, and real. */
let unrun = null;
function notRun(ti, si, svc) {
  if (!unrun) {
    unrun = new Set();
    const loops = new Set(D.hub.loops || []);
    const bayOf = r => (D.hub.bays.find(b => b.routes.includes(r)) || {}).stop;
    const trips = new Map();   // service|trip → { t, r, svc, rows }: a trip's rows under one service
    for (const [s, per] of Object.entries(D.times)) for (const [svc, rows] of Object.entries(per)) for (const [m, r, , , t] of rows) {
      if (!loops.has(r)) continue;
      const k = svc + '|' + t;
      let x = trips.get(k);
      if (!x) trips.set(k, x = { t, r, svc, rows: [] });
      x.rows.push([m, +s]);
    }
    const first = new Map();     // service|run (G1, B2S…) → its earliest trip, by its departure from the loop's stop
    for (const x of trips.values()) {
      const bay = bayOf(x.r);
      const tc = Math.min(...x.rows.filter(([, s]) => s === bay).map(([m]) => m));
      if (!isFinite(tc)) continue;
      x.tc = tc;
      const run = x.svc + '|' + D.trips[x.t].split('_')[0], f = first.get(run);
      if (!f || tc < f.tc) first.set(run, x);
    }
    for (const x of first.values()) for (const [m, s] of x.rows) if (m < x.tc) unrun.add(x.svc + '|' + x.t + '|' + s);
  }
  return unrun.has(svc + '|' + ti + '|' + si);
}

/** A route that calls here only when asked, this way (a rider's cord, or a call ahead to be picked up): the feed
 *  lists it as any other stop. */
let requests = null;
export function onRequest(si, r, dir) {
  if (!requests) requests = new Set((D.request || []).map(([s, ri, d]) => s + ':' + ri + ':' + d));
  return requests.has(si + ':' + r + ':' + dir);
}
/** A route's departures after a minute of the day not offered: the Pumpkin Walk's after the walk closes at 10 PM (the
 *  timetable's 10:07 back from the park isn't guaranteed, its dispatcher says). Set by the route's own page (pumpkin.js). */
export const cutAfter = new Map();
export function timesOn(si, ymd) {
  const per = D.times[si] || {};
  const out = [];
  const seen = new Set();
  for (const sid of servicesOn(ymd)) for (const t of per[sid] || []) {
    if (notRun(t[4], si, sid) || t[0] > (cutAfter.get(t[1]) ?? Infinity)) continue;
    out.push({ min: t[0], r: t[1], h: t[2], dir: t[3], si, trip: t[4], req: onRequest(si, t[1], t[3]) });
    seen.add(t[1]);
  }
  const missing = (D.stops[si].routes || []).filter(r => !seen.has(r) && !routeRunsOn(r, ymd));
  // Not on a holiday: every route is missing then, and a timetable starting within weeks (a January one, at Christmas)
  // would fill the day in.
  if (missing.length && !holidayOn(ymd)) {
    // Each route from the first calendar after that has it, and only that one: on a day before the feed's first
    // (14 Oct, the feed starting the 15th), every route was filled from both calendars ahead, the 15th's and the
    // 21st's, each departure listed twice.
    const from = new Map();   // route → the calendar it's filled from
    const ahead = upcomingServices(ymd).sort((a, b) => D.services.find(s => s.id === a).start.localeCompare(D.services.find(s => s.id === b).start));
    for (const sid of ahead) for (const t of per[sid] || []) if (missing.includes(t[1]) && (from.get(t[1]) ?? sid) === sid && !notRun(t[4], si, sid) && t[0] <= (cutAfter.get(t[1]) ?? Infinity)) {
      from.set(t[1], sid);
      out.push({ min: t[0], r: t[1], h: t[2], dir: t[3], si, trip: t[4], prov: sid, req: onRequest(si, t[1], t[3]) });
    }
  }
  // A detour that names this stop: that route's buses aren't calling here today.
  const closed = A.byStop[D.stops[si].id] ? closedRoutes(si, ymd) : null;
  return (closed && closed.size ? out.filter(t => !closed.has(t.r)) : out).sort((a, b) => a.min - b.min);
}

// ---- the night's last runs. Each evening a route's final trip may run only part of the way out from the
// Transit Center (the 8:30s, weekdays), so a stop's last departures get a word: the last trip that covers the
// whole route, and the partial one after it, with where it ends. Every loop run is a full one.
let tripMeta = null;
const wholeTrips = {};   // route:direction → its fullest trip, for the order its stops really come in
function metaOf(ti) {
  if (!tripMeta) {
    tripMeta = new Map();
    const most = {};
    for (const [si, per] of Object.entries(D.times)) for (const rows of Object.values(per)) for (const [m, r, , d, t] of rows) {
      let x = tripMeta.get(t);
      if (!x) tripMeta.set(t, x = { r, d, stops: new Set(), seq: [] });
      if (!x.stops.has(+si)) { x.stops.add(+si); x.seq.push([m, +si]); }
    }
    const whole = wholeTrips;   // route:direction → a trip that covers it all, its stops in the order it calls
    for (const x of tripMeta.values()) { const k = x.r + ':' + x.d; if (!most[k] || x.stops.size > most[k]) { most[k] = x.stops.size; whole[k] = x; } }
    for (const [ti, x] of tripMeta) {
      const k = x.r + ':' + x.d;
      x.partial = !(D.hub.loops || []).includes(x.r) && x.stops.size < most[k];
      // Where a partial trip ends: the timetable drops a trip's final stop, so it's the stop a full trip calls at next.
      // Its furthest stop by the full trip's order: two stops can share a minute.
      const order = whole[k].seq.slice().sort((p, q) => p[0] - q[0]).map(p => p[1]);
      const i = Math.max(...[...x.stops].map(si => order.indexOf(si)));
      const te = tripEnd(ti);
      x.end = te ? te.si : i >= 0 && i + 1 < order.length ? order[i + 1] : null;
    }
  }
  return tripMeta.get(ti);
}
/** A trip's route and direction. */
export function tripRoute(ti) {
  const m = metaOf(ti);
  return m ? { r: m.r, dir: m.d } : null;
}
/** The trip the live feed means by a name, as an index; undefined for one the timetable hasn't. Two calendars can run
 *  one name differently (New Year's Eve's last loops end at the Transit Center, an ordinary day's go round again), and
 *  the timetable has it once for each: the one that runs that day, else the first. */
let named = null, namedOn = '';
export function tripNamed(id, ymd = now().ymd) {
  if (!named || namedOn !== ymd) {
    const on = servicesOn(ymd), running = new Set();
    for (const per of Object.values(D.times)) for (const sid in per) if (on.has(sid)) for (const t of per[sid]) running.add(t[4]);
    named = new Map(); namedOn = ymd;
    D.trips.forEach((x, i) => { if (!named.has(x) || (running.has(i) && !running.has(named.get(x)))) named.set(x, i); });
  }
  return named.get(id);
}
/** The trip a bus runs after this one today, by the timetable's blocks; undefined at the end of its day. */
export function nextTrip(ti, ymd) {
  for (const sv of servicesOn(ymd)) { const n = D.next && D.next[sv] && D.next[sv][ti]; if (n !== undefined) return n; }
}
/** The trip a bus ran before this one today; undefined at the start of its day. */
const prevIdx = new Map();   // service → { trip: the trip before it }, built once (a scan of every trip, per ask, was the planner's second cost)
export function prevTrip(ti, ymd) {
  for (const sv of servicesOn(ymd)) {
    if (!prevIdx.has(sv)) { const m = new Map(); for (const [k, v] of Object.entries((D.next && D.next[sv]) || {})) m.set(v, +k); prevIdx.set(sv, m); }
    const p = prevIdx.get(sv).get(ti);
    if (p !== undefined) return p;
  }
}
/** A route's last trip today, one way when `dir` is given: of its trips today, the one that ends last. Not simply the last to leave the Transit
 *  Center: the feed cuts a loop's trips elsewhere, so its last run may not pass the Transit Center at all. */
/** A route's family: the halves a timetable splits one route into by time of day (Connect's 16 AM and 16 PM, a few
 *  runs each), one route to a rider. Itself alone for most. */
export const familyKey = ri => D.routes[ri].short.replace(/\s+(AM|PM)$/i, '');
export const family = ri => D.routes.map((r, i) => i).filter(i => familyKey(i) === familyKey(ri));
/** One of a route's halves: a rider's one route, its badge the number alone, the half said in words where it matters. */
export const isHalf = ri => family(ri).length > 1;
/** A family's routes by its key ('16'): its halves; none for a key no route has. */
export const familyOf = k => D.routes.map((r, i) => i).filter(i => familyKey(i) === k);
/** Another operator's route run on the agency's road (opOf), every stop of it a stop of one route's (its halves
 *  together): that route's key ('16' for the Preston commuter, a midday 16), the narrowest such where two would hold
 *  it; null where none does. From the timetable's stops alone. */
let roads = null;
export function roadOf(ri) {
  if (!roads) {
    roads = new Map();
    const stopsOf = k => new Set(familyOf(k).flatMap(i => Object.values(D.routes[i].stops || {}).flat()));
    const keys = [...new Set(D.routes.map((r, i) => r.op ? null : familyKey(i)).filter(k => k !== null))].map(k => ({ k, s: stopsOf(k) }));
    D.routes.forEach((r, i) => {
      if (!r.op) return;
      const own = Object.values(r.stops || {}).flat();
      const fits = own.length ? keys.filter(x => own.every(si => x.s.has(si))).sort((a, b) => a.s.size - b.s.size) : [];
      roads.set(i, fits.length ? fits[0].k : null);
    });
  }
  return roads.get(ri) ?? null;
}
/** A route's road as a rider has it: its family (16 AM and PM), with another operator's route on that road (the
 *  Preston commuter's midday run), or the road of the operator's route asked about. The day's last bus, the way on from
 *  a stop and a search for the number go by it. */
export const corridorKey = ri => opOf(ri) ? roadOf(ri) ?? 'op:' + ri : familyKey(ri);
export const corridor = ri => D.routes.map((r, i) => i).filter(i => corridorKey(i) === corridorKey(ri));
/** Another operator's routes on a route's road: the Preston commuter on 16's. */
export const kinOf = ri => corridor(ri).filter(i => !!opOf(i) && i !== ri);
/** The part of the day a route's runs are: the middle of its day, from its first run's start to its last's end, on
 *  any of its days ('morning' 16 AM, 'midday' the Preston commuter, 'evening' 16 PM). For saying a half in words. */
const partOf = new Map();   // route → { lo, hi, part }: its day's first start and last end, and the part of the day
function spanOf(ri) {
  if (!partOf.has(ri)) {
    metaOf(-1);
    let lo = Infinity, hi = -Infinity;
    for (const [ti, x] of tripMeta) {
      if (x.r !== ri || !x.seq.length) continue;
      const st = x.seq.map(p => p[0]), e = tripEnd(ti);
      lo = Math.min(lo, ...st); hi = Math.max(hi, e ? e.min : Math.max(...st));
    }
    const mid = (lo + hi) / 2;
    partOf.set(ri, { lo, hi, part: !isFinite(mid) ? '' : mid < 660 ? 'morning' : mid < 900 ? 'midday' : mid < 1020 ? 'afternoon' : 'evening' });
  }
  return partOf.get(ri);
}
export const dayPart = ri => spanOf(ri).part;
/** Which of its route's buses that day a trip's bus is, by the timetable's blocks (tools/reduce.py `buses`): { n, of },
 *  the second of the Blue Loop's three { n: 2, of: 3 }, the number Connect's dispatch knows it by (B2) all day,
 *  whichever vehicle runs it. Null where its route has one bus that day, or the trip is in no block. */
let busIdx = null;   // service → Map(trip → { n, of, key })
export function busOf(ti, ymd) {
  if (!busIdx) {
    busIdx = new Map();
    for (const [sv, fams] of Object.entries(D.buses || {})) {
      const m = new Map();
      for (const [key, bl] of Object.entries(fams)) bl.forEach((ts, k) => ts.forEach(t => m.set(t, { n: k + 1, of: bl.length, key })));
      busIdx.set(sv, m);
    }
  }
  for (const sv of servicesOn(ymd)) { const x = busIdx.get(sv) && busIdx.get(sv).get(ti); if (x) return x; }
  return null;
}
/** How many buses a route family (familyKey) runs that day, where it runs two or more; 0 otherwise. */
export function routeBuses(key, ymd) {
  for (const sv of servicesOn(ymd)) { const bl = D.buses && D.buses[sv] && D.buses[sv][key]; if (bl) return bl.length; }
  return 0;
}
/** Of a route's family, the half on the road now or next today (its soonest run not yet finished); the route itself
 *  when it's alone or nothing more runs today. At a stop (`si`), of the halves that call there only: a stop of 16 PM's
 *  alone is never 16 AM's. */
export function familyNow(ri, clockNow, si) {
  let fam = family(ri);
  if (si !== undefined) { const at = fam.filter(r => Object.values(D.routes[r].stops || {}).some(s => s.includes(si))); if (at.length) fam = at; if (!at.includes(ri) && at.length) ri = at[0]; }
  if (fam.length < 2) return fam[0] ?? ri;
  let best = null;
  for (const r of fam) {
    const done = new Set();
    for (const si of new Set(Object.values(D.routes[r].stops || {}).flat())) for (const t of timesOn(si, clockNow.ymd)) {
      if (t.r !== r || done.has(t.trip)) continue;
      done.add(t.trip);
      const st = tripStops(t.trip), te = tripEnd(t.trip);
      if (!st.length || (te ? te.min : st[st.length - 1][0]) < clockNow.min) continue;
      const k = Math.max(st[0][0], clockNow.min);
      if (!best || k < best.k) best = { r, k };
    }
  }
  // Nothing more today: the half that starts the day (the morning's), its runs the next to come.
  return best ? best.r : fam.reduce((a, b) => spanOf(b).lo < spanOf(a).lo ? b : a);
}
export function lastTripOn(ri, ymd, dir) {
  const seen = new Set(Object.values(D.routes[ri].stops || {}).flat());
  let best = null, end = -1;
  const done = new Set();
  for (const si of seen) for (const t of timesOn(si, ymd)) {
    if (t.r !== ri || done.has(t.trip) || (dir !== undefined && String(t.dir) !== String(dir))) continue;
    done.add(t.trip);
    const st = tripStops(t.trip), te = tripEnd(t.trip), last = te ? [te.min, te.si] : st[st.length - 1], e = last ? last[0] : -1;
    if (e > end) { end = e; best = { trip: t.trip, dir: t.dir, h: t.h, start: st[0], end: last }; }
  }
  return best;
}
/** Whether a rider on trip `a` can keep their seat into `b`, the trip its bus runs next: `b` leaves no more than 45
 *  minutes after `a` gets in, whatever route it's on (a Saturday's 3 becomes the 8 at the Transit Center). The one join
 *  longer is where the bus goes out of service: 16's morning runs, then its afternoon ones. */
export function staysOn(a, b) {
  const ea = tripEnd(a), sa = tripStops(a), sb = tripStops(b);
  return sb.length > 0 && sa.length > 0 && sb[0][0] - (ea ? ea.min : sa[sa.length - 1][0]) <= 45;
}
/** The run a trip is part of: its block's trips on the same route with no more than 45 minutes between, as trip
 *  indices in order. An out-and-back (15's to Preston and back, 12's to Hyrum) is one run of two timetable trips: the
 *  bus turns round at the far end and comes back, and nothing should read as if it ended there. */
export function runOf(ti, ymd) {
  const r = tripRoute(ti);
  if (!r) return [ti];
  // Both ends on the route: walking back, `b` is the run's own first trip, so it's `a` that may be another route's (a
  // Saturday's 1 at 12:30 had the 9 before it at noon taken in).
  const linked = (a, b) => { const ra = tripRoute(a), rb = tripRoute(b); return !!ra && !!rb && ra.r === r.r && rb.r === r.r && staysOn(a, b); };
  const run = [ti];
  for (let p = prevTrip(ti, ymd); p !== undefined && run.length < 12 && linked(p, run[0]); p = prevTrip(p, ymd)) run.unshift(p);
  for (let n = nextTrip(ti, ymd); n !== undefined && run.length < 12 && linked(run[run.length - 1], n); n = nextTrip(n, ymd)) run.push(n);
  return run;
}
/** The route a route's buses become that day, and the one they come in as: a Saturday's 2 leaves the Transit Center as
 *  the 5 every run, and comes in as it. { to, from }, each a route or null: only where every run of it that carries on
 *  (staysOn) carries on as the one other route, never as itself. */
export function swapsOn(ri, ymd) {
  const to = new Set(), from = new Set(), fam = familyKey(ri);
  let own = false;
  for (const sv of servicesOn(ymd)) for (const [a, b] of Object.entries((D.next && D.next[sv]) || {})) {
    const ra = tripRoute(+a), rb = tripRoute(b);
    if (!ra || !rb || (ra.r !== ri && rb.r !== ri) || !staysOn(+a, b)) continue;
    if (familyKey(ra.r) === fam && familyKey(rb.r) === fam) own = true;
    else if (ra.r === ri) to.add(rb.r); else from.add(ra.r);
  }
  const one = x => !own && x.size === 1 ? [...x][0] : null;
  return { to: one(to), from: one(from) };
}
/** Whether every trip of a route's way carries on from one of its other way's, by the timetable's blocks: the way back
 *  of an out-and-back, the same bus come round (15's from Richmond; the Preston commuter's from the Transit Center, its
 *  bus Preston's). False where a run starts on the way. */
let prevAll = null;   // trip → the trips run just before it, every calendar's blocks
export function carriesOn(ri, dir) {
  metaOf(-1);
  if (!prevAll) { prevAll = new Map(); for (const nx of Object.values(D.next || {})) for (const [a, b] of Object.entries(nx)) (prevAll.get(b) || prevAll.set(b, []).get(b)).push(+a); }
  let any = false;
  for (const [ti, x] of tripMeta) {
    if (x.r !== ri || String(x.d) !== String(dir)) continue;
    any = true;
    if (!(prevAll.get(ti) || []).some(p => { const m = tripMeta.get(p); return !!m && m.r === ri && String(m.d) !== String(dir); })) return false;
  }
  return any;
}
/** Where a trip ends and when, { si, min }: its last stop, which the departures leave out (nobody boards there).
 *  Null for a timetable built before it was kept. */
export function tripEnd(ti) {
  const e = D.ends;
  return e && e[2 * ti] !== undefined && e[2 * ti] >= 0 ? { si: e[2 * ti], min: e[2 * ti + 1] } : null;
}
/** Whether a trip runs only part of its route (an evening's last), and the stop it ends at when it does. */
export function runEnd(ti) {
  const m = metaOf(ti);
  return m ? { partial: m.partial, end: m.end } : null;
}
/** A trip's stops in the order it calls, each [minute, stop], for the line of stops a bus runs to this one. */
const tripStopsOf = new Map();   // once a trip: the timetable doesn't move, and the planner asks for a trip's stops thousands of times a search
export function tripStops(ti) {
  if (tripStopsOf.has(ti)) return tripStopsOf.get(ti);
  const m = metaOf(ti);
  if (!m) return [];
  // two stops in the same minute go in the order the route calls at them
  const order = (D.routes[m.r].stops || {})[m.d] || [], at = si => { const i = order.indexOf(si); return i < 0 ? 1e4 : i; };
  const out = m.seq.slice().sort((a, b) => a[0] - b[0] || at(a[1]) - at(b[1]));
  tripStopsOf.set(ti, out);
  return out;
}
/** A route's stops in the order its buses call at them. A numbered route's from its fullest trip (the stored order
 *  can be off), any that trip misses slotted in before the stop that follows them in the stored order. A loop's is
 *  the stored order, which is right, turned to start at its Transit Center stop, where every run begins. */
export function routeOrder(ri, dir) {
  metaOf(-1);
  const stored = (D.routes[ri].stops || {})[String(dir)] || [];
  if ((D.hub.loops || []).includes(ri)) {
    const once = stored.filter((si, k) => stored.indexOf(si) === k);
    const bay = (D.hub.bays.find(b => b.routes.includes(ri)) || {}).stop, i = once.indexOf(bay);
    return i > 0 ? once.slice(i).concat(once.slice(0, i)) : once;
  }
  const w = wholeTrips[ri + ':' + dir];
  if (!w) return stored;
  const order = w.seq.slice().sort((a, b) => a[0] - b[0]).map(([, si]) => si);
  [...stored].reverse().forEach((si, k, rev) => { if (order.includes(si)) return; const next = rev.slice(0, k).reverse().find(x => order.includes(x)); order.splice(next === undefined ? order.length : order.indexOf(next), 0, si); });
  return order;
}

// ---- where a route's direction goes, worked out from the timetable when the feed's headsign says only
// 'Northbound' or 'Route 06'. The far end names it: the hub when the way ends there; the town it reaches (Hyrum,
// Richmond, Preston), any town but the hub's own; the campus, from OpenStreetMap; a town the route's GTFS
// description names (11's Nibley, whose stops the grid files under Logan); a landmark by the last stop, from the
// pamphlet if there is one, else OpenStreetMap; failing all, the last stop's street. A way that starts and ends at
// the hub is the places its description lists. Nothing here is Cache Valley's: GTFS and OpenStreetMap give it all,
// so another system's names come out the same way.
const dirNames = new Map();
export function dirName(ri, dir) {
  const k = ri + ':' + dir;
  if (dirNames.has(k)) return dirNames.get(k);
  metaOf(-1);
  const w = wholeTrips[k];
  if (!w) { dirNames.set(k, null); return null; }
  let ti = -1;
  for (const [t, x] of tripMeta) if (x === w) { ti = t; break; }
  const seq = w.seq.slice().sort((a, b) => a[0] - b[0]).map(([, si]) => si);
  const te = ti >= 0 ? tripEnd(ti) : null, end = te ? te.si : seq[seq.length - 1], start = seq[0];
  const r = D.routes[ri], e = D.stops[end];
  const town = t => (t || '').replace(/,\s*[A-Z][a-z]+$/, '');   // 'Preston, Idaho' is Preston
  const home = town(D.hub.town || '');   // the hub's own town names nothing: every way starts there
  let out = null;
  if (e.hub && !D.stops[start].hub) out = { text: D.hub.name };
  else if (e.hub) out = r.desc ? { text: r.desc.replace(/,\s*/g, ' · '), places: true } : null;
  else if (e.town && town(e.town) !== home) out = { text: town(e.town) };
  else {
    const byDist = list => list.slice().sort((a, b) => distance(e.lat, e.lon, a.lat, a.lon) - distance(e.lat, e.lon, b.lat, b.lon));
    const near = (list, m) => list.filter(p => distance(e.lat, e.lon, p.lat, p.lon) <= m);
    const towns = new Set(D.stops.map(s => town(s.town)).filter(t => t && t !== home));
    const named = (r.desc || '').split(/,\s*/).map(x => x.trim()).find(x => towns.has(x));
    const LANDMARK = /^(Library|Park|School|College|Hospital|Clinic|City hall|Government office|Sports center|Stadium|Grocery|Mall|Department store|Museum|Community center|Post office)$/;
    if (O.campus && near(O, 200).some(p => p.word === O.campus)) out = { text: O.campus };
    else if (named) out = { text: named };
    else { const p = byDist(near(P, 250))[0] || byDist(near(O, 250).filter(p => LANDMARK.test(p.word)))[0]; out = { text: p ? p.name : e.name }; }
  }
  if (out) out.si = end;   // the stop it names: a run ending there gets there (ui.js arrives)
  dirNames.set(k, out);
  return out;
}

const lastCache = new Map();
/** 'Last full run', 'Last run (partial, to 290 South 100 East)', or null, for a departure on its service day. The last
 *  of its road's (corridor): a route's halves and another operator's run on it count as one, so 16 AM's 7:43 isn't
 *  the last at 2281 North Main with the Preston commuter's 12:38 and 16 PM's 7:23 PM still to come. */
/** Its road's departures (corridor: a route's halves and another operator's run on it as one) from a departure's stop
 *  on its service day, the timetable's, in order: for the stop's next bus, its road's last today (ui.js lastLine). */
export function roadRuns(t) {
  if (t.trip === undefined || t.si === undefined) return [];
  const ymd = t.ymd || now().ymd, road = new Set(corridor(t.r));
  return timesOn(t.si, ymd).filter(x => road.has(x.r) && x.trip !== undefined).map(r => ({ ...r, ymd }));
}
/** What a run does that a part-way last doesn't: a 'full loop', from the Transit Center and back to it; a 'full
 *  trip', another's. */
export function allTheWay(ti) {
  const st = tripStops(ti), te = tripEnd(ti);
  return 'full ' + (st.length && D.stops[st[0][1]].hub && te && D.stops[te.si].hub ? 'loop' : 'trip');
}
export function lastRun(t) {
  if (t.trip === undefined || t.si === undefined) return null;
  const ymd = t.ymd || now().ymd, key = t.si + '|' + ymd + '|' + corridorKey(t.r);
  let words = lastCache.get(key);
  if (!words) {
    words = new Map();
    const road = new Set(corridor(t.r));
    const rows = timesOn(t.si, ymd).filter(x => road.has(x.r) && x.trip !== undefined);
    const last = rows[rows.length - 1];
    if (last) {
      const m = metaOf(last.trip);
      if (m && m.partial) {
        words.set(last.trip, 'Last run (partial' + (m.end !== null ? ', to ' + D.stops[m.end].name : '') + ')');
        const full = [...rows].reverse().find(x => !metaOf(x.trip)?.partial);
        if (full) words.set(full.trip, 'Last full run');
      } else words.set(last.trip, 'Last full run');
    }
    lastCache.set(key, words);
  }
  return words.get(t.trip) || null;
}

let routeDays = null;
/** Whether a route has any trip anywhere under today's calendars: if it does, its absence at a stop is real. */
export function routeRunsOn(ri, ymd) {
  if (!routeDays) {
    routeDays = {};
    for (const per of Object.values(D.times)) for (const [sid, list] of Object.entries(per)) for (const t of list) (routeDays[sid] = routeDays[sid] || new Set()).add(t[1]);
  }
  for (const sid of servicesOn(ymd)) if (routeDays[sid] && routeDays[sid].has(ri)) return true;
  return false;
}

/** The routes out of season: none of their runs left today (the last a quarter hour gone) and none in the three weeks
 *  after. A season's route after its last night, the Pumpkin Walk's on 20 Oct 2026 (the feed keeps it, its calendar
 *  run out), goes from the map, the routes and search with its tab (pumpkin.js), at the same minute; and is back three
 *  weeks before its next first night. By the timetable alone, no route named. Once a minute. */
const SEASON_DAYS = 21;
let routeMins = null, offKey = '', offSet = new Set();
const aheadOn = new Map();   // a day → the routes running on one of the SEASON_DAYS after it
export function offSeason(c = now()) {
  const key = c.ymd + ':' + c.min + ':' + [...cutAfter.values()].join();
  if (key === offKey) return offSet;
  if (!routeMins) {   // a calendar's minutes for each of its routes, latest last
    routeMins = {};
    for (const per of Object.values(D.times)) for (const [sid, list] of Object.entries(per)) for (const t of list) ((routeMins[sid] ||= {})[t[1]] ||= []).push(t[0]);
    for (const by of Object.values(routeMins)) for (const r in by) by[r].sort((a, b) => a - b);
  }
  if (!aheadOn.has(c.ymd)) {
    const on = new Set();
    for (let k = 1; k <= SEASON_DAYS; k++) { const ymd = dayFrom(c.ymd, k).ymd; D.routes.forEach((r, ri) => { if (!on.has(ri) && routeRunsOn(ri, ymd)) on.add(ri); }); }
    aheadOn.set(c.ymd, on);
  }
  const ahead = aheadOn.get(c.ymd);
  // a route's last today, and yesterday's past midnight (its minutes past 1440): as timesOn offers them (cutAfter)
  const lastOn = (ymd, ri) => { let m = -Infinity; for (const sid of servicesOn(ymd)) { const ms = (routeMins[sid] || {})[ri]; if (ms) for (let i = ms.length - 1; i >= 0; i--) if (ms[i] <= (cutAfter.get(ri) ?? Infinity)) { m = Math.max(m, ms[i]); break; } } return m; };
  const yday = dayFrom(c.ymd, -1).ymd;
  const off = D.routes.map((r, ri) => ri).filter(ri => !ahead.has(ri) && c.min > lastOn(c.ymd, ri) + 15 && c.min > lastOn(yday, ri) - 1440 + 15);
  // A timetable run out (its calendars ended, the next not in yet) isn't every route's season over: a season is a route
  // or two while the agency runs the rest. Then the whole network stays drawn, without times, as it was before seasons.
  offSet = new Set(D.routes.some((r, ri) => !r.op && !off.includes(ri)) ? off : []);
  offKey = key;
  return offSet;
}
/** A stop of routes out of season alone (the Pumpkin Walk's two after its last night): off the map, out of search and
 *  the stops near you, as its routes are. */
const offOf = off => si => { const rs = D.stops[si].routes; return off.size > 0 && rs.length > 0 && rs.every(ri => off.has(ri)); };

/** The next departures from a stop, rolling into the days ahead. Each carries day (0 = today) and ymd. */
/** Set by the live module: a departure today as the realtime feed has it, with `min` moved to the predicted
 *  minute and `live` set, or `gone` when the bus has already been. Untouched when the feed has nothing. */
export let live = t => t;
export function setLive(fn) { live = fn; }
export function nextAt(si, n = 7, clockNow = now(), days = 8, filter = null) {
  const out = [];
  for (let day = 0; day < days && out.length < n; day++) {
    const ymd = dayFrom(clockNow.ymd, day).ymd;
    let rows = timesOn(si, ymd);
    // A late bus is still coming: today's rows from an hour and a half back, each with the feed's word. Only those, and
    // only the route asked for: every row of the day through the feed made the Transit Center's board, a bay's day of
    // every route's departures for each route's next three, a beat on a phone.
    if (day === 0) rows = rows.filter(t => t.min >= clockNow.min - 90 && (!filter || filter(t))).map(live).filter(t => !isGone(t, clockNow)).sort((a, b) => a.min - b.min);
    for (const t of rows) {
      if (filter && !filter(t)) continue;
      out.push({ ...t, day, ymd });
      if (out.length >= n) break;
    }
  }
  return out;
}

/** What today looks like at a stop: everything, the last one, and whether the system runs at all. */
export function today(si, clockNow = now()) {
  const all = timesOn(si, clockNow.ymd);
  const left = all.filter(t => t.min >= clockNow.min);
  return { all, left, last: all.length ? all[all.length - 1] : null, systemRuns: agencyRuns(clockNow.ymd) };
}

/** The agency's whole timetable on a day, as one string to compare by: every stop's times and routes, whichever
 *  calendars they're in. By the calendars on that day, each lot read once. */
const daySigs = new Map();
function daySig(ymd) {
  opServices ??= new Set(D.routes.filter(r => r.op).map(r => r.op.service));
  const ids = [...servicesOn(ymd)].filter(id => !opServices.has(id)).sort(), k = ids.join();
  if (!daySigs.has(k)) daySigs.set(k, Object.entries(D.times).map(([si, per]) => si + '=' + ids.flatMap(id => (per[id] || []).map(t => t[0] + ':' + t[1] + ':' + t[3])).sort().join()).join(';'));
  return daySigs.get(k);
}
/** The next day a new timetable starts, within 45 days: the "new timetable" notice. Only where the times change: a
 *  calendar starting isn't enough. Connect's feed cut its own at the holidays (24 to 25 Dec, 26 to 30, 31 to 1 Jan, then
 *  on), the same times in each, and home said 'New timetable starts Thu 24 Dec'. So the calendar's first two weeks of
 *  ordinary days (no holiday, nor one that ends early) against the same weekday last before it. A service of one day
 *  alone is that day's. The feed's first calendar has nothing before it: new as it stands. */
export function newTimetable(clockNow = now()) {
  opServices ??= new Set(D.routes.filter(r => r.op).map(r => r.op.service));
  const odd = ymd => !!holidayOn(ymd) || !!(D.short && D.short[ymd]);
  const own = D.services.filter(s => s.start !== s.end && !opServices.has(s.id));
  const first = own.reduce((m, s) => !m || s.start < m ? s.start : m, null);
  const starts = [...new Set(own.map(s => s.start))].filter(d => d > clockNow.ymd && dayDiff(clockNow.ymd, d) <= 45).sort();
  for (const start of starts) {
    const ids = new Set(own.filter(s => s.start === start).map(s => s.id));
    for (let k = 0; k < 14; k++) {
      const is = dayFrom(start, k).ymd;
      if (odd(is) || ![...servicesOn(is)].some(id => ids.has(id))) continue;
      if (start === first) return start;
      let was = dayFrom(is, -7).ymd;
      while (was >= first && (was >= start || odd(was))) was = dayFrom(was, -7).ymd;
      if (was >= first && daySig(is) !== daySig(was)) return start;
    }
  }
  return null;
}

/** Whether a stop's own departures differ under the timetable starting `start`: each weekday's first week on it
 *  against the same weekday the week before. Only then is "new timetable" worth telling a rider at this stop. */
export function timesChange(si, start) {
  if (!start) return false;
  // The timetable's own rows only, and a day the feed covers: the week before can begin before its first calendar (a
  // feed starting Thursday the 15th, the new times on Wednesday the 21st), and that Wednesday was the stand-in rows
  // filled from the calendars ahead, never the same, so every stop said 'New timetable'.
  const first = D.services.reduce((m, s) => !m || s.start < m ? s.start : m, null);
  // The agency's routes only: another operator's (opOf) keeps its own calendar, its holidays no new timetable.
  const key = ymd => timesOn(si, ymd).filter(t => !t.prov && !opOf(t.r)).map(t => t.min + ':' + t.r).join(',');
  // Nor a holiday or a day that ends early, either side, but that weekday a week further off: a timetable starting the
  // week after Christmas, the same times at this stop, differed from Christmas Day's none and Christmas Eve's few.
  const usual = (ymd, step) => { while (holidayOn(ymd) || (D.short && D.short[ymd])) ymd = dayFrom(ymd, step).ymd; return ymd; };
  for (let k = 0; k < 7; k++) {
    const was = usual(dayFrom(start, k - 7).ymd, -7), is = usual(dayFrom(start, k).ymd, 7);
    if (first && was < first) continue;
    if (key(is) !== key(was)) return true;
  }
  return false;
}

/** 'no buses Sunday': the days with no service between two days, so a next bus on Monday isn't read as tomorrow's. */
export function quietWords(fromYmd, toYmd) {
  const q = [];
  for (let k = 1; k < 14; k++) { const d = dayFrom(fromYmd, k).ymd; if (d >= toYmd) break; if (!agencyRuns(d)) q.push(dayName(d)); }
  return q.length ? 'no buses ' + q.join(' or ') : '';
}
/** A day's shape at a stop, '12:00–6:30 PM, hourly': for Saturdays, which run shorter and thinner than weekdays.
 *  The frequency only when every route here keeps the same one. */
export function dayShape(si, ymd) {
  const rows = timesOn(si, ymd);
  if (!rows.length) return '';
  const byRoute = {};
  for (const t of rows) (byRoute[t.r] ||= []).push(t.min);
  const usual = Object.values(byRoute).map(ms => {
    const gaps = ms.slice(1).map((m, i) => m - ms[i]), n = {};
    for (const g of gaps) n[g] = (n[g] || 0) + 1;
    return +(Object.entries(n).sort((a, b) => b[1] - a[1])[0] || [0])[0];
  });
  const g = usual.every(x => x === usual[0]) ? usual[0] : 0;
  const mins = rows.map(t => t.min);
  return clockText(Math.min(...mins)).replace(/ (AM|PM)$/, m => Math.min(...mins) < 720 === Math.max(...mins) < 720 ? '' : m) + '–' + clockText(Math.max(...mins)) + (g === 60 ? ', hourly' : g ? ', every ' + g + ' min' : '');
}

/** The next day with service from today, for the "resumes" line. */
export function nextServiceDay(clockNow = now()) {
  for (let day = 1; day < 14; day++) {
    const ymd = dayFrom(clockNow.ymd, day).ymd;
    if (agencyRuns(ymd)) return ymd;
  }
  return null;
}

/** Every minute three or more of the numbered routes leave the Center together is a group, as the board's own list
 *  groups them (hub.js nextHour). The file's pulse (tools/reduce.py) was the minutes at least half of them leave, so
 *  a Saturday's last group, 1, 5, 7 and 8 at 6:30 PM, and a weekday's first, 11, 12 and 15 at 5:30 AM, weren't: after
 *  6 on a Saturday the board counted to Monday's 6:30 AM, four routes leaving in twenty minutes in the list under it.
 *  Read from the timetable here too, so a file built before the rule changed says the same. */
const GROUP = 3;
function groups() {
  const H = D.hub;
  if (!H || !H.bays) return;
  const ours = new Set(H.pulseRoutes || []), per = {};   // service → minute → the routes leaving then
  for (const b of H.bays) for (const [sid, rows] of Object.entries(D.times[b.stop] || {})) for (const t of rows) {
    if (ours.has(t[1]) && b.routes.includes(t[1])) ((per[sid] ||= {})[t[0]] ||= new Set()).add(t[1]);
  }
  H.pulse = H.pulse || {};
  for (const [sid, mins] of Object.entries(per)) {
    H.pulse[sid] = [...new Set([...(H.pulse[sid] || []), ...Object.keys(mins).filter(m => mins[m].size >= GROUP).map(Number)])].sort((a, b) => a - b);
  }
}
/** The numbered routes leaving the Center together at a group's minute, by the timetable that day. */
export function pulseGroup(p) {
  const ours = new Set(D.hub.pulseRoutes || []), out = new Set();
  for (const b of D.hub.bays) for (const t of timesOn(b.stop, p.ymd)) if (t.min === p.min && ours.has(t.r) && b.routes.includes(t.r)) out.add(t.r);
  return [...out];
}

/** The first of the agency's buses to leave the Center on a day, alone or together: { min, ris }, its minute and the
 *  routes leaving then; null with none. `on(min)`: only the minutes it allows (those still to come). */
export function firstFromHub(ymd, on = () => true) {
  const rows = D.hub.bays.flatMap(b => timesOn(b.stop, ymd).filter(t => b.routes.includes(t.r) && !opOf(t.r) && on(t.min)));
  if (!rows.length) return null;
  const min = Math.min(...rows.map(t => t.min));
  return { min, ris: [...new Set(rows.filter(t => t.min === min).map(t => t.r))] };
}

/** The hub's pulse: next departures where the numbered routes leave together. */
export function nextPulse(n = 1, clockNow = now()) {
  const out = [];
  for (let day = 0; day < 8 && out.length < n; day++) {
    const ymd = dayFrom(clockNow.ymd, day).ymd;
    const mins = new Set();
    for (const sid of servicesOn(ymd)) for (const m of D.hub.pulse[sid] || []) mins.add(m);
    for (const m of [...mins].sort((a, b) => a - b)) {
      if (day === 0 && m < clockNow.min) continue;
      out.push({ min: m, day, ymd });
      if (out.length >= n) break;
    }
  }
  return out;
}

/** Next departures from the hub for a route (all its bays), n of them. */
export function nextFromHub(ri, n = 3, clockNow = now()) {
  const merged = [];
  for (const b of D.hub.bays) if (b.routes.includes(ri)) for (const t of nextAt(b.stop, n, clockNow, 8, t => t.r === ri)) merged.push({ ...t, stop: b.stop });
  merged.sort((a, b) => (a.day - b.day) || (a.min - b.min));
  const seen = new Set(), out = [];
  for (const t of merged) { const k = t.day + ':' + t.min + ':' + t.h; if (!seen.has(k)) { seen.add(k); out.push(t); } }
  return out.slice(0, n);
}

// ---- geography
export function distance(lat1, lon1, lat2, lon2) {
  const dy = (lat2 - lat1) * 111000, dx = (lon2 - lon1) * 111000 * Math.cos(lat1 * Math.PI / 180);
  return Math.hypot(dx, dy);
}
/** Degrees clockwise from north, from the first point to the second; and as one of eight words. */
export function bearing(lat1, lon1, lat2, lon2) {
  const dy = lat2 - lat1, dx = (lon2 - lon1) * Math.cos(lat1 * Math.PI / 180);
  return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
}
/** The stop whose place in the feed is up on the map, asked for by a tap on its alert (stop.js, map.js pinsGeo), by id. */
export const PIN = { shown: '' };
/** The way in a word, for a sentence: 'west', 'northeast'. */
export const compassWord = deg => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(deg / 45) % 8];
export const compass8 = deg => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
export function nearest(lat, lon, n = 8) {
  const off = offOf(offSeason());
  return D.stops.map((s, i) => ({ i, d: distance(lat, lon, s.lat, s.lon) })).filter(x => !off(x.i)).sort((a, b) => a.d - b.d).slice(0, n);
}

/** A stop's number as the agency writes it: Connect's four figures, 0516 where its feed has 516 (the agency's width,
 *  hints' stop_code_digits). '' for a stop without one. */
export const stopNo = s => !s.code ? '' : /^\d+$/.test(s.code) ? s.code.padStart(D.agency.codeDigits || 0, '0') : s.code;

// ---- search: street, number and town, in any order
const norm = s => s.toLowerCase().replace(/[.,]/g, ' ').replace(/\b(street|st)\b/g, 'st').replace(/\b(drive|dr)\b/g, 'dr').replace(/\b(north)\b/g, 'north').replace(/\bn\b/g, 'north').replace(/\bs\b/g, 'south').replace(/\be\b/g, 'east').replace(/\bw\b/g, 'west').replace(/\bhwy\b/g, 'highway').replace(/\s+/g, ' ').trim();
let index = null;
export function search(q, limit = 40) {
  // The Transit Center's bays go by its name too: their stops are named for its street address. A stop's number as
  // the agency writes it (0516) has the feed's (516) in it, so either finds it.
  index = index || D.stops.map((s, i) => ({ i, text: norm(s.name + ' ' + s.town + ' ' + stopNo(s) + ' ' + s.id + ' ' + (s.by || '') + (s.hub ? ' ' + D.hub.name + ' ' + (D.hub.short || '') : '')) }));
  const words = norm(q).replace(/^(?:stop|#)\s*(?=\d+$)/, '').split(' ').filter(Boolean);   // 'stop 516' is its number
  if (!words.length) return [];
  // The Transit Center's bays share one address: the first stands for them all (the screens show it as the Transit Center).
  let hubSeen = false;
  const off = offOf(offSeason());
  const hits = index.filter(e => words.every(w => e.text.includes(w)) && !off(e.i) && (!D.stops[e.i].hub || !(hubSeen || !(hubSeen = true)))).map(e => e.i);
  // Stops with the words in the order given ('500 north' on 500 North) before those with them scattered ('60 North
  // 500 East'); then, in one town, street numbers read in order.
  const phrase = words.join(' ');
  const inOrder = i => D.stops[i].hub || index[i].text.includes(phrase) ? 0 : 1;
  hits.sort((a, b) => {
    const A = D.stops[a], B = D.stops[b];
    return inOrder(a) - inOrder(b) || A.town.localeCompare(B.town) || (parseInt(A.name) || 0) - (parseInt(B.name) || 0) || A.name.localeCompare(B.name);
  });
  return hits.slice(0, limit);
}

/** A route's runs on a day, each its first stop and minute, soonest first: the Preston commuter's 12:00 from Preston.
 *  Once a day and set of alerts (a closed stop drops its times). */
const runsAt = new Map();
export function runsOf(ri, ymd) {
  const k = ri + ':' + ymd, had = runsAt.get(k);
  if (had && had.A === A) return had.out;
  const out = [], done = new Set();
  for (const si of new Set(Object.values(D.routes[ri].stops || {}).flat())) for (const t of timesOn(si, ymd)) {
    if (t.r !== ri || done.has(t.trip)) continue;
    done.add(t.trip);
    const st = tripStops(t.trip), te = tripEnd(t.trip);
    if (st.length) out.push({ trip: t.trip, min: st[0][0], si: st[0][1], end: te ? te.min : st[st.length - 1][0] });
  }
  out.sort((a, b) => a.min - b.min);
  runsAt.set(k, { A, out });
  return out;
}
/** A route's next run from where its runs start, in the week ahead, with its day (0 today) and ymd; `now` when one's on
 *  the road (begun, not ended). Null when none runs in the week. */
export function nextRunOf(ri, clockNow = now()) {
  for (let day = 0; day < 8; day++) {
    const ymd = dayFrom(clockNow.ymd, day).ymd, runs = runsOf(ri, ymd);
    if (!day) { const on = runs.find(x => x.min <= clockNow.min && x.end >= clockNow.min); if (on) return { ...on, day, ymd, now: true }; }
    const n = runs.find(x => day || x.min >= clockNow.min);
    if (n) return { ...n, day, ymd, now: false };
  }
  return null;
}
/** The routes a search names: by number ('12', 'route 12', '#12', '01'; '16' is both of 16's), by letter ('B'), or by
 *  name ('blue', 'green loop'); 'routes', every one. What a routes grid was for, typed. */
export function searchRoutes(q) {
  if (/^(all )?(routes?|buses)$/.test(norm(q))) return D.routes.map((r, i) => i);   // 'routes': the whole list, asked for
  const w = norm(q).replace(/^(route|rt)\s*|^#/, '').replace(/^the\s+/, '').trim();
  if (!w) return [];
  return D.routes.map((r, i) => i).filter(i => {
    const short = D.routes[i].short.toLowerCase(), long = (D.routes[i].long + (opOf(i) ? ' ' + opOf(i).name : '')).toLowerCase();   // another operator's by its name too ('pocatello')
    if (short === w || short.startsWith(w + ' ')) return true;
    if (/^\d+$/.test(w) && parseInt(short) === +w) return true;
    return /[a-z]/.test(w) && w.length >= 3 && w.split(' ').every(x => long.split(' ').some(y => y.startsWith(x)));
  });
}

// ---- what this phone remembers
const RECENT = 'cr-recent';
export function recent() { try { return JSON.parse(localStorage.getItem(RECENT) || '[]').filter(id => id in D.stopById); } catch { return []; } }
export function remember(id) {
  try { localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter(x => x !== id)].slice(0, 4))); } catch { /* private mode */ }
}
const SAVED = 'cr-saved';
export function saved() { try { return JSON.parse(localStorage.getItem(SAVED) || '[]').filter(id => id in D.stopById || id.startsWith('u:')); } catch { return []; } }
export function setSaved(ids) { try { localStorage.setItem(SAVED, JSON.stringify(ids)); } catch { /* private mode */ } }
export function isSaved(id) { return saved().includes(id); }
export function toggleSaved(id) { const s = saved(); setSaved(s.includes(id) ? s.filter(x => x !== id) : [...s, id]); return !s.includes(id); }

export function pref(k, v) {
  try { if (v === undefined) return localStorage.getItem('cr-' + k); if (v === null) localStorage.removeItem('cr-' + k); else localStorage.setItem('cr-' + k, v); } catch { return null; }
}
