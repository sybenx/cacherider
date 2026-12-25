#!/bin/sh
# The whole smoke test on one commit, on the Mac mini: its maps drawn by the graphics chip, five browsers at once, six
# minutes where a laptop took seventeen (25 Dec 2026). The pre-push hook runs this; by hand, from anywhere in the repository:
#   sh tools/smoke/run.sh                      the last commit, all of it: a pass here is one the push needn't repeat
#   sh tools/smoke/run.sh HEAD -g 'search'     only some of it (never counted as a pass)
# What's tested is the commit, not the files on disk: commit first.
# A pass is kept, in the repository's shared .git (smoke-passed), by the commit's contents, and counts until the day is
# out: the tests ask the real timetable about today, so yesterday's pass says nothing of a holiday. Any change at all,
# the nightly timetable's too, is a different version and is tested. SMOKE_AGAIN=1 runs it regardless.
# The mini off, unreachable or not able to start: run on this machine, saying so. SMOKE_HOST=here does that from the start.
# Exit: 0 passed, anything else didn't.
here="$(cd "$(dirname "$0")" && pwd)"
root="$(git rev-parse --show-toplevel)" || exit 1
commit="$(git -C "$root" rev-parse --verify -q "${1:-HEAD}^{commit}")" || { echo "Smoke test: no commit '$1'." >&2; exit 2; }
[ $# -gt 0 ] && shift
tree="$(git -C "$root" rev-parse "$commit^{tree}")"
passed="$(git -C "$root" rev-parse --path-format=absolute --git-common-dir)/smoke-passed"
host="${SMOKE_HOST:-mini}"
short="$(git -C "$root" rev-parse --short "$commit")"
awake=; command -v caffeinate >/dev/null 2>&1 && awake='caffeinate -i'

day="$(date +%F)"   # the day it began: one that runs past midnight tested the day before
pass() { [ -n "$some" ] || echo "$tree $day $(date +%H:%M) $1" >> "$passed"; }
some=; [ $# -gt 0 ] && some=1
if [ -z "$some" ] && [ -z "$SMOKE_AGAIN" ]; then
  had="$(grep "^$tree $day " "$passed" 2>/dev/null | tail -1 | cut -d' ' -f3-)"
  if [ -n "$had" ]; then echo "Smoke test: this exact version passed today ($had); not run again."; exit 0; fi
fi

if [ "$host" != here ]; then
  pack="$(mktemp "${TMPDIR:-/tmp}/smoke.XXXXXX")" || exit 1
  trap 'rm -f "$pack"' EXIT; trap 'exit 130' INT TERM HUP
  git -C "$root" archive --format=tar.gz -o "$pack" "$commit" || exit 1
  run="run-$short-$$"
  ssh="ssh -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=15 -o ServerAliveCountMax=4"
  if $ssh "$host" "mkdir -p cacherider-smoke/$run && tar -xzf - -C cacherider-smoke/$run" < "$pack" \
     && $ssh "$host" "cat > cacherider-smoke/$run/on-host.sh" < "$here/on-host.sh"; then
    echo "Smoke test: $short, on ${host}…"
    args=; for a in "$@"; do args="$args '$(printf %s "$a" | sed "s/'/'\\\\''/g")'"; done
    # A terminal there (-tt), so this end stopped (Ctrl-C, the lid shut) hangs up on the run and it goes too.
    $awake $ssh -tt "$host" "sh cacherider-smoke/$run/on-host.sh '$short from $(basename "$root")'$args" < /dev/null
    got=$?
    if [ $got = 0 ]; then pass "on $host"; exit 0; fi
    if [ $got = 1 ]; then   # tests failed: their traces brought here, the copy there cleared
      rm -rf "$root/tools/smoke/test-results"; mkdir -p "$root/tools/smoke/test-results"
      $ssh "$host" "cd cacherider-smoke/$run/tools/smoke/test-results && tar -cf - . ; cd && rm -rf cacherider-smoke/$run" < /dev/null | tar -xf - -C "$root/tools/smoke/test-results" 2>/dev/null
      exit 1
    fi
    [ $got = 130 ] && exit 130
    echo "Smoke test: the run on $host didn't finish ($got)."
  fi
  echo "Smoke test: can't run on $host, so on this machine (about 17 minutes; keep the lid open)."
fi

# This machine tests the files on disk, so only a checkout that is the commit, nothing changed, counts as its pass.
clean=; [ "$(git -C "$root" rev-parse HEAD)" = "$commit" ] && [ -z "$(git -C "$root" status --porcelain --untracked-files=no)" ] && clean=1
cd "$root/tools/smoke" || exit 1
[ -d node_modules ] || npm ci --silent || exit 1
PLAYWRIGHT_SKIP_BROWSER_GC=1 npx --no-install playwright install chromium >/dev/null 2>&1
$awake sh "$here/wait-turn.sh" npx --no-install playwright test --reporter=dot "$@" || exit 1
[ -n "$clean" ] && pass 'on this machine'
exit 0
