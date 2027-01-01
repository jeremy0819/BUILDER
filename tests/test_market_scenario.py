# -*- coding: utf-8 -*-
"""市況模擬：戶數要對得上、假設變差房價不能變好、算不出來就不給數字。"""
import json
import math

import pytest

from core.redcf.market_scenario import load_market_basis, run_market_scenario
from tools.build_market_basis import finder, fit, price_index

BASIS = load_market_basis()
CITIES = [c for c, e in BASIS["counties"].items() if "intercept" in e]
SMALL = {   # 合成資料，方便手算
    "version": "t", "as_of": "115Q2", "source": {},
    "model": {"slope": -0.1, "observed_months": [10, 100], "error_by_year": [0.03, 0.05, 0.12]},
    "counties": {
        "00001": {"name": "甲", "stock": 1000, "sales": 240, "supply": 340, "exit_rate": 0.1,
                  "yearly_sales": [500, 300, 700, 250, 240], "intercept": 0.4, "error_scale": 2.0},
        "00002": {"name": "乙", "stock": 100, "sales": 50, "supply": 20, "exit_rate": 0.0, "yearly_sales": [50] * 5},
    },
    "towns": {"00001010": [90, 30, 12]},
}


def run(**request):
    return run_market_scenario({"area": "00001", **request}, SMALL)


def test_第一年_和手算一致():
    year = run(price=50)["years"][0]
    assert year["exits"] == 100 and year["stock"] == 1000 - 100 + 340 - 240
    assert year["months"] == pytest.approx(50)
    assert year["index"] == pytest.approx(math.exp(0.4 - 0.1 * math.log(50)))
    assert year["price"] == pytest.approx(50 * year["index"])
    assert year["index_high"] / year["index"] == pytest.approx(math.exp(0.03 * 2))


def test_三年的戶數_沒有憑空多出或消失():
    result = run(sales=300, supply=500)
    years = result["years"]
    assert 1000 + 3 * 500 == pytest.approx(years[-1]["stock"] + sum(y["sold"] + y["exits"] for y in years))
    assert result["unsold_completed"] == pytest.approx(sum(y["exits"] for y in years))


def test_賣得再多_也不會賣超過手上的房子():
    year = run(sales=99999)["years"][0]
    assert year["sold_out"] and year["stock"] == 0 and year["sold"] == 1000 - 100 + 340


def test_超出歷史範圍_只算到邊界並標示():
    year = run(sales=12)["years"][0]
    assert year["beyond_history"] and year["months"] > 100
    assert math.log1p(year["change"]) == pytest.approx(0.4 - 0.1 * math.log(100))


def test_一戶都賣不掉_月數算不出來():
    year = run(sales=0)["years"][0]
    assert year["months"] is None and year["beyond_history"]


def test_賣光之後_是沒房子可賣_不是賣不動():
    """賣光後下一年賣出 0 戶。用實際賣出算月數，會把它當成歷史上最滯銷的一年。"""
    for year in run(sales=5000, supply=0)["years"]:
        assert year["stock"] == 0 and year["months"] == 0 and year["capped"] == "low" and year["change"] > 0


@pytest.mark.parametrize("code", CITIES)
@pytest.mark.parametrize("supply", [0, None])
def test_推案固定時_賣得越多_三年後房價不會越低(code, supply):
    entry = BASIS["counties"][code]
    ends = [run_market_scenario({"area": code, "sales": round(entry["sales"] * k / 4), "supply": supply})["years"][-1]["index"]
            for k in range(33)]
    assert ends == sorted(ends)


def test_碰到歷史邊界_要說出是哪一側算不出來():
    assert run(sales=12)["open_side"] == ["high"]
    assert run(sales=5000, supply=0)["open_side"] == ["low"]
    assert run()["open_side"] == []


def test_超出範圍_看的是這個縣市自己的歷史():
    basis = json.loads(json.dumps(SMALL))
    basis["counties"]["00001"]["history"] = {"months": [55, 70]}
    result = run_market_scenario({"area": "00001"}, basis)
    assert result["own_range"] == [55, 70]
    first = result["years"][0]
    assert 10 < first["months"] < 55 and first["beyond_history"] and first["capped"] is None


def test_預設情境_和手算一致():
    presets = {p["id"]: (p["sales"], p["supply"]) for p in run()["presets"]}
    assert presets == {"same": (240, 340), "weaker": (168, 340), "half": (120, 340), "usual": (300, 340), "fewer": (240, 170), "more": (240, 510)}


def test_一年只賣幾戶_要標出樣本太少():
    basis = json.loads(json.dumps(SMALL))
    assert not run_market_scenario({"area": "00001"}, basis)["few_sales"]
    basis["counties"]["00002"]["sales"] = 3
    assert run_market_scenario({"area": "00002"}, basis)["few_sales"]


def test_沒有穩定關係的縣市_只有庫存沒有房價():
    result = run_market_scenario({"area": "00002", "price": 50}, SMALL)
    assert result["price_reason"] and all("index" not in y and "price" not in y for y in result["years"])
    assert result["years"][0]["stock"] == 70


def test_行政區只給庫存事實_推算仍用縣市():
    town = run_market_scenario({"area": "00001010"}, SMALL)
    assert town["town"] == {"stock": 90, "sales": 30, "supply": 12, "months": 36, "few_sales": False}
    assert town["years"] == run()["years"]


@pytest.mark.parametrize("bad", [{"sales": -1}, {"stock": "多"}, {"supply": float("nan")}, {"sales": True}, {"stock": 1e308}, {"area": "99999"}])
def test_不合理的輸入_直接報錯(bad):
    with pytest.raises(ValueError):
        run(**bad)


@pytest.mark.parametrize("code", CITIES)
def test_每個縣市_賣得少或推得多_房價都不會比較好(code):
    base = run_market_scenario({"area": code})
    now = base["start"]
    for worse in ({"sales": now["sales"] * 0.5}, {"supply": now["supply"] * 2}, {"stock": now["stock"] * 2}):
        assert run_market_scenario({"area": code, **worse})["years"][2]["index"] <= base["years"][2]["index"]
    better = run_market_scenario({"area": code, "sales": now["sales"] * 1.5})
    assert better["years"][2]["index"] > base["years"][2]["index"]


def test_隨附資料_欄位齊全_誤差逐年變大_而且只有合計():
    model = BASIS["model"]
    assert model["slope"] < 0 and 0.5 < model["r2"] < 1
    assert model["error_by_year"] == sorted(model["error_by_year"])
    assert {"63000", "64000", "65000", "66000", "67000", "68000"} <= set(CITIES)
    for code in CITIES:
        history = BASIS["counties"][code]["history"]
        assert len(history["months"]) == len(history["index"]) == model["quarters"] and history["index"][-1] == 100
    allowed = {"name", "stock", "sales", "supply", "exit_rate", "yearly_sales", "intercept", "error_scale", "history"}
    assert all(set(e) <= allowed for e in BASIS["counties"].values())
    assert all(len(code) == 8 and len(row) == 3 for code, row in BASIS["towns"].items())
    json.dumps(run_market_scenario({"area": "65000"}), allow_nan=False)


def test_彙整工具_迴歸找得回已知的斜率():
    samples = {c: [(x, a - 0.09 * x) for x in (2.0, 3.0, 4.5)] for c, a in (("甲", 0.3), ("乙", 0.5))}
    slope, intercepts = fit(samples)
    assert slope == pytest.approx(-0.09) and intercepts == pytest.approx({"甲": 0.3, "乙": 0.5})


def test_彙整工具_成交組成改變不會被當成漲價():
    first = 110 * 4 + 2
    homes = [("便宜", q, 20.0) for q in (first, first + 1) for _ in range(6)] + [("貴", first + 1, 80.0)] * 50 + [("貴", first, 80.0)] * 5
    assert price_index(homes, first + 1)[first + 1] == pytest.approx(0)


def test_彙整工具_對不上唯一建案就不猜():
    projects = [{"county": "1", "town": "甲區", "name": n} for n in ("合成一期", "合成二期", "測試?樓")]
    find = finder(projects)
    assert find("1", "甲區", "合成一期") is projects[0]
    assert find("1", "甲區", "合成") is None
    assert find("1", "甲區", "測試大樓") is projects[2]
    assert find("1", "乙區", "合成一期") is None
