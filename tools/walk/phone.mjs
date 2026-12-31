// A phone for walkers: one headless Chromium page, iPhone-sized, with touch and a location, driven by short commands.
//   node phone.mjs serve DIR URL [lat lon | off]     keeps the phone up (stops itself after 15 min unused, 75 min in all)
//   node phone.mjs CMD ARGS...                         shot | page | press N | tap X Y | hold X Y | swipe X1 Y1 X2 Y2
//                                                      type TEXT | key NAME | go URL | back | tabs | tab N | quit
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const PORT = +(process.env.PHONE || 8797);
const [, , cmd, ...args] = process.argv;

if (cmd !== 'serve') {
  const r = await fetch(`http://127.0.0.1:${PORT}/`, { method: 'POST', body: JSON.stringify({ cmd, args }) }).catch(() => null);
  if (!r) { console.log('The phone is not running.'); process.exit(1); }
  console.log(await r.text());
  process.exit(0);
}

const { chromium } = await import(path.join(process.env.HOME, 'cacherider-smoke/node_modules/playwright/index.mjs'));
const [dir, url, lat, lon] = args;
fs.mkdirSync(dir, { recursive: true });
const LOG = path.join(dir, 'steps.log');
const log = m => fs.appendFileSync(LOG, `${(Date.now() / 1000).toFixed(2)} ${m}\n`);
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal'] });
const geo = lat && lat !== 'off' ? { latitude: +lat, longitude: +lon, accuracy: 15 } : undefined;
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  timezoneId: 'America/Denver', locale: 'en-US',
  ...(geo ? { geolocation: geo, permissions: ['geolocation'] } : {}),
});
// The live relay answers cacherider.com only: fetched here and handed to the page, so the test copy has live buses.
await ctx.route('https://live.cacherider.com/**', async route => {
  try { const r = await route.fetch({ headers: { ...route.request().headers(), origin: 'https://cacherider.com' } });
    await route.fulfill({ response: r, headers: { ...r.headers(), 'access-control-allow-origin': '*' } }); }
  catch { await route.abort(); }
});
const pages = [await ctx.newPage()];
let cur = 0;
ctx.on('page', p => { pages.push(p); log('new tab opened'); });
const page = () => pages[cur];
const cdp = {};
async function touch(type, pts) {
  const p = page();
  cdp[cur] ||= await ctx.newCDPSession(p);
  await cdp[cur].send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
}
await page().goto(url);
log(`start ${url} location ${geo ? lat + ',' + lon : 'off'}`);

const PAGE_JS = `(n) => {
const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&getComputedStyle(e).visibility!=='hidden'};
const els=[...document.querySelectorAll('a[href],button,input,select,textarea,summary,[role=button]')].filter(vis);
const lab=e=>(e.innerText||e.value||e.getAttribute('aria-label')||e.placeholder||e.title||'').trim().replace(/\\s+/g,' ').slice(0,80);
if(n>=0){const e=els[n];if(!e)return 'no such number';if(/^(INPUT|TEXTAREA)$/.test(e.tagName)){e.focus();return 'focused: '+lab(e)}e.click();return 'pressed: '+lab(e)}
const t=(document.body.innerText||'').replace(/\\n{3,}/g,'\\n\\n').slice(0,4000);
return t+'\\n\\n--- things on screen to press or type in ---\\n'+els.map((e,i)=>'['+i+'] '+e.tagName.toLowerCase()+(e.tagName==='INPUT'?'('+e.type+')':'')+': '+(lab(e)||'(no label)')).join('\\n');}`;

let last = Date.now();
const born = Date.now();
const quit = async () => { log('quit'); await browser.close().catch(() => {}); process.exit(0); };
setInterval(() => { if (Date.now() - last > 15 * 60e3 || Date.now() - born > 75 * 60e3) quit(); }, 30e3);
process.on('SIGTERM', quit); process.on('SIGINT', quit);

const wait = ms => new Promise(r => setTimeout(r, ms));
async function run(cmd, a) {
  const p = page();
  switch (cmd) {
    case 'shot': { const f = path.join(dir, 'shot.jpg'); await p.screenshot({ path: f, type: 'jpeg', quality: 70, scale: 'css' }); return f; }
    case 'page': return await p.evaluate(eval(PAGE_JS), -1);
    case 'press': return await p.evaluate(eval(PAGE_JS), +a[0]);
    case 'tap': await p.touchscreen.tap(+a[0], +a[1]); return 'tapped';
    case 'hold': await touch('touchStart', [[+a[0], +a[1]]]); await wait(800); await touch('touchEnd', []); return 'held';
    case 'swipe': {
      const [x1, y1, x2, y2] = a.map(Number);
      await touch('touchStart', [[x1, y1]]);
      for (let i = 1; i <= 12; i++) { await touch('touchMove', [[x1 + (x2 - x1) * i / 12, y1 + (y2 - y1) * i / 12]]); await wait(16); }
      await wait(60); await touch('touchEnd', []); return 'swiped';
    }
    case 'type': await p.keyboard.type(a.join(' '), { delay: 40 }); return 'typed';
    case 'key': await p.keyboard.press(a[0]); return 'pressed ' + a[0];
    case 'go': await p.goto(a[0]); return 'loaded';
    case 'back': await p.goBack().catch(() => {}); return 'went back';
    case 'tabs': return `${pages.length} tabs, you are on ${cur}: ` + pages.map((q, i) => `${i} ${q.url().slice(0, 90)}`).join(' | ');
    case 'tab': cur = +a[0]; await pages[cur].bringToFront(); return 'now on tab ' + cur;
    case 'quit': setTimeout(quit, 100); return 'closing';
    default: return 'unknown command';
  }
}
http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', async () => {
    last = Date.now();
    const { cmd, args } = JSON.parse(b || '{}');
    log(`${cmd} ${(args || []).join(' ')}`);
    try { const out = await run(cmd, args || []); await wait(cmd === 'shot' || cmd === 'page' ? 0 : 400); res.end(String(out)); }
    catch (e) { res.end('error: ' + String(e.message || e).split('\n')[0]); }
  });
}).listen(PORT, '127.0.0.1');
