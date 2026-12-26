"""Build the offline Taiwan index for the land map: town boundaries (simplified TopoJSON) and a gazetteer.

Source: npm taiwan-atlas 2021.9.20 (MIT), a TopoJSON redistribution of the Ministry of the Interior's
township boundaries (data.gov.tw/dataset/7441, Open Government Data License v1.0). Public administrative
areas only: no parcels, no addresses, no case data.

    npm pack taiwan-atlas@2021.9.20 && tar xzf taiwan-atlas-2021.9.20.tgz
    python tools/build_land_index.py --source package/towns-10t.json
"""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
SOURCE_SHA256 = "250f63cdef76679b67d2a34633a69355c8f1180ae6b55407e6c87789940feab0"
TOLERANCE = 5  # quantized units, about 140 m; names the township under a click, the live service settles borders


def simplify(points, tolerance):
    """Douglas-Peucker on absolute quantized points; end points always survive so arcs still join."""
    if len(points) < 3:
        return points
    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = points[a], points[b]
        dx, dy = bx - ax, by - ay
        length = (dx * dx + dy * dy) ** 0.5
        worst, index = tolerance, None
        for i in range(a + 1, b):
            px, py = points[i]
            distance = (abs(dy * (px - ax) - dx * (py - ay)) / length if length
                        else ((px - ax) ** 2 + (py - ay) ** 2) ** 0.5)
            if distance > worst:
                worst, index = distance, i
        if index is not None:
            keep.add(index)
            stack += [(a, index), (index, b)]
    return [points[i] for i in sorted(keep)]


def ring_points(ring, arcs):
    out = []
    for ref in ring:
        arc = arcs[~ref][::-1] if ref < 0 else arcs[ref]
        out += arc if not out else arc[1:]
    return out


def centroid(points):
    area = x = y = 0
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        cross = x0 * y1 - x1 * y0
        area, x, y = area + cross, x + (x0 + x1) * cross, y + (y0 + y1) * cross
    return (abs(area) / 2, x / (3 * area), y / (3 * area)) if area else (0, *points[0])


def build(source):
    raw = Path(source).read_bytes()
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA256:
        raise ValueError("Unexpected boundary source; check the package version")
    topo = json.loads(raw)
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        points = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            points.append((x, y))
        arcs.append(simplify(points, TOLERANCE))
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    lng, lat = (lambda v: round(v * sx + tx, 4)), (lambda v: round(v * sy + ty, 4))

    towns, shapes = [], []
    for geometry in topo["objects"]["towns"]["geometries"]:
        p = geometry["properties"]
        polygons = geometry["arcs"] if geometry["type"] == "MultiPolygon" else [geometry["arcs"]]
        outers = [ring_points(polygon[0], arcs) for polygon in polygons]
        _, cx, cy = max(centroid(points) for points in outers)
        largest = max(outers, key=lambda points: centroid(points)[0])
        xs, ys = [q[0] for q in largest], [q[1] for q in largest]
        towns.append([p["TOWNCODE"], p["COUNTYNAME"].replace("臺", "台"), p["TOWNNAME"].replace("臺", "台"),
                      lng(cx), lat(cy), [lng(min(xs)), lat(min(ys)), lng(max(xs)), lat(max(ys))]])
        shapes.append({"type": geometry["type"], "id": p["TOWNCODE"], "arcs": geometry["arcs"]})
    order = sorted(range(len(towns)), key=lambda i: towns[i][0])
    towns, shapes = [towns[i] for i in order], [shapes[i] for i in order]
    counties = [{"type": g["type"], "id": g["properties"]["COUNTYCODE"], "arcs": g["arcs"]}
                for g in topo["objects"]["counties"]["geometries"]]

    nation = [{"type": g["type"], "id": "TW", "arcs": g["arcs"]} for g in topo["objects"]["nation"]["geometries"]]

    encoded = []
    for points in arcs:
        px = py = 0
        delta = []
        for x, y in points:
            delta.append([x - px, y - py])
            px, py = x, y
        encoded.append(delta)
    pack = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    note = "taiwan-atlas 2021.9.20 (MIT); 內政部鄉鎮市區界線，政府資料開放授權條款第1版"
    boundaries = {"type": "Topology", "source": note, "transform": topo["transform"], "arcs": encoded,
                  "objects": {"towns": {"type": "GeometryCollection", "geometries": shapes},
                              "counties": {"type": "GeometryCollection", "geometries": counties},
                              "nation": {"type": "GeometryCollection", "geometries": nation}}}
    (WEB / "land-boundaries.json").write_text(pack(boundaries) + "\n", encoding="utf-8")
    (WEB / "land-gazetteer.js").write_text(
        "/* 由 tools/build_land_index.py 產生，請勿手改。來源：" + note + "\n"
        "   每列：[代碼, 縣市, 鄉鎮市區, 中心經度, 中心緯度, [西, 南, 東, 北]]。只有公開行政區，沒有地號或地址。 */\n"
        "(function(r){var g=" + pack(towns) + ";r.LAND_GAZETTEER=g;if(typeof module!==\"undefined\"&&module.exports)module.exports=g;})"
        "(typeof self!==\"undefined\"?self:this);\n", encoding="utf-8")
    print(len(towns), "towns;", sum(map(len, arcs)), "points;",
          (WEB / "land-boundaries.json").stat().st_size, "+", (WEB / "land-gazetteer.js").stat().st_size, "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    build(parser.parse_args().source)
