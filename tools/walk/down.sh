#!/bin/zsh
# Stops every phone and the site.
W=~/walk/cr
for p in $W/p[0-9](N); do $p quit >/dev/null 2>&1; done; sleep 1
for f in $W/pids/*.pid(N); do kill $(cat $f) 2>/dev/null; rm $f; done
sleep 1; pgrep -fl "serve.py 8798|phone.mjs|chrome-headless-shell" || echo "all stopped"
