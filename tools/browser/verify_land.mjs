import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import assert from "node:assert/strict";

// Taiwan land map + ask box in a real browser. Government and OpenStreetMap answers are synthetic fixtures: CI must not depend on (or load) public services.
const root = fileURLToPath(new URL("../../", import.meta.url)),
  artifacts = resolve(root, "tools/browser/artifacts");
mkdirSync(artifacts, { recursive: true });
const port = 8790 + Math.floor(Math.random() * 150),
  origin = "http://127.0.0.1:" + port;
const server = spawn(
  process.env.PYTHON || "python",
  ["-u", resolve(root, "tools/serve_web.py"), "--port", String(port)],
  { stdio: ["ignore", "pipe", "ignore"] },
);
await new Promise((ok, no) => {
  server.stdout.once("data", ok);
  server.once("exit", () => no(new Error("preview server did not start")));
});
let browser,
  passed = 0;
const check = (value, label) => {
  assert.ok(value, label);
  passed++;
  console.log("PASS", label);
};

function tile(rgba) {
  const n = 256,
    raw = Buffer.alloc((n * 4 + 1) * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) raw.set(rgba, y * (n * 4 + 1) + 1 + x * 4);
  const chunk = (type, data) => {
    const size = Buffer.alloc(4),
      body = Buffer.concat([Buffer.from(type), data]),
      crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([size, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(n, 0);
  head.writeUInt32BE(n, 4);
  head[8] = 8;
  head[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const cors = { "access-control-allow-origin": "*" },
  FLAT = tile([128, 40, 0, 255]),
  RED = tile([200, 60, 40, 255]);
async function visit({ viewport = { width: 1440, height: 900 }, down = [], seed } = {}) {
  const context = await browser.newContext({ viewport }),
    page = await context.newPage(),
    out = [],
    errors = [];
  if (seed) await context.addInitScript(seed);
  const answers = {
    "wmts.nlsc.gov.tw": (r) => r.fulfill({ headers: cors, contentType: "image/png", body: RED }),
    "s3.amazonaws.com": (r) => r.fulfill({ headers: cors, contentType: "image/png", body: FLAT }),
    "api.nlsc.gov.tw": (r) =>
      r.request().url().includes("LandUse")
        ? r.fulfill({
            headers: cors,
            contentType: "application/xml",
            body: "<root><ITEM><LYEAR>2023</LYEAR><LMONTH>10</LMONTH><Lname_C1>建築利用土地</Lname_C1><NAME>&lt;i&gt;合成用途&lt;/i&gt;</NAME></ITEM></root>",
          })
        : r.fulfill({
            headers: cors,
            contentType: "text/xml",
            body: "<townVillageItem><ctyName>臺北市</ctyName><townName>大安區</townName><officeName>測試所</officeName><sectCode>0000</sectCode><sectName>&lt;b&gt;合成段&lt;/b&gt;</sectName></townVillageItem>",
          }),
    "tiles.openfreemap.org": (r) =>
      r.request().url().endsWith("/planet")
        ? r.fulfill({
            headers: cors,
            contentType: "application/json",
            body: JSON.stringify({
              tilejson: "3.0.0",
              tiles: ["https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf"],
              minzoom: 0,
              maxzoom: 14,
            }),
          })
        : r.fulfill({ status: 204, headers: cors }),
    "earthquake.usgs.gov": (r) =>
      r.fulfill({
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify({
          features: [
            { properties: { mag: 4.6, time: Date.now() - 864e5 }, geometry: { coordinates: [121.6, 23.9, 22] } },
            { properties: { mag: 5.8, time: Date.now() - 9 * 864e5 }, geometry: { coordinates: [122.4, 24.4, 35] } },
          ],
        }),
      }),
    "nominatim.openstreetmap.org": (r) =>
      r.fulfill({
        headers: cors,
        contentType: "application/json",
        body: decodeURIComponent(r.request().url()).endsWith("號")
          ? "[]"
          : JSON.stringify([
              { display_name: "合成路, 大安區", lon: "121.5434", lat: "25.0330" },
              { display_name: "<i>另一條</i>", lon: "121.55", lat: "25.04" },
            ]),
      }),
  };
  await context.route(/^https:\/\//, (r) => {
    const u = new URL(r.request().url());
    out.push({ url: u.href, body: r.request().postData(), frame: r.request().frame().url() });
    return answers[u.hostname] && !down.includes(u.hostname) ? answers[u.hostname](r) : r.abort();
  });
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error("PAGE ERROR", e.message);
  });
  await page.goto(origin + "/index.html");
  const map = (fn) =>
    page.evaluate(
      (src) => (0, eval)("(" + src + ")")(document.getElementById("map-frame").contentWindow.landDiagnostics()),
      fn.toString(),
    );
  const until = (fn) =>
    page.waitForFunction(
      (src) => {
        try {
          return (0, eval)("(" + src + ")")(document.getElementById("map-frame").contentWindow.landDiagnostics());
        } catch (e) {
          return false;
        }
      },
      fn.toString(),
      { timeout: 45000 },
    );
  const ask = async (q) => {
    await page.locator("#ask-input").fill(q);
    await page.locator("#ask-input").press("Enter");
  };
  const answered = () =>
    page.waitForFunction(
      () => document.getElementById("dev-say") && !/計算中/.test(document.getElementById("dev-say").textContent),
      null,
      { timeout: 120000 },
    );
  const said = () => page.locator("#ask-out").innerText();
  await until((d) => d.ready);
  return { context, page, out, errors, map, until, ask, answered, said };
}
try {
  browser = await chromium.launch({
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
  });
  // The two visits share nothing, so they run side by side.
  await Promise.all([desktop(), offlinePhone()]);
  console.log("LAND BROWSER: " + passed + " passed");
} finally {
  await browser?.close();
  server.kill();
}

async function desktop() {
  const v = await visit(),
    { page } = v;
  check(
    await v.map((d) => d.zoom < 9 && d.centre[0] > 119 && d.centre[0] < 122.5 && d.centre[1] > 22 && d.centre[1] < 25),
    "the map opens on all of Taiwan",
  );
  check(
    (await page.locator("#sec-place h1").innerText()) === "全台灣" &&
      (await page.locator("[data-layer]").count()) === 12,
    "one card: the place, official layers and price maps",
  );

  await v.ask("台北市大安區 土壤液化");
  await v.until(
    (d) =>
      !d.moving &&
      d.zoom > 11 &&
      d.town === "63000030" &&
      d.layers.includes("nlsc-SoilLiquefaction") &&
      d.status.SoilLiquefaction === "ok",
  );
  check(
    (await page.locator("#sec-place h1").innerText()) === "台北市大安區",
    "a question moves the map and names the place",
  );
  check(
    (await v.said()).includes("不能當個案的工程依據") && (await page.locator("#lyr-on").innerText()).includes("已顯示"),
    "the layer is on, with its limits stated",
  );
  check(
    v.out.some((r) => /\/wmts\/SoilLiquefaction\/default\/GoogleMapsCompatible\/\d+\/\d+\/\d+$/.test(r.url)),
    "tiles come from the National Land Surveying and Mapping Center",
  );
  check(
    (await page.locator(".gov summary").innerText()).includes("台北市的官方系統"),
    "official systems follow the county",
  );
  await v.ask("關掉土壤液化");
  await v.until((d) => !d.layers.includes("nlsc-SoilLiquefaction"));
  check(
    (await page.locator('[data-layer="SoilLiquefaction"]').getAttribute("aria-pressed")) === "false",
    "the same layer can be turned off by asking",
  );
  await page.locator('[data-layer="PHOTO2"]').click();
  await page.locator('[data-layer="EMAP"]').click();
  await v.until((d) => d.layers.includes("nlsc-EMAP") && !d.layers.includes("nlsc-PHOTO2"));
  check(true, "one base map at a time");
  await page.locator('[data-layer="EMAP"]').click();

  await v.ask("新北市 預售房價 排行");
  await v.until((d) => !d.moving && d.status.priceNew === "ok");
  const rank = await page
    .locator("#ask-out tbody tr")
    .evaluateAll((rs) => rs.map((r) => [r.cells[0].textContent, Number(r.cells[1].textContent)]));
  check(
    rank.length === 10 &&
      rank.every((x, i) => !i || x[1] <= rank[i - 1][1]) &&
      (await page.locator("#lyr-on .legend i").count()) === 6,
    "district prices are ranked and mapped with a legend",
  );
  await v.ask("成屋房價");
  await v.until((d) => d.status.priceOld === "ok" && !d.status.priceNew);
  check(true, "one price map at a time");
  await page.locator('[data-layer="priceOld"]').click();

  await v.ask("大安");
  check(
    (await v.said()).includes("有 2 個地方") && (await page.locator("#ask-out [data-ask]").count()) === 2,
    "ambiguous names are asked back, not guessed",
  );
  await page.locator("#ask-out [data-ask]").first().click();
  check((await v.said()).includes("已移到台北市大安區"), "choosing one continues the question");
  await v.ask("今天天氣如何");
  check(/看不懂/.test(await v.said()) && /不是 AI/.test(await v.said()), "an unknown question says so");

  await v.ask("基地 300 坪 容積率 225 房價 95 共負多少");
  await v.answered();
  const core = await page.evaluate(async () => {
    const m = await HomeWork.run({});
    return {
      ratio: PMWorkflow.percent(m.result.shared_cost_ratio),
      site: HomeWork.form().基地面積,
      left: m.result.remaining_floor_area,
    };
  });
  check(
    core.site === 991.74 && (await page.locator("#dev-say").innerText()).includes(core.ratio),
    "conditions fill the form and the answer repeats the Core burden ratio (" + core.ratio + ")",
  );
  check((await page.locator("#f-容積率").inputValue()) === "225", "the form below shows the same conditions");
  await v.ask("房價跌 10%");
  await v.answered();
  const pair = await page.evaluate(async () => {
    const a = await HomeWork.run({}),
      b = await HomeWork.run({ 住宅單價: 85.5 });
    return [a, b].map((m) => Math.round(m.result.total_sales).toLocaleString("zh-TW"));
  });
  const table = await page.locator("#dev-say table").innerText();
  check(
    pair.every((t) => table.includes(t)) && (await page.locator("#f-住宅單價").inputValue()) === "95",
    "a market scenario compares two Core runs without touching the form",
  );
  if (core.left < 0) {
    await page.locator("#fit-floors").click();
    await page.waitForFunction(() => /已改成 \d+ 層/.test(document.getElementById("scn-out").textContent), null, {
      timeout: 60000,
    });
    check(
      await page.evaluate(async () => {
        const n = Number(HomeWork.form().地上樓層),
          a = await HomeWork.run({}),
          b = await HomeWork.run({ 地上樓層: n + 1 });
        return a.result.remaining_floor_area >= 0 && b.result.remaining_floor_area < 0;
      }),
      "the full-allowance height is the last one Core accepts",
    );
  }

  await page.locator("#ask").scrollIntoViewIfNeeded();
  await v.ask("25.0330, 121.5434");
  await v.until((d) => !d.moving && d.zoom > 16 && d.plan);
  await page.waitForFunction(() => /合成段/.test(document.getElementById("sec-place").textContent), null, {
    timeout: 20000,
  });
  check(
    (await page.locator("#sec-place").innerText()).includes("合成用途") &&
      (await page.locator("#sec-place").innerText()).includes("2023 年 10 月調查"),
    "surveyed land use is shown with its date",
  );
  check(
    /約 40 公尺/.test(await page.locator("#sec-place").innerText()),
    "ground height is read from the point itself, not from where the camera happens to be",
  );
  check(
    (await page.locator('#sec-place a[href^="https://maps.nlsc.gov.tw/go/121.543400/25.033000/18"]').count()) === 1 &&
      (await page
        .locator("#area-price")
        .innerText()
        .then((t) => t.includes("預售中位數") && t.includes("你的試算房價"))),
    "the place links to the official map and shows district prices beside the assumption",
  );
  check(
    (await page.locator("#sec-place b b,#sec-place b i").count()) === 0,
    "land office answers are shown as text, never as markup",
  );
  check((await v.map((d) => d.plan)).over === false, "the massing on the map follows the Core allowance");
  const pointCall = v.out.filter((r) => r.url.includes("TownVillagePointQuery")).pop();
  check(
    /\/TownVillagePointQuery\/121\.543400\/25\.033000\/4326$/.test(pointCall.url) && !pointCall.body,
    "only the coordinate is sent for a point lookup",
  );

  const box = await page.locator("#map-frame").boundingBox();
  await page.locator("#draw-site").click();
  await v.until((d) => d.drawing && !d.moving && d.pitch < 1);
  for (const p of [
    [121.543, 25.0326],
    [121.5438, 25.0326],
    [121.5438, 25.0333],
    [121.543, 25.0333],
  ]) {
    const at = await page.evaluate((q) => document.getElementById("map-frame").contentWindow.landProject(q), p);
    await page.mouse.click(box.x + at[0], box.y + at[1]);
    await page.waitForTimeout(350);
  }
  await v.until((d) => d.vertices === 4);
  await page.frameLocator("#map-frame").locator("#draw-done").click();
  await v.until((d) => !d.drawing && d.outline && d.outline.length === 4);
  const drawn = await page.evaluate(() => Number(HomeWork.form().基地面積));
  check(drawn > 5900 && drawn < 6600, "a drawn outline becomes the site area (" + drawn + " ㎡, about 81 × 77 m)");
  check(
    (await page.locator("#sec-place").innerText()).includes("不是地籍測量成果"),
    "the drawn area is labelled as a sketch",
  );

  await v.ask("示範路五段" + 7 + "號");
  check(
    !v.out.some((r) => r.url.includes("nominatim")) && (await v.said()).includes("會送到 OpenStreetMap"),
    "an address is not sent before the person agrees",
  );
  await page.locator("#allow-search").click();
  await page.waitForFunction(() => /門牌查不到/.test(document.getElementById("ask-out").textContent), null, {
    timeout: 20000,
  });
  check(
    (await page.locator("#ask-out i").count()) === 0 && v.out.filter((r) => r.url.includes("nominatim")).length === 2,
    "a missing house number falls back to the road and says so",
  );
  await v.ask("台北市大安區 策略摘要");
  await page.waitForFunction(() => document.querySelector("#sum-say table"), null, { timeout: 120000 });
  const brief = await v.said();
  check(
    ["位置", "行情", "試算", "還沒確認的事", "預售中位數", "共同負擔比"].every((w) => brief.includes(w)) &&
      /還沒對照官方資料/.test(brief) &&
      (await page.locator("#area-price").isHidden()),
    "one question gathers place, prices, Core figures and what is still unconfirmed",
  );
  const median = await page.evaluate(() => LAND_PRICES.towns["63000030"][0][0]);
  await page.locator("#sum-say [data-ask]").click();
  await v.answered();
  check(
    (await page.locator("#area-price").isVisible()) &&
      (await page.locator("#f-住宅單價").inputValue()) === String(median),
    "the district median can be put into the simulation",
  );
  await v.ask("近期地震");
  await page.waitForFunction(() => /規模 5\.8/.test(document.getElementById("ask-out").textContent), null, {
    timeout: 20000,
  });
  check((await v.said()).includes("2 起"), "recent earthquakes are summarised from the live catalogue");
  await page.screenshot({ path: resolve(artifacts, "land-desktop.png") });

  // MapLibre fetches vector tiles in a worker; some Playwright versions file worker requests under the top page.
  const stray = v.out
    .filter(
      (r) =>
        !r.frame.endsWith("/land-map.html") &&
        !/^https:\/\/tiles\.openfreemap\.org\/t\/\d+\/\d+\/\d+\.pbf$/.test(r.url),
    )
    .map((r) => r.url);
  assert.deepEqual(stray, []);
  check(true, "every outside request comes from the map sub-page");
  const site = await page.evaluate(() => HomeWork.form());
  check(
    v.out.every(
      (r) =>
        !r.body &&
        !decodeURIComponent(r.url).includes(site.案件名稱) &&
        !/991\.74|容積|房價/.test(decodeURIComponent(r.url)),
    ),
    "no case name, area or price leaves the browser",
  );
  const before = await v.map((d) => d.town);
  await page.evaluate(() =>
    window.postMessage({ type: "land-map-pick", point: [120.2, 23], town: "67000370", zoom: 15 }, location.origin),
  );
  await page.waitForTimeout(150);
  check((await v.map((d) => d.town)) === before, "messages that do not come from the map frame are ignored");
  await page.evaluate(() =>
    document
      .getElementById("map-frame")
      .contentWindow.postMessage(
        {
          type: "land-map-state",
          layers: [{ id: "../x", kind: "wmts" }],
          point: ["a", 1],
          plan: { site: -1, floors: [1] },
        },
        location.origin,
      ),
  );
  await v.until((d) => d.point === null && d.plan === null && !d.layers.some((l) => l.startsWith("nlsc-")));
  check(true, "malformed map input is dropped");

  await v.ask("25.0330, 121.5434");
  await v.until((d) => !d.moving && d.point);
  await page.waitForFunction(() => !document.getElementById("btn-go").disabled);
  await page.locator("#btn-go").click();
  await page.locator("#btn-go").click();
  await page.waitForURL("**/dashboard.html");
  check(
    await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem("uros.land.v1")),
        ids = Object.keys(d.cases);
      return (
        ids.length === 1 && ids[0] === localStorage.getItem("uros.active_case") && d.cases[ids[0]].point[0] === 121.5434
      );
    }),
    "saving a case remembers its place on this device",
  );
  await page.goto(origin + "/index.html");
  await v.until((d) => d.ready && !d.moving && d.zoom > 15);
  check(
    (await page.locator("#pm-resume").isVisible()) &&
      (await page.locator("#sec-place h1").innerText()).includes("大安區"),
    "a returning user starts at the case, on its site",
  );
  check(v.errors.length === 0, "no unhandled errors");
  await v.context.close();
}
async function offlinePhone() {
  const phone = await visit({
    viewport: { width: 390, height: 844 },
    down: ["wmts.nlsc.gov.tw", "api.nlsc.gov.tw", "earthquake.usgs.gov", "tiles.openfreemap.org", "s3.amazonaws.com"],
  });
  check(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the card fits a phone");
  check(
    await phone.page.locator("#ask-input").evaluate((n) => {
      const r = n.getBoundingClientRect();
      return r.height >= 44 && r.bottom <= innerHeight;
    }),
    "the ask box stays at the bottom of the phone screen",
  );
  await phone.ask("板橋區 土壤液化 近期地震");
  await phone.page.waitForFunction(
    () =>
      /現在取不到/.test(document.getElementById("lyr-on").textContent) &&
      /現在取不到/.test(document.getElementById("quake-say").textContent),
    null,
    { timeout: 30000 },
  );
  check(
    (await phone.page.locator("#sec-place h1").innerText()) === "新北市板橋區",
    "with every outside service down, places still work and layers say they are unavailable",
  );
  await phone.ask("24.9, 121.46");
  await phone.page.waitForFunction(() => /沒有回應/.test(document.getElementById("sec-place").textContent), null, {
    timeout: 20000,
  });
  check(
    (await phone.page.locator("#sec-place").innerText()).includes("取不到"),
    "a failed land office lookup is reported, not filled in",
  );
  await phone.page.screenshot({ path: resolve(artifacts, "land-mobile.png") });
  check(phone.errors.length === 0, "no unhandled errors while offline");
}
