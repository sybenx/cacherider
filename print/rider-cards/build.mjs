// Cache Rider hand-out cards: writes cards.html, renders cache-rider-cards.pdf and two PNG previews, then checks them.
//   node print/rider-cards/build.mjs            (from the repo root, or anywhere)
//   node print/rider-cards/build.mjs --html     (cards.html only, no browser)
// The QR is made here, on this machine, with vendor/qrcodegen.mjs (the same encoder app/share.js uses).
// Fonts are the app's own (fonts/, OFL), embedded so the HTML is one self-contained file.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import qrcodegen from '../../vendor/qrcodegen.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const URL_ON_CARD = 'https://cacherider.com';

// ---- QR: black on white, four modules of quiet zone, as an inline SVG ----
const qr = qrcodegen.QrCode.encodeText(URL_ON_CARD, qrcodegen.QrCode.Ecc.MEDIUM);
const QZ = 4, N = qr.size + QZ * 2;
let d = '';
for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++) if (qr.getModule(x, y)) d += `M${x + QZ} ${y + QZ}h1v1h-1z`;
const qrSvg = `<svg class="qr" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges" role="img" aria-label="QR code for cacherider.com"><rect width="${N}" height="${N}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
const matrix = Array.from({ length: qr.size }, (_, y) => Array.from({ length: qr.size }, (_, x) => qr.getModule(x, y) ? 1 : 0));

// ---- the app icon (icons/icon.svg), inline ----
const icon = readFileSync(join(REPO, 'icons/icon.svg'), 'utf8').replace('<svg ', '<svg class="icon" aria-hidden="true" ').replace(/ width="100" height="100"/, '');

// ---- fonts, embedded ----
const font = (family, weight, file) => `@font-face { font-family: '${family}'; font-weight: ${weight}; src: url(data:font/woff2;base64,${readFileSync(join(REPO, 'fonts', file)).toString('base64')}) format('woff2'); }`;
const fonts = [font('Barlow', 400, 'barlow-400.woff2'), font('Barlow', 500, 'barlow-500.woff2'), font('Barlow', 700, 'barlow-700.woff2'),
  font('Barlow Condensed', 600, 'barlow-condensed-600.woff2')].join('\n');

// iOS's Share glyph: a tray with an arrow up out of it.
const shareGlyph = `<svg class="glyph" viewBox="0 0 24 24" aria-label="Share"><path d="M8.5 9.5H7A1.5 1.5 0 0 0 5.5 11v8A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 17 9.5h-1.5M12 14V3.5M8.5 7 12 3.5 15.5 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const arrow = `<svg class="arrow" viewBox="0 0 16 10" aria-label="then"><path d="M1 5h13M10 1.5 14 5l-4 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const front = `<div class="card front">
  <div class="words">
    <div class="brand">${icon}<span>Cache Rider</span></div>
    <p class="say">See when your bus is&nbsp;coming.</p>
    <p class="url">cacherider.com</p>
  </div>
  ${qrSvg}
</div>`;

const back = `<div class="card back">
  <h2>Get it on your phone</h2>
  <div class="row"><span class="os">iPhone</span><p>Scan the code, then tap Share${shareGlyph}${arrow}<b>Add&nbsp;to Home&nbsp;Screen</b>.</p></div>
  <div class="row"><span class="os">Android</span><p>Get <b>Cache Rider</b> on Google&nbsp;Play, or just scan the&nbsp;code.</p></div>
  <div class="foot">${icon}<span class="url">cacherider.com</span><span class="muted">Bus times for Cache Valley</span></div>
</div>`;

// Ten to a page, 2 columns x 5 rows (Avery 8371/5371). Back page: columns swapped, so a long-edge flip puts each back behind its front.
const cells = (html, mirror) => Array.from({ length: 10 }, (_, i) => {
  const row = Math.floor(i / 2), col = i % 2;
  return html.replace('<div class="card ', `<div data-n="${i}" style="grid-row:${row + 1};grid-column:${(mirror ? 1 - col : col) + 1}" class="card `);
}).join('\n');

// Cut marks in the margins, at every card edge, never on a card.
const marks = (() => {
  const xs = [0.75, 4.25, 7.75], ys = [0.5, 2.5, 4.5, 6.5, 8.5, 10.5];
  let s = '';
  for (const x of xs) s += `<line x1="${x}" y1="0.18" x2="${x}" y2="0.42"/><line x1="${x}" y1="10.58" x2="${x}" y2="10.82"/>`;
  for (const y of ys) s += `<line x1="0.3" y1="${y}" x2="0.67" y2="${y}"/><line x1="7.83" y1="${y}" x2="8.2" y2="${y}"/>`;
  return `<svg class="marks" viewBox="0 0 8.5 11" aria-hidden="true"><g stroke="#9a9b9e" stroke-width="0.006">${s}</g></svg>`;
})();

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cache Rider cards</title>
<!-- Made by print/rider-cards/build.mjs: edit that, not this. Print on US Letter at 100% (actual size), duplex, flip on long edge. -->
<style>
${fonts}
:root {
  --ink: #1d1f20; --muted: #56575a; --accent: #5980a6; --accent-700: #416180; --accent-100: #eef6ff; --line: #dcdcde;
}
@page { size: 8.5in 11in; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: var(--ink); }
body { font: 400 10pt/1.3 Barlow, system-ui, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
p { margin: 0; }

.sheet { position: relative; width: 8.5in; height: 11in; overflow: hidden; background: #fff; break-after: page; }
.sheet:last-child { break-after: auto; }
.marks { position: absolute; inset: 0; width: 8.5in; height: 11in; }
.grid { position: absolute; left: 0.75in; top: 0.5in; display: grid; grid-template-columns: 3.5in 3.5in; grid-template-rows: repeat(5, 2in); }
.card { position: relative; width: 3.5in; height: 2in; overflow: hidden; background: #fff; }

/* Front: name, what it does, the address; the code on the right. 0.17in safe area inside every edge. */
.front { display: flex; align-items: center; padding: 0.17in 0.1in 0.17in 0.2in; }
.front .words { flex: 1; min-width: 0; height: 100%; display: flex; flex-direction: column; }
.brand { display: flex; align-items: center; gap: 0.07in; font: 600 21pt/1 'Barlow Condensed', sans-serif; letter-spacing: -0.01em; }
.brand .icon { width: 0.36in; height: 0.36in; flex: none; }
.front .say { margin-top: 0.16in; font: 500 13.5pt/1.18 Barlow, sans-serif; }
.front .url { margin-top: auto; font: 700 10.5pt/1 Barlow, sans-serif; color: var(--accent-700); letter-spacing: 0.005em; }
.front .qr { flex: none; width: 1.36in; height: 1.36in; }

/* Back: how to get it. */
.back { padding: 0.16in 0.2in 0.15in; display: flex; flex-direction: column; }
.back h2 { margin: 0 0 0.09in; font: 600 15pt/1 'Barlow Condensed', sans-serif; letter-spacing: -0.005em; }
.row { display: flex; align-items: baseline; gap: 0.1in; padding: 0.065in 0; border-top: 0.6pt solid var(--line); }
.row:last-of-type { border-bottom: 0.6pt solid var(--line); }
.os { flex: none; width: 0.62in; font: 600 11pt/1 'Barlow Condensed', sans-serif; color: var(--accent-700); letter-spacing: 0.02em; }
.row p { font: 400 9.5pt/1.32 Barlow, sans-serif; }
.row b { font-weight: 700; }
.glyph { width: 1.25em; height: 1.25em; vertical-align: -0.28em; margin: 0 0.06em 0 0.2em; color: var(--accent-700); }
.arrow { width: 1em; height: 0.62em; vertical-align: 0.02em; margin: 0 0.25em 0 0.1em; color: var(--muted); }
.foot { margin-top: auto; display: flex; align-items: center; gap: 0.06in; }
.foot .icon { width: 0.2in; height: 0.2in; flex: none; }
.foot .url { font: 700 9.5pt/1 Barlow, sans-serif; color: var(--accent-700); }
.foot .muted { margin-left: auto; font: 400 8.5pt/1 Barlow, sans-serif; color: var(--muted); }

/* On screen only: the sheets on a grey desk, card edges dotted. Nothing of this prints. */
@media screen {
  html, body { background: #d9d9db; }
  .sheet { margin: 0.3in auto; box-shadow: 0 2px 10px rgba(0,0,0,.18); }
  .card { outline: 1px dashed #c9c9cc; outline-offset: -0.5px; }
  .label { width: 8.5in; margin: 0.3in auto -0.2in; font: 600 12pt 'Barlow Condensed', sans-serif; color: var(--muted); }
}
@media print { .label { display: none; } }
</style>
</head>
<body>
<p class="label">Page 1: fronts</p>
<section class="sheet fronts">${marks}<div class="grid">
${cells(front, false)}
</div></section>
<p class="label">Page 2: backs (columns swapped, for a long-edge flip)</p>
<section class="sheet backs">${marks}<div class="grid">
${cells(back, true)}
</div></section>
</body>
</html>
`;

const htmlPath = join(HERE, 'cards.html');
writeFileSync(htmlPath, html);
console.log(`wrote ${htmlPath} (QR version ${qr.version}, ${qr.size}x${qr.size} modules, ECC ${['L', 'M', 'Q', 'H'][qr.errorCorrectionLevel.ordinal]})`);
if (process.argv.includes('--html')) process.exit(0);

// ---- render with headless Chromium (Playwright from tools/smoke) ----
function loadPlaywright() {
  const roots = [REPO];
  try { roots.push(dirname(execFileSync('git', ['-C', REPO, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim())); } catch {}
  for (const r of roots) {
    const dir = join(r, 'tools/smoke/node_modules/playwright');
    if (existsSync(dir)) return createRequire(join(r, 'tools/smoke/package.json'))('playwright');
  }
  throw new Error('Playwright not found: run `npm ci` in tools/smoke first.');
}
const { chromium } = loadPlaywright();
const browser = await chromium.launch({ headless: true });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1200 }, deviceScaleFactor: 6.25 });   // 6.25 x 96 = 600 dpi
  await page.goto(pathToFileURL(htmlPath).href);
  await page.evaluate(() => document.fonts.ready);

  // Fonts really in use (not a fallback)?
  const fontsOk = await page.evaluate(() => ['600 21pt "Barlow Condensed"', '500 13pt Barlow', '700 10pt Barlow', '400 10pt Barlow'].every(f => document.fonts.check(f)));
  console.log(`fonts loaded: ${fontsOk}`); failed ||= !fontsOk;

  // Nothing spills out of a card.
  const spill = await page.evaluate(() => [...document.querySelectorAll('.card')].flatMap(c => {
    const r = c.getBoundingClientRect();
    return [...c.querySelectorAll('*')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5); }).map(e => e.className.baseVal ?? e.className);
  }));
  console.log(`overflow: ${spill.length ? spill.join(', ') : 'none'}`); failed ||= spill.length > 0;

  // Duplex, long-edge flip: back n must sit at the front n's place mirrored left-right on the sheet, same height.
  const dup = await page.evaluate(() => {
    const at = (sel) => { const s = document.querySelector(sel).getBoundingClientRect(); return [...document.querySelectorAll(sel + ' .card')].map(c => { const r = c.getBoundingClientRect(); return { n: +c.dataset.n, l: (r.left - s.left) / 96, t: (r.top - s.top) / 96, w: r.width / 96, h: r.height / 96 }; }); };
    const f = at('.fronts'), b = at('.backs');
    return f.map(a => { const z = b.find(x => x.n === a.n); return { n: a.n, front: [a.l, a.t], back: [z.l, z.t], size: [a.w, a.h], ok: Math.abs(8.5 - (a.l + a.w) - z.l) < 1e-3 && Math.abs(a.t - z.t) < 1e-3 && Math.abs(a.w - 3.5) < 1e-3 && Math.abs(a.h - 2) < 1e-3 }; });
  });
  for (const r of dup) console.log(`card ${r.n}: front at (${r.front.map(v => v.toFixed(2))}) in, back at (${r.back.map(v => v.toFixed(2))}) in, ${r.size.map(v => v.toFixed(2)).join(' x ')} in ${r.ok ? 'ok' : 'MISMATCH'}`);
  failed ||= !dup.every(r => r.ok);

  // The QR as drawn: sample every module centre of a 600 dpi screenshot and compare with the encoder's matrix.
  const qrEl = page.locator('.fronts .card[data-n="0"] .qr');
  const shot = (await qrEl.screenshot()).toString('base64');
  const bad = await page.evaluate(async ({ shot, matrix, QZ, N }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + shot; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data, m = img.width / N;
    let wrong = 0;
    for (let y = -QZ; y < matrix.length + QZ; y++) for (let x = -QZ; x < matrix.length + QZ; x++) {
      const i = (Math.floor((y + QZ + 0.5) * m) * c.width + Math.floor((x + QZ + 0.5) * m)) * 4;
      const dark = px[i] < 128, want = !!(matrix[y]?.[x]);
      if (dark !== want) wrong++;
    }
    return wrong;
  }, { shot, matrix, QZ, N });
  const qrIn = (await qrEl.boundingBox()).width / 96;
  console.log(`QR: ${qrIn.toFixed(2)} in with quiet zone, ${(qrIn * qr.size / N).toFixed(2)} in code, ${(qrIn / N * 25.4).toFixed(2)} mm modules; drawn modules wrong: ${bad}`);
  failed ||= bad > 0;

  // PNG previews at 600 dpi (as printed: no on-screen outlines), then the PDF.
  await page.emulateMedia({ media: 'print' });
  await page.locator('.fronts .card[data-n="0"]').screenshot({ path: join(HERE, 'preview-front.png') });
  await page.locator('.backs .card[data-n="0"]').screenshot({ path: join(HERE, 'preview-back.png') });
  await page.pdf({ path: join(HERE, 'cache-rider-cards.pdf'), preferCSSPageSize: true, printBackground: true });
  const pages = (readFileSync(join(HERE, 'cache-rider-cards.pdf'), 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  console.log(`wrote cache-rider-cards.pdf (${pages} pages), preview-front.png, preview-back.png`);
  failed ||= pages !== 2;
} finally {
  await browser.close();
}
if (failed) { console.error('CHECKS FAILED'); process.exit(1); }
console.log('all checks passed');
