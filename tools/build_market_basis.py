#!/usr/bin/env python3
"""從內政部開放資料算出市況模擬的依據（core/redcf/market_basis.json）。

輸入（政府資料開放授權條款第 1 版；原始檔不進版控）：
  預售屋建案備查 https://plvr.land.moi.gov.tw/opendata/lvr_buildcasecsv.zip
  實價登錄季檔   https://plvr.land.moi.gov.tw/DownloadSeason?season=<115S3>&type=zip&fileName=lvr_landcsv.zip（110S3 起每一季）
輸出只有各縣市與行政區的合計、指數與迴歸係數，沒有建案名稱、門牌或任何一筆交易。

    python3 tools/build_market_basis.py lvr_buildcasecsv.zip 110S3.zip … 115S3.zip --as-of 115Q2

--as-of 用最後一個完整的季：交易有 30 天申報期，最新一季的筆數還會增加。
"""
from __future__ import annotations

import argparse
import collections
import csv
import io
import json
import math
import re
import statistics
import sys
import unicodedata
import zipfile
from multiprocessing import Pool
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from build_price_index import HOMES, ODD, PING, gazetteer, number  # noqa: E402
from core.redcf.market_scenario import YEARS, advance_stock, months_of_stock, yearly_growth  # noqa: E402

OUT = ROOT / "core/redcf/market_basis.json"
FIRST = 110 * 4 + 2                     # 備查制度 110 年 7 月開始
CITIES = ("63000", "65000", "68000", "66000", "67000", "64000")   # 六都：用來估斜率
MIN_R2 = 0.6                            # 其他縣市套用六都斜率後，解釋力不到這個值就不推房價
MIN_SALES = 1000                        # 一般年份賣不到這個戶數的縣市，指數雜訊太大，也不推房價
MIN_PROJECTS = 3                        # 行政區少於 3 個建案不列，避免等於公布單一建案
WILD = re.compile("[?\ue000-\uf8ff]")   # 開放資料裡轉碼失敗的字


def tidy(text: str) -> str:
    return re.sub(r"[\s・·.\-—「」『』()]", "", unicodedata.normalize("NFKC", text or "")).replace("臺", "台").upper()


def quarter(date: str) -> int | None:
    date = (date or "").strip()
    if not re.fullmatch(r"\d{6,7}", date) or not 1 <= int(date[-4:-2]) <= 12:
        return None
    return int(date[:-4]) * 4 + (int(date[-4:-2]) - 1) // 3


def rows(archive: zipfile.ZipFile, name: str):
    lines = (line.replace('"', "") for line in io.TextIOWrapper(archive.open(name), "utf-8-sig", newline=""))
    reader = csv.DictReader(lines, quoting=csv.QUOTE_NONE)
    reader.fieldnames = [re.sub(r"[()（）]", "", h) for h in reader.fieldnames]
    for row in reader:
        yield {k: v if isinstance(v, str) else "" for k, v in row.items() if k}


def county_letters(archive: zipfile.ZipFile, counties: dict) -> dict:
    listed = csv.DictReader(io.TextIOWrapper(archive.open("manifest.csv"), "utf-8-sig"))
    names = {r["name"][0]: r["description"][:3].replace("臺", "台") for r in listed if re.match(r"[a-z]_lvr_land", r["name"])}
    return {letter: counties[name] for letter, name in names.items() if name in counties}


def read_projects(path: Path, letters: dict) -> list[dict]:
    """用途與基地欄位可能含逗號，但前五欄與最後兩欄的位置固定，日期由樣式找出。"""
    out = []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if not name.endswith("_lvr_buildcase.csv") or name[0] not in letters:
                continue
            for row in list(csv.reader(io.TextIOWrapper(archive.open(name), "utf-8-sig")))[2:]:
                if len(row) < 15 or not row[4].isdigit():
                    continue
                dates = [v for v in row[5:-3] if re.fullmatch(r"1[01]\d{5}", v)]
                filed = quarter(row[8] if len(row) == 15 else dates[0] if dates else "")
                out.append({"county": letters[name[0]], "town": row[0].replace("臺", "台"), "name": tidy(row[1]), "units": int(row[4]),
                            "filed": filed, "done": quarter(row[-2]), "sold": collections.Counter()})
    return out


def read_season(path: Path):
    """回傳（預售契約, 可用於指數的成屋單價）。"""
    contracts, homes = [], []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            kind = re.fullmatch(r"([a-z])_lvr_land_([ab])\.csv", name)
            if not kind:
                continue
            for r in rows(archive, name):
                when = quarter(r["交易年月日"])
                if when is None or not r["交易標的"].startswith("房地"):
                    continue
                key, town = kind[1] + r["編號"], r["鄉鎮市區"].replace("臺", "台")
                if kind[2] == "b":
                    contracts.append((key, kind[1], town, tidy(r.get("建案名稱")), when, bool(r.get("解約情形"))))
                    continue
                split = "車位" not in r["交易標的"] or (number(r["車位總價元"]) > 0 and number(r["車位移轉總面積平方公尺"]) > 0)
                price = number(r["單價元平方公尺"]) * PING / 10000
                if split and 1 < price < 1000 and r["主要用途"] == "住家用" and r["建物型態"].startswith(HOMES) and not ODD.search(r["備註"]):
                    built = quarter(r["建築完成年月"])
                    age = None if built is None else (when - built) // 4
                    band = "?" if age is None else 0 if age <= 5 else 1 if age <= 15 else 2 if age <= 30 else 3
                    homes.append((key, kind[1], (town, r["建物型態"][:2], band), when, price))
    return contracts, homes


def finder(projects: list[dict]):
    """契約對建案：名稱相同 > 缺字當萬用字元 > 唯一的包含關係；對不上的不猜。"""
    by_town = collections.defaultdict(list)
    for project in projects:
        by_town[project["county"], project["town"]].append(project)
    memo = {}

    def pattern(text):
        return re.compile("".join(".?" if WILD.match(ch) else re.escape(ch) for ch in text))

    def find(county, town, name):
        key = (county, town, name)
        if key not in memo:
            nearby, plain = by_town[county, town], WILD.sub("", name)
            hits = [p for p in nearby if p["name"] == name]
            if not hits and len(plain) > 1:
                hits = [p for p in nearby if pattern(name).fullmatch(p["name"]) or pattern(p["name"]).fullmatch(name)]
                hits = hits or [p for p in nearby if len(p["name"]) > 1 and (name in p["name"] or p["name"] in name)]
            memo[key] = hits[0] if len(hits) == 1 else None
        return memo[key]
    return find


def price_index(homes: list, last: int) -> dict[int, float]:
    """同一行政區、型態、屋齡層逐季比較中位數再鏈結，避免成交組成改變被當成漲跌。回傳對數指數。"""
    layers = collections.defaultdict(lambda: collections.defaultdict(list))
    for layer, when, price in homes:
        layers[layer][when].append(price)
    middles = [{q: (statistics.median(v), len(v)) for q, v in layer.items() if len(v) >= 5} for layer in layers.values()]
    level, out = 0.0, {FIRST: 0.0}
    for q in range(FIRST + 1, last + 1):
        top = weight = 0.0
        for layer in middles:
            if q in layer and q - 1 in layer:
                w = math.sqrt(min(layer[q][1], layer[q - 1][1]))
                top, weight = top + w * math.log(layer[q][0] / layer[q - 1][0]), weight + w
        level += top / weight if weight else 0.0
        out[q] = level
    return out


class Market:
    """一個縣市的季資料。年度量＝當季往前四季合計。"""

    def __init__(self, projects, contracts, homes, last):
        self.last, self.index = last, price_index(homes, last)
        self.contracts = collections.Counter(contracts)
        self.projects = projects

    def stock(self, q):
        return sum(left(p, q) for p in self.projects if p["filed"] and p["filed"] <= q and not (p["done"] and p["done"] <= q))

    def sales(self, q):
        return sum(self.contracts[x] for x in range(q - 3, q + 1))

    def supply(self, q):
        return sum(p["units"] for p in self.projects if p["filed"] and q - 3 <= p["filed"] <= q)

    def exit_rate(self, q):
        gone = sum(left(p, p["done"] - 1) for p in self.projects if p["filed"] and p["done"] and q - 3 <= p["done"] <= q)
        return gone / self.stock(q - 4)

    def growth(self, q):
        return self.index[q] - self.index[q - 4]

    def points(self, last):
        return [(math.log(months_of_stock(self.stock(q), self.sales(q))), self.growth(q)) for q in range(FIRST + 4, last + 1)]


def left(project, q):
    return max(0, project["units"] - sum(n for when, n in project["sold"].items() if when <= q))


def fit(samples: dict[str, list]) -> tuple[float, dict[str, float]]:
    """各縣市自己的截距、共同的斜率（最小平方法）。"""
    means = {c: (statistics.fmean(x for x, _ in s), statistics.fmean(y for _, y in s)) for c, s in samples.items()}
    top = sum((x - means[c][0]) * (y - means[c][1]) for c, s in samples.items() for x, y in s)
    slope = top / sum((x - means[c][0]) ** 2 for c, s in samples.items() for x, _ in s)
    return slope, {c: my - slope * mx for c, (mx, my) in means.items()}


def local_slope(samples: dict[str, list]) -> float:
    """再扣掉每一季六都共同的變動：只有一個縣市賣得比較差時，房價的反應。各縣市的季數要一樣。"""
    rows, width = list(samples.values()), len(next(iter(samples.values())))
    whole = [statistics.fmean(p[k] for r in rows for p in r) for k in (0, 1)]
    quarter = [[statistics.fmean(r[i][k] for r in rows) for k in (0, 1)] for i in range(width)]
    top = low = 0.0
    for r in rows:
        own = [statistics.fmean(p[k] for p in r) for k in (0, 1)]
        for i, point in enumerate(r):
            x, y = (point[k] - own[k] - quarter[i][k] + whole[k] for k in (0, 1))
            top, low = top + x * y, low + x * x
    return top / low


def quality(sample, intercept, slope):
    errors = [y - intercept - slope * x for x, y in sample]
    spread = statistics.pvariance([y for _, y in sample])
    return math.sqrt(statistics.fmean(e * e for e in errors)), 1 - statistics.fmean(e * e for e in errors) / spread


def backtest(markets, last, years) -> list[dict]:
    """每一個起點都只用當時已有的資料估係數，再往後推 years 年。

    known：代入後來真實的銷售與推案；same：假設銷售與推案都維持起點那一年。回傳各縣市的累計對數誤差。
    """
    out = []
    for start in range(FIRST + 7, last - 4 * years + 1):   # 起點至少要有四季可以估係數
        samples = {c: markets[c].points(start) for c in CITIES}
        slope, intercepts = fit(samples)
        seen = [math.exp(x) for s in samples.values() for x, _ in s]
        for c in CITIES:
            market = markets[c]
            actual = market.index[start + 4 * years] - market.index[start]
            errors = {}
            for name in ("known", "same"):
                stock, total, rate = market.stock(start), 0.0, market.exit_rate(start)
                for n in range(1, years + 1):
                    at = start + 4 * n if name == "known" else start
                    stock = advance_stock(stock, market.sales(at), market.supply(at), rate)["stock"]
                    total += yearly_growth(months_of_stock(stock, market.sales(at)), intercepts[c], slope, (min(seen), max(seen)))[0]
                errors[name] = total - actual
            out.append({"start": start, "unchanged": actual, **errors})
    return out


def score(tests: list[dict]) -> dict:
    """均方根誤差，以及落在這個範圍內的比例：銷售與推案都猜對時、只假設維持不變時。"""
    error = math.sqrt(statistics.fmean(t["known"] ** 2 for t in tests))
    return {"error": round(error, 3), "starts": len({t["start"] for t in tests}),
            "hit_known": round(statistics.fmean(abs(t["known"]) <= error for t in tests), 2),
            "hit_same": round(statistics.fmean(abs(t["same"]) <= error for t in tests), 2),
            "error_if_flat": round(math.sqrt(statistics.fmean(t["unchanged"] ** 2 for t in tests)), 3)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("projects", type=Path)
    parser.add_argument("seasons", nargs="+", type=Path)
    parser.add_argument("--as-of", required=True, help="最後一個完整的季，例如 115Q2")
    args = parser.parse_args()
    year, part = args.as_of.split("Q")
    last = int(year) * 4 + int(part) - 1

    codes = gazetteer()
    counties = {county: code[:5] for (county, _), code in codes.items()}
    with zipfile.ZipFile(args.seasons[-1]) as archive:
        letters = county_letters(archive, counties)
    names = {code: name for name, code in counties.items()}
    projects = read_projects(args.projects, letters)
    find, contracts, homes = finder(projects), {}, {}
    with Pool() as pool:
        for sold, seen in pool.imap(read_season, args.seasons):
            contracts.update({row[0]: row[1:] for row in sold})
            homes.update({row[0]: row[1:] for row in seen})

    by_county, town_sales, matched = collections.defaultdict(list), collections.Counter(), 0
    for letter, town, name, when, cancelled in contracts.values():
        if cancelled or letter not in letters or when > last:
            continue
        county = letters[letter]
        by_county[county].append(when)
        if when > last - 4:
            town_sales[county, town] += 1
        project = find(county, town, name)
        if project:
            project["sold"][when] += 1
            matched += 1
    by_home = collections.defaultdict(list)
    for letter, layer, when, price in homes.values():
        if letter in letters and FIRST <= when <= last:
            by_home[letters[letter]].append((layer, when, price))
    markets = {c: Market([p for p in projects if p["county"] == c], by_county[c], by_home[c], last) for c in names if by_county[c]}

    samples = {c: markets[c].points(last) for c in CITIES}
    slope, intercepts = fit(samples)
    base_error = math.sqrt(statistics.fmean(quality(samples[c], intercepts[c], slope)[0] ** 2 for c in CITIES))
    total = [y for s in samples.values() for _, y in s]
    unexplained = sum((y - intercepts[c] - slope * x) ** 2 for c, s in samples.items() for x, y in s)
    r2 = 1 - unexplained / sum((y - statistics.fmean(total)) ** 2 for y in total)

    result = {}
    for c, market in sorted(markets.items()):
        sales = market.sales(last)
        if sales < 1 or market.stock(last - 4) < 1:
            continue
        entry = {"name": names[c], "stock": market.stock(last), "sales": sales, "supply": market.supply(last),
                 "exit_rate": round(market.exit_rate(last), 3), "yearly_sales": [market.sales(q) for q in range(last - 16, last + 1, 4)]}
        sample = samples.get(c)
        if sample is None and statistics.median(entry["yearly_sales"]) >= MIN_SALES:
            sample = market.points(last)
            intercept = statistics.fmean(y - slope * x for x, y in sample)
            if quality(sample, intercept, slope)[1] >= MIN_R2:
                intercepts[c] = intercept
        if c in intercepts:
            entry.update(intercept=round(intercepts[c], 4), error_scale=round(max(1.0, quality(sample, intercepts[c], slope)[0] / base_error), 2),
                         history={"from": f"{(FIRST + 4) // 4}Q{(FIRST + 4) % 4 + 1}",
                                  "months": [round(months_of_stock(market.stock(q), market.sales(q)), 1) for q in range(FIRST + 4, last + 1)],
                                  "index": [round(math.exp(market.index[q] - market.index[last]) * 100, 1) for q in range(FIRST + 4, last + 1)]})
        result[c] = entry

    towns = {}
    for (county, town), code in codes.items():
        c = code[:5]
        here = [p for p in projects if p["county"] == c and p["town"] == town and p["filed"] and p["filed"] <= last]
        active = [p for p in here if not (p["done"] and p["done"] <= last)]
        if len(active) >= MIN_PROJECTS:
            towns[code] = [sum(left(p, last) for p in active), town_sales[c, town], sum(p["units"] for p in here if p["filed"] > last - 4)]
    seen = [math.exp(x) for s in samples.values() for x, _ in s]
    kept = sum(when <= last and not gone for _, _, _, when, gone in contracts.values())
    tests = [score(backtest(markets, last, n)) for n in range(1, YEARS + 1)]
    data = {
        "version": "0.2.0", "as_of": args.as_of,
        "source": {"text": "內政部實價登錄與預售屋建案備查開放資料，由 tools/build_market_basis.py 彙整", "url": "https://plvr.land.moi.gov.tw/DownloadOpenData"},
        "model": {"slope": round(slope, 4), "local_share": round(local_slope(samples) / slope, 2), "r2": round(r2, 2), "observed_months": [round(min(seen)), round(max(seen))],
                  "error_by_year": [t["error"] for t in tests], "tests": tests, "matched": round(matched / kept, 2),
                  "quarters": last - FIRST - 3, "cities": len(CITIES)},
        "counties": result, "towns": towns,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace('"counties":{', '"counties":{\n').replace("},\"", "},\n\"") + "\n", encoding="utf-8")
    print(f"建案 {len(projects)}、契約 {kept}（對上 {matched / kept:.0%}）、成屋 {len(homes)}；推房價的縣市：{'、'.join(e['name'] for e in result.values() if 'intercept' in e)}")
    print(json.dumps(data["model"], ensure_ascii=False))


if __name__ == "__main__":
    main()
