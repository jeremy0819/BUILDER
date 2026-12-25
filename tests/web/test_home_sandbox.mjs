import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {runInNewContext} from "node:vm";

// Homepage model desk: zero formulas, one shared Core worker, synthetic stage, data snapshots shown as-is.
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = p => readFileSync(resolve(root, p), "utf8");
let count = 0;
const check = (name, fn) => {fn(); count++; console.log("PASS", name);};
const src = read("apps/web/home-sandbox.js"), html = read("apps/web/index.html");
const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const load = file => {const sandbox = {window: {}}; runInNewContext(read(file), sandbox); return sandbox.window;};
const D = load("apps/web/demo-block.js").DEMO_BLOCK, M = load("apps/web/market-snapshot.js").MARKET_SNAPSHOT;

check("no domain formulas in the homepage tabs", () => {
  for (const re of [/總銷\s*[*/]/, /共同?負擔\s*[*/]/, /允建容積\s*=/, /容積餘量\s*=/, /報酬率\s*=/, /\bIRR\b/i]) assert.ok(!re.test(code), re);
  // "+" is string concatenation here; multiplication, division and subtraction never touch a Core field.
  assert.ok(!/\b(?:r|d|ev|mine|a|e)\.[a-z_]+\s*[*/-]\s*[\w(]/.test(code), "Core result fields are never used in arithmetic");
});
check("the only unit rescaling is for market snapshot rows", () => {
  const uses = code.split("\n").filter(l => /snapshotFigure\(/.test(l) && !/function snapshotFigure/.test(l));
  assert.ok(uses.length >= 3 && uses.every(l => /mkRows\(|p\.map\(/.test(l)), uses.join("\n"));
  assert.match(code, /function renewBody\(\) \{[\s\S]*?p = mkRows\("renewal_subsidy"\)/);
});
check("development tab reuses the page's Core worker instead of starting another", () => {
  assert.ok(!/createCoreRuntime\s*\(/.test(code));
  assert.match(code, /window\.HomeCore/);
  assert.match(html, /window\.HomeCore = \{ runtime: function\(\)\{ return RT; \}/);
});
check("demo inputs are picked from the generated tables, not derived", () => {
  assert.match(code, /D\.towers\[String\(towerFloors\(\)\)\]/);
  assert.match(code, /Object\.assign\(\{\}, D\.base_params, \{ 獎勵率: demo\.bonus, 住宅單價: demo\.price, 營造單價: demo\.cost, 戶數: t\.戶數, 車位數: t\.車位數 \}\)/);
});
check("late Core responses are discarded", () => assert.match(code, /if \(token !== demo\.token\) return;/));
check("stage messages go to the same origin and replies are checked", () => {
  assert.match(code, /postMessage\(msg, location\.origin\)/);
  assert.match(code, /e\.source === frame\.contentWindow && e\.origin === location\.origin/);
});
check("market links are limited to http(s) and open with noopener", () => {
  assert.match(code, /\/\^https\?:\\\/\\\/\/\.test/);
  assert.ok((code.match(/target="_blank"/g) || []).length === (code.match(/rel="noopener"/g) || []).length);
});
check("homepage embeds the synthetic stage and never loads three.js itself", () => {
  assert.match(html, /<iframe id="sbx-frame" src="city-stage\.html"/);
  assert.ok(!/<script[^>]+three/i.test(html));
  assert.ok(html.indexOf("window.HomeCore") < html.indexOf('src="demo-block.js"') && html.indexOf('src="demo-block.js"') < html.indexOf('src="home-sandbox.js"'));
});
check("first visit opens the city; existing cases and create links open the workbench", () => {
  assert.match(html, /id="tab-city" aria-controls="pane-city" aria-selected="true"/);
  for (const id of ["demo", "work"]) assert.match(html, new RegExp(`<div class="sbx-pane" id="pane-${id}" role="tabpanel" aria-labelledby="tab-${id}" hidden>`));
  assert.match(code, /h === "entry" \|\| new URLSearchParams\(location\.search\)\.get\("new"\) === "1" \|\| \(window\.CaseBus && window\.CaseBus\.activeRecord\(\)\)/);
});
check("market facts next to the four steps are labelled as outside the calculation", () => assert.match(code, /房市參考，不進入計算/));
check("teaching route facts carry the unverified note", () => {
  assert.match(code, /教學整理，條文未逐條核驗/);
  assert.match(src, /M9_2_ROUTE_CANDIDATES/);
});
check("demo block is synthetic and complete", () => {
  assert.match(D.meta.note, /虛構/);
  assert.equal(D.owners.length, 67);
  assert.equal(JSON.stringify(Object.keys(D.towers).map(Number)), JSON.stringify(Array.from({length: 19}, (_, i) => i + 6)));
  assert.ok(D.fit.every((f, i) => i === 0 || f.floors >= D.fit[i - 1].floors), "Core-feasible height never drops as the bonus rises");
  assert.ok(D.fit.every(f => D.towers[String(f.floors)]), "every feasible height has an input table");
  assert.ok(D.groups.flatMap(g => g.members).length === D.owners.length);
});
check("decision inputs are BUILDER's own illustrative values", () => {
  const t = read("tests/test_decision.py");
  assert.match(t, /IMPL = \{"mgmt_fee": 14700, "advance": 3000, "operating": 1200\}/);
  assert.match(t, /OUR = \{"我方收入": 9000, "我方投入": 2500\}/);
  assert.equal(JSON.stringify(D.decision_inputs), JSON.stringify({mgmt_fee: 14700, advance: 3000, operating: 1200, 我方收入: 9000, 我方投入: 2500}));
});
check("market snapshot names its source and date", () => {
  assert.match(M.source, /^https:\/\/claude\.ai\/artifact\//);
  assert.match(M.as_of, /^\d{4}-\d{2}-\d{2}$/);
  for (const id of ["credit_rules", "bank_exposure", "ytd_2026", "q1_supply", "renewal_rules", "updates"]) assert.ok(M.datasets[id] && M.datasets[id].rows.length, id);
});
check("figures newer than the dashboard stay in a dated, sourced supplement", () => {
  const S = M.supplement;
  assert.ok(S.as_of > M.as_of && S.note && S.sources.length >= 2 && S.sources.every(s => /^https:\/\//.test(s.url)));
  assert.equal(S.credit_rules.find(r => r.buyer === "自然人第二戶").ltv, null);
  assert.ok(S.updates.every(u => u.date > M.as_of && /^https:\/\//.test(u.url)));
  assert.ok(S.supersedes.every(id => M.datasets.updates.rows.some(u => u.id === id)));
});
check("the bundled numeral font ships with its licence", () => assert.match(read("apps/web/fonts/OFL-BarlowSemiCondensed.txt"), /SIL Open Font License, Version 1\.1/));
console.log(`HOME SANDBOX: ${count} passed`);
