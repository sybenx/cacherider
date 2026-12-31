// The map: self-hosted vector tiles, every stop in its routes' colour, the
// route lines, and a card for the stop you tap. Loaded only when first shown.
import * as maplibregl from '../../vendor/maplibre-gl.mjs';
import { layers, namedFlavor } from '../../vendor/basemaps.mjs';
import { D, swapsOn, staysOn, BASE, nearest, stop, PIN, offSeason, route, nextAt, timed, POOL, poolSpan, poolHours, servicesOn, nextServiceDay, holidayOn, offDayWords, nextPulse, distance, stopAlerts, closedRoutes, activeAlerts, alertRoutes, timesOn, tripStops, tripNamed, tripEnd, nextTrip, tripRoute, onRequest, A, P as PLACES, O as OSM_PLACES, routeAlerts, routeOrder, runEnd, prevTrip, lastTripOn, runOf, dirName, family, familyKey, familyNow, isHalf, corridor, corridorKey, kinOf, roadOf, dayPart, nextRunOf, pref, opOf, carriesOn, agencyRuns, keptOn } from '../data.js';
import { now, relative, fmtDay, dayName, clock, clockText, clockShort, metres, dayFrom, isGone, isDue, minsTo } from '../time.js';
import { about as aboutMark, busName, daysOffNote, routeName, html, icon, timedMark, badge, badges, time, sched, corners, stopRow, isLoop, when, loopArrival, liveMark, headsign, lively, fillLater, routeBadgeLink, heard, heardName, closeTo, replaceTo, openTo, routeHref, travel, keptDay } from '../ui.js';
import { nearMe, morph } from '../main.js';
import { nearestTo, whereabouts, spotKey, spotOf, atPath, byWalk, walkWay, steepImage } from '../geo.js';
import { U, live, busNext, stopRowU, nearestUSU, chip, meter, liveTag, heading, loadWords, isStale, lastSeen, offNote, hours, untilWords } from '../usu.js';
import { rt, findBus, offDuty, busNth, busOn, busStops, busPlace, nextStopOf, lateWords, heldAt, busDelay, rtStale, rtSeen, predict, leftEarly, earlyToday, HUB_IN, AT_STOP } from '../rt.js';
import { bays, hubSheet, mount as hubMount, hubLit, hubUnlight, hubPointAt } from './hub.js';
import { routeDay, dayPick, dayRow, mountStrip } from './strip.js';
import { results as searchResults, forMap, placeRows } from './find.js';
import { WIDE_MQ, isWide } from '../wide.js';
import { WREATH, SNOWCAP, TREE, TREE_GIFTS } from './holiday-art.js';
import { alongStreets } from '../roads.js';
import { lightInks, apartInks, hueless, faint, textOn } from '../ink.js';
import { placeStar } from '../places.js';
import { offerHTML, wireOffer } from '../push.js';

// Aerial imagery, for the option: USGS's public-domain mosaic (NAIP over the valley), ends at zoom 16.
const SAT = { tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], maxzoom: 16, attribution: 'Imagery <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS</a>' };
let sat = false;   // aerial imagery: a tap each visit, never remembered
const satOn = () => sat;
const coarse = () => matchMedia('(pointer: coarse)').matches;
const wide = isWide;
/** So wide a stop's page takes the whole screen, map and all: a tap on the map shows its card instead. */
/** A stop link opened on the Map tab of a wide screen becomes its page, without a history entry to loop back into.
 *  In place by replaceTo, as every address the map puts in place of another (ui.js): location.replace left the entry
 *  no state, and where the browser can't say it was the same step (no Navigation API: Safari) it was stamped with the
 *  address it replaced, so a sheet put away after it (closeTo) added the map again and the first Back did nothing. */
const asPage = hash => { if (location.hash !== hash) replaceTo(hash); };

let focusRoute;   // the route whose page is open, its stops in its colour
let fitSize = '', map = null, ready = false, selected = null, uHilite = '', meMarker = null, pinMarker = null, flavorName = null, lastFocused = null;
const busMarkers = new Map();   // bus id → { marker, el }
let selectedBus = null, selectedU = null;
let pickFor = null;   // the stop directions are wanted to, while the map is asked where from
let pickTo = null;
let pickMe = false;   // the map asked where the rider is (no location to be had, or none wanted): a tap says
let pickNow = false;  // beside a wide screen's directions page: a click is the other end, straight away, no card first    // the spot directions are wanted from, while the map is asked where to
let hiLines = [], hiLoops = [];   // Connect route indices and shuttle route ids whose lines are drawn on top
let runRoutes = [];   // the routes whose way on is drawn from a picked bus or stop: their buses stay bright, the rest dim
let runLoops = [];    // the shuttle loops whose way on is drawn, likewise
// The street map is one small file a tile, cut from OpenStreetMap by tools/tiles.py; tiles/tiles.json says how far it reaches.
let TILES = { minzoom: 10, maxzoom: 15, bounds: [-111.98, 41.58, -111.68, 42.16] };
const col = document.getElementById('mapcol');
/** A route's colour for the dark map: the darker ones (the greens of 9 and 11, the purples, 16's navy) mixed toward
 *  white just until they stand off the dark basemap; bright ones as they are. Badges keep the true colours. */
/** `k` of a colour over the rest of the paper: a line faded back by colour, not opacity, so two ways of a route
 *  up one road (12's, both sides of Main) don't add up to a brighter line than the rest. */
function mix(hex, paper, k) {
  const c = i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k + parseInt(paper.slice(i, i + 2), 16) * (1 - k));
  return '#' + [1, 3, 5].map(i => c(i).toString(16).padStart(2, '0')).join('');
}
/** The map's paper, what a colour fades back into. */
const paperOf = (dk = dark()) => dk ? '#101214' : '#f2f2f3';
/** A colour faded back: what's done for the day, and the rest when a route or bus is picked. Every route line, stop,
 *  shuttle loop and POOL pickup alike. */
const faded = (hex, dk = dark()) => mix(hex, paperOf(dk), 0.3);
/** Done for the day (doneToday), drawn: at the town's zoom in its faded colour, in at the streets its own, blended
 *  between; `own` and `gone` expressions, the feature's `done` saying which. A marker drawn from an image can't blend,
 *  so it turns at the middle of that (townIcon), its faded image made beside its own. */
const DONE = ['==', ['get', 'done'], true];
const townFade = (own, gone) => ['interpolate', ['linear'], ['zoom'], 13, ['case', DONE, gone, own], 15, own];
const townIcon = (far, near) => ['step', ['zoom'], far, 14, near];
/** Within a layer, what's still running drawn over what's done, at any zoom: in at the streets the done lines are
 *  their own colours again, and the shuttle's done loops covered the Evening Express where they share a road. */
const RUNNING_ON_TOP = ['case', DONE, 0, 1];
const NOT_KIN = ['!', ['to-boolean', ['get', 'kin']]];   // a line of the road's own route (shapes(): `kin`)
/** The shuttle's loops: one with a bus out on it now over one within its hours with none, over one done for the day.
 *  Its hours alone don't say: the Evening Express is listed 7 AM to 10 PM, and drawn over the day's loops all day. */
const U_ON_TOP = ['case', ['==', ['get', 'on'], true], 2, DONE, 0, 1];
let darkOf = null;   // a Connect route's colour → its dark map shade, drawn apart where two are alike (data.js)
/** A route's line on the light map: pale ones sunk to show, and a pair that came out alike parted (ink.js). */
let lightOf = null;
function sinkLine(hex) {
  lightOf ??= lightInks(D.routes.map(r => ({ color: r.color, second: r.gtfsText })));
  return lightOf.get(hex.slice(1).toUpperCase()) || hex;
}
/** A shuttle loop's colour as the map draws it, its lines, stop squares and buses alike: apart from Connect's lines as
 *  drawn in this mode (ink.js apartInks), the dark map's worked out in its own colours. */
let uInk = null;
function uink(ri) {
  const k = (dark() ? 'd' : 'l') + U.routes.length;
  if (!uInk || uInk.k !== k) { const ds = dark(); uInk = { k, v: apartInks(U.routes.map(r => ds && !hueless(r.color) ? lift(r.color) : r.color), D.routes.map(r => lineInk('#' + r.color)), ds) }; }
  return uInk.v[ri];
}
/** A loop too faint on this map to read alone (the Evening Express's black by night): its line outlined in UEDGE, its
 *  bus too; its square has its white edge anyway. A run or a way drawn for it, in UEDGE. */
const UEDGE = '#e8eaed';
const uedge = ri => faint(uink(ri), dark());
const uline = ri => uedge(ri) ? UEDGE : uink(ri);
/** A route's colour as the map draws it: lifted on the dark map, sunk on the light. Badges keep the feed's own. */
const lineInk = hex => dark() ? lift(hex) : sinkLine(hex);
function lift(hex) {
  darkOf ??= new Map(D.routes.filter(r => r.dcolor).map(r => [r.color.toUpperCase(), '#' + r.dcolor]));
  const own = darkOf.get(hex.slice(1).toUpperCase());
  if (own) return own;
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = v => { const [r, g, b] = v.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  let t = 0, v = c;
  while (lum(v) < 0.2 && t < 1) { t += 0.05; v = c.map(x => Math.round(x + (255 - x) * t)); }
  return '#' + v.map(x => x.toString(16).padStart(2, '0')).join('');
}
const dark = () => document.documentElement.dataset.theme === 'dark';   // always written, the device's look when the rider hasn't picked one (index.html)

const QUIET = /^(roads_tunnels_|roads_bridges_\w+_casing$|roads_runway$|roads_taxiway$|roads_pier$|landuse_(runway|aerodrome|pier|beach|zoo|pedestrian)$|boundaries|places_(country|region)$|water_label_ocean$|earth_label_islands$|address_label$|roads_oneway$|pois$)/;
/** On a day it has snowed in Logan (holiday.js's root data-snowing, there till midnight, as the flakes are), every
 *  roof in town whited over: the buildings again, snow's white, with a sharp edge so roofs and the white streets of
 *  the light map stay apart. Faded in from zoom 14.5 to 16, so the whole town stays calm and doesn't speckle; by
 *  night a faint frost, its edge brighter (fuller, the roofs were grey blocks the shops' names were hard to read on). Hidden on other days ('snowchange' turns it on and off). */
const snowVis = () => document.documentElement.dataset.snowing ? 'visible' : 'none';
function snowRoofs(b, flavor) {
  const night = flavor === 'dark', fade = (to) => ['interpolate', ['linear'], ['zoom'], 14.5, 0, 16, to];
  const own = { source: b.source, 'source-layer': b['source-layer'], ...(b.filter && { filter: b.filter }), minzoom: 14.5, layout: { visibility: snowVis() } };
  return [
    { ...own, id: 'snow_roofs', type: 'fill', paint: { 'fill-color': night ? '#e8eef5' : '#ffffff', 'fill-opacity': fade(night ? 0.2 : 0.95) } },
    { ...own, id: 'snow_roof_edges', type: 'line', paint: { 'line-color': night ? '#eef2f7' : '#b9c3d0', 'line-opacity': fade(night ? 0.6 : 1), 'line-width': ['interpolate', ['linear'], ['zoom'], 14.5, 0.4, 18, 1.2] } },
  ];
}
// Found while the map is still loading (its style built before the answer came): put on once it's drawn.
function showSnowRoofs() {
  if (!map) return;
  if (!ready) { map.once('idle', showSnowRoofs); return; }
  for (const id of ['snow_roofs', 'snow_roof_edges']) if (map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== snowVis()) map.setLayoutProperty(id, 'visibility', snowVis());
}
window.addEventListener('snowchange', showSnowRoofs);
const PIN_INK = '#ffc91f', PIN_LEFT = '#ff7a1a', PIN_EDGE = '#4d3a00';   // the marks of a stop moved, and of one in doubt and not moved
const PIN_RING = { 'icon-image': ['case', ['==', ['get', 'left'], true], 'pin-ring-left', 'pin-ring'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 14, 0.9, 17, 1, 19, 1.15], 'icon-allow-overlap': true, 'icon-ignore-placement': true };
function style(sat = true) {
  const flavor = dark() ? 'dark' : 'light';
  flavorName = flavor;
  const col = flavor === 'dark' ? 'dcolor' : 'color';   // Connect's lines and stops: lifted on the dark map
  const f = namedFlavor(flavor);
  // The basemap, less what draws nothing in the valley (no tunnels, piers, beaches, zoo, airfield worth a layer; no
  // borders, country or ocean names) and what only clutters it (one-way arrows, house numbers, shops and churches):
  // the map is the buses', and a street's name is all a rider reads off it. Buildings come in half a zoom later.
  // Paths thin and, close up (17 and in), broken, the service drives wider and whole: alike in the basemap, where a
  // path was the wider of the two. Written into the style, not set at the Center: a dash pattern changed on a layer
  // makes MapLibre lay out the whole source again, every tile on screen built anew and its kept tiles thrown out,
  // which was the gray on every step between the Center and the Map tab, however many tiles were built ahead.
  const paths = l => l.id === 'roads_other' ? { ...l, paint: { ...l.paint, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 14, 0.5, 20, 3], 'line-dasharray': ['step', ['zoom'], ['literal', [1, 0]], 17, ['literal', [2, 1.5]]] } } : l;
  const base = layers('protomaps', f, { lang: 'en' }).filter(l => !QUIET.test(l.id)).map(l => l.id === 'buildings' ? { ...l, minzoom: 12.5 } : paths(l))
    .flatMap(l => l.id === 'buildings' ? [l, ...snowRoofs(l, flavor)] : [l, ...with500(l)]);
  const st = {
    version: 8,
    // A paint change is there at once: MapLibre eased each over 300 ms, and the Center's washed streets coming back on
    // the Map tab read as an empty map for its first frames.
    transition: { duration: 0, delay: 0 },
    glyphs: BASE + 'vendor/basemaps-assets/fonts/{fontstack}/{range}.pbf',
    sprite: BASE + 'vendor/basemaps-assets/sprites/' + flavor,
    sources: {
      protomaps: { type: 'vector', tiles: [BASE + 'tiles/{z}/{x}/{y}.pbf'], minzoom: TILES.minzoom, maxzoom: TILES.maxzoom, bounds: TILES.bounds, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Improve this map</a>' },
      stops: { type: 'geojson', data: stopsGeo() },
      pins: { type: 'geojson', data: pinsGeo() },
      lines: { type: 'geojson', data: drawn.lines || { type: 'FeatureCollection', features: [] } },
      lclosed: { type: 'geojson', data: drawn.closed || { type: 'FeatureCollection', features: [] } },
      seen: { type: 'geojson', data: seenGeo() },
      crumbs: { type: 'geojson', data: crumbsGeo() },
      spot: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      runs: { type: 'geojson', lineMetrics: true, data: { type: 'FeatureCollection', features: [] } },   // the way on from a picked bus or stop, fading along itself
      ustops: { type: 'geojson', data: usuStopsGeo() },
      pool: { type: 'geojson', data: poolGeo() },
      places: { type: 'geojson', data: placesGeo() },
      ulines: { type: 'geojson', data: usuLinesGeo() },
    },
    layers: [
      ...base,
      { id: 'spot-fill', type: 'fill', source: 'spot', paint: { 'fill-color': flavor === 'dark' ? '#94bce3' : '#5980a6', 'fill-opacity': 0.18 } },
      { id: 'spot-edge', type: 'line', source: 'spot', paint: { 'line-color': flavor === 'dark' ? '#94bce3' : '#5980a6', 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.8 } },
      // POOL's pickup points, each a badge: a blue square with a van, as a route's is a coloured square with its number, so a
      // pickup is never read as a bus stop (round, and the Blue Loop's and Route 2's blue too). Grey when it's closed. One
      // at a Connect stop stands off its dot, up and right, the stop still seen and tapped. Its area isn't drawn: a wash
      // of the walk round the pickups read as a cloud the stops were in, not as which were POOL's.
      { id: 'pool-stops', type: 'symbol', source: 'pool', filter: ['==', ['get', 'kind'], 'stop'], minzoom: 11.5, layout: { 'icon-image': townIcon(['case', ['get', 'closed'], 'poolp-off', DONE, 'poolp-done', 'poolp-on'], ['case', ['get', 'closed'], 'poolp-off', 'poolp-on']), 'icon-size': ['interpolate', ['linear'], ['zoom'], 11.5, 0.6, 15, 0.85, 17, 1], 'icon-offset': ['case', ['>=', ['get', 'stop'], 0], ['literal', [11, -11]], ['literal', [0, 0]]], 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: {} },
      // Another operator's route on a road of the agency's (the Preston commuter's, on 16's, its line cut from 16's) isn't
      // drawn again over it: one line a road, its own only when it's lit (route-on, route-hover), its page or a pick.
      // The shuttle's loops sit with Connect's routes, a layer each beside its twin: everything faded, then what's picked,
      // then what's under the pointer. Anything picked is drawn over anything not, whoever runs it (the Blue Loop lit was
      // covered by the shuttle's faded loops on their shared roads, as were a way on, the arrows and a detour's dots).
      // A closed stretch the buses are seen going round (a notice's, its way round traced): a ghost of its route, faint,
      // thin, under the routes, a small ✕ along it from the streets in (every 170 px or so, one on a short one), so the
      // way round is the line to follow (the user, 4 Dec 2026: the path the buses take the strongest line on the map).
      { id: 'seen-casing', type: 'line', source: 'seen', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': flavor === 'dark' ? '#101214' : '#ffffff', 'line-width': seenWidth([], 2) } },
      { id: 'route-ghost', type: 'line', source: 'lclosed', filter: SKIP, layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': ['get', col], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 14, 2.2, 17, 3.5], 'line-opacity': 0.33 } },
      { id: 'route-ghost-x', type: 'symbol', source: 'lclosed', filter: XSKIP, minzoom: 14, layout: { 'symbol-placement': 'line', 'symbol-spacing': 170, 'icon-image': ['concat', 'xmk-', ['slice', ['get', col], 1]], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': 0.7 } },
      { id: 'route-lines', type: 'line', source: 'lines', filter: NOT_KIN, layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': RUNNING_ON_TOP }, paint: { 'line-color': ['get', col], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 14, 3.5, 17, 6], 'line-opacity': 0.75 } },
      // a stand-in line (stop to stop, no shape) is a faint thin sketch until its route is lit
      // a loop too faint to read on its own (black by night): a hair of UEDGE either side of it, under the loops: one running drawn over it
      { id: 'usu-edge', type: 'line', source: 'ulines', minzoom: 12, filter: ['==', ['get', 'edge'], true], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': UEDGE, 'line-width': 1, 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, ['case', ['get', 'approx'], 1, 1.8], 15, ['case', ['get', 'approx'], 1.8, 3.5], 17, ['case', ['get', 'approx'], 2.5, 6]], 'line-opacity': townFade(0.8, 0.3) } },
      { id: 'usu-lines', type: 'line', source: 'ulines', minzoom: 12, layout: { 'line-join': 'round', 'line-cap': 'round', 'line-sort-key': U_ON_TOP }, paint: { 'line-color': townFade(['get', 'color'], ['get', 'gone']), 'line-width': ['interpolate', ['linear'], ['zoom'], 12, ['case', ['get', 'approx'], 1, 1.8], 15, ['case', ['get', 'approx'], 1.8, 3.5], 17, ['case', ['get', 'approx'], 2.5, 6]], 'line-opacity': ['case', ['get', 'approx'], 0.35, 0.95], 'line-dasharray': ['case', ['==', ['get', 'edge'], true], ['literal', [1, 0]], ['literal', [3, 1.5]]] } },
      { id: 'route-on', type: 'line', source: 'lines', filter: ['in', ['get', 'route'], ['literal', []]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', col], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 6, 17, 10], 'line-opacity': 1 } },
      { id: 'usu-line-on', type: 'line', source: 'ulines', filter: ['in', ['get', 'id'], ['literal', []]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 15, 5.5, 17, 9], 'line-opacity': 1 } },
      { id: 'usu-on-edge', type: 'line', source: 'ulines', filter: ['==', ['get', 'id'], ''], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': UEDGE, 'line-width': 1.2, 'line-gap-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 15, 5.5, 17, 9], 'line-opacity': 0.9 } },
      // A route under the pointer on a desktop (on the map, or its badge in the panel): drawn up, over the rest.
      { id: 'route-hover', type: 'line', source: 'lines', filter: ['in', ['get', 'route'], ['literal', []]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', col], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 14, 7, 17, 11], 'line-opacity': 1 } },
      { id: 'usu-hover', type: 'line', source: 'ulines', filter: ['in', ['get', 'id'], ['literal', []]], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 15, 6.5, 17, 10], 'line-opacity': 1 } },
      // The way on from a picked bus or stop: bright there, fading smoothly as it goes, one line a strand with its own
      // gradient (a layer holds one gradient, so a strand a layer; a stop with three routes lights three). It was up to
      // 48 pieces a strand, each a step fainter: bands, and a seam at every bend where two pieces met. Several ways from
      // one stop run as strands side by side (`lane`, in widths), each a little narrower (`wf`).
      ...RUN_STRANDS.map((id, k) => ({ id, type: 'line', source: 'runs', filter: ['==', ['get', 'strand'], k], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-gradient': fadeRamp('#888888'), 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['*', 4, ['get', 'wf']], 14, ['*', 8, ['get', 'wf']], 17, ['*', 12, ['get', 'wf']]], 'line-offset': ['interpolate', ['linear'], ['zoom'], 11, ['*', 4, ['get', 'lane']], 14, ['*', 8, ['get', 'lane']], 17, ['*', 12, ['get', 'lane']]] } })),
      // A shuttle loop drawn stop to stop (no shape to follow): its way on dashed, as its line is.
      { id: 'runs-approx', type: 'line', source: 'runs', filter: ['all', ['to-boolean', ['get', 'approx']], ['!', ['to-boolean', ['get', 'arrow']]]], layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['*', 4, ['get', 'wf']], 14, ['*', 8, ['get', 'wf']], 17, ['*', 12, ['get', 'wf']]], 'line-offset': ['interpolate', ['linear'], ['zoom'], 11, ['*', 4, ['get', 'lane']], 14, ['*', 8, ['get', 'lane']], 17, ['*', 12, ['get', 'lane']]], 'line-dasharray': [2, 1.2] } },
      // Which way a lit route goes, and a way on: small arrows along the line from the streets in, each in its line's
      // colour edged in the paper's. A lit route's sit a little to the right of the way they point, so two loops on one
      // street, or a route's out and back, show both ways side by side; a way on's ride its own strand. Never over a
      // stop's name or a time: placed after them, they give way, and they push nothing else aside.
      // Every line's way, far in, with nothing picked: which way the buses go along the street the rider's on (a picked
      // route's arrows, route-arrows, from 14).
      { id: 'route-arrows-all', type: 'symbol', source: 'lines', minzoom: 16.5, filter: NOT_KIN, layout: { ...ARROWS, 'icon-image': ['concat', 'arw-', ['slice', ['get', col], 1], '-' + flavor[0]], 'icon-offset': [0, 3.5] } },
      { id: 'route-arrows', type: 'symbol', source: 'lines', minzoom: 14, filter: ['in', ['get', 'route'], ['literal', []]], layout: { ...ARROWS, 'icon-image': ['concat', 'arw-', ['slice', ['get', col], 1], '-' + flavor[0]], 'icon-offset': [0, 3.5] } },
      { id: 'runs-arrows', type: 'symbol', source: 'runs', minzoom: 14, filter: ['to-boolean', ['get', 'arrow']], layout: { ...ARROWS, 'icon-image': ['concat', 'arw-', ['get', 'hex'], '-' + flavor[0]], 'icon-offset': ['interpolate', ['linear'], ['zoom'], 14, ['array', 'number', 2, ['get', 'o14']], 17, ['array', 'number', 2, ['get', 'o17']]] }, paint: { 'icon-opacity': ['get', 'op'] } },
      // A detour: between the served stops either side of a closed run, the line goes to dots over a paper casing.
      // Each dot wears a thin halo in the map's colour, so it reads even on its own route's other pass, while the
      // gaps still show whatever runs underneath. The halo is 1.7× the dot with the dash scaled to match, so they align.
      // One bus off its route (now, or its last run till the next bus comes by): a small square a report where it went
      // off the line, in its route's colour, faint. Lighter than a way round two runs have taken (seen-ways), and that
      // under a notice's dots: squares, as dots are a notice's closed stretch.
      { id: 'off-crumbs', type: 'symbol', source: 'crumbs', minzoom: 12, layout: { 'icon-image': ['get', 'img'], 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': ['get', 'op'] } },
      { id: 'route-closed-halo', type: 'line', source: 'lclosed', filter: NOT_SKIP, layout: { 'line-cap': 'round' }, paint: { 'line-color': flavor === 'dark' ? '#101214' : '#f2f2f3', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.55, 14, 5.95, 17, 10.2], 'line-dasharray': [0, 2.2 / 1.7], 'line-opacity': ['case', ['to-boolean', ['get', 'skip']], 0, 1] } },
      { id: 'route-closed', type: 'line', source: 'lclosed', filter: NOT_SKIP, layout: { 'line-cap': 'round' }, paint: { 'line-color': townFade(['get', col], ['get', col === 'dcolor' ? 'dgone' : 'gone']), 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 14, 3.5, 17, 6], 'line-dasharray': [0, 2.2], 'line-opacity': ['coalesce', ['get', 'sure'], 0.9] } },
      // A way round the buses have been taking (two runs in a row, the relay's watch), traced along the streets from the
      // corner they turn off their route at to the one they turn back on at: where the buses go, the strongest line on
      // the map, solid in its route's colour at its line's width, cased, with its arrows, round ends over the route line
      // so it reads as the route bending away. None where it won't trace: the notice's dots as they are, its card alone.
      { id: 'seen-ways', type: 'line', source: 'seen', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': townFade(['get', col], ['get', col === 'dcolor' ? 'dgone' : 'gone']), 'line-width': seenWidth([]), 'line-opacity': 1 } },
      { id: 'seen-arrows', type: 'symbol', source: 'seen', minzoom: 14, layout: { ...ARROWS, 'icon-image': ['concat', 'arw-', ['slice', ['get', col], 1], '-' + flavor[0]] } },
      { id: 'usu-selected', type: 'circle', source: 'ustops', filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-color': flavor === 'dark' ? '#94bce3' : '#5980a6', 'circle-stroke-width': 3 } },
      { id: 'usu-stops', type: 'symbol', source: 'ustops', minzoom: 12.5, layout: { 'icon-image': townIcon(['get', 'far'], ['get', 'icon']), 'icon-size': ['interpolate', ['linear'], ['zoom'], 12.5, 0.45, 15, 0.7, 17, 1], 'icon-allow-overlap': true }, paint: {} },
      { id: 'usu-labels', type: 'symbol', source: 'ustops', minzoom: 15.5, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': flavor === 'dark' ? '#eef0f2' : '#1d1f20', 'text-halo-color': flavor === 'dark' ? '#101214' : '#f2f2f3', 'text-halo-width': 1.2 } },
      // Stops from the streets in (z14); further out only the lit route's, in the layer after, so a stop is there because it was asked for.
      // A stop the feed has in the wrong place (tools/pins.py): a dotted circle round it wherever stops are drawn, yellow
      // where it was moved, orange where it's left in the feed's place. Where the feed has a moved one, and yellow dots
      // between, only once its alert is tapped (applySelection). Edged dark, or lost on the light map.
      { id: 'pin-tie-edge', type: 'line', source: 'pins', minzoom: 13.5, filter: ['==', ['get', 'id'], ''], layout: { 'line-cap': 'round' }, paint: { 'line-color': PIN_EDGE, 'line-width': 6, 'line-dasharray': [0, 10 / 6] } },
      { id: 'pin-tie', type: 'line', source: 'pins', minzoom: 13.5, filter: ['==', ['get', 'id'], ''], layout: { 'line-cap': 'round' }, paint: { 'line-color': PIN_INK, 'line-width': 4, 'line-dasharray': [0, 10 / 4] } },
      { id: 'pin-feed', type: 'symbol', source: 'pins', minzoom: 13.5, filter: ['==', ['get', 'id'], ''], layout: PIN_RING },
      { id: 'pin-stop', type: 'symbol', source: 'pins', minzoom: 12, filter: ['==', ['get', 'at'], 'stop'], layout: PIN_RING },
      // Open stops drawn over closed ones: twins across a street, ten metres apart, are one
      // dot zoomed out, and whichever came last in the list was the one seen, a closed ring hiding an open twin.
      { id: 'stops', type: 'circle', source: 'stops', minzoom: 12, layout: { 'circle-sort-key': ['case', ['get', 'closed'], 0, 1] }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 14, 5.5, 17, 8, 19, 11],
        // a closed stop is a hollow ring in its route's colour
        'circle-color': stopInks(flavor === 'dark').fill,
        'circle-stroke-color': stopInks(flavor === 'dark').stroke,
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 14, ['case', ['get', 'closed'], 2.5, 1.5], 17, ['case', ['get', 'closed'], 3.5, 1.5]],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 1] } },
      // A stop under the pointer in the panel (a row of the home page's lists): ringed, as a picked stop is, lighter.
      { id: 'stop-hover', type: 'circle', source: 'stops', filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': 10, 'circle-opacity': 0, 'circle-stroke-color': flavor === 'dark' ? '#94bce3' : '#5980a6', 'circle-stroke-width': 2.5 } },
      { id: 'stop-selected', type: 'circle', source: 'stops', filter: ['==', ['get', 'id'], ''], paint: { 'circle-radius': 11, 'circle-color': ['get', col], 'circle-stroke-color': flavor === 'dark' ? '#94bce3' : '#5980a6', 'circle-stroke-width': 3 } },
      { id: 'stop-labels', type: 'symbol', source: 'stops', minzoom: 15, layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Medium'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': flavor === 'dark' ? '#eef0f2' : '#1d1f20', 'text-halo-color': flavor === 'dark' ? '#101214' : '#f2f2f3', 'text-halo-width': 1.2 } },
    ],
  };
  // The places search knows (the pamphlet's, OpenStreetMap's), their names only, quiet, from the streets in: what's
  // here, without a menu. Placed just under the basemap's street names, so a street's name (the address grid) and a
  // stop's win where they'd meet, and a place fills the gaps between.
  st.layers.push({ id: 'pin-label', type: 'symbol', source: 'pins', minzoom: 13.5, filter: ['==', ['get', 'id'], ''], layout: { 'text-field': D.agency.brand + ' puts it here', 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-offset': [0, -1.9], 'text-anchor': 'bottom', 'text-allow-overlap': true }, paint: { 'text-color': flavor === 'dark' ? '#eef0f2' : '#1d1f20', 'text-halo-color': flavor === 'dark' ? '#101214' : '#f2f2f3', 'text-halo-width': 1.6 } });
  const placeLabels = { id: 'place-labels', type: 'symbol', source: 'places', minzoom: 15, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-max-width': 8, 'text-padding': 4 }, paint: { 'text-color': flavor === 'dark' ? '#8d9095' : '#7a7c80', 'text-halo-color': flavor === 'dark' ? '#101214' : '#f2f2f3', 'text-halo-width': 1.2 } };
  const under = st.layers.findIndex(l => /^roads_labels/.test(l.id));
  st.layers.splice(under >= 0 ? under : st.layers.findIndex(l => l.id === 'spot-fill'), 0, placeLabels);
  const all = st.layers.find(l => l.id === 'stops'), { minzoom, ...lit } = all;
  st.layers.splice(st.layers.indexOf(all) + 1, 0, { ...lit, id: 'stops-lit', maxzoom: 12, filter: ['in', ['get', 'id'], ['literal', []]] });
  // The rider's nearest stops, out in the valley, where the near view is wider than stops are drawn: dot and name.
  st.layers.splice(st.layers.indexOf(all) + 2, 0, { ...lit, id: 'stops-near', maxzoom: 12, filter: ['in', ['get', 'id'], ['literal', []]] },
    { ...st.layers.find(l => l.id === 'stop-labels'), id: 'stops-near-labels', minzoom: 0, maxzoom: 15, filter: ['in', ['get', 'id'], ['literal', []]] });
  // A lit route's timed stops (its timepoints, where an early bus waits): a ring round the dot in the map's ink.
  st.layers.splice(st.layers.indexOf(all) + 2, 0, { id: 'stops-tp', type: 'circle', source: 'stops', filter: ['in', ['get', 'id'], ['literal', []]],
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 5, 14, 9, 17, 12.5, 19, 16], 'circle-opacity': 0, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 15, 2], 'circle-stroke-color': flavor === 'dark' ? '#eef0f2' : '#1d1f20' } });
  return st;
}

/** A stop's state on the map: closed (a hollow ring) by the agency's notice. */
function closedOf(s, i, ymd) {
  return { closed: !!s.out || !!(A.byStop[s.id] && stopAlerts(i, ymd).length) };   // out of the timetable (data.js): closed, notice or not
}
/** The Center's bays are a stop each, all named for its street address: on the map one name, the Center's, under
 *  its southmost bay (under the clump), not '150 East 500 North' at three of them (14 Dec). */
const hubLabelStop = () => D.stops.reduce((m, s) => s.hub && (!m || s.lat < m.lat) ? s : m, null);
function stopsGeo() {
  const c0 = now(), ymd = c0.ymd;
  const { stops: done, wears } = doneToday();
  const off = offSeason(c0);
  const south = hubLabelStop();
  return { type: 'FeatureCollection', features: D.stops.flatMap((s, i) => {
    // a route out of season (data.js) not one of its routes, nor its colour; a stop of such routes alone not drawn
    const routes = off.size ? s.routes.filter(ri => !off.has(ri)) : s.routes;
    if (!routes.length && s.routes.length) return [];
    const w = wears.get(i), raw = '#' + route(w && w[0] === 'c' ? w[1] : routes[0]).color;
    const c = w && w[0] === 'u' ? uline(w[1]) : sinkLine(raw), dc = w && w[0] === 'u' ? uline(w[1]) : lift(raw); return [{ type: 'Feature', id: +s.id, properties: { id: s.id, name: s.name, label: !s.hub ? s.name : s === south ? D.hub.name : '', by: s.hub ? '' : s.by || '', routes, color: c, dcolor: dc, gone: faded(c, false), dgone: faded(dc, true), done: done.has(i), ...closedOf(s, i, ymd) }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }]; }) };
}
/** Each stop the feed has in the wrong place (tools/pins.py): the stop, and where it was moved, the feed's place and the
 *  way from there to it. */
function pinsGeo() {
  return { type: 'FeatureCollection', features: D.stops.filter(s => s.pin).flatMap(s => {
    const here = [s.lon, s.lat], f = (type, coordinates, at) => ({ type: 'Feature', properties: { id: s.id, at }, geometry: { type, coordinates } });
    if (!('lat' in s.pin)) return [{ ...f('Point', here, 'stop'), properties: { id: s.id, at: 'stop', left: true } }];
    const feed = [s.pin.lon, s.pin.lat];
    return [f('Point', here, 'stop'), f('Point', feed, 'feed'), f('LineString', [feed, here], 'tie')];
  }) };
}
/** Its dotted circle, 40 px across: wide enough to go round a picked stop's dot. */
function makePinRing(m) {
  if (m.hasImage('pin-ring')) return;
  for (const [id, ink] of [['pin-ring', PIN_INK], ['pin-ring-left', PIN_LEFT]]) pinRing(m, id, ink);
}
function pinRing(m, id, own) {
  const n = 96, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const g = cv.getContext('2d');
  for (const [ink, r] of [[PIN_EDGE, 6], [own, 4]]) for (let i = 0; i < 14; i++) {
    const a = i * 2 * Math.PI / 14;
    g.fillStyle = ink; g.beginPath(); g.arc(n / 2 + 40 * Math.cos(a), n / 2 + 40 * Math.sin(a), r, 0, 2 * Math.PI); g.fill();
  }
  m.addImage(id, { width: n, height: n, data: g.getImageData(0, 0, n, n).data }, { pixelRatio: 2 });
}
/** A stop's fill and edge: a closed one a ring; its route's colour when a route's in
 *  view; else its first route's, faded at the town's zoom once its last bus has been, as the lines are. */
function stopInks(dk, ri) {
  const own = ['get', dk ? 'dcolor' : 'color'], paperC = paperOf(dk), edge = dk ? '#101214' : '#ffffff';
  const ring = ['get', 'closed'];
  if (ri !== undefined) {
    const fill = ['case', ['in', ri, ['get', 'routes']], lineInk('#' + D.routes[ri].color), own];
    return { fill: ['case', ring, paperC, fill], stroke: ['case', ring, fill, edge], sel: fill };
  }
  const gone = ['get', dk ? 'dgone' : 'gone'];
  return { fill: townFade(['case', ring, paperC, own], ['case', ring, paperC, gone]), stroke: townFade(['case', ring, own, edge], ['case', ring, gone, edge]), sel: own };
}

/** The stretches of route between the served stops either side of each closed run, cut from the drawn shapes: the dotted lines to
 *  draw, and per shape the along-shape gaps where its solid line is left out, so a route sharing the road underneath
 *  still shows through the dots. */
/** One bus's way off its route, a point a report: a bus off it now (rt.js trail), and a run of one the relay keeps
 *  till the next bus of the route comes by (its ends are on the line: left out). */
function crumbsGeo() {
  const d = dark(), features = [];
  const add = (ri, pts, by) => {
    const r = D.routes[ri];
    if (!r) return;
    const img = 'crumb-' + (d ? lift('#' + r.color) : sinkLine('#' + r.color)).slice(1);
    for (const [la, lo] of pts) features.push({ type: 'Feature', properties: { img, op: 0.75, route: ri, by }, geometry: { type: 'Point', coordinates: [lo, la] } });
  };
  for (const [label, c] of rt.crumbs) add(c.ri, c.pts, label);
  for (const w of A.seen || []) if (w.runs === 1) add(w.ri[0], w.path.slice(1, -1), w.id);
  return { type: 'FeatureCollection', features };
}
let crumbsKey = null, crumbsIn = null;   // the trails as the map last had them, and the style they're in: the same again isn't sent, the whole map drawn for it
/** A bus's trail's square, 3 px, crisp: one a route colour, in this map's flavour. */
function makeCrumbs(m) {
  const d = dark();
  for (const r of D.routes) {
    const hex = (d ? lift('#' + r.color) : sinkLine('#' + r.color)).slice(1), id = 'crumb-' + hex;
    if (m.hasImage(id)) continue;
    const data = new Uint8Array(36), rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
    for (let i = 0; i < 9; i++) data.set([...rgb, 255], i * 4);
    m.addImage(id, { width: 3, height: 3, data }, { pixelRatio: 1 });
  }
}
/** Each way round (two runs and more) traced along the streets (roads.js), by its id and path: { coords, leave,
 *  rejoin } from where it turns off its route's line to where it turns back on, or null where it won't trace
 *  cleanly (a report off every street, a leg with no street between): no line drawn for it, its card all there is. */
const traced = new Map();
const tracedKey = w => w.id + ':' + JSON.stringify(w.path);
let tracing = null;
function traceSeen() {
  if (tracing) return tracing;
  const todo = (A.seen || []).filter(w => w.runs >= 2 && !traced.has(tracedKey(w)));
  if (!todo.length) return Promise.resolve(false);
  tracing = (async () => {
    try {
      const fc = await shapes();
      for (const w of todo) {
        let got = null;
        try {
          const t = await alongStreets(w.path);
          if (t.clean && fc) got = offLine(t.coords, fc.features.filter(f => f.properties.route === w.ri[0]));
        } catch { /* no line, then */ }
        traced.set(tracedKey(w), got);
      }
      return true;
    } catch { return false; } finally { tracing = null; }
  })();
  return tracing;
}
/** A way traced along the streets, its stretches still along its route's line at either end left off: from the corner
 *  it turns off at to the one it turns back on at, each on the line. Null if it never leaves the line, or doesn't
 *  start and end on it (a trace gone astray). */
function offLine(coords, lines) {
  const ON = 20;   // metres from the route's line: still on it
  const off = ([lon, lat]) => Math.min(Infinity, ...lines.map(f => lineDistance(lat, lon, f.geometry.coordinates)));
  if (coords.length < 2 || off(coords[0]) > 40 || off(coords[coords.length - 1]) > 40) return null;
  let i = 0; while (i + 1 < coords.length && off(coords[i + 1]) <= ON) i++;
  let j = coords.length - 1; while (j - 1 > i && off(coords[j - 1]) <= ON) j--;
  if (j - i < 2) return null;
  // its ends put on the line itself, so the way round and the route meet at the corners with no gap between
  const leave = onLine(coords[i], lines), rejoin = onLine(coords[j], lines);
  return { coords: [leave, ...coords.slice(i, j + 1), rejoin], leave, rejoin };
}
/** The point on the nearest of these lines closest to a [lon, lat] point. */
function onLine([lon, lat], lines) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  let best = null;
  for (const f of lines) {
    const c = f.geometry.coordinates;
    for (let k = 0; k + 1 < c.length; k++) {
      const ax = (c[k][0] - lon) * kx, ay = (c[k][1] - lat) * ky, vx = (c[k + 1][0] - c[k][0]) * kx, vy = (c[k + 1][1] - c[k][1]) * ky, n = vx * vx + vy * vy;
      const t = n ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / n)) : 0, d = Math.hypot(ax + t * vx, ay + t * vy);
      if (!best || d < best.d) best = { d, p: [c[k][0] + t * (c[k + 1][0] - c[k][0]), c[k][1] + t * (c[k + 1][1] - c[k][1])] };
    }
  }
  return best ? best.p : [lon, lat];
}
/** Metres from a point to a line of [lon, lat] points. */
function lineDistance(lat, lon, c) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  let best = Infinity;
  for (let k = 0; k + 1 < c.length; k++) {
    const ax = (c[k][0] - lon) * kx, ay = (c[k][1] - lat) * ky, vx = (c[k + 1][0] - c[k][0]) * kx, vy = (c[k + 1][1] - c[k][1]) * ky, n = vx * vx + vy * vy;
    const t = n ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / n)) : 0;
    best = Math.min(best, Math.hypot(ax + t * vx, ay + t * vy));
  }
  return best;
}
/** A closed stretch's ✕, small, one a route colour in this map's flavour (route-ghost-x). */
function makeXmarks(m) {
  const d = dark();
  for (const r of D.routes) {
    const hex = (d ? lift('#' + r.color) : sinkLine('#' + r.color)).slice(1), id = 'xmk-' + hex;
    if (m.hasImage(id)) continue;
    const n = 16, cv = document.createElement('canvas'); cv.width = cv.height = n;
    const g = cv.getContext('2d');
    g.strokeStyle = '#' + hex; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(4, 4); g.lineTo(12, 12); g.moveTo(12, 4); g.lineTo(4, 12); g.stroke();
    const im = g.getImageData(0, 0, n, n);
    m.addImage(id, { width: n, height: n, data: im.data }, { pixelRatio: 2 });
  }
}
/** The ways round the buses have been taking, as lines in their routes' colours (data.js loadSeen). */
function seenGeo() {
  return { type: 'FeatureCollection', features: (A.seen || []).flatMap(d => {
    const r = D.routes[d.ri[0]], tr = traced.get(tracedKey(d));
    if (!r || d.runs < 2 || !tr) return [];
    const lc = sinkLine('#' + r.color), dc = lift('#' + r.color);
    return [{ type: 'Feature', properties: { color: lc, dcolor: dc, gone: faded(lc, false), dgone: faded(dc, true), done: doneToday().routes.has(d.ri[0]), route: d.ri[0], why: d.id }, geometry: { type: 'LineString', coordinates: tr.coords } }];
  }) };
}
const GAP = 4;   // metres a ghost stops short of the way round's corners: just clear of the turn
function closedSegments(fc) {
  const ymd = now().ymd;
  const byRoute = {};   // route index → set of closed stop ids
  // and by whose word each is closed (route:stop → the notices' ids): a tap on the dots says it
  const why = {}, closes = (ri, id, by) => { (byRoute[ri] ||= new Set()).add(id); (why[ri + ':' + id] ||= new Set()).add(by); };
  for (const a of activeAlerts(ymd)) for (const ri of a.ri || []) for (const id of a.stops || []) closes(ri, id, a.id);
  const cuts = [];
  for (const [ri, ids] of Object.entries(byRoute)) {
    const r = D.routes[+ri];
    const shapes = fc.features.filter(f => f.properties.route === +ri);
    if (!shapes.length) continue;
    const done = new Set();
    for (const seq of Object.values(r.stops || {})) {
      for (let i = 0; i < seq.length; i++) {
        if (!ids.has(D.stops[seq[i]].id)) continue;
        let j = i; while (j + 1 < seq.length && ids.has(D.stops[seq[j + 1]].id)) j++;
        const from = D.stops[seq[Math.max(0, i - 1)]], to = D.stops[seq[Math.min(seq.length - 1, j + 1)]];
        const key = from.id + '>' + to.id, run = seq.slice(i, j + 1);
        i = j;
        if (done.has(key)) continue;
        done.add(key);
        // (the whole run: `i` is its last stop by now, and a run of closed stops was dotted from the last of them on)
        const by = [...new Set(run.flatMap(si => [...(why[ri + ':' + D.stops[si].id] || [])]))].join();
        for (const cut of cutShape(shapes, from, to, run.map(si => D.stops[si]))) cuts.push({ ...cut, ri: +ri, r, why: by });
      }
    }
  }
  // Where the buses go round a closed stretch (a way round traced, two runs and more), the road they drive up to
  // where they turn off, and from where they turn back on, isn't closed: the dots run only between the two. The
  // stops stay as the notice has them: the tracks never say a stop is closed or served. The notice and the way
  // round are one detour then, its card the two together (seenWith). Drawn as a ghost there (route-ghost), a little
  // short of the way round at either end (GAP), so the corners are the way round's.
  seenWith.clear();
  for (const c of cuts) for (const w of A.seen || []) {
    if (w.runs < 2 || w.ri[0] !== c.ri) continue;
    // Not traced along the streets: no line, the dots as the notice has them, the two one card by the relay's own ends.
    const tr = traced.get(tracedKey(w)), ends = tr || { leave: [w.path[0][1], w.path[0][0]], rejoin: [w.path[w.path.length - 1][1], w.path[w.path.length - 1][0]] };
    const along = ([lon, lat]) => { let best = null; for (let i = 1; i < c.walk.length; i++) { const d = lineDistance(lat, lon, [c.walk[i - 1][1], c.walk[i][1]]); if (d < 60 && (!best || d < best.d)) { const [a, pa] = c.walk[i - 1], [b, pb] = c.walk[i]; const t = distance(pa[1], pa[0], lat, lon) / Math.max(1, distance(pa[1], pa[0], pb[1], pb[0])); best = { d, at: a + Math.min(1, t) * (b - a) }; } } return best && best.at; };
    // Both ends on this pass of the line, the turn off before the turn back on: the way the buses go here (on a two-way
    // route the other way's pass has them the wrong way round, or not at all), and over the closed stretch.
    const l = along(ends.leave), r = along(ends.rejoin);
    if (l === null || r === null || l >= r || r <= c.start || l >= c.end) continue;
    if (tr) {
      c.start = Math.max(c.start, l); c.end = Math.min(c.end, r);
      c.coords = slice(c.walk, c.start, c.end); c.s0 = (c.base + c.start) % c.total; c.s1 = (c.base + c.end) % c.total; c.gone = true;
    }
    for (const id of c.why.split(',').filter(Boolean)) { (seenWith.get(id) || seenWith.set(id, new Set()).get(id)).add(w.id); (seenWith.get(w.id) || seenWith.set(w.id, new Set()).get(w.id)).add(id); }
  }
  // A way round traced with no notice about it: the stretch of the route it skips faded the same, so the line to
  // follow is the way round, but with no ✕ on it (nox) and no stop marked closed: the tracks never close a stop.
  for (const w of A.seen || []) {
    const tr = w.runs >= 2 && traced.get(tracedKey(w));
    if (!tr || seenWith.has(w.id)) continue;
    const r = D.routes[w.ri[0]];
    const shapes = fc.features.filter(f => f.properties.route === w.ri[0]);
    if (!r || !shapes.length) continue;
    for (const cut of skippedBy(shapes, tr.leave, tr.rejoin)) cuts.push({ ...cut, ri: w.ri[0], r, why: '', gone: true, nox: true });
  }
  // A road another route runs on as usual isn't closed to buses: where a closed stretch shares a road with another
  // route's solid line for a block or so, that stretch is vouched for, its dots dropped and its own line drawn solid
  // again. Two routes both closed on a road vouch for neither. A road merely crossed isn't shared.
  const gaps1 = {};
  for (const c of cuts) (gaps1[c.shape] ||= []).push([c.s0, c.s1]);
  const grid = cuts.length ? segmentGrid(openLines(fc, gaps1)) : null;
  const out = [], gaps = {};
  for (const c of cuts) {
    for (const [d0, d1] of unvouched(c, grid)) {
      const lc = sinkLine('#' + c.r.color), dc = lift('#' + c.r.color);
      out.push({ type: 'Feature', properties: { color: lc, dcolor: dc, gone: faded(lc, false), dgone: faded(dc, true), done: doneToday().routes.has(c.ri), route: c.ri, sure: 0.9, skip: !!c.gone, nox: !!c.nox, why: c.why }, geometry: { type: 'LineString', coordinates: c.gone ? slice(c.walk, d0 + (d0 <= c.start + 1 ? GAP : 0), d1 - (d1 >= c.end - 1 ? GAP : 0)) : slice(c.walk, d0, d1) } });
      (gaps[c.shape] ||= []).push([(c.base + d0) % c.total, (c.base + d1) % c.total]);
    }
  }
  return { closed: { type: 'FeatureCollection', features: out }, gaps };
}
/** The stretch of each of a route's shapes a way round skips: from the point on the line nearest where it turns off
 *  to the one nearest where it turns back on, forward (wrapping once round a loop), the shortest such on the shape,
 *  both within 40 m of it. As cutShape's cuts, start and end those two points along the walk. */
function skippedBy(shapes, leave, rejoin) {
  const out = [];
  for (const f of shapes) {
    const c = f.geometry.coordinates, n = c.length;
    if (n < 2) continue;
    if (!f._cum) { f._cum = [0]; for (let k = 1; k < n; k++) f._cum.push(f._cum[k - 1] + distance(c[k - 1][1], c[k - 1][0], c[k][1], c[k][0])); }
    const total = f._cum[n - 1] + distance(c[n - 1][1], c[n - 1][0], c[0][1], c[0][0]);
    const near = ([lon, lat]) => { const hits = []; for (let k = 0; k + 1 < n; k++) { const d = lineDistance(lat, lon, [c[k], c[k + 1]]); if (d <= 40) { const seg = Math.max(1, f._cum[k + 1] - f._cum[k]), t = Math.min(1, Math.max(0, distance(c[k][1], c[k][0], lat, lon) ** 2 - d * d) ** 0.5 / seg); hits.push({ k, at: f._cum[k] + t * seg }); } } return hits; };
    let best = null;
    for (const a of near(leave)) for (const b of near(rejoin)) {
      const len = (b.at - a.at + total) % total;
      if (len > 1 && len < 6000 && (!best || len < best.len)) best = { a, len };
    }
    if (!best) continue;
    const walk = [], k0 = best.a.k, base = f._cum[k0];
    for (let m = k0, d = 0, t = 0; t <= n; t++, m = (m + 1) % n) {
      if (t) d += distance(c[(m + n - 1) % n][1], c[(m + n - 1) % n][0], c[m][1], c[m][0]);
      walk.push([d, c[m]]);
      if (d > best.a.at - base + best.len) break;
    }
    const start = best.a.at - base, end = start + best.len;
    out.push({ coords: slice(walk, start, end), shape: f.properties.shape, s0: best.a.at % total, s1: (best.a.at + best.len) % total, walk, start, end, base, total });
  }
  return out;
}
/** The parts of a closed stretch no other route's solid line runs along: [from, to] along its walk. Sampled every
 *  10 m; a sample within 15 m of another line is on a shared road, and a shared run of 50 m or more is vouched for
 *  (a crossing street is shorter); what's left under 40 m between two vouched runs goes too. `grid` holds the solid
 *  lines' segments by where they are (segmentGrid), so a sample is checked against the few segments near it, not
 *  every point of every line in the valley. */
const VOUCH = { STEP: 10, NEAR: 15, SHARE: 50, SCRAP: 40, CELL: 50 };
function unvouched(c, grid) {
  const { STEP, NEAR, SHARE, SCRAP, CELL } = VOUCH;
  const shared = p => (grid.get(Math.floor(p[0] * KX / CELL) + ',' + Math.floor(p[1] * KY / CELL)) || []).some(([r, ax, ay, bx, by]) => {
    if (r === c.ri) return false;
    const vx = (bx - ax) * KX, vy = (by - ay) * KY, px = (p[0] - ax) * KX, py = (p[1] - ay) * KY, L2 = vx * vx + vy * vy;
    const t = L2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0;
    return Math.hypot(px - t * vx, py - t * vy) <= NEAR;
  });
  // runs of the same verdict along the walk, its points found in one pass along it
  const runs = [], w = c.walk;
  let i = 1;
  for (let d = c.start; d <= c.end; d += STEP) {
    while (i < w.length && w[i][0] < d) i++;
    let p;
    if (i < w.length) { const [a, pa] = w[i - 1], [b, pb] = w[i], t = b === a ? 0 : (d - a) / (b - a); p = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]; }
    else p = w[w.length - 1][1];
    const v = shared(p), last = runs[runs.length - 1];
    if (last && last.v === v) last.d1 = Math.min(d + STEP, c.end); else runs.push({ v, d0: d, d1: Math.min(d + STEP, c.end) });
  }
  for (const r of runs) if (r.v && r.d1 - r.d0 < SHARE) r.v = false;   // a crossing, not a shared road
  const keep = [];
  for (const r of runs) { const last = keep[keep.length - 1]; if (!r.v) { if (last && last[1] >= r.d0 - 0.01) last[1] = r.d1; else keep.push([r.d0, r.d1]); } }
  return keep.filter(([a, b], i) => b - a >= SCRAP || keep.length === 1 && runs.every(r => !r.v));
}
/** Every segment of the solid lines, filed under each grid cell it passes within NEAR of: [route, ax, ay, bx, by]. */
function segmentGrid(lines) {
  const { NEAR, CELL } = VOUCH, grid = new Map();
  for (const f of lines.features) {
    const r = f.properties.route, c = f.geometry.coordinates;
    for (let k = 1; k < c.length; k++) {
      const [ax, ay] = c[k - 1], [bx, by] = c[k], seg = [r, ax, ay, bx, by];
      const x0 = Math.floor((Math.min(ax, bx) * KX - NEAR) / CELL), x1 = Math.floor((Math.max(ax, bx) * KX + NEAR) / CELL);
      const y0 = Math.floor((Math.min(ay, by) * KY - NEAR) / CELL), y1 = Math.floor((Math.max(ay, by) * KY + NEAR) / CELL);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const key = x + ',' + y; const list = grid.get(key); if (list) list.push(seg); else grid.set(key, [seg]); }
    }
  }
  return grid;
}
/** The solid lines with each shape's closed stretches left out. */
function openLines(fc, gaps) {
  const features = [];
  for (const f of fc.features) {
    const g = gaps[f.properties.shape];
    if (!g) { features.push(f); continue; }
    const c = f.geometry.coordinates, n = c.length;
    if (!f._cum) { f._cum = [0]; for (let k = 1; k < n; k++) f._cum.push(f._cum[k - 1] + distance(c[k - 1][1], c[k - 1][0], c[k][1], c[k][0])); }
    const L = f._cum[n - 1], walk = c.map((p, k) => [f._cum[k], p]);
    // a gap past the closing segment of a loop wraps: two spans on the drawn line
    const spans = g.flatMap(([s0, s1]) => s1 >= s0 ? [[s0, s1]] : [[s0, L], [0, s1]]).sort((p, q) => p[0] - q[0]);
    let at = 0;
    for (const [s0, s1] of spans) {
      if (s0 - at > 1) features.push({ type: 'Feature', properties: f.properties, geometry: { type: 'LineString', coordinates: slice(walk, at, s0) } });
      at = Math.max(at, s1);
    }
    if (L - at > 1) features.push({ type: 'Feature', properties: f.properties, geometry: { type: 'LineString', coordinates: slice(walk, at, L) } });
  }
  return { type: 'FeatureCollection', features };
}
/** Walk each of the route's shapes forward from `from` to `to`; the shortest such walk on a shape is the stretch
 *  its bus would have driven, and every shape that has one is cut, so a variant of the route on the same road
 *  doesn't show through as if it still ran. Each is trimmed: a bus at a served stop always drives on to the next
 *  corner, so the dots start at the first intersection after `from` and end at the last one before `to`, never
 *  tighter than the closed stops themselves. */
function cutShape(shapes, from, to, closed, most = 6000) {
  const NEAR = 60;   // metres: a stop is on the line if a vertex is this close
  const cuts = [];
  for (const f of shapes) {
    let best = null;
    const c = f.geometry.coordinates, n = c.length;
    if (!f._cum) { f._cum = [0]; for (let k = 1; k < n; k++) f._cum.push(f._cum[k - 1] + distance(c[k - 1][1], c[k - 1][0], c[k][1], c[k][0])); }
    const total = f._cum[n - 1] + distance(c[n - 1][1], c[n - 1][0], c[0][1], c[0][0]);
    const near = s => c.map((p, k) => [distance(p[1], p[0], s.lat, s.lon), k]).filter(x => x[0] <= NEAR).map(x => x[1]);
    for (const a of near(from)) {
      // forward from a, wrapping once round a loop, to the first vertex near `to`
      let len = 0, k = a, steps = 0, hit = -1;
      while (steps < n) {
        const nk = (k + 1) % n;
        len += distance(c[k][1], c[k][0], c[nk][1], c[nk][0]);
        k = nk; steps++;
        if (distance(c[k][1], c[k][0], to.lat, to.lon) <= NEAR) { hit = k; break; }
      }
      if (hit < 0 || (best && len >= best.len)) continue;
      best = { len, a, steps, total };
    }
    if (best && best.len < most) cuts.push(trimWalk(f, best, from, to, closed));   // a walk longer than that is the wrong pass, not a detour
  }
  return cuts;
}
function trimWalk(f, best, from, to, closed) {
  const { a, steps, total } = best, c = f.geometry.coordinates, n = c.length;
  const walk = [];   // [distance along the walk, [lon, lat]]
  for (let m = a, t = 0, d = 0; t <= steps; t++, m = (m + 1) % n) {
    if (t) d += distance(c[(m + n - 1) % n][1], c[(m + n - 1) % n][0], c[m][1], c[m][0]);
    walk.push([d, c[m]]);
  }
  const along = s => { let bi = 0; for (let i = 1; i < walk.length; i++) if (distance(walk[i][1][1], walk[i][1][0], s.lat, s.lon) < distance(walk[bi][1][1], walk[bi][1][0], s.lat, s.lon)) bi = i; return walk[bi][0]; };
  const firstClosed = Math.min(...closed.map(along)), lastClosed = Math.max(...closed.map(along));
  // The walk may begin a little before the served stop and end a little after the next; the cut is measured from the stops.
  const fromAt = along(from), toAt = along(to);
  const xs = (XINGS[f.properties.shape] || []).map(x => (x - f._cum[a] + total) % total).filter(w => w > fromAt + 10 && w < toAt - 10).sort((p, q) => p - q);
  let start = xs.find(w => w < firstClosed - 5); start = start === undefined ? fromAt : start;
  let end = [...xs].reverse().find(w => w > lastClosed + 5); end = end === undefined ? toAt : end;
  return { coords: slice(walk, start, end), shape: f.properties.shape, s0: (f._cum[a] + start) % total, s1: (f._cum[a] + end) % total, walk, start, end, base: f._cum[a], total };
}
/** The passed stretches (doneToday) cut from their route's shapes as the detours' are: the lines left open there,
 *  and each stretch drawn as its own feature, done (faded at the town's zoom). The stretch a last bus is on, cut up
 *  to the bus. */
const stretchCuts = new Map();   // 'route:from:to' → its cuts
function passedSegments(fc) {
  const done = [], gaps = {}, met = {};   // met: each shape's cuts, with the stops they're between
  for (const [ri, a, b, at, f] of doneToday().stretches) {
    const k = ri + ':' + a + ':' + b;
    if (!stretchCuts.has(k)) {   // a stretch's shape never changes: cut once
      const shapes = fc.features.filter(f => f.properties.route === ri);
      const from = D.stops[a], to = D.stops[b];
      // between towns (16 to Preston) two stops can be kilometres apart: the walk allowed as long as their gap, thrice
      stretchCuts.set(k, cutShape(shapes, from, to, [from, to], Math.max(6000, 3 * distance(from.lat, from.lon, to.lat, to.lon)))
        .map(cut => ({ props: { ...shapes.find(f => f.properties.shape === cut.shape).properties, done: true }, coords: cut.coords, shape: cut.shape, s0: cut.s0, s1: cut.s1, total: cut.total })));
    }
    for (const cut of stretchCuts.get(k)) {
      let coords = cut.coords, s1 = cut.s1;
      if (f !== undefined) {   // the last bus on it: faded as far as the bus
        const walk = cut.walk ||= coords.reduce((w, p, i) => (w.push([i ? w[i - 1][0] + distance(coords[i - 1][1], coords[i - 1][0], p[1], p[0]) : 0, p]), w), []);
        const d = partWay(walk, at, f);
        if (d < 1) continue;
        coords = slice(walk, 0, d); s1 = (cut.s0 + d) % cut.total;
      }
      done.push({ type: 'Feature', properties: cut.props, geometry: { type: 'LineString', coordinates: coords } });
      (gaps[cut.shape] ||= []).push([cut.s0, s1]);
      (met[cut.shape] ||= []).push({ a, b, s0: cut.s0, s1, whole: f === undefined, props: cut.props });
    }
  }
  // A cut begins and ends at the line's points near its stops, up to sixty metres short of them (cutShape): passed on
  // both sides of a stop, the bit of line at it is too. Left in colour, it was a dash at every stop of a faded road,
  // under the stop's dot till the map's zoomed out past the dots.
  for (const f of fc.features) for (const x of met[f.properties.shape] || []) {
    const next = x.whole && met[f.properties.shape].find(y => y.a === x.b && y.s0 > x.s1 && y.s0 - x.s1 <= 130);
    if (!next) continue;
    done.push({ type: 'Feature', properties: x.props, geometry: { type: 'LineString', coordinates: slice(f.geometry.coordinates.map((p, k) => [f._cum[k], p]), x.s1, next.s0) } });
    gaps[f.properties.shape].push([x.s1, next.s0]);
  }
  return { done, gaps };
}
/** How far along a stretch's walk its last bus is: the bus's place on it, where the feed has the bus and it's on
 *  this line (a variant of the route on another road isn't); else the timetable's share of the way, `f`. */
function partWay(walk, at, f) {
  const L = walk[walk.length - 1][0];
  if (at) {
    const k = Math.cos(at.lat * Math.PI / 180);
    let best = null;
    for (let i = 1; i < walk.length; i++) {
      const [d0, [ax, ay]] = walk[i - 1], [d1, [bx, by]] = walk[i];
      const dx = (bx - ax) * k, dy = by - ay, px = (at.lon - ax) * k, py = at.lat - ay;
      const u = dx || dy ? Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))) : 0;
      const off = distance(at.lat, at.lon, ay + u * (by - ay), ax + u * (bx - ax));
      if (!best || off < best.off) best = { off, d: d0 + u * (d1 - d0) };
    }
    if (best && best.off < 120) return best.d;
  }
  return f * L;
}
/** The part of a walk between two distances along it, ends interpolated. */
function slice(walk, d0, d1) {
  const at = d => { for (let i = 1; i < walk.length; i++) if (walk[i][0] >= d) { const [a, pa] = walk[i - 1], [b, pb] = walk[i], t = b === a ? 0 : (d - a) / (b - a); return [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]; } return walk[walk.length - 1][1]; };
  return [at(d0), ...walk.filter(([d]) => d > d0 && d < d1).map(w => w[1]), at(d1)];
}

/** The named places as points: the pamphlet's, and OpenStreetMap's but where the pamphlet has the same place. */
function placesGeo() {
  const seen = PLACES.map(p => [p.name.toLowerCase(), p.lat, p.lon]);
  const dup = o => seen.some(([n, la, lo]) => n === o.name.toLowerCase() && distance(la, lo, o.lat, o.lon) < 200);
  return { type: 'FeatureCollection', features: [...PLACES, ...OSM_PLACES.filter(o => !dup(o))].map(p => ({ type: 'Feature', properties: { name: p.name }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) };
}
/** Whether POOL is running now, by its hours today (data.js poolSpan). Said on a pickup's card, not drawn: greyed out of
 *  hours, the map would be no use for planning tomorrow's ride tonight. */
function poolRunning(c = now()) {
  if (!POOL || !POOL.week) return true;
  const span = poolSpan(c.ymd);
  return !!span && c.min >= span[0] && c.min < span[1];
}
/** A pickup at the same place as a bus stop that's closed is closed too: the stop it is (Remix says), else a bus stop
 *  within 25 m, closed by a notice in force. */
function poolClosed(p) {
  const ymd = now().ymd;
  const si = p.stop !== null && p.stop !== undefined ? p.stop : D.stops.findIndex(b => distance(p.lat, p.lon, b.lat, b.lon) <= 25);
  return si >= 0 && !!A.byStop[D.stops[si].id] && stopAlerts(si, ymd).length > 0;
}
/** POOL's zone and pickup points as one collection; empty without the file. */
function poolGeo() {
  if (!POOL) return { type: 'FeatureCollection', features: [] };
  return { type: 'FeatureCollection', features: [
    // Drawn as it covers on foot (tools/pool.py): tiers of the walk to a pickup, stacked, so the easy walk is the
    // deepest and the edge fades out where most riders stop walking. Remix's outline, a planning line, without them.
    ...(POOL.tiers ? POOL.tiers.map((t, i) => ({ type: 'Feature', properties: { kind: 'zone', outer: i === POOL.tiers.length - 1 }, geometry: { type: 'MultiPolygon', coordinates: t.area } }))
      : [{ type: 'Feature', properties: { kind: 'zone', outer: true }, geometry: POOL.area ? { type: 'MultiPolygon', coordinates: POOL.area } : { type: 'Polygon', coordinates: [POOL.zone] } }]),
    ...POOL.stops.map(s => ({ type: 'Feature', properties: { kind: 'stop', id: s.id, name: s.name, stop: s.stop === null || s.stop === undefined ? -1 : s.stop, closed: !!s.gone || poolClosed(s), done: doneToday().pool }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })),
  ] };
}
function usuStopsGeo() {
  if (!U) return { type: 'FeatureCollection', features: [] };
  const done = doneToday().loops;
  return { type: 'FeatureCollection', features: U.stops.filter((s, i) => s.routes.length && !U.shared[i]).map(s => ({ type: 'Feature', properties: { id: s.id, name: s.name, loops: s.routes.map(ri => U.routes[ri].id), icon: 'usq-' + uink(s.routes[0]).slice(1), far: s.routes.every(ri => done.has(ri)) ? 'usqf-' + faded(uink(s.routes[0])).slice(1) : 'usq-' + uink(s.routes[0]).slice(1) }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) };
}
/** The loops with a bus out on them now, by the shuttle's feed (none when it's gone quiet). */
const loopsOut = () => new Set(U && !isStale() ? live.buses.map(b => b.ri) : []);
function usuLinesGeo() {
  if (!U) return { type: 'FeatureCollection', features: [] };
  // Passio's "outdated" flag doesn't stop a route running, so every route with a shape is drawn; one without gets a
  // stop-to-stop line as a stand-in.
  return { type: 'FeatureCollection', features: U.routes.filter(r => r.shape.length || r.stops.length >= 3).map(r => {
    const coords = r.shape.length ? r.shape : [...r.stops, r.stops[0]].map(si => [U.stops[si].lon, U.stops[si].lat]);
    const ri = U.routes.indexOf(r), c = uink(ri);
    return { type: 'Feature', properties: { id: r.id, color: c, gone: faded(c), edge: uedge(ri), on: loopsOut().has(ri), done: doneToday().loops.has(ri), approx: !r.shape.length }, geometry: { type: 'LineString', coordinates: coords } };
  }) };
}
/** A loop's square, its day done: its edge faded with it, not a bright frame round a dark square (a closed stop's look). */
const fadedSquare = hex => squareImage(hex, mix('#ffffff', paperOf(), 0.4));
/** A small square, white-edged, in a route's colour, for the shuttle stops. */
function squareImage(hex, edgeHex = '#ffffff') {
  const n = 20, d = new Uint8ClampedArray(n * n * 4);
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, edge = x < 3 || y < 3 || x >= n - 3 || y >= n - 3;
    const e = k => parseInt(edgeHex.slice(k, k + 2), 16);
    d[i] = edge ? e(1) : r; d[i + 1] = edge ? e(3) : g; d[i + 2] = edge ? e(5) : b; d[i + 3] = 255;
  }
  return { width: n, height: n, data: d };
}
/** POOL's pickup badge: a rounded square in its colour, edged white, a white van (the ride that comes); drawn at twice
 *  the size for a sharp screen. It was a P, and a white P on a blue square is a parking sign. */
/** Its three: running, closed (hollow, grey), and done for the day (faded, as a stop is). */
const poolBadge = id => poolImage(id === 'poolp-off' ? '#8a8d91' : '#007AB8', dark(), id === 'poolp-off', id === 'poolp-done');
function poolImage(hex, darkPaper = dark(), hollow = false, done = false) {
  const n = 36, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  // Edged as a stop is: white on the light map, the paper's dark on the dark one (a white frame there was the
  // brightest thing on the map, louder than any stop), and its blue lifted there as a route's colour is. A closed
  // pickup is hollow, as a closed stop is: the paper inside a grey edge, the van in grey.
  const paper = paperOf(darkPaper), lit = darkPaper ? lift(hex) : hex, fill = done ? faded(lit, darkPaper) : lit;
  const ink = hollow ? fill : done ? mix('#ffffff', paper, 0.45) : '#fff', ground = hollow ? paper : fill;   // done: its van faded with it
  g.fillStyle = darkPaper ? '#101214' : '#fff'; g.beginPath(); g.roundRect(0, 0, n, n, 9); g.fill();
  g.fillStyle = fill; g.beginPath(); g.roundRect(3, 3, n - 6, n - 6, 7); g.fill();
  if (hollow) { g.fillStyle = paper; g.beginPath(); g.roundRect(5, 5, n - 10, n - 10, 5.5); g.fill(); }
  g.fillStyle = ink; g.fill(new Path2D('M7 12.5a2 2 0 0 1 2-2h14.5l5.5 5.8V23a1.5 1.5 0 0 1-1.5 1.5H8.5A1.5 1.5 0 0 1 7 23z'));   // its body
  g.fillStyle = ground; g.fill(new Path2D('M10 13.2h4.2v3.6H10zM16 13.2h4.2v3.6H16zM22 13.2h1.2l3 3.6H22z'));   // windows, the windscreen
  for (const x of [12.5, 23.5]) { g.fillStyle = ground; g.beginPath(); g.arc(x, 24.5, 3, 0, 7); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(x, 24.5, 1.8, 0, 7); g.fill(); }   // wheels
  return g.getImageData(0, 0, n, n);
}
/** An arrow for a line, pointing along it (+x, as line placement lays an icon): a chevron in the line's colour edged
 *  in the paper's, drawn at twice the size for a sharp screen. Made on demand, one per colour and look. */
/** The way-on strands' layers, one each; and a strand's fade, full strength at its start to a trace at its end. `gaps`:
 *  where it's clear, [from, to] as shares of its length, each fading out over `e` inside its ends (a stretch closed to
 *  its route, left to the route's dots: closedKinds). */
const RUN_STRANDS = ['runs', 'runs-1', 'runs-2', 'runs-3', 'runs-4', 'runs-5', 'runs-6', 'runs-7'];
function fadeRamp(col, gaps = [], e = 0) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16));
  const ink = a => `rgba(${r},${g},${b},${a})`, at = p => ink(+(1 - 0.92 * p).toFixed(3));
  const pts = [[0, ink(1)]];
  for (const [p, q] of gaps) if (q - p > 2 * e) pts.push([p, at(p)], [p + e, ink(0)], [q - e, ink(0)], [q, at(q)]);
  pts.push([1, ink(0.08)]);
  const ramp = [];
  for (const [x, c] of pts) if (x >= 0 && x <= 1 && (!ramp.length || x > ramp[ramp.length - 2])) ramp.push(x, c);
  return ['interpolate', ['linear'], ['line-progress'], ...ramp];
}
/** A way round as wide as its route's line beside it: route-lines' width, or route-on's while the route is lit, so the
 *  two meet at the corners as one line. `more` px wider for its casing. */
function seenWidth(lit, more = 0) {
  const on = ['in', ['get', 'route'], ['literal', lit]];
  return ['interpolate', ['linear'], ['zoom'], 11, ['case', on, 3 + more, 1.5 + more], 14, ['case', on, 6 + more, 3.5 + more], 17, ['case', on, 10 + more, 6 + more]];
}
const SKIP = ['to-boolean', ['get', 'skip']], NOT_SKIP = ['!', SKIP], XSKIP = ['all', SKIP, ['!', ['to-boolean', ['get', 'nox']]]];
const ARROWS = { 'symbol-placement': 'line', 'symbol-spacing': 120, 'icon-rotation-alignment': 'map', 'icon-allow-overlap': false, 'icon-ignore-placement': true, 'icon-padding': 1 };
function arrowImage(hex, darkPaper) {
  const k = 2, n = 12 * k, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true });   // read back at once: a canvas kept on the CPU, not the GPU's round trip
  g.scale(k, k); g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(4, 2.5); g.lineTo(8.5, 6); g.lineTo(4, 9.5);
  g.strokeStyle = darkPaper ? '#101214' : '#f2f2f3'; g.lineWidth = 4.6; g.stroke();
  g.strokeStyle = '#' + hex; g.lineWidth = 2; g.stroke();
  const im = g.getImageData(0, 0, n, n);
  return { width: n, height: n, data: im.data };
}
/** Every route's arrows made while the phone has a moment, not on the frame a route is first lit (a route page's first
 *  draw spent a fifth of a second on them): the same names the layers ask for, in this map's flavour. */
function makeArrows(m) {
  const d = dark();
  for (const r of D.routes) {
    const hex = (d ? lift('#' + r.color) : sinkLine('#' + r.color)).slice(1), id = 'arw-' + hex + '-' + (d ? 'd' : 'l');
    if (!m.hasImage(id)) m.addImage(id, arrowImage(hex, d), { pixelRatio: 2 });
  }
}
function addUsuImages() {
  // POOL's badges first, whatever else is loaded: made when first asked for (styleimagemissing), the map's first
  // layout of its pickups had none, and kept that, 6 of 27 drawn over the town until a zoom laid them out again.
  // Its data is in the style from the start, so laid out once before this: laid out again with them.
  let made = false;
  for (const id of ['poolp-on', 'poolp-off', 'poolp-done']) if (!map.hasImage(id)) { map.addImage(id, poolBadge(id), { pixelRatio: 2 }); made = true; }
  if (made && map.getSource('pool')) map.getSource('pool').setData(poolGeo());
  if (!U) return;
  // each loop's square, and its faded one (its day done): made before they're asked for, as POOL's are
  U.routes.forEach((r, ri) => {
    const own = 'usq-' + uink(ri).slice(1), gone = 'usqf-' + faded(uink(ri)).slice(1);
    if (!map.hasImage(own)) map.addImage(own, squareImage(uink(ri)));
    if (!map.hasImage(gone)) map.addImage(gone, fadedSquare(faded(uink(ri))));
  });
  if (map.getSource('ustops')) map.getSource('ustops').setData(usuStopsGeo());   // laid out again with them
}

let shapesFC = null, XINGS = {};   // the route lines, fetched once for both maps; intersections along each, by shape id
function shapes() {
  if (!shapesFC) shapesFC = Promise.all([
    fetch(BASE + 'data/cvtd-shapes.json').then(r => r.json()),
    fetch(BASE + 'data/crossings.json').then(r => r.ok ? r.json() : {}).catch(() => ({})),
  ]).then(([j, x]) => { XINGS = x || {}; const ris = lineRoutes(j.lines); return { type: 'FeatureCollection', features: j.lines.flatMap((l, k) => { if (ris[k] === undefined) return []; const raw = '#' + route(ris[k]).color, c = sinkLine(raw), dc = lift(raw); return [{ type: 'Feature', properties: { color: c, dcolor: dc, soft: mix(c, paperOf(false), 0.35), dsoft: mix(dc, paperOf(true), 0.35), gone: faded(c, false), dgone: faded(dc, true), route: ris[k], shape: l.shape, kin: !!opOf(ris[k]) && roadOf(ris[k]) !== null }, geometry: { type: 'LineString', coordinates: l.coords } }]; }) }; })
    .catch(e => { console.warn('shapes', e); shapesFC = null; return null; });
  return shapesFC;
}
/** Each line's route in this timetable. The lines file names a route by its place in the route list, which is this
 *  timetable's only when both files are the same night's: the service worker refreshes each on its own, and a phone
 *  kept 14 Oct's timetable (15 routes) with 15 Oct's lines (the Pumpkin Walk the 16th), whose route was nobody's: the
 *  line threw, and every line went with it, the map without a route on it. A line names its route's number as well
 *  (`key`, the short name's first word: '16' for 16 AM and PM), so where a place and its number disagree, the files
 *  are two nights' and the number says: a number's routes in the file's order, as the timetable has them in its own.
 *  A line whose route the timetable hasn't (a route added since) is left off. */
function lineRoutes(lines) {
  const keyOf = ri => D.routes[ri] ? D.routes[ri].short.split(' ')[0] : undefined;
  if (lines.every(l => l.key === undefined ? !!D.routes[l.route] : keyOf(l.route) === l.key)) return lines.map(l => l.route);
  console.warn('shapes: the route lines and the timetable are from different days; matched by route number');
  const ours = new Map(), theirs = new Map();   // a number → the timetable's routes for it, and the file's places for it
  D.routes.forEach((r, ri) => { const k = keyOf(ri); (ours.get(k) || ours.set(k, []).get(k)).push(ri); });
  for (const l of lines) { const o = theirs.get(l.key) || theirs.set(l.key, []).get(l.key); if (!o.includes(l.route)) o.push(l.route); }
  return lines.map(l => l.key === undefined ? (D.routes[l.route] ? l.route : undefined) : (ours.get(l.key) || [])[theirs.get(l.key).indexOf(l.route)]);
}
/** A detour on the map, by its address's ids (#/map/alert/<id>[,<id>…]: the agency's notices): its routes lit and its
 *  card up; opened from a page (the alerts, a stop's), what it closes in view; its dots tapped on the map (`tap`), the
 *  map where it is. One asked for before its word is in (a link, a reload) is opened when it comes (loadShapes). */
let wantSeen = null;
function openDetour(ids, tap) {
  const items = detourOf(ids);
  if (!items) { wantSeen = { hash: location.hash, ids, tap }; return; }
  wantSeen = null;
  // The routes all of what was tapped or linked is about.
  const all = detourRoutes(items);
  const common = all.filter(ri => items.every(x => alertRoutes(x).some(r2 => familyKey(r2) === familyKey(ri))));
  const ris = common.length ? common : all;
  selected = null; uHilite = ''; hiLines = ris; hiLoops = []; focusRoute = ris.length === 1 ? ris[0] : undefined; applySelection();
  detourCard(items, ris, tap);
  if (tap) return;
  const b = new maplibregl.LngLatBounds(), at = id => { const si = D.stopById[id]; if (si !== undefined) b.extend([D.stops[si].lon, D.stops[si].lat]); };
  for (const x of items) for (const id of x.stops || []) at(id);
  for (const x of items) for (const [la, lo] of x.path || []) b.extend([lo, la]);   // a way round the buses take: where it goes
  if (b.isEmpty()) for (const ri of ris) b.extend(routeBounds(ri));   // a notice naming no stop: its routes
  frame(b, { maxZoom: 16, duration: 700 });   // it was a flat 80 px: under a phone's sheet and the search bar
}
/** The notices by their ids, and the ways round the buses take about them (seenWith), the notices first. Null while
 *  one of them isn't in. */
const seenWith = new Map();
function detourOf(ids) {
  const all = [...new Set(ids.flatMap(id => [id, ...(seenWith.get(id) || [])]))];
  const items = all.map(byId);
  return items.every(Boolean) ? items.sort((a, b) => !!a.seen - !!b.seen) : null;
}
/** A detour's routes, one of a timetable's halves (16 AM and PM): the half on the road now or next. */
const detourRoutes = items => [...new Map(items.flatMap(x => alertRoutes(x)).map(ri => [familyKey(ri), ri])).values()].map(ri => familyNow(ri, now()));
/** A detour's card: its routes first as rows, each opening its route, as a road's card has them. Then each notice, its
 *  title, its words a tap away (folded, as on a route's sheet), and the stops it closes. */
function detourCard(items, ris, tap = false) {
  const card = col.querySelector('#mapcard');
  const links = ids => ids.filter(id => D.stopById[id] !== undefined).map(id => D.stops[D.stopById[id]]).map(t => html`<a href="#/stop/${t.id}">${t.name}</a>`).reduce((acc, x, i) => acc.concat(i ? [' · ', x] : [x]), []);
  const known = a => (a.stops || []).filter(id => D.stopById[id] !== undefined);
  const kind = items.some(a => a.seen || /detour/i.test(a.title + ' ' + a.text)) ? 'Detour' : items.flatMap(known).length > 1 ? 'Stops closed' : 'Stop closed';
  const rows = html`<div class="roadroutes">${ris.map(ri => { const r = D.routes[ri]; return html`<a class="roadroute" href="#/map/route/${encodeURIComponent(r.short)}">${badge(ri, 30)}<span class="mid"><span class="name">${routeName(ri, false)}</span>${r.desc ? html`<span class="sub">${r.desc.replace(/^.*? - /, '').replace(/,\s*/g, ' · ')}</span>` : ''}</span><span class="whole">${isLoop(ri) ? 'Whole loop' : 'Whole route'}${icon('fwd', 16)}</span></a>`; })}</div>`;
  // A way round seen from the buses: what they've been doing, in a line, and nothing said of stops (a report is
  // twenty to forty seconds apart: the tracks can't say which a bus passed).
  const notice = a => a.seen ? html`<p class="callout seenway">${icon('route', 20)}<span>The last ${a.runs} ${routeName(a.ri[0], false)} buses went this way.</span></p>` : html`<details class="callout alert rs-alert"><summary>${icon('ban', 20)}<b>${a.title}</b><span class="more">More</span></summary><div class="sub">${a.text}${a.url ? html` <a href="${a.url}" target="_blank" rel="noopener">More</a>` : ''}</div></details>
      ${known(a).length ? html`<p class="muted">Closed: ${links(known(a))}</p>` : ''}`;
  card.innerHTML = html`<div class="grip"></div><div class="head"><span class="eyebrow">${kind}</span>${rows}</div>
    <div class="detourcard">${items.map(x => html`<div class="ditem">${notice(x)}</div>`)}${html.raw(offerHTML())}</div>`.s;
  wireOffer(card);   // new alerts as notifications, offered where one is read (push.js)
  card.scrollTop = 0;
  card.classList.remove('hidden');
  // Its dots tapped, on a phone: low, as a road's card, to the first one's lead (fitPeek), the map where it is and the
  // dots above it; a swipe up for the rest. It came up over 60% of the screen, over the dots that had been tapped.
  if (tap && !wide()) { fitPeek(card); card.classList.add('peek'); card.dataset.roadPeek = '1'; }
  else { card.classList.remove('peek'); delete card.dataset.roadPeek; }
  card.classList.add('open');
}
/** The detours whose dots are nearest a point on the map, within r px, by their ids: a notice's closed stretch. Those as near as the
 *  nearest, a few px either way, not every one in a thumb's reach; none where a route's solid line is clearly nearer
 *  (a tap on the road beside a detour, at the town's zoom a thumb's reach is a few blocks: the road's card). */
function dotsNear(p, r) {
  const layers = ['route-closed', 'route-ghost', 'seen-ways'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  const solid = ['route-hover', 'route-on', 'route-lines', 'usu-line-on', 'usu-lines'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  if (!layers.length) return [];
  const off = g => {   // px from the point to the line
    let best = Infinity;
    for (const line of g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]) {
      const q = line.map(c => map.project(c));
      for (let k = 0; k < q.length; k++) {
        const a = q[k], b = q[k + 1] || a, vx = b.x - a.x, vy = b.y - a.y, n = vx * vx + vy * vy;
        const t = n ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / n)) : 0;
        best = Math.min(best, Math.hypot(a.x + t * vx - p.x, a.y + t * vy - p.y));
      }
    }
    return best;
  };
  const box = [[p.x - r, p.y - r], [p.x + r, p.y + r]], near = 4;
  const dots = map.queryRenderedFeatures(box, { layers }).map(f => ({ f, d: off(f.geometry) })).sort((a, b) => a.d - b.d);
  if (!dots.length) return [];
  const line = Math.min(Infinity, ...(solid.length ? map.queryRenderedFeatures(box, { layers: solid }) : []).map(f => off(f.geometry)));
  if (line < dots[0].d - near) return [];
  const ids = [];
  for (const { f } of dots.filter(x => x.d <= dots[0].d + near))
    for (const id of String(f.properties.why || '').split(',')) if (id && !ids.includes(id)) ids.push(id);
  return ids;
}
/** A detour's routes by its id, a notice's or a way round's. */
const routesOfId = id => { const x = byId(id); return x ? alertRoutes(x) : []; };
/** A notice, or a way round seen from the buses, by its id. */
const byId = id => A.alerts.find(a => a.id === id) || (A.seen || []).find(d => d.id === id);
/** The route lines as last drawn: a restyle (light to dark, say) starts from them, so the routes never blink out
 *  while they're worked out again. */
const drawn = { lines: null, closed: null, key: null, cut: null, cutKey: null };
/** What the closed stops and dotted stretches are drawn from: the day and the detours in force, not when the alerts
 *  were fetched, so a refetch saying the same thing (every ten minutes, and the relay's just after launch) redraws
 *  nothing, and a detour whose day's buses are done is dropped when it is. Not the stretches the last buses have
 *  passed (linesKeyOf): those move with the buses. */
function closedKeyOf(clockNow) {
  const d = doneToday(clockNow);
  return clockNow.ymd + [...offSeason(clockNow)].join() + '|' + [...d.stops].join() + '|' + [...d.loops].join() + d.pool + JSON.stringify([...d.wears]) + [...d.routes].join() + '|' + [...loopsOut()].sort().join() + JSON.stringify(activeAlerts(clockNow.ymd).map(a => [a.ri || [], a.stops || []])) + '|' + (A.seen || []).map(d => d.id + ':' + d.runs + ':' + d.path.length + ':' + (traced.get(tracedKey(d)) ? 1 : 0)).join();
}
/** What the route lines' faded stretches are drawn from: each stretch the day's last bus has passed, and on the one
 *  it's on, where it is, to a hundred metres or so and a tenth of the way. Kept out of closedKeyOf: in it, every word
 *  from the feed while the last runs were out moved a bus, and every stop, POOL pickup, shuttle loop, detour and line
 *  was laid out again, seven sources every five seconds (84 a minute at 8:35 PM, none at 2 PM). */
function linesKeyOf(clockNow) {
  return JSON.stringify(doneToday(clockNow).stretches.map(s => s.length > 3 ? [s[0], s[1], s[2], s[3] && Math.round(s[3].lat * 1e3), s[3] && Math.round(s[3].lon * 1e3), Math.round(s[4] * 10)] : s));
}
async function loadShapes(m = map, all = true) {
  const fc = await shapes();
  if (!fc || !m) return;
  traceSeen().then(more => { if (more) refreshClosed(now()); });   // the ways round along the streets, then drawn
  // Worked out once for the detours as they stand: the map's first load, a restyle and the first page shown all ask.
  const c = now(), key = closedKeyOf(c), lk = linesKeyOf(c);
  if (drawn.key !== key + '|' + lk) {
    // The detours' dots by the notices and the day alone: not cut again for a last bus moving on.
    if (drawn.cutKey !== key) {
      const pairs = () => JSON.stringify([...seenWith].map(([k, v]) => [k, [...v].sort()]).sort()), was = drawn.cutKey ? pairs() : null;
      drawn.cut = closedSegments(fc); drawn.cutKey = key; drawRunsSoon();
      // A detour's card up when a way round is traced: told what goes with it now (a notice and its way round, one card).
      const h = was !== null && was !== pairs() && /^#\/map\/alert\/([^?]+)(\?tap=1)?$/.exec(location.hash);
      if (h) setTimeout(() => openDetour(h[1].split(','), true));
    }   // a way on round them too: a picked stop's has no feed to redraw it
    const gaps = Object.fromEntries(Object.entries(drawn.cut.gaps).map(([sh, g]) => [sh, [...g]]));
    const { done, gaps: by } = passedSegments(fc);
    for (const [sh, g] of Object.entries(by)) (gaps[sh] ||= []).push(...g);
    drawn.lines = openLines(fc, gaps);
    const over = doneToday().routes;   // a route with nothing left today: its whole line, ends and all
    drawn.lines.features = drawn.lines.features.map(f => over.has(f.properties.route) && !f.properties.done ? { ...f, properties: { ...f.properties, done: true } } : f);
    drawn.lines.features.unshift(...done); drawn.closed = drawn.cut.closed; drawn.key = key + '|' + lk;   // the passed under the lines still running, where they share a road
    // A route out of season (the Pumpkin Walk after its last night, data.js): not drawn, its tab gone with it.
    const off = offSeason(c);
    if (off.size) { drawn.lines = { ...drawn.lines, features: drawn.lines.features.filter(f => !off.has(f.properties.route)) }; drawn.closed = { ...drawn.closed, features: drawn.closed.features.filter(f => !off.has(f.properties.route)) }; }
  }
  closedKey = key; linesKey = lk;
  if (m.getSource('lines')) m.getSource('lines').setData(drawn.lines);
  if (!all) return;
  if (m.getSource('lclosed')) m.getSource('lclosed').setData(drawn.closed);
  if (m.getSource('seen')) m.getSource('seen').setData(seenGeo());
  if (wantSeen && location.hash === wantSeen.hash) openDetour(wantSeen.ids, wantSeen.tap);
}
/** Alerts came or the day turned: redraw the hollow stops and the dotted stretches on both maps. The last buses only
 *  moving on: the route lines alone, every fifteen seconds at most (the fade, drawn at the town's zoom, falls ten
 *  pixels or so behind its bus). */
let closedKey = null, linesKey = null, linesAt = 0;
const LINES_EVERY = 15000;
function refreshClosed(clockNow) {
  const key = closedKeyOf(clockNow);
  if (closedKey === key) {
    const lk = linesKeyOf(clockNow);
    if (lk === linesKey || Date.now() - linesAt < LINES_EVERY) return;
    linesKey = lk; linesAt = Date.now();
    if (map && map.getSource('lines')) loadShapes(map, false);
    return;
  }
  closedKey = key; linesKey = linesKeyOf(clockNow); linesAt = Date.now();
  for (const m of [map]) if (m && m.getSource('stops')) { m.getSource('stops').setData(stopsGeo()); if (m.getSource('pool')) m.getSource('pool').setData(poolGeo()); if (m.getSource('ulines')) { m.getSource('ulines').setData(usuLinesGeo()); m.getSource('ustops').setData(usuStopsGeo()); } loadShapes(m); }
}
let tilesLoaded = null;
function loadTiles() {
  if (!tilesLoaded) tilesLoaded = fetch(BASE + 'tiles/tiles.json').then(r => r.json()).then(t => { TILES = { ...TILES, ...t }; }).catch(() => { /* the defaults cover the valley */ });
  return tilesLoaded;
}
function squaresOnDemand(m) {
  m.on('styleimagemissing', e => {
    if (e.id.startsWith('usq-') && !m.hasImage(e.id)) m.addImage(e.id, squareImage('#' + e.id.slice(4)));
    if (e.id.startsWith('usqf-') && !m.hasImage(e.id)) m.addImage(e.id, fadedSquare('#' + e.id.slice(5)));
    if (/^poolp-(on|off|done)$/.test(e.id) && !m.hasImage(e.id)) m.addImage(e.id, poolBadge(e.id), { pixelRatio: 2 });
    const a = /^arw-([0-9a-f]{6})-([dl])$/i.exec(e.id);
    if (a && !m.hasImage(e.id)) m.addImage(e.id, arrowImage(a[1], a[2] === 'd'), { pixelRatio: 2 });
  });
}

/** The map made ready before it's asked for: the app's first page up, it's built out of sight (its style, sprites,
 *  glyphs, worker and the route lines), so the first tap on the Map or the Transit Center finds it drawn, not a beat
 *  and a half of loading. */
export function warm(app) {
  shapes(); init(app).catch(() => { /* made when it's asked for, then */ });
  (window.requestIdleCallback || (f => setTimeout(f, 200)))(() => tripRoute(-1), { timeout: 3000 });   // every trip's stops gone through once, for the order a route calls in: the first stop's page asked for it
}

// Made once: a first page and the feed's first redraw both asked for it at once, and each made a map.
let initP = null, bornCam = null, homePending = true, homeMade = null;   // homeMade: where the rider was, and the size, the map was framed for out of sight
function init(app) { return initP ??= made(app).catch(e => { initP = null; throw e; }); }
async function made(app) {
  if (map) return;
  await loadTiles();
  col.innerHTML = '<div id="map"></div>' + chrome();
  const center = homeCentre();
  // Made behind a phone's page, it's laid out at its own size for as long as making it takes (nothing's painted in
  // between), and framed. Hidden it had none: made at MapLibre's 400 by 300, the first stop tapped had the canvas built
  // again, drawn and the town framed before its own page could show, a fifth of a second on a slow phone.
  const unseen = !document.getElementById('map').clientWidth;
  col.classList.toggle('sizing', unseen);
  // Tiles kept across the Center (zoom 18) and the town (13): MapLibre's cache drops tiles more than five zoom levels
  // from the one on screen, which is just the gap between the two, so each tab's tiles were gone when it came back,
  // gray till fetched again, whatever was built ahead. Ten levels, and room for a few hundred small tiles.
  map = new maplibregl.Map({ container: 'map', style: style(), center, zoom: 13, minZoom: 8, maxZoom: 19, pitchWithRotate: false, touchPitch: false, attributionControl: false, transformConstrain: (c, z) => keepIn(c, z), trackResize: false,
    // Drawn at twice the screen's resolution at most: a phone's three times filled half again the pixels on every frame
    // of a zoom (15 frames a second to 25, at a quarter speed), for sharpness no one sees at arm's length. And within a
    // budget of pixels (inkRatio): a 12.9-inch tablet at twice is four phones' worth every frame.
    pixelRatio: inkRatio(document.getElementById('map')),
    // Tiles already built kept for coming back to (the Map tab and the Center, a zoom out and in again): a tile not
    // kept is built again, gray until it is. MapLibre keeps five screens' worth at most whatever the size says, some
    // 30 tiles on a phone, and the Center and the town at once overflowed it: twenty screens, up to the 120.
    maxTileCacheSize: 120, maxTileCacheZoomLevels: 20 });
  // Our own changes to its style go in unchecked: MapLibre copies the whole style out to check each one, a dozen at a tap.
  // And a change to what's there already is none: MapLibre drew the map again for each, and took a filter of null on a
  // layer without one for a new filter, building every stop's tile again at each word from the feed.
  const has = { setFilter: id => map.getLayer(id).filter, setPaintProperty: (id, k) => map.getPaintProperty(id, k), setLayoutProperty: (id, k) => map.getLayoutProperty(id, k) };
  const text = v => JSON.stringify(v ?? null);
  for (const k of Object.keys(has)) { const set = map[k]; map[k] = function (...a) { return this.getLayer(a[0]) && text(has[k](...a)) === text(a[a.length - 1]) ? this : set.call(this, ...a, { validate: false }); }; }
  bornCam = { center, zoom: 13 };
  if (unseen && map.getContainer().clientWidth) { homePending = false; homeMade = { geo: app.geo, size: map.getContainer().clientWidth + 'x' + map.getContainer().clientHeight }; panelPad(app); frameHome(app, 0); }
  col.classList.remove('sizing');
  // Its box watched here, not by MapLibre: hidden (the Stops tab on a phone), the box is nothing, and MapLibre
  // shrank the canvas to nothing and grew it back on every tab tapped, reallocating its whole drawing buffer each
  // way, the costliest thing a tab did on a phone. A box of nothing is left be; a real change (turned, the update bar)
  // is fitted.
  new ResizeObserver(() => sized()).observe(map.getContainer());
  placeControls();
  WIDE.addEventListener('change', placeControls);
  squaresOnDemand(map);
  map.on('load', () => { ready = true; zoomBias = biasOf(map.getContainer()); applyBias(); markNear(nearIds, nearBy); addUsuImages(); makeCrumbs(map); makeXmarks(map); makePinRing(map); (window.requestIdleCallback || (f => setTimeout(f, 200)))(() => makeArrows(map), { timeout: 2000 }); loadShapes(); searchKey = null; searchMarks(wantMarks); applySelection(); if (app.geo) placeMe(app.geo); sized(); liveUpdate(app); busScale(); if (focusRoute !== undefined) routeTimesSoon(focusRoute, now()); });
  map.on('idle', () => (window.requestIdleCallback || (f => setTimeout(f, 200)))(warmViews, { timeout: 2000 }));
  map.on('zoom', busScale);
  map.on('movestart', watchPace);
  // The map's turn, for a bus's number to turn back by (app.css .bus-num): at every frame of a twist, not at its end,
  // or the numbers tilted with the map till the finger let go.
  const upright = () => map.getContainer().style.setProperty('--map-bearing', map.getBearing() + 'deg');
  map.on('rotate', upright); upright();
  map.on('rotateend', keepHubTurn);
  map.on('move', quiet);
  map.on('moveend', northAgain);
  map.on('rotatestart', e => { if (e.originalEvent) { hubTurned = false; northDue = false; } });   // turned by the rider: theirs to keep
  // A desktop's pointer over a line: that route drawn up, its badges in the panel ringed. Looked up once a frame at most.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    let at = null;
    // A place, not a line: every route on the road under the pointer lit, the ones a click there lists ('On this
    // road'). It was the one line drawn on top, flickering between five on Main Street.
    // At the Center, a route's line under the pointer lights its buses and its rows on the board (a bay's badge does
    // too, on its own: hubBadges); over a badge or a bus, left to it.
    let onMark = false;
    map.on('mousemove', e => { onMark = !!(e.originalEvent.target.closest && e.originalEvent.target.closest('.maplibregl-marker')); if (!at) requestAnimationFrame(() => { const p = at; at = null; if (!p || !ready) return; const near = linesNear(p, 8); hover(near); if (!onMark) pointRoutes(/^#\/hub/.test(location.hash) ? near.rs : []); }); at = e.point; });
    map.getCanvas().addEventListener('mouseleave', () => { hover(); if (!onMark) pointRoutes([]); });
  }
  map.on('mouseenter', 'usu-stops', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'usu-stops', () => map.getCanvas().style.cursor = '');
  map.on('mouseenter', 'pool-stops', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'pool-stops', () => map.getCanvas().style.cursor = '');
  setTimeout(() => sized(), 300);
  // A tap picks the nearest stop within a thumb's reach, so two stops that nearly touch are still separable.
  // On a touch screen the pick waits a beat: a second finger-down inside it is a double-tap or a
  // tap-and-drag zoom, not a stop, so the wait is dropped rather than a card opened.
  let tapTimer = 0, lastTap = 0, lastAt = null;
  const cancelTap = () => clearTimeout(tapTimer);
  map.on('touchstart', cancelTap); map.on('movestart', cancelTap); map.on('zoomstart', cancelTap);
  // A tap is a tap: not the touch that stopped the map coasting under it (a pan let go, a flight), nor one the map
  // moved under, nor one that slid on the glass (MapLibre takes a slide of 12 px for a tap). Each of those opened
  // whatever was under the finger, a stop's sheet or a card over most of the screen.
  let touchFrom = null, stilled = false;
  map.on('touchstart', e => { touchFrom = e.point; stilled = map.isMoving(); });
  map.on('movestart', () => { if (touchFrom) stilled = true; });
  map.on('touchend', e => { if (!e.originalEvent.touches.length) setTimeout(() => { touchFrom = null; }, 0); });
  // A long press (a right click with a mouse) picks the spot under it: its nearest stops, and directions to or from
  // it. A finger that moves, or a second one, is a pan or a pinch, and picks nothing; the tap it ends in is swallowed.
  // Answered on the lift, the spot marked as the press is felt: a finger resting before a pan opened a card over most
  // of the screen and flew the map under it as it moved.
  let pressTimer = 0, pressFrom = null, pressedAt = 0, pressReady = null;
  const spotAt = e => {
    if (Date.now() - pressedAt < 800) return;   // Android sends a long press as a context menu too: once
    pressedAt = Date.now(); clearTimeout(tapTimer);
    const { lat, lng } = e.lngLat, at = { lat, lon: lng, label: whereabouts(lat, lng) };
    // Directions up: the spot as either end instead, a card asking which (a tap changes nothing there).
    const ends = goEnds(app.geo);   // (from where the rider is too: the destination kept, not dropped for the bare spot)
    if (ends) { showAt(at, app, now(), null, null, null, ends); return; }
    if (JR) { location.hash = '#/map/' + atPath(at); return; }   // off the way, to the spot: Back comes back
    if (!pickFor && !pickTo && cardTo('#/map/' + atPath(at))) return;
    showAt(at, app, now(), pickFor, pickTo);
  };
  let pressPin = null;
  const unpress = () => { clearTimeout(pressTimer); pressFrom = null; pressReady = null; if (pressPin) pressPin.remove(); };
  const felt = e => { pressReady = e; if (!pressPin) { const el = document.createElement('div'); el.className = 'spot-marker'; pressPin = new maplibregl.Marker({ element: el }); } pressPin.setLngLat(e.lngLat).addTo(map); };
  map.on('touchstart', e => { unpress(); if (e.originalEvent.touches.length !== 1) return; pressFrom = e.point; pressTimer = setTimeout(() => felt(e), 550); });
  map.on('touchmove', e => { if (pressFrom && Math.hypot(e.point.x - pressFrom.x, e.point.y - pressFrom.y) > 10) unpress(); });
  // Lifted (or the touch taken by the browser's own long press, Android's context menu): the spot.
  const lift = () => { const e = pressReady; pressReady = null; unpress(); if (e) spotAt(e); };
  map.on('touchend', lift); map.on('touchcancel', lift);
  map.on('contextmenu', e => { e.originalEvent.preventDefault(); if (pressFrom || pressReady) return; unpress(); spotAt(e); });   // a finger's: its lift answers
  // A double click on the map beside the home page (a desk's near view): the Map tab, the zoom in going on there.
  // The home page's map is a picture of the near view; a rider zooming into it wants the map.
  map.on('dblclick', () => { if (!coarse() && wide() && ['', '#', '#/'].includes(location.hash)) location.hash = '#/map'; });
  map.on('click', e => {
    if (Date.now() - pressedAt < 800) return;   // the lift of a long press
    // A tap on the map with search results open puts them away, the keyboard too, and picks nothing.
    // The words stay in the box: a tap back into it brings the results back.
    const res = col.querySelector('#mapresults');
    if (!res.classList.contains('hidden')) { res.classList.add('hidden'); document.activeElement?.blur(); return; }
    if (!coarse()) return pick(e);
    // The second tap of a double tap (MapLibre's own window: 500 ms, 30 px) is MapLibre's zoom about the finger: it
    // picks nothing, or its pick would ease to a stop and cut the zoom short.
    const t = Date.now(), again = t - lastTap < 500 && lastAt && Math.hypot(e.point.x - lastAt.x, e.point.y - lastAt.y) < 30;
    lastTap = again ? 0 : t; lastAt = e.point;
    clearTimeout(tapTimer);
    const slid = stilled || (touchFrom && Math.hypot(e.point.x - touchFrom.x, e.point.y - touchFrom.y) > 6);
    if (!again && !slid) tapTimer = setTimeout(() => pick(e), 300);
  });
  const pick = e => {
    if (hubUnlight()) return;   // buses lit from the Center's board: a tap on the map puts them back, and does no more
    // Beside the board on a wide screen, the Center's own view: a click on it leaves the board up and the map where it
    // is (a route picked from a badge put away, the board as it was). The board is the page there, not a card over it.
    if (wide() && hubOn && /^#\/hub/.test(location.hash)) { if (/^#\/hub\/./.test(location.hash)) replaceTo('#/hub'); return; }
    // A finger's reach grows with the dots: zoomed out to the town, where a stop is a speck, a box a thumb wide round
    // every one left four taps in five on the map opening a stop, the whole town a target. A dot's width and a margin
    // there; the thumb's whole width from the streets' zoom (16) in.
    const r = coarse() ? Math.max(12, Math.min(22, 12 + (map.getZoom() - 12) * 2.5)) : 8;
    const all = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['stops', 'stops-lit', 'stops-near', 'usu-stops', 'pool-stops', 'place-labels'].filter(id => map.getLayoutProperty(id, 'visibility') !== 'none') });
    const hits = all.filter(f => f.layer.id !== 'place-labels');
    // Beside the directions page, a click is the other end: a stop that stop, a place's name that place, anywhere else
    // that spot, a way drawn or not. A stop of the way drawn is still that stop, though: its page, as on a phone.
    const ofWay = JR && hits.some(f => f.layer.id.startsWith('stops') ? JR.stops.includes(f.properties.id) : f.layer.id === 'usu-stops' && JR.ustops.includes(f.properties.id));
    // Asked where the rider is: the spot tapped is their place from here on, kept as a fix found would be.
    if (pickMe) {
      const { lat, lng } = e.lngLat, g = { lat, lon: lng, at: Date.now(), acc: 0, stale: false, kept: true, picked: true };
      app.geo = g; pref('near', 'on'); pref('lastgeo', JSON.stringify({ lat: g.lat, lon: g.lon, at: g.at, acc: 0, picked: true }));   // kept as picked: it stands till Near me (main.js)
      pickMe = false; location.hash = '#/';
      return;
    }
    // Directions up, both ends set: a tap changes neither (a long press or a right click does, asked: spotAt). A stop
    // tapped is that stop's page, as on the way; anything else, nothing.
    if (goEnds()) {
      const st = hits.filter(f => f.layer.id !== 'pool-stops').map(f => { const q = map.project(f.geometry.coordinates); return { f, d: Math.hypot(q.x - e.point.x, q.y - e.point.y) }; }).sort((a, b) => a.d - b.d)[0];
      if (st) location.hash = st.f.layer.id === 'usu-stops' ? (wide() ? '#/usu/' : '#/map/usu/') + st.f.properties.id : (wide() ? '#/stop/' : '#/map/') + st.f.properties.id;
      return;
    }
    if (pickNow && (pickFor || pickTo) && !ofWay) {
      const near = f => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - e.point.x, q.y - e.point.y); };
      const st = hits.filter(f => f.layer.id.startsWith('stops')).sort((a, b) => near(a) - near(b))[0];
      const pl = !st && all.filter(f => !f.layer.id.startsWith('stops') && f.layer.id !== 'pool-stops').sort((a, b) => near(a) - near(b))[0];
      const at = pl ? { lat: pl.geometry.coordinates[1], lon: pl.geometry.coordinates[0], label: pl.properties.name } : { lat: e.lngLat.lat, lon: e.lngLat.lng, label: whereabouts(e.lngLat.lat, e.lngLat.lng) };
      location.hash = (pickFor ? `#/go/${pickFor}/${st ? st.properties.id : atPath(at)}` : `#/go/${st ? st.properties.id : spotKey(at.lat, at.lon, at.label)}/${atPath(spotOf(pickTo))}`) + (location.hash.match(/\?t=[^&]*/) || [''])[0];
      return;
    }
    // A way drawn: one of its stops tapped is that stop, as anywhere (Back comes to the way again); nothing else.
    if (JR) {
      const st = hits.map(f => { const q = map.project(f.geometry.coordinates); return { f, d: Math.hypot(q.x - e.point.x, q.y - e.point.y) }; }).sort((a, b) => a.d - b.d)[0];
      if (st) location.hash = st.f.layer.id === 'usu-stops' ? (wide() ? '#/usu/' : '#/map/usu/') + st.f.properties.id : (wide() ? '#/stop/' : '#/map/') + st.f.properties.id;
      return;
    }
    // A detour's dots, and no stop there (a notice's stops closed, or the way round its buses have been taking): its
    // card, what's known of it, the map where it is. Before a place's name and the road: the dots are what's drawn
    // under the finger, and the shops' names along a way round took a phone's tap, their spots' cards opening.
    if (!hits.length && !pickFor && !pickTo) {
      // A route up (its page): its own detours' only, its card over the route's, Back to the route; another route's
      // dots put the route away, as another route's line does (below).
      const onRoute = focusRoute !== undefined && /^#\/map\/route\//.test(location.hash);
      const ids = dotsNear(e.point, r).filter(id => !onRoute || routesOfId(id).some(ri => familyKey(ri) === familyKey(focusRoute)));
      if (ids.length) { const h = '#/map/alert/' + ids.join(',') + '?tap=1'; if (onRoute) openTo(h); else if (!cardTo(h)) openDetour(ids, true); return; }
    }
    // A place's name tapped, and no stop there: its spot, with the stops nearest it, as a search result opens it.
    if (!hits.length && all.length) {
      const f = all.map(f => { const q = map.project(f.geometry.coordinates); return { f, d: Math.hypot(q.x - e.point.x, q.y - e.point.y) }; }).sort((a, b) => a.d - b.d)[0].f, [lon, lat] = f.geometry.coordinates;
      if (!pickFor && !pickTo && cardTo('#/map/' + atPath({ lat, lon, label: f.properties.name }))) return;
      showAt({ lat, lon, label: f.properties.name }, app, now(), pickFor, pickTo);
      return;
    }
    // Asked where the rider will start from: a stop tapped is the start; anywhere else, that spot, with the stops
    // nearest it, and the directions a tap away.
    if (pickFor || pickTo) {
      const st = hits.find(f => f.layer.id.startsWith('stops'));
      if (st) { location.hash = (pickFor ? `#/go/${pickFor}/${st.properties.id}` : `#/go/${st.properties.id}/${atPath(spotOf(pickTo))}`) + (location.hash.match(/\?t=[^&]*/) || [''])[0]; return; }
      const { lat, lng } = e.lngLat;
      showAt({ lat, lon: lng, label: whereabouts(lat, lng) }, app, now(), pickFor, pickTo);
      return;
    }
    if (hits.length) {
      // A bus stop before a POOL ring at the same pole: the stop's card says it's a pickup too.
      const rank = f => f.layer.id === 'pool-stops' ? 1 : 0;
      const best = hits.map(f => { const p = map.project(f.geometry.coordinates); return { f, d: Math.hypot(p.x - e.point.x, p.y - e.point.y) + rank(f) * 6 }; }).sort((a, b) => a.d - b.d)[0].f;
      // The stop already picked, tapped again: closer in.
      if (best.layer.id.startsWith('stops')) select(best.properties.id, app, true, best.properties.id === selected ? 'closer' : false);
      else if (best.layer.id === 'pool-stops') { if (best.properties.stop >= 0) select(stop(best.properties.stop).id, app, true); else selectPool(best.properties.id, app); }
      else selectU(best.properties.id, app, best.properties.id === uHilite || U.stopById[best.properties.id] === selectedU);
      return;
    }
    // No stop there, but a route's line: that route lit up with its times, where the map is. Where several share the
    // road, the card asks which.
    // A route the timetable splits by time of day (16 AM and PM) is one route here: the half on the road now or next.
    const ris = [...new Map(linesNear(e.point, r).rs.map(ri => [familyKey(ri), ri])).values()].map(ri => focusRoute !== undefined && familyKey(ri) === familyKey(focusRoute) ? focusRoute : familyNow(ri, now()));   // the half up stays up
    const card = col.querySelector('#mapcard'), cardOpen = card.classList.contains('open');
    // A route up on the Map tab, its sheet (or a card over it) open: a tap on nothing puts the card away and leaves the
    // route lit; the next tap puts the route away.
    if (!ris.length && cardOpen && app.route.name === 'map' && focusRoute !== undefined && /^#\/map\/route\//.test(location.hash)) {
      card.classList.remove('open', 'peek');
      if (selectedBus) { selectedBus = null; hiLines = [focusRoute]; applySelection(); routeTimesSoon(focusRoute, now()); }
      return;
    }
    // Another route's line tapped with one up on the Map tab: that one put away first; a tap on the line then picks it.
    // The same beside a wide screen's panel, the route its page there (app.route 'route'): a tablet's tap, wider than a
    // mouse's, caught a road there and opened its stops over the route.
    const routeUp = (app.route.name === 'map' || app.route.name === 'route') && focusRoute !== undefined && /^#\/map\/route\//.test(location.hash);
    if (ris.length && !ris.some(ri => focusRoute !== undefined && familyKey(ri) === familyKey(focusRoute)) && routeUp) {
      card.classList.remove('open', 'peek'); routeAway(); return;
    }
    const sheetUp = !!card.querySelector(':scope > .pagesheet') && cardOpen && /^#\/(stop|usu)\//.test(location.hash);
    selectedBus = null; selectedU = null; select(null, app);
    // The route up, its own line tapped: the whole of it again, its sheet back.
    if (ris.length && focusRoute !== undefined && ris.some(ri => familyKey(ri) === familyKey(focusRoute)) && /^#\/map\/route\//.test(location.hash)) pickRoute(focusRoute, app);
    // A road tapped is a place, as a long press is, however many routes run on it (where several share it, a tap can't
    // say which was meant): its card, its routes first as rows, each opening the whole route (named, where badges alone
    // were a chooser only someone who already knew the system could use), then the stops along that road a short walk
    // off, both sides, nearest first, each with its next bus and where it's going. A road with one route lights it too.
    else if (ris.length) { const { lat, lng } = e.lngLat, at = { lat, lon: lng, label: whereabouts(lat, lng) }; if (!cardTo('#/map/' + atPath(at) + '?road=' + ris.map(ri => encodeURIComponent(D.routes[ri].short)).join(','))) showAt(at, app, now(), null, null, ris); }
    // Only the shuttle's line there: that spot, with its stops a walk off, as a road of Connect's gets.
    else if (map.getLayoutProperty('usu-lines', 'visibility') !== 'none' && map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['usu-lines'] }).length) { const { lat, lng } = e.lngLat, at = { lat, lon: lng, label: whereabouts(lat, lng) }; if (!cardTo('#/map/' + atPath(at))) showAt(at, app, now()); }
    // Nothing there at all: a route picked on the Map tab is put away, as a tap off a stop puts the stop away.
    else if (routeUp) routeAway();
    // At the Center, a route picked from its badge: put away as well, the board back as it was. Nothing picked there,
    // the board is put away for the map itself on a phone: the Map tab, the map where it is, turned north (as its
    // north button). Beside it on a wide screen, the board stays.
    else if (/^#\/hub\/./.test(location.hash)) replaceTo('#/hub');
    else if (/^#\/hub(\?|$)/.test(location.hash) && !wide()) leaveHubKept();
    // A stop's sheet put away by a tap off it, or a card of the map's own: the map in its place (ui.js replaceTo).
    else if (sheetUp) replaceTo('#/map');
    else cardAway();
  };
  for (const id of ['stops', 'stops-lit', 'stops-near']) { map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer'); map.on('mouseleave', id, () => map.getCanvas().style.cursor = ''); }
  // The look changed (the toggle, or the phone's while following it): the basemap follows without a reload.
  let bigFlavor = flavorName;   // its own, as the stop page's small map keeps its
  window.addEventListener('pinshown', () => { applySelection(); if (stopAt) frameStop(stopAt); });   // a stop's alert tapped (stop.js)
  window.addEventListener('themechange', () => { const f = dark() ? 'dark' : 'light'; if (f !== bigFlavor) { bigFlavor = f; ready = false; map.setStyle(style(), { diff: false }); map.once('style.load', () => { ready = true; applyBias(); addUsuImages(); makeCrumbs(map); makeXmarks(map); makePinRing(map); (window.requestIdleCallback || (f => setTimeout(f, 200)))(() => makeArrows(map), { timeout: 2000 }); paperKept = null; labelsHeard = false; searchKey = null; runsKey = null; searchMarks(wantMarks); if (hubOn) { hubOn = false; for (const m of hubMarks.values()) m.marker.remove(); hubMarks.clear(); } loadShapes(); applySelection(); showSat(sat); markNear(nearIds, nearBy); if (spotUp) setSpot(spotShown); /* a spot's disc: the new style's source starts empty, and the pin and card stayed without it */ if (MT.R) { MT.key = null; drawRun(MT); } if (JR) { jrKey = null; window.dispatchEvent(new HashChangeEvent('hashchange')); } }); } });
  wireChrome(app);
  wireGrip(app);
}

/** A route picked on the map itself (a road card's row, or its line tapped with it up): its address, so Back puts it away, and the map
 *  out to the whole of it, as a route opened from elsewhere is. It was lit where the map was: the route's overview
 *  asked for, the rider was left zoomed in on the road they'd tapped. Picked again: the whole of it again, and a
 *  phone's sheet comes back up. */
function pickRoute(ri, app) {
  const h = '#/map/route/' + encodeURIComponent(D.routes[ri].short);
  // Up by its own address, or by its family's ('#/map/route/16', this half the one it opened)
  if ([h, routeHref(ri)].some(h => location.hash === h || location.hash.startsWith(h + '/') || location.hash.startsWith(h + '?'))) {
    // A bus ringed on it (?bus=): the route itself now, the address too, and the bus let go.
    // The view picked (?day=0 or 1) kept, so the route doesn't turn to its other view under the rider.
    if (location.hash.includes('?')) { const v = location.hash.match(/[?&](day=[01])(?!\d)/); location.hash = location.hash.split('?')[0] + (v ? '?' + v[1] : ''); }
    frame(routeBounds(ri), { maxZoom: 15.5, duration: 700 });
    const card = col.querySelector('#mapcard');
    if (!wide() && card.querySelector(':scope > .routesheet')) { card.classList.remove('peek'); card.classList.add('open'); }
    return;
  }
  openTo(h);
}
// ---- a route: the map with the route lit and its times, and its stops in order as the map's card (a phone's) or
// beside it (a wide screen's panel), each with the route's next call there. Once the route page; now the map's.

/** The route's sheet: which way, its last run, its stops still to come today with its buses among them, and where
 *  the bus goes on. `short`/`dir`: the route and way; `at`: the stop it was opened from (a badge), its answer first
 *  and its row marked; `full`: the whole route, done parts and all. Markup, the row to land on, and the title. */
function routeSheet({ short, dir, at, full, bus, every, day, on }, clockNow) {
  const ri = D.routeByShort[short];
  if (ri === undefined) return null;
  // Opened plain (no stop, way, bus or option in its address) while none of its buses is out and it's a while yet,
  // or its next bus is out on another route: its day, the question then 'when does it run?'. The user, of All day:
  // 'so pretty and useful especially for saturday. why is it so buried?'
  const plain = day === null && at === undefined && dir === undefined && !bus && !full && !every && !on;
  if (day || (plain && quietOpen(ri, clockNow))) return routeDaySheet(ri, short, on, clockNow);
  const r = route(ri);
  const dirs = Object.keys(r.stops || {});
  const d = dirs.includes(dir) ? dir : dirs[0];
  const base = '#/map/route/' + encodeURIComponent(short);
  // Each way by where it goes ('to Preston', 'to Transit Center') when that tells them apart; else the feed's words.
  const names = dirs.map(k => { const n = dirName(ri, k); return n && !n.places ? 'to ' + n.text : ''; });
  const apart = dirs.length > 1 && names.every(Boolean) && new Set(names).size === names.length;
  const dirWord = apart ? ' ' + names[dirs.indexOf(d)] : '';   // ' to Preston', for the notes that speak of this way
  // Its ways as one line where they make one (lineOf: an out-and-back out and back, two ways that are one loop once),
  // no way to pick; else the way's own list. Each stop with the way it's on.
  const line = d === undefined ? null : lineOf(ri);
  const stops = line ? line.stops : d === undefined ? [] : routeOrder(ri, d).map(si => ({ si, k: d }));
  const seq = stops.map(x => x.si);
  const outBack = line && !line.same;   // an out-and-back's line
  // A route the timetable lists with no trips in it (a season's route after its season, its row left in the feed, as
  // the Pumpkin Walk's may be after 20 Oct): said so, its name and badge as any route's. Its list threw, with no stop
  // to start it from: 'Something went wrong' beside the map, nothing on a phone's.
  if (!seq.length) {
    const head = html`<div class="head routehead"><div class="rs-name">${badge(ri, 36)}<div class="mid"><span class="name">${routeName(ri, false)}</span>${routeSub(ri) ? html`<span class="sub">${routeSub(ri)}</span>` : ''}</div></div></div>`;
    const body = html`<div class="routesheet"><div class="empty"><p>No trips in ${D.agency.brand}'s timetable for this route right now.</p></div></div>`;
    return { head, body, anchor: null, title: routeTitle(ri), ri };
  }
  const here = at !== undefined ? D.stopById[at] : undefined;   // from a stop's badge: that stop, marked, in view
  // Its row: on a line where the stop is twice (the Transit Center at both ends), the one on the way given. A stop
  // both ways serve (16's in Lewiston and Richmond; a badge on a stop's page gives the way out): the one whose bus
  // comes first, its answer that bus, which way it's going said.
  const twice = outBack && here !== undefined && seq.indexOf(here) !== seq.lastIndexOf(here);
  const soonest = twice ? nextAt(here, 1, clockNow, 8, t => t.r === ri)[0] : null;
  const hereIx = here === undefined ? -1 : (i => i >= 0 ? i : seq.indexOf(here))(stops.findIndex(x => x.si === here && !x.end && (x.k === null || x.k === (soonest ? String(soonest.dir) : d))));
  // Where its buses are, both ways' on a line: a row for each, just before the stop it calls at next on the way it's
  // on; one at a stop (within AT_STOP of it) fills that stop's ring on the line too.
  const buses = rtStale() ? [] : rt.buses.filter(b => b.ri === ri && (line || b.dir === null || String(b.dir) === d));
  // Its next by the feed a stop Connect's notice closes to it (the feed knows no detours): before the next it calls at,
  // as its card has it, on round to the start on a line that comes back to it. The Blue Loop's bus bound for Macey's,
  // closed, had no row on the line, Macey's not listed today.
  const round = seq.length > 1 && seq[0] === seq[seq.length - 1];
  const along = b => {
    const n = nextStopOf(b);
    if (n === undefined) return -1;
    let i = stops.findIndex(x => x.si === n && (x.k === null || b.dir === null || x.k === String(b.dir) || x.turn));
    if (i < 0) i = seq.indexOf(n);
    for (let hops = 0; i >= 0 && hops < seq.length && closedRoutes(seq[i], clockNow.ymd).has(ri); hops++) {
      if (i + 1 < seq.length) i++; else if (round) i = 1; else break;
    }
    return i;
  };
  // A bus at its stop keeps its row (its words, Live, the tap that rings it), only its dot given to the stop's ring.
  const busBefore = new Map(), busAt = new Map(), atStop = new Set();
  for (const b of buses) {
    const i = along(b);
    if (i < 0) continue;
    busBefore.set(i, [...(busBefore.get(i) || []), b]);
    if (distance(b.lat, b.lon, stop(seq[i]).lat, stop(seq[i]).lon) <= AT_STOP) { busAt.set(i, [...(busAt.get(i) || []), b]); atStop.add(b.id); }
  }
  // The way its line starts on and the way it ends on: an out-and-back's out and back; one loop's any (undefined).
  const wayIn = line ? (outBack ? line.ways[0] : undefined) : d, wayOut = line ? (outBack ? line.ways[1] : undefined) : d;
  // Before the first run has left, the morning's word; the evening's once it's near (the first run the last too, a
  // peak route's only one, that says the more).
  const first = firstRunNote(ri, wayIn, clockNow, dirWord), lt = first && lastTripOn(ri, clockNow.ymd, wayOut);
  const last = first && lt && lt.trip !== first.f.trip ? null : lastRun(ri, wayOut, outBack ? routeOrder(ri, wayOut) : seq, clockNow, dirWord);
  const E = seq[seq.length - 1];   // an out-and-back's last stop
  // Each stop with its next call, on its way where the line has two. Late in the day most of a route is done, its
  // next calls tomorrow's: the stops a bus still has to reach today come first, and the whole route, the next day's
  // times and all, is behind a button.
  const wayAt = outBack && dir === line.ways[1] ? stops.findIndex(x => x.turn) : -1;   // a way given: its half's first stop, landed on
  const each = stops.map((x, i) => {
    const si = x.si, bus = (busBefore.get(i) || []).map(b => busRow(b, ri, atStop.has(b.id)));
    const ring = (busAt.get(i) || []).length;   // the line's ring for it: how many buses there
    const o = { si, i, k: x.k, turn: !!x.turn, end: !!x.end, here: i === hereIx, ring, bus };
    // A stop the route's detour skips: say so, rather than the first bus after the detour's end, days off.
    const id = i === wayAt ? 'rs-way' : '';
    if (closedRoutes(si, clockNow.ymd).has(ri)) return { ...o, today: false, closed: true, row: routeRow(si, ri, null, clockNow, { none: 'detour', warn: true, here: o.here, ring, turn: o.turn, id }) };
    if (x.end) return o;   // an out-and-back's last stop: below, once the stops before it are known
    const n = nextAt(si, 1, clockNow, 8, t => t.r === ri && (!outBack || String(t.dir) === x.k))[0];
    return { ...o, n, today: !!n && n.day === 0, row: routeRow(si, ri, n, clockNow, { none: 'not today', here: o.here, ring, turn: o.turn, id }) };
  });
  // An out-and-back's last stop, where its runs end: nobody boards there (the timetable has no time for it), so the
  // drop-off, still to come today while the last open stop before it is; its time the last run's end, the feed's,
  // once it's out. Its bay not named where the line starts there too (it read as another place).
  const z = each[each.length - 1];
  if (z && z.end && !z.closed) {
    const prev = each.slice(0, -1).reverse().find(x => !x.closed);
    z.today = !!prev && prev.today;
    // Else when the run the stop before shows gets in: a rider on the phone asking when the 5:40 from Preston reaches the
    // Center had only a blank here (2026-12-02).
    const pe = prev && prev.n && tripEnd(prev.n.trip);
    const s = stop(z.si), endAt = last && last.out && last.endSi === z.si && last.endAt !== null ? time(last.endAt, 17, true)
      : pe && pe.si === z.si ? time(pe.min, 17) : '';
    z.row = html`<div class="croute endstop${z.here ? ' here' : ''}"${z.here ? html.raw(' id="here"') : ''}><i class="c-ring${z.ring ? ' on' : ''}">${z.ring > 1 ? html`<b>${z.ring}</b>` : ''}</i><span class="c-t">${endAt}</span><span class="c-n">${s.hub ? D.hub.name : heard(z.si)}<small>Ends here · drop-off only${s.hub && z.si !== seq[0] ? ' · ' + s.name : ''}</small></span></div>`;
  }
  const onward = follow(ri, along, buses, clockNow);
  const coming = each.filter(x => x.today);
  const whole = full || !coming.length || coming.length === each.length || (here !== undefined && !coming.some(x => x.here));
  // The whole route, once some of it is done for the day: tonight's stops first, then a break, then the stops whose
  // next bus is the next day's, each part in route order. A stop a detour skips stays with tonight's.
  const split = whole && coming.length > 0 && coming.length < each.length;
  const done = whole && !coming.length && timesOn(seq[0], clockNow.ymd).some(t => t.r === ri);   // ran today, now finished
  const top = split ? each.filter(x => x.today || x.closed) : !whole ? coming : done ? [] : each;
  const rest = split ? each.filter(x => !x.today && !x.closed) : done ? each : [];
  // Its key stops (foldRows) and the stops between folded, a tap to open in place; every stop asked for (?every=1),
  // each its row.
  const rowsOf = !every ? xs => foldRows(xs, ri, seq) : xs => xs.flatMap(x => [...x.bus, x.row]);
  // The last run's final stop, which the timetable leaves out (nobody boards there): where the bus ends its day.
  // An out-and-back's far end isn't an end: the bus turns round there, and on its line the way back follows (a way's
  // own list, where the ways don't make one, links to the other). Its line's own last stop is its last row already.
  const other = !line && dirs.length > 1 ? dirs.find(k => k !== d) : null;
  const endRing = html`<i class="c-ring"></i>`;
  const endRow = last && last.out && last.turnSi !== null && other !== null && (top.length || !whole) ? html`<a class="croute endstop" href="${base}/${other}">${endRing}<span class="c-t">${icon('swap', 16)}</span><span class="c-n">${stop(last.turnSi).name}<small>Turns round here · back${last.endSi !== null && stop(last.endSi).hub ? ' to the ' + D.hub.name : ''} about ${clockText(last.endMin)}</small></span><span class="c-r">${icon('fwd', 18)}</span></a>`
    : last && last.out && last.endSi !== null && !(outBack && last.endSi === E) && (top.length || !whole) ? html`<div class="croute endstop">${endRing}<span class="c-t">${last.endAt !== null ? time(last.endAt, 17, true) : ''}</span><span class="c-n">${stop(last.endSi).hub ? D.hub.name : stop(last.endSi).name}<small>Ends here · drop-off only${stop(last.endSi).hub ? ' · ' + stop(last.endSi).name : ''}</small></span></div>` : '';
  // Before the day's first run, where it starts partway along (6 at 100 North 600 West, not the Transit Center): the
  // list starts where it does, marked, and the stops before it, whose first bus is the run after, come after.
  const k = first && !last ? stops.findIndex(x => x.si === first.f.si && (x.k === null || x.k === wayIn)) : -1, morning = k > 0 && !done;
  const rows = morning ? [html`<div class="endservice firstrun"><span>First run starts here · ${clockText(first.f.min)}</span></div>`, ...rowsOf(each.slice(k)),
      html`<div class="endservice firstrun"><span>Then from ${stop(seq[0]).hub ? 'the ' + D.hub.name : stop(seq[0]).name}</span></div>`, ...rowsOf(each.slice(0, k))]
    : [...rowsOf(top), endRow, ...(rest.length ? [html`<div class="endservice"><span>${halfWord(ri) ? `End of${halfWord(ri)} runs today` : 'End of service today'}</span></div>`, ...rowsOf(rest)] : [])];
  const count = !whole ? `${coming.length} of ${seq.length} stops left` : split ? `${seq.length} stops · tonight's first` : `${seq.length} stops, ${outBack ? 'out and back' : 'in order'}`;
  // The head is what a swiped-down sheet keeps: the route, and which way with how much of it is left.
  const keep = every ? '?every=1' : '';   // a way's chip keeps every stop, asked for
  // A line's address needs no way (one given is kept, its half landed on again); a way's list's does.
  const wayPath = line && dir === undefined ? '' : '/' + d;
  // The key stops' switch keeps the rest of the address: the stop it was opened from, the whole route, the bus.
  const q = (o => { const p = Object.entries(o).filter(([, v]) => v).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&'); return p ? '?' + p : ''; });
  const switchTo = html`<a class="rs-every" href="${base}${at !== undefined ? '/' + d + '/' + encodeURIComponent(at) : wayPath}${q({ all: full ? 1 : 0, every: every ? 0 : 1, bus })}">${every ? 'Key stops' : 'Every stop'}</a>`;
  const chipsRow = html`<div class="rs-ways">${!line && dirs.length > 1 ? dirs.map((k, i) => html`<a class="chip${k === d ? ' on' : ''}" href="${base}/${k}${keep}">${apart ? names[i] : r.dirs[+k] || (k === '0' ? 'Outbound' : 'Return')}</a>`) : ''}<span class="rs-count">${count}${opOf(ri) ? '' : html` · ${switchTo}`}</span></div>`;
  // The route's other half (16 PM from 16 AM), a tap away, with when it next leaves today: one route to a rider. And
  // another operator's route on its road, every stop of it this one's (the Preston commuter on 16's), and on that
  // route's page the route whose road it is: the next bus that way is either.
  // (Of a route split in halves, the half on the road now or next: 16 PM at noon, not 16 AM's 'no more runs today'.)
  // Its road's (data.js corridor): the other half, 'its evening runs'; another operator's run on it, 'its midday run, by
  // PRT'; from that run's own page, the route whose road it is.
  const kin = opOf(ri) ? [...new Set(corridor(ri).filter(x => !opOf(x)).map(x => familyNow(x, clockNow)))] : kinOf(ri);
  // The one running or leaving first, first; each with where its next run leaves from (4:34 PM is 16 PM's from USU, not
  // the Transit Center's). Another operator's has no live word: running now is its timetable's.
  const also = [...family(ri).filter(x => x !== ri), ...kin].map(x => ({ x, n: nextRunOf(x, clockNow) })).sort((a, b) => (a.n ? a.n.day * 1440 + (a.n.now ? -1 : a.n.min) : 1e5) - (b.n ? b.n.day * 1440 + (b.n.now ? -1 : b.n.min) : 1e5)).map(({ x, n }) => {
    const next = n && !n.now && n.day === 0 ? n : null, ran = runsOn(x, clockNow.ymd).length > 0;
    const who = opOf(x) ? `its ${dayPart(x) ? dayPart(x) + ' ' : ''}run by ${opOf(x).short || opOf(x).name}` : family(x).includes(ri) ? `its ${dayPart(x) || 'other'} runs` : routeName(x, false);
    const when = n && n.now ? (opOf(x) ? ' · running now, by its timetable' : ' · on the road now') : next ? ` · next run ${clockText(next.min)} from ${endName(next.si)}` : ran ? ' · no more runs today' : ' · none today';
    return html`<a class="rs-also" href="#/map/route/${encodeURIComponent(D.routes[x].short)}">${badge(x, 22)}<span class="rs-also-t">Also ${who}${when}</span>${icon('fwd', 16)}</a>`;
  });
  const head = html`<div class="head routehead"><div class="rs-name">${badge(ri, 36)}<div class="mid"><span class="name">${routeName(ri, false)}</span>${routeSub(ri) ? html`<span class="sub">${routeSub(ri)}</span>` : ''}</div>${routeViews(short, false)}</div>${also}${chipsRow}</div>`;
  // Alerts folded to their titles: the line on the map already shows where; the words are a tap away.
  const alerts = routeAlerts(ri, clockNow.ymd).map(a => html`<details class="callout alert rs-alert"><summary>${icon('ban', 20)}<b>${a.title}</b><span class="more">More</span></summary><div class="sub">${a.text}${a.url ? html` <a href="${a.url}" target="_blank" rel="noopener">More</a>` : ''}</div></details>`);
  // Come from a stop's badge: the answer for that stop first, so the list below is for those who want the route.
  // (on its way, on an out-and-back's line: the time its row shows; at a stop both ways serve, the sooner, and its way)
  const yours = hereIx >= 0 ? yourStop(ri, here, outBack && !twice && !stops[hereIx].end ? stops[hereIx].k : null, hereIx, seq, along, buses, clockNow, twice && soonest ? names[dirs.indexOf(String(soonest.dir))] : '') : '';
  const ink = dark() ? lift('#' + r.color) : sinkLine('#' + r.color);   // the line's colour, as the map draws it
  // Each way's first and last from its end, above the list (the morning's and evening's notes aren't again): one loop's
  // runs, whichever way the feed calls them, as one. An out-and-back's next run back is its far end's row on the line.
  const lastWays = line && line.same ? [{ k: undefined, si: seq[0], way: '' }] : (line ? line.ways : dirs).map(k => ({ k, si: routeOrder(ri, k)[0], way: apart ? ' ' + names[dirs.indexOf(k)] : '' }));
  const sw = swapsOn(ri, clockNow.ymd);
  // Said once, where it happens: at the foot of the line, the line carried on into the route its bus becomes, that
  // route's stops and times after it, dimmed, in its colour. The user, of the swap said at the top, the foot, in a list
  // under it and on a page of its own: 'we're saying the same thing twice in multiple places for no reason', and 'why
  // not base it more on our route page, with like the continue into the next route at the bottom?'. From the
  // timetable: this route's run under way or next today, and the trip its bus runs after it. A bus on the route says
  // it itself (follow's 'Stay on bus 1173…', which this stands in for); with no more runs today, nothing.
  let swapOut = '';
  if (sw.to !== null) {
    let run = null;
    const seen = new Set();
    for (const si of new Set(seq)) for (const t of timesOn(si, clockNow.ymd)) {
      if (t.r !== ri || seen.has(t.trip)) continue;
      seen.add(t.trip);
      const te = tripEnd(t.trip), st = tripStops(t.trip), end = te ? te.min : st.length ? st[st.length - 1][0] : -1;
      if (end >= clockNow.min && (!run || end < run.end)) run = { ti: t.trip, end };
    }
    const nti = run ? nextTrip(run.ti, clockNow.ymd) : undefined, ntr = nti !== undefined ? tripRoute(nti) : null, ns = ntr ? tripStops(nti) : [];
    // Its stops as the line above has them: the key ones, the rest folded, on a rail in that route's colour; dimmed,
    // being the run after this one.
    const to = D.routes[sw.to], toInk = dark() ? lift('#' + to.color) : sinkLine('#' + to.color), nseq = ns.map(x => x[1]);
    const carry = ntr ? ns.map(([m, si]) => { const n = { min: m, r: sw.to, dir: ntr.dir, si, trip: nti, day: 0, ymd: clockNow.ymd, req: onRequest(si, sw.to, ntr.dir) }; return { si, k: ntr.dir, bus: [], n, row: routeRow(si, sw.to, n, clockNow, { ring: 0 }) }; }) : [];
    // And back: the run after that one this route's again, straight on (the 45 minutes of staysOn), its foot the jog at
    // the top turned round, the other route's rail stepping back into this one's, a tap to the day's runs. The user, of
    // a Saturday's 9 out as the 1 and back: 'it should end with the same little tail that it begins with'. Then the
    // other route's run between is one fold (a second opinion): out, one row, back, as the top comes in. Back on a
    // third route, or out of service, the foot as before: that route's stops, where a rider staying on ends up.
    const n2 = ntr ? nextTrip(nti, clockNow.ymd) : undefined, r2 = n2 !== undefined ? tripRoute(n2) : null, s2 = r2 ? tripStops(n2) : [];
    const back = r2 && s2.length && familyKey(r2.r) === familyKey(ri) && staysOn(nti, n2) ? { r: r2.r, min: s2[0][0], si: s2[0][1] } : null;
    let carryRows;
    if (back && carry.length > 1) {
      const ids = carry.map(x => sw.to + '/' + x.k + '/' + x.si), a = clock(carry[0].n.min), b = clock(carry[carry.length - 1].n.min);
      const span = a.h + (a.ap !== b.ap ? ' ' + a.ap : '') + '–' + b.h + (b.ap ? ' ' + b.ap : '');
      carryRows = html`<details class="rs-fold" data-stops="${ids.join(' ')}"${ids.some(k => openFolds.has(k)) ? html.raw(' open') : ''}><summary class="rs-foldsum"><span>${carry.length} stops · ${span}</span>${icon('down', 16)}</summary>${carry.map(x => x.row)}</details>`;
    } else carryRows = foldRows(carry, sw.to, nseq);
    // Where it's back from, only somewhere the list doesn't start (the 9's is the Transit Center, its first row).
    const home = back && !(back.si === seq[0] || (stop(back.si).hub && stop(seq[0]).hub)) ? ` from ${endName(back.si)}` : '';
    const backRow = back ? html`<a class="section onward jog jog-back"${html.raw(` style="--rc:${ink};--rc2:${toInk}"`)} href="#/map/route/${encodeURIComponent(short)}?day=1"><span>Back on ${routeName(back.r)} at ${clockText(back.min)}${home}</span>${badge(back.r, 24)}</a>` : '';
    // The seam drawn as the bus runs it (the user's block-strip mockup): this route's rail carried on down through the
    // line that says it, a step sideways, and on in the next route's colour; the step stands in for the swap icon.
    swapOut = ntr && ntr.r === sw.to && ns.length && staysOn(run.ti, nti)
      ? html`<div class="section onward jog"${html.raw(` style="--rc:${ink};--rc2:${toInk}"`)}><span>This bus becomes ${routeName(sw.to)} at ${clockText(ns[0][0])}</span>${html.raw(routeBadgeLink(sw.to, ns[0][1], 24, ntr.dir))}</div>
        <div class="list rs-list line rs-carry${back ? ' into' : ''}"${html.raw(` style="--rc:${toInk}"`)}>${carryRows}</div>${backRow}`
      : '';   // its last run today, or none left: nothing becomes anything
  }
  // Its next bus still out on another route, by the feed: the jog in at the top, in place of the note or 'ran this route'.
  const jog = buses.length ? '' : jogIn(ri, clockNow, ink);
  const body = html`<div class="routesheet">${alerts}${opOf(ri) ? '' : daysOffNote(clockNow)}${yours}${opNote(ri, clockNow)}${keptOn(ri) ? html`<div class="rs-op"><span class="muted">These times are from an old timetable (${keptDay(ri)}) and may be off.</span></div>` : ''}${line ? '' : routeEnds(ri, dirs, d, clockNow)}${routeLast(ri, lastWays, clockNow)}${jog || onward.now || (buses.length ? '' : busyNote(ri, clockNow))}<div class="list rs-list line${!onward.later && swapOut ? ' into' : ''}${jog ? ' from' : ''}"${html.raw(` style="--rc:${ink}"`)}>${rows}</div>${onward.later || swapOut}
    ${!whole ? html`<div class="rs-all"><a class="btn btn-secondary btn-block" href="${base}${wayPath}?all=1${keep ? '&every=1' : ''}">The whole route · all ${seq.length} stops</a></div>` : ''}</div>`;
  // Opened from a stop, the list lands on that stop; for a bus (its row, its card's route link), on the bus; for a way
  // of a line (an old address, '/15/1'), on its half. Else at the top: the stops still to come start there.
  const anchor = here !== undefined ? 'here' : bus && buses.some(b => b.id === bus) ? busAnchor(bus) : wayAt >= 0 ? 'rs-way' : null;
  return { head, body, anchor, title: routeTitle(ri), ri };
}
/** Under a route's name on its page: its half of the day where the timetable splits it ('Morning runs', 16 AM's), and
 *  where it goes. */
function routeSub(ri) {
  const half = isHalf(ri) && dayPart(ri) ? dayPart(ri).replace(/^./, c => c.toUpperCase()) + ' runs' : '';
  return [half, (D.routes[ri].desc || '').replace(/^.*? - /, '').replace(/,\s*/g, ' · ')].filter(Boolean).join(' · ');
}
/** A route page's title: 'Route 16 · morning runs' for a half. */
const routeTitle = ri => routeName(ri, false) + (isHalf(ri) && dayPart(ri) ? ' · ' + dayPart(ri) + ' runs' : '');
/** ' morning', for a half's notes: 'Today's last morning run…'. */
const halfWord = ri => isHalf(ri) && dayPart(ri) ? ' ' + dayPart(ri) : '';

// A route's stops are drawn as a line (the Pumpkin Walk's page, 15 Oct; tried on the Blue Loop and Route 15 first): a
// rail in the route's colour, a ring at each stop, a bus a dot on it between the stops it's between or the ring of the
// stop it's at filled; above them the next run back from the far end and each way's first or last from its end.
/** A route's ways as one line, where they make one: an out-and-back (15 out to Richmond and back; 11, 12, 16 AM and PM
 *  too), one way starting where the other ends, drawn out to the far end and back, the far end once (turn) and the last
 *  stop marked (end); or two ways that are one loop, the same stops in the same order but for the return to where it
 *  starts (1, 2, 5, 7 and 8: the feed calls a weekday's runs one way and a Saturday's the other), drawn once. Its stops
 *  in order, each with the way it's on (null: either). Null where the ways are anything else: each its own list, as
 *  before. From the timetable alone. */
function lineOf(ri) {
  const dirs = Object.keys(D.routes[ri].stops || {});
  if (dirs.length !== 2) return null;
  const [P, Q] = dirs.map(k => routeOrder(ri, k));
  if (!P.length || !Q.length) return null;
  // A way's return to where it starts left off (to another of the Center's bays, 9 to 30 m off, on 1, 2, 5, 7 and 8).
  const home = (x, y) => x === y || (stop(x).hub && stop(y).hub) || distance(stop(x).lat, stop(x).lon, stop(y).lat, stop(y).lon) <= AT_STOP;
  const once = s => s.length > 1 && home(s[s.length - 1], s[0]) ? s.slice(0, -1) : s;
  if (once(P).join() === once(Q).join()) { const s = once(P.length >= Q.length ? P : Q); return { same: true, ways: dirs, stops: s.map(si => ({ si, k: null })) }; }
  // Out first: the way starting where the other ends; where each does, the way its runs start on, the way whose every
  // trip carries on from the other's being the way back (data.js carriesOn: Connect's from the Transit Center and back
  // to it; the Preston commuter's from Preston, round at the Transit Center, and home); failing that, the one from the hub.
  const pq = P[P.length - 1] === Q[0], qp = Q[Q.length - 1] === P[0];
  if (!pq && !qp) return null;
  const back = pq && qp ? dirs.find(k => carriesOn(ri, k) && !carriesOn(ri, dirs.find(j => j !== k))) : undefined;
  const [a, b] = back !== undefined ? [dirs.find(k => k !== back), back] : pq && (!qp || stop(P[0]).hub || !stop(Q[0]).hub) ? dirs : [dirs[1], dirs[0]];
  const A = routeOrder(ri, a), B = routeOrder(ri, b);
  // Its far end somewhere else: two loops round opposite ways from one bay meet at their ends too, and don't turn there.
  // (A bus that does turn round at the hub, its runs starting at the far end, does: the blocks say so.)
  if (B[0] === A[0] || (stop(B[0]).hub && back === undefined)) return null;
  const stops = [...A.slice(0, -1).map(si => ({ si, k: a })), { si: B[0], k: b, turn: true }, ...B.slice(1).map(si => ({ si, k: b }))];
  if (B.length > 1) stops[stops.length - 1].end = true;
  return { same: false, ways: [a, b], stops };
}
/** Another operator's route (opOf: Pocatello Regional Transit's Preston / Logan Commuter), said plainly: whose bus it
 *  is, what it costs, that its times are its timetable's (no feed has it), and the timetable itself and their phone. */
function opNote(ri, clockNow) {
  const op = opOf(ri);
  if (!op) return '';
  // A weekday it runs, but one of its operator's holidays (its own calendar's: not Connect's): said, or its times read
  // as tomorrow's for no reason.
  const off = D.exceptions.some(([d, sid, type]) => d === clockNow.ymd && sid === op.service && type === 2);
  const tt = op.timetable ? html`<a href="${op.timetable}" target="_blank" rel="noopener">Timetable${/\.pdf$/i.test(op.timetable) ? ' (PDF)' : ''}</a>` : '';
  const tel = op.phone ? html`<a href="tel:${op.phone.replace(/[^\d+]/g, '')}">${op.phone}</a>` : '';
  return html`<div class="rs-op">${off ? html`<span class="warnmark">No bus today: a ${op.short || op.name} holiday.</span>` : ''}<span><b>Not a ${D.agency.brand} bus.</b>${op.fare ? ' ' + op.fare + '.' : ''}</span><span class="muted">No live times: every time is Scheduled.</span>${tt || tel ? html`<span>${tt}${tt && tel ? ' · ' : ''}${tel}</span>` : ''}</div>`;
}
/** The next run back from the far end, large, as the Pumpkin Walk's stops are: two ways that don't make one line
 *  (lineOf), the other way's from its first stop, which this way's list can't show without a tap on its chip.
 *  Inside the half hour the minutes, further off the clock time. */
function routeEnds(ri, dirs, d, clockNow) {
  const here0 = routeOrder(ri, d)[0];
  const cols = dirs.filter(k => k !== d).map(k => {
    const si = routeOrder(ri, k)[0];
    // Both ways from one stop: no way back to say.
    if (si === undefined || si === here0) return '';
    const n0 = nextAt(si, 1, clockNow, 8, t => t.r === ri && String(t.dir) === String(k))[0], n = n0 && lively(n0);
    const left = n && n.day === 0 ? minsTo(n, clockNow) : null, c = n && clock(n.min);
    const big = !n ? '–' : left !== null && left <= 30 ? (isDue(n, clockNow) ? 'NOW' : html`${left}<small>MIN</small>`) : html`${c.h}<small>${c.ap}</small>`;
    const when = left !== null && left <= 30 ? clockText(n.min) : !n || n.day === 0 ? '' : n.day === 1 ? 'tomorrow' : dayName(n.ymd);
    const sub = !n ? 'None today' : [headsign(n), when].filter(Boolean).join(' · ');
    return html`<a class="re-col" href="#/stop/${stop(si).id}"><span class="re-k">The way back · from ${endName(si)}</span><span class="re-n${n && n.live ? ' est' : ''}">${big}</span><span class="re-s">${sub}</span></a>`;
  }).filter(Boolean);
  return cols.length ? html`<div class="re-ends">${cols}</div>` : '';
}
/** A route's end as said there: the Transit Center, else its town (Richmond, not '112 West Main St'), else the stop by
 *  the name its row shows (Richard's Hall, not '1071 East 700 North'). */
function endName(si) {
  const s = stop(si), town = (s.town || '').replace(/,\s*[A-Z][a-z]+$/, '');
  return s.hub ? 'the ' + D.hub.name : town && town !== D.hub.town ? town : heardName(si).name;
}
/** Each way's first or last bus from its end (its list's first stop), as a line of words: before the day's first, when
 *  it leaves and the last; through the day, the last and how long till it (the last a rider can catch, not its drop-off
 *  at the far end); once it's gone, said so, greyed. Not where its last trip starts: a loop's are cut wherever the feed
 *  cuts them ('Last leaves 55 North Main', the Blue Loop's). `ways`: each { k, si, way }, its way (undefined: any), its
 *  end and its words (' to Richmond', where the ways have names). */
function routeLast(ri, ways, clockNow) {
  const ymd = clockNow.ymd, t = clockNow.min;
  const hm = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`;
  const lines = ways.map(({ k, si, way }) => {
    const ts = si === undefined ? [] : timesOn(si, ymd).filter(x => x.r === ri && (k === undefined || String(x.dir) === String(k))).map(x => x.min);
    if (!ts.length) return '';
    const first = Math.min(...ts), last = Math.max(...ts), from = endName(si), hw = halfWord(ri);   // ' morning': 16 AM's last isn't the day's
    // A route that runs once a day (the Preston commuter): no first and last, its one run.
    if (first === last) return t <= last ? html`<span>Today's only run${way} leaves ${from} at <b>${clockText(first)}</b>${t === last ? ' · now' : ''}</span>` : html`<span class="gone">Today's only run${way} left ${from} at ${clockText(last)}</span>`;
    if (t < first) return html`<span>First${hw ? hw + ' run' : ''}${way} leaves ${from} at <b>${clockText(first)}</b> · last ${clockText(last)}</span>`;
    if (t <= last) return html`<span>Last${hw ? hw + ' run' : ''}${way} leaves ${from} at <b>${clockText(last)}</b> · ${last === t ? 'now' : 'in ' + hm(last - t)}</span>`;
    return html`<span class="gone">Last${hw ? hw + ' run' : ''}${way} left ${from} at ${clockText(last)}</span>`;
  }).filter(Boolean);
  return lines.length ? html`<div class="re-last">${lines}</div>` : '';
}
/** The stops on a route where it meets others for a change: three or more other routes there (16 AM and PM one
 *  route), at the start or end of a stretch they share (where the set of them changes from the stop before or after),
 *  so the stretch of Main the 5, 16 and Green Loop run beside the Blue Loop is its two ends, not its every stop. */
function changes(ri, seq) {
  const fam = x => D.routes[x].short.split(' ')[0], own = fam(ri);
  const sets = seq.map(si => [...new Set(stop(si).routes.map(fam).filter(f => f !== own))].sort().join(','));
  const out = new Set();
  seq.forEach((si, i) => { const n = sets[i] ? sets[i].split(',').length : 0; if (n >= 3 && (sets[i] !== sets[i - 1] || sets[i] !== sets[i + 1])) out.add(si); });
  return out;
}
/** A route's key stops, drawn as a line: its ends, its timed stops (where its buses hold: the timetable's own), its
 *  changes (changes), the Transit Center, the rider's stop, a stop a bus is at or
 *  a detour skips, where an out-and-back turns round, and each part's first and last; the stops between folded, a count and their times, a tap to open in
 *  place (kept open through the minute's redraws and the buses' moves: openFolds). A bus between two folded stops
 *  keeps its row, between two folds. From the timetable alone, nothing picked by hand. */
const openFolds = new Set();   // route/way/stop of each stop in a fold the rider opened: open again whatever fold it's in
// Kept on the tap itself (a key's Enter is a click too), before the fold opens: kept on its 'toggle', a redraw in
// between drew it closed, and the toggle that drawing set off forgot it.
document.addEventListener('click', e => {
  const sum = e.target instanceof Element && e.target.closest('details.rs-fold > summary');
  if (!sum) return;
  const f = sum.parentElement, opening = !f.open;
  for (const k of f.dataset.stops.split(' ')) opening ? openFolds.add(k) : openFolds.delete(k);
}, true);
function foldRows(xs, ri, seq) {
  const change = changes(ri, seq);
  // Its far end: the stop farthest from where it starts, so a fold doesn't hide the way round (the Blue Loop's run
  // south to the Riverwoods was one fold between two stops on Main 300 m apart; 3, 6 and 9 go round too, unnamed).
  const s0 = stop(seq[0]), far = seq.reduce((a, si) => distance(s0.lat, s0.lon, stop(si).lat, stop(si).lon) > distance(s0.lat, s0.lon, stop(a).lat, stop(a).lon) ? si : a, seq[0]);
  // Another operator's route lists only its timetable's stops (a town each, on the Preston commuter): none folded.
  const key = (x, i) => !!opOf(ri) || i === 0 || i === xs.length - 1 || x.si === seq[0] || x.si === seq[seq.length - 1] || x.si === far || timed(x.si, ri) || stop(x.si).hub
    || change.has(x.si) || x.here || x.closed || x.turn || x.end || x.ring;
  const out = [];
  let held = [];
  const fold = () => {
    if (held.length === 1) out.push(held[0].row);
    else if (held.length > 1) {
      // Remembered by its stops, not its first: a bus coming to that stop, or its row splitting the fold, closed it.
      // Each by its way too, a stop on a line both ways (16's along Main) its own on each.
      const ids = held.map(x => ri + '/' + x.k + '/' + x.si), open = ids.some(k => openFolds.has(k));
      // Its times first to last in route order; where they don't run on (a bus just past its first stop, that one's
      // next the trip after), from the soonest. From the first, the Blue Loop's fold past 1300 North Main was 'from
      // 10:51', the next bus but one: the one due there at 10:32 to 10:37 hidden in it (2026-10-27).
      const ts = held.map(x => x.n && x.n.day === 0 ? lively(x.n).min : null), z = ts[ts.length - 1];
      const up = ts.every((t, k) => t !== null && (!k || t >= ts[k - 1])), b = up ? clock(z) : null;
      const soon = ts.filter(t => t !== null), a = up ? clock(ts[0]) : soon.length ? clock(Math.min(...soon)) : null;
      const ab = held.some(x => x.n && x.n.day === 0 && lively(x.n).live) ? '' : aboutMark(ri, held[0].si);   // a loop's timetable minutes: about (none where the feed has one)
      const span = !a ? '' : ' · ' + (!up ? 'from ' + ab + a.h + (a.ap ? ' ' + a.ap : '') : a.h === b.h ? ab + a.h + (a.ap ? ' ' + a.ap : '') : ab + a.h + (a.ap !== b.ap ? ' ' + a.ap : '') + '–' + b.h + (b.ap ? ' ' + b.ap : ''));
      out.push(html`<details class="rs-fold" data-stops="${ids.join(' ')}"${open ? html.raw(' open') : ''}><summary class="rs-foldsum"><span>${held.length} stops${span}</span>${icon('down', 16)}</summary>${held.map(x => x.row)}</details>`);
    }
    held = [];
  };
  xs.forEach((x, i) => {
    if (x.bus.length) { fold(); out.push(...x.bus); }
    if (key(x, i)) { fold(); out.push(x.row); } else held.push(x);
  });
  fold();
  return out;
}

/** One stop on a route's list: the route's next call there, the stop with the other routes that call (a change)
 *  under it, and how long, with whose minute it is. A tap opens the stop. */
function routeRow(si, ri, next0, clockNow, opts = {}) {
  const s = stop(si), t = next0 ? lively(next0) : null;
  const town = s.town && s.town !== 'Logan' ? html`<span class="town">, ${s.town}</span>` : '';
  const others = s.routes.filter(x => x !== ri);
  const rel = !t ? html`<span class="${opts.warn ? 'warnmark' : ''}">${opts.none}</span>` : loopArrival(t) ? '' : relative(t, clockNow);
  // Whose minute it is, as the stop page says it: a live estimate with the timetable's struck above it and Live (or
  // Estimated, from the bus's place); a timetable time, Scheduled.
  const mark = !t ? '' : t.live ? liveMark(t.live.est ? 'Estimated' : 'Live') : sched(t);
  const tp = timed(si, ri);
  const ring = opts.ring === null || opts.ring === undefined ? '' : html`<i class="c-ring${opts.ring ? ' on' : ''}">${opts.ring > 1 ? html`<b>${opts.ring}</b>` : ''}</i>`;
  // An out-and-back's far end (opts.turn): the bus turns round there, under its name. Where it goes then is the rows
  // after it and the end's last run above the list: said here too, it wrapped to four lines on a phone.
  const turn = opts.turn ? html`<small class="c-turn">${icon('swap', 14)}Turns round here</small>` : '';
  const id = opts.here ? 'here' : opts.id;
  return html`<a class="croute${opts.here ? ' here' : ''}${tp ? ' tp' : ''}"${id ? html.raw(` id="${id}"`) : ''} href="#/stop/${s.id}">${ring}<span class="c-t">${!t ? '—' : when(t, 17)}</span><span class="c-n">${heard(si, s.town && s.town !== 'Logan' ? ', ' + s.town : '')}${tp ? timedMark(ri) : ''}${turn}${others.length ? html`<span class="c-b">${badges(others, 20)}</span>` : ''}</span><span class="c-r"><span>${rel}</span>${mark}</span></a>`;
}

// ---- staying on the bus. A bus swaps routes at the Transit Center all day (9 and 1 on a Saturday): its next
// trip is where a rider who stays on goes. Ahead of the Transit Center those stops are dimmed, still to come; once
// the bus is past it they're what it's doing, and bright.

/** The trip a bus runs next: the feed's word when it has given the bus its next trip (a dispatcher's swap), else
 *  the timetable's block. */
function nextOf(b, ti, clockNow) {
  const vid = b.id.slice(2), nowS = Date.now() / 1000, cur = rt.trips[b.trip];
  // After this trip ends: the feed can keep the bus's last trip listed a while (the 3 it just finished, on an 8).
  const after = Math.max(nowS - 60, cur && cur.last ? cur.last.time - 60 : 0);
  let best = null;
  for (const [id, u] of Object.entries(rt.trips)) {
    if (id === b.trip || String(u.v) !== vid || !u.first || u.first.time < after) continue;
    if (!best || u.first.time < best.time) best = { id, time: u.first.time };
  }
  const i = best ? (tripNamed(best.id) ?? -1) : -1;
  return i >= 0 ? i : nextTrip(ti, clockNow.ymd);
}

/** A trip's stops from `from` on, as rows with their times, the feed's where it has them. */
function tripRows(ti, from, clockNow, dim) {
  const tr = tripRoute(ti);
  return tripStops(ti).slice(from).map(([m, si]) => {
    const row = routeRow(si, tr.r, { min: m, r: tr.r, dir: tr.dir, si, trip: ti, day: 0, ymd: clockNow.ymd, req: onRequest(si, tr.r, tr.dir) }, clockNow);
    return dim ? html`<div class="later">${row}</div>` : row;
  });
}

/** A route's two views, its stops and its day (strip.js routeDay), a pair of links by its name as the Center's are. */
const routeViews = (short, day) => html`<div class="seg rs-views" role="group" aria-label="View"><a href="#/map/route/${encodeURIComponent(short)}?day=0"${html.raw(day ? '' : ' aria-current="page"')}>Stops</a><a href="#/map/route/${encodeURIComponent(short)}?day=1"${html.raw(day ? ' aria-current="page"' : '')}>All day</a></div>`;
/** A route's page on its day view: its head as ever, which day, and its buses down the day (strip.js routeDay). */
function routeDaySheet(ri, short, on, clockNow) {
  const { days, pick, today, clk } = dayPick(clockNow, on);
  const row = dayRow(days, pick, d => '#/map/route/' + encodeURIComponent(short) + '?day=1&on=' + d.k);
  const head = html`<div class="head routehead"><div class="rs-name">${badge(ri, 36)}<div class="mid"><span class="name">${routeName(ri, false)}</span>${routeSub(ri) ? html`<span class="sub">${routeSub(ri)}</span>` : ''}</div>${routeViews(short, true)}</div></div>`;
  const s = pick.off ? '' : routeDay(ri, clk, today);
  const none = pick.off ? html`<div class="tcl-note"><b>No buses</b> · ${offDayWords(pick.ymd)}</div>` : !s ? html`<div class="tcl-note"><b>No buses</b></div>` : '';
  return { head, body: html`<div class="routesheet rs-dayview">${today && !pick.off ? busyNote(ri, clockNow, true) : ''}${row}${pick.note && !pick.off ? html`<p class="ds-note">${pick.note}</p>` : ''}${s}${none}</div>`, anchor: null, title: routeTitle(ri), ri, day: true };
}
/** Where this route's bus is while it runs another route between its own runs (a Saturday's 9 out as the 1), and when
 *  it's back: the question with no 9 on the map. The user's block-strip mockup's line, 'On Route 1 now ... Back on the
 *  9 at 1:00 PM'. From the timetable, said so, and only where nothing live says it: none of this route's runs under way,
 *  and the run before its next one, its bus's, another route's (not its own other half, 16 AM's and PM's) and on now.
 *  No 'by' a stop: the timetable's place isn't a sighting. No 'back at': the next run's time is the list's first row,
 *  right under it (a second opinion). Not where the feed has that bus: a sighting isn't the timetable's. */
/** Whether a route opened plain opens on its day: decided once an opening (an address, till it changes), so it doesn't
 *  turn over under the rider when a bus pulls out. Not while one of its buses is out or a run is under way; not with no
 *  more runs today (its stops say tomorrow's first); else when its next bus is out on another route, or its next run is
 *  half an hour off or more (a Saturday's gap, the morning before its first), not an hourly route's minutes at the Center. */
let quietPick = null;
addEventListener('hashchange', () => { quietPick = null; });
function quietOpen(ri, clockNow) {
  if (quietPick && quietPick.hash === location.hash && quietPick.ri === ri) return quietPick.day;
  let day = false;
  if (!opOf(ri) && !(!rtStale() && rt.buses.some(b => b.ri === ri))) {
    const at = min => ({ min, day: 0 }), runs = runsOn(ri, clockNow.ymd);
    const endOf = ti => { const te = tripEnd(ti), st = tripStops(ti); return te ? te.min : st.length ? st[st.length - 1][0] : -1; };
    const next = runs.find(x => !isDue(at(x.min), clockNow));
    day = !!next && !runs.some(x => isDue(at(x.min), clockNow) && !isGone(at(endOf(x.trip)), clockNow))
      && (minsTo(at(next.min), clockNow) >= 30 || !!busyNote(ri, clockNow));
  }
  quietPick = { hash: location.hash, ri, day };
  return day;
}

/** This route's next run, none of its runs under way, and the feed's bus for it: the bus the feed has down for that
 *  run (a dispatcher's swap), else the one on the run before it. `b` only when the feed sees it out on another route. */
function nextOut(ri, clockNow) {
  if (opOf(ri)) return null;
  const ymd = clockNow.ymd, at = min => ({ min, day: 0 });
  const endOf = ti => { const te = tripEnd(ti), st = tripStops(ti); return te ? te.min : st.length ? st[st.length - 1][0] : -1; };
  const runs = runsOn(ri, ymd);
  if (runs.some(x => isDue(at(x.min), clockNow) && !isGone(at(endOf(x.trip)), clockNow))) return null;
  const next = runs.find(x => !isDue(at(x.min), clockNow));
  if (!next) return null;
  const p = prevTrip(next.trip, ymd), u = rt.trips[D.trips[next.trip]];
  let b = rtStale() ? null : rt.buses.find(x => u && u.v !== undefined && x.id.slice(2) === String(u.v)) || (p !== undefined ? rt.buses.find(x => x.trip === D.trips[p]) : null);
  if (b && (b.ri === undefined || b.ri === null || familyKey(b.ri) === familyKey(ri))) return { next, p, b: null, own: true };
  return { next, p, b, endOf, at };
}

/** On the stops, where this route's next bus is still out on another route, by the feed: the line coming in at the top
 *  in that route's colour, a step sideways into this route's, as the jog at the foot goes on out of it. The user, of
 *  Route 8's page with its bus still on the 3: 'i'd like a jog at the top of this when it's still route 3', 'smaller,
 *  just saying which route it's on, not too much more'. A tap to the bus on that route's map. */
function jogIn(ri, clockNow, ink) {
  const o = nextOut(ri, clockNow);
  if (!o || !o.b) return '';
  const b = o.b, r = D.routes[b.ri], from = dark() ? lift('#' + r.color) : sinkLine('#' + r.color);
  return html`<a class="section onward jog jog-in"${html.raw(` style="--rc:${ink};--rc2:${from}"`)} href="#/map/route/${encodeURIComponent(r.short)}?bus=${encodeURIComponent(b.id)}"><span>On ${routeName(b.ri)} now · bus ${b.label}</span><span class="livetag"><i></i>Live</span>${badge(b.ri, 24)}</a>`;
}

function busyNote(ri, clockNow, onDay = false) {
  const o = nextOut(ri, clockNow);
  if (!o || o.own) return '';
  const { next, p, b, endOf, at } = o, ymd = clockNow.ymd;
  // When it's back, on All day only: on the stops it's the list's first row, right under it (a second opinion).
  const back = onDay ? ` · ${routeName(ri)} again at ${clockText(next.min)}` : '';
  // Seen out on another route, it's said where it is as a stop's rows say a bus still on its run before ('by North
  // Walmart': its next stop, or at it), never a stop it's passed; the bus's number last. The user: 'i just want hints at
  // where the bus is and why it's not on a route when people check'.
  if (b) {
    const si = nextStopOf(b), to = si !== undefined ? stop(si) : null;
    const where = !to ? '' : ` · ${distance(b.lat, b.lon, to.lat, to.lon) <= AT_STOP ? 'at' : 'by'} ${to.hub ? 'the ' + D.hub.name : heardName(si).name}`;
    return html`<a class="re-last rs-busy live" href="#/map/route/${encodeURIComponent(D.routes[b.ri].short)}?bus=${encodeURIComponent(b.id)}">${badge(b.ri, 24)}<span class="rs-busy-t">Its next bus is on ${routeName(b.ri)} now${where}${back} · bus ${b.label}</span><span class="livetag"><i></i>Live</span></a>`;
  }
  const pr = p !== undefined ? tripRoute(p) : null;
  if (!pr || familyKey(pr.r) === familyKey(ri) || !staysOn(p, next.trip)) return '';
  const first = tripStops(runOf(p, ymd)[0])[0];
  if (!first || !isDue(at(first[0]), clockNow) || isGone(at(endOf(p)), clockNow)) return '';
  return html`<div class="re-last rs-busy"><span>Its next bus is on ${routeName(pr.r)} now, by the timetable${back}.</span>${html.raw(routeBadgeLink(pr.r, first[1], 24, pr.dir))}</div>`;
}

/** `later`: the next trip of the bus furthest along this route, dimmed, under the list. `now`: a bus that ran this
 *  route and is past the Transit Center on its next one, bright, at the top: where it's going now. */
function follow(ri, along, buses, clockNow) {   // along: a bus's place on the route's list, -1 off it
  const out = {};
  const lead = buses.filter(b => along(b) >= 0).sort((a, b) => along(b) - along(a))[0];
  if (lead) {
    const ti = (tripNamed(lead.trip) ?? -1), nti = ti >= 0 ? nextOf(lead, ti, clockNow) : undefined, tr = nti !== undefined && tripRoute(nti);
    // Only a bus that goes straight on as another route: the user, of 'stay on bus 16 from the am and it will become the
    // pm bus': 'this is nonsense. there's hours gaps between. and the bus goes out of service'. Its next run starting
    // more than 45 minutes after this one ends (the run sheet's rule, stopwide.js), or the other half of its own route
    // (16 AM to 16 PM, one route to a rider), isn't offered.
    const st = tr ? tripStops(nti) : null, te = ti >= 0 ? tripEnd(ti) : null, end = te ? te.min : ti >= 0 ? tripStops(ti).slice(-1)[0][0] : null;
    if (tr && tr.r !== ri && familyKey(tr.r) !== familyKey(ri) && end !== null && st.length && st[0][0] - end <= 45) {
      out.later = html`<div class="section onward">${icon('swap', 16)}<span>Stay on bus ${lead.label}: it becomes ${routeName(tr.r)} at ${clockText(st[0][0])}</span>${html.raw(routeBadgeLink(tr.r, st[0][1], 24, tr.dir))}</div>
        <div class="list rs-list">${tripRows(nti, 0, clockNow, true)}</div>`;
    }
  }
  // A bus off this route now, whose trip before was this route's and not long done.
  for (const b of rtStale() ? [] : rt.buses) {
    if (b.ri === ri) continue;
    const ti = (tripNamed(b.trip) ?? -1), pti = ti >= 0 ? prevTrip(ti, clockNow.ymd) : undefined, pr = pti !== undefined && tripRoute(pti);
    if (!pr || pr.r !== ri) continue;
    const ps = tripStops(pti);
    if (!ps.length || clockNow.min - ps[ps.length - 1][0] > 60) continue;
    const st = tripStops(ti), k = st.findIndex(([, si]) => si === nextStopOf(b));
    if (k < 0) continue;
    out.now = html`<div class="section onward">${icon('swap', 16)}<span>Bus ${b.label} ran this route and is now ${routeName(b.ri)}</span>${html.raw(routeBadgeLink(b.ri, st[k][1], 24))}</div>
      <div class="list rs-list">${busRow(b, b.ri)}${tripRows(ti, k, clockNow, false)}</div>`;
    break;
  }
  return out;
}

/** The stop a rider came from: this route's next bus there (on way `k`, where given), and which bus it is and how far
 *  off; or that it's done there for the day, and when it's back. `h`: its place on the route's list of stops `seq`;
 *  `along`: a bus's; `way`: which way that bus is going ('to Preston'), at a stop both ways serve. */
function yourStop(ri, si, k, h, seq, along, buses, clockNow, way = '') {
  const s = stop(si), name = halfWord(ri) ? halfWord(ri).slice(1) + ' runs' : routeName(ri, false);   // 'No more Blue Loop here', 'No more morning runs here'
  const closed = closedRoutes(si, clockNow.ymd).has(ri);
  const t = closed ? null : nextAt(si, 1, clockNow, 8, x => x.r === ri && (k === null || String(x.dir) === k))[0];
  let line, sub = '';
  if (closed) line = html`<span class="rel warnmark">Not served today · detour</span>`;
  else if (!t) line = html`<span class="rel">Nothing scheduled in the next week</span>`;
  else if (t.day > 0) {
    // A half done for the day here, its other half still to call: that, not tomorrow's (16 AM's page at noon).
    const o = isHalf(ri) ? nextAt(si, 1, clockNow, 1, x => family(ri).includes(x.r) && x.r !== ri && (k === null || String(x.dir) === k))[0] : null;
    line = html`<span class="rel">No more ${name} here today · ${o ? `${dayPart(o.r)} runs from ${clockText(o.min)}` : `next ${t.day === 1 ? 'tomorrow' : dayName(t.ymd)} ${aboutMark(t.r, t.si)}${clockText(t.min)}`}</span>`;
  }
  else {
    const lt = lively(t);
    line = html`${badge(ri, 20)}${when(lt, 22)}<span class="rel">${relative(lt, clockNow)}</span>${lt.live ? liveMark(lt.live.est ? 'Estimated' : 'Live') : sched(lt)}`;
    // Which bus: the one on that trip. How far: stops from where it calls next to here, round the loop for a loop; the
    // one it's at (within AT_STOP) not counted, so at this one it's here (home.js comingLine says the same); nor one
    // Connect's notice closes to it, as its card leaves it out.
    const b = buses.find(x => x.trip === D.trips[t.trip]);
    if (b) {
      const i = along(b), len = seq.length;
      const at = i >= 0 && distance(b.lat, b.lon, stop(seq[i]).lat, stop(seq[i]).lon) <= AT_STOP;
      let away = null;
      if (i >= 0) {
        away = at && i === h ? 0 : 1;
        for (let p = i; p !== h; p = (p + 1) % len) if (!(p === i && at) && !closedRoutes(seq[p], clockNow.ymd).has(ri)) away++;
      }
      sub = `Bus ${b.label}${away === null ? '' : away === 0 ? ' · here' : ` · ${away} ${away === 1 ? 'stop' : 'stops'} away`}`;
    }
    if (way) sub = [way[0].toUpperCase() + way.slice(1), sub].filter(Boolean).join(' · ');   // 'To Preston · Bus 1124 · 3 stops away'
  }
  return html`<a class="twin blueprint yourstop" href="#/stop/${s.id}">${corners()}<span style="color:var(--color-accent-700)">${icon('pin', 22)}</span>
    <div class="mid"><span class="eyebrow">Your stop</span><span class="name">${heard(si)}</span><div class="when">${line}</div>${sub ? html`<span class="rel">${sub}</span>` : ''}</div>
    <span class="muted">${icon('fwd', 20)}</span></a>`;
}

const busAnchor = id => 'bus-' + String(id).replace(/[^\w-]/g, '');   // a bus's row, for the list to open on
/** A bus on the route, as a row between the stop it last passed and the one it calls at next. A tap rings it on
 *  the map, the sheet left as it is. */
function busRow(b, ri, at = false) {
  // Waiting at the Transit Center a bus is never early: it leaves on time or late.
  const dl = busDelay(b), atHub = D.stops[nextStopOf(b)]?.hub;
  const words = dl !== null && !isLoop(ri) && !keptOn(ri) && !(atHub && dl < 2) ? lateWords(dl) : '';
  // Which of the route's buses it is, first, as dispatch says it: '15(2) · Bus 4006'. The user: 'on route view clicking
  // different buses i'd like to be able to see 15 1, 2, or 3'; on a wide screen a click lands here, not on the bus's card.
  const nth = busNth(b);
  return html`<a class="busrow${at ? ' at' : ''}" id="${busAnchor(b.id)}" data-ring="${b.id}" href="#/map/route/${encodeURIComponent(D.routes[ri].short)}?bus=${encodeURIComponent(b.id)}"><i style="background:#${D.routes[ri].color}"></i><span>${nth ? html`<b>${busName(b.ri, nth.n)}</b> · ` : ''}Bus ${b.label}${words ? ' · ' + words : ''}</span><span class="livetag"><i></i>Live</span>${icon('map', 16)}<span class="muted busrow-go">${icon('fwd', 18)}</span></a>`;
}

/** Today's last run this way, while it's still to come or on the road: when and where it leaves, where and about
 *  when it ends. An out-and-back (15's to Preston and back) is one run of two timetable trips, so the note says the
 *  bus comes back, not that it ends at the far end; and each way has its own last run, the other way's list its own. */
/** A way's runs today (`d` undefined: every way's), each trip once with where and when it starts, in order: found once
 *  per route, way and day. */
const runsCache = new Map();
function runsOn(ri, ymd, d) {
  const k = ri + ':' + ymd + ':' + d;
  if (!runsCache.has(k)) {
    const out = [], done = new Set();
    for (const si of new Set(Object.values(D.routes[ri].stops || {}).flat())) for (const t of timesOn(si, ymd)) {
      if (t.r !== ri || (d !== undefined && String(t.dir) !== String(d)) || done.has(t.trip)) continue;
      done.add(t.trip);
      const st = tripStops(t.trip);
      if (st.length) out.push({ trip: t.trip, min: st[0][0], si: st[0][1] });
    }
    runsCache.set(k, out.sort((a, b) => a.min - b.min));
  }
  return runsCache.get(k);
}
/** Where a run leaves from, as the notes say it: 'Preston ', 'the Transit Center '; a loop's '' (it starts wherever the
 *  feed cuts its trip). */
function runFrom(ri, si) {
  if (isLoop(ri)) return '';
  const s0 = stop(si), town = (s0.town || '').replace(/,\s*[A-Z][a-z]+$/, '');
  return (s0.hub ? 'the ' + D.hub.name : town && town !== D.hub.town ? town : s0.name) + ' ';
}
/** Before the day's first run has left: when and where it does. Morning's word, where the evening's is the last run's. */
function firstRunNote(ri, d, clockNow, dirWord) {
  const f = runsOn(ri, clockNow.ymd, d)[0];
  if (!f) return null;
  // Left by the feed's word, not the clock's: a bus out early is gone from its first stop, a late one not yet.
  const row = timesOn(f.si, clockNow.ymd).find(t => t.trip === f.trip), t = row ? lively({ ...row, day: 0, ymd: clockNow.ymd }) : { min: f.min };
  if (t.gone || t.min < clockNow.min) return null;
  return { f: { ...f, min: t.min }, note: html`<div class="notice lastrun-note">${icon('sun', 16)}<span>Today's first${halfWord(ri)} run${dirWord} leaves ${runFrom(ri, f.si)}at <b>${clockText(t.min)}</b>.</span></div>` };
}
function lastRun(ri, d, seq, clockNow, dirWord) {
  const lt = lastTripOn(ri, clockNow.ymd, d);
  if (!lt) return null;
  // Said once it's near: out already, or one of the way's next two runs to leave (an hourly route's from two hours
  // before, a half-hourly one's from one). All day long it was last night's word still up at dawn.
  if (lt.start[0] > clockNow.min && runsOn(ri, clockNow.ymd, d).filter(x => x.min > clockNow.min).length > 2) return null;
  const t = { min: lt.start[0], si: lt.start[1], r: ri, dir: lt.dir, h: lt.h, trip: lt.trip };
  const run = runOf(t.trip, clockNow.ymd), lastTi = run[run.length - 1], onward = run.slice(run.indexOf(t.trip) + 1);
  const stops = tripStops(lastTi);
  // How late: the bus's own, once it's out (on any trip of the run); before that, the feed's word on its leaving.
  const bus = rtStale() ? null : rt.buses.find(b => run.includes((tripNamed(b.trip) ?? -1)));
  const u = bus && rt.trips[bus.trip], p = predict({ ...t, day: 0 });
  const delay = u && u.lastDelay !== null ? u.lastDelay : p && !p.gone ? p.delay || 0 : 0;
  const te = tripEnd(lastTi), turn = onward.length ? tripEnd(t.trip) : null;
  const endMin = (te ? te.min : stops[stops.length - 1][0]) + delay;
  const re = runEnd(t.trip), partial = !onward.length && re && re.partial && re.end !== null;
  // Where the run ends: the feed's final stop for the bus's trip, with its time, once the bus is on the run's last
  // trip; else the last trip's end; else a partial run's end; else the stop that follows its last one on the route.
  let endSi = null, endAt = null;
  const fin = u && u.ti === lastTi && u.stops.find(x => x[1] === u.end);
  if (fin && D.stopById[fin[0]] !== undefined) { endSi = D.stopById[fin[0]]; endAt = now(new Date(fin[2] * 1000)).min; }
  else if (te) endSi = te.si;
  else if (partial) endSi = re.end;
  else { const k = seq.indexOf(stops[stops.length - 1][1]); if (k >= 0) endSi = k + 1 < seq.length ? seq[k + 1] : isLoop(ri) ? seq[0] : null; }
  if ((endAt ?? endMin) < clockNow.min) return null;   // done for the day, its final stop reached: the times below are the next day's
  const place = si => stop(si).hub ? 'the ' + D.hub.name : stop(si).name;
  // 'leaves Preston at', 'leaves the Transit Center at'; a loop's trip starts wherever the feed cuts it, so just 'leaves at'.
  const town = si => (stop(si).town || '').replace(/,\s*[A-Z][a-z]+$/, ''), s0 = stop(t.si);
  const from = isLoop(ri) ? '' : (s0.hub ? 'the ' + D.hub.name : town(t.si) && town(t.si) !== D.hub.town ? town(t.si) : s0.name) + ' ';
  const ends = endSi !== null ? place(endSi) : 'its last stop', about = ' about ' + clockText(endAt ?? endMin);
  const far = turn ? (town(turn.si) && town(turn.si) !== D.hub.town ? town(turn.si) : stop(turn.si).name) : '';
  const where = partial ? html`only part of the route, ending at <b>${stop(re.end).name}</b>${about}`
    : onward.length ? html`out to ${far} and back, ending at ${ends}${about}` : html`the whole route, ending at ${ends}${about}`;
  const lv = lively({ ...t, day: 0 });   // by the feed's word: a late last run is still to leave, as its own row says
  const lead = !isGone(lv, clockNow) ? html`Today's last${halfWord(ri)} run${dirWord} leaves ${from}at <b>${clockText(lv.min)}</b> and runs ${where}.`
    : html`Today's last${halfWord(ri)} run${dirWord} left ${from}at ${clockText(t.min)}${bus ? html` and is on the road now, bus ${bus.label}` : ''}. It runs ${where}.`;
  return { note: html`<div class="notice lastrun-note">${icon('moon', 16)}<span>${lead}</span></div>`, out: t.min <= clockNow.min, endSi, endAt, endMin: endAt ?? endMin, turnSi: turn ? turn.si : null };
}

/** The route's sheet as a phone's map card: drawn afresh for a new route or way, redrawn in place for the minute and
 *  the feed, so its scroll and its size stay where the rider left them. */
let sheetKey = null;
function sheetCard(o, clockNow) {
  const s = routeSheet(o, clockNow), card = col.querySelector('#mapcard');
  if (!s) return;
  const key = [o.short, o.dir, o.at, o.full, o.day, o.on].join('|'), again = sheetKey === key && !!card.querySelector(':scope > .routesheet');
  const markup = html`<div class="grip"></div>${s.head}${s.body}`.s;
  if (again) morph(card, markup);
  else { card.innerHTML = markup; card.scrollTop = 0; card.classList.remove('peek'); sheetKey = key; }
  card.classList.remove('hidden');
  card.classList.add('open');
  // As the Center's board and a stop's (sheetPlace): resting at its head and first stops, one scroll over the map.
  if (!again) { sheetFolded = false; sheetPlace(card); }
  mountStrip(card);   // its day view: the box as tall as the room the card rests with, opened at now
  // Opened for a bus on it: its row brought up to the sheet's resting edge, the sheet rising over the map to show it.
  if (!again && s.anchor && s.anchor !== 'here') { const a = card.querySelector('#' + s.anchor); if (a) card.scrollTop = Math.max(0, a.getBoundingClientRect().top - (card.getBoundingClientRect().top + parseFloat(card.style.getPropertyValue('--hub-room') || 0)) - 60); }
}
/** The route's page beside the map on a wide screen: the same sheet, in the panel. */
export function routePage(o, clockNow) {
  const s = routeSheet(o, clockNow);
  if (!s) return { html: html`<div class="backbar"><a class="btn btn-ghost" href="#/">${icon('back', 22)}Stops</a></div><div class="empty"><h2>No such route</h2></div>`, title: 'Route' };
  // Back by the history only to a page of the app's own (each entry knows the one before it, main.js): history.length
  // counts the pages before the app too, and a route opened from a link elsewhere went back out of the app.
  return { html: html`<div class="backbar"><a class="btn btn-ghost" href="#/" onclick="if(history.state&&history.state.prev){history.back();return false}">${icon('back', 22)}Back</a></div><div class="routepage">${s.head}${s.body}</div>`.s,
    title: s.title, key: 'route' + o.short + '/' + (o.dir || '') + (o.at || '') + (o.full ? '*' : '') + (o.day ? '~' + (o.on || '') : ''), keepScroll: true, anchor: s.anchor, anchorBlock: 'center', mount: el => mountStrip(el) };
}
/** A bus from a route's list, ringed on the map and the map eased to it; the sheet stays. One not placed yet is
 *  ringed when it appears. */
let ringed = null, wantRing = null;
/** The ringed bus let go: the route as it is, its times the route's, not that bus's. */
function unring() {
  ringed = null;
  for (const m of busMarkers.values()) m.el.classList.toggle('on', selectedBus === m.id);
  applySelection();
  if (focusRoute !== undefined) routeTimesSoon(focusRoute, now());
}
function ringBus(id) {
  const m = busMarkers.get(id);
  if (!m) { wantRing = id; return; }
  wantRing = null; ringed = id;
  applySelection();   // its way on from where it is, the route stepped back behind it, as a bus picked on the map
  if (focusRoute !== undefined) routeTimesSoon(focusRoute, now());   // and the route's times, that bus's
  const ll = m.marker.getLngLat();
  frame([ll.lng, ll.lat], { duration: 500 });
}
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-ring]');
  if (!a || !map) return;
  e.preventDefault(); ringBus(a.dataset.ring);
});

/** Swiping the card down closes it, and swiping it up opens the stop's page, from anywhere on the card: the
 *  gesture is claimed on the first move only when the card can't scroll that way any further (at its top for
 *  down, at its end for up) and the finger is heading that way, so scrolling and taps work as before. The grip
 *  also drags with a mouse. The browser's pull-to-refresh never sees any of it. */
/** The peek's height: the grip and the head, whatever the stop's name and routes take. */
function fitPeek(card) {
  // The directions minimised (swiped down from where they open): down to their head, where to, the map the rest.
  const gh = card.querySelector(':scope > .gohead');
  if (gh && card.dataset.min) { const h = gh.querySelector('.head') || gh; card.style.setProperty('--peek', Math.round(h.getBoundingClientRect().bottom - card.getBoundingClientRect().top + card.scrollTop + 4) + 'px'); return; }
  // The directions: down to the last way, every one there to tap between, the way picked drawn in the map above;
  // never more than 60% of it. (Down to the way picked, the ways after it were a swipe up away each time.)
  const rows = card.querySelectorAll('.gohead .jrow'), last = rows[rows.length - 1];
  if (last) { card.style.setProperty('--peek', Math.min(last.getBoundingClientRect().bottom - card.getBoundingClientRect().top + card.scrollTop + 1, 0.6 * map.getContainer().clientHeight) + 'px'); return; }
  // No way by bus: down to the answer ('No bus goes there', how far, what does go), not its head alone (66 px, the answer
  // a swipe up out of sight).
  const starts = card.querySelectorAll('.gonone .farstarts .row'), none = starts[starts.length - 1] || card.querySelector('.gonone .empty');   // down to the last start, when there's a list of them
  if (none) { card.style.setProperty('--peek', Math.min(none.getBoundingClientRect().bottom - card.getBoundingClientRect().top + card.scrollTop + 8, (starts.length ? 0.75 : 0.6) * map.getContainer().clientHeight) + 'px'); return; }   // the starts are the answer, the map above has only the two ends: more room for them
  // A detour's: its head (the routes) and the first one's lead, the notice's title and what it closes, or how many
  // buses went round and what they skipped; never more than half the map.
  const lead = card.querySelector(':scope > .detourcard > .ditem:first-child'), lp = lead && [...lead.children].filter(x => x.tagName !== 'SPAN')[1];
  if (lead) { const last = lp || lead; card.style.setProperty('--peek', Math.round(Math.min(last.getBoundingClientRect().bottom - card.getBoundingClientRect().top + card.scrollTop + 12, 0.5 * map.getContainer().clientHeight)) + 'px'); return; }
  // Down to the bottom of its head, wherever the head sits (a stop's page has its Back row above it). A spot's or a
  // road's head has its routes in it, never more than 40% of the map: at the Center, fourteen, and swiped down the
  // card grew past the screen.
  const h = card.querySelector('.head'), rr = h && h.querySelector(':scope > .roadroutes');
  if (h) card.style.setProperty('--peek', Math.round(Math.min(h.getBoundingClientRect().bottom - card.getBoundingClientRect().top + card.scrollTop + 2, (rr ? 0.4 : 0.6) * map.getContainer().clientHeight)) + 'px');
}
function wireGrip(app) {
  const card = col.querySelector('#mapcard');
  // A route's sheet swiped away puts the route away with it, as a tap on nothing does.
  // The Center's board swiped away is the board put away: the Center stays, the map as the rider has it.
  const close = () => { if (card.querySelector(':scope > .hubsheet') && /^#\/hub/.test(location.hash)) {
      card.classList.remove('open', 'peek');
      // A route picked on it goes with the board: its badge lit and the rest dimmed, with nothing to say why, read as
      // stuck. The address in place, so Back doesn't pick it again.
      if (hubBay !== null) { hubBay = null; hubKey = null; history.replaceState(history.state, '', '#/hub'); shownHash = '#/hub'; hubBadges(); }
      return; }
    // Swiped away is a dismiss, as Back is (ui.js closeTo); a tap off them puts them away in place.
    if (card.querySelector(':scope > .routesheet') && /^#\/map\/route\//.test(location.hash)) { card.classList.remove('open', 'peek'); closeTo('#/map'); return; }
    if (card.querySelector(':scope > .journeysheet') && JR) { card.classList.remove('open', 'peek'); delete card.dataset.min; backToWays(); return; }
    // No way by bus: out of the directions, as a way's are. Hidden only, the next redraw (the minute, the feed) put it back.
    if (card.querySelector(':scope > .gonone')) { card.classList.remove('open', 'peek'); delete card.dataset.min; if (history.state && history.state.prev) history.back(); else closeTo('#/map'); return; }
    if (card.querySelector(':scope > .pagesheet') && /^#\/(stop|usu)\//.test(location.hash)) { card.classList.remove('open', 'peek'); closeTo('#/map'); return; }   // a stop's sheet put away: Back to the map it came from
    selectedBus = null; selectedU = null; select(null, app);
    // A long press's 'Change directions' put away: the directions' own card again, the one it was put over. (It came
    // back only with the next redraw that wasn't the feed's, if any.)
    if (swapUp && swapUp === location.hash.split('?')[0]) { swapUp = null; window.dispatchEvent(new HashChangeEvent('hashchange')); return; }
    cardAway(closeTo); };
  // The card's own Open button (the card itself is .open too): a place's page. A spot's card has none: its first
  // button is directions, and a swipe up is no ask for those.
  // Only a page of the app's own: POOL's first button is its booking app, and a swipe up went off to the app store.
  const pageHref = () => { const a = card.querySelector(':scope > .open a'), h = a && a.getAttribute('href'); return h && h.startsWith('#/') && !/^#\/go\//.test(h) ? h : null; };
  // Swiped down, the card shrinks to its head (the stop's name and routes) and the map shows through; swiped down
  // again it goes. Up, or a tap on the head, opens it out. The size chosen stays for the next stop tapped.
  const peeked = () => card.classList.contains('peek');
  // The Center's board scrolls as one page over the map (sheetPlace), none of this: nor is it put away, as gone, only
  // leaving the Center brought it back.
  // A stop's page on a phone the same (boardCard): its own scroll, folded to its head by a swipe down; folded, one
  // more puts it away, as a stop is something looked at and let go, where the Center is a place the rider's at.
  const board = () => boardCard(card) && (!card.querySelector(':scope > .hubsheet') || /^#\/hub/.test(location.hash));
  // (not the Pumpkin Walk's: its card is the tab's own view, as the Center's board is; put away, the next redraw put it back)
  const stopBoard = () => board() && !card.querySelector(':scope > .hubsheet') && !card.querySelector(':scope > .pagesheet > .pk-page');   // a stop's or a route's: folded, a swipe down puts it away
  // Between its two sizes the card only ever slides: its height changes in one go, before or after the slide, with
  // the transform holding its top edge where it was, so nothing bounces. A short transition for the settle only,
  // then none, so a tap elsewhere still shows its card at once.
  const slide = (fromY, toY, then) => {
    card.style.transition = 'none'; card.style.transform = `translateY(${fromY}px)`;
    card.getBoundingClientRect();   // the start is laid out before the transition begins
    card.style.transition = 'transform .25s ease'; card.style.transform = `translateY(${toY}px)`;
    let done = false;
    const finish = () => { if (done) return; done = true; card.style.transition = 'none'; then && then(); card.style.transform = ''; card.getBoundingClientRect(); card.style.transition = ''; };
    card.addEventListener('transitionend', finish, { once: true }); setTimeout(finish, 320);
  };
  // Down to the peek: the head slides to where it will rest, then the card is cut to it.
  // A way's card at its new size: the way framed again in what it leaves (after the slide's settle).
  const refitWay = () => { if (card.querySelector(':scope > .journeysheet')) setTimeout(() => frameWay(400), 340); else if (card.querySelector(':scope > .gonone')) setTimeout(() => frameNone(400), 340); };
  // The directions' card has a third size: from where it opens (its ways, or the stops to go from), a swipe down is
  // down to its head, where to, and the map has the screen; one more leaves the directions. It went straight from where
  // it opened, and a 'no way by bus' card came back with the next redraw.
  const dirs = () => !!card.querySelector(':scope > .gohead');
  const minned = () => !!card.dataset.min;
  // Down to the head: the slide first at the height it has, then the card cut to it (as toPeek).
  const toMin = (dy = 0) => { const h0 = card.offsetHeight, old = card.style.getPropertyValue('--peek'); card.dataset.min = '1'; fitPeek(card); const h1 = parseFloat(card.style.getPropertyValue('--peek')) || h0; card.style.setProperty('--peek', old); slide(dy, Math.max(0, h0 - h1), () => { card.style.setProperty('--peek', h1 + 'px'); card.scrollTop = 0; }); refitWay(); };
  // Back up to where it opens: it grows first, held down where the head was, then slides up (as toFull).
  const fromMin = (dy = 0) => { const h0 = card.offsetHeight; delete card.dataset.min; fitPeek(card); const h1 = card.offsetHeight; slide(h1 - h0 + dy, 0); refitWay(); };
  const toPeek = (dy = 0) => { const full = card.offsetHeight; fitPeek(card); const peekH = parseFloat(card.style.getPropertyValue('--peek')) || full; slide(dy, Math.max(0, full - peekH), () => { card.classList.add('peek'); card.scrollTop = 0; }); refitWay(); };
  // Up to the whole card: it grows first, held down where the peek was, then slides up.
  const toFull = (dy = 0) => { const peekH = card.offsetHeight; card.classList.remove('peek'); const full = card.offsetHeight; slide(full - peekH + dy, 0); refitWay(); };
  // Off the map: the card's own transform (its closed state) with a transition on it.
  // The finger's offset goes with it: left on the card, the next card opened (a stop, the routes on a road) came up
  // that far short, its last rows under the tabs.
  const away = () => { card.style.transition = 'transform .25s ease'; card.style.transform = ''; close(); setTimeout(() => { card.style.transition = ''; }, 300); };
  let y0 = null, x0 = 0, t0 = 0, claimed = false;
  const settle = (dy, dt) => {
    const far = Math.abs(dy) > 70 || (Math.abs(dy) > 24 && Math.abs(dy) / Math.max(dt, 1) > 0.5);   // far enough, or a flick
    const at = claimed === 'down' ? Math.max(0, dy) : Math.max(-24, Math.min(0, dy / 4));   // where the finger left it
    if (!far) { slide(at, 0); return; }
    // A stop's sheet opens part way (down to its next two buses): a swipe down from there is down to its head, the map
    // to the finger; the next one puts it away.
    const tall = !!card.dataset.tall && !!card.querySelector(':scope > .pagesheet');
    if (claimed === 'down') { if (peeked() && board()) slide(at, 0); else if (peeked() && dirs() && !minned()) toMin(at); else if (peeked() && !tall) away(); else { delete card.dataset.tall; toPeek(at); } }
    else if (peeked() && minned()) fromMin(at);
    else if (peeked()) { delete card.dataset.tall; toFull(at); }
    else { slide(at, 0); const href = pageHref(); if (href) location.hash = href; }   // the page slides up over the map
  };
  card.addEventListener('click', e => {
    // A way's row is a tap on that way, not on the card: it opened the card out, and the way picked was framed in the
    // sliver of map left above it.
    // The way already picked, tapped again: its legs, the card opened out and brought to them.
    if (e.target.closest('.jrow.picked')) {
      if (peeked()) { delete card.dataset.tall; card.classList.remove('peek'); }
      // Up to its legs, as far as the card scrolls; where that stops part way down the way's own row, at its top.
      const legs = card.querySelector(':scope > .journeysheet'), row = card.querySelector('.jrow.picked');
      if (legs) {
        let top = Math.min(legs.offsetTop - 8, card.scrollHeight - card.clientHeight);
        const rt = row ? row.offsetTop : -1;
        if (row && top > rt && top < rt + row.offsetHeight) top = rt;
        card.scrollTop = top;
      }
      requestAnimationFrame(() => frameWay(400));   // the whole way again, in what the card leaves
      return;
    }
    if (e.target.closest('a, button, [data-go]')) return;
    if (board()) { if (sheetFolded) sheetFold(false); return; }   // folded, a tap on it opens it
    if (peeked() && minned()) fromMin();
    else if (peeked()) { delete card.dataset.tall; toFull(); }
    else if (e.target.closest('.grip')) toPeek();
  });
  // A mouse's wheel or a trackpad (a desktop window narrow enough for a phone's layout): scrolled on a card down to
  // its head, the card opens out, as a swipe up does; it had nothing to scroll, so did nothing. Opened, it scrolls.
  // Opened and at its top, a fresh scroll up (not the tail of the one that brought it there) is down to its head again,
  // as a swipe down is: there was no way back but the grip.
  let wheelAt = 0, wheelLast = -1e9, pullOn = false, pull = 0, pullAbs = 0;
  card.addEventListener('wheel', e => {
    const gap = e.timeStamp - wheelLast, fresh = gap > 300; wheelLast = e.timeStamp;
    if (e.ctrlKey) return;
    if (board()) {
      // Folded, a scroll down opens it. At its top, a pull up folds it: a new one, not the tail of the scroll that
      // brought it there. A trackpad's tail runs on for a second, dying away, and a rider's next pull began inside it:
      // waiting for a quiet gap, only the first fold ever came. A pull after a pause, or one gathering speed, is new.
      if (sheetFolded) { if (e.deltaY > 0) { e.preventDefault(); sheetFold(false); } return; }
      const abs = Math.abs(e.deltaY);
      if (e.deltaY >= 0 || card.scrollTop > 0) { pullOn = false; pull = 0; pullAbs = abs; return; }
      if (gap > 250 || abs > pullAbs * 1.3 + 1) pullOn = true;
      pullAbs = abs;
      if (!pullOn) return;
      e.preventDefault();
      pull += abs;
      if (pull > 40) { pullOn = false; pull = 0; sheetFold(true); }
      return;
    }
    if (!peeked() && e.deltaY < 0 && card.scrollTop <= 0 && fresh && card.classList.contains('open') && !wide()) { e.preventDefault(); wheelAt = e.timeStamp; toPeek(); return; }
    if (peeked() && dirs() && !minned() && e.deltaY < 0 && card.scrollTop <= 0 && fresh && !wide()) { e.preventDefault(); wheelAt = e.timeStamp; toMin(); return; }
    if (!peeked() || e.deltaY <= 0) return;
    e.preventDefault();
    if (e.timeStamp - wheelAt < 400) return;   // one opening for one flick
    wheelAt = e.timeStamp; if (minned()) { fromMin(); return; } delete card.dataset.tall; toFull();
  }, { passive: false });
  // The board: a swipe down begun at its top folds it, one up opens it again (its own scroll does the rest).
  let bY = null, bTop = false;
  card.addEventListener('touchstart', e => { if (board() && e.touches.length === 1) { bY = e.touches[0].clientY; bTop = card.scrollTop <= 0; } else bY = null; }, { passive: true });
  card.addEventListener('touchend', e => {
    if (bY === null || !board()) return;
    const dy = (e.changedTouches[0] ? e.changedTouches[0].clientY : bY) - bY;
    bY = null;
    if (!sheetFolded && bTop && dy > 60) sheetFold(true);
    else if (sheetFolded && dy < -40) sheetFold(false);
    else if (sheetFolded && dy > 60 && stopBoard()) away();
  });
  card.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = e.timeStamp; claimed = false;
  }, { passive: true });
  card.addEventListener('touchmove', e => {
    if (y0 === null || e.touches.length !== 1) return;
    if (board()) { y0 = null; return; }   // its own scroll
    const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    if (!claimed) {
      const down = dy > 0 && card.scrollTop <= 0;
      const up = dy < 0 && ((peeked() && !board()) || (card.scrollTop + card.clientHeight >= card.scrollHeight - 1 && !!pageHref()));
      if ((!down && !up) || Math.abs(dx) > Math.abs(dy)) { y0 = null; return; }   // the browser's: a scroll, or a tap
      claimed = down ? 'down' : 'up'; card.style.transition = 'none';
    }
    e.preventDefault();
    // Down, the card follows the finger away. Up, it only gives a little, a nudge that says the page is coming: the
    // page itself rises over the map on letting go, so the card never lifts off the bottom and leaves a gap.
    card.style.transform = claimed === 'down' ? `translateY(${Math.max(0, dy)}px)` : `translateY(${Math.max(-24, Math.min(0, dy / 4))}px)`;
  }, { passive: false });
  const touchEnd = e => {
    if (y0 === null) return;
    const dy = (e.changedTouches[0] ? e.changedTouches[0].clientY : y0) - y0;
    y0 = null;
    if (claimed) settle(dy, e.timeStamp - t0);
  };
  card.addEventListener('touchend', touchEnd); card.addEventListener('touchcancel', touchEnd);
  // A way's card: a swipe across is the next way or the one before, its arrows too; All ways goes back to the list.
  let sx = null, sy = 0;
  card.addEventListener('touchstart', e => { sx = e.touches.length === 1 && card.querySelector(':scope > .journeysheet') ? e.touches[0].clientX : null; sy = e.touches[0] ? e.touches[0].clientY : 0; }, { passive: true });
  card.addEventListener('touchend', e => {
    if (sx === null || !e.changedTouches[0]) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) stepWay(dx < 0 ? 1 : -1);
  });
  card.addEventListener('click', e => {
    const g = e.target.closest('[data-go]'), bk = e.target.closest('[data-back]'), a = e.target.closest('a[href^="#"]');
    // A road's route, caught by the card, not by each row: a handler set on the row when the card was drawn went with
    // the row if it was drawn again, and the tap did nothing.
    const rr = e.target.closest('.roadroute[data-ri]');
    if (rr) pickRoute(+rr.dataset.ri, app);
    else if (g) asPage(g.dataset.go);
    else if (bk) { e.preventDefault(); backToWays(); }
    // A card's link to the address already up (a bus's Open route, on its route): nothing to change to, so the tap
    // did nothing. It's shown again instead: the route's sheet back, the bus ringed.
    else if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); shownHash = null; window.dispatchEvent(new HashChangeEvent('hashchange')); }
  });
  // a mouse drags the grip
  let my0 = null;
  card.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' || !e.target.closest('.grip') || board()) return;
    my0 = e.clientY; t0 = e.timeStamp; claimed = 'down'; card.setPointerCapture(e.pointerId); card.style.transition = 'none'; e.preventDefault();
  });
  card.addEventListener('pointermove', e => { if (my0 === null) return; card.style.transform = `translateY(${Math.max(0, e.clientY - my0)}px)`; });
  const mouseEnd = e => { if (my0 === null) return; const dy = e.clientY - my0; my0 = null; settle(dy, e.timeStamp - t0); };
  card.addEventListener('pointerup', mouseEnd); card.addEventListener('pointercancel', mouseEnd);
}

/** The satellite toggle, a map control beside the zoom buttons; the choice is kept on the phone. */
/** Imagery slides in under the basemap's labels: everything drawn before its first symbol layer is covered.
 *  The layer exists only while it's on; a hidden raster layer in the initial style left the basemap unpainted. */
function showSat(on) {
  if (!map || !ready) return;
  if (!on) { if (map.getLayer('sat')) map.removeLayer('sat'); if (map.getSource('sat')) map.removeSource('sat'); return; }
  if (map.getLayer('sat')) return;
  if (!map.getSource('sat')) map.addSource('sat', { type: 'raster', tiles: SAT.tiles, tileSize: 256, maxzoom: SAT.maxzoom, bounds: TILES.bounds, attribution: SAT.attribution });
  const first = map.getStyle().layers.find(l => l.type === 'symbol');
  map.addLayer({ id: 'sat', type: 'raster', source: 'sat' }, first && first.id);
}

/** Near me nearest the bottom right corner on a phone; on a wide screen, where the stop card sits bottom right, one
 *  stack top right. Zoom buttons only for a mouse: fingers pinch. */
const WIDE = matchMedia(WIDE_MQ);
let ctrls = [];
function placeControls() {
  for (const c of ctrls) map.removeControl(c);
  const nav = new maplibregl.NavigationControl({ showCompass: false }), near = nearControl(), sat = satControl(), north = northControl();
  const credit = new maplibregl.AttributionControl({ compact: true });
  // Bottom corners stack upward in the order added, top corners downward. The map credit keeps its own corner:
  // bottom left on a phone, under the buttons' corner on a wide screen, so it never sits in a stack of buttons.
  // A wide screen's whole town in a button, where a phone has its Map tab tapped again (the header's links only open
  // their pages). At the Center the bays come by zooming in; the Bays and Streets pair went 2026-11-18.
  const town = WIDE.matches ? [townControl()] : [];
  ctrls = coarse() ? [credit, near, ...town, sat, north] : WIDE.matches ? [credit, near, ...town, nav, sat, north] : [credit, nav, near, sat, north];
  // A phone's compass under the search bar, top right: in the bottom corner the Center's board covered it, and there,
  // always shown, it's how the bays are turned round and back.
  for (const c of ctrls) map.addControl(c, c === credit ? (WIDE.matches ? 'bottom-right' : 'bottom-left') : WIDE.matches || c === north ? 'top-right' : c === nav ? 'bottom-left' : 'bottom-right');
}

/** North: a button that appears once the map is turned, and turns it back. */
function northControl() {
  return {
    onAdd(m) {
      const el = document.createElement('div'); el.className = 'maplibregl-ctrl maplibregl-ctrl-group northctl';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'northbtn';
      b.innerHTML = icon('compass', 20).s;
      // On the Center, always there: the bays turned between south up (as its benches face, the way it opens) and north
      // up, and the turn kept for next time; a desktop has no turn of the fingers to find. Elsewhere, north again.
      const atHub = () => /^#\/hub/.test(location.hash);
      // At the Center: north up and south up (as its benches face), one to the other; east or west is the fingers' alone.
      // It went a quarter turn a press, round by east and west, three presses from south to north.
      b.onclick = () => {
        if (!atHub()) { m.resetNorth({ duration: 400 }); return; }
        const a = ((m.getBearing() % 360) + 360) % 360, q = Math.abs(a - 180) < 90 ? 0 : 180;   // facing south-ish: north; else south
        pref('hub-bearing', String(q > 180 ? q - 360 : q));
        // Beside a wide screen's board with the bays not in view, turned where it is, not flown to them (the Center's
        // link leaves the map alone); noted as the Center's move, so leaving puts the map back north up.
        if (wide() && !hubOn) {
          if (!hubTurned) { beforeHub = { center: m.getCenter(), zoom: m.getZoom() }; hubTurned = true; northDue = false; }
          m.rotateTo(q, { duration: 500 }); return;
        }
        frame(hubBounds(), { ...hubFit(), duration: 500 });
      };
      const UP = { 0: 'North up', 90: 'East up', 180: 'South up, as the benches face', 270: 'West up' };
      const sync = () => {
        const a = m.getBearing(), hub = atHub(), q = (Math.round(a / 90) * 90 + 360) % 360;
        const say = hub ? (Math.abs(((a - q + 540) % 360) - 180) < 2 ? UP[q] : 'Turned') : 'Point north';
        el.classList.toggle('on', hub || Math.abs(a) > 0.5); b.querySelector('svg').style.transform = `rotate(${-a}deg)`;
        if (b.title !== say) { b.title = say; b.setAttribute('aria-label', say); }
      };
      m.on('rotate', sync); m.on('rotateend', sync); addEventListener('hashchange', sync); sync();
      this.off = () => { m.off('rotate', sync); m.off('rotateend', sync); removeEventListener('hashchange', sync); };
      el.appendChild(b); this.el = el; return el;
    },
    onRemove() { this.off(); this.el.remove(); },
  };
}

/** Where the map rested after the near view was last framed: the Map tab, tapped with the map still there, goes on out. */
let homeRest = null;
const movedSinceHome = () => { if (!homeRest) return true; const c = map.getCenter(); return Math.abs(map.getZoom() - homeRest.zoom) > 0.05 || distance(c.lat, c.lng, homeRest.lat, homeRest.lon) > 30; };
/** Near me: the map to where you are, with your dot on it. */
function nearControl() {
  return {
    onAdd(m) {
      const el = document.createElement('div'); el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'nearbtn'; b.title = 'Near me'; b.setAttribute('aria-label', 'Near me');
      b.innerHTML = icon('near', 20).s;
      // Near me, every tap: the rider and their four nearest stops. It never turns location off. (Tried from 2026-09-30,
      // for a week: three buttons, three places. It was the stretch view, then them close up.)
      b.onclick = () => nearMe(geo => {
        if (!geo) return;
        placeMe(geo);
        // At the Center (the map too, its board up): leave it for the near view, as the Map tab leaves it for the map.
        // Beside a wide screen's board the board stays: only the map moves, the rider's to keep on leaving.
        if (/^#\/hub/.test(location.hash) && wide()) { hubTurned = false; northDue = false; toNear(geo, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700); return; }
        if (/^#\/hub/.test(location.hash)) { resetDue = true; location.hash = '#/map'; return; }
        toNear(geo, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700);
      }, true);   // the phone asked for its fix now, every tap
      el.appendChild(b); this.el = el; return el;
    },
    onRemove() { this.el.remove(); },
  };
}

/** The whole town: Logan's stops in view, from any page beside a wide screen's map (the Map tab tapped again, on a
 *  phone). The page beside it stays; at the Center the bays are left, the map kept where it's put. */
function townControl() {
  return {
    onAdd() {
      const el = document.createElement('div'); el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'townbtn'; b.title = 'Whole town'; b.setAttribute('aria-label', 'Whole town');
      b.innerHTML = icon('town', 20).s;
      b.onclick = () => {
        if (!map) return;
        hubTurned = false; northDue = false; townTap = true; homeRest = null;   // the rider's view now: not put back on leaving the Center
        markNear();
        frame(homeBounds(), { ...HOME_FIT, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600 });
      };
      el.appendChild(b); this.el = el; return el;
    },
    onRemove() { this.el.remove(); },
  };
}

function satControl() {
  return {
    onAdd() {
      const el = document.createElement('div'); el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'satbtn'; b.title = 'Satellite'; b.setAttribute('aria-label', 'Satellite imagery');
      b.innerHTML = icon('globe', 20).s; b.setAttribute('aria-pressed', satOn() ? 'true' : 'false');
      b.onclick = () => { sat = !sat; b.setAttribute('aria-pressed', sat ? 'true' : 'false'); showSat(sat); };
      el.appendChild(b); this.el = el; return el;
    },
    onRemove() { this.el.remove(); },
  };
}

function chrome() {
  return html`<div class="mapbar"><form class="search" id="mapsearch" role="search"><input class="input" type="search" placeholder="Street, place or route" autocomplete="off" aria-label="Search stops, places and routes"><span class="lead">${icon('search', 22)}</span></form></div><div class="mapresults hidden" id="mapresults"></div><div class="mapnotice" id="mapnotice"></div><div class="mapcard hidden" id="mapcard"></div>`;
}

function wireChrome(app) {
  const form = col.querySelector('#mapsearch'), input = form.querySelector('input'), results = col.querySelector('#mapresults');
  form.onsubmit = e => e.preventDefault();
  // On a wide screen the header's search box serves the map (its own bar is hidden): both boxes run this.
  const clear = () => { input.value = ''; const top = document.querySelector('#topsearch input'); if (top) top.value = ''; results.classList.add('hidden'); };
  let t, searchTok = 0;
  // The one search, as the Stops tab's page has it: its results over the map, each shown here when tapped.
  mapSearch = v => { clearTimeout(t); t = setTimeout(() => {
    const q = v.trim();
    if (!q) { results.classList.add('hidden'); return; }
    results.innerHTML = searchResults(q, now(), true);   // the matches at once, their next buses just after
    const tok = ++searchTok;
    afterPaint(() => { if (tok === searchTok && !results.classList.contains('hidden')) fillLater(results); });
    forMap(results);
    results.classList.remove('hidden');
    results.scrollTop = 0;
    results.querySelectorAll('[data-q]').forEach(a => a.onclick = e => { e.preventDefault(); input.value = a.dataset.q; mapSearch(a.dataset.q); });
    results.querySelectorAll('a:not([data-q])').forEach(a => a.onclick = clear);
  }, 200); };
  input.oninput = () => mapSearch(input.value);
  // Before a word, the rider's saved places (the Stops tab's search has them the same): directions there in a tap.
  input.onfocus = () => {
    if (input.value.trim()) return mapSearch(input.value);
    const rows = placeRows();
    if (!rows) return;
    results.innerHTML = rows; results.classList.remove('hidden'); results.scrollTop = 0;
    results.querySelectorAll('a').forEach(a => a.onclick = clear);
  };
}

function placeMe(geo) {
  meGeo = geo;
  if (!map) return;
  if (!meMarker) {
    // Not a button: in the middle of the near view, where thumbs land, a tap on it opened a sharing panel half the
    // screen high. A tap there is the map's (a long press, your spot's card: its star saves it as Home or Work).
    const el = document.createElement('div'); el.className = 'me-marker'; el.setAttribute('aria-label', 'You are here');
    meMarker = new maplibregl.Marker({ element: el });
  }
  meMarker.setLngLat([geo.lon, geo.lat]).addTo(map);
}

let labelsHeard = false, asking = false;
function applySelection() {
  if (!map || !ready) return;
  // A search's stops beside the panel, several at once, with the ring a picked stop wears; a stop picked, that one.
  map.setFilter('stop-selected', !selected && searchIds.length ? ['in', ['get', 'id'], ['literal', searchIds]] : ['==', ['get', 'id'], selected || '']);
  map.setFilter('usu-selected', ['==', ['get', 'id'], uHilite]);
  if (PIN.shown !== selected) PIN.shown = '';   // another stop picked, or none: put away
  for (const [id, at] of [['pin-label', 'feed'], ['pin-feed', 'feed'], ['pin-tie', 'tie'], ['pin-tie-edge', 'tie']]) map.setFilter(id, ['all', ['==', ['get', 'at'], at], ['==', ['get', 'id'], PIN.shown]]);
  runRoutes = routesInPlay(); runLoops = loopsInPlay();
  // A loop with its way on drawn isn't drawn solid on top as well: the way is the loop, bright where it starts.
  litLines(map, hiLines, runLoops.length ? [] : hiLoops, runRoutes.length > 0 || runLoops.length > 0);
  // Out past the streets, only a lit route's stops: the rest wait for a closer look.
  const lit = new Set(focusRoute !== undefined ? [...hiLines, focusRoute] : hiLines);
  map.setFilter('stops-lit', ['in', ['get', 'id'], ['literal', lit.size ? D.stops.filter(s => s.routes.some(r => lit.has(r))).map(s => s.id) : []]]);
  tintStops(map, focusRoute);
  // A route or bus lit (or a way drawn): only its own detours' dotted stretches, not every route's at full strength
  // across the faded map and over the way it's going.
  // A lit route's timed stops ringed; none with nothing lit, the whole valley's would be clutter.
  map.setFilter('stops-tp', ['in', ['get', 'id'], ['literal', JR ? [] : D.stops.filter((s, i) => [...lit].some(ri => timed(i, ri))).map(s => s.id)]]);
  const ownClosed = JR ? JR.routes : [...new Set([...lit, ...routesInPlay()])];   // a bus's or a stop's too
  const ofOwn = ownClosed.length ? ['in', ['get', 'route'], ['literal', ownClosed]] : null, and = f => ofOwn ? ['all', f, ofOwn] : f;
  for (const id of ['route-closed', 'route-closed-halo']) map.setFilter(id, and(NOT_SKIP));
  map.setFilter('route-ghost', and(SKIP));
  map.setFilter('route-ghost-x', and(XSKIP));
  for (const id of ['seen-casing', 'seen-ways', 'seen-arrows', 'off-crumbs']) map.setFilter(id, ofOwn);
  // A route or bus lit: the stops it passes without calling at faded back, so a stop on its line that isn't its (8 up
  // Main past the Green Loop's) doesn't read as one it stops at.
  // A shuttle loop lit (its page, its bus) the same: the other loops' stops and Connect's faded, but for the Connect
  // stops it shares; the loop's line came up and every other route's went down, and every stop stayed as bright.
  const loops = JR ? [] : hiLoops, shared = loops.length && U ? U.stops.flatMap((u, i) => U.shared[i] && u.routes.some(ri => loops.includes(U.routes[ri].id)) ? [D.stops[U.shared[i].j].id] : []) : [];
  // A bus picked (or ringed on its route's list): its own route's stops, the rest faded as a route's are (the user:
  // 'they should only highlight their own stops'). A shuttle bus's loop is lit already (hiLoops).
  const sb = JR ? null : findBus(selectedBus || ringed), own = new Set([...lit, ...(sb ? [sb.ri] : [])]);
  const fade = (own.size > 0 || loops.length > 0) && !JR, theirs = fade ? ['any', false, ...[...own].map(r => ['in', r, ['get', 'routes']]), ...(shared.length ? [['in', ['get', 'id'], ['literal', shared]]] : [])] : true;
  map.setPaintProperty('stops', 'circle-opacity', fade ? ['case', theirs, 1, 0.28] : ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 1]);
  map.setPaintProperty('stops', 'circle-stroke-opacity', fade ? ['case', theirs, 1, 0.28] : 1);
  map.setPaintProperty('stop-labels', 'text-opacity', fade ? ['case', theirs, 1, 0.4] : 1);
  const ours = ['any', false, ...loops.map(l => ['in', l, ['get', 'loops']])];
  if (map.getLayer('usu-stops')) map.setPaintProperty('usu-stops', 'icon-opacity', fade ? ['case', ours, 1, 0.28] : 1);
  if (map.getLayer('usu-labels')) map.setPaintProperty('usu-labels', 'text-opacity', fade ? ['case', ours, 1, 0.4] : 1);
  // A route lit: its stops by the names its bus announces (the landmark, the address under it, smaller and muted),
  // as the rider on it hears them; the map at large by address, what's looked up on it.
  const heardOn = hiLines.length > 0 || focusRoute !== undefined;
  if (heardOn !== labelsHeard) {
    labelsHeard = heardOn;
    map.setLayoutProperty('stop-labels', 'text-field', heardOn ? ['case', ['!=', ['get', 'by'], ''], ['format', ['get', 'by'], {}, '\n', {}, ['get', 'label'], { 'font-scale': 0.85, 'text-color': dark() ? '#9a9ca0' : '#6b6c70' }], ['get', 'label']] : ['get', 'label']);
  }
  // Asked for a spot, the map's places are named from further out: they're what a rider picks by.
  const placeZ = asking ? 13 : 15;
  if (map.getLayer('place-labels') && map.getLayer('place-labels').minzoom !== placeZ) map.setLayerZoomRange('place-labels', placeZ, 24);
  quiet();
  drawRunsSoon();
  // The picked bus's ring too: cleared with the rest, not left till the feed's next update (up to fifteen seconds).
  for (const [id, m] of busMarkers) { paintBus(m); m.el.classList.toggle('on', id === selectedBus || id === ringed); }
  stackBuses();   // a bus lit far out is full size, its number shown: the spot it needs is its ring's, now, not at the feed's next word
  dressJourney();
  if (MT.R && map.getLayer('run-hot')) dressForRun(map, MT.R);   // a run up keeps its own dress over all the above
  sideLabels();
}
/** A stop's page up with a stop across the road (its two buttons, stop.js): the two sides labelled on the map to
 *  match, 'This side' at the stop and 'Across the road' at its twin, each with an arrow the way its buses go there.
 *  Each label sits on its buses' right, the curb's side (placeRunLabels' rule), so a pair staggered along the road
 *  still reads across it; where a stop's way can't be told, away from the other stop. Halo text, as the map's own
 *  labels; from the streets in only (the stops' labels' zoom). Their address labels, and the shuttle's stop names at
 *  either curb, are put away meanwhile. Not under a run (its address has ?run=) or a way drawn; gone with the page. */
let sideMarks = [], sideKey = '', sideWired = false;
/** The stop whose sides are to be labelled now, or '' (and its index). */
function sideWant() {
  const m = /^#\/stop\/([^/?]+)$/.exec(location.hash), si = m && m[1] === selected ? D.stopById[selected] : undefined;
  const s = si !== undefined ? D.stops[si] : null;
  return { si, s, key: s && s.twin && !JR ? s.id : '' };
}
function sideLabels() {
  if (!map || !ready) return;
  const { si, s, key } = sideWant();
  if (!sideWired) {
    sideWired = true;
    const far = () => map.getContainer().classList.toggle('sides-far', map.getZoom() < 15);
    map.on('zoom', far); far();
    map.on('rotate', () => placeSides());
  }
  if (key !== sideKey) {
    sideKey = key;
    for (const mk of sideMarks) mk.remove();
    sideMarks = [];
    if (key) {
      const t = D.stops[s.twin[0]];
      for (const [x, i, cls, word, other] of [[s, si, 'here', 'This side', t], [t, s.twin[0], 'there', 'Across the road', s]]) {
        // a point at the stop, its label hung off it on the side placeSides picks
        const el = document.createElement('div'), way = travel(i);
        el.className = 'sidemark';
        el.innerHTML = html`<span class="sidelabel ${cls}"><b>${word}</b>${way !== null ? html`<span class="arr" style="--way:${Math.round(way)}deg">\u2191</span>` : ''}</span>`.s;
        const mk = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([x.lon, x.lat]).addTo(map);
        mk.side = { way, away: Math.atan2((x.lon - other.lon) * Math.cos(x.lat * Math.PI / 180), x.lat - other.lat) * 180 / Math.PI };
        sideMarks.push(mk);
      }
      placeSides();
    }
  }
  if (map.getLayer('stop-labels')) map.setFilter('stop-labels', key ? ['!', ['in', ['get', 'id'], ['literal', [s.id, D.stops[s.twin[0]].id]]]] : null);
  // and the shuttle's stop names at either curb (Richards Hall, Industrial Science), which sat on the two labels
  const t = key ? D.stops[s.twin[0]] : null;
  const poles = key && U ? U.stops.filter(u => [s, t].some(x => distance(x.lat, x.lon, u.lat, u.lon) < 30)).map(u => u.id) : [];
  if (map.getLayer('usu-labels')) map.setFilter('usu-labels', poles.length ? ['!', ['in', ['get', 'id'], ['literal', poles]]] : null);
}
/** Each side's label on its buses' right as the map is turned now, clear of its dot. */
function placeSides() {
  const turn = map.getBearing();
  for (const mk of sideMarks) {
    const { way, away } = mk.side, r = (((way !== null ? way + 90 : away) - turn) % 360 + 360) % 360;
    mk.getElement().dataset.at = r < 45 || r >= 315 ? 'up' : r < 135 ? 'right' : r < 225 ? 'down' : 'left';
  }
}


/** The shuttle and POOL drawn only where they run, or when asked for: near campus (the shuttle's stops) or POOL's zone,
 *  from the streets in, and a shuttle loop, stop or bus picked. Out over the valley they'd be noise over Connect's. */
const U_LAYERS = ['usu-edge', 'usu-lines', 'usu-line-on', 'usu-on-edge', 'usu-selected', 'usu-stops', 'usu-labels'], POOL_LAYERS = ['pool-stops'];
let campusBox = null, poolBox = null;
const boxOf = pts => pts.length ? pts.reduce((b, [lon, lat]) => [Math.min(b[0], lon), Math.min(b[1], lat), Math.max(b[2], lon), Math.max(b[3], lat)], [180, 90, -180, -90]) : null;
function quiet() {
  if (!map || !ready || MT.R || JR) return;   // a run or a way dresses the map its own way
  if (!campusBox && U) campusBox = boxOf(U.stops.filter(s => s.routes.length).map(s => [s.lon, s.lat]));
  if (!poolBox && POOL) poolBox = boxOf([...(POOL.area ? POOL.area.flatMap(p => p[0]) : POOL.zone), ...POOL.stops.map(s => [s.lon, s.lat])]);   // its pickups too: one with no area round it (the Center's) still shown
  const z = map.getZoom(), v = map.getBounds(), m = 0.003;   // a few hundred metres round the box
  const near = (b, zmin = 13.5) => !!b && z >= zmin - zoomBias && v.getWest() < b[2] + m && v.getEast() > b[0] - m && v.getSouth() < b[3] + m && v.getNorth() > b[1] - m;
  const show = (ids, on) => { for (const id of ids) if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') !== on) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
  const asked = selectedU !== null || !!uHilite || hiLoops.length > 0 || runLoops.length > 0;
  const lines = asked || near(campusBox);
  show(U_LAYERS, lines);
  map.getContainer().classList.toggle('u-lines', lines);   // its arrows tappable where its lines are (app.css)
  // its buses to arrows with its lines put away, and a zoom further in than its lines: at the lines' first zoom its
  // squared markers crowded the campus streets
  // From just under the zoom Connect's stops come in at: a phone's town view lands at 11.99, and the pickups were hidden
  // there by a hundredth (POOL's whole area is in that view; its pickups are what it's for).
  show(POOL_LAYERS, near(poolBox, POOL_Z));
  hubCheck();
}

// ---- the Transit Center close up. From the streets in (HUB_Z) with the Center on screen, the bays are the map:
// each bay's stop wears its route's badge with where its bus is, as the timetable places it; the route lines, stop
// dots and times, all converging on one block, are put away, and the buses standing in their bays with them (each
// drawn on its badge). Badges that land on one another are eased apart on the screen, afresh at each zoom.
const HUB_Z = 17.5;
const HUB_HIDE = ['route-hover', 'usu-hover', 'stops-tp', 'route-lines', 'route-on', 'route-arrows', 'route-arrows-all', 'runs-arrows', 'route-closed', 'route-closed-halo', 'route-ghost', 'route-ghost-x', 'seen-casing', 'seen-ways', 'seen-arrows', 'off-crumbs', 'route-times', 'stops', 'stops-lit', 'stops-maybe', 'stop-labels', 'place-labels'];
let hubOn = false, hubBay = null, dayLit = null, dayOn = null, hubMarks = new Map();   // the view's on; the route picked (#/hub/<k>); badges by route
let faintAt = null;   // the style the stops were made faint in, while the Center's board is up; null when they're as drawn
let hubTurned = false, northDue = false;   // the Center framed south-up by fitHub; north to come back once the move ends
function hubCheck() {
  if (!map) return;
  const on = !!D.hub && !MT.R && !JR && map.getZoom() >= HUB_Z && map.getBounds().contains([D.hub.lon, D.hub.lat]);
  if (on || hubOn) for (const id of HUB_HIDE) if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') === on) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  faintStops(!!D.hub && !MT.R && !JR && /^#\/hub/.test(location.hash));
  if (on !== hubOn) {
    hubOn = on;
    paper(on);
    // Its buses over its badges: one moving at its bay (pulling in or out, so not drawn on its badge) was under it,
    // hidden, the badge saying nothing (6's pulling in, no estimate; 1's creeping in, 'here' on the board). Taken out
    // once (0b03054) for a bus that came and went, which was the feed naming two by turns, not this.
    map.getContainer().classList.toggle('hubon', on);
    // Zoomed or panned off the Center, the turn stays: the rider's hands moved the map, not the page. North comes back
    // with the page (the Map tab, another tab).
    if (on) hubBadges(); else { for (const m of hubMarks.values()) m.marker.remove(); hubMarks.clear(); }
    hubBuses(); stackBuses();   // a bus off its badge again has a spot again
  }
  if (on) easeBays();
  hubLabel();
  hubSnow();
}
/** Back to north-up, once the move that left the Center is over (a turn in the middle of a pinch would fight the
 *  fingers): the south-up was the Center's framing, as the lines' absence was its view. */
function northAgain(jump) {
  if (!northDue) return;
  northDue = false; hubTurned = false;
  // After the rider's own move off the Center, turned back, not snapped; for another tab, at once (out of sight on a
  // phone, a turn is frames drawn for no one).
  if (map.getBearing() !== 0) map.easeTo({ bearing: 0, duration: jump === true || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500 });
}
/** The basemap stepped back at the Center, so the bays read like a plan: the hall's footprint, the drives and paths,
 *  and 500 North (its band and its name) as they are; every other street, the parks, water, labels and all washed
 *  toward the paper. Each layer's own paint kept aside and put back on leaving. */
const PAPER_KEEP = /^(background|earth|buildings|snow_roofs|snow_roof_edges|roads_minor_service(_casing)?|roads_other)$/;
/** 500 North's own copy of each road layer (its band, its name), always in the style and unseen until the Center
 *  washes the rest: a wash that picked 500 North out by name was a rule on each road's data, and changing such a rule
 *  rebuilds every street tile on screen, on the way in and on the way out, the phone's worker busy with that while
 *  the Center's own tiles waited, gray. Plain opacities, these copies' and the rest's, rebuild nothing. */
const IS500 = ['any', ['==', 'name:en', '500 North'], ['==', 'name', '500 North']];   // the basemap's filters' own syntax
function with500(l) {
  const lines = /^roads_/.test(l.id) && l.type === 'line' && !PAPER_KEEP.test(l.id), names = /^roads_labels_/.test(l.id) && l.type === 'symbol';
  if (!lines && !names) return [];
  const filter = l.filter ? ['all', l.filter, IS500] : IS500;
  // From the Center's own zoom only: a layer below its minzoom is skipped when a tile is parsed, so these eighteen
  // copies cost nothing across the valley (parsed in every tile, every pan, they were the roads twice over).
  const minzoom = Math.max(l.minzoom || 0, 17);
  return [lines ? { ...l, id: l.id + '-500n', minzoom, filter, paint: { ...l.paint, 'line-opacity': 0 } }
    : { ...l, id: l.id + '-500n', minzoom, filter, layout: { ...l.layout, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { ...l.paint, 'text-opacity': 0 } }];
}
let paperKept = null;
function paper(on) {
  if (on && !paperKept) {
    paperKept = [];
    for (const l of map.getStyle().layers) {
      if (l.source !== 'protomaps' || PAPER_KEEP.test(l.id)) continue;
      const own = /-500n$/.test(l.id);   // 500 North's copies come up; everything else steps back
      const props = own ? [[l.type === 'line' ? 'line-opacity' : 'text-opacity', 1]]
        : l.type === 'fill' ? [['fill-opacity', 0.2]] : l.type === 'line' ? [['line-opacity', 0.2]]
        : l.type === 'symbol' ? [['text-opacity', 0.12], ['icon-opacity', 0.12]] : [];
      for (const [prop, v] of props) { paperKept.push([l.id, prop, map.getPaintProperty(l.id, prop)]); map.setPaintProperty(l.id, prop, v); }
    }
    // (The paths' own look, thin and broken, is in the style from zoom 17: see paths() in style().)
  } else if (!on && paperKept) {
    for (const [id, prop, v] of paperKept) if (map.getLayer(id)) map.setPaintProperty(id, prop, v === undefined ? null : v);
    paperKept = null;
  }
}
/** The badges drawn, or brought up to date (the feed, the minute, a route picked). */
function hubBadges() {
  if (!hubOn) return;
  const items = bays(hubBay, now());
  onBadges = new Set(items.map(b => b.bus).filter(Boolean));   // the buses the badges stand on, put away on the map
  const hl = hubLit();
  for (const b of items) {
    let m = hubMarks.get(b.k);
    if (!m) {
      const el = document.createElement('a');
      // The badge's tap is the badge's: let through to the map it was a tap on nothing there, which put away the
      // route's card it had just opened (a moment later on a phone, the map's tap waiting out a double tap).
      el.addEventListener('click', e => e.stopPropagation());
      // The pointer on it (a desk's): that route's buses lit, its rows on the board tinted.
      el.addEventListener('mouseenter', () => pointRoutes(D.routes.map((r, ri) => ri).filter(ri => familyKey(ri) === b.k)));
      el.addEventListener('mouseleave', () => pointRoutes([]));
      m = { el, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([b.lon, b.lat]).addTo(map), at: [b.lon, b.lat] };
      hubMarks.set(b.k, m);
    }
    m.el.classList.add('hbay');   // toggled, not set: the marker's own classes place it
    const dim = b.dim || (!!hl && !(b.bus && hl.ids.includes(b.bus)) && !hl.keys.includes(b.k));   // lit from the board: a lit bus's badge (the route's under the pointer), the rest back
    for (const [c, on] of [['on', b.on], ['dim', dim], ['away', b.away], ['off', b.off]]) m.el.classList.toggle(c, on);
    m.el.href = b.on ? '#/hub' : '#/hub/' + b.k;
    m.el.title = b.title;
    const inner = `<span class="b" style="background:${b.color};color:${b.text}">${SNOWCAP}${b.k}</span>` + (b.tag ? `<span class="tag${b.tag === 'HERE' ? ' in' : b.late ? ' late' : ''}"${b.late ? ` title="${b.late} min late"` : ''}>${b.tag.replace(' MIN', 'm')}</span>` : '');
    if (m.el.innerHTML !== inner) m.el.innerHTML = inner;
  }
  easeBays();
}
/** Christmas at the Center (holiday.js's week of it, the root's data-xmas), its plan dressed as Claude Design sketched
 *  it and the plan's own shapes and colours left as they are. From the 8th, snow on its roofs (the hall and the bays'
 *  canopies round it, as the map draws them, whited over); from the 15th a little
 *  tree in its mound of snow on the hall's south side, between the 7's and 9's badges (on the 9's, at the Center's own
 *  point, its snow ran into the badge's cap), with presents under it from the 22nd. The sketch's drifts in its frame's
 *  corners are gone: the map has no frame, and at the bays' corners they floated over the streets like clouds. The
 *  caps on the bays' badges are app.css's (SNOWCAP in each). Under the badges and buses, no taps. Asked again when
 *  the week changes (holiday.js's 'seasonchange': a page left open over midnight). */
const TREE_AT = [-111.83100, 41.74059];
let treeMark = null, roofAsked = false;
function hubSnow() {
  const x = (document.documentElement.dataset.xmas || '').split(' ');
  const snow = hubOn && x.includes('snow'), tree = hubOn && x.includes('tree');
  const roof = !!map.getLayer('hol-roof');
  if (roof) for (const id of ['hol-roof', 'hol-roof-edge']) if ((map.getLayoutProperty(id, 'visibility') !== 'none') !== snow) map.setLayoutProperty(id, 'visibility', snow ? 'visible' : 'none');
  if (snow && !roof && !roofAsked) { roofAsked = true; map.once('idle', snowRoof); }
  if (!tree) { if (treeMark) { treeMark.remove(); treeMark = null; } return; }
  if (!treeMark) {
    const el = document.createElement('div');
    el.className = 'hol-treemark';
    treeMark = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(TREE_AT).addTo(map);
  }
  const el = treeMark.getElement(), art = x.includes('gifts') ? 'gifts' : 'tree';
  if (el.dataset.art !== art) { el.dataset.art = art; el.innerHTML = art === 'gifts' ? TREE_GIFTS : TREE; }
}
window.addEventListener('seasonchange', () => { if (map && ready) hubSnow(); });
/** The Center's roofs whited over: its buildings within 45 m (the hall, the bays' canopies and shelters; not its
 *  neighbours), as the map has them once their tile's in, copied into a layer of their own just over the buildings,
 *  snow's white with a faint edge, as the sketch's island roof, over the town's snowy roofs (snowRoofs: softer by night). No bank of snow round their feet: a blurred white edge
 *  a few metres out, it read as a glow (Aaron, 14 Dec: 'not a fan of the blurry snow on the transit center'). */
function snowRoof() {
  roofAsked = false;
  if (!hubOn || map.getLayer('hol-roof') || !map.getLayer('buildings')) return;
  const c = map.project([D.hub.lon, D.hub.lat]), r = 90 / (78271.5 * Math.cos(D.hub.lat * Math.PI / 180) / 2 ** map.getZoom());   // 90 m in px, the box asked
  const near = f => {
    const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    const lon = ring.reduce((t, p) => t + p[0], 0) / ring.length, lat = ring.reduce((t, p) => t + p[1], 0) / ring.length;
    return distance(lat, lon, D.hub.lat, D.hub.lon) <= 45;
  };
  const fs = map.queryRenderedFeatures([[c.x - r, c.y - r], [c.x + r, c.y + r]], { layers: ['buildings'] }).filter(f => /Polygon/.test(f.geometry.type) && near(f));
  if (!fs.length) return;
  const layers = map.getStyle().layers, i = layers.findIndex(l => l.id === 'snow_roof_edges'), before = layers[i + 1] ? layers[i + 1].id : undefined;
  map.addSource('hol-roof', { type: 'geojson', data: { type: 'FeatureCollection', features: fs.map(f => ({ type: 'Feature', properties: {}, geometry: f.geometry })) } });
  map.addLayer({ id: 'hol-roof', type: 'fill', source: 'hol-roof', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.95 } }, before);
  map.addLayer({ id: 'hol-roof-edge', type: 'line', source: 'hol-roof', paint: { 'line-color': '#e4e8ef', 'line-width': 1 } }, before);
  hubSnow();
}
/** Badges that would touch pushed apart on the screen, a little air between each pair, each still pointing from
 *  as near its own stop as the others let it. Badges at one bay (11, 16 and PRT's) hang one below another from its
 *  point, close, each with room for its time under it: side by side, three ran off a phone's edge. */
function easeBays() {
  const ms = [...hubMarks.values()], AIR_X = 34, AIR_Y = 38;
  const p = ms.map(m => { const q = map.project(m.at); return { x: q.x, y: q.y, x0: q.x, y0: q.y }; });
  // One bay's badges hang from its point: the first at the stop itself, the others below it in turn, 2 px under the one
  // above, its time chip and all (28 px badge, the chip 8 px below).
  const below = new Map(), bay = q => Math.round(q.x0) + ',' + Math.round(q.y0);
  p.forEach((q, i) => { const k = bay(q), y = below.get(k) || 0; q.y += y; below.set(k, y + (ms[i].el.querySelector('.tag') ? 38 : 30)); });
  const stacked = q => below.get(bay(q)) > 38;   // more than one badge at its bay
  // Two bays' badges that would touch go apart sideways only, so that one above another always means one bay (9 over
  // 1 read as one): the upper to the left where they're all but in line. A stack isn't pulled apart: its neighbour
  // moves the whole way.
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      const a = p[i], b = p[j], dx = b.x - a.x, ox = AIR_X - Math.abs(dx), oy = AIR_Y - Math.abs(b.y - a.y);
      if (bay(a) === bay(b) || ox <= 0 || oy <= 0) continue;   // one bay's, hung already; or clear
      moved = true;
      const way = Math.abs(dx) >= 2 ? Math.sign(dx) : b.y0 > a.y0 ? 1 : -1;   // b to the right of a, or below it
      const sa = stacked(a), sb = stacked(b), ka = sa && !sb ? 0 : sb && !sa ? ox : ox / 2, kb = ox - ka;
      a.x -= way * ka; b.x += way * kb;
    }
    if (!moved) break;
  }
  ms.forEach((m, i) => m.marker.setOffset([p[i].x - p[i].x0, p[i].y - p[i].y0]));
}
/** At the Center: a bus standing in it whose route's badge says HERE (bays()) is put away, the badge at the bay being
 *  the mark (the GPS is noise in there); any other standing bus is under the badges (their numbers are what a rider
 *  reads), a moving one over them, its arrow showing the way it goes. */
let onBadges = new Set();
function hubBuses() {
  for (const [id, m] of busMarkers) {
    const b = m.kind === 'c' ? rt.buses.find(x => x.id === id) : null;
    m.el.classList.toggle('athub', (hubOn && onBadges.has(id)) || inTag.has(id));
    m.el.classList.toggle('parked', hubOn && !!b && distance(b.lat, b.lon, D.hub.lat, D.hub.lon) <= HUB_IN && !(b.speed > 1));
  }
}
/** While the Center's board is up, its stops small and faint until the streets close in (16 and on), the route lines
 *  kept at half strength: the buses easier to find among them (a trial, the user, 2026-10-27: the lines put away made the buses
 *  easy to find; 'stops less prominent… and keep route lines'). A paint change, nothing laid out again. */
const FAINT = [
  ['stops', 'circle-radius', ['interpolate', ['linear'], ['zoom'], 11, 1.5, 14, 2.5, 15.5, 3.5, 17, 8, 19, 11]],
  ['stops', 'circle-stroke-width', ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15.5, 0.8, 17, 1.5]],
  ['stops', 'circle-opacity', ['interpolate', ['linear'], ['zoom'], 12, 0.35, 15.5, 0.55, 16.5, 1]],
  ['stops', 'circle-stroke-opacity', ['interpolate', ['linear'], ['zoom'], 12, 0.35, 15.5, 0.55, 16.5, 1]],
  ['stop-labels', 'text-opacity', ['step', ['zoom'], 0, 16.5, 1]],   // their names too: a desk's view had them all up
  // The lines at half strength, thinner: where each route runs, under buses drawn in the same colours, which stand out
  // over them (the user, trying it: 'try it', of lines kept but paler)
  ['route-lines', 'line-opacity', 0.4],
  ['route-lines', 'line-width', ['interpolate', ['linear'], ['zoom'], 11, 1, 14, 2, 17, 4]],
];
let faintKept = null;
function faintStops(on) {
  if (faintAt && faintAt !== map.style) { faintAt = null; faintKept = null; }   // a new style (the theme): drawn afresh, as it was
  if (on === !!faintAt || !map.getLayer('stops')) return;
  if (on) { faintKept = FAINT.map(([id, k]) => [id, k, map.getPaintProperty(id, k)]); for (const [id, k, v] of FAINT) if (map.getLayer(id)) map.setPaintProperty(id, k, v); faintAt = map.style; }
  else { for (const [id, k, v] of faintKept || []) if (map.getLayer(id)) map.setPaintProperty(id, k, v === undefined ? null : v); faintAt = null; faintKept = null; }
}
// ---- The Center from the streets about it (the board up, below the bays' zoom): its name, and a badge for each bus
// standing in it, a tap to that bus. At the half hour ten buses in were drawn as one and '+9' (stackBuses), the rest
// hidden. A bus on its way in that would land on the label is held at its edge, never drawn over its badges, nor they
// over it (the user's two asks, 2026-10-27: easier to read, and never hiding where the buses are).
let hubTag = null, inTag = new Set(), tagWired = false;
function hubLabel() {
  if (!map) return;
  if (!tagWired) { tagWired = true; window.addEventListener('hashchange', hubCheck); }   // on and off with the board, not only with a move
  const want = !!D.hub && !hubOn && !MT.R && !JR && /^#\/hub/.test(location.hash);
  if (!want && !hubTag && !inTag.size) return;   // no label, none to put away: asked at every frame of a move
  const standing = want && !rtStale() ? rt.buses.filter(b => distance(b.lat, b.lon, D.hub.lat, D.hub.lon) <= HUB_IN && !(b.speed > 1)) : [];
  inTag = new Set(standing.map(b => b.id));
  if (!want) { if (hubTag) { hubTag.marker.remove(); hubTag = null; } }
  else {
    if (!hubTag) {
      const el = document.createElement('div');
      el.className = 'hubtag';
      // Its badges are their buses'; the rest of it is the Center's, a tap in to its bays.
      el.addEventListener('click', e => { e.stopPropagation(); if (!e.target.closest('a')) frame(hubBounds(), { ...hubFit(), duration: 500 }); });
      hubTag = { el, marker: new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, 4] }).setLngLat([D.hub.lon, D.hub.lat]).addTo(map) };
    }
    const n = b => parseInt(D.routes[b.ri].short) || 999;   // 1, 2 … 15, then the loops
    const bs = standing.sort((a, b) => n(a) - n(b) || (D.routes[a.ri].short < D.routes[b.ri].short ? -1 : 1));
    const inner = `<span class="n">${D.hub.name}</span>` + (bs.length ? `<span class="in">${bs.map(b => `<a href="#/map/bus/${encodeURIComponent(b.id)}" aria-label="${routeName(b.ri, false)} · bus ${b.label}">${badge(b.ri, 20).s}</a>`).join('')}</span>` : rtStale() ? '' : '<span class="none">No buses in</span>');
    if (hubTag.el.innerHTML !== inner) hubTag.el.innerHTML = inner;
  }
  hubBuses();
  holdOffTag();
}
/** Each bus that would land on the Center's label, moved on the screen to the label's nearest edge, room left for it. */
function holdOffTag() {
  const w = hubTag ? hubTag.el.offsetWidth : 0, h = hubTag ? hubTag.el.offsetHeight : 0, M = 15;
  const hp = w ? map.project([D.hub.lon, D.hub.lat]) : null, box = { l: -w / 2 - M, r: w / 2 + M, t: -h + 4 - M, b: 4 + M };
  for (const m of busMarkers.values()) {
    let off = [0, 0];
    if (hp && m.to && !m.el.classList.contains('athub')) {
      const q = map.project(m.to), x = q.x - hp.x, y = q.y - hp.y;
      if (x > box.l && x < box.r && y > box.t && y < box.b) {
        const d = [x - box.l, box.r - x, y - box.t, box.b - y], i = d.indexOf(Math.min(...d));
        off = i === 0 ? [box.l - x, 0] : i === 1 ? [box.r - x, 0] : i === 2 ? [0, box.t - y] : [0, box.b - y];
      }
    }
    if (m.heldOff || off[0] || off[1]) { m.marker.setOffset(off); m.heldOff = !!(off[0] || off[1]); m.el.classList.toggle('heldoff', m.heldOff); }
  }
}
/** The board as a phone's card: the countdown alone at first (the map's the thing), the loops and the next hour a
 *  swipe up; a route picked, its card alone, the badges still in view above it. Redrawn in place for the minute and
 *  the feed. */
let hubKey = null;
function hubCard(clockNow) {
  const s = hubSheet({ bay: hubBay, day: dayLit, on: dayOn }, clockNow), card = col.querySelector('#mapcard');
  const markup = html`<div class="grip"></div><div class="head hubhead">${s.head}</div><div class="hubsheet">${s.body}</div>`.s;
  // The same board redrawn in place only while it's up: closed (the Map tab, a swipe), it opens afresh, at the countdown.
  const again = hubKey === (s.pick || '') && !!card.querySelector(':scope > .hubsheet') && card.classList.contains('open');
  if (again) morph(card, markup);
  else { card.innerHTML = markup; card.classList.remove('peek'); hubKey = s.pick || ''; }
  card.classList.remove('hidden');
  card.classList.add('open');
  if (!again) { sheetFolded = false; sheetPlace(card); card.scrollTop = 0; }
  hubMount(card);
}
/** The board on a phone rests where the bays' own room ends (hubRoom), the countdown at the least, and scrolls as one
 *  page over the map: down, it slides up over the bays and on through the departures; back at its top, it's where
 *  it rested. The card is the map's height, the room above the board an empty band that lets the map have the finger.
 *  It had two sizes, snapped between, and a scroll that opened it out covered the bays with no way back but the grip. */
let sheetRest = 0, sheetFolded = false;   // the board's top, from the map's; folded down to its countdown (a stop's, to its head)
/** The card as a board: the Center's, and on a phone a stop's page. One scroll over the map from where it rests, folded
 *  to its head by a swipe down. A stop's sheet had three sizes snapped between (its opening, its head, the whole card at
 *  70%, scrolling inside), and the swipes did one thing on it and another on the Center's. */
const boardCard = card => !!card && card.classList.contains('open') && (!!card.querySelector(':scope > .hubsheet') || (!wide() && !!card.querySelector(':scope > .pagesheet, :scope > .routesheet')));
function sheetPlace(card) {
  const H = map.getContainer().clientHeight;
  let top = topCover();
  const g = card.querySelector(':scope > .grip'), stopPage = card.querySelector(':scope > .pagesheet'), routeList = card.querySelector(':scope > .routesheet');
  let headH, open;
  if (routeList) {
    // a route's: resting at its head and its first few stops (the stop it was opened from, where it was), half the map
    // at most, the route framed above; folded to its head
    const g0 = g ? g.getBoundingClientRect().top : card.getBoundingClientRect().top, to = el => el.getBoundingClientRect().bottom - g0 + 1;
    const h = card.querySelector(':scope > .head'), rows = routeList.querySelectorAll('.rs-list > *'), yours = routeList.querySelector('.yourstop');
    headH = Math.round((h ? to(h) : 120) + 2);
    const want = Math.max(rows.length ? to(rows[Math.min(2, rows.length - 1)]) : headH, yours ? to(yours) : 0);
    // its day view (strip.js routeDay), a drawing to read: over three quarters of the map, the route framed above
    open = routeList.querySelector('.daystrip') ? Math.round(H * 0.25) : H - Math.round(Math.min(want, 0.5 * H));
  } else if (stopPage) {
    // a stop's: resting at its opening height (openingHeight: down to its next bus, or its closure), folded to its head
    const g0 = g ? g.getBoundingClientRect().top : card.getBoundingClientRect().top, h = stopPage.querySelector('.head');
    headH = Math.round((h ? h.getBoundingClientRect().bottom - g0 : 140) + 2);
    open = H - (openingHeight(card) ?? headH);
  } else {
    const h = card.querySelector(':scope > .head');
    headH = (g ? g.offsetHeight : 24) + (h ? h.offsetHeight : 100) + 1;
    // The Center's board rests on 40% of the map and goes no higher than 60%, its list scrolling inside from there:
    // scrolled as one page over the map, it covered the buses (the user, 2026-10-27).
    // Its day (strip.js), a drawing to read: resting over three quarters of the map, the bays still in sight above.
    const day = !!card.querySelector(':scope > .hubsheet .daystrip');
    open = Math.round(H * (day ? 0.25 : 0.6));
    top = Math.max(top, Math.round(H * (day ? 0.2 : 0.4)));
  }
  const rest = Math.max(top, Math.min(open, H - headH));
  sheetRest = sheetFolded ? Math.max(rest, H - headH) : rest;
  card.classList.toggle('hubfold', sheetFolded);
  card.style.setProperty('--hub-top', top + 'px'); card.style.setProperty('--hub-room', (sheetRest - top) + 'px');
}
/** A swipe down at the board's top folds it to its first card (when the next group leaves, and who's in), the bays
 *  framed larger in the room it frees; up, or a tap on it, and it's back where it rests. Never put away: gone, only
 *  leaving the Center brought it back. */
function sheetFold(on) {
  const card = col.querySelector('#mapcard');
  if (sheetFolded === on || !boardCard(card)) return;
  sheetFolded = on; card.scrollTop = 0;
  // Slid, not snapped: the board and its ground move together (--hub-room, a registered length, eases), and the
  // bays are framed again over the same time.
  card.classList.add('hubslide'); clearTimeout(card._slide); card._slide = setTimeout(() => card.classList.remove('hubslide'), 320);
  sheetPlace(card);
  if (card.querySelector(':scope > .hubsheet')) fitHub(false, 280);   // framed again in the room it leaves
  else if (card.querySelector(':scope > .routesheet') && focusRoute !== undefined) frame(routeBounds(focusRoute), { maxZoom: 15.5, duration: 280 });
  else if (stopAt) frameStop(stopAt, 280);
}
/** The bays, and how the Center frames them: south up, as a rider stands at the Center facing the hall from 500
 *  North; in to the bays' own zoom at the least, whatever covers the map. */
function hubBounds() { const bb = new maplibregl.LngLatBounds(); for (const b of D.hub.bays) bb.extend([b.lon, b.lat]); return bb; }
/** Which way the Center faces: south up, as its benches do, unless the rider turned it north (its compass button). */
/** Which way the Center faces: as the rider last turned it, kept on the phone (a coworker reads it east up); else
 *  south up, as its benches face. The compass's old north-or-south choice stands until it's turned. */
const hubBearing = () => { const b = parseFloat(pref('hub-bearing')); return Number.isFinite(b) ? b : 0; };   // north up unless the rider turned it (and only to a cardinal)
/** A turn of the fingers at the Center, kept: within 10° of north, east, south or west it settles on it. */
function keepHubTurn(e) {
  if (!hubOn || !e.originalEvent) return;   // the map's own turns (framing the Center) aren't the rider's
  const a = ((map.getBearing() % 360) + 360) % 360, q = Math.round(a / 90) * 90 % 360;
  const b = q;   // north, east, south or west, whichever is nearest: never a slant
  pref('hub-bearing', String(b > 180 ? b - 360 : b));
  if (b !== Math.round(a)) map.easeTo({ bearing: b > 180 ? b - 360 : b, duration: 200 });
}
const hubFit = () => ({ margin: wide() ? 100 : HUB_M, bearing: hubBearing(), minZoom: HUB_Z + 0.2, maxZoom: wide() ? 19 : 18.4 });   // beside a wide panel, the bays fill the map (it was a third of it)

/** The tiles of the views a tab will ask for, built ahead while the map sits idle: the Center's bays, and the town as
 *  the Map tab shows it. Built only when first shown, each was gray a beat after its tab was tapped, seconds after
 *  the app had opened with nothing else to do: opened on the Center, the town's tiles waited for the Map tab, and
 *  the other way round. MapLibre has no way to load a view it isn't showing, so this reaches into its tile manager
 *  (the vendored build, pinned; anything not as expected and it does nothing): a view's tiles by its own covering,
 *  asked for beside the ones on screen, and each put in its cache the moment it's in, before a frame is drawn. Left
 *  among the tiles on screen, a frame readied its labels for drawing while placing none of them: their buffers made
 *  empty, and once that view was shown every frame threw on them ("length of new data ... current length of 0"). */
let warmStyle = null, warmExtra = [], warmAt = 0;
function warmViews() {
  // Topped up, not built once: browsing elsewhere lets the tiles kept aside go (MapLibre keeps 120 or so out of
  // view), and the near view moves with the rider. Each time the map rests, at most every ten seconds, what's missing.
  if (!map || !ready || !map.style || warmExtra.length || (warmStyle === map.style && Date.now() - warmAt < 10000) || map.isMoving()) return;
  warmAt = Date.now();
  const T = map.style.tileManagers && map.style.tileManagers.protomaps;
  if (!T || typeof T.update !== 'function' || typeof T._updateRetainedTiles !== 'function' || typeof T._addTile !== 'function' || typeof T._tileLoaded !== 'function'
    || typeof T._removeTile !== 'function' || !T._inViewTiles || !T._outOfViewCache || typeof T._outOfViewCache.has !== 'function' || !T.transform || typeof T.transform.clone !== 'function') return;
  warmStyle = map.style;
  try {
    if (!T._warmed) {
      const retain = T._updateRetainedTiles, loaded = T._tileLoaded;
      let ideal = new Set();
      T._updateRetainedTiles = function (ids, z) {
        ideal = new Set(ids.map(i => i.key));
        const kept = retain.call(this, ids, z);
        for (const id of warmExtra) if (!ideal.has(id.key)) { this._addTile(id); kept[id.key] = id; }
        return kept;
      };
      T._tileLoaded = function (tile, ...rest) {
        const r = loaded.call(this, tile, ...rest), k = tile.tileID.key;
        if (warmExtra.some(id => id.key === k)) {
          warmExtra = warmExtra.filter(id => id.key !== k);
          if (!ideal.has(k) && this._inViewTiles.getTileById(k) === tile) this._removeTile(k);   // to the cache, undrawn
        }
        return r;
      };
      T._warmed = true;
    }
    const bb = hubBounds(), fit = frameCam(bb, hubFit()), hz = fit ? fit.zoom : 18, home = homeBounds() && frameCam(...homeView(meGeo)), cams = home ? [{ center: home.center, zoom: home.zoom }] : [];
    if (bornCam) cams.push(bornCam);
    // Where the map rests, a zoom level in and out: a pinch crosses into the next level's tiles mid-gesture (13 to 14,
    // 14 to 15), and those built then, uploaded mid-zoom, were its stutters. Past 15 the tiles are 15's, drawn larger.
    const z0 = map.getZoom(), here = map.getCenter();
    for (const z of [Math.floor(z0) + 1, Math.floor(z0) - 1]) if (z >= 10 && z <= 15) cams.push({ center: here, zoom: z + 0.5, bearing: map.getBearing() });
    if (beforeHub) cams.push(beforeHub);
    // The town, as the Map tab frames it from the Transit Center (frameHome): the near view was built ahead and the
    // town wasn't, gray a long beat after the tab was tapped there.
    const town = homeBounds() && frameCam(homeBounds(), HOME_FIT);
    if (town) cams.push({ center: town.center, zoom: town.zoom });
    for (const z of [hz - 0.4, hz, hz + 0.4]) cams.push({ center: bb.getCenter(), zoom: Math.min(18.4, Math.max(HUB_Z, z)), bearing: hubBearing() });
    // The zooms between, along the flight from the town to the bays (fitHub): its middle drawn toward the Center and
    // its turn half made as it comes in, so none is built mid-flight, gray till it is.
    if (home) for (const z of [14, 15, 16, 17]) {
      const k = Math.max(0, Math.min(1, (z - home.zoom) / Math.max(0.1, hz - home.zoom))), c = bb.getCenter(), h = maplibregl.LngLat.convert(home.center);
      cams.push({ center: [h.lng + (c.lng - h.lng) * k, h.lat + (c.lat - h.lat) * k], zoom: z, bearing: hubBearing() * k });
    }
    const want = new Map();
    for (const c of cams) for (const id of tilesFor(T, c)) if (!T._inViewTiles.getTileById(id.key) && !T._outOfViewCache.has(id)) want.set(id.key, id);
    if (!want.size) return;
    warmExtra = [...want.values()];
    // Its tiles are fitted to the view only when the map moves (a repaint alone doesn't): asked here, at the view as it is.
    const refit = () => T.update(T.transform, T.terrain);
    refit();
    // Any not in after a while (the tiles slow to come): let go, not kept loading beside the view for good.
    setTimeout(() => { if (warmExtra.length) { warmExtra = []; if (!map.isMoving()) refit(); } }, 8000);
  } catch { warmExtra = []; }
}
/** The tiles MapLibre would want for a camera, a little past the screen's edges: its own covering, run on a copy of
 *  the map's transform, with nothing added or let go. */
function tilesFor(T, cam) {
  const box = map.getContainer(), tr = T.transform.clone();   // the map's own, as the tiles were last fitted to it
  tr.resize(Math.round((box.clientWidth || 400) * 1.3), Math.round((box.clientHeight || 300) * 1.3));
  tr.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  tr.setBearing(cam.bearing || 0); tr.setZoom(cam.zoom); tr.setCenter(maplibregl.LngLat.convert(cam.center));
  const retain = T._updateRetainedTiles, was = T.transform;
  let got = [];
  T._updateRetainedTiles = function (ids) {
    got = ids;
    const keep = {};
    for (const k of this._inViewTiles.getAllIds()) keep[k] = this._inViewTiles.getTileById(k).tileID;
    return keep;
  };
  try { T.update(tr, T.terrain); } finally { T._updateRetainedTiles = retain; T.transform = was; if (was) T.updateCacheSize(was); }
  return got;
}

/** The map's height the bays need on a phone: the arc across the width, south up, its badges and their tags clear of
 *  the search bar above it and the board below. */
const HUB_M = 52;   // the margin round the bays on a phone: room for a bus on a top badge, and 500 North below
function hubRoom() {
  // The bays' spread across and up the screen as the Center is turned: south or north up it's wide, east or west up
  // tall (turned east up, its spread was reckoned wide still, and the bays at either end went under the bar and the board).
  const my = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const t = hubBearing() * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const b of D.hub.bays) {
    const X = b.lon / 360, Y = my(b.lat) / (2 * Math.PI);   // as fractions of the world
    const x = X * c - Y * sn, y = X * sn + Y * c;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const spanX = x1 - x0, spanY = y1 - y0;
  const width = map.getContainer().clientWidth - 2 * HUB_M;
  const z = Math.min(18.4, Math.max(HUB_Z + 0.2, Math.log2(width / (512 * spanX))));
  return Math.round(topCover() + 2 * HUB_M + spanY * 512 * 2 ** z);
}
/** The Center and the streets about it, about three blocks each way: what its board opens on, so the buses on their
 *  way in are in view. It opened on the bays alone, and a bus a block out was off the screen. */
const HUB_WIDE = 650;   // metres each way
function hubWide() {
  const dy = HUB_WIDE / 111000, dx = HUB_WIDE / (111000 * Math.cos(D.hub.lat * Math.PI / 180));
  return new maplibregl.LngLatBounds([D.hub.lon - dx, D.hub.lat - dy], [D.hub.lon + dx, D.hub.lat + dy]);
}
let hubFlew = false;   // the Center flown to (from a view with it on screen): the way back is flown too, where it's to such a view
function fitHub(arriving = false, duration = 700, fly = false, kept = false, close = arriving || hubOn) {
  // Where the map was, for the Map tab to go back to: kept from the arrival, not from a route picked after a zoom out.
  // Arrived at from the map zoomed in on the Center already (its badges up), that's where it was: it was kept only when
  // the Center's view was off, and the Map tab went back to a view from before, the town's.
  // Come back to by Back (from a stop or a bus opened at the Center) it's the same visit: the view before it kept, not
  // the stop's, which the Map tab then went back to.
  if (arriving && !(kept && beforeHub)) beforeHub = { center: map.getCenter(), zoom: map.getZoom() };
  // Arriving from another tab it was there at once: the flight from the town down to the bays, turning half round on
  // the way, loaded the streets at every zoom between and re-placed every label, frame by frame, 700 ms of a phone's
  // work. With the zooms between built ahead (warmViews) and the map lighter to draw, it flies again, briefly, where
  // the map was already on screen (the Map tab, a wide screen), and the half turn is seen rather than sprung: not with
  // less motion asked for, nor on a weak device. Framed again from the Center itself (its tab tapped again), it moves.
  // Only from where the Center's on screen: from Fairview's near view, 30 km and six zoom levels off, the flight
  // crossed the valley in half a second with nothing built ahead of it (warmViews builds the town's way down), and
  // stuttered. From further out it's there at once, as it was.
  const flies = fly && !WEAK && !matchMedia('(prefers-reduced-motion: reduce)').matches && map.getBounds().contains([D.hub.lon, D.hub.lat]);
  if (arriving) hubFlew = flies;
  // In to the bays, each route's badge at its stop (the user, 2026-11-02: 'so people can find where the stops are');
  // the streets about it, the buses on their way in, a second tap of its tab (hubAgain), or the rider's own zoom out.
  const t = close ? [hubBounds(), hubFit()] : [hubWide(), { margin: 0, bearing: hubBearing(), minZoom: 14, maxZoom: 16 }];
  if (!frame(t[0], { ...t[1], duration: arriving ? (flies ? 550 : 0) : duration })) return;
  hubTurned = true; northDue = false;
}

/** A route in view paints every stop it calls at in its own colour; otherwise a stop wears its first route's. */
function tintStops(m, ri) {
  const k = stopInks(dark(), ri);
  for (const id of ['stops', 'stops-lit']) {
    m.setPaintProperty(id, 'circle-color', k.fill);
    m.setPaintProperty(id, 'circle-stroke-color', k.stroke);
  }
  m.setPaintProperty('stop-selected', 'circle-color', k.sel);
}

/** What's done for the day, the one answer every fade on the map draws from (townFade, townIcon):
 *  - `stretches`: Connect's, each route's way by way. Each stop's last call today (the timetable's, the feed's where
 *    its bus is out), and a stretch between two stops passed once that last bus has left the far one. Per stop, not
 *    per route: a last run that turns back partway (16, 12) leaves the rest to the run before it, and each part fades
 *    when its own last bus has gone. As [route, from, to] stop indices; the one a last bus is on as [route, from, to,
 *    where the bus is (or null), the timetable's share of the way], faded up to the bus as it drives.
 *  - `stops`: those whose every bus today has been (a stop shut by notice with its routes; one a shuttle loop shares
 *    while the loop runs).
 *  - `loops`: the shuttle's past their listed hours (USU's page: no timetable, so a loop all at once).
 *  - `routes`: Connect's routes out today with nothing left to run: drawn faded whole, the ends of a line no stop to
 *    stop stretch covers (a loop's tail into the Center) and its detours' dots with it.
 *  - `pool`: POOL past its hours.
 *  - `wears`: a stop's colour where it isn't its first route's: the first of its routes still to come there today
 *    (the Blue Loop's at Route 1's stops once the 1 is done), else a shuttle loop still serving its pole. A stop's
 *    colour says which bus still comes.
 *  One reset for the lot: NIGHT_OVER after the last of them ends (the Evening Express's 10 PM on a weeknight), and
 *  from midnight: the map is tomorrow's then. A kind not running today (the shuttle at the weekend) isn't faded. */
const NIGHT_OVER = 10;   // minutes
const NONE = { stretches: [], stops: new Set(), loops: new Set(), pool: false, wears: new Map(), routes: new Set() };
let dayAt = '', day = NONE, lastDay = null, lastRows = [];
export function doneToday(c = now()) {
  const key = c.ymd + ':' + c.min + ':' + rt.at;   // once a minute and at each word from the feed: where the last buses are
  if (key === dayAt) return day;
  dayAt = key;
  const stretches = [], stopsBy = new Set(), stopsDue = new Set(), ran = new Set(), running = new Set();   // routes: out today; still to run
  const dueAt = new Map();   // stop → its routes still to come today
  // The timetable's last calls worked out once a day; only the feed's word on them each minute.
  if (lastDay !== c.ymd) {
    lastDay = c.ymd;
    lastRows = [];
    for (let ri = 0; ri < D.routes.length; ri++) for (const [dir, seq] of Object.entries(D.routes[ri].stops || {})) {
      // this way's calls only: the Center's stop is the end of one way and the start of the other. A half of a route (16
      // AM) by its family's last call at each stop, its other half's: one route, one line, not done at 8 AM with the
      // evening's runs still to come over the same road.
      const fam = new Set(family(ri));
      const rows = seq.map(si => timesOn(si, c.ymd).filter(t => fam.has(t.r) && !t.prov && String(t.dir) === dir).reduce((m, t) => !m || t.min > m.min ? t : m, null));
      for (let i = rows.length - 1; i >= 0 && rows[i] === null; i--) rows[i] = i ? rows[i - 1] : null;   // the last stop, no call of its own: as the one before
      // A run's last stop has no departure there: the last bus over a stretch ending its run at the far stop calls there
      // at its run's end (an evening's half run, all but over by the timetable's last full one).
      const ends = rows.map((t, i) => {
        const p = i ? rows[i - 1] : null, te = p && tripEnd(p.trip);
        return te && (te.si === seq[i] || (D.stops[te.si].hub && D.stops[seq[i]].hub)) && te.min >= (t ? t.min : -1) ? te.min : null;
      });
      lastRows.push([ri, seq, rows, ends]);
    }
  }
  let over = true, latest = -1;
  const word = t => t.min < c.min - 120 ? t : lively(t);   // long gone: no need to ask the feed
  // Both ways of a route can be one road driven the same way round: a Saturday's 1, 5, 7 and 8 run whole under one
  // direction, their half run at 6:30 under the other. A stretch is done once the last bus of either is by; by each
  // way's own, the whole runs' fade lay over all the half run still had to drive.
  const lastOver = new Map(), at = si => D.stops[si].hub ? 'hub' : si, roadKey = (ri, a, b) => familyKey(ri) + ':' + at(a) + ':' + at(b);
  const ways = lastRows.map(([ri, seq, rows, ends]) => {
    const lv = rows.map(t => t && word(t));
    // Where a run ends (`ends`): the feed's word on that stop; at the Center as late as the stop before, its bays' own rules being for leaving.
    const far = lv.map((l, i) => ends[i] === null ? l : D.stops[seq[i]].hub ? { ...lv[i - 1], min: lv[i - 1].min + ends[i] - rows[i - 1].min } : word({ ...rows[i - 1], si: seq[i], min: ends[i] }));
    const minOf = l => !l ? null : l.gone ? -1 : l.min, left = lv.map(minOf), last = far.map(minOf);
    for (let i = 1; i < seq.length; i++) if (last[i] !== null) { const k = roadKey(ri, seq[i - 1], seq[i]); lastOver.set(k, Math.max(lastOver.get(k) ?? -1, last[i])); }
    return { ri, seq, rows, ends, lv, far, left, last };
  });
  for (const { ri, seq, rows, ends, lv, far, left, last } of ways) {
    for (const l of far) if (l) latest = Math.max(latest, l.min);
    // stop to stop: a run passed end to end on a round trip starts and ends at the Center, a cut of nothing
    for (let i = 1; i < seq.length; i++) {
      for (const k of i === 1 ? [0, 1] : [i]) if (last[k] !== null) { ran.add(ri); if (c.min > last[k]) stopsBy.add(seq[k]); else { stopsDue.add(seq[k]); running.add(ri); (dueAt.get(seq[k]) || dueAt.set(seq[k], new Set()).get(seq[k])).add(ri); } }
      if (last[i] === null || last[i - 1] === null || seq[i] === seq[i - 1]) continue;
      const by = lastOver.get(roadKey(ri, seq[i - 1], seq[i]));
      if (c.min > by) { stretches.push([ri, seq[i - 1], seq[i]]); continue; }
      over = false;
      // left the near stop on its way to the far one, the same trip's last call at both, and no bus after it
      if (last[i] === by && c.min > left[i - 1] && (ends[i] !== null || rows[i].trip === rows[i - 1].trip)) {
        const b = busOn(rows[i - 1].trip), from = lv[i - 1].min, to = last[i];
        const f = to > from ? Math.max(0, Math.min(1, (c.min + c.sec / 60 - from - 1) / (to - from))) : 0;
        stretches.push([ri, seq[i - 1], seq[i], b ? { lat: +b.bus.lat.toFixed(5), lon: +b.bus.lon.toFixed(5) } : null, +f.toFixed(2)]);
      }
    }
  }
  // The shuttle and POOL by their listed hours, each loop's end and POOL's in the night's too.
  const ends = shuttleEnds(c), poolEnd = poolEndOn(c);
  if (ends) latest = Math.max(latest, ...ends);
  if (poolEnd !== null) latest = Math.max(latest, poolEnd);
  const loops = new Set(ends ? ends.flatMap((e, ri) => c.min >= e ? [ri] : []) : []);
  const loopOn = si => { const u = ends && U.sharedByCvtd[si]; return !!u && U.stops[u.i].routes.some(ri => !loops.has(ri)); };
  const stops = new Set([...stopsBy].filter(si => !stopsDue.has(si) && !loopOn(si)));
  // a stop with no call today (shut by a notice): with its routes, once every one of them out today is done
  D.stops.forEach((s, si) => { if (!stopsBy.has(si) && !stopsDue.has(si) && s.routes.some(ri => ran.has(ri)) && !s.routes.some(ri => running.has(ri)) && !loopOn(si)) stops.add(si); });
  const wears = new Map();
  D.stops.forEach((s, si) => {
    const due = dueAt.get(si), first = due && s.routes.find(ri => due.has(ri));
    if (first !== undefined && first !== null) { if (first !== s.routes[0]) wears.set(si, ['c', first]); }
    else if (loopOn(si)) wears.set(si, ['u', U.stops[U.sharedByCvtd[si].i].routes.find(ri => !loops.has(ri))]);
  });
  day = over && latest >= 0 && c.min >= latest + NIGHT_OVER ? NONE : { stretches, stops, loops, pool: poolEnd !== null && c.min >= poolEnd, wears, routes: new Set([...ran].filter(ri => !running.has(ri))) };
  return day;
}
/** Each shuttle loop's end today by USU's listed hours; null on a day it doesn't run. */
function shuttleEnds(c) {
  const svc = U && U.service;
  if (!svc || !svc.days[(dayFrom(c.ymd).dow + 6) % 7]) return null;
  return U.routes.map(r => Math.max(svc.end, (svc.late || {})[r.name] || 0));
}
/** POOL's end today by its hours (poolRunning's); null on a day it doesn't run. */
function poolEndOn(c) {
  const span = poolSpan(c.ymd);
  return span ? span[1] : null;
}
/** A picked route, or a bus's loop, drawn on top at full strength; every other line faded back. With a way on drawn
 *  from a bus or stop (`soft`), everything fades back, the lit route too, so the way stands out from the road. */
function litLines(m, lines, loops, soft = false) {
  m.setFilter('route-on', ['in', ['get', 'route'], ['literal', lines]]);
  if (m.getLayer('seen-ways')) { m.setPaintProperty('seen-ways', 'line-width', seenWidth(lines)); m.setPaintProperty('seen-casing', 'line-width', seenWidth(lines, 2)); }
  m.setFilter('route-arrows', ['in', ['get', 'route'], ['literal', soft ? [] : lines]]);   // a way on's strands carry the arrows then
  m.setFilter('usu-line-on', ['in', ['get', 'id'], ['literal', loops]]);
  if (m.getLayer('usu-on-edge')) m.setFilter('usu-on-edge', ['all', ['==', ['get', 'edge'], true], ['in', ['get', 'id'], ['literal', loops]]]);
  const any = lines.length > 0 || loops.length > 0 || soft, dk = dark();
  if (m.getLayer('route-arrows-all') && !hubOn && !MT.R) m.setLayoutProperty('route-arrows-all', 'visibility', any ? 'none' : 'visible');   // something picked: its own arrows
  m.setPaintProperty('route-on', 'line-color', ['get', soft ? (dk ? 'dsoft' : 'soft') : dk ? 'dcolor' : 'color']);
  // Nothing picked: the stretches the day's last bus has been by (doneToday) drawn faded at the town's zoom, what's
  // still to be run tonight standing out; in at the streets, every line as ever.
  const own = dk ? 'dcolor' : 'color', gone = dk ? 'dgone' : 'gone';
  m.setPaintProperty('route-lines', 'line-color', any ? ['get', gone] : townFade(['get', own], ['get', gone]));
  m.setPaintProperty('route-lines', 'line-opacity', any ? 1 : faintAt ? 0.4 : 0.75);   // the Center's board up: its lines at half strength (FAINT)
  // the shuttle's loops faded back by colour too, not see-through: two on one road didn't add up the way Connect's don't
  m.setPaintProperty('usu-lines', 'line-color', any ? ['get', 'gone'] : townFade(['get', 'color'], ['get', 'gone']));
  m.setPaintProperty('usu-lines', 'line-opacity', ['case', ['get', 'approx'], 0.35, 0.9]);
  if (m.getLayer('usu-edge')) m.setPaintProperty('usu-edge', 'line-opacity', any ? 0.3 : townFade(0.8, 0.3));
}

/** `go`: to the stop's page (a tap); false, the stop picked on the map alone (a page already up, a shuttle stop's at
 *  the same pole). */
function select(id, app, fly = false, zoomIn = false, go = true) {
  clearSpot();
  const si = id ? D.stopById[id] : undefined;
  // A route in view (its page, or the Map tab's route) stays in view for a stop of its own, or none: its times stay.
  const keep = focusRoute !== undefined && (si === undefined || stop(si).routes.includes(focusRoute));
  // A stop draws the way its buses go on from it (both ways of a road can't be told apart lit whole); the hub, where
  // every route calls, lights them all.
  selected = id; selectedBus = null; selectedU = null; uHilite = ''; hiLoops = []; ringed = null; wantRing = null; hiLines = keep ? [focusRoute] : si !== undefined && stop(si).hub ? [...stop(si).routes] : [];
  if (!keep) focusRoute = undefined;
  applySelection();
  routeTimesSoon(focusRoute !== undefined ? focusRoute : null, now());
  const card = col.querySelector('#mapcard');
  if (!id) { card.classList.remove('open', 'peek'); return; }
  if (si === undefined) return;
  const s = stop(si);
  if (!go) return;
  // A stop is its page, wherever it's tapped: a phone's is the map with the page as its sheet, opening down to the
  // next buses; beside the panel, the panel's. There was a card first, the page's first lines again with an Open
  // button under them, a tap more for what was already there.
  if (new RegExp('^#/stop/' + id + '(?:[/?]|$)').test(location.hash)) {
    // Tapped again on the map: closer in.
    if (zoomIn === 'closer') frame([s.lon, s.lat], { zoom: Math.min(18, Math.max(16, map.getZoom() + 1.5)), duration: 650 });
    return;
  }
  // From one stop to the next on the map, the address replaced: Back is the map, not each stop tapped on the way. In
  // place with its entry's state (asPage): a second stop's sheet swiped away then steps Back to the map.
  const to = '#/stop/' + id;
  if (STOP_PAGE.test(location.hash)) replaceTo(to); else openTo(to);
}
/** A stop's page, or a shuttle stop's (or an old link to either on the map): the address a stop tapped replaces. */
const STOP_PAGE = /^#\/(stop\/|usu\/(?!route\/)|map\/(\d|usu\/))/;
/** What can wait a frame: a card drawn and on screen first, the tap answered at once; its times worked out and put in
 *  just after, the first chance the phone has once that frame is painted. */
const afterPaint = f => requestAnimationFrame(() => setTimeout(f, 0));
/** The routes (and shuttle loops) drawn within r px of a point: a road's, as a tap takes them and a hover lights them. */
function linesNear(p, r) {
  const layers = ['route-hover', 'route-on', 'route-lines', 'usu-line-on', 'usu-lines'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  const fs = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers });
  return { rs: [...new Set(fs.filter(f => f.source !== 'ulines').map(f => f.properties.route))].sort((a, b) => a - b), us: [...new Set(fs.filter(f => f.source === 'ulines').map(f => f.properties.id))] };
}
/** The pointer over a route, a shuttle loop or a stop, on a desktop: drawn up on the map, and their badges in the panel
 *  ringed. From the panel (a badge, a stop's row) or the map (its lines) alike; nothing, everything back. */
let hoverKey = '';
export function hover({ rs = [], us = [], stop = '' } = {}) {
  // Only on the home page with nothing picked: anywhere else, or with a stop, bus, route or way up, the map is already
  // saying something, and a line lit under the pointer would talk over it.
  const quietHome = ['', '#', '#/'].includes(location.hash) && selected === null && selectedBus === null && selectedU === null && !uHilite
    && focusRoute === undefined && !hiLines.length && !hiLoops.length && !JR && !MT.R && !hubOn && !spotUp;
  if (!quietHome) rs = [], us = [], stop = '';
  const key = rs.join(',') + '|' + us.join(',') + '|' + stop;
  if (key === hoverKey || !map || !ready) return;
  hoverKey = key;
  map.setFilter('route-hover', ['in', ['get', 'route'], ['literal', rs]]);
  if (map.getLayer('usu-hover')) map.setFilter('usu-hover', ['in', ['get', 'id'], ['literal', us]]);
  map.setFilter('stop-hover', ['==', ['get', 'id'], stop]);
  for (const el of document.querySelectorAll('.hov')) el.classList.remove('hov');
  for (const ri of rs) for (const el of document.querySelectorAll(`[data-r="${ri}"]`)) el.classList.add('hov');
  for (const id of us) for (const el of document.querySelectorAll(`[data-u="${CSS.escape(id)}"]`)) el.classList.add('hov');
}
/** A POOL pickup point's card: what it is, when it runs, how to book. Nothing to time: the ride comes when booked. */
export function selectPool(id, app) {
  const s = POOL && POOL.byId.get(id);
  if (!s) return;
  clearSpot();
  selected = null; selectedBus = null; selectedU = null; uHilite = ''; hiLines = []; hiLoops = []; focusRoute = undefined;
  applySelection();
  const card = col.querySelector('#mapcard');
  const ua = navigator.userAgent, appHref = /iPhone|iPad|iPod/.test(ua) ? POOL.ios : POOL.android;
  // Its bus stop out of the timetable (tools/pool.py marks it gone each night it's missing, and not once it's back):
  // not served for now, as during construction.
  const shut = s.gone ? html`<div class="callout alert">${icon('ban', 20)}<div><b class="warnmark">Not served right now</b><div class="sub">The bus stop here is out of service right now.</div></div></div>`
    : poolClosed(s) ? html`<div class="callout alert">${icon('ban', 20)}<div><b class="warnmark">Pickup closed</b><div class="sub">The bus stop here is closed, so the pickup is too. Book from the nearest open pickup instead.</div></div></div>` : !poolRunning() ? html`<div class="callout">${icon('moon', 20)}<div><b>POOL isn't running right now</b><div class="sub">${poolHours()}.</div></div></div>` : '';
  card.innerHTML = html`<div class="grip"></div><div class="head"><span class="eyebrow">POOL pickup · on demand · zero fare</span><div class="name"><span>${s.name}</span></div>${shut}
      <div class="muted">${D.agency.brand}'s on-demand ride around ${POOL.towns.slice(0, 4).join(', ')}: book it and a van comes to this point. Same-day bookings twenty minutes ahead or more.</div>
      <div class="muted">${poolHours()}.</div></div>
    <div class="open"><a class="btn btn-primary btn-lg btn-block blueprint" href="${appHref}" target="_blank" rel="noopener">${corners()}Book in the On-Demand app</a><a class="btn btn-secondary btn-lg blueprint" href="tel:${POOL.phone}">Call</a></div>`;
  card.classList.remove('hidden');
  requestAnimationFrame(() => {
    card.classList.add('open');
    frame([s.lon, s.lat], { zoom: Math.max(map.getZoom(), 15), duration: 650, essential: true });
  });
}


function notice(clockNow) {
  const n = col.querySelector('#mapnotice');
  if (!n) return;
  // A phone's compass sits under it, however tall it is (one line, or opened): it was on top of the compass.
  if (!n._size) { n._size = new ResizeObserver(() => { const h = n.offsetHeight; col.style.setProperty('--notice-h', h ? h + 4 + 'px' : '0px'); }); n._size.observe(n); }
  if (agencyRuns(clockNow.ymd)) { n.innerHTML = ''; return; }
  const resume = nextServiceDay(clockNow);
  // The first buses of that day from the Transit Center, and when most routes are running (routes leaving together):
  // the early routes (12 and 15 at 5:00) start well before the rest, and a rider needing one mustn't read 6:30.
  let first = '', t0 = Infinity;
  if (resume) {
    const deps = D.stops.flatMap((s, si) => s.hub ? timesOn(si, resume) : []);
    t0 = Math.min(...deps.map(t => t.min));
    const early = [...new Set(deps.filter(t => t.min === t0).map(t => t.r))].sort((a, b) => a - b);
    const pulse = nextPulse(1, clockNow).find(p => p.ymd === resume);
    const names = [...new Set(early.map(ri => isLoop(ri) ? D.routes[ri].long : familyKey(ri)))];   // 16, not '16 AM'
    const which = early.length && early.length < 5 ? ` (${early.every(ri => !isLoop(ri)) ? (names.length > 1 ? 'routes ' : 'route ') : ''}${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]})` : '';
    if (isFinite(t0)) first = ` The first leave the ${D.hub.name} at ${clockText(t0)}${which}${pulse && pulse.min > t0 ? `; most routes start at ${clockText(pulse.min)}` : ''}.`;
  }
  // One line over the map, the rest a tap away; closed, it stays closed the rest of the day on this phone. A holiday's
  // name is in the rest: on the line, 'No service today · Thanksgiving Day · resumes F…' lost when on a phone.
  // The time is the Center's first bus: over a stop's page it read as the stop's, which says its own (5:00 and 6:14).
  let shut = null;
  try { shut = localStorage.getItem('cr-notice-shut'); } catch { /* storage refused: it shows */ }
  if (shut === clockNow.ymd) { n.innerHTML = ''; return; }
  const open = n.dataset.open === clockNow.ymd;
  n.innerHTML = html`<div class="callout notice-min${open ? ' open' : ''}">${icon('moon', 18)}<button type="button" class="nm-text" aria-expanded="${open ? 'true' : 'false'}"><b>No service today</b>${resume ? html`<span> · resumes ${dayName(resume, true)}${isFinite(t0) && !location.hash.includes('/stop/') ? ' ' + clockText(t0) : ''}</span>` : ''}${open ? html`<span class="sub">${holidayOn(clockNow.ymd) ? offDayWords(clockNow.ymd) + ' ' : ''}${resume ? `Buses resume ${fmtDay(resume)}.` : ''}${first}</span>` : ''}</button><button type="button" class="nm-x" aria-label="Hide for today">${icon('close', 18)}</button></div>`;
  n.querySelector('.nm-text').onclick = () => { n.dataset.open = open ? '' : clockNow.ymd; notice(clockNow); };
  n.querySelector('.nm-x').onclick = () => { try { localStorage.setItem('cr-notice-shut', clockNow.ymd); } catch { /* storage refused: hidden till the page reloads */ } n.innerHTML = ''; };
}

// ---- the shuttle, live
/** Buses follow their loops' curve: full size and tappable from zoom 14 up, shrinking below that, and
 *  bare arrows nobody can tap below 13, so a valley-wide view isn't a pile of overlapping badges. */
// Written only when it changes, in steps of a tenth: set every frame of a zoom, the size restyled every bus marker
// (and redrew its shadow) at every frame, which a cheap tablet's zoom felt as a low frame rate. A few steps across a
// zoom look the same.
let busScaleAt = null, busSmallAt = null;
function busScale() {
  if (!map) return;
  const z = map.getZoom() + zoomBias;   // a bigger screen's buses grow sooner, with its stops
  const scale = (Math.round((z >= 14 ? 1 : z >= 12 ? 0.45 + (z - 12) * 0.275 : Math.max(0.2, 0.45 - (12 - z) * 0.125)) * 10) / 10).toFixed(1), small = z < 13;
  const c = map.getContainer();
  if (scale !== busScaleAt) { busScaleAt = scale; c.style.setProperty('--bus-scale', scale); }
  if (small !== busSmallAt) { busSmallAt = small; c.classList.toggle('bus-small', small); }
}
const ARROW = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3 20 20l-8-4-8 4z"/></svg>';
// A Connect bus close in wears its route's number in its ring, upright, and a notch on the ring's edge the way it heads
// (app.css): Connect's colours come in near pairs (1, 2, 3 and 12; 5 and 15; 6 and 7; 9 and 11), and an arrow alone
// left the rider guessing which route a bus was. Far off, the hollow arrow.
const NUM = '<b class="bus-num"></b><i class="bus-head"></i>';
/** The number on a Connect bus: its route's as its badge sets it large ('16' of 16 AM and 16 PM, never out together),
 *  or a loop's letter. A route named in words (the Pumpkin Walk) has none and keeps its arrow, as would one of three
 *  figures, too wide for the ring. */
const busNum = ri => { const s = D.routes[ri].short.split(' ')[0]; return /^(\d{1,2}|[A-Z])$/.test(s) ? s : ''; };
/** The ink on a bus's marker: dark on a light colour (the Green Loop's white arrow vanished on its green), white on the rest. */
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 170 ? '#101214' : '#ffffff';
}
// An Aggie shuttle's: an A, its apex the way it heads. Close in solid (its counter a hole); far off in strokes, two legs
// and a crossbar low, the paper filling the A's top as it does Connect's hollow arrows: an arrowhead first, its legs
// short tails (app.css shows the one it wants).
const ARROW_A = '<svg viewBox="0 0 24 24" fill="currentColor"><path class="af" fill-rule="evenodd" d="M12 3 20 20H17L15.12 16H8.88L7 20H4ZM12 9.37 13.71 13H10.29Z"/><path class="as" d="M12 3.5 17.35 16.5H6.65ZM6.65 16.5 5 20.5M17.35 16.5 19 20.5"/></svg>';
/** A bus fades when the rider has lit something else: a Connect route or a shuttle loop that isn't its own. */
/** A way drawn for another day: no bus out now is one of its. */
const wayLater = () => !!(JR && JR.plan && JR.plan.ymd !== now().ymd);
/** A run drawn: the bus running it (or the feed's for it), today; none else is its. The route's every bus was bright
 *  on it, and the 5:30 twelve half way to Hyrum stood on the 6:00's line as if it were the 6:00's. */
function runBusId() {
  const R = MT.R;
  if (!R || R.trip === undefined || R.ymd !== now().ymd) return null;
  const b = rideBus({ t: { trip: R.trip } });
  return b ? b.id : null;
}
function dimBus(m) {
  if (wayLater()) return true;
  if (MT.R) return m.id !== runBusId();
  if (JR && JR.appBus) return m.id !== JR.appBus;   // a way drawn with its bus coming: that bus alone, the rest dim
  const hl = hubLit();
  if (hl) return !hl.ids.includes(m.id);   // lit from the Center's board: those buses, the rest dim
  const on = hiLines.length ? hiLines : runRoutes;
  if (m.kind === 'c') return (on.length > 0 && !on.includes(m.ri)) || hiLoops.length > 0;
  // A shuttle's too when a Connect route or bus is up, as Connect's are when a loop is: they stayed full strength.
  return (hiLoops.length > 0 && !hiLoops.includes(U.routes[m.ri].id)) || (on.length > 0 && !hiLoops.length);
}
/** A bus's marker as the map is now: dimmed, lit, or on a way drawn not its own, not there at all (the buses parked
 *  at the Center, dimmed, lay over the way's end ring there, five deep). */
function paintBus(m) {
  const dim = dimBus(m);
  m.el.classList.toggle('dim', dim);
  m.el.classList.toggle('lit', litBus(m));
  m.el.classList.toggle('away', !!JR && dim);
}
/** A bus on a lit route or loop: drawn at full size and tappable however far out the map is zoomed. */
function litBus(m) {
  if (wayLater()) return false;
  if (MT.R) return m.id === runBusId();
  if (JR && JR.appBus) return m.id === JR.appBus;
  const hl = hubLit();
  if (hl) return hl.ids.includes(m.id);
  return m.kind === 'c' ? hiLines.includes(m.ri) || runRoutes.includes(m.ri) : hiLoops.includes(U.routes[m.ri].id);
}
const OFF_GREY = '#8a8d91';
/** Every bus with a fix, shuttle and Connect alike, moved or placed; the ones gone from the feeds removed. */
/** On a wide screen the panel covers the map's left or, set so (Settings), its right: 420 px, or as wide as the
 *  Center's All day takes. The map keeps its centre in the part you can see, easing across as the panel slides, so the
 *  place you were looking at stays put. It was 420 always: beside All day the Center was framed under the panel. */
let padW = null, padSide = null, padOn = false;
const panelRight = () => document.documentElement.dataset.panel === 'right';
// The panel's room, eased in with every move that follows it: a move started while the panel's padding is still
// easing (a stop picked as the Map tab opens) would stop it partway and leave the map off centre.
const pad = () => panelRight() ? { left: 0, top: 0, right: padW || 0, bottom: 0 } : { left: padW || 0, top: 0, right: 0, bottom: 0 };
/** The valley's edges, which the map keeps within. MapLibre's own limit (maxBounds) measures the whole map, not the
 *  part left clear beside the panel, so it stopped short of the east edge by half the panel and let the west run on
 *  under it. This one keeps the part you can see inside the edges, and zooms in as far as it takes to. */
const EDGE = [[-112.4, 41.3], [-111.3, 42.4]];
let boxSeen = null;
let cardOver = 0;   // how much of the map's foot a phone's directions card covers, as last framed (frameWay)
function keepIn(c, z) {
  const zoom = Math.min(Math.max(+z, 8), 19);
  if (!map) return { center: c, zoom };
  // Asked several times a frame; the box's size, read, has the page laid out there and then. On the move, the last look does.
  const el = map.getContainer(), t = performance.now();
  if (!boxSeen || !map.isMoving() || t - boxSeen.t > 100) boxSeen = { t, w: el.clientWidth, h: el.clientHeight };
  const p = map.getPadding(), vw = boxSeen.w - p.left - p.right, vh = boxSeen.h - p.top - p.bottom;
  if (vw <= 0 || vh <= 0) return { center: c, zoom };
  // Under a phone's card is not a part you can see either: with the directions' card pulled up, a long trip framed in the
  // strip above it needs the map's foot past the south edge. Held inside, the way slid under the card, Preston in its place.
  const under = Math.min(cardOver, vh - MIN_ROOM);
  const mx = lng => (lng + 180) / 360, my = lat => (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2;
  const lngOf = x => x * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  let ws = 512 * 2 ** zoom, z2 = zoom;
  const x0 = mx(EDGE[0][0]), x1 = mx(EDGE[1][0]), y0 = my(EDGE[1][1]), y1 = my(EDGE[0][1]);
  const need = Math.max(vw / ((x1 - x0) * ws), (vh - under) / ((y1 - y0) * ws));
  if (need > 1) { z2 = zoom + Math.log2(need); ws = 512 * 2 ** z2; }
  const hx = vw / 2 / ws, hy = vh / 2 / ws, foot = hy - under / ws, x = mx(c.lng), y = my(c.lat);
  const cx = x1 - x0 <= 2 * hx ? (x0 + x1) / 2 : Math.min(Math.max(x, x0 + hx), x1 - hx);
  const cy = y1 - y0 <= hy + foot ? (y0 + y1 + hy - foot) / 2 : Math.min(Math.max(y, y0 + hy), y1 - foot);
  return { center: new maplibregl.LngLat(lngOf(cx), latOf(cy)), zoom: z2 };
}
/** How far down the map the search bar and any notice over it reach. */
function topCover() {
  const top = map.getContainer().getBoundingClientRect().top;
  let cover = 0;
  for (const el of col.querySelectorAll('.mapbar, #mapnotice, #pk-deco .pk-swag, #hol-deco .hol-swag')) { const r = el.getBoundingClientRect(); if (r.height && !el.classList.contains('hidden')) cover = Math.max(cover, r.bottom - top); }
  return cover;
}
/** The part of the map left clear, as its margins: the search bar and any notice across the top; on a phone the sheet
 *  up over the bottom (the run's, or the map's card as it rests, the Center's board down to where it rests); on a
 *  wide screen the card in its bottom right corner, a column the map's height. The panel is the map's own padding
 *  (pad) already. */
function room() {
  const card = col.querySelector('#mapcard'), H = map.getContainer().clientHeight, r = { top: topCover(), bottom: 0, left: 0, right: 0 };
  const up = !!card && card.classList.contains('open') && getComputedStyle(card).visibility !== 'hidden';
  if (!wide()) {
    const rs = document.querySelector('#runsheet .rs');
    r.bottom = rs ? rs.offsetHeight : !up ? 0 : boardCard(card) && sheetRest ? H - sheetRest : card.offsetHeight;
  } else if (up) r[panelRight() ? 'left' : 'right'] = card.offsetWidth + 16;   // the card in the corner across from the panel
  return r;
}
const MIN_ROOM = 120;   // what's framed gets this much height at least, whatever covers the map
/** Where a place goes in the room left (room): a shape (bounds) fitted with a margin round it, between minZoom and
 *  maxZoom; a point ([lon, lat]) at `zoom`, or the map's own. Its middle in the room's middle at whatever zoom it
 *  comes to (a fit's own centre is right only at the fit's own zoom). `bearing`: turned so (unset, as it is). */
function frameCam(target, { margin, zoom, minZoom = 0, maxZoom = 19, bearing } = {}) {
  if (!target) return null;   // (a shape not made yet)
  const r = room(), H = map.getContainer().clientHeight, m = margin ?? (wide() ? 40 : 16);
  const p = { top: r.top + m, bottom: r.bottom + m, left: r.left + m, right: r.right + m };
  p.bottom = Math.min(p.bottom, Math.max(m, H - p.top - MIN_ROOM));
  const brg = bearing ?? map.getBearing();
  let z = zoom ?? map.getZoom(), center = target;
  if (!Array.isArray(target)) {
    if (target.isEmpty()) return null;
    const cam = map.cameraForBounds(target, { padding: p, maxZoom, bearing: brg });
    if (!cam) return null;
    z = cam.zoom; center = midOf(target);
  }
  return { center, zoom: Math.min(maxZoom, Math.max(minZoom, z)), bearing: brg, offset: [(p.left - p.right) / 2, (p.top - p.bottom) / 2] };
}
/** Framed: every stop, route, run, way, the Center, a spot, an alert's stops, all in the one room, the one way. There
 *  were five reckonings of the room (the panel alone, the search bar and a run's sheet, those and a phone's card, a
 *  card's corner for a point, the Center's own) and nine margins among them, and a fix to one missed the rest. */
function frame(target, { duration = 600, essential = false, ...o } = {}) {
  settlePad();
  const c = frameCam(target, o);
  if (c) map.easeTo({ ...c, duration, essential });
  return c;
}
/** A box's middle as the map draws it (Mercator), not its latitudes' average. */
function midOf(b) {
  const my = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)), y = (my(b.getNorth()) + my(b.getSouth())) / 2;
  return [(b.getWest() + b.getEast()) / 2, (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI];
}
let padUntil = 0;
const settlePad = () => { const p = map.getPadding(), q = pad(); if (p.left !== q.left || p.right !== q.right) map.setPadding(q); };
/** The panel's width as drawn, and the map's notice and the Pumpkin Walk's vine beside it (app.css --side-w). */
function sideWidth() {
  const s = document.getElementById('side'), w = s ? s.offsetWidth : 0;
  return w > 0 ? w : 420;
}
let sideWatch = null;
function panelPad(app) {
  padOn = wide() && app.route.name !== 'map';
  // Watched, not only measured here: the panel's page can be drawn after the map's, and All day widens it with no
  // redraw of the map at all (Board and All day, a window made narrower).
  if (!sideWatch && document.getElementById('side')) {
    sideWatch = new ResizeObserver(() => { if (padOn) repad(sideWidth(), 250); });
    sideWatch.observe(document.getElementById('side'));
  }
  repad(padOn ? sideWidth() : 0, 0);   // the panel is simply there, so the map is too
}
function repad(want, duration) {
  const side = panelRight() ? 'right' : 'left';
  document.documentElement.style.setProperty('--side-w', (want || 420) + 'px');
  if (want === padW && side === padSide) return;
  padW = want; padSide = side;
  padUntil = Date.now() + 300;   // a move then is the panel's, not the rider's: a stop picked with it still goes to the stop
  map.easeTo({ padding: pad(), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : duration });
}

/** The Map tab tapped again: the whole of Logan, north up, nothing picked. */
/** The Map tab's own view: where the service is, from the timetable, not a point picked by hand. Each stop weighed by
 *  its departures in a day (today's, or the next day with buses), the middle 80% of them north to south and east to
 *  west, and the Transit Center; framed to the screen as anything else is. Logan, North Logan, Hyde Park, Providence,
 *  River Heights; the long arms (Smithfield, Richmond, Hyrum, Wellsville) run off its edges. It was a point 800 m
 *  south of the Center at zoom 13 on every screen: downtown alone on a phone, the north end cut off on a desktop. */
let homeB = null;
function homeBounds() {
  if (homeB) return homeB;
  let ymd = now().ymd;
  if (!agencyRuns(ymd)) ymd = nextServiceDay(now()) || ymd;
  const pts = [];
  D.stops.forEach((s, i) => { const n = timesOn(i, ymd).length; if (n) pts.push([s.lon, s.lat, n]); });
  if (!pts.length) return null;
  const at = (k, p) => {
    const xs = pts.map(x => [x[k], x[2]]).sort((a, b) => a[0] - b[0]), total = xs.reduce((t, x) => t + x[1], 0);
    let acc = 0;
    for (const [v, w] of xs) { acc += w; if (acc >= p * total) return v; }
    return xs[xs.length - 1][0];
  };
  const b = new maplibregl.LngLatBounds([at(0, 0.1), at(1, 0.1)], [at(0, 0.9), at(1, 0.9)]);
  if (D.hub) b.extend([D.hub.lon, D.hub.lat]);
  return (homeB = b);
}
const HOME_FIT = { bearing: 0, maxZoom: 14 };
let meGeo = null;   // the rider's last fix, as the map has it
/** The near view: the rider and the four stops the home page lists as nearest, marked with their names, wherever they
 *  are in the valley (20 km of a stop: downtown it's their block, from Fairview Lewiston's and Franklin's). Without a
 *  fix, or out of the valley, the town's own view. (It was the town stretched to take them in, and them close up.) */
function homeView(geo) {
  const b = homeBounds(), fit = { ...HOME_FIT };
  // At the Transit Center: the Center and the first stop each route makes on its way out (within 700 m, a walk): every
  // way out in view, Main Street and 500 North, Route 9 west, marked with their names. Its nearest street stops were a
  // ring two blocks off, Main just out of the picture.
  if (b && geo && D.hub && distance(geo.lat, geo.lon, D.hub.lat, D.hub.lon) <= 150) {
    const outs = firstStopsOut().filter(si => distance(D.hub.lat, D.hub.lon, D.stops[si].lat, D.stops[si].lon) <= 700);
    if (outs.length) {
      const box = new maplibregl.LngLatBounds([geo.lon, geo.lat], [geo.lon, geo.lat]).extend([D.hub.lon, D.hub.lat]);
      for (const si of outs) box.extend([D.stops[si].lon, D.stops[si].lat]);
      return [box, { ...fit, maxZoom: 16, margin: wide() ? 80 : 56 }, outs.map(si => D.stops[si].id)];
    }
  }
  const four = geo ? nearFour(geo).filter(x => x.d < 20000) : [];
  if (!b || !four.length) return [b, fit];
  const out = new maplibregl.LngLatBounds([geo.lon - 0.0015, geo.lat - 0.001], [geo.lon + 0.0015, geo.lat + 0.001]);   // a little round them: not on the edge
  for (const x of four) out.extend([D.stops[x.i].lon, D.stops[x.i].lat]);
  return [out, { ...fit, maxZoom: 16, margin: wide() ? 80 : 56 }, four.map(x => D.stops[x.i].id)];   // room for their names
}
/** The first stop each route makes after the Transit Center, from the timetable's stop orders: where each way out
 *  goes. Worked out once. */
let outsOf = null;
function firstStopsOut() {
  if (outsOf) return outsOf;
  const set = new Set();
  for (const r of D.routes) for (const seq of Object.values(r.stops || {})) for (let k = 0; k < seq.length - 1; k++) if (D.stops[seq[k]].hub && !D.stops[seq[k + 1]].hub) set.add(seq[k + 1]);
  return (outsOf = [...set]);
}
/** The rider's four nearest stops, as the home page lists them (its big one and the three beneath): by the walk. */
const nearFour = g => byWalk(nearest(g.lat, g.lon, 24).filter(x => !D.stops[x.i].hub), g.lat, g.lon).slice(0, 4);
let nearBy = null, nearIds = [];   // whose marks they are (the near view's, 'home', or a no-way map's, 'none'), and which
/** Marked at any zoom, with their names: out in the valley the near view is wider than stops are drawn. Kept, and put
 *  on the map once its style is in (a first open straight onto the near view marks them before it is), or again. */
function markNear(ids = [], by = null) {
  nearBy = ids.length ? by : null; nearIds = ids;
  if (!map || !map.getLayer('stops-near')) return;
  for (const id of ['stops-near', 'stops-near-labels']) map.setFilter(id, ['in', ['get', 'id'], ['literal', ids]]);
}
/** The Map tab's view: the near view on arriving, and the town's (without the rider) when it's tapped again on the map
 *  with a fix, from the near view untouched or from the town's already: one way, out. Moved off the near view first,
 *  a tap brings it back. */
let townTap = false;
function frameHome(app, duration, again = false) {
  // At the Transit Center (150 m, as the home page's card has it) the tab opens on the town: the Center close up is its
  // own tab, and what the map adds there is the routes and the buses on their way in. The locate button still gives
  // the streets round about.
  const atHub = !!app.geo && !!D.hub && distance(app.geo.lat, app.geo.lon, D.hub.lat, D.hub.lon) <= 150;
  const town = !!app.geo && (atHub || again && (townTap || !movedSinceHome()));
  if (town) { townTap = true; homeRest = null; markNear(); frame(homeBounds(), { ...HOME_FIT, duration }); return; }
  toNear(app.geo, duration);
  townTap = false;
}
/** The near view framed (by either button), and where the map comes to rest noted, for the Map tab's next step. */
function toNear(geo, duration) {
  const [t, f, ids] = homeView(geo);
  markNear(/^#\/map/.test(location.hash) ? ids : [], 'home');   // the map made under another page (a stop, directions): theirs, not these
  const rest = () => { const c = map.getCenter(); homeRest = { zoom: map.getZoom(), lat: c.lat, lon: c.lng }; };
  map.once('moveend', rest);
  if (!frame(t, { ...f, duration })) { map.off('moveend', rest); rest(); }
}
/** Where the map is first made (before it has a size to fit the home view to): the home view's middle. */
const homeCentre = () => { const b = homeBounds(); return b ? b.getCenter().toArray() : [D.hub.lon, D.hub.lat]; };
let resetDue = false;   // asked for as the Map tab opens: done once it's drawn (the panel's room going would stop it)
export function resetView(app, once = false, to = null, jump = false, due = false) {
  if (once) { resetDue = true; return; }
  if (!map) return;
  selectedBus = null; selectedU = null; lastFocused = null; hubTurned = false; northDue = false;
  focusRoute = undefined; ringed = null; wantRing = null;   // a route up goes too: select() alone would keep it lit
  select(null, app);
  // Back from the Center (jump 'hub'): the flight there in reverse, the half turn unwound, as briefly; at once where
  // the flight in was (less motion asked for, a weak device).
  const backTo = !to && jump === 'hub' && homeView(app.geo)[0];   // back from the Center to the near view: flown only if the Center's in it
  const still = jump === true || matchMedia('(prefers-reduced-motion: reduce)').matches || jump === 'hub' && (WEAK || !hubFlew || (backTo && !backTo.contains([D.hub.lon, D.hub.lat])));
  const duration = still ? 0 : jump === 'hub' ? 550 : 600;
  if (to) map.easeTo({ padding: pad(), center: to.center, zoom: to.zoom, bearing: 0, duration });
  else frameHome(app, duration, !due);
}
/** The Map tab from the Transit Center: the map as it was before the Center framed itself, north up, nothing picked
 *  (a tab keeps its place; a second tap is the reset). The whole of Logan when the app opened at the Center. Done
 *  once the Map tab is drawn, as the reset is. */
let beforeHub = null, backDue = false, stayOff = false, stayAt = null;
/** Leaving the Center for the Map tab, the map kept (its north button, a tap off the board): where the rider was
 *  looking, the middle of what the board left in view, to keep in the middle once the map is turned north. */
function leaveHubKept() {
  const box = map.getContainer(), r = room(), { left, right } = pad();
  // The board's own rest, not the card's state: a tap on the map has put the card away by now (select), and the
  // middle of the whole map, under the board, was kept instead of what the rider could see.
  if (!wide() && sheetRest) r.bottom = Math.max(r.bottom, box.clientHeight - sheetRest);
  const x = left + (box.clientWidth - left - right + r.left - r.right) / 2, y = (r.top + box.clientHeight - r.bottom) / 2;
  stayAt = map.unproject([x, y]); stayOff = true; replaceTo('#/map');   // in place, not a new entry: Back brought the board back
}   // stayOff: the Center left by a tap off its board, the map kept
export function leaveHub() { if (!wide() || hubTurned) backDue = true; }   // a wide screen's map moved only by the tab again: else nothing to put back
/** The Transit Center tab tapped at the Center: in on the bays, and out to the streets about it (the buses on their
 *  way in) the next, one to the other; zoomed out or panned off by hand, the bays again. On a phone its board back up
 *  if it was put away. */
export function hubAgain(app) {
  if (!map) return;
  // A phone's only: beside a wide screen's board the Center's link again is only the link.
  fitHub(false, 700, false, false, !hubOn);   // flown (fitHub: not on a weak device, nor with less motion asked for)
  if (app.route.name === 'map' && !col.querySelector('#mapcard.open > .hubsheet')) hubCard(now());
}

/** The Pumpkin Walk's tab tapped on its own page: as it opens again, the walk framed (lastFocused forgotten) and, on
 *  a phone, the card put in afresh, raised to its head (pageSheet); its page drawn after (main.js). */
export function pumpkinAgain() {
  lastFocused = null; pageShown = null; shownHash = null;   // its address acted on again (showPage's fresh), beside the map too
  const card = col.querySelector('#mapcard');
  if (card && !wide()) delete card.dataset.page;
}

/** Search the map from outside it: the header's box on a wide screen. Set once the map is up. */
export let mapSearch = () => {};

/** The shuttle's buses once its feed has gone quiet (none of its answers in a minute: isStale): grey, as a Connect bus
 *  not reporting is, its card saying when they were last heard of; ten minutes and they're off the map. They were
 *  drawn in their loops' colours for as long as the feed was down, a phone off the network on campus showing the
 *  last places it had heard of as if the buses were there, while Connect's went at a minute and a half. */
const U_GONE = 600e3;
/** A bus picked, or a road's route lit, while the map was out of sight: its way on drawn again when it's shown. */
let hiddenMissed = false;
export function liveUpdate(app) {
  if (!map) return;
  // Out of sight (a phone's other tab up), the buses are moved and nothing is drawn: a bus picked on the map, or a
  // road's one route, had its times and its way on worked out and laid out again at every word from the feed, a
  // canvas no one could see drawn 112 times in 30 s from the Stops tab. show() asks for them again.
  const shown = !!map.getContainer().clientWidth;
  if (!shown && (rtShown !== null || selectedBus || ringed || JR)) hiddenMissed = true;
  if (shown && rtShown !== null) routeTimes(rtShown, now());   // the feed's word moves a route's next buses
  if (shown && (selectedBus || ringed || JR || hubWays().length)) drawRuns();   // the line follows the bus (a way's bus, coming to it, too; the board's lit ones)
  const seen = new Set();
  // Each bus on its own, and kept only once it has a place: a shuttle report without its longitude threw as its
  // marker was placed, the marker kept with no place, and every update after threw on it before Connect's buses were
  // reached, all twenty standing still as the feed moved them on. That one isn't drawn, and the rest go on.
  const place = (b, kind, look) => {
    if (!(Number.isFinite(b.lat) && Number.isFinite(b.lon) && Math.abs(b.lat) <= 90 && Math.abs(b.lon) <= 180)) return;
    try {
      const [color, title] = look();
      let m = busMarkers.get(b.id);
      if (!m) {
        const el = document.createElement('div');
        el.className = kind === 'u' ? 'bus shuttle' : 'bus';
        el.innerHTML = '<div class="bus-marker">' + (kind === 'u' ? ARROW_A : ARROW + NUM) + '</div>' + (kind === 'u' ? '' : WREATH);   // a Connect bus's wreath, shown at Christmas (app.css)   // a shuttle bus is drawn apart: its colours are a chart's, and share Connect's
        el.onclick = ev => { ev.stopPropagation(); if (!partStack(b.id) && !cardTo('#/map/bus/' + encodeURIComponent(b.id) + '?tap=1')) selectBus(b.id, app); };
        const marker = new maplibregl.Marker({ element: el, rotationAlignment: 'map' }).setLngLat([b.lon, b.lat]);
        m = { marker, el, ri: b.ri, kind, id: b.id, num: el.querySelector('.bus-num') };
        busMarkers.set(b.id, m);
        marker.addTo(map);
      } else glide(m, b.lon, b.lat);
      seen.add(b.id);
      m.el.title = title;
      m.el.style.setProperty('--bus-color', color); m.el.style.setProperty('--bus-ink', inkOn(color));
      m.marker.setRotation(b.course);
      m.el.style.setProperty('--course', m.marker.getRotation() + 'deg');   // what its number and its count turn back by
      // Grey, off duty or not reporting, the arrow: a grey 11 would read as an 11 in service.
      const num = m.num && color !== OFF_GREY ? busNum(b.ri) : '';
      m.el.classList.toggle('num', !!num);
      if (num) { if (m.num.textContent !== num) m.num.textContent = num; m.el.style.setProperty('--num-ink', textOn(color)); }
      m.off = color === OFF_GREY;
      m.ri = b.ri; m.speed = b.speed; m.to = [b.lon, b.lat];   // where it's gliding to: in or out by that, not by where it's got
      m.el.classList.toggle('on', selectedBus === b.id || ringed === b.id);
      m.el.classList.toggle('edged', kind === 'u' && color !== OFF_GREY && uedge(b.ri));   // a black shuttle by night: outlined far off too
      paintBus(m);
    } catch (e) { console.warn('bus', b.id, e); }
  };
  const uQuiet = isStale(), uAge = live.at ? Date.now() - live.at : 0;
  if (U && uAge < U_GONE) for (const b of live.buses) place(b, 'u', () => [uQuiet ? OFF_GREY : uink(b.ri), U.routes[b.ri].name + ' · bus ' + b.name + (uQuiet ? ' · not reporting, last heard from at ' + lastSeen() : '')]);
  if (!rtStale()) for (const b of [...rt.buses, ...rt.parked]) place(b, 'c', () => { const off = offDuty(b); return [off ? OFF_GREY : dark() ? lift('#' + D.routes[b.ri].color) : '#' + D.routes[b.ri].color, routeName(b.ri, false) + ' · bus ' + b.label + (off ? ' · ' + off.toLowerCase() : (n => n ? ' · ' + busName(b.ri, n.n) : '')(busNth(b)))]; });
  for (const [id, m] of busMarkers) if (!seen.has(id)) { if (m.anim) cancelAnimationFrame(m.anim); m.marker.remove(); busMarkers.delete(id); }
  if (ready && map.getSource('crumbs')) { const g = crumbsGeo(), k = JSON.stringify(g); if (k !== crumbsKey || crumbsIn !== map.style) { crumbsKey = k; crumbsIn = map.style; map.getSource('crumbs').setData(g); } }   // the trails of buses off their routes
  if (wantIn && busMarkers.has(wantIn) && /^#\/map\/bus\//.test(location.hash)) busIn(wantIn, app);
  if (wantRing && busMarkers.has(wantRing)) ringBus(wantRing);
  if (hubOn) { hubBadges(); hubBuses(); }
  hubLabel();
  stackBuses();   // after the Center's: a bus its badge stands on isn't drawn there, and has no spot
  if (selectedBus) { if (seen.has(selectedBus)) busCard(app); else { selectedBus = null; hiLoops = []; hiLines = []; applySelection(); routeTimesSoon(focusRoute !== undefined ? focusRoute : null, now()); col.querySelector('#mapcard').classList.remove('open'); } }
}
/** Buses at one spot (three Pumpkin Walk shuttles, two of them laid over at Greenville): one marker, how many on it,
 *  the rest hidden, the bus picked the one shown; drawn one on another, the one under was never seen. Its card names
 *  the others there (alsoHere). Again at each word from the feed and as the map's zoom or turn changes. */
const STACK = 14;   // px apart on the screen: one spot
/** A bus as drawn, for how near another is one spot with it: its width on the screen, a ring's (`ring`, as scaled) or
 *  far out an arrow's (STACK; a bus lit or picked is a full ring there), and whether it shows its number. Two buses
 *  are one spot where either's number would be half covered by the other, an 11 read as a 1: nearer than half their
 *  widths together. Two arrows, or rings with no number, STACK, as before. */
function stackSize(m, ring) {
  const full = m.el.classList.contains('lit') || m.el.classList.contains('on');
  if (busSmallAt && !full) return { w: STACK, num: false };
  return { w: ring * (busSmallAt ? 1 : Number(busScaleAt) || 1), num: m.el.classList.contains('num') };
}
let stacks = new Map(), stackWired = false;   // a shown bus's id → the ids at its spot, its own first
function stackBuses() {
  if (!map) return;
  if (!stackWired) { stackWired = true; map.on('zoomend', stackBuses); map.on('rotateend', stackBuses); map.on('resize', stackBuses); }
  if (!map.getContainer().clientWidth) return;   // out of sight: no screen to be at one spot on (shown, the next word from the feed)
  // Shown for its spot: the bus picked or ringed, else one drawn full (on a route's page, the route's own), in service,
  // not one grey (a grey arrow off duty stood for the rider's 3, its number hidden under a +1), nor one dimmed. Buses
  // not drawn (on a way, not its own; at the Center, under their badges) have no spot.
  const rank = m => m.id === selectedBus || m.el.classList.contains('on') ? 0 : m.el.classList.contains('dim') ? 3 : m.off ? 2 : 1;
  const ms = [...busMarkers.values()].filter(m => m.to && !m.el.matches('.athub, .away')).sort((a, b) => rank(a) - rank(b));
  const ring = coarse() ? 30 : 22, size = ms.map(m => stackSize(m, ring));
  const near = (i, j) => size[i].num || size[j].num ? (size[i].w + size[j].w) / 2 : STACK;
  const pts = ms.map(m => map.project(m.to)), taken = new Set();
  stacks = new Map();
  ms.forEach((m, i) => {
    if (taken.has(i)) return;
    const at = ms.map((_, j) => j).filter(j => !taken.has(j) && Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < near(i, j));
    at.forEach(j => { taken.add(j); ms[j].el.classList.toggle('stacked', j !== i); });
    stacks.set(m.id, at.map(j => ms[j].id));
    let n = m.el.querySelector(':scope > .bus-n');
    if (at.length > 1) {
      if (!n) { n = document.createElement('b'); n.className = 'bus-n'; m.el.append(n); }
      n.textContent = '+' + (at.length - 1);   // how many more: a bare 2 beside a bus read as Route 2 (upright: app.css)
    } else if (n) n.remove();
  });
}
/** On a bus's card, the others at its spot, each a tap to its own. */
function alsoHere(id) {
  const others = (stacks.get(id) || []).filter(x => x !== id);
  if (!others.length) return '';
  const name = x => { const c = findBus(x); if (c) return 'Bus ' + c.label + ' · ' + routeName(c.ri, false); const u = live.buses.find(y => y.id === x); return u ? 'Bus ' + u.name + ' · ' + U.routes[u.ri].name : 'Bus'; };
  return html`<div class="alsohere">${icon('hub', 15)}<span>Also here: ${others.map((x, k) => html`${k ? ', ' : ''}<a href="#/map/bus/${encodeURIComponent(x)}?tap=1">${name(x)}</a>`)}</span></div>`;
}
/** A tap on a bus with others at its spot (+N): in till they come apart, not the card of whichever was on top (the
 *  user's word). True when it zoomed. Rings side by side want their width and a little air between centres, full size
 *  that close in (busScale); the zoom that gives the nearest two that much, about their middle. Where they'd part only
 *  past the map's deepest zoom (laid over side by side, or at one point), the tap opens as before, its card naming the
 *  others (alsoHere). */
function partStack(id) {
  const ms = (stacks.get(id) || []).map(x => busMarkers.get(x)).filter(m => m && m.to);
  if (ms.length < 2) return false;
  const pts = ms.map(m => map.project(m.to)), need = (coarse() ? 30 : 22) + 6;
  let d = Infinity;
  pts.forEach((p, i) => pts.slice(i + 1).forEach(q => { d = Math.min(d, Math.hypot(p.x - q.x, p.y - q.y)); }));
  const z = map.getZoom() + Math.log2(need / d) + 0.1;
  if (!(z <= map.getMaxZoom())) return false;   // (at one point d is 0, and z no number)
  const lon = ms.reduce((a, m) => a + m.to[0], 0) / ms.length, lat = ms.reduce((a, m) => a + m.to[1], 0) / ms.length;
  frame([lon, lat], { zoom: z, duration: 600 });
  return true;
}
// A cheap tablet (four cores or fewer, or 4 GB or less) spends its frames on the map: its buses jump to each fix.
const WEAK = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
// Move a bus marker to its new fix over 600 ms in geographic coordinates, so the
// glide survives a pan (a CSS transform transition would drag behind the map).
function glide(m, lon, lat) {
  if (m.anim) cancelAnimationFrame(m.anim);
  const from = m.marker.getLngLat();
  if (from.lng === lon && from.lat === lat) return;
  // A weak tablet, a rider who'd rather not, or a map out of sight (built early, or another tab up): straight there.
  if (WEAK || !map.getContainer().clientWidth || matchMedia('(prefers-reduced-motion: reduce)').matches) { m.marker.setLngLat([lon, lat]); return; }
  const t0 = performance.now(), dur = 600;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur);
    m.marker.setLngLat([from.lng + (lon - from.lng) * k, from.lat + (lat - from.lat) * k]);
    m.anim = k < 1 ? requestAnimationFrame(step) : null;
  };
  m.anim = requestAnimationFrame(step);
}
/** A bus's route page: a Connect bus's in the direction it's going, landing on its row; a shuttle's loop. */
function busRouteHref(id) {
  const c = findBus(id);
  if (c) return '#/map/route/' + encodeURIComponent(D.routes[c.ri].short) + (c.dir !== null && c.dir !== undefined ? '/' + c.dir : '') + '?bus=' + encodeURIComponent(id);
  const b = live.buses.find(x => x.id === id);
  return b ? '#/usu/route/' + U.routes[b.ri].id : null;
}
/** Beside a wide screen's panel, the page a bus was clicked from (a stop, the Center), and the route it opened: a click
 *  off it, on nothing, goes back there. It went to the Map tab, whatever the rider had been looking at. */
// A stop's page the bus was clicked from, its dot put down there first (a click off it): back to the page, the dot
// still down. It came back lit, the stop the rider had put away picked again.
let busFrom = null, stopDown = null;
const routeAway = () => {
  const b = busFrom; busFrom = null;
  stopDown = b && b.down && wide() && location.hash.startsWith(b.route) ? b.hash : null;
  replaceTo(b && wide() && location.hash.startsWith(b.route) ? b.hash : '#/map');   // in place, not a new entry: Back reopened the route
};
function selectBus(id, app) {
  clearSpot();
  // Beside the panel (a wide screen, off the Map tab) a bus opens its route there, as a stop opens its page.
  if (wide() && app.route.name !== 'map') { const h = busRouteHref(id); if (h) { busFrom = { hash: location.hash, route: h.split('?')[0].split('/').slice(0, 4).join('/'), down: /^#\/stop\//.test(location.hash) && selected === null }; openTo(h); return; } }
  const c = findBus(id), b = c || live.buses.find(x => x.id === id);
  selectedBus = id; selectedU = null; selected = null; uHilite = '';
  // A Connect bus draws its way on, not its whole route: the route's line, if lit, drops back so the bus's reads.
  hiLines = []; hiLoops = b && !c ? [U.routes[b.ri].id] : [];
  applySelection();
  for (const [bid, m] of busMarkers) m.el.classList.toggle('on', bid === id);
  stackBuses();   // the bus picked is the one shown at its spot
  const card = col.querySelector('#mapcard');
  if (card.dataset.roadPeek) { delete card.dataset.roadPeek; card.classList.remove('peek'); }   // a road's low card isn't the rider's size
  busCard(app, true);   // the bus at once; where it's headed next, with its minutes, the moment after
  afterPaint(() => { if (selectedBus !== id) return; busCard(app); if (c) routeTimesSoon(c.ri, now()); });   // its times along its route: the route's, if up, become this bus's; else its own appear
}
/** A Connect bus: its route and headsign, where it's headed next with the feed's minutes. */
function connectCard(b, app, bare = false) {
  const r = D.routes[b.ri], clockNow = now(), off = offDuty(b, clockNow);
  const next = bare || off ? [] : busStops(b, 5);
  const card = col.querySelector('#mapcard');
  // The word comes from the next stop the timetable has a row for: never the trip's final one, which on a loop
  // is the stop it left from, an hour's schedule earlier. Only that one left, the card just says Live.
  const at = next.find(n => !n.end);
  const dl = busDelay(b) ?? (at ? at.min - (schedAt(at.si, b) ?? at.min) : null);
  const late = dl !== null && !isLoop(b.ri) && !keptOn(b.ri) ? lateWords(heldAt(nextStopOf(b) ?? (at && at.si), dl)) : '';
  // Which of its route's buses today it is, under the route it's of: 'Blue 2', '15(1)', as Connect's dispatch names
  // them (the vehicle's own number is the line above's). It read 'Bus 2 of 3 · B2'; with the vehicle's number above
  // that was three names for one bus, and the user took 'Blue 2' (17 Nov).
  // Only here: on a ring 'B2' would read as a route of that name.
  const nth = off ? null : busNth(b, clockNow);
  // Gone by a timed stop early (rt.js watchEarly): said once, in a rider's words, and why its times ahead are early.
  const ahead = off || rtStale() ? null : leftEarly(b.trip);
  // And how often today, by the relay's record: one quiet line, as 'Bus 2 of 3 · B2' is (the user, who dispatches:
  // 'this bus missed this timepoint N times today'), each timed stop with its count.
  // Not when it'd only say again what the line on this run says (that stop, once).
  const day = off ? [] : earlyToday(b.label).filter((e, i, all) => !(all.length === 1 && e.n === 1 && ahead && ahead.si === e.si));
  const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times';
  card.innerHTML = html`<div class="grip"></div><div class="head buscard">
    <div class="top"><span class="eyebrow">Bus ${b.label} · heading ${heading(b.course)}</span>${rtStale() ? liveTag('Last seen ' + rtSeen()) : b.quiet ? liveTag('Last seen ' + clockText(now(new Date(b.quiet * 1000)).min)) : liveTag(late && !off ? 'Live · ' + late : 'Live')}</div>
    <div class="who">${badge(b.ri, 32)}<span class="mid"><span class="name">${b.h !== null && !off ? headsign({ h: b.h, r: b.ri, dir: b.dir === null ? undefined : b.dir }) : routeName(b.ri, false)}</span>${nth ? html`<span class="nth">${busName(b.ri, nth.n)}</span>` : ''}${day.length ? html`<span class="nth">Left ${day.map((e, i) => heardName(e.si).name + (i ? ' ' : ' early ') + times(e.n) + (i ? '' : ' today')).join(', ')}</span>` : ''}</span></div>
    ${ahead ? html`<div class="hours">${icon('clock', 15)}<span>Left ${heardName(ahead.si).name} at least ${ahead.by} min early, so it may be early at the stops ahead too.</span></div>` : ''}
    ${keptOn(b.ri) && !off ? html`<div class="hours">${icon('info', 15)}<span>Its times are from an old timetable (${keptDay(b.ri)}), so we can't tell if this bus is early or on time.</span></div>` : ''}
    ${off ? html`<div class="hours">${icon('info', 15)}<span><b>${off}</b> · ${b.quiet ? 'last heard from at ' + clockText(now(new Date(b.quiet * 1000)).min) + ', here. It may not be here any more' : b.free ? 'its last run was ' + routeName(b.ri) + '. Don’t wait for this one' : 'its last run is over. Don’t wait for this one'}.</span></div>` : ''}${alsoHere(b.id)}</div>
    ${next.length ? html`<div class="nextstops"><i class="line" style="background:#${r.color}"></i>${next.map((n, i) => html`<a class="ns${i === 0 ? ' here' : ''}" href="#/stop/${D.stops[n.si].id}"><span class="dot"><i style="${i === 0 ? 'background:#' + r.color : ''}"></i></span><span class="nm">${heard(n.si)}</span><span class="when">${isDue(n, clockNow) ? 'now' : 'in ' + (n.min - clockNow.min) + ' min'}</span></a>`)}</div>` : ''}
    <div class="open"><a class="btn btn-secondary btn-lg btn-block" href="${busRouteHref(b.id)}">Open route</a></div>`;
  card.classList.remove('hidden');
  requestAnimationFrame(() => card.classList.add('open'));
}
/** The scheduled minute of this bus's trip at a stop, for the late/early word. */
function schedAt(si, b) {
  const ti = D.trips ? (tripNamed(b.trip) ?? -1) : -1;
  if (ti < 0) return null;
  for (const rows of Object.values(D.times[si] || {})) for (const t of rows) if (t[4] === ti) return t[0];
  return null;
}
function busCard(app, bare = false) {
  const c = findBus(selectedBus);
  if (c) return connectCard(c, app, bare);
  const b = live.buses.find(x => x.id === selectedBus);
  if (!b) return;
  const r = U.routes[b.ri];
  const next = !bare && r.shape.length ? busNext(b, 4) : [];
  // A route with no stops is a charter: a bus booked for an event (usually the university's), with no
  // fixed route to show and none of the regular routes' hours to hold it to.
  const charter = !r.stops.length;
  const card = col.querySelector('#mapcard');
  card.innerHTML = html`<div class="grip"></div><div class="head buscard">
    <div class="top"><span class="eyebrow">Bus ${b.name} · heading ${heading(b.course)}</span>${isStale() ? liveTag('Last seen ' + lastSeen()) : liveTag()}</div>
    <div class="who">${chip(b.ri, 32)}<span class="name">${r.name}</span></div>
    ${b.cap ? html`<div class="load">${meter(b, true)}<span>${loadWords(b)}</span></div>` : ''}
    ${charter ? html`<div class="hours">${icon('info', 15)}<span>Booked for an event, with no fixed route or stops.</span></div>`
      : hours(b.ri) ? html`<div class="hours">${icon('clock', 15)}<span>${untilWords(b.ri) ? html`<b>${untilWords(b.ri).replace(/^./, c => c.toUpperCase())}</b> · ` : ''}usually ${hours(b.ri)}</span></div>` : ''}${charter ? '' : offNote([b.ri])}${alsoHere(b.id)}</div>
    ${next.length ? html`<div class="nextstops"><i class="line" style="background:${r.color}"></i>${next.map((n, i) => html`<a class="ns${n.here && i === 0 ? ' here' : ''}" href="#/usu/${U.stops[n.si].id}"><span class="dot"><i style="${n.here && i === 0 ? 'background:' + r.color : ''}"></i></span><span class="nm">${U.stops[n.si].name}</span><span class="when">${n.here && i === 0 ? 'here now' : isStale() ? '' : 'about ' + Math.max(1, n.min) + ' min'}</span></a>`)}</div>` : ''}
    ${charter ? '' : html`<div class="open"><a class="btn btn-secondary btn-lg btn-block" href="${busRouteHref(b.id)}">Open route</a></div>`}`;
  card.classList.remove('hidden');
  requestAnimationFrame(() => card.classList.add('open'));
}
/** A shuttle stop tapped, as a Connect stop is: its card, in to the streets from far out, and closer when it's
 *  tapped again. */
function selectU(id, app, closer = false) {
  clearSpot();
  const si = U.stopById[id];
  if (si === undefined) return;
  if (U.shared[si]) return select(D.stops[U.shared[si].j].id, app, true, closer ? 'closer' : false);   // one pole, one dot: the Connect stop's page
  // Its page, as a Connect stop's is (select): the card before it said its first lines again with an Open button.
  const s = U.stops[si];
  if (new RegExp('^#/usu/' + id + '(?:[/?]|$)').test(location.hash)) {
    if (closer) frame([s.lon, s.lat], { zoom: Math.min(18, Math.max(16, map.getZoom() + 1.5)), duration: 650 });
    return;
  }
  const to = '#/usu/' + id;
  if (STOP_PAGE.test(location.hash)) replaceTo(to); else openTo(to);
}

/** An address: a pin, and the card lists the stops nearest it. */
function circle(lat, lon, m = 90, n = 40) {
  const dlat = m / 111000, dlon = m / (111000 * Math.cos(lat * Math.PI / 180));
  const ring = [];
  for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; ring.push([lon + dlon * Math.cos(a), lat + dlat * Math.sin(a)]); }
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] };
}
/** The stops along a road's routes a short walk from a point on it, both sides, nearest first; the nearest few on
 *  those routes where none is that near (out in the country). */
function roadStops(at, road) {
  const all = [...new Set(road.flatMap(ri => Object.values(D.routes[ri].stops || {}).flat()))]
    .map(i => ({ i, d: distance(at.lat, at.lon, D.stops[i].lat, D.stops[i].lon) })).sort((a, b) => a.d - b.d);
  const close = all.filter(x => x.d <= 400).slice(0, 6);
  return close.length ? close : all.slice(0, 3);
}
/** The lines among `features` that pass within `within` metres of a spot, by `keyOf` (one of each key), as the line's
 *  own geometry: a sidewalk is ten or twenty metres off the road's middle; the next street is a block away. */
function linesBy(features, keyOf, at, within = 50) {
  const kx = Math.cos(at.lat * Math.PI / 180) * 111320, ky = 110540, dn = within / kx, dl = within / ky;
  const out = new Map();
  for (const f of features) {
    const key = keyOf(f);
    if (key === undefined || f.geometry.type !== 'LineString' || out.has(key)) continue;
    const c = f.geometry.coordinates;
    for (let k = 1; k < c.length; k++) {
      const [ax, ay] = c[k - 1], [bx, by] = c[k];
      if ((ax < at.lon - dn && bx < at.lon - dn) || (ax > at.lon + dn && bx > at.lon + dn) || (ay < at.lat - dl && by < at.lat - dl) || (ay > at.lat + dl && by > at.lat + dl)) continue;
      const vx = (bx - ax) * kx, vy = (by - ay) * ky, px = (at.lon - ax) * kx, py = (at.lat - ay) * ky, L2 = vx * vx + vy * vy;
      const t = L2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0;
      if (Math.hypot(px - t * vx, py - t * vy) <= within) { out.set(key, f); break; }
    }
  }
  return [...out.values()];
}
/** The routes whose drawn lines pass within 50 m of a spot (a long press at the kerb, a place on the route): one of
 *  a family (16 AM and PM), the half on the road now. */
function routesBy(at) {
  if (!drawn.lines) return [];
  return linesBy(drawn.lines.features, f => f.properties.route === undefined || f.properties.kin ? undefined : familyKey(f.properties.route), at).map(f => familyNow(f.properties.route, now())).sort((a, b) => a - b);
}
/** The shuttle's loops whose published lines pass within 50 m of a spot (not a loop traced stop to stop: a straight
 *  line between stops isn't the road), as route indexes. */
function loopsBy(at) {
  if (!U) return [];
  return linesBy(usuLinesGeo().features.filter(f => !f.properties.approx), f => f.properties.id, at).map(f => U.routeById[f.properties.id]).filter(ri => ri !== undefined);
}
/** A searched place's pin and disc off the map. Its address stays: moved on to a stop from its card, Back is the card
 *  again; its card put away, the closer steps Back to the map (cardAway). */
function clearSpot() {
  if (pinMarker) pinMarker.remove();
  if (map) setSpot(null);
}
/** The map's own cards (a spot, a road, a bus, a detour tapped) by their addresses, so Back puts them away, as it does a stop's
 *  sheet: they opened with no entry of their own, and Back left the map (twice, and the app was gone). From the plain
 *  map a new entry; from another such card in its place (Back is the map, not each card on the way). Elsewhere (the
 *  Center, a route, a stop's sheet, directions) the card opens where it is, as it did: false. */
const CARD_AT = /^#\/map\/(at|bus|alert)\//;
function cardTo(h) {
  const cur = location.hash;
  if (cur !== '#/map' && !CARD_AT.test(cur)) return false;
  if (h === cur) shownHash = null;   // the same spot again, its card put away since: opened again
  if (CARD_AT.test(cur) || h === cur) { history.replaceState(history.state, '', h); window.dispatchEvent(new HashChangeEvent('hashchange')); }
  else openTo(h);
  return true;
}
/** A card of the map's own put away: its address goes with it, to the map; a detour's opened over a route's page, to
 *  the route. By a tap on nothing in place (ui.js replaceTo); swiped away, as Back (closeTo). */
const cardAway = (away = replaceTo) => {
  if (!CARD_AT.test(location.hash)) return;
  const p = history.state && history.state.prev;
  away(/^#\/map\/alert\//.test(location.hash) && /^#\/map\/route\//.test(p || '') ? p : '#/map');
};
let spotUp = false, spotShown = null;   // a spot tapped or found is on the map (its disc and its card); which
function setSpot(at) {
  spotUp = !!at; spotShown = at || null;
  if (at) hover();   // a spot tapped: nothing lit under the pointer over it
  const apply = () => map.getSource('spot') && map.getSource('spot').setData(at ? circle(at.lat, at.lon) : { type: 'FeatureCollection', features: [] });
  if (ready) apply(); else map.once('load', apply);
}
/** The map's own data is OpenStreetMap's, and anyone can put it right: a building or a crossing missing, a place gone,
 *  a street misnamed. Its editor, at this spot, under a spot's card; 'Improve this map' in the map's credits. A rider
 *  who fixes it sees it here at the next cut of the tiles (the places and crossings, the next night). */
const osmFix = at => html`<p class="fine osmfix">Map wrong here? <a href="https://www.openstreetmap.org/edit#map=19/${at.lat.toFixed(5)}/${at.lon.toFixed(5)}" target="_blank" rel="noopener">Fix it on OpenStreetMap</a>: the streets, buildings, crossings and places come from there.</p>`;
/** Directions up with both ends (#/go/<to>/<from…>), as the address has them: { to, from, q }, or null (none up, or
 *  one end still being picked, where a tap on the map is the pick). With `geo`, #/go/<to> too: from where the rider is
 *  (from null). */
function goEnds(geo = null) {
  const [path, q = ''] = location.hash.split('?'), m = /^#\/go\/([^/]+)(?:\/(.+))?$/.exec(path);
  // From where the rider is (no start in the address, the phone's spot the start): both ends set too, when `geo` is.
  return m && m[1] !== '-' && (m[2] || geo) ? { to: m[1], from: m[2] || null, q: q ? '?' + q.split('&').filter(x => !x.startsWith('plan=')).join('&') : '' } : null;
}
/** The directions whose card a long press has put a 'Change directions' card over (a phone's one card): until the
 *  rider goes somewhere, the feed's redraws of the directions leave it up (it went in seconds). */
let swapUp = null;
function showAt(at, app, clockNow, forId = null, toFrom = null, road = null, swap = null) {
  swapUp = swap ? location.hash.split('?')[0] : null;
  selected = null; uHilite = ''; hiLoops = []; selectedBus = null; selectedU = null;   // a bus picked before is put down: the spot's card is the card
  hiLines = road && road.length === 1 ? [road[0]] : [];   // a road with one route: that route lit, with its times
  applySelection();
  // A soft disc rather than a pin: an address is arithmetic on the town's grid, good to a block, not a survey.
  setSpot(at);
  if (!pinMarker) { const el = document.createElement('div'); el.className = 'spot-marker'; pinMarker = new maplibregl.Marker({ element: el }); }
  pinMarker.setLngLat([at.lon, at.lat]).addTo(map);
  const near = road ? roadStops(at, road) : nearestTo(at.lat, at.lon, 4);
  // A spot very near a route's line (a long press at the kerb, a place on the route): the route is an option too, as
  // a road tapped gives it, before the stops. Not when the spot is one end of directions being picked.
  const by = road ? [...road] : forId || toFrom || swap ? [] : routesBy(at);
  const uby = road || forId || toFrom || swap ? [] : loopsBy(at);   // the shuttle's loops by it too, each opening its loop
  // The Aggie Shuttle's stops a short walk off too, on a road's card as anywhere, in among Connect's by distance: on
  // campus they're the nearer buses. One at the same pole as a Connect stop is listed as well, its loops and their
  // buses being what its row says (the Connect stop's row says only Connect's).
  const ushare = !U ? [] : byWalk(nearestUSU(at.lat, at.lon, 6).filter(x => x.d <= 400 && U.stops[x.i].routes.length), at.lat, at.lon, true, x => U.stops[x.i]).slice(0, 3).map(x => ({ ...x, u: true }));
  // By the walk, there and back (a road's stops, along it, by distance)
  const rows = [...near, ...ushare].sort((a, b) => road ? a.d - b.d : (a.cost ?? a.d / 75) - (b.cost ?? b.d / 75) || a.d - b.d);
  const card = col.querySelector('#mapcard');
  // A start picked for directions: the way there from this spot is the card's one button, the nearest stops under it.
  // Otherwise (a place found, a long press) the spot either end of a journey: to it from where the rider is, or from it
  // to a stop, place or address asked for next.
  // Directions up, a long press: this spot as the start instead, or as where to (the time picked kept).
  const go = swap ? html`<div class="open"><a class="btn btn-primary btn-lg btn-block blueprint" href="#/go/${swap.to}/${atPath(at)}${swap.q === '?' ? '' : swap.q}">${corners()}Start from here</a><a class="btn btn-secondary btn-lg blueprint" href="#/go/${spotKey(at.lat, at.lon, at.label)}${swap.from ? '/' + swap.from : ''}${swap.q === '?' ? '' : swap.q}">Go here instead</a></div>`
    : forId ? html`<div class="open"><a class="btn btn-primary btn-lg blueprint" href="#/go/${forId}/${atPath(at)}${(location.hash.match(/\?t=[^&]*/) || [''])[0]}">${corners()}Directions from here</a></div>`
    : toFrom ? html`<div class="open"><a class="btn btn-primary btn-lg blueprint" href="#/go/${spotKey(at.lat, at.lon, at.label)}/${atPath(spotOf(toFrom))}${(location.hash.match(/\?t=[^&]*/) || [''])[0]}">${corners()}Directions to here</a></div>`
    : html`<div class="open"><a class="btn btn-primary btn-lg btn-block blueprint" href="#/go/${spotKey(at.lat, at.lon, at.label)}">${corners()}Directions to here</a><a class="btn btn-secondary btn-lg blueprint" href="#/go/-/${atPath(at)}">From here</a></div>`;
  // On a road, its routes' next buses only, each with where it's going, and the routes as rows that open them.
  const next = i => nextAt(i, 1, clockNow, 8, road ? t => road.includes(t.r) : undefined)[0];
  const lines = () => by.length || uby.length ? html`<div class="roadroutes">${by.map(ri => { const r = D.routes[ri]; return html`<button type="button" class="roadroute" data-ri="${ri}">${badge(ri, 30)}<span class="mid"><span class="name">${routeName(ri, false)}</span>${r.desc ? html`<span class="sub">${r.desc.replace(/^.*? - /, '').replace(/,\s*/g, ' · ')}</span>` : ''}</span><span class="whole">${isLoop(ri) ? 'Whole loop' : 'Whole route'}${icon('fwd', 16)}</span></button>`; })}${uby.map(ri => html`<a class="roadroute" href="#/map/uroute/${encodeURIComponent(U.routes[ri].id)}">${chip(ri, 30)}<span class="mid"><span class="name">${U.routes[ri].name}</span><span class="sub">Aggie Shuttle · ${U.routes[ri].stops.length} stops</span></span><span class="whole">Whole loop${icon('fwd', 16)}</span></a>`)}</div>` : '';
  // The stops at once, their next buses (and a road's route times on the map) the moment after.
  const markup = bare => html`<div class="grip"></div><div class="head"><span class="eyebrow">${swap ? 'Change directions' : forId ? 'Start from' : toFrom ? 'Go to' : road ? 'On this road' : 'Nearest stops to'}</span><div class="name"><span>${at.label || 'this spot'}</span>${road ? '' : placeStar(at)}</div>${lines()}</div>${go}
    ${rows.length ? rows.map(x => x.u ? stopRowU(x.i, { dist: metres(x.d) + ' away', bare }) : stopRow(x.i, bare ? null : next(x.i), clockNow, { dist: metres(x.d) + ' away', dest: !!road, bare })) : html`<div class="empty"><p>No stops within ${metres(4000)} of there.</p></div>`}${osmFix(at)}`.s;
  card.innerHTML = markup(true);
  const spotKeyNow = 'at:' + at.lat.toFixed(4) + ',' + at.lon.toFixed(4);
  afterPaint(() => {
    if (lastFocused !== spotKeyNow || selected !== null || selectedBus !== null) return;   // something else picked meanwhile
    morph(card, markup(false));
    if (road && road.length === 1) routeTimesSoon(road[0], now());
  });
  // Opened before the routes' lines are in (a spot's address on a first load): its routes, if any pass, once they are.
  if (!road && !forId && !toFrom && !drawn.lines) loadShapes().then(() => {
    if (lastFocused !== spotKeyNow || selected !== null || selectedBus !== null || !drawn.lines) return;
    const by2 = routesBy(at);
    if (by2.length) { by.push(...by2); morph(card, markup(false)); }
  });
  card.classList.remove('hidden');
  const key = 'at:' + at.lat.toFixed(4) + ',' + at.lon.toFixed(4), move = lastFocused !== key;
  // A road tapped: its routes alone, low (a swipe up for the stops along it), and the map where it is. It came up over
  // 70% of the screen and flew the map, from a tap that was often only on the way to somewhere else.
  if (road && !wide()) { fitPeek(card); card.classList.add('peek'); card.dataset.roadPeek = '1'; }
  else if (card.dataset.roadPeek) { delete card.dataset.roadPeek; card.classList.remove('peek'); }
  requestAnimationFrame(() => {
    card.classList.add('open');   // up first: the spot goes above it
    if (move && !road) frame([at.lon, at.lat], { zoom: forId || toFrom ? map.getZoom() : Math.max(map.getZoom(), 14.5), duration: 700 });
  });
  lastFocused = key;
}
/** A stop's page as the map's sheet (a phone's, a portrait tablet's), as a route's stops and the Transit Center's
 *  board are. Opened down to its next two departures, the head and the way here and from here above them; a swipe up
 *  is the rest of the page, scrolling in the sheet; down, its head alone and the map to the finger. Redrawn in place
 *  for the minute and the feed, its scroll kept. */
let pageShown = null;   // the stop page last put in the sheet
function pageSheet(page, app, fresh) {
  const card = col.querySelector('#mapcard');
  const markup = `<div class="grip"></div><div class="pagesheet">${page.html}</div>`;
  // Redrawn in place only while it's up: swiped away, the page is still in the card, and the same stop tapped again
  // came up as a redraw, at the whole card's height, not at its opening one.
  const again = card.dataset.page === page.key && !!card.querySelector(':scope > .pagesheet') && card.classList.contains('open');
  if (!again && !fresh) return;   // a tick with something else in the card (a stop tapped on the map): left be
  if (again) { if (card.lastHtml !== markup) morph(card, markup); }
  else { card.style.removeProperty('--jh'); card.innerHTML = markup; card.scrollTop = 0; card.classList.remove('peek'); }
  card.lastHtml = markup; card.dataset.page = page.key; pageShown = page.key;
  if (page.mount) page.mount(card, app);
  card.classList.remove('hidden');
  // Its opening height is measured again as the page fills in (the live feed, the shuttle's line at the same pole),
  // until the rider first lays a finger on it.
  if (!again) {
    card.dataset.opening = page.key;
    const hands = () => { delete card.dataset.opening; };
    card.addEventListener('touchstart', hands, { once: true, passive: true }); card.addEventListener('pointerdown', hands, { once: true });
  }
  if (!wide()) {
    // A phone: the Center's board's way (sheetPlace), resting at its opening height, measured again as it fills in.
    card.classList.remove('peek'); delete card.dataset.tall;
    if (!again) { sheetFolded = false; card.scrollTop = 0; }
    card.classList.add('open');
    // A page that opens raised (page.raise, its head's selector: the Pumpkin Walk's) is scrolled up to it each time the
    // card is placed, until the rider's finger is on it.
    const rest = () => { sheetPlace(card); const h = page.raise && card.dataset.opening === page.key && card.querySelector(page.raise); if (h) card.scrollTop += h.getBoundingClientRect().top - card.getBoundingClientRect().top; };
    if (card.dataset.opening === page.key || !again) { rest(); if (!again) setTimeout(() => { if (card.dataset.opening === page.key && !sheetFolded) rest(); }, 400); }
    return;
  }
  if (card.dataset.opening === page.key) { openingPeek(card); card.classList.add('peek'); card.dataset.tall = '1'; if (!again) setTimeout(() => { if (card.dataset.opening === page.key) openingPeek(card); }, 400); }
  card.classList.add('open');
}
/** The sheet's opening height: down to the next bus, never more than half the map. Its two buttons come after it
 *  (stop.js): ahead of it, they put it past half at nearly every stop with one across the road, and the card opened on
 *  its head alone, the bus under the tabs. Where its row doesn't fit whole (a long name, a notice) but its time does, the half;
 *  where that doesn't, to the last thing above it that does ('Last bus today left at 9:10 PM'); and with no bus to come,
 *  to the head alone. It went on to the bus after, and at a stop with a stop across the road that was most of the screen,
 *  the map it was tapped on gone. */
function openingPeek(card) {
  const h = openingHeight(card);
  if (h === null) return fitPeek(card);
  card.style.setProperty('--peek', h + 'px');
}
/** That height, from the card's top edge (its grip), or null where there's nothing to go by. */
function openingHeight(card) {
  const pg = card.querySelector('.pagesheet'), nx = pg.querySelector('.next'), head = pg.querySelector('.head'), g = card.querySelector(':scope > .grip');
  const H = map.getContainer().clientHeight, top = g ? g.getBoundingClientRect().top : card.getBoundingClientRect().top - card.scrollTop;
  const to = el => el.getBoundingClientRect().bottom - top + 1;
  let h = nx ? to(nx) : Infinity;
  if (nx !== head && h > 0.5 * H) {   // (one and the same on the Pumpkin Walk's page)
    const time = nx && nx.querySelector('.end > :first-child'), above = [];
    for (let el = head && head.nextElementSibling; nx && el && el !== nx; el = el.nextElementSibling) if (!el.matches('.dayhead')) above.push(to(el));   // a day's heading with no bus under it says nothing
    const fits = time && to(time) + 4 <= 0.5 * H ? 0.5 * H : above.reverse().find(x => x <= 0.5 * H);
    h = fits ?? (head ? to(head) : Infinity);
  }
  // A stop closed or skipped (a notice, or a detour seen from the buses): that's the news, in the opening height too,
  // whole where it fits, else its headline. A closed stop has no next bus, so it opened to the head alone, the notice
  // a swipe up out of sight.
  const warn = pg.querySelector('.head ~ .callout.alert');
  if (warn) { const all = to(warn), lead = warn.querySelector('b'); h = Math.max(isFinite(h) ? h : 0, all <= 0.6 * H ? all : (lead ? to(lead) + 8 : all)); }
  if (!isFinite(h)) return null;
  return Math.round(Math.min(h, 0.6 * H));
}
/** A stop framed above its sheet: at the streets, in the middle of the map left over. */
let stopAt = null;   // the stop last framed over its sheet: framed again when the sheet folds or opens
function frameStop(ll, duration = 650) {
  stopAt = ll;
  // A run up by the frame (a time opened): the run's framing is the one, however the two land.
  // One the feed has in the wrong place (tools/pins.py): in view with it, where the feed has it once that's asked for;
  // or, its right place not known, the two stops it comes between, as its page says.
  const off = D.stops.find(s => s.pin && s.lon === ll[0] && s.lat === ll[1]);
  const with_ = !off ? [] : 'lat' in off.pin ? (PIN.shown === off.id ? [off.pin] : []) : (off.pin.between || []).map(id => D.stops[D.stopById[id]]).filter(Boolean);
  const both = with_.length ? with_.reduce((b, p) => b.extend([p.lon, p.lat]), new maplibregl.LngLatBounds(ll, ll)) : null;
  requestAnimationFrame(() => { if (!MT.R) both ? frame(both, { margin: 76, maxZoom: 16, duration, essential: true }) : frame(ll, { zoom: Math.max(map.getZoom(), 16), duration, essential: true }); });
}

/** The map asked where the rider will start from, for directions to a stop: the ask on the card, the map left as it is. */
/** Where are you: the card that asks for a tap on the map, when the browser has no location to give. */
function askMe() {
  selected = null; uHilite = ''; hiLines = []; hiLoops = []; applySelection();
  const card = col.querySelector('#mapcard');
  card.innerHTML = html`<div class="grip"></div><div class="head"><span class="eyebrow">Where are you?</span><div class="name"><span>Tap the map where you are</span></div>
    <div class="muted">The stops nearest that spot come first, until you pick again or tap Near me.</div></div>`;
  card.classList.remove('hidden', 'peek');
  requestAnimationFrame(() => card.classList.add('open'));
}
function askSpot(toId, app, dest = false) {
  const sp = spotOf(toId), si = D.stopById[toId], name = sp ? sp.label || 'the spot you picked' : si === undefined ? '' : stop(si).hub ? D.hub.name : stop(si).name;
  selected = null; uHilite = ''; hiLines = []; hiLoops = []; applySelection();
  const card = col.querySelector('#mapcard');
  // Asked where to (a journey from a spot), or where from (to a stop or spot): the same ask, the other way round.
  card.innerHTML = dest ? html`<div class="grip"></div><div class="head"><span class="eyebrow">Directions from ${name}</span><div class="name"><span>Tap where you're going</span></div>
    <div class="muted">Tap a stop or any spot. The trip ends at a stop within a walk of it.</div></div>`
    : html`<div class="grip"></div><div class="head"><span class="eyebrow">Directions to ${name}</span><div class="name"><span>Tap where you'll start from</span></div>
    <div class="muted">Tap a stop or any spot. The trip starts at a stop within a walk of it.</div></div>`;
  card.classList.remove('hidden', 'peek');
  requestAnimationFrame(() => card.classList.add('open'));
}

/** A search in the panel beside the map: the stops its results start with ringed, as a picked stop is, several at
 *  once, and its places' spots marked; fitted in view when any is off it. Put away with the search. */
let searchKey = null, searchIds = [], searchPins = [], wantMarks = null;
function searchMarks(m) {
  const key = m ? m.stops.join(',') + '|' + m.spots.map(p => p.lat + ',' + p.lon).join(';') : null;
  if (key === searchKey) return;
  searchKey = key;
  for (const p of searchPins) p.remove();
  searchPins = [];
  searchIds = m ? m.stops.filter(id => D.stopById[id] !== undefined) : [];
  applySelection();
  if (!m) return;
  for (const p of m.spots) { const el = document.createElement('div'); el.className = 'spot-marker'; searchPins.push(new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map)); }
  const pts = [...searchIds.map(id => stop(D.stopById[id])).map(s => [s.lon, s.lat]), ...m.spots.map(p => [p.lon, p.lat])];
  if (!pts.length) return;
  // In view is in the part not under the panel or the header's shade.
  const box = map.getContainer(), W = box.clientWidth, H = box.clientHeight, pd = pad(), x0 = pd.left + 16, x1 = W - pd.right - 16, y0 = topCover() + 16;
  if (pts.every(p => { const q = map.project(p); return q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= H - 16; })) return;
  const b = new maplibregl.LngLatBounds();
  for (const p of pts) b.extend(p);
  frame(b, { maxZoom: 16 });
}

/** Called by the router whenever the map is on screen. */
let shownHash = null, shownWide = null, lastMeasured = '';   // (and the layout it was shown in: phone or beside a panel)
let popped = false;   // the last address came by Back or Forward
window.addEventListener('popstate', () => { popped = location.hash !== shownHash; });   // (to the same address: no show follows)
/** The map put away on a phone (another tab drawn over it): the next address is acted on afresh, even the same one.
 *  The home page's shuttle line, tapped a second time after a trip back home, did nothing: its address was the one
 *  the map had last shown. */
export function away() { shownHash = null; }
export async function show(o, app, clockNow) {
  if (!/^#\/(map|hub)/.test(location.hash)) { townTap = false; markNear(); }   // the map left (the Center is the map too): the Map tab starts again at the near view
  await showPage(o, app, clockNow);
  sideLabels();   // a stop's two sides, labelled while its page is up, gone with it
  // Marked once the map's ready: a reload straight onto a search gets there before its style does.
  wantMarks = wide() && o.searchMarks || null;
  if (map && ready) searchMarks(wantMarks);
  // The minute or the feed: a phone's route sheet redrawn in place, its scroll kept.
  if (o.tick && o.routeArgs && app.route.name === 'map' && !wide() && col.querySelector('#mapcard.open > .routesheet')) sheetCard(o.routeArgs, clockNow);
  // The board is a phone's card whenever the Transit Center is up: redrawn in place for the minute, the feed and
  // anything else (coming back to the app: main.js draws it again at once, by the clock, before the feed's first word;
  // the notices), and put back when the layout turned phone under it (a tablet turned upright) with the address
  // unchanged. Not over another card the rider opened there (a long press's nearest stops): a location fix or coming
  // back to the app swapped it out.
  if (o.hub && app.route.name === 'map' && !wide() && (col.querySelector('#mapcard.open > .hubsheet') || (!o.tick && !col.querySelector('#mapcard.open')))) hubCard(clockNow);
  if (o.tick) hubBadges();
  if (!o.hub && hubBay !== null) { hubBay = null; hubBadges(); }   // off the Transit Center: no route picked on its badges
  // Off the Center to another tab: a page that frames something of its own (a stop, a route, a way) gets north up and
  // frames it; any other (Stops, search, About, the Map tab) gets the map back as it was before the Center, at once.
  // North alone left a desktop's map on the bays, turned: Transit Center, Stops, then Map never came out again.
  if (!o.hub && hubTurned && !o.tick) {
    const own = stayOff || o.stopId || o.routeShort || o.ustopId || o.campus || o.uRoute || o.alertId || o.at || o.journey || o.run || o.busId || o.page || o.from || o.to;
    // Left by a tap off the board: the bays north up in the whole map, not turned about a middle
    // that was set above the board (they came to rest low on the screen).
    // Zoomed out or panned off them first, the rider's own view is kept, only turned north.
    if (stayOff) {
      const onBays = map.getZoom() >= HUB_Z - 0.5 && map.getBounds().contains([D.hub.lon, D.hub.lat]);
      hubTurned = false; northDue = false;
      // Turned about the map's own middle, half under the board, the place looked at swung off to the screen's foot.
      const at = stayAt; stayAt = null;
      requestAnimationFrame(() => onBays ? frame(hubBounds(), { margin: wide() ? 50 : HUB_M, maxZoom: 18.4, bearing: 0, duration: 500 })
        : frame(at ? [at.lng, at.lat] : map.getCenter().toArray(), { zoom: map.getZoom(), bearing: 0, duration: 500 }));
    }
    else if (own) { northDue = true; if (!map.isMoving()) northAgain(true); } else backDue = true;
  }
  stayOff = false;
  mainRun(o.run || null);   // a run open in a narrower stop page's sheet, drawn here beside it
  mainJourney(o.journey || null, app);   // a way from the directions page
  if (((resetDue && app.route.name === 'map') || backDue) && !o.hub) { const back = backDue && !resetDue, to = back ? beforeHub : null, jump = backDue ? 'hub' : false; resetDue = backDue = false; resetView(app, false, to, jump, true); }   // back from the Center: flown back, as the Center was flown to
  const pb = selectedBus && findBus(selectedBus);   // a bus picked on the map keeps its times through a redraw
  // A page's picture is a picture: no times on it. A route's page keeps its route's, a picked bus its own, and a road
  // tapped with one route on it that route's: the feed's redraw every few seconds took those away again.
  const road = !o.run && !o.hub && !JR && !o.journey && selected === null && selectedU === null && !pb && hiLines.length === 1 && focusRoute === undefined ? hiLines[0] : null;
  routeTimesSoon(focusRoute !== undefined && !o.run ? focusRoute : pb ? pb.ri : road, clockNow);
}
// A bus asked for before the feed has placed it: picked out as soon as it appears.
let wantIn = null;
/** A bus on its way to the Transit Center, from the board: its card and its way on, framed with the Center, so where
 *  it is and how it comes in read at once. North up: off the Center, its turn is put away. Found by its number in a
 *  search (?find=1), the bus alone: at the streets, where it is, the rider's turn kept. */
function busIn(id, app) {
  const m = busMarkers.get(id);
  if (!m) { wantIn = id; return; }
  wantIn = null;
  col.querySelector('#mapcard').classList.remove('peek');   // the board's opening size, not the rider's: its next stops shown
  selectBus(id, app);
  const ll = m.marker.getLngLat(), b = new maplibregl.LngLatBounds([ll.lng, ll.lat], [ll.lng, ll.lat]);
  if (/[?&]find=1(&|$)/.test(location.hash)) return requestAnimationFrame(() => frame([ll.lng, ll.lat], { zoom: Math.max(map.getZoom(), 15), duration: 700 }));
  b.extend([D.hub.lon, D.hub.lat]);
  requestAnimationFrame(() => frame(b, { maxZoom: 16, bearing: 0, duration: 700 }));
}
async function showPage({ stopId, ustopId, campus, routeShort, routeArgs, uRoute, alertId, alertTap, at, from, to, me, focus, hub, hubPick, hubDay = null, hubOnDay = null, tick, bus, journey, busId, busTap, goPick, page }, app, clockNow) {
  // The address this was asked for, before the map's made: a page gone on from while it was (the home page's call
  // still waiting on init as a stop's came in) is the newer call's to show. The home page's, resumed after the stop's,
  // put the map back to the town and the stop down, the stop's page beside it (the smoke test's 'This side' missing,
  // now and then, in a full run).
  const asked = location.hash;
  await init(app);
  if (location.hash !== asked) return;
  // A spot's address that isn't a place (a link cut short, #/map/at/41.7; or #/map/at/abc, #/map/at/95,10) is the map
  // alone: its card threw as the pin was placed, and the map stood there with nothing said.
  if (at && !(Number.isFinite(at.lat) && Number.isFinite(at.lon) && Math.abs(at.lat) <= 90 && Math.abs(at.lon) <= 180)) at = null;
  // Arrived at: an address not the one last shown (or the map put away since, away()), or the same one in the other
  // layout (a tablet turned: a phone's card, the Center's board or a stop's sheet, isn't the page beside the panel).
  // Not the same page drawn again for something that came in (the relay's alerts, the walks, a detour traced, a
  // location fix): those redrew as arrivals, and a card the rider had just opened went with them, a long press's
  // 'Change directions' a second after it came up, as the alerts came in, 'Start from here' gone from under the finger.
  const arrived = location.hash !== shownHash || wide() !== shownWide;
  if (!tick && arrived) swapUp = null;   // any page arrived at: the directions' own card again
  // A spot's disc and pin go with its card: gone to another page (the Center, a stop, Stops) the card was replaced and
  // the dashed disc stayed on the map. Kept for a spot's own address and for picking one; not by the minute's redraw.
  if (!tick && arrived && spotUp && !at && !goPick && !from && !to) clearSpot();
  // A map still hidden (the Map tab not on screen yet, the page behind it just gone) has no size to fit anything to:
  // a route fitted to nothing is the whole valley and further. Waited for, a few frames at most; if the address
  // moves on meanwhile, the newer call does the work.
  const was = location.hash, box = map.getContainer();
  for (let i = 0; i < 10 && !(box.clientWidth && box.clientHeight); i++) await new Promise(requestAnimationFrame);
  if (location.hash !== was) return;
  // Still hidden (a phone's route page, its map behind it): nothing to frame, and nothing is framed, so the Map tab
  // opens where it was left, and a route's own map link, a new address, frames that route then.
  if (!(box.clientWidth && box.clientHeight)) return;
  if (hiddenMissed) { hiddenMissed = false; drawRunsSoon(); }   // a picked bus's way on, left undrawn while out of sight (liveUpdate); its times come below
  // Made before it had a size: the home view, now there's a screen to fit it to (a stop, a route or the Center then
  // frames itself over this). The canvas brought to the box first: made hidden, it's MapLibre's 400 by 300 until the
  // resize watcher's next frame, and the town fitted into that opened two zoom levels out.
  // Framed as it was made, out of sight: that stands, unless the rider's been found or has moved since, or the phone's been turned.
  if (homePending || (homeMade && (homeMade.geo !== app.geo || homeMade.size !== box.clientWidth + 'x' + box.clientHeight))) { homePending = false; sized(); frameHome(app, 0); }
  if (homeMade) { homeMade = null; afterPaint(stackBuses); }   // its first showing: the buses at one spot, not reckoned while hidden
  // Measured again when it may have changed; not on every minute and feed redraw, when a resize's move events would
  // cut short a tap waiting out its double-tap beat.
  const measured = box.clientWidth + 'x' + box.clientHeight;
  if (!tick || measured !== lastMeasured) requestAnimationFrame(() => sized());
  lastMeasured = measured;
  panelPad(app);
  // Beside the panel the stop is in the panel: no card over the map as well. On the page's arrival, not on its
  // every redraw: a spot's card (a right click on the map beside the home page) went with the feed's next tick.
  if (wide() && app.route.name !== 'map' && !tick && arrived) col.querySelector('#mapcard').classList.remove('open');
  // The search's list is the Map tab's, not the page's beside it; but not put away under the rider typing in the box
  // over a phone's stop (the minute and the feed redraw with the focus in it: main.js).
  if (app.route.name !== 'map' && !(tick && document.activeElement === col.querySelector('#mapsearch input'))) col.querySelector('#mapresults').classList.add('hidden');
  notice(clockNow);
  pickFor = from || goPick && goPick.for || null; pickTo = to || goPick && goPick.to || null; pickNow = !!goPick;
  pickMe = !!me; if (me && !tick) askMe();
  if (ready) refreshClosed(clockNow);
  if (app.geo) placeMe(app.geo);
  if (page && tick) { pageSheet(page, app, false); return; }   // a stop's sheet: its times, counting down
  if (tick) return;   // the minute turning is no reason to move the map
  if (!routeShort && ringed !== null) { ringed = null; wantRing = null; applySelection(); }   // a bus ringed from its route's list goes with the route
  if (!routeShort && !alertId && focusRoute !== undefined) { focusRoute = undefined; applySelection(); }   // off the route's page: stops back to their own colours
  // The address is acted on once. A redraw with the same one (the app coming back to the front, say)
  // leaves whatever the rider has since tapped on the map alone.
  // A stop's page not yet in the sheet is fresh too: a shuttle stop's address arrives before the shuttle's data, and
  // its page with it.
  const fresh = location.hash !== shownHash || !!page && pageShown !== page.key, cameFrom = shownHash || '';
  shownHash = location.hash; shownWide = wide();
  const byBack = popped; popped = false;   // arrived at by Back (or Forward), not a new address
  if (!fresh) return;
  // The map grown or shrunk since (the route page's small map opened out into the Map tab, say): what it was fitted to
  // is fitted again, at its new size, not left where the small one had it.
  const size = box.clientWidth + 'x' + box.clientHeight, resized = size !== fitSize;
  fitSize = size;
  sized();   // its own idea of its size can lag a map just shown again (hidden, it shrank to nothing)
  if (app.route.name !== 'map' && !page) col.querySelector('#mapcard').classList.remove('open');   // a card tapped up beside one page isn't the next's
  if (pinMarker && !at) { pinMarker.remove(); setSpot(null); }
  if (stopId || ustopId || routeShort || alertId || hub || at || from || to) { selectedBus = null; selectedU = null; }
  if (asking !== !!(from || to || goPick)) { asking = !asking; applySelection(); }
  if (busId) { lastFocused = 'b:' + busId; focusRoute = undefined; return busTap ? selectBus(busId, app) : busIn(busId, app); }   // tapped on the map: its card, the map where it is
  if (at) { const road = (at.road || []).map(s => D.routeByShort[s]).filter(ri => ri !== undefined); return showAt(at, app, clockNow, null, null, road.length ? road : null); }
  if (from) { if (pinMarker) pinMarker.remove(); setSpot(null); return askSpot(from, app); }
  if (to) { if (pinMarker) pinMarker.remove(); setSpot(null); return askSpot(to, app, true); }
  if (hub) {
    selected = null; uHilite = ''; hiLines = []; hiLoops = []; applySelection();
    hubBay = hubPick || null; dayLit = hubDay; dayOn = hubOnDay;
    // On a phone the board is the map's card; beside a wide screen's panel, the panel.
    if (app.route.name === 'map' && !wide()) hubCard(clockNow); else col.querySelector('#mapcard').classList.remove('open');
    // Framed whenever the tab opens; from one of its routes to another, or a route put away (a click on the map beside
    // a wide screen's board), the rider's zoom and turn are kept, even zoomed out past the bays.
    // Beside a wide screen's panel the board is the page and the map is left as the rider has it, not flown to the bays
    // (the user's ask: the Transit Center tab neither zooms nor pans there); on a phone the bays are the map.
    if (!cameFrom.startsWith('#/hub') && !wide()) fitHub(true, 700, /^#\/map(\/|$)/.test(cameFrom), byBack);
    lastFocused = 'hub';
    hubBadges();
    return;
  }
  // A shuttle route's page: its line drawn on top, the rest faded, the map fitted to it, as a Connect route's is.
  if (uRoute && U && U.routeById[uRoute] !== undefined) {
    const changed = lastFocused !== 'ur:' + uRoute;
    lastFocused = 'ur:' + uRoute;
    selected = null; uHilite = ''; hiLines = []; hiLoops = [uRoute]; focusRoute = undefined; applySelection();
    // On a phone or a portrait tablet its page is the map's sheet, the loop framed above it, as a Connect route's is.
    if (page) pageSheet(page, app, true); else col.querySelector('#mapcard').classList.remove('open');
    if (focus && (changed || resized)) frame(uRouteBounds(uRoute), { maxZoom: 16, duration: 700 });
    return;
  }
  // The shuttle as a whole, from the home page's line: every loop drawn on top (at a zoom that fits them all they'd
  // otherwise be put away). Beside a wide screen's panel, all of it framed; on a phone, where its stops are (the middle
  // 80% of them each way), not where its lines reach: a loop's run up the canyon to one stop had campus at zoom 13
  // and off-centre. A rider on campus is kept in the frame.
  if (campus && U) {
    lastFocused = 'campus';
    selected = null; uHilite = ''; hiLines = []; hiLoops = U.routes.filter(r => r.stops.length).map(r => r.id); focusRoute = undefined; applySelection();
    col.querySelector('#mapcard').classList.remove('open');
    frame(campusBounds(app.geo), { maxZoom: 16, bearing: 0, duration: 700 });
    return;
  }
  // A detour: from the alerts page or a stop's (its routes drawn on top, its card up, the stops it closes and the way
  // round framed), or its dots tapped on the map (?tap=1: its card, the map where it is).
  if (alertId) {
    lastFocused = 'a:' + alertId;
    openDetour(alertId.split(','), alertTap);
    return;
  }
  if (routeShort) {
    const ri = D.routeByShort[routeShort];
    if (ri === undefined) return;
    const changed = lastFocused !== 'r:' + ri;
    lastFocused = 'r:' + ri;
    // "The whole route" asked for: the whole of it in view, and nothing picked on it, the bus it was opened from too.
    const whole = !!(routeArgs && routeArgs.full) && !/[?&]all=1/.test(cameFrom);
    if (changed || whole) { ringed = null; wantRing = null; selectedBus = null; }
    // From a stop's badge, that stop ringed on the route.
    const at = routeArgs && routeArgs.at !== undefined && D.stopById[routeArgs.at] !== undefined ? routeArgs.at : null;
    selected = at; uHilite = ''; hiLines = [ri]; hiLoops = []; focusRoute = ri; applySelection();
    // On a phone's Map tab its stops are the card, the map framed above it; beside a wide screen's panel, the panel.
    // The Pumpkin Walk's page on a phone: the page is the card (as a stop's is), its route framed above it.
    if (page) pageSheet(page, app, true);
    else if (app.route.name === 'map' && !wide() && routeArgs) sheetCard(routeArgs, clockNow);
    else col.querySelector('#mapcard').classList.remove('open');
    if (focus && (changed || resized || whole)) {
      frame(routeBounds(ri), { maxZoom: 15.5, duration: 700 });
      // The Pumpkin Walk's page: its two stops are where a ride starts and ends, not how far its loop goes round (2500
      // North out, 2200 North back, the loop's ends off the screen); its line framed once it's in.
      if (app.route.name === 'pumpkin') shapes().then(fc => {
        if (!fc || lastFocused !== 'r:' + ri) return;
        const b = new maplibregl.LngLatBounds();
        for (const f of fc.features) if (f.properties.route === ri) for (const c of f.geometry.coordinates) b.extend(c);
        if (!b.isEmpty()) frame(b, { maxZoom: 15.5, duration: 500, margin: wide() ? 56 : 28 });
      });
    }
    if (bus) ringBus(bus); else { wantRing = null; if (ringed) unring(); }
    return;
  }
  if (stopId) {
    const si = D.stopById[stopId];
    if (si !== undefined) {
      const s = stop(si);
      const changed = lastFocused !== stopId;
      lastFocused = stopId;
      // Back to it from a bus's route, its dot put down before: down still, the map where it is.
      const down = stopDown === location.hash; stopDown = null;
      if (down && !page) { selected = null; uHilite = ''; hiLines = []; hiLoops = []; applySelection(); return; }
      selected = stopId; uHilite = ''; hiLines = s.hub ? [...s.routes] : []; hiLoops = []; applySelection();
      // On the Map tab the card decides the framing, so the stop sits above it; beside the
      // stop list there is no card, and a fresh arrival eases to the stop itself.
      if (page) { select(stopId, app, false, false, false); pageSheet(page, app, true); if (changed || resized) frameStop([s.lon, s.lat]); }
      else if (app.route.name === 'map') { lastFocused = null; select(stopId, app); }   // an old #/map/<stop> link: its page, framed as it comes
      else if (focus && changed && (!map.isMoving() || Date.now() < padUntil)) frame([s.lon, s.lat], { zoom: Math.max(map.getZoom(), 15), duration: 700 });
    }
  } else if (ustopId && U) {
    const si = U.stopById[ustopId];
    if (si === undefined) return;
    const s = U.stops[si];
    const changed = lastFocused !== 'u:' + ustopId;
    lastFocused = 'u:' + ustopId;
    const pole = U.shared[si];   // at a Connect stop's pole: that dot is this stop on the map
    selected = pole ? D.stops[pole.j].id : null; uHilite = pole ? '' : ustopId; hiLines = []; hiLoops = s.routes.map(ri => U.routes[ri].id); applySelection();
    if (page) { if (pole) select(D.stops[pole.j].id, app, false, false, false); else { selectedU = null; applySelection(); } pageSheet(page, app, true); if (changed || resized) frameStop([s.lon, s.lat]); }
    else if (app.route.name === 'map') { lastFocused = null; selectU(ustopId, app); }   // an old #/map/usu/<stop> link: its page
    else if (focus && changed && (!map.isMoving() || Date.now() < padUntil)) frame([s.lon, s.lat], { zoom: Math.max(map.getZoom(), 15.5), duration: 700 });
  } else if (journey) {
    // A way from the directions page: nothing picked, the way drawn (mainJourney) and its card.
    lastFocused = null; selected = null; uHilite = ''; hiLines = []; hiLoops = []; focusRoute = undefined;
  } else if (app.route && app.route.name === 'map') {
    lastFocused = null;
    select(null, app);
  } else {
    // A page with nothing of its own on the map (home, search, About, directions): every line back as it was,
    // not the last route's drawn on top of the rest faded.
    hiLines = []; hiLoops = []; applySelection();
  }
}

/** The box around a route's stops, every direction. */
function campusBounds(geo) {
  const b = new maplibregl.LngLatBounds(), used = U.stops.filter(s => s.routes.length);
  if (wide()) for (const r of U.routes) { if (r.stops.length) b.extend(uRouteBounds(r.id)); }
  else {
    const q = (a, p) => a[Math.round(p * (a.length - 1))];
    const lats = used.map(s => s.lat).sort((x, y) => x - y), lons = used.map(s => s.lon).sort((x, y) => x - y);
    b.extend([q(lons, 0.1), q(lats, 0.1)]).extend([q(lons, 0.9), q(lats, 0.9)]);
  }
  if (geo && used.some(s => distance(geo.lat, geo.lon, s.lat, s.lon) < 400)) b.extend([geo.lon, geo.lat]);   // on campus: 400 m from one of its stops
  return b;
}
function uRouteBounds(id) {
  const r = U.routes[U.routeById[id]], b = new maplibregl.LngLatBounds();
  for (const p of r.shape || []) b.extend(p);
  for (const si of r.stops) b.extend([U.stops[si].lon, U.stops[si].lat]);
  return b;
}
function routeBounds(ri) {
  const b = new maplibregl.LngLatBounds();
  for (const seq of Object.values(D.routes[ri].stops || {})) for (const si of seq) b.extend([D.stops[si].lon, D.stops[si].lat]);
  return b;
}

/** The map's canvas fitted to its box, only when they differ: a resize reallocates the canvas's whole drawing buffer
 *  (at a phone's pixel density, megabytes), and it was done on every tab tapped, the size unchanged, the costliest
 *  thing a tab did. */
// Drawn again at once, in the same frame as the new size: a canvas sized is a canvas cleared, and drawn on the next
// frame it showed blank between (the map flashed all through a window's resize). Its resolution set once the size
// rests: on a big window every step of a drag changed it, the canvas built anew each time.
let ratioWait = 0;
/** How much sooner the map's things come in on a bigger screen: a tablet or a desk shows twice a phone's width at
 *  the same zoom, so stops, the shuttle's lines and the labels at a phone's thresholds came late to it, the map
 *  bare where a phone's would be busy. One zoom level at most, by the screen's shorter side against a phone's. */
let zoomBias = 0;
const biasOf = box => Math.max(0, Math.min(1, Math.round(Math.log2(Math.min(box.clientWidth, box.clientHeight) / 390) * 4) / 4));
const POOL_Z = 11.5;   // POOL's pickups from here (quiet())
const ZOOMS = { stops: [12, null], 'pool-stops': [POOL_Z, null], 'usu-stops': [12.5, null], 'usu-lines': [12, null], 'usu-edge': [12, null], 'usu-labels': [15.5, null], 'stop-labels': [15, null], 'place-labels': [15, null], 'route-arrows': [14, null], 'runs-arrows': [14, null], 'stops-lit': [null, 12], 'stops-near': [null, 12], 'stops-near-labels': [0, 15] };
function applyBias(m = map) {
  if (!m || !m.getLayer('stops')) return;
  for (const [id, [lo, hi]] of Object.entries(ZOOMS)) if (m.getLayer(id)) m.setLayerZoomRange(id, lo === null ? 0 : Math.max(0, lo - zoomBias), hi === null ? 24 : hi - zoomBias);
}
function sized(m = map) {
  const box = m.getContainer(), cv = m.getCanvas();
  if (!box.clientWidth || !box.clientHeight) return;   // hidden: fitted when it's shown
  if (m === map) { const b = biasOf(box); if (b !== zoomBias) { zoomBias = b; applyBias(); busScale(); quiet(); } }
  const r = inkRatio(box);
  if (!soft && Math.abs(r - m.getPixelRatio()) > 0.05) {   // a size the budget draws differently: redrawn at its ratio, when it rests
    clearTimeout(ratioWait);
    ratioWait = setTimeout(() => { if (!soft && Math.abs(inkRatio(box) - m.getPixelRatio()) > 0.05) { m.setPixelRatio(inkRatio(box)); m.redraw(); } }, 300);
  }
  if (cv.clientWidth === box.clientWidth && cv.clientHeight === box.clientHeight) return;
  m.resize(); m.redraw();
}
/** The map's drawing resolution: the screen's, twice at most, and within PIXELS for the whole map. A phone or a laptop
 *  is under it at full sharpness; a big tablet (a 12.9-inch iPad, 5.6 million at twice) draws a little under twice,
 *  where its fill rate, not its sharpness, is what a zoom runs short of. */
const PIXELS = 4.2e6;
function inkRatio(box) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = box && box.clientWidth, h = box && box.clientHeight;
  return !w || !h ? dpr : Math.max(1, Math.min(dpr, Math.round(Math.sqrt(PIXELS / (w * h)) * 20) / 20));
}
/** A phone whose graphics chip can't keep up draws the map softer while it moves, a third of the pixels, and sharp again
 *  the moment it rests. What a frame costs there is its pixels, spread over every layer, none to take out. Judged by
 *  the frames themselves (SLOW, the middle one of ten on the move), so a phone that keeps up never softens; and held to
 *  it: where softer isn't quicker (a processor short, a battery saver's thirty frames a second), sharp for good. */
const SLOW = 26, SOFT = 0.6;   // ms a frame; of the sharp ratio
let soft = false, softens = null, paceOn = false, sharpWait = 0;   // softens: null not known, true it helps, false it doesn't
function drawAt(ratio) {
  if (Math.abs(map.getPixelRatio() - ratio) < 0.05) return;
  map._overridePixelRatio = ratio;   // setPixelRatio's own way, less its stop to the move under way
  map._resizeInternal(false);
  map.redraw();   // the canvas is cleared by its new size: drawn before it's seen
}
function sharpen() {
  clearTimeout(sharpWait);
  sharpWait = setTimeout(() => {
    if (!soft || map.isMoving()) return;
    soft = false;
    drawAt(inkRatio(map.getContainer()));
  }, 180);   // a finger lifted and put down again is one move
}
function watchPace() {
  if (paceOn || softens === false || !coarse() || !map.getContainer().clientWidth) return;   // a desk's gained nothing by it, measured
  paceOn = true;
  let last = 0, took = [], before = 0;
  const mid = () => took.sort((a, b) => a - b)[took.length >> 1];
  const soften = () => { const to = Math.max(1, inkRatio(map.getContainer()) * SOFT); if (to > map.getPixelRatio() - 0.05) return false; soft = true; drawAt(to); return true; };
  const step = t => {
    if (!map.isMoving()) { paceOn = false; if (soft) sharpen(); return; }
    if (softens && !soft) soften();
    if (softens === null) {
      if (last && t - last < 500) took.push(t - last);   // longer: the page was away
      last = t;
      if (took.length >= 10) {
        const m = mid();
        took = [];
        if (!before) { if (m > SLOW) { if (soften()) { before = m; last = 0; } else softens = false; } }
        else { softens = m < before * 0.8; if (!softens) { soft = false; drawAt(inkRatio(map.getContainer())); paceOn = false; return; } }
      }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const alongs = new WeakMap();   // a line's own: its points by how far along, whether it comes round, where its stops are. Not kept on the line: the map sends those off whole
/** The road a run drives between its stops, from the route's drawn lines: for each pair of stops in turn, the
 *  shortest forward way along any of the route's shapes; a straight line where none has one. A stop is found anywhere
 *  along a line, not only at its points: out in the country a line's points can be half a mile apart. */
function runPath(fc, ri, seq) {
  const NEAR = 60, own = fc.features.filter(f => f.properties.route === ri), out = [];
  const kx = Math.cos(41.74 * Math.PI / 180) * 111320, ky = 110540;   // degrees to metres, near enough for the valley
  for (const f of own) {
    if (alongs.has(f)) continue;
    const c = f.geometry.coordinates;
    let d = 0;
    const walk = c.map((p, k) => { if (k) d += Math.hypot((p[0] - c[k - 1][0]) * kx, (p[1] - c[k - 1][1]) * ky); return [d, p]; });
    const [x0, y0] = c[0], [x1, y1] = c[c.length - 1];
    alongs.set(f, { walk, loop: Math.hypot((x1 - x0) * kx, (y1 - y0) * ky) < NEAR, at: new Map() });   // loop: a line that comes round to its start: a way can wrap
  }
  // Where along a line a stop is: every stretch that passes within NEAR of it, the nearest point of each.
  const at = (f, s) => {
    const { walk: w, at: kept } = alongs.get(f), had = kept.get(s), hits = [];
    if (had) return had;   // neither the line nor the stop moves
    for (let k = 1; k < w.length; k++) {
      const [da, [ax, ay]] = w[k - 1], [db, [bx, by]] = w[k];
      const vx = (bx - ax) * kx, vy = (by - ay) * ky, px = (s.lon - ax) * kx, py = (s.lat - ay) * ky, L2 = vx * vx + vy * vy;
      const t = L2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0;
      const e = Math.hypot(px - t * vx, py - t * vy);
      if (e <= NEAR) { const along = da + t * (db - da); if (!hits.length || along - hits[hits.length - 1].along > 2 * NEAR) hits.push({ along, e }); else if (e < hits[hits.length - 1].e) hits[hits.length - 1] = { along, e }; }
    }
    const out = hits.map(h => h.along);
    kept.set(s, out);
    return out;
  };
  for (let i = 0; i + 1 < seq.length; i++) {
    const A = D.stops[seq[i][1]], B = D.stops[seq[i + 1][1]];
    let best = null;
    for (const f of own) {
      const { walk, loop } = alongs.get(f), total = walk[walk.length - 1][0];
      for (const a of at(f, A)) for (const b of at(f, B)) {
        const len = b > a ? b - a : loop ? total - a + b : -1;
        if (len <= 0 || (best && len >= best.len)) continue;
        best = { len, pts: b > a ? slice(walk, a, b) : [...slice(walk, a, total), ...slice(walk, 0, b).slice(1)] };
      }
    }
    // a way much longer than the straight line is the wrong pass round a loop, not the road
    const straight = distance(A.lat, A.lon, B.lat, B.lon);
    const pts = best && best.len < straight * 4 + 400 ? [[A.lon, A.lat], ...best.pts.slice(1, -1), [B.lon, B.lat]] : [[A.lon, A.lat], [B.lon, B.lat]];
    out.push(...pts.slice(out.length ? 1 : 0));
  }
  return out;
}
/** What a run frames: this ride, from the rider's stop on (the bus's later runs, drawn lighter, may run off the
 *  edges), as far along as fits at the zoom floor. It framed every run the bus makes, the middle of them all: the 12's
 *  5:30 from the Center to Hyrum and back sat somewhere in Nibley, neither the rider's stop nor Hyrum in view. */
function runBounds(R, o) {
  const pts = R.points.filter(p => !p.leg).map(p => [D.stops[p.si].lon, D.stops[p.si].lat]);
  let b = null;
  for (const p of pts) {
    const nb = b ? new maplibregl.LngLatBounds(b.getSouthWest(), b.getNorthEast()).extend(p) : new maplibregl.LngLatBounds(p, p);
    const c = b && frameCam(nb, { ...o, minZoom: 0 });
    if (c && c.zoom < o.minZoom) break;   // the rest runs off the edge, the start kept
    b = nb;
  }
  return b || new maplibregl.LngLatBounds();
}
// A run is drawn on the map through this: it keeps what's drawn, so a redraw of the same run changes nothing.
const MT = { m: null, R: null, key: null, labels: null, ready: () => ready, pad: 60 };
const RUN_HIDE = ['stops-tp', 'stops-lit', 'place-labels', 'usu-edge', 'usu-lines', 'usu-line-on', 'usu-on-edge', 'usu-selected', 'usu-stops', 'usu-labels', 'stop-labels', 'route-on', 'route-arrows', 'route-arrows-all', ...RUN_STRANDS, 'runs-approx', 'runs-arrows', 'pool-stops'];
/** The run's line, its lit stop and its times, added to a map once (and again after a restyle, which drops them). */
function addRunLayers(m) {
  if (m.getSource('run')) return;
  m.addSource('run', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addSource('runt', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addLayer({ id: 'run-line', type: 'line', source: 'run', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-opacity': ['case', ['get', 'later'], 0.5, 1] } }, 'stops');
  m.addLayer({ id: 'run-hot', type: 'circle', source: 'runt', filter: ['==', ['get', 'si'], -1], paint: { 'circle-radius': 10, 'circle-color': ['get', 'color'], 'circle-stroke-width': 3, 'circle-stroke-color': dark() ? '#eef0f2' : '#1d1f20' } });
  m.addLayer({ id: 'run-times', type: 'symbol', source: 'runt', layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Medium'], 'text-size': ['case', ['get', 'big'], 14, 12.5], 'text-anchor': ['get', 'a'], 'text-offset': ['get', 'o'], 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': dark() ? '#eef0f2' : '#1d1f20', 'text-halo-color': dark() ? '#101214' : '#f2f2f3', 'text-halo-width': 1.6 } });
}
/** Everything but the run set back: only its stops, its line on top, the other routes faint, no shuttle. */
function dressForRun(m, R) {
  for (const id of RUN_HIDE) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', 'none');
  m.setPaintProperty('route-lines', 'line-opacity', 0.18);
  m.setFilter('stops', ['in', ['get', 'id'], ['literal', R.points.map(p => D.stops[p.si].id)]]);
  m.setLayerZoomRange('stops', 0, 24);   // the run's stops at any zoom: the sheet's map fits the whole run
  m.setFilter('stop-selected', ['==', ['get', 'id'], D.stops[R.points[0].si].id]);
  tintStops(m, R.legs[0].ri);
  m.setFilter('run-hot', ['==', ['get', 'si'], R.hot ?? -1]);
}
async function drawRun(T) {
  const R = T.R, m = T.m;
  if (!m || !T.ready() || !R) return;
  addRunLayers(m);
  dressForRun(m, R);
  if (R.key === T.key) return;
  const key = T.key = R.key;
  const col = ri => lineInk('#' + D.routes[ri].color);
  const fc = await shapes();
  if (T.key !== key) return;
  const legs = R.legs.filter(l => l.seq.length > 1).map(l => ({ ...l, path: fc ? runPath(fc, l.ri, l.seq) : l.seq.map(([, si]) => [D.stops[si].lon, D.stops[si].lat]) }));
  // Each time on the side of the road its bus stops on: the right of the way it's going (a northbound stop's to the
  // east, a southbound's to the west). The way is the road's at the stop, from the path.
  const way = new Map();
  for (const l of legs) {
    let from = 0;
    for (const [, si] of l.seq) {
      if (way.has(si)) continue;
      const s = D.stops[si];
      let k = from, best = Infinity;
      for (let i = from; i < l.path.length; i++) { const d = distance(s.lat, s.lon, l.path[i][1], l.path[i][0]); if (d < best) { best = d; k = i; } if (best < 15 && d > 400) break; }
      from = k;
      // Its way over the next 300 m, not the next few points: leaving the Center the 12 heads west for a block and
      // turns south, and a label put by that block sat across the line it turns onto.
      let j = k, run = 0;
      while (j < l.path.length - 1 && run < 300) { run += distance(l.path[j][1], l.path[j][0], l.path[j + 1][1], l.path[j + 1][0]); j++; }
      const a = l.path[Math.max(0, k - 1)], b = l.path[j];
      if (a && b && (a[0] !== b[0] || a[1] !== b[1])) way.set(si, Math.atan2((b[0] - a[0]) * Math.cos(s.lat * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI);
    }
  }
  // This ride's times alone: the bus's later runs, drawn lighter, often come back up the same road, and their times
  // stood beside this one's at every stop, two columns to tell apart (the sheet lists them).
  T.labels = { way, features: R.points.filter(p => !p.leg).map(p => ({ si: p.si, color: col(p.r), t: p.t, big: p.rank <= 1, rank: p.rank })) };
  placeRunLabels(T);
  // the first run solid, the bus's later ones lighter: which way round is which
  m.getSource('run').setData({ type: 'FeatureCollection', features: legs.map((l, i) => ({ type: 'Feature', properties: { color: col(l.ri), later: i > 0 }, geometry: { type: 'LineString', coordinates: l.path } })) });
  // Moved into a new box as the day redrew, it measured nothing while out of the page: measured again first, or the
  // run is fitted to no room at all and comes out zoomed far away.
  sized(m);
  // Clear of the search bar and notice, and on a phone of the run's sheet: the whole run in the map above it, with a
  // little room round it, never further out than zoom 11.25: a loop about town fits (the Green Loop at 11.4 on a
  // phone); a long route out of town (12 to Hyrum) is centred and runs off the edges rather than shrink to a thread.
  const fit = { margin: wide() ? T.pad : 24, minZoom: 11.25, maxZoom: 16, bearing: 0 };
  frame(runBounds(R, fit), fit);
}
/** The run's times, each to the right of its bus's way, as the map is turned now: the screen's right, left, above or
 *  below, whichever is nearest the road's right-hand side. Placed again when the map turns. */
function placeRunLabels(T) {
  if (!T.m || !T.labels || !T.m.getSource('runt')) return;
  const turn = T.m.getBearing(), { way } = T.labels;
  const side = si => {
    // Clear of the bus on the line (its marker 28 px across at a run's zoom), not under it as it passes.
    if (!way.has(si)) return { a: 'left', o: [1.5, 0] };
    const r = ((way.get(si) + 90 - turn) % 360 + 360) % 360;   // the bus's right, as a bearing on the screen
    return r < 45 || r >= 315 ? { a: 'bottom', o: [0, -1.4] } : r < 135 ? { a: 'left', o: [1.5, 0] } : r < 225 ? { a: 'top', o: [0, 1.4] } : { a: 'right', o: [-1.5, 0] };
  };
  T.m.getSource('runt').setData({ type: 'FeatureCollection', features: T.labels.features.map(p => ({ type: 'Feature', properties: { ...p, ...side(p.si) }, geometry: { type: 'Point', coordinates: [D.stops[p.si].lon, D.stops[p.si].lat] } })) });
}
/** The big map beside a narrower stop page takes a run picked in its sheet; null puts the map back as it was. */
function mainRun(R) {
  if (!map) return;
  if (!ready) { if (R) map.once('load', () => mainRun(R)); return; }
  if (R) {
    if (!MT.m) { MT.m = map; map.on('rotateend', () => placeRunLabels(MT)); }
    MT.R = R;
    // the Center's view put away (its badges, the washed-out streets, the south-up turn): a run is drawn like any other
    const was = hubOn;
    hubCheck();
    if (was && hubTurned) { hubTurned = false; northDue = false; }
    return drawRun(MT);
  }
  if (!MT.R) return;
  MT.R = null; MT.key = null; MT.labels = null;
  for (const id of ['run', 'runt']) if (map.getSource(id)) map.getSource(id).setData({ type: 'FeatureCollection', features: [] });
  for (const id of RUN_HIDE) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  map.setFilter('stops', null);
  applyBias();   // the stops from their own zoom, a big screen's sooner: a flat 12 put them out at 11 on a desk after a run
  applySelection();
  quiet();   // back at the Center, its view again
}
/** A row in the list pointed at: its stop lit on the run's map. */
export function runHot(si) { const T = MT; if (T.R) { T.R.hot = si; if (T.m && T.ready() && T.m.getLayer('run-hot')) T.m.setFilter('run-hot', ['==', ['get', 'si'], si ?? -1]); } }
/** A stop picked in the run's list: lit, and brought to the middle of the map, in to the streets. */
export function runFocus(si) {
  runHot(si);
  const T = MT;
  if (T.m && D.stops[si]) frame([D.stops[si].lon, D.stops[si].lat], { zoom: Math.max(map.getZoom(), 15), duration: 500 });
}

// ---- a way from the directions page, drawn: each ride along its route's line in the route's colour (a shuttle's
// along its loop), the walks dotted in the paper's ink along the paths, the steep ground by them red, the change ringed, the start and the end
// marked, and only the stops it calls at, each tappable as anywhere. On a phone its card is the way's own, the others
// a swipe away; beside a wide screen's panel the directions page stays, the way picked marked there.
let JR = null, jrKey = null, jrFramed = null, jrBounds = null;
/** The way drawn, framed in the room left: its ends' rings clear of the edges (a margin wider than theirs, 11 px). */
const frameWay = (duration = 600) => { if (!JR || !jrBounds) return; cardOver = wide() ? 0 : room().bottom; frame(jrBounds, { margin: wide() ? 40 : 28, maxZoom: 16.5, bearing: 0, duration }); };
const ink = () => dark() ? '#eef0f2' : '#1d1f20', paperInk = () => dark() ? '#101214' : '#f2f2f3';
const jpt = x => typeof x === 'string' ? U.stops[+x.slice(1)] : D.stops[x];
/** The layers a way adds, once (and again after a restyle, which drops them): the steep ground, its walks, its ring and
 *  its ends. */
function addJourneyLayers(m) {
  addRunLayers(m);
  steepShown(m, true);
  if (m.getSource('jr')) return;
  m.addSource('jr', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addLayer({ id: 'jr-walk', type: 'line', source: 'jr', filter: ['==', ['get', 'k'], 'walk'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ink(), 'line-width': 3, 'line-dasharray': [0.1, 2] } }, 'stops');
  m.addLayer({ id: 'jr-ring', type: 'circle', source: 'jr', filter: ['==', ['get', 'k'], 'change'], paint: { 'circle-radius': 13, 'circle-opacity': 0, 'circle-stroke-width': 3, 'circle-stroke-color': ink() } });
  m.addLayer({ id: 'jr-ends', type: 'circle', source: 'jr', filter: ['in', ['get', 'k'], ['literal', ['start', 'end']]], paint: { 'circle-radius': 8, 'circle-color': ['case', ['==', ['get', 'k'], 'end'], ink(), paperInk()], 'circle-stroke-width': 3, 'circle-stroke-color': ['case', ['==', ['get', 'k'], 'end'], paperInk(), ink()] } });
}
/** Steep ground (geo.js steepImage), in red under the routes: on the directions' map only, where a rider picks a way
 *  with walking in it, and only by the walks of the way drawn (the ride's hills are the bus's). The walks are timed as if
 *  the town were flat; this is where it isn't. Its image is made again only when the walks are others, or the style is. */
let steepWalks = null, steepKey = '';   // the walks of the way drawn, each its line; and the ones the image was made for
function steepShown(m, on) {
  if (on) {
    const key = JSON.stringify(steepWalks || []), src = m.getSource('steep');
    if (!src || key !== steepKey) {
      const img = steepWalks && steepWalks.length ? steepImage(steepWalks) : null;
      if (!img) on = false;   // nobody on foot, or the lie of the land not in yet (asked again on the next tick)
      else { steepKey = key; if (src) src.updateImage(img); else m.addSource('steep', { type: 'image', ...img }); }
    }
  }
  if (on && !m.getLayer('jr-steep')) {
    // under the basemap's labels and the routes, whichever comes first: the street names stay clear of the red
    const ids = m.getStyle().layers.map(l => l.id), first = m.getStyle().layers.find(l => l.type === 'symbol');
    const before = first && ids.indexOf(first.id) < ids.indexOf('route-lines') ? first.id : 'route-lines';
    m.addLayer({ id: 'jr-steep', type: 'raster', source: 'steep', paint: { 'raster-opacity': 0.6, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, before);
  }
  if (m.getLayer('jr-steep')) m.setLayoutProperty('jr-steep', 'visibility', on ? 'visible' : 'none');
}
/** A shuttle ride's line: its loop from where it's boarded, round to where it's left. */
function loopLeg(l) {
  const r = U.routes[l.r], a = +l.from.slice(1), b = +l.to.slice(1), A = U.stops[a], B = U.stops[b];
  const path = loopPath(l.r, [A.lon, A.lat], r.stopAlong ? r.stopAlong[a] : undefined);
  if (path.length < 2) return [[A.lon, A.lat], [B.lon, B.lat]];
  const L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot((path[i][0] - path[i - 1][0]) * KX, (path[i][1] - path[i - 1][1]) * KY));
  // Where along the way round the stop left is: the shape's own measure where it has one, else its nearest point.
  const T = r.cum && r.cum.length ? r.cum[r.cum.length - 1] : 0;
  let want = r.stopAlong && T && r.stopAlong[a] !== undefined && r.stopAlong[b] !== undefined ? ((r.stopAlong[b] - r.stopAlong[a]) % T + T) % T : null, k = path.length - 1;
  if (want !== null) { k = L.findIndex(d => d >= want); if (k < 1) k = path.length - 1; }
  else { let best = Infinity; for (let i = 1; i < path.length; i++) { const d = distance(B.lat, B.lon, path[i][1], path[i][0]); if (d < best) { best = d; k = i; } } }
  return [...path.slice(0, k), [B.lon, B.lat]];
}
/** Only the way's stops and lines: the rest put away, as a run's are, the other routes faint. */
function dressJourney() {
  if (!JR || !map.getSource('jr')) return;
  for (const id of [...RUN_HIDE, 'stop-selected']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', APPROACH.includes(id) ? 'visible' : 'none');
  map.setPaintProperty('route-lines', 'line-opacity', 0.18);
  map.setFilter('stops', ['in', ['get', 'id'], ['literal', JR.stops]]);
  map.setLayerZoomRange('stops', 0, 24);
  if (JR.ustops.length) { map.setLayoutProperty('usu-stops', 'visibility', 'visible'); map.setFilter('usu-stops', ['in', ['get', 'id'], ['literal', JR.ustops]]); }
  // Each stop in the colour of the bus it's on the way for, not its own first route's.
  const pairs = Object.entries(JR.tint).flat();
  map.setPaintProperty('stops', 'circle-color', pairs.length ? ['match', ['get', 'id'], ...pairs, ink()] : ink());
  map.setPaintProperty('stops', 'circle-stroke-color', paperInk());
}
/** The way drawn, or put away (null). Drawn afresh only when the way itself changes; framed when it's a new one. */
let jrNone = null, jrNoneB = null;   // a 'no way by bus' up: its two ends on the map, its card; and what it frames
/** A 'no way by bus' framed: its ends and the stops its card names, in the room the card leaves. */
const frameNone = (duration = 600) => { if (!jrNone || !jrNoneB) return; cardOver = wide() ? 0 : room().bottom; frame(wide() || col.querySelector('#mapcard').dataset.min ? jrNoneB.all : jrNoneB.core, { margin: wide() ? 80 : 24, maxZoom: 16, bearing: 0, duration }); };
async function mainJourney(J, app) {
  if (!map) return;
  if (!ready) { if (J) map.once('load', () => mainJourney(J, app)); return; }
  if (!(J && J.none) && jrNone) {
    cardOver = 0; jrNone = null; jrNoneB = null; if (nearBy === 'none') markNear();   // its own marks only: the near view may have just made its own
    if (!J) steepShown(map, false);
    if (map.getSource('jr')) map.getSource('jr').setData({ type: 'FeatureCollection', features: [] });
    const card = col.querySelector('#mapcard');
    if (!J && card.querySelector(':scope > .gonone')) card.classList.remove('open', 'peek');
  }
  if (J && J.none) {
    if (JR) mainJourney(null, app);
    addJourneyLayers(map);
    map.getSource('jr').setData({ type: 'FeatureCollection', features: [['start', J.from], ['end', J.to]].map(([k, p]) => ({ type: 'Feature', properties: { k }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
    // The stops the card names, marked with their names: where to drive to for a bus there, or where a bus gets you.
    // Else, as the near view has them, the start's four nearest. (The four nearest were marked beside a list naming
    // others, and framed with them the map was too tall for the strip above the card: it fell back to the start alone.)
    const named = (J.marks || []).map(id => D.stops.findIndex(s => s.id === id)).filter(i => i >= 0);
    const near = named.length ? named : nearFour(J.from).filter(x => x.d < 20000).map(x => x.i);
    markNear(near.map(i => D.stops[i].id), 'none');
    if (app.route.name === 'map' && !wide()) journeyCard(J, app);
    if (jrNone === J.base) return;
    jrNone = J.base;
    // Framed whole (both ends, the stops) where there's room for it: beside a wide screen's page, or over a phone's card
    // put down to its head. Over the card as it opens, the end the list is about and its stops, the other end left out:
    // Preston to Greenville wanted the map further out than it goes in the strip above the card, and it showed Preston.
    const ll = p => [p.lon, p.lat], end = J.side === 'end' ? J.to : J.from;
    const all = new maplibregl.LngLatBounds(ll(J.from), ll(J.from)).extend(ll(J.to)), core = new maplibregl.LngLatBounds(ll(end), ll(end));
    for (const i of near) { all.extend([D.stops[i].lon, D.stops[i].lat]); core.extend([D.stops[i].lon, D.stops[i].lat]); }
    jrNoneB = { all, core: named.length ? core : all };
    requestAnimationFrame(() => frameNone());
    return;
  }
  if (!J) {
    if (!JR) return;
    cardOver = 0; JR = null; jrKey = null; jrFramed = null; steepWalks = null;
    steepShown(map, false);
    for (const id of ['run', 'jr']) if (map.getSource(id)) map.getSource(id).setData({ type: 'FeatureCollection', features: [] });
    for (const id of [...RUN_HIDE, 'stop-selected']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    map.setFilter('stops', null); map.setFilter('usu-stops', null);
    applyBias();   // the stops from their own zoom (a flat 12 put them out at 11 on a desk after directions)
    const card = col.querySelector('#mapcard');
    if (card.querySelector(':scope > .journeysheet')) card.classList.remove('open', 'peek');
    applySelection();
    return;
  }
  const p = J.plans[J.i], rides = p.legs.filter(l => l.kind === 'ride');
  const colOf = l => l.u ? uline(l.r) : lineInk('#' + D.routes[l.r].color);
  const tint = {}, ustops = new Set();
  for (const l of rides) for (const x of l.stops) {
    if (typeof x !== 'string') { tint[D.stops[x].id] ??= colOf(l); continue; }
    const sh = U.shared[+x.slice(1)];
    if (sh) tint[D.stops[sh.j].id] ??= colOf(l); else ustops.add(U.stops[+x.slice(1)].id);
  }
  JR = { routes: [...new Set(rides.filter(l => !l.u).map(l => l.r))], stops: Object.keys(tint), ustops: [...ustops], tint, plan: p, appBus: JR ? JR.appBus : null };
  const was = hubOn;
  hubCheck();   // the Center's view put away: a way through it is drawn like any other
  if (was && hubTurned) { hubTurned = false; northDue = false; }
  addJourneyLayers(map);
  applySelection();
  if (app.route.name === 'map' && !wide()) journeyCard(J, app);
  const key = J.hrefs[J.i] + '|' + rides.map(l => l.from + '>' + l.to).join(';') + '|' + (dark() ? 'd' : 'l');
  if (key === jrKey) return;
  jrKey = key;
  const fc = await shapes();
  if (jrKey !== key || !JR) return;
  const lines = rides.map(l => ({ type: 'Feature', properties: { color: colOf(l), later: false }, geometry: { type: 'LineString', coordinates: l.u ? loopLeg(l) : fc ? runPath(fc, l.r, l.stops.map(si => [0, si])) : l.stops.map(si => [D.stops[si].lon, D.stops[si].lat]) } }));
  const ll = x => [jpt(x).lon, jpt(x).lat];
  const marks = [], onFoot = [];
  p.legs.forEach((l, k) => {
    if (l.kind === 'walk') {
      const a = k === 0 ? [J.from.lon, J.from.lat] : ll(l.from), b = k === p.legs.length - 1 ? [J.to.lon, J.to.lat] : ll(l.to);
      // Drawn along the sidewalks, paths and streets where they're known (geo.js walkWay), else straight: for the eye
      // only, the walk's minutes are the one rule's.
      const coordinates = walkWay(a[1], a[0], b[1], b[0]);
      onFoot.push(coordinates);
      marks.push({ type: 'Feature', properties: { k: 'walk' }, geometry: { type: 'LineString', coordinates } });
    } else if (k > 0 && p.legs[k - 1].kind === 'ride') marks.push({ type: 'Feature', properties: { k: 'change' }, geometry: { type: 'Point', coordinates: ll(l.from) } });
    else if (k > 1 && p.legs[k - 1].kind === 'walk' && p.legs[k - 2].kind === 'ride') {
      marks.push({ type: 'Feature', properties: { k: 'change' }, geometry: { type: 'Point', coordinates: ll(p.legs[k - 2].to) } });
      marks.push({ type: 'Feature', properties: { k: 'change' }, geometry: { type: 'Point', coordinates: ll(l.from) } });
    }
  });
  marks.push({ type: 'Feature', properties: { k: 'start' }, geometry: { type: 'Point', coordinates: [J.from.lon, J.from.lat] } });
  marks.push({ type: 'Feature', properties: { k: 'end' }, geometry: { type: 'Point', coordinates: [J.to.lon, J.to.lat] } });
  map.getSource('run').setData({ type: 'FeatureCollection', features: lines });
  map.getSource('runt').setData({ type: 'FeatureCollection', features: [] });
  map.getSource('jr').setData({ type: 'FeatureCollection', features: marks });
  steepWalks = onFoot; steepShown(map, true);
  // Framed when it's a new way (not when the feed only moved its minutes): the whole of it, above a phone's card.
  // A map just shown (a reload straight onto the way) may have no size yet: waited for, a few frames, and the way
  // framed only once it has one, or it's fitted to nothing and left there.
  if (jrFramed === J.hrefs[J.i]) return;
  const box = map.getContainer();
  for (let i = 0; i < 10 && box.clientHeight < 200; i++) await new Promise(requestAnimationFrame);
  if (box.clientHeight < 200 || jrKey !== key) return;
  jrFramed = J.hrefs[J.i];
  const b = new maplibregl.LngLatBounds();
  for (const f of [...lines, ...marks]) for (const c of f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.coordinates) b.extend(c);
  sized();
  jrBounds = b;
  frameWay();
}
/** A phone's card for the directions: the page's own sheet (where to and from, the ways as rows, the drawn way told
 *  leg by leg), under the map with the way drawn. A row tapped draws that way; a swipe across, the next. */
function journeyCard(J, app) {
  // A long press's 'Change directions' card is up over these directions: the feed's tick leaves it. By their address
  // (a 'no bus goes there' card's base is 'none:' and where to, never the address, and the tick drew it back over).
  if (swapUp === (J.none ? J.addr : J.base)) return;
  const card = col.querySelector('#mapcard');
  const markup = `<div class="grip"></div>` + J.sheet();
  // The same directions drawn again (the feed's tick, every few seconds): the card as the rider left it. A 'no bus goes
  // there' card has no ways' sheet, and was taken for a new one on every tick: shut down to its head each time.
  const again = !!card.querySelector(':scope > .journeysheet, :scope > .gonone') && card.classList.contains('open') && card.dataset.way === J.base;
  // From way to way, the card keeps its height, so the rows stay under the thumb: a longer way scrolls in it.
  if (again) { if (!card.classList.contains('peek')) card.style.setProperty('--jh', card.offsetHeight + 'px'); morph(card, markup); }
  else { card.style.removeProperty('--jh'); card.innerHTML = markup; card.scrollTop = 0; card.classList.remove('peek'); delete card.dataset.min; }
  J.mount(card);
  card.dataset.way = J.base;
  card.classList.remove('hidden');
  card.classList.add('open');
  // A long card would leave the map a sliver: it opens at its head (where to, from, the ways), the legs a swipe up.
  if (!again && card.offsetHeight > 0.5 * map.getContainer().clientHeight) { fitPeek(card); card.classList.add('peek'); }
}
/** Out of the directions: back where they were opened from. */
function backToWays() {
  const base = col.querySelector('#mapcard').dataset.way;
  // By the history only when the page before is the app's own (main.js stamps it): opened from a link, Back left it.
  if (history.state && history.state.prev) history.back(); else if (base) location.hash = base;
}
/** To the next way or the one before, in place: Back still leaves the directions. */
function stepWay(dir) {
  const rows = [...col.querySelectorAll('#mapcard .jrow[data-go]')], i = rows.findIndex(r => r.classList.contains('picked'));
  const b = rows[i + dir];
  if (b) asPage(b.dataset.go);
}

// ---- a route in view: each of its stops with that route's next bus there today, on the side of the road it stops on.
// Not one bus's times, as a run's are: the next bus at each stop, so they needn't rise along the line.
const ways = new Map();   // route → its stops' way (bearing) along its line, worked out once
async function routeWays(ri) {
  if (ways.has(ri)) return ways.get(ri);
  const fc = await shapes(), way = new Map(), kx = Math.cos(41.74 * Math.PI / 180);
  for (const seq of Object.values(D.routes[ri].stops || {})) {
    const path = fc ? runPath(fc, ri, seq.map(si => [0, si])) : seq.map(si => [D.stops[si].lon, D.stops[si].lat]);
    let from = 0;
    for (const si of seq) {
      if (way.has(si)) continue;
      const s = D.stops[si];
      let k = from, best = Infinity;
      for (let i = from; i < path.length; i++) { const d = distance(s.lat, s.lon, path[i][1], path[i][0]); if (d < best) { best = d; k = i; } if (best < 15 && d > 400) break; }
      from = k;
      const a = path[Math.max(0, k - 2)], b = path[Math.min(path.length - 1, k + 2)];
      if (a && b && (a[0] !== b[0] || a[1] !== b[1])) way.set(si, Math.atan2((b[0] - a[0]) * kx, b[1] - a[1]) * 180 / Math.PI);
    }
  }
  ways.set(ri, way);
  return way;
}
let rtShown = null, rtWired = false, rtBase = null, rtAt = '', rtEmpty = false;   // rtEmpty: the times' source cleared, and not set since
const bear = (p, q) => Math.atan2((q.lon - p.lon) * Math.cos(p.lat * Math.PI / 180), q.lat - p.lat) * 180 / Math.PI;
/** A route's times on the map just after the frame that asked for them: the page or card it comes with is on screen
 *  first. Asked for again before then, the last word counts. */
let rtWant = null, rtDue = false;
function routeTimesSoon(ri) {
  rtWant = ri;
  if (rtDue) return;
  rtDue = true;
  afterPaint(() => { rtDue = false; routeTimes(rtWant, now()); });
}
async function routeTimes(ri, clockNow) {
  if (!map || !ready) return;
  if (!map.getSource('rtimes')) {
    map.addSource('rtimes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const dk = dark();
    // Each line its own colour (a live estimate blue, a later day grey): a stop with a time each way, one of them
    // the feed's, mustn't paint the timetable's line as live too.
    const text = { 'text-field': ['format', ['get', 't1'], { 'text-color': ['get', 'c1'] }, ['get', 't2'], { 'text-color': ['get', 'c2'] }], 'text-font': ['Noto Sans Medium'], 'text-size': 12.5, 'text-max-width': 20 };
    const paint = { 'text-color': ['case', ['get', 'live'], dk ? '#94bce3' : '#416180', ['get', 'later'], dk ? '#9a9ca0' : '#6b6c70', dk ? '#eef0f2' : '#1d1f20'], 'text-halo-color': dk ? '#101214' : '#f2f2f3', 'text-halo-width': 1.6 };
    // A stop facing another of the route's: its time on the bus's side, so the two read apart. Any other: beside its
    // own dot, off the road (either side) where there's room, along it only when neither side has.
    map.addLayer({ id: 'route-times', type: 'symbol', source: 'rtimes', layout: { ...text, 'text-variable-anchor-offset': ['get', 'v'], 'symbol-sort-key': ['get', 'sk'] }, paint });   // a first run's 'starts here' placed before the rest
  }
  if (!rtWired) { rtWired = true; map.on('moveend', () => { const k = map.getZoom().toFixed(2) + '/' + map.getBearing().toFixed(1); if (k !== rtAt) placeTimes(); }); }
  // A route's own page has them too, beside its list: each stop's next bus where the stop is, with the card down.
  rtShown = ri;
  // Cleared once: cleared again at every redraw (the minute, each word from the feed) it was laid out anew each time.
  if (ri === null) { rtBase = null; if (!rtEmpty) { rtEmpty = true; map.getSource('rtimes').setData({ type: 'FeatureCollection', features: [] }); } return; }
  const [way, fc] = await Promise.all([routeWays(ri), shapes()]);
  if (rtShown !== ri) return;
  const all = [...new Set(Object.values(D.routes[ri].stops || {}).flat())], items = [];
  // Facing another: this route's stop the other way on the same road, across it or up to a few blocks along (16's
  // highway, both ways). Not one the other way a street over, as 5's Main and 200 East; nor a twin on another route,
  // whose dot has no time beside it to be mistaken for this one.
  const facing = si => all.some(o => { const p = D.stops[si], q = D.stops[o];
    if (o === si || !way.has(o) || Math.abs(((way.get(o) - way.get(si)) % 360 + 540) % 360 - 180) < 120) return false;
    const d = distance(p.lat, p.lon, q.lat, q.lon), x = (bear(p, q) - way.get(si)) * Math.PI / 180;
    return Math.abs(d * Math.sin(x)) < 80 && Math.abs(d * Math.cos(x)) < 800; });
  // A time as short as it reads: today's bare, a later day's with its day ("6:23 Mon"), in grey besides.
  const short = t => (t.live ? '' : aboutMark(t.r, t.si)) + clock(t.min).h + (t.day === 0 ? '' : ' ' + dayName(t.ymd, true));
  const dk = dark(), colour = t => t.live ? (dk ? '#94bce3' : '#416180') : t.day > 0 ? (dk ? '#9a9ca0' : '#6b6c70') : (dk ? '#eef0f2' : '#1d1f20');
  // Whose time it is. With two buses out on the route a stop's next bus could be either, so each time says which
  // ('6:10 · bus 4006'), the same numbers the route's card lists. A bus picked out (its ring, its card) narrows the
  // times to that bus's alone, at the stops still ahead of it, and the numbers come off. One bus out: plain times.
  const buses = rtStale() ? [] : rt.buses.filter(b => b.ri === ri);
  const sb = selectedBus || ringed, picked = sb ? buses.find(b => b.id === sb) : null;   // one ringed from the route's list, as one picked
  const busOf = t => { const u = t.trip !== undefined && rt.trips[D.trips[t.trip]]; return u && u.v ? buses.find(b => b.id === 'c:' + u.v) : null; };
  const which = t => { if (picked || buses.length < 2) return ''; const b = busOf(t); return b ? ' · bus ' + b.label : ''; };
  // A picked bus's times run from where it is to its next call at the Transit Center, and today only, so a stop it
  // has passed gets no time (not its run tomorrow). Without a run (a trip the timetable lacks) its trip's stops.
  const run = picked ? runAhead(picked, clockNow) : null;
  const inRun = x => run ? !!run.trips.get(x.trip)?.has(x.si) : D.trips[x.trip] === picked.trip;
  let late = null;   // the feed's word at the last stop of the run it has one for, carried to the run's end
  for (const si of all) {
    const t = nextAt(si, 1, clockNow, picked ? 1 : 8, x => x.r === ri && (!picked || inRun(x)))[0];
    if (!t) continue;
    if (run && t.live && (late === null || t.min > late.min)) late = { min: t.min, delay: t.live.delay };
    // The day's first run, where it starts partway along the route: said, so the stops before it (their first bus the
    // run after) don't look out of order. Not at the Transit Center, where every run starts.
    // Each way's first, as the route's sheet marks it (the day's single earliest missed the other way's). Not a trip
    // its bus came into off the other way (15 south from Richmond, the same bus turned round from 15 north): its
    // block's trip before it on the route, its run's start, started it.
    const starts = !D.stops[si].hub && Object.keys(D.routes[ri].stops || {}).some(d => { const f = runsOn(ri, t.ymd, d)[0]; return f && f.trip === t.trip && f.si === si && runOf(f.trip, t.ymd)[0] === f.trip; });
    let label = short(t) + which(t) + (starts ? ' · starts here' : '');
    let lines = [[label, colour(t)]];
    // Where one way calls only on request (16 north at Pepperidge Farms): the next bus each way, a line apiece, the
    // way it goes on each, so the one on request doesn't read as the stop's only bus.
    if (onRequest(si, ri, 0) || onRequest(si, ri, 1)) {
      const ways = [0, 1].map(d => nextAt(si, 1, clockNow, picked ? 1 : 8, x => x.r === ri && x.dir === d && (!picked || inRun(x)))[0]).filter(Boolean).sort((x, y) => x.req - y.req);
      lines = ways.map(x => [short(x) + ' ' + (h => /^to /.test(h) ? h : h.replace(/bound$/i, '').toLowerCase())(headsign(x)) + which(x) + (x.req ? ' · on request' : ''), colour(x)]);
      label = lines.map(l => l[0]).join('\n');
    }
    items.push({ si, w: way.has(si) ? way.get(si) : null, lock: way.has(si) && facing(si), starts, props: { sk: starts ? 0 : 1, t: label, live: !!t.live, later: t.day > 0, t1: lines[0][0], c1: lines[0][1], t2: lines[1] ? '\n' + lines[1][0] : '', c2: lines[1] ? lines[1][1] : lines[0][1] } });
  }
  // The run's end where the departures don't reach it: the arrival at the Transit Center that closes a numbered
  // route's trip (nobody boards there, so the timetable's departures leave it out), as late as the run is.
  if (run && run.end && !items.some(i => i.si === run.end.si)) {
    const si = run.end.si, t = { min: run.end.min + (late ? late.delay : 0), day: 0, ymd: clockNow.ymd, live: !!late };
    const label = short(t) + ' · arrives', c = colour(t);
    items.push({ si, w: way.has(si) ? way.get(si) : null, lock: way.has(si) && facing(si), props: { sk: 1, t: label, live: !!late, later: false, t1: label, c1: c, t2: '', c2: c } });
  }
  rtBase = { items, lines: fc ? fc.features.filter(f => f.properties.route === ri).map(f => f.geometry.coordinates) : [] };
  placeTimes();
}
/** The run ahead of a picked bus: its stops from where it is to its next call at the Transit Center, as
 *  { trips: Map(trip index → Set(stop)), end: { si, min } | null }, the end being the trip's last stop when the run
 *  gets there (the Center, for a numbered route: an arrival the departures leave out). A loop's trip runs from
 *  55 North Main round to 55 North Main with the Center partway, so the run cuts off there; a bus past the Center
 *  runs to its trip's end and on into the next trip, up to the Center. Null for a trip the timetable lacks. */
function runAhead(b, clockNow) {
  const ti0 = (tripNamed(b.trip) ?? -1);
  if (ti0 < 0) return null;
  const trips = new Map(), u = rt.trips[b.trip], nowS = Date.now() / 1000;
  // Where it is: the stop the feed says it calls at next; failing that, the first stop not long behind the clock
  // (the times themselves drop any stop the bus has been to, so a start too early costs nothing).
  const nextSi = nextStopOf(b);
  let seq = tripStops(ti0), ti = ti0, ymd = clockNow.ymd;
  let k = nextSi !== undefined ? seq.findIndex(x => x[1] === nextSi) : -1;
  if (k < 0) k = seq.findIndex(x => x[0] >= clockNow.min - 15);
  if (k < 0) k = seq.length;
  // At the Center already, by the feed's word (listed there past its time, boarding): the run is the one leaving it.
  const leaving = si => { const hit = ti === ti0 && u && u.at.get(D.stops[si].id); return hit && !hit.skipped && hit.time < nowS - 30; };
  for (let hops = 0; hops < 3; hops++) {
    const set = new Set();
    trips.set(ti, set);
    for (; k < seq.length; k++) {
      const si = seq[k][1];
      set.add(si);
      if (D.stops[si].hub && k > 0 && !leaving(si)) return { trips, end: null };
    }
    const te = tripEnd(ti);
    if (te && D.stops[te.si].hub) return { trips, end: te };
    const n = nextTrip(ti, ymd), ns = n !== undefined ? tripStops(n) : [];
    if (!ns.length || ns[0][0] - (te ? te.min : seq[seq.length - 1][0]) > 45) return { trips, end: te };
    ti = n; seq = ns; k = 0;
  }
  return { trips, end: null };
}
/** The way on from a point of a trip, as [[minute, stop, (route)] …]. The route is a loop of string and the picked
 *  point cuts it: from the stop just passed (`seq[k - 1]`, the picked stop itself for a stop), on round the run and
 *  through the next trips on the same route until it comes back to that very stop. On a loop that's one lap; on a
 *  route that runs out and back (12's to Hyrum) it's out, round the far end and back, three timetable trips at most.
 *  A run that changes route at the Transit Center (a Saturday's 2 and 5, 9 and 1) gets a short tail on the other
 *  route instead, its stops marked with it. */
function pathFrom(ti0, k, ri, clockNow) {
  const seq0 = tripStops(ti0);
  const passed = k > 0 ? seq0[k - 1][1] : null, self = si => si === passed;
  const path = k > 0 ? [seq0[k - 1]] : [], add = x => { if (!path.length || path[path.length - 1][1] !== x[1]) path.push(x); };
  let ti = ti0, seq = seq0, ymd = clockNow.ymd;
  for (let hops = 0; hops < 4; hops++) {
    for (; k < seq.length; k++) { add(seq[k]); if (self(seq[k][1])) return path; }
    const te = tripEnd(ti);
    if (te) { add([te.min, te.si]); if (self(te.si)) return path; }
    const n = nextTrip(ti, ymd), ns = n !== undefined ? tripStops(n) : [], nr = n !== undefined ? tripRoute(n) : null;
    if (!ns.length || ns[0][0] - (te ? te.min : seq[seq.length - 1][0]) > 45) return path;
    if (nr && nr.r !== ri) { for (const x of ns.slice(0, 3)) add([x[0], x[1], nr.r]); return path; }
    ti = n; seq = ns; k = 0;
  }
  return path;
}
/** A way's bus coming to it, with the direction arrows: the layers a way drawn leaves up (the rest of a run's go). */
const APPROACH = [...RUN_STRANDS, 'runs-approx', 'runs-arrows'];
/** The bus a way's ride boards, from the feed: the one on the ride's trip, or the one the feed says will run it. */
function rideBus(l) {
  if (l.u || l.t.trip === undefined) return null;
  const on = busOn(l.t.trip);
  if (on) return on.bus;
  const u = rt.trips[D.trips[l.t.trip]];
  return u && u.v ? rt.buses.find(x => x.id === 'c:' + u.v) || null : null;
}
/** The drawn way's bus coming to it: the first ride's bus to the stop it's boarded at; once that's gone (the rider on
 *  it), the change's bus to the change stop. Its way from where it is to that stop and no further (the way's own line
 *  takes over there), round the turn of an out-and-back if that's how it comes. None for a bus not yet out. */
function approach(clockNow) {
  const p = JR && JR.plan;
  // Today's only, by its date: a way worked out for a time picked is day 0 of that day, and tomorrow's 9:11 took the
  // bus running that trip today for its own.
  if (!p || p.ymd !== clockNow.ymd) return null;
  const rides = p.legs.filter(l => l.kind === 'ride');
  const l = rides.length > 1 && clockNow.min > rides[0].on ? rides[1] : rides[0], b = l && rideBus(l);
  const stops = b ? approachPath(b, l.t.trip, l.from, clockNow) : null;
  return stops && stops.length > 1 ? { bus: b, stops } : null;
}
/** A bus's way on, trip to trip, up to a stop of a trip it's yet to run (or is running): null when it's past it or
 *  doesn't come to it. Each stop [minute, stop, route where it's another's]. */
function approachPath(b, target, si, clockNow) {
  const p = busPlace(b);
  if (!p) return null;
  let ti = p.ti, seq = tripStops(ti), k = p.k;
  const path = k > 0 ? [seq[k - 1]] : [];
  const add = (x, r) => { if (!path.length || path[path.length - 1][1] !== x[1]) path.push(r !== b.ri ? [x[0], x[1], r] : [x[0], x[1]]); };
  for (let hops = 0; hops < 4; hops++) {
    const tr = tripRoute(ti), r = tr ? tr.r : b.ri;
    for (; k < seq.length; k++) { add(seq[k], r); if (ti === target && seq[k][1] === si) return path; }
    if (ti === target) return null;
    const te = tripEnd(ti);
    if (te) add([te.min, te.si], r);
    const n = nextTrip(ti, clockNow.ymd);
    if (n === undefined) return null;
    ti = n; seq = tripStops(n); k = 0;
  }
  return null;
}
/** A picked bus's way on: from where it is (busPlace: the feed's next stop, held against the bus's place), or failing
 *  that the clock. Empty for a trip the timetable lacks. */
function busPath(b, clockNow) {
  const p = busPlace(b);
  if (p) return pathFrom(p.ti, p.k, b.ri, clockNow);
  const ti0 = (tripNamed(b.trip) ?? -1);
  if (ti0 < 0) return [];
  const seq0 = tripStops(ti0), nextSi = nextStopOf(b);
  let k = nextSi !== undefined ? seq0.findIndex(x => x[1] === nextSi) : -1;
  // Its next stop the trip's end (the Transit Center, kept apart from the trip's stops): past them all. Unfound, the
  // way was worked out by the clock instead, from a stop behind the bus, and cut at none of it.
  const te = tripEnd(ti0);
  if (k < 0 && te && nextSi === te.si) k = seq0.length;
  if (k < 0) k = seq0.findIndex(x => x[0] >= clockNow.min - 15);
  if (k < 0) k = seq0.length;
  return pathFrom(ti0, k, b.ri, clockNow);
}
/** The routes under the pointer on the Center's map: their buses out lit, their rows on the board tinted (hub.js). */
function pointRoutes(ris) {
  const keys = [...new Set(ris.map(familyKey))];
  hubPointAt(keys, keys.length && !rtStale() ? rt.buses.filter(b => keys.includes(familyKey(b.ri)) && !offDuty(b)).map(b => b.id) : []);
}
/** The buses lit from the Center's board whose ways in are drawn (a tap on a bus's name or a group's bar), out now and
 *  not in already: eight at most, the strands there are. */
const hubWays = () => { const hl = hubLit(); return !hl || rtStale() ? [] : hl.ways.map(findBus).filter(b => b && distance(b.lat, b.lon, D.hub.lat, D.hub.lon) > HUB_IN).slice(0, RUN_STRANDS.length); };
const hubWaysKey = () => hubWays().map(b => b.id + '@' + b.lat.toFixed(4) + ',' + b.lon.toFixed(4)).join(';');
/** A bus's way in: its way on (busPath), up to its next call at the Center. */
function wayIn(b, clockNow) {
  const p = busPath(b, clockNow), k = p.findIndex((x, i) => i > 0 && D.stops[x[1]].hub);
  return k < 0 ? p : p.slice(0, k + 1);
}
/** Lit from the board: the buses brought up and the rest dimmed, their ways in drawn, and with a tap the map framed on
 *  them and the Center, the ways in and all. */
window.addEventListener('hublight', e => {
  if (!map || !ready) return;
  for (const m of busMarkers.values()) paintBus(m);
  if (hubOn) hubBadges();
  drawRunsSoon();
  if (!e.detail.frame) return;
  const hl = hubLit(), bb = hubBounds(), clockNow = now();
  for (const id of hl ? hl.ids : []) {
    const b = findBus(id);
    if (!b) continue;
    bb.extend([b.lon, b.lat]);
    if (hl.ways.includes(id)) for (const [, si] of wayIn(b, clockNow)) bb.extend([D.stops[si].lon, D.stops[si].lat]);
  }
  frame(bb, { maxZoom: wide() ? 18 : 17.6, duration: 600 });
});
/** A picked stop's ways on, one per route (and per direction, where a route calls both ways at one stop): the way
 *  its next bus goes, or the day's last when they've all gone, so a stop late at night still shows the way. */
function stopPaths(si, ris, clockNow) {
  const out = [], ts = timesOn(si, clockNow.ymd).sort((a, b) => a.min - b.min);
  // A road's routes as one (data.js corridor: 16 AM, 16 PM and the Preston commuter's midday run), one way on each way
  // from here: the road's own route's next run, 16's, in its colour; another operator's on it only where the road's own
  // route doesn't call here that way, or when it's the one picked (its page). Three strands side by side read as three
  // routes, and PRT's olive bold along Main beside 16's took the road from it. (The commuter's ways are numbered as
  // 16's are, tools/prt.json.)
  const roads = new Map();
  for (const ri of ris) (roads.get(corridorKey(ri)) || roads.set(corridorKey(ri), new Set()).get(corridorKey(ri))).add(ri);
  for (const road of roads.values()) {
    const all = ts.filter(t => road.has(t.r));
    const own = [...new Set(all.map(t => t.dir))].flatMap(d => { const way = all.filter(t => t.dir === d), ours = way.filter(t => !opOf(t.r)); return ours.length ? ours : way; });
    for (const d of new Set(own.map(t => t.dir))) {
      const list = own.filter(t => t.dir === d), t = list.find(t => t.min >= clockNow.min) || list[list.length - 1];
      const k = tripStops(t.trip).findIndex(x => x[1] === si && x[0] === t.min);   // by minute: a loop's trip passes its first stop twice
      if (k >= 0) out.push({ ri: t.r, stops: pathFrom(t.trip, k + 1, t.r, clockNow) });
    }
  }
  return out;
}
/** The routes whose way on is drawn: a picked Connect bus's, or a picked stop's (a route in view, when the stop is
 *  its; the hub's none, its bays say). */
function routesInPlay() {
  if (JR) return JR.routes;   // a way drawn: its buses bright, the rest dim
  const sb = selectedBus || ringed;   // a bus ringed from its route's list draws its way on as one picked does
  if (sb) { const c = findBus(sb); return c ? [c.ri] : []; }
  const si = selected ? D.stopById[selected] : undefined;
  if (si === undefined || stop(si).hub) return [];
  return focusRoute !== undefined && stop(si).routes.includes(focusRoute) ? [focusRoute] : [...stop(si).routes];
}
/** The shuttle loops whose way on is drawn: a picked shuttle bus's; a picked shuttle stop's, every loop that calls
 *  there (the same pole as a Connect stop's included, beside that stop's routes). A loop with no line at all (under
 *  three stops, no shape) has no way to draw. */
function loopsInPlay() {
  if (!U || JR) return [];
  const drawn = ri => U.routes[ri].shape.length || U.routes[ri].stops.length >= 3;
  const sb = selectedBus || ringed;
  if (sb) { if (findBus(sb)) return []; const b = live.buses.find(x => x.id === sb); return b && drawn(b.ri) ? [b.ri] : []; }
  const usi = selectedU !== null ? selectedU : uHilite ? U.stopById[uHilite] : selected && D.stopById[selected] !== undefined && U.sharedByCvtd[D.stopById[selected]] ? U.sharedByCvtd[D.stopById[selected]].i : undefined;
  return usi === undefined ? [] : U.stops[usi].routes.filter(drawn);
}
/** A shuttle loop's way on from a point: its line (the shape, or stop to stop where it has none) cut at the point's
 *  place on it and closed back there, so it runs once round, the way the buses go, and ends where it began. `along`:
 *  the point's distance along the shape where it's known (a stop's, a bus's), so a road the loop passes twice is cut
 *  on the right pass; else the nearest stretch. */
function loopPath(ri, from, along) {
  const r = U.routes[ri], ring = r.shape.length ? r.shape.slice() : r.stops.map(si => [U.stops[si].lon, U.stops[si].lat]);
  if (ring.length < 2) return [];
  if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ring.push(ring[0]);
  let hint = -1;
  if (along !== undefined && r.shape.length) { let d = Infinity; r.cum.forEach((c, i) => { if (Math.abs(c - along) < d) { d = Math.abs(c - along); hint = i; } }); }
  let bi = 0, best = Infinity;
  for (let i = 0; i + 1 < ring.length; i++) {
    if (hint >= 0 && Math.abs(i - hint) > 1 && Math.abs(i - hint) < ring.length - 2) continue;   // beside the known place only
    const [ax, ay] = ring[i], [bx, by] = ring[i + 1], vx = (bx - ax) * KX, vy = (by - ay) * KY, px = (from[0] - ax) * KX, py = (from[1] - ay) * KY, L2 = vx * vx + vy * vy;
    const t = L2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0, e = Math.hypot(px - t * vx, py - t * vy);
    if (e < best) { best = e; bi = i; }
  }
  return [from, ...ring.slice(bi + 1), ...ring.slice(1, bi + 1), from];
}
const KX = Math.cos(41.74 * Math.PI / 180) * 111320, KY = 110540;   // degrees to metres, near enough for the valley
/** A way in pieces of equal length, each coloured with the strength of its place along, fading evenly from full at
 *  the start to faint at the end, where it melts into the road: where two stretches of the way share a road, the
 *  stronger is the sooner. */
function fadePieces(path, hex, props) {
  const col = lineInk('#' + hex), [r, g, b] = [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16));
  const L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot((path[i][0] - path[i - 1][0]) * KX, (path[i][1] - path[i - 1][1]) * KY));
  const T = L[L.length - 1];
  if (!(T > 0)) return [];
  const N = Math.max(6, Math.min(48, Math.round(T / 150))), strength = p => 1 - 0.92 * p;   // a straight fade: two ways of a route can share a road anywhere along it, and the line's strength says which comes first
  const at = d => { let i = 1; while (i < L.length - 1 && L[i] < d) i++; const f = L[i] > L[i - 1] ? (d - L[i - 1]) / (L[i] - L[i - 1]) : 0; return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f]; };
  const out = [];
  for (let n = 0; n < N; n++) {
    const a = T * n / N, z = T * (n + 1) / N, pts = [at(a)];
    for (let i = 0; i < path.length; i++) if (L[i] > a && L[i] < z) pts.push(path[i]);
    pts.push(at(z));
    const al = strength((n + 0.5) / N);
    out.push({ type: 'Feature', properties: { ...props, a: al, color: `rgba(${r},${g},${b},${al.toFixed(3)})` }, geometry: { type: 'LineString', coordinates: pts } });
  }
  return out;
}
/** A strand's arrows, in its lane: the way in a few long stretches (its pieces are too short to carry one each), each
 *  as strong as the strand is there, so where a loop comes back past, the sooner way's arrows are the plain ones. None
 *  in its `gaps` ([from, to] metres along: onDots). */
function arrowLines(path, hex, lane, gaps = []) {
  const c = lineInk('#' + hex).slice(1).toLowerCase(), L = [0];
  for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot((path[i][0] - path[i - 1][0]) * KX, (path[i][1] - path[i - 1][1]) * KY));
  const T = L[L.length - 1], N = Math.max(1, Math.min(6, Math.round(T / 700))), out = [];
  const walk = gaps.length ? path.map((p, i) => [L[i], p]) : null;
  for (let n = 0, i = 0; n < N; n++) {
    const z = T * (n + 1) / N, i0 = i, pts = [path[i]];
    while (i + 1 < path.length && L[i + 1] <= z) pts.push(path[++i]);
    if (n === N - 1) while (i + 1 < path.length) pts.push(path[++i]);
    const props = { arrow: true, hex: c, op: Math.max(0.35, 1 - 0.92 * (n + 0.5) / N), o14: [0, lane * 8], o17: [0, lane * 12] };
    for (const line of walk ? lessGaps(L[i0], L[i], gaps).map(([a, b]) => slice(walk, a, b)) : [pts]) if (line.length > 1) out.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: line } });
  }
  return out;
}
/** [a, b] less the gaps in it. */
function lessGaps(a, b, gaps) {
  const out = [];
  for (const [p, q] of gaps) { if (q <= a || p >= b) continue; if (p > a + 1) out.push([a, p]); a = Math.max(a, q); }
  if (b > a + 1) out.push([a, b]);
  return out;
}
/** A way on (`path`, its `stops` at their places `at` along it) through a stretch its route `ri` is closed on by
 *  Connect's notice, as the route's line dots it (closedSegments): each point's kind, 2 from the served stop before a
 *  closed run to the one after (left to the dots: onDots), else 0. Null where the way on passes no such stretch. */
function closedKinds(path, at, stops, ri, ymd) {
  const n = stops.length, out = m => stops[m][2] === undefined && closedRoutes(stops[m][1], ymd).has(ri);
  let kind = null;
  for (let i = 0; i < n; i++) {
    if (!out(i)) continue;
    let j = i; while (j + 1 < n && out(j + 1)) j++;
    kind ||= path.map(() => 0);
    for (let v = i > 0 ? at[i - 1] : 0; v <= (j + 1 < n ? at[j + 1] : path.length - 1); v++) kind[v] = 2;
    i = j;
  }
  return kind;
}
/** Where a way on, by a closed run (kind 2), runs along its route's dotted line the way the
 *  route goes there (not the road's other pass, an out-and-back's): [from, to] metres along it, a block or so at least. */
function onDots(path, kind, ri) {
  const { STEP, NEAR, SCRAP } = VOUCH, segs = [];
  for (const f of drawn.cut ? drawn.cut.closed.features : []) if (f.properties.route === ri) { const c = f.geometry.coordinates; for (let k = 1; k < c.length; k++) segs.push([c[k - 1], c[k]]); }
  if (!segs.length) return [];
  const on = (x, y, hx, hy) => segs.some(([[ax, ay], [bx, by]]) => {
    const vx = (bx - ax) * KX, vy = (by - ay) * KY, px = (x - ax) * KX, py = (y - ay) * KY, L2 = vx * vx + vy * vy;
    const t = L2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0;
    return Math.hypot(px - t * vx, py - t * vy) <= NEAR && vx * hx + vy * hy > 0.5 * Math.sqrt(L2) * Math.hypot(hx, hy);
  });
  const runs = [];
  for (let k = 0, d = 0; k + 1 < path.length; k++) {
    const [ax, ay] = path[k], [bx, by] = path[k + 1], hx = (bx - ax) * KX, hy = (by - ay) * KY, len = Math.hypot(hx, hy);
    if (kind[k] === 2 && kind[k + 1] === 2) for (let s = 0; s < len; s += STEP) {
      if (!on(ax + (bx - ax) * s / len, ay + (by - ay) * s / len, hx, hy)) continue;
      const last = runs[runs.length - 1], d1 = d + Math.min(len, s + STEP);
      if (last && last[1] >= d + s - 0.01) last[1] = d1; else runs.push([d + s, d1]);
    }
    d += len;
  }
  return runs.filter(([p, q]) => q - p >= SCRAP);
}
/** The way on from what's picked, drawn: a bus's from the bus, a stop's from the stop, each along its route's shape,
 *  bright there and fading round to where it comes back to itself. Nothing picked, or nothing to draw: cleared. */
let runsKey = null;
/** The ways the buses come (to a stop picked, a bus's own) drawn just after the frame that picked it: the card first. */
let runsDue = false;
function drawRunsSoon() { if (runsDue) return; runsDue = true; afterPaint(() => { runsDue = false; drawRuns(); }); }
async function drawRuns() {
  if (!map || !ready || !map.getSource('runs')) return;
  const clockNow = now(), empty = { type: 'FeatureCollection', features: [] };
  const sb = selectedBus || ringed, c = sb ? findBus(sb) : null, si = !sb && selected ? D.stopById[selected] : undefined, ris = routesInPlay();
  let wants = [];
  const ap = JR ? approach(clockNow) : null;
  if (JR) { const was = JR.appBus; JR.appBus = ap ? ap.bus.id : null; if (was !== JR.appBus) for (const m of busMarkers.values()) paintBus(m); }
  if (ap) wants = [{ ri: ap.bus.ri, stops: ap.stops, from: [ap.bus.lon, ap.bus.lat], head: ap.bus.speed > 2 ? ap.bus.course : null, open: true }];
  else if (JR) wants = [];
  else if (c) wants = [{ ri: c.ri, stops: busPath(c, clockNow), from: [c.lon, c.lat], head: c.speed > 2 ? c.course : null }];
  else if (hubWays().length) wants = hubWays().map(b => ({ ri: b.ri, stops: wayIn(b, clockNow), from: [b.lon, b.lat], head: b.speed > 2 ? b.course : null, open: true }));
  else if (si !== undefined && ris.length) wants = stopPaths(si, ris, clockNow);
  wants = wants.filter(w => w.stops.length > 1);
  // The shuttle's: no timetable, so each loop's line itself, from the bus or the stop round to it again.
  const ub = sb && !c ? live.buses.find(x => x.id === sb) : null;
  const usi = ub ? undefined : selectedU !== null ? selectedU : uHilite ? U.stopById[uHilite] : si !== undefined && U && U.sharedByCvtd[si] ? U.sharedByCvtd[si].i : undefined;
  const loops = loopsInPlay().map(ri => ({ ri, path: ub ? loopPath(ri, [ub.lon, ub.lat], ub.along) : loopPath(ri, [U.stops[usi].lon, U.stops[usi].lat], U.routes[ri].stopAlong[usi]) })).filter(w => w.path.length > 1);
  if (!wants.length && !loops.length) { if (runsKey !== null) { runsKey = null; map.getSource('runs').setData(empty); } return; }
  const pick = [sb, selected, selectedU, uHilite, hubWaysKey()].join('|');
  const key = (ap ? ap.bus.id + '@' + ap.bus.lat.toFixed(4) + ',' + ap.bus.lon.toFixed(4) : c ? c.id + '@' + c.lat.toFixed(4) + ',' + c.lon.toFixed(4) : ub ? ub.id + '@' + ub.lat.toFixed(4) + ',' + ub.lon.toFixed(4) : pick) + '|' + (dark() ? 'd' : 'l') + '|' + wants.map(w => w.ri + ':' + w.stops.map(x => x[1]).join('.')).join(';') + '|' + loops.map(w => w.ri).join('.') + '|' + drawn.cutKey;   // and the detours as drawn: a way round traced along the streets, a notice come or gone
  if (key === runsKey) return;
  const fc = wants.length ? await shapes() : null;
  if (!map || !map.getSource('runs') || pick !== [selectedBus || ringed, selected, selectedU, uHilite, hubWaysKey()].join('|')) return;   // moved on while the shapes came
  const n = wants.length + loops.length, feats = [], wf = n === 1 ? 1 : n === 2 ? 0.75 : 0.6;   // strands side by side, each narrower
  // One line a strand, faded along itself by its layer's gradient in its route's colour.
  let ns = 0;
  const strand = (path, hex, ln, gaps = []) => {
    const k = ns++;
    if (k >= RUN_STRANDS.length) return [];   // more ways than layers: no stop in the valley has them
    let T = 0;
    if (gaps.length) for (let i = 1; i < path.length; i++) T += Math.hypot((path[i][0] - path[i - 1][0]) * KX, (path[i][1] - path[i - 1][1]) * KY);
    map.setPaintProperty(RUN_STRANDS[k], 'line-gradient', fadeRamp(lineInk('#' + hex), T ? gaps.map(([a, b]) => [a / T, b / T]) : [], T ? 8 / T : 0));
    return [{ type: 'Feature', properties: { strand: k, wf, lane: ln }, geometry: { type: 'LineString', coordinates: path } }];
  };
  const lane = idx => (idx - (n - 1) / 2) * wf * 1.15;
  for (const [idx, w] of wants.entries()) {
    // The shape of each route in turn: the tail onto another route is that route's shape.
    const routeAt = i => w.stops[i][2] !== undefined ? w.stops[i][2] : w.ri;
    let path = [], firstLegs = 0;
    for (let i = 0; i < w.stops.length;) {
      const r = routeAt(i); let j = i;
      while (j + 1 < w.stops.length && routeAt(j + 1) === r) j++;
      const part = fc ? runPath(fc, r, w.stops.slice(i, j + 1)) : w.stops.slice(i, j + 1).map(([, x]) => [D.stops[x].lon, D.stops[x].lat]);
      if (i === 0) { const n = j >= 2 ? 3 : 2; firstLegs = fc ? runPath(fc, r, w.stops.slice(0, n)).length : n; }
      path.push(...(path.length && part.length ? part.slice(1) : part));
      i = j + 1;
    }
    // Through a stretch its route is closed on: left to the route's dots (closedKinds). Each point's kind goes with it
    // as the way's cut at the bus below.
    const at = [];   // each stop's place on it: runPath begins and ends each leg on the stop itself
    for (let m = 0, k = 0; m < w.stops.length; m++) {
      const s = D.stops[w.stops[m][1]];
      let f = k; while (f < path.length && !(path[f][0] === s.lon && path[f][1] === s.lat)) f++;
      if (f < path.length) k = f;
      at.push(k);
    }
    let kind = path.map(() => 0);
    const round = !w.open && w.stops.length > 2 && w.stops[w.stops.length - 1][1] === w.stops[0][1];
    const ck = path.length > 1 ? closedKinds(path, at, w.stops, w.ri, clockNow.ymd) : null;
    if (ck) kind = ck;
    // From the bus itself: the way cut at the bus's nearest point along its first two legs only (an out-and-back road
    // comes past again on the way back), headed its way when it's moving, unless the bus is off the line altogether, a
    // detour. Two: the stop it passed and the one it reaches next are by the feed's word, held to its place as the crow
    // flies (rt.js busPlace), and round a corner, just past a stop, it can still be on the one after (Route 12's at
    // 500 North and Main, the stop on Main behind it). The string closes at the bus too: where the way came back round
    // to the stop the bus passed, the stretch from that stop up to the bus goes on the end, so the line ends where it
    // began.
    if (w.from && path.length > 1) {
      let bi = -1, best = Infinity;
      for (let i = 0; i + 1 < Math.min(firstLegs, path.length); i++) {
        const [ax, ay] = path[i], [bx, by] = path[i + 1], vx = (bx - ax) * KX, vy = (by - ay) * KY, px = (w.from[0] - ax) * KX, py = (w.from[1] - ay) * KY, L2 = vx * vx + vy * vy;
        if (w.head !== null && w.head !== undefined && L2 > 100 && Math.abs(((Math.atan2(vx, vy) * 180 / Math.PI - w.head) % 360 + 540) % 360 - 180) > 75) continue;
        const t = L2 ? Math.max(0, Math.min(1, (px * vx + py * vy) / L2)) : 0, e = Math.hypot(px - t * vx, py - t * vy);
        if (e < best) { best = e; bi = i; }
      }
      if (bi >= 0 && best < 150) {
        const recut = (a, first) => [first, ...a.slice(bi + 1), ...(round ? [...a.slice(1, bi + 1), first] : [])];
        path = recut(path, w.from); kind = recut(kind, 0);
      }
    }
    const gaps = kind.includes(2) ? onDots(path, kind, w.ri) : [];
    if (path.length > 1) feats.push(...strand(path, D.routes[w.ri].color, lane(idx), gaps), ...arrowLines(path, D.routes[w.ri].color, lane(idx), gaps));
  }
  for (const [k, w] of loops.entries()) { const hx = uline(w.ri).slice(1), ln = lane(wants.length + k);
    feats.push(...(U.routes[w.ri].shape.length ? strand(w.path, hx, ln) : fadePieces(w.path, hx, { wf, lane: ln, approx: true })), ...arrowLines(w.path, uline(w.ri).slice(1), lane(wants.length + k))); }
  feats.sort((x, y) => (x.properties.a ?? 0) - (y.properties.a ?? 0));   // the brightest pieces drawn last, on top, where ways share a road
  runsKey = key;
  map.getSource('runs').setData({ type: 'FeatureCollection', features: feats });
}
// Where each time goes at this zoom and turn (a pan moves the times and the route together, so it changes nothing).
// Facing another: the bus's side, always. Any other: the spot around its dot furthest from the route's own line, so a
// time doesn't sit on the road or reach across to another street of the route, as 5's Main and 200 East, or
// Lewiston's spur and the highway.
function placeTimes() {
  if (!rtBase || !map.getSource('rtimes')) return;
  rtAt = map.getZoom().toFixed(2) + '/' + map.getBearing().toFixed(1);
  const turn = map.getBearing(), pts = [], cv = map.getContainer(), rm = room(), pp = pad();   // (pad: the panel beside it)
  const clear = { left: rm.left + pp.left, right: cv.clientWidth - rm.right - pp.right, top: rm.top, bottom: cv.clientHeight - rm.bottom };
  for (const line of rtBase.lines) {
    let a = null;
    for (const ll of line) {
      const b = map.project(ll);
      if (a) {
        const n = Math.min(400, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4));
        for (let i = 1; i <= n; i++) pts.push(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n);
      }
      a = b;
    }
  }
  const off = { left: [0.9, 0], right: [-0.9, 0], top: [0, 0.8], bottom: [0, -0.8], 'top-left': [0.6, 0.5], 'top-right': [-0.6, 0.5], 'bottom-left': [0.6, -0.5], 'bottom-right': [-0.6, -0.5] };
  const opp = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }, corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  const features = rtBase.items.map(({ si, w, lock, starts, props }) => {
    const s = D.stops[si], p = map.project([s.lon, s.lat]), rows = props.t.split('\n'), lw = Math.max(...rows.map(r => r.length)) * 7 + 4, h = 10 * rows.length;
    const box = { left: [p.x + 10, p.x + 12 + lw, p.y - h, p.y + h], right: [p.x - 12 - lw, p.x - 10, p.y - h, p.y + h],
      top: [p.x - lw / 2, p.x + lw / 2, p.y + 9, p.y + 11 + 2 * h], bottom: [p.x - lw / 2, p.x + lw / 2, p.y - 11 - 2 * h, p.y - 9],
      'top-left': [p.x + 6, p.x + 8 + lw, p.y + 5, p.y + 7 + 2 * h], 'top-right': [p.x - 8 - lw, p.x - 6, p.y + 5, p.y + 7 + 2 * h],
      'bottom-left': [p.x + 6, p.x + 8 + lw, p.y - 7 - 2 * h, p.y - 5], 'bottom-right': [p.x - 8 - lw, p.x - 6, p.y - 7 - 2 * h, p.y - 5] };
    // The route under the time counts most; the route just beyond it a little, so a time faces out from the route's
    // streets rather than into the block between them, and its neighbours along a street all face the same way.
    // And where the rest of the route lies, all told, within a few hundred pixels: a time leans away from it, so the
    // times down a street all face out even where the street itself is all that's near.
    let gx = 0, gy = 0;
    for (let i = 0; i < pts.length; i += 2) { const dx = pts[i] - p.x, dy = pts[i + 1] - p.y; if (dx * dx + dy * dy < 90000) { gx += dx; gy += dy; } }
    const g = Math.hypot(gx, gy) || 1;
    // Only the route's points near enough to be in or by one of its spots, for each spot to be held against.
    const near = [], rx = lw + 52, ry = 2 * h + 51;
    for (let i = 0; i < pts.length; i += 2) if (Math.abs(pts[i] - p.x) < rx && Math.abs(pts[i + 1] - p.y) < ry) near.push(pts[i], pts[i + 1]);
    // A spot running off the map left clear (the screen's edge, the search bar, the card) counts against it, short of
    // what the route under it counts, so a time faces the way it can be read: '6:00 · starts here' off Greenville, the
    // Pumpkin Walk's west corner, ran off the screen's left edge. Never enough to make a time wait: panned to, it's
    // there (a pan doesn't place them again).
    const score = k => { const [x0, x1, y0, y1] = box[k], m = 40; let n = x0 < clear.left || x1 > clear.right || y0 < clear.top || y1 > clear.bottom ? 400 : 0;
      for (let i = 0; i < near.length; i += 2) { const x = near[i], y = near[i + 1];
        if (x > x0 && x < x1 && y > y0 && y < y1) n += 1000; else if (x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m) n++; }
      const cx = (x0 + x1) / 2 - p.x, cy = (y0 + y1) / 2 - p.y;
      return n + 30 * (cx * gx + cy * gy) / (Math.hypot(cx, cy) * g); };
    let order = ['left', 'right', 'top', 'bottom'];
    if (w !== null) {
      const r = ((w + 90 - turn) % 360 + 360) % 360;   // the bus's right, on the screen
      const a = r < 45 || r >= 315 ? 'bottom' : r < 135 ? 'left' : r < 225 ? 'top' : 'right';
      order = lock ? [a] : [a, opp[a], ...(a === 'left' || a === 'right' ? ['top', 'bottom'] : ['left', 'right'])];
    }
    // Free: the clearest spot, the corners too; the next clearest kept for when another time has it. With nowhere clear
    // of the route, it waits for a closer zoom rather than sit on the road.
    if (!lock) {
      const n = Object.fromEntries([...order, ...corners].map(k => [k, score(k)]));
      // A first run's 'starts here' never waits: its clearest spot, clear or not.
      order = [...order, ...corners].filter(k => n[k] < 500 || starts).sort((x, y) => n[x] - n[y]).slice(0, 2);
    }
    if (!order.length) return null;
    return { type: 'Feature', properties: { ...props, v: order.flatMap(k => [k, off[k]]) }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } };
  }).filter(Boolean);
  map.getSource('rtimes').setData({ type: 'FeatureCollection', features }); rtEmpty = false;
}
