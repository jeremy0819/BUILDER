# -*- coding: utf-8 -*-
"""合建的地主／建商分配，以及拆除、鑽探、鄰房鑑定、其他工程費用。數字全部虛構。"""
import math

import pytest

from core.redcf import calc_投報全案, input_hash, recompute, recompute_review, 財務率預設
from core.redcf.recompute import _analysis
from test_review_cost import codes, engine

COSTS = ("拆除費用", "其他工程費用", "鑽探費用", "鄰房鑑定費用")


def message(result, code):
    return next(w for w in result["warnings"] if w["code"] == code)


# ── 合建分配 ─────────────────────────────────────────────────
def test_split_gives_owner_a_share_of_sales_and_leaves_the_cost_to_the_developer():
    r = recompute(engine(mode="合建", 地主分配比例=0.45))
    投 = _analysis(engine(mode="合建", 地主分配比例=0.45))[3]
    assert r["owner_return_value"] == pytest.approx(投["總銷"] * 0.45, abs=1)
    assert r["owner_return_ratio"] == 0.45
    assert 投["建商利潤"] == pytest.approx(投["總銷"] * 0.55 - 投["共同負擔"])
    assert r["return_rate"] == pytest.approx(投["建商利潤"] / 投["共同負擔"], abs=1e-4)
    assert 投["地主分回價值"] + 投["共同負擔"] + 投["建商利潤"] == pytest.approx(投["總銷"])


def test_split_changes_who_gets_what_but_not_the_project():
    plain, split = recompute(engine(mode="合建")), recompute(engine(mode="合建", 地主分配比例=0.45))
    for key in ("total_sales", "shared_cost", "shared_cost_ratio", "saleable_area", "allow_floor_area"):
        assert plain[key] == split[key], key
    assert split["return_rate"] < plain["return_rate"]


def test_break_even_share_in_the_message_really_breaks_even():
    打平 = 1 - _analysis(engine(mode="合建"))[3]["共負比"]
    assert abs(_analysis(engine(mode="合建", 地主分配比例=打平))[3]["建商利潤"]) < 1e-6
    note = message(recompute(engine(mode="合建", 地主分配比例=0.3)), "JOINT_SPLIT")
    上限 = math.floor(打平 * 1000) / 10                # 無條件捨去，照著談不會變成虧錢
    assert f"地主分到 {上限:.1f}% 是上限，再多建商就虧錢" in note["message"] and "不是建議的比例" in note["message"]
    assert "拆除、鑽探、鄰房鑑定還沒算，實際的上限更低" in note["message"]
    全填 = engine(mode="合建", 地主分配比例=0.3, 拆除費用=10, 鑽探費用=1, 鄰房鑑定費用=1)
    assert "還沒算" not in message(recompute(全填), "JOINT_SPLIT")["message"]


def test_no_break_even_is_offered_when_sales_cannot_cover_cost():
    note = message(recompute(engine(mode="合建", 地主分配比例=0.3, 住宅單價=5)), "JOINT_SPLIT")["message"]
    assert "總銷不夠付成本，地主一坪都不分，建商也虧" in note and "上限" not in note


def test_fraction_typed_as_percent_is_questioned():
    assert "六成要填 60，不是 0.6" in message(recompute(engine(mode="合建", 地主分配比例=0.006)), "SPLIT_LOOKS_SMALL")["message"]
    assert not [w for w in recompute(engine(mode="合建", 地主分配比例=0.1))["warnings"] if w["code"] == "SPLIT_LOOKS_SMALL"]


def test_site_cost_larger_than_sales_is_questioned():
    out = [w["message"] for w in recompute(engine(拆除費用=2500000))["warnings"] if w["code"] == "PRICE_UNIT"]
    assert out and "拆除費用 2,500,000 萬，比全案總銷還多" in out[0]


def test_losing_split_is_an_error_not_a_footnote():
    賺 = message(recompute(engine(mode="合建", 地主分配比例=0.3)), "JOINT_SPLIT")
    賠 = recompute(engine(mode="合建", 地主分配比例=0.9))
    assert 賺["level"] == "info" and "建商賺" in 賺["message"]
    assert message(賠, "JOINT_SPLIT")["level"] == "error" and "建商虧" in message(賠, "JOINT_SPLIT")["message"]
    assert 賠["return_rate"] < 0


def test_missing_or_misplaced_split_is_said_out_loud():
    assert "DEVELOPER_SHARE_MISSING" in codes(recompute(engine(mode="合建")))
    assert "DEVELOPER_SHARE_MISSING" not in codes(recompute(engine(mode="合建", 地主分配比例=0.45)))
    權變 = recompute(engine(地主分配比例=0.45))
    assert "SPLIT_NOT_USED" in codes(權變)
    assert 權變["owner_return_value"] == recompute(engine())["owner_return_value"]


@pytest.mark.parametrize("bad", [0, 1, 1.2, -0.1, float("nan")])
def test_impossible_split_is_refused(bad):
    with pytest.raises(ValueError, match="地主分配比例"):
        recompute(engine(mode="合建", 地主分配比例=bad))


# ── 拆除、鑽探、鄰房鑑定、其他工程 ────────────────────────────
def test_unfilled_costs_change_nothing():
    zero = engine(**{k: 0 for k in COSTS})
    plain, filled = recompute(engine(), "t"), recompute(zero, "t")
    assert plain == filled
    assert not any(k in engine()["params"] for k in COSTS)      # 沒填就不進 engine，舊案件的 input_hash 不變


@pytest.mark.parametrize("name,item", [("拆除費用", "A工程費用"), ("其他工程費用", "A工程費用"),
                                       ("鑽探費用", "C權變費用"), ("鄰房鑑定費用", "C權變費用")])
def test_each_cost_lands_in_its_official_category_once(name, item):
    before, after = _analysis(engine())[3], _analysis(engine(**{name: 1000.0}))[3]
    assert after[item] - before[item] == pytest.approx(1000.0)
    assert after["B管維費用"] == before["B管維費用"]
    利息 = 1000.0 * 0.7 * 0.03 * 3 * 0.5 if item[0] == "A" else 0.0     # 工程款要先借，照建融的算法
    稅差 = after["_明細"]["營業稅"] - before["_明細"]["營業稅"]            # 權利變換的營業稅跟著成本走，不是固定比率
    assert after["共同負擔"] - before["共同負擔"] == pytest.approx(1000.0 + 利息 + 稅差) and 0 < abs(稅差) < 50
    assert input_hash(engine()) != input_hash(engine(**{name: 1000.0}))


def test_costs_reach_the_review_basis_too():
    before, after = recompute_review(engine()), recompute_review(engine(拆除費用=800.0, 鑽探費用=30.0, 鄰房鑑定費用=60.0))
    assert after["shared_cost"] - before["shared_cost"] > 890
    assert after["shared_cost_ratio"] > before["shared_cost_ratio"]


@pytest.mark.parametrize("name", COSTS)
def test_negative_cost_is_refused(name):
    with pytest.raises(ValueError, match=name):
        recompute(engine(**{name: -1}))


def test_plain_calculation_without_the_new_keys_still_works():
    p = {**財務率預設, "營造單價": 20.0, "住宅單價": 70.0, "店舖坪數": 0, "店舖單價": 0, "車位數": 0, "車位單價": 0, "戶數": 30}
    assert calc_投報全案(1000.0, 2000.0, p)["建商利潤"] is None
