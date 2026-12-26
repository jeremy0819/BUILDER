# -*- coding: utf-8 -*-
"""0.7.0：銷售坪數用「允建容積」和「實際畫的容積」中較小的那個。"""
import copy
import json
import pathlib
import re

import pytest

from core.redcf import calc_坪效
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
                      r'saleable:([\d.]+),total:(\d+),scr:([\d.]+),ratio:([\d.]+),rr:([\d.]+),warn:(\[[^\]]*\])\}', html)
    assert len(rows) == 6
    for mode, bonus, *numbers, warn in rows:
        engine = copy.deepcopy(base)
        engine["case_type"] = "危老" if mode == "weilao" else "都更"
        engine["params"]["獎勵率"] = float(bonus)
        r = recompute(engine)
        core = [r[k] for k in ("allow_floor_area", "remaining_floor_area", "saleable_area", "total_sales",
                               "shared_cost_ratio", "owner_return_ratio", "return_rate")]
        assert [float(n) for n in numbers] == pytest.approx(core, abs=1e-3), (mode, bonus)
        assert json.loads(warn) == [w["code"] for w in r["warnings"]]
