# -*- coding: utf-8 -*-
"""送審口徑、容積移轉費用、依容積推層數。數字全部虛構，只驗公式與守恆。"""
import copy
import json
import pathlib

import pytest

from core.redcf import (calc_共同負擔, calc_投報全案, calc_權變營業稅, calc_現金流分期, fit_typical_floors, input_hash,
                        load_review_basis, recompute, recompute_review, 財務率預設)
from core.redcf.capacity import calc_容積查核
from core.redcf.contract import GROSS_FLOOR_LOW
from core.redcf.recompute import _analysis
from core.redcf.review_cost import _sales_fee, calc_送審共同負擔, loan_months

ROOT = pathlib.Path(__file__).resolve().parents[1]


def engine(above=9, below=3, case_type="都更", mode="全案管理", **params):
    floors = [{"啟用": True, "樓層": f"B{i}F", "樓板": 700.0, "計容積": 0, "梯廳": 0, "安全梯": 0, "陽台": 0}
              for i in range(1, below + 1)]
    floors += [{"啟用": True, "樓層": f"{i}F", "樓板": 500.0, "計容積": 410.0, "梯廳": 25.0, "安全梯": 60.0, "陽台": 45.0}
               for i in range(1, above + 1)]
    base = {"案件名稱": "測試", "基地面積": 1000.0, "人行廣場": 0.0, "容積率": 3.0, "獎勵率": 0.3, "容積移轉": 0.0,
            "公設比": 0.33, "梯廳免計基準": 5, "陽台免計基準": 10, "住宅單價": 70.0, "店舖坪數": 0, "店舖單價": 0,
            "車位數": 42, "車位單價": 230, "營造單價": 20.0, "戶數": 30, "權變戶數": 30, "土融土地成本": 0, "地價": 0}
    return {"params": {**base, **params}, "floors": floors, "case_type": case_type, "mode": mode, "owners": []}


def codes(result):
    return [w["code"] for w in result["warnings"]]


# ── 容積移轉費用 ─────────────────────────────────────────────
def test_transfer_cost_defaults_to_zero_and_adds_exactly_once():
    p = {**財務率預設, "營造單價": 20.0, "戶數": 30}
    before = calc_共同負擔(100000.0, 95000.0, 2000.0, p)
    after = calc_共同負擔(100000.0, 95000.0, 2000.0, {**p, "容積移轉費用": 5000.0})
    assert before["H容積移轉費用"] == 0
    assert after["共同負擔"] - before["共同負擔"] == pytest.approx(5000.0 + after["E稅捐"] - before["E稅捐"])   # 營業稅跟著成本變
    for key in before:
        if key not in ("H容積移轉費用", "E稅捐", "共同負擔", "_明細"):
            assert before[key] == after[key], key


def test_transfer_cost_reaches_the_result_and_the_cashflow():
    plain, paid = engine(容積移轉=600.0), engine(容積移轉=600.0, 容積移轉費用=6000.0)
    投, 沒付 = _analysis(paid)[3], _analysis(plain)[3]
    稅差 = 投["E稅捐"] - 沒付["E稅捐"]
    assert recompute(paid)["shared_cost"] - recompute(plain)["shared_cost"] == pytest.approx(6000 + 稅差, abs=1)
    flow = calc_現金流分期(投)
    assert flow["科目"]["H容積移轉費用"] == 6000.0
    assert flow["峰值資金"] == pytest.approx(投["共同負擔"], abs=0.01)
    assert input_hash(plain) != input_hash(paid)


def test_free_transferred_volume_is_flagged_until_a_cost_is_given():
    assert "TRANSFER_COST_MISSING" in codes(recompute(engine(容積移轉=600.0)))
    assert "TRANSFER_COST_MISSING" not in codes(recompute(engine(容積移轉=600.0, 容積移轉費用=6000.0)))
    assert "TRANSFER_COST_MISSING" not in codes(recompute(engine()))


# ── 總樓地板太小 ─────────────────────────────────────────────
def test_missing_basement_and_common_areas_are_flagged():
    full, bare = engine(), engine(below=0)
    容 = calc_容積查核(full["params"], full["floors"])
    assert 容["總樓地板面積"] / 容["計入容積_修正後"] > GROSS_FLOOR_LOW
    assert "GROSS_FLOOR_LOW" not in codes(recompute(full))
    assert "GROSS_FLOOR_LOW" in codes(recompute(bare))


# ── 送審口徑 ─────────────────────────────────────────────────
def test_review_cost_follows_the_published_formulas():
    投 = calc_投報全案(1800.0, 2200.0, {**財務率預設, "營造單價": 20.0, "住宅單價": 70.0, "店舖坪數": 0, "店舖單價": 0,
                                 "車位數": 40, "車位單價": 230.0, "戶數": 30, "容積移轉費用": 6000.0})
    審 = calc_送審共同負擔(投, 1200.0, 2200.0, 30, 9, 3)
    d, A, C, H = 審["_明細"], 投["A工程費用"], 投["C權變費用"], 6000.0
    拆遷, 信託 = 投["_明細"]["拆遷補償"], 投["_明細"]["信託公基金"]
    assert d["貸款利率"] == pytest.approx(0.3 * 0.0173 + 0.7 * 0.0326)
    assert d["貸款月數"] == loan_months(9, 3) == (4 + 2 * 2) + 9 + 12
    年 = d["貸款月數"] / 12
    assert 審["D貸款利息"] == pytest.approx((拆遷 + H) * d["貸款利率"] * 年 + (A + C - 拆遷) * d["貸款利率"] * 年 / 2)
    assert (d["人事行政費率"], d["風險管理費率"]) == (0.045, 0.125)      # 基地 <1500 ㎡、<2500 坪、30 戶
    assert d["人事行政"] == pytest.approx((A + C) * 0.045)
    assert d["風險管理"] == pytest.approx((A + C + 審["D貸款利息"] + 信託 + d["人事行政"] + H) * 0.125)
    assert d["銷售管理"] == pytest.approx(審["共同負擔"] * 0.06)          # 25 億以下 6%，基準是實施者分得的價值
    assert sum(審[k] for k in 審 if k[0] in "ABCDEFH" and k[1] != "_") == pytest.approx(審["共同負擔"])
    assert 審["共負比"] == pytest.approx(審["共同負擔"] / 投["總銷"])


def test_business_tax_follows_the_2020_ruling():
    """財政部 109.9.14 台財稅字第 10900611910 號令第 1 點第 1 款：
    （總價值−共同負擔）×（不含營業稅的共同負擔÷總價值）×5%。"""
    for price in (45.0, 70.0, 120.0):
        投 = calc_投報全案(1800.0, 2200.0, {**財務率預設, "營造單價": 20.0, "住宅單價": price, "店舖坪數": 0, "店舖單價": 0,
                                     "車位數": 40, "車位單價": 230.0, "戶數": 30})
        審 = calc_送審共同負擔(投, 1200.0, 2200.0, 30, 9, 3)
        V, S, 稅 = 投["總銷"], 審["共同負擔"], 審["_明細"]["營業稅"]
        assert 稅 == pytest.approx((V - S) * ((S - 稅) / V) * 0.05)
        assert 審["E稅捐"] == pytest.approx(稅 + V * 0.001)
        assert 0 < 稅 / V <= 0.0125                     # x(1−x) 最大四分之一，再乘 5%
    basis = load_review_basis()["vat"]
    assert "10900611910" in basis["source"] and basis["source_url"].startswith("https://law-out.mof.gov.tw/")
    assert recompute_review(engine())["basis"]["vat"] == basis


def test_trial_uses_the_same_ruling_only_for_rights_transformation():
    投 = _analysis(engine())[3]
    V, S, 稅 = 投["總銷"], 投["共同負擔"], 投["_明細"]["營業稅"]
    assert 稅 == pytest.approx((V - S) * ((S - 稅) / V) * 0.05)
    assert recompute_review(engine())["trial_vat"] == {"amount": round(稅, 0), "rate": None, "typed": False}
    for other in ({"mode": "合建"}, {"mode": "買賣"}, {"case_type": "危老"}, {"case_type": "危老", "mode": "合建"}):
        投 = _analysis(engine(**other))[3]
        assert 投["_明細"]["營業稅"] == pytest.approx(投["房地總銷"] * 0.02), other
        assert recompute_review(engine(**other))["trial_vat"]["rate"] == 0.02


@pytest.mark.parametrize("change", [{}, {"mode": "合建"}, {"case_type": "危老"}])
def test_a_rate_typed_into_the_case_is_always_respected(change):
    typed = engine(財務覆寫={"營業稅率": 0.05}, **change)
    投 = _analysis(typed)[3]
    assert 投["_明細"]["營業稅"] == pytest.approx(投["房地總銷"] * 0.05)
    assert recompute_review(typed)["trial_vat"] == {"amount": round(投["_明細"]["營業稅"], 0), "rate": 0.05, "typed": True}


def test_no_tax_is_charged_when_costs_already_exceed_the_sales():
    投 = calc_投報全案(300.0, 2200.0, {**財務率預設, "營造單價": 30.0, "住宅單價": 30.0, "店舖坪數": 0, "店舖單價": 0,
                                "車位數": 0, "車位單價": 0.0, "戶數": 30})
    審 = calc_送審共同負擔(投, 1200.0, 2200.0, 30, 9, 3)
    assert 審["共負比"] > 1 and 審["_明細"]["營業稅"] == 0
    assert 投["共負比"] > 1 and 投["_明細"]["營業稅"] == 0
    assert calc_權變營業稅(0.0, 0.0) == calc_權變營業稅(100.0, 100.0) == 0


def test_fee_tiers_never_exceed_the_published_caps():
    basis = load_review_basis()
    assert max(max(row) for row in basis["personnel"]["rates"]) <= 0.06
    assert max(max(row) for row in basis["risk"]["rates"]) <= 0.14
    assert _sales_fee(250000) == pytest.approx(15000)
    assert _sales_fee(600000) == pytest.approx(15000 + 13750 + 5000)
    assert loan_months(10, 0) == 22


def test_review_result_states_its_basis_and_leaves_the_trial_alone():
    eng = engine()
    before, trial = copy.deepcopy(eng), recompute(eng, computed_at="2026-01-01T00:00:00+00:00")
    review = recompute_review(eng)
    assert eng == before
    assert trial == recompute(eng, computed_at="2026-01-01T00:00:00+00:00")
    assert review["applicable"] and review["input_hash"] == input_hash(eng)
    assert review["ratio_gap"] == pytest.approx(review["shared_cost_ratio"] - trial["shared_cost_ratio"], abs=2e-4)
    assert sum(i["review"] for i in review["items"]) == pytest.approx(review["shared_cost"], abs=len(review["items"]))
    assert "還沒有核對" in review["basis"]["verified"]["tiers"]
    json.dumps(review)


def test_review_gap_widens_as_the_price_falls():
    gaps = [recompute_review(engine(住宅單價=price))["ratio_gap"] for price in (90.0, 70.0, 50.0)]
    assert gaps[0] < gaps[1] < gaps[2] and gaps[2] > 0


@pytest.mark.parametrize("change", [{"case_type": "危老"}, {"mode": "合建"}, {"mode": "買賣"}])
def test_review_basis_only_applies_to_rights_transformation(change):
    review = recompute_review(engine(**change))
    assert review["applicable"] is False and review["reason"]
    assert "shared_cost" not in review


# ── 依容積推層數 ──────────────────────────────────────────────
@pytest.mark.parametrize("params", [{}, {"獎勵率": 0.5}, {"容積率": 2.0}, {"容積移轉": 600.0}])
def test_fit_stops_exactly_before_the_volume_is_exceeded(params):
    fit = fit_typical_floors(engine(above=1, **params))
    n, eng = fit["floors"], fit["engine"]
    assert [f["樓層"] for f in eng["floors"]][:3] == ["B1F", "B2F", "B3F"]
    assert sum(1 for f in eng["floors"] if f["樓層"][0] != "B") == n > 1
    assert calc_容積查核(eng["params"], eng["floors"])["容積餘量"] >= 0
    more = eng["floors"] + [{**eng["floors"][-1], "樓層": f"{n + 1}F"}]
    assert calc_容積查核(eng["params"], more)["容積餘量"] < 0


def test_fit_reports_zero_instead_of_pretending_one_floor_fits():
    tiny = engine(above=2, 容積率=0.2)
    assert fit_typical_floors(tiny) == {"floors": 0, "engine": tiny}
    with pytest.raises(ValueError):
        fit_typical_floors({**engine(), "floors": []})


def test_basis_file_is_shipped_to_the_browser():
    assert '"core/redcf/review_cost_basis.json"' in (ROOT / "apps/web/core-bundle.js").read_text(encoding="utf-8")


def test_loan_terms_behind_the_interest_are_reported():
    """試算的利息靠幾個假設撐著，畫面要講得出來：用回傳的條件手算要對得上。"""
    for e in (engine(), engine(mode="合建", 土融土地成本=50000)):
        loan, 投 = recompute_review(e)["trial_loan"], _analysis(e)[3]
        手算 = 投["A工程費用"] * loan["建融成數"] * loan["建融利率"] * loan["建融年期"] * loan["現金流係數"]
        assert loan["build"] == round(手算, 0)
        assert abs(loan["interest"] - 投["D貸款利息"]) <= 1 and (loan["land"] > 0) == (e["mode"] == "合建")
