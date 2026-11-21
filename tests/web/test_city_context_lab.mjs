import assert from "node:assert/strict";
import {readFileSync, readdirSync, statSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {fixture, validateDistrict, geometryHash, canonical, SCENARIO_IDS, LIMITS} from "../../tools/city-context-lab/fixture.mjs";

// City context lab: synthetic-only presentation. These checks keep it outside the four-step flow and free of domain formulas.
let count = 0;
function check(name, fn) {fn(); count++; console.log("PASS", name);}
const clone = () => structuredClone(fixture);

check("explicit synthetic district accepted", () => assert.equal(validateDistrict(clone()).geometry_source, "synthetic"));
for (const field of ["case_id", "input_hash", "core_version", "scenario_id"]) {
  check("reject case binding " + field, () => {const f = clone(); f[field] = "value"; assert.throws(() => validateDistrict(f));});
}
for (const [name, mutate] of [
  ["non-synthetic source", f => {f.geometry_source = "survey";}],
  ["unknown contract", f => {f.schema_version = "spatial-prototype-0.1";}],
  ["unknown units", f => {f.unit = "ft";}],
  ["inverted rectangle", f => {f.context[0].rect = [10, 10, 0, 0];}],
  ["non-finite height", f => {f.context[0].height = Infinity;}],
  ["height above limit", f => {f.scenarios[3].buildings[1].height = LIMITS.height + 1;}],
  ["coordinates beyond the local frame", f => {f.context[0].rect = [0, 0, LIMITS.coord + 1, 1];}],
  ["missing scenario", f => {f.scenarios.pop();}],
  ["reordered scenarios", f => {f.scenarios.reverse();}],
  ["scenario geometry outside the block", f => {f.scenarios[2].buildings[0].rect = [80, 0, 90, 10];}],
  ["duplicate context id", f => {f.context[1].id = f.context[0].id;}],
  ["scenario reuses a context id", f => {f.scenarios[0].buildings[0].id = f.context[0].id;}],
  ["oversized route", f => {f.routes.walk[0].points = Array(LIMITS.routePoints + 1).fill([0, 0]);}],
  ["instance budget", f => {f.context = Array.from({length: LIMITS.context + 1}, (_, i) => ({id: "x" + i, rect: [0, 0, 1, 1], height: 3}));}],
]) check("reject " + name, () => {const f = clone(); mutate(f); assert.throws(() => validateDistrict(f));});

check("scenario set is fixed and ordered", () => assert.deepEqual(fixture.scenarios.map(s => s.id), SCENARIO_IDS));
check("every scenario keeps notes and labels", () => assert.ok(fixture.scenarios.every(s => s.label && s.notes.length >= 2)));
const hash = await geometryHash(fixture), moved = clone();
moved.scenarios[3].buildings[1].height += 3;
const movedHash = await geometryHash(moved);
check("geometry change invalidates geometry hash", () => assert.notEqual(hash, movedHash));
const reordered = Object.fromEntries(Object.entries(fixture).reverse());
const reorderedHash = await geometryHash(reordered);
check("property order does not affect hash", () => assert.equal(hash, reorderedHash));
check("canonical finite guard", () => assert.throws(() => canonical({x: NaN})));

// Static estimate of the worst single render pass (every layer on, busiest scenario).
const boxes = fixture.context.length + Math.max(...fixture.scenarios.map(s => s.buildings.length));
const plates = 1 + fixture.blocks.length + fixture.roads.length + fixture.routes.refuge.length + Math.max(...fixture.scenarios.map(s => s.open.length));
const segments = [...fixture.routes.walk, ...fixture.routes.evac].reduce((n, r) => n + r.points.length - 1, 0);
check("estimated triangles stay under the prototype budget", () => assert.ok(boxes * 12 + plates * 2 + segments * 2 < 2000));

const root = fileURLToPath(new URL("../../", import.meta.url)), lab = resolve(root, "tools/city-context-lab");
const source = readFileSync(resolve(lab, "lab.mjs"), "utf8");
const html = readFileSync(resolve(lab, "index.html"), "utf8");
check("no storage, workflow or Core access", () => assert.ok(!/localStorage|sessionStorage|indexedDB|CaseBus|CaseStore|createCoreRuntime|\.recompute\(|\.activity|\.allocate\(/.test(source)));
check("no continuous animation loop", () => assert.ok(!/setAnimationLoop|setInterval/.test(source)));
check("no remote assets, textures or models", () => assert.ok(!/https?:\/\/|TextureLoader|GLTFLoader/.test(source + html)));
check("no dynamic shadows (ADR budget)", () => assert.ok(!/castShadow|receiveShadow|shadowMap/.test(source)));
check("no domain formulas or figures", () => assert.ok(!/容積率|獎勵率|共同負擔|共負|投報|坪效|分回|允建|IRR|報酬率/.test(source)));
check("page carries the synthetic label and no Core runtime", () => {
  assert.match(html, /Synthetic \/ Demo Geometry · 未綁定案件/);
  assert.ok(!/core-runtime/.test(html));
});
check("CSP pins the import map and blocks remote connections", () => {
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /connect-src 'self'/);
  assert.ok(!/unsafe-eval|unsafe-inline|https?:/.test(csp));
});
check("lab source below 96 KiB", () => assert.ok(readdirSync(lab).reduce((n, f) => n + statSync(resolve(lab, f)).size, 0) < 98304));
const prod = readdirSync(resolve(root, "apps/web")).filter(f => /\.(js|html)$/.test(f)).map(f => readFileSync(resolve(root, "apps/web", f), "utf8")).join("\n");
check("four-step pages do not reference the lab yet", () => assert.ok(!/city-context-lab/.test(prod)));
check("fallback keeps the data table", () => assert.ok(source.includes("webglcontextlost") && source.includes("fallback(") && html.includes("scenario-rows")));

console.log(`CITY CONTEXT LAB HEADLESS: ${count} passed`);
