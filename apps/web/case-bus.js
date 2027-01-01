/* case-bus.js — 四步共用的「同一份案件」匯流排（Site→Product→People→Decision）
   ================================================================================
   問題：四個步驟各自從 localStorage 撈資料、各自決定顯示什麼，於是同一個案件在
   ① 基地看到一組數字、② 產品看到另一組。使用者的抱怨是對的——「四大步驟的數值沒有連動」。

   本模組是**唯一**的讀寫口：
     · 輸入（engine）只有一份，存在 active case 的 record.engine
     · 輸出（result）只有一份，由 Core 算出後寫回 record.view / record.snap
     · 四步一律透過 stepValues(record) 取數，取不到就是 null，**不得由 UI 補算**

   紅線（本檔零計算）：
     · 不得出現任何**輸出**公式——投報率、共負比、坪效、容積餘量、EV、verdict
       全部只能從 Core result／Decision Engine 逐欄搬運。assertNoDerivedOutput() 守之。
     · buildEngine() 產生的是**輸入**（樓層表、單價等）。以建蔽率×基地面積推一個
       預設樓板，是「幫使用者填一個看得懂的預設輸入」，不是「替 Core 算一個答案」——
       兩者的分界：前者使用者可以直接改掉，後者使用者只能接受。
       故所有推得的預設值都必須是可覆寫欄位（見 ADVANCED），且標示為假設。
     · 舊版 dashboard 的 ncEngine() 曾把 `面積表計入容積` 設成
       (基地-廣)×容積率×(1+獎勵)+移轉 ——那是把 Core 的允建容積公式抄進 UI，
       且會讓「容積餘量」永遠等於 0（看起來剛剛好，其實是自己算給自己看）。
       本模組**不設**該欄位：計入容積一律由逐層表的「計容積」加總，由 Core 決定餘量。
   ================================================================================ */
(function () {
  "use strict";

  var KEY = "uros.workflow.v1";
  var ACTIVE = "uros.active_case";
  var EVT = "uros:case-changed";

  /* ── 純函式層（可 headless 測試，不碰 DOM／localStorage）────────────────── */

  var 數 = function (v, d) { var n = parseFloat(v); return isFinite(n) ? n : (d || 0); };
  var 整 = function (v, d) { var n = Math.round(數(v, d)); return n; };

  /* 入口只問使用者真的知道的事；其餘給預設、可展開修改。 */
  var BASIC = [
    { k: "基地面積", label: "基地有多大", unit: "㎡", def: 1000, step: 1, ask: "謄本上的面積，或在地圖上描出來" },
    { k: "容積率", label: "法定容積率", unit: "%", def: 300, step: 10, pct: true, ask: "都市計畫分區的容積率，如住三＝300%" },
    { k: "住宅單價", label: "附近新房子賣多少", unit: "萬/坪", def: 70, step: 1, ask: "實價登錄的鄰近新案成交單價" },
    { k: "戶數", label: "現在有幾戶地主", unit: "戶", def: 30, step: 1, ask: "權利變換的分配戶數" }
  ];
  var ADVANCED = [
    { k: "獎勵率", label: "容積獎勵", unit: "%", def: 30, step: 5, pct: true, ask: "都更／危老獎勵，未定案先給概估" },
    { k: "建蔽率", label: "建蔽率", unit: "%", def: 50, step: 5, pct: true, ask: "決定每層樓板多大（預設樓板＝可建面積×建蔽率）" },
    { k: "地上樓層", label: "打算蓋幾層", unit: "層", def: 9, step: 1, ask: "沒改過就由 Core 依容積推；改了就以你填的為準" },
    { k: "計容比", label: "每層算進容積的比例", unit: "%", def: 82, step: 1, pct: true, ask: "梯廳、安全梯和機電空間不計容積，所以小於 100%" },
    { k: "地下樓層", label: "地下幾層", unit: "層", def: 3, step: 1, ask: "停車與防空避難。不計容積，但要花營造費" },
    { k: "車位數", label: "車位數", unit: "個", def: null, step: 1, ask: "留空＝地下室每 50 ㎡ 算一個" },
    { k: "車位單價", label: "車位單價", unit: "萬/個", def: 230, step: 5, ask: "各地差很多，請用當地的成交價" },
    { k: "地下樓板", label: "地下室每層樓板", unit: "㎡", def: null, step: 1, ask: "留空＝標準層的 1.4 倍，不超過基地" },
    { k: "標準樓板", label: "標準層樓板", unit: "㎡", def: null, step: 1, ask: "留空＝由建蔽率推預設；填了就以你填的為準" },
    { k: "營造單價", label: "營造單價", unit: "萬/坪", def: 20, step: 0.5, ask: "含稅發包單價" },
    { k: "公設比", label: "公設比", unit: "%", def: 33, step: 1, pct: true, ask: "影響銷售坪數" },
    { k: "人行廣場", label: "退縮／人行廣場", unit: "㎡", def: 0, step: 1, ask: "會從基地面積扣掉再算容積" },
    { k: "容積移轉", label: "容積移轉", unit: "㎡", def: 0, step: 10, ask: "有買容積才填" },
    { k: "容積移轉費用", label: "容積移轉費用", unit: "萬", def: 0, step: 100, ask: "代金，或買地捐地的成本。有移入容積就要填" },
    { k: "地價", label: "土地單價", unit: "萬/坪", def: 0, step: 5, ask: "填了才會算更新前價值；不知道就留 0" },
    { k: "土地成本", label: "土地取得成本", unit: "萬", def: 0, step: 1000, ask: "買地才填；權變由地主出地，填 0" }
  ];
  /* 談條件和估價之後才會有的數字。沒有預設值，留空就是沒算，畫面要說出來。 */
  var SPLIT = [
    { k: "地主分配比例", label: "地主分配比例", unit: "%", def: null, step: 1, pct: true, ask: "地主分到總銷的多少，其餘歸建商；成本由建商出。按坪數談的，請先換算成價值" }
  ];
  var COSTS = [
    { k: "拆除費用", label: "拆除費用", unit: "萬", def: null, step: 10, short: "拆除", ask: "舊建物拆除與清運。權變時，代拆的費用會從地主的補償扣回，那部分不要重複填" },
    { k: "鑽探費用", label: "鑽探費用", unit: "萬", def: null, step: 1, short: "鑽探", ask: "新北市的範本是每孔 75,000 元" },
    { k: "鄰房鑑定費用", label: "鄰房鑑定費用", unit: "萬", def: null, step: 1, short: "鄰房鑑定", ask: "鑑定戶數×鑑定機構的收費標準。不含損鄰賠償" },
    { k: "其他工程費用", label: "其他工程費用", unit: "萬", def: null, step: 10, ask: "地質改良、特殊基礎、制震、外接水電瓦斯。營造單價已經包含的不要重複填" }
  ];
  var FIELDS = BASIC.concat(ADVANCED, SPLIT, COSTS);
  /* 有填才放進計算輸入的欄位。沒填就不放，舊案件的 input_hash 才不會變。 */
  var OPTIONAL = ["容積移轉費用", "地主分配比例"].concat(COSTS.map(function (c) { return c.k; }));

  function defaults() {
    var o = {};
    FIELDS.forEach(function (f) { if (f.def !== null) o[f.k] = f.def; });
    o.案件名稱 = "我的案件";
    o.case_type = "urban_renewal";
    o.mode = "全案管理";
    o.consent_route = self.ConsentRules.data.default_route;
    return o;
  }

  function 地下層(floors) { return (floors || []).filter(function (f) { return /^B/.test(String(f.樓層 || "")); }); }
  function 推車位(floors) { return Math.round(地下層(floors).reduce(function (sum, f) { return sum + 數(f.樓板, 0); }, 0) / 50); }

  /* 由簡易欄位組出 Core 的 engine 輸入。**只組輸入，不算輸出。** */
  function buildEngine(f) {
    f = f || {};
    var g = function (k) { var d = FIELDS.find(function (x) { return x.k === k; });
                           var v = f[k]; if (v === "" || v == null) v = d ? d.def : 0;
                           var n = 數(v, 0); return d && d.pct ? n / 100 : n; };

    var 基地 = g("基地面積"), 廣 = g("人行廣場");
    var 可建 = Math.max(0, 基地 - 廣);
    var 建蔽 = g("建蔽率");
    /* 預設樓板＝可建面積×建蔽率。這是**預設輸入**，使用者可在「標準層樓板」直接覆寫。 */
    var 樓板 = 數(f.標準樓板, 0) > 0 ? 數(f.標準樓板, 0) : 可建 * 建蔽;
    /* 面積取到小數第二位時一律捨去：四捨五入會讓每層多出 0.005 ㎡，
       層數一多，剛好用滿容積的設計就會被 Core 判成超出。 */
    var 取 = function (v) { return Math.floor(v * 100 + 1e-6) / 100; };
    var 層 = Math.max(1, Math.round(g("地上樓層"))), 地下 = Math.max(0, Math.round(g("地下樓層"))), 計容比 = g("計容比");
    var 戶 = 數(f.戶數 != null && f.戶數 !== "" ? f.戶數 : 30, 0);   // 0 戶、半戶由 Core 說明，不偷偷改成 1

    var floors = [];
    /* 地下室外緣通常大於建築線範圍，但不會超過基地；防空避難／停車空間不計容積（§117），故計容積 0。 */
    var 地下樓板 = 數(f.地下樓板, 0) > 0 ? 取(數(f.地下樓板, 0)) : 取(Math.min(樓板 * 1.4, 可建));
    for (var b = 1; b <= 地下; b++)
      floors.push({ 啟用: true, 樓層: "B" + b + "F", 樓板: 地下樓板, 計容積: 0, 梯廳: 0, 安全梯: 0, 陽台: 0 });
    for (var i = 1; i <= 層; i++) {
      floors.push({
        啟用: true, 樓層: i + "F",
        樓板: 取(樓板),
        計容積: 取(樓板 * 計容比),      // 樓板比計入容積大，差的是梯廳、安全梯與機電；兩者都由 Core 加總
        /* 梯廳與陽台不超過免計基準（5%／10%）＝預設量體不產生 §162 超出。
           真實圖說一定會有超出，那要由使用者填真實數字，不是這裡先假設一個。 */
        梯廳: 取(取(樓板) * 0.05),
        安全梯: 取(取(樓板) * 0.12),
        陽台: 取(取(樓板) * 0.09)
      });
    }

    /* 有圖說的實案，地下室都在每車位 49–50 ㎡。車位由地下室大小決定，不是由現有戶數決定。 */
    var 車位 = f.車位數 != null && f.車位數 !== "" ? Math.max(0, 整(f.車位數)) : 推車位(floors);
    var engine = {
      params: {
        案件名稱: f.案件名稱 || "我的案件",
        基地面積: 基地, 人行廣場: 廣, 容積率: g("容積率"), 獎勵率: g("獎勵率"),
        容積移轉: g("容積移轉"), 公設比: g("公設比"),
        梯廳免計基準: 5, 陽台免計基準: 10,
        /* 刻意不設 `面積表計入容積`：有圖說面積表才填，沒有就讓 Core 由逐層計容積加總。 */
        住宅單價: g("住宅單價"), 店舖坪數: 0, 店舖單價: 0,
        車位數: 車位, 車位單價: g("車位單價"),
        營造單價: g("營造單價"), 戶數: 戶, 權變戶數: 戶,
        土融土地成本: g("土地成本"), 地價: g("地價"),
        既有建物面積: 0, 建物單價: 0, 屋齡: 40
      },
      floors: floors,
      case_type: (f.case_type === "danger_building") ? "危老" : "都更",
      mode: f.mode || "全案管理",
      owners: []
    };
    OPTIONAL.forEach(function (k) {
      if (k === "地主分配比例" ? engine.mode === "合建" && f[k] != null && f[k] !== "" : g(k) !== 0) engine.params[k] = g(k);
    });
    return engine;
  }

  /* 投報率是誰的：買地自己蓋，或合建談定了分配比例，算出來的是建商的利潤；其餘是全案的。
     每一頁都用這裡的名字，同一個數字不能有兩種叫法。 */
  function returnLabel(mode, 土地成本, 分配比例) {
    return mode === "合建" && (Number(土地成本) > 0 || Number(分配比例) > 0) ? "建商投報率" : "全案投報率";
  }
  function returnLabelOf(engine) {
    var P = (engine && engine.params) || {};
    return returnLabel(engine && engine.mode, P.土融土地成本, P.地主分配比例);
  }
  /* 合建還沒填分配比例：投報率沒有扣掉建商那一份，不能拿來跟別的案子排名。 */
  function returnCaveat(engine) {
    var P = (engine && engine.params) || {};
    return engine && engine.mode === "合建" && !(Number(P.土融土地成本) > 0) && !(Number(P.地主分配比例) > 0)
      ? "還沒扣建商要分的那一份，不能比" : returnLabelOf(engine) === "建商投報率" ? "建商利潤÷總成本" : "地主分回÷共同負擔";
  }

  /* 案件的計算輸入 → 首頁表單。表單只有這幾欄，案件的輸入比表單多。 */
  function formOf(rec) {
    var P = rec.engine.params || {}, floors = rec.engine.floors || [];
    var name = function (f) { return String(f.樓層 || ""); };
    var below = floors.filter(function (f) { return /^B/.test(name(f)); }).length, above = floors.length - below;
    var basement = floors.filter(function (f) { return /^B/.test(name(f)); })[0];
    var typical = floors.filter(function (f) { return /^\d+F$/.test(name(f)); })[0];
    var percent = function (v) { return Math.round((v || 0) * 1e6) / 1e4; };
    var 有 = function (v) { return v != null ? v : ""; };
    /* 案件只存樓板。建蔽率照「標準樓板÷可建面積」還原，不能一律顯示預設的 50%。 */
    var 可建 = (P.基地面積 || 0) - (P.人行廣場 || 0);
    var 建蔽 = typical && typical.樓板 > 0 && 可建 > 0 ? Math.round(typical.樓板 / 可建 * 1e4) / 100 : defaults().建蔽率;
    return {
      案件名稱: P.案件名稱, 基地面積: P.基地面積, 人行廣場: P.人行廣場,
      容積率: percent(P.容積率), 獎勵率: percent(P.獎勵率), 公設比: percent(P.公設比),
      容積移轉: P.容積移轉, 容積移轉費用: P.容積移轉費用 || 0, 戶數: P.戶數, 車位數: P.車位數, 車位單價: P.車位單價, 地下樓板: basement ? basement.樓板 : null, 住宅單價: P.住宅單價, 營造單價: P.營造單價,
      地價: P.地價, 土地成本: P.土融土地成本,
      地主分配比例: P.地主分配比例 != null ? percent(P.地主分配比例) : "",
      拆除費用: 有(P.拆除費用), 鑽探費用: 有(P.鑽探費用), 鄰房鑑定費用: 有(P.鄰房鑑定費用), 其他工程費用: 有(P.其他工程費用),
      地上樓層: above || defaults().地上樓層, 地下樓層: below, 標準樓板: typical ? typical.樓板 : null, 建蔽率: 建蔽,
      計容比: typical && typical.計容積 > 0 ? percent(typical.計容積 / typical.樓板) : defaults().計容比,
      case_type: (rec.snap && rec.snap.case_type) || "urban_renewal",
      mode: rec.engine.mode || "全案管理",
      consent_route: (rec.snap && rec.snap.consent_route) || defaults().consent_route
    };
  }

  /* 同意門檻只查表（consent-rules.js，來源在 Core）；最少戶數由 Core 算好帶進來，沒有就留空。
     劃定方式不影響任何財務數字，所以存在快照，不放進 engine，也不會改變 input_hash。 */
  function consentSnap(eng, o, before) {
    var route = o.consent_route || (before && before.consent_route) || self.ConsentRules.data.default_route;
    return {
      consent_route: route,
      threshold: self.ConsentRules.rule(eng.case_type, route, eng.mode).threshold,
      consent_required: o.consent ? o.consent.required : null
    };
  }

  /* 修改既有案件：只換 keys 列出的欄位，其餘原樣保留。
     不能用 buildEngine 重組——清冊、店舖、車位、逐層樓板、財務覆寫都不在表單上，重組就會被清掉。 */
  function editEngine(engine, form, keys) {
    var touched = function (k) { return keys.indexOf(k) >= 0; };
    /* 只改建蔽率時，樓板要照新的建蔽率重推；存下來的樓板是用舊的推的。 */
    if (touched("建蔽率") && !touched("標準樓板")) form = Object.assign({}, form, { 標準樓板: null });
    var next = JSON.parse(JSON.stringify(engine)), built = buildEngine(form);
    var derivedParking = engine.params.車位數 === 推車位(engine.floors);
    var sameHouseholds = next.params.權變戶數 === next.params.戶數;
    keys.forEach(function (k) {
      var param = k === "土地成本" ? "土融土地成本" : k;
      if (k === "mode" || k === "case_type") next[k] = built[k];
      else if (param in built.params) next.params[param] = built.params[param];
      else if (OPTIONAL.indexOf(param) >= 0) delete next.params[param];
    });
    /* 分配比例只屬於合建：離開合建就拿掉，換回來再放回去。 */
    if (touched("mode")) {
      if ("地主分配比例" in built.params) next.params.地主分配比例 = built.params.地主分配比例;
      else delete next.params.地主分配比例;
    }
    if (touched("戶數") && sameHouseholds) next.params.權變戶數 = built.params.戶數;
    /* 只有改到樓層數或標準層，才以標準樓層表取代原本的逐層樓板；舊的面積表計入容積也就不再對應。 */
    if (["地上樓層", "地下樓層", "地下樓板", "計容比", "標準樓板"].some(touched) || (touched("建蔽率") && !form.標準樓板)) {
      next.floors = built.floors;
      delete next.params.面積表計入容積;
      /* 車位原本是照地下室推的，地下室改了就重推；自己填過的車位數不動。 */
      if (derivedParking && !touched("車位數")) next.params.車位數 = 推車位(next.floors);
    }
    return next;
  }

  /* Core 輸出 → 案件紀錄。整個 OS 只有這一個地方決定紀錄長什麼樣。 */
  var VIEW_KEYS = ["baseline_far", "allow_floor_area", "used_floor_area", "remaining_floor_area",
    "saleable_area", "efficiency_ratio", "total_sales", "shared_cost", "shared_cost_ratio",
    "owner_return_value", "owner_return_ratio", "return_rate", "pre_renewal_value", "value_multiple"];

  function projectId(input_hash) {
    return "prj-" + String(input_hash || "").replace(/^sha256:/, "").slice(0, 8);
  }

  function boundCashflow(cashflow, inputHash, coreVersion) {
    if (!cashflow || cashflow.schema_version !== "cashflow-view-0.1" || cashflow.basis !== "cost-disbursement-only" ||
        !inputHash || !coreVersion || cashflow.input_hash !== inputHash || cashflow.core_version !== coreVersion) return null;
    var finite=function(n){return typeof n==="number"&&Number.isFinite(n);};
    if(cashflow.structural!==true||cashflow.期數!==8||!finite(cashflow.峰值資金)||!cashflow.科目||typeof cashflow.科目!=="object"||Array.isArray(cashflow.科目)||!Object.values(cashflow.科目).every(finite)||
        ![cashflow.期別出資,cashflow.累積].every(function(a){return Array.isArray(a)&&a.length===8&&a.every(finite);}))return null;
    return JSON.parse(JSON.stringify(cashflow));
  }

  function buildRecord(o) {
    var eng = o.engine, R = o.result || {}, ih = o.input_hash || "";
    var ct = o.case_type || (eng.case_type === "危老" ? "danger_building" : "urban_renewal");
    var pid = projectId(ih);
    var name = o.name || (eng.params && eng.params.案件名稱) || "我的案件";
    var view = {}, need = consentSnap(eng, o);
    VIEW_KEYS.forEach(function (k) { view[k] = (k in R) ? R[k] : null; });
    view.warnings = (R.warnings || []).map(function (w) {
      return typeof w === "string" ? w : (w.message || w.msg || w.code || "");
    });
    return {
      pid: pid,
      wf: { schema_version: "wf-1.1",
            project: { project_id: pid, code_name: name, case_type: ct, mode: eng.mode,
                       stage: "S1", active_snapshot: "snap-01",
                       snapshots: [{ id: "snap-01", label: "建案版", schema_version: "2.1",
                                     input_hash: ih, core_version: R.core_version || "",
                                     computed_at: R.computed_at || "" }] },
            stakeholders: [], consent_events: [], tasks: [], decisions: [] },
      snap: { code_name: name, case_type: ct, stakeholders_n: 0,
              input_hash: ih, core_version: R.core_version || "", computed_at: R.computed_at || "",
              shared_cost_ratio: R.shared_cost_ratio != null ? R.shared_cost_ratio : null,
              return_rate: R.return_rate != null ? R.return_rate : null,
              warnings_n: (R.warnings || []).length,
              agreed: 0, total: eng.params.戶數, threshold: need.threshold,
              consent_route: need.consent_route, consent_required: need.consent_required,
              allocations: JSON.parse(JSON.stringify(R.owner_allocations || [])),
              site: { site_area_sqm: eng.params.基地面積, plaza_area_sqm: eng.params.人行廣場,
                      far: eng.params.容積率, bonus_ratio: eng.params.獎勵率,
                      tdr_transfer_sqm: eng.params.容積移轉 },
              public_ratio: eng.params.公設比 },
      engine: eng, decision: null, roster: [], view: view, cashflow: boundCashflow(o.cashflow,ih,R.core_version),
      defaults: o.defaults || [], price_source: o.price_source || null, loan: o.loan || null, demo: false, dirty: true
    };
  }

  /* 既有紀錄套上新的 Core 結果（改參數後重算走這條，保留同意事件等既有事實）。 */
  function applyResult(rec, o) {
    var R = o.result || {}, ih = o.input_hash || "", eng = o.engine || rec.engine;
    var next = JSON.parse(JSON.stringify(rec));
    var ct = o.case_type || (eng.case_type === "危老" ? "danger_building" : "urban_renewal");
    /* 案名存在紀錄上，不寫回計算輸入：改名不該讓 input_hash 變掉，否則舊的決策會失效。
       別的頁面改了計算輸入裡的案名時，才跟著改。 */
    var called = function (e) { return e && e.params && e.params.案件名稱; };
    var name = o.name || (called(eng) !== called(rec.engine) ? called(eng) : (rec.snap || {}).code_name) || called(eng) || "我的案件";
    var pid = rec.pid || (rec.wf && rec.wf.project && rec.wf.project.project_id) || projectId(ih);
    next.pid = pid;
    next.engine = eng;
    if (o.defaults) next.defaults = o.defaults;   // 哪些輸入還是預設值，會議摘要要講得出來
    if ("price_source" in o) next.price_source = o.price_source;   // 房價是從哪個行情帶進來的
    // 貸款說明裡有利息金額：條件或版本變了又沒有附新的，就不能留著舊的。
    if ("loan" in o) next.loan = o.loan;
    else if (ih !== (rec.snap && rec.snap.input_hash) || (R.core_version || "") !== (rec.snap && rec.snap.core_version)) next.loan = null;
    next.view = next.view || {};
    VIEW_KEYS.forEach(function (k) { next.view[k] = (k in R) ? R[k] : null; });
    next.view.warnings = (R.warnings || []).map(function (w) {
      return typeof w === "string" ? w : (w.message || w.msg || w.code || "");
    });
    next.snap = next.snap || {};
    next.snap.code_name = name;
    next.snap.case_type = ct;
    next.snap.input_hash = ih;
    next.snap.core_version = R.core_version || "";
    next.snap.computed_at = R.computed_at || "";
    next.snap.shared_cost_ratio = R.shared_cost_ratio != null ? R.shared_cost_ratio : null;
    next.snap.return_rate = R.return_rate != null ? R.return_rate : null;
    next.snap.warnings_n = (R.warnings || []).length;
    next.snap.allocations = JSON.parse(JSON.stringify(R.owner_allocations || []));
    // A new input/version cannot inherit an older, separately computed cashflow.
    if (ih !== (rec.snap && rec.snap.input_hash) || (R.core_version || "") !== (rec.snap && rec.snap.core_version)) next.cashflow = null;
    if (Object.prototype.hasOwnProperty.call(o,"cashflow")) next.cashflow=boundCashflow(o.cashflow,ih,R.core_version);
    next.snap.total = eng.params.戶數;
    Object.assign(next.snap, consentSnap(eng, o, rec.snap));
    next.snap.site = { site_area_sqm: eng.params.基地面積, plaza_area_sqm: eng.params.人行廣場,
                       far: eng.params.容積率, bonus_ratio: eng.params.獎勵率,
                       tdr_transfer_sqm: eng.params.容積移轉 };
    next.snap.public_ratio = eng.params.公設比;
    next.wf = next.wf || { schema_version: "wf-1.1" };
    next.wf.project = next.wf.project || {};
    next.wf.project.project_id = pid;
    next.wf.project.code_name = name;
    next.wf.project.case_type = ct;
    next.wf.project.mode = eng.mode;
    next.wf.project.snapshots = next.wf.project.snapshots || [];
    var activeIndex = next.wf.project.snapshots.findIndex(function (s) { return s.id === next.wf.project.active_snapshot; });
    if (activeIndex < 0) activeIndex = 0;
    var sn = next.wf.project.snapshots[activeIndex] || {};
    sn.input_hash = ih; sn.core_version = R.core_version || ""; sn.computed_at = R.computed_at || "";
    next.wf.project.snapshots[activeIndex] = sn;
    /* 輸入變了，舊 decision 就不再對應這份快照。 */
    /* 依 N1 二元組規則，留著它只會在下游顯示「不相符」；此處直接卸下，理由記在 detached_decision。 */
    if (next.decision && (next.decision.input_hash !== ih ||
                          next.decision.core_version !== (R.core_version || ""))) {
      next.detached_decision = next.decision;
      next.decision = null;
    }
    return next;
  }

  /* ── 四步讀模型：連動的核心 ────────────────────────────────────────────
     每一步回一個 {label, value, unit, source} 陣列。source 只有三種：
       "core"     — 來自 Core result（權威）
       "input"    — 來自使用者輸入的 engine 參數（事實，非計算）
       "decision" — 來自 Decision Engine（權威）
     取不到一律 value:null，由呈現層顯示「—」。**沒有第四種 source。** */
  function 取(o, k) { return (o && o[k] != null) ? o[k] : null; }

  function consentFacts(rec) {
    var wf=(rec&&rec.wf)||{}, snap=(rec&&rec.snap)||{}, events=wf.consent_events||[];
    var owners=(wf.stakeholders||[]).filter(function(s){return s.role==="owner";});
    var order={untouched:0,contacted:1,negotiating:2,agreed_unselected:3,agreed_selected:4,declined:1};
    var kinds={contacted:"contacted",visited:"negotiating",briefed:"contacted",verbal_ok:"agreed_unselected",signed:"agreed_unselected",selected_unit:"agreed_selected",declined:"declined",withdrawn:"negotiating"};
    var rows=owners.map(function(owner){
      var tag=(owner.tags||[]).find(function(t){return t.indexOf("consent:")===0;});
      var consent=tag?tag.slice(8):"pending", state=consent==="agreed"?"agreed_unselected":/opposed|declined/.test(consent)?"declined":"untouched";
      events.filter(function(e){return e.stakeholder_id===owner.stakeholder_id;}).slice().sort(function(a,b){return String(a.ts||"").localeCompare(String(b.ts||""));}).forEach(function(e){
        var next=kinds[e.kind];if(next&&(e.kind==="withdrawn"||e.kind==="declined"||order[next]>=order[state]))state=next;
      });
      return {owner_id:owner.stakeholder_id,consent:state.indexOf("agreed_")===0?"agreed":state==="declined"?"declined":"pending"};
    });
    return {agreed:events.length?rows.filter(function(r){return r.consent==="agreed";}).length:取(snap,"agreed"),
      total:取(snap,"total")!=null?snap.total:owners.length,source:events.length?"recorded-events":"snapshot",rows:rows};
  }

  function consentText(sn) {
    if (sn.threshold == null) return null;
    var text = self.ConsentRules.textOf(sn.threshold);
    return sn.consent_required ? text + "（最少 " + sn.consent_required + " 戶）" : text;
  }

  function stepValues(rec) {
    var v = (rec && rec.view) || {}, sn = (rec && rec.snap) || {},
        d = (rec && rec.decision) || null, P = ((rec && rec.engine) || {}).params || {};
    return {
      site: {
        title: "基地與量體", href: "dashboard.html",
        items: [
          { label: "基地面積", value: 取(P, "基地面積"), unit: "㎡", source: "input" },
          { label: "法定容積率", value: 取(P, "容積率"), unit: "ratio", source: "input" },
          { label: "允建容積", value: 取(v, "allow_floor_area"), unit: "㎡", source: "core" },
          { label: "容積餘量", value: 取(v, "remaining_floor_area"), unit: "㎡", source: "core" }
        ]
      },
      product: {
        title: "產品與財務", href: "evaluator.html",
        items: [
          { label: "銷售坪數", value: 取(v, "saleable_area"), unit: "坪", source: "core" },
          { label: "坪效", value: 取(v, "efficiency_ratio"), unit: "x", source: "core" },
          { label: "共同負擔比", value: 取(v, "shared_cost_ratio"), unit: "ratio", source: "core" },
          { label: returnLabelOf(rec && rec.engine), value: 取(v, "return_rate"), unit: "ratio", source: "core" }
        ]
      },
      people: {
        title: "地主整合", href: "os-simulator.html",
        items: [
          { label: "權變戶數", value: 取(sn, "total"), unit: "戶", source: "input" },
          { label: "已同意", value: consentFacts(rec).agreed, unit: "戶", source: "input" },
          { label: "同意門檻", value: consentText(sn), unit: "text", source: sn.consent_required ? "core" : "input" },
          { label: "地主分回比", value: 取(v, "owner_return_ratio"), unit: "ratio", source: "core" }
        ]
      },
      decision: (function () {
        /* 綁不上就一律視為「沒有這個值」——寧可顯示「—」，也不顯示一個
           不屬於這份快照的判定。理由與 M7.4「明確拒答優於虛假歸因」同一條。 */
        var 綁 = decisionBinds(rec);
        var 取D = function (k) { return 綁.bound ? 取(d, k) : null; };
        return {
          title: "策略決策", href: "report.html",
          bound: 綁.bound, bind_reason: 綁.reason, bind_note: BIND_NOTE[綁.reason] || 綁.reason,
          items: [
            { label: "判定", value: 取D("verdict"), unit: "text", source: "decision" },
            { label: "完工機率", value: 取D("completion_probability"), unit: "ratio", source: "decision" },
            { label: "破局引爆點", value: 取D("breakpoint_stakeholder"), unit: "text", source: "decision" },
            { label: "決策急迫度", value: 取D("decision_urgency"), unit: "ratio", source: "decision" }
          ]
        };
      })()
    };
  }

  /* ── N1 二元組綁定：decision 對不上目前快照就不得顯示 ────────────────
     這裡曾經有個洞：stepValues() 直接讀 rec.decision.verdict，**完全沒檢查**
     那份 decision 綁不綁得上目前的快照。於是導覽列會顯示一個
     「照 N1 規則根本不該綁定」的判定——例如舊存檔的 STOP 是 core 0.4.0 算的，
     而現行 Core 已經換版，二元組規則明文說跨版本一律不相符。
     N1 把誤綁擋在 matchDecision()，卻在顯示層又開了同一個洞。此處補上。
     規則與 core/redcf/decision.py 的 snapshot_matches() 一致（三條從嚴）。 */
  var UNKNOWN_CORE = "unknown";
  function decisionBinds(rec) {
    var d = (rec && rec.decision) || null;
    var sn = (rec && rec.snap) || {};
    if (!d || !d.input_hash) return { bound: false, reason: "no_decision" };
    if (d.input_hash !== (sn.input_hash || "")) return { bound: false, reason: "hash_mismatch" };
    var dc = d.core_version || UNKNOWN_CORE;
    if (dc === UNKNOWN_CORE) return { bound: false, reason: "core_version_unknown" };
    if (!sn.core_version) return { bound: false, reason: "snapshot_core_version_missing" };
    if (dc !== sn.core_version) return { bound: false, reason: "core_version_mismatch" };
    /* 判定規則改過（虧錢的案子以前會判 GO），舊版算的判定不能當成現在的結論。 */
    if (runningCore() && dc !== runningCore()) return { bound: false, reason: "core_outdated" };
    return { bound: true, reason: "ok" };
  }
  var BIND_NOTE = {
    no_decision: "尚未產生判定",
    hash_mismatch: "輸入已變更，需重算",
    core_version_unknown: "判定未記錄 Core 版本，需重算",
    core_outdated: "判定是舊版算的，需重算",
    core_version_mismatch: "判定由其他 Core 版本算出，需重算",
    snapshot_core_version_missing: "快照未記錄 Core 版本"
  };

  var STEP_ORDER = ["site", "product", "people", "decision"];

  /* 溯源戳記：四步顯示的數字是同一份輸入算出來的嗎？（連動的可稽核證明）

     另附**陳舊**判斷。這與 N1 的「綁定」是兩件不同的事，很容易混為一談：
       · 綁定（decisionBinds）＝ decision 與**快照**是不是同一對（同輸入、同 Core）。
         0.4.0 的判定配 0.4.0 的快照是一致的歷史配對，但現行 Core 已經換版，**不再顯示**（2027-01-01）。
       · 陳舊（stale）＝ 這份快照是不是由**現行** Core 算的。
         0.4.0 的快照在現行 Core 之下就是舊的——數字沒錯，但公式已經換過。
     數字可以標「來自舊版快照」繼續看；判定不行，因為判定規則本身改過。 */
  function runningCore() {
    try { return (self.UROS_VERSION && self.UROS_VERSION.core) || ""; } catch (e) { return ""; }
  }
  function provenance(rec, 現行) {
    var sn = (rec && rec.snap) || {};
    var cur = 現行 || runningCore();
    var snapCore = sn.core_version || "";
    return { input_hash: sn.input_hash || "", core_version: snapCore,
             computed_at: sn.computed_at || "",
             running_core: cur,
             stale: !!(cur && snapCore && snapCore !== cur),
             stale_note: (cur && snapCore && snapCore !== cur)
               ? "數字來自 Core " + snapCore + " 快照（現行 " + cur + "）" : "" };
  }

  /* ── 守衛：本模組不得出現任何輸出公式 ──────────────────────────────── */
  var DERIVED_OUTPUTS = ["allow_floor_area", "remaining_floor_area", "saleable_area",
    "efficiency_ratio", "shared_cost_ratio", "return_rate", "owner_return_ratio",
    "total_sales", "value_multiple", "completion_probability", "decision_urgency", "verdict"];

  function assertNoDerivedOutput(rec, before) {
    /* stepValues 讀到的每個 core／decision 值，都必須逐字等於紀錄裡的原值。 */
    var sv = stepValues(rec), v = (rec && rec.view) || {}, d = (rec && rec.decision) || {};
    var 對照 = { allow_floor_area: v.allow_floor_area, remaining_floor_area: v.remaining_floor_area,
      saleable_area: v.saleable_area, efficiency_ratio: v.efficiency_ratio,
      shared_cost_ratio: v.shared_cost_ratio, return_rate: v.return_rate,
      owner_return_ratio: v.owner_return_ratio };
    var 綁 = decisionBinds(rec);
    if (綁.bound) {
      對照.verdict = d.verdict;
      對照.completion_probability = d.completion_probability;
      對照.decision_urgency = d.decision_urgency;
    }
    var 映射 = { "允建容積": "allow_floor_area", "容積餘量": "remaining_floor_area",
      "銷售坪數": "saleable_area", "坪效": "efficiency_ratio", "共同負擔比": "shared_cost_ratio",
      "全案投報率": "return_rate", "建商投報率": "return_rate", "地主分回比": "owner_return_ratio", "判定": "verdict",
      "完工機率": "completion_probability", "決策急迫度": "decision_urgency" };
    STEP_ORDER.forEach(function (s) {
      sv[s].items.forEach(function (it) {
        var k = 映射[it.label];
        if (!k) return;
        var 原 = 對照[k] != null ? 對照[k] : null;
        if (it.value !== 原) throw new Error("stepValues 竄改了 " + it.label + "（必須逐欄 verbatim）");
      });
    });
    return true;
  }

  /* ── ③ 人心沙盤橋接：把作用中案件的「事實」帶進沙盤 ──────────────────
     背景：沙盤的消費端（os-simulator 的 BRIDGE_OWNERS）早就存在，但**只有
     workspace.html 會寫** `uros.bridge.case`。走四步動線進 ③ 從來不設橋接，
     於是永遠落回「經典局」——導覽列說 56 戶、盤面說 48 戶，同一畫面兩個答案。

     ⚠️ 誠實邊界（本函式最重要的一段）：
     案件通常只有**彙總**同意數（snap.agreed=22/56），沒有**逐戶**同意事實
     （示範案的 stakeholders 全無 consent: 標籤）。把 22 戶「分配」給 56 個具名戶別
     ＝**發明哪幾戶同意了**，那是捏造事實，不是呈現事實。
     故：逐戶 consent 只在該戶真的有 consent 標籤時才給；沒有就是 "pending"，
     並以 consent_known=false 明白告訴沙盤「彙總已知、逐戶未知」，由沙盤決定怎麼講。 */
  function buildSandboxBridge(rec) {
    if (!rec || !rec.wf || !rec.wf.project) return null;
    var wf = rec.wf, snap = rec.snap || {}, consent=consentFacts(rec);
    var allocById = {};
    (snap.allocations || []).forEach(function (a) { allocById[a.owner_id] = a; });
    var owners = (wf.stakeholders || [])
      .filter(function (x) { return x.role === "owner"; })
      .map(function (x) {
        var tag = (x.tags || []).filter(function (t) { return t.indexOf("consent:") === 0; })[0];
        var a = allocById[x.stakeholder_id] || null;
        return { owner_id: x.stakeholder_id,
                 consent: (consent.rows.find(function(r){return r.owner_id===x.stakeholder_id;})||{}).consent || "pending",
                 pre_value: a ? a.pre_value : (x.pre_value != null ? x.pre_value : null),
                 value_share: a ? a.value_share : null, alloc: a };
      });
    var 有逐戶同意 = owners.some(function (o) { return o.consent && o.consent !== "pending"; });
    return {
      source: "case-bus", project_id: wf.project.project_id,
      code_name: snap.code_name, case_type: snap.case_type,
      owners_n: snap.stakeholders_n, agreed: consent.agreed, total: consent.total,
      stage: wf.project.stage, ts: new Date().toISOString(),
      /* 逐戶同意未知時仍傳 owners（身分與價值是事實），但明示同意面不可信 */
      consent_known: 有逐戶同意,
      owners_count: owners.length, owners_limit: 80,
      owners_notice: owners.length > 80 ? "本案 " + owners.length + " 戶超過沙盤上限 80，逐戶事實未載入；完整清冊仍保留在案件中" : "",
      owners: (owners.length && owners.length <= 80) ? owners : null
    };
  }

  var BRIDGE_KEY = "uros.bridge.case";
  var BRIDGE_OPTOUT = "uros.bridge.optout";   // 使用者明示「改用經典局」時記住這個選擇

  /* 讓 ③ 預設跟著作用中案件走（四步連動的一部分），但尊重使用者的退出選擇。 */
  function syncSandboxBridge() {
    try {
      if (localStorage.getItem(BRIDGE_OPTOUT) === "1") return null;
      var rec = activeRecord();
      if (!rec) { localStorage.removeItem(BRIDGE_KEY); return null; }   // 不留著上一位使用者的案件
      var b = buildSandboxBridge(rec);
      if (!b) return null;
      var 舊 = null;
      try { 舊 = JSON.parse(localStorage.getItem(BRIDGE_KEY) || "null"); } catch (e) {}
      /* 使用者從 workspace 手動帶入的橋接優先，不覆蓋 */
      if (舊 && 舊.source === "workspace" && 舊.project_id === b.project_id) return 舊;
      localStorage.setItem(BRIDGE_KEY, JSON.stringify(b));
      return b;
    } catch (e) { return null; }
  }

  /* ── 儲存層（瀏覽器）────────────────────────────────────────────── */

  function readStore() {
    var text = localStorage.getItem(KEY);
    if (!text) return { order: [], projects: {} };
    var store = self.UROSSecurity.parseJSON(text);
    if (!store || !Array.isArray(store.order) || !store.projects || typeof store.projects !== "object" || Array.isArray(store.projects)) throw new Error("案件儲存格式無效；原始資料保留");
    return store;
  }
  function writeStore(s) {
    var text = JSON.stringify(s);
    self.UROSSecurity.parseJSON(text);
    localStorage.setItem(KEY, text);
    try { window.dispatchEvent(new CustomEvent(EVT, { detail: { pid: activePid() } })); } catch (e) {}
  }
  /* 開著哪一件案件只記在這個分頁。同一台電腦換人用、或關掉再開，都從空白開始；
     存好的案件還在，到案件總覽打開。沒有開案件時回傳 null，不自動拿第一件來用。 */
  function opened(store) {
    var pid = sessionStorage.getItem(ACTIVE);
    return pid && Object.prototype.hasOwnProperty.call(store.projects, pid) ? pid : null;
  }
  function activePid() {
    try { return opened(readStore()); } catch (e) { return null; }
  }
  function setActive(pid) {
    try { sessionStorage.setItem(ACTIVE, pid); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent(EVT, { detail: { pid: pid } })); } catch (e) {}
  }
  function activeRecord() {
    var store = readStore(), pid = opened(store);
    if (!pid) return null;
    var r = store.projects[pid]; if (!r) return null;
    r.pid = pid; return r;
  }
  function upsert(rec) {
    var s = readStore();
    var pid = rec.pid || projectId(rec.snap && rec.snap.input_hash);
    s.projects[pid] = rec;
    s.order = s.order || [];
    if (s.order.indexOf(pid) < 0) s.order.unshift(pid);
    writeStore(s);
    setActive(pid);
    return pid;
  }
  /* 更新既有案件：Project Entity 的 pid 建立後固定；input_hash 只識別計算快照。
     若讓 pid 跟著輸入變動，Activity／里程碑等以 pid 關聯的資料會成為孤兒。 */
  function replace(oldPid, rec) {
    var s = readStore();
    if (oldPid && !Object.prototype.hasOwnProperty.call(s.projects, oldPid)) throw new Error("這件案件已經被刪除，沒有存回去");
    var pid = oldPid || rec.pid || projectId(rec.snap && rec.snap.input_hash);
    var stored = JSON.parse(JSON.stringify(rec));
    stored.pid = pid;
    if (stored.wf && stored.wf.project) stored.wf.project.project_id = pid;
    s.projects[pid] = stored;
    s.order = s.order || [];
    if (s.order.indexOf(pid) < 0) s.order.unshift(pid);
    writeStore(s);
    setActive(pid);
    return pid;
  }
  /* 訂閱：同分頁（CustomEvent）＋跨分頁（storage）都會觸發，四步因此真的連動。 */
  function onChange(cb) {
    var h = function () { try { cb(activeRecord()); } catch (e) {} };
    try {
      window.addEventListener(EVT, h);
      window.addEventListener("storage", function (e) { if (!e.key || e.key === KEY) h(); });
    } catch (e) {}
    return h;
  }

  /* 首頁不存檔也能試算，所以儲存空間壞掉時不能讓整頁停住。原始資料不動，本次開頁當作沒有案件。 */
  function withoutStore() {
    try { activeRecord(); return null; }
    catch (e) {
      api.readStore = function () { return { order: [], projects: {} }; };
      api.activeRecord = api.activePid = function () { return null; };
      return e && e.name === "SecurityError" ? "denied" : "unreadable";
    }
  }

  /* 刪案時，跟這個案件有關的本機資料一起清掉。每種資料的鍵都以「.案件編號」結尾，另有兩處用對照表存。 */
  function forget(pid) {
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    keys.filter(function (k) { return k.indexOf("uros.") === 0 && k.slice(-pid.length - 1) === "." + pid; })
      .forEach(function (k) { localStorage.removeItem(k); });
    var read = function (k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
    var land = read("uros.land.v1"), bridge = read("uros.bridge.case");
    if (land && land.cases && land.cases[pid]) { delete land.cases[pid]; localStorage.setItem("uros.land.v1", JSON.stringify(land)); }
    if (bridge && bridge.project_id === pid) localStorage.removeItem("uros.bridge.case");
    if (sessionStorage.getItem(ACTIVE) === pid) sessionStorage.removeItem(ACTIVE);
    var store = typeof self !== "undefined" && self.CaseStore;
    return store ? store.deleteCase(pid) : Promise.resolve();
  }

  function wipe(box) {
    var keys = [];
    for (var i = 0; i < box.length; i++) keys.push(box.key(i));
    keys.filter(function (k) { return k.indexOf("uros.") === 0 && k !== "uros.theme"; }).forEach(function (k) { box.removeItem(k); });
  }
  /* 換人使用前，把這台裝置上這個網站的資料全部清掉（畫面深淺色除外）。呼叫前一定要先問過使用者。 */
  function forgetAll() {
    [localStorage, sessionStorage].forEach(wipe);
    var store = typeof self !== "undefined" && self.CaseStore;
    return store ? store.clearDevice() : Promise.resolve();
  }

  /* 別的分頁清除了這台裝置，或刪掉了這一頁開著的案件時，這一頁手上還留著舊資料：
     看得到案名，一存檔又會寫回去。所以丟掉重來。按「上一頁」叫回暫存的畫面時也一樣。 */
  function watchRemoval() {
    var seen = [], leaving = false;
    function pids() { try { return Object.keys(readStore().projects); } catch (e) { return seen; } }
    function look() { seen = pids(); }
    function gone() { var now = pids(); return seen.some(function (pid) { return now.indexOf(pid) < 0; }); }
    look();
    window.addEventListener("beforeunload", function (e) { if (leaving) e.stopImmediatePropagation(); });   // 不問「要離開嗎」
    window.addEventListener(EVT, look);
    window.addEventListener("storage", function (e) {
      if (e.key !== null && e.key !== KEY) return;
      if (e.key !== null && e.newValue !== null) return look();
      leaving = true;
      try { wipe(sessionStorage); } catch (error) { /* 讀不到分頁資料時，換頁後一樣是空白 */ }
      location.replace("index.html");
    });
    window.addEventListener("pageshow", function (e) { if (e.persisted && gone()) { leaving = true; location.reload(); } });
  }

  /* 下拉選單裡的案名。同一區的兩塊地常常同名，加上基地面積才分得出來。 */
  function label(rec) {
    var snap = rec.snap || {}, area = Number(((rec.engine || {}).params || {}).基地面積 || (snap.site || {}).site_area_sqm);
    return String(snap.code_name || rec.pid || "未命名案件") + (area > 0 ? "（" + area.toLocaleString("en-US", { maximumFractionDigits: 0 }) + " ㎡）" : "")
      + (rec.demo ? "（示範）" : "");
  }
  function savedCount() { try { return readStore().order.length; } catch (e) { return 0; } }

  if (typeof window !== "undefined" && window.addEventListener && typeof location !== "undefined") watchRemoval();

  var api = {
    withoutStore: withoutStore,
    label: label, savedCount: savedCount,
    forgetAll: forgetAll,
    forget: forget,
    BASIC: BASIC, ADVANCED: ADVANCED, SPLIT: SPLIT, COSTS: COSTS, FIELDS: FIELDS, STEP_ORDER: STEP_ORDER,
    VIEW_KEYS: VIEW_KEYS, DERIVED_OUTPUTS: DERIVED_OUTPUTS,
    defaults: defaults, buildEngine: buildEngine, formOf: formOf, editEngine: editEngine, buildRecord: buildRecord,
    returnLabel: returnLabel, returnLabelOf: returnLabelOf, returnCaveat: returnCaveat,
    decisionBinds: decisionBinds, BIND_NOTE: BIND_NOTE,
    buildSandboxBridge: buildSandboxBridge, syncSandboxBridge: syncSandboxBridge,
    BRIDGE_KEY: BRIDGE_KEY, BRIDGE_OPTOUT_KEY: BRIDGE_OPTOUT,
    applyResult: applyResult, boundCashflow: boundCashflow, consentFacts: consentFacts, stepValues: stepValues, provenance: provenance,
    projectId: projectId, assertNoDerivedOutput: assertNoDerivedOutput,
    readStore: readStore, writeStore: writeStore, activePid: activePid, setActive: setActive,
    activeRecord: activeRecord, upsert: upsert, replace: replace, onChange: onChange,
    KEY: KEY, ACTIVE_KEY: ACTIVE, EVENT: EVT
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  self.CaseBus = api;
})();
