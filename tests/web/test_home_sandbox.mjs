import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {runInNewContext} from "node:vm";

// Homepage sandbox chapters: zero formulas, one shared Core worker, synthetic stage, data snapshots shown as-is.
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = p => readFileSync(resolve(root, p), "utf8");
let count = 0;
const check = (name, fn) => {fn(); count++; console.log("PASS", name);};
const src = read("apps/web/home-sandbox.js"), html = read("apps/web/index.html");
const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const load = file => {const sandbox = {window: {}}; runInNewContext(read(file), sandbox); return sandbox.window;};
const D = load("apps/web/demo-block.js").DEMO_BLOCK, M = load("apps/web/market-snapshot.js").MARKET_SNAPSHOT;

check("no domain formulas in the homepage chapters", () => {
  for (const re of [/總銷\s*[*/]/, /共同?負擔\s*[*/]/, /允建容積\s*=/, /容積餘量\s*=/, /報酬率\s*=/, /\bIRR\b/i]) assert.ok(!re.test(code), re);
  // "+" is string concatenation here; multiplication, division and subtraction never touch a Core field.
  assert.ok(!/\b(?:r|d|ev|mine|a|e)\.[a-z_]+\s*[*/-]\s*[\w(]/.test(code), "Core result fields are never used in arithmetic");
});
check("demo chapter reuses the page's Core worker instead of starting another", () => {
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
  assert.match(html, /<iframe id="sbx-frame" src="city-context-lab\.html\?embed=1&amp;stage=1"/);
  assert.ok(!/<script[^>]+three/i.test(html));
  assert.ok(html.indexOf("window.HomeCore") < html.indexOf('src="demo-block.js"') && html.indexOf('src="demo-block.js"') < html.indexOf('src="home-sandbox.js"'));
});
check("homepage keeps the workbench as the default chapter", () => {
  assert.match(html, /id="tab-work" aria-controls="pane-work" aria-selected="true"/);
  assert.match(html, /<div class="sbx-pane" id="pane-demo" role="tabpanel" aria-labelledby="tab-demo" hidden>/);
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
console.log(`HOME SANDBOX: ${count} passed`);
