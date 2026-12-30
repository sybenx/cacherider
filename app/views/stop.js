// The stop page, by time: what's next, then the rest of the day. Its states:
// after the last bus, no service today, and a stop nothing calls at today.
import { D, stopNo, stopIndex, stop, nextAt, timed, keptOn, today, newTimetable, timesChange, nextServiceDay, remember, isSaved, toggleSaved, stopAlerts, closedRoutes, dayAlert, quietWords, offDayWords, dayShape, alertsUntil, poolAt, POOL, A, distance, bearing, compassWord, PIN } from '../data.js';
import { relative, fmtDay, dayName, clockText, clockShort, dayFrom, isGone, minsTo } from '../time.js';
import { about, routeNames, routeName, html, icon, corners, depRow, cancelledRow, routeLinks, headsign, lively, lastLine, sidesRow, travel, quarter, replaceTo, oneEach, keptDay, daysOffNote } from '../ui.js';
import { cancelledAt } from '../rt.js';
import { shareButton, siteLink } from '../share.js';
import { U, chips, liveTag } from '../usu.js';
import { metres as m2 } from '../time.js';
import { app } from '../main.js';
import { restOfDay, runSheet, wireSheet, sheetRun } from './stopwide.js';

import { dayCard } from '../holiday.js';
import { wirePointers, pointerDial } from '../pointer.js';

export function render({ id, full, run, on }, clockNow) {
  const si = stopIndex(id);
  if (si === undefined) return { html: html`<div class="backbar"><a class="btn btn-ghost" href="#/">${icon('back', 22)}Stops</a></div><div class="empty"><h2>No such stop</h2><p>Stop ${id} isn't in the current timetable.</p></div>`, title: 'Stop' };
  const s = stop(si);
  remember(s.id);
  const parts = [];
  const sv = isSaved(s.id);
  // Back to the page before when it's the app's own (each entry knows it, main.js), else home: opened from a search or
  // a link in a chat, the tab's history went on past the app, and Back left it.
  parts.push(html`<div class="backbar"><a class="btn btn-ghost" href="#/" onclick="if(history.state&&history.state.prev){history.back();return false}">${icon('back', 22)}Back</a>
    ${shareButton({ url: siteLink('stop/' + s.id), title: s.name, lines: [`Stop ${stopNo(s) || s.id}${s.town && s.town !== 'Logan' ? ' · ' + s.town : ''}`, 'Next buses, with live times'] })}
    <button class="btn btn-ghost save" id="save" aria-pressed="${sv ? 'true' : 'false'}" data-id="${s.id}">${icon('star', 22, 1.5, sv ? 'currentColor' : 'none')}${sv ? 'Saved' : 'Save'}</button></div>`);
  // Under the name, in plain words: the landmark the bus announces first, the town where it isn't Logan, and the
  // stop's number (what a rider quotes on the phone). Which side of the road is the two buttons' to say where there's
  // a stop across it; where there isn't, the way its buses run here, in the buttons' word ('Eastbound', not the
  // feed's 'Inbound side').
  const q = s.twin ? null : quarter(travel(si)), sd = q === null ? '' : ['Northbound', 'Eastbound', 'Southbound', 'Westbound'][q];
  const where = html`${s.by ? html`<b>${s.by}</b> · ` : ''}${s.town && s.town !== 'Logan' ? s.town + ' · ' : ''}Stop ${stopNo(s) || s.id}${sd ? ` · ${sd}` : ''}`;
  // Across the road, the stop for the other way and the commonest wrong one to stand at: this side and that side as
  // two buttons under the name, each with the way its buses run, the map above labelled to match (map.js sideLabels).
  // One button for directions, right after the next bus, ahead of the rest of the times: to this stop from where the
  // rider is, the directions' own swap for the other way (the user, 2026-12-14: 'maybe it ought to be one button instead
  // of two, since you should be able to swap destination and departure location there', the stop the destination). It
  // was two, 'How to get here' and 'From here', and before that under the name, ahead of the next bus, where on a phone
  // the card opened with the bus under the tabs. With no bus to come, after the words that say so.
  const goBtns = html`<div class="gobtns"><a class="btn btn-secondary" href="#/go/${s.id}">${icon('route', 16)}Directions</a></div>`;
  parts.push(html`<div class="head"><h1>${s.name}</h1><span class="where">${where}</span>${routeLinks(si)}${s.twin ? sidesRow(si) : ''}</div>`);
  // The feed has the stop in the wrong place (tools/pins.py): moved to where it should be, yellow, a tap on it showing
  // where Connect has it (the user: 'we don't show the other one unless you click on the alert'); or, the right place not
  // known, left there, orange. The map's circle round the stop is the same colour (map.js pinsGeo).
  if (s.pin && 'lat' in s.pin) {
    const on = PIN.shown === s.id;
    parts.push(html`<button type="button" class="callout pinoff" id="pinoff" data-id="${s.id}" aria-pressed="${on ? 'true' : 'false'}">${icon('info', 20)}<span>${D.agency.brand} puts this stop ${m2(distance(s.lat, s.lon, s.pin.lat, s.pin.lon))} ${compassWord(bearing(s.lat, s.lon, s.pin.lat, s.pin.lon))}, but that looks like a mistake. <u>${on ? 'Hide' : 'Show on map'}</u></span></button>`);
  } else if (s.pin) {
    const near = (s.pin.between || []).map(id => D.stops[D.stopById[id]]).filter(Boolean);
    parts.push(html`<div class="callout pinoff unsure">${icon('info', 20)}<div><b>This stop is probably not where the map shows it.</b>${near.length === 2 ? html` It should be ${s.by ? `near ${s.by}, ` : ''}between <a href="#/stop/${near[0].id}">${near[0].name}</a> and <a href="#/stop/${near[1].id}">${near[1].name}</a>.` : ''}</div></div>`);
  }
  // What a timed stop means, and the compass (which way and how far, turning with the phone, whenever there's a fix):
  // after the times, not ahead of them.
  const g = app.geo, tp = tpLine(si), dial = g ? html.raw(pointerDial(s.lat, s.lon, g, s.name).replace('class="dial"', 'class="dial small"')) : '';
  const tail = tp || dial ? html`<div class="stoptail">${tp}${dial}</div>` : '';

  // What's always so here, after the next bus and the two buttons: neither changes with the day, and ahead of the bus
  // they put it under the tabs as the card opened.
  const aside = [];   // the shuttle stop on the same pole; a POOL pickup
  const sh = U && U.sharedByCvtd[si];
  if (sh) {
    const us = U.stops[sh.i];
    aside.push(html`<a class="twin blueprint" href="#/usu/${us.id}">${corners()}<span style="color:var(--color-accent-700)">${icon('hub', 22)}</span>
      <div class="mid"><span class="eyebrow">USU shuttle · ${m2(sh.d)}</span><span class="name">${us.name}</span><div class="when">${chips(us.routes, 20)}${liveTag()}</div></div>
      <span class="muted">${icon('fwd', 20)}</span></a>`);
  }
  const nt0 = newTimetable(clockNow);
  const nt = nt0 && timesChange(si, nt0) ? nt0 : null;   // said only where this stop's times change
  const td = today(si, clockNow);
  const next = nextAt(si, 7, clockNow);

  // Detours that name this stop: which routes are skipping it, in the agency's words.
  const alerts = stopAlerts(si, clockNow.ymd);
  const closed = closedRoutes(si, clockNow.ymd);
  const allClosed = s.out || (closed.size && s.routes.every(ri => closed.has(ri)));   // out of the timetable (data.js): every route skips it
  // A way the bus calls here only when asked (16 northbound at Pepperidge Farms): said once, with the number to ask.
  const req = nextAt(si, 60, clockNow).find(t => t.req);
  if (req) parts.push(html`<div class="notice">${icon('info', 16)}<span>${headsign(req)}, the bus stops here only on request: pull the cord to get off, or call <a href="tel:${D.agency.phone}">${D.agency.phone}</a> ahead to be picked up.</span></div>`);
  if (dayAlert(clockNow.ymd)) parts.push(html`<div class="notice">${icon('info', 16)}<span>Service changes today · <a href="#/about/alerts">see alert</a></span></div>`);
  // Out of the timetable (data.js, tools/gone.py): where its routes still stop nearest, notice or not.
  const served = s.out ? D.stops.map((x, i) => ({ x, i, d: distance(s.lat, s.lon, x.lat, x.lon) })).filter(({ x, i }) => !x.out && !x.hub && x.routes.some(ri => s.routes.includes(ri)) && !closedRoutes(i, clockNow.ymd).size).sort((a, b) => a.d - b.d)[0] : null;
  const outLine = s.out ? html`<div class="sub">It's out of ${D.agency.brand}'s timetable for now.${served ? html` The nearest stop ${routeNames(s.routes)} ${s.routes.length > 1 ? 'still serve' : 'still serves'}: <a href="#/stop/${served.x.id}">${served.x.name}</a>, ${m2(served.d)} away.` : ''}</div>` : '';
  if (s.out && !alerts.length) parts.push(html`<div class="callout alert">${icon('ban', 20)}<div><b class="warnmark">No buses stop here right now</b>${outLine}</div></div>`);
  if (alerts.length) {
    const who = cap(routeNames([...closed]));   // 'The Blue Loop skips this stop', not 'the'
    // When it ends: the alert's day, and no hour (an alert 'ending Wednesday' ends some time that day, the feed's end
    // its last minute). 'Until Tue 29 Sep' read as back that morning, and 'today' on the day as closed all of it.
    // On the day it stays closed here (a walk to a stop that's served, not a wait at one that may be skipped).
    const end = alertsUntil(alerts), onEnd = end === clockNow.ymd;
    const ends = end && !onEnd ? ' · the detour ends ' + (end === dayFrom(clockNow.ymd, 1).ymd ? 'tomorrow' : fmtDay(end)) : '';
    const head = allClosed ? (onEnd ? 'No buses stop here until the detour ends, later today' : `No buses stop here${ends || ' during the detour'}`)
      : closed.size ? `${who} ${closed.size > 1 ? 'skip' : 'skips'} this stop${onEnd ? ' until the detour ends, later today' : ends || ' right now'}` : 'Service alert for this stop';
    parts.push(html`<div class="callout alert">${icon('ban', 20)}<div><b class="${closed.size || s.out ? 'warnmark' : ''}">${head}</b>${outLine}${alerts.map(a => html`<div class="sub"><b>${a.title}</b>${a.text}${a.url ? html` <a href="${a.url}" target="_blank" rel="noopener">More</a>` : ''}</div>`)}</div></div>`);
  }

  // A bus stop that is also a POOL pickup: the on-demand ride goes from here too.
  if (poolAt(si)) aside.push(html`<div class="notice">${icon('info', 16)}<span>Also a <b>POOL</b> pickup: ${D.agency.brand}'s on-demand ride around ${POOL.towns.slice(0, 3).join(', ')}, zero fare, booked in the On-Demand app or on <a href="tel:${POOL.phone}">${POOL.phone}</a>. <a href="${POOL.url}" target="_blank" rel="noopener">How it works</a></span></div>`);

  if (allClosed) {
    // Nothing to schedule here; the callout above has said why.
  } else if (!td.systemRuns) {
    const resume = nextServiceDay(clockNow);
    // Thanksgiving Day and Christmas Day, its card (holiday.js): when the buses are back is this stop's first bus after.
    const card = dayCard(clockNow, offDayWords(clockNow.ymd), next.find(t => t.day > 0), 'first bus', nt && resume && nt <= resume ? html`<div class="holcard-more">On the new timetable</div>` : '');
    if (card) parts.push(card);
    else parts.push(html`<div class="callout">${icon('moon', 20)}<div><b>No buses today</b><div class="sub">${offDayWords(clockNow.ymd)} ${resume ? `Service resumes ${fmtDay(resume, true)}${nt && nt <= resume ? ', on the new timetable' : ''}.` : ''}</div></div></div>`);
  } else if (!td.all.length) {
    const only = oneEach(s.routes).map(ri => D.routes[ri]);   // 16 AM and PM, one route
    parts.push(html`<div class="callout">${icon('info', 20)}<div><b>No ${dayName(clockNow.ymd)} service at this stop</b><div class="sub">${only.length === 1 ? `${routeName(D.routes.indexOf(only[0]), false)} ${describeDays(only[0])}.` : 'The routes here skip today.'} Other routes are running today.</div></div></div>`);
  } else if (!td.left.length && td.last && !(next[0] && next[0].day === 0)) {   // a late last bus is still coming
    parts.push(html`<div class="callout">${icon('moon', 20)}<div><b>Last bus today left at ${clockText(td.last.min)}</b><div class="sub">The next one is ${next[0] ? (next[0].day === 1 ? 'tomorrow' : dayName(next[0].ymd)) + ' at ' + about(next[0].r, next[0].si) + clockText(next[0].min) : 'not in the timetable'}.</div></div></div>`);
  } else if (nt) {
    parts.push(html`<div class="notice">${icon('calendar', 16)}<span>New timetable starts <b>${fmtDay(nt)}</b></span></div>`);
  }

  // The days without buses in the week ahead (a holiday): said before they come.
  if (!allClosed) parts.push(daysOffNote(clockNow));
  // A Saturday runs shorter and thinner than a weekday: say how, up front, for riders who know the weekday times.
  if (dayFrom(clockNow.ymd).dow === 6 && td.all.length) parts.push(html`<div class="notice">${icon('calendar', 16)}<span>Saturday service today: <b>${dayShape(si, clockNow.ymd)}</b></span></div>`);
  const prov = [...new Set(td.all.filter(t => t.prov).map(t => t.r))];
  if (prov.length) {
    const sid = td.all.find(t => t.prov).prov;
    const from = D.services.find(x => x.id === sid);
    const names = routeNames(prov);
    parts.push(html`<div class="callout">${icon('info', 20)}<div><b>${names} ${prov.length > 1 ? 'are' : 'is'} missing from this week's published timetable</b><div class="sub">Times shown are from the one starting ${from ? fmtDay(from.start) : 'soon'}. The bus is still running. Check for a detour notice.</div></div></div>`);
  }
  if (!next.length) {
    parts.push(allClosed ? html`<div class="empty"><h2>Nothing scheduled</h2><p>Departures return when the detour ends.</p></div>` : html`<div class="empty"><h2>Nothing scheduled</h2><p>No departures from this stop in the next week.</p></div>`);
    parts.push(goBtns, ...aside, tail);
    return { html: html`<div class="stop-page">${html.raw(parts.join(''))}</div>`, title: s.name, mount, keepScroll: true };
  }

  const first = next[0];
  // Runs the feed says are cancelled, today in the next two hours: before the next bus, said above it (the one a rider
  // came for may be one); after it, struck in the list in their place. They'd been a gap, the list jumping past them.
  const cx = cancelledAt(si, clockNow, 120);
  const cxBefore = cx.filter(t => first.day > 0 || t.min < first.min);
  if (cxBefore.length) parts.push(html`<div class="notice cancelnotice">${icon('ban', 16)}<span><b>Cancelled:</b> ${cxBefore.map(t => routeName(t.r, false) + ' at ' + clockText(t.min)).join(', ')}</span></div>`);
  const dayWord0 = first.day === 0 ? '' : first.day === 1 ? 'tomorrow, ' + dayName(first.ymd, true) : dayName(first.ymd);
  // A detour closing this stop pushes the next bus to after it ends, days off: say so, in the warning yellow.
  // Across a day without buses (Saturday evening to Monday): 'Monday · no buses Sunday', lest it read as tomorrow.
  const quiet = first.day > 1 ? quietWords(clockNow.ymd, first.ymd) : '';
  const dayWord = dayWord0 && closed.has(first.r) ? html`<span class="warnmark">${dayWord0} · after the detour</span>`
    : quiet ? html`${dayWord0} · <b class="quiet">${quiet}</b>` : dayWord0;
  // The next bus: the list's first row (depRow, as every row: the estimate in blue, the timetable's minute struck once
  // the feed has moved it, a spacing loop's minutes out), its time larger. On a
  // later day its day's heading comes first, and under its time only what the heading doesn't say: how long, when
  // it's soon; the detour that pushed it off.
  if (first.day !== 0) parts.push(dayHead(si, first.ymd, clockNow.ymd));
  const firstRel = first.day === 0 ? undefined : closed.has(first.r) ? String(dayWord) : minsTo(first, clockNow) < 180 ? undefined : '';
  parts.push(depRow(first, clockNow, { size: 42, cls: 'next', away: true, relHtml: firstRel, there: true, last: lastLine(first), attrs: first.trip !== undefined ? ` data-trip="${first.trip}" data-on="${first.ymd}"` : '' }), goBtns, ...aside);

  // Today's buses here all gone: the whole day to show is the next day with buses, not a list of ones already run.
  const todayAll = td.all.map(t => lively({ ...t, day: 0, ymd: clockNow.ymd }));
  const doneToday = !todayAll.some(t => !t.gone && t.min >= clockNow.min);
  const nextDay = doneToday && next[0] && next[0].day > 0 ? nextAt(si, 200, clockNow, 8).filter(t => t.day === next[0].day) : null;
  if (full) {
    // The whole day by the timetable, past departures muted, grouped by day if we had to roll over. Past is the feed's
    // word where it has one: a late bus whose minute has gone by is still coming.
    const all = nextDay || todayAll;
    const past = t => t.day === 0 && isGone(t, clockNow);
    const label = all[0].day === 0 ? fmtDay(clockNow.ymd, true) : fmtDay(all[0].ymd, true);
    parts.push(html`<div class="dayhead">${label} · ${all.length} departures${alertLink(all[0].ymd)}</div>`);
    parts.push(html`<div class="list">${all.map(t => html.raw(t.cancelled && t.min >= clockNow.min ? cancelledRow(t).s : `<div style="${past(t) ? 'opacity:.45' : ''}">${depRow(t, clockNow, { rel: past(t) ? 'gone' : relative(t, clockNow) }).s}</div>`))}</div>`);
    parts.push(html`<div style="padding:12px 16px"><a class="btn btn-secondary btn-block" style="min-height:48px" href="#/stop/${s.id}">What's next</a></div>`);
    parts.push(tail);
    return { html: html`<div class="stop-page">${html.raw(parts.join(''))}</div>`, title: s.name, mount, keepScroll: true };
  }

  const rest = next.slice(1);
  let lastDay = first.day, lastYmd = first.ymd;
  const rows = [];
  const cxAfter = cx.filter(t => !cxBefore.includes(t));
  for (const t of rest) {
    while (cxAfter.length && t.day === 0 && cxAfter[0].min <= t.min) rows.push(cancelledRow(cxAfter.shift()).s);
    if (t.day !== 0 && cxAfter.length) rows.push(...cxAfter.splice(0).map(c => cancelledRow(c).s));
    if (t.day !== lastDay) {
      // Tonight's last bus here, then the next day's: a clear break, lest a Monday time read as later tonight.
      if (lastDay === 0) rows.push(html`<div class="endservice"><span>End of service today</span></div>`.s);
      rows.push(dayHead(si, t.ymd, lastYmd)); lastDay = t.day; lastYmd = t.ymd;
    }
    // days off because of the detour: warned; a later day's row under its day's heading, its day not said again
    const row = depRow(t, clockNow, { dayShort: true, away: true, warn: t.day > 0 && closed.has(t.r), noRel: t.day > 0 && minsTo(t, clockNow) >= 180 && !closed.has(t.r) }).s;
    rows.push(t.trip !== undefined ? `<div class="runopen" data-trip="${t.trip}" data-on="${t.ymd}">${row}</div>` : row);
  }
  parts.push(html`<div class="list">${html.raw(rows.join(''))}</div>`);
  parts.push(tail);
  // The day an hour to a column, its times each a way into their run: in a sheet over the page, with an address of
  // its own (?run=trip&on=day), so Back closes it.
  const pick = run !== undefined && run !== '' ? { trip: +run } : { trip: null };
  parts.push(restOfDay(si, next, clockNow, pick, on));
  // The run is drawn on the map itself: beside the panel on a wide screen, above the sheet on a phone or a tablet.
  const sheet = pick.trip !== null ? runSheet(si, next, clockNow, pick.trip, on || clockNow.ymd) : null;
  return { html: html`<div class="phone-stop stop-page" data-stop="${s.id}">${html.raw(parts.join(''))}</div>`, title: s.name, mount, keepScroll: true, sheet, run: sheet ? sheetRun() : null };
}

/** A timed stop for some of its routes (a timepoint): which, and what it means for a rider waiting. */
function tpLine(si) {
  const all = stop(si).routes.filter(ri => timed(si, ri)), ris = all.filter(ri => !keptOn(ri)), old = all.filter(ri => keptOn(ri));
  // One on an old timetable (data.js keptOn): its minutes here may not be the ones its bus waits for, said so, and no
  // more: not that its bus is early.
  if (!all.length) return '';
  return html`${ris.length ? html`<span class="tpline">${icon('clock', 14)}<span>A timed stop for ${routeNames(ris).replace(/^Routes\b/, 'routes')}: buses wait here until their scheduled time.</span></span>` : ''}${old.map(ri => html`<span class="tpline">${icon('clock', 14)}<span>A timed stop for ${routeNames([ri])}, but its times here are from an old timetable (${keptDay(ri)}) and may be off.</span></span>`)}`;   // 'routes 2 and 5', but 'Route 16', its name
}
const cap = w => w ? w[0].toUpperCase() + w.slice(1) : w;

function describeDays(r) {
  // Which days a route runs at all: from the services its departures carry.
  const days = new Set();
  for (const per of Object.values(D.times)) for (const [sid, list] of Object.entries(per)) if (list.some(t => t[1] === D.routes.indexOf(r))) days.add(sid);
  const svc = D.services.filter(s => days.has(s.id));
  const weekday = svc.some(s => s.days.slice(0, 5).some(Boolean)), sat = svc.some(s => s.days[5]), sun = svc.some(s => s.days[6]);
  if (weekday && !sat && !sun) return 'runs weekdays only';
  if (!weekday && sat) return 'runs Saturdays only';
  return 'is not running today';
}

/** A run opened from the page: its sheet, reached by a step in the history (Back closes it); another run from the
 *  sheet replaces that step, so one Back still closes it. */
let pushedRun = false;
function mount(el) {
  wirePointers(el, app);
  const page = el.querySelector('.phone-stop');
  if (page) {
    // Another day's times, in place: Back is still the page before this one.
    for (const a of page.querySelectorAll('.ds-days a')) a.onclick = e => { e.preventDefault(); replaceTo(a.getAttribute('href')); };
    const at = (trip, on) => `#/stop/${page.dataset.stop}?run=${trip}&on=${on}`;
    page.onclick = e => {
      const b = e.target.closest('[data-trip]');
      if (!b || e.target.closest('a, button:not([data-trip])')) return;
      pushedRun = true;
      location.hash = at(b.dataset.trip, b.dataset.on);
    };
    wireSheet(document.getElementById('runsheet'), {
      swap: (trip, on) => replaceTo(at(trip, on)),   // in place, the entry's state kept (ui.js)
      close: () => { if (pushedRun) { pushedRun = false; history.back(); } else replaceTo(`#/stop/${page.dataset.stop}`); },
    });
  }
  const off = el.querySelector('#pinoff');
  if (off) off.onclick = () => {
    const on = PIN.shown !== off.dataset.id;
    PIN.shown = on ? off.dataset.id : '';
    off.setAttribute('aria-pressed', on ? 'true' : 'false');
    off.querySelector('u').textContent = on ? 'Hide' : 'Show on map';
    window.dispatchEvent(new Event('pinshown'));   // the map's to draw (map.js)
  };
  const b = el.querySelector('#save');
  if (!b) return;
  b.onclick = () => {
    const on = toggleSaved(b.dataset.id);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = icon('star', 22, 1.5, on ? 'currentColor' : 'none').s + (on ? 'Saved' : 'Save');
  };
}

/** A day's heading in a stop's list: the date, any days without buses before it, a Saturday's shorter, thinner
 *  service ('12:00–6:30 PM, hourly'), a day the agency ends early (Christmas Eve: tools/hints.json short_days), and a
 *  system alert about the day. */
function dayHead(si, ymd, prevYmd) {
  const quiet = quietWords(prevYmd, ymd), sat = dayFrom(ymd).dow === 6 ? dayShape(si, ymd) : '', short = D.short && D.short[ymd];
  return html`<div class="dayhead">${fmtDay(ymd, true)}${quiet ? html` · <span class="quiet">${quiet}</span>` : ''}${sat ? html` · <span class="shape">${sat}</span>` : ''}${short ? html` · <span class="shape">${short.name}, buses end about ${clockShort(short.end)}</span>` : ''}${alertLink(ymd)}</div>`;
}

/** On a day a system-wide alert is about (a parade, a late start), the day's heading says its times may not hold:
 *  the alert's words can't be read into the timetable, so the rider is sent to them. */
function alertLink(ymd) {
  return dayAlert(ymd) ? html` · <a class="dayalert" href="#/about/alerts">Service changes · see alert</a>` : '';
}
