// The Transit Center as a board: the next time the numbered routes leave together and which of their buses are
// in, the two loops, and every departure in the next hour. The bays are the map's: at high zoom on the Center each
// bay's stop wears its route's badge with where its bus is (bays() below), and a tap on one picks that route here.
import { D, A, nextPulse, nextFromHub, servicesOn, distance, timesOn, lastTripOn, tripEnd, opOf, familyKey, closedRoutes, lastRun, offDayWords, keptOn, agencyRuns, holidayOn, busOf, prevTrip, nextTrip, staysOn, tripStops, tripRoute, nextServiceDay, firstFromHub } from '../data.js';
import { relative, dayName, clock, now, dayFrom, clockText, clockShort, minsTo, isGone, fmtDay, howOften, clockAnd } from '../time.js';
import { html, esc, icon, badge, routeName, time, corners, schedOf, lastTag, routeBadgeLink, headsign, liveWord, wasLine, detourNotice, daysOffNote, cancelledRow, routeNames, lively, moved, busName, busCode } from '../ui.js';
import { dayCard } from '../holiday.js';
import { rt, rtStale, isLoop, endAt, cancelledAt, standingAt, unseen, busNth, findBus, HUB_IN, HUB_STILL } from '../rt.js';
import { strip, mountStrip, dayPick, dayRow } from './strip.js';
/** The feed's gone quiet, or couldn't be had: not the moment on opening before its first word comes in, when the board
 *  said 'aren't coming in right now' on every open, a second before they were. */
const rtDown = () => rtStale() && (rt.at > 0 || !!rt.error);

let countIv = 0;   // the pulse countdown's ticker
// A bus within HUB_IN metres of the hall is in (its bays all within 51 m; out at the light on 500 North, it has left);
// slower than HUB_STILL metres a second, it's standing (or creeping into its bay).
const STILL = HUB_STILL, IN_RADIUS = HUB_IN;
const PARKED = 1;   // metres a second: slower than this, stopped (faster, it's pulling in or out)

/** A badge's key: the route's short name, 16 AM and 16 PM as one '16' (they share a bay and a rider). */
/** The scheduled time crossed out, for a time the feed has moved off it: placed before the estimate. */
const was = (sched, est) => html.raw(Math.abs(est - sched) >= 2 ? `<s class="was">${clock(sched).h}</s>` : '');   // moved enough to say so, as ui's moved()

const keyOf = familyKey;
function keys() {
  const out = [];
  for (const b of D.hub.bays) for (const ri of b.routes) if (!out.includes(keyOf(ri))) out.push(keyOf(ri));
  return out;
}
const routesOf = k => D.routes.map((r, i) => i).filter(ri => keyOf(ri) === k && D.hub.bays.some(b => b.routes.includes(ri)));
/** A key's route as riders say it: 'Route 16' (its AM and PM as one), a loop's name, another operator's by its name. */
const nameOfKey = (k, ri) => isLoop(ri) || opOf(ri) ? D.routes[ri].long : 'Route ' + k;

/** Where a key's bus is and when it leaves: eta 0 when a bus is in, minutes when one is coming, else null, with
 *  `loose` when the bus out has no trip to time it by (off its scheduled trips: a detour) and `away` when it's on a
 *  run that doesn't pass here soon; off when nothing leaves soon and no bus is out. When it leaves is predict()'s. */
function status(k, clockNow) {
  const ris = routesOf(k), loop = isLoop(ris[0]);
  const deps = ris.flatMap(ri => nextFromHub(ri, 3, clockNow)).sort((a, b) => (a.day - b.day) || (a.min - b.min)).slice(0, 3);
  const dep = deps[0];
  let eta = null, loose = false, away = false, bus = null, doubt = false;
  const op = !!opOf(ris[0]);   // another operator's: no feed has its buses, so nothing of where they are
  if (!rtStale() && !op) {
    const nowSec = Date.now() / 1000;
    // Buses swap between routes all day (2 and 5, 3 and 8): the bus that runs this route's next departure is the
    // one the feed has on that trip, which may well be out on the other route right now. Only when the feed names
    // none is it any bus showing this route.
    const u0 = dep && dep.day === 0 && dep.trip !== undefined ? rt.trips[D.trips[dep.trip]] : null;
    // A bus of this route standing in the Center leaves next, whoever the feed names (a swap, parked at the bay
    // while the late one finishes its run: the feed named each by turns, and the badge's bus came and went).
    const standing = ris.map(standingAt).find(Boolean);
    const own = standing || (u0 && u0.v ? rt.buses.find(b => b.id === 'c:' + u0.v) : null);
    for (const b of own ? [own] : rt.buses) {
      if (!own && !ris.includes(b.ri)) continue;
      let e = null;
      const u = rt.trips[b.trip];
      // In, and standing: one driving through the Center (in, or out on its way) is still coming, or gone.
      if (distance(b.lat, b.lon, D.hub.lat, D.hub.lon) <= IN_RADIUS && !(b.speed > STILL)) e = 0;
      else if (!u) { loose = true; if (rt.doubt.has(b.trip)) doubt = true; }   // no trip to time it by, or its times dropped (rt.js agrees())
      else {
        const next = u.stops.filter(([sid, , time, rel]) => rel !== 1 && time >= nowSec - 30 && D.stops[D.stopById[sid]]?.hub).sort((x, y) => x[1] - y[1])[0];
        // Its trip's end: the feed's time, or, where the feed has lost the trip, from where the bus is (in, when it's there).
        const at = next ? (next[1] === u.end ? endAt(b, u) ?? next[2] : next[2]) : null, placed = next && at !== next[2];
        // Minutes to its minute, as every screen counts them (time.js: due from the minute's start), 1 at least: 0 is
        // Here, said by where the bus is, not by the clock.
        if (next) e = placed && at - nowSec < 60 ? 0 : Math.max(1, Math.floor(at / 60) - Math.floor(nowSec / 60)); else { away = true; if (own) bus = bus || b.id; }
      }
      if (e !== null && (eta === null || e < eta)) { eta = e; bus = b.id; }
    }
  }
  const today = !!dep && dep.day === 0;
  if (dep && dep.live && dep.live.here) eta = 0;   // a loop bus waiting at its stop, however far from the hall
  const out = eta !== null || loose || away;
  const off = !today || (!out && dep.min - clockNow.min > 90);
  const leave = dep ? dep.min : null;   // the feed's word, with its bus's arrival, from predict(): every screen agrees
  const late = today && !loop && !keptOn(dep.r) ? Math.max(0, leave - schedOf(dep)) : 0;   // an old timetable's minute: late by it is no one's to say
  return { k, ris, loop, op, deps, dep, eta, at: eta === 0 ? bus : null, bus: eta > 0 || (eta === null && away) ? bus : null, out, loose: eta === null && loose, doubt: eta === null && loose && doubt, away: eta === null && !loose && away, off, leave, late: late >= 2 ? late : 0 };
}
/** Where a route's card on the board goes: the route picked on the board, or put back. (It went to the bus on the map
 *  while one was on its way in, and to the board otherwise: the same button did two things by the minute, and the
 *  board's own answer, its next departures, was a tap away only some of the time. The bus is a link on the card.) */
const cardHref = (s, pick) => '#/hub' + (pick === s.k ? '' : '/' + encodeURIComponent(s.k));

/** Every key's status, and the picked one: a key, or (from older links) a bay's stop id. */
let stKey = null, stKept = null, stAlerts = null;   // the alerts by the object: a reload is a new one
function board(bay, clockNow) {
  // Worked out once a minute and once a feed, not on every redraw that asks (the board, its badges on the map, the
  // card, all at once): the minute, the feed, the alerts and whether the feed's gone quiet are all it hangs on.
  const key = clockNow.ymd + ':' + clockNow.min + ':' + rt.at + ':' + rtStale();
  if (key !== stKey || A !== stAlerts) { stKey = key; stAlerts = A; stKept = Object.fromEntries(keys().map(k => [k, status(k, clockNow)])); }
  const st = stKept;
  let pick = bay && st[bay] ? bay : null;
  if (bay && !pick) { const b = D.hub.bays.find(x => D.stops[x.stop].id === bay); if (b) pick = keyOf(b.routes[0]); }
  return { st, pick };
}

/** The home page's big card for a rider at the Center: the next group, as the board's own card, and a way to the board.
 *  A rider standing in the Center wants its departures, not the nearest street stop past its bays. */
export function hubHero(clockNow) {
  const { st } = board(null, clockNow);
  return html`<div class="hubhero"><div class="eye"><span class="eyebrow">You're at the ${D.hub.name}</span></div>${together(st, clockNow)}<a class="btn btn-secondary btn-block hubhero-open" href="#/hub">${icon('hub', 18)}The whole board</a></div>`;
}
/** The board as a page, beside the map on a wide screen. */
export function render({ bay, day = null, on = null }, clockNow) {
  const H = D.hub;
  const { st, pick } = board(bay, clockNow);
  // The day's buses, the Center's second view (strip.js).
  if (!pick && day !== null) return { html: html`<div class="tcl">${boardHead(day)}${dayBody(clockNow, on)}</div>`, mount, title: H.name, keepScroll: true, key: 'hub-day' };

  const parts = pick
    ? [html`<div class="tc-head"><div class="col"><span class="eyebrow">${H.address} · ${H.town}</span><h1>${H.name}</h1>${getHere()}</div><span class="tc-clock">${dayName(clockNow.ymd, true)} ${clock(clockNow.min).h}</span></div>`,
      detourNotice(clockNow), daysOffNote(clockNow), picked(st[pick], clockNow), dayTimes(st[pick], clockNow), nextHour(st, pick, clockNow), footnote(st)]
    : [html`<div class="tcl">${boardHead(null)}${boardBody(st, clockNow)}</div>`];
  return { html: parts.join(''), mount, title: H.name, keepScroll: true, key: 'hub' };
}

/** Every departure from here in the next hour, soonest first: the estimate with the timetable's time struck
 *  beside it, and each route's first row tagged with where its bus is, as on the plan. With nothing in the hour
 *  (the evening, a Sunday, a gap), the hour from the next bus, so the list says when things start again. */
function nextHour(st, pick, clockNow) {
  const all = keys().map(k => ({ s: st[k], deps: st[k].ris.flatMap(ri => nextFromHub(ri, 4, clockNow)).sort((a, b) => a.day - b.day || a.min - b.min) }));
  const at = t => t.day * 1440 + t.min;
  const soon = all.some(({ deps }) => deps.some(t => t.day === 0 && t.min - clockNow.min <= 60));
  const firsts = all.flatMap(({ deps }) => deps.slice(0, 1)), start = firsts.length ? Math.min(...firsts.map(at)) : null;
  if (start === null) return '';
  const from = soon ? clockNow.min : start;
  const rows = [];
  for (const { s, deps } of all) {
    deps.filter(t => soon ? t.day === 0 && t.min - clockNow.min <= 60 : at(t) - from <= 60 && at(t) >= from)
      .forEach((t, i) => rows.push({ t, s, first: soon && i === 0 }));
  }
  // Cancelled runs in the hour, struck in their place: the list had jumped past them.
  if (soon) for (const { s } of all) for (const b of D.hub.bays.filter(b => b.routes.some(ri => s.ris.includes(ri))))
    for (const t of cancelledAt(b.stop, clockNow, 60, t => s.ris.includes(t.r))) if (!rows.some(r => r.t.cancelled && r.t.trip === t.trip)) rows.push({ t, s, first: false });
  rows.sort((a, b) => at(a.t) - at(b.t) || (a.s.k < b.s.k ? -1 : 1));
  const f = !soon && rows[0] && rows[0].t;
  const title = soon ? 'Leaving in the next hour' : f ? (f.day === 0 ? 'Next buses, from ' : (f.day === 1 ? 'Tomorrow' : dayName(f.ymd)) + ' from ') + clockText(f.min) : 'Next buses';
  const tags = !rtStale();
  // Routes leaving together on time, one row: their badges, each picking its route. A group was eleven rows the same
  // but for the badge, and the list ran to thirty in an hour; a late one keeps its own row, struck time and all.
  const onTime = t => !t.cancelled && Math.abs(t.min - schedOf(t)) < 2;
  const groups = new Map();
  for (const r of rows) if (onTime(r.t) && !isLoop(r.t.r)) { const g = r.t.day * 1440 + r.t.min; groups.set(g, [...(groups.get(g) || []), r]); }
  for (const [g, rs] of groups) if (rs.length < 3) groups.delete(g); else rs.sort((a, b) => (parseInt(a.s.k) || 999) - (parseInt(b.s.k) || 999) || (a.s.k < b.s.k ? -1 : 1));   // 1, 2, 3 … 15: in order of number, not of text
  const shown = new Set();
  const out = rows.map(({ t, s, first }) => {
    const g = t.day * 1440 + t.min, grp = onTime(t) && !isLoop(t.r) ? groups.get(g) : null;
    if (grp) {
      if (shown.has(g)) return '';
      shown.add(g);
      const sure = grp.every(r => r.t.live || r.t.onTime);
      return html`<div class="tcb-row tcb-group${grp.some(r => r.s.k === pick) ? ' on' : ''}">
        <span class="tcb-t"><span class="t${grp.some(r => r.t.live) ? ' est' : ''}">${clock(t.min).h}</span></span>
        <span class="tcb-mid"><span class="tcb-badges">${grp.map(r => html`<a href="#/hub${pick === r.s.k ? '' : '/' + encodeURIComponent(r.s.k)}" aria-label="${nameOfKey(r.s.k, r.t.r)}">${badge(r.t.r, 26)}</a>`)}</span><span class="sub">${grp.length} routes leave together${sure ? ' · on time' : ''}</span></span></div>`;
    }
    if (t.cancelled) return cancelledRow(t);
    const tag = !first || !tags || s.off ? '' : s.eta === 0 ? 'HERE' : s.eta > 0 ? s.eta + ' MIN' : '';
    return html`<a class="tcb-row${pick === s.k ? ' on' : ''}" href="${first ? cardHref(s, pick) : '#/hub' + (pick === s.k ? '' : '/' + s.k)}">
      <span class="tcb-t">${was(schedOf(t), t.min)}<span class="t${t.live ? ' est' : ''}">${clock(t.min).h}</span></span>
      ${badge(t.r, 26)}<span class="tcb-mid"><span class="dest">${headsign(t)}</span><span class="sub${t.live ? ' live' : unseen(t) ? ' unseen' : ''}">${t.live ? liveWord(t) : t.onTime ? 'Scheduled · on time' : unseen(t) ? 'Scheduled · bus not seen' : 'Scheduled'}</span>${lastTag(t)}</span>
      <span class="tcb-tag">${tag ? html.raw(`<span class="tag${tag === 'HERE' ? ' in' : ''}">${tag}</span>`) : ''}</span></a>`;
  });
  return html`<div class="tcb"><div class="section between"><span>${title}</span>${rows.some(r => r.t.live) ? html`<span class="note">crossed out · scheduled</span>` : ''}</div>
    ${out.length ? out : html`<p class="tc-foot">Nothing leaves in the next hour.</p>`}</div>`;
}

/** The rest of the day from here, a line a route: how often it leaves and until when, or the few times it has left
 *  (time.js howOften), routes that leave alike on one line, and the day's last bus. The next hour above has each
 *  departure; this is for a rider coming back later (when's the last 3? is there a 16 this afternoon?), a route's every
 *  time a tap away (its card). A row a group would be thirty, all but the same. A night's last run that goes only part
 *  of the way (the 8:30s) is said apart, lest 'until 8:30 PM' read as the last one out to the end; a run cancelled, by
 *  its time. Once today's are all gone, the next day with buses, each route from its first. The timetable's minutes:
 *  the feed's word on a late bus is the list above's, and here says only whether it's gone (time.js). */
let dayKey = null, dayKept = '', dayAlerts = null;
function restOfDay(st, clockNow) {
  // Worked out once a minute and once a feed, as the board is (board()): every departure of the day is weighed.
  const key = clockNow.ymd + ':' + clockNow.min + ':' + rt.at + ':' + rtStale();
  if (key === dayKey && A === dayAlerts) return dayKept;
  dayKey = key; dayAlerts = A;
  return (dayKept = dayOf(st, clockNow));
}
function dayOf(st, clockNow) {
  const ks = keys().filter(k => st[k]);
  const bays = k => D.hub.bays.filter(b => st[k].ris.some(ri => b.routes.includes(ri)));
  const on = ymd => Object.fromEntries(ks.map(k => {
    const seen = new Set(), out = [];
    for (const b of bays(k)) for (const t of timesOn(b.stop, ymd)) if (st[k].ris.includes(t.r) && b.routes.includes(t.r) && !seen.has(t.trip)) { seen.add(t.trip); out.push({ ...t, ymd }); }
    return [k, out.sort((a, b) => a.min - b.min)];
  }));
  let day = 0, ymd = clockNow.ymd, per = on(ymd);
  const ran = new Set(ks.filter(k => per[k].length));   // today, gone or not: done for the day, not off it
  // Still to leave: not gone by the feed's word where it has one (a late bus still to come), the clock's where not; a
  // run the feed has cancelled kept in its place, to be said, unless no run comes after it.
  for (const k of ks) {
    const ts = per[k].map(t => lively({ ...t, day: 0 })).filter(t => !isGone(t, clockNow) || (t.cancelled && minsTo(t, clockNow) >= 0));
    while (ts.length && ts[ts.length - 1].cancelled) ts.pop();
    per[k] = ts;
  }
  if (!ks.some(k => per[k].length)) {
    for (day = 1; day < 8; day++) { ymd = dayFrom(clockNow.ymd, day).ymd; per = on(ymd); if (ks.some(k => per[k].length)) break; }
    if (day === 8) return '';
  }
  const rows = new Map(), none = new Map();
  for (const k of ks) {
    const ts = per[k];
    if (!ts.length) {
      // Nothing here: done for the day, not running that day, or a detour taking it past its bay.
      const why = bays(k).some(b => st[k].ris.some(ri => closedRoutes(b.stop, ymd).has(ri))) ? 'On a detour, not stopping here' + (day === 0 ? ' today' : ' on ' + dayName(ymd))
        : day === 0 && ran.has(k) ? 'No more today' : 'Not running ' + (day === 0 ? 'today' : 'on ' + dayName(ymd));
      none.set(why, [...(none.get(why) || []), k]);
      continue;
    }
    const last = ts[ts.length - 1], part = /^Last run \(partial/.test(lastRun(last) || '');   // lastRun: data.js, as the list above tags it
    const full = part ? ts.slice(0, -1) : ts, cx = full.filter(t => t.cancelled).map(schedOf);
    const from = day > 0 || (full.length && minsTo({ min: schedOf(full[0]), day: 0 }, clockNow) > 60);
    const w = [full.length ? howOften(full.map(schedOf), from) : '', part ? clockText(schedOf(last)) + ' part way' : ''].filter(Boolean).join(', then ')
      + (cx.length ? `; the ${clockAnd(cx)} ${cx.length > 1 ? 'are' : 'is'} cancelled` : '');
    const said = w.replace(/ (AM|PM)\b/g, '\u00a0$1');   // a time kept whole on its line
    rows.set(said, [...(rows.get(said) || []), k]);
  }
  // The odd ones first, the ones a rider can't guess from the half-hour pattern (the user, 2026-12-15: 'the oddballs
  // should be more prominent at the bottom there, 16 and the loops. 12 and 11, then all the rest'): the loops, the 16,
  // then 12 and 11, then the rest in order of number, another operator's after.
  const ODD = ['16', '12', '11'];
  const rank = k => st[k].loop ? 0 : ODD.includes(k) ? 100 + ODD.indexOf(k) : (st[k].op ? 2000 : 1000) + (parseInt(k) || 999);
  const ri = k => (per[k][0] || {}).r ?? st[k].ris[0];   // the half on the road (16 AM, 16 PM): its badge
  // The loops' and the 16's badges a size up where they still run (the user: 'make the blue and green chip a bit more prominent').
  const big = (k, cls) => !cls && (st[k].loop || k === '16');
  const chip = (k, cls) => badge(ri(k), big(k, cls) ? 32 : 26);
  const link = (k, cls) => html`<a href="#/hub/${encodeURIComponent(k)}" aria-label="${nameOfKey(k, st[k].ris[0])}">${chip(k, cls)}</a>`;
  const line = (g, w, cls = '') => g.length === 1
    ? html`<a class="tcd-row${cls}" href="#/hub/${encodeURIComponent(g[0])}" aria-label="${nameOfKey(g[0], st[g[0]].ris[0])}: ${w}"><span class="tcb-badges">${chip(g[0], cls)}</span><span class="tcd-w">${w}</span></a>`
    : html`<div class="tcd-row${cls}"><span class="tcb-badges">${g.map(k => link(k, cls))}</span><span class="tcd-w">${w}</span></div>`;
  const byRank = m => [...m].map(([w, g]) => [w, g.sort((a, b) => rank(a) - rank(b))]).sort((a, b) => rank(a[1][0]) - rank(b[1][0]));
  const all = ks.flatMap(k => per[k].filter(t => !t.cancelled).map(schedOf));
  // Another day: its first bus is the next hour's heading just above ('Tomorrow from 9:30 AM').
  const head = day === 0 ? html`<span>The rest of today</span><span class="note">Last bus ${clockText(Math.max(...all))}</span>` : html`<span>${day === 1 ? 'Tomorrow · ' : ''}${fmtDay(ymd, true)}</span>`;
  return html`<section class="tcd"><div class="section between">${head}</div>${byRank(rows).map(([w, g]) => line(g, w))}${byRank(none).map(([w, g]) => line(g, w, ' tcd-none'))}
    ${day === 0 ? html`<p class="day-hint">Tap a route for all its times today.</p>` : ''}</section>`;
}

/** On a Saturday, how often routes leave together and until when: ' · a group every 30 min until 6:00 PM'. */
function satShape(p) {
  if (dayFrom(p.ymd).dow !== 6) return '';
  const mins = [...new Set([...servicesOn(p.ymd)].flatMap(sid => D.hub.pulse[sid] || []))].sort((a, b) => a - b);
  if (mins.length < 2) return '';
  const gaps = mins.slice(1).map((m, i) => m - mins[i]), g = gaps.sort((a, b) => gaps.filter(x => x === b).length - gaps.filter(x => x === a).length)[0];
  // Not the same routes each time: a Saturday alternates two groups, on the hour and at half past.
  return ` · a group ${g === 60 ? 'hourly' : 'every ' + g + ' min'} until ${clockText(mins[mins.length - 1])}`;
}
/** A list in words: '8:05', '8:05 and 8:07', '8:04, 8:05 and 8:07'. */
const and = xs => xs.length === 1 ? xs[0] : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
/** The numbered routes leave together: when, the countdown, and one bar a route, its colour's outline until its bus
 *  is in, then filled with it. */
/** Will a rider on a late route make the group? Routes don't wait for one, but on the last group of the night they
 *  do (the loops neither wait nor are waited for, and aren't in the group). From each bus's own time in (the bay
 *  badges' minutes), so the card and the badges agree: 'Route 5 gets in 4:36, after the 4:30s leave.' */
function connections(ks, st, p, clockNow) {
  // In within the group's minute it makes it (the group leaves on its minute, a bus a moment late among it).
  const lateIn = ks.filter(k => !st[k].loop && st[k].eta > 0).map(k => ({ k, at: Math.round(clockNow.min + st[k].eta) })).filter(x => x.at > p.min + 1).sort((a, b) => a.at - b.at);
  if (!lateIn.length) return '';
  const next = nextPulse(2, clockNow)[1], last = !next || next.day > p.day;
  if (!last) return '';   // a late bus's red time above says it got in late; only the last group, which waits, is news
  const names = routeNames(lateIn.map(x => routesOf(x.k)[0])), times = and(lateIn.map(x => clock(x.at).h));
  const group = 'the ' + clock(p.min).h + 's';
  const text = last ? `${group.replace(/^t/, 'T')} wait for ${names}, in at ${times}.` : `${names} ${lateIn.length > 1 ? 'get' : 'gets'} in ${times}, after ${group} leave.`;
  return html`<span class="tc-note tc-conn${last ? ' waits' : ''}">${text}</span>`;
}
/** Which routes leave together at a group's minute is the timetable's: those with a departure from a bay at that minute
 *  that day. It was each route's next departure matched against it, and as a bus pulled out its next was the run after,
 *  so at the very minute the group thinned to the few still in. */
const leavingAt = (ks, p) => ks.filter(k => routesOf(k).some(ri => D.hub.bays.some(b => b.routes.includes(ri) && timesOn(b.stop, p.ymd).some(t => t.r === ri && t.min === p.min))));
/** A route's run in a group today, at its bay's row for that minute, with the feed's word. */
const runIn = (k, p) => routesOf(k).flatMap(ri => D.hub.bays.filter(b => b.routes.includes(ri)).flatMap(b => timesOn(b.stop, p.ymd).filter(t => t.r === ri && t.min === p.min))).map(t => lively({ ...t, day: 0, ymd: p.ymd }))[0];
/** Thanksgiving Day's and Christmas Day's card (holiday.js), else '': back at the first bus to leave here, alone or
 *  with others. It gave the first group's 10:30 with the 15 gone at 9:30, and 'first pulse' said nothing to a rider. */
function backCard(clockNow) {
  const ymd = nextServiceDay(clockNow), first = ymd && firstFromHub(ymd);
  return dayCard(clockNow, offDayWords(clockNow.ymd), first && { ymd, min: first.min }, 'first bus');
}
function together(st, clockNow) {
  let p = nextPulse(1, clockNow)[0];
  // Thanksgiving Day and Christmas Day: the day's card in the countdown's place.
  const card = backCard(clockNow);
  if (card) return card;
  const ks = [...new Set((D.hub.pulseRoutes || []).map(keyOf))].filter(k => st[k]);
  // A group whose minute has gone by with half its runs or more still to leave (late, by the feed's word) is still the
  // group: its countdown follows them, and the next group's waits. Fewer, and the group has gone: one late route kept
  // the 8:00 up with its 0:00 until it pulled out at 8:06, the other nine gone at 8:00 and their buses 20 min out on
  // the bays, coming in for the 8:30 (2026-10-16). Those still to leave are said under the next group instead. The
  // night's last group waits for a late one (connections()), so it's up while any of it is still to leave.
  const behind = [];
  for (const q of nextPulse(4, { ...clockNow, min: Math.max(0, clockNow.min - 30) })) {
    if (q.day !== 0 || q.min >= clockNow.min) break;
    const runs = leavingAt(ks, q).map(k => [k, runIn(k, q)]).filter(([, t]) => t && !t.cancelled), still = runs.filter(([, t]) => !isGone(t, clockNow));
    const after = nextPulse(1, { ...clockNow, min: q.min + 1 })[0], last = !after || after.day > 0;
    if (still.length && (last || still.length * 2 >= runs.length)) { p = q; break; }
    behind.push(...still.filter(([, t]) => moved(t)).map(([k, t]) => ({ k, t, q })));   // late as every screen says it, 2 min on: one pulling out a minute behind is going
  }
  if (!p) return html`<div class="callout">${icon('moon', 20)}<div><b>No buses today</b><div class="sub">${offDayWords(clockNow.ymd)}</div></div></div>`;
  const leaving = leavingAt(ks, p);
  // Counted to when its next bus actually leaves: the group's minute, or later where every one still to go is late
  // (the feed's word on each run in the group, never before its minute: rt.js).
  const still = leaving.map(k => st[k].deps.find(d => d.day === p.day && schedOf(d) === p.min)).filter(d => d && !isGone(d, clockNow));
  const due = still.length ? Math.min(...still.map(d => d.min)) : p.min;
  const diff = minsTo({ min: due, day: p.day }, clockNow);
  // A timer, not news: the page is a polite live region (index.html), and its tick would be read out every second.
  const cw = countWords(due, p.min, clockNow.min * 60 + clockNow.sec);
  const end = p.day === 0 && diff < 60
    ? html`<span class="t tc-count${cw.late ? ' late' : ''}" data-countdown="${due}" data-from="${p.min}" role="timer" aria-live="off">${cw.text}</span><span class="cap">${cw.cap}</span>`
    : html`<span class="t tc-count">${p.day === 0 ? diff : ''}</span><span class="cap">${p.day === 0 ? 'min' : relative(p, clockNow)}</span>`;
  const livenow = p.day === 0 && !rtStale();
  // When each route's run in this group leaves, where the feed has moved it 2 min or more: the question a rider at the
  // Center asks first is whether their bus leaves on time, and if not, when. Its run in the group, not its next
  // departure: a route's next can be the run before, late itself (2's 5:00, leaving 5:06, with the 5:30s up).
  const leavesAt = k => { if (!livenow) return null; const t = st[k].deps.find(d => d.day === p.day && schedOf(d) === p.min); return t && t.min - p.min >= 2 ? t.min : null; };
  // Each a link that picks its route (where its bus is, in words, and its bay): a route's own answer a tap away.
  const segs = leaving.map(k => {
    const s = st[k], r = D.routes[s.ris[0]], full = livenow && s.eta === 0 && !!s.dep && s.dep.day === p.day && schedOf(s.dep) === p.min, lt = leavesAt(k);   // its bus in for this run: one in for a run before, late, isn't this one's
    return `<a class="tc-seg${full ? ' in' : ''}${lt !== null ? ' late' : ''}" href="#/hub/${encodeURIComponent(k)}" style="--rc:#${esc(r.color)}" aria-label="${esc(nameOfKey(k, s.ris[0]))}${lt !== null ? ', leaves about ' + clockText(lt) : ''}"><i></i><b>${esc(k)}</b>${lt !== null ? `<em>${clock(lt).h}</em>` : ''}</a>`;   // the feed's names, escaped as everywhere
  }).join('');
  let note = '';
  if (livenow && leaving.length) {
    // A route whose run in this group is cancelled: said so, and not counted as coming.
    const gone = leaving.filter(k => routesOf(k).some(ri => D.hub.bays.some(b => b.routes.includes(ri) && cancelledAt(b.stop, clockNow, diff + 1, t => t.r === ri && t.min === p.min).length)));
    // Under the strip, only what it can't show: which routes are off their trips, out of sight, cancelled, on a run that
    // won't be back for this, or still to leave on a group gone by. Who's in and who leaves late (and when) are the
    // strip's own bars and red times; said again here as a count and a list, it was three lines saying the strip over.
    const name = ks2 => routeNames(ks2.map(k => routesOf(k)[0]));
    const loose = leaving.filter(k => st[k].loose && !gone.includes(k)), away = leaving.filter(k => st[k].away && !gone.includes(k)), quiet = leaving.filter(k => !st[k].out && !st[k].loose && !st[k].away && !gone.includes(k));
    // A route's bus far enough down to be held for its next run (rt.js holdOf): said, and when it goes; one that may be,
    // said as may. Its run's row at the group's minute, with the feed's word.
    const holds = leaving.filter(k => !gone.includes(k)).map(k => [k, runIn(k, p)]).filter(([, t]) => t && (t.held || (t.live && t.live.mayHold)));
    const heldSay = holds.map(([k, t]) => name([k]) + (t.held ? ' held for the ' + clockText(t.held) : ' may be held for the ' + clockText(t.live.mayHold))).join('; ');
    // The runs of a group gone by still to leave, as connections() says a group: 'Of the 8:00s, Route 12 leaves late,
    // about 8:05'. One that may yet be held for its next run, on its own, said as may.
    const lateSay = [...new Set(behind.map(b => b.q.min))].flatMap(m => {
      const of = behind.filter(b => b.q.min === m).sort((a, b) => (parseInt(a.k) || 999) - (parseInt(b.k) || 999) || (a.k < b.k ? -1 : 1)), group = 'of the ' + clock(m).h + 's, ';
      const plain = of.filter(b => !(b.t.live && b.t.live.mayHold)), times = [...new Set(plain.map(b => clock(b.t.min).h))];
      return [plain.length ? group + name(plain.map(b => b.k)) + (plain.length > 1 ? ' leave' : ' leaves') + ' late, about ' + (times.length === 1 ? times[0] : and(plain.map(b => clock(b.t.min).h))) : '',
        ...of.filter(b => !plain.includes(b)).map(b => group + name([b.k]) + ' leaves late, about ' + clock(b.t.min).h + ', or may be held for the ' + clockText(b.t.live.mayHold))].filter(Boolean);
    }).join('; ');
    const odd = [lateSay, heldSay, gone.length ? name(gone) + ' cancelled' : '', away.length ? name(away) + (away.length > 1 ? ' still out on runs before this' : ' still out on its run before this') : '', loose.length ? name(loose) + ' out with no estimate' : '', quiet.length ? name(quiet) + (quiet.length > 1 ? ' not reporting' : ' not reporting') : ''].filter(Boolean).join('; ');
    note = html`${odd ? html`<span class="tc-note">${odd.replace(/^./, c => c.toUpperCase())}.</span>` : ''}${connections(leaving.filter(k => !gone.includes(k)), st, p, clockNow)}`;
  } else if (p.day === 0 && rtDown()) note = html`<span class="tc-note">Live positions aren't coming in right now.</span>`;
  // A small group at the day's ends (11, 12 and 15 at 5:30 AM) by its routes, not as 'Routes 1–15'.
  const who = leaving.length && leaving.length * 2 < ks.length ? routeNames(leaving.map(k => routesOf(k)[0])) : (D.hub.pulseName || 'Routes').replace(/\s+leave$/, '');
  return html`<div class="tc-together blueprint">${corners()}
    <div class="top"><div class="col"><span class="eyebrow">Next departure · ${who}</span>${time(p.min, 56)}<span class="sub">${leaving.length || ks.length} routes leave together${satShape(p)}</span></div><div class="end">${end}</div></div>
    ${leaving.length ? html`<div class="bars"><div class="segs" style="grid-template-columns:repeat(${leaving.length},minmax(0,1fr))">${html.raw(segs)}</div>${note}</div>` : ''}</div>`;
}

/** The board as a phone's map card: its head, all a swiped-down card keeps, the countdown to the routes leaving
 *  together (or, a bay picked, that route's card); under it the loops, the next hour and the footnote. */
/** Directions to the Center, as a stop's page has them: searched for, it was four taps away, through a route and a bay.
 *  To any of its bays (plan.js takes the Center as one place). */
function getHere() {
  const b = D.hub.bays[0];
  return b ? html`<div class="golinks tc-go"><a class="golink" href="#/go/${D.stops[b.stop].id}">${icon('route', 16)}How to get here</a></div>` : '';
}
export function hubSheet({ bay, day = null, on = null }, clockNow) {
  const { st, pick } = board(bay, clockNow);
  if (!pick && day !== null) return { pick: 'day:' + day + ':' + (on || ''), head: html`<div class="tcl">${boardHead(day)}</div>`, body: html`<div class="tcl">${dayBody(clockNow, on)}</div>` };
  return pick
    ? { pick, head: picked(st[pick], clockNow), body: html`${detourNotice(clockNow)}${daysOffNote(clockNow)}${dayTimes(st[pick], clockNow)}${nextHour(st, pick, clockNow)}${footnote(st)}` }
    : { pick, head: html`<div class="tcl">${boardHead(null)}</div>`, body: html`<div class="tcl">${boardBody(st, clockNow)}</div>` };
}

// ---- The board: when the buses get here and when they leave (the user, 2026-10-21; mockup 2026-10-27, direction A).
// One list, grouped by when buses leave: each group its minute and how long till it goes, each row its route, where it
// goes and where its bus is. A group whose buses are all in is one row of their badges, opened by a tap. The countdown
// card, the loops' boxes and the bars were three ways of saying the same few departures, in heavy type, and the map's
// badges a fourth.
/** Groups opened by a tap (by day and minute), and the rest of the day shown: kept across the minute's redraws. */
const openGroups = new Set();
let restShown = false;
function boardHead(day) {
  const b = D.hub.bays[0];
  // Its two views: what leaves when (the board), and the day's buses (strip.js). Links, each its own address, so Back
  // goes between them.
  const views = html`<div class="seg tcl-views" role="group" aria-label="View"><a href="#/hub"${html.raw(day === null ? ' aria-current="page"' : '')}>Board</a><a href="#/hub?day=1"${html.raw(day !== null ? ' aria-current="page"' : '')}>All day</a></div>`;
  return html`<div class="tcl-head"><div class="tcl-title"><h1>${D.hub.name}</h1>${views}</div><div class="tcl-sub"><span>${D.hub.address}</span>${b ? html`<span aria-hidden="true">·</span><a href="#/go/${D.stops[b.stop].id}">How to get here</a>` : ''}</div></div>`;
}
/** The day's buses at the Center, as strip.js draws them, on the day picked; a day without buses said so. */
function dayBody(clockNow, on) {
  const { days, pick, today, clk } = dayPick(clockNow, on);
  const row = dayRow(days, pick, d => '#/hub?day=1&on=' + d.k);
  if (pick.off) return html`${row}<div class="tcl-note"><b>No buses</b> · ${offDayWords(pick.ymd)}</div>`;
  const s = strip(clk, today, pick.k);
  // No detour notice here: the board says it (one place a fact), and on a phone it took the strip's room.
  return html`${row}${pick.note ? html`<p class="ds-note">${pick.note}</p>` : ''}${s || html`<div class="tcl-note"><b>No buses</b></div>`}`;
}
/** Whether one bus runs two trips on, `a` then `b`, as two routes: a Saturday's buses run two turn about (2 and 5, 3 and
 *  8, 6 and 7, 9 and 1). Not where the feed has two different buses on the two. */
function swaps(a, b, day) {
  const ra = tripRoute(a), rb = tripRoute(b);
  if (!ra || !rb || familyKey(ra.r) === familyKey(rb.r) || !staysOn(a, b)) return false;
  const [va, vb] = [a, b].map(ti => { const u = day !== 0 || rtStale() ? null : rt.trips[D.trips[ti]]; return u && u.v; });
  return !(va && vb && va !== vb);
}
/** Whether a departure's bus has still to leave the Center on another route's run first: where it is then isn't how far
 *  it is from this one. At 3:06 on 19 Dec the 4:00 2 was '16 min away', its bus in at 3:22 to go out as the 3:30 5; at
 *  3:55 the 4:30 5 was 'Here', its bus about to leave as the 2. */
function runFirst(t) {
  const p = t && t.day === 0 && t.trip !== undefined && !t.cancelled ? prevTrip(t.trip, t.ymd) : undefined;
  if (p === undefined || !swaps(p, t.trip, 0)) return false;
  const [, si] = tripStops(p)[0], x = D.stops[si].hub && timesOn(si, t.ymd).find(y => y.trip === p);
  if (!x) return false;
  const run = lively({ ...x, day: 0, ymd: t.ymd });
  return !run.cancelled && !isGone(run, now());
}
/** 'becomes 5 at 5:30', its badge tiny, under a departure whose bus goes on as another route (Aaron, 19 Dec: 'a little
 *  tiny hint line with a tiny route badge below each of the routes that switch'): All day's word for it. The badge first
 *  ('5 after this run', 'same bus as 5') read as another bus leaving next. None on its bus's last run. */
function swapHint(t) {
  const n = t.trip === undefined || t.cancelled ? undefined : nextTrip(t.trip, t.ymd);
  return n !== undefined && swaps(t.trip, n, t.day) ? html`<span class="tcl-swap">becomes ${badge(tripRoute(n).r, 20)} at ${clock(tripStops(n)[0][0]).h}</span>` : '';
}
/** Where a route's next bus is, in a few words: Here, N min away, or why there's no telling. A not-reporting route and
 *  one whose bus isn't out yet are both 'No live position': the feed can't be told apart on them yet (2026-10-27, to be
 *  looked at again with real data: does GMV report a bus before its first trip?). */
function whereWord(s) {
  if (runFirst(s.dep)) return { cls: 'quiet', w: 'Scheduled' };   // its bus has another route's run to do first
  if (rtStale()) return { cls: 'quiet', w: '' };   // the feed's not in, or quiet: the footnote says so, once
  if (s.op) return { cls: 'quiet', w: 'No live position' };   // another operator's: no feed has its buses
  if (s.eta === 0) return { cls: 'here', w: 'Here' };
  if (s.eta > 0) return { cls: 'away', w: s.eta + ' min away' };
  if (s.loose) return { cls: 'quiet', w: 'Out, no estimate' };
  if (s.away) return { cls: 'quiet', w: 'On an earlier run' };
  // Its bus should be out by now and the feed has none on its run (rt.js unseen): not one not out yet.
  if (s.dep && s.dep.day === 0 && unseen(lively(s.dep))) return { cls: 'quiet unseen', w: 'Bus not seen' };
  return { cls: 'quiet', w: 'No live position' };
}
// ---- Buses lit on the map from the board (the user, 2026-12-03): a route running two or more buses names the bus of
// each row ('G2'), a tap on the name lights that bus on the map, and a group's bar lights the group's buses, the
// pointer over it (no move), a click framing them with the Center and drawing each one's way in. A second tap, a tap on
// the map, or leaving the Center puts them back.
let litOn = null;     // the light a tap left: { key, ids }
let litOver = null;   // the buses under the pointer's bar, while it's there
let litMap = null;    // the route under the pointer on the map (its line, its bay's badge): { k, keys, ids }
/** What the map lights: the buses (the bar under the pointer's, or the route's under it on the map, else the tapped
 *  ones'), and whose ways in it draws (the tapped ones' only: a pointer passing over the bars drew and undrew them).
 *  Null with nothing lit. */
export const hubLit = () => { const over = litOver || (litMap && litMap.ids); return over || litOn ? { ids: over || litOn.ids, ways: litOn ? litOn.ids : [], keys: !litOver && litMap ? litMap.keys : [] } : null; };
/** The pointer over a route on the map, at the Center (the user, 2026-12-03: 'when i hover over a route ... does it
 *  highlight the bus?'): its buses lit, its rows on the board tinted; none, all back. `keys` its routes (familyKey),
 *  `ids` their buses out. The map left where it is. */
export function hubPointAt(keys, ids) {
  const k = keys.join(' ');
  if ((litMap ? litMap.k : '') === k) return;
  litMap = k ? { k, keys, ids } : null;
  for (const r of document.querySelectorAll('.tcl-row[data-k]')) r.classList.toggle('hov', !!litMap && keys.includes(r.dataset.k));
  tellMap(false);
}
const tellMap = frame => window.dispatchEvent(new CustomEvent('hublight', { detail: { frame } }));
function pressed() { for (const x of document.querySelectorAll('[data-lit]')) { const on = !!litOn && litOn.key === x.dataset.lit; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); } }
/** Every light put out: true when a tap's was (a tap on the map that only put it out does nothing more). */
export function hubUnlight() {
  if (!litOn && !litOver && !litMap) return false;
  const tapped = !!litOn;
  litOn = null; litOver = null; litMap = null; pressed(); tellMap(false);
  for (const r of document.querySelectorAll('.tcl-row.hov')) r.classList.remove('hov');
  return tapped;
  return true;
}
window.addEventListener('hashchange', () => { if (!/^#\/hub/.test(location.hash)) hubUnlight(); });
/** A departure's bus, out now: the one the feed has on its trip, else the one running its block (data.js busOf, rt.js
 *  busNth). A route's next, the board's own (status: a swap's bus standing in), but on a route of several buses only
 *  where it can't be told to be another's: with one Green bus in the feed, the board's 'next Green bus' was G3 on the
 *  G2 row. Null when none is out today. */
function busFor(t, s, first) {
  if (t.day !== 0 || t.cancelled || rtStale() || s.op) return null;
  const x = t.trip !== undefined ? busOf(t.trip, t.ymd) : null, own = first ? s.at || s.bus : null;
  if (own && !(x && x.of > 1)) return own;
  const u = t.trip !== undefined ? rt.trips[D.trips[t.trip]] : null;
  if (u && u.v && findBus('c:' + u.v)) return 'c:' + u.v;
  const b = x ? rt.buses.find(b => { const y = busNth(b); return y && y.key === x.key && y.n === x.n; }) : null;
  if (b) return b.id;
  const ob = own && findBus(own), oy = ob && busNth(ob);
  return own && !(oy && oy.key === x.key && oy.n !== x.n) ? own : null;
}
/** Which of its route's buses a row's is, as dispatch writes it ('bus G2', 'bus 15(2)'; the user, 2026-12-03: 'GREEN •
 *  G2', small and quiet), where the route runs two or more that day: a tap lights it, where it's out. 'bus' before it
 *  because 'G2' alone, at the Center, read as a bay to stand at. */
function busTag(t, id) {
  const x = t.trip !== undefined && !t.cancelled ? busOf(t.trip, t.ymd) : null;
  if (!x || x.of < 2) return '';
  const code = busCode(t.r, x.n), full = busName(t.r, x.n), name = code ? 'bus ' + code : full;
  if (!id) return html`<span class="tcl-bus"><i aria-hidden="true">•</i>${name}</span>`;
  const on = !!litOn && litOn.key === 'bus:' + id;
  return html`<span class="tcl-bus lights${on ? ' on' : ''}" role="button" tabindex="0" aria-pressed="${on}" data-lit="bus:${id}" data-buses="${id}" title="Show ${full} on the map"><i aria-hidden="true">•</i>${name}</span>`;
}
/** Late enough to say (2 min, as every screen moves a time: ui.js moved). Early isn't said: a bus in early waits for its
 *  minute. */
const late = t => !t.cancelled && moved(t) && t.min > schedOf(t);
function boardBody(st, clockNow) {
  const rank = k => (st[k].loop ? 2000 : st[k].op ? 1000 : 0) + (parseInt(k) || 999);   // 1, 2 … 15, then the loops
  const at = t => t.day * 1440 + t.min;
  const all = keys().map(k => ({ s: st[k], deps: st[k].ris.flatMap(ri => nextFromHub(ri, 4, clockNow)).sort((a, b) => at(a) - at(b)) }));
  // The next hour; with nothing in it (the evening, a Sunday, a gap), the hour from the next bus, so the list says when
  // things start again (as nextHour).
  const soon = all.some(({ deps }) => deps.some(t => t.day === 0 && minsTo(t, clockNow) <= 60));
  const firsts = all.flatMap(({ deps }) => deps.slice(0, 1)), start = firsts.length ? Math.min(...firsts.map(at)) : null;
  const rows = [];
  if (start !== null) {
    const from = soon ? clockNow.min : start;
    for (const { s, deps } of all) deps.filter(t => soon ? t.day === 0 && minsTo(t, clockNow) <= 60 : at(t) - from <= 60 && at(t) >= from)
      .forEach((t, i) => rows.push({ t, s, first: soon && i === 0 }));
    // Cancelled runs in the hour, struck in their place (as nextHour).
    if (soon) for (const { s } of all) for (const b of D.hub.bays.filter(b => b.routes.some(ri => s.ris.includes(ri))))
      for (const t of cancelledAt(b.stop, clockNow, 60, t => s.ris.includes(t.r))) if (!rows.some(r => r.t.cancelled && r.t.trip === t.trip)) rows.push({ t, s, first: false });
  }
  // By when each leaves: a late bus in the group of when it'll go (the feed's word), not the timetable's minute.
  rows.sort((a, b) => at(a.t) - at(b.t) || rank(a.s.k) - rank(b.s.k));
  const groups = [];
  for (const r of rows) { const g = at(r.t), last = groups[groups.length - 1]; if (last && last.g === g) last.rows.push(r); else groups.push({ g, t: r.t, rows: [r] }); }
  const row = ({ t, s, first }) => {
    if (t.cancelled) return cancelledRow(t);
    const id = busFor(t, s, first);
    const ww = first ? whereWord(s) : unseen(lively(t)) ? { cls: 'quiet unseen', w: 'Scheduled · bus not seen' } : { cls: 'quiet', w: 'Scheduled' }, bus = first && (s.at || s.bus);
    // A tap: its bus on the map, where there's one; else the route, its next few and its day from here.
    const href = bus ? '#/map/bus/' + encodeURIComponent(bus) : '#/hub/' + encodeURIComponent(s.k);
    const k = familyKey(t.r);
    // Wrapped where it's too much for one line: on a small phone a last run's tag beside 'bus 12(2)' cut where it goes
    // ('to Hy…'), so the tag goes under.
    return html`<a class="tcl-row${litMap && litMap.keys.includes(k) ? ' hov' : ''}" data-k="${k}" href="${href}">${badge(t.r, 26)}<span class="tcl-to" style="flex-wrap:wrap"><span class="tcl-hs">${headsign(t)}</span>${busTag(t, id)}${lastTag(t)}</span><span class="tcl-st ${ww.cls}">${ww.w}</span>${swapHint(t)}${late(t) ? html`<span class="tcl-late">Late · due ${clock(schedOf(t)).h}</span>` : ''}</a>`;
  };
  const out = groups.map(({ g, t, rows: rs }) => {
    // How long till it goes, by the one clock (time.js): from the minute's start, 'leaving now' at its minute and past it
    // while a late bus is still to go.
    const n = minsTo(t, clockNow);
    const when = t.day > 0 ? (t.day === 1 ? 'tomorrow' : dayName(t.ymd)) : n <= 0 ? 'leaving now' : 'leaves in ' + n + ' min';
    const est = rs.some(r => late(r.t));   // a late bus's time is the feed's estimate: said as one
    // Its bar lights its buses out now (with a tap, framed and their ways in drawn).
    const ids = [...new Set(rs.map(r => busFor(r.t, r.s, r.first)).filter(Boolean))], lk = 'grp:' + t.ymd + ':' + g, lon = !!litOn && litOn.key === lk;
    const head = ids.length ? html`<div class="tcl-grp-h lights${lon ? ' on' : ''}" role="button" tabindex="0" aria-pressed="${lon}" data-lit="${lk}" data-buses="${ids.join(' ')}" title="Show ${ids.length > 1 ? 'these buses' : 'this bus'} on the map"><b>${est ? html`<small>about</small> ` : ''}${clock(t.min).h}</b><span>${when}</span></div>`
      : html`<div class="tcl-grp-h"><b>${est ? html`<small>about</small> ` : ''}${clock(t.min).h}</b><span>${when}</span></div>`;
    // Every bus here: one row of their badges (16 AM and PM as one). A route with no position can't be said to be in:
    // it keeps its own row, under. Three at the least: one or two rows are no longer than their badges.
    const here = rs.filter(r => r.first && !r.t.cancelled && whereWord(r.s).cls === 'here'), rest = rs.filter(r => !here.includes(r));
    const foldable = here.length >= 3 && rest.every(r => r.first && whereWord(r.s).w === 'No live position');
    if (!foldable) return html`<section class="tcl-grp">${head}${rs.map(row)}</section>`;
    const key = t.ymd + ':' + g, open = openGroups.has(key);
    return html`<section class="tcl-grp fold${open ? ' open' : ''}" data-g="${key}">${head}
      <button type="button" class="tcl-all" aria-expanded="false">${html`<span class="tcl-badges">${here.map(r => badge(r.t.r, 26))}</span>`}<span class="tcl-st here">All here ›</span></button>
      <div class="tcl-rows">${here.map(row)}<button type="button" class="tcl-fold">Show as one row</button></div>${rest.map(row)}</section>`;
  });
  // Nothing in the hour: why, when it's the day that's done (or never started: a Sunday, Thanksgiving, by its name).
  const ranToday = D.hub.bays.some(b => timesOn(b.stop, clockNow.ymd).length);
  const title = soon ? '' : rows[0] && rows[0].t.day === 0 ? html`<div class="tcl-note">Nothing leaves in the next hour.</div>`
    : !ranToday && backCard(clockNow)   // Thanksgiving Day, Christmas Day
      || html`<div class="tcl-note"><b>${ranToday ? 'No more buses today' : 'No buses today'}</b>${ranToday ? '' : ' · ' + offDayWords(clockNow.ymd)}</div>`;
  // The rest of the day behind a tap; another day's (today's all gone), out, under its own heading.
  const day = restOfDay(st, clockNow), later = !!day && !/The rest of today/.test(day.s || day);
  return html`${detourNotice(clockNow)}${title}${daysOffNote(clockNow)}${out.length ? out : html`<p class="tc-foot">Nothing scheduled in the next week.</p>`}
    ${!day ? '' : later ? html`<div class="tcl-rest later">${day}</div>` : html`<div class="tcl-rest${restShown ? ' open' : ''}"><button type="button" class="tcl-more">The rest of today</button>${day}</div>`}
    <p class="tc-foot">${rtDown() ? 'Live bus positions aren’t coming in right now, so every time here is the scheduled one.' : html`Bus positions from ${D.agency.brand}’s live feed.`}</p>`;
}

/** The bays for the map, one badge a route (16 AM and PM as one), at its bay's stop as the timetable places it: the
 *  route's colours, its bus when it's in, its tag (minutes away, or nothing when it isn't out), whether it's quiet today, the one
 *  picked. The map eases badges that land on one another apart; nothing is drawn by hand. */
export function bays(bay, clockNow) {
  const { st, pick } = board(bay, clockNow), tags = !rtStale();
  return keys().map(k => {
    const s = st[k], ri = s.ris[s.ris.length - 1], r = D.routes[ri], b = D.hub.bays.find(x => x.routes.includes(ri));
    if (!b) return null;
    // A bus in (stopped at the Center, by the board): its card stays at the bay, HERE on it, and the map's own bus is
    // put away. In the Center the GPS is noise (5's reports put it in the middle of the drive every time), so the
    // bay the timetable gives is the truer place; a card moved to the bus (one version) stood on the noise. Rolling,
    // the bus is the bus, drawn where it reports, its arrow showing the way.
    const in_ = tags && !s.off && s.eta === 0, bus = in_ ? rt.buses.find(x => x.id === s.at) : null;
    const here = !!bus && distance(bus.lat, bus.lon, D.hub.lat, D.hub.lon) <= IN_RADIUS && !(bus.speed > PARKED);
    // Every route's badge at its bay, so a rider finds where its stop is (the user, 2026-11-02); grey while its bus isn't
    // in, fainter still when it's done for the day, and under the buses then (app.css). No time on it: with a time each, they were sixteen squares where the buses
    // stand (2026-10-27). When each leaves is the board's.
    const tag = '';
    return { k, lat: b.lat, lon: b.lon, color: '#' + r.color, text: '#' + r.text, tag, late: tag && s.late ? s.late : 0, bus: here ? bus.id : null, away: !here, off: s.off, on: pick === k, dim: !!pick && pick !== k, title: nameOfKey(k, s.ris[0]) + (here ? ' · here' : s.off ? ' · done for today' : tags ? ' · not in' : '') };
  }).filter(Boolean);
}

/** The picked route: where its bus is, in words, and its next three departures. */
function picked(s, clockNow) {
  const r = D.routes[s.ris[0]];
  const title = s.loop ? r.long : s.ris.length > 1 ? 'Route ' + s.k : r.long;   // 16 AM and PM: Route 16, one route
  const desc = (r.desc || '').replace(/^.*?\s+-\s+/, '').replace(/,\s*/g, ' · ');
  const dep = s.dep;
  const words = !dep ? 'Nothing scheduled in the next week.'
    : s.off ? (dep.day === 0 ? `${s.op ? '' : 'No bus out yet. '}The next leaves at ${clockText(dep.min)}.` : `No more buses today. The next leaves ${dayName(dep.ymd)} at ${clockText(dep.min)}.`)   // another operator's: where its bus is, nobody here knows
    : s.eta === 0 ? (s.loop ? 'The bus is here.' : 'The bus is at its bay.')
    : s.eta > 0 ? `The bus is ${s.eta} min from the Transit Center${s.loop ? '.' : s.late ? `, ${s.late} min late.` : ', on time.'}`
    : s.doubt ? 'The bus is out, but Connect’s estimate doesn’t match where it is, so none is shown.'
    : s.loose ? 'The bus is out but off its scheduled trips, so there’s no estimate for it.'
    : s.away ? 'The bus is out on a run that doesn’t come back through here soon.'
    : s.op ? `${opOf(s.ris[0]).name}’s bus has no live times, so these are scheduled.`
    : 'This route isn’t reporting its position.';
  // The badge opens the route, landing on its bay; each time opens that bay's stop page, the rest of its day.
  const ri = s.ris[s.ris.length - 1], bay = D.hub.bays.find(b => b.routes.includes(ri));
  const baySi = bay ? bay.stop : undefined;
  // A time opens its run from here: the route from the Center at that time, drawn on the map, its stops listed.
  const stopHref = t => { const si = t.si !== undefined ? t.si : baySi; return si === undefined ? '#/hub' : '#/stop/' + D.stops[si].id + (t.trip !== undefined ? `?run=${t.trip}&on=${t.ymd}` : ''); };
  // In the board's own look (the Center's direction A, 27 Oct): no frame, no boxed cells; the route, where its next bus
  // is in grey as the board's rows say it, then its next departures as the board's rows, each a way into its run, the
  // first the next to leave (said once: no 'Leaves 3:00' over a 3:00 row), where it goes only where not the route's own. The sentence only where it says why there's nothing to time (done for the day, out
  // of service, another operator's). Aaron, 22 Nov, of the branches held for him: the picked route's card 'redo in
  // the new look'.
  const ww = whereWord(s), why = !dep || s.off || s.doubt || s.loose || s.away || s.op;
  const status = html`<span class="tc-where ${ww.cls}">${ww.w}${s.bus ? html` · <a href="#/map/bus/${encodeURIComponent(s.bus)}">On the map</a>` : ''}</span>`;
  const rows = s.deps.map((t, i) => {
    const m = i === 0 && t.day === 0 ? s.leave : t.min, c = clock(m);
    const rel = t.day === 0 ? relative({ ...t, min: m }, clockNow) : dayName(t.ymd);
    return html`<a class="tcb-row" href="${stopHref(t)}"><span class="tcb-t">${t.day === 0 ? was(schedOf(t), m) : ''}<span class="t${t.live ? ' est' : ''}">${c.h}</span></span>
      <span class="tcb-mid">${String(headsign(t)) === desc ? '' : html`<span class="dest">${headsign(t)}</span>`}<span class="sub${t.live ? ' live' : unseen(t) ? ' unseen' : ''}">${t.live ? liveWord(t) : t.onTime ? 'Scheduled · on time' : unseen(t) ? 'Scheduled · bus not seen' : 'Scheduled'}</span>${lastTag(t)}</span>
      <span class="tcb-rel">${rel}</span></a>`;
  });
  return html`<div class="tc-pick plain">
    <div class="top">${baySi !== undefined ? html.raw(routeBadgeLink(ri, baySi, 36, s.deps[0] && s.deps[0].dir, true)) : badge(ri, 36)}<div class="col"><span class="title">${title}</span><span class="sub">${desc}</span></div><a class="btn btn-ghost btn-icon" href="#/hub" aria-label="Close">${icon('close', 20)}</a></div>
    ${dep && dep.day === 0 && !s.off && ww.w ? status : ''}${why ? html`<span class="words">${words}</span>` : ''}
    ${rows.length ? html`<div class="tcb tc-pick-rows">${rows}</div>` : ''}</div>`;
}

/** The picked route's whole day from here, an hour to a column, each time to come a way into its run; below its
 *  next few, a swipe up on a phone's board. */
function dayTimes(s, clockNow) {
  const seen = new Set(), list = [];
  for (const b of D.hub.bays) for (const ri of s.ris) if (b.routes.includes(ri)) for (const t of timesOn(b.stop, clockNow.ymd)) {
    if (t.r !== ri || seen.has(t.min + ':' + t.trip)) continue;
    seen.add(t.min + ':' + t.trip); list.push(t);
  }
  if (!list.length) return '';
  list.sort((a, b) => a.min - b.min);
  const hours = new Map();
  for (const t of list) { const h = Math.floor(t.min / 60); if (!hours.has(h)) hours.set(h, []); hours.get(h).push(t); }
  const nowH = Math.floor(clockNow.min / 60), name = nameOfKey(s.k, s.ris[0]);
  // A departure gone is muted; while its run is still on the road it still opens (the bus a rider just missed, or is
  // watching for, is the one out on the map), then it's a time and nothing more.
  const out = t => { const e = tripEnd(t.trip); return !!e && e.min > clockNow.min; };
  const past = t => isGone(lively({ ...t, day: 0, ymd: clockNow.ymd }), clockNow);   // by the feed's word, as the board above: a late bus isn't past
  const cols = [...hours].map(([h, ts]) => `<div class="hr${h === nowH ? ' now' : ''}"><span class="hr-h">${clockShort(h * 60)}</span>${ts.map(t => past(t) && !out(t)
    ? `<span class="hr-dep past">${clock(t.min).h}</span>`
    : `<a class="hr-dep${past(t) ? ' past' : ''}" href="#/stop/${D.stops[t.si].id}?run=${t.trip}&on=${clockNow.ymd}">${clock(t.min).h}</a>`).join('')}</div>`).join('');
  return html`<section class="phone-day tc-day"><div class="ws-eye"><span>${name} today from here</span><span>${list.length} departures</span></div><div class="hours">${html.raw(cols)}</div><p class="day-hint">Tap a time for its run on the map.</p></section>`;
}

function footnote(st) {
  if (rtDown()) return html`<p class="tc-foot">Live bus positions aren't coming in right now, so every time here is the scheduled one.</p>`;
  if (rtStale()) return '';   // its first word not in yet
  const name = s => nameOfKey(s.k, s.ris[0]);
  const list = (xs, one, many) => xs.length ? ' ' + (xs.length === 1 ? xs[0] + one : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] + many) : '';
  const live = Object.values(st).filter(s => !s.off && s.eta === null && !s.op);   // another operator's never reports here
  const doubt = list(live.filter(s => s.doubt).map(name), ' is out, but Connect’s estimate doesn’t match where it is, so none is shown.', ' are out, but Connect’s estimates don’t match where they are, so none are shown.');
  const loose = list(live.filter(s => s.loose && !s.doubt).map(name), ' is out but off its scheduled trips, so it has no estimate.', ' are out but off their scheduled trips, so they have no estimates.');
  const quiet = list(live.filter(s => !s.out).map(name), ' isn’t reporting.', ' aren’t reporting.');
  return html`<p class="tc-foot">Bus positions from ${D.agency.brand}’s live feed. A late bus leaves when it’s ready: a crossed-out time is the scheduled one, beside the estimate.${doubt}${loose}${quiet}</p>`;
}

let shownPick = null;
/** The countdown's ticker, and a picked route's card brought into view: for the page and the map's card alike. */
export function mount(el) {
  mountStrip(el);
  if (!el._tcl) {
    el._tcl = true;
    const lightUp = x => {
      litOn = litOn && litOn.key === x.dataset.lit ? null : { key: x.dataset.lit, ids: x.dataset.buses.split(' ') };
      litOver = null; pressed(); tellMap(!!litOn);
    };
    el.addEventListener('keydown', e => { const x = (e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-buses]'); if (x) { e.preventDefault(); lightUp(x); } });
    // Over a bar, with a pointer that hovers: its buses lit while it's there, the map left where it is.
    if (matchMedia('(hover: hover)').matches) {
      const over = x => { const ids = x ? x.dataset.buses : ''; if ((litOver || []).join(' ') === ids) return; litOver = ids ? ids.split(' ') : null; tellMap(false); };
      el.addEventListener('mouseover', e => over(e.target.closest('.tcl-grp-h[data-buses]')));
      el.addEventListener('mouseleave', () => over(null));
    }
    el.addEventListener('click', e => {
      // A bus's name, or a group's bar: lit, not the row's link (the bus's card).
      const x = e.target.closest('[data-buses]');
      if (x) { e.preventDefault(); lightUp(x); return; }
      const b = e.target.closest('.tcl-all, .tcl-fold, .tcl-more');
      if (!b) return;
      if (b.classList.contains('tcl-more')) { restShown = !restShown; b.parentElement.classList.toggle('open', restShown); return; }
      const g = b.closest('.tcl-grp'), key = g.dataset.g, open = !openGroups.has(key);
      if (open) openGroups.add(key); else openGroups.delete(key);
      g.classList.toggle('open', open);
    });
  }
  // A route just picked: its card opens below the loops, so bring it into view if it's off the screen. Once per
  // pick, not on the minute's redraw, which keeps the rider's place.
  const card = el.querySelector('.tc-pick'), pick = card ? location.hash : null;
  if (card && pick !== shownPick) {
    const r = card.getBoundingClientRect(), bottom = (el.getBoundingClientRect().bottom || innerHeight);
    if (r.bottom > bottom || r.top < 0) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  shownPick = pick;
  // The countdown runs by the second while this screen is up: one ticker, however many times the page is redrawn
  // in place (each redraw used to start another, and after a pulse an old one wrote 0:00 over the new one's
  // minutes), reading the departure off the element each second, as a redraw moves it on.
  clearInterval(countIv);
  const c = el.querySelector('[data-countdown]');
  if (!c) return;
  const tick = () => {
    if (!document.body.contains(c)) return clearInterval(countIv);
    const w = countWords(+c.dataset.countdown, +c.dataset.from, nowSec()), cap = c.nextElementSibling;
    c.textContent = w.text;
    c.classList.toggle('late', w.late);
    if (cap) cap.textContent = w.cap;
  };
  countIv = setInterval(tick, 1000);
  tick();
}
const nowSec = () => { const n = now(); return n.min * 60 + n.sec; };
/** The group's clock by the second (`due` the minute it's counted to, `from` the group's own, `sec` the day's second):
 *  m:ss to when it leaves while that's ahead; NOW from the group's minute (time.js: due from its start) till it's late
 *  as every screen says late, 2 min on (ui.js moved): a pulse leaves through its first minute and a half, and a bus
 *  pulled out reads as leaving for a minute more (rt.js LEFT_GRACE). Then, the group still up (half its buses still
 *  to leave), how long since its minute, counting, in the late red. NOW isn't the minute counted to: a bus waiting at
 *  its bay is leaving now by the feed's word every minute, and NOW would never end. It sat at 0:00 for minutes while a
 *  group's buses were still to leave, and read as stopped (the user, 2026-10-16). */
const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
function countWords(due, from, sec) {
  const s = due * 60 - sec;
  if (s > 0) return { text: mmss(s), cap: 'min : sec', late: false };
  if (minsTo({ min: from }, { min: Math.floor(sec / 60) }) > -2) return { text: 'NOW', cap: '\u00a0', late: false };
  return { text: '+' + mmss(sec - from * 60), cap: 'min : sec late', late: true };
}
