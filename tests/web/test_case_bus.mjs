// tests/web/test_case_bus.mjs — 起始介面／四步連動 headless 測試
// 守的紀律（非像素外觀）：
//   · 零輸出公式：stepValues 的每個 core／decision 值都必須逐欄等於紀錄裡的原值
//   · 取不到就是 null（呈現層顯示「—」），**不得由 UI 補算**
//   · buildEngine 只組輸入；不得偷抄 Core 的允建容積公式（面積表計入容積 必須缺席）
//   · 四步讀同一份紀錄——同一個 input_hash、同一個 core_version
//   · 輸入一改，input_hash 就變；舊 decision 必須卸下（N1 二元組規則）
// 執行：node tests/web/test_case_bus.mjs
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; } else { fail++; console.error("❌", n); } };
const throws = (fn, n) => { try { fn(); fail++; console.error("❌", n, "(應拋錯)"); } catch { pass++; } };

global.self = {};
new Function("self", readFileSync(join(root, "apps/web/security.js"), "utf8"))(global.self);
new Function("self", readFileSync(join(root, "apps/web/consent-rules.js"), "utf8"))(global.self);
const src = readFileSync(join(root, "apps/web/case-bus.js"), "utf8");
new Function("self", "module", src)(global.self, { exports: {} });
const B = global.self.CaseBus;

// ── 1. 入口欄位：問的是使用者知道的事，不是範本編號 ──────────────
ok(B.BASIC.length === 4, "開場只問四個問題");
ok(B.BASIC.map(f => f.k).join(",") === "基地面積,容積率,住宅單價,戶數",
   "四問＝基地面積／容積率／住宅單價／戶數");
ok(B.BASIC.every(f => f.ask && f.ask.length > 3), "每個問題都附白話說明");
ok(B.FIELDS.every(f => f.def !== undefined), "所有欄位都有預設，使用者不必從空白開始");
ok(!JSON.stringify(B.FIELDS).match(/案例[A-D]/), "欄位定義不含任何 A~D 範本殘留");

// ── 1b. 同意門檻：查表、可選劃定方式、不影響計算輸入 ──────────────
{
  const e = B.buildEngine(B.defaults()), R = { core_version: "0.7.0", warnings: [] }, H = "sha256:" + "c".repeat(64);
  const same = B.buildEngine(Object.assign(B.defaults(), { consent_route: "article7" }));
  ok(JSON.stringify(e) === JSON.stringify(same), "劃定方式不進 engine，不會改變 input_hash");
  const made = B.buildRecord({ engine: e, result: R, input_hash: H });
  ok(made.snap.threshold === 0.8 && made.snap.consent_route === "undesignated", "沒選劃定方式用最高的五分之四");
  const area = B.buildRecord({ engine: e, result: R, input_hash: H, consent_route: "renewal_area", consent: { required: 23 } });
  ok(area.snap.threshold === 0.75 && B.formOf(area).consent_route === "renewal_area", "選了就存進案件，重開表單還在");
  const shown = B.stepValues(area).people.items.find(i => i.label === "同意門檻").value;
  ok(shown === "超過四分之三（最少 23 戶）", "四步顯示條文比率與 Core 算的最少戶數");
  const again = B.applyResult(area, { engine: e, result: R, input_hash: H });
  ok(again.snap.threshold === 0.75, "重算沒帶劃定方式時保留原本選的");
  const danger = B.applyResult(area, { engine: Object.assign({}, e, { case_type: "危老" }), result: R, input_hash: H });
  ok(danger.snap.threshold === 1, "改成危老就是全體同意");
}

// ── 2. buildEngine 只組輸入 ───────────────────────────────────
const eng = B.buildEngine(B.defaults());
ok(!("面積表計入容積" in eng.params),
   "不得設 面積表計入容積——那是把 Core 的允建容積公式抄進 UI，且會讓容積餘量恆為 0");
const above = e => e.floors.filter(f => /^\d+F$/.test(f.樓層)), below = e => e.floors.filter(f => /^B/.test(f.樓層));
ok(above(eng).length === 9 && below(eng).length === 3 && eng.floors.length === 12, "預設 3 層地下＋9 層地上");
ok(below(eng).every(f => f.計容積 === 0), "地下層不計容積（§117）");
ok(above(eng).every(f => f.計容積 === 410 && f.樓板 === 500), "計入容積小於樓板：梯廳、安全梯與機電不計容積");
const gross = e => e.floors.reduce((s, f) => s + f.樓板, 0) / above(e).reduce((s, f) => s + f.計容積, 0);
ok(gross(eng) > 1.7 && gross(eng) < 2, "總樓地板約為計入容積的 1.7–2 倍，營造費不能只算計入容積的部分");
ok([0, 2.5].every(n => B.buildEngine(Object.assign(B.defaults(), { 戶數: n })).params.戶數 === n), "填 0 戶或 2.5 戶照樣交給 Core 說明，不偷偷改成 1");
ok(eng.params.車位數 === 42, "車位由地下室大小決定（每 50 ㎡ 一個），不是由現有戶數決定");
ok(B.buildEngine(Object.assign(B.defaults(), { 戶數: 80 })).params.車位數 === 42, "改現有戶數不會改車位");
ok(B.buildEngine(Object.assign(B.defaults(), { 車位數: 60 })).params.車位數 === 60, "填了車位就以填的為準");
ok(below(B.buildEngine(Object.assign(B.defaults(), { 地下樓層: 0 }))).length === 0, "可以不蓋地下室");
ok(below(B.buildEngine(Object.assign(B.defaults(), { 建蔽率: 80 }))).every(f => f.樓板 <= 1000), "地下室不超過基地");
ok(!("容積移轉費用" in eng.params) && B.buildEngine(Object.assign(B.defaults(), { 容積移轉費用: 900 })).params.容積移轉費用 === 900,
   "容積移轉費用有填才放進輸入，舊案件的 input_hash 不變");
ok(above(eng).every(f => Math.abs(f.梯廳 - f.樓板 * 0.05) < 1e-6),
   "梯廳預設落在免計基準上——預設量體不製造 §162 超出");
ok(eng.params.權變戶數 === eng.params.戶數, "權變戶數跟隨戶數");
ok(eng.case_type === "都更" && eng.mode === "全案管理", "預設案件類型／模式");

// 覆寫優先於推得的預設（推得的預設必須是可覆寫欄位）
const eng2 = B.buildEngine(Object.assign(B.defaults(), { 標準樓板: 400 }));
ok(above(eng2)[0].樓板 === 400, "填了標準樓板就以填的為準，不再用建蔽率推");
// 面積取兩位小數一律捨去：每層都不得超過真正的樓板，梯廳與陽台不得超過免計基準（否則剛好用滿也會被判超出）。
for (const site of [333.33, 461.2, 987.65, 1000]) {
  const plate = site * 0.57;
  const floors = B.buildEngine(Object.assign(B.defaults(), { 基地面積: site, 建蔽率: 57, 地上樓層: 9 })).floors.filter(f => /^\d+F$/.test(f.樓層));
  ok(floors.every(x => x.樓板 <= plate + 1e-9 && plate - x.樓板 < 0.01 && x.計容積 < x.樓板), site + "：樓板只能少，不能多");
  ok(floors.every(x => x.梯廳 <= x.樓板 * 0.05 + 1e-9 && x.陽台 <= x.樓板 * 0.1 + 1e-9), site + "：預設量體不得自己產生免計超出");
}
const eng3 = B.buildEngine(Object.assign(B.defaults(), { 基地面積: 2000 }));
ok(above(eng3)[0].樓板 > above(eng)[0].樓板, "沒填就由建蔽率×可建面積推預設");

// 單位換算：百分比欄位進 Core 前一律轉成比率
ok(eng.params.容積率 === 3 && eng.params.獎勵率 === 0.3 && eng.params.公設比 === 0.33,
   "%欄位轉為比率後才交給 Core");

// ── 3. 紀錄組裝：整個 OS 只有這一個地方決定紀錄長什麼樣 ───────────
const R = {
  allow_floor_area: 3900, used_floor_area: 3850, remaining_floor_area: 50,
  saleable_area: 1953.98, efficiency_ratio: 1.656, shared_cost_ratio: 0.3868,
  return_rate: 1.5855, owner_return_ratio: 0.61, total_sales: 123456,
  core_version: "0.6.0", computed_at: "2026-08-22T00:00:00Z", warnings: []
};
const IH = "sha256:" + "c".repeat(64);
const rec = B.buildRecord({ engine: eng, result: R, input_hash: IH });
ok(rec.pid === "prj-" + "c".repeat(8), "pid 派生自 input_hash");
ok(rec.snap.core_version === "0.6.0" && rec.wf.project.snapshots[0].core_version === "0.6.0",
   "snap 與 wf 快照都帶 core_version（N1 二元組的另一半）");
ok(rec.snap.input_hash === IH && rec.wf.project.snapshots[0].input_hash === IH,
   "snap 與 wf 快照 input_hash 一致");
ok(rec.view.return_rate === 1.5855, "view 逐欄搬 Core result");
ok(rec.view.value_multiple === null, "Core 沒給的欄位是 null，不是 0（0 會被當成一個答案）");
ok(rec.demo === false, "使用者自建的案件不是示範案");

// ── 4. stepValues：四步連動的讀模型 ────────────────────────────
const sv = B.stepValues(rec);
ok(B.STEP_ORDER.join(",") === "site,product,people,decision", "四步順序固定");
ok(B.STEP_ORDER.every(k => sv[k] && sv[k].items.length === 4), "每步四格");
const 全部 = B.STEP_ORDER.flatMap(k => sv[k].items);
ok(全部.every(it => ["core", "input", "decision"].includes(it.source)),
   "來源只有 core／input／decision 三種——沒有第四種");
ok(B.assertNoDerivedOutput(rec), "stepValues 的每個權威值逐欄 verbatim，未經任何換算");

const 取 = (g, l) => sv[g].items.find(x => x.label === l).value;
ok(取("site", "允建容積") === R.allow_floor_area, "① 基地：允建容積 verbatim");
ok(取("site", "容積餘量") === R.remaining_floor_area, "① 基地：容積餘量 verbatim（不是自己減出來的）");
ok(取("product", "全案投報率") === R.return_rate, "② 產品：全案投報率 verbatim");
ok(取("product", "銷售坪數") === R.saleable_area, "② 產品：銷售坪數 verbatim");
ok(取("people", "權變戶數") === eng.params.戶數, "③ 人心：戶數來自輸入事實");
ok(取("people", "地主分回比") === R.owner_return_ratio, "③ 人心：地主分回比 verbatim");
ok(取("decision", "判定") === null, "④ 決策：還沒跑 Decision Engine → null，不臆造 GO/CAUTION");
ok(sv.product.items.find(x => x.label === "全案投報率").unit === "ratio",
   "投報率標為比率單位；標籤是「全案投報率」不是 IRR");
ok(!JSON.stringify(sv).includes("IRR"), "四步讀模型不得出現 IRR 字樣");

// 缺 result 時全部 null（不得補 0）
const 空rec = B.buildRecord({ engine: eng, result: {}, input_hash: IH });
const 空sv = B.stepValues(空rec);
ok(B.STEP_ORDER.flatMap(k => 空sv[k].items).filter(it => it.source === "core")
   .every(it => it.value === null), "Core 沒算就是 null，介面顯示「—」");

// 掛上 decision 後，第四步才有值
const rec2 = JSON.parse(JSON.stringify(rec));
rec2.decision = { verdict: "CAUTION", completion_probability: 0.2963,
                  breakpoint_stakeholder: "地主", decision_urgency: 0.5272,
                  input_hash: IH, core_version: "0.6.0" };
rec2.wf.stakeholders = [{ stakeholder_id: "own-001", consent_status: "agreed" }];
rec2.wf.tasks = [{ task_id: "task-001", title: "示範任務" }];
rec2.roster = [{ owner_id: "own-001", share: 0.25 }];
const sv2 = B.stepValues(rec2);
ok(sv2.decision.items.find(x => x.label === "判定").value === "CAUTION", "④ 決策：verdict verbatim");
ok(B.assertNoDerivedOutput(rec2), "掛上 decision 後仍逐欄 verbatim");

// ── 4b. N1 二元組綁定：顯示層不得放行對不上的 decision ──────────────
// 這是修補一個真實的洞：stepValues 原本直接讀 rec.decision.verdict，於是導覽列會顯示
// 一個「照 N1 規則根本不該綁定」的判定（示範案的 STOP 是 core 0.4.0 算的）。
const 綁定案例 = (patch) => {
  const r = JSON.parse(JSON.stringify(rec2));
  Object.assign(r.decision, patch);
  return r;
};
ok(B.decisionBinds(rec2).bound === true, "二元組相同→綁定成立");
ok(B.stepValues(rec2).decision.bound === true, "綁定時 stepValues 標記 bound");

const 跨版本 = 綁定案例({ core_version: "0.4.0" });
ok(B.decisionBinds(跨版本).reason === "core_version_mismatch", "跨 Core 版本→不相符");
ok(B.stepValues(跨版本).decision.items.every(it => it.value === null),
   "跨版本時四格全部 null——不得顯示不屬於這份快照的判定");
ok(/重算/.test(B.stepValues(跨版本).decision.bind_note), "不綁定時給出可行動的說明（需重算）");

const 舊檔 = 綁定案例({ core_version: undefined });
delete 舊檔.decision.core_version;
ok(B.decisionBinds(舊檔).reason === "core_version_unknown", "v0.1 舊檔無 core_version→拒絕綁定");
ok(B.stepValues(舊檔).decision.items[0].value === null, "舊檔判定不得顯示");

const 換輸入 = 綁定案例({ input_hash: "sha256:" + "9".repeat(64) });
ok(B.decisionBinds(換輸入).reason === "hash_mismatch", "input_hash 不符→不相符");
ok(B.stepValues(換輸入).decision.items[0].value === null, "輸入已變更的判定不得顯示");

ok(B.decisionBinds(rec).reason === "no_decision", "沒有 decision→標記 no_decision");
ok(B.assertNoDerivedOutput(跨版本), "不綁定時 assertNoDerivedOutput 仍成立（不比對已隱藏的欄位）");

// patch 版差異同樣不放行（與 Core snapshot_matches 第三條一致）
ok(B.decisionBinds(綁定案例({ core_version: "0.6.1" })).reason === "core_version_mismatch",
   "patch 版差異→仍不相符（不拆 semver）");

// ── 5. 溯源：四步看到的是同一份輸入算出來的 ─────────────────────
const pv = B.provenance(rec);
ok(pv.input_hash === IH && pv.core_version === "0.6.0", "provenance 給出二元組");
ok(rec.snap.input_hash === rec.wf.project.snapshots[0].input_hash,
   "同一份紀錄裡的溯源鍵一致——四步不可能讀到不同版本");

// ── 6. 改參數後重算：舊 decision 必須卸下（N1 二元組規則）────────
const IH2 = "sha256:" + "d".repeat(64);
const eng4 = B.buildEngine(Object.assign(B.defaults(), {
  案件名稱: "更新案件", 住宅單價: 90, case_type: "danger_building", mode: "合建"
}));
const R2 = Object.assign({}, R, { return_rate: 2.1 });
const rec3 = B.applyResult(rec2, { engine: eng4, result: R2, input_hash: IH2 });
ok(rec3.snap.input_hash === IH2, "重算後換上新的 input_hash");
ok(rec3.pid === rec2.pid && rec3.wf.project.project_id === rec2.pid,
   "重算只產生新快照，不改 Project Entity 的穩定 pid");
ok(rec3.decision === null, "輸入變了→舊 decision 卸下（不留下一個對不上的判定）");
ok(rec3.detached_decision && rec3.detached_decision.verdict === "CAUTION",
   "卸下的 decision 留存可稽核，不是靜默丟棄");
ok(rec3.view.return_rate === 2.1, "view 換成新結果");
ok(rec3.wf.project.snapshots[0].input_hash === IH2, "wf 快照同步更新");
ok(rec3.snap.code_name === "更新案件" && rec3.wf.project.code_name === "更新案件",
   "案件名稱同步到 snap／workflow，不留下舊標題");
ok(rec3.snap.case_type === "danger_building" && rec3.snap.threshold === 1 &&
   rec3.wf.project.case_type === "danger_building" && rec3.wf.project.mode === "合建",
   "案件類型、門檻與模式同步更新");
ok(rec3.wf.stakeholders.length === 1 && rec3.wf.tasks.length === 1 && rec3.roster.length === 1,
   "重算保留地主、任務與產權清冊事實");

// N1 二元組完整相符時 decision 才保留
const rec4 = B.applyResult(rec2, { engine: eng, result: R, input_hash: IH });
ok(rec4.decision && rec4.decision.verdict === "CAUTION", "input_hash／core_version 都不變→decision 保留");
const rec5 = B.applyResult(rec2, {
  engine: eng, result: Object.assign({}, R, { core_version: "0.7.0" }), input_hash: IH
});
ok(rec5.decision === null && rec5.detached_decision,
   "input_hash 相同但 core_version 改變→舊 decision 仍須卸下");

// applyResult 不得就地改動輸入紀錄
const 快照 = JSON.stringify(rec2);
B.applyResult(rec2, { engine: eng4, result: R2, input_hash: IH2 });
ok(JSON.stringify(rec2) === 快照, "applyResult 回傳新結構，不改動輸入");

// replace 更新同一個 Project Entity，不得讓 input_hash 洩漏成案件身分
const mem = new Map();
global.localStorage = {
  getItem: k => mem.has(k) ? mem.get(k) : null,
  setItem: (k, v) => mem.set(k, String(v))
};
global.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
global.window = { dispatchEvent() {}, addEventListener() {} };
B.writeStore({ order: [rec2.pid], projects: { [rec2.pid]: rec2 } });
const 偽新pid紀錄 = JSON.parse(JSON.stringify(rec3));
偽新pid紀錄.pid = B.projectId(IH2);
偽新pid紀錄.wf.project.project_id = 偽新pid紀錄.pid;
const stablePid = B.replace(rec2.pid, 偽新pid紀錄);
const stored = B.readStore();
ok(stablePid === rec2.pid && stored.projects[rec2.pid] && !stored.projects[B.projectId(IH2)],
   "replace 強制沿用既有 pid，不因新 input_hash 另生案件");
ok(stored.projects[rec2.pid].wf.project.project_id === rec2.pid,
   "replace 同步修正 workflow project_id");

// ── 7. stepnav 的即時數字也只是搬運 ────────────────────────────
global.self.CaseBus = B;
const nav = { exports: {} };
const 假document = {
  readyState: "complete", getElementById: () => null,
  createElement: () => ({ style: {}, setAttribute() {}, set textContent(v) {}, set innerHTML(v) {} }),
  head: { appendChild() {} }, body: { insertBefore() {}, firstChild: null },
  addEventListener() {}
};
new Function("self", "module", "window", "document", "location",
  readFileSync(join(root, "apps/web/stepnav.js"), "utf8"))(
  global.self, nav,
  { addEventListener() {} }, 假document, { pathname: "/dashboard.html" });
const NAV = nav.exports;
ok(NAV.STEPS.length === 4 && NAV.STEPS.map(s => s.key).join(",") === "site,product,people,decision",
   "stepnav 四步對齊 case-bus 的 STEP_ORDER");
global.self.CaseBus = Object.assign({}, B, { activeRecord: () => rec2 });
ok(NAV.liveOf(NAV.STEPS[0]).text === "3,900 ㎡", "① 導覽列顯示 Core 的允建容積");
ok(NAV.liveOf(NAV.STEPS[1]).text === "158.5%", "② 導覽列顯示 Core 的投報率（只格式化，不換算）");
ok(NAV.liveOf(NAV.STEPS[3]).text === "CAUTION", "④ 導覽列顯示 Decision Engine 的判定");
global.self.CaseBus = Object.assign({}, B, { activeRecord: () => 空rec });
ok(NAV.liveOf(NAV.STEPS[0]).na === true, "取不到就標 na（顯示「—」），不猜一個數字");
global.self.CaseBus = undefined;
ok(NAV.liveOf(NAV.STEPS[0]) === null, "case-bus 未載入→退回純導覽，不擋頁");

// ── 7b. 錯誤訊息人話化與 runtime 來源標示（共用於四步）────────────
// 曾經只有 index.html 有私有拷貝，於是 ① 與 ④ 仍把 worker 的原始例外丟給使用者。
const rtSrc = readFileSync(join(root, "apps/web/core-runtime.js"), "utf8");
const rtWin = { document: { querySelectorAll: () => [] } };
new Function("window", "document", rtSrc)(rtWin, rtWin.document);
const PE = rtWin.corePlainError;
ok(typeof PE === "function", "core-runtime 匯出 corePlainError（共用，非各頁私有）");
ok(!/importScripts|WorkerGlobalScope/.test(
     PE("Failed to execute 'importScripts' on 'WorkerGlobalScope': ...jsdelivr...")),
   "原始例外不得出現在人話化後的字串");
ok(/防火牆|網路/.test(PE("Failed to execute 'importScripts' on 'WorkerGlobalScope'")),
   "CDN 被擋時給得出可行動的原因");
ok(/逾時/.test(PE("計算逾時，請重新連線後再試")), "逾時有對應說法");
ok(PE("").length === 0 && PE(null).length === 0, "空訊息不炸");
ok(PE("x".repeat(200)).length <= 61, "過長訊息截斷，不撐破版面");
ok(typeof rtWin.coreStampRuntimeSource === "function",
   "core-runtime 匯出 coreStampRuntimeSource——runtime 來源要能露出到畫面");

// 各頁不得再自建一份人話化對照
["index.html", "dashboard.html"].forEach(f => {
  const src = readFileSync(join(root, "apps/web", f), "utf8");
  ok(!/importScripts\|jsdelivr/.test(src), `${f} 不得自建人話化對照（應用共用函式）`);
});

// ── 8. 原始碼紀律掃描：本層不得出現輸出公式 ─────────────────────
const 去註解 = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const 禁用 = [
  [/總銷\s*[*/]/, "不得計算總銷"],
  [/共同?負擔\s*[*/]/, "不得計算共同負擔"],
  [/報酬率\s*=/, "不得計算報酬率"],
  [/允建容積\s*=/, "不得計算允建容積"],
  [/容積餘量\s*=/, "不得計算容積餘量"],
  [/\bIRR\b/i, "不得出現 IRR"]
];
禁用.forEach(([re, msg]) => ok(!re.test(去註解), "紀律掃描：" + msg));
// 唯一允許的算術＝組輸入（樓板／車位數等），且必須可被使用者覆寫
ok(/標準樓板/.test(src) && B.ADVANCED.some(f => f.k === "標準樓板"),
   "推得的預設樓板必須是可覆寫欄位——否則就從『預設輸入』變成『替使用者決定』");

// 兩個建立／更新入口都必須走同一份 CaseBus 契約
const homeSrc = readFileSync(join(root, "apps/web/index.html"), "utf8");
const dashboardSrc = readFileSync(join(root, "apps/web/dashboard.html"), "utf8");
ok(/existing \? B\.applyResult\(existing, 最新\) : B\.buildRecord\(最新\)/.test(homeSrc),
   "首頁更新既有案件走 applyResult，保留案件事實");
ok(/function openNewCase\(\)\{ location.href="index.html\?new=1#entry"; \}/.test(dashboardSrc) &&
   !/function submitNewCase/.test(dashboardSrc) && /B\.buildRecord\(最新\)/.test(homeSrc),
   "Dashboard 導向唯一建案入口，首頁仍走 CaseBus engine／record 契約");
ok(!/面積表計入容積\s*:/.test(dashboardSrc),
   "Dashboard 不再私算允建容積並塞回 Core 輸入");

// ── 首頁修改既有案件：沒動過的欄位一個位元都不能變 ─────────────────
// 2026-12-26 前首頁會用表單重組整份輸入，清掉清冊、店舖、車位與財務覆寫，投報率跟著變，畫面沒有提示。
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const readJson = path => JSON.parse(readFileSync(join(root, path), "utf8")), examples = "schemas/examples/v2/";
const saved = [readJson("tests/web/fixtures/saved-case.json")].concat(readdirSync(join(root, examples)).filter(f => f.endsWith(".json"))
  .map(f => ({ engine: readJson(examples + f).engine, snap: { code_name: f } })));
ok(saved.length >= 6 && saved.some(r => r.engine.owners.length) && saved.some(r => r.engine.params.財務覆寫), "舊存檔與範例檔可作為既有案件的測試資料");
for (const rec of saved) {
  const engine = JSON.parse(JSON.stringify(rec.engine)), form = B.formOf(rec), label = rec.snap.code_name;
  ok(same(B.editEngine(engine, form, []), engine), label + "：打開後沒改任何欄位，輸入完全不變");
  const repriced = B.editEngine(engine, Object.assign({}, form, { 住宅單價: 66 }), ["住宅單價"]);
  engine.params.住宅單價 = 66;
  ok(same(repriced, engine), label + "：只改房價，其他欄位不變");
  const taller = B.editEngine(engine, Object.assign({}, form, { 地上樓層: 9 }), ["地上樓層"]);
  ok(above(taller).length === 9 && below(taller).length === form.地下樓層 && !("面積表計入容積" in taller.params), label + "：改樓層才換成標準樓層表");
  ok(same(taller.owners, engine.owners) && same(taller.params.財務覆寫, engine.params.財務覆寫), label + "：改樓層仍保留清冊與財務覆寫");
}

// ── 合建分配與拆除等費用：有填才進計算輸入，清空就拿掉 ──
{
  const make = extra => B.buildEngine(Object.assign(B.defaults(), extra)), names = B.COSTS.map(f => f.k).concat("地主分配比例");
  ok(names.every(k => !(k in make({}).params)), "沒填的分配比例和費用不放進輸入，舊案件的 input_hash 不變");
  ok(make({ mode: "合建", 地主分配比例: 55 }).params.地主分配比例 === 0.55, "分配比例以小數交給 Core");
  ok(!("地主分配比例" in make({ 地主分配比例: 55 }).params), "權利變換不帶合建的分配比例");
  ok(make({ mode: "合建", 地主分配比例: 0 }).params.地主分配比例 === 0 && make({ 拆除費用: -5 }).params.拆除費用 === -5, "填錯的數字交給 Core 說明，不默默當成沒填");
  const saved = { engine: make({ mode: "合建", 地主分配比例: 55, 拆除費用: 800 }), snap: {} }, form = B.formOf(saved);
  ok(form.地主分配比例 === 55 && form.拆除費用 === 800 && form.鑽探費用 === "", "打開存檔看得到填過的數字，沒填的是空白");
  ok(same(B.editEngine(saved.engine, form, []), saved.engine), "打開後沒改任何欄位，輸入完全不變");
  ok(!("拆除費用" in B.editEngine(saved.engine, Object.assign({}, form, { 拆除費用: "" }), ["拆除費用"]).params), "清空費用就從輸入拿掉");
  const away = B.editEngine(saved.engine, Object.assign({}, form, { mode: "全案管理" }), ["mode"]);
  ok(!("地主分配比例" in away.params) && away.params.拆除費用 === 800, "改成權利變換會拿掉分配比例，費用留著");
  ok(B.editEngine(away, form, ["mode"]).params.地主分配比例 === 0.55, "換回合建，分配比例也回來");
}

// ── 存檔後改地下室：照地下室推的車位要跟著重推，自己填的不動 ──
{
  const form = Object.assign(B.defaults(), { 基地面積: 1500, 容積率: 300, 住宅單價: 70, 戶數: 60 }), first = B.buildEngine(form);
  const parking = (engine, change) => B.editEngine(engine, Object.assign({}, form, change), Object.keys(change)).params.車位數;
  for (const n of [0, 1, 2, 5]) ok(parking(first, { 地下樓層: n }) === B.buildEngine(Object.assign({}, form, { 地下樓層: n })).params.車位數, `地下改成 ${n} 層，車位和重新建案時一樣`);
  ok(parking(first, { 地下樓層: 0 }) === 0 && first.params.車位數 > 0, "地下 0 層就沒有地下車位可賣");
  const typed = B.buildEngine(Object.assign({}, form, { 車位數: 40 }));
  ok(parking(typed, { 地下樓層: 1 }) === 40, "自己填過的車位數不會被改掉");
  ok(parking(first, { 地下樓層: 1, 車位數: 30 }) === 30, "同時改車位數時以填的為準");
  ok(parking(first, { 住宅單價: 80 }) === first.params.車位數, "沒動地下室，車位不變");
}

// ── 刪除案件：只清這一件，別件和操作紀錄留著 ──────────────
{
  const storage = m => ({ get length() { return m.size; }, key: i => [...m.keys()][i], getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => void m.set(k, String(v)), removeItem: k => void m.delete(k) });
  const box = new Map(), tab = new Map(), had = global.localStorage;
  global.localStorage = storage(box); global.sessionStorage = storage(tab);
  box.set("uros.milestones.P1", "[]"); box.set("uros.milestones.XP1", "[]"); box.set("other.P1", "1");
  box.set("uros.land.v1", JSON.stringify({ cases: { P1: { a: 1 }, P2: { a: 2 } } }));
  box.set("uros.bridge.case", JSON.stringify({ project_id: "P1" })); tab.set("uros.active_case", "P2");
  await B.forget("P1");
  ok(!box.has("uros.milestones.P1") && !box.has("uros.bridge.case"), "刪除案件會清掉它的期限與橋接資料");
  ok(box.has("uros.milestones.XP1") && box.has("other.P1") && tab.get("uros.active_case") === "P2", "名稱相近的案件、別的網站資料與目前案件不受影響");
  ok(same(Object.keys(JSON.parse(box.get("uros.land.v1")).cases), ["P2"]), "只移除這一件的地點");

  // ── 被別的分頁刪掉的案件不能存回去；選單上的案名帶面積，同一區的兩塊地才分得出來 ──
  let refused = ""; try { B.replace("P1", { snap: {} }); } catch (e) { refused = e.message; }
  ok(/已經被刪除/.test(refused), "更新一件已經刪掉的案件會被擋下");
  ok(B.label({ snap: { code_name: "甲區" }, engine: { params: { 基地面積: 1500 } } }) === "甲區（1,500 ㎡）" &&
    B.label({ pid: "P9", snap: {}, demo: true }) === "P9（示範）", "選單案名帶面積，沒有就不列");

  // ── 進站從空白開始：存過的案件不會自己打開，開著哪一件只跟著這個分頁 ──
  box.set("uros.workflow.v1", JSON.stringify({ order: ["A", "B"], projects: { A: { snap: {} }, B: { snap: {} } } }));
  box.set("uros.active_case", "A"); tab.clear();
  ok(B.activePid() === null && B.activeRecord() === null, "新開的分頁沒有打開任何案件，也不拿第一件或舊版記住的那件來用");
  box.set("uros.bridge.case", JSON.stringify({ project_id: "A", code_name: "上一位" }));
  ok(B.syncSandboxBridge() === null && !box.has("uros.bridge.case"), "沒打開案件時，沙盤不會帶入上一位使用者的案件");
  B.setActive("B");
  ok(B.activePid() === "B" && box.get("uros.active_case") === "A", "選了案件才打開，而且只記在這個分頁");
  tab.set("uros.active_case", "不存在");
  ok(B.activePid() === null, "案件已刪除時當作沒打開");
  box.set("uros.theme", "light"); box.set("別的網站", "1"); tab.set("uros.active_case", "B");
  let cleared = false; self.CaseStore = { clearDevice: async () => { cleared = true; } };
  await B.forgetAll();
  ok(same([...box.keys()].sort(), ["other.P1", "uros.theme", "別的網站"].sort()) && !tab.size && cleared, "清除這台裝置：案件與設定全清，深淺色和別的網站不動");
  delete self.CaseStore; delete global.sessionStorage;
  global.localStorage = had;
}

console.log(`\n起始介面／四步連動 headless：${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
