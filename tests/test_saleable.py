# -*- coding: utf-8 -*-
"""0.7.0：銷售坪數用「允建容積」和「實際畫的容積」中較小的那個。"""
import copy
import json
import pathlib
import re

import pytest

from core.redcf import calc_坪效
from core.redcf.law_db import bonus_total_cap
from core.redcf.recompute import recompute

根 = pathlib.Path(__file__).resolve().parents[1]


def _engine(層, 每層=550.0):
    floors = [{"啟用": True, "樓層": f"{i + 1}F", "樓板": 每層, "計容積": 每層,
               "梯廳": 每層 * .05, "安全梯": 每層 * .08, "陽台": 每層 * .1} for i in range(層)]
    return {"params": {"基地面積": 1000.0, "人行廣場": 0, "容積率": 3.0, "獎勵率": .3, "容積移轉": 0, "公設比": .33,
                       "梯廳免計基準": 5, "陽台免計基準": 10, "住宅單價": 70, "店舖坪數": 0, "店舖單價": 0,
                       "車位數": 24, "車位單價": 230, "營造單價": 20, "戶數": 30, "權變戶數": 30, "地價": 0},
            "floors": floors, "case_type": "都更", "mode": "全案管理", "owners": []}


def test_取較小的那個():
    沒畫滿 = calc_坪效(1000, 100, .33, 1.0, 計入容積=600)
    畫超出 = calc_坪效(1000, 100, .33, 1.0, 計入容積=1500)
    剛好 = calc_坪效(1000, 100, .33, 1.0, 計入容積=1000)
    assert 沒畫滿["銷售坪數"] == pytest.approx(剛好["銷售坪數"] * 700 / 1100)
    assert 畫超出["銷售坪數"] == 剛好["銷售坪數"]


def test_沒給實際容積就不能算():
    """舊的呼叫方式會默默用允建容積去賣，所以參數是必填。"""
    with pytest.raises(TypeError):
        calc_坪效(1000, 100, .33)


def test_少畫一層投報率不會變高():
    """0.6.0 的錯：1 層 306%、7 層 159%。允建容積 3900 ㎡，7 層剛好在允建以內。"""
    報酬 = [recompute(_engine(n))["return_rate"] for n in range(1, 8)]
    assert 報酬 == sorted(報酬) and len(set(報酬)) == 7


def test_超出允建的樓層只增加成本():
    a, b = recompute(_engine(8)), recompute(_engine(10))
    assert b["shared_cost"] > a["shared_cost"] and b["return_rate"] < a["return_rate"]


@pytest.mark.parametrize("name,rate", [("v2_案例A_都更全案管理", .7882), ("v2_案例D_危老合建", .515),
                                       ("v2_案例C_防災都更_容積超出", None)])
def test_容積已畫滿的範例數字不變(name, rate):
    doc = json.loads((根 / f"schemas/examples/v2/{name}.json").read_text(encoding="utf-8"))
    now = recompute(doc["engine"])
    assert now["remaining_floor_area"] <= 0
    assert now["return_rate"] == pytest.approx(doc["result"]["return_rate"], abs=1e-4)
    assert rate is None or now["return_rate"] == pytest.approx(rate, abs=1e-4)


def test_沒畫滿時提醒要說出原因():
    messages = {w["code"]: w["message"] for w in recompute(_engine(3))["warnings"]}
    assert "2250 m² 允建容積沒有畫進樓層" in messages["EFFICIENCY_OUT_OF_BAND"]


def test_整合人的六組方案是現行_Core_算的():
    """遊戲只存結果，所以公式一改就要重算；這裡逐欄比對。"""
    html = (根 / "apps/web/os-simulator.html").read_text(encoding="utf-8")
    base = json.loads((根 / "schemas/examples/v2/v2_1_案例D_權變示範.json").read_text(encoding="utf-8"))["engine"]
    rows = re.findall(r'(weilao|duegeng)_[SML]:\{label:"[^"]+",bonus:([\d.]+),allow:([\d.-]+),remaining:([\d.-]+),'
                      r'saleable:([\d.]+),total:(\d+),scr:([\d.]+),ratio:([\d.]+),rr:([\d.]+),\s*warn:(\[[^\]]*\])\}', html)
    assert len(rows) == 6
    for mode, bonus, *numbers, warn in rows:
        engine = copy.deepcopy(base)
        engine["case_type"], engine["mode"] = ("危老", "合建") if mode == "weilao" else ("都更", "全案管理")
        engine["params"]["獎勵率"] = float(bonus)
        r = recompute(engine)
        core = [r[k] for k in ("allow_floor_area", "remaining_floor_area", "saleable_area", "total_sales",
                               "shared_cost_ratio", "owner_return_ratio", "return_rate")]
        assert [float(n) for n in numbers] == pytest.approx(core, abs=1e-3), (mode, bonus)
        assert json.loads(warn) == [w["code"] for w in r["warnings"]]


@pytest.mark.parametrize("case_type, cap, law", [("都更", .5, "第 65 條"), ("危老", .36, "第 6 條")])
def test_獎勵率超過法定一般上限時提醒(case_type, cap, law):
    def 提醒(rate):
        engine = _engine(3)
        engine["case_type"], engine["params"]["獎勵率"] = case_type, rate
        return [w["message"] for w in recompute(engine)["warnings"] if w["code"] == "BONUS_OVER_CAP"]
    assert 提醒(cap) == []
    assert len(提醒(cap + .01)) == 1 and law in 提醒(cap + .01)[0]


@pytest.mark.parametrize("site, cap", [(150, .30), (199.9, .30), (200, .32), (299, .32), (300, .325), (1000, .36), (1800, .40), (5000, .40)])
def test_危老獎勵上限看基地大小(site, cap):
    assert bonus_total_cap("危老", site)["cap"] == pytest.approx(cap)
    assert bonus_total_cap("都更", site)["cap"] == .5 and bonus_total_cap("危老")["cap"] == .4


@pytest.mark.parametrize("change, code", [
    ({"車位數": 500}, "PARKING_OVER_BASEMENT"),
    ({"店舖坪數": 5000, "店舖單價": 100}, "SHOP_OVER_SALEABLE"),
    ({"公設比": .6}, "SALEABLE_OVER_FLOOR"),
    ({"基地面積": 500}, "SLAB_OVER_SITE"),
    ({"住宅單價": 700000}, "PRICE_UNIT"), ({"車位單價": 2300000}, "PRICE_UNIT"), ({"營造單價": 200000}, "PRICE_UNIT"),
])
def test_對不起來的輸入要提醒(change, code):
    engine = _engine(7)
    engine["floors"].append({"啟用": True, "樓層": "B1F", "樓板": 3600, "計容積": 0, "梯廳": 0, "安全梯": 0, "陽台": 0})
    assert code not in [w["code"] for w in recompute(engine)["warnings"]]
    engine["params"].update(change)
    assert code in [w["code"] for w in recompute(engine)["warnings"]]


def _提醒(engine):
    return [w["code"] for w in recompute(engine)["warnings"]]


def test_地下室也不能比基地大_沒有地下室卻賣車位要提醒():
    engine = _engine(7)
    assert "PARKING_WITHOUT_BASEMENT" in _提醒(engine)
    engine["floors"].append({"啟用": True, "樓層": "B1F", "樓板": 1000, "計容積": 0, "梯廳": 0, "安全梯": 0, "陽台": 0})
    assert not {"PARKING_WITHOUT_BASEMENT", "BASEMENT_OVER_SITE"} & set(_提醒(engine))
    engine["floors"][-1]["樓板"] = 1001
    assert "BASEMENT_OVER_SITE" in _提醒(engine)
    engine["floors"].pop()
    engine["params"]["車位數"] = 0
    assert "PARKING_WITHOUT_BASEMENT" not in _提醒(engine)


def test_合建沒填土地成本_要說分回偏高():
    engine = _engine(7)
    engine["mode"] = "合建"
    assert "DEVELOPER_SHARE_MISSING" in [w["code"] for w in recompute(engine)["warnings"]]
    engine["params"]["土融土地成本"] = 30000
    assert "DEVELOPER_SHARE_MISSING" not in [w["code"] for w in recompute(engine)["warnings"]]


def test_買地自己蓋_共負偏高時不說地主難接受():
    engine = _engine(7)
    engine["mode"], engine["params"]["土融土地成本"] = "合建", 60000
    high = lambda: [w["message"] for w in recompute(engine)["warnings"] if w["code"] == "SHARED_COST_HIGH"][0]
    assert "地主" not in high()
    engine["mode"], engine["params"]["營造單價"] = "全案管理", 60
    assert "地主通常較難接受" in high()


@pytest.mark.parametrize("change, message", [
    ({"基地面積": 0}, "基地面積要大於 0"), ({"基地面積": -5}, "基地面積"), ({"住宅單價": -70}, "住宅單價"), ({"容積率": -1}, "容積率"),
    ({"營造單價": float("nan")}, "營造單價"), ({"住宅單價": 1e308}, "住宅單價"), ({"公設比": 1}, "公設比"), ({"人行廣場": 1200}, "人行廣場"),
    ({"戶數": 0}, "地主戶數"), ({"戶數": 2.5}, "地主戶數"),
])
def test_不可能的輸入直接說清楚(change, message):
    engine = _engine(7)
    engine["params"].update(change)
    with pytest.raises(ValueError, match=message):
        recompute(engine)


def test_提醒不改變任何數字():
    """上限只提醒：有些案子適用例外，Core 不能替使用者砍獎勵。"""
    engine = _engine(9)
    engine["params"]["獎勵率"] = .8
    assert recompute(engine)["allow_floor_area"] == pytest.approx(1000 * 3 * 1.8)


def test_剛好用滿容積不算超出():
    """461.2 ×2.0 ×1.5 剛好是 5 層，但浮點相加會多出約 2e-13。"""
    engine = _engine(5, 每層=276.72)
    engine["params"].update(基地面積=461.2, 容積率=2.0, 獎勵率=.5)
    assert sum(f["計容積"] for f in engine["floors"]) > 461.2 * 2.0 * 1.5
    result = recompute(engine)
    assert result["remaining_floor_area"] == 0
    assert "VOLUME_EXCEEDED" not in [w["code"] for w in result["warnings"]]


def test_推樓層也先檢查輸入():
    """首頁先推樓層才試算；面積填錯時，說的要是面積，不是「推不出層數」。"""
    from core.redcf import fit_typical_floors
    for 值 in (-5, 0, 1e9):
        engine = _engine(7)
        engine["params"]["基地面積"] = 值
        with pytest.raises(ValueError, match="基地面積"):
            fit_typical_floors(engine)
