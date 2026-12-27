# -*- coding: utf-8 -*-
"""
core/redcf/risk_drill.py — 風險演練：把一連串風險事件套進同一份輸入，逐關重算
================================================================================
題材來自《整合人》沙盤；差別在於遊戲的分數是設計出來的，這裡的數字全部由 recompute 算出。

一個事件只做一件事：改變計算輸入。沒有對應輸入的事件（同意書撤回、程序瑕疵……）
標示 unmodelled，不給數字。幅度來自 risk_deck.json 或呼叫端，都是假設，不是機率。

本模組沒有財務公式，也不改變任何既有結果，所以 CORE_VERSION 不變。
"""
import copy
import hashlib
import json
import pathlib

from core.redcf._version import CORE_VERSION
from core.redcf.finance import 財務率預設
from core.redcf.recompute import input_hash, recompute

METRICS = ("return_rate", "shared_cost_ratio", "total_sales", "owner_return_value", "remaining_floor_area")
_DECK = pathlib.Path(__file__).with_name("risk_deck.json")


def load_risk_deck(path=None) -> dict:
    return json.loads(pathlib.Path(path or _DECK).read_text(encoding="utf-8"))


def draw_risk_events(seed, deck: dict = None) -> list:
    """每個階段抽一張，回傳事件 id。同一個 seed 永遠抽到同一局（不用 random，避免跨版本差異）。"""
    deck = deck or load_risk_deck()
    drawn = []
    for stage in deck["stages"]:
        pool = [e["id"] for e in deck["events"] if e["stage"] == stage]
        digest = hashlib.sha256(f"{seed}:{stage}".encode("utf-8")).hexdigest()
        drawn.append(pool[int(digest, 16) % len(pool)])
    return drawn


def run_risk_drill(engine: dict, steps: list, deck: dict = None) -> dict:
    """依序套用 steps，回傳每一關的前後結果。純函式：不改動傳入的 engine。

    steps：[{"event": id, "size": 幅度（可省略）, "response": 對策 id（可省略）}]
    每一關回傳 hit（不處理的結果）與 after（選了對策的結果）；下一關從 after 接著算，
    所以各關的差額會受順序影響，不能當成單獨歸因（要歸因請用 attribute）。
    """
    deck = deck or load_risk_deck()
    events = {e["id"]: e for e in deck["events"]}
    ids = [s.get("event") for s in steps]
    if len(set(ids)) != len(ids):
        raise ValueError("同一局不能重複出現同一個事件")

    current = copy.deepcopy(engine)
    base = before = _measure(current)
    ledger = []
    for step in steps:
        event = _find(events, step.get("event"), "事件")
        size = _size(event, step.get("size"))
        response = None
        if step.get("response") is not None:
            response = _find({r["id"]: r for r in event["responses"]}, step["response"], "對策")

        hit_engine, hit_changes = _apply(current, event.get("effects", []), size)
        hit = _measure(hit_engine)
        after_engine, after, changes = hit_engine, hit, hit_changes
        if response:
            remaining = size * (1 - response.get("relief", 0)) if size is not None else None
            after_engine, changes = _apply(current, event.get("effects", []), remaining)
            after_engine, extra = _apply(after_engine, response.get("effects", []), None)
            changes, after = changes + extra, _measure(after_engine)

        ledger.append({
            "event": event["id"], "stage": event["stage"], "size": size,
            "response": response["id"] if response else None,
            "modelled": bool(event.get("effects")),
            "moved": hit != before,   # 有對應輸入、結果卻沒動：這份輸入沒有那個項目（例如安置戶數是 0）
            "changes": changes,
            "hit": hit, "hit_delta": _delta(before, hit),
            "after": after, "after_delta": _delta(before, after),
        })
        current, before = after_engine, after

    numbered = [s for s in ledger if s["modelled"]]
    worst = min(numbered, key=lambda s: s["after_delta"]["return_rate"], default=None)
    return {
        "deck_version": deck["deck_version"], "core_version": CORE_VERSION,
        "input_hash": input_hash(engine), "final_input_hash": input_hash(current),
        "base": base, "final": before, "total_delta": _delta(base, before),
        "worst": worst["event"] if worst and worst["after_delta"]["return_rate"] < 0 else None,
        "steps": ledger,
    }


def _find(table: dict, key, kind: str) -> dict:
    if key not in table:
        raise ValueError(f"沒有這個{kind}：{key}")
    return table[key]


def _size(event: dict, size):
    if "size" not in event:
        if size is not None:
            raise ValueError(f"「{event['title']}」沒有可調的幅度")
        return None
    value = float(event["size"] if size is None else size)
    if not 0 <= value <= event["max"]:   # NaN 也會在這裡被擋下
        raise ValueError(f"「{event['title']}」的幅度要在 0 到 {event['max']} 之間")
    return value


def _measure(engine: dict) -> dict:
    result = recompute(engine)
    return {k: result[k] for k in METRICS}


def _delta(before: dict, after: dict) -> dict:
    return {k: after[k] - before[k] for k in METRICS}


def _apply(engine: dict, effects: list, size) -> tuple:
    """套用輸入變動，回傳 (新的 engine, 變動明細)。amount 是固定幅度；per 是每單位 size 的幅度。"""
    engine, changes = copy.deepcopy(engine), []
    for effect in effects:
        if effect["at"] == "floors":
            changes.append(_fit_allowed(engine))
            continue
        amount = effect["amount"] if "amount" in effect else effect["per"] * size
        params, name = engine["params"], effect["param"]
        if effect["at"] == "finance":
            params = params.setdefault("財務覆寫", {})
            before = params.get(name, 財務率預設[name])
        else:
            before = params[name]
        after = before * (1 + amount / 100) if effect["op"] == "percent" else before + amount
        params[name] = after = round(max(after, 0.0), 10)
        changes.append({"input": name, "before": before, "after": after})
    return engine, changes


def _fit_allowed(engine: dict) -> dict:
    """由上往下縮小樓板，直到計入容積不超出允建容積。本來就沒超出則不動。

    只縮到剛好，不多縮：剛好等於允建容積時能賣的最多，再縮就是少蓋少賣。
    每層占用的容積＝計容積＋梯廳與陽台超過免計的部分，縮樓板時三者一起變小。
    有圖說面積表時沒有逐層的計容積，照樓板比例分攤（分攤是假設，合計仍是面積表的數字）。
    """
    params, floors = engine["params"], sorted(_above_ground(engine["floors"]), key=_level, reverse=True)
    before = sum(f.get("樓板", 0) for f in floors)
    left = max(0.0, -_measure(engine)["remaining_floor_area"])
    sheet = params.get("面積表計入容積") or 0.0
    used = []
    for f in floors:
        slab = f.get("樓板", 0)
        counted = sheet * slab / before if sheet and before else f.get("計容積", 0)
        used.append((f, counted, counted + max(0.0, f.get("梯廳", 0) - slab * params["梯廳免計基準"] / 100)
                     + max(0.0, f.get("陽台", 0) - slab * params["陽台免計基準"] / 100)))
    for floor, counted, total in used:
        if left <= 0 or total <= 0:
            continue
        cut = min(left, total)
        for part in ("樓板", "計容積", "梯廳", "安全梯", "陽台"):
            floor[part] = floor.get(part, 0) * (1 - cut / total)
        if sheet:
            params["面積表計入容積"] -= counted * cut / total
        left -= cut
    after = sum(f.get("樓板", 0) for f in floors)
    return {"input": "地上樓板合計", "before": before, "after": round(after, 10)}


def _level(floor: dict) -> int:
    """樓層名稱 "12F" → 12；地下層、屋突等其他名稱 → 0。"""
    name = str(floor.get("樓層", ""))
    return int(name[:-1]) if name.endswith("F") and name[:-1].isdigit() else 0


def _above_ground(floors: list) -> list:
    return [f for f in floors if f.get("啟用", True) and _level(f)]
