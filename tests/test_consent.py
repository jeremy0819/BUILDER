# -*- coding: utf-8 -*-
"""同意門檻（都更條例第 37 條）：邊界戶數、單一來源、舊說法不得回來。"""
import json
import pathlib
import re

import pytest

from core.redcf import consent_requirement, consent_rule, consent_threshold, load_consent_rules, required_households
from core.redcf.decision import decide
from core.redcf.recompute import recompute

根 = pathlib.Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("route,total,need", [
    ("undesignated", 48, 39),   # 38.4 → 39
    ("undesignated", 50, 41),   # 剛好 40 戶不算超過
    ("renewal_area", 48, 37),   # 剛好 36 戶不算超過
    ("article7", 48, 25),       # 剛好 24 戶不算超過
    ("public", 47, 24),
    ("undesignated", 1, 1),
    ("renewal_area", 0, 0),
])
def test_最少同意戶數_超過不含剛好等於(route, total, need):
    assert required_households(total, "都更", route) == need


def test_每一條在每個戶數都是最小的超過():
    for rule in load_consent_rules()["routes"]:
        for total in range(1, 301):
            need = required_households(total, "都更", rule["id"])
            assert need * rule["den"] > total * rule["num"]
            assert (need - 1) * rule["den"] <= total * rule["num"]
            assert need <= total


@pytest.mark.parametrize("case_type", ["危老", "danger_building"])
def test_危老要全體同意_劃定方式不影響(case_type):
    assert required_households(48, case_type, "article7") == 48
    assert required_households(48, case_type, "article7", "合建") == 48
    need = consent_requirement(48, case_type)
    assert len(need["notes"]) == 1 and "116 年 5 月 31 日" in need["notes"][0] and "第 5 條" in need["law"]


def test_合建要全體同意_不能套用權利變換的多數決():
    """第 43 條：經全體同意才能協議合建。沒簽的人不受合建契約拘束。"""
    assert required_households(48, "都更", "article7", "合建") == 48
    assert required_households(48, "都更", "article7", "全案管理") == required_households(48, "都更", "article7") == 25
    need = consent_requirement(48, "都更", "article7", "合建")
    assert need["text"] == "全體同意" and "第 44 條" in need["notes"][0]


def test_說明要講出人數和戶數不同_以及可以撤銷同意():
    notes = "".join(consent_requirement(48)["notes"])
    assert "不是戶數" in notes and "四個比率" in notes and "撤銷同意" in notes


def test_沒指定劃定方式就用最高的():
    assert consent_rule("都更")["id"] == "undesignated"
    assert consent_threshold() == max(r["num"] / r["den"] for r in load_consent_rules()["routes"])


def test_不認得的劃定方式要報錯():
    with pytest.raises(ValueError):
        consent_rule("都更", "somewhere")


def test_說明要講出沒算面積():
    need = consent_requirement(30, "都更", "renewal_area")
    assert need["required"] == 23 and any("只算戶數" in n for n in need["notes"])


def test_規則表改不動來源():
    load_consent_rules()["routes"].clear()
    assert load_consent_rules()["routes"]


def test_決策引擎的預設門檻來自同一份():
    engine = json.loads((根 / "schemas/examples/v2/v2_1_案例D_權變示範.json").read_text(encoding="utf-8"))["engine"]
    result, base = recompute(engine), {"stage": "S2", "input_hash": "sha256:" + "a" * 64}
    urgency = [decide(result, {**base, "consent": c}, {})["decision_urgency"]
               for c in ({"agreed": 1, "total": 5}, {"agreed": 1, "total": 5, "threshold": consent_threshold()})]
    assert urgency[0] == urgency[1]


def test_沒有任何頁面或文件還寫舊的門檻():
    舊 = re.compile(r"自(行劃定|劃)(更新單元)?\s*\**3/4|政府劃定\s*\**1/2|其餘（含自行劃定）|都更通常要?\s*3/4|門檻 80% 即可")
    files = [*(根 / "apps/web").glob("*.html"), *(根 / "apps/web").glob("*.js"), *(根 / "apps/web/docs").glob("*.md"),
             *(根 / "docs/handbook").glob("*.md"), *(根 / "docs/methodology").glob("*.md"), *(根 / "tools").glob("*.py")]
    中了 = [f.name for f in files if 舊.search(f.read_text(encoding="utf-8"))]
    assert len(files) > 40 and not 中了
