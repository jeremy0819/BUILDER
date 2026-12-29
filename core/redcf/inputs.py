# -*- coding: utf-8 -*-
"""
core/redcf/inputs.py — 輸入檢查
================================
每一條計算路徑（試算、推樓層、演練）都先過這一關，說的才會是真正的原因。
"""


def check_inputs(P: dict) -> None:
    """不可能的輸入直接說出來，不往下算。這裡只擋打錯的數字，不判斷設計好壞。"""
    names = ("基地面積", "人行廣場", "容積率", "獎勵率", "容積移轉", "容積移轉費用", "拆除費用", "其他工程費用", "鑽探費用", "鄰房鑑定費用", "公設比", "住宅單價", "店舖坪數", "店舖單價",
             "車位數", "車位單價", "營造單價", "戶數", "權變戶數", "土融土地成本", "地價")
    for name in names:
        value = P.get(name)
        if value is not None and not 0 <= value <= 1e12:   # NaN 與無限大也會被擋下
            raise ValueError(f"{name}要是 0 以上的合理數字")
    if not P["基地面積"] > 0:
        raise ValueError("基地面積要大於 0")
    if P["基地面積"] > 1e7:
        raise ValueError("基地面積超過 1,000 公頃，請確認單位是平方公尺")
    if P.get("人行廣場", 0) >= P["基地面積"]:
        raise ValueError("退縮／人行廣場不能比基地還大")
    if P.get("公設比", 0) >= 1:
        raise ValueError("公設比要小於 100%")
    比例 = P.get("地主分配比例")
    if 比例 is not None and not 0 < 比例 < 1:
        raise ValueError("地主分配比例要大於 0%、小於 100%")
    戶 = P.get("戶數")
    if 戶 is not None and (戶 < 1 or 戶 != int(戶)):
        raise ValueError("地主戶數要是 1 以上的整數")
