import {chromium} from "playwright";
import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import assert from "node:assert/strict";

// Real-browser checks for the synthetic city context lab: render, budget, compare, layers, mobile and fallback.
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
async function open(context, block) {
  const page = await context.newPage(), external = [], errors = [];
  context.on("request", req => {if (!req.url().startsWith(origin)) external.push(req.url());});
  await context.route("**/*", route => {
    const url = route.request().url();
    return url.startsWith(origin) && !(block && url.endsWith(block)) ? route.continue() : route.abort();
  });
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {localStorage.setItem("lab-sentinel", "unchanged");});
  const response = await page.goto(origin + "/");
  return {page, external, errors, response};
}
try {
  browser = await chromium.launch({headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH} : {})});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
  const {page, external, errors, response} = await open(context);
  await page.waitForFunction(() => !!window.cityDiagnostics, {}, {timeout: 30000});
  const csp = response.headers()["content-security-policy"];
  check(csp.includes("connect-src 'self'") && csp.includes("frame-ancestors 'none'"), "same-origin CSP");
  check((await page.locator(".label").innerText()).includes("Synthetic"), "synthetic label persistent");
  check(await page.locator("#geometry-hash").innerText() !== "—", "geometry hash present");
  await page.waitForFunction(() => {const p = cityPixelCheck(); return p.different > p.total * .025;}, {}, {timeout: 10000});
  check(true, "desktop WebGL canvas contains visible geometry");
  let d = await diag(page);
  check(d.maxCalls <= 12 && d.maxTriangles < 2000 && d.pixelRatio <= 1.5, "default scene within the prototype budget");
  for (const id of ["now", "renovate", "dangerous", "urban"]) {
    await page.locator(`[data-scenario="${id}"]`).click();
    d = await diag(page);
    check(d.scenario === id && (await page.locator(`[data-scenario="${id}"]`).getAttribute("aria-pressed")) === "true", "scenario " + id + " selectable");
  }
  check((await page.locator("#scenario-title").innerText()).includes("都更"), "inspector follows the scenario");
  await page.locator("#compare").click();
  await page.waitForTimeout(200);
  d = await diag(page);
  check(d.compare && d.passes.length === 2 && d.passes[0].scenario === "now" && d.passes[1].scenario === "urban", "compare renders now | selected scenario");
  check(d.maxCalls <= 12 && d.maxTriangles < 2000, "each compare pass within budget");
  await page.locator("#divider").focus(); await page.keyboard.press("ArrowRight");
  check((await diag(page)).split > .5, "divider moves with the keyboard");
  await page.locator("#compare").click();
  await page.locator("#layers > summary").click();
  for (const layer of ["zoning", "roads", "walk", "disaster", "age"]) await page.locator(`[data-layer="${layer}"]`).check();
  await page.locator("#frame-district").click(); await page.waitForTimeout(200);
  d = await diag(page);
  check(Object.values(d.layers).every(Boolean), "all layers on");
  check(d.maxCalls <= 12 && d.maxTriangles < 2000, "all layers stay within budget");
  check(d.visibleLabels.length >= 3, "layer labels visible");
  await page.locator("#reset").click(); await page.waitForTimeout(200);
  const tower = await page.evaluate(() => cityScreenPoint(9, 40, -2));
  await page.mouse.click(tower.x, tower.y); await page.waitForTimeout(150);
  d = await diag(page);
  check(d.selected && d.selected.kind === "site" && d.selected.scenario === "urban", "click selects the synthetic tower");
  check((await page.locator("#object-scenario").innerText()).includes("都更"), "inspector shows the selected object");
  await page.screenshot({path: resolve(artifacts, "city-context-desktop.png"), fullPage: true});
  await page.mouse.move(0, 0); await page.waitForTimeout(250); const idle = await diag(page); await page.waitForTimeout(250);
  check((await diag(page)).renders === idle.renders, "idle viewer stops rendering");
  check(await page.evaluate(() => localStorage.length === 1 && localStorage.getItem("lab-sentinel") === "unchanged" && sessionStorage.length === 0), "case storage remains untouched");
  check(external.length === 0, "zero external browser requests");
  check(errors.length === 0, "no desktop page errors");

  const mobile = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
  const m = await open(mobile);
  await m.page.waitForFunction(() => !!window.cityDiagnostics, {}, {timeout: 30000});
  check(await m.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "mobile has no horizontal overflow");
  const small = await m.page.$$eval(".toolbar button, #layers > summary", els => els.filter(e => {const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44;}).length);
  check(small === 0, "mobile touch targets at least 44 px");
  await m.page.locator("#compare").click();
  const divider = await m.page.locator("#divider").boundingBox();
  check(divider && divider.width >= 44, "mobile divider is a 44 px target");
  check(m.errors.length === 0 && m.external.length === 0, "mobile has no errors or external requests");

  const broken = await browser.newContext({viewport: {width: 1200, height: 900}});
  const b = await open(broken, "/three.module.min.js");
  await b.page.waitForSelector("#fallback:not([hidden])", {timeout: 15000});
  check(await b.page.locator("#scenario-rows tr").count() > 0, "missing vendor falls back to the data table");
  check(b.external.length === 0, "fallback never reaches for a CDN");
  console.log(`CITY CONTEXT BROWSER: ${passed} passed`);
} finally {
  await browser?.close(); server.kill();
}
