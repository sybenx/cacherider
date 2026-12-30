# Walk: getting directions, second round, 30 Dec 2026 (cr-v603)

Four fresh walkers (Opus 5.6) on headless phones (390 x 844, Chromium), first visit, live buses on. They were told nothing of the
first round (`2026-12-30-directions.md` on branch `claude/directions-experience-fbcd3f`), which whoever set this one up had read.
Cost: 4 walks, $2.85, about 9 minutes side by side.

| Trip | Got there, and knew it | Screens | To the answer |
|---|---|---|---|
| Smithfield to Macey's in Providence, now | Partly: not which side of the road | 5 | 7 actions |
| Hyrum address to Bridgerland by 9:30 tomorrow, location off | Yes for times, partly for where to stand | 6 | 13 actions, 2 of them wrong |
| Home to Smithfield after an 8:45 PM movie, and the last way if not | Partly: the first "last way" was too early | 7 | 14 to the "no", 26 more to the last way |
| Work and back daily: set up, then open it fresh | Yes | 7 | 8 the first time, none the next day |

## Confirmed
1. **Search finds the place but offers no directions to it** (find.js placeBlock). All four opened a stop near the place and found
   "Directions" below the fold. So the trip then ends at that stop: "1300 S Hwy 165" for Macey's, "1301 North 600 West" for the college.
2. **The last way home can be too early.** Arriving by a time, the planner (plan.js journeys0, `if (plans.length) return`) stops at the
   first pass that finds any way, though another stop near the start may have a later one still to be looked at. The home page's "Last
   way today" (go.js lastWay) asks the same way. Against leave-at, minute by minute, 5 of 88 trips between everyday places were too
   early: USU to Smithfield 19 min (6:38, really 6:57), Island 14, the Megaplex 7, Walmart North 4 and 4.
3. **The map loses the way when the card is pulled up**, on a long trip (3 of 4 walkers; seen again with a slow drag in Chromium;
   WebKit not tested, its drag didn't take). To frame Smithfield to Providence in the strip left, the map's middle has to go south till its
   bottom edge is at 41.04; EDGE stops it at 41.3, so the way ends up under the card and Preston shows.
4. **The town typed is not the first result**: "220 South 100 East Hyrum" gives Logan, then Hyrum (Smithfield the same). Logan's grid
   lists Hyrum and Smithfield among its towns, and geocode() orders by nearest stop.
5. **"Stop, place or address" on "Where from?" is a link**, so what's typed is lost (2 of 4 here; 2 of 3 in the first round).
6. **"Thursday 31 Dec - nothing more that day"** over Thursday's trip: "that day" is the day asked for, not the one named. And nothing
   says when that night's last way was.
7. **Where to stand**: the steps don't say which side of the road, and a tap on a stop in them does nothing (2 of 4 tried).
8. Smaller: "7 min to spare" over "8 min until it leaves" (the walk taken off one of them); "1300 S Hwy 165" twice at the end;
   "Toward Hyrum, then Transit Ctr" read as the wrong way from Hyrum (it is what the sign says).

## Good, keep
The trip's summary and steps ("reads like a friend telling me what to do"); "Where I am"; Swap; "Same way, earlier"; Save trip, and the
answer waiting on the first page the next day with the way back under it.

## Didn't count, or not checked
Picking a day on the calendar pop-up didn't take on the test phone. Not checked: an iPhone, a real "allow location?" question, or riding
along (whether the page helps once on the way).
