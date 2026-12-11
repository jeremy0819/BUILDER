"""Build apps/web/demo-block.js: Core input tables for the synthetic demo block on the homepage.

The homepage's demo chapter only picks rows from these tables and sends them to the in-browser Core.
Every number it shows comes back from Core; nothing here is a result except `fit`, which Core decides
offline (the highest tower that raises no VOLUME_EXCEEDED warning at each bonus step).

Usage: python tools/build_demo_block.py [--check]
"""
import argparse
import json
import math
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tools/demo-block/source.json"
TARGET = ROOT / "apps/web/demo-block.js"
TOWERS = range(6, 25)
BONUS_STEPS = [round(0.05 * i, 2) for i in range(11)]
STAGES = [("S1", "整合中"), ("S8", "審議中"), ("S10", "施工中")]
# BUILDER's own illustrative decision inputs (tests/test_decision.py IMPL and OUR); not estimates for this block.
DECISION_INPUTS = {"mgmt_fee": 14700, "advance": 3000, "operating": 1200, "我方收入": 9000, "我方投入": 2500}


def tables(src):
    d, m = src["design"], src["market"]
    towers = {}
    for n in TOWERS:
        units = n * d["units_per_floor"]
        cars = units + 4
        levels = max(2, math.ceil(cars * 40 / d["basement_area"]))
        floors = [{"啟用": True, "樓層": f"B{i}F", "樓板": d["basement_area"], "計容積": 0.0, "梯廳": 0.0, "安全梯": 0.0, "陽台": 0.0}
                  for i in range(levels, 0, -1)]
        floors += [{"啟用": True, "樓層": p["id"], "樓板": d["podium_gross"], "計容積": float(p["counted"]), "梯廳": 0.0,
                    "安全梯": d["stair"], "陽台": 0.0} for p in d["podium"]]
        floors += [{"啟用": True, "樓層": f"{i + 3}F", "樓板": float(d["tower_plate"]), "計容積": float(d["tower_counted"]),
                    "梯廳": d["lobby"], "安全梯": d["stair"], "陽台": d["balcony"]} for i in range(n)]
        floors.append({"啟用": True, "樓層": "R1F", "樓板": d["roof_area"], "計容積": 0.0, "梯廳": 0.0, "安全梯": 0.0, "陽台": 0.0})
        towers[str(n)] = {"floors": floors, "戶數": units, "車位數": cars}
    total_m2 = sum(u["m2"] for u in src["units"])
    owners = [{"owner_id": u["id"], "land_share": round(u["m2"] / total_m2, 6), "pre_building_area_sqm": u["m2"],
               "pre_value": round(u["ping"] * m["price_old"] * u["fac"], 2), "consent": "unknown", "min_unit_eligible": True}
              for u in src["units"]]
    base = {
        "案件名稱": "示範街廓（虛構）", "基地面積": float(src["site"]["area"]), "人行廣場": 0.0, "容積率": float(src["site"]["far"]),
        "容積移轉": 0.0, "公設比": d["share_ratio"], "梯廳免計基準": 5, "陽台免計基準": 10, "面積表計入容積": 0.0,
        "店舖坪數": float(d["shop_ping"]), "店舖單價": float(m["shop_price"]), "車位單價": float(m["car_price"]),
        "權變戶數": len(src["units"]), "土融土地成本": 0.0, "地價": 0.0,
        "財務覆寫": {"月租金每戶": float(m["rent"]), "安置月數": m["relocation_months"]},
    }
    return base, towers, owners


def engine(base, towers, owners, bonus, n, price, cost):
    t = towers[str(n)]
    params = dict(base, 獎勵率=bonus, 住宅單價=float(price), 營造單價=float(cost), 戶數=t["戶數"], 車位數=t["車位數"])
    return {"params": params, "floors": t["floors"], "case_type": "都更", "mode": "全案管理", "owners": owners}


def groups(src, owners):
    by_value, order = {}, []
    units = {u["id"]: u for u in src["units"]}
    names = {b["id"]: b["name"] for b in src["buildings"]}
    for o in owners:
        if o["pre_value"] not in by_value:
            by_value[o["pre_value"]] = []
            order.append(o["pre_value"])
        by_value[o["pre_value"]].append(o["owner_id"])
    out = []
    for v in order:
        members = by_value[v]
        u = units[members[0]]
        if u["kind"] == "house":
            label = names[u["bld"]] + "（每戶）"
        else:
            blds = "、".join(dict.fromkeys(units[x]["bld"] for x in members))
            label = f"{blds} 棟 {u['floor']} 樓" + ("店面" if u["kind"] == "shop" else "")
        out.append({"label": label, "members": members})
    return out


def build():
    sys.path.insert(0, str(ROOT))
    from core.redcf import api
    from core.redcf._version import CORE_VERSION
    src = json.loads(SOURCE.read_text(encoding="utf-8"))
    base, towers, owners = tables(src)
    fit = []
    for b in BONUS_STEPS:
        ok = [n for n in TOWERS
              if "VOLUME_EXCEEDED" not in [w["code"] for w in api.calculate(engine(base, towers, owners, b, n, 80, 24))["warnings"]]]
        fit.append({"bonus": b, "floors": max(ok)})
    data = {
        "meta": {"core_version": CORE_VERSION, "note": src["_note"], "typ_h": src["design"]["typ_h"],
                 "podium_h": round(sum(p["h"] for p in src["design"]["podium"]), 2), "podium_floors": len(src["design"]["podium"]), "price_old": src["market"]["price_old"],
                 "shop_price": src["market"]["shop_price"]},
        "base_params": base, "towers": towers, "owners": owners, "groups": groups(src, owners), "fit": fit,
        "stages": [{"id": s, "label": label} for s, label in STAGES], "decision_inputs": DECISION_INPUTS,
        "ranges": {"bonus": [0, 0.5, 0.05], "floors": [TOWERS[0], TOWERS[-1], 1], "price": [50, 100, 1], "cost": [18, 34, 0.5]},
        "defaults": {"bonus": 0.5, "price": 80, "cost": 24, "stage": "S8"},
    }
    return ("/* 由 tools/build_demo_block.py 產生：示範街廓（虛構）的 Core 輸入表。首頁只挑表送進 Core，不自行計算。請勿手改。 */\n"
            "window.DEMO_BLOCK=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="fail if apps/web/demo-block.js is out of date")
    text = build()
    if ap.parse_args().check:
        if not TARGET.exists() or TARGET.read_text(encoding="utf-8") != text:
            raise SystemExit("apps/web/demo-block.js is out of date: run python tools/build_demo_block.py")
        print("PASS: demo-block.js matches its source and Core")
        return
    TARGET.write_text(text, encoding="utf-8")
    print(f"wrote {TARGET.relative_to(ROOT)}: {len(text) // 1024} KiB")


if __name__ == "__main__":
    main()
