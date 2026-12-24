"""Builds public/map.json from New York's open data: buildings, trees and a sidewalk network.

Run from the repository root with Python 3.11 or later. It needs no packages.

    python3 tools/build.py
"""
import collections
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

SOUTH, WEST, NORTH, EAST = 40.664, -73.992, 40.697, -73.949
API = "https://data.cityofnewyork.us/resource/"
FOOT = 0.3048
UNIT = 0.5  # Shapes are stored in whole steps of half a meter.
KX = 111320 * math.cos(math.radians((SOUTH + NORTH) / 2))
KY = 111132
WALK = {"1", "3", "5", "6", "7", "10"}  # Streets, bridges, boardwalks, paths, steps and alleys.


def get(dataset, **q):
    url = f"{API}{dataset}.json?" + urllib.parse.urlencode({f"${k}": v for k, v in q.items()} | {"$limit": 200000})
    with urllib.request.urlopen(url, timeout=600) as r:
        return json.load(r)


def xy(p):
    """Meters east and south of the northwest corner."""
    return ((p[0] - WEST) * KX, (NORTH - p[1]) * KY)


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy)
    far, at = 0, 0
    for i in range(1, len(pts) - 1):
        p = pts[i]
        d = abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / n if n > 0.01 else math.hypot(p[0] - a[0], p[1] - a[1])
        if d > far:
            far, at = d, i
    if far <= tol:
        return [a, b]
    return simplify(pts[: at + 1], tol)[:-1] + simplify(pts[at:], tol)


WORDS = {"St": "Street", "Pl": "Place", "Ave": "Avenue", "Plz": "Plaza", "Ct": "Court", "Dr": "Drive", "Sq": "Square", "Rd": "Road", "Pkwy": "Parkway", "Blvd": "Boulevard", "Ln": "Lane", "Cmns": "Commons", "Brg": "Bridge", "Brdg": "Bridge", "Ped": "Pedestrian", "Rdwy": "Roadway", "Opas": "Overpass", "N": "North", "S": "South", "E": "East", "W": "West", "Prom": "Promenade", "Hsng": "Housing", "And": "and", "Jr": "Jr."}


def tidy(name):
    """"3 AVE" becomes "3rd Avenue"."""
    words = name.title().split()
    if words[0] == "St" and len(words) > 1:  # Saint, not Street.
        words[0] = "St."
    if words[0].isdigit():
        n = int(words[0])
        words[0] += "th" if 10 < n % 100 < 14 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return " ".join([WORDS.get(w, w) for w in words])


def pack(pts):
    """Whole steps, each measured from the one before."""
    out, px, py = [], 0, 0
    for x, y in pts:
        qx, qy = round(x / UNIT), round(y / UNIT)
        if out and qx == px and qy == py:
            continue
        out += [qx - px, qy - py]
        px, py = qx, qy
    return out if len(out) > 2 else out + [0, 0]


def side(pts, off):
    """A copy of a line moved sideways. Positive is to the right of travel, with y pointing south."""
    out = []
    for i, p in enumerate(pts):
        n = [0, 0]
        for a, b in ((i - 1, i), (i, i + 1)):
            if a < 0 or b >= len(pts):
                continue
            dx, dy = pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]
            d = math.hypot(dx, dy) or 1
            n[0] -= dy / d
            n[1] += dx / d
        d = math.hypot(*n) or 1
        out.append((p[0] + n[0] / d * off, p[1] + n[1] / d * off))
    return out


def cross(p, u, q, v):
    """Where two lines meet, or None if they are nearly parallel."""
    d = u[0] * v[1] - u[1] * v[0]
    if abs(d) < 0.25:
        return None
    t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / d
    return (p[0] + u[0] * t, p[1] + u[1] * t)


def network(streets):
    segs, ends = [], collections.defaultdict(list)
    for s in streets:
        if s["rw_type"] not in WALK or s.get("nonped") == "V" or s.get("status") != "2":
            continue
        g = s["the_geom"]
        for line in g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]:
            pts = simplify([xy(p) for p in line], 0.6)
            if math.dist(pts[0], pts[-1]) < 0.5 and len(pts) < 3:
                continue
            wide = float(s.get("streetwidth") or 0) or 30
            half = 1.0 if s["rw_type"] in ("6", "7") else wide * FOOT / 2 + 1.9
            i = len(segs)
            segs.append({"pts": pts, "half": half, "name": tidy(s.get("full_street_name") or s.get("stname_label") or "path"), "path": s["rw_type"] in ("6", "7")})
            for e, p in ((0, pts[0]), (1, pts[-1])):
                ends[(round(p[0]), round(p[1]))].append((i, e))
    nodes, edges = [], []

    def node(p):
        nodes.append((round(p[0], 1), round(p[1], 1)))
        return len(nodes) - 1

    corner = {}  # (segment, end, side) to node. Side 0 is right of travel and side 1 is left.
    for members in ends.values():
        out = []
        for i, e in members:
            pts = segs[i]["pts"] if e == 0 else segs[i]["pts"][::-1]
            dx, dy = pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]
            d = math.hypot(dx, dy) or 1
            out.append((math.atan2(dy, dx), i, e, pts[0], (dx / d, dy / d)))
        out.sort()
        for k, (_, i, e, p, u) in enumerate(out):
            _, j, f, q, v = out[(k + 1) % len(out)]
            hi, hj = segs[i]["half"], segs[j]["half"]
            # Looking away from the junction, my right side meets my neighbor's left side.
            a = (p[0] - u[1] * hi, p[1] + u[0] * hi)
            b = (q[0] + v[1] * hj, q[1] - v[0] * hj)
            if len(out) == 1:
                n1, n2 = node(a), node(b)
                corner[(i, e, 0 if e == 0 else 1)] = n1
                corner[(i, e, 1 if e == 0 else 0)] = n2
                continue
            c = cross(a, u, b, v)
            if not c or math.dist(c, p) > 3 * max(hi, hj):
                c = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            n = node(c)
            corner[(i, e, 0 if e == 0 else 1)] = n
            corner[(j, f, 1 if f == 0 else 0)] = n
    # Divided avenues have two center lines, so their inner sides fall in the roadway. Leave those out.
    cells = collections.defaultdict(set)
    for i, s in enumerate(segs):
        for a, b in zip(s["pts"], s["pts"][1:]):
            for t in range(int(math.dist(a, b) // 20) + 2):
                f = min(1, t * 20 / max(1, math.dist(a, b)))
                cx, cy = int((a[0] + (b[0] - a[0]) * f) // 40), int((a[1] + (b[1] - a[1]) * f) // 40)
                for ox in (-1, 0, 1):
                    for oy in (-1, 0, 1):
                        cells[(cx + ox, cy + oy)].add(i)

    def in_road(p, own, out):
        """True inside a roadway, or in the gap between two halves of the same avenue. `out` points away from the side's own street."""
        for j in cells[(int(p[0] // 40), int(p[1] // 40))]:
            if j == own or segs[j]["path"]:
                continue
            for a, b in zip(segs[j]["pts"], segs[j]["pts"][1:]):
                dx, dy = b[0] - a[0], b[1] - a[1]
                t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy or 1)))
                qx, qy = a[0] + dx * t - p[0], a[1] + dy * t - p[1]
                d = math.hypot(qx, qy)
                if d < segs[j]["half"] - 1.5:
                    return True
                if segs[j]["name"] == segs[own]["name"] and d < segs[j]["half"] + 9 and qx * out[0] + qy * out[1] > 0.8 * d:
                    return True
        return False

    names = sorted({s["name"] for s in segs})
    at = {n: i for i, n in enumerate(names)}
    for i, s in enumerate(segs):
        dx, dy = s["pts"][-1][0] - s["pts"][0][0], s["pts"][-1][1] - s["pts"][0][1]
        for sd, sign in ((0, 1), (1, -1)):
            a, b = corner[(i, 0, sd)], corner[(i, 1, sd)]
            mid = side(s["pts"], sign * s["half"])[1:-1]
            line = [nodes[a], *mid, nodes[b]]
            probes = [(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f) for p, q in zip(line, line[1:]) for f in (0.3, 0.5, 0.7)]
            nx, ny = -dy * sign, dx * sign
            long = math.hypot(nx, ny) or 1
            if not s["path"] and sum(in_road(p, i, (nx / long, ny / long)) for p in probes) > len(probes) / 2:
                continue
            face = 4 if s["path"] else ((0 if ny < 0 else 2) if abs(ny) > abs(nx) else (1 if nx > 0 else 3))
            if a != b:
                edges.append([a, b, at[s["name"]], face, pack(line)])
        for e in (0, 1):
            a, b = corner[(i, e, 0)], corner[(i, e, 1)]
            if a != b:
                edges.append([a, b, at[s["name"]], 5, pack([nodes[a], nodes[b]])])
    labels = []
    for s in segs:
        a, b = s["pts"][0], s["pts"][-1]
        if s["path"] or math.dist(a, b) < 60:
            continue
        turn = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
        turn = turn - 180 if turn > 90 else turn + 180 if turn < -90 else turn
        labels.append([round((a[0] + b[0]) / 2 / UNIT), round((a[1] + b[1]) / 2 / UNIT), round(turn), at[s["name"]]])
    return nodes, edges, names, labels


def largest(nodes, edges):
    """Keeps the biggest connected piece, so every pair of points has a route."""
    link = collections.defaultdict(list)
    for a, b, *_ in edges:
        link[a].append(b)
        link[b].append(a)
    seen, best = set(), []
    for n in range(len(nodes)):
        if n in seen:
            continue
        group, todo = [], [n]
        seen.add(n)
        while todo:
            k = todo.pop()
            group.append(k)
            for m in link[k]:
                if m not in seen:
                    seen.add(m)
                    todo.append(m)
        if len(group) > len(best):
            best = group
    new = {n: i for i, n in enumerate(sorted(best))}
    return [nodes[n] for n in sorted(best)], [[new[e[0]], new[e[1]], *e[2:]] for e in edges if e[0] in new]


def main(local=None):
    box = f"{NORTH},{WEST},{SOUTH},{EAST}"
    ring = f"{WEST} {SOUTH},{EAST} {SOUTH},{EAST} {NORTH},{WEST} {NORTH},{WEST} {SOUTH}"
    if local:
        raw, trees, streets = json.loads(Path(local).read_text())
    else:
        raw = get("5zhs-2jue", select="the_geom,height_roof,feature_code", where=f"within_box(the_geom,{box})")
        trees = get("hn5i-inap", select="location,dbh,tpstructure,tpcondition", where=f"within_box(location,{box})")
        streets = get("inkn-q76z", where=f"intersects(the_geom,'POLYGON(({ring}))')")
    buildings = []
    for r in raw:
        h = float(r.get("height_roof") or 0) * FOOT
        if h < 2:
            continue
        for poly in r["the_geom"]["coordinates"]:
            pts = simplify([xy(p) for p in poly[0]], 0.5)
            if len(pts) >= 4:
                buildings.append([round(h), *pack(pts[:-1])])
    alive = [t for t in trees if t.get("tpstructure") == "Full" and t.get("tpcondition") != "Dead" and float(t.get("dbh") or 0) >= 2]
    wood = []
    for t in alive:
        x, y = xy(t["location"]["coordinates"])
        wood += [round(x / UNIT), round(y / UNIT), min(60, round(float(t["dbh"])))]
    nodes, edges, names, labels = network(streets)
    nodes, edges = largest(nodes, edges)
    w, h = xy((EAST, SOUTH))
    out = {"south": SOUTH, "west": WEST, "north": NORTH, "east": EAST, "width": round(w), "height": round(h), "unit": UNIT, "buildings": buildings, "trees": wood, "nodes": [round(v / UNIT) for n in nodes for v in n], "edges": edges, "names": names, "labels": labels}
    s = json.dumps(out, separators=(",", ":"))
    Path("public/map.json").write_text(s)
    print(len(buildings), "buildings;", len(wood) // 3, "trees;", len(nodes), "corners;", len(edges), "sidewalks and crossings;", round(len(s) / 1e6, 2), "MB")


if __name__ == "__main__":
    main(*sys.argv[1:2])
