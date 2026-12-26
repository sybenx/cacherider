// The site's own code (app/, css/) with its comments and spare spaces taken out, two fifths less for a first open to
// download. Names are kept, so an error still reads. Cloudflare Pages runs it on its fresh copy before publishing (the
// project's build command); the smoke test runs it on the mini's copy, so what's tested is what riders get. It rewrites
// files where they are, so never in a checkout of yours:
//   node tools/build.mjs FOLDER     a copy of the site that isn't a git checkout
// sw.js is left as written (small, and its VERSION line is read by the tests and the push check), and vendor/ is stripped
// already. On Cloudflare a failure publishes the files as written: the nightly timetable goes out this way too, and
// mustn't wait on a tool that couldn't be fetched. Anywhere else it's an error.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ESBUILD = 'esbuild@0.28.2';
const hosted = process.env.CF_PAGES === '1';
const root = resolve(process.argv[2] || '.');
const inGit = d => existsSync(join(d, '.git')) || (dirname(d) !== d && inGit(dirname(d)));
if (!hosted && (!process.argv[2] || inGit(root))) {
  console.error('Not here: this rewrites the files where they are. Give it a copy of the site outside any git checkout.');
  process.exit(2);
}

const out = mkdtempSync(join(tmpdir(), 'cacherider-build-'));
try {
  const files = ['app', 'css'].flatMap(d => readdirSync(join(root, d), { recursive: true }).map(f => join(d, f))).filter(f => /\.(js|css)$/.test(f));
  execFileSync('npx', ['--yes', ESBUILD, ...files, '--outdir=' + out, '--outbase=.', '--minify-whitespace', '--charset=utf8', '--log-level=error'], { cwd: root, stdio: 'inherit', timeout: 120_000 });
  // every file there and not empty before any is replaced: all stripped, or none
  for (const f of files) if (!statSync(join(out, f)).size) throw new Error(f + ' came out empty');
  const size = d => files.reduce((n, f) => n + statSync(join(d, f)).size, 0), was = size(root);
  for (const f of files) copyFileSync(join(out, f), join(root, f));
  console.log(`Stripped ${files.length} files: ${Math.round(was / 1024)} KB to ${Math.round(size(root) / 1024)} KB.`);
} catch (e) {
  console.error('Not stripped, the files left as written: ' + e.message);
  if (!hosted) process.exitCode = 1;
} finally { rmSync(out, { recursive: true, force: true }); }
