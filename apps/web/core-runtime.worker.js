/* core-runtime.worker.js — M5.5 B 軌：瀏覽器內執行「同一份」RE-DCF Core（Pyodide, Web Worker）。
   在背景執行緒把 core-bundle.js 還原成 /builder 目錄樹後 import core.redcf。
   不載入 pandas；Decision / Strategy / Allocation 使用 jsonschema 驗證凍結合約，
   由固定版本 Pyodide loadPackage 載入驗證器及相依套件。唯一計算來源仍是 Core。
   紅線：唯一計算來源＝core/redcf；本檔只搬運與呼叫，不含任何財務公式。 */
"use strict";
const PYODIDE_VER = "0.26.4";
const CDN = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VER}/full/`;
const LOCAL = new URL(`runtime/pyodide-${PYODIDE_VER}/`, self.location.href).href;
let pyodide = null, ready = false;

const post = (type, extra) => self.postMessage(Object.assign({ type }, extra || {}));

async function init() {
  try {
    post("progress", { pct: 5, msg: "載入 Python 執行環境…" });
    // Fall back only when the local distribution is absent. Corruption/partial loads fail closed.
    let base = LOCAL;
    const probe = await fetch(LOCAL + "pyodide.js", { method: "HEAD" });
    if (probe.status === 404) base = CDN;
    else if (!probe.ok) throw new Error("local-runtime-unavailable");
    importScripts(base + "pyodide.js");
    importScripts("core-bundle.js");            // 同源；設定 self.CORE_FILES / CORE_BUNDLE_VERSION
    pyodide = await loadPyodide({ indexURL: base });
    // Decision, Strategy and Allocation validate with Core's existing dependency.
    await pyodide.loadPackage("jsonschema");
    pyodide.runPython("import jsonschema"); // Failed package downloads must prevent ready.
    post("progress", { pct: 70, msg: "還原 RE-DCF Core 原始碼…" });
    const files = self.CORE_FILES || {};
    for (const rel in files) {
      const full = "/builder/" + rel;
      const dir = full.slice(0, full.lastIndexOf("/"));
      pyodide.FS.mkdirTree(dir);
      pyodide.FS.writeFile(full, files[rel], { encoding: "utf8" });
    }
    post("progress", { pct: 90, msg: "初始化計算核心…" });
    pyodide.runPython("import sys\nif '/builder' not in sys.path: sys.path.insert(0, '/builder')\nimport json\nimport core.redcf as _redcf");
    // M7.4：把 Core 的結構化拒答（reason_code／paths）保成可解析的信封，
    // 而非讓它變成一段 traceback 字串——UI 必須能逐條點名不支援的路徑。
    pyodide.runPython(
      "def _redcf_attribute_safe(before, after, target, method):\n" +
      "    try:\n" +
      "        return {'attribution': _redcf.attribute(before, after, target=target, method=method)}\n" +
      "    except _redcf.AttributionUnsupported as e:\n" +
      "        return {'unsupported': {'reason_code': e.reason_code,\n" +
      "                               'paths': list(e.paths), 'message': str(e)}}\n"
    );
    ready = true;
    post("ready", {
      core_version: pyodide.runPython("_redcf.CORE_VERSION"),
      bundle: self.CORE_BUNDLE_VERSION, pyodide: PYODIDE_VER, runtime_source: base === LOCAL ? "same-origin" : "cdn-fallback"
    });
  } catch (err) {
    post("fatal", { msg: String((err && err.message) || err) });   // 不得靜默失敗
  }
}

self.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === "recompute") {
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_engine_json", JSON.stringify(m.engine));
      pyodide.globals.set("_consent_route", m.route || "");
      const out = pyodide.runPython(
        "_e = json.loads(_engine_json)\n" +
        "json.dumps({'result': _redcf.recompute(_e), " +
        "'cashflow': _redcf.recompute_cashflow(_e), 'review': _redcf.recompute_review(_e), " +
        "'consent': _redcf.consent_requirement(_e['params'].get('戶數') or 0, _e.get('case_type', '都更'), _consent_route or None, _e.get('mode')), " +
        "'input_hash': _redcf.input_hash(_e)})"
      );
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  } else if (m.type === "fit-floors") {
    // 依容積推標準層要幾層：判斷在 core/redcf/massing.py。
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_fit_json", JSON.stringify(m.engine));
      post("result", { id: m.id, floors: pyodide.runPython("_redcf.fit_typical_floors(json.loads(_fit_json))['floors']") });
    } catch (err) { post("result", { id: m.id, error: String((err && err.message) || err) }); }
  } else if (m.type === "dashboard") {
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_dashboard_json", JSON.stringify(m.query || {}));
      const out = pyodide.runPython("from core.redcf.dashboard import query_dashboard\n" +
        "json.dumps({'dashboard': query_dashboard(**json.loads(_dashboard_json))})");
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) { post("result", { id: m.id, error: String((err && err.message) || err) }); }
  } else if (m.type === "drill" || m.type === "drill-deck") {
    // 風險演練：抽牌、套用幅度與重算都在 core/redcf/risk_drill.py，Worker 只搬運。
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_drill_json", JSON.stringify({ engine: m.engine, steps: m.steps, seed: m.seed }));
      const call = m.type === "drill"
        ? "json.dumps({'drill': run_risk_drill(_dq['engine'], _dq['steps'])})"
        : "json.dumps({'deck': load_risk_deck(), 'drawn': draw_risk_events(_dq['seed'])})";
      const out = pyodide.runPython(
        "from core.redcf.risk_drill import draw_risk_events, load_risk_deck, run_risk_drill\n" +
        "_dq = json.loads(_drill_json)\n" + call);
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) { post("result", { id: m.id, error: String((err && err.message) || err) }); }
  } else if (m.type === "market") {
    // 市況模擬：庫存推算與房價關係都在 core/redcf/market_scenario.py，這裡只搬運。
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_market_json", JSON.stringify(m.query || {}));
      const out = pyodide.runPython("from core.redcf.market_scenario import run_market_scenario\n" +
        "json.dumps(run_market_scenario(json.loads(_market_json)))");
      post("result", { id: m.id, market: JSON.parse(out) });
    } catch (err) { post("result", { id: m.id, error: String((err && err.message) || err) }); }
  } else if (m.type === "today") {
    // M7.2 Watchtower：「今天要做什麼」——同一份 core/redcf.build_today（逾期/風險窗判準只有一套）
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_ms_json", JSON.stringify(m.milestones || []));
      pyodide.globals.set("_today_str", m.today || "");
      const out = pyodide.runPython(
        "json.dumps(_redcf.build_today(json.loads(_ms_json), " +
        "today=(_today_str or None)))"
      );
      post("result", { id: m.id, today: JSON.parse(out) });
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  } else if (m.type === "timeline") {
    // M7.1→UI 案件歷程：過去（Activity＋History）＋今天＋未來。排序與分段由
    // core/redcf.build_timeline 決定——同一案在任何頁面的歷程順序只有一套。
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_tl_act", JSON.stringify(m.activity || []));
      pyodide.globals.set("_tl_hist", JSON.stringify(m.history || []));
      pyodide.globals.set("_tl_ms", JSON.stringify(m.milestones || []));
      pyodide.globals.set("_tl_today", m.today || "");
      const out = pyodide.runPython(
        "json.dumps(_redcf.build_timeline(json.loads(_tl_act), json.loads(_tl_hist), " +
        "json.loads(_tl_ms), today=(_tl_today or None)))"
      );
      post("result", { id: m.id, timeline: JSON.parse(out) });
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  } else if (m.type === "attribute") {
    // M7.4 歸因：同一份 core/redcf.attribute。Worker **只搬運**——
    // delta／貢獻／殘差／方法選擇／進位／守恆旗標全部由 Core 決定，此處零計算。
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_at_before", JSON.stringify(m.before || {}));
      pyodide.globals.set("_at_after", JSON.stringify(m.after || {}));
      pyodide.globals.set("_at_target", m.target || "return_rate");
      pyodide.globals.set("_at_method", m.method || "auto");
      const out = pyodide.runPython(
        "json.dumps(_redcf_attribute_safe(json.loads(_at_before), json.loads(_at_after), " +
        "_at_target, _at_method))"
      );
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  } else if (m.type === "decide" || m.type === "allocate") {
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_request_json", JSON.stringify({ engine: m.engine, workflow: m.workflow || {},
        inputs: m.inputs || {}, product: m.product || {}, before_map: m.beforeMap || {} }));
      const prepare = "_q = json.loads(_request_json)\n" +
        "_r = _redcf.recompute(_q['engine'])\n" +
        "_h = _redcf.input_hash(_q['engine'])\n";
      const call = m.type === "decide"
        ? "_d = _redcf.decide(_r, dict(_q['workflow'], input_hash=_h), _q['inputs'])\n" +
          "json.dumps({'result': _r, 'input_hash': _h, 'decision': _d})"
        : "_ho = _redcf.calc_選配映射(_r.get('owner_allocations', []), _q['product'], _h, _q['before_map'])\n" +
          "json.dumps({'result': _r, 'input_hash': _h, 'household_outcome': _ho})";
      const out = pyodide.runPython(prepare + call);
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  } else if (m.type === "analyze") {
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_analysis_json", JSON.stringify({ engine: m.engine, workflow: m.workflow,
        inputs: m.inputs || {}, profiles: m.profiles || [] }));
      const out = pyodide.runPython(
        "_a = json.loads(_analysis_json)\n" +
        "_valid, _errors = _redcf.validate_stakeholder_profiles(_a['profiles'])\n" +
        "if not _valid: raise ValueError('; '.join(_errors))\n" +
        "_r = _redcf.recompute(_a['engine'])\n" +
        "_h = _redcf.input_hash(_a['engine'])\n" +
        "_w = dict(_a['workflow'], input_hash=_h)\n" +
        "_d = _redcf.decide(_r, _w, _a['inputs'])\n" +
        "_s = _redcf.strategize(_d, _w, _a['profiles'])\n" +
        "json.dumps({'result': _r, 'input_hash': _h, 'decision': _d, 'strategy': _s, " +
        "'why': _redcf.explain_decision(_d, _r, _a['inputs'])})"
      );
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  } else if (m.type === "strategize") {
    // M6 THE STRATEGIST：同一份 core/redcf.strategize（建議層）；Worker 只搬運與呼叫，不含邏輯。
    if (!ready) { post("result", { id: m.id, error: "core-not-ready" }); return; }
    try {
      pyodide.globals.set("_dec_json", JSON.stringify(m.decision || {}));
      pyodide.globals.set("_wf_json", JSON.stringify(m.workflow || {}));
      pyodide.globals.set("_prof_json", JSON.stringify(m.profiles || []));
      const out = pyodide.runPython(
        "json.dumps({'strategy': _redcf.strategize(json.loads(_dec_json), " +
        "json.loads(_wf_json), json.loads(_prof_json))})"
      );
      post("result", Object.assign({ id: m.id }, JSON.parse(out)));
    } catch (err) {
      post("result", { id: m.id, error: String((err && err.message) || err) });
    }
  }
};

init();   // 載入即自動初始化
