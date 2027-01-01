# -*- coding: utf-8 -*-
"""
core/redcf/market_scenario.py — 市況模擬：假設銷售量與推案量，推算預售庫存與房價
================================================================================
這不是預測。使用者先假設「一年賣幾戶、一年新推幾戶」，本模組才推得出庫存；房價再由庫存月數換算。

庫存月數 ＝ 未售預售戶數 ÷ 每月銷售戶數
房價年變動（對數）＝ 縣市截距 ＋ 斜率 × ln(庫存月數)

斜率與截距由 tools/build_market_basis.py 從實價登錄與預售屋備查資料算出，連同樣本外回測誤差
存在 market_basis.json。這個關係只在「同一年」成立：拿現在的庫存月數去猜下一年房價，歷史上沒有解釋力。

本模組不改變任何既有結果，所以 CORE_VERSION 不變；自己的版本在 market_basis.json 的 version。
"""
import json
import math
import pathlib

_BASIS = pathlib.Path(__file__).with_name("market_basis.json")
YEARS = 3
MOST = 10_000_000   # 輸入上限，只用來擋打錯的數字；全台一年的買賣移轉約三十萬棟
FEW = 30            # 一年賣不到這個戶數，月數沒有參考價值


def load_market_basis(path=None) -> dict:
    return json.loads(pathlib.Path(path or _BASIS).read_text(encoding="utf-8"))


def months_of_stock(stock: float, sales: float):
    """賣完要幾個月；一年賣不到一戶就沒有意義，回傳 None。"""
    return stock / (sales / 12) if sales >= 1 else None


def advance_stock(stock: float, sales: float, supply: float, exit_rate: float) -> dict:
    """推進一年。完工登記後還沒賣掉的，不再是預售庫存；能賣的戶數不會超過手上有的。"""
    exits = stock * exit_rate
    available = stock - exits + supply
    sold = min(sales, available)
    return {"stock": available - sold, "sold": sold, "exits": exits}


def yearly_growth(months, intercept: float, slope: float, observed) -> tuple:
    """回傳（對數年變動, 截斷方向）。只算到六都合併的歷史邊界，不往外推；"high"＝賣得比歷史上都慢。"""
    low, high = observed
    capped = high if months is None else min(max(months, low), high)
    side = "high" if months is None or months > high else "low" if months < low else None
    return intercept + slope * math.log(capped), side


def _number(request: dict, key: str, default: float) -> float:
    value = request.get(key)
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= MOST:   # NaN 也會被擋下
        raise ValueError(f"{key} 必須是 0 到 {MOST:,} 的數字")
    return float(value)


def _presets(area: dict) -> list:
    sales, supply = area["sales"], area["supply"]
    usual = sorted(area["yearly_sales"])[len(area["yearly_sales"]) // 2]
    return [
        {"id": "same", "label": "維持近一年", "sales": sales, "supply": supply},
        {"id": "weaker", "label": "買氣再少三成", "sales": round(sales * 0.7), "supply": supply},
        {"id": "half", "label": "買氣再少一半", "sales": round(sales * 0.5), "supply": supply},
        {"id": "usual", "label": "買氣回到近五年中位數" + (f"（近一年的 {usual / sales:.1f} 倍）" if sales > 0 else ""), "sales": usual, "supply": supply},
        {"id": "fewer", "label": "推案減半", "sales": sales, "supply": round(supply * 0.5)},
        {"id": "more", "label": "推案增加五成", "sales": sales, "supply": round(supply * 1.5)},
    ]


def run_market_scenario(request: dict, basis: dict = None) -> dict:
    """request：{"area": 縣市代碼 5 碼或行政區代碼 8 碼, "stock", "sales", "supply", "price"（都可省略）}。

    沒填的用該縣市最近一年的實際數字。行政區只提供庫存事實：驗證過，行政區自己的庫存月數
    沒有比縣市的更能解釋房價，所以推算一律用縣市。
    """
    basis = basis or load_market_basis()
    code = str(request.get("area") or "")
    area = basis["counties"].get(code[:5])
    if area is None:
        raise ValueError("沒有這個縣市的預售資料")
    stock = _number(request, "stock", area["stock"])
    sales = _number(request, "sales", area["sales"])
    supply = _number(request, "supply", area["supply"])
    price = _number(request, "price", 0.0) or None

    town = basis["towns"].get(code) if len(code) == 8 else None
    result = {
        "schema": "market-scenario-0.2", "basis_version": basis["version"], "as_of": basis["as_of"],
        "area": {"code": code[:5], "name": area["name"]},
        "start": {"stock": stock, "sales": sales, "supply": supply, "months": months_of_stock(stock, sales), "price": price},
        "actual": {"stock": area["stock"], "sales": area["sales"], "supply": area["supply"],
                   "months": months_of_stock(area["stock"], area["sales"])},
        "town": town and {"stock": town[0], "sales": town[1], "supply": town[2], "months": months_of_stock(town[0], town[1]),
                          "few_sales": town[1] < FEW},
        "presets": _presets(area), "history": area.get("history"),
        "model": basis["model"], "source": basis["source"],
        "few_sales": area["sales"] < FEW,
        "price_reason": None if "intercept" in area else "這個縣市的庫存和房價沒有穩定的關係，所以只推庫存，不推房價",
    }
    own = area.get("history", {}).get("months")
    result["own_range"] = [min(own), max(own)] if own else None   # 這個縣市自己走過的範圍，不借用別的縣市
    years, total = [], 0.0
    for n in range(1, YEARS + 1):
        step = advance_stock(stock, sales, supply, area["exit_rate"])
        stock = step["stock"]
        # 用假設的銷售速度，不用實際賣出的戶數：賣光之後賣出是 0，那是沒房子可賣，不是賣不動。
        months = months_of_stock(stock, sales)
        year = {"year": n, "stock": stock, "sold": step["sold"], "exits": step["exits"], "months": months,
                "sold_out": step["sold"] < sales}
        if "intercept" in area:
            growth, year["capped"] = yearly_growth(months, area["intercept"], basis["model"]["slope"], basis["model"]["observed_months"])
            year["beyond_history"] = bool(year["capped"]) or not own or not min(own) <= months <= max(own)
            total += growth
            error = basis["model"]["error_by_year"][n - 1] * area["error_scale"]
            year.update(change=math.expm1(growth), index=math.exp(total), index_low=math.exp(total - error), index_high=math.exp(total + error))
            if price:
                year.update(price=price * year["index"], price_low=price * year["index_low"], price_high=price * year["index_high"])
        years.append(year)
    result["years"] = years
    # 有任何一年碰到邊界，實際只會更偏：那一側的界線算不出來，不能給一個看起來確定的數字。
    result["open_side"] = sorted({y["capped"] for y in years if y.get("capped")})
    result["unsold_completed"] = sum(y["exits"] for y in years)
    return result
