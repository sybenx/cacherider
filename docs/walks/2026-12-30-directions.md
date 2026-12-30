# Walk: getting directions, 30 Dec 2026 (cr-v603)

Three fresh walkers on a headless phone (390 × 844), first visit, nothing saved. Bus times were real; live positions
were blocked on the test copy this round (fixed in tools/walk since), so findings about "Scheduled" and "live" don't count.

| Walker | Trip | Got there, and knew it | Screens | Actions | Wrong turns |
|---|---|---|---|---|---|
| 1 | Home (location on) → Logan Regional Hospital, for 2:30 | Yes, but never found directions: pieced 15 → TC → 2 together by hand | 10 | 19 | 4 |
| 2 | Tomorrow 9 AM, 1011 East 700 North → Merrill-Cazier Library | Partly: "0.2 mi walk", no minutes or leave time | 6 | 23 | 3 |
| 3 | Location off, Logan Library → Walmart North | Yes: G at 1:21 from 280 North Main | 6 | 11 | 1 |

## Confirmed against the code
1. **Search never offers directions.** A place found by the home box (placeholder "Where to?" after the first visit)
   shows its nearby stops' departures and "Show on map" (find.js placeBlock). Walker 1 typed into "Where to?" twice and
   never reached the planner. Walker 3 got there through the stop page's Directions button, below the fold; walker 2
   through Show on map → "Directions to here".
2. **"Stop, place or address" on the directions page looks like a box but is a link to the search page**
   (go.js startPicker). Walkers 2 and 3 both lost what they typed and felt thrown to another screen.
3. **A walk-only answer gives distance, not time** ("It's a 0.2 mi walk"), and no leave-by time with Arrive by.
4. Smaller: "1:20 PM → 1:32 PM" read as maybe the bus's time (the timeline cleared it); Logan Library and North Logan
   Library sit together in search; "Near me · on" on the search page changed nothing visible.

## Seen on the way, outside directions
"MLMS", "15(1)", "bus 12(2)", "Last all the way round", "Around the loop", "to L.R. Hospital · 800 E" shown at the
hospital itself, "1 detour · details" opening Settings.

## Didn't count (bench)
"Walk there" doing nothing (an Android geo: link, which a headless phone can't open); the grey map in sheets (headless GPU);
live and alerts missing (the relay answers cacherider.com only).
