#!/usr/bin/env python3
"""把台北市都市計畫使用分區圖（SHP）轉成首頁用的分區範圍檔 apps/web/land-zones-taipei.js。

輸入：data.taipei 資料集「臺北市都市計畫使用分區圖」的細部計畫檔（政府資料開放授權條款第 1 版），解壓縮後的「細計-面.shp」。
只留分區名稱、原屬分區與簡化後的範圍；簡化誤差 1 公尺、坐標取到約 1 公尺。需要 pyshp、shapely、pyproj（不是網站的依賴）。

    python3 -I tools/build_zoning_map.py 細計-面.shp --date 2025-01
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "apps/web/land-zones-taipei.js"
GUARD = ROOT / "check_no_real_names.sh"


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


def main() -> None:
    import shapefile
    from pyproj import Transformer
    from shapely.geometry import shape
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shp", type=Path)
    parser.add_argument("--date", required=True, help="資料集說明的更新年月，例如 2025-01")
    args = parser.parse_args()
    to_lonlat = Transformer.from_crs(3826, 4326, always_xy=True).transform
    zones: dict[tuple[str, str], list[str]] = {}
    guard = guarded_names()
    for item in shapefile.Reader(str(args.shp), encoding="cp950", encodingErrors="replace").iterShapeRecords():
        row = item.record.as_dict()
        name, was = ("".join((row[k] or "").split()) for k in ("使用分區", "原屬分區"))
        if guard.search(name) and name.endswith("用地"):
            name = "公共設施用地"  # 個別設施的名稱和段名守衛同字；這裡只需要知道它不能蓋住宅
        if name and item.shape.points and row["分區代碼"] != "細部計畫範圍":
            zones.setdefault((name, was), []).extend(polygon(shape(item.shape.__geo_interface__), to_lonlat, 1.0))
    data = {"date": args.date, "near": 20, "zones": [[n, w, p] for (n, w), p in sorted(zones.items(), key=lambda z: -len(z[1]))]}
    OUT.write_text(
        "/* 台北市都市計畫使用分區範圍：[分區, 原屬分區, [範圍…]]，範圍是 polyline 編碼，逗號後面是挖空的部分。\n"
        "   由 tools/build_zoning_map.py 從 data.taipei「臺北市都市計畫使用分區圖」產生（政府資料開放授權條款第 1 版）。選到台北市的地點才下載。 */\n"
        "(function(r){(r.LAND_ZONES=r.LAND_ZONES||{})[63000]=" + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        + ";if(typeof module!==\"undefined\"&&module.exports)module.exports=r.LAND_ZONES[63000];})(typeof self!==\"undefined\"?self:this);\n",
        encoding="utf-8")
    print(f"{OUT.name}: {len(zones)} 種分區、{sum(map(len, zones.values()))} 塊，{OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
