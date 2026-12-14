// A campus shuttle stop: what's on the road, sorted by estimate. Shares a
// page with the Connect stop at the same kerb.
import { D, nextAt, nearest, isSaved, toggleSaved } from '../data.js';
import { dayName, metres } from '../time.js';
import { html, icon, badges, depRow, stopRow, routeLinkItems } from '../ui.js';
import { shareButton, siteLink } from '../share.js';
import { U, board, liveRow, chips, notice, isStale, hasData, noBuses, lastSeen, live, offNote, hoursWords } from '../usu.js';
import { spotKey, atPath } from '../geo.js';

export function render({ id }, clockNow) {
  // Its stops and loops didn't come (usu.js loadUSU; main.js waits for them before this page): a reload asks again.
  if (!U) return { html: html`<div class="backbar"><a class="btn btn-ghost" href="#/">${icon('back', 22)}Stops</a></div><div class="empty"><h2>The campus shuttle didn't load</h2><p>Check your connection, then reload.</p><button class="btn btn-primary" type="button" onclick="location.reload()">Reload</button></div>`, title: 'Shuttle' };
  const si = U.stopById[id];
  if (si === undefined) return { html: html`<div class="backbar"><a class="btn btn-ghost" href="#/">${icon('back', 22)}Stops</a></div><div class="empty"><h2>No such stop</h2></div>`, title: 'Shuttle' };
  const s = U.stops[si];
  const shared = U.shared[si];
  const cs = shared ? D.stops[shared.j] : null;
  const sid = 'u:' + s.id, sv = isSaved(sid);
  const parts = [];
  parts.push(html`<div class="backbar"><a class="btn btn-ghost" href="#/" onclick="if(history.state&&history.state.prev){history.back();return false}">${icon('back', 22)}Back</a>
    ${shareButton({ url: siteLink('usu/' + s.id), title: s.name, lines: ['Aggie Shuttle stop', 'Next shuttle times'] })}
    <button class="btn btn-ghost save" id="save" aria-pressed="${sv ? 'true' : 'false'}" data-id="${sid}">${icon('star', 22, 1.5, sv ? 'currentColor' : 'none')}${sv ? 'Saved' : 'Save'}</button></div>`);
  const eyebrow = cs ? `USU shuttle and Connect · ${metres(shared.d)} apart` : `${U.name} · ${s.routes.length} ${s.routes.length === 1 ? 'route' : 'routes'}`;
  // A shuttle stop is a place like any other: the way here, or on from here, by whatever runs near it. The planner
  // finds the Connect stops within a walk; a rider here wants to get somewhere, not to ride this loop.
  const key = spotKey(s.lat, s.lon, s.name);
  parts.push(html`<div class="head"><span class="eyebrow">${eyebrow}</span><h1>${s.name}</h1>${cs ? html`<span class="muted" style="font-size:0.875rem">Connect stop: ${cs.name}</span>` : ''}
    <div class="badges wide">${chips(s.routes, 30)}${cs ? html.raw(routeLinkItems(D.stopById[cs.id])) : ''}</div>
    <div class="gobtns"><a class="btn btn-secondary" href="#/go/${key}">${icon('route', 16)}How to get here</a><a class="btn btn-secondary" href="#/go/-/${atPath({ lat: s.lat, lon: s.lon, label: s.name })}">${icon('fwd', 16)}From here</a></div></div>`);

  const rows = board(si);
  if (hasData() && noBuses() && !isStale()) {
    parts.push(html`<div class="blueprint nobus"><i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>
      <span class="eyebrow">${dayName(clockNow.ymd)}</span><span class="title">No shuttles on the road</span><span class="sub">${hoursWords()}</span></div>`);
  } else {
    if (!hasData() && live.error) parts.push(html`<div class="callout">${icon('info', 20)}<div><b>Can't see where the shuttles are right now</b><div class="sub">They may still be running. Try again in a minute.</div></div></div>`);
    else if (isStale()) parts.push(html`<div class="callout">${icon('info', 20)}<div><b>No word from the shuttles in ${Math.round((Date.now() - live.at) / 60000)} min</b><div class="sub">This is where they were at ${lastSeen()}.</div></div></div>`);
    else parts.push(notice());
    if (hasData()) parts.push(html`<div class="list">${rows.map(r => liveRow(r))}</div>`, offNote(s.routes));
    else if (!live.error) parts.push(html`<div class="list">${rows.map(r => html`<div class="row urow"><span class="uchip" style="min-width:36px;height:36px;font-size:1.0625rem;background:${U.routes[r.ri].color};color:${U.routes[r.ri].text}">${U.routes[r.ri].short}</span><div class="mid"><span class="name">${U.routes[r.ri].name}</span><span class="sub">Finding the bus…</span></div><span></span></div>`)}</div>`);
  }

  if (cs) {
    const next = nextAt(shared.j, 2, clockNow);
    if (next.length) parts.push(html`<div class="list">${next.map(t => depRow(t, clockNow, { dayShort: true }))}</div>`);
    parts.push(html`<div style="padding:12px 16px"><a class="btn btn-secondary btn-block" style="min-height:48px" href="#/stop/${cs.id}">Connect stop page</a></div>`);
  } else if (hasData() && noBuses()) {
    const near = nearest(s.lat, s.lon, 1)[0];
    if (near) parts.push(html`<div class="section">Nearest Connect stop</div><div class="list">${stopRow(near.i, nextAt(near.i, 1, clockNow)[0], clockNow, { dist: metres(near.d) })}</div>`);
  }
  return { html: parts.join(''), mount, title: s.name, live: true, keepScroll: true };
}

function mount(el) {
  const b = el.querySelector('#save');
  if (!b) return;
  b.onclick = () => {
    const on = toggleSaved(b.dataset.id);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = icon('star', 22, 1.5, on ? 'currentColor' : 'none').s + (on ? 'Saved' : 'Save');
  };
}
