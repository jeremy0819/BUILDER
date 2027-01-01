# -*- coding: utf-8 -*-
"""tests/test_decision.py — M4 Decision Engine（DECISION_ENGINE_SPEC §8＋不變式）。
三個對抗性案例＝去識別化合成參數（案例A/B/C 原型），零真實資料。
通過＝模型「懂」都更破局模式，不只會算術。"""
import json
import pathlib
import re
import pytest
from core.redcf.decision import (decide, validate_decision, calc_完工機率,
                                  load_stage_tree, load_decision_config, ENGINE_VERSION)

根 = pathlib.Path(__file__).resolve().parents[1]
HASH = "sha256:" + "ab" * 32


def _result(V=226089, c=0.66, V0=36000, n=48):
    """合成 Core result（verbatim 消費用；owner_allocations 只放 pre_value 供 V0 彙整）。"""
    per = V0 / n
    return {"total_sales": V, "shared_cost_ratio": c,
            "owner_allocations": [{"owner_id": f"W{i+1:02d}", "pre_value": per} for i in range(n)]}


def _wf(stage="S1", agreed=34, total=48, thr=1.0):
    return {"stage": stage, "input_hash": HASH,
            "consent": {"agreed": agreed, "total": total, "threshold": thr}}


IMPL = {"mgmt_fee": 14700, "advance": 3000, "operating": 1200}      # 全案管理原型（示意）
OUR = {"我方收入": 9000, "我方投入": 2500}


# ── 基礎不變式 ──

def test_輸出符合凍結schema():
    d = decide(_result(), _wf(), {**IMPL, **OUR})
    ok, errs = validate_decision(d)
    assert ok, errs
    assert d["decision_engine_version"] == ENGINE_VERSION
    assert d["input_hash"] == HASH                       # 可溯源鐵律
    assert d["sunk_cost_excluded"] is True


def test_完工機率_越早期越低():
    p1, T1 = calc_完工機率("S1")
    p8, T8 = calc_完工機率("S8")
    p11, _ = calc_完工機率("S11")
    assert 0.25 < p1 < 0.40           # 整合起算 ∏≈0.3（示意預設）
    assert p8 > p1 and p11 > p8 and T8 < T1
    assert calc_完工機率("S1", p_haircut=0.5)[0] == pytest.approx(p1 * 0.5)


def test_缺欄不臆造_insufficient_data():
    d = decide({"shared_cost_ratio": 0.66}, _wf(), {**IMPL, **OUR})   # 缺 total_sales/allocations
    assert d["ev"]["地主"]["status"] == "insufficient_data"
    assert d["ev"]["地主"]["ev"] is None and d["ev"]["地主"]["nominal"] is None
    assert d["verdict"] == "CAUTION"                      # 資訊不足不得妄斷
    assert "total_sales" in d["insufficient_fields"]


def test_沉沒成本防火牆_拒絕sunk_cost():
    with pytest.raises(ValueError):
        decide(_result(), _wf(), {**IMPL, **OUR, "sunk_cost": 5000})


def test_GO案存在_後期低V0():
    d = decide(_result(V0=20000), _wf(stage="S9", agreed=48, total=48), {**IMPL, **OUR})
    assert d["verdict"] == "GO" and d["breakpoint_stakeholder"] is None


# ── 不賺錢的案子不得 GO（引擎 0.3.0）──

@pytest.mark.parametrize("stage", [f"S{i}" for i in range(1, 12)])
@pytest.mark.parametrize("收,投", [(2500, 3000), (9000, 9500), (3000, 3000), (0, 100)])
def test_名目不賺錢_任何階段都不是GO(stage, 收, 投):
    """0.2.0 在成功時沒有扣掉投入，收 2,500 投 3,000（賠 500）在 S9 以後會判成 GO。"""
    d = decide(_result(V0=20000), _wf(stage=stage, agreed=48, total=48), {**IMPL, "我方收入": 收, "我方投入": 投})
    assert d["ev"]["我方"]["nominal"] <= 0
    assert d["ev"]["我方"]["ev"] <= 0
    assert d["verdict"] == "STOP"


def test_三方名目不賺錢_期望值一定不大於零():
    for stage in ("S1", "S6", "S9", "S11"):
        for 收入, 墊付, 營運 in ((5000, 4000, 1000), (100, 0, 150), (0, 0, 0), (8000, 9000, 500)):
            for V0 in (76871, 90000):     # 226089×(1−0.66)＝76870
                d = decide(_result(V0=V0), _wf(stage=stage),
                           {"mgmt_fee": 收入, "advance": 墊付, "operating": 營運, **OUR})
                for 方 in ("地主", "實施者"):
                    assert d["ev"][方]["nominal"] <= 0 and d["ev"][方]["ev"] <= 0, (stage, 方)
                assert d["verdict"] != "GO"


def test_一定完工又不折現時_期望值等於名目損益():
    樹 = {"wf_stage_map": {"S1": "T1"}, "stage_tree": [{"id": "T1", "p_survival": 1.0, "duration_yr": 0.0}]}
    d = decide(_result(), _wf(), {**IMPL, **OUR}, tree=樹)
    for 方, 值 in d["ev"].items():
        assert 值["ev"] == pytest.approx(值["nominal"]), 方


def test_地主分回照Core的結果_不自己用共負比回推():
    """合建談定分配比例後，地主拿到的不是總銷扣掉共同負擔。"""
    談定 = {**_result(), "owner_return_value": 100000}
    assert decide(談定, _wf(), {**IMPL, **OUR})["ev"]["地主"]["nominal"] == pytest.approx(100000 - 36000)
    assert decide(_result(), _wf(), {**IMPL, **OUR})["ev"]["地主"]["nominal"] == pytest.approx(226089 * 0.34 - 36000)


def test_urgency_單調於同意缺口():
    d差 = decide(_result(), _wf(agreed=10, total=48), {**IMPL, **OUR})
    d近 = decide(_result(), _wf(agreed=46, total=48), {**IMPL, **OUR})
    assert d差["decision_urgency"] > d近["decision_urgency"]


def test_config標示紅線():
    assert "示意預設" in load_stage_tree()["_note"]
    assert "建模假設" in load_decision_config()["_note"] or "示意預設" in load_decision_config()["_note"]


# ── §8 三個對抗性案例（去識別化合成回歸）──

def test_CaseA_內爆型_蛋黃區EV不對稱():
    """案例A原型：蛋黃區 V0 高＋早期整合＋實施者全案管理（低資本）。
    斷言：地主 EV ≈0/負 AND 實施者 EV 正 → CAUTION，breakpoint=地主。"""
    d = decide(_result(V=226089, c=0.66, V0=60000),        # 蛋黃區：更新前值高
               _wf(stage="S1", agreed=30, total=48, thr=0.8),
               {"mgmt_fee": 14700, "advance": 1500, "operating": 1000, **OUR})
    assert d["ev"]["地主"]["ev"] <= 0                       # status quo 好 → 參與期望值不划算
    assert d["ev"]["實施者"]["ev"] > 0                      # 前期收費＋低資本 → 常為正
    assert d["verdict"] in ("CAUTION", "STOP")
    assert d["breakpoint_stakeholder"] == "地主"            # 破局引爆點＝地主


def test_CaseB_背信型_地價翻倍觸發exit():
    """案例B原型：合建＋前期關係專屬投資高＋地價 T0→T1 翻倍。
    斷言：地價漲後地主 status quo 跳升→引爆點；實施者套牢曝險→exit_signal 正確觸發。"""
    exit_in = {"marginal_investment": 4000,                 # 還要再墊的錢（邊際）
               "exit_recovery_now": 1200,                   # 現在退場可回收（關係專屬投資殘值低）
               "future_recovery": 25000}                    # 履約走完的回收
    共同 = {"mgmt_fee": 0, "profit_impl": 18000, "advance": 8000, "operating": 2000, **OUR}
    T0 = decide(_result(V0=30000), _wf(stage="S6"), {**共同, "exit": exit_in})
    T1 = decide(_result(V0=30000), _wf(stage="S6"),
                {**共同, "V0_scenario": 60000,              # 地價翻倍（情境假設，揭露於 assumptions）
                 "p_haircut": 0.45,                         # 背信風險→完工機率重擊
                 "exit": exit_in})
    assert T0["exit_signal"] is False                       # 地價未漲：繼續划算
    assert T1["exit_signal"] is True                        # 背信情境：止血優於續投
    assert T1["breakpoint_stakeholder"] == "地主"           # 地主背信 EV>履約 EV 的引爆點
    assert T1["assumptions"]["V0_scenario"] == 60000        # 情境假設全數揭露
    assert T1["completion_probability"] < T0["completion_probability"]


def test_CaseC_攔胡型_overpay高名目低期望():
    """案例C原型：對手「1坪換1坪」報價名目更高，但 overpay→財務脆弱→p 下降。
    斷言：對手名目 > 我方名目，但地主期望值反而更低（揭穿高報價煙霧彈）。"""
    我 = decide(_result(V=226089, c=0.66, V0=30000), _wf(stage="S5"), {**IMPL, **OUR})
    競 = decide(_result(V=226089, c=0.55, V0=30000),        # 對手少收共負＝名目分回更高
                _wf(stage="S5"), {**IMPL, **OUR, "p_haircut": 0.5})   # overpay→爛尾風險
    assert 競["ev"]["地主"]["nominal"] > 我["ev"]["地主"]["nominal"]   # 名目更漂亮
    assert 競["ev"]["地主"]["ev"] < 我["ev"]["地主"]["ev"]             # 期望值反而更差
    assert 競["completion_probability"] < 我["completion_probability"]


# ══════════════════════════════════════════════════════════════════
# N1 · Decision v0.2 溯源二元組（input_hash × core_version）
# 憲章＝docs/architecture/P1-decision_core_version_binding.md
# 使用者裁決：三個邊界情形**一律從嚴**。以下三條斷言即該裁決的可執行形式。
# ══════════════════════════════════════════════════════════════════
from core.redcf.decision import (snapshot_matches, match_snapshot_in,
                                 UNKNOWN_CORE, MISMATCH_REASONS,
                                 DECISION_SCHEMA_VERSION)

_H = "sha256:" + "a" * 64
_H2 = "sha256:" + "b" * 64


def _dec(h=_H, core="0.6.0"):
    d = {"input_hash": h}
    if core is not None:
        d["core_version"] = core
    return d


def _snap(h=_H, core="0.6.0"):
    s = {"input_hash": h}
    if core is not None:
        s["core_version"] = core
    return s


# ── 從嚴 ① core_version 為 unknown（v0.1 舊檔）→ 拒絕綁定 ──────────

def test_從嚴一_unknown版本拒絕綁定():
    ok, why = snapshot_matches(_dec(core=UNKNOWN_CORE), _snap())
    assert ok is False and why == "core_version_unknown"


def test_從嚴一_v0_1舊檔沒有core_version欄位也拒絕():
    """舊檔根本沒有這個欄位——不得因為「欄位不存在」就當作通過。"""
    ok, why = snapshot_matches(_dec(core=None), _snap())
    assert ok is False and why == "core_version_unknown"


def test_從嚴一_不得提供僅供參考的軟綁定():
    """理由與 M7.4「明確拒答優於虛假歸因」同一條：
    標著『僅供參考』的錯誤綁定，比一句乾脆的『請重算』更容易被當真。"""
    assert "重算" in MISMATCH_REASONS["core_version_unknown"]


# ── 從嚴 ② 快照與 decision 版本不同 → 視為不相符 ─────────────────

def test_從嚴二_跨版本視為不相符():
    ok, why = snapshot_matches(_dec(core="0.5.0"), _snap(core="0.6.0"))
    assert ok is False and why == "core_version_mismatch"


def test_從嚴二_快照缺版本也不構成二元組():
    ok, why = snapshot_matches(_dec(core="0.6.0"), _snap(core=None))
    assert ok is False and why == "snapshot_core_version_missing"


def test_從嚴二_雜湊相同但版本不同仍不得綁定():
    """這正是 v0.1 會靜默誤掛的情形：畫面只會顯示『已綁定』，不會報錯。"""
    sn, why = match_snapshot_in(_dec(core="0.5.0"), [_snap(core="0.6.0")])
    assert sn is None and why == "core_version_mismatch"


# ── 從嚴 ③ 只有 patch 差 → 仍視為不相符（最容易被「優化」掉的一條）──

def test_從嚴三_patch版差異仍不相符():
    ok, why = snapshot_matches(_dec(core="0.6.0"), _snap(core="0.6.1"))
    assert ok is False and why == "core_version_mismatch"


def test_從嚴三_不得做semver拆解():
    """公式相容與否不該由版號字面推定——patch 版也可能改係數。
    整串相等才算相符；任何 major/minor 相同就放行的實作都會讓本測試變紅。"""
    for a, b in [("1.0.0", "1.0.9"), ("0.6.0", "0.6.10"), ("2.3.4", "2.3.4-rc1")]:
        assert snapshot_matches(_dec(core=a), _snap(core=b))[0] is False


# ── 相符路徑仍須成立（從嚴不等於全部拒絕）───────────────────────

def test_二元組完全相同才相符():
    ok, why = snapshot_matches(_dec(), _snap())
    assert ok is True and why == "ok"


def test_雜湊不同一律不符():
    ok, why = snapshot_matches(_dec(h=_H), _snap(h=_H2))
    assert ok is False and why == "hash_mismatch"


def test_在多個快照中找出相符者():
    sn, why = match_snapshot_in(_dec(), [_snap(h=_H2), _snap(core="0.5.0"), _snap()])
    assert why == "ok" and sn["input_hash"] == _H and sn["core_version"] == "0.6.0"


def test_全不符時回報最具體的原因():
    """『雜湊對得上但版本不符』比『完全找不到』更需要被看見。"""
    sn, why = match_snapshot_in(_dec(core="0.5.0"), [_snap(h=_H2), _snap(core="0.6.0")])
    assert sn is None and why == "core_version_mismatch"


# ── decide() 輸出契約 ────────────────────────────────────────────

def _最小result(core_version="0.6.0"):
    r = {"total_sales": 10000.0, "shared_cost_ratio": 0.38,
         "owner_allocations": [{"owner_id": "O1", "pre_value": 3000.0}]}
    if core_version is not None:
        r["core_version"] = core_version
    return r


def test_decide輸出帶core_version且verbatim取自result():
    out = decide(_最小result("0.6.0"), {"stage": "S3", "input_hash": _H})
    assert out["core_version"] == "0.6.0"


def test_decide不得回填執行中的CORE_VERSION():
    """記的是『我消費的 result 是誰算的』，不是『誰在跑這支程式』。
    以一個不可能等於現行版本的假版號釘住這個區別。"""
    out = decide(_最小result("0.0.1-fixture"), {"stage": "S3", "input_hash": _H})
    assert out["core_version"] == "0.0.1-fixture"


def test_result未帶版本時標unknown並記入缺欄():
    out = decide(_最小result(None), {"stage": "S3", "input_hash": _H})
    assert out["core_version"] == UNKNOWN_CORE
    assert "core_version" in out["insufficient_fields"]


def test_decide輸出通過v0_2_schema():
    out = decide(_最小result(), {"stage": "S3", "input_hash": _H})
    ok, errs = validate_decision(out)
    assert ok, errs


def test_v0_2缺core_version即不合契約():
    out = decide(_最小result(), {"stage": "S3", "input_hash": _H})
    out.pop("core_version")
    ok, _ = validate_decision(out)
    assert ok is False, "core_version 是 v0.2 必填"


def test_schema版本標記():
    assert DECISION_SCHEMA_VERSION == "decision-0.2"


def test_v0_1契約檔仍凍結未動():
    """v0.2 是**新增檔**；v0.1 位元組不得變（VERSION_POLICY §1）。"""
    import pathlib
    v1 = pathlib.Path(__file__).resolve().parents[1] / "schemas/decision.schema.v0.1.json"
    assert v1.exists() and "core_version" not in json.loads(v1.read_text(encoding="utf-8"))["required"]


# ── 判定要講得出原因（explain_decision；不進凍結的 decision 合約）──

from core.redcf.decision import explain_decision  # noqa: E402


def _explain(result, wf, inputs):
    d = decide(result, wf, inputs)
    return d, explain_decision(d, result, inputs)


def test_STOP會說是哪一方_用了哪個機率():
    d, why = _explain(_result(V0=20000), _wf(), {**IMPL, "我方收入": 3000, "我方投入": 2500})
    assert d["verdict"] == "STOP" and d["ev"]["我方"]["nominal"] == 500
    said = why["reasons"][0]
    assert "我方收入減投入是 500 萬" in said and f"{d['ev']['我方']['ev']:,.0f} 萬" in said
    assert "完工機率 29.6%（假設值）" in said and why["next"]


def test_地主造成的STOP不會說成我方():
    d, why = _explain(_result(V0=70000), _wf(), {**IMPL, "我方收入": 90000, "我方投入": 2500})
    assert d["verdict"] == "STOP" and d["ev"]["我方"]["ev"] > 0
    assert len(why["reasons"]) == 1 and why["reasons"][0].startswith("地主更新後比更新前多")
    assert "沒蓋成時地主什麼都拿不到" in why["reasons"][0]


def test_資料不足用中文欄名_不露程式名稱():
    _, why = _explain({"total_sales": 1000, "shared_cost_ratio": 0.5}, _wf(), {})
    said = "".join(why["reasons"] + why["next"])
    assert "我方預期收入、我方未來投入" in said and "更新前價值" in said
    assert not re.search(r"[a-z_]{4,}", said)


@pytest.mark.parametrize("stage", [f"S{i}" for i in range(1, 12)])
@pytest.mark.parametrize("V0", [5000, 20000, 60000])
@pytest.mark.parametrize("收,投", [(2600, 2500), (9000, 2500), (90000, 2500), (0, 100)])
def test_每一種判定都有原因和下一步(stage, V0, 收, 投):
    d, why = _explain(_result(V0=V0), _wf(stage=stage), {**IMPL, "我方收入": 收, "我方投入": 投})
    assert why["reasons"] and why["next"], d["verdict"]


def test_整案會虧時_就算判GO也要說出來():
    """只填剩下的投入時，已經花掉的不在判定裡；整案賠錢要另外講。"""
    r = {**_result(V0=20000), "core_version": "x", "warnings": [
        {"code": "JOINT_SPLIT", "level": "error", "message": "建商虧 6,887 萬", "field": "return_rate"}]}
    d, why = _explain(r, _wf(stage="S10"), {**IMPL, "我方收入": 62861, "我方投入": 27899})
    assert d["verdict"] == "GO" and why["project_loss"] == ["建商虧 6,887 萬"]
