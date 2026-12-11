/* 首頁沙盒介面：3D 舞台（合成街廓，同源子頁）＋章節面板。
   紀律（沿用首頁）：本檔零公式。
     · 示範街廓的每個數字都由瀏覽器內的 Core 算出——與「工作台」共用同一個 Worker（window.HomeCore）。
       本檔只從 demo-block.js 挑輸入表、把 Core 的 result／decision 原樣搬上畫面；Core 未就緒時不顯示估算值。
     · 房市章只顯示 market-snapshot.js 的快照數值，不換算。
     · 3D 舞台只收「情境＋示範塔樓層數」這類合成幾何指令，不傳任何案件資料。 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var D = window.DEMO_BLOCK, M = window.MARKET_SNAPSHOT;
  var PANES = ["work", "demo", "market", "learn"];
  var SANDBOX = "https://claude.ai/artifact/YEM9AHxjfc1mSkHV8nzyVj";
  var frame = $("sbx-frame");
  if (!frame || !$("pane-work")) return;

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var pct = function (v) { return window.PMWorkflow ? window.PMWorkflow.percent(v) : "—"; };
  var num = function (v, d) {
    return typeof v === "number" && isFinite(v) ? v.toLocaleString("zh-TW", { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }) : "—";
  };
  var current = "work";

  // ── 3D 舞台：只送合成幾何（情境與示範塔樓層數） ─────────────────
  function fitFor(bonus) {
    var hit = D ? D.fit.filter(function (f) { return f.bonus === bonus; })[0] : null;
    return hit ? hit.floors : null;
  }
  function postStage() {
    if (!frame.contentWindow) return;
    var msg = { type: "builder-stage", tower: null };
    if (current === "demo" && D) {
      msg.scenario = "urban";
      msg.tower = { floors: towerFloors(), fit: fitFor(demo.bonus), typH: D.meta.typ_h };
    }
    frame.contentWindow.postMessage(msg, location.origin);
  }
  window.addEventListener("message", function (e) {
    if (e.source === frame.contentWindow && e.origin === location.origin && e.data && e.data.type === "builder-stage-ready") postStage();
  });

  // ── 章節切換（#demo、#market、#learn；其餘含 #entry 都是工作台） ──
  function paneFromHash() {
    var h = location.hash.slice(1);
    return PANES.indexOf(h) > 0 ? h : "work";
  }
  function show(p, fromUser) {
    if (PANES.indexOf(p) < 0) p = "work";
    current = p;
    PANES.forEach(function (x) {
      $("pane-" + x).hidden = x !== p;
      var tab = $("tab-" + x);
      tab.setAttribute("aria-selected", String(x === p));
      tab.tabIndex = x === p ? 0 : -1;
    });
    if (fromUser) {
      if (p === "work") { if (PANES.indexOf(location.hash.slice(1)) > 0) history.replaceState(null, "", location.pathname + location.search); }
      else history.replaceState(null, "", location.pathname + location.search + "#" + p);
    }
    if (p === "demo") startDemo();
    if (p === "market") renderMarket();
    if (p === "learn") renderLearn();
    postStage();
  }
  var tabs = PANES.map(function (x) { return $("tab-" + x); });
  tabs.forEach(function (tab, i) {
    tab.addEventListener("click", function () { show(PANES[i], true); });
    tab.addEventListener("keydown", function (e) {
      var j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? PANES.length - 1 : null;
      if (j === null) return;
      e.preventDefault();
      j = (j + PANES.length) % PANES.length;
      show(PANES[j], true); tabs[j].focus();
    });
  });
  window.addEventListener("hashchange", function () { show(paneFromHash(), false); });

  // ── 示範街廓：BUILDER 四步（Core 即時計算） ─────────────────────
  var demo = D ? { started: false, step: "site", bonus: D.defaults.bonus, floors: null, price: D.defaults.price, cost: D.defaults.cost,
    stage: D.defaults.stage, owner: D.owners[0].owner_id, out: null, error: "", token: 0 } : null;
  function towerFloors() { return demo.step === "site" && demo.floors !== null ? demo.floors : fitFor(demo.bonus); }
  function engine() {
    var t = D.towers[String(towerFloors())];
    var params = Object.assign({}, D.base_params, { 獎勵率: demo.bonus, 住宅單價: demo.price, 營造單價: demo.cost, 戶數: t.戶數, 車位數: t.車位數 });
    return { params: params, floors: t.floors, case_type: "都更", mode: "全案管理", owners: D.owners };
  }
  function core() { return window.HomeCore || null; }
  function compute() {
    var c = core();
    if (!c || !c.ready()) {
      demo.out = null;
      demo.error = c && c.failed() ? "計算核心目前無法使用，示範街廓不顯示估算值；請重新整理後再試。" : "";
      renderOut();
      return;
    }
    var token = ++demo.token;
    setStatus("Core 計算中…");
    c.runtime().decide(engine(), { stage: demo.stage }, D.decision_inputs).then(function (m) {
      if (token !== demo.token) return;
      demo.out = m; demo.error = ""; renderOut();
    }, function (err) {
      if (token !== demo.token) return;
      demo.out = null;
      demo.error = (window.corePlainError ? window.corePlainError(err && err.message) : String(err && err.message)) || "計算失敗";
      renderOut();
    });
  }
  var later = window.coreDebounce ? window.coreDebounce(compute, 250) : compute;
  document.addEventListener("home-core-ready", function () { if (demo && demo.started) compute(); });
  document.addEventListener("home-core-failed", function () { if (demo && demo.started) compute(); });

  function setStatus(text) { var el = $("demo-status"); if (el) el.textContent = text; }
  function startDemo() {
    if (!D) { $("pane-demo").innerHTML = '<p class="sbx-warn">示範街廓資料沒有載入，請重新整理。</p>'; return; }
    if (demo.started) return;
    demo.started = true;
    renderControls();
    compute();
  }
  var STEPS = [["site", "1", "基地"], ["product", "2", "產品"], ["people", "3", "地主"], ["decision", "4", "決策"]];
  function range(id, label, min, max, step, value, unit) {
    return '<div class="sbx-field"><label for="' + id + '">' + label + ' <output id="' + id + '-v">' + esc(unit(value)) + '</output></label>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + value + '"></div>';
  }
  var unitBonus = function (v) { return pct(v).replace(".0%", "%"); };
  var unitFloors = function (v) { return v + " 層（另有裙樓 " + D.meta.podium_floors + " 層）"; };
  var unitPrice = function (v) { return v + " 萬／坪"; };
  function controlsFor(step) {
    var R = D.ranges;
    if (step === "site") {
      return range("demo-bonus", "容積獎勵率", R.bonus[0], R.bonus[1], R.bonus[2], demo.bonus, unitBonus) +
        range("demo-floors", "塔樓標準層", R.floors[0], R.floors[1], R.floors[2], towerFloors(), unitFloors);
    }
    if (step === "product") {
      return range("demo-price", "新屋住宅單價", R.price[0], R.price[1], R.price[2], demo.price, unitPrice) +
        range("demo-cost", "營造單價（含地下室）", R.cost[0], R.cost[1], R.cost[2], demo.cost, unitPrice);
    }
    if (step === "people") {
      var names = {};
      D.groups.forEach(function (g) { g.members.forEach(function (id) { names[id] = g.label; }); });
      return '<div class="sbx-field"><label for="demo-owner">我的舊家</label><select id="demo-owner">' +
        D.owners.map(function (o) { return '<option value="' + esc(o.owner_id) + '"' + (o.owner_id === demo.owner ? " selected" : "") + ">" + esc(o.owner_id + "｜" + names[o.owner_id]) + "</option>"; }).join("") +
        "</select></div>";
    }
    return '<div class="sbx-seg" role="group" aria-label="案件階段" id="demo-stage">' +
      D.stages.map(function (s) { return '<button type="button" data-stage="' + s.id + '" aria-pressed="' + (s.id === demo.stage) + '">' + esc(s.label) + "</button>"; }).join("") + "</div>";
  }
  function renderControls() {
    var pane = $("pane-demo");
    pane.innerHTML =
      '<p class="sbx-eyebrow">BUILDER 計算核心・示範街廓（虛構）</p>' +
      '<h2 class="sbx-h2">用 BUILDER 的四步算這塊地</h2>' +
      '<p class="sbx-lead">左邊的合成街廓走一次 BUILDER 四步。每個數字都由瀏覽器內的計算核心即時算出，和「工作台」用的是同一份 Core；' +
      '輸入是示範假設，不是你的案件。</p>' +
      '<div class="sbx-steps" role="group" aria-label="四步" id="demo-steps">' +
      STEPS.map(function (s) { return '<button type="button" data-step="' + s[0] + '" aria-pressed="' + (s[0] === demo.step) + '"><b>' + s[1] + "</b>" + s[2] + "</button>"; }).join("") + "</div>" +
      '<div id="demo-controls">' + controlsFor(demo.step) + "</div>" +
      '<p class="sbx-status" id="demo-status" role="status" aria-live="polite"></p>' +
      '<div id="demo-out"></div>';
    bindControls();
    renderOut();
  }
  function bindControls() {
    $("pane-demo").querySelectorAll("[data-step]").forEach(function (b) {
      b.addEventListener("click", function () { demo.step = b.getAttribute("data-step"); renderControls(); compute(); postStage(); });
    });
    var live = function (id, apply, unit) {
      var el = $(id);
      if (!el) return;
      el.addEventListener("input", function () { apply(Number(el.value)); $(id + "-v").textContent = unit(Number(el.value)); postStage(); later(); });
    };
    live("demo-bonus", function (v) { demo.bonus = v; }, unitBonus);
    live("demo-floors", function (v) { demo.floors = v; }, unitFloors);
    live("demo-price", function (v) { demo.price = v; }, unitPrice);
    live("demo-cost", function (v) { demo.cost = v; }, unitPrice);
    var own = $("demo-owner");
    if (own) own.addEventListener("change", function () { demo.owner = own.value; renderOut(); });
    $("pane-demo").querySelectorAll("[data-stage]").forEach(function (b) {
      b.addEventListener("click", function () {
        demo.stage = b.getAttribute("data-stage");
        $("pane-demo").querySelectorAll("[data-stage]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        compute();
      });
    });
  }
  function row(k, v, cls) { return '<div class="sbx-row' + (cls ? " " + cls : "") + '"><span>' + k + "</span><b>" + v + "</b></div>"; }
  function warnings(list) {
    var ws = (list || []).filter(function (w) { return w && (w.message || w.code); });
    if (!ws.length) return '<p class="sbx-note">Core 沒有發出警示。</p>';
    return '<ul class="sbx-warns">' + ws.map(function (w) { return '<li class="lvl-' + esc(w.level || "info") + '">Core 警示：' + esc(w.message || w.code) + "</li>"; }).join("") + "</ul>";
  }
  function renderOut() {
    var host = $("demo-out");
    if (!host) return;
    if (demo.error) { setStatus(""); host.innerHTML = '<p class="sbx-warn">' + esc(demo.error) + "</p>"; return; }
    if (!demo.out) { setStatus("計算核心啟動中…完成後顯示 Core 結果。"); host.innerHTML = ""; return; }
    var r = demo.out.result, d = demo.out.decision, fit = fitFor(demo.bonus), html = "";
    setStatus("Core " + (r.core_version || "") + " 已完成計算");
    if (demo.step === "site") {
      var over = (r.warnings || []).some(function (w) { return w.code === "VOLUME_EXCEEDED"; });
      html = '<div class="sbx-rows">' + row("基準容積", num(r.baseline_far) + " ㎡") + row("允建容積", num(r.allow_floor_area) + " ㎡") +
        row("設計計入容積", num(r.used_floor_area) + " ㎡") + row("容積餘量", num(r.remaining_floor_area) + " ㎡", r.remaining_floor_area < 0 ? "neg" : "pos") + "</div>" +
        warnings(r.warnings) +
        (over ? '<p class="sbx-warn">左邊模型的紅色樓層超出允建容積。Core 判定這個獎勵率最多做 ' + fit + " 層標準層。</p>" +
          '<button type="button" class="sbx-btn" id="demo-fit">改用 Core 可行的 ' + fit + " 層</button>"
          : '<p class="sbx-note">這個獎勵率下，Core 判定最多可做 ' + fit + " 層標準層（離線以 Core 逐層試算）。</p>");
    } else if (demo.step === "product") {
      html = '<div class="sbx-tiles">' +
        tile("總銷", num(r.total_sales) + " 萬元", "可售 " + num(r.saleable_area) + " 坪・銷坪比 " + num(r.efficiency_ratio, 3)) +
        tile("共同負擔比", pct(r.shared_cost_ratio), num(r.shared_cost) + " 萬元") +
        tile("地主分回", num(r.owner_return_value) + " 萬元", "占總銷 " + pct(r.owner_return_ratio)) +
        tile("全案投報率", pct(r.return_rate), "Core 定義：地主分回 ÷ 共同負擔") + "</div>" +
        '<p class="sbx-note">塔樓用 ① 中 Core 判定可行的 ' + fit + " 層標準層。</p>" + warnings(r.warnings);
    } else if (demo.step === "people") {
      var alloc = {};
      (r.owner_allocations || []).forEach(function (a) { alloc[a.owner_id] = a; });
      var mine = alloc[demo.owner] || {};
      html = '<div class="sbx-tiles">' +
        tile("更新前權利價值", num(mine.pre_value) + " 萬元", "示範假設（舊屋單價 " + D.meta.price_old + " 萬／坪起算）") +
        tile("權值比例", pct(mine.value_share), "Core 依都更條例 §56 比例分配") +
        tile("Core 分回價值", num(mine.return_value) + " 萬元", "地主分回總額 " + num(r.owner_return_value) + " 萬元") + "</div>" +
        '<table class="sbx-table"><caption>各類住戶（Core 分回，萬元）</caption><thead><tr><th scope="col">住戶</th><th scope="col">戶數</th><th scope="col">更新前</th><th scope="col">分回</th></tr></thead><tbody>' +
        D.groups.map(function (g) {
          var a = alloc[g.members[0]] || {}, mineRow = g.members.indexOf(demo.owner) >= 0;
          return "<tr" + (mineRow ? ' class="sel"' : "") + "><th scope=\"row\">" + esc(g.label) + "</th><td>" + g.members.length + "</td><td>" + num(a.pre_value) + "</td><td>" + num(a.return_value) + "</td></tr>";
        }).join("") + "</tbody></table>";
    } else {
      var ev = d.ev || {};
      var evRow = function (who) {
        var e = ev[who] || {};
        return "<tr><th scope=\"row\">" + who + "</th><td>" + num(e.nominal) + '</td><td class="' + (typeof e.ev === "number" && e.ev <= 0 ? "neg" : "pos") + '">' + num(e.ev) + "</td></tr>";
      };
      html = '<div class="sbx-verdict v-' + esc(String(d.verdict).toLowerCase()) + '"><b>' + esc(d.verdict) + "</b><span>" +
        (d.breakpoint_stakeholder ? "最先轉負：" + esc(d.breakpoint_stakeholder) : "三方期望值皆為正") + "</span></div>" +
        '<div class="sbx-tiles">' + tile("完工機率", pct(d.completion_probability), "依案件階段（示意預設，未校準）") + tile("剩餘年期", num(d.T_remaining_yr, 2) + " 年", "到交屋結算") + "</div>" +
        '<table class="sbx-table"><caption>三方期望值（萬元）</caption><thead><tr><th scope="col">對象</th><th scope="col">名目</th><th scope="col">期望值</th></tr></thead><tbody>' +
        evRow("地主") + evRow("實施者") + evRow("我方") + "</tbody></table>" +
        '<p class="sbx-note">實施者與我方的收支沿用 BUILDER 決策引擎測試的示意值，不是本案估算；階段存活率是示意預設，verdict 是方向性判斷，不是投資結論。</p>';
    }
    host.innerHTML = html +
      '<p class="sbx-prov">來源：BUILDER Core ' + esc(r.core_version || "") + "・input_hash <code>" + esc(String(demo.out.input_hash || "").slice(0, 19)) + "…</code></p>";
    var fitBtn = $("demo-fit");
    if (fitBtn) fitBtn.addEventListener("click", function () { demo.floors = null; renderControls(); compute(); postStage(); });
  }
  function tile(k, v, s) { return '<div class="sbx-tile"><span>' + k + "</span><b>" + v + "</b><small>" + s + "</small></div>"; }

  // ── 房市：儀表板快照 ─────────────────────────────────────────
  var marketDone = false;
  function mkRows(id) { return M && M.datasets[id] ? M.datasets[id].rows : []; }
  function safeUrl(u) { return /^https?:\/\//.test(u || "") ? u : ""; }
  function renderMarket() {
    if (marketDone) { drawChart(); return; }
    marketDone = true;
    var pane = $("pane-market");
    if (!M) { pane.innerHTML = '<p class="sbx-warn">房市資料沒有載入，請重新整理。</p>'; return; }
    var ytd = mkRows("ytd_2026"), credit = mkRows("credit_rules"), bank = mkRows("bank_exposure")[0];
    var rules = mkRows("renewal_rules"), sub = mkRows("renewal_subsidy"), hh = mkRows("households"), trends = mkRows("trends");
    var ups = mkRows("updates").slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var signed = function (v) { return (v > 0 ? "+" : "") + pct(v); };
    var presets = [["基準", 80, 24], ["房價回落", 70, 24], ["營造上漲", 80, 28], ["兩者同時", 70, 28]];
    pane.innerHTML =
      '<p class="sbx-eyebrow">房市儀表板快照・' + esc(M.as_of) + "</p>" +
      '<h2 class="sbx-h2">市場在變，示範街廓的帳也跟著變</h2>' +
      '<p class="sbx-lead">信用管制、住宅供給與老宅延壽的數字取自<a href="' + esc(M.source) + '" target="_blank" rel="noopener">房市儀表板</a>的快照；最新數字以儀表板為準。</p>' +
      '<div class="sbx-tiles">' + ytd.map(function (r) { return tile(esc(r.indicator) + "（2026 前三季・" + esc(r.scope) + "）", num(r.value) + " " + esc(r.unit), "年增 " + signed(r.yoy)); }).join("") + "</div>" +
      '<div class="sbx-chart" id="mk-chart"></div>' +
      '<h3 class="sbx-h3">房貸成數上限</h3><table class="sbx-table"><thead><tr><th scope="col">購屋者</th><th scope="col">成數</th><th scope="col">起始</th></tr></thead><tbody>' +
      credit.map(function (r) { return "<tr><th scope=\"row\">" + esc(r.buyer) + "</th><td>" + pct(r.ltv).replace(".0%", "%") + "</td><td>" + esc(r.since || "—") + "</td></tr>"; }).join("") + "</tbody></table>" +
      (bank ? '<p class="sbx-note">' + esc(bank.label) + "：<b>" + pct(bank.value) + "</b>（" + esc(bank.as_of) + "）。" + esc(bank.note) + "</p>" : "") +
      '<h3 class="sbx-h3">把市場情境帶進示範街廓</h3><p class="sbx-note">用 BUILDER Core 重看 ② 產品的總銷與共同負擔（新屋／營造單價，萬元／坪）：</p>' +
      '<div class="sbx-btns">' + presets.map(function (p) { return '<button type="button" class="sbx-btn" data-preset="' + p[1] + "," + p[2] + '">' + p[0] + "：" + p[1] + "／" + p[2] + "</button>"; }).join("") + "</div>" +
      '<h3 class="sbx-h3">老宅延壽</h3><ul class="sbx-list">' + rules.map(function (r) { return "<li>" + esc(r.rule) + "</li>"; }).join("") + "</ul>" +
      '<div class="sbx-rows">' + sub.filter(function (r) { return r.unit !== "項"; }).map(function (r) { return row(esc(r.label), r.unit === "比例" ? pct(r.value) : num(r.value) + " " + esc(r.unit)); }).join("") + "</div>" +
      '<p class="sbx-note">資格要逐棟、逐戶查證；首頁不替建物判定是否符合。</p>' +
      '<h3 class="sbx-h3">家戶結構</h3><div class="sbx-rows">' + hh.map(function (r) { return row(esc(r.label), r.unit === "比例" ? pct(r.value) : num(r.value, r.value < 100 ? 2 : 0) + " " + esc(r.unit)); }).join("") + "</div>" +
      '<h3 class="sbx-h3">區域與產品趨勢</h3><ul class="sbx-list">' + trends.map(function (r) { return "<li>" + esc(r.text) + "</li>"; }).join("") + "</ul>" +
      '<h3 class="sbx-h3">近期動態</h3><ul class="sbx-list sbx-news">' + ups.map(function (u) {
        var url = safeUrl(u.url);
        return '<li><span class="sbx-date">' + esc(u.date) + "</span>" + esc(u.event) + (url ? ' <a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(u.source) + "</a>" : "（" + esc(u.source) + "）") + "</li>";
      }).join("") + "</ul>";
    pane.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-preset").split(",");
        demo.price = Number(v[0]); demo.cost = Number(v[1]); demo.step = "product";
        if (!demo) return;
        if (demo.started) renderControls();
        show("demo", true);
        if (demo.started) compute();
      });
    });
    drawChart();
  }
  function drawChart() {
    var box = $("mk-chart");
    if (!box || box.offsetParent === null) return;
    var rows = mkRows("q1_supply");
    if (!rows.length) return;
    var keys = [["permit", "建照", "c1"], ["start", "開工", "c2"], ["complete", "使照", "c3"]];
    var W = Math.max(260, box.clientWidth || 320), H = 168, m = { l: 36, r: 10, t: 10, b: 22 };
    var all = [];
    rows.forEach(function (r) { keys.forEach(function (k) { all.push(r[k[0]]); }); });
    var top = Math.ceil(Math.max.apply(null, all) / 10000) * 10000;
    var x = function (i) { return m.l + i / (rows.length - 1) * (W - m.l - m.r); };
    var y = function (v) { return m.t + (1 - v / top) * (H - m.t - m.b); };
    var svg = [0, top / 2, top].map(function (v) { return '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="g"/><text x="' + (m.l - 5) + '" y="' + (y(v) + 3.5) + '" class="t" text-anchor="end">' + v / 10000 + " 萬</text>"; }).join("");
    svg += rows.map(function (r, i) { return i % 3 === 0 || i === rows.length - 1 ? '<text x="' + x(i) + '" y="' + (H - 6) + '" class="t" text-anchor="middle">' + r.year + "</text>" : ""; }).join("");
    keys.forEach(function (k) {
      svg += '<path class="' + k[2] + '" d="' + rows.map(function (r, i) { return (i ? "L" : "M") + x(i).toFixed(1) + "," + y(r[k[0]]).toFixed(1); }).join("") + '"/>';
      svg += rows.map(function (r, i) { return '<circle class="' + k[2] + '" cx="' + x(i).toFixed(1) + '" cy="' + y(r[k[0]]).toFixed(1) + '" r="' + (i === rows.length - 1 ? 3.5 : 2.2) + '"><title>' + esc(r.quarter + " " + k[1] + " " + num(r[k[0]]) + " 宅") + "</title></circle>"; }).join("");
    });
    var notes = rows.filter(function (r) { return r.note; }).map(function (r) { return esc(r.quarter + "：" + r.note); }).join("；");
    box.innerHTML = '<div class="sbx-chart-h"><b>歷年第一季住宅（宅）</b>' + keys.map(function (k) { return '<span class="lg ' + k[2] + '">' + k[1] + "</span>"; }).join("") + "</div>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="2017 到 2026 年第一季住宅建照、開工、使照宅數">' + svg + "</svg>" +
      (notes ? '<p class="sbx-note">' + notes + "</p>" : "");
  }
  if (window.ResizeObserver) new ResizeObserver(function () { if (current === "market") drawChart(); }).observe($("pane-market"));

  // ── 教學沙盒：教學公式留在 BUILDER 之外 ─────────────────────────
  function renderLearn() {
    var pane = $("pane-learn");
    if (pane.childElementCount) return;
    pane.innerHTML =
      '<p class="sbx-eyebrow">教學沙盒</p><h2 class="sbx-h2">逐項試算與城市模擬，在教學沙盒</h2>' +
      '<p class="sbx-lead">完整的城市更新沙盒還有逐項容積獎勵與上限、冬至日照與 §39-1 檢核、簡化的分回試算、2026–2046 街區模擬與 2050 鏡頭。' +
      "這些章節用的是教學用公式，不是 BUILDER Core，所以不放進 BUILDER：BUILDER 的數字只來自計算核心。</p>" +
      '<div class="sbx-btns"><a class="sbx-btn" href="' + SANDBOX + '" target="_blank" rel="noopener">開啟城市更新沙盒</a>' +
      '<a class="sbx-btn" href="city-context-lab.html" target="_blank" rel="noopener">全螢幕開啟合成街廓 3D</a></div>' +
      '<ul class="sbx-list"><li>兩邊用的是同一個虛構街廓；真實案件請在「工作台」建立。</li>' +
      "<li>教學沙盒的數字和 BUILDER Core 不一致時，以 Core 為準。</li></ul>";
  }

  show(paneFromHash(), false);
})();
