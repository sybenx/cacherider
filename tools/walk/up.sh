#!/bin/zsh
# Cache Rider walk copy on the mini: the site on :8798 and headless phones, each fresh (no saved anything).
#   up.sh N RUNDIR [lat lon | off]    phone N on port 8800+N, driven with ~/walk/cr/pN <command>
set -u
export PATH=/opt/homebrew/bin:$PATH
W=~/walk/cr; N=$1; mkdir -p $W/pids
[[ -e $W/pids/phone$N.pid ]] && kill -0 $(cat $W/pids/phone$N.pid) 2>/dev/null && { echo "phone $N already running"; exit 1; }
if ! { [[ -e $W/pids/serve.pid ]] && kill -0 $(cat $W/pids/serve.pid) 2>/dev/null; }; then
  (cd $W/site && nohup python3 tools/serve.py 8798 > $W/serve.log 2>&1 < /dev/null & echo $! > $W/pids/serve.pid); sleep 1
fi
printf '#!/bin/sh\nPHONE=%s exec /opt/homebrew/bin/node ~/walk/cr/phone.mjs "$@"\n' $((8800+N)) > $W/p$N; chmod +x $W/p$N
PHONE=$((8800+N)) nohup node $W/phone.mjs serve $2 http://127.0.0.1:8798/ ${3:-off} ${4:-} > $W/phone$N.log 2>&1 < /dev/null & echo $! > $W/pids/phone$N.pid
sleep 6; $W/p$N tabs
