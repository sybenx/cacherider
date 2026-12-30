// What this is, where the times come from, and the offline map switch.
import { D, BASE, pref, A, activeAlerts, alertRoutes, daysOff } from '../data.js';
import { fmtDay, is24, isKm, clockText, now } from '../time.js';
import { html, icon, corners, badges } from '../ui.js';
import { shareBlock, siteLink, fillQRs } from '../share.js';
import { U } from '../usu.js';
import { installState, installSheet, app, themeButton, cycleTheme, nearMe, nearOff, toggleClock, toggleUnits, render as redraw } from '../main.js';
import { isWide } from '../wide.js';
import { TEST } from './test.js';
import { canPush, needsHome, pushSub, pushOn, pushOff, PUSH_FAILED } from '../push.js';

export function render({ section }, clockNow) {
  // Come to from a notice: the alerts, under their own name, and nothing else (the settings ran on below them).
  const only = section === 'alerts';
  const left = html`<div class="backbar"><a class="btn btn-ghost" href="#/" onclick="if(history.state&&history.state.prev){history.back();return false}">${icon('back', 22)}Stops</a></div>
    ${only ? html`<div class="head" id="alerts"><h1>Service alerts</h1></div>` : html`<div class="head"><h1>Settings &amp; about</h1></div>
    <div class="section" id="alerts">${icon('ban', 16)}Service alerts</div>`}
    ${alertsBlock(clockNow, section === 'alerts')}
    ${notifyRow()}`;
  if (only) return { title: 'Service alerts', html: left.s, mount };
  const settings = html`<div class="section">${icon('sliders', 16)}Settings</div>
    <div class="setrows">
      <div class="setrow"><div class="col"><span class="t">Light or dark</span></div>${themeButton('theme')}</div>
      <div class="setrow"><div class="col"><span class="t">Clock</span></div><div class="seg" role="group" aria-label="Clock"><button type="button" data-clock="12" aria-pressed="${is24() ? 'false' : 'true'}">12-hour</button><button type="button" data-clock="24" aria-pressed="${is24() ? 'true' : 'false'}">24-hour</button></div></div>
      <div class="setrow"><div class="col"><span class="t">Distance</span></div><div class="seg" role="group" aria-label="Distance"><button type="button" data-units="mi" aria-pressed="${isKm() ? 'false' : 'true'}">Miles</button><button type="button" data-units="km" aria-pressed="${isKm() ? 'true' : 'false'}">Kilometers</button></div></div>
      ${isWide() ? html`<div class="setrow"><div class="col"><span class="t">Panel</span><span class="s">Which side of the map the stops and pages go, on this computer</span></div><div class="seg" role="group" aria-label="Panel"><button type="button" data-side="left" aria-pressed="${pref('panel') === 'right' ? 'false' : 'true'}">Left</button><button type="button" data-side="right" aria-pressed="${pref('panel') === 'right' ? 'true' : 'false'}">Right</button></div></div>` : ''}
      <div class="setrow"><div class="col"><span class="t">Location</span><span class="s">${app.geo ? 'On' + lastFound(clockNow) : 'Off'}</span></div><button class="btn btn-secondary" id="aboutnear" type="button">${app.geo ? 'Turn off' : 'Turn on'}</button></div>
    </div>
    ${installState() === 'installed' ? '' : html`<div class="section">${icon('down', 16)}On your home screen</div>
    <div class="pad" id="install-about">${installBlock()}</div>`}
    ${installState() === 'installed' || !/Android/i.test(navigator.userAgent) ? '' : html`<div class="section">${icon('globe', 16)}Android app</div>
    <div class="pad muted" style="font-size:0.875rem">${TEST.group ? html`<p><a href="#/test">Test the Android app on Google Play</a>: Play lets a new app in after twelve people have tested it for two weeks.</p>` : ''}
      <details><summary style="cursor:pointer;padding:12px 0">Phones without Google</summary>
        <p>You can <a href="https://github.com/sybenx/cacherider/releases/latest" target="_blank" rel="noopener">download the Android app</a> without Google Play. It opens Cache Rider full screen in your own browser. To get its updates, add <b>sybenx/cacherider</b> to Obtainium.</p>
        <p>If the compass doesn't work on GrapheneOS: in Vanadium, open Settings, Site settings, Motion sensors, and allow cacherider.com.</p></details></div>`}
    <div class="section">${icon('map', 16)}Offline map</div>
    <div class="pad" id="offline"><p class="muted" style="font-size:0.875rem" id="offline-note">${MAP_NOTE}</p>
      <button class="btn btn-secondary btn-lg blueprint" id="save-map">${corners()}${icon('down', 20)}Save the map for offline</button></div>
`;
  const others = D.routes.filter(r => r.op);   // another operator's routes, kept by hand (data.js opOf)
  const right = html`${daysOffBlock(clockNow)}
    <div class="section">${icon('info', 16)}About Cache Rider</div>
    <div class="pad" style="font-size:1rem;line-height:1.5">
      <p>A schedule app for ${D.agency.brand}, the ${D.agency.name} bus. Made by a rider, not by the agency.</p>
      <a class="btn btn-secondary" href="${feedbackHref()}">${icon('mail', 20)}Send feedback</a>
      <p class="muted" style="font-size:0.8125rem;margin-top:8px">Found a wrong time or a stop in the wrong place? Feedback goes to the person who makes this app, not to ${D.agency.brand}.</p>
    </div>
    <div class="section">${icon('info', 16)}About the times</div>
    <div class="pad muted" style="font-size:0.875rem;line-height:1.5">
      <p><b>Scheduled</b> times are from ${D.agency.brand}'s schedule, updated every night.</p>
      <p><b>Live</b> times come from the bus's own tracker, which says when it expects to reach each stop. They're still predictions.</p>
      <p><b>Estimated</b> times are worked out by Cache Rider from where the bus is or how late it's running.</p>
      <p>A bus on a detour shows on the map but can't give stop times, so its times stay Scheduled.</p>
      ${others.map(r => html`<p>The ${r.long} is ${r.op.name}'s bus, not ${D.agency.brand}'s. Its times are always Scheduled, from <a href="${r.op.timetable}" target="_blank" rel="noopener">${r.op.short || r.op.name}'s timetable</a>.</p>`)}
      <p><a href="${D.agency.url}" target="_blank" rel="noopener">${site(D.agency.url)}</a>${D.agency.phone ? ' · ' + D.agency.phone : ''}${D.agency.fares ? html` · <a href="${D.agency.fares}" target="_blank" rel="noopener">fare free</a>` : ''}${U && U.url ? html`<br><a href="${U.url}" target="_blank" rel="noopener">${site(U.url)}</a>${U.phone ? ' · ' + U.phone : ''} · fare free` : ''}${others.map(r => html`<br><a href="${r.op.url}" target="_blank" rel="noopener">${site(r.op.url)}</a>${r.op.phone ? ' · ' + r.op.phone : ''}`)}</p>
      <p><a href="${BASE}privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="https://github.com/sybenx/headway" target="_blank" rel="noopener">Headway</a>, a Pebble watchface with these bus times · <a href="https://github.com/sybenx/cacherider" target="_blank" rel="noopener">Source code</a></p>
      <p>Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</p></div>
    ${shareBlock({ url: siteLink(''), title: 'Share Cache Rider', lines: ['Next buses for Cache Valley, on any phone. Nothing to install.'] })}
    <div class="fine">Version <span id="build">unknown</span></div>
    <div class="fine">Cache Rider isn't affiliated with ${D.agency.name} (${D.agency.brand})${[...(U && U.agency ? [U.agency] : []), ...others.map(r => r.op.name)].map((x, i, xs) => (i === xs.length - 1 ? ' or ' : ', ') + x).join('')}.</div>`;
  return {
    title: 'Settings',
    html: left.s + settings.s + right.s,
    mount,
  };
}

/** An email, from the rider's own mail app: nothing is sent until they send it. The timetable's date comes along,
 *  so a report about a time can be checked against the right one. */
function feedbackHref() {
  const body = `\n\n\n-- \nCache Rider · timetable of ${D.feed.built || 'unknown date'}`;
  return 'mailto:feedback@cacherider.com?subject=' + encodeURIComponent('Cache Rider feedback') + '&body=' + encodeURIComponent(body);
}

function installBlock() {
  // Never in the installed app (the section isn't drawn there). Elsewhere, always a button: large until it's
  // been used once, then small. It raises the browser's own install prompt where there is one (Chrome), else the steps.
  const used = !!pref('install');
  return html`${used ? '' : html`<p class="muted" style="font-size:0.875rem">One tap from your home screen, full screen, and it works offline.</p>`}<button class="btn btn-secondary${used ? '' : ' btn-lg blueprint'}" id="install-go" type="button">${used ? '' : corners()}${icon('install', 20)}Add to home screen</button>`;
}

/** When the rider was last found, where that's old (ten minutes, as main.js locate has it), with its day if it wasn't
 *  today: 'On' alone else. Not for a spot they picked on the map, which wasn't found. */
function lastFound(clockNow) {
  const g = app.geo;
  if (g.picked || Date.now() - g.at < 600000) return '';
  const c = now(new Date(g.at));
  return ` · last found ${c.ymd === clockNow.ymd ? '' : fmtDay(c.ymd, true) + ', '}${clockText(c.min)}`;
}

const MAP_NOTE = 'Save the Cache Valley map so it shows even when you have no signal.';
const MARK = BASE + 'tiles/.saved', INDEX = BASE + 'tiles/tiles.json';   // the mark: in the map cache only once every tile is

async function mount(el) {
  const fold = el.querySelector('.alertsfold'); if (fold) fold.ontoggle = () => { alertsOpen = fold.open; };
  fillQRs(el);
  // Which build this page is running: asked of the service worker serving it. It was the newest build kept on the
  // phone (its cache's name), which said v385 while a page open since before ran part of an older one.
  // Its number alone ('cr-v582' is 'Version 582'), for a bug report; 'unknown' where no worker answers (a first visit).
  const bd = el.querySelector('#build'), sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (bd && sw) { const ch = new MessageChannel(); ch.port1.onmessage = e => { bd.textContent = String(e.data).replace(/^cr-v/, ''); }; sw.postMessage('version', [ch.port2]); }
  const th = el.querySelector('#theme');
  if (th) th.onclick = cycleTheme;
  for (const b of el.querySelectorAll('[data-clock]')) b.onclick = () => { if ((b.dataset.clock === '24') !== is24()) toggleClock(); };
  for (const b of el.querySelectorAll('[data-units]')) b.onclick = () => { if ((b.dataset.units === 'km') !== isKm()) toggleUnits(); };
  // The panel's side: kept on this computer, set on the page before it's drawn (index.html), and the map's room
  // moved with it (map.js pad) at once.
  for (const b of el.querySelectorAll("button[data-side]")) b.onclick = () => {
    const right = b.dataset.side === "right";
    pref('panel', right ? 'right' : null);
    if (right) document.documentElement.dataset.panel = 'right'; else delete document.documentElement.dataset.panel;
    redraw();
  };

  const nt = el.querySelector('#notify');
  if (nt) {
    const btns = [...nt.querySelectorAll('[data-push]')], sub = nt.querySelector('.s'), said = sub.textContent;
    const show = on => { for (const b of btns) b.setAttribute('aria-pressed', String((b.dataset.push === 'on') === on)); };
    pushSub().then(x => show(!!x), () => {});
    for (const b of btns) b.onclick = async () => {
      const on = b.dataset.push === 'on';
      sub.textContent = said;
      if (b.getAttribute('aria-pressed') === 'true') return;
      for (const x of btns) x.disabled = true;
      const why = on ? await pushOn().catch(() => PUSH_FAILED) : (await pushOff().catch(() => {}), '');
      sub.textContent = why || said;
      show(on && !why);
      for (const x of btns) x.disabled = false;
    };
  }

  const nr = el.querySelector('#aboutnear');
  if (nr) nr.onclick = () => app.geo ? nearOff() : nearMe();
  const go = el.querySelector('#install-go');
  if (go) go.onclick = async () => {
    const p = app.installPrompt;
    if (p) {
      p.prompt();
      const r = await p.userChoice.catch(() => null);
      if (r && r.outcome === 'accepted') { pref('install', 'done'); app.installPrompt = null; }
    } else installSheet();
    if (!pref('install')) pref('install', 'seen');   // used once: the button goes small
    const box = el.querySelector('#install-about'); if (box) { box.innerHTML = installBlock().s; mount(el); }
  };
  const btn = el.querySelector('#save-map');
  if (!btn) return;   // the alerts alone
  const note = el.querySelector('#offline-note');
  const label = (ic, text) => { btn.innerHTML = corners().s + icon(ic, 20).s + text; };
  const status = async () => {
    try {
      const c = await caches.open('cr-map');
      const all = await c.match(MARK);
      if (all) { label('close', 'Remove the offline map'); btn.dataset.saved = '1'; }
      else { label('down', 'Save the map for offline'); delete btn.dataset.saved; }
      const was = note.textContent = all ? 'The Cache Valley map is saved on this device.' : MAP_NOTE;
      // How big it is, from its list (kept with it once it's saved), when that's in; no size said where it can't be had.
      (all ? all.json() : fetch(INDEX).then(r => r.json())).then(x => { if (x.mb && note.textContent === was) note.textContent = was + ` About ${Math.round(x.mb)} MB.`; }, () => {});
    } catch { btn.disabled = true; }
  };
  await status();
  btn.onclick = async () => {
    let failed = null;
    btn.disabled = true;
    try {
      const c = await caches.open('cr-map');
      if (btn.dataset.saved) {
        for (const k of await c.keys()) await c.delete(k);
      } else {
        const index = await (await fetch(INDEX, { cache: 'no-store' })).json();
        const urls = index.tiles.map(t => BASE + 'tiles/' + t + '.pbf');
        let done = 0;
        const have = new Set((await c.keys()).map(r => r.url));
        const todo = urls.filter(u => !have.has(u));
        done = urls.length - todo.length;
        for (let i = 0; i < todo.length; i += 24) {
          await Promise.all(todo.slice(i, i + 24).map(async u => {
            const r = await fetch(u); if (r.ok) await c.put(u, r);
          }));
          done += Math.min(24, todo.length - i);
          btn.textContent = `Saving… ${Math.round(done / urls.length * 100)}%`;
        }
        await c.put(MARK, new Response(JSON.stringify(index), { headers: { 'Content-Type': 'application/json' } }));
      }
    } catch (e) { console.error(e); failed = e; }
    btn.disabled = false;
    await status();
    // Said last, over what status() says of the map. A full phone refuses the write by its own name (QuotaExceededError).
    if (failed) note.textContent = failed.name === 'QuotaExceededError' ? 'This device is out of space for the map. Free some up and try again.' : 'The map didn’t finish saving. Check your connection and try again.';
  };
}

/** The days without buses in the year ahead (data.js daysOff): the agency's holidays by name and whatever else its
 *  timetable takes off, with the weekday it never runs. The user: 'it would be nice to answer the holiday question in
 *  the app'. They're the agency's six holidays (tools/hints.json: its feed doesn't carry them) and anything its feed
 *  does take off; another operator's own holidays (the Preston commuter's, the Friday after Thanksgiving) aren't the
 *  agency's and aren't here. */
function daysOffBlock(clockNow) {
  const off = daysOff(clockNow.ymd, 365), year = clockNow.ymd.slice(0, 4);
  const never = [0, 1, 2, 3, 4, 5, 6].filter(dow => !D.services.some(s => !D.routes.some(r => r.op && r.op.service === s.id) && s.days[(dow + 6) % 7])).map(dow => ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][dow]);
  if (!off.length && !never.length) return '';
  return html`<div class="section" id="daysoff">${icon('calendar', 16)}Days without buses</div>
    ${off.length ? html`<div class="list daysoff-list">${off.map(d => html`<div class="row"><div class="mid"><span class="name">${d.name || 'No buses'}</span></div><div class="end">${fmtDay(d.ymd, true)}${d.ymd.slice(0, 4) !== year ? ' ' + d.ymd.slice(0, 4) : ''}</div></div>`)}</div>` : ''}
    <div class="fine">${never.length ? `${D.agency.brand} doesn't run on ${never.join(' or ')}. ` : ''}Other days off go in its service alerts.</div>`;
}
// The alerts folded or open, as the rider left them: the page is redrawn under them as the feed comes in.
let alertsOpen = null, alertsAt = '';
function alertsBlock(clockNow, land) {
  // Newest first: the feed lists them oldest first, so a detour from March topped this week's closures. By when each
  // starts, the feed's own number (it counts up) between two that start together.
  const num = a => +String(a.id).replace(/\D/g, '') || 0;
  const al = activeAlerts(clockNow.ymd).sort((a, b) => (b.start || 0) - (a.start || 0) || num(b) - num(a));
  const when = A.fetched ? new Date(A.fetched) : null;
  const upd = when ? `Checked ${when.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', hourCycle: is24() ? 'h23' : 'h12' })}` : '';
  if (!al.length) return html`<div class="pad muted" style="font-size:0.875rem"><p>Nothing from ${D.agency.brand} right now. ${upd}</p></div>`;
  const list = html`<div class="list">${al.map(a => html`<div class="alertrow"><a class="alerthead" href="#/map/alert/${a.id}">${alertRoutes(a).length ? badges(alertRoutes(a), 24) : ''}<b>${a.title}</b><span class="alertmap">${icon('map', 16)}Map</span></a><p>${a.text}${a.url ? html` <a href="${a.url}" target="_blank" rel="noopener">More</a>` : ''}</p>${known(a).length ? html`<p class="muted">Stops: ${known(a).map(id => html`<a href="#/stop/${id}">${D.stops[D.stopById[id]].name}</a>`).reduce((acc, x, i) => acc.concat(i ? [' · ', x] : [x]), [])}</p>` : ''}</div>`)}</div><div class="fine">${upd ? upd + '. ' : ''}Alerts come from ${D.agency.brand}.</div>`;
  // First on the page, and there can be a dozen: more than two are one row that opens, so the settings stay at hand.
  // Come to from a notice (#/about/alerts), they're open; the page at its top, its title over them.
  if (al.length < 3) return list;
  if (alertsAt !== location.hash) { alertsAt = location.hash; alertsOpen = land; }
  return html`<details class="alertsfold"${html.raw(alertsOpen ? ' open' : '')}><summary>${al.length} alerts right now${icon('chevDown', 18)}</summary>${list}</details>`;
}
// Stops the alert names that are in the timetable; the others are in its words already.
const known = a => (a.stops || []).filter(id => D.stopById[id] !== undefined);

/** Notifications of new alerts, on this phone: Off · On, set in mount() once the phone says whether it has them. */
function notifyRow() {
  if (!canPush()) return html`<div class="setrows"><div class="setrow"><div class="col"><span class="t">Notifications</span><span class="s">${needsHome() ? 'Add Cache Rider to your home screen, open it from there, then turn them on here' : 'This browser can’t show them'}</span></div></div></div>`;
  return html`<div class="setrows"><div class="setrow" id="notify"><div class="col"><span class="t">Notifications</span><span class="s">A notification on this device when ${D.agency.brand} posts a new alert</span></div><div class="seg" role="group" aria-label="Notifications"><button type="button" data-push="off" aria-pressed="false">Off</button><button type="button" data-push="on" aria-pressed="false">On</button></div></div></div>`;
}

/** A web address as people say it: no https://, no www., no trailing slash. */
const site = url => url.replace(/^https?:\/\/(www\.)?|\/$/g, '');
