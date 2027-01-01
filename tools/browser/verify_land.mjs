import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import assert from "node:assert/strict";

// Taiwan land map + ask box in a real browser. Government and OpenStreetMap answers are synthetic fixtures: CI must not depend on (or load) public services.
const root = fileURLToPath(new URL("../../", import.meta.url)),
  artifacts = resolve(root, "tools/browser/artifacts"),
  ROADS = createRequire(import.meta.url)(resolve(root, "apps/web/land-road-prices.js"));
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
const browsers = [];
let passed = 0;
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
  RED = tile([200, 60, 40, 255]),
  CLEAR = tile([0, 0, 0, 0]);
// 第三輪測試人員回報的問題（審查文件 E46–E58）。
async function thirdReview() {
  const v = await visit({ sample: false }),
    { page } = v,
    heads = () => page.locator("#heads-up").innerText(),
    settled = () => page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 }),
    ask = async (text) => {
      await v.ask(text);
      await page.waitForFunction((t) => document.getElementById("ask-out").textContent.includes(t), text, { timeout: 30000 });
      return v.said();
    };
  await ask("23.97531, 120.95454");
  await ask("基地 300 坪 容積率 300 房價 95 20 戶");
  await settled();
  check((await heads()) === "", "numbers typed for this site raise no warning about another site");
  await ask("25.02934, 121.53996");
  await page.waitForFunction(() => /你換了地點/.test(document.getElementById("heads-up").textContent), null, { timeout: 30000 });
  check(/還是上一個地方的/.test(await heads()), "moving to another site says which numbers belong to the last one");
  await page.locator('#heads-up [data-heads="keep"]').click();
  check(!/你換了地點/.test(await heads()), "the person can say the numbers still apply");
  const over = (await heads()).match(/建蔽率用 50%，比「[^」]+」的上限 (\d+)% 高/);
  check(over, "a building coverage above the zone's limit is pointed out");
  await page.locator('#heads-up [data-heads="建蔽率"]').click();
  await page.waitForFunction((n) => HomeWork.latest() && Number(HomeWork.form().建蔽率) === n, Number(over[1]), { timeout: 30000 });
  check(!/建蔽率用/.test(await heads()), "one click applies the limit, and the warning goes away");

  await v.ask("利息算多少");
  await page.waitForFunction(() => /貸款利息 [\d,]+ 萬/.test(document.querySelector("#ask-out .faq-core").textContent), null, { timeout: 60000 });
  check(/年利率/.test(await v.said()) && /不是銀行核定/.test(await v.said()), "a loan question shows the loan terms this case used");
  check(/營業稅/.test(await ask("營業稅怎麼算")), "a tax question is answered with the tax rule");
  check((await ask("哈囉在嗎")).includes("哈囉在嗎"), "a question it cannot read is quoted back");
  check(/還沒有存/.test(await ask("存成案件")), "asking to save does not pretend that it saved");

  await page.locator("#case-name").fill("測試案");
  await page.locator("#btn-go:not([disabled])").click();
  await page.waitForURL("**/dashboard.html");
  await page.evaluate(() => {
    const store = CaseBus.readStore(), rec = store.projects[CaseBus.activePid()];
    rec.roster = [{ 土地所有權人: "合成甲" }];
    rec.wf.tasks = [{ task_id: "t1", title: "再拜訪合成甲", status: "todo", owner_role: "整合人" }];
    rec.snap.core_version = "0.9.0";
    CaseBus.replace(rec.pid, rec);
  });
  await page.goto(origin + "/meeting.html");
  await page.waitForFunction(() => /合成甲/.test(document.getElementById("meeting-case").textContent));
  check(/年利率/.test(await page.locator("#meeting-inputs").innerText()), "the meeting brief lists the loan terms");
  await page.locator("#meeting-mask").check();
  const masked = await page.locator("#meeting-case").innerText();
  check(!masked.includes("合成甲") && masked.includes("地主 1 號"), "names can be hidden before printing");

  await page.goto(origin + "/index.html#entry");
  await v.until((d) => d.ready);
  await settled();
  check(/計算核心 0\.9\.0 算的.*當時投報率/.test(await page.locator("body").innerText()), "a case from an older Core says so, with the return it had then");
  await page.evaluate(() => localStorage.clear());
  await page.locator("#btn-go:not([disabled])").click();
  check(/已經被刪除/.test(await page.locator("#start-title").innerText()), "a case deleted in another tab is not silently written back");
  check(v.errors.length === 0, "no unhandled errors in the third review");
}

async function visit({ viewport = { width: 1440, height: 900 }, down = [], seed, sample = true, touch = false, paint = {} } = {}) {
  // 每組用自己的瀏覽器：同一個瀏覽器的 3D 頁面共用一個繪圖程序，會互相排隊，慢的主機上一次點擊等過 30 秒。
  const browser = await chromium.launch({
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}),
  });
  browsers.push(browser);
  const context = await browser.newContext({ viewport, hasTouch: touch }),
    page = await context.newPage(),
    out = [],
    errors = [];
  if (seed) await context.addInitScript(seed);
  const answers = {
    // 點查時會讀非都市土地的兩張圖。沒指定就是透明，代表那一點不是非都市土地。
    "wmts.nlsc.gov.tw": (r) => {
      const layer = (r.request().url().match(/nURBAN[12](?=.*\/19\/)/) || [])[0];
      return r.fulfill({ headers: cors, contentType: "image/png", body: layer ? paint[layer] || CLEAR : RED });
    },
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
            body:
              "<townVillageItem><ctyName>臺北市</ctyName><townName>大安區</townName><officeName>測試所</officeName>" +
              "<sectCode>0000</sectCode><sectName>&lt;b&gt;合成段&lt;/b&gt;</sectName></townVillageItem>",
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
              { display_name: "合成路, 和合里, 大安區", lon: "121.5434", lat: "25.0330" },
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
  // The page's own policy forbids eval while polling, so each snapshot of the map is judged here instead.
  const state = () =>
    page.evaluate(() => {
      try {
        return document.getElementById("map-frame").contentWindow.landDiagnostics();
      } catch (e) {
        return null; // the map is still loading
      }
    });
  const map = async (fn) => fn(await state());
  const until = async (fn) => {
    for (const end = Date.now() + 45000; ; await page.waitForTimeout(100)) {
      const d = await state();
      if (d && fn(d)) return;
      if (Date.now() > end) throw new Error("map never reached: " + fn + " " + JSON.stringify(d).slice(0, 400));
    }
  };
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
  // 沒有顯示卡的主機用軟體畫第一張 3D 地圖，三頁同時開要十秒以上，期間點什麼都要排隊。
  // 連續兩次都能在半秒內畫好一格，才算畫完，再開始點擊。
  for (let quick = 0, end = Date.now() + 90000; quick < 2 && Date.now() < end; ) {
    const start = Date.now();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    quick = Date.now() - start < 500 ? quick + 1 : 0;
  }
  // 進站是空白的。要驗證計算的各組，先用頁面自己的「範例數字」填滿。
  if (sample) await page.locator("#btn-sample").click();
  return { context, page, out, errors, map, until, ask, answered, said };
}
try {
  const groups = { desktop, offlinePhone, riskDrill, savedCase, consentRoute, siteQuestions, marketScenario, expertReview, caseFiles,
    outline, touchOutline, secondReview, simulatedPrice, jointAndCosts, ruleStatus, thirdReview };
  const only = process.argv.slice(2); // 本機只想重跑幾組時，把組名接在後面
  for (const name of only) await groups[name]();
  // 各組互不影響，可以同時跑。但每組都開一個 3D 頁面，六組一起跑時 CI 主機曾經忙到有一頁 30 秒內沒載完，所以分批。
  const batches = [
    [desktop, offlinePhone, riskDrill],
    [savedCase, consentRoute, siteQuestions],
    [marketScenario, expertReview, caseFiles],
    [outline, touchOutline],
    [secondReview, simulatedPrice, thirdReview],
    [jointAndCosts, ruleStatus],
  ];
  assert.deepEqual(new Set(batches.flat()), new Set(Object.values(groups)), "每一組都要排進批次，不然自動檢查不會跑到");
  if (!only.length) for (const batch of batches) await Promise.all(batch.map((run) => run()));
  console.log("LAND BROWSER: " + passed + " passed");
} finally {
  await Promise.all(browsers.map((b) => b.close()));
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
  await page.locator(".lyrs > summary").click();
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
  // 起始縮放是給窄基地看的；這塊 81 × 77 公尺，先縮小一級，角落才不會被下面的工具列蓋住。
  const near = await v.map((d) => d.zoom);
  await page.frameLocator("#map-frame").locator("#zoom-out").click();
  await v.until((d) => !d.moving && d.zoom <= near - 0.9);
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
  check(
    (await page.evaluate(() => Number(HomeWork.form().基地面積))) === 991.74 && (await v.said()).includes("你原本填的是 992 ㎡"),
    "an area typed by hand is not overwritten by a sketch",
  );
  await page.locator("#use-drawn").click();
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
      /還沒對過官方文件/.test(brief) && /項待確認/.test(brief) &&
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
    document.getElementById("map-frame").contentWindow.postMessage(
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
  await page.waitForURL("**/dashboard.html");
  check(
    await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem("uros.land.v1")),
        ids = Object.keys(d.cases);
      return (
        ids.length === 1 && ids[0] === CaseBus.activePid() && d.cases[ids[0]].point[0] === 121.5434
      );
    }),
    "saving a case remembers its place on this device",
  );
  await page.goto(origin + "/index.html#entry");
  await v.until((d) => d.ready && !d.moving && d.zoom > 15);
  check(
    (await page.locator("#sec-place h1").innerText()).includes("大安區") &&
      (await page.locator("#btn-go").innerText()).includes("更新案件"),
    "editing a saved case starts on its own site",
  );
  await page.goto(origin + "/index.html");
  await v.until((d) => d.ready && !d.moving);
  check(
    (await v.map((d) => d.zoom < 9 && d.cases === 0 && !d.point)) &&
      (await page.locator("#sec-place h1").innerText()) === "全台灣" &&
      (await page.locator("#f-基地面積").inputValue()) === "",
    "the homepage itself always starts blank, with no earlier case on the map",
  );
  await v.ask("我的案件");
  await v.until((d) => d.cases === 1);
  check((await v.said()).includes("存有 1 件案件"), "saved cases are pinned on the map only when asked for");
  check(v.errors.length === 0, "no unhandled errors");
  await v.context.browser().close();
}
// 2026-12-26 實地試玩找到的問題：一句話裡同時有門牌、行情、面積、容積率，以前只回答門牌。
async function siteQuestions() {
  const v = await visit(),
    { page } = v;
  const median = await page.evaluate(() => LAND_PRICES.towns["63000030"][0][0].toFixed(1));
  await page.waitForFunction(() => HomeWork.latest(), null, { timeout: 120000 });
  check(
    /基地面積、容積率、住宅單價、戶數是範例數字，不是你的基地/.test(await page.locator("#premises").innerText()),
    "sample numbers are labelled as samples beside the result",
  );
  await v.ask("台北市大安區 房價");
  check(
    (await v.said()).includes(median + " 萬／坪") && !(await v.said()).includes("全市的統計"),
    "a named district is answered with its own prices, not the city's",
  );

  await v.ask("台北市信議區示範里合成路二段" + 7 + "號 行情 基地 500 平方公尺 容積率 建蔽率");
  await v.answered();
  const first = await v.said();
  check(
    ["沒有「信議區」，改用「信義區」", "會送到 OpenStreetMap", "預售中位數", "在地圖上點出這塊地", "基地 500 ㎡"].every(
      (w) => first.includes(w),
    ),
    "one sentence keeps every answer: the correction, prices, ratios and conditions",
  );
  await page.locator("#allow-search").click();
  await page.waitForFunction(() => /你寫的是示範里/.test(document.getElementById("ask-out").textContent), null, {
    timeout: 20000,
  });
  const second = await v.said();
  check(
    second.includes("和合里") && second.includes("預售中位數") && second.includes("允建容積"),
    "a village that does not match the road is pointed out, and the other answers stay",
  );
  const sent = v.out.filter((r) => r.url.includes("nominatim")).map((r) => decodeURIComponent(r.url));
  check(sent.length === 2 && sent.every((u) => !/示範里|500/.test(u)), "only the address is sent, without the village");
  check(
    (await page.locator("#sec-place h1").innerText()) === "台北市信義區合成路二段",
    "when only the road is found, the place is named after the road, not the house number",
  );
  check(
    (await page.locator("#sec-place").innerText()).includes("點出位置後判斷") &&
      (await page.evaluate(() => typeof LAND_ZONES)) === "undefined",
    "a road is not enough to name a zone, and the zoning file is not downloaded for it",
  );

  await v.ask("25.02934, 121.53996");
  await page.waitForFunction(() => /第三種住宅區/.test(document.getElementById("sec-place").textContent), null, {
    timeout: 20000,
  });
  await v.ask("容積率 建蔽率");
  const zone = await page.locator("#area-say").innerText();
  check(
    zone.includes("「第三種住宅區」的上限") && zone.includes("建蔽率 45% 容積率 225%") && zone.includes("分區證明為準"),
    "an exact point in Taipei is given its own zone and limits",
  );

  const [road, rows] = Object.entries(ROADS.towns["63000030"])[0];
  await v.ask("台北市大安區" + road + " 行情");
  await page.waitForFunction((name) => document.getElementById("area-say").innerText.includes(name), road);
  check(
    (await page.locator("#area-say").innerText()).includes((rows[0] || rows[1])[0].toFixed(1)),
    "a road has its own prices",
  );

  await page.locator('#area-say [data-ask^="房價"]').first().click();
  await v.answered();
  check(
    (await page.locator("#premises").innerText()).includes("北市大安區" + road + (rows[0] ? "預售" : "成屋") + "中位數"),
    "a price taken from a road's median says which road it came from",
  );
  await page.locator("#f-住宅單價").evaluate((n) => {
    for (let d = n; d; d = d.parentElement) if (d.tagName === "DETAILS") d.open = true;
  });
  await page.locator("#f-住宅單價").fill("88");
  await page.waitForFunction(() => !/帶進來的/.test(document.getElementById("premises").textContent), null, { timeout: 60000 });
  check(true, "typing another price drops the old source");

  await v.ask("桃園市桃園區 容積率 建蔽率");
  check(/是預設值，不是這塊地的資料/.test(await v.said()), "assumed ratios are never shown as the site's own");
  await page.locator("#area-say details summary").first().click();
  await page.locator('#area-say [data-ask*="容積率 200%"]').first().click();
  await v.answered();
  check(
    (await page.locator("#f-容積率").inputValue()) === "200" && (await page.locator("#f-建蔽率").inputValue()) === "60",
    "an official limit can be put into the simulation",
  );
  check(!(await v.said()).includes("超出允建容積"), "floors nobody set follow the new limit");
  await v.ask("蓋 30 層");
  await v.answered();
  const over = await v.said();
  check(
    over.indexOf("超出允建容積") >= 0 && over.indexOf("超出允建容積") < over.indexOf("全案投報率"),
    "too many floors is said first",
  );
  await page.locator("#ask-out [data-fit]").click();
  await page.waitForFunction(() => /已改成/.test(document.getElementById("ask-out").textContent), null, {
    timeout: 120000,
  });
  await v.answered();
  check(
    !/超出允建容積 /.test(await page.locator("#dev-say").innerText()),
    "fitting the floors clears the warning in place",
  );

  await v.ask("獎勵 80%");
  await v.answered();
  check((await v.said()).includes("第 65 條"), "a bonus above the statutory cap is flagged by Core");
  await v.ask("獎勵 50% 蓋 30 層");
  await v.answered();
  await v.ask("最大風險是什麼");
  await page.locator("#drill-fit").waitFor({ timeout: 120000 });
  check(
    (await page.locator("#drill .drill-choice .neg").count()) === 0,
    "a design already over the limit is flagged once",
  );
  await page.locator("#drill-fit").click();
  await page.waitForFunction(() => !document.getElementById("drill-fit"), null, { timeout: 120000 });
  check((await page.locator("#drill .drill-choice").count()) > 0, "fixing the floors keeps the same round going");
  check(v.errors.length === 0, "no unhandled errors in the site questions");
  await v.context.browser().close();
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
  await phone.page.locator("#draw-site").click();
  await phone.until((d) => d.drawing && !d.moving && d.zoom >= 16 && d.status.PHOTO2 === "failed");
  check(
    /空照圖現在取不到/.test(await phone.page.frameLocator("#map-frame").locator("#draw-hint").innerText()) && (await phone.map((d) => d.roads)),
    "when the aerial photo cannot be loaded, drawing says so and the streets stay visible",
  );
  await phone.page.frameLocator("#map-frame").locator("#draw-cancel").click();
  await phone.page.screenshot({ path: resolve(artifacts, "land-mobile.png") });
  check(phone.errors.length === 0, "no unhandled errors while offline");
  await phone.context.browser().close();
}

// Consent route: Article 37 depends on how the area was designated; the choice must follow the case.
async function consentRoute() {
  const v = await visit({ viewport: { width: 390, height: 844 } }),
    { page } = v;
  const says = (text) =>
    page.waitForFunction((t) => document.getElementById("consent-need").textContent.includes(t), text, {
      timeout: 60000,
    });
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  check(
    await page
      .locator("#q-basic .hint")
      .first()
      .evaluate((n) => getComputedStyle(n).position === "static"),
    "field hints sit under their labels, not behind the ask box",
  );
  await page.locator("details.adv > summary").click();
  await says("30 戶要超過五分之四，最少 25 戶同意");
  const before = await page.evaluate(() => HomeWork.latest().input_hash);
  await page.selectOption("#f-consent_route", "renewal_area");
  await says("30 戶要超過四分之三，最少 23 戶同意");
  check(
    before === (await page.evaluate(() => HomeWork.latest().input_hash)),
    "the consent route changes the headcount, not the financial inputs",
  );
  await page.locator('[data-val="danger_building"]').click();
  await says("30 戶要全體同意");
  check(await page.locator("#f-consent_route").isDisabled(), "a dangerous-building case has no route to choose");
  check(
    /危老重建(?:最晚要在民國 116 年 5 月 31 日前提出申請|的申請期限（民國 116 年 5 月 31 日）已經過了)/.test(
      await page.locator("#premises").innerText(),
    ),
    "a dangerous-building trial says when the application window closes",
  );
  await page.locator('[data-val="urban_renewal"]').click();
  await says("最少 23 戶同意");

  check(
    await page.evaluate(async () => {
      const n = Number(document.getElementById("f-地上樓層").value),
        next = await HomeWork.run({ 地上樓層: n + 1 });
      return HomeWork.latest().result.remaining_floor_area >= 0 && next.result.remaining_floor_area < 0;
    }),
    "an untouched floor count is the last one Core accepts",
  );
  const filing = await page.locator("#review-cost").innerText();
  check(
    /送審口徑的共同負擔比：[\d.]+%（比上面[高低] [\d.]+ 個百分點）/.test(filing),
    "the filing basis is shown beside the trial result with the gap Core reports",
  );
  await v.ask("同意要幾戶");
  await page.waitForFunction(() => /最少 23 戶同意/.test(document.getElementById("consent-say").textContent), null, {
    timeout: 60000,
  });
  check(true, "the ask box answers the headcount question from Core");
  await v.ask("防災都更");
  await page.locator("[data-disaster]").click();
  await says("30 戶要超過十分之八，最少 25 戶同意");
  check(
    (await page.locator("#f-獎勵率").inputValue()) === "50" && (await page.locator("#f-地上樓層").inputValue()) === "10",
    "the disaster programme sets the 1.5x volume and Core refits the floors",
  );
  await page.selectOption("#f-consent_route", "renewal_area");
  await says("最少 23 戶同意");
  check(
    (await page.locator("#f-獎勵率").inputValue()) === "30" && /獎勵率改回 30%/.test(await page.locator("#premises").innerText()),
    "leaving the disaster programme puts the earlier bonus back and says so",
  );

  const rate = () => page.evaluate(() => HomeWork.latest().result.return_rate);
  const full = await rate();
  await page.locator("#f-地上樓層").fill("3");
  await page.waitForFunction(
    () => /2,670 ㎡ 容積沒有畫進樓層/.test(document.getElementById("premises").textContent),
    null,
    {
      timeout: 60000,
    },
  );
  check((await rate()) < full, "drawing fewer floors no longer raises the return");

  await page.locator("#btn-go").click();
  await page.waitForURL("**/dashboard.html");
  check(
    (await page.locator("#site-records").textContent()).includes("門檻 超過四分之三"),
    "the workspace shows the ratio chosen on the homepage",
  );
  await page.goto(origin + "/index.html#entry");
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  check((await page.locator("#f-consent_route").inputValue()) === "renewal_area", "the route is still there on return");

  await page.evaluate(() => {
    const store = CaseBus.readStore();
    store.projects[CaseBus.activePid()].snap.core_version = "0.6.0";
    CaseBus.writeStore(store);
  });
  await page.goto(origin + "/evaluator.html");
  await page.waitForSelector(".sn-stale", { state: "attached", timeout: 60000 });
  check(
    (await page.locator(".sn-stale").textContent()).includes("0.6.0"),
    "a case last calculated by the old formula says so",
  );
  check(v.errors.length === 0, "no unhandled errors while choosing a consent route");
  await v.context.browser().close();
}

// 市況模擬：畫面上的數字要和直接呼叫 Core 的結果一樣。
async function marketScenario() {
  const v = await visit({ viewport: { width: 390, height: 844 } }),
    { page } = v,
    sim = page.locator("#market-sim");
  const core = (q) => page.evaluate((q) => HomeCore.runtime().market(q).then((m) => m.market), q);
  const shows = (stock) =>
    page.waitForFunction((t) => document.querySelector("#sim-out").textContent.includes(t), stock.toLocaleString("en-US"), { timeout: 30000 });
  const last = (r) => Math.round(r.years[2].stock);
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });

  await page.locator("#fold-sim > summary").click();
  await v.ask("桃園市 庫存多少");
  const taoyuan = await core({ area: "68000" });
  await page.waitForFunction(() => /戶預售屋沒賣掉/.test(document.getElementById("ask-out").textContent), null, { timeout: 30000 });
  check((await v.said()).includes(taoyuan.actual.stock.toLocaleString("en-US") + " 戶"), "the ask box answers with the county's real unsold stock");
  check(/不是預測/.test(await v.said()), "the short answer says it is an assumption, not a forecast");
  await shows(last(taoyuan));
  check((await page.locator("#sim-area").inputValue()) === "68000", "the simulator follows the place chosen on the map");

  await page.locator("[data-preset=weaker]").click();
  const weaker = await core({ area: "68000", sales: taoyuan.presets[1].sales, supply: taoyuan.presets[1].supply });
  await shows(last(weaker));
  check(weaker.years[2].index < taoyuan.years[2].index, "fewer sales end with a lower price index");
  await page.locator("[data-sim=supply]").fill("0");
  await page.locator("[data-sim=supply]").press("Tab");
  const typed = await core({ area: "68000", sales: taoyuan.presets[1].sales, supply: 0 });
  await shows(last(typed));
  check((await sim.locator("[data-preset][aria-pressed=true]").count()) === 0, "typing a number leaves the presets");

  check((await page.locator("#sim-apply").count()) === 0, "a default price is not simulated as if it were the site's own");
  const price = 66;
  await page.evaluate((p) => HomeWork.set({ 住宅單價: p }), price);
  await page.locator("#sim-apply").waitFor({ timeout: 60000 });
  const priced = await core({ area: "68000", sales: taoyuan.presets[1].sales, supply: 0, price });
  await page.locator("#sim-apply").click();
  await page.locator("#sim-use").click({ timeout: 60000 });
  await page.waitForFunction((p) => Number(HomeWork.form().住宅單價) === p, Number(priced.years[2].price.toFixed(1)), { timeout: 30000 });
  check(true, "the simulated price reaches the development inputs only when asked");
  await page.locator("#sim-undo").waitFor({ timeout: 60000 });
  check(/帶進來的：市況模擬，桃園市三年後的假設價/.test(await page.locator("#premises").innerText()), "a simulated price keeps saying where it came from");
  check((await page.locator("#sim-apply").count()) === 0, "a simulated price is not simulated again on top of itself");
  await page.locator("#sim-undo").click();
  await page.waitForFunction((p) => Number(HomeWork.form().住宅單價) === p, price, { timeout: 30000 });
  check(true, "the original price can be put back");

  await v.ask("台南庫存");
  const tainan = await core({ area: "67000" });
  await page.waitForFunction((t) => document.getElementById("ask-out").textContent.includes(t), tainan.actual.stock.toLocaleString("en-US"), { timeout: 30000 });
  check(/台南/.test(await v.said()), "a county named without its suffix is not answered with another county's numbers");
  await v.ask("板橋區 餘屋多少");
  const banqiao = await core({ area: "65000010" });
  await page.waitForFunction((t) => document.getElementById("ask-out").textContent.includes(t), "板橋區還有 " + banqiao.town.stock.toLocaleString("en-US") + " 戶", { timeout: 30000 });
  check(/「餘屋」一般指完工後還沒賣掉的新成屋，本站沒有這項資料/.test(await v.said()), "unsold completed homes are said to be missing, and the district's own stock is given");
  await v.ask("會不會有交屋潮");
  check(/沒有交屋戶數/.test(await v.said()), "permits are not passed off as handovers");
  await v.ask("中正區 市況");
  await page.waitForTimeout(500);
  check(!/戶預售屋沒賣掉/.test(await v.said()), "a district name shared by two cities is asked about, not guessed");

  await page.selectOption("#sim-area", "10002");
  await page.waitForFunction(() => /只推庫存，不推房價/.test(document.getElementById("sim-out").textContent), null, { timeout: 30000 });
  check(!(await sim.innerText()).includes("房價和現在比"), "a county without a stable relation gets no price");
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the simulator fits a phone");
  check(v.errors.length === 0, "no unhandled errors while simulating the market");
  await v.context.browser().close();
}

// Findings from the expert review: each one gave a wrong number or lost work without saying so.
async function expertReview() {
  const v = await visit(),
    { page } = v,
    form = () => page.evaluate(() => HomeWork.form());
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  await v.ask("地主 48 戶");
  await v.answered();
  for (const q of ["已經有 36 戶同意", "還差 3 戶同意", "人行廣場 100 平方公尺", "獎勵率給滿 50% 對嗎"]) await v.ask(q);
  const f = await form();
  check(Number(f.戶數) === 48 && Number(f.獎勵率) === 30, "consent progress and questions do not change the inputs");
  check(Number(f.基地面積) === 1000, "a plaza area is not taken as the site area");
  await v.ask("合建要全部人同意嗎");
  check((await v.said()).includes("第 43、44 條"), "a statute question is answered from the consent rules");
  await v.ask("改成合建");
  await page.waitForFunction(() => HomeWork.latest() && /全體/.test(document.getElementById("consent-need").textContent), null, { timeout: 60000 });
  check(await page.locator("#f-consent_route").isDisabled(), "a joint build needs everyone, so no designation can be chosen");
  await v.ask("改成全案管理");

  await page.locator("#f-住宅單價").evaluate((n) => {
    for (let d = n; d; d = d.parentElement) if (d.tagName === "DETAILS") d.open = true;
  });
  await page.locator("#f-住宅單價").fill("");
  await page.waitForFunction(() => /還差 住宅單價/.test(document.getElementById("need").textContent), null, { timeout: 60000 });
  check(await page.locator("#btn-go").isDisabled(), "an emptied field is not replaced by a default, and cannot be saved");
  await page.locator("#f-住宅單價").fill("66");
  await page.waitForFunction(() => HomeWork.latest() && !document.getElementById("btn-go").disabled, null, { timeout: 60000 });
  check(/就緒/.test(await page.locator("body").innerText()), "the status recovers once the field is filled");
  await page.locator("#f-基地面積").fill("-5");
  await page.waitForFunction(() => /基地面積/.test(document.getElementById("prov").textContent), null, { timeout: 60000 });
  check(!/Traceback|ValueError/.test(await page.locator("#prov").innerText()), "an impossible number is explained in plain words");
  check(v.errors.length === 0, "no unhandled errors in the expert findings");
  await v.context.browser().close();
}

// 第二輪專家測試：每一條都曾經給錯答案，或讓上一個條件的數字留下來。
async function secondReview() {
  const v = await visit({ sample: false }),
    { page } = v,
    value = (k) => page.locator("#f-" + k).inputValue(),
    settled = () => page.waitForFunction(() => HomeWork.latest(), null, { timeout: 120000 }),
    premises = () => page.locator("#premises").innerText();
  await page.waitForFunction(() => HomeCore.ready(), null, { timeout: 120000 });
  check(/往下填四個數字/.test(await v.said()), "a first visitor is told what to do before the example chips");
  for (const [k, n] of [["基地面積", 1000], ["容積率", 300], ["住宅單價", 90], ["戶數", 48]]) await page.locator("#f-" + k).fill(String(n));
  await settled();
  await v.ask("會賺錢嗎");
  await v.answered();
  check(/基地 1,000 ㎡、容積率 300%、房價 90 萬/.test(await v.said()), "typed numbers are read back as numbers, not as dashes");

  await v.ask("危老合建需要全部人同意嗎");
  check(/沒有部分同意的做法/.test(await v.said()) && !/第 44 條/.test(await v.said()), "a dangerous-building question is answered from its own act");
  await v.ask("同意書可以撤回嗎");
  check(/公開展覽期滿前/.test(await v.said()), "a renewal case gets the renewal rule on withdrawing consent");
  await v.ask("改成危老");
  await settled();
  await v.ask("同意書可以撤回嗎");
  check(/危老條例沒有寫撤回/.test(await v.said()), "the same question follows the case type in the form");
  await v.ask("危老改成都更");
  await settled();
  check((await page.locator('[data-val="urban_renewal"]').getAttribute("aria-pressed")) === "true", "changing from A to B ends at B");
  await v.ask("購地貸款成數");
  check(/其中 1 成要動工後才撥/.test(await v.said()) && !/第二戶/.test(await v.said()), "a land-loan question is not answered with the second-home rule");
  await v.ask("基地 300 平方公尺可以自己辦都更嗎");
  check((await value("基地面積")) === "1000" && /劃定基準/.test(await v.said()), "a question about a 300 m² site keeps the site area and names the missing check");

  // 防災專案的 50% 有好幾條離開的路，每一條都要改回來。
  const enter = async () => {
    await v.ask("防災都更");
    await page.locator("[data-disaster]").click();
    await settled();
    check((await value("獎勵率")) === "50", "the disaster programme is on");
  };
  for (const leave of ["改成危老", "改成合建"]) {
    await enter();
    await v.ask(leave);
    await settled();
    check((await value("獎勵率")) === "30" && /獎勵率改回 30%/.test(await premises()), "the programme's bonus does not stay after: " + leave);
    await v.ask(leave === "改成危老" ? "改成都更" : "改成權變");
    await settled();
    check((await page.locator("#f-consent_route").inputValue()) === "undesignated", "nor does its route come back after: " + leave);
  }
  await page.locator("details.adv > summary").click();
  await page.selectOption("#f-consent_route", "ntpc_disaster");
  await settled();
  await enter();
  await page.selectOption("#f-consent_route", "renewal_area");
  await settled();
  check((await value("獎勵率")) === "30", "choosing the programme from the list first makes no difference");

  // 自己買地：算出來的是開發商的利潤，不能說成地主分回。
  await page.locator('[data-val="合建"]').click();
  await page.locator("#f-土地成本").fill("50000");
  await settled();
  check(/建商投報率[\s\S]*建商稅前利潤/.test(await page.locator("#ro-grid").innerText()), "with the land bought, the return is labelled as the developer's");
  await v.ask("地主分回多少");
  await v.answered();
  check(/其實是開發商的稅前利潤/.test(await v.said()), "and the ask box says the same");
  await page.locator('[data-val="全案管理"]').click();
  await settled();
  check(/50,000 萬沒有算進結果/.test(await premises()), "a land cost that this mode ignores is pointed out");
  await page.locator("#f-地上樓層").fill("30");
  await page.waitForFunction(() => /樓層超出允建容積/.test(document.getElementById("premises").textContent), null, { timeout: 60000 });
  check(true, "floors beyond the allowance are pointed out next to the result");
  await page.locator("#f-住宅單價").fill("700000");
  await page.waitForFunction(() => /請確認單位是萬元/.test(document.getElementById("premises").textContent), null, { timeout: 60000 });
  check(true, "a price typed in dollars is questioned");
  await page.locator("#f-戶數").fill("0");
  await page.waitForFunction(() => /地主戶數要是 1 以上的整數/.test(document.getElementById("prov").textContent), null, { timeout: 60000 });
  check(true, "zero households is explained, not silently turned into one");
  check(v.errors.length === 0, "no unhandled errors in the second review");
  await v.context.browser().close();
}

// 模擬後的房價存檔再打開，原本的房價要還在；清空後不能留著上一塊地的房價；判定只講這一頁打開的案件。
/* 合建分配、拆除等費用、送審營業稅：填了就要反映在數字和說明上，存檔再打開還在。 */
async function jointAndCosts() {
  const v = await visit({ viewport: { width: 390, height: 844 }, sample: false }),
    { page } = v,
    fill = async (k, n) => {
      await page.locator("#f-" + k).fill(String(n));
      await page.waitForFunction(([k, n]) => HomeWork.latest() && String(HomeWork.form()[k]) === String(n), [k, n], { timeout: 120000 });
    },
    latest = () => page.evaluate(() => ({ r: HomeWork.latest().result, p: HomeWork.latest().engine.params })),
    text = (s) => page.locator(s).innerText();
  for (const [k, n] of [["基地面積", 1000], ["容積率", 225], ["住宅單價", 80], ["戶數", 30]]) await page.locator("#f-" + k).fill(String(n));
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  const plain = await latest();
  check(/沒有算拆除、鑽探、鄰房鑑定/.test(await text("#premises")), "unfilled site costs are named as not counted");
  await page.locator("#review-cost summary").click();
  check(/送審的營業稅 [\d,]+ 萬，照財政部 109 年 9 月 14 日/.test(await text("#review-cost")), "the review basis shows the business tax and the ruling it follows");
  check((await page.locator('#review-cost a[href*="law-out.mof.gov.tw"]').count()) === 1, "the ruling is linked to the ministry's own page");
  check(/試算用同一個公式，共同負擔不同，所以稅額是 [\d,]+ 萬/.test(await text("#review-cost")), "and the trial says it follows the same ruling");

  await page.locator("details.adv > summary").click();
  check(await page.locator("#q-split").isHidden(), "the split is not asked for in a rights transformation");
  await page.locator("#more-costs > summary").click();
  await fill("拆除費用", 800);
  const cost = await latest();
  check(cost.r.shared_cost > plain.r.shared_cost + 799 && cost.r.return_rate < plain.r.return_rate, "a demolition cost raises the shared cost");
  check(/另外加上拆除費用 800 萬，沒有算鑽探、鄰房鑑定/.test(await text("#premises")), "the premises say which costs are in and which are not");

  await page.locator('[data-val="合建"]').click();
  await page.waitForFunction(() => /還沒填地主分配比例/.test(document.getElementById("premises").textContent), null, { timeout: 60000 });
  check(/營業稅用房地總銷（不含車位）的 2% 概算，是 [\d,]+ 萬/.test(await text("#review-cost")), "joint building says its tax is a 2% estimate");
  check(/建商投報率\s*先填地主分配比例/.test(await text("#ro-grid")), "without a split the return is withheld instead of looking too good");
  await fill("地主分配比例", 45);
  const split = await latest();
  check(split.p.地主分配比例 === 0.45 && Math.abs(split.r.owner_return_value - split.r.total_sales * 0.45) < 1, "the owners get the agreed share of the sales");
  check(/建商投報率/.test(await text("#ro-grid")) && !/全案投報率/.test(await text("#ro-grid")), "with a split the return is labelled as the developer's");
  check(/扣掉後建商賺/.test(await text("#premises")) && !/還沒填地主分配比例/.test(await text("#premises")), "the premises say what is left for the developer");
  await fill("地主分配比例", 95);
  check(/扣掉後建商虧/.test(await page.locator("#premises .sbx-warn").allInnerTexts().then((t) => t.join())), "a split that loses money is a warning, not a footnote");
  await page.locator("#f-地主分配比例").fill("100");
  await page.waitForFunction(() => /地主分配比例要大於/.test(document.getElementById("prov").textContent), null, { timeout: 60000 });
  check(await page.locator("#btn-go").isDisabled(), "an impossible split is explained and cannot be saved");
  check((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390, "the new fields fit a phone");

  await v.ask("建商分 5 成");
  await v.answered();
  await page.waitForFunction(() => HomeWork.latest() && HomeWork.latest().engine.params.地主分配比例 === 0.5, null, { timeout: 60000 });
  await v.ask("投報率多少");
  await v.answered();
  check(/建商投報率/.test(await v.said()) && /建商分到的價值扣掉成本/.test(await v.said()), "the ask box explains whose return it is");

  await page.locator("#btn-go").click();
  await page.waitForURL("**/dashboard.html");
  await page.goto(origin + "/index.html#entry");
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  const again = await latest();
  const shownSplit = await page.locator("#f-地主分配比例").inputValue();
  check(again.p.地主分配比例 === 0.5 && again.p.拆除費用 === 800 && shownSplit === "50", "the split and the costs survive saving and reopening");
  await page.locator("details.adv > summary").click();
  await page.locator('[data-val="全案管理"]').click();
  await page.waitForFunction(() => HomeWork.latest() && HomeWork.latest().engine.mode === "全案管理", null, { timeout: 60000 });
  check(!("地主分配比例" in (await latest()).p), "leaving joint building drops the split");
  check(v.errors.length === 0, "no unhandled errors with a split and site costs");
}

async function simulatedPrice() {
  const v = await visit({ sample: false }),
    { page } = v,
    ready = () => page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  for (const [k, n] of [["基地面積", 1000], ["容積率", 300], ["住宅單價", 66], ["戶數", 48]]) await page.locator("#f-" + k).fill(String(n));
  await ready();
  await v.ask("桃園市 庫存多少");
  await page.locator("#fold-sim > summary").click();
  await page.locator("#sim-apply").click({ timeout: 60000 });
  const r = await page.evaluate(() => HomeCore.runtime().market({ area: "68000", price: 66 }).then((m) => m.market));
  const shown = await page.locator(".sim-price b").innerText();
  check(shown.startsWith((r.years[2].index * 100).toFixed(1) + "%"), "the headline is Core's own index");
  await page.locator("#sim-use").click({ timeout: 60000 });
  await page.locator("#sim-undo").waitFor({ timeout: 60000 });
  await page.locator("#btn-go").click();
  await page.waitForURL("**/dashboard.html");
  await page.goto(origin + "/index.html#entry");
  await ready();
  await page.locator("#fold-sim > summary").click();
  await page.locator("#sim-undo").waitFor({ timeout: 60000 });
  check(/原本是 66/.test(await page.locator("#market-sim").innerText()) && (await page.locator("#sim-apply").count()) === 0, "a saved simulated price is not discounted a second time");
  await page.locator("#sim-undo").click();
  await page.waitForFunction(() => Number(HomeWork.form().住宅單價) === 66, null, { timeout: 60000 });
  check(true, "the original price survives saving and reopening");

  // 同一個分頁還記得剛才的案件，但首頁是空白的新地。
  const judged = await page.evaluate(() => {
    const rec = CaseBus.activeRecord();
    rec.decision = { verdict: "GO", input_hash: rec.snap.input_hash, core_version: rec.snap.core_version };
    CaseBus.replace(rec.pid, rec);
    const d = CaseBus.stepValues(CaseBus.activeRecord()).decision;
    return d.bound && d.items[0].value;
  });
  check(judged === "GO", "the previous case does have a bound verdict that could leak");
  await page.goto(origin + "/index.html?blank=1");
  for (const [k, n] of [["基地面積", 500], ["容積率", 200], ["住宅單價", 80], ["戶數", 10]]) await page.locator("#f-" + k).fill(String(n));
  await ready();
  await v.ask("可行嗎");
  await v.answered();
  check(/還判不出來/.test(await v.said()), "a new site is not judged with the previous case's verdict");
  await page.locator("#fold-sim > summary").click();
  await page.locator("#sim-apply").waitFor({ timeout: 60000 });
  await page.locator("#btn-reset").click();
  await page.waitForFunction(() => !document.getElementById("sim-apply") && /還沒填房價/.test(document.getElementById("market-sim").textContent), null, { timeout: 60000 });
  check(true, "clearing the form also clears the price in the simulator");
  check(v.errors.length === 0, "no unhandled errors with a simulated price");
  await v.context.browser().close();
}

// Files from other people: text stays text, and importing or deleting never loses or leaves data silently.
async function caseFiles() {
  const v = await visit(),
    { page } = v,
    asked = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    d.accept();
  });
  const doc = JSON.parse(readFileSync(resolve(root, "schemas/examples/v2/v2_1_案例D_權變示範.json"), "utf8")),
    file = (name, data) => ({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) }),
    bad = structuredClone(doc);
  bad.input.site.site_area_sqm = '<img src=x onerror="window.pwned=1">';
  await page.goto(origin + "/workspace.html");
  await page.setInputFiles("#file", file("bad.json", bad));
  await page.waitForFunction(() => /應該是數字/.test(document.getElementById("imp-err").textContent));
  check((await page.locator("#cases .card").count()) === 0, "a case file with text in a number field is refused");

  await page.setInputFiles("#file", file("case.json", doc));
  await page.locator("#cases .card").waitFor();
  const pid = await page.evaluate((img) => {
    const s = JSON.parse(localStorage.getItem("uros.workflow.v1")),
      id = s.order[0],
      r = s.projects[id];
    r.roster = [{ 土地編號: "T1" }];
    r.snap.site.site_area_sqm = img; // 假設壞內容已經在裡面，畫面也只能當文字
    r.cashflow = { 期別出資: [1], 累積: [1], 科目: { [img]: img }, 期數: img, 峰值資金: img };
    localStorage.setItem("uros.workflow.v1", JSON.stringify(s));
    localStorage.setItem("uros.milestones." + id, "[]");
    localStorage.setItem("uros.land.v1", JSON.stringify({ cases: { [id]: { label: "x" } } }));
    return id;
  }, bad.input.site.site_area_sqm);
  await page.goto(origin + "/dashboard.html#land-roster");
  await page.locator("#land-roster summary").waitFor({ timeout: 60000 });
  check(!(await page.evaluate(() => window.pwned)), "stored text is shown as text, never run");
  for (const name of ["index", "evaluator", "guide", "os-simulator", "workspace", "dashboard"]) {
    await page.goto(origin + "/" + name + ".html");
    const blocked = await page.evaluate(
      () =>
        new Promise((done) => {
          document.addEventListener("securitypolicyviolation", (e) => done(e.effectiveDirective));
          fetch("https://example.invalid/").then(() => done("sent"), () => setTimeout(done, 2000, "failed without a policy"));
        }),
    );
    check(blocked === "connect-src", "the page may not connect to other hosts: " + name);
  }

  await page.goto(origin + "/workspace.html");
  await page.setInputFiles("#file", file("case.json", doc));
  await page.waitForFunction(() => document.querySelector(".cases .card").style.outline);
  const kept = await page.evaluate((id) => JSON.parse(localStorage.getItem("uros.workflow.v1")).projects[id].roster.length, pid);
  check(asked.length === 1 && kept === 1, "importing the same case again asks first and keeps the roster");
  await page.locator('[data-case-action="remove"]').click();
  await page.waitForFunction(() => !document.querySelector("#cases .card"));
  const left = await page.evaluate((id) => Object.entries(localStorage).filter((e) => e.join().includes(id)).length, pid);
  check(left === 0, "deleting a case also clears its places, deadlines and drafts");
  check(v.errors.length === 0, "no unhandled errors while handling case files");
  await v.context.browser().close();
}

// Drawing the site outline: at the all-Taiwan zoom 100 pixels are about 55 km, and nothing told testers to zoom in first.
async function outline() {
  const v = await visit({ sample: false }),
    { page } = v,
    frame = page.frameLocator("#map-frame"),
    hint = () => frame.locator("#draw-hint").innerText();
  const at = async (p) => {
    const box = await page.locator("#map-frame").boundingBox(),
      xy = await page.evaluate((q) => document.getElementById("map-frame").contentWindow.landProject(q), p);
    return [box.x + xy[0], box.y + xy[1]];
  };
  const tap = async (p) => page.mouse.click(...(await at(p)));
  const target = [121.5434, 25.033];
  await v.ask("房價跌 10%");
  await v.answered();
  check(
    /還差基地面積、容積率、住宅單價、戶數/.test(await v.said()) && (await page.evaluate(() => HomeWork.latest())) === null,
    "with nothing filled in, a question gets the missing numbers instead of a made-up result",
  );
  await page.locator(".draw-why > summary").click();
  check(
    /基地面積/.test(await page.locator(".draw-why").innerText()) && /不會影響：容積率、房價和戶數/.test(await page.locator(".draw-why").innerText()),
    "the page says what an outline changes and what it does not",
  );

  await page.locator("#draw-site").click();
  await v.until((d) => d.drawing && !d.moving && d.layers.includes("nlsc-PHOTO2"));
  check(/先找到你的基地/.test(await hint()), "from far away, drawing first asks for the site");
  for (let i = 0; i < 5 && (await v.map((d) => d.zoom < 16)); i++) {
    const zoom = await v.map((d) => d.zoom);
    await tap(target);
    await v.until((d) => !d.moving && d.zoom > zoom);
  }
  check(await v.map((d) => d.zoom >= 16 && d.vertices === 0), "clicks zoom in until buildings are visible, and add no corners");

  const [w, s, e, n] = [121.5432, 25.0328, 121.5436, 25.0332];
  for (const p of [[w, s], [e, s], [e, n], [w, n]]) {
    await tap(p);
    await page.waitForTimeout(350);
  }
  await v.until((d) => d.vertices === 4);
  const size = async () => Number((await hint()).match(/約 ([\d,]+) ㎡/)[1].replace(/,/g, ""));
  const first = await size();
  check(/坪/.test(await hint()) && first > 1650 && first < 1900, "the size is shown in ㎡ and 坪 while drawing (" + first + ")");
  await page.mouse.move(...(await at([e, n])));
  await page.mouse.down();
  await page.mouse.move(...(await at([e + 0.0001, n + 0.0001])), { steps: 6 });
  await page.mouse.up();
  check((await size()) > first * 1.1 && (await v.map((d) => d.vertices)) === 4, "a corner can be dragged without adding another");
  await tap([w, s]);
  await v.until((d) => !d.drawing && d.outline && d.outline.length === 4);
  check(
    Number(await page.locator("#f-基地面積").inputValue()) > first && /還差容積率、住宅單價、戶數/.test(await v.said()),
    "closing on the first corner fills the site area and says what is still missing",
  );
  await v.until((d) => !d.layers.includes("nlsc-PHOTO2") && d.siteShown && !d.plan);
  check(true, "the aerial photo is only borrowed while drawing, and the outline stays on the map before anything is calculated");

  await page.locator("#draw-site").click();
  await v.until((d) => d.drawing && !d.moving && d.vertices === 4);
  check(true, "drawing again starts from the earlier shape");
  const kept = await page.locator("#f-基地面積").inputValue();
  await frame.locator("#draw-clear").click();
  await frame.locator("#draw-cancel").click();
  await v.until((d) => !d.drawing && d.outline && d.outline.length === 4);
  check((await page.locator("#f-基地面積").inputValue()) === kept, "cancelling keeps the earlier outline and area");

  // 四公尺寬的街屋基地；描到一半換地方就不留半套。
  await page.locator("#f-基地面積").fill("3000");
  await page.waitForFunction(() => /試算用你填的 3,000 ㎡，和描出的 [\d,]+ ㎡ 差超過一成/.test(document.getElementById("sec-place").textContent), null, { timeout: 20000 });
  check(true, "an area that does not match the outline is pointed out beside the place");
  await page.locator("#clear-spot").click();
  await v.until((d) => !d.moving && d.zoom < 10);
  await page.locator("#draw-site").click();
  await v.until((d) => d.drawing && !d.moving);
  for (let i = 0; i < 6 && (await v.map((d) => d.zoom < 18)); i++) {
    const zoom = await v.map((d) => d.zoom);
    await tap(target);
    await v.until((d) => !d.moving && d.zoom > zoom);
  }
  const wide = 4 / 100930,
    deep = 30 / 110790;
  for (const p of [target, [target[0] + wide, target[1]], [target[0] + wide, target[1] + deep], [target[0], target[1] + deep]]) {
    await tap(p);
    await page.waitForTimeout(350);
  }
  check((await v.map((d) => d.vertices)) === 4 && Math.abs((await size()) - 120) < 12, "a plot four metres wide can be outlined (" + (await size()) + ")");
  await v.ask("高雄市左營區 房價");
  await v.until((d) => !d.drawing);
  check(await v.map((d) => d.vertices === 0 && !d.outline), "asking about another place drops a half-drawn outline");
  check(v.errors.length === 0, "no unhandled errors while drawing");
  await v.context.browser().close();
}

// Drawing with a finger: the buttons must be reachable from the first moment, and a near miss still closes the shape.
async function touchOutline() {
  const v = await visit({ viewport: { width: 390, height: 844 }, sample: false, touch: true }),
    { page } = v,
    frame = page.frameLocator("#map-frame");
  const at = async (p) => {
    const box = await page.locator("#map-frame").boundingBox(),
      xy = await page.evaluate((q) => document.getElementById("map-frame").contentWindow.landProject(q), p);
    return [box.x + xy[0], box.y + xy[1]];
  };
  const tap = async ([x, y]) => {
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(400);
  };
  await page.locator("#draw-site").tap();
  await v.until((d) => d.drawing && !d.moving);
  const covered = await page.evaluate(() => {
    const doc = document.getElementById("map-frame").contentDocument;
    return ["draw-undo", "draw-clear", "draw-done", "draw-cancel"].filter((id) => {
      const r = doc.getElementById(id).getBoundingClientRect(),
        top = doc.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !top || top.id !== id;
    });
  });
  check(covered.length === 0, "every drawing button can be tapped as soon as drawing starts" + covered.join());
  await page.keyboard.press("Escape");
  await v.until((d) => !d.drawing);
  check(true, "Escape stops drawing");

  await page.locator("#draw-site").tap();
  await v.until((d) => d.drawing && !d.moving);
  for (let i = 0; i < 5 && (await v.map((d) => d.zoom < 16)); i++) {
    const zoom = await v.map((d) => d.zoom);
    await tap(await at([121.5434, 25.033]));
    await v.until((d) => !d.moving && d.zoom > zoom);
  }
  const [w, s, e, n] = [121.5432, 25.0328, 121.5436, 25.0332];
  for (const p of [[w, s], [e, s], [e, n], [w, n]]) await tap(await at(p));
  await v.until((d) => d.vertices === 4);
  const [x, y] = await at([w, s]);
  await tap([x - 13, y + 13]);
  await v.until((d) => !d.drawing && d.outline);
  check((await v.map((d) => d.outline.length)) === 4, "a tap within a fingertip of the first corner closes the shape instead of adding another");
  await v.until((d) => !d.moving);
  check(await v.map((d) => d.pitch < 5 && d.siteShown), "the finished outline is seen from above until there is a building to show");
  check(v.errors.length === 0, "no unhandled errors while drawing with a finger");
  await v.context.browser().close();
}

// Risk drill: every figure on screen must equal a direct Core call with the same inputs.
async function riskDrill() {
  const v = await visit({ viewport: { width: 390, height: 844 } }),
    { page } = v;
  const drill = page.locator("#drill");
  const atStage = (n) =>
    page.waitForFunction(
      (n) =>
        document.querySelectorAll("#drill [data-state=done]").length === n &&
        document.querySelector("#drill .drill-choice"),
      n,
      { timeout: 60000 },
    );
  const percent = (x) => (x * 100).toFixed(1) + "%";
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });

  check(
    /12 項還是預設值/.test(await page.locator("#premises").innerText()),
    "inputs nobody filled in are called defaults, not site data",
  );
  const basis = await page.locator("#premises").innerText();
  check(
    /造價用每坪 20 萬（預設值）、地下 3 層（預設值）/.test(basis) && /沒有算拆除、鑽探、鄰房鑑定/.test(basis),
    "the cost assumptions are visible without opening anything",
  );
  check(
    /^目前用 \d+$/.test(await page.locator("#f-地下樓板").getAttribute("placeholder")),
    "a field left blank shows the value that is being used",
  );
  await page.locator("#f-容積率").fill("225");
  await page.waitForFunction(() => /11 項還是預設值/.test(document.getElementById("premises").textContent), null, {
    timeout: 60000,
  });
  await page.evaluate(() => HomeWork.set({ 土地成本: 90000 }));
  await page.waitForFunction(
    () => /90,000 萬沒有算進結果/.test(document.getElementById("premises").textContent),
    null,
    { timeout: 60000 },
  );
  check(true, "an input the Core ignores in this mode is called out");

  await page.evaluate(() => {
    Date.now = () => 7;
  }); // seed 7 draws a stage without a number and one with a visible cost
  await v.ask("風險演練");
  await atStage(0);
  check((await v.said()).includes("風險演練開始了"), "the ask box can start the drill");

  const steps = [];
  for (let stage = 0; stage < 5; stage++) {
    await atStage(stage);
    if (stage === 3) {
      await page.locator("#drill-size").fill("999");
      await page.locator("#drill-size").blur();
      check(
        (await page.locator("#drill-size").getAttribute("aria-invalid")) === "true",
        "an impossible size is refused, not clamped silently",
      );
      await page.locator("#drill-size").fill("30");
      await page.locator("#drill-size").blur();
      await page.waitForFunction(() => !document.querySelector("#drill-size").hasAttribute("aria-invalid"));
    }
    const drawn = await page.evaluate(async (s) => {
      const m = await HomeCore.runtime().drillDeck(7);
      return m.deck.events.find((e) => e.id === m.drawn[s]);
    }, stage);
    const size = (await page.locator("#drill-size").count())
      ? Number(await page.locator("#drill-size").inputValue())
      : undefined;
    const options = await page.evaluate(
      ({ steps, drawn, size }) =>
        Promise.all(
          drawn.responses.map((r) =>
            HomeCore.runtime()
              .drill(HomeWork.engine(), steps.concat({ event: drawn.id, size, response: r.id }))
              .then((m) => m.drill.steps.at(-1)),
          ),
        ),
      { steps, drawn, size },
    );
    const shown = await page.locator(".drill-choice").allInnerTexts();
    check(
      (await drill.innerText()).includes(drawn.title) &&
        options.every((o, i) => (o.modelled ? shown[i].includes(percent(o.after.return_rate)) : !/%/.test(shown[i]))),
      "stage " +
        (stage + 1) +
        ": " +
        (options[0].modelled
          ? "both options show the Core result"
          : "no number is invented for a risk the Core cannot model"),
    );
    steps.push({ event: drawn.id, size, response: drawn.responses[stage % 2].id });
    await page
      .locator(".drill-choice")
      .nth(stage % 2)
      .click();
  }
  await page.waitForSelector("#drill-again");
  const result = () => page.evaluate(async (s) => (await HomeCore.runtime().drill(HomeWork.engine(), s)).drill, steps);
  let core = await result();
  check(
    (await drill.innerText()).includes(percent(core.base.return_rate)) &&
      (await drill.innerText()).includes(percent(core.final.return_rate)),
    "the summary repeats the Core start and end",
  );
  check(
    (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) &&
      (await page
        .locator("#drill button")
        .evaluateAll((list) => list.every((n) => n.getBoundingClientRect().height >= 44))),
    "the drill fits a phone and its buttons are large enough",
  );
  await page.locator("#drill").screenshot({ path: resolve(artifacts, "land-drill.png") });

  await page.locator("#f-住宅單價").fill("90");
  core = await page
    .waitForFunction(() => HomeWork.latest() && HomeWork.latest().engine.params.住宅單價 === 90, null, {
      timeout: 60000,
    })
    .then(result);
  await page.waitForFunction(
    (text) => document.getElementById("drill").innerText.includes(text),
    percent(core.final.return_rate),
    { timeout: 60000 },
  );
  check(true, "changing a condition replays the same game with the new inputs");
  await page.locator("#drill-again").click();
  await atStage(0);
  check(true, "the same risks can be played again");
  check(v.errors.length === 0, "no unhandled errors in the drill");
  await v.context.browser().close();
}

// Editing a saved case from the homepage used to rebuild it from the short form, dropping its roster and finance settings.
// 法規條件：固定標示、由使用者對過文件才算確認、存檔再打開狀態還在。
async function ruleStatus() {
  const v = await visit({ sample: false, paint: { nURBAN1: tile([255, 0, 0, 255]), nURBAN2: tile([230, 0, 18, 255]) } }),
    { page } = v,
    row = (k) => page.locator('[data-rule="' + k + '"]'),
    marks = () => page.locator("#ro-grid .rule-tag").count(),
    settled = () => page.waitForFunction(() => HomeWork.latest(), null, { timeout: 120000 });
  await v.ask("23.97531, 120.95454");
  await page.waitForFunction(() => /鄉村區，乙種建築用地/.test(document.getElementById("sec-place").textContent), null, { timeout: 20000 });
  check(true, "land outside the city plans is read from the official maps at that point");
  await v.ask("分區");
  await page.locator('#area-say [data-zone="乙種建築用地"]').click();
  check((await page.locator("#f-容積率").inputValue()) === "240", "the national limit can be put into the simulation");
  await v.ask("基地 800 ㎡ 房價 50 戶數 12");
  await v.answered();
  await settled();
  check(/待確認.*使用分區.*法定容積率/s.test(await v.said()), "the answer itself says which conditions are still open");
  check((await marks()) === 4, "floor area, shared cost, the owners' share and return are each marked while a condition is open");
  const list = await page.locator("#rules").innerText();
  check(list.includes("6 項待確認") && (await page.locator("#rules details").count()) === 0, "every condition is listed and nothing is folded away");
  check(/國土測繪中心非都市土地圖.*地圖不能當證明/.test(await row("使用分區").innerText()), "a zone read from a map says the map is not proof");
  check(/非都市土地使用管制規則第 9 條.*還沒對過/.test(await row("容積率").innerText()), "a limit taken from the rules names them");
  check((await row("基地面積").innerText()).includes("使用者填寫，未附來源"), "a typed number says it has no source");

  const confirm = async (k, date) => {
    await row(k).locator("[data-rule-open]").click();
    if (date) await row(k).locator("input[name=date]").fill(date);
    await row(k).locator("button[type=submit]").click();
  };
  await confirm("容積率");
  check((await row("容積率").innerText()).includes("請填文件上的日期"), "confirming needs the document's date");
  await row("容積率").locator("[data-rule-cancel]").click();
  for (const k of ["使用分區", "基地面積", "容積率", "建蔽率", "獎勵率"]) await confirm(k, "2026-11-03");
  check((await marks()) === 0 && (await page.locator("#rules").innerText()).includes("1 項待確認"), "the marks go away only when every volume condition is confirmed");
  await page.locator("#f-容積率").evaluate((n) => {
    for (let d = n; d; d = d.parentElement) if (d.tagName === "DETAILS") d.open = true;
  });
  await page.locator("#f-容積率").fill("230");
  await page.waitForFunction(() => /待確認/.test(document.querySelector('[data-rule="容積率"]').textContent), null, { timeout: 60000 });
  await settled();
  check((await marks()) === 4, "changing a confirmed number puts it back to unconfirmed");

  await page.locator("#btn-go:not([disabled])").click();
  await page.waitForURL("**/dashboard.html");
  const facts = await page.evaluate(() => CaseBus.activeRecord().evidence_facts);
  check(facts.length >= 5 && facts.every((f) => f.verification_status === "unverified"), "the status is kept as unverified evidence, not as a verified fact");
  await page.goto(origin + "/meeting.html");
  check(/法規條件：2 項待確認/.test(await page.locator("#meeting-rules-title").innerText()), "the meeting brief repeats the open conditions");
  await page.goto(origin + "/index.html#entry");
  await v.until((d) => d.ready);
  await settled();
  check(
    (await row("基地面積").getAttribute("data-ok")) === "true" &&
      (await row("容積率").getAttribute("data-ok")) === "false" &&
      (await page.locator("#f-建蔽率").inputValue()) === "60",
    "reopening the case keeps each status, and the building coverage that was typed",
  );
  await v.ask("25.02934, 121.53996");
  await page.waitForFunction(() => /換地點前填的/.test(document.getElementById("rules").textContent), null, { timeout: 30000 });
  check((await row("基地面積").getAttribute("data-ok")) === "false", "another site starts unconfirmed");
  check(v.errors.length === 0, "no unhandled errors in the rule list");
  await v.context.browser().close();
}
async function savedCase() {
  const v = await visit(),
    { page } = v;
  const example = JSON.parse(readFileSync(resolve(root, "schemas/examples/v2/v2_1_案例D_權變示範.json"), "utf8")); // 有清冊也有財務覆寫的合成範例
  const before = await page.evaluate(({ engine, result, input_hash }) => {
    const rec = CaseBus.buildRecord({ engine, result, input_hash });
    CaseBus.upsert(rec);
    return { pid: rec.pid, engine: CaseBus.readStore().projects[rec.pid].engine };
  }, { engine: example.engine, result: example.result, input_hash: example.provenance.input_hash });
  assert.ok(before.engine.owners.length > 0 && before.engine.params.財務覆寫);
  await page.goto(origin + "/dashboard.html"); // 使用者是從案件頁回首頁調整條件的
  await page.goto(origin + "/index.html#entry");
  await v.until((d) => d.ready); // 地圖第一次繪製會卡住頁面，等它好了再點
  await page.waitForFunction(() => HomeCore.ready() && HomeWork.latest(), null, { timeout: 120000 });
  check(
    (await page.evaluate(() => JSON.stringify(HomeWork.latest().engine))) === JSON.stringify(before.engine),
    "opening a saved case recalculates exactly what was saved",
  );
  await page.locator("#f-住宅單價").fill("88");
  await page.waitForFunction(
    () =>
      HomeWork.latest() &&
      HomeWork.latest().engine.params.住宅單價 === 88 &&
      !document.querySelector("#btn-go").disabled,
    null,
    { timeout: 60000 },
  );
  await page.locator("#btn-go").click();
  await page.waitForURL("**/dashboard.html");
  const after = await page.evaluate((pid) => CaseBus.readStore().projects[pid].engine, before.pid);
  before.engine.params.住宅單價 = 88;
  assert.deepEqual(after, before.engine);
  check(true, "saving one changed price keeps the roster, floors and finance settings");
  check(v.errors.length === 0, "no unhandled errors while editing a saved case");
  await v.context.browser().close();
}
