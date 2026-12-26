#!/usr/bin/env python3
"""把內政部實價登錄季度開放資料，彙整成各鄉鎮市區與各路段的成交單價統計。

輸入：https://plvr.land.moi.gov.tw/DownloadSeason?season=<115S3>&type=zip&fileName=lvr_landcsv.zip（政府資料開放授權條款第 1 版）。
輸出：apps/web/land-prices.js（行政區）與 apps/web/land-road-prices.js（路段）—— 只有筆數與四分位數。門牌、建案名稱、編號、總價逐筆資料一律不寫出，原始檔也不進版控。

    python3 -I tools/build_price_index.py 114S4.zip 115S1.zip 115S2.zip 115S3.zip --from 114-10 --to 115-09
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import re
import statistics
import unicodedata
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "apps/web/land-prices.js"
ROADS = ROOT / "apps/web/land-road-prices.js"
GUARD = ROOT / "check_no_real_names.sh"
ROAD = re.compile(r"([\u4e00-\u9fff]{1,8}?(?:路|街|大道))(?:([一二三四五六七八九十]{1,3}|[1-9])段)?")
PING = 400 / 121          # ㎡／坪，法定換算
MIN_ROWS = 20             # 少於 20 筆不列，避免少數成交代表一區，也避免認出單一交易
HOMES = ("住宅大樓", "華廈", "公寓")
# 價格不代表市場的交易：關係人、標售、協議價購、債務、地上權、分件登記（交屋時才登記的舊預售合約）、毛胚與瑕疵。
ODD = re.compile("親友|特殊關係|債務|標售|標讓售|協議價購|地上權|分件登記|毛胚|瑕疵|急買急賣|急售|凶宅|受地震|海砂|輻射|僅車位")


def guarded_names() -> re.Pattern:
    """與真實案件段名同字的路名不收錄。清單只存在守衛腳本裡，這裡讀它，不另抄一份。"""
    return re.compile(re.search(r'^NAMES="([^"]+)"', GUARD.read_text(encoding="utf-8"), re.M)[1])


def road_of(row: dict) -> str | None:
    """門牌只取到路段（去掉里鄰、巷弄、號）；沒有路名的地址回傳 None。"""
    text = unicodedata.normalize("NFKC", row["土地位置建物門牌"]).replace("臺", "台")
    town = row["鄉鎮市區"].replace("臺", "台")
    text = text[text.index(town) + len(town):] if town in text else text
    found = ROAD.match(re.sub(r"^[\u4e00-\u9fff]{1,4}[里村](?:\d+鄰)?(?=[\u4e00-\u9fff])", "", text))
    if not found:
        return None
    part = found[2] and ("一二三四五六七八九"[int(found[2]) - 1] if found[2].isdigit() else found[2])
    return found[1] + (part + "段" if part else "")


def number(text: str) -> float:
    try:
        return float(text)
    except (TypeError, ValueError):
        return 0.0


def gazetteer() -> dict[tuple[str, str], str]:
    source = (ROOT / "apps/web/land-gazetteer.js").read_text(encoding="utf-8")
    rows = json.loads(source[source.index("[["):source.rindex("]]") + 2])
    return {(r[1], r[2]): r[0] for r in rows}


def month(value: str) -> int | None:
    return int(value[:-2]) if re.fullmatch(r"\d{6,7}", value or "") else None


def usable(row: dict, kind: str, start: int, end: int) -> float | None:
    """回傳萬元／坪；不採用的交易回傳 None。"""
    when = month(row["交易年月日"])
    if when is None or not start <= when <= end or not row["交易標的"].startswith("房地"):
        return None
    if ODD.search(row["備註"]) or not row["建物型態"].startswith(HOMES):
        return None
    if kind == "old" and row["主要用途"] != "住家用":
        return None
    if kind == "new" and (row.get("解約情形") or row["主要用途"] not in ("住家用", "見其他登記事項", "")):
        return None
    # 官方單價在車位有單獨計價時已扣除車位；沒有拆分的會被車位拉低，不採用。
    if "車位" in row["交易標的"] and not (number(row["車位總價元"]) > 0 and number(row["車位移轉總面積平方公尺"]) > 0):
        return None
    price = number(row["單價元平方公尺"]) * PING / 10000
    return price if 1 < price < 1000 else None


def summary(values: list[float]) -> list[float] | None:
    if len(values) < MIN_ROWS:
        return None
    low, mid, high = statistics.quantiles(values, n=4, method="inclusive")
    return [round(mid, 1), round(low, 1), round(high, 1), len(values)]


def collect(archives: list[Path], start: int, end: int):
    codes, towns, counties, roads, seen, unknown = gazetteer(), {}, {}, {}, set(), {}
    guarded = guarded_names()
    for archive in archives:
        with zipfile.ZipFile(archive) as z:
            names = {r["name"]: r["description"][:3].replace("臺", "台") for r in csv.DictReader(io.TextIOWrapper(z.open("manifest.csv"), "utf-8-sig"))}
            for name, county in names.items():
                found = re.fullmatch(r"[a-z]_lvr_land_([ab])\.csv", name)
                if not found:
                    continue
                kind = {"a": "old", "b": "new"}[found[1]]
                for row in csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig")):
                    key = (kind, row["編號"])
                    price = usable(row, kind, start, end)
                    if price is None or key in seen:
                        continue
                    seen.add(key)
                    counties.setdefault(county, {"new": [], "old": []})[kind].append(price)
                    code = codes.get((county, row["鄉鎮市區"].replace("臺", "台")))
                    if code:
                        towns.setdefault(code, {"new": [], "old": []})[kind].append(price)
                        road = road_of(row)
                        if road and not guarded.search(road):
                            roads.setdefault((code, road), {"new": [], "old": []})[kind].append(price)
                    else:
                        unknown[county + row["鄉鎮市區"]] = unknown.get(county + row["鄉鎮市區"], 0) + 1
    squeeze = lambda groups: {k: [summary(v["new"]), summary(v["old"])] for k, v in sorted(groups.items()) if summary(v["new"]) or summary(v["old"])}
    by_town: dict[str, dict] = {}
    for (code, road), pair in squeeze(roads).items():
        by_town.setdefault(code, {})[road] = pair
    return squeeze(towns), squeeze(counties), by_town, unknown


def roc(value: str) -> int:
    year, mon = value.split("-")
    return int(year) * 100 + int(mon)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", nargs="+", type=Path)
    parser.add_argument("--from", dest="start", required=True, help="起始年月，民國，例如 114-10")
    parser.add_argument("--to", dest="end", required=True)
    args = parser.parse_args()
    towns, counties, roads, unknown = collect(args.archives, roc(args.start), roc(args.end))
    data = {"from": args.start, "to": args.end, "min": MIN_ROWS, "towns": towns, "counties": counties}
    OUT.write_text(
        "/* 各行政區住宅成交單價（萬元／坪）：[中位數, 第一四分位, 第三四分位, 筆數]，依序為 [預售, 成屋]；少於 20 筆記為 null。\n"
        "   由 tools/build_price_index.py 從內政部實價登錄開放資料彙整（政府資料開放授權條款第 1 版），不含任何逐筆交易。 */\n"
        "(function(r){r.LAND_PRICES=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";if(typeof module!==\"undefined\"&&module.exports)module.exports=r.LAND_PRICES;})(typeof self!==\"undefined\"?self:this);\n",
        encoding="utf-8")
    by_road = {"from": args.start, "to": args.end, "min": MIN_ROWS, "towns": roads}
    ROADS.write_text(
        "/* 各路段住宅成交單價，格式與來源同 land-prices.js：行政區代碼 → 路段 → [預售, 成屋]。少於 20 筆的路段不列；\n"
        "   路名與段名守衛（check_no_real_names.sh）清單同字的也不列。用路名查行情時才下載。 */\n"
        "(function(r){r.LAND_ROAD_PRICES=" + json.dumps(by_road, ensure_ascii=False, separators=(",", ":"))
        + ";if(typeof module!==\"undefined\"&&module.exports)module.exports=r.LAND_ROAD_PRICES;})"
        "(typeof self!==\"undefined\"?self:this);\n",
        encoding="utf-8")
    print(f"{ROADS.relative_to(ROOT)}: {sum(map(len, roads.values()))} 個路段，{ROADS.stat().st_size:,} bytes")
    print(f"{OUT.relative_to(ROOT)}: {len(towns)} 個行政區、{len(counties)} 個縣市，{OUT.stat().st_size:,} bytes；沒有對到行政區：{unknown}")


if __name__ == "__main__":
    main()
