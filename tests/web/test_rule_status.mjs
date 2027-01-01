/* 法規條件的狀態：只有使用者對過文件才算已確認，數字一改就回到待確認，存檔再打開狀態還在。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const self = {};
for (const file of ["consent-rules.js", "case-bus.js", "evidence-ledger.js", "rule-status.js", "data-status.js"])
  new Function("self", "module", readFileSync(join(root, "apps/web", file), "utf8"))(self, undefined);
const { CaseBus: B, RuleStatus: R, EvidenceLedger: L, DataStatus: D } = self;
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const ctx = (more = {}) => ({
  form: { ...B.defaults(), 基地面積: 800, 容積率: 225, 建蔽率: 45 },
  unset: ["獎勵率"],
  sample: [],
  zone: null,
  route: { label: "未劃定的更新單元", unset: true },
  from: {},
  ok: {},
  ...more,
});
const row = (list, k) => list.find((r) => r.k === k);

// 一開始全部待確認，而且說得出為什麼
let list = R.rows(ctx());
assert.deepEqual(list.map((r) => r.k), ["使用分區", "基地面積", "容積率", "建蔽率", "獎勵率", "劃定方式"], "沒有填容積移轉和退縮就不列");
assert.equal(R.pending(list).length, 6);
assert.equal(R.pending(list, true).length, 5, "劃定方式不影響允建容積");
assert.equal(R.title(list), "法規條件：6 項待確認");
assert.match(row(list, "使用分區").why, /還不知道/);
assert.equal(row(list, "容積率").why, "使用者填寫，未附來源");
assert.match(row(list, "獎勵率").why, /預設值，不是這塊地的資料/);
assert.match(row(R.rows(ctx({ unset: ["容積率"], sample: ["容積率"] })), "容積率").why, /範例數字/);
assert.ok(row(R.rows(ctx({ form: { ...ctx().form, 容積移轉: 50 } })), "容積移轉"));

// 帶入的數字說得出來源，但帶入不等於確認；數字被改過，來源就不算數
const from = { 容積率: { value: 225, text: "臺北市土地使用分區管制自治條例" } };
assert.match(row(R.rows(ctx({ from })), "容積率").why, /從「臺北市土地使用分區管制自治條例」帶入，還沒對過/);
assert.equal(row(R.rows(ctx({ from, form: { ...ctx().form, 容積率: 250 } })), "容積率").why, "使用者填寫，未附來源");
assert.match(row(R.rows(ctx({ zone: { name: "第三種住宅區", from: "台北市使用分區圖" } })), "使用分區").why, /地圖不能當證明/);
assert.match(row(R.rows(ctx({ moved: { 容積率: 225 } })), "容積率").why, /換地點前填的/);

// 確認：要有文件和日期，不收未來的日期
const doc = R.DOCS[0], today = "2026-12-31";
assert.equal(R.problem(225, doc, "2026-11-03", today), "");
for (const [bad, why] of [[["", doc, "2026-11-03"], /還沒有內容/], [[225, "朋友說的", "2026-11-03"], /哪一種文件/],
  [[225, doc, ""], /日期/], [[225, doc, "2026-02-31x"], /日期/], [[225, doc, "2027-01-01"], /今天之後/]])
  assert.match(R.problem(...bad, today), why);
const ok = { 容積率: { value: 225, doc, date: "2026-11-03" } };
assert.ok(row(R.rows(ctx({ ok })), "容積率").ok);
assert.match(row(R.rows(ctx({ ok })), "容積率").why, /對過土地使用分區證明書，文件日期 2026-11-03/);
assert.ok(!row(R.rows(ctx({ ok, form: { ...ctx().form, 容積率: 300 } })), "容積率").ok, "改了數字就回到待確認");

// 存檔與讀回：沿用候選證據格式，一律標為未核驗，不改計算輸入
const engine = B.buildEngine(ctx().form);
const before = B.buildRecord({ engine, result: { core_version: "0.10.0" }, input_hash: "sha256:" + "a".repeat(64), defaults: ["獎勵率"] });
let n = 0;
const id = () => "fact-" + ++n, now = "2026-12-31T00:00:00.000Z";
const full = ctx({ ok, from: { 建蔽率: { value: 45, text: "某細部計畫" } }, zone: { name: "第三種住宅區", from: "台北市使用分區圖（2025-01）" } });
const saved = R.write(before, full, id, now);
assert.deepEqual(saved.engine, before.engine, "計算輸入不變");
assert.ok(L.list(saved).every((f) => f.verification_status === "unverified"));
assert.ok(!L.list(saved).some((f) => f.field === "容積獎勵"), "預設值不寫成來源紀錄");
assert.equal(R.write(saved, full, id, now).evidence_facts.length, saved.evidence_facts.length, "沒有變就不重複記");
const back = R.of(JSON.parse(JSON.stringify(saved)));
assert.ok(row(back, "容積率").ok);
assert.equal(row(back, "建蔽率").text, "45%", "建蔽率不在計算輸入裡，從來源紀錄讀回");
assert.match(row(back, "建蔽率").why, /某細部計畫/);
assert.equal(row(back, "使用分區").text, "第三種住宅區");
assert.match(row(back, "獎勵率").why, /預設值/);
const undone = R.write(saved, { ...full, ok: {} }, id, now);
assert.ok(!row(R.of(undone), "容積率").ok, "取消確認後，再打開也是待確認");

// 別的頁面：總覽的資料狀態跟著說，使用者另外登錄的證據不會變成已確認
const status = (rec) => D.model(rec, null).find((r) => r.label === "法定容積率");
assert.match(status(saved).status, /已確認/);
assert.equal(status(before).status, "待確認");
const noted = L.append(before, L.caseFact(before, { field: "法定容積率", value: "225", evidence_type: "observed", source: "聽地主說的", observed_at: "2026-11-03" }, id(), now));
assert.ok(!row(R.of(noted), "容積率").ok);
assert.ok(R.pending(R.of({ ...before, evidence_facts: "壞掉" })).length >= 5, "紀錄讀不懂就全部待確認");

// 畫面：每一項都有標示，文字經過跳脫
const page = R.html(R.rows(ctx({ zone: { name: "<b>x", from: "" } })), "使用分區", esc, today);
assert.equal(page.match(/>待確認</g).length, 6);
assert.ok(!page.includes("<b>x"));
assert.match(page, /本站沒有查證/);
assert.ok(!/<details/.test(page), "不收合");
console.log("rule status: confirmation, persistence and wording checks passed");
