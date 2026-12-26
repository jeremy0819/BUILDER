// tests/web/test_workspace.mjs — WORKSPACE C2 headless（Gate 7）
// 抽 /*WORKLOGIC-BEGIN*/../*WORKLOGIC-END*/ 在 node eval（零 DOM）。import-to-create 轉換不變式＋SSOT 稽核。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const logic = readFileSync(join(root, "apps/web/workflow-logic.js"), "utf8");
const m = logic.match(/\/\*WORKLOGIC-BEGIN\*\/([\s\S]*?)\/\*WORKLOGIC-END\*\//);
if (!m) { console.error("❌ 找不到 WORKLOGIC 區塊"); process.exit(1); }
const src = m[1];
new Function("self", readFileSync(join(root, "apps/web/consent-rules.js"), "utf8"))(globalThis);
const WL = new Function(src + "; return WORKLOGIC;")();
const v21 = JSON.parse(readFileSync(join(root, "schemas/examples/v2/v2_1_案例D_權變示範.json"), "utf8"));

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) pass++; else { fail++; console.error("❌", n); } };

// ── 1. import-to-create 轉換不變式 ──
const wf = WL.importV21ToWorkflow(v21);
ok(wf.schema_version === "wf-1.0", "產出 wf-1.0");
ok(wf.project.project_id.startsWith("prj-") && wf.project.project_id.length >= 8, "project_id 前綴＋派生自 input_hash");
ok(wf.project.stage === "S1", "新案件 stage=S1");
ok(wf.stakeholders.length === v21.input.owners.length, "stakeholders 數＝owners 數");
ok(wf.stakeholders.every(s => s.role === "owner" && s.stakeholder_id), "stakeholder 皆 owner 角色＋有代號");
ok(wf.stakeholders.filter(s => (s.tags||[]).some(t => t === "consent:agreed")).length
   === v21.input.owners.filter(o => o.consent === "agreed").length, "B4：匯入時點 consent 事實入 tags");
ok(wf.project.snapshots.length === 1 && wf.project.snapshots[0].input_hash === v21.provenance.input_hash, "snapshot 保留 input_hash 引用");
ok(wf.project.active_snapshot === "snap-01", "active_snapshot 指向 snap-01");
ok(wf.consent_events.length === 0 && wf.tasks.length === 0 && wf.decisions.length === 0, "C2：事件/任務/決策為空（C3–C4）");

// ── 2. 決定性：同輸入→同 project_id ──
ok(WL.importV21ToWorkflow(v21).project.project_id === wf.project.project_id, "轉換決定性（同輸入同 project_id）");

// ── 3. displaySnapshot 逐欄複製既有 result（零計算）──
const snap = WL.displaySnapshot(v21);
ok(snap.shared_cost_ratio === v21.result.shared_cost_ratio, "共負比＝逐欄複製 result（未運算）");
ok(snap.return_rate === v21.result.return_rate, "投報率＝逐欄複製 result（未運算）");
ok(snap.agreed === v21.input.owners.filter(o => o.consent === "agreed").length, "同意數＝計數（非公式）");
ok(snap.threshold === (v21.project.case_type === "danger_building" ? 1.0 : 0.8), "門檻查 consent-rules.js");
ok(JSON.stringify(snap.site) === JSON.stringify(v21.input.site) &&
   snap.public_ratio === v21.input.building.public_ratio, "M5-P1：Site facts 逐欄 verbatim（零運算）");
ok(snap.allocations.length === (v21.result.owner_allocations||[]).length &&
   (snap.allocations[0]?.return_value === v21.result.owner_allocations?.[0]?.return_value),
   "B5：權變表 allocations 逐欄 verbatim（零運算）");

// ── 4. 壞輸入不臆造 ──
let threw = false; try { WL.importV21ToWorkflow({schema_version:"2.0"}); } catch(e){ threw = true; }
ok(threw, "非 v2.1 輸入→拋錯不臆造");
threw = false; try { WL.importV21ToWorkflow({schema_version:"2.1", project:{}}); } catch(e){ threw = true; }
ok(threw, "缺 provenance.input_hash→拋錯");

// ── 5. SSOT 稽核：WORKLOGIC 原始碼對 result 欄位零四則運算 ──
// 允許：屬性存取、逐欄複製、計數(filter/length)、比較。禁止：對 result 數值做 + - * / 運算後輸出。
const 財務欄 = ["shared_cost_ratio","return_rate","owner_return_value","total_sales","shared_cost","owner_return_ratio"];
const 違規 = 財務欄.some(f => new RegExp("\\b" + f + "\\b\\s*[*/+\\-]").test(src) ||
                            new RegExp("[*/+\\-]\\s*[a-zA-Z0-9_.]*\\b" + f + "\\b").test(src));
ok(!違規, "WORKLOGIC 對 result 財務欄位零四則運算（SSOT）");

// ── 6. C3 同意狀態機（事件重放；鏡像 core/redcf/workflow.py）──
const ds = WL.deriveConsentState;
const E = (kind, ts) => ({stakeholder_id:"W01", kind, ts});
ok(ds([]) === "untouched", "無事件→untouched");
ok(ds([E("contacted","1")]) === "contacted", "contacted→contacted");
ok(ds([E("briefed","1"), E("verbal_ok","2")]) === "agreed_unselected", "briefed→verbal_ok 前進到 agreed_unselected");
ok(ds([E("verbal_ok","1"), E("selected_unit","2")]) === "agreed_selected", "verbal_ok→selected_unit→agreed_selected");
ok(ds([E("signed","1"), E("declined","2")]) === "declined", "declined 例外可覆寫（即使已 agreed）");
ok(ds([E("selected_unit","1"), E("withdrawn","2")]) === "negotiating", "withdrawn 例外覆寫回 negotiating");
// 亂序輸入需依 ts 排序後推導（前進為主）
ok(ds([E("verbal_ok","3"), E("contacted","1"), E("briefed","2")]) === "agreed_unselected", "亂序事件依 ts 重放");
// 未知 kind 忽略、不臆造
ok(ds([E("contacted","1"), E("__bogus__","2")]) === "contacted", "未知 kind 忽略不臆造");

// ── 7. consentBoard：只算 owner、tally 加總＝總數、逐戶重放 ──
const wf2 = WL.importV21ToWorkflow(v21);
wf2.consent_events = [
  {event_id:"e1", stakeholder_id: wf2.stakeholders[0].stakeholder_id, ts:"1", kind:"signed"},
  {event_id:"e2", stakeholder_id: wf2.stakeholders[1].stakeholder_id, ts:"1", kind:"declined"},
];
const board = WL.consentBoard(wf2);
ok(board.rows.every(r => WL.CONSENT_STATES.includes(r.state)), "每列狀態皆合法列舉值");
ok(board.total === wf2.stakeholders.filter(s=>s.role==="owner").length, "board.total＝owner 關係人數");
ok(WL.CONSENT_STATES.reduce((a,k)=>a+board.tally[k],0) === board.total, "tally 各態加總＝總數");
ok(board.rows.find(r=>r.stakeholder_id===wf2.stakeholders[0].stakeholder_id).state === "agreed_unselected", "第1戶 signed→agreed_unselected");
ok(board.rows.find(r=>r.stakeholder_id===wf2.stakeholders[1].stakeholder_id).state === "declined", "第2戶 declined→declined");
ok(WL.consentBoard(WL.importV21ToWorkflow(v21)).tally.agreed_unselected === v21.input.owners.filter(o=>o.consent==="agreed").length, "逐戶匯入同意事實保留，不以彙總計數分派戶別");
ok(WL.consentBoard({stakeholders:[{stakeholder_id:"unknown",role:"owner"}],consent_events:[]}).tally.untouched===1,"無逐戶事實時仍為 untouched，不臆造同意");

// ── 8. C4 時程任務 ──
const tmpl = WL.stageTemplate();
ok(tmpl.length === 11, "stageTemplate＝S1–S11 共 11 項");
ok(tmpl.every(t => /^S([1-9]|1[01])$/.test(t.stage) && t.status === "todo" && t.title), "範本每項 stage 合法＋todo＋有標題");
ok(WL.taskTally([{status:"todo"},{status:"done"},{status:"done"},{status:"blocked"}]).done === 2, "taskTally 計數正確（非公式）");

// ── 9. C4 決策 evidence＝釘作準快照（非臆造）──
const ev = WL.decisionEvidence(wf);
ok(ev && ev.input_hash === wf.project.snapshots[0].input_hash, "decisionEvidence 釘 active snapshot 的 input_hash");
ok(WL.decisionEvidence({project:{snapshots:[]}}) === null, "無快照→evidence null（不臆造）");

// ── 10. C5 時間軸：合併階段/事件/決策並依 ts 排序 ──
const wf3 = WL.importV21ToWorkflow(v21);
wf3.project.stage_history = [{stage:"S1", ts:"2"}];
wf3.consent_events = [{event_id:"e", stakeholder_id:"W01", ts:"1", kind:"contacted"}];
wf3.decisions = [{decision_id:"d", ts:"3", title:"簽約窗口", chosen:"限時"}];
const tln = WL.caseTimeline(wf3);
ok(tln.length === 3 && tln[0].ts === "1" && tln[2].ts === "3", "caseTimeline 併三源並依 ts 排序");
ok(tln.map(x=>x.type).sort().join(",") === "consent,decision,stage", "時間軸涵蓋 stage/consent/decision 三型");

// ── 11. M4／N1：decision JSON 配對（身分鍵＝input_hash × core_version 二元組）──
// 對應 core/redcf/decision.py 的 snapshot_matches()；兩側規則必須一致。
const 快照核版 = wf.project.snapshots[0].core_version;
const dec = (h, c) => {
  const d = {decision_engine_version:"0.2.0", input_hash:h, verdict:"CAUTION"};
  if(c !== undefined) d.core_version = c;
  return d;
};
const H = v21.provenance.input_hash, 假H = "sha256:"+"0".repeat(64);
ok(快照核版 && 快照核版.length > 0, "快照本身帶 core_version（二元組的另一半）");
ok(WL.matchDecision(wf, dec(H, 快照核版)) === true,  "二元組完全相同→可掛");
ok(WL.matchDecision(wf, dec(假H, 快照核版)) === false, "input_hash 不符→拒收（不得掛錯案）");
ok(WL.matchDecision(wf, {verdict:"GO"}) === false, "非 decision 檔→拒收");

// 從嚴 ①：core_version 為 unknown 或欄位不存在（v0.1 舊檔）→ 拒絕綁定
ok(WL.matchDecision(wf, dec(H, "unknown")) === false, "從嚴①：unknown 版本→拒絕綁定");
ok(WL.matchDecision(wf, dec(H)) === false, "從嚴①：v0.1 舊檔沒有 core_version 欄位→仍拒絕");
ok(WL.matchDecisionDetail(wf, dec(H, "unknown")).reason === "core_version_unknown",
   "從嚴①：原因碼為 core_version_unknown（不是含糊的『找不到』）");
ok(/重算/.test(WL.mismatchMessage("core_version_unknown")),
   "從嚴①：訊息要求重算，不提供『僅供參考』的軟綁定");

// 從嚴 ②：雜湊相同但版本不同→視為不相符（v0.1 會在此靜默誤掛）
ok(WL.matchDecision(wf, dec(H, "0.0.1-不可能的版本")) === false, "從嚴②：跨版本→不相符");
ok(WL.matchDecisionDetail(wf, dec(H, "0.0.1-不可能的版本")).reason === "core_version_mismatch",
   "從嚴②：回報最具體的原因＝跨版本，而非 hash_mismatch");
ok(WL.snapshotMatches(dec(H, "0.6.0"), {input_hash:H}).reason === "snapshot_core_version_missing",
   "從嚴②：快照缺版本→無法構成二元組");

// 從嚴 ③：只有 patch 差仍不相符——不拆 semver，不推定 patch 相容
[["1.0.0","1.0.9"],["0.6.0","0.6.10"],["2.3.4","2.3.4-rc1"]].forEach(([a,b]) => {
  ok(WL.snapshotMatches(dec(H,a), {input_hash:H, core_version:b}).matched === false,
     `從嚴③：${a} vs ${b} 不相符（公式相容與否不由版號字面推定）`);
});
ok(WL.snapshotMatches(dec(H,"0.6.0"), {input_hash:H, core_version:"0.6.0"}).matched === true,
   "從嚴不等於全部拒絕：整串相等仍相符");

// ── 12. M5-P2 Developer Board（純組合：事實＋引擎 verbatim，零推論）──
const wfB = WL.importV21ToWorkflow(v21);
wfB.consent_events = [
  {event_id:"b1", stakeholder_id: wfB.stakeholders[0].stakeholder_id, ts:"2026-07-01", kind:"contacted"},
  {event_id:"b2", stakeholder_id: wfB.stakeholders[0].stakeholder_id, ts:"2026-07-05", kind:"verbal_ok"},
];
wfB.tasks = [{task_id:"t1", stage:"S2", title:"a", status:"todo"},
             {task_id:"t2", stage:"S1", title:"b", status:"doing"},
             {task_id:"t3", stage:"S3", title:"c", status:"done"}];
const decB = {decision_engine_version:"0.1.0", verdict:"CAUTION", breakpoint_stakeholder:"地主",
              exit_signal:false, decision_urgency:0.47, completion_probability:0.3};
const db = WL.developerBoard(wfB, decB);
ok(db.total === wfB.stakeholders.length && db.rows.length === db.total, "P2：戶別列＝owner 數");
ok(db.rows.every(r => r.willingness_source === "recorded"), "A1.4：實戰意願標 recorded（非模擬）");
const r0 = db.rows.find(r => r.stakeholder_id === wfB.stakeholders[0].stakeholder_id);
ok(r0.events_n === 2 && r0.last_kind === "verbal_ok" && r0.last_ts === "2026-07-05", "P2：接觸次數＋最後接觸（依 ts）");
ok(db.risk.verdict === "CAUTION" && db.risk.breakpoint === "地主" && db.risk.p === 0.3, "P2：風險＝decision 逐欄 verbatim");
ok(WL.developerBoard(wfB, null).risk === null, "P2：無 decision→risk null（不臆造）");
ok(db.next.length === 2 && db.next[0].stage === "S1" && db.next.every(t => t.status !== "done"), "P2：下一步＝todo/doing 依階段排序（事實）");

console.log(`\nWORKSPACE C2–C5 headless：${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
