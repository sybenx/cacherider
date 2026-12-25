// Home, the watchface on the phone: one answer set large, when the next bus
// leaves your stop. A saved stop takes the hero; without one, the nearest
// stop; without location, the Transit Center pulse, with both systems and one
// ask for location beneath it. Search lives on its own page.
import { D, stopNo, nextAt, nextPulse, pulseGroup, nextServiceDay, timesOn, newTimetable, recent, saved, setSaved, search, nearest, stop, distance, systemAlerts, quietWords, stopAlerts, closedRoutes, tripStops, routeOrder, liftHex, holidayOn, offDayWords, agencyRuns, firstFromHub, servicesOn } from '../data.js';
import { dayCard } from '../holiday.js';
import { relative, fmtDay, dayFrom, dayDiff, metres, clock, clockText, dayName, now, minsTo, isDue, isGone } from '../time.js';
import { about, routeName, routeNames, oneEach, html, icon, badge, badges, time, sched, corners, stopRow, side, esc, headsign, liveMark, liveWord, when, wasLine, loopArrival, minsOut, lastTag, fillLater, moved, detourNotice, lively, schedOf, heardName, routeList, routeHref } from '../ui.js';
import { stopsAway } from '../rt.js';
import { lightInks } from '../ink.js';
import { pumpkinRoute } from './pumpkin.js';
import { nearMe, nearOff, installCard, installTop, wireInstall } from '../main.js';
import { testLine, shutTestInvite } from './test.js';
import { pointerMark, wirePointers } from '../pointer.js';
import { U, stopRowU, chip, live, shuttleWords, offHours, isStale, board, hasData, lastSeen, liveTag, hoursWords } from '../usu.js';
import { results, pickOf, forPick, placeRows } from './find.js';
import { placeNamed } from '../places.js';
import { hubHero, mount as hubMount } from './hub.js';
import { byWalk, spotOf, spotKey, walkMins } from '../geo.js';
import { isWide } from '../wide.js';
import { tripCards } from './go.js';

export function render({ q, page, pick, from }, clockNow) {
  const app = window.__app;
  if (page === 'search' || q) return searchPage(q, clockNow, app, pickOf(pick, from));
  return landing(clockNow, app);
}

// ---- the landing
function landing(clockNow, app) {
  if (app) window.__app = app;   // the hero's pointer reads the fix from it
  const sv = saved();
  const okU = id => id.startsWith('u:') && !!U && U.stopById[id.slice(2)] !== undefined;
  const firstSaved = sv.find(id => okU(id) || !id.startsWith('u:') && D.stopById[id] !== undefined);
  // The big one: the stop you're standing near, when location is on and it's close enough to walk to; else your
  // first saved stop; else the Transit Center. Saved stops are the list beneath, every one but the hero.
  // Past the Transit Center's bays, a dozen stops at one address: standing there, the nearest is still a street's stop.
  const near = app && app.geo ? byWalk(nearest(app.geo.lat, app.geo.lon, 24).filter(x => !stop(x.i).hub), app.geo.lat, app.geo.lon)[0] : null;   // the quickest walk, the climb counted
  // A shuttle stop is the nearest when its walk is the shorter and a bus is on its way to it: off hours, or with no bus
  // out on its loops, the Connect stop's timetable is the answer. One at a Connect stop's pole is that stop.
  const nearU = app && app.geo ? nearestShuttle(app.geo) : null;
  const uWins = nearU && nearU.d <= 800 && board(nearU.i).some(r => r.est) && (!near || near.d > 800 || nearU.mins < walkMins(app.geo.lat, app.geo.lon, D.stops[near.i].lat, D.stops[near.i].lon, near.d));
  let heroSi, heroU, heroWhy = '';
  // An old fix (the phone found no newer: GrapheneOS indoors) is still used, but said as of when.
  const nearWord = app && app.geo && app.geo.picked ? 'Nearest your spot' : app && app.geo && app.geo.stale ? 'Nearest as of ' + clockText(now(new Date(app.geo.at)).min) : 'Nearest';
  if (uWins) { heroU = nearU.i; heroWhy = nearWord; }
  else if (near && near.d <= 800) { heroSi = near.i; heroWhy = nearWord; }
  else if (firstSaved !== undefined && firstSaved.startsWith('u:')) { heroU = U.stopById[firstSaved.slice(2)]; heroWhy = 'Saved'; }
  else if (firstSaved !== undefined) { heroSi = D.stopById[firstSaved]; heroWhy = 'Saved'; }
  else if (near) { heroSi = near.i; heroWhy = nearWord; }
  const stopHero = heroSi !== undefined || heroU !== undefined;
  const geo = app && app.geo;
  const [dow, date, mon] = fmtDay(clockNow.ymd).split(' ');
  const parts = [html`<div class="land-top m-only"><span class="wordmark">Cache Rider</span><span class="land-right"><span class="land-date">${dow} <span class="muted">${mon} ${date}</span></span>
    <button class="btn btn-ghost btn-icon" id="near" type="button" aria-label="${geo ? 'Location on · turn off' : 'Sort stops by distance'}" aria-pressed="${geo ? 'true' : 'false'}" title="${geo ? 'Location on' : 'Near me'}">${icon('near', 22)}</button>
    <a class="btn btn-ghost btn-icon" href="#/about" aria-label="Settings" title="Settings">${icon('gear', 22)}</a>
</span></div>`];   // the page's own box is the way in to search, always there: one search, not two
  // On a phone's browser, the first ask: Add to the home screen (main.js installTop). Under what's wrong today (the
  // alerts, a detour at the rider's own stop spliced in at yoursAt), over everything else. The ask to test the Play app
  // (views/test.js) waits till it's answered: one ask at a time.
  const addAsk = installTop();
  if (!addAsk) parts.push(testLine());
  const offAt = parts.length;   // a day without buses goes here: the first thing to know, over any notice (below: not beside its card)
  parts.push(shortDayNotice(clockNow));
  // One with a link out (a survey, a page of details) is the link, all of it: More says where a tap goes.
  for (const a of systemAlerts(clockNow.ymd)) {
    const inner = html`${icon('info', 20)}<div><b>${a.title}</b><div class="sub">${a.text}${a.url ? html` <span class="more-link">More</span>` : ''}</div></div>`;
    parts.push(a.url ? html`<a class="callout alert land-alert linked" href="${a.url}" target="_blank" rel="noopener">${inner}</a>` : html`<div class="callout alert land-alert">${inner}</div>`);
  }
  const yoursAt = parts.length;   // a detour at one of the rider's own stops goes here, at the top, once they're known (below)
  if (addAsk) parts.push(addAsk);
  const yours = [];   // [stop index, why it's theirs]

  // What the page answers, in the order a rider asks it (the question list): the next bus from their stop (nearest, or
  // saved), and the stops beside it; then where to (search, directions); then the Center, whose own tab has the rest;
  // then what's broken today. Without a stop yet, the ways to one come first, and the Center is a line, not the page:
  // its big countdown was the Transit Center tab's answer twice, to a first visitor who's seldom there.
  // At the Center (150 m of it): its next group is the big card, not a street stop past its bays.
  const atHub = !!(app && app.geo && D.hub && distance(app.geo.lat, app.geo.lon, D.hub.lat, D.hub.lon) <= 150);
  if (atHub) parts.push(hubHero(clockNow));
  else if (heroU !== undefined) parts.push(shuttleHeroBlock(heroU, heroWhy, clockNow));
  else if (stopHero) parts.push(stopHeroBlock(heroSi, heroWhy, clockNow));
  // Thanksgiving Day and Christmas Day, the big one is the day's card (holiday.js), which says it all: no notice of it too.
  const off = String(parts[parts.length - 1]).includes('class="holcard') ? '' : offDayNotice(clockNow);
  // Trips saved on the directions page: their ways now, each from the end the rider is at, under the big one (go.js).
  // Nothing at all without one.
  const trips = tripCards(clockNow, geo);
  if (trips) parts.push(trips.html);

  const heroId = heroU !== undefined ? 'u:' + U.stops[heroU].id : heroSi !== undefined ? stop(heroSi).id : null;
  if (!atHub && heroU === undefined && heroSi !== undefined) yours.push([heroSi, heroWhy === 'Saved' ? 'saved' : 'near']);
  for (const id of sv) if (!id.startsWith('u:') && D.stopById[id] !== undefined) yours.push([D.stopById[id], 'saved']);
  const others = sv.filter(id => id !== heroId);
  if (others.length || (sv.length && app && app.editSaved)) {
    // Only when there's something beneath: one saved stop is the big one above, star and all.
    const editing = app && app.editSaved;
    parts.push(html`<div class="land-eye"><span class="savedmark">${icon('star', 13, 1.5, 'currentColor')}Saved</span><button class="btn btn-ghost edit" id="edit-saved">${editing ? 'Done' : 'Edit'}</button></div>`);
    if (editing) parts.push(html`<div class="list">${html.raw(sv.map((id, i) => editRow(id, i, sv.length)).join(''))}</div>`);
    else if (others.length) parts.push(html`<div class="list">${others.map(id => id.startsWith('u:') ? (U && U.stopById[id.slice(2)] !== undefined ? stopRowU(U.stopById[id.slice(2)]) : '') : stopRow(D.stopById[id], nextAt(D.stopById[id], 1, clockNow)[0], clockNow))}</div>`);
  }
  if (geo) {   // the stops near you, under whatever is saved: a saved stop across town mustn't hide the one you're standing at
    // Connect's and the shuttle's together, by the walk: a shuttle stop at a Connect stop's pole is that stop's row.
    const rowsC = byWalk(nearest(geo.lat, geo.lon, 24).filter(x => x.i !== heroSi && !stop(x.i).hub && !sv.includes(stop(x.i).id)), geo.lat, geo.lon);
    const rowsU = U ? nearestShuttles(geo, 6).filter(x => x.i !== heroU && !sv.includes('u:' + U.stops[x.i].id) && x.d <= 800).map(x => ({ ...x, u: true })) : [];
    const rows = [...rowsC, ...rowsU].sort((a, b) => a.mins - b.mins || a.d - b.d).slice(0, 3);
    for (const r of rows) if (!r.u) yours.push([r.i, 'near']);
    if (rows.length) parts.push(html`<div class="land-eye"><span>${heroWhy.startsWith('Nearest') ? 'Also near you' : 'Nearest to you'}</span></div><div class="list">${rows.map(({ i, d, u }) => u ? stopRowU(i, { dist: metres(d) }) : stopRow(i, nextAt(i, 1, clockNow)[0], clockNow, { point: geo }))}</div>`);
  }
  // Where to: the box on the page whichever way it opened (a stop's rider got an icon in the header, the question
  // three of the list a tap harder to find). Beside a wide screen's map, the top bar's box is this one.
  const first = !stopHero && !geo;
  // A first visit: what the app is, in a line, before the ways in (a search box and a location button said nothing of it).
  if (first) parts.push(html`<p class="land-purpose">See when the next bus comes to your stop, Connect or the Aggie Shuttle.</p>`);
  parts.push(html`<div class="ask${first ? '' : ' land-where'}">
    <form class="search" id="search" role="search"><input class="input" type="search" placeholder="${first ? 'Street, place or route' : 'Where to?'}" autocomplete="off" aria-label="Search stops, places and routes"><span class="lead">${icon('search', 22)}</span></form>
    ${first ? html`<button class="btn btn-primary btn-lg blueprint" id="near-ask" type="button">${corners()}${icon('near', 20)}Show the stops near me</button>
      <a class="btn btn-secondary btn-lg" href="#/map/me">${icon('pin', 20)}Pick a spot on the map</a>` : whereFrom(geo)}</div>`);
  parts.push(homeLine(geo, trips), hubLine(clockNow), shuttleLine(clockNow), isWide() ? '' : routesLine());   // wide, the chips below are the routes
  // And what the app does, shown rather than said: the stops with the most buses today (by the timetable's departures,
  // not by riders: there's no count of those, so not 'popular' or 'busiest'), with their next buses.
  // A newcomer may find their own there; either way the page isn't half empty on a first visit.
  if (first) { const busy = busiest(clockNow); if (busy.length) parts.push(html`<div class="land-eye"><span>Most buses today</span></div><div class="list">${busy.map(i => stopRow(i, nextAt(i, 1, clockNow)[0], clockNow))}</div>`); }
  if (isWide()) parts.push(chips(clockNow));   // beside the map, every route a tap away: the page has the room, and the map lights it
  const nt = newTimetable(clockNow);
  if (nt) parts.push(html`<div class="notice">${icon('calendar', 16)}<span>New timetable starts <b>${fmtDay(nt)}</b></span></div>`);
  parts.push(detourNotice(clockNow));
  if (sv.length) parts.push(installCard());   // off a phone, the offer waits until a rider has saved a stop: proof it's their app
  // Settings is the gear at the top on a phone (it was this line, a screen and more down: testers looked for a gear
  // first, 2026-12-25); beside a wide screen's map there's no such top, and it's here.
  parts.push(html`<div class="fine">Unofficial. Made by a rider, not by ${D.agency.brand}.${isWide() ? html` <a href="#/about">Settings &amp; about</a>` : ''}</div>`);
  const mine = yoursNotice(yours, clockNow);
  if (mine) parts.splice(yoursAt, 0, mine);
  if (off) parts.splice(offAt, 0, off);   // after `mine`, whose place is counted without it
  return { html: html`<div class="land">${html.raw(parts.join(''))}</div>`.s, mount, title: '' };
}

/** A detour or closure at one of the rider's own stops (the big card's, a saved one, one near them), at the top of the
 *  page, a line each, to the stop's page (the agency's words, and where to wait instead). Every detour went into one
 *  line at the foot of the page ('8 detours on routes…'), and one that skipped the rider's own stop was found there or
 *  not at all; that line stays, for the rest. */
function yoursNotice(yours, clockNow) {
  const seen = new Set(), lines = [];
  for (const [si, why] of yours) {
    if (seen.has(si)) continue;
    seen.add(si);
    const s = stop(si);
    if (!s.out && !stopAlerts(si, clockNow.ymd).length) continue;
    const closed = [...closedRoutes(si, clockNow.ymd)].filter(ri => s.routes.includes(ri));
    const all = s.out || (closed.length && s.routes.every(ri => closed.includes(ri)));   // out of the timetable: no bus stops
    const what = all ? `No buses stop at ${s.name}` : closed.length ? `${routeNames(closed)} ${closed.length > 1 ? 'skip' : 'skips'} ${s.name}` : `Service alert at ${s.name}`;
    lines.push(html`<a class="mine-row" href="#/stop/${s.id}"><span><b>${what}</b> <span class="muted">· ${why === 'saved' ? 'one of your stops' : 'near you'}</span></span>${icon('fwd', 18)}</a>`);
    if (lines.length === 3) break;
  }
  return lines.length ? html`<div class="callout alert land-alert mine">${icon('ban', 20)}<div class="mine-list">${lines}</div></div>`.s : '';
}

/** A day Connect doesn't run (a Sunday, a holiday), at the top of the page: why, and when the buses are back, by the
 *  first to leave the Transit Center that day (firstFromHub, the time the map's own line gives). Home said nothing of it:
 *  its times were tomorrow's, a small word beside each. The next day is 'tomorrow', as the
 *  lines under it say. Not beside Connect's own notice that it's closed that day. */
function offDayNotice(clockNow) {
  const ymd = clockNow.ymd;
  if (agencyRuns(ymd) || saidClosed(ymd)) return '';
  const back = nextServiceDay(clockNow), first = back && firstFromHub(back), away = back ? dayDiff(ymd, back) : 0;
  const day = away === 1 ? 'tomorrow' : away < 7 ? back && dayName(back) : fmtDay(back, true);
  const when = back ? ` Buses are back ${day}${first ? ` at ${clockText(first.min)}` : ''}.` : '';
  return html`<div class="callout alert land-alert offday">${icon('moon', 20)}<div><b>No buses today</b><div class="sub">${offDayWords(ymd)}${when}</div></div></div>`;
}
/** Whether one of Connect's own notices up today says it's closed on the day: it names the day, by its date or its
 *  holiday's name, and says closed or no buses. One only naming the date (a survey's last day) doesn't. */
function saidClosed(ymd) {
  const plain = s => s.replace(/’/g, "'"), name = plain(holidayOn(ymd)), [, date, month] = fmtDay(ymd).split(' ');
  const names = new RegExp(`${name ? name + '|' : ''}\\b${month}[a-z]*\\.? ${date}(?!\\d)|\\b0?${+ymd.slice(4, 6)}/0?${date}(?!\\d)`, 'i');
  return systemAlerts(ymd).some(a => { const t = plain(a.title + ' ' + a.text);
    return (a.names === ymd || names.test(t)) && /\bclos(ed|ure|ing)\b|\bno (bus|buses|service)\b|(\bnot|n't) (run|be running|operat)/i.test(t); });
}

/** A day Connect ends early (Christmas Eve: D.short), from ten days before it through its night: when the last buses
 *  leave (the Transit Center's last departures in that day's timetable), and the day off after it, if it's one. It was
 *  said only on that day's heading in a stop's list (Aaron, 14 Dec 2026: 'close enough to christmas to put a banner or
 *  warning on the landing page'). Beside Connect's own notice too, unless that gives the hour: its Christmas one says
 *  only 'shutting down early'. Not on a day off: that day's own box is enough. */
function shortDayNotice(clockNow) {
  if (!agencyRuns(clockNow.ymd)) return '';
  const ymd = Array.from({ length: 11 }, (_, k) => dayFrom(clockNow.ymd, k).ymd).find(d => D.short && D.short[d]);
  if (!ymd) return '';
  const { name, end } = D.short[ymd], [dow, date, month] = fmtDay(ymd).split(' '), plain = s => s.replace(/’/g, "'");
  const says = new RegExp(`${plain(name)}|\\b${month}[a-z]*\\.? ${date}(?!\\d)|\\b0?${+ymd.slice(4, 6)}/0?${date}(?!\\d)`, 'i');
  if (systemAlerts(clockNow.ymd).some(a => { const t = plain(a.title + ' ' + a.text); return (a.names === ymd || says.test(t)) && /\b\d{1,2}(:\d\d)? ?[ap]\.?m\b/i.test(t); })) return '';
  const last = Math.max(...[...servicesOn(ymd)].flatMap(sid => D.hub.pulse[sid] || []));
  if (!isFinite(last)) return '';
  const tonight = ymd === clockNow.ymd, done = tonight && clockNow.min > end + 30;   // the last of them in by then (tools/reduce.py)
  const off = holidayOn(dayFrom(ymd, 1).ymd);
  // Whose buses, and from where (a cold reader, 14 Dec 2026): the shuttle's line below may say it's running till 10 PM, and
  // 'leave around 6:30' across town read as the rider's own stop.
  const title = `${D.agency.brand} buses ${done ? 'ended early tonight' : tonight ? 'end early tonight' : `end early ${name}`}`;
  const leave = done ? '' : `${tonight ? 'The' : `${dow} ${month} ${date}, the`} last buses ${tonight && clockNow.min > last ? 'left' : 'leave'} the ${D.hub.name} around ${clockText(last)}.`;
  const next = off ? `No buses ${tonight ? 'tomorrow, ' : ''}${off}.` : '';
  return html`<div class="callout alert land-alert shortday">${icon('calendar', 20)}<div><b>${title}</b><div class="sub">${[leave, next].filter(Boolean).join(' ')}</div></div></div>`;
}

/** A route named in words (a season's, the Pumpkin Walk), beside its badge on the grid's whole row: when it runs, from
 *  the timetable at its first stop. Before tonight's first, its hours ('Tonight 6–10 PM'); while it runs, the next one
 *  and till when ('Next in 4 min · till 10 PM'); after, or on a day without, the next day it runs and its hours. */
function wordedWhen(ri, clockNow) {
  const dirs = Object.keys(D.routes[ri].stops || {}), si = dirs.length ? routeOrder(ri, dirs[0])[0] : undefined;
  if (si === undefined) return '';
  const on = ymd => timesOn(si, ymd).filter(t => t.r === ri && !t.prov).map(t => t.min);
  const span = ms => { const a = clock(Math.min(...ms)), b = clock(Math.max(...ms)), h = c => c.h.replace(':00', '');
    return a.ap === b.ap ? `${h(a)}–${h(b)}${b.ap ? ' ' + b.ap : ''}` : `${h(a)} ${a.ap}–${h(b)} ${b.ap}`; };
  const today = on(clockNow.ymd), first = today.length ? Math.min(...today) : null, last = today.length ? Math.max(...today) : null;
  if (first !== null && clockNow.min < first) return `${first >= 17 * 60 ? 'Tonight' : 'Today'} ${span(today)}`;
  const n = nextAt(si, 1, clockNow, 8, t => t.r === ri)[0];
  if (!n) return '';
  if (first !== null && n.day === 0 && clockNow.min <= last) {
    const m = minsTo(n, clockNow);
    return `Next ${isDue(n, clockNow) ? 'now' : m <= 30 ? 'in ' + m + ' min' : 'at ' + clockText(n.min)} · till ${clock(last).h.replace(':00', '')}${clock(last).ap ? ' ' + clock(last).ap : ''}`;
  }
  return `${n.day === 1 ? 'Tomorrow' : dayName(n.ymd)} ${span(on(n.ymd))}`;
}

/** Every route as a chip: Connect's badges, then the shuttle's in their own colours. Each lights its route on the map. */
function chips(clockNow) {
  // A route named in words, not a number (the Pumpkin Walk, a season's), the width of the grid: its badge is wider than
  // a tile (it spilled out of one), and a route like that is worth seeing. Not another operator's: its badge is its
  // initials ('PRT'), a tile's as any.
  // Route 16 one tile (its halves, 16 AM and PM, one route), the Preston commuter's after it: fifteen, three rows of five.
  const connect = routeList().list.map(i => { const r = D.routes[i], worded = !/\d/.test(r.short) && r.short.length > 2 && !r.op;
    // The Pumpkin Walk's tile opens its own page (its tab), not its route's.
    const href = i === pumpkinRoute() ? '#/pumpkin' : routeHref(i);
    return html`<a href="${href}"${worded ? html.raw(' class="wide"') : ''} aria-label="${routeName(i, false)}">${badge(i, 36)}${worded ? html`<span class="rt-when">${wordedWhen(i, clockNow)}</span>` : ''}</a>`; });
  const campus = U ? U.routes.map((r, ri) => r.stops.length ? html`<a href="#/usu/route/${r.id}" aria-label="${r.name}">${chip(ri, 36)}</a>` : '') : [];
  return html`<div class="land-eye"><span>Routes</span></div><div class="routes">${connect}</div>${campus.some(Boolean) ? html`<div class="land-eye"><span>Aggie Shuttle</span></div><div class="routes campus">${campus}</div>` : ''}`;
}

/** The giant time: hours, the two accent squares of the colon, minutes, and AM or PM small. */
function giant(min, est = false, pre = '') {
  const c = clock(min), [hh, mm] = c.h.split(':');
  return html`<div class="giant${est ? ' est' : ''}${hh.length > 1 && c.ap ? ' long' : ''}" aria-label="${pre ? 'About ' : ''}${clockText(min)}">${pre ? html`<span class="about" aria-hidden="true">${pre}</span>` : ''}<span>${hh}</span><span class="colon"><i></i><i></i></span><span>${mm}</span>${c.ap ? html`<span class="ap">${c.ap}</span>` : ''}</div>`;   // AM or PM, lest Monday's 6:30 read as tonight's
}

/** Shuttle stops nearest a point that aren't a Connect stop's pole (that stop stands for them), by the walk. */
function nearestShuttles(g, n = 4) {
  if (!U) return [];
  return U.stops.map((s, i) => ({ i, s, d: distance(g.lat, g.lon, s.lat, s.lon) })).filter(x => x.s.routes.length && !U.shared[x.i])
    .sort((a, b) => a.d - b.d).slice(0, n * 2).map(x => ({ i: x.i, d: x.d, mins: walkMins(g.lat, g.lon, x.s.lat, x.s.lon, x.d) }))
    .sort((a, b) => a.mins - b.mins || a.d - b.d).slice(0, n);
}
const nearestShuttle = g => nearestShuttles(g, 1)[0] || null;

/** The big one for a shuttle stop: no timetable, so the minutes till the nearest bus on any of its loops, estimated
 *  from where it is, and the next after it. With no bus out, the hours instead. */
function shuttleHeroBlock(si, why, clockNow) {
  const s = U.stops[si], rows = board(si).filter(r => r.est), stale = isStale();
  const g = window.__app && window.__app.geo;
  const mine = saved().includes('u:' + s.id);
  const way = g ? html`${html.raw(pointerMark(s.lat, s.lon, g, true))} · ` : '';
  const tag = rows.length ? liveTag(stale ? 'Last seen ' + lastSeen() : 'Estimated') : '';
  const eye = html`<div class="eye"><span class="eyebrow${mine ? ' savedmark' : ''}">${mine ? icon('star', 12, 1.5, 'currentColor') : ''}${why} · ${way}Shuttle</span>${tag}</div>`;
  if (!rows.length) return html`<div class="hero">${eye}<a class="hero-main" href="#/usu/${s.id}"><span class="stopname">${s.name}</span><div class="hero-none">${hasData() ? 'No shuttles on the road' : 'Looking for shuttles…'}${hasData() ? html`<span class="sub">${hoursWords()}</span>` : ''}</div></a></div>`;
  const [first, then] = rows, e = first.est, r = U.routes[first.ri];
  const big = e.here ? html`<div class="giant count est"><span>HERE</span></div>` : html`<div class="giant count est"><span>${e.min}</span><span class="unit">MIN</span></div>`;
  const away = e.here ? 'at the stop' : e.stops === null ? metres(e.d) + ' away' : e.stops + (e.stops === 1 ? ' stop' : ' stops') + ' away';
  return html`<div class="hero">${eye}<a class="hero-main" href="#/usu/${s.id}"><span class="stopname">${s.name}</span>${big}
    <div class="who">${chip(first.ri, 44)}<div class="mid"><span class="dest">${r.name}</span><span class="sub">${away}</span></div></div>
    ${then ? html`<div class="then"><span class="eyebrow muted">Then</span><span class="t t-26">${chip(then.ri, 26)} ${then.est.here ? 'here' : then.est.min + ' min'}</span></div>` : ''}</a></div>`;
}

function stopHeroBlock(si, why, clockNow) {
  const s = stop(si);
  const next = nextAt(si, 3, clockNow);
  // How far and which way, whenever there's a fix (it costs nothing: the phone's compass and the following
  // of the rider's steps only start on a tap). The arrow points as on a north-up map until then.
  const g = window.__app && window.__app.geo;
  const mine = saved().includes(s.id);   // a saved stop keeps its star, nearest or not
  const way = g ? html`${html.raw(pointerMark(s.lat, s.lon, g, true))} · ` : '';
  // Thanksgiving Day and Christmas Day, no bus here today: the day's card (holiday.js) in the time's place, as on the
  // stop's own page, back at this stop's first bus (Aaron, Christmas 2026: 'worth replacing the time on the landing page').
  const card = next[0] && next[0].day === 0 ? '' : dayCard(clockNow, offDayWords(clockNow.ymd), next[0], 'first bus');
  const eye = html`<div class="eye"><span class="eyebrow${mine ? ' savedmark' : ''}">${mine ? icon('star', 12, 1.5, 'currentColor') : ''}${why} · ${way}Stop ${stopNo(s) || s.id}</span>${card ? '' : next[0] && next[0].live ? liveMark(liveWord(next[0])) : sched(next[0])}</div>`;
  if (card) return html`<div class="hero">${eye}<a class="hero-main" href="#/stop/${s.id}"><span class="stopname">${s.name}</span>${card}</a></div>`;
  if (!next.length) {
    const resume = nextServiceDay(clockNow);
    return html`<div class="hero">${eye}<a class="hero-main" href="#/stop/${s.id}"><span class="stopname">${s.name}</span><div class="hero-none">Nothing scheduled${resume && resume !== clockNow.ymd ? html`<span class="sub">Buses resume ${fmtDay(resume, true)}</span>` : ''}</div></a></div>`;
  }
  const first = next[0];
  const left = first.day === 0 ? minsTo(first, clockNow) : null;   // due ('NOW') from its minute's start: time.js
  const arrival = loopArrival(first);   // a loop spacing its buses: minutes out, never a clock time
  const countdown = left !== null && (left <= 10 || arrival);
  const big = countdown
    ? html`<div class="giant count${first.live ? ' est' : ''}"><span>${left <= 0 ? 'NOW' : left}</span>${left > 0 ? html`<span class="unit">MIN</span>` : ''}</div>`
    : giant(first.min, !!first.live, first.live ? '' : about(first.r, first.si));
  // Moved by the feed, the timetable's time stands crossed out, labelled, above the estimate's side.
  const val = arrival ? '' : countdown ? time(first.min, 34, !!first.live, first.live ? '' : about(first.r, first.si)) : first.day === 0 ? html`<span class="rt">${relative(first, clockNow)}</span>` : '';
  const sideVal = val && moved(first) ? html`<span class="side">${wasLine(first)}${val}</span>` : val;
  const quiet = first.day > 1 ? quietWords(clockNow.ymd, first.ymd) : '';   // 'Monday · no buses Sunday'
  const dayWord = first.day === 0 ? '' : first.day === 1 ? 'Tomorrow' : dayName(first.ymd) + (quiet ? ' · ' + quiet : '');
  const then = next.slice(1, 2);   // one, so a moved time and its estimate have room
  // Escaped like every other place it's shown: the feed's headsign, its route's description or a place's name from
  // OpenStreetMap, none of them markup (a name with a tag in it was put on the page as one).
  const dest = String(headsign(first)), long = routeName(first.r, false);   // 'Route 16', either half
  // Whose bus it is, its badge before the time, as the shuttle's has its chip: at a stop of several routes the one after
  // is often another's, and the time alone read as the big one's route again.
  const thenRow = then.length ? html`<div class="then"><span class="eyebrow muted">Then</span>${then.map(t => html`<span class="t t-26">${badge(t.r, 24)} ${when(t, 26)}${t.day !== first.day ? html`<small class="day">${t.day === 1 ? 'tomorrow' : dayName(t.ymd, true)}</small>` : ''}</span>`)}</div>` : '';
  const top = html`<span class="stopname">${s.name}</span>${big}
    <div class="who">${badge(first.r, 44)}<div class="mid"><span class="dest">${dest}</span>${dayWord || dest !== long ? html`<span class="sub">${[dayWord, dest !== long ? long : ''].filter(Boolean).join(' · ')}</span>` : ''}${lastTag(first)}</div>${sideVal}</div>`;
  // Its bus on the way, under the route it's on: a link of its own to the route's line, so the stop's link stops above it.
  const line = comingLine(si, first, clockNow);
  if (!line) return html`<div class="hero">${eye}<a class="hero-main" href="#/stop/${s.id}">${top}${thenRow}</a></div>`;
  return html`<div class="hero">${eye}<a class="hero-main" href="#/stop/${s.id}">${top}</a>${line}${thenRow ? html`<a class="hero-then" href="#/stop/${s.id}">${thenRow}</a>` : ''}</div>`;
}

/** A route's colour as the map and a route's line draw it (map.js lineInk): lifted on the dark theme, sunk on the light. */
let lightOf = null;
function lineInk(ri) {
  const r = D.routes[ri];
  if (document.documentElement.dataset.theme === 'dark') return '#' + (r.dcolor || liftHex(r.color));
  lightOf ??= lightInks(D.routes.map(x => ({ color: x.color })));
  return lightOf.get(r.color.toUpperCase()) || '#' + r.color;
}
/** The big stop's next bus on its way, drawn as a route's page draws its line (map.js routeSheet): the rail in the
 *  route's colour, the bus a dot on it, or the ring of the stop it's at filled, a ring for each stop it has still to
 *  call at, and this stop at the foot. How far off it is, in stops and on the clock, and that it's coming. Only while
 *  the feed has a bus on the trip short of here: without one, the big time is the answer, and the line isn't drawn.
 *  The stops between the bus's next and this one folded past one, so it's four rows at most; a tap opens the route's
 *  line at this stop. */
function comingLine(si, first, clockNow) {
  if (!first || first.day !== 0 || first.trip === undefined) return '';
  const sa = stopsAway({ ...first, si }, clockNow);   // null with the feed quiet, or no bus on the trip short of here
  if (!sa || sa.prev) return '';   // its bus on the run before: the big stop's own words say it
  const { bus: b, j, k, at, away } = sa, st = tripStops(first.trip);   // at its stop: that ring is its dot
  // The stops on its way here it calls at, as its card lists them: not one Connect's notice closes to its route (the
  // feed, knowing no detours, still predicts it), unless the bus is at it.
  const ahead = [];
  for (let i = j; i < k; i++) if ((i === j && at) || !closedRoutes(st[i][1], clockNow.ymd).has(first.r)) ahead.push(i);
  const words = away === 0 ? 'here' : `${away} ${away === 1 ? 'stop' : 'stops'} away`;
  // Each stop's call on this trip with the feed's word on it, as the stop's own row has it.
  const call = i => lively({ min: st[i][0], r: first.r, h: first.h, dir: first.dir, si: st[i][1], trip: first.trip, day: 0, ymd: first.ymd });
  const row = (i, mine = false) => {
    const t = mine ? null : call(i), ring = i === j && at;
    // The feed's minute alone, in its blue: the timetable's, struck above it, is the big time's to say. This stop's is
    // the big time itself, said twice above: its ring and name end the line at the rider, no third time.
    const tm = mine ? '' : t.gone ? '—' : loopArrival(t) ? minsOut(t, 17, clockNow) : time(t.min, 17, !!t.live, t.live ? '' : about(t.r, t.si));
    return html`<div class="croute${mine ? ' here' : ''}"><i class="c-ring${ring ? ' on' : ''}"></i><span class="c-t">${tm}</span><span class="c-n">${mine ? stop(si).name : heardName(st[i][1]).name}</span></div>`;
  };
  // Its words without a Live of their own: the eye above says Live or Estimated, and the line is only drawn live.
  const rows = [html`<div class="busrow${at ? ' at' : ''}"><i></i><span>Bus ${b.label} · ${words}</span></div>`];
  if (ahead.length) {
    rows.push(row(ahead[0]));
    const between = ahead.length - 1;
    if (between === 1) rows.push(row(ahead[1]));
    else if (between > 1) rows.push(html`<div class="rs-foldsum"><span>${between} stops</span></div>`);
  }
  rows.push(row(k, true));
  // To the route's line, landing on this stop, in the way the bus is going (ui.js routeBadgeLink).
  const r = D.routes[first.r], dirs = Object.keys(r.stops || {});
  const d = first.dir !== undefined && routeOrder(first.r, String(first.dir)).includes(si) ? String(first.dir) : dirs.find(x => routeOrder(first.r, x).includes(si)) ?? dirs[0] ?? '0';
  return html`<a class="list rs-list line homeline" href="#/map/route/${encodeURIComponent(r.short)}/${d}/${stop(si).id}" style="--rc:${lineInk(first.r)}">${rows}</a>`;
}

/** The stops with the most departures on the day (from the timetable, nothing picked by hand): not the Center's bays,
 *  which have their line, and each at least 800 m from those before it, so they're places across the town and not
 *  one stretch of Main Street three times over (a pair across the road goes with it). Worked out once a day. */
let busyFor = null, busyList = [];
function busiest(clockNow, n = 4) {
  if (busyFor === clockNow.ymd) return busyList;
  const counts = D.stops.map((s, i) => [i, s.hub ? 0 : timesOn(i, clockNow.ymd).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const out = [], taken = new Set();
  for (const [i] of counts) {
    const s = stop(i);
    if (taken.has(i) || out.some(j => distance(s.lat, s.lon, stop(j).lat, stop(j).lon) < 800)) continue;
    out.push(i); taken.add(i);
    if (s.twin) taken.add(s.twin[0]);
    if (out.length >= n) break;
  }
  busyFor = clockNow.ymd; busyList = out;
  return out;
}
/** 'Take me home': with a Home saved, directions there from where the rider is, in a tap; not when they're there. */
/** Where the stops are sorted from, a tap from any home page: the rider's location, or a spot picked on the map (a
 *  desk, a tablet with no GPS). Picking was only in the sheet that asks for location, seen once. */
function whereFrom(geo) {
  if (geo && !geo.picked) return '';   // located: the top's button turns it off
  return geo ? html`<div class="land-near">${icon('pin', 16)}<span>Near the spot you picked</span><span aria-hidden="true">·</span><a href="#/map/me">Change</a><span aria-hidden="true">·</span><button type="button" class="land-link" id="near-live">Use my location</button></div>`
    : html`<div class="land-near"><button type="button" class="land-link" id="near-live">${icon('near', 16)}Use my location</button><span aria-hidden="true">·</span><a href="#/map/me">${icon('pin', 16)}Pick a spot on the map</a></div>`;
}
function homeLine(geo, trips) {
  const h = placeNamed('Home');
  if (!h || (geo && distance(geo.lat, geo.lon, h.lat, h.lon) < 300)) return '';
  if (trips && trips.to.some(p => distance(p.lat, p.lon, h.lat, h.lon) <= 150)) return '';   // a saved trip from where you are shows the way home already
  return html`<a class="land-hub land-home" href="#/go/${spotKey(h.lat, h.lon, 'Home')}">${icon('house', 18)}<span class="col"><span>Take me home</span>${h.label ? html`<span class="sub">${h.label}</span>` : ''}</span>${icon('fwd', 18)}</a>`;
}
/** The Transit Center as a line: when the next group leaves and how soon, its tab a tap away. It was a framed card
 *  with a 42 px time, between the rider's stop and the stops beside it. Where that group is its day's first (tonight for
 *  tomorrow, a Sunday, before dawn), the buses that leave ahead of it are the answer instead: it said 'Routes 11, 12 and
 *  15 leave at 5:30 AM · tomorrow', and the 12 and 15 leave at 5:00. */
function hubLine(clockNow) {
  const g = nextPulse(1, clockNow)[0];
  if (!g) return '';
  const opens = nextPulse(1, { ...clockNow, ymd: g.ymd, min: 0 })[0].min === g.min;
  const early = opens ? firstFromHub(g.ymd, min => min < g.min && !isGone({ min, day: g.day }, clockNow)) : null;
  const p = early ? { ...g, min: early.min } : g;
  const soon = p.day === 0 ? relative(p, clockNow) : p.day === 1 ? 'tomorrow' : dayName(p.ymd);
  // A small group at the day's ends by its routes, as the board says it: 'Routes 1, 5, 7 and 8 leave at 6:30 PM'.
  const group = early ? early.ris : pulseGroup(p), who = early ? routeNames(group).replace(/^t/, 'T') : group.length && group.length * 2 < (D.hub.pulseRoutes || []).length ? routeNames(group) : (D.hub.pulseName || 'All routes').replace(/\s+leave$/, '');
  return html`<a class="land-hub" href="#/hub">${icon('hub', 18)}<span class="col"><span>${D.hub.name}</span><span class="sub">${who} ${early && oneEach(group).length === 1 ? 'leaves' : 'leave'} at <b>${clockText(p.min)}</b> · ${soon}</span></span>${icon('fwd', 18)}</a>`;
}

/** Every route as a line under the shuttle's: their colours, and the list a tap away. On a phone the routes were only
 *  to be had by typing 'routes'; a wide screen has them as chips. */
function routesLine() {
  const dots = D.routes.filter(r => !/\s(AM|PM)$/.test(r.short) || /\sAM$/.test(r.short)).slice(0, 9).map(r => html`<i style="background:#${esc(r.color)}"></i>`);
  return html`<a class="land-hub land-usu" href="#/routes"><span class="udots" aria-hidden="true">${dots}</span><span class="col"><span>Routes</span><span class="sub">Stops and times for every route</span></span>${icon('fwd', 18)}</a>`;
}
/** The Aggie Shuttle as a line under the Center's, so a rider knows it's here too: its loops' colours, and whether
 *  it's running. To the map, on campus with its loops drawn. Its hours are by the day of the week, and nothing says
 *  whether it keeps Connect's holidays: on a weekday Connect doesn't run (Christmas Day, 'running until 10 PM'), what it
 *  is and no more. */
function shuttleLine(clockNow) {
  if (!U || !U.routes.some(r => r.stops.length)) return '';
  const dots = U.routes.filter(r => r.stops.length).map(r => html`<i style="background:${esc(r.color)}"></i>`);
  const n = live.buses.length && !isStale() && !offHours() ? live.buses.length : 0;   // out of hours, a bus reporting may be parked
  const holiday = !agencyRuns(clockNow.ymd) && dayFrom(clockNow.ymd).dow % 6 !== 0;
  const w = holiday ? '' : [n ? `${n} ${n === 1 ? 'bus' : 'buses'} out` : '', shuttleWords(clockNow)].filter(Boolean).join(' · ');
  return html`<a class="land-hub land-usu" href="#/map/usu"><span class="udots" aria-hidden="true">${dots}</span><span class="col"><span>Aggie Shuttle</span><span class="sub">${w || 'USU’s campus loops'}</span></span>${icon('fwd', 18)}</a>`;
}

// ---- search, on its own page
let searchFull = null, fillLaterFor = null;   // the search last shown with its next buses; the one waiting for them
function searchPage(q, clockNow, app, pick = null) {
  const parts = [];
  // Picking one end for directions: every stop in the results leads to the journey from it (or to it), not its page.
  parts.push(html`<div class="titlebar m-only"><span class="wordmark">Cache Rider</span><button class="btn btn-secondary" id="near">${icon('near', 20)}Near me${app && app.geo ? html.raw(' <span class="muted">· on</span>') : ''}</button></div>`);
  if (pick) parts.push(html`<div class="notice pickfrom">${icon('route', 16)}<span>${pick.to ? 'Where will you start from?' : 'Where to?'} A stop, a place or an address. ${pick.to ? 'Going to' : 'Setting off from'} <b>${pick.name}</b></span></div>`);
  parts.push(html`<div class="pad"><form class="search" id="search" role="search" data-for="${pick && pick.to || ''}" data-from="${pick && pick.from || ''}"><input class="input" type="search" placeholder="${pick ? 'Stop, place or address' : 'Street, place or route, e.g. 500 North'}" value="${q}" autocomplete="off" aria-label="Search stops, places and routes"><span class="lead">${icon('search', 22)}</span></form></div>`);
  // Or on the map: a stop tapped, or any spot. Up top, beside the box, as the other way of saying where.
  if (pick) {
    const key = k => { const sp = spotOf(k); return sp ? spotKey(sp.lat, sp.lon, sp.label) : k; };
    parts.push(html`<div class="pad pickmap"><a class="btn btn-secondary btn-lg btn-block" href="${pick.to ? '#/map/from/' + key(pick.to) : '#/map/to/' + key(pick.from)}">${icon('map', 20)}${pick.to ? 'Pick the start on the map' : 'Pick where to on the map'}</a></div>`);
  }
  if (q) {
    // A new search's matches at once, as it's typed; their next buses the moment after (and in full on any redraw after).
    const later = q !== searchFull;
    if (later) requestAnimationFrame(() => setTimeout(() => { const el = document.getElementById('side'); if (el && fillLaterFor === q) { searchFull = q; fillLater(el); } }, 0));
    fillLaterFor = q;
    parts.push(results(q, clockNow, pick, later));
    return { html: parts.join(''), mount, title: 'Search' };
  }
  // Saved places, before a word is typed: directions there (or, picking an end, that end) in a tap.
  parts.push(html.raw(placeRows('', pick)));
  if (app && app.geo) parts.push(nearestSection(app.geo, clockNow));
  const rec = recent();
  if (rec.length) parts.push(html`<div class="section">${icon('history', 16)}Recent on this device</div><div class="list">${rec.map(id => stopRow(D.stopById[id], nextAt(D.stopById[id], 1, clockNow)[0], clockNow))}</div>`);
  parts.push(html`<div class="fine">Unofficial. Made by a rider, not by ${D.agency.brand}. <a href="#/about">Settings &amp; about</a></div>`);
  return { html: parts.join(''), mount, title: 'Search' };
}

let focusNext = false;   // arriving from the home page's box: the search's own box focused
function mount(el, app) {
  window.__app = app;
  wirePointers(el, app);
  if (el.querySelector('.hubhero')) hubMount(el);   // the Center's countdown, by the second, as on its board
  const form = el.querySelector('#search');
  // Choosing one end of a journey: the stops listed lead to the journey from (or to) each.
  const pick = form && pickOf(form.dataset.for, form.dataset.from);
  if (pick) forPick(el, pick);
  // The home page's wide box, on a phone or a tablet, is a door, not a field: a tap into it is search, its box at the
  // top, focused, carrying anything typed, so the keyboard never covers it. The tap's own focus raises the keyboard
  // and the search's box takes the focus over in the same redraw, so the keyboard stays up. Beside the map (expanded)
  // it's a field as ever.
  const door = form && form.closest('.ask') && !isWide() ? form.querySelector('input') : null;
  if (door) { door.onfocus = () => { focusNext = true; const q = door.value.trim(); location.hash = '#/search' + (q ? '?q=' + encodeURIComponent(q) : ''); }; }
  else if (form) {
    const input = form.querySelector('input');
    form.onsubmit = e => { e.preventDefault(); go(input.value); };
    let t;
    input.oninput = () => { clearTimeout(t); const was = location.hash; t = setTimeout(() => { if (location.hash === was) go(input.value, true); }, 250); };   // not after a result's tapped
    // Focused at its end on arriving; not again on the minute's and the feed's redraws while it's being typed in, which
    // put the caret back at the end every few seconds.
    if ((input.value || focusNext) && document.activeElement !== input) { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); }
    focusNext = false;
  }
  for (const near of el.querySelectorAll('#near, #near-ask')) near.onclick = () => app.geo ? nearOff() : nearMe();
  const testShut = el.querySelector('[data-act=test-shut]');
  if (testShut) testShut.onclick = () => { shutTestInvite(); testShut.closest('.testline').remove(); };
  const live = el.querySelector('#near-live');   // a spot picked: the phone's own fix asked for, in its place
  if (live) live.onclick = () => nearMe(null, !!(app.geo && app.geo.picked));
  wireInstall(el);
  const edit = el.querySelector('#edit-saved');
  if (edit) edit.onclick = () => { app.editSaved = !app.editSaved; window.dispatchEvent(new HashChangeEvent('hashchange')); };
  el.querySelectorAll('[data-move]').forEach(b => b.onclick = () => {
    const ids = saved(), i = ids.indexOf(b.dataset.id), j = i + (+b.dataset.move);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; setSaved(ids);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  el.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    setSaved(saved().filter(x => x !== b.dataset.remove));
    if (!saved().length) app.editSaved = false;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  el.querySelectorAll('[data-q]').forEach(a => a.onclick = e => { e.preventDefault(); go(a.dataset.q); });
}
function go(q, live = false) {
  q = q.trim();
  const form = document.getElementById('search'), pick = !form ? '' : form.dataset.for ? '&for=' + encodeURIComponent(form.dataset.for) : form.dataset.from ? '&from=' + encodeURIComponent(form.dataset.from) : '';
  const target = q ? '#/search?q=' + encodeURIComponent(q) + pick : pick ? '#/search?' + pick.slice(1) : '#/';
  if (location.hash === target) return;
  if (live) history.replaceState(history.state, '', target); else location.hash = target;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  if (live) { const i = document.querySelector('#search input'); if (i) { i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length); } }
}

function nearestSection(geo, clockNow) {
  const near = byWalk(nearest(geo.lat, geo.lon, 16), geo.lat, geo.lon).slice(0, 12);
  const parts = [html`<div class="section">${icon('near', 16)}Nearest to you</div>`];
  const shown = new Set();
  let hubDone = false, count = 0;
  const rows = [];
  for (const { i, d } of near) {
    if (shown.has(i)) continue;
    const s = stop(i);
    if (s.hub) {
      if (hubDone) continue;
      hubDone = true;
      rows.push(html`<a class="stoprow" href="#/hub"><div class="mid"><span class="name">${D.hub.name}</span><span class="dist">${metres(d)} away · every route</span>${badges(D.routes.map((_, ri) => ri).filter(ri => D.hub.bays.some(b => b.routes.includes(ri))), 24)}</div><div class="end"><span class="muted">${icon('fwd', 20)}</span></div></a>`);
    } else if (s.twin && !shown.has(s.twin[0])) {
      const [ti, td] = s.twin;
      shown.add(ti);
      const a = side(i) || 'This side', b = side(ti) || 'Across the road';
      const street = commonStreet(s.name, stop(ti).name);
      rows.push(html`<div class="notice"><span>Twin stops${street ? ' · across ' + street + ' from each other' : ''} · ${metres(d)} away</span></div>`);
      rows.push(stopRow(i, nextAt(i, 1, clockNow)[0], clockNow, { dist: a === 'This side' ? 'Nearer side' : a + ' side' }));
      rows.push(stopRow(ti, nextAt(ti, 1, clockNow)[0], clockNow, { dist: (b === 'Across the road' ? b : b + ' side · across the road') }));
    } else {
      rows.push(stopRow(i, nextAt(i, 1, clockNow)[0], clockNow, { dist: metres(d) }));
    }
    shown.add(i);
    if (++count >= 5) break;
  }
  parts.push(html`<div class="list">${html.raw(rows.join(''))}</div>`);
  return parts.join('');
}
function commonStreet(a, b) {
  const wa = a.split(' ').slice(1), wb = b.split(' ').slice(1);
  const common = wa.filter(w => wb.includes(w));
  return common.length >= 2 ? common.join(' ') : '';
}

function editRow(id, i, n) {
  const campus = id.startsWith('u:') ? U.stops[U.stopById[id.slice(2)]] : null;
  const s = campus || stop(D.stopById[id]);
  if (!s) return '';
  const town = !campus && s.town && s.town !== 'Logan' ? `<span class="town">, ${esc(s.town)}</span>` : '';
  const marks = campus ? `<div class="badges wide">${s.routes.map(ri => chip(ri, 24).s).join('')}</div>` : badges(s.routes, 24).s;
  return `<div class="stoprow editrow"><div class="mid"><span class="name">${esc(s.name)}${town}</span>${marks}</div>
    <div class="end row-actions">
      <button class="btn btn-secondary btn-icon" data-move="-1" data-id="${esc(id)}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('up', 18).s}</button>
      <button class="btn btn-secondary btn-icon" data-move="1" data-id="${esc(id)}" aria-label="Move down" ${i === n - 1 ? 'disabled' : ''}>${icon('chevDown', 18).s}</button>
      <button class="btn btn-secondary btn-icon" data-remove="${esc(id)}" aria-label="Remove">${icon('close', 18).s}</button>
    </div></div>`;
}
