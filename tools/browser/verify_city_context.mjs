import {chromium} from "playwright";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import assert from "node:assert/strict";
import {fixture, frameTriangles, BUDGET} from "../city-context-lab/fixture.mjs";

// Real-browser checks for the synthetic city context lab: per-frame budget, compare, layers, camera, touch, embed and fallbacks.
const root = fileURLToPath(new URL("../../", import.meta.url)), artifacts = resolve(root, "tools/browser/artifacts");
mkdirSync(artifacts, {recursive: true});
const server = spawn(process.env.PYTHON || "python", ["tools/serve_city_context_lab.py", "--port", "0"], {cwd: root, env: {...process.env, PYTHONUNBUFFERED: "1"}});
let browser, passed = 0, stderr = ""; server.stderr.on("data", x => {stderr += x;});
const origin = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => {server.kill(); reject(Error("Server timeout " + stderr));}, 15000);
  server.stdout.on("data", data => {const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/); if (match) {clearTimeout(timer); resolve(match[0]);}});
  server.once("exit", code => {clearTimeout(timer); reject(Error("Server exited " + code + stderr));});
});
function check(value, name) {assert.ok(value, name); passed++; console.log("PASS", name);}
const diag = page => page.evaluate(() => window.cityDiagnostics());
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Expected triangles for the last frame, straight from the fixture: shared layers once, plus every visible site.
const site = id => {const s = fixture.scenarios.find(x => x.id === id); return s.buildings.length * 12 + s.open.length * 2;};
const segments = lines => lines.reduce((n, r) => n + r.points.length - 1, 0);
const shared = layers => fixture.context.length * 12 + (1 + fixture.blocks.length + fixture.roads.length) * 2 +
  (layers.walk ? segments(fixture.routes.walk) * 2 : 0) + (layers.disaster ? (segments(fixture.routes.evac) + fixture.routes.refuge.length) * 2 : 0);
const expected = d => shared(d.layers) + d.passes.reduce((n, p) => n + site(p.scenario), 0);
const withinBudget = d => d.passes.length > 0 && d.calls > 0 && d.calls <= 12 && d.triangles > 0 && d.triangles < BUDGET.triangles;
async function open(context, {block, path = "/"} = {}) {
  const page = await context.newPage(), external = [], errors = [];
  context.on("request", req => {if (!req.url().startsWith(origin)) external.push(req.url());});
  await context.route("**/*", route => {
    const url = route.request().url();
    return url.startsWith(origin) && !(block && url.endsWith(block)) ? route.continue() : route.abort();
  });
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {localStorage.setItem("lab-sentinel", "unchanged");});
  const response = await page.goto(origin + path);
  return {page, external, errors, response};
}
const ready = page => page.waitForFunction(() => !!window.cityDiagnostics, {}, {timeout: 30000});
const painted = page => page.waitForFunction(() => {const p = cityPixelCheck(); return p.different > p.total * .025;}, {}, {timeout: 10000});
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH} : {})});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
  const {page, external, errors, response} = await open(context);
  await ready(page);
  const csp = response.headers()["content-security-policy"];
  check(csp.includes("connect-src 'self'") && csp.includes("frame-ancestors 'self'"), "same-origin CSP; only same-origin pages may frame the lab");
  check((await context.request.get(origin + "/dashboard.html")).status() === 404 && (await context.request.get(origin + "/runtime/")).status() === 404, "lab server serves no product or runtime paths");
  check((await page.locator(".label").innerText()).includes("Synthetic"), "synthetic label persistent");
  check(await page.locator("#geometry-hash").innerText() !== "—", "geometry hash present");
  await painted(page);
  check(true, "desktop WebGL canvas contains visible geometry");
  let d = await diag(page);
  check(withinBudget(d) && d.passes.length === 1 && d.pixelRatio <= 1.5, "default frame within the prototype budget");
  check(d.triangles === expected(d), "frame triangles match the fixture estimate");
  for (const s of fixture.scenarios) {
    await page.locator(`[data-scenario="${s.id}"]`).click();
    d = await diag(page);
    check(d.scenario === s.id && (await page.locator(`[data-scenario="${s.id}"]`).getAttribute("aria-pressed")) === "true" &&
      await page.locator("#object-list [data-object]").count() === s.buildings.length, "scenario " + s.id + " selectable with its object list");
  }
  check((await page.locator("#scenario-title").innerText()).includes("都更"), "inspector follows the scenario");

  // Compare mode: shared layers once, then one scissored site pass per side, all inside one frame budget.
  await page.locator("#compare").click(); await settle(page);
  d = await diag(page);
  check(d.compare && d.passes.length === 2 && d.passes[0].scenario === "now" && d.passes[1].scenario === "urban", "compare renders now | selected scenario");
  check(withinBudget(d) && d.triangles === expected(d), "compare frame within budget with shared layers drawn once");
  const before = await diag(page);
  await page.locator("#divider").focus();
  for (const key of ["ArrowRight", "ArrowUp"]) await page.keyboard.press(key);
  await settle(page); d = await diag(page);
  check(d.split > before.split && same(d.position, before.position) && same(d.target, before.target), "divider keys move the split, not the camera");
  await page.keyboard.press("Home");
  check(await page.locator("#divider").getAttribute("aria-valuenow") === "8", "Home moves the divider to its minimum");
  await page.keyboard.press("End");
  check(await page.locator("#divider").getAttribute("aria-valuenow") === "92", "End moves the divider to its maximum");
  const bar = await page.locator("#divider").boundingBox();
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2); await page.mouse.down();
  await page.mouse.move(bar.x - 400, bar.y + bar.height / 2, {steps: 6}); await page.mouse.up(); await settle(page);
  d = await diag(page);
  check(d.split < .8 && same(d.position, before.position), "dragging the divider moves the split only");

  // Coloured layers must read as their legend colours (white plate materials; no multiply to black).
  await page.locator("#layers > summary").click();
  for (const layer of ["zoning", "roads"]) await page.locator(`[data-layer="${layer}"]`).check();
  await page.locator("#compare").click(); await page.locator("#frame-district").click(); await page.locator("#top").click(); await settle(page);
  const park = await page.evaluate(() => cityPixelAt(-84, 0, 0)), road = await page.evaluate(() => cityPixelAt(-84, .02, -30));
  check(park[1] > 80 && park[1] > park[0] + 30, "zoning colours a park block green " + park);
  check(road[0] > 150 && road[0] > road[2] + 60, "road tiers colour the emergency road red " + road);
  for (const layer of ["walk", "disaster", "age"]) await page.locator(`[data-layer="${layer}"]`).check();
  await page.locator("#layers > summary").click();
  check(await page.locator("#legends .legend:visible").count() === 5, "a visible legend for every coloured layer");
  check((await page.locator("#age-legend").innerText()).includes("不是危老或老宅延壽的資格判定"), "age legend disclaims eligibility");
  await page.locator("#compare").click();
  let worst = 0;
  for (const id of ["renovate", "dangerous", "urban"]) {
    await page.locator(`[data-scenario="${id}"]`).click(); await settle(page);
    d = await diag(page);
    check(d.compare && d.passes[1].scenario === id && withinBudget(d) && d.triangles === expected(d), "all layers, compare now | " + id + ": " + d.calls + " calls, " + d.triangles + " triangles");
    worst = Math.max(worst, d.triangles);
  }
  check(worst === frameTriangles(fixture), "worst measured frame equals the fixture's static estimate");
  await page.locator("#compare").click(); await page.locator("#iso").click(); await settle(page);
  d = await diag(page);
  check(Object.values(d.layers).every(Boolean) && d.visibleLabels.length >= 3, "layer labels visible across the district");
  check(withinBudget(d) && d.triangles === expected(d), "single view with every layer within budget");

  // Camera, reset and selection.
  await page.locator("#reset").click(); await settle(page);
  const initial = await diag(page);
  check(!initial.compare && initial.scenario === "urban" && Object.entries(initial.layers).every(([k, v]) => v === (k === "labels")) &&
    initial.mode === "iso" && initial.zoom === 1 && initial.selected === null, "reset restores scenario, layers, compare, camera and selection");
  await page.locator("#top").click(); check((await diag(page)).mode === "top", "top camera");
  await page.locator("#zoom-in").click(); check((await diag(page)).zoom > 1, "zoom in");
  await page.locator("#zoom-out").click(); check(Math.abs((await diag(page)).zoom - 1) < 1e-9, "zoom out");
  await page.locator("#iso").click();
  const cb = await page.locator("canvas").boundingBox(), cx = cb.x + cb.width / 2, cy = cb.y + cb.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 90, cy + 20, {steps: 8}); await page.mouse.up();
  check(!same((await diag(page)).position, initial.position), "drag rotates the camera");
  await page.locator("#scene").focus(); const prePan = await diag(page); await page.keyboard.press("ArrowLeft");
  check(!same((await diag(page)).target, prePan.target), "arrow keys on the canvas pan the camera");
  await page.locator("#reset").click(); d = await diag(page);
  check(same(d.position, initial.position) && same(d.target, initial.target), "reset restores the camera");
  const tower = await page.evaluate(() => cityScreenPoint(9, 40, -2));
  await page.mouse.click(tower.x, tower.y); await settle(page);
  d = await diag(page);
  check(d.selected?.kind === "site" && d.selected.scenario === "urban" && fixture.scenarios[3].buildings[d.selected.index].id === "urban-tower", "click selects the synthetic tower");
  check((await page.locator("#object-scenario").innerText()).includes("都更") && await page.locator('[data-object="urban-tower"]').getAttribute("aria-pressed") === "true", "inspector and object list show the selection");
  await page.locator('[data-object="urban-podium"]').click();
  check((await diag(page)).selected?.index === 0 && await page.locator("#object-id").innerText() === "urban-podium", "object list selects without a pointer on the canvas");
  await page.locator("#top").click();
  const n1 = await page.evaluate(() => cityScreenPoint(-18, 45, -55));
  await page.mouse.click(n1.x, n1.y); d = await diag(page);
  check(d.selected?.kind === "context" && fixture.context[d.selected.index].id === "N1" && (await page.locator("#object-age").innerText()).includes("合成分組"), "context selection shows the synthetic age band");
  await page.locator("#reset").click();
  await page.screenshot({path: resolve(artifacts, "city-context-desktop.png"), fullPage: true});
  await page.mouse.move(0, 0); await page.waitForTimeout(250); const idle = await diag(page); await page.waitForTimeout(250);
  check((await diag(page)).renders === idle.renders, "idle viewer stops rendering");
  check(await page.evaluate(() => localStorage.length === 1 && localStorage.getItem("lab-sentinel") === "unchanged" && sessionStorage.length === 0), "case storage remains untouched");
  check(external.length === 0, "zero external browser requests");
  check(errors.length === 0, "no desktop page errors");
  await page.evaluate(() => document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
  await page.locator("#fallback").waitFor();
  check(await page.locator("#scene").isHidden() && await page.locator("#zoom-in").isDisabled(), "context loss shows the fallback and disables 3D tools");
  check(await page.locator("#context-rows tr").count() === fixture.context.length && await page.locator("#scenario-rows tr").count() > 0, "context loss keeps the data tables");

  // Mobile: pixels, overflow, targets and touch gestures through real touch events.
  const mobile = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
  const m = await open(mobile);
  await ready(m.page); await m.page.locator("canvas").scrollIntoViewIfNeeded(); await painted(m.page);
  check(true, "mobile canvas contains visible geometry");
  check(await m.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "mobile has no horizontal overflow");
  const small = await m.page.$$eval(".toolbar button, #layers > summary", els => els.filter(e => e.getClientRects().length).filter(e => {const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44;}).length);
  check(small === 0, "mobile touch targets at least 44 px");
  const cdp = await mobile.newCDPSession(m.page);
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", {type, touchPoints: points.map(([x, y], id) => ({x, y, id, radiusX: 3, radiusY: 3}))});
  const mb = await m.page.locator("canvas").boundingBox(), mx = mb.x + mb.width / 2, my = mb.y + mb.height / 2;
  let md = await diag(m.page);
  await touch("touchStart", [[mx, my]]); await touch("touchMove", [[mx + 50, my + 20]]); await touch("touchEnd", []);
  check(!same((await diag(m.page)).position, md.position), "one-finger rotate");
  md = await diag(m.page);
  await touch("touchStart", [[mx - 25, my], [mx + 25, my]]); await touch("touchMove", [[mx - 50, my], [mx + 50, my]]); await touch("touchEnd", []);
  check((await diag(m.page)).zoom !== md.zoom, "pinch zoom");
  md = await diag(m.page);
  await touch("touchStart", [[mx - 25, my], [mx + 25, my]]); await touch("touchMove", [[mx - 5, my + 20], [mx + 45, my + 20]]); await touch("touchEnd", []);
  check(!same((await diag(m.page)).target, md.target), "two-finger pan");
  await m.page.locator("#compare").tap(); await m.page.locator("canvas").scrollIntoViewIfNeeded();
  const dv = await m.page.locator("#divider").boundingBox();
  check(dv && dv.width >= 44, "mobile divider is a 44 px target");
  md = await diag(m.page);
  const dx = dv.x + dv.width / 2, dy = Math.min(dv.y + dv.height / 2, 800);
  await touch("touchStart", [[dx, dy]]); await touch("touchMove", [[dx - 50, dy]]); await touch("touchMove", [[dx - 100, dy]]); await touch("touchEnd", []);
  d = await diag(m.page);
  check(d.split < md.split && same(d.position, md.position), "touch drag on the divider moves the split, not the camera");
  await settle(m.page); d = await diag(m.page);
  check(withinBudget(d) && d.passes.length === 2, "mobile compare frame within budget");
  await m.page.screenshot({path: resolve(artifacts, "city-context-mobile.png"), fullPage: true});
  check(m.errors.length === 0 && m.external.length === 0, "mobile has no errors or external requests");

  // Embedded (the future ① iframe): inspector behind a toggle, synthetic caption kept.
  const embed = await browser.newContext({viewport: {width: 900, height: 520}});
  const e = await open(embed, {path: "/?embed=1"});
  await ready(e.page);
  check(await e.page.locator("#object-inspector").isHidden() && await e.page.locator("#inspect").isVisible(), "embed starts with the inspector behind a toggle");
  check((await e.page.locator(".caption").innerText()).includes("合成示意"), "embed keeps the synthetic caption");
  await e.page.locator("#inspect").click();
  check(await e.page.locator("#object-inspector").isVisible() && await e.page.locator("#inspect").getAttribute("aria-expanded") === "true", "inspect toggle opens the inspector");
  const tb = await e.page.locator(".toolbar").boundingBox(), ib = await e.page.locator("#object-inspector").boundingBox();
  const help = await e.page.locator("#interaction-help").boundingBox();
  check(ib.y >= tb.y + tb.height && ib.y + ib.height <= help.y, "embedded inspector sits between the toolbar and the help/caption");
  await e.page.locator("#close-inspector").focus(); await e.page.keyboard.press("Escape");
  check(await e.page.locator("#object-inspector").isHidden() && await e.page.evaluate(() => document.activeElement.id) === "inspect", "Escape closes the inspector and returns focus");
  check(e.errors.length === 0 && e.external.length === 0, "embed has no errors or external requests");

  // No WebGL at all: data panel, scenario notes and object list still work.
  const noGl = await browser.newContext({viewport: {width: 1200, height: 900}});
  await noGl.addInitScript(() => {const original = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...args) {return /webgl/i.test(type) ? null : original.call(this, type, ...args);};});
  const g = await open(noGl);
  await g.page.locator("#fallback").waitFor();
  check(await g.page.locator("#zoom-in").isDisabled() && await g.page.locator("#compare").isDisabled() && await g.page.locator("#layers").isHidden(), "WebGL unavailable disables 3D-only tools");
  await g.page.locator('[data-scenario="dangerous"]').click();
  check((await g.page.locator("#scenario-title").innerText()).includes("危老"), "scenario switching still updates the data panel");
  await g.page.locator('[data-object="weilao-P3"]').click();
  check(await g.page.locator("#object-id").innerText() === "weilao-P3" && (await g.page.locator("#object-height").innerText()).includes("28.8"), "fallback object list shows synthetic object data");
  check(await g.page.locator("#context-rows tr").count() === fixture.context.length, "fallback keeps the context table");
  check(g.errors.length === 0 && g.external.length === 0, "WebGL fallback has no errors or external requests");

  // Stage mode: the homepage frame previews a tower height through same-origin messages only.
  const stageCtx = await browser.newContext({viewport: {width: 1200, height: 800}});
  const sp = await open(stageCtx);
  await ready(sp.page);
  await sp.page.evaluate(() => {const f = document.createElement("iframe"); f.id = "stageFrame"; f.width = "900"; f.height = "600"; f.src = "/?embed=1&stage=1"; document.body.append(f);});
  const frame = await (await sp.page.waitForSelector("#stageFrame")).contentFrame();
  await frame.waitForFunction(() => !!window.cityDiagnostics, {}, {timeout: 30000});
  const post = msg => sp.page.evaluate(m => document.getElementById("stageFrame").contentWindow.postMessage(m, location.origin), msg);
  await post({type: "builder-stage", scenario: "urban", tower: {floors: 23, fit: 19, typH: 3.2}});
  await frame.waitForFunction(() => cityDiagnostics().urbanInstances === 4);
  await settle(frame); let fd = await diag(frame);
  check(fd.scenario === "urban" && fd.tower.floors === 23 && fd.tower.fit === 19, "stage frame applies the parent's tower preview");
  check(withinBudget(fd) && fd.triangles === expected(fd) + 12, "over-height preview adds one box and stays within budget");
  check(fd.visibleLabels.some(t => t.includes("88.3 m")), "preview label follows the previewed height");
  await frame.evaluate(() => window.postMessage({type: "builder-stage", tower: null}, "*"));
  await sp.page.waitForTimeout(150);
  check((await diag(frame)).urbanInstances === 4, "messages that do not come from the parent frame are ignored");
  await post({type: "builder-stage", tower: {floors: 23.5, fit: 19, typH: 3.2}});
  await frame.waitForFunction(() => cityDiagnostics().urbanInstances === 3);
  check((await diag(frame)).tower === null, "invalid tower input clears the preview instead of drawing it");
  await post({type: "builder-stage", tower: {floors: 17, fit: 19, typH: 3.2}});
  await frame.waitForFunction(() => cityDiagnostics().tower && cityDiagnostics().tower.floors === 17);
  check((await diag(frame)).urbanInstances === 3, "a feasible tower draws no over-height box");
  await sp.page.evaluate(() => window.postMessage({type: "builder-stage", tower: {floors: 23, fit: 19, typH: 3.2}}, location.origin));
  await sp.page.waitForTimeout(150);
  check((await diag(sp.page)).tower === null, "the standalone lab ignores stage messages");
  check(sp.errors.length === 0 && sp.external.length === 0, "stage mode has no errors or external requests");

  // Missing vendor file: fall back to the tables, never to a CDN.
  const broken = await browser.newContext({viewport: {width: 1200, height: 900}});
  const b = await open(broken, {block: "/three.module.min.js"});
  await b.page.waitForSelector("#fallback:not([hidden])", {timeout: 15000});
  check(await b.page.locator("#scenario-rows tr").count() > 0, "missing vendor falls back to the data table");
  check(b.external.length === 0, "fallback never reaches for a CDN");
  console.log(`CITY CONTEXT BROWSER: ${passed} passed`);
} finally {
  await browser?.close(); server.kill();
}
