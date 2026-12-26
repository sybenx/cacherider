#!/bin/sh
# The mini's half of run.sh, sent there with each run: sh on-host.sh 'whose run' [playwright args…]
# Everything of the smoke test's there is in ~/cacherider-smoke: the test tools, kept between runs, and a folder for each
# run, gone when it ends (a failed one's when run.sh has fetched its traces). Exit: 0 passed, 1 tests failed, 90 couldn't start.
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; export PATH
# Playwright's install also deletes every browser it thinks nobody uses, other projects' among them: not here.
PLAYWRIGHT_SKIP_BROWSER_GC=1; export PLAYWRIGHT_SKIP_BROWSER_GC
run="$(cd "$(dirname "$0")" && pwd)"; base="$(dirname "$run")"; who="$1"; shift
case "$run" in */cacherider-smoke/run-*) ;; *) echo "Not a run's folder: $run" >&2; exit 90 ;; esac
keep=; cd "$base" || exit 90
trap '[ -n "$keep" ] || { cd "$base"; rm -rf "$run" || { sleep 3; rm -rf "$run"; }; }' EXIT; trap 'exit 130' INT TERM HUP
find "$base" -maxdepth 1 -name 'run-*' -mtime +2 -exec rm -rf {} + 2>/dev/null   # a run cut off by a power cut or the like

# One run at a time: a lock the kernel lets go of however its holder ends (wait-turn.sh has more).
exec 9>>"$base/turn" || exit 90
until lockf -s -t 0 9; do
  echo "Smoke test: waiting for $(cat "$base/turn.owner" 2>/dev/null)…"
  lockf -s -t 60 9 && break
done
echo "$who, since $(date +%H:%M)" > "$base/turn.owner"

# Other things run here too: something heavy is given ten minutes to finish before the browsers join it.
i=0
while [ "$(sysctl -n vm.loadavg | awk '{ print ($2 > 8) }')" = 1 ] && [ $i -lt 40 ]; do
  [ $((i % 8)) = 0 ] && echo "Smoke test: the mini is busy; giving it a moment…"
  sleep 15 9>&-; i=$((i + 1))
done

cd "$run/tools/smoke" || exit 90
# The code stripped as Cloudflare strips it before publishing, so what's tested is what riders get.
[ ! -f ../build.mjs ] || node ../build.mjs "$run" 9>&- || exit 90
if ! cmp -s package-lock.json "$base/package-lock.json" || [ ! -x "$base/node_modules/.bin/playwright" ]; then
  echo "Smoke test: installing the test tools…"
  rm -f "$base/package-lock.json"; cp package.json "$base/" && cp package-lock.json "$base/lock.new" || exit 90
  (cd "$base" && mv lock.new package-lock.json && npm ci --silent && node_modules/.bin/playwright install chromium) 9>&- || { rm -f "$base/package-lock.json"; exit 90; }
fi
# Half an hour at the most, so nothing is left running here if the far end goes quiet.
SMOKE_GPU=1 caffeinate -i sh wait-turn.sh "$base/node_modules/.bin/playwright" test --workers=5 --reporter=dot --global-timeout=1800000 "$@" 9>&-
got=$?
[ $got = 1 ] && [ -t 1 ] && [ -d test-results ] && keep=1
exit $got
