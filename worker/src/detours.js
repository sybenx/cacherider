// Detours from the buses' own tracks, worked out a sample at a time (cheap enough for the free plan: a lookup or
// two a bus, and a write only when something changes). A bus that leaves its route's line and comes back to it
// further on makes a suspect: that way round, from where it left to where it came back. The route's next bus
// through settles it, one way or the other: round the same way, the run goes up (2 in a row a doubt, 3 quite
// sure, 4 all but certain); along the line there, it's over. The app reads them at /detours and works out the
// stops gone round (likely closed) and those passed on the way (served: on a detour, a stop passed is served).

const SHAPES = 'https://cacherider.com/data/cvtd-shapes.json';
const OFF = 60;        // metres from every one of its route's lines: off the route
const HUB_R = 150;     // the Transit Center's own drives and bays are nobody's detour
const GAP = 120;       // seconds without a bus's report beyond which its track is broken
const NEAR = 150;      // metres from where a way round leaves or rejoins the line: passing there
const FAR = 90;        // metres off its line: one report this far off is a way round. The samples are forty seconds apart once the
                       // feed's fetches are counted, and Route 2's way round by 300 East (fifty seconds) got one, 98 m off at its
                       // last corner (2026-10-06 15:03), under the 150 it was; GPS noise on a road is tens of metres, not ninety
const MOST = 0.25;    // the share of its route's line a way round may go round and still be a detour
const SAME = 200;      // metres apart two ways round can leave and rejoin and still be one
const THROUGH = 1800;  // seconds from passing where a way round leaves to passing where it rejoins: one trip
const END = 120;      // metres from a trip's last stop: got there (its reports twenty seconds apart, checked between them)
const AWAY = 400;     // metres from it first, so a loop's trip, ending where it starts, isn't over as it sets out

let L = null, lAt = 0;
/** The route lines, in metres about the Transit Center, each route's segments in one flat list; fetched once an hour
 *  at most, each route's made when it's first asked about. (A 100 m cell index of them took 40 ms to build, four
 *  free-plan runs' worth, for lookups that take well under one through a route's own segments.) */
async function lines() {
  if (L && Date.now() - lAt < 3600e3) return L;
  const j = await (await fetch(SHAPES, { cf: { cacheTtl: 3600, cacheEverything: true } })).json();
  if (!j.hub || !j.lines?.[0]?.key) throw new Error('shapes without keys');
  const lat0 = j.hub.lat, lon0 = j.hub.lon, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const xy = (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky];
  // Each route's lines made the first time the route is asked about, not all of them at the start: a run in a new
  // isolate made every route's at once, the routes not out included, with the distances along them, about half of
  // its work once the feeds were read cheaply. Its segments (ax, ay, bx, by) for dist(); its points with the distance
  // along each for between(), which only a suspect's check asks for.
  const raw = new Map();
  for (const l of j.lines) { if (!raw.has(l.key)) raw.set(l.key, []); raw.get(l.key).push(l.coords); }
  const segsOf = new Map(), linesOf = new Map();
  const segs = key => {
    let s = segsOf.get(key);
    if (!s) {
      s = [];
      for (const c of raw.get(key) || []) for (let i = 0; i + 1 < c.length; i++) s.push((c[i][0] - lon0) * kx, (c[i][1] - lat0) * ky, (c[i + 1][0] - lon0) * kx, (c[i + 1][1] - lat0) * ky);
      segsOf.set(key, s);
    }
    return s;
  };
  const linesFor = key => {
    let ls = linesOf.get(key);
    if (!ls) {
      ls = (raw.get(key) || []).map(c => {
        const pts = c.map(([lo, la]) => xy(la, lo));
        let d = 0;
        return { pts, walk: pts.map((p, i) => { if (i) d += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); return d; }) };
      });
      linesOf.set(key, ls);
    }
    return ls;
  };
  // Metres from a point to its route's lines (no lines for the route: Infinity).
  const dist = (key, p) => {
    const s = segs(key), [x, y] = p;
    let d2 = Infinity;
    for (let i = 0; i < s.length; i += 4) {
      const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay, n = dx * dx + dy * dy;
      const f = n ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / n)) : 0;
      const ex = x - ax - f * dx, ey = y - ay - f * dy;
      if (ex * ex + ey * ey < d2) d2 = ex * ex + ey * ey;
    }
    return Math.sqrt(d2);
  };
  // A route with no line in the file is no bus off its route: on 22 Oct the night's timetable had the Blue Loop with no
  // trips and no line, every Blue Loop report was off, and the whole loop was kept as one way round (the relay's 157).
  const off = (key, p) => segs(key).length > 0 && Math.hypot(p[0], p[1]) > HUB_R && dist(key, p) > OFF;
  // Metres along the route's line from p on to q, the shortest of its lines that pass both (within NEAR of a
  // vertex), or null: how far a bus going along has to go from where a way round leaves to where it rejoins.
  const between = (key, p, q) => {
    let best = null;
    for (const { pts, walk } of linesFor(key)) {
      let ap = null, aq = null, ep = NEAR, eq = NEAR;
      for (let i = 0; i < pts.length; i++) {
        const dp = Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]), dq = Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]);
        if (dp < ep) { ep = dp; ap = walk[i]; }
        if (dq < eq) { eq = dq; aq = walk[i]; }
      }
      if (ap !== null && aq !== null && aq > ap && (best === null || aq - ap < best)) best = aq - ap;
    }
    return best;
  };
  // The share of its route's line a way round from p to q goes round, the least of its lines that pass both, or null.
  const share = (key, p, q) => {
    let best = null;
    for (const { pts, walk } of linesFor(key)) {
      let ap = null, aq = null, ep = NEAR, eq = NEAR;
      for (let i = 0; i < pts.length; i++) {
        const dp = Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]), dq = Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]);
        if (dp < ep) { ep = dp; ap = walk[i]; }
        if (dq < eq) { eq = dq; aq = walk[i]; }
      }
      const total = walk[walk.length - 1];
      if (ap !== null && aq !== null && aq > ap && total > 0 && (best === null || (aq - ap) / total < best)) best = (aq - ap) / total;
    }
    return best;
  };
  // In service: a route's hours that weekday, in the agency's own time (the timetable's, by tools/reduce.py).
  const clock = clockOf(j.tz || 'America/Denver');
  const inHours = (key, ms) => {
    const h = (j.hours || {})[key];
    if (!h) return true;   // no hours known: counted, as before
    const [day, m] = clock(ms), span = h[day];
    return !!span && m >= span[0] - 10 && m <= span[1];
  };
  // Where each trip ends, by its id: a bus that has got there is done with that trip, and the rest of its time on it
  // (driven to its next run's start, to the yard) is out of service, whatever the feed says.
  const ends = new Map();
  for (const [la, lo, ...ts] of j.ends || []) { const q = xy(la, lo); for (const t of ts) ends.set(t, q); }
  // A trip id's prefix where it isn't its route's key (tools/reduce.py): the Pumpkin Walk's 'PW 1800' is 'Pumpkin'.
  const prefix = j.prefixes || {};
  L = { xy, off, dist, between, share, inHours, ends, prefix, anyInHours: ms => !j.hours || Object.keys(j.hours).some(k => inHours(k, ms)) }; lAt = Date.now();
  return L;
}
const far = (L, p, lat, lon) => { const q = L.xy(lat, lon); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
/** Metres from p to the path through pts. */
const toPath = (p, pts) => pts.length === 1 ? Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1])
  : Math.min(...pts.slice(1).map((b, i) => toSeg(p, pts[i], b)));
/** Two ways round along the same streets: each one's reports off the line (its ends left out, fuzzy by a report
 *  gap) within SAME of the other's path, both ways, so a short way round inside a long one is not the long one. */
const alike = (a, b) => a.length > 2 && b.length > 2
  && a.slice(1, -1).every(p => toPath(p, b) <= SAME) && b.slice(1, -1).every(p => toPath(p, a) <= SAME);

/** The agency's clock: [weekday, Monday 0, minutes since midnight] at a moment. Mountain time worked out by its own rule
 *  (daylight time from 2 am on March's second Sunday to 2 am on November's first), since Intl's first use in a run loads
 *  the zone data, near 60 ms: six free-plan runs' worth. Any other zone, Intl after all. */
export function clockOf(tz) {
  if (tz === 'America/Denver' || tz === 'America/Boise') {
    return ms => {
      const y = new Date(ms).getUTCFullYear();
      const sunday = (m, n) => Date.UTC(y, m, 1 + (7 - new Date(Date.UTC(y, m, 1)).getUTCDay()) % 7 + 7 * (n - 1));
      const dst = ms >= sunday(2, 2) + 9 * 3600e3 && ms < sunday(10, 1) + 8 * 3600e3;   // 2 am MST, 2 am MDT, in UTC
      const d = new Date(ms - (dst ? 6 : 7) * 3600e3);
      return [(d.getUTCDay() + 6) % 7, d.getUTCHours() * 60 + d.getUTCMinutes()];
    };
  }
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return ms => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return [DAYS.indexOf(p.weekday), +p.hour * 60 + +p.minute];
  };
}

/** The watch's state, read at the start of a minute's run and written at its end: each bus's track so far, and the
 *  suspects. */
export async function watchStart(env) {
  const [st, sus] = await env.TRACKS.batch([
    env.TRACKS.prepare("SELECT v FROM state WHERE k = 'buses'"),
    env.TRACKS.prepare('SELECT * FROM detours'),
  ]);
  return { L: await lines(), buses: st.results[0] ? JSON.parse(st.results[0].v) : {}, sus: sus.results.map(r => ({ ...r, paths: pathsOf(r.path) })), changed: new Set(), gone: [] };
}

/** Whether a bus is in service now: its trip live in the feed (stops still to come, the first of them due within two
 *  minutes: started, or about to), or with no trip to go by (a detoured bus, from the tracker site), its route's hours. */
export function inService(W, out, b, key, nowSec) {
  const u = b.trip && out.trips[b.trip];
  if (u && !u.c) {
    // The feed drops a trip's stops as they're passed: a first stop past the trip's second, it's started; else its first
    // stop due within two minutes, about to. Nothing still to come, it's done.
    const ahead = u.s.filter(x => x[2] > nowSec - 60);
    // Started, and not done: its first stop (sequence 0: the feed counts from nought) dropped from the feed. Not
    // 'about to' (its first stop due within minutes): a bus on its way to its first stop from the yard (16, across
    // its own route) counted as going round. (It asked for two stops dropped, read as if the feed counted from one:
    // Route 2 out of the Center was never in service by its second stop, past where its way round rejoins, so the
    // way round could never end.)
    if (u.s.some(x => x[2])) return ahead.length > 0 && Math.min(...u.s.map(x => x[1] ?? 0)) >= 1;
  }
  return W.L.inHours(key, nowSec * 1000);
}

/** One sample: [label, trip, key, lat, lon, bearing, speed, ts, live] a bus. */
export function watchStep(W, t, buses) {
  const { L } = W;
  for (const [label, trip, key, lat, lon, , , , live] of buses) {
    if (!key) continue;
    // Out of service (to the yard, between runs, a trip not started or done): its track dropped, nothing made of it.
    let b = W.buses[label];
    if (live === 0) { if (b) { b.on = null; b.off = []; b.t = t; } continue; }
    // A track begun again keeps what it knew of its trip (done with it, say), its trip unchanged.
    if (!b || b.key !== key || t - b.t > GAP) b = W.buses[label] = { key, t, on: null, off: [], offEnd: 0, near: {}, trip: b?.trip, away: b?.away, done: b?.done };
    const prevT = b.t;
    b.t = t;
    const p = L.xy(lat, lon), last = b.at;
    b.at = p;
    // Done with its trip (its last stop reached, below): nothing more made of it till the next.
    if (b.trip !== trip) { b.trip = trip; b.away = false; b.done = false; }
    if (b.done) continue;
    const end = trip && L.ends.get(trip);
    // Its trip's last stop reached, once away from it: this report taken as any other (a way round can rejoin right
    // there), then the trip done, whatever the feed says, and what the bus does after on it (driven to its next run's
    // start, to the yard) no detour.
    const ended = () => {
      if (!end) return false;
      if (Math.hypot(p[0] - end[0], p[1] - end[1]) > AWAY) b.away = true;
      else if (b.away && toSeg(end, last || p, p) <= END) { b.done = true; b.on = null; b.off = []; return true; }
      return false;
    };
    if (L.off(key, p)) { b.off.push([lat, lon]); b.offFar = Math.max(b.offFar || 0, L.dist(key, p)); ended(); continue; }
    if (b.off.length) {
      // Off and back on: a way round, with two reports or more off between, or one well off (a report a minute, and a
      // way round a block takes about that: Route 2 out of the Transit Center by 300 East and 600 North, one report off
      // a trip, and none of them counted). Off and never back is a bus to the yard.
      if (b.on && (b.off.length >= 2 || b.offFar >= FAR)) round(W, key, b.on, [lat, lon], b.off, t);
      b.off = []; b.offEnd = t; b.offFar = 0;
    }
    b.on = [lat, lon];
    // Along the line where a suspect goes round: past where it leaves, seen on the line between (well clear of both
    // ends), then where it rejoins, no way off between. Seen only at the two ends, it may as well have gone round
    // between reports a minute apart: Route 2's way out of the Center, 220 m of 200 East, was 'along' that way, and
    // its run kept starting again at one.
    if (!b.mid) b.mid = {};
    for (const s of W.sus) {
      if (s.key !== key) continue;
      if (far(L, p, s.olat, s.olon) <= NEAR) { b.near[s.id] = t; b.mid[s.id] = false; }
      else if (b.near[s.id] && far(L, p, s.blat, s.blon) <= NEAR) {
        // A short way round (a block or two: Route 2's by 300 East out of the Center) has no report between its two
        // ends: a bus along the line there is seen at one end and then the other, the straight way between them on
        // the line, within a report or two. Its ways round have a report off between, which b.offEnd keeps.
        const straight = last && t - prevT <= 90 && !L.off(key, [(last[0] + p[0]) / 2, (last[1] + p[1]) / 2]);
        // One trip's time between the two, or as long as the line between them takes a bus in service, stops and all
        // (3.5 m/s, and five minutes): Route 16's way round from north Main to 980 East 700 North cut 7.8 km of its
        // line, which no run along it covers in thirty minutes, so no run could end it.
        const through = Math.max(THROUGH, (L.between(key, L.xy(s.olat, s.olon), L.xy(s.blat, s.blon)) || 0) / 3.5 + 300);
        if (t - b.near[s.id] < through && b.offEnd < b.near[s.id] && (b.mid[s.id] || straight) && s.streak > 0) { s.streak = 0; s.along = t; W.changed.add(s); }
        delete b.near[s.id]; delete b.mid[s.id];
      } else if (b.near[s.id]) b.mid[s.id] = true;   // on its line, clear of both ends, on the way from one to the other
    }
    ended();
  }
  for (const [label, b] of Object.entries(W.buses)) if (t - b.t > 600) delete W.buses[label];
}

/** A bus's way round: the run of a suspect it matches up by one (started again after a bus went along), else a
 *  new suspect. The last three buses' ways are kept, newest first. */
function round(W, key, on, back, path, t) {
  const p = W.L.xy(on[0], on[1]), q = W.L.xy(back[0], back[1]);
  // Round a quarter of its route or more isn't a detour: the data, not the road (the user, 4 Dec 2026). Over 14 days
  // the real ones went round 2 to 20% (Route 2 for the USU game, 19.9%); Route 3's 'way round' of 360 m for 4 km of
  // its line by Center Street, 44%, was the loop measured the long way; the Blue Loop's whole loop on 22 Oct, all of it.
  if ((W.L.share(key, p, q) ?? 0) >= MOST) return;
  // The same way round: leaving and rejoining near where it did, or, its ends a report gap off (forty seconds is
  // a few hundred metres at speed), along the same streets off the line. On 28 Nov Route 2's way round by 1400
  // North made a second record with ends 200 m from the first's, and so did each bus's that came out that far.
  const way = [on, ...path, back].map(([la, lo]) => W.L.xy(la, lo));
  let s = W.sus.find(s => s.key === key && far(W.L, p, s.olat, s.olon) <= SAME && far(W.L, q, s.blat, s.blon) <= SAME)
    || W.sus.find(s => s.key === key && s.paths?.[0] && alike(way, s.paths[0].map(([la, lo]) => W.L.xy(la, lo)))
      // the same way, not the streets back the other way (Route 15 north and south by 100 East, 1 Dec at six)
      && far(W.L, p, s.olat, s.olon) + far(W.L, q, s.blat, s.blon) < far(W.L, p, s.blat, s.blon) + far(W.L, q, s.olat, s.olon));
  if (!s) W.sus.push(s = { id: null, key, first: t, streak: 0, trips: 0, along: null });
  s.streak += 1; s.trips += 1; s.last = t;
  s.olat = on[0]; s.olon = on[1]; s.blat = back[0]; s.blon = back[1]; s.paths = [[on, ...path, back], ...(s.paths || [])].slice(0, 3);
  W.changed.add(s);
}

/** The minute's work written: each suspect changed, those long settled put away, the tracks kept for the next run. */
export async function watchEnd(env, W, t) {
  const db = env.TRACKS, q = [];
  for (const s of W.sus) {
    const stale = s.streak === 1 ? t - s.last > 4 * 3600   // one bus, once, and none since round that way
      : s.streak === 0 ? t - s.along > 6 * 3600             // over: kept a while, to tell the app it's over
      : t - s.last > 4 * 86400;                              // no bus this way in four days
    if (stale && s.id !== null) q.push(db.prepare('DELETE FROM detours WHERE id = ?').bind(s.id));
    else if (!stale && W.changed.has(s)) q.push(s.id === null
      ? db.prepare('INSERT INTO detours (key, olat, olon, blat, blon, path, streak, trips, first, last, along) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(s.key, s.olat, s.olon, s.blat, s.blon, JSON.stringify(s.paths), s.streak, s.trips, s.first, s.last, s.along)
      : db.prepare('UPDATE detours SET olat = ?, olon = ?, blat = ?, blon = ?, path = ?, streak = ?, trips = ?, last = ?, along = ? WHERE id = ?').bind(s.olat, s.olon, s.blat, s.blon, JSON.stringify(s.paths), s.streak, s.trips, s.last, s.along, s.id));
  }
  q.push(db.prepare("INSERT OR REPLACE INTO state (k, v) VALUES ('buses', ?)").bind(JSON.stringify(W.buses)));
  await db.batch(q);
}

/** The last three buses' ways round, newest first (a row from before kept one: a list of points). */
const pathsOf = j => { const p = JSON.parse(j); return typeof p[0][0] === 'number' ? [p] : p; };
/** GET /detours: the ways round, newest first, as the app reads them. */
export async function detoursJSON(env) {
  const r = await env.TRACKS.prepare('SELECT * FROM detours ORDER BY last DESC').all();
  return {
    t: Math.floor(Date.now() / 1000),
    detours: r.results.map(s => ({ id: s.id, route: s.key, streak: s.streak, trips: s.trips, first: s.first, last: s.last, along: s.along, leaves: [s.olat, s.olon], rejoins: [s.blat, s.blon], paths: pathsOf(s.path), path: pathsOf(s.path)[0] })),
  };
}

/** Metres from a point to the way between two reports. */
function toSeg([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy;
  const f = n ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / n)) : 0;
  return Math.hypot(x - ax - f * dx, y - ay - f * dy);
}
