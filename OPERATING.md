# Running Cache Rider

**What's live:** the `main` branch on GitHub. Pushing to it updates cacherider.com.

**Pushing:** `git push origin HEAD:main`. If it changes anything a rider gets, every flow is tested first and a failure
stops the push. Bump `VERSION` in `sw.js` with any change to the app, or installed phones never update.

**Publishing:** Cloudflare strips the comments out of its own copy first (`tools/build.mjs`, the Pages project's build
command). If that fails, it publishes the files as written. To turn it off, clear the build command in Cloudflare
(cacherider, Settings, Build) and redeploy. The copy on github.io is never stripped.

**The tests** run on the Mac mini, about 6 minutes, and on this Mac (about 17, lid open) if the mini can't be reached.
A version that passed today isn't tested again. From anywhere in the repository, on the last commit:

| To | Run |
|---|---|
| Test everything ahead of a push | `sh tools/smoke/run.sh` |
| Test one thing | `sh tools/smoke/run.sh HEAD -g 'search'` |
| Test again though it passed today | `SMOKE_AGAIN=1 sh tools/smoke/run.sh` |
| Test on this Mac | `SMOKE_HOST=here sh tools/smoke/run.sh` |

After a failure, `tools/smoke/test-results` has a recording of each test that failed. On the mini, everything of the
tests' is in `~/cacherider-smoke`; it can be deleted and the next run puts it back.

**Undo a release:** `git revert` it, bump `VERSION`, push.

**A stop CVTD's feed has in the wrong place:** the nightly job looks for one (`tools/pins.py`), puts it where
OpenStreetMap or our last timetable had it, and the app says so. The night's commit and its GitHub warning name the
stop. It clears by itself once the feed is right. To check a feed by hand: `python3 tools/pins.py feed.zip fixed.zip`.

**Walks** (a fresh person trying a trip, on a headless phone on the mini): copy the site with
`rsync -az --delete --exclude .git --exclude android --exclude tools/smoke/node_modules ./ mini:walk/cr/site/` and
`rsync -az tools/walk/ mini:walk/cr/`, then `ssh mini 'zsh ~/walk/cr/up.sh 1 ~/walk/cr/runs/w1 41.742 -111.820'`
(phone 1 with a location; `off` for none), drive it with `ssh mini '~/walk/cr/p1 shot'` (or `page`, `press N`, `tap X Y`, …),
and stop everything with `ssh mini 'zsh ~/walk/cr/down.sh'`. Past rounds are in `docs/walks`.
