#!/usr/bin/env python3
"""Build the bundled basemap from Natural Earth (public domain).

Downloads are not committed. Outputs:
  data/maps/us-states.json
  data/maps/city-context.json

States: Natural Earth 1:50m admin-1, simplified.
Roads and airports: Natural Earth 1:10m, clipped near Robotaxi cities and simplified.
The 1:10m roads are generalized, so city highways are approximate.
"""
import json
import math
import zipfile
from pathlib import Path

import shapefile

ROOT = Path(__file__).resolve().parents[1]
NE = Path("/tmp/ne")
OUT = ROOT / "data" / "maps"


def dist(p, a, b):
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    end = len(pts) - 1
    keep = [False] * len(pts)
    keep[0] = keep[end] = True
    stack = [(0, end)]
    while stack:
        i, j = stack.pop()
        best, best_i = 0, None
        for k in range(i + 1, j):
            d = dist(pts[k], pts[i], pts[j])
            if d > best:
                best, best_i = d, k
        if best_i is not None and best > tol:
            keep[best_i] = True
            stack.append((i, best_i))
            stack.append((best_i, j))
    return [p for p, k in zip(pts, keep) if k]


def rings_of(geom):
    gtype = geom["type"]
    coords = geom["coordinates"]
    if gtype == "Polygon":
        return [coords[0]]
    if gtype == "MultiPolygon":
        return [poly[0] for poly in coords if poly]
    return []


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    raw = json.loads((NE / "states.geojson").read_text())
    states = []
    for f in raw["features"]:
        p = f["properties"]
        if p.get("adm0_a3") != "USA":
            continue
        iso = p.get("iso_3166_2") or ""
        code = iso.split("-")[-1] if iso.startswith("US-") else ""
        if p.get("name") == "District of Columbia":
            code = "DC"
        if not code or len(code) != 2:
            continue
        rings = []
        for ring in rings_of(f["geometry"]):
            simp = simplify([(pt[0], pt[1]) for pt in ring], 0.04)
            if len(simp) >= 4:
                rings.append([[round(x, 3), round(y, 3)] for x, y in simp])
        if rings:
            states.append({"code": code, "name": p.get("name"), "rings": rings})
    states.sort(key=lambda s: s["code"])
    us = {
        "about": "US state outlines from Natural Earth 1:50m admin-1 (public domain), simplified for this map. https://www.naturalearthdata.com/",
        "states": states,
    }
    (OUT / "us-states.json").write_text(json.dumps(us, separators=(",", ":")))

    zones = json.loads((ROOT / "data" / "zones.json").read_text())
    boxes = {}
    for z in zones["zones"]:
        pts = []
        g = z.get("geofence") or {}
        if g.get("file"):
            gj = json.loads((ROOT / g["file"]).read_text())
            for ring in rings_of(gj["geometry"]):
                pts.extend(ring)
        if not pts and z.get("center"):
            lat, lon = z["center"]
            pts = [[lon - 0.4, lat - 0.4], [lon + 0.4, lat + 0.4]]
        lons = [p[0] for p in pts]
        lats = [p[1] for p in pts]
        pad = 0.22
        boxes[z["id"]] = (min(lons) - pad, min(lats) - pad, max(lons) + pad, max(lats) + pad)

    def overlaps(bb, box):
        return not (bb[2] < box[0] or bb[0] > box[2] or bb[3] < box[1] or bb[1] > box[3])

    roads_r = shapefile.Reader(str(NE / "ne_10m_roads.shp"))
    roads = []
    for rec, shp in zip(roads_r.records(), roads_r.shapes()):
        d = rec.as_dict()
        if d.get("sov_a3") != "USA":
            continue
        if d.get("type") != "Major Highway" and not d.get("expressway"):
            continue
        label = (d.get("label") or d.get("name") or "").strip()
        if not label:
            continue
        bb = shp.bbox
        pts = [(pt[0], pt[1]) for pt in shp.points]
        for city, box in boxes.items():
            if not overlaps(bb, box):
                continue
            clipped = [p for p in pts if box[0] <= p[0] <= box[2] and box[1] <= p[1] <= box[3]]
            simp = simplify(clipped, 0.012)
            if len(simp) < 2:
                continue
            prefix = (d.get("prefix") or "").strip()
            name = f"{prefix}-{label}" if prefix and prefix not in label else label
            roads.append({
                "city": city,
                "name": name,
                "pts": [[round(x, 4), round(y, 4)] for x, y in simp],
            })

    air_r = shapefile.Reader(str(NE / "ne_10m_airports.shp"))
    airports = []
    ranked = []
    for rec, shp in zip(air_r.records(), air_r.shapes()):
        d = rec.as_dict()
        if d.get("type") not in ("major", "mid"):
            continue
        lon, lat = shp.points[0]
        for city, box in boxes.items():
            if box[0] <= lon <= box[2] and box[1] <= lat <= box[3]:
                ranked.append((d.get("scalerank") or 9, city, d, lon, lat))
    ranked.sort()
    per = {}
    for rank, city, d, lon, lat in ranked:
        per.setdefault(city, 0)
        if per[city] >= 3:
            continue
        per[city] += 1
        airports.append({
            "city": city,
            "name": d.get("name") or d.get("name_en"),
            "code": (d.get("iata_code") or d.get("abbrev") or "").strip(),
            "lon": round(lon, 4),
            "lat": round(lat, 4),
        })

    ctx = {
        "about": "Highways and airports near Robotaxi cities, from Natural Earth 1:10m (public domain), clipped and simplified. Road lines are generalized, so treat them as approximate. https://www.naturalearthdata.com/",
        "roads": roads,
        "airports": airports,
    }
    (OUT / "city-context.json").write_text(json.dumps(ctx, separators=(",", ":")))
    print(f"states {len(states)} bytes { (OUT/'us-states.json').stat().st_size}")
    print(f"roads {len(roads)} airports {len(airports)} bytes {(OUT/'city-context.json').stat().st_size}")


if __name__ == "__main__":
    main()
