#!/usr/bin/env python3
"""把官方的都市計畫使用分區圖（SHP）轉成首頁用的分區範圍檔。需要 pyshp、shapely、pyproj（不是網站的依賴）。

台北市：data.taipei「臺北市都市計畫使用分區圖」的細部計畫檔 → apps/web/land-zones-taipei.js
    python3 -I tools/build_zoning_map.py taipei 細計-面.shp --date 2025-01
新北市：data.gov.tw 166182「新北市都市計畫使用分區圖」的兩份檔案 → apps/web/zones/<行政區代碼>.js（全市一份太大，一區一檔）
    python3 -I tools/build_zoning_map.py newtaipei 新北市使用分區.shp --plans 新北市都市計畫範圍.shp --date 2026-02

兩份都是政府資料開放授權條款第 1 版。只留分區名稱與簡化後的範圍；簡化誤差 1 公尺、坐標取到約 1 公尺。
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
GUARD = ROOT / "check_no_real_names.sh"
NEAR = 20
TOWN_MARGIN = 500  # 公尺。首頁的行政區界線有簡化，界線兩側的分區兩區都放


def guarded_names() -> re.Pattern:
    """段名守衛的清單。只在守衛腳本裡有一份，這裡讀它，不另抄。"""
    return re.compile(re.search(r'^NAMES="([^"]+)"', GUARD.read_text(encoding="utf-8"), re.M)[1])


def encode(ring: list[tuple[float, float]]) -> str:
    """Google polyline 編碼（小數五位），先經度後緯度。"""
    out, last = [], (0, 0)
    for point in ring:
        now = tuple(round(v * 1e5) for v in point)
        for value in (now[0] - last[0], now[1] - last[1]):
            value = ~(value << 1) if value < 0 else value << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        last = now
    return "".join(out)


def polygon(shape, to_lonlat, tolerance: float) -> list[str]:
    from shapely.validation import make_valid
    shape = make_valid(shape).simplify(tolerance)
    parts = [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon" and p.area >= 4]
    return [",".join(encode([to_lonlat(*c[:2]) for c in ring.coords[:-1]]) for ring in (p.exterior, *p.interiors)) for p in parts]


def write(path: Path, key: str, zones: dict, date: str, about: str, plans: dict | None = None) -> int:
    rows = [[n, w, p] for (n, w), p in sorted(zones.items(), key=lambda z: -len(z[1]))]
    data = {"date": date, "near": NEAR, "zones": rows}
    if plans is not None:
        data["plans"] = [[n, "", p] for n, p in plans.items()]
    path.write_text(
        f"/* {about}[分區, 原屬分區, [範圍…]]，範圍是 polyline 編碼，逗號後面是挖空的部分。\n"
        "   由 tools/build_zoning_map.py 產生，來源與授權見該檔。選到這裡的地點才下載。 */\n"
        f"(function(r){{(r.LAND_ZONES=r.LAND_ZONES||{{}})[{key}]=" + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        + f";if(typeof module!==\"undefined\"&&module.exports)module.exports=r.LAND_ZONES[{key}];}})(typeof self!==\"undefined\"?self:this);\n",
        encoding="utf-8")
    return path.stat().st_size


def rows_of(shp: Path):
    import shapefile
    from shapely.geometry import shape
    for item in shapefile.Reader(str(shp), encoding="cp950", encodingErrors="replace").iterShapeRecords():
        if item.shape.points:
            yield item.record.as_dict(), shape(item.shape.__geo_interface__)


def clean(name: str | None, guard: re.Pattern) -> str:
    name = "".join((name or "").split())
    # 個別設施的名稱和段名守衛同字時換成通稱；這裡只需要知道它不能蓋住宅。
    return "公共設施用地" if guard.search(name) and name.endswith("用地") else name


def towns_of(city: str) -> dict:
    """首頁用的行政區界線（land-boundaries.json，topojson），轉成公尺座標並往外加一圈。"""
    from pyproj import Transformer
    from shapely.geometry import Polygon
    from shapely.ops import transform, unary_union
    from shapely.validation import make_valid
    topo = json.loads((WEB / "land-boundaries.json").read_text(encoding="utf-8"))
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        line = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            line.append((x * sx + tx, y * sy + ty))
        arcs.append(line)

    def ring(refs):
        out = []
        for ref in refs:
            out += (arcs[ref] if ref >= 0 else arcs[~ref][::-1])[1 if out else 0:]
        return out
    metres = Transformer.from_crs(4326, 3826, always_xy=True).transform
    towns = {}
    for g in topo["objects"]["towns"]["geometries"]:
        if g["id"].startswith(city):
            polygons = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]
            shape = unary_union([make_valid(Polygon(ring(p[0]), [ring(h) for h in p[1:]])) for p in polygons])
            towns[g["id"]] = transform(metres, shape).buffer(TOWN_MARGIN)
    return towns


def taipei(args, to_lonlat, guard) -> None:
    zones: dict[tuple[str, str], list[str]] = {}
    for row, shape in rows_of(args.shp):
        name, was = clean(row["使用分區"], guard), "".join((row["原屬分區"] or "").split())
        if name and row["分區代碼"] != "細部計畫範圍":
            zones.setdefault((name, was), []).extend(polygon(shape, to_lonlat, 1.0))
    size = write(WEB / "land-zones-taipei.js", "63000", zones, args.date, "台北市都市計畫使用分區範圍：")
    print(f"台北市：{len(zones)} 種分區、{sum(map(len, zones.values()))} 塊，{size:,} bytes")


def newtaipei(args, to_lonlat, guard) -> None:
    from shapely import STRtree
    from shapely.validation import make_valid
    towns = towns_of("65000")
    codes, tree = list(towns), STRtree(list(towns.values()))
    zones: dict[str, dict] = {code: {} for code in codes}
    plans: dict[str, dict] = {code: {} for code in codes}

    def spread(target, key, shape, tolerance):
        shape = make_valid(shape)
        hit = [codes[i] for i in tree.query(shape, predicate="intersects")]
        rings = polygon(shape, to_lonlat, tolerance) if hit else []
        for code in hit:
            target[code].setdefault(key, []).extend(rings)
    for row, shape in rows_of(args.shp):
        name = clean(row["ZONE"], guard)
        if name:
            spread(zones, (name, ""), shape, 1.0)
    for row, shape in rows_of(args.plans):
        name = "".join((row["Name"] or "").split())
        if name and not guard.search(name):
            spread(plans, name, shape, 3.0)
    (WEB / "zones").mkdir(exist_ok=True)
    total = [write(WEB / "zones" / f"{c}.js", c, zones[c], args.date, "新北市都市計畫使用分區範圍（一區一檔）：", plans[c]) for c in codes]
    print(f"新北市：{len(codes)} 區，共 {sum(total):,} bytes，最大 {max(total):,}，"
          f"{len({k for z in zones.values() for k in z})} 種分區、{len({k for p in plans.values() for k in p})} 份計畫")


def main() -> None:
    from pyproj import Transformer
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("city", choices=("taipei", "newtaipei"))
    parser.add_argument("shp", type=Path)
    parser.add_argument("--plans", type=Path, help="新北市才需要：都市計畫範圍")
    parser.add_argument("--date", required=True, help="圖檔的更新年月，例如 2025-01")
    args = parser.parse_args()
    to_lonlat = Transformer.from_crs(3826, 4326, always_xy=True).transform
    {"taipei": taipei, "newtaipei": newtaipei}[args.city](args, to_lonlat, guarded_names())


if __name__ == "__main__":
    main()
