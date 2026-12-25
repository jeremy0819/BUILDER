import assert from "node:assert/strict";
import {readFileSync, readdirSync, statSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {fixture, validateDistrict, geometryHash, canonical, frameTriangles, SCENARIO_IDS, AGE_BANDS, BUDGET, LIMITS} from "../../tools/city-context-lab/fixture.mjs";

// City context lab: synthetic-only presentation. These checks keep it outside the four-step flow and free of domain formulas.
let count = 0;
function check(name, fn) {fn(); count++; console.log("PASS", name);}
const clone = () => structuredClone(fixture);
const box = (id, x) => ({id, label: id, rect: [x, 200, x + 1, 201], height: 3, use: "住宅", age_band: "45plus"});

check("explicit synthetic district accepted", () => assert.equal(validateDistrict(clone()).geometry_source, "synthetic"));
for (const field of ["case_id", "input_hash", "core_version", "scenario_id"]) {
  check("reject case binding " + field, () => {const f = clone(); f[field] = "value"; assert.throws(() => validateDistrict(f), /Synthetic data only/);});
}
for (const [name, mutate, message] of [
  ["non-synthetic source", f => {f.geometry_source = "survey";}, /Synthetic data only/],
  ["unknown contract", f => {f.schema_version = "spatial-prototype-0.1";}, /Unsupported lab contract/],
  ["unknown units", f => {f.unit = "ft";}, /Unsupported lab contract/],
  ["inverted rectangle", f => {f.context[0].rect = [10, 10, 0, 0];}, /Missing context geometry/],
  ["non-finite height", f => {f.context[0].height = Infinity;}, /Missing context geometry/],
  ["missing age band", f => {delete f.context[0].age_band;}, /Missing context geometry/],
  ["unknown age band", f => {f.context[0].age_band = "old";}, /Missing context geometry/],
  ["height above limit", f => {f.scenarios[3].buildings[1].height = LIMITS.height + 1;}, /Missing scenario geometry urban/],
  ["coordinates beyond the local frame", f => {f.context[0].rect = [0, 0, LIMITS.coord + 1, 1];}, /Missing context geometry/],
  ["missing scenario", f => {f.scenarios.pop();}, /Scenario set must be/],
  ["reordered scenarios", f => {f.scenarios.reverse();}, /Scenario set must be/],
  ["scenario geometry outside the block", f => {f.scenarios[2].buildings[0].rect = [80, 0, 90, 10];}, /outside the synthetic block dangerous/],
  ["duplicate context id", f => {f.context[1].id = f.context[0].id;}, /Duplicate object id/],
  ["scenario reuses a context id", f => {f.scenarios[0].buildings[0].id = f.context[0].id;}, /Duplicate object id/],
  ["oversized route", f => {f.routes.walk[0].points = Array(LIMITS.routePoints + 1).fill([0, 0]);}, /Missing route geometry/],
  ["context count above the instance limit", f => {f.context = Array.from({length: LIMITS.context + 1}, (_, i) => box("x" + i, i % 300 - 150));}, /Context count outside limits/],
  ["context within the count limit but over the triangle budget", f => {f.context = Array.from({length: LIMITS.context}, (_, i) => box("x" + i, i % 300 - 150));}, /Triangle budget exceeded/],
]) check("reject " + name, () => {const f = clone(); mutate(f); assert.throws(() => validateDistrict(f), message);});

check("scenario set is fixed and ordered", () => assert.deepEqual(fixture.scenarios.map(s => s.id), SCENARIO_IDS));
check("every scenario keeps notes and labels", () => assert.ok(fixture.scenarios.every(s => s.label && s.notes.length >= 2)));
check("heuristic notes are marked as heuristics", () => assert.ok(fixture.scenarios.flatMap(s => s.notes).filter(n => /經驗/.test(n)).every(n => /非規則/.test(n))));
check("fixture carries no floors, years or derived figures", () => {
  const objects = [...fixture.context, ...fixture.scenarios.flatMap(s => s.buildings)];
  assert.ok(objects.every(o => !("floors" in o) && !("year" in o)));
  assert.ok(fixture.context.every(c => AGE_BANDS.includes(c.age_band)));
});

const hash = await geometryHash(fixture), moved = clone();
moved.scenarios[3].buildings[1].height += 3;
const movedHash = await geometryHash(moved);
check("geometry change invalidates geometry hash", () => assert.notEqual(hash, movedHash));
const reordered = Object.fromEntries(Object.entries(fixture).reverse());
const reorderedHash = await geometryHash(reordered);
check("top-level property order does not affect hash", () => assert.equal(hash, reorderedHash));
const deepReverse = v => Array.isArray(v) ? v.map(deepReverse) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, deepReverse(x)])) : v;
const nestedHash = await geometryHash(deepReverse(fixture));
check("nested property order does not affect hash", () => {
  assert.notEqual(Object.keys(deepReverse(fixture).context[0]).join(), Object.keys(fixture.context[0]).join());
  assert.equal(hash, nestedHash);
});
check("canonical finite guard", () => assert.throws(() => canonical({x: NaN}), /Non-finite geometry/));

// Per-frame triangle budget: shared layers once, plus the "now" site and the busiest other site (compare mode, all layers on).
const site = s => s.buildings.length * 12 + s.open.length * 2;
check("worst frame stays under the triangle budget", () => assert.ok(frameTriangles(fixture) < BUDGET.triangles));
check("a context building is counted once per frame", () => {
  const f = clone(); f.context.push(box("extra", 0));
  assert.equal(frameTriangles(f) - frameTriangles(fixture), 12);
});
check("only the busiest non-baseline scenario sets the frame cost", () => {
  const others = fixture.scenarios.slice(1), busiest = others.reduce((a, b) => site(b) > site(a) ? b : a), quiet = others.find(s => site(s) + 12 < site(busiest));
  const f = clone(), g = clone();
  f.scenarios.find(s => s.id === busiest.id).buildings.push({id: "extra", label: "extra", rect: [0, 0, 1, 1], height: 3});
  g.scenarios.find(s => s.id === quiet.id).buildings.push({id: "extra", label: "extra", rect: [0, 0, 1, 1], height: 3});
  assert.equal(frameTriangles(f) - frameTriangles(fixture), 12);
  assert.equal(frameTriangles(g), frameTriangles(fixture));
});

const root = fileURLToPath(new URL("../../", import.meta.url)), lab = resolve(root, "tools/city-context-lab");
const source = readFileSync(resolve(lab, "lab.mjs"), "utf8");
const html = readFileSync(resolve(lab, "index.html"), "utf8");
check("no storage, workflow or Core access", () => assert.ok(!/localStorage|sessionStorage|indexedDB|CaseBus|CaseStore|createCoreRuntime|\.recompute\(|\.activity|\.allocate\(/.test(source)));
check("no continuous animation loop", () => assert.ok(!/setAnimationLoop|setInterval/.test(source)));
check("no remote assets, textures or models", () => assert.ok(!/https?:\/\/|TextureLoader|GLTFLoader/.test(source + html)));
check("no dynamic shadows (ADR budget)", () => assert.ok(!/castShadow|receiveShadow|shadowMap/.test(source)));
check("word guard: no domain formula vocabulary", () => assert.ok(!/容積率|獎勵率|共同負擔|共負|投報|坪效|分回|允建|IRR|報酬率/.test(source)));
check("no age or date arithmetic in the page", () => assert.ok(!/\.year\b|getFullYear|Date\.now|new Date/.test(source)));
check("budget counted per frame, not per pass", () => assert.ok(/info\.autoReset = false/.test(source) && /info\.reset\(\)/.test(source) && /autoClear = false/.test(source)));
check("page carries the synthetic label and no Core runtime", () => {
  assert.match(html, /Synthetic \/ Demo Geometry · 未綁定案件/);
  assert.match(html, /合成示意 · 非真實基地/);
  assert.ok(!/core-runtime/.test(html));
});
check("page names no internal milestones or derivation claims", () => assert.ok(!/M9\.2|不由/.test(html)));
check("every coloured layer has a legend; age legend disclaims eligibility", () => {
  for (const id of ["zone-legend", "road-legend", "walk-legend", "disaster-legend", "age-legend"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /不是危老或老宅延壽的資格判定/);
});
check("divider is a focusable slider, not a button", () => assert.match(html, /<div id="divider" class="divider" role="slider" tabindex="0"/));
check("embedded inspector has a toggle and a close control", () => assert.ok(/id="inspect"[^>]*aria-controls="object-inspector"/.test(html) && /id="close-inspector"/.test(html)));
check("CSP pins the import map and blocks remote connections", () => {
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /connect-src 'self'/);
  assert.ok(!/unsafe-eval|unsafe-inline|https?:/.test(csp));
});
const bytes = keep => readdirSync(lab).filter(keep).reduce((n, f) => n + statSync(resolve(lab, f)).size, 0);
check("lab source below 96 KiB, homepage stage below 40 KiB", () => assert.ok(bytes(f => !f.startsWith("stage.")) < 98304 && bytes(f => f.startsWith("stage.")) < 40960));
// Only the homepage frames the stage and links the lab; the four-step pages do not.
const webFiles = readdirSync(resolve(root, "apps/web")).filter(f => /\.(js|html)$/.test(f));
const referencing = webFiles.filter(f => /city-context-lab|city-stage/.test(readFileSync(resolve(root, "apps/web", f), "utf8"))).sort();
check("only the homepage references the lab and its stage", () => assert.equal(referencing.join(), "index.html"));
check("fallback keeps the data tables", () => assert.ok(source.includes("webglcontextlost") && source.includes("fallback(") && html.includes("scenario-rows") && html.includes("context-rows")));

// Homepage stage: same synthetic fixture, drawn as a card model. It shows what the parent sends and decides nothing.
const stage = readFileSync(resolve(lab, "stage.mjs"), "utf8"), stageHtml = readFileSync(resolve(lab, "stage.html"), "utf8"), stageCss = readFileSync(resolve(lab, "stage.css"), "utf8");
check("stage: no workflow, Core or case access; reads only the theme preference", () => {
  assert.ok(!/sessionStorage|indexedDB|CaseBus|CaseStore|createCoreRuntime|\.recompute\(|\.decide\(|\.activity|\.allocate\(|localStorage\.(?:set|remove|clear)/.test(stage));
  assert.deepEqual([...stage.matchAll(/localStorage\.getItem\("([^"]+)"\)/g)].map(m => m[1]), ["uros.theme"]);
});
check("stage: word guard, no domain formula vocabulary", () => assert.ok(!/容積率|獎勵率|共同負擔|共負|投報|坪效|分回|允建|IRR|報酬率/.test(stage)));
check("stage: no continuous loop, dates, textures, models or remote assets", () => {
  assert.ok(!/setAnimationLoop|setInterval|getFullYear|Date\.now|new Date|TextureLoader|GLTFLoader/.test(stage));
  assert.ok(!/https?:\/\//.test(stage + stageHtml + stageCss));
});
check("stage: shadows are static and refreshed only when geometry changes (ADR addendum)", () => {
  assert.match(stage, /shadowMap\.autoUpdate = false/);
  assert.equal((stage.match(/shadowMap\.needsUpdate = true/g) || []).length, 1);
});
check("stage: messages come only from the same-origin parent and replies go only to it", () => {
  assert.match(stage, /if \(e\.source !== parent \|\| e\.origin !== location\.origin \|\| e\.data\?\.type !== "builder-stage"\) return;/);
  assert.match(stage, /if \(parent !== window\) parent\.postMessage\(msg, location\.origin\)/);
});
check("stage: every message field is bounded and label text never becomes markup", () => {
  assert.match(stage, /int\(t\.floors, 1, 40\) && int\(t\.fit, 0, 40\) && typeof t\.typH === "number"/);
  assert.match(stage, /d\.split > 0 && d\.split < 1/);
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(stage));
});
check("stage: motion respects the reduced-motion preference", () => assert.match(stage, /prefers-reduced-motion: reduce/));
check("stage: synthetic caption, age legend disclaimer and fallback text stay on the page", () => {
  assert.match(stageHtml, /合成街廓 · 非真實基地或案件量體/);
  assert.match(stageHtml, /不是資格判定/);
  assert.match(stageHtml, /id="fallback" role="status"/);
});

console.log(`CITY CONTEXT LAB HEADLESS: ${count} passed`);
