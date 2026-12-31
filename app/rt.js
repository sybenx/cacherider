// Connect, live: CVTD's GTFS-realtime feeds by way of a small relay on Cloudflare
// (the tracker refuses browser requests; see worker/). Bus positions for the map,
// and predicted times for every stop a trip is yet to reach, so a row can say
// "Live · 3 min late" instead of "Scheduled". Polled while a live screen is open.
import { D, A, waysAt, refreshSeen, setLive, distance, bearing, LIVE_URL, tripStops, tripEnd, tripRoute, tripNamed, staysOn, familyKey, timesOn, serviceSpan, nextTrip, prevTrip, busOf, closedRoutes, timed, keptOn } from './data.js';
import { now, dayDiff, clockText, dayFrom } from './time.js';

export const RT_URL = LIVE_URL;
const POLL = 5000, STALE = 90000;   // each bus reports every 3 to 8 seconds; the relay keeps the feed 5
/** A bus whose tracker has gone quiet: three minutes without a report (standing still, a bus still reports, every few
 *  seconds) and it's grey, its place an old one, counted nowhere; ten, and it's off the map. Bus 1168 was drawn in
 *  Route 12's colour 41 minutes after its last word. */
const QUIET = 180, GONE = 600;
const FROZEN = 300;   // seconds the feed's own time may lag the relay's before nothing in it is taken as live

export const rt = { at: 0, t: 0, buses: [], parked: [], crumbs: new Map(), trips: {}, doubt: new Set(), loopMode: {}, wanted: false, fetching: false, error: null };
/** A bus's route as last seen on a trip: a bus that has finished (logged off its trip, on its way in) still reports,
 *  with no trip to say whose it is. Kept by it, it stays on the map, grey (rt.parked: the map's alone, nothing else
 *  counts it). */
const lastRoute = new Map();
/** The trips of the last answer that had any, and its time: what an answer whose trip feed came back empty stands on. */
let lastTrips = null;
let timer = null;
/** 'trip:stop' → when the feed first stopped predicting that Transit Center bay for that trip: the bus pulled out. */
const left = new Map();
const LEFT_GRACE = 60000;   // a departure says now for this long after the bus leaves, rather than flip at once
/** trip → when a loop bus on it was first seen at its Transit Center stop: it's in, waiting. The feed's time for a
 *  stop a bus sits at is its arrival, then minutes old, so the bus's place is what says it hasn't gone. */
const here = new Map();
export const AT_STOP = 60;   // metres from its stop: a loop bus this close is at it (a route drawn as a line too, map.js)
const loopVotes = {};   // ri → { mode, n }: a loop's mode changes after two polls in a row agree
const listeners = new Set();
export function onRt(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function setRtWanted(w) {
  rt.wanted = w;
  if (w && !timer) timer = setInterval(() => tick(false), POLL);
  if (!w && timer) { clearInterval(timer); timer = null; }
  // Stale and not asked lately: ask now. Not on every redraw: a feed that fails at once (no signal, a refused
  // origin) would redraw the page, the redraw ask again, and round it would go, many times a second.
  if (w && Date.now() - rt.at > POLL && Date.now() - lastTry > POLL) tick(true);
}
/** A bus off its route right now: its reports since it left the line, by its label (the relay's watch, worker
 *  src/detours.js). Back on, its trail stays till the relay's record of that run is in (a run of one, drawn till the
 *  next bus comes by: data.js loadSeen), asked for a minute and a half on. Each { ri, pts: [[lat, lon], …], at: when
 *  last off, on: off now }. */
function trail(off, buses) {
  const t = Date.now();
  for (const [label, pts] of Object.entries(off || {})) {
    const b = buses.find(x => x.label === label);
    if (b && Array.isArray(pts) && pts.length) rt.crumbs.set(label, { ri: b.ri, pts, at: t, on: true });
  }
  for (const [label, c] of rt.crumbs) {
    if (off?.[label]?.length) continue;
    if (c.on) { c.on = false; c.at = t; for (const ms of [90e3, 330e3]) setTimeout(() => refreshSeen().catch(() => {}), ms); }
    // Its run in the relay's word now (drawn from there till the next bus by), or not five minutes on (a blip of a report
    // or two the relay doesn't keep), or four hours gone: put away.
    const kept = (A.seen || []).some(w => w.ri[0] === c.ri && w.last * 1000 >= c.at - 120e3);
    if (kept || waysAt > c.at + 300e3 || t - c.at > 4 * 3600e3) rt.crumbs.delete(label);
  }
}
export const rtStale = () => rt.at === 0 || Date.now() - rt.at > STALE;
// A tab back in view (hidden, its polling stops): the feed asked for at once, not on the interval's next beat.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rt.wanted && Date.now() - rt.at > POLL) tick(true); });
export const rtHasData = () => rt.at > 0;
export function rtSeen() { return clockText(now(new Date(rt.at)).min); }

// ---- the static side of each trip, indexed once: trip id → index, and index → route/headsign/direction
let tripIdx = null, tripInfo = null;   // tripIdx: by name, the day's own where two calendars run one differently (tripNamed)
function index() {
  if (tripIdx || !D || !D.trips) return;
  const ids = new Set(D.trips);
  tripIdx = { get: id => tripNamed(id), has: id => ids.has(id) };
  tripInfo = new Array(D.trips.length);
  for (const per of Object.values(D.times)) for (const rows of Object.values(per)) for (const t of rows) if (!tripInfo[t[4]]) tripInfo[t[4]] = { r: t[1], h: t[2], dir: t[3] };
}
/** The scheduled minute of a trip at a stop, from the stop's own rows. */
function schedMin(si, ti) {
  for (const rows of Object.values(D.times[si] || {})) for (const t of rows) if (t[4] === ti) return t[0];
  return null;
}
/** Minutes since local midnight for an epoch second, a day later counted past 1440. */
function toMin(sec) {
  const a = now(new Date(sec * 1000));   // the agency's clock, as the timetable is, whatever zone the phone is set to
  return a.min + 1440 * dayDiff(today(), a.ymd);
}
let todayAt = 0, todayYmd = '';
function today() { const t = Date.now(); if (t - todayAt > 1000) { todayAt = t; todayYmd = now().ymd; } return todayYmd; }

/** Whether buses should be out now, by the timetable: from 20 minutes before the day's first departure (buses pull
 *  out ahead of it) to an hour after its last (a late one still coming in), yesterday's late night included. Outside
 *  that the feed is asked every two minutes, not every five seconds: a bus out of hours is rare, and still shows. */
const IDLE = 120000;
function busesDue() {
  const c = now(), today = serviceSpan(c.ymd), last = serviceSpan(dayFrom(c.ymd, -1).ymd);
  return (!!today && c.min >= today[0] - 20 && c.min <= today[1] + 60) || (!!last && c.min + 1440 <= last[1] + 60);
}
let lastTry = 0;
async function tick(force) {
  if (!rt.wanted || rt.fetching || !D) return;
  if (!force && document.visibilityState !== 'visible') return;
  if (!force && Date.now() - lastTry < IDLE && !busesDue()) return;
  rt.fetching = true; lastTry = Date.now();
  try {
    const j = await (await fetch(RT_URL, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined })).json();   // a relay that hangs would stall the polling, not just this poll
    if (j.error) throw new Error(j.error);
    // A feed that has stopped moving still answers, every report in it as old as the feed: a bus there by the feed's
    // own clock, an hour after it last spoke. The relay says its own time (now) beside the feed's (t), so the age is
    // the relay's to tell, not the phone's clock: an answer FROZEN behind is no news, as an unreachable relay is.
    if (j.now && j.now - j.t > FROZEN) throw new Error('the feed has stopped');
    index();
    const trips = {};
    // Another operator's routes (data.js opOf) have no buses in this feed: anything it says on their trips is taken as
    // nothing, so their times stay the timetable's everywhere.
    const theirs = ri => ri !== undefined && ri >= 0 && !!(D.routes[ri] && D.routes[ri].op);
    // A trip feed come back empty while the feed's buses are on their trips is the feed missing a beat, not every
    // prediction gone: at 2:42:00 PM on 19 Oct it was its header alone, 15 bytes, beside all 20 buses, and for that poll
    // some 600 rows went from Live to the timetable or to a guess from the bus's place (a Blue Loop bus 11 min down all
    // but on time). The last trips the feed said stand for it while they're no older than STALE, as they would through a
    // poll that failed; the buses' places are this answer's. Older, the feed is taken at its word.
    let said = j.trips || {};
    if (Object.keys(said).length) lastTrips = { t: j.t, trips: said };
    else if (lastTrips && (j.buses || []).some(b => b.trip) && j.t - lastTrips.t <= STALE / 1000) said = lastTrips.trips;
    for (const [id, u] of Object.entries(said)) {
      const ti = tripIdx.get(id);
      if (ti !== undefined && tripInfo[ti] && theirs(tripInfo[ti].r)) continue;
      const at = new Map();
      let first = null, last = null;
      // The trip's final stop has no boarding row in the timetable (see tools/reduce.py), and on a loop it's
      // the same stop the trip left from: matched to that departure it would read as a bus half an hour late.
      const end = u.s.reduce((m, x) => Math.max(m, x[1] ?? -1), -1);
      // A loop's first stop is its last too (the Blue Loop's 55 North Main), and the feed has the one time for it, the
      // later call's: the trip's end, stamped on its first call as well. There it's the last of the stops listed, not
      // the first, and no call ahead: bus 4014 on the 6:05, coming down North Main at 6:13, had 55 North Main at 6:19
      // before 1341 North Main at 6:13, and that was its next stop: the card's first row, and its way on drawn from
      // 355 North Main, 2 km ahead of it (2026-10-16). It's the end's time, and the fresher: the end's own was 6:06.
      // A departure from there is before the stops after it (a Transit Center trip's, back to the Center), and stays.
      const e = u.s.find(x => x[1] === end);
      const early = e ? u.s.filter(x => { if (x === e || x[0] !== e[0] || x[3] === 1) return false;
        const rest = u.s.filter(y => y !== x && y !== e && y[3] !== 1);
        return rest.length ? rest.every(y => x[2] >= y[2] - 60) : x[2] >= e[2] - 60; }) : [];
      const s = early.length ? u.s.filter(x => !early.includes(x)).map(x => x === e ? [x[0], x[1], Math.max(x[2], ...early.map(y => y[2])), x[3]] : x) : u.s;
      for (const [sid, seq, time, rel] of s) {
        if (seq === end) continue;
        at.set(sid, { seq, time, skipped: rel === 1 });
        if (rel === 1) continue;
        if (!first || seq < first.seq) first = { sid, seq, time };
        if (!last || seq > last.seq) last = { sid, seq, time };
      }
      const waits = waitsOf(ti, s, end, j.t);
      let lastDelay = null;
      if (last && ti !== undefined && D.stopById[last.sid] !== undefined) {
        const sm = schedMin(D.stopById[last.sid], ti);
        if (sm !== null) lastDelay = toMin(waits.get(last.seq) ?? last.time) - sm;
      }
      trips[id] = { v: u.v, ts: u.ts, at, first, last, lastDelay, ti, stops: s, end, waits, hub: hubAhead(ti, at, j.t), cancelled: u.c === 1 };
    }
    const buses = [], parked = [];
    for (const b of j.buses || []) {
      if (!Number.isFinite(b.lat) || !Number.isFinite(b.lon)) continue;   // a report without a place is no bus on the map
      const ti = tripIdx.get(b.trip);
      let info = ti !== undefined ? tripInfo[ti] : null;
      let ri = info ? info.r : undefined;
      if (ri === undefined && b.route) ri = D.routeByShort[b.route];   // a detoured bus, from the tracker site: a route, no trip
      if (ri === undefined) {   // a trip the timetable doesn't know: the route is the id's prefix, as the relay reads it
        const m = /^([A-Z]+|\d+)/.exec(b.trip || '');   // 2_1400 → 2, 12S_1000_O → 12, B1_1058 → B (not B1, no route)
        if (m) ri = D.routeByShort[m[1]] ?? D.routes.findIndex(r => r.short.startsWith(m[1] + ' '));
        if (ri === -1) ri = undefined;
      }
      if (theirs(ri)) continue;
      const quiet = b.ts && j.t - b.ts > QUIET ? b.ts : 0;
      if (quiet && j.t - b.ts > GONE) continue;
      if (quiet && ri !== undefined && ri >= 0) { parked.push({ id: 'c:' + b.id, label: b.label || b.id, trip: b.trip || '', ri, lat: b.lat, lon: b.lon, course: b.bearing ?? 0, speed: b.speed, ts: b.ts, h: info ? info.h : null, dir: info ? info.dir : null, quiet }); continue; }
      if ((ri === undefined || ri < 0) && !b.trip && lastRoute.has(b.id)) { parked.push({ id: 'c:' + b.id, label: b.label || b.id, trip: '', ri: lastRoute.get(b.id), lat: b.lat, lon: b.lon, course: b.bearing ?? 0, speed: b.speed, ts: b.ts, h: null, dir: null, free: true, quiet }); continue; }
      if (ri === undefined || ri < 0) continue;
      lastRoute.set(b.id, ri);
      buses.push({ id: 'c:' + b.id, label: b.label || b.id, trip: b.trip, ri, lat: b.lat, lon: b.lon, course: b.bearing ?? 0, speed: b.speed, ts: b.ts, h: info ? info.h : null, dir: info ? info.dir : null });
    }
    // A detoured route's buses report where they are, but the tracker predicts nothing for them (off the route it
    // knows, it gives up): their times are worked out here from the bus's place along its trip, the timetable's
    // minute there set against the clock and carried to every stop ahead. Marked `est`, as a carried delay is.
    // The feed's word on a bus held against where the bus is (agrees()): where they don't agree, its trip's times
    // (only the bus the feed names for the trip: a swap bus parked at the Center reports the trip it's covering too)
    // are dropped, not guessed at, and every screen keeps to the timetable for it (the bus still on the map): right,
    // or not said. A feed waiting at a stop its bus went round had a Route 2 back and on time 'late, 3:14'.
    const doubt = new Set();
    for (const b of buses) if (trips[b.trip] && !trips[b.trip].est && trips[b.trip].v && b.id === 'c:' + trips[b.trip].v && tripIdx.has(b.trip) && !agrees(b, trips[b.trip], tripIdx.get(b.trip), j.t)) { delete trips[b.trip]; doubt.add(b.trip); }
    for (const b of buses) if (!trips[b.trip] && !doubt.has(b.trip) && tripIdx.has(b.trip) && j.t - b.ts < 180) { const u = fromPlace(b, tripIdx.get(b.trip), j.t); if (u) { u.waits = waitsOf(u.ti, u.stops, u.end, j.t); trips[b.trip] = u; } }
    rt.doubt = doubt;
    watchEarly(trips, buses, j.t);
    // A bay gone from a trip's predictions since the answer before: its bus pulled out, at some moment between that
    // answer and this one, and it's stamped with the earlier, the last time it was seen there. Polled every few seconds
    // that's all but now; after a gap it isn't. Stamped with now, a phone back in the app (hidden, it asks nothing) had
    // every bus that went while it was away 'leaving now' for a minute more: back at 3:36 on 20 Oct, the 3:30s of Routes
    // 5, 7, 9, 11 and 12 'Live · 6 min late', Route 7's bus 4004 600 m off at 240 North 100 East. Only a trip still in
    // the feed: one gone from it altogether (a trip feed come back empty, 3:32 the same day) says nothing of its bus.
    const t0 = Date.now(), seen = rt.at || t0;
    for (const [id, old] of Object.entries(rt.trips)) if (trips[id]) for (const [sid, x] of old.at) {
      const k = id + ':' + sid;
      if (!x.skipped && !left.has(k) && D.stops[D.stopById[sid]]?.hub && !trips[id].at.has(sid)) left.set(k, seen);
    }
    for (const [k, ms] of left) if (t0 - ms > 600000) left.delete(k);
    for (const ri of D.hub.loops || []) watchLoop(ri, trips, buses, t0);
    trail(j.off, buses);
    rt.trips = trips; rt.buses = buses; rt.parked = parked; rt.t = j.t; rt.at = Date.now(); rt.error = null;
    if (Date.now() - earlyAt > 60000) { earlyAt = Date.now(); fetchEarly(); }
  } catch (e) {
    rt.error = e.message || 'unreachable';
  }
  rt.fetching = false;
  for (const fn of listeners) fn();
}

/** A bus doesn't leave a timed stop early (data.js timed: its route's timepoints, where an early bus waits for its time),
 *  and the wait carries on to every stop after it. The feed runs a bus on at its own pace, faster than the timetable's,
 *  its lead growing stop by stop: Route 15's bus 1179, out of Richmond 30 s early at 2:41 PM on 19 Oct, was 'Live · 3 min
 *  early' at Richard's Hall for its 3:14, five timed stops between; it waits at 50 East 100 North and 781 S Main in
 *  Smithfield and is there at 3:14. A trip's stops still to come, in the feed's order, each matched to the timetable by
 *  its stop and that order (a detour's replacement is numbered its own way; a loop calls at City Center twice), and the
 *  time with the waits before it, where that's later than the feed's, kept by the stop's place in the feed's list (its
 *  sequence): the trip's `waits`. The feed's own times stay the word on where the bus is. Not at the Transit Center,
 *  whose bay has its own rules (the bay's, hubLeaves): the waits carry past it. Not for a loop spacing its buses: it
 *  waits for nothing. Bus 1179, in at 39 S State at 2:38 for the 2:40 there, sat till 2:40 and went. */
function waitsOf(ti, s, end, nowS) {
  const waits = new Map(), info = ti !== undefined && tripInfo[ti];
  if (!info || (isLoop(info.r) && loopSpacing(info.r)) || keptOn(info.r)) return waits;   // nor on an old timetable: its minutes aren't the ones it runs to
  const seq = tripStops(ti);
  let k = 0, wait = 0;
  for (const [sid, n, time, rel] of s) {
    if (rel === 1) continue;
    const si = D.stopById[sid], i = n === end ? -1 : seq.findIndex(([, x], j) => j >= k && x === si);   // the end: its arrival, waits and all
    if (i >= 0) {
      k = i + 1;
      // Early at a timed stop it's yet to leave, by a whole minute at least (a few seconds is on time, as at the bay): it
      // leaves at the start of its minute (time.js: a minute's now is from its start).
      const w = time + wait, early = w - w % 60 + (seq[i][0] - toMin(w)) * 60 - w;
      if (early >= 60 && time >= nowS - 60 && timed(si, info.r) && !D.stops[si].hub) wait += early;
    }
    if (wait > 0) waits.set(n, time + wait);
  }
  return waits;
}
/** A bus that left a timed stop early: seen past it, on its way, with the stop's minute two or more still to come.
 *  Early once, it's seldom held at the timed stops after: of 49 trips that left one two minutes early or more (the
 *  relay's tracks, 19 Oct to 2 Nov), 35 left the next as early again, where 4% of all trips leave one even a minute
 *  early. Its stops ahead are the feed's times then, its waits (waitsOf) dropped: told a minute early, a rider waits
 *  a minute; told the timetable's, the bus has gone (Route 15's bus 1175 by 781 S Main at 7:23 PM on 30 Oct, at
 *  65 km/h, for its 7:28). How early is the least it can have been: when it was first seen past, not when it went.
 *  The feed has the stop behind it and the bus is past it, on a leg after, 100 m on, and further on at the next look:
 *  all of that, or nothing's said.
 *  Kept for the trip while it's out; seen past another early, that one's said. Not at the Transit Center (its bay's
 *  own rules), nor a loop spacing its buses (early with all the others, and waiting for nothing anyway). */
/** The relay's record of today's (worker/src/early.js), each [bus, trip, route, stop id, minute, seen, how early], asked
 *  once a minute while the feed is: the same rule as watchEarly's, kept by the relay all day whoever had the app open,
 *  so a phone opened after a bus went by knows, and its card can say how often today. */
let earlyAt = 0, relayEarly = [], relayEarlyAt = 0;
async function fetchEarly() {
  try {
    const j = await (await fetch(RT_URL + 'early', { signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined })).json();
    if (!Array.isArray(j.early)) return;
    relayEarlyAt = Date.now();
    if (JSON.stringify(j.early) !== JSON.stringify(relayEarly)) { relayEarly = j.early; for (const fn of listeners) fn(); }
  } catch { /* the last word stands a while; the app's own looks go on */ }
}
/** The relay's word while it's fresh: ten minutes without a good answer and it's put by (past 3 AM, yesterday's). */
const relayEarlyNow = () => Date.now() - relayEarlyAt < 600000 ? relayEarly : [];
/** A bus's timed stops left early today, by the relay, each { si, n }: most first, then the earliest seen. */
export function earlyToday(label) {
  const by = new Map();
  for (const [bus, trip, , sid, , seen] of relayEarlyNow()) {
    const si = D.stopById[sid], ti = tripIdx.get(trip), tr = ti !== undefined ? tripRoute(ti) : null;
    if (bus !== label || si === undefined || (tr && keptOn(tr.r))) continue;
    const e = by.get(si) || { si, n: 0, first: seen };
    e.n += 1; by.set(si, e);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.first - b.first);
}
/** A trip's next call as the feed has it, for telling a bus gone by early: its first listed stop not stamped a minute
 *  gone. On the Blue Loop's trips the feed keeps a stop the bus has passed, stamped with when, and steps on by the
 *  timetable: bus 1171 by 50 North Main at 4:28:31 on 2 Nov, its 4:41, still listed at 4:38. */
function nextCall(u, nowS) {
  let n = null;
  for (const [sid, seq, time, rel] of u.stops) if (seq !== u.end && rel !== 1 && !(time < nowS - 60) && (!n || seq < n.seq)) n = { sid, seq, time };
  return n;
}
const earlyLeft = new Map(), earlySeen = new Map();   // trip id → { si, by: minutes early at the least, v: its bus, at }; the same seen once, to see again
export const leftEarly = id => earlyLeft.get(id) || null;
function watchEarly(trips, buses, nowS) {
  // The relay's, for a trip out now that this phone didn't see go by: its latest, checked below as the phone's own are.
  // Only the bus that went by: on the trip now, by its number (another bus taking the run over isn't early).
  for (const [bus, trip, , sid, , seen, by] of relayEarlyNow()) {
    const u = trips[trip], si = D.stopById[sid], was = earlyLeft.get(trip), on = u && buses.find(b => b.id === 'c:' + u.v);
    if (u && tripInfo[u.ti] && keptOn(tripInfo[u.ti].r)) continue;
    if (on && on.label === bus && si !== undefined && (!was || was.at < seen) && was?.si !== si) earlyLeft.set(trip, { si, by, v: u.v, at: seen });
  }
  for (const [id, e] of earlyLeft) {
    const u = trips[id];
    // Over: four hours on, the run cancelled, another bus on it, or the bus no longer early at its next stop (held up
    // since, or held after all): its waits back, and nothing said.
    const n = u && nextCall(u, nowS), sm = n && D.stopById[n.sid] !== undefined ? schedMin(D.stopById[n.sid], u.ti) : null;
    if (nowS - e.at > 4 * 3600 || (u && (u.cancelled || u.v !== e.v || (sm !== null && toMin(n.time) - sm >= 0)))) earlyLeft.delete(id);
  }
  for (const b of buses) {
    const u = trips[b.trip];
    if (!u || u.est || !u.first || b.id !== 'c:' + u.v || nowS - b.ts > 60 || u.ti === undefined || !tripInfo[u.ti]) continue;
    const ri = tripInfo[u.ti].r;
    if ((isLoop(ri) && loopSpacing(ri)) || keptOn(ri)) continue;   // an old timetable's minutes: early by them is no one's to say
    const n = nextCall(u, nowS);
    if (!n) continue;
    const pts = withEnd(u.ti), next = pts.findIndex(([, si], k) => k < pts.length - 1 && D.stops[si].id === n.sid);
    // The nearest timed stop behind it (not the trip's first, where it starts), and only that one.
    for (let i = next - 1; i >= 1; i--) {
      const [m, si] = pts[i], st = D.stops[si];
      if (!timed(si, ri) || st.hub) continue;
      const by = Math.floor(((m - toMin(nowS)) * 60 - nowS % 60) / 60), off = distance(b.lat, b.lon, st.lat, st.lon);
      let past = false;
      for (let k = i + 1; k <= Math.min(next + 1, pts.length - 1) && !past; k++) past = onLeg(b, pts, k) !== Infinity;
      const was = earlyLeft.get(b.trip), seen = earlySeen.get(b.trip);
      // Two looks in a row, the bus further on at the second: one look past a stop could be a bus waiting its minute
      // beyond the pole. Thirty minutes at most (a run after midnight: its minutes past 1440, the clock's from 0).
      if (by >= 2 && by <= 30 && past && off > 100 && !(was && was.si === si)) {
        if (seen && seen.si === si && off >= seen.off + 20) { earlyLeft.set(b.trip, { si, by: seen.by, v: u.v, at: nowS }); earlySeen.delete(b.trip); }
        else if (!seen || seen.si !== si) earlySeen.set(b.trip, { si, by, off });
      } else if (seen && seen.si === si) earlySeen.delete(b.trip);
      break;
    }
  }
  for (const id of earlySeen.keys()) if (!trips[id]) earlySeen.delete(id);
  // Its stops ahead as the feed has them: no waits, and its lateness at the trip's end from those.
  for (const [id, u] of Object.entries(trips)) {
    if (!earlyLeft.has(id) || !u.waits || !u.waits.size) continue;
    u.waits = new Map();
    if (u.last && D.stopById[u.last.sid] !== undefined) { const sm = schedMin(D.stopById[u.last.sid], u.ti); if (sm !== null) u.lastDelay = toMin(u.last.time) - sm; }
  }
}
/** A trip's Transit Center call while its bus is yet to leave it: where in the trip it is, the timetable's minute
 *  there and the feed's. The feed runs a bus on from the Center as soon as it gets in, and has the loops (whose
 *  timetable has no wait there) in early and away early, every stop after as early as they are: seven to twelve
 *  minutes, the day through. A bus waits. Null when the trip has no call there, or the bus has been. */
function hubAhead(ti, at, nowS) {
  const c = hubCall(ti), x = c && at.get(D.stops[c.seq[c.k][1]].id);
  return x && !x.skipped && x.time >= nowS - 60 ? { ...c, at: toMin(x.time) } : null;
}
/** A trip's Transit Center call by the timetable: where in the trip it is, and its minute there. Null when the trip has
 *  none, or only as its end. */
function hubCall(ti) {
  if (ti === undefined) return null;
  const seq = tripStops(ti), k = seq.findIndex(([, si]) => D.stops[si].hub);
  return k < 0 || k === seq.length - 1 ? null : { k, sched: seq[k][0], seq };
}
/** When a trip's bus leaves the Transit Center, while it's yet to: hubAhead's call with `leaves`, its minute or, if the
 *  bus is in later, then; a loop the same, holding no more than ten minutes for its minute (spacing, it waits for
 *  nothing: null). Its bus still on its way in on the run before has it yet to leave too, and is the word on when,
 *  whatever the feed's call there says: for a bus's next run that's the timetable's (Route 1's 3:00 at 3:00:00 on 19
 *  Oct, its bus not yet in). By it, a run 8 min late out of the Center was 'Live · On time' a minute out and the
 *  timetable's at the stops after; past its minute, gone a minute out, its bus still to come in. */
function hubLeaves(u, id, ri) {
  if (isLoop(ri) && loopSpacing(ri)) return null;
  const inAt = inbound(u, id), h = u.hub || (inAt !== null ? hubCall(u.ti) : null);
  if (!h) return null;
  const at = inAt !== null ? Math.max(h.at ?? inAt, inAt) : h.at;
  return { ...h, leaves: isLoop(ri) ? Math.max(at, Math.min(h.sched, at + 10)) : Math.max(at, h.sched) };
}
/** Predictions for a trip from where its bus is: the nearest leg of the trip (stop to stop, as the crow flies),
 *  how far along it, the timetable's minute there, and the clock's lead on that carried to every stop ahead. Null
 *  when the bus is nowhere near its trip (a detour can take it blocks off, not miles). */
function fromPlace(b, ti, nowS) {
  const pts = withEnd(ti);
  if (pts.length < 2) return null;
  let best = null;
  for (let k = 0; k + 1 < pts.length; k++) {
    const p = along(b.lat, b.lon, D.stops[pts[k][1]], D.stops[pts[k + 1][1]]);
    if (!best || p.d < best.d) best = { ...p, k };
  }
  if (!best || best.d > 1200) return null;
  const there = pts[best.k][0] + (pts[best.k + 1][0] - pts[best.k][0]) * best.f;
  const nowM = toMin(nowS), delay = Math.round(nowM - there);
  const from = best.f < 0.1 ? best.k : best.k + 1;   // still at the leg's first stop, or short of it: that one's ahead too
  const stops = [], at = new Map(), end = pts.length - 1;
  let first = null, last = null;
  for (let i = from; i < pts.length; i++) {
    const [m, si] = pts[i], sid = D.stops[si].id, time = Math.round(nowS + (m + delay - nowM) * 60);
    stops.push([sid, i, time, 0]);
    if (i === end) continue;
    at.set(sid, { seq: i, time, skipped: false });
    if (!first) first = { sid, seq: i, time };
    last = { sid, seq: i, time };
  }
  return { v: b.id.slice(2), ts: b.ts, at, first, last, lastDelay: delay, ti, stops, end, est: true };
}
/** Whether the feed's word on a bus and the bus's place agree. The feed has it so many minutes late (its next
 *  stop's minute against the timetable's), so it should be about where the timetable had it that many minutes ago:
 *  it's looked for there, four minutes either way, on the legs between its trip's stops (as the crow flies, a
 *  corner cut allowed for), headed along them when it's moving (a street run out and back has its stops in pairs).
 *  There, they agree. On its trip's line somewhere else, they don't: the feed is wrong about it (a Route 2 back on
 *  its line and on time, the feed still waiting at a stop it went round). Off its line altogether (a detour the feed
 *  knows of, its stops skipped), there's nothing to hold against the feed's word, and it stands; so too with no word,
 *  or the bus's place minutes old. */
function agrees(b, u, ti, nowS) {
  if (!u.first || nowS - b.ts > 120) return true;
  const pts = withEnd(ti);
  const k0 = pts.findIndex(([, si]) => D.stops[si].id === u.first.sid);
  if (k0 < 0 || pts.length < 2) return true;
  const late = toMin(Math.max(u.first.time, nowS)) - pts[k0][0];
  const T = Math.min(Math.max(toMin(nowS) - late, pts[0][0]), pts[pts.length - 1][0]);
  let elsewhere = false;
  for (let k = 0; k + 1 < pts.length; k++) {
    if (onLeg(b, pts, k + 1) === Infinity) continue;
    if (pts[k + 1][0] >= T - 4 && pts[k][0] <= T + 4) return true;
    elsewhere = true;
  }
  return !elsewhere;
}
/** A trip's stops with its end, each [minute, stop]: the end is the last (the departures leave it out). */
function withEnd(ti) {
  const pts = tripStops(ti).slice(), te = tripEnd(ti);
  if (te) pts.push([te.min, te.si]);
  return pts;
}
/** A bus against the leg of a trip's stops from `k - 1` to `k`: its distance from it in metres, as the crow flies, a
 *  corner cut allowed for; Infinity when it's further than that, or moving the other way along it (a street run out
 *  and back has its stops in pairs). */
function onLeg(b, pts, k) {
  const A = D.stops[pts[k - 1][1]], C = D.stops[pts[k][1]], p = along(b.lat, b.lon, A, C), len = distance(A.lat, A.lon, C.lat, C.lon);
  if (p.d > Math.max(80, len * 0.35)) return Infinity;
  if (b.speed > 2 && len > 30 && Math.abs(((bearing(A.lat, A.lon, C.lat, C.lon) - b.course) % 360 + 540) % 360 - 180) > 75) return Infinity;
  return p.d;
}
/** A point against the leg between two stops: the distance to the leg in metres, and the fraction along it. */
function along(lat, lon, a, c) {
  const kx = 111000 * Math.cos(lat * Math.PI / 180), ky = 111000;
  const ax = (a.lon - lon) * kx, ay = (a.lat - lat) * ky, dx = (c.lon - lon) * kx - ax, dy = (c.lat - lat) * ky - ay;
  const len2 = dx * dx + dy * dy, f = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return { d: Math.hypot(ax + dx * f, ay + dy * f), f };
}

/** A loop at its Transit Center stop: which bus is in (the `here` pins), and whether the loop is running to its
 *  timetable or spacing its buses. Spacing is the drivers' bunching screen, or a dispatcher moving every run a
 *  trip forward: either way every bus is off by about the same, ten minutes or more, ahead or behind together. */
function watchLoop(ri, trips, buses, t0) {
  const bay = D.hub.bays.find(b => b.routes.includes(ri));
  if (!bay) return;
  const stop = D.stops[bay.stop], sid = stop.id;
  const offs = [];
  for (const b of buses) {
    if (b.ri !== ri) continue;
    const u = trips[b.trip];
    const listed = u && u.stops.some(s => s[0] === sid);
    if (listed && distance(b.lat, b.lon, stop.lat, stop.lon) <= AT_STOP) { if (!here.has(b.trip)) here.set(b.trip, t0); }
    else here.delete(b.trip);
    // Its offset at its next stop yet to come (the feed can keep a passed one listed, its time gone stale).
    if (u && u.ti !== undefined) {
      let next = null;
      for (const [s, x] of u.at) if (!x.skipped && x.time >= t0 / 1000 - 60 && (!next || x.seq < next.seq)) next = { sid: s, ...x };
      const sm = next ? schedMin(D.stopById[next.sid], u.ti) : null;
      if (sm !== null && sm !== undefined) offs.push(toMin(next.time) - sm);
    }
  }
  for (const id of here.keys()) if (!trips[id] && D.trips && tripInfo[tripIdx.get(id)]?.r === ri) here.delete(id);
  const spacing = offs.length >= 2 && offs.every(o => Math.abs(o) >= 10) && (offs.every(o => o > 0) || offs.every(o => o < 0))
    && Math.max(...offs) - Math.min(...offs) <= 4;
  const want = spacing ? 'spacing' : 'normal', v = loopVotes[ri] || (loopVotes[ri] = { mode: 'normal', n: 0 });
  if (want === v.mode) v.n = 0; else if (++v.n >= 2) { v.mode = want; v.n = 0; }
  rt.loopMode[ri] = v.mode;
}
export const loopSpacing = ri => rt.loopMode[ri] === 'spacing' && !rtStale();

/** A spacing loop's departure from its Transit Center stop. Running to its timetable, a loop is like any route
 *  (see `heldAt`); spacing, its timetable means nothing, so the bus's place does the telling. A bus at its stop
 *  (`here`) is at its stop until it pulls away, and then its row goes; one on its way leaves about five minutes
 *  after it gets in. */
function loopAtHub(t, u, sid, hit) {
  const id = D.trips[t.trip], nowS = Date.now() / 1000, nowM = toMin(Math.floor(nowS));
  // In early, within ten minutes of its timetabled departure, it waits for that minute; earlier than that it's
  // being spaced and may go at any time, and past it it's going now.
  if (here.has(id)) { const wait = t.min - nowM, dep = wait > 0 && wait <= 10 ? t.min : nowM; return { min: dep, delay: dep - t.min, here: true, spacing: true, leaves: dep > nowM }; }
  if (hit && !hit.skipped && hit.time >= nowS - 60) { const dep = toMin(hit.time) + 5; return { min: dep, delay: dep - t.min, spacing: true }; }
  return hit ? { gone: true } : undefined;   // skipped, or a time gone by and the bus not there: it's been
}

/** What the feed says about a scheduled departure today: { min, delay } with the predicted minute; { gone: true }
 *  when the bus has already been (or skips the stop); null when the feed has nothing (the trip hasn't started,
 *  or the feed is stale), so the row stays as scheduled. `est` marks a minute carried from the trip's last
 *  prediction rather than one for this stop. */
export function predict(t) {
  if (t.trip === undefined || t.day || rtStale() || !D.trips) return null;
  if (D.routes[t.r] && D.routes[t.r].op) return null;   // another operator's (data.js opOf): no feed has its buses, its times the timetable's
  if (isLoop(t.r)) return feedPredict(t);   // the loops keep their own rules: never held for the next, never waited for
  const h = holdOf(t.trip);
  if (h && h.held) return { gone: true, held: h.next };   // the whole run: its bus goes out on the next instead
  if (h && h.after) {   // the run after a held one: its bus is in, and leaves on its minute, till it's off on it
    const u = rt.trips[D.trips[t.trip]], bus = u && u.v && rt.buses.find(b => b.id === 'c:' + u.v);
    if (!(bus && bus.trip === D.trips[t.trip])) return KEEPS;
  }
  const p = feedPredict(t);
  return h && h.may && p && !p.gone && !p.keeps ? { ...p, mayHold: h.next } : p;
}
/** Held for its next run, as the Transit Center does it: a route's bus far enough down when it gets in doesn't run
 *  the late run, it waits for its next and goes out on that on time (a rider at the Center has till then). By how far
 *  down against the run's length (the time to its next departure): half (15 min on a half-hourly route) it may be,
 *  two-thirds (20) all but always, more (25) always; nothing's sure, so half is said as 'may be', and two-thirds on is
 *  taken as held. Route 8's 2:00, its bus in 27 min down, was 'leaving any second' at 2:27 (2026-10-09): it went at
 *  2:30, on the 2:30. Per trip, from its first stop, the Center: { held, may, next: the next run's minute }, or
 *  { after } for the run after a held one, whose bus is in by its minute. */
const holds = new Map();
let holdsAt = 0;
function holdOf(ti) {
  if (holdsAt !== rt.at) { holds.clear(); holdsAt = rt.at; }
  if (holds.has(ti)) return holds.get(ti);
  holds.set(ti, null);   // asked again while working it out (a run's own row): nothing held
  const own = holdOwn(ti), pt = own ? null : prevTrip(ti, now().ymd), prev = pt !== undefined && pt !== null ? holdOwn(pt) : null;
  const h = own || (prev && prev.held && prev.inBy ? { after: true } : null);
  holds.set(ti, h);
  return h;
}
/** A trip's own: how far down its departure from the Center is, against the time to its next run. */
function holdOwn(ti) {
  const st = tripStops(ti), first = st[0];
  if (!first || !D.stops[first[1]] || !D.stops[first[1]].hub || !tripInfo || !tripInfo[ti]) return null;
  const ymd = now().ymd, nx = nextTrip(ti, ymd), ns = nx !== undefined && nx !== null ? tripStops(nx)[0] : null;
  if (!ns || !D.stops[ns[1]] || !D.stops[ns[1]].hub || ns[0] <= first[0]) return null;   // no next run from here to be held for
  const info = tripInfo[ti], p = feedPredict({ min: first[0], si: first[1], trip: ti, r: info.r, h: info.h, dir: info.dir, day: 0 });
  if (!p || p.gone || p.keeps || p.min === undefined) return null;
  const down = p.min - first[0], run = ns[0] - first[0];
  if (down >= run * 2 / 3) return { held: true, next: ns[0], inBy: p.min <= ns[0] };
  if (down >= run / 2) return { may: true, next: ns[0] };
  return null;
}
function feedPredict(t) {
  const u = rt.trips[D.trips[t.trip]];
  // No word on it yet (within two hours: later, the run before isn't under way): its bus, on the trip before, due in
  // by its start is on time; due in after it, from a Transit Center bay, it leaves when that bus is in, estimated. Late
  // and unannounced, it had been a departure past its minute, and dropped: Route 5's 4:00, its bus 5 min late in.
  if (!u) {
    if (t.min - now().min >= 120) return null;
    const a = runArrives(t);
    if (a === null) return null;
    const start = tripStops(t.trip)[0][0];
    if (a <= start + 1) return KEEPS;   // in within its minute: it leaves on it
    // A loop's Transit Center call is part way along its trip, which starts at 750 North Main (Green) or City Center
    // (Blue): the bus as late there as it's in at the start, not leaving at the minute it gets to the start. The Green
    // Loop's 3:35, its bus due into 750 North Main at 3:13 for its 3:12, was leaving the Center at 3:14 (19 Oct, the
    // feed without the trip for a minute). A route's run starts at its bay: the same minute.
    const m = Math.ceil(a + t.min - start);
    return D.stops[t.si] && D.stops[t.si].hub && !(isLoop(t.r) && loopSpacing(t.r)) ? { min: m, delay: m - t.min, est: true } : null;
  }
  if (u.cancelled) return { gone: true, cancelled: true };   // a run the feed says is cancelled isn't coming (the relay passes it on: c 1)
  const p = feedSays(t, u);
  // From a Transit Center bay, a departure can't leave before the bus that runs it is in: that bus (the trip's own
  // vehicle) may still be finishing the trip before. Every screen reads this one rule. When that bus is in is the
  // run before's, worked out here: an estimate, as below.
  if (p && !p.gone && D.stops[t.si].hub && !(isLoop(t.r) && loopSpacing(t.r))) {
    const inAt = inbound(u, D.trips[t.trip]);
    if (inAt !== null && inAt > p.min) return { ...p, min: inAt, delay: inAt - t.min, est: true };
  }
  // Past the Transit Center, before the bus has left it: no sooner than leaving it (hubLeaves) and keeping to the
  // timetable from there. The feed's time for a stop on the far side then, not the timetable's, is the one that's off:
  // said as an estimate.
  // Early by a whole minute at least, to the second: a trip not yet out is the feed's timetable to the second (6:31:40
  // for 6:32), and that's on time, not early. Held back to its own minute, it's on time: the timetable's, in black.
  // A loop's no later either: the feed sits a loop bus at its Center stop far longer than it waits, every stop on late
  // by as much. On 19 Oct, every trip of the day: the Blue Loop 13 minutes from its bay to 750 North Main, 2 by the
  // timetable; the Green 8 to the stop after its own, 1. Bus 1174, in at 2:38 for its 2:41, was due at 750 North Main
  // at 2:54; it left at 2:41 and was there at 2:45.
  const h = p && !p.gone ? hubLeaves(u, D.trips[t.trip], t.r) : null;
  if (h && h.seq.findIndex(([m, si]) => si === t.si && m === t.min) > h.k) {
    const floor = h.leaves + t.min - h.sched;
    const hit = u.at.get(D.stops[t.si].id), w = hit && !hit.skipped ? (u.waits && u.waits.get(hit.seq)) || hit.time : null, feedAt = w !== null ? toMin(w) + (w % 60) / 60 : p.min;
    if (floor - feedAt >= 1 || (isLoop(t.r) && feedAt - floor >= 1)) return floor === t.min ? KEEPS : { ...p, min: floor, delay: floor - t.min, est: true };
  }
  // A run its bus hasn't started yet (still on the one before, or not out), the feed's time for it the timetable's to
  // within the minute: nothing live to say, so the timetable's, in black, not 'Live · On time' a minute early. On time
  // all the same when the bus on the run before is due in by this one's start: that's the bus's word, not the feed's
  // copy of the timetable. Not out, or due in late: the timetable's alone.
  if (p && !p.gone && !p.est && D.stops[t.si]) {
    const hit = u.at.get(D.stops[t.si].id), bus = u.v && rt.buses.find(b => b.id === 'c:' + u.v), on = !!bus && bus.trip === D.trips[t.trip];
    if (hit && !hit.skipped && !on && Math.abs(toMin(hit.time) + (hit.time % 60) / 60 - t.min) < 1) return bus && dueBy(bus, u) ? KEEPS : null;
    // Moved off it, its bus still out on the run before: the feed's minute is that run's carried on (its time for the
    // bay is when that run gets in), not word from a bus on this one. Estimated, as a run with no word of its own yet
    // is (runArrives, above): Route 7's 4:00 at 3:36 on 20 Oct, bus 4004 still out on its 3:30, was 'Live · 2 min late'.
    // Not a bus at its bay still on the run before, boarding (feedSays): that's its place, and its time is now.
    if (hit && !hit.skipped && bus && !on && hit.time >= Date.now() / 1000 - 30) return { ...p, est: true };
  }
  return p && p.waited && p.delay === 0 ? KEEPS : p;   // held to its minute at a timed stop: on time, the timetable's, as at the bay
}
/** The timetable's minute, and on time: the bus that runs the trip is at its bay till then (held back to it), or due in
 *  from the run before by the trip's start. Said 'Scheduled · on time'; not a live time, nothing moved. */
const KEEPS = { keeps: true };
/** Whether a bus on another trip gets to that trip's last stop by the start of trip `u` (both the feed's times; the
 *  start, for a trip not yet begun, is the timetable's). */
function dueBy(b, u) {
  const prev = rt.trips[b.trip], at = prev && endAt(b, prev), start = Math.min(...u.stops.map(s => s[2]));
  return at != null && isFinite(start) && at <= start + 30;
}
/** A trip the feed says nothing of yet, whose bus is out on the run's trip before it: when that trip's last stop is
 *  due, in minutes, or null (the first trip of a run has no bus to go by). */
// The trip before is the bus's, whatever its route: a Saturday's 9 at 1:00 leaves when its bus is in off the 12:30
// Route 1 (runOf, a run of one route, had taken that trip in by mistake, and this went by it).
const runs = new Map();   // a trip's bus's trip before, by day: the timetable's, so worked out once (it was, for every row, every redraw)
function runArrives(t) {
  const ymd = now().ymd, key = ymd + ':' + t.trip;
  if (!runs.has(key)) { if (runs.size > 4000) runs.clear(); const p = prevTrip(t.trip, ymd); runs.set(key, p !== undefined && staysOn(p, t.trip) ? p : null); }
  const p = runs.get(key);
  if (p === null) return null;
  const b = rt.buses.find(x => x.trip === D.trips[p]), prev = b && rt.trips[b.trip], first = tripStops(t.trip)[0];
  const at = prev && endAt(b, prev);
  return at != null && first ? toMin(at) + (at % 60) / 60 : null;
}
/** When the bus that runs a trip gets to the Transit Center, if it's still on its way in on the trip before; else null. */
function inbound(u, id) {
  if (!u.v) return null;
  // A bus of its route standing at the Center (a swap, put in so it leaves on time): it doesn't wait for this one.
  const ti = tripIdx.get(id);
  if (ti !== undefined && tripInfo[ti] && standingAt(tripInfo[ti].r)) return null;
  const b = rt.buses.find(x => x.id === 'c:' + u.v);
  if (!b || b.trip === id) return null;
  const prev = rt.trips[b.trip];
  if (!prev) return null;
  const end = prev.stops.find(s => s[1] === prev.end), at = endAt(b, prev);
  if (!end || !D.stops[D.stopById[end[0]]]?.hub || at === null || at < Date.now() / 1000 - 60) return null;
  return toMin(at);
}
/** Whether the feed has lost a bus's trip: not a stop of it served, and its timetable over. The feed then times the
 *  whole trip again from now: a Route 5 bus 116 m from the Center, in for its 8:00, was 'back at 8:22' (2026-09-30),
 *  its 7:30 trip done but never marked off. The bus's place is the word then, not the feed's. */
function lost(b, u) {
  if (!u.stops.length || u.stops[0][1] > 1) return false;
  const ts = tripStops(tripNamed(b.trip) ?? -1);
  return ts.length > 0 && toMin(Date.now() / 1000) > ts[ts.length - 1][0] + 2;
}
/** When a bus gets to its trip's last stop, in seconds: the feed's time; where the feed has lost the trip, from where
 *  the bus is (there, within 150 m; else the way at a town bus's pace, 6 m/s, a road 1.4 times the straight line). */
/** When a departure's trip gets to its last stop, { min, live }: the feed's time once the trip's bus is on it (endAt,
 *  its waits at timed stops in, as the board times a bus coming in), else the timetable's end, as late as the row
 *  itself is (an early one waits at its timed stops). Never before the row's own minute. Null where the timetable has
 *  no end for it. (From stop-rows-there, 19 Oct, measured then on the relay's answers.) */
export function tripArrives(t) {
  const te = t.trip !== undefined ? tripEnd(t.trip) : null;
  if (!te) return null;
  const u = !t.day && !rtStale() && D.trips ? rt.trips[D.trips[t.trip]] : null, b = u && u.v && rt.buses.find(x => x.id === 'c:' + u.v);
  const at = b && b.trip === D.trips[t.trip] ? endAt(b, u) : null;
  return { min: Math.max(t.min, at != null ? toMin(at) : te.min + Math.max(0, t.live ? t.live.delay || 0 : 0)), live: at != null || !!t.live };
}
export function endAt(b, u) {
  const end = u.stops.find(s => s[1] === u.end);
  if (!lost(b, u)) return end ? (u.waits && u.waits.get(end[1])) || end[2] : null;   // its waits at timed stops in
  const last = end ? D.stops[D.stopById[end[0]]] : null;
  if (!last) return null;
  const d = distance(b.lat, b.lon, last.lat, last.lon);
  return Date.now() / 1000 + (d < 150 ? 0 : d * 1.4 / 6);
}
function feedSays(t, u) {
  const sid = D.stops[t.si].id;
  const hit = u.at.get(sid);
  if (isLoop(t.r) && D.stops[t.si].hub && loopSpacing(t.r)) { const p = loopAtHub(t, u, sid, hit); if (p !== undefined) return p; }
  // A bus still listed at its bay after the feed's time for it is still there, boarding: the feed stamps a bay a
  // bus waits at with its arrival, which then reads as gone. It leaves now (the listing drops when it goes). The
  // Transit Center is every route's first stop, the loops' too (their stop numbering starts elsewhere, a quirk of
  // how trips switch). A loop's listing is trusted for ten minutes past its time, a route's for thirty: a loop bus
  // has been seen with the Transit Center still listed, minutes old, well after it left.
  const nowS = Date.now() / 1000, cap = isLoop(t.r) ? 600 : 1800;
  if (hit && !hit.skipped && D.stops[t.si].hub && hit.time < nowS - 30 && nowS - hit.time < cap) {
    // Still there by the bus itself, where the feed names one: its position within the bay (110 m, as below). A bus
    // on this trip a long way off has gone, whatever the listing says; a listing with no bus to check it against is
    // trusted only while the trip's word is fresh (three minutes). A feed whose trip updates froze while its positions
    // flowed had every bay of a pulse 'leaving now', the whole board late by however long the freeze.
    // The trip's bus still on its trip before, as the feed often has it a minute or two after it pulls out: by where it
    // is all the same. At the bay, it's boarding; still on its way in on that trip (inbound()), this waits for it;
    // anywhere else it has gone. Only by the listing's freshness, every 3:00 was 'leaving now', 6 min late, its buses
    // out on their runs (2026-10-08 3:06 PM), till the feed moved them onto their trips.
    const bus = u.v && rt.buses.find(b => b.id === 'c:' + u.v), st = D.stops[t.si];
    const atBay = bus && distance(bus.lat, bus.lon, st.lat, st.lon) < 110 && !(bus.speed > HUB_STILL);   // standing, as the board's Here: one pulling out along the drive has gone
    const there = !bus ? !(rt.t - u.ts > 180)   // no bus named, or not reporting: the listing, while it's fresh (no timestamp: trusted)
      : bus.trip === D.trips[t.trip] ? atBay : atBay || inbound(u, D.trips[t.trip]) !== null;
    return there ? held(t, toMin(Math.floor(nowS)) - t.min) : { gone: true };
  }
  // Held at a timed stop before it (waitsOf), it's the app's minute, not the feed's: an estimate, on time once at its own.
  // Not the bay's: it keeps its own rules above, and hubLeaves past it.
  const w = hit && !D.stops[t.si].hub && u.waits && u.waits.get(hit.seq);
  if (hit) return hit.skipped ? { gone: true } : w ? { ...held(t, toMin(w) - t.min), est: true, waited: true }
    : u.est ? { ...held(t, toMin(hit.time) - t.min), est: true } : held(t, toMin(hit.time) - t.min);
  const order = (D.routes[t.r].stops || {})[String(t.dir)] || [];
  const i = order.indexOf(t.si);
  if (i < 0) return null;
  const f = u.first ? order.indexOf(D.stopById[u.first.sid]) : -1, l = u.last ? order.indexOf(D.stopById[u.last.sid]) : -1;
  // Its next stop past the middle of the trip: the bus is on its way back, not leaving. A route's trip ends where it
  // began, at the Center, and a bus in at the end of its 8:30 was 'still at its bay', the 8:30 leaving now, 21 min
  // late, until it took up its next trip: only on a fresh start, before `left` had seen it pull out.
  const homeward = f > (order.length - 1) / 2;
  // Pulling out of a Transit Center bay, the bus drops the bay from its predictions at once. Rather than vanish, the
  // row says now for a minute after it goes; and a bus, which never leaves a bay early, holds its scheduled minute
  // till that's out too. A loop spacing its buses just goes: the next one is what matters.
  if (f >= 0 && i < f) {
    if (!D.stops[t.si].hub || (isLoop(t.r) && loopSpacing(t.r))) return { gone: true };
    const ms = left.get(D.trips[t.trip] + ':' + sid);
    if (ms && Date.now() - ms < LEFT_GRACE) return held(t, toMin(Math.floor(Date.now() / 1000)) - t.min);
    // Its bus still at the bay, though the feed has it gone (its time passed, the bay dropped): it hasn't left, and a
    // late bus leaves when it's ready. Now, until it pulls out. A Blue Loop 12:53, in at 1:00 (2026-09-30), was
    // dropped with its bus sitting there, and the bay's badge showed the 1:11's bus, 12 min out.
    const bus = u.v && rt.buses.find(b => b.id === 'c:' + u.v), st = D.stops[t.si];
    if (!homeward && bus && bus.trip === D.trips[t.trip] && distance(bus.lat, bus.lon, st.lat, st.lon) < 110 && !(bus.speed > HUB_STILL)) return held(t, toMin(Math.floor(Date.now() / 1000)) - t.min);
    return held(t, 0);
  }
  if (l >= 0 && i > l && u.lastDelay !== null) return { ...held(t, u.lastDelay), est: true };
  return null;
}
/** Every route lays over at the Transit Center, and a bus that gets in ahead waits there rather than leave early:
 *  a departure from its bay is never before its scheduled minute, the feed can only make it later. A loop spacing
 *  its buses is the exception (see `loopAtHub`). */
export const heldAt = (si, delay, ri) => D.stops[si] && D.stops[si].hub && !(isLoop(ri) && loopSpacing(ri)) ? Math.max(0, delay) : delay;
const held = (t, delay) => { const d = heldAt(t.si, delay, t.r); return { min: t.min + d, delay: d }; };
/** The Green and Blue Loops: far off their timetable in traffic as a matter of course, so no late or early word. */
export const isLoop = ri => (D.hub.loops || []).includes(ri);
setLive(t => { const p = predict(t); if (!p) return t; return p.keeps ? (isLoop(t.r) ? t : { ...t, onTime: true }) : p.gone ? { ...t, gone: true, cancelled: !!p.cancelled, held: p.held } : { ...t, min: p.min, live: p }; });
/** Today's departures from a stop the feed says are cancelled, from now to `within` minutes on (`ok`: which to look
 *  at, by route): kept in a list, struck, so a rider waiting for one sees it isn't coming rather than a gap. */
export function cancelledAt(si, clockNow = now(), within = 60, ok = null) {
  if (rtStale() || !D.trips) return [];
  return timesOn(si, clockNow.ymd).filter(t => t.min >= clockNow.min && t.min - clockNow.min <= within && (!ok || ok(t)) && t.trip !== undefined && rt.trips[D.trips[t.trip]]?.cancelled)
    .map(t => ({ ...t, day: 0, ymd: clockNow.ymd, cancelled: true }));
}

/** A departure today whose bus should be on the road by now, by the timetable's block (a run of trips 45 min apart at
 *  most, whatever route: 2 and 5 swap all day), and the feed has no bus on any trip of it: its time stands, with a
 *  doubt. The Blue Loop's third bus gone from the feed (2026-10-27, 10:31), its 9:53 still going round and its 10:41 to
 *  follow: every screen had them 'Scheduled', as a run not out yet. The user: 'that bus still exists, so the scheduled
 *  time should probably still show. probably with a questionmark in case the bus really isn't there.' Not said: before
 *  the block's first trip starts (5 min's grace: a driver logs in late on pulling out), more than 90 min ahead (a spare
 *  may be out by then), with the feed quiet or without a bus at all, with a bus of the block's routes on no trip the
 *  timetable knows (a detour's, from the tracker: it may be this one), or with two buses on one block of its routes (a
 *  driver logged in on the wrong run: the run it should be on then looks empty). */
const blocks = new Map();   // ymd:trip → the block's trips, the timetable's (worked out once a day)
function blockOf(ti, ymd) {
  const key = ymd + ':' + ti;
  if (blocks.has(key)) return blocks.get(key);
  if (blocks.size > 4000) blocks.clear();
  const gap = (a, b) => { const e = tripEnd(a), sa = tripStops(a), sb = tripStops(b); return sa.length && sb.length ? sb[0][0] - (e ? e.min : sa[sa.length - 1][0]) : Infinity; };
  const run = [ti];
  for (let p = prevTrip(ti, ymd); p !== undefined && run.length < 40 && gap(p, run[0]) <= 45; p = prevTrip(p, ymd)) run.unshift(p);
  for (let n = nextTrip(ti, ymd); n !== undefined && run.length < 40 && gap(run[run.length - 1], n) <= 45; n = nextTrip(n, ymd)) run.push(n);
  const b = { trips: run, start: (tripStops(run[0])[0] || [Infinity])[0], routes: new Set(run.map(x => tripRoute(x)?.r)) };
  for (const x of run) blocks.set(ymd + ':' + x, b);
  return b;
}
let seenAt = -1, seenTrips = null, looseRoutes = null;
export function unseen(t, clockNow = now()) {
  if (t.trip === undefined || t.day || t.live || t.gone || t.cancelled || rtStale() || !D.trips || !tripIdx) return false;
  if (D.routes[t.r] && D.routes[t.r].op) return false;
  if (!rt.buses.length) return false;   // a feed with no bus in it at all is the feed's fault, not every bus's
  if (seenAt !== rt.at) {
    seenAt = rt.at; seenTrips = new Set(); looseRoutes = new Set();
    const on = new Map();   // a block → its buses
    for (const b of [...rt.buses, ...rt.parked]) {
      if (!tripIdx.has(b.trip)) { looseRoutes.add(b.ri); continue; }
      seenTrips.add(b.trip);
      const k = blockOf(tripIdx.get(b.trip), clockNow.ymd);
      (on.get(k) || on.set(k, new Set()).get(k)).add(b.id);
    }
    for (const [k, ids] of on) if (ids.size > 1) for (const ri of k.routes) looseRoutes.add(ri);
    for (const [id, u] of Object.entries(rt.trips)) if (u.v) seenTrips.add(id);
  }
  if (t.min - clockNow.min > 90) return false;
  const b = blockOf(t.trip, clockNow.ymd);
  if (clockNow.min < b.start + 5) return false;
  if ([...b.routes].some(ri => looseRoutes.has(ri))) return false;
  return !b.trips.some(x => seenTrips.has(D.trips[x]));
}

/** How late a bus is now: the feed's minute at the stop it calls at next against the timetable's. The number every
 *  screen agrees on: the feed's word at its trip's last stop (`lastDelay`) is its guess at the rest of the run, and
 *  can be six minutes more. Null without a word. */
export function busDelay(b) {
  const u = rt.trips[b.trip], ti = tripIdx && tripIdx.get(b.trip), si = nextStopOf(b);
  if (!u || ti === undefined || ti === null || si === undefined) return null;
  const hit = u.at.get(D.stops[si].id);
  if (!hit || hit.skipped) return null;
  const sm = schedMin(si, ti);
  return sm === null ? null : toMin(hit.time) - sm;
}
/** 'On time', '3 min late', '2 min early'. */
export function lateWords(delay) {
  if (delay >= 2) return delay + ' min late';
  if (delay <= -2) return -delay + ' min early';
  return 'On time';
}
/** A Connect bus's next stops with predicted minutes, for its card, from the one it reaches next (busPlace), in the
 *  order it calls; `end` marks the trip's final stop. Not a stop Connect's notice closes to its route: the feed knows
 *  no detours and gives it a minute all the same (the Blue Loop's bus at South Walmart (Back) on 16 Oct, Macey's 'in
 *  1 min', closed), and the route's line, the stop's page and the map leave its times out. */
export function busStops(b, n = 5) {
  const p = busPlace(b), u = p ? p.u : rt.trips[b.trip];
  if (!u) return [];
  // The feed's list from that stop's place in it on (a detour's stops, not the timetable's, are in it too).
  const pts = p && withEnd(p.ti), ix = sid => pts.findIndex(x => D.stops[x[1]].id === sid);
  const from = !p ? -Infinity : p.k === pts.length - 1 ? u.end : u.stops.reduce((m, [sid, seq]) => seq !== u.end && ix(sid) >= p.k && seq < m ? seq : m, u.end);
  const h = tripInfo && tripInfo[u.ti] ? hubLeaves(u, D.trips[u.ti], b.ri) : null;
  // At the Transit Center it hasn't left yet, and past it, no sooner than it leaves there and keeps to the timetable
  // (predict()): its bay too, so its card says what the bay's row says, never 'now' for a bus in early. A loop's past
  // it no later either (predict()).
  const held = (si, min) => {
    const k = h ? h.seq.findIndex(([, x], i) => x === si && i >= h.k) : -1;
    if (k < 0) return min;
    const floor = h.leaves + h.seq[k][0] - h.sched;
    return isLoop(b.ri) && k > h.k ? floor : Math.max(min, floor);
  };
  const ymd = now().ymd;
  return u.stops.filter(([, , , rel]) => rel !== 1)
    .map(([sid, seq, time]) => { const w = u.waits && u.waits.get(seq) || time; return { si: D.stopById[sid], seq, min: held(D.stopById[sid], toMin(w)), time, end: seq === u.end }; })   // with its waits at timed stops
    .filter(x => x.si !== undefined && x.seq >= from && x.time >= rt.t - 30 && !closedRoutes(x.si, ymd).has(b.ri)).sort((a, b) => a.seq - b.seq).slice(0, n);
}
/** Where a Connect bus is along its run, for its card and its way on drawn from it: the trip it's on, the place in that
 *  trip's stops of the one it reaches next (the end counted last, as withEnd has it), and the feed's word on that trip,
 *  { ti, k, u }; null for a trip the timetable lacks, or a bus that can't be put on it.
 *  The feed's next stop first (its end, with nothing else ahead), and on from there by the bus's place: the leg it's
 *  on of the next few, where that's nearer than the one in. The feed keeps a stop for a minute after the bus has been,
 *  and its word lags: two stops at times (Route 12's bus past 354 South Main, its next still 670 South Main, 6:15 on
 *  2026-10-16). Past its trip's end, that's its next trip, the feed yet to move it on. With no word on its trip that it
 *  calls at (an update minutes stale; a pull-out's list a whole lap of other stops), its place alone: a leg of its trip
 *  about now, headed its way, once the trip has begun. Not before, nor a leg a while off: a bus out to start its trip
 *  comes down the road of its later legs (the Blue Loop's, down North Main to the Transit Center), and isn't on them
 *  yet. Within AT_STOP of the stop a leg starts at, it's at that stop. */
export function busPlace(b) {
  const ti = tripOf(b.trip);
  if (ti === undefined) return null;
  const pts = withEnd(ti), u = rt.trips[b.trip], si = nextStopOf(b), nowS = Date.now() / 1000, nowM = toMin(Math.floor(nowS));
  if (pts.length < 2) return null;
  // The run on into its next trip, the same route's and not long after (as runOf), the stop they share once.
  const n = nextTrip(ti, now().ymd), nr = n !== undefined ? tripRoute(n) : null, tr = tripRoute(ti);
  let more = nr && tr && nr.r === tr.r ? withEnd(n) : [];
  if (more.length && more[0][0] - pts[pts.length - 1][0] > 45) more = [];
  const same = more.length && more[0][1] === pts[pts.length - 1][1] ? 1 : 0, run = pts.concat(more.slice(same));
  let k = si === undefined ? -1 : pts.findIndex(x => x[1] === si);
  if (si === undefined && u && u.stops.some(s => s[1] === u.end && s[3] !== 1 && s[2] >= nowS - 60 && D.stopById[s[0]] === pts[pts.length - 1][1])) k = pts.length - 1;
  if (k >= 0) {
    // On past stops it has left behind: the feed's own time at each gone by (one it has dropped, been; a bus short of
    // its stop on a long country leg is in the next leg's corner allowance, Route 16's in Preston, its time to come),
    // and the bus on a leg after them, near it and nearer than the leg in, further than AT_STOP from its stop. Near:
    // 80 m off the line from stop to stop, headed along it; standing, with no heading to tell a road's one way from its
    // other, the next leg only and 25 m (Route 8's bus short of 1301 North 600 West, round a corner, was 80 m off it).
    const moving = b.speed > 2, near = moving ? 80 : 25;
    const been = i => { const x = i < pts.length && u.stops.find(s => D.stopById[s[0]] === run[i][1] && (s[1] === u.end) === (i === pts.length - 1)); return !x || x[2] <= nowS; };
    let best = k > 0 ? onLeg(b, run, k) : Infinity, j = k;
    for (let i = k + 1; i < run.length && i <= k + (moving ? 3 : 1) && been(i - 1); i++) { const d = onLeg(b, run, i); if (d <= near && d < best) { best = d; j = i; } }
    if (j > k) { const s = D.stops[run[j - 1][1]]; k = distance(b.lat, b.lon, s.lat, s.lon) <= AT_STOP ? j - 1 : j; }
  } else {
    // A stop named off its route is a detour's way round, and its word, not the timetable's line, says where it is.
    if ((si !== undefined && !Object.values(D.routes[b.ri].stops || {}).some(l => l.includes(si))) || !(b.speed > 2) || pts[0][0] > nowM) return null;
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i][0] < nowM - 15 || pts[i - 1][0] > nowM + 5) continue;
      const d = onLeg(b, pts, i);
      if (d < best) { best = d; k = i; }
    }
    if (k < 0) return null;
    const s = D.stops[pts[k - 1][1]];
    if (distance(b.lat, b.lon, s.lat, s.lon) <= AT_STOP) k--;   // at the stop the leg starts at: that one
  }
  if (k < pts.length) return { ti, k, u };
  const un = rt.trips[D.trips[n]];
  return { ti: n, k: k - pts.length + same, u: un && 'c:' + un.v === b.id ? un : null };
}
/** The stop a bus calls at next, from its trip's predictions; undefined when the feed doesn't say. */
export function nextStopOf(b) {
  const u = rt.trips[b.trip], nowS = Date.now() / 1000;
  let next = null;
  if (u) for (const [sid, x] of u.at) if (!x.skipped && x.time >= nowS - 60 && (!next || x.seq < next.seq)) next = { sid, ...x };
  return next ? D.stopById[next.sid] : undefined;
}
/** The bus running a trip right now, if the feed has one, and the stop it calls at next. */
export function busOn(ti) {
  if (rtStale() || !D.trips) return null;
  const id = D.trips[ti], b = rt.buses.find(x => x.trip === id);
  if (!b) return null;
  const u = rt.trips[id], nowS = Date.now() / 1000;
  let next = null;
  if (u) for (const [sid, x] of u.at) if (!x.skipped && x.time >= nowS - 60 && (!next || x.seq < next.seq)) next = { sid, ...x };
  return { bus: b, next: next ? D.stopById[next.sid] : undefined };
}
/** The call on a trip at a stop nearest a minute: a loop can call at one twice. -1 when it doesn't call there. */
export function callAt(st, si, min) {
  let k = -1;
  st.forEach(([m, x], i) => { if (x === si && (k < 0 || Math.abs(m - min) < Math.abs(st[k][0] - min))) k = i; });
  return k;
}
/** How far a departure's bus is from its stop, in the stops it has still to call at: this one counted, the one it's at
 *  not, nor one Connect's notice closes to its route (the feed, knowing no detours, still predicts it), as its card
 *  lists them; and where it is now (`where`, the stop it's at or heading for). `away` 0 when it's at this one; null
 *  without a bus on the trip short of here or on the run before it (the feed quiet). The home page's big stop and a
 *  stop's rows say it alike ('Bus 1181 · 4 stops away', 'Live · by North Walmart · 4 stops away'); `j`, `k` and `at`
 *  are where on the trip, for the home page's line, and `prev` that the bus is still on the run before (a loop's lap
 *  before, a route's run out): its stops still to come on that one counted first. */
export function stopsAway(t, clockNow) {
  if (t.day !== 0 || t.trip === undefined || t.si === undefined) return null;
  const st = tripStops(t.trip), k = callAt(st, t.si, t.live ? t.min - t.live.delay : t.min);
  if (k < 0) return null;
  const on = busOn(t.trip);
  if (!on) {
    // The user, at 995 South Main: the Blue Loop's rows said nothing of their buses while the Green Loop's said '9 stops
    // away': 'my issue is also knowing which blue loop will get there at that time. so if the blue is sitting at ITC,
    // or if it's driving by north walmart'. The bus of a loop's next lap is still on this one.
    // Or on another route, the one its bus runs just before this (a Saturday's 3, in at the Transit Center and out as
    // the 8): the same seat all the way, so the same count, and `as` the route it's on for now.
    const pt = prevTrip(t.trip, clockNow.ymd);
    if (pt === undefined || !staysOn(pt, t.trip)) return null;
    const po = busOn(pt);
    if (!po || po.next === undefined) return null;
    const ps = tripStops(pt), j = callAt(ps, po.next, clockNow.min - (busDelay(po.bus) ?? 0));
    if (j < 0) return null;
    const at = distance(po.bus.lat, po.bus.lon, D.stops[po.next].lat, D.stops[po.next].lon) <= AT_STOP;
    const open = (x, ri) => !closedRoutes(x, clockNow.ymd).has(ri);
    const pr = (tripRoute(pt) || {}).r ?? t.r;
    let ahead = 0;
    for (let i = j; i < ps.length; i++) if ((i === j && at) || open(ps[i][1], pr)) ahead++;
    for (let i = 0; i < k; i++) if (open(st[i][1], t.r)) ahead++;
    return { bus: po.bus, away: ahead - (at ? 1 : 0) + 1, where: po.next, at, prev: true, ...(familyKey(pr) !== familyKey(t.r) ? { as: pr } : {}) };
  }
  if (on.next === undefined) return null;
  const b = on.bus;
  // Where its next stop is on the trip: the call nearest the timetable's minute the bus is at. Past this one (a loop
  // calling here twice, its next the later), it isn't coming to this call.
  const j = callAt(st, on.next, clockNow.min - (busDelay(b) ?? 0));
  if (j < 0 || j > k) return null;
  const at = distance(b.lat, b.lon, D.stops[on.next].lat, D.stops[on.next].lon) <= AT_STOP;   // at its stop: that one isn't to come
  let ahead = 0;
  for (let i = j; i < k; i++) if ((i === j && at) || !closedRoutes(st[i][1], clockNow.ymd).has(t.r)) ahead++;
  return { bus: b, away: j === k && at ? 0 : ahead - (at ? 1 : 0) + 1, j, k, at, where: on.next };
}
/** A bus of a route stopped in the Transit Center, set to go out on it: the one that leaves next, whatever bus the
 *  feed names (a swap bus is put in, parked at the bay, while the late one finishes its run). Only on a trip out from
 *  the Center that's due about now, not one it has just come in on: a bus in on its 2 goes out as a 5 (they swap all
 *  day, and 3 and 8), and one in on its last run is done. */
export const HUB_IN = 65, HUB_STILL = 3;   // metres from the hall (its bays within 51 m); metres a second
export function standingAt(ri) {
  if (!D.hub || !tripIdx) return null;
  const nowMin = toMin(Date.now() / 1000);
  return rt.buses.find(b => {
    if (b.ri !== ri || distance(b.lat, b.lon, D.hub.lat, D.hub.lon) > HUB_IN || b.speed > HUB_STILL) return false;
    const ti = tripIdx.get(b.trip), first = ti !== undefined ? tripStops(ti)[0] : null;
    return !!first && !!D.stops[first[1]]?.hub && first[0] >= nowMin - 15;
  }) || null;
}
/** A Connect bus off duty, in words, or null: 'Not reporting' when its tracker has gone quiet (rt.parked, its place
 *  minutes old), 'Not in service' when it reports with no trip (logged off, on its way in; its route the last it ran,
 *  rt.parked), 'Done for the day' when its trip is over and its run has no next one
 *  today. Drawn grey and kept on the map, and said so on its card and in a search for it; a bus between two trips of
 *  its run is on duty. */
export function offDuty(b, clockNow = now()) {
  if (b.quiet) return 'Not reporting';
  if (b.free) return 'Not in service';
  const ti = tripOf(b.trip);
  if (ti === undefined || nextTrip(ti, clockNow.ymd) !== undefined) return null;
  const u = rt.trips[b.trip], nowS = Date.now() / 1000;
  if (u) return u.stops.some(x => x[3] !== 1 && x[2] >= nowS - 60) ? null : 'Done for the day';   // its final stop too
  const te = tripEnd(ti), st = tripStops(ti), end = te ? te.min : st.length ? st[st.length - 1][0] : null;
  return end !== null && clockNow.min > end + Math.max(0, busDelay(b) || 0) + 2 ? 'Done for the day' : null;
}
/** Which of its route's buses today a Connect bus is ({ n, of, key }: data.js busOf), while it's on duty on a trip the
 *  timetable knows; null off duty, on a trip it doesn't (a detour's, from the tracker), or on a route with one bus. */
export function busNth(b, clockNow = now()) {
  const ti = tripOf(b.trip);
  return ti === undefined || offDuty(b, clockNow) ? null : busOf(ti, clockNow.ymd);
}
export function findBus(id) { return rt.buses.find(b => b.id === id) || rt.parked.find(b => b.id === id); }
/** A trip's index in the timetable, by the feed's id. */
export function tripOf(id) { index(); return tripIdx ? tripIdx.get(id) : undefined; }
