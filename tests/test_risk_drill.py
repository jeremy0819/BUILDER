# -*- coding: utf-8 -*-
"""風險演練：每個有數字的事件都必須真的改變 Core 結果；沒有數字的事件不得假裝有。"""
import copy
import json
import pathlib

import pytest

from core.redcf.finance import 財務率預設
from core.redcf.recompute import recompute
from core.redcf.risk_drill import METRICS, draw_risk_events, load_risk_deck, run_risk_drill

ROOT = pathlib.Path(__file__).resolve().parents[1]
DECK = load_risk_deck()
EVENTS = {e["id"]: e for e in DECK["events"]}
MODELLED = [e for e in DECK["events"] if e.get("effects")]
MODES = ("全案管理", "合建")


@pytest.fixture
def engine():
    example = ROOT / "schemas/examples/v2/v2_案例D_危老合建.json"
    engine = json.loads(example.read_text(encoding="utf-8"))["engine"]
    engine["params"]["權變戶數"] = engine["params"]["戶數"]   # 原案沒有安置戶，補償類事件會沒有對象
    return engine


def measure(engine):
    result = recompute(engine)
    return {k: result[k] for k in METRICS}


@pytest.mark.parametrize("mode", MODES)
@pytest.mark.parametrize("event", MODELLED, ids=lambda e: e["id"])
def test_有數字的事件_必須真的讓投報率下降(engine, event, mode):
    engine["mode"] = mode
    step = run_risk_drill(engine, [{"event": event["id"]}])["steps"][0]
    assert step["hit_delta"]["return_rate"] < 0 and step["moved"]


def test_案件沒有安置戶_補償事件要標示沒有作用_不能當成風險為零(engine):
    engine["params"]["權變戶數"] = 0
    step = run_risk_drill(engine, [{"event": "holdup"}])["steps"][0]
    assert step["modelled"] is True and step["moved"] is False


@pytest.mark.parametrize("event", MODELLED, ids=lambda e: e["id"])
def test_幅度越大_影響越大_幅度為零就沒有影響(engine, event):
    impact = lambda size: run_risk_drill(engine, [{"event": event["id"], "size": size}])["total_delta"]["return_rate"]
    assert impact(0) == 0
    assert impact(event["size"] * 2) < impact(event["size"]) < 0


def test_沒有對應輸入的事件_不給數字而且說明原因(engine):
    silent = [e for e in DECK["events"] if not e.get("effects")]
    assert silent
    for event in silent:
        assert event["unmodelled"] and "size" not in event
        step = run_risk_drill(engine, [{"event": event["id"], "response": event["responses"][0]["id"]}])["steps"][0]
        assert step["modelled"] is False and step["changes"] == []
        assert set(step["after_delta"].values()) == {0}


@pytest.mark.parametrize("event", MODELLED, ids=lambda e: e["id"])
def test_對策若讓影響歸零_必須寫明代價在哪裡(engine, event):
    """「不加碼」在 Core 看起來是零成本；不說明就會變成誤導。"""
    for response in event["responses"]:
        step = run_risk_drill(engine, [{"event": event["id"], "response": response["id"]}])["steps"][0]
        if step["after_delta"]["return_rate"] >= 0:
            assert response.get("unmodelled"), (event["id"], response["id"])


def test_數字全部等於直接呼叫_recompute(engine):
    out = run_risk_drill(engine, [{"event": "cost_up", "size": 10}, {"event": "price_drop", "size": 5}])
    changed = copy.deepcopy(engine)
    changed["params"]["營造單價"] *= 1.10
    after_cost = measure(changed)
    changed["params"]["住宅單價"] *= 0.95
    assert out["base"] == measure(engine)
    assert out["steps"][0]["after"] == pytest.approx(after_cost)
    assert out["final"] == pytest.approx(measure(changed))
    assert out["total_delta"]["return_rate"] == pytest.approx(out["final"]["return_rate"] - out["base"]["return_rate"])


def test_財務事件從案件自己的設定接著算_不是從預設值(engine):
    engine["params"]["財務覆寫"]["建融利率"] = 0.025
    change = run_risk_drill(engine, [{"event": "rate_up", "size": 1}])["steps"][0]["changes"][0]
    assert change == {"input": "建融利率", "before": 0.025, "after": 0.035}


def test_容積超出時縮小樓層_縮到剛好_不會讓投報率變好(engine):
    for mode in MODES:
        engine["mode"] = mode
        out = run_risk_drill(engine, [{"event": "bonus_cut", "response": "trim"}])
        step = out["steps"][0]
        assert step["hit"]["remaining_floor_area"] < 0
        assert step["after"]["remaining_floor_area"] >= -1e-6
        assert step["after_delta"]["return_rate"] < 0


def _slab(engine):
    return sum(f["樓板"] for f in engine["floors"] if f["樓層"].endswith("F") and f["樓層"][:-1].isdigit())


def test_有圖說面積表時_縮小樓層要真的縮樓板():
    """面積表的案件沒有逐層計容積。只扣帳面、樓板沒變，投報率就不會變，看起來像縮樓層沒有用。"""
    engine = json.loads((ROOT / "schemas/examples/v2/v2_案例A_都更全案管理.json").read_text(encoding="utf-8"))["engine"]
    before = _slab(engine)
    change = run_risk_drill(engine, [{"event": "bonus_cut", "response": "trim"}])["steps"][0]
    trim = [c for c in change["changes"] if c["input"] == "地上樓板合計"][0]
    assert engine["params"]["面積表計入容積"] and trim["before"] == pytest.approx(before) and trim["after"] < before * .99
    assert change["after"]["remaining_floor_area"] == pytest.approx(0, abs=.01)
    assert change["after"]["return_rate"] > change["hit"]["return_rate"]


def test_梯廳超過免計時_縮到剛好_不多縮(engine):
    for f in engine["floors"]:
        f["梯廳"] = f["樓板"] * .15
    step = run_risk_drill(engine, [{"event": "bonus_cut", "size": 20, "response": "trim"}])["steps"][0]
    assert step["hit"]["remaining_floor_area"] < 0
    assert step["after"]["remaining_floor_area"] == pytest.approx(0, abs=.01)


def test_買地的案子_延後也要多付土地貸款利息(engine):
    engine["mode"], engine["params"]["土融土地成本"] = "合建", 100000
    changes = run_risk_drill(engine, [{"event": "slow_sales", "size": 12}])["steps"][0]["changes"]
    assert {c["input"]: round(c["after"] - c["before"], 6) for c in changes} == {"建融年期": 1, "土融年期": 1}


def test_利率上限的代價也算在土地貸款_價格沒回來比照賣更差(engine):
    engine["mode"], engine["params"]["土融土地成本"] = "合建", 100000
    step = run_risk_drill(engine, [{"event": "rate_up", "size": 1, "response": "fix"}])["steps"][0]
    assert {c["input"] for c in step["changes"]} == {"建融利率", "土融利率"}
    after = lambda choice: run_risk_drill(engine, [{"event": "price_drop", "size": 10, "response": choice}])["final"]["return_rate"]
    assert after("hold_lost") < after("sell") < after("hold")


def test_不改動傳入的案件(engine):
    before = copy.deepcopy(engine)
    run_risk_drill(engine, [{"event": e["id"], "response": e["responses"][-1]["id"]} for e in DECK["events"]])
    assert engine == before


def test_抽牌_同一個_seed_同一局_每個階段一張():
    games = [draw_risk_events(seed) for seed in range(60)]
    assert games == [draw_risk_events(seed) for seed in range(60)]
    assert all([EVENTS[i]["stage"] for i in game] == DECK["stages"] for game in games)
    assert {i for game in games for i in game} == set(EVENTS), "每一張牌都要抽得到"


@pytest.mark.parametrize("steps, message", [
    ([{"event": "nope"}], "沒有這個事件"),
    ([{"event": "cost_up", "response": "nope"}], "沒有這個對策"),
    ([{"event": "cost_up", "size": 81}], "幅度要在"),
    ([{"event": "cost_up", "size": -1}], "幅度要在"),
    ([{"event": "cost_up", "size": float("nan")}], "幅度要在"),
    ([{"event": "withdraw", "size": 5}], "沒有可調的幅度"),
    ([{"event": "cost_up"}, {"event": "cost_up"}], "不能重複"),
])
def test_錯誤輸入要擋下_不可默默忽略(engine, steps, message):
    with pytest.raises(ValueError, match=message):
        run_risk_drill(engine, steps)


def test_事件牌格式():
    assert len(EVENTS) == len(DECK["events"])
    for event in DECK["events"]:
        assert event["stage"] in DECK["stages"] and event["why"] and event["concept"]
        ids = [r["id"] for r in event["responses"]]
        assert 2 <= len(ids) <= 3 and len(set(ids)) == len(ids)
        for effect in event.get("effects", []) + [e for r in event["responses"] for e in r.get("effects", [])]:
            if effect["at"] == "finance":
                assert effect["param"] in 財務率預設, "財務參數名稱打錯會被 Core 默默忽略"
        text = json.dumps(event, ensure_ascii=False)
        assert "機率" not in text and "%" not in event["title"], "事件牌不得出現沒有根據的機率"
