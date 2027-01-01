# -*- coding: utf-8 -*-
"""
core/redcf/recompute.py — schema v2.0「完整可重算」引擎（M2-A）
================================================================
v1.1 合約的已知缺口：不含逐層樓板表（floors），故「從合約 JSON 重算 result」不可行，
稽核鏈斷（數字無法回放驗證）。v2.0 把重算所需的全部輸入收進 `engine` 快照，
本模組據此**從輸入重算出 result**，並可與檔內既存 result 逐欄位比對（verify）。

設計：
  - recompute(engine) → result：完全複刻 generate_examples._算 的計算鏈，
    再走既有 build_result_json（唯一 result 產生器；不新增任何公式）。
  - input_hash(engine) → sha256：對正規化序列化的輸入取雜湊，寫入 provenance，
    作為「這份 result 對應哪份輸入」的溯源指紋。
  - verify(doc) → (ok, diffs)：重算 doc['engine'] 並與 doc['result'] 比對，
    容差 0.5（面積/金額）、1e-6（比率），供 CI 與儀表板顯示「可重算驗證」。

紅線：本模組不含任何計算公式——只是「照 engine 輸入呼叫既有 core.calc_*」。
"""

import hashlib
import json
import math

from core.redcf.capacity import calc_容積查核, 平方米換坪
from core.redcf.efficiency import calc_坪效
from core.redcf.finance import calc_投報全案, 營業稅適用率, 財務率預設
from core.redcf.valuation import calc_更新前價值
from core.redcf.contract import build_result_json
from core.redcf.rights import calc_權利變換, calc_找補
from core.redcf.cashflow import calc_現金流分期
from core.redcf.inputs import check_inputs
from core.redcf.massing import is_above_ground, is_basement
from core.redcf.review_cost import REVIEW_ITEMS, calc_送審共同負擔, load_review_basis

# verify 逐欄位容差：面積/金額用絕對值 0.5；比率用 1e-6
_容差_絕對 = 0.5
_容差_比率 = 1e-6
最小車位樓板 = 30.0   # m²／個。實案約 50，機械車位較小；低於這個值多半是填錯
單價上限 = (("住宅單價", 1000, "坪"), ("車位單價", 5000, "個"), ("營造單價", 200, "坪"))   # 超過多半是把元當成萬元填
費用欄 = ("拆除費用", "鑽探費用", "鄰房鑑定費用", "其他工程費用", "容積移轉費用")
最小百分比 = 0.01       # 地主分不到 1% 不合常理，多半是把六成填成 0.6
_比率欄位 = {"efficiency_ratio", "shared_cost_ratio", "owner_return_ratio",
             "return_rate", "value_multiple"}


def _組p(params: dict) -> dict:
    """從參數 dict 組出財務 p（複刻 generate_examples._算 的 p 組法）。"""
    p = {**財務率預設,
         **{k: params[k] for k in ("住宅單價", "店舖坪數", "店舖單價", "車位數", "車位單價",
                                   "營造單價", "戶數", "權變戶數", "容積移轉費用", "拆除費用", "其他工程費用",
                                   "鑽探費用", "鄰房鑑定費用", "地主分配比例") if k in params},
         "土地成本": params.get("土融土地成本", 0.0)}
    p.update(params.get("財務覆寫", {}))
    return p


def _input_warnings(engine: dict, 容: dict, 坪: dict, 投: dict) -> list:
    """輸入彼此對不起來時的提醒。照算不擋，但要讓使用者知道哪個數字可疑。"""
    P, out = engine["params"], []
    floors = [f for f in engine["floors"] if f.get("啟用", True)]
    地下 = sum(f.get("樓板", 0) for f in floors if is_basement(f))
    最大地下層 = max((f.get("樓板", 0) for f in floors if is_basement(f)), default=0)
    最大層 = max((f.get("樓板", 0) for f in floors if is_above_ground(f)), default=0)
    銷售, 樓板 = 坪["銷售坪數"], 容["總樓地板面積"] + sum(f.get("陽台", 0) for f in floors)

    def add(code, level, message, field):
        out.append({"code": code, "level": level, "message": message, "field": field})

    for 欄, 上限, 單位 in 單價上限:
        if P.get(欄, 0) > 上限:
            add("PRICE_UNIT", "warn", f"{欄} {P[欄]:,.0f} 萬／{單位}，遠高於一般行情，請確認單位是萬元，不是元", "total_sales" if 欄 != "營造單價" else "shared_cost")
    for 欄 in 費用欄:
        if P.get(欄, 0) > max(投["總銷"], 1):
            add("PRICE_UNIT", "warn", f"{欄} {P[欄]:,.0f} 萬，比全案總銷還多，請確認單位是萬元，不是元", "shared_cost")
    if 最大層 > P["基地面積"] + 0.5:
        add("SLAB_OVER_SITE", "error", f"有一層樓板 {最大層:,.0f} m²，比基地 {P['基地面積']:,.0f} m² 還大，請檢查建蔽率或標準層樓板", "used_floor_area")
    if 最大地下層 > P["基地面積"] + 0.5:
        add("BASEMENT_OVER_SITE", "error", f"地下室有一層 {最大地下層:,.0f} m²，比基地 {P['基地面積']:,.0f} m² 還大，營造費會高估，請檢查地下室每層樓板", "shared_cost")
    if P.get("店舖坪數", 0) > 銷售 + 0.5:
        add("SHOP_OVER_SALEABLE", "error", f"店舖 {P['店舖坪數']:,.0f} 坪比全部銷售坪數 {銷售:,.0f} 坪還多，總銷會高估", "total_sales")
    if 樓板 > 0 and 銷售 * 平方米換坪 > 樓板 * 1.001:
        add("SALEABLE_OVER_FLOOR", "warn", f"銷售坪數換算 {銷售 * 平方米換坪:,.0f} m²，比總樓地板加陽台 {樓板:,.0f} m² 還多。公設比可能填太高，或地下室層數太少（目前 {sum(map(is_basement, floors))} 層）", "saleable_area")
    車位 = P.get("車位數", 0)
    if 車位 > 0 and 地下 > 0 and 地下 / 車位 < 最小車位樓板:
        add("PARKING_OVER_BASEMENT", "warn", f"{車位:,.0f} 個車位平均只有 {地下 / 車位:.0f} m² 地下樓板，看過的實案約 50 m²。車位可能填多了，總銷會高估", "total_sales")
    if 車位 > 0 and floors and 地下 <= 0:
        add("PARKING_WITHOUT_BASEMENT", "warn", f"沒有地下室，但總銷算進 {車位:,.0f} 個車位。如果不是平面或機械車位，請把車位數改成 0", "total_sales")
    比例, 利潤 = P.get("地主分配比例"), 投["建商利潤"]
    if 利潤 is not None:
        零分 = 投["總銷"] * (1 - 投["共負比"])      # 地主一坪都不分時建商的損益；小於 0 就沒有打平點
        沒算 = "、".join(欄.replace("費用", "") for 欄 in 費用欄[:3] if not P.get(欄))
        上限 = (f"地主分到 {math.floor((1 - 投['共負比']) * 1000) / 10:.1f}% 是上限，再多建商就虧錢；這時建商沒有利潤，不是建議的比例"
              + (f"。{沒算}還沒算，實際的上限更低" if 沒算 else "")) if 零分 > 0 else f"總銷不夠付成本，地主一坪都不分，建商也虧 {-零分:,.0f} 萬"
        add("JOINT_SPLIT", "info" if 利潤 >= 0 else "error", f"按總銷分，地主 {比例 * 100:.4g}%、建商 {100 - 比例 * 100:.4g}%。成本由建商出，扣掉後建商{'賺' if 利潤 >= 0 else '虧'} {abs(利潤):,.0f} 萬，"
            f"投報率是建商的。{上限}", "return_rate")
        if 比例 < 最小百分比:
            add("SPLIT_LOOKS_SMALL", "warn", f"地主只分 {比例 * 100:.4g}%。這一欄填百分比的數字，六成要填 60，不是 0.6", "return_rate")
    elif 比例 is not None:
        add("SPLIT_NOT_USED", "warn", "地主分配比例只用在合建，這次沒有算進去", "owner_return_value")
    elif 投["模式"] == "合建" and not 投.get("G土地成本"):
        add("DEVELOPER_SHARE_MISSING", "warn", "合建還沒填地主分配比例，沒有扣掉建商要分的那一份，地主分回和投報率都偏高，不能拿來和權利變換比", "owner_return_value")
    return out


def _analysis(engine: dict):
    """Shared existing calculation chain for result and cost disbursement views."""
    P = dict(engine["params"])
    check_inputs(P)
    容 = calc_容積查核(P, engine["floors"])
    坪 = calc_坪效(容["允建容積"], 容["陽台免計面積"], P["公設比"], 計入容積=容["計入容積_修正後"])
    p, 模式 = _組p(P), engine.get("mode", "全案管理")
    p["營業稅率"] = 營業稅適用率(p["營業稅率"], 模式, engine.get("case_type", "都更"))   # 危老不走權利變換，只能概算
    投 = calc_投報全案(坪["銷售坪數"], 容["總樓地板面積"] / 平方米換坪, p, 模式)
    return P, 容, 坪, 投


def recompute_cashflow(engine: dict) -> dict:
    """Existing A-G disbursement model, not net cashflow or an IRR model.

    Independent transport envelope; no change to the frozen project result.
    Both identity fields must match the case before displaying this view.
    """
    from core.redcf._version import CORE_VERSION
    _, _, _, 投 = _analysis(engine)
    return {"schema_version": "cashflow-view-0.1", "input_hash": input_hash(engine),
            "core_version": CORE_VERSION, "basis": "cost-disbursement-only",
            **calc_現金流分期(投)}


def recompute_review(engine: dict) -> dict:
    """送審口徑的共同負擔，和 result 分開傳：不動凍結合約，也不取代試算數字。

    試算用發包經驗值，送審照主管機關的提列基準。差多少由這裡算好，畫面不用自己減。
    """
    from core.redcf._version import CORE_VERSION
    P, 容, _, 投 = _analysis(engine)
    head = {"schema_version": "review-cost-0.1", "input_hash": input_hash(engine), "core_version": CORE_VERSION}
    案件類型, 自填 = engine.get("case_type", "都更"), P.get("財務覆寫", {}).get("營業稅率")
    head["trial_vat"] = {"amount": round(投["_明細"]["營業稅"], 0), "typed": 自填 is not None,
                         "rate": 營業稅適用率(自填, 投["模式"], 案件類型)}      # None＝照財政部公式；數字＝房地總銷×rate
    head["trial_loan"] = {"interest": round(投["D貸款利息"], 0), "build": round(投["_明細"]["建融利息"], 0),
                          "land": round(投["_明細"]["土融利息"], 0),
                          **投["_融資條件"]}
    if 案件類型 != "都更" or 投["模式"] != "全案管理":
        return {**head, "applicable": False, "reason": "送審口徑只用在都更的權利變換（全案管理）。"}
    floors = [f for f in engine["floors"] if f.get("啟用", True)]
    審 = calc_送審共同負擔(投, P["基地面積"], 容["總樓地板面積"] / 平方米換坪, P.get("權變戶數", P.get("戶數", 0)),
                      sum(map(is_above_ground, floors)), sum(map(is_basement, floors)))
    basis = load_review_basis()
    return {**head, "applicable": True,
            "basis": {k: basis[k] for k in ("basis_id", "label", "source", "source_url", "verified", "vat")} | {"rate_as_of": basis["loan"]["rate_as_of"]},
            "shared_cost": round(審["共同負擔"], 0), "shared_cost_ratio": round(審["共負比"], 4),
            "owner_return_value": round(審["地主分回價值"], 0),
            "ratio_gap": round(審["共負比"] - 投["共負比"], 4),
            "items": [{"key": k[0], "label": k[1:], "trial": round(投.get(k, 0.0), 0), "review": round(審[k], 0)}
                      for k in REVIEW_ITEMS],
            "terms": {k: round(v, 4) for k, v in 審["_明細"].items()}}


def recompute(engine: dict, computed_at: str = None) -> dict:
    """從 v2 輸入快照 engine 重算出 result（英文 key，對齊 build_result_json）。

    engine 必含：
      params  — L1 參數 dict（中文 key，＝範本參數 同結構，含單價等）
      floors  — 逐層樓板 records（list[dict]，中文 key：啟用/樓層/樓板/計容積/梯廳/安全梯/陽台）
      case_type — "都更" | "危老"
      mode    — 投報模式："全案管理" | "合建" | "買賣"
    """
    P, 容, 坪, 投 = _analysis(engine)
    案件類型 = engine.get("case_type", "都更")
    模式 = engine.get("mode", "全案管理")

    前 = (calc_更新前價值(P["基地面積"], P["地價"], P.get("既有建物面積", 0.0),
                        P.get("建物單價", 0.0), int(P.get("屋齡", 45)))
          if P.get("地價", 0) > 0 else None)

    result = build_result_json(容, 坪, 投, 前, 案件類型, 模式,
                               engine.get("owners"), computed_at, P.get("獎勵率"), P["基地面積"])
    result["warnings"] += _input_warnings(engine, 容, 坪, 投)

    # ── M3（schema v2.1）：逐戶權利變換分配 ──
    # owners 帶更新前權利價值（pre_value）時，附上 §56 比例分配的逐戶分回表；
    # 有 selected_value（選配價值）者一併算找補。全部委派 rights.py，本處零公式。
    owners = engine.get("owners") or []
    if owners and any(o.get("pre_value", 0) > 0 for o in owners) \
            and "owner_return_value" in result:
        分配 = calc_權利變換(owners, result["owner_return_value"])
        選配 = {o.get("owner_id"): o["selected_value"]
                for o in owners if o.get("selected_value") is not None}
        if 選配:
            分配 = calc_找補(分配, 選配)
        result["owner_allocations"] = [
            {"owner_id": o.get("owner_id"),
             "pre_value": o.get("pre_value", 0.0),
             "value_share": o["權值比例"],
             "return_value": o["return_value"],
             **({"equalization": o["equalization"]} if "equalization" in o else {})}
            for o in 分配]

    return result


def _canonical_number(o):
    """把輸入正規化成「數值」而非「Python 的型別表示」（遞迴，不改動輸入）。

    為何需要：`input_hash` 原本直接序列化 Python 物件，於是 `65.0` 與 `65`
    產生**不同**雜湊——那是 `json.dumps` 保留 int/float 型別的實作細節，
    洩漏進了溯源契約。但在本領域，`65.0` 與 `65` 是同一個單價、同一塊樓板面積。

    這個瑕疵在瀏覽器端會必然引爆：JavaScript **沒有 int／float 之分**
    （`65.0` 在 JS 裡就是 `65`），故任何 engine 一經 postMessage／localStorage／
    IndexedDB／`JSON.stringify` 往返，整數值浮點即永久塌陷為整數，雜湊隨之改變。
    M5.5 B1 起「同一份 Core 在瀏覽器內執行」是既定架構，溯源鍵就必須跨邊界穩定。

    紀律：
      · `bool` 必須先擋——Python 的 `isinstance(True, int)` 為真，
        不先攔會把 `True` 變成 `1`，那是型別竄改不是正規化。
      · 非有限數值（NaN／±Infinity）**明確拒絕**：它們不是合法 JSON，
        序列化後會產生無法被其他語言解析的字串，靜默放行等於製造假溯源。
      · **不得就地修改輸入**——一律回傳新結構。
    """
    if isinstance(o, bool):
        return o                                  # bool 先於 int 攔截
    if isinstance(o, float):
        if o != o or o in (float("inf"), float("-inf")):
            raise ValueError(
                f"input_hash 不接受非有限數值（{o!r}）——非合法 JSON，無法跨語言重現")
        return int(o) if o.is_integer() else o     # -0.0 → 0，與 JS 一致
    if isinstance(o, dict):
        return {k: _canonical_number(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_canonical_number(v) for v in o]
    return o


def input_hash(engine: dict) -> str:
    """對輸入 engine 取 sha256（正規化：數值正規化＋sort_keys＋緊湊分隔）。

    ⚠️ 自 CORE_VERSION 0.6.0 起加入**數值正規化**，雜湊值與 0.5.0 以前**不同**。
    舊 Result JSON 依 VERSION_POLICY §5 保留不回填；其 `provenance.input_hash`
    為當時的歷史戳記，**不得宣稱與新版重算值相同**（見 `tests/test_hash_canonical.py`）。
    """
    正規化 = json.dumps(_canonical_number(engine), sort_keys=True, ensure_ascii=False,
                        separators=(",", ":"), default=str)
    return "sha256:" + hashlib.sha256(正規化.encode("utf-8")).hexdigest()


def verify(doc: dict, computed_at: str = None) -> tuple:
    """重算 doc['engine'] 並與 doc['result'] 逐欄位比對。

    回傳 (ok: bool, diffs: list[dict])。ok=True 表示可重算且逐欄位相符。
    computed_at/warnings 這類非計算欄位不參與比對（只比數值欄位）。
    """
    重算 = recompute(doc["engine"], computed_at or doc.get("result", {}).get("computed_at"))
    存檔 = doc.get("result", {})
    diffs = []
    數值欄位 = [k for k, v in 存檔.items()
               if isinstance(v, (int, float)) and k not in ("core_version",)]
    for k in 數值欄位:
        新 = 重算.get(k)
        舊 = 存檔.get(k)
        if 新 is None:
            diffs.append({"field": k, "stored": 舊, "recomputed": None, "reason": "missing"})
            continue
        容差 = _容差_比率 if k in _比率欄位 else _容差_絕對
        if abs(float(新) - float(舊)) > 容差:
            diffs.append({"field": k, "stored": 舊, "recomputed": 新,
                          "delta": round(float(新) - float(舊), 6)})
    # warnings code 集合也應一致（健檢可重現）
    舊碼 = sorted(w["code"] for w in 存檔.get("warnings", []))
    新碼 = sorted(w["code"] for w in 重算.get("warnings", []))
    if 舊碼 != 新碼:
        diffs.append({"field": "warnings", "stored": 舊碼, "recomputed": 新碼})
    return (len(diffs) == 0, diffs)
