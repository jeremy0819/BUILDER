# -*- coding: utf-8 -*-
"""
core/redcf/massing.py — 依容積條件推標準層要蓋幾層
==================================================
只重複既有的標準層，直到再加一層就超出允建容積。容積是否超出由 calc_容積查核 判斷，這裡沒有第二套算法。
"""
import copy
import re

from core.redcf.capacity import calc_容積查核
from core.redcf.inputs import check_inputs

MOST_FLOORS = 60


def is_basement(floor: dict) -> bool:
    return str(floor.get("樓層", "")).startswith("B")


def is_above_ground(floor: dict) -> bool:
    """1F、2F…；屋突（R1F）與夾層（1MF）不算一層。"""
    return re.fullmatch(r"\d+F", str(floor.get("樓層", ""))) is not None


def fit_typical_floors(engine: dict) -> dict:
    """回傳 {"floors": 最多幾層, "engine": 換成這個層數的輸入}。一層都放不下時 floors 為 0，engine 原樣。"""
    check_inputs(engine["params"])
    above = [f for f in engine["floors"] if is_above_ground(f)]
    if not above or not (above[-1].get("計容積") or 0) > 0:
        raise ValueError("沒有標準層，或標準層沒有計容積，推不出層數")
    typical, others = above[-1], [f for f in engine["floors"] if not is_above_ground(f)]
    below = [f for f in others if is_basement(f)]
    roof = [f for f in others if not is_basement(f)]

    def with_floors(n: int) -> list:
        return below + [{**typical, "樓層": f"{i}F"} for i in range(1, n + 1)] + roof

    n = 0
    while n < MOST_FLOORS and round(calc_容積查核(engine["params"], with_floors(n + 1))["容積餘量"], 2) >= 0:
        n += 1
    fitted = copy.deepcopy(engine)
    if n:
        fitted["floors"] = copy.deepcopy(with_floors(n))
    return {"floors": n, "engine": fitted}
