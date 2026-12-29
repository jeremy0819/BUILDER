# -*- coding: utf-8 -*-
"""
core/redcf/review_cost.py — 送審口徑的共同負擔
==============================================
`finance.calc_共同負擔` 用發包經驗值估開發成本；送權利變換計畫時，利息與管理費要照主管機關的
提列基準逐項算。試算的管理費跟著總銷走，送審的跟著成本走，所以售價越低，送審的共同負擔比高出越多；
售價高的案子也可能反過來。地主看到的是送審的數字，所以兩個都要給。

工程、管維、權變三項沿用 finance 的結果，本模組只重算利息、營業稅與管理費，再加上容積移轉費用：
  D 利息 ＝（拆遷補償＋H）×利率×年期 ＋（A＋C−拆遷補償）×利率×年期×0.5
  人事行政＝（A＋C）×費率；風險＝（A＋C＋D＋信託＋人事行政＋H）×費率
  營業稅＝（總價值−共同負擔）×（不含營業稅的共同負擔÷總價值）×5%，財政部 109 年 9 月 14 日台財稅字第
  10900611910 號令第 1 點第 1 款。公共設施用地負擔本模組沒有這個輸入，當作 0。
  銷售管理＝實施者分得的價值×費率。實施者以房地折價抵付，分得的價值就是共同負擔，所以營業稅和銷售管理要解聯立。
費率與級距只寫在 review_cost_basis.json。目前只有新北市的基準，其他縣市只能當參考。
"""
import json
import pathlib

_BASIS = json.loads(pathlib.Path(__file__).with_name("review_cost_basis.json").read_text(encoding="utf-8"))
_REVIEW_MODE = "全案管理"
REVIEW_ITEMS = ("A工程費用", "B管維費用", "C權變費用", "D貸款利息", "E稅捐", "F管理費用", "H容積移轉費用")


def load_review_basis() -> dict:
    return json.loads(json.dumps(_BASIS))


def _tier(value: float, limits: list) -> int:
    return sum(1 for limit in limits if value >= limit)


def _sales_fee(value: float) -> float:
    fee, lower = 0.0, 0.0
    for upper, rate in _BASIS["sales"]:
        top = value if upper is None else min(value, upper)
        fee += max(0.0, top - lower) * rate
        if upper is None or value <= upper:
            break
        lower = upper
    return fee


def loan_months(above: int, below: int) -> int:
    """施工月數（地下第一層 4 個月、其餘每層 2 個月、地上每層 1 個月）再加 12 個月。"""
    loan = _BASIS["loan"]
    basement = loan["basement_first_months"] + (below - 1) * loan["basement_next_months"] if below > 0 else 0
    return basement + above * loan["above_months"] + loan["extra_months"]


def calc_送審共同負擔(投: dict, 基地面積: float, 總樓地板坪: float, 戶數: int, 地上層: int, 地下層: int) -> dict:
    """投＝calc_投報全案 的輸出（單位：萬元）。回傳送審口徑的各科目與共同負擔比。"""
    if 投.get("模式") != _REVIEW_MODE:
        raise ValueError("只有權利變換（全案管理）才有送審口徑")
    明細, 總銷 = 投["_明細"], 投["總銷"]
    A, B, C = 投["A工程費用"], 投["B管維費用"], 投["C權變費用"]
    H, 拆遷, 信託 = 投["H容積移轉費用"], 明細["拆遷補償"], 明細["信託公基金"]
    loan = _BASIS["loan"]
    利率 = loan["own_ratio"] * loan["own_rate"] + (1 - loan["own_ratio"]) * loan["bank_rate"]
    月數 = loan_months(地上層, 地下層)
    年 = 月數 / 12
    D = (拆遷 + H) * 利率 * 年 + (A + C - 拆遷) * 利率 * 年 * 0.5
    人事率 = _BASIS["personnel"]["rates"][_tier(基地面積, _BASIS["personnel"]["site_sqm"])][_tier(戶數, _BASIS["households"])]
    風險率 = _BASIS["risk"]["rates"][_tier(總樓地板坪, _BASIS["risk"]["gross_ping"])][_tier(戶數, _BASIS["households_risk"])]
    人事 = (A + C) * 人事率
    風險 = (A + C + D + 信託 + 人事 + H) * 風險率
    固定 = A + B + C + D + 明細["印花稅"] + 信託 + 人事 + 風險 + H
    共同負擔 = 固定
    for _ in range(60):          # 銷售費率最高 6%、營業稅 5%，每次誤差縮小十倍左右，60 次遠多於需要
        銷售 = _sales_fee(共同負擔)
        營業稅 = max(0.0, 總銷 - 共同負擔) * (固定 + 銷售) / 總銷 * _BASIS["vat"]["rate"] if 總銷 else 0.0
        共同負擔 = 固定 + 銷售 + 營業稅
    E = 營業稅 + 明細["印花稅"]
    return {
        "A工程費用": A, "B管維費用": B, "C權變費用": C, "D貸款利息": D, "E稅捐": E,
        "F管理費用": 信託 + 人事 + 銷售 + 風險, "H容積移轉費用": H, "共同負擔": 共同負擔,
        "共負比": 共同負擔 / 總銷 if 總銷 else 0.0, "地主分回價值": 總銷 - 共同負擔,
        "_明細": {"貸款利率": 利率, "貸款月數": 月數, "人事行政費率": 人事率, "風險管理費率": 風險率,
                 "營業稅": 營業稅, "人事行政": 人事, "銷售管理": 銷售, "風險管理": 風險, "信託": 信託},
    }
