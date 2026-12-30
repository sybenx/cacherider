#!/usr/bin/env python3
"""A stop the feed has in the wrong place, put where it should be, and the app told where the feed had it: a new zip for
tools/reduce.py to read.

  python3 tools/pins.py /tmp/cvtd.zip /tmp/cvtd-pins.zip    # before tools/reduce.py, the timetable before it in git (HEAD)

CVTD moved 520 West 100 North (Macey's, Route 11) 400 m west onto another stop while it was closed (30 Oct 2026), and
it was still there two months on: the bus's line ran back on itself to reach it, and a rider was sent to the wrong
corner. The user: 'putting it in the spot we're confident about based on gtfs and basic logic and osm', with a warning
that says where the feed has it, so 'riders aren't lied to'.

How a wrong one is known: the route's line, as the feed draws it, turns straight back on itself to touch the stop,
then straight back again and on the way it was going. A bus doesn't do that. One going in and out of a dead end turns
back once, at the end of it, and goes on from where it turned in: not that. Only a stop whose line does this is found;
one moved without its line isn't.

Where it should be, the first of these that lies on the line with the jog taken out, between the stops before and after:
  - OpenStreetMap's bus stop of the same name (asked for only when there's a wrong one);
  - where the last timetable we published had it, if that's somewhere else than the feed has it now.
Neither: the stop and its line stay as the feed has them, and the app says only that the place may be wrong.

stops.txt gains columns which tools/reduce.py puts on the stop ('pin'): pin_wrong (1); pin_lat and pin_lon, the feed's
own place, where the stop was moved; pin_after and pin_before, the stops it comes between, where it wasn't. Prints each stop found, one a line; none, exit 3 and nothing written.
Once the feed is right again there's nothing to find, and the stop is the feed's.
"""
import csv, io, json, math, os, re, subprocess, sys, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

LEG = 100      # metres: a jog's two legs are each at least this, or it's a corner cut or a driveway
TOUCH = 15     # the line's point is the stop's own place
ON = 40        # a stop is on its route's line: the width of a road and its curb
BACK = -0.94   # cosine of a turn straight back (within 20 degrees)
AHEAD = 0.7    # and of going on the way it was going (within 45)
NONE = 3       # the exit when no stop is wrong: 1 is Python's own, for a tool that broke
MOVED = 100    # a place this far from the feed's is another place


def metres(la0):
    kx, ky = 111320 * math.cos(math.radians(la0)), 110540
    return lambda la, lo: (lo * kx, la * ky)

def dist(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])

def turn(a, b, c):
    """The cosine between going a to b and going b to c: 1 straight on, -1 straight back."""
    u, v = (b[0] - a[0], b[1] - a[1]), (c[0] - b[0], c[1] - b[1])
    n = math.hypot(*u) * math.hypot(*v)
    return (u[0] * v[0] + u[1] * v[1]) / n if n else 1

def jogs(line):
    """The points a line goes straight back to and straight back from, by index."""
    out = []
    for i in range(2, len(line) - 1):
        a, p, q = line[i - 1], line[i], line[i + 1]
        if dist(a, p) < LEG or dist(p, q) < LEG or turn(a, p, q) > BACK: continue
        k = i - 2   # the way it was going: from a point far enough back to have one
        while k > 0 and dist(line[k], a) < 20: k -= 1
        if dist(line[k], a) >= 1 and turn(line[k], a, p) < BACK and dist(a, q) >= 1 and turn(line[k], a, q) > AHEAD: out.append(i)
    return out

def along(line, p):
    """How far along a line the nearest of it to a point is, and how far off the point is."""
    best, run = (0.0, math.inf), 0.0
    for a, b in zip(line, line[1:]):
        vx, vy = b[0] - a[0], b[1] - a[1]
        n = vx * vx + vy * vy
        t = max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / n)) if n else 0
        off = math.hypot(a[0] + t * vx - p[0], a[1] + t * vy - p[1])
        if off < best[1]: best = (run + t * math.sqrt(n), off)
        run += math.sqrt(n)
    return best

def fits(line, before, spot, after):
    """Whether a place is on a line and comes between the stops either side."""
    (b, _), (s, off), (a, _) = along(line, before), along(line, spot), along(line, after)
    return off <= ON and b < s < a

WORDS = {'w': 'west', 'e': 'east', 'n': 'north', 's': 'south', 'street': 'st', 'drive': 'dr', 'avenue': 'ave', 'road': 'rd'}
def plain(name): return ' '.join(WORDS.get(w, w) for w in re.findall(r'[a-z0-9]+', name.lower()))

def osm_stops(box):
    """OpenStreetMap's bus stops in a box, or none where it can't be asked: the next place to look then stands in."""
    from overpass import Unreachable, query
    q = '[out:json][timeout:60];node["highway"="bus_stop"]["name"](%f,%f,%f,%f);out;' % box
    try: got, _ = query(q, 'cacherider-pins/1.0 (+https://cacherider.com)', 90, tries=3)
    except Unreachable as ex: print('OpenStreetMap not asked:', ex, file=sys.stderr); return []
    return [(e['tags']['name'], e['lat'], e['lon']) for e in got]

def last_places():
    """Each stop's place in the timetable last published."""
    try: j = json.loads(subprocess.check_output(['git', 'show', 'HEAD:data/cvtd.json'], stderr=subprocess.DEVNULL))
    except Exception: return {}
    # One said to be wrong and left where the feed had it is no evidence of anything.
    return {s['id']: (s['lat'], s['lon']) for s in j['stops'] if not (s.get('pin') and 'lat' not in s['pin'])}


def fix(tables, osm=osm_stops, last=last_places):
    """Put right, in place, the stops and lines of a feed's tables (stops, trips, stop_times, shapes: lists of rows).
    The stops found: { id: (name, where from: 'osm', 'last' or '') }."""
    stops = {s['stop_id']: s for s in tables['stops'] if s.get('stop_lat') and s.get('stop_lon')}
    if not stops: return {}
    xy = metres(sum(float(s['stop_lat']) for s in stops.values()) / len(stops))
    place = {i: xy(float(s['stop_lat']), float(s['stop_lon'])) for i, s in stops.items()}
    pts = {}
    for r in tables['shapes']: pts.setdefault(r['shape_id'], []).append(r)
    lines = {}
    for sid, rows in pts.items():
        rows.sort(key=lambda r: int(r['shape_pt_sequence']))
        lines[sid] = [xy(float(r['shape_pt_lat']), float(r['shape_pt_lon'])) for r in rows]
    bad = {sid: j for sid, j in ((sid, jogs(line)) for sid, line in lines.items()) if j}
    if not bad: return {}
    on = {t['trip_id']: t['shape_id'] for t in tables['trips'] if t.get('shape_id') in bad}
    calls = {}
    for r in tables['stop_times']:
        if r['trip_id'] in on: calls.setdefault(r['trip_id'], []).append((int(r['stop_sequence']), r['stop_id']))

    # Each wrong stop: every line's jog to it, and every pair of stops it comes between.
    found = {}
    for tid, rows in calls.items():
        sid = on[tid]
        seq = [s for _, s in sorted(rows) if s in place]
        for i in bad[sid]:
            near = min(range(len(seq)), key=lambda k: dist(place[seq[k]], lines[sid][i]), default=None)
            if near is None or not 0 < near < len(seq) - 1 or dist(place[seq[near]], lines[sid][i]) > TOUCH: continue
            f = found.setdefault(seq[near], {'jogs': set(), 'between': set()})
            f['jogs'].add((sid, i)); f['between'].add((sid, seq[near - 1], seq[near + 1]))
    if not found: return {}

    las, los = [float(s['stop_lat']) for s in stops.values()], [float(s['stop_lon']) for s in stops.values()]
    named, was, drop, out = osm((min(las) - .01, min(los) - .01, max(las) + .01, max(los) + .01)), last(), {}, {}
    for stop, f in found.items():
        s, mine = stops[stop], {}
        for sid, i in f['jogs']: mine.setdefault(sid, set()).add(i)
        clean = {sid: [p for k, p in enumerate(lines[sid]) if k not in js] for sid, js in mine.items()}
        def good(la, lo):
            p = xy(la, lo)
            return dist(p, place[stop]) >= MOVED and all(fits(clean[sid], place[a], p, place[b]) for sid, a, b in f['between'])
        spots = {(la, lo) for n, la, lo in named if plain(n) == plain(s['stop_name']) and good(la, lo)}
        spot, by = (next(iter(spots)), 'osm') if len(spots) == 1 else (None, '')   # two of the name that fit: not known
        if not spot and stop in was and good(*was[stop]): spot, by = was[stop], 'last'
        s['pin_wrong'] = '1'
        if spot:
            s['pin_lat'], s['pin_lon'] = s['stop_lat'], s['stop_lon']
            s['stop_lat'], s['stop_lon'] = str(spot[0]), str(spot[1])
            for sid, js in mine.items(): drop.setdefault(sid, set()).update(js)
        else: _, s['pin_after'], s['pin_before'] = min(f['between'])
        out[stop] = (s['stop_name'], by)
    if drop:
        gone = {id(pts[sid][i]) for sid, js in drop.items() for i in js}
        tables['shapes'][:] = [r for r in tables['shapes'] if id(r) not in gone]
    return out


def main(src, dst):
    z = zipfile.ZipFile(src)
    def read(name):
        try: r = csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8-sig')); return list(r), list(r.fieldnames or [])
        except KeyError: return [], []
    got = {n: read(n + '.txt') for n in ('stops', 'trips', 'stop_times', 'shapes')}
    tables = {n: rows for n, (rows, _) in got.items()}
    out = fix(tables)
    if not out: sys.exit(NONE)
    def write(rows, cols):
        buf = io.StringIO()
        w = csv.DictWriter(buf, cols, extrasaction='ignore', restval='', lineterminator='\r\n')
        w.writeheader(); w.writerows(rows)
        return buf.getvalue()
    new = {'stops.txt': write(tables['stops'], got['stops'][1] + ['pin_wrong', 'pin_lat', 'pin_lon', 'pin_after', 'pin_before']), 'shapes.txt': write(tables['shapes'], got['shapes'][1])}
    with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as o:
        for name in z.namelist(): o.writestr(name, new.get(name) or z.read(name))
    for name, by in out.values():
        print(name + {'osm': ' (put where OpenStreetMap has it)', 'last': ' (put back where it was)', '': ' (right place not known)'}[by])

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
