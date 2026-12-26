# -*- coding: utf-8 -*-
"""
core/redcf/consent.py — 同意門檻（都市更新條例第 37 條）的唯一來源
==================================================================
比率與說明文字只寫在 consent_rules.json；前端的 consent-rules.js 由它產生。

「超過」不含剛好等於：48 戶的四分之三是 36 戶，要 37 戶才算超過。
只算戶數。條文同時要求土地與建物面積達到同一比率，本模組沒有這些資料，不判定是否通過。
"""
import json
import pathlib

_RULES = json.loads((pathlib.Path(__file__).with_name("consent_rules.json")).read_text(encoding="utf-8"))
_DANGER = ("危老", "danger_building")


def load_consent_rules() -> dict:
    return json.loads(json.dumps(_RULES))


def consent_rule(case_type: str = "都更", route: str = None) -> dict:
    """案件類型＋劃定方式 → 適用的那一條。沒有指定劃定方式就用最高的五分之四，不低估。"""
    if case_type in _DANGER:
        return dict(_RULES["danger_building"])
    wanted = route or _RULES["default_route"]
    for rule in _RULES["routes"]:
        if rule["id"] == wanted:
            return dict(rule)
    raise ValueError(f"未知的劃定方式：{route}")


def consent_threshold(case_type: str = "都更", route: str = None) -> float:
    rule = consent_rule(case_type, route)
    return rule["num"] / rule["den"]


def required_households(total: int, case_type: str = "都更", route: str = None) -> int:
    """最少要幾戶同意。用整數算，避免 0.8 這種小數在邊界上多一戶或少一戶。"""
    rule, total = consent_rule(case_type, route), int(total)
    if total <= 0:
        return 0
    if rule["num"] == rule["den"]:
        return total
    return total * rule["num"] // rule["den"] + 1


def consent_requirement(total: int, case_type: str = "都更", route: str = None) -> dict:
    """給畫面用的一份說明：適用哪一條、比率、最少戶數，以及沒有算進去的條件。"""
    rule = consent_rule(case_type, route)
    notes = [] if rule["num"] == rule["den"] else [_RULES["notes"]["area"], _RULES["notes"]["exemption"]]
    note = "public" if rule["id"] == "public" else rule.get("note")
    if note:
        notes.append(_RULES["notes"][note])
    return {"route": rule["id"], "label": rule["label"], "basis": rule["basis"], "text": rule["text"],
            "threshold": rule["num"] / rule["den"], "total": int(total),
            "required": required_households(total, case_type, route),
            "law": _RULES["law"], "source": rule.get("source", _RULES["source"]), "notes": notes}
