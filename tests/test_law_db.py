"""危老獎勵上限表要和現行條文一致：危老條例第 6 條（112-12-06）、容積獎勵辦法（114-03-04）。"""
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from core.redcf import (calc_獎勵率合計, check_bonus_limit, 範本參數, 範本案件類型, 範本獎勵拆解)  # noqa: E402
from core.redcf.law_db import BONUS_TOTAL_CAP, BONUS_危老  # noqa: E402

上限 = {項["key"]: 項["cap"] for 項 in BONUS_危老}


def test_危老各項上限等於現行條文():
    assert 上限 == {"基本": 0.10, "退縮": 0.10, "耐震": 0.10, "綠建築": 0.10, "智慧": 0.10,
                    "無障礙": 0.05, "公設": 0.05, "規模": 0.10, "時程": 0.0}


def test_時程獎勵已屆期_填了就提醒():
    超出 = check_bonus_limit({"時程": 0.01}, "危老")
    assert [項["條文"] for 項 in 超出] == ["危老條例第 6 條第 2 項"]


def test_規模獎勵加上一般上限等於合計上限():
    assert BONUS_TOTAL_CAP["危老"]["cap"] == pytest.approx(0.30 + 上限["規模"])


@pytest.mark.parametrize("鍵", [鍵 for 鍵, 類 in 範本案件類型.items() if 類 == "危老"])
def test_危老範本不超過單項上限_合計等於獎勵率(鍵):
    assert check_bonus_limit(範本獎勵拆解[鍵], "危老") == []
    assert calc_獎勵率合計(範本獎勵拆解[鍵], "危老") == pytest.approx(範本參數[鍵]["獎勵率"])
