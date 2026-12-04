// New service alerts as notifications on this phone (About → Service alerts). The phone's browser makes a push address;
// the relay keeps it (worker/src/push.js) and, each time the agency posts a new alert, sends it there, and the service
// worker shows it (sw.js). Off: the address unsubscribed here and deleted at the relay.
import { LIVE_URL, pref } from './data.js';
import { iconSvg } from './icons.js';

// The relay's public key (VAPID); its private half is the relay's secret VAPID_JWK.
const KEY = 'BDzehCdHIMTORKfQUmJqkaSFwtRWYyVlPcY-7l3xpqTDNPPD19_LUoAniL-p7clm5aD8srmT9jvKC3xowPTWPwg';

const key = () => Uint8Array.from(atob(KEY.replace(/-/g, '+').replace(/_/g, '/') + '='), c => c.charCodeAt(0));
const post = (path, body) => fetch(LIVE_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });

/** Whether this browser can take them: an iPhone only once Cache Rider is on its home screen. */
export const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// The service worker that shows them: the app's, once it's running (a first visit's may still be installing).
const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise(ok => setTimeout(ok, 5000, null))]);

/** This phone's push address, if it has one. */
export async function pushSub() {
  if (!canPush()) return null;
  const reg = await worker();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** On: the phone's say-so, its push address, the relay told. Answers '' or why not. */
export async function pushOn() {
  const ok = await Notification.requestPermission();
  if (ok === 'denied') return 'Notifications are blocked for Cache Rider in this browser’s settings.';
  if (ok !== 'granted') return 'Notifications weren’t allowed.';
  const reg = await worker();
  if (!reg) return 'Cache Rider is still setting up on this device. Try again in a minute.';
  let sub;
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() }); }
  catch { return 'This browser couldn’t set up notifications.'; }
  try { const r = await post('push', sub.toJSON()); if (!r.ok) throw 0; }
  catch { await sub.unsubscribe().catch(() => {}); return 'Couldn’t reach Cache Rider’s server. Try again in a minute.'; }
  return '';
}

/** Off: the address dropped here and at the relay. */
export async function pushOff() {
  const sub = await pushSub();
  if (!sub) return;
  await post('push/off', { endpoint: sub.endpoint }).catch(() => {});   // unreachable: the relay forgets it at its next send anyway (410)
  await sub.unsubscribe().catch(() => {});
}

// The offer where a rider reads an alert (its card on the map): one line and a Turn on, until they're on or it's
// put away (✕, for good on this device). Aaron, 4 Dec: the switch was only in About, and no phone had turned it on.
// A browser shows its Allow box only after a tap, so it's an offer, not a prompt.
const OFFER = 'pushoffer';
const ios = () => !/Android/i.test(navigator.userAgent) && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const ON_WORDS = 'On. Turn them off in About → Service alerts.';

/** The offer's markup, '' where there's nothing to offer: put away, blocked, or a browser with no push (but an
 *  iPhone's Safari: it has them once on the home screen). Hidden until wireOffer finds this device isn't on already. */
export function offerHTML() {
  const icon = (n, size) => iconSvg(n, size, 1.5, 'none');
  if (pref(OFFER)) return '';
  const x = `<button type="button" class="x" data-act="no" aria-label="Don't offer again">${icon('close', 18)}</button>`;
  if (!canPush()) return ios() && navigator.standalone !== true ? `<div class="pushoffer" id="pushoffer">${icon('bell', 18)}<span class="t">Add Cache Rider to your home screen to get new alerts as notifications</span>${x}</div>` : '';
  if (Notification.permission === 'denied') return '';
  return `<div class="pushoffer" id="pushoffer" hidden>${icon('bell', 18)}<span class="t">Get new alerts as notifications</span><button type="button" class="btn btn-secondary" data-act="on">Turn on</button>${x}</div>`;
}
/** The offer's buttons, and shown if this device isn't on already. */
export function wireOffer(el) {
  const o = el.querySelector('#pushoffer');
  if (!o) return;
  const t = o.querySelector('.t'), on = o.querySelector('[data-act=on]');
  o.querySelector('[data-act=no]').onclick = () => { pref(OFFER, 'no'); o.remove(); };
  if (!on) return;
  pushSub().then(s => { if (!s) o.hidden = false; }, () => {});
  on.onclick = async () => {
    on.disabled = true;
    const why = await pushOn().catch(() => 'This browser couldn’t set up notifications.');
    // Blocked in the Allow box: no Turn on left that can only fail again; the ✕ stays. (A card redrawn while the box
    // was up has this on a node gone: on, the next one offers nothing; not on, it offers again.)
    if (why) { t.textContent = why; if (Notification.permission === 'denied') on.remove(); else on.disabled = false; return; }
    t.textContent = ON_WORDS;
    on.remove(); o.querySelector('[data-act=no]').remove();
  };
}
