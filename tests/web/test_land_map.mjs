import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {flat, strip} from "./source-text.mjs";

// Taiwan land map and ask box: rule-based parsing, honest source labels, one place that talks to the network, no development formulas.
const root = fileURLToPath(new URL("../../", import.meta.url)), require = createRequire(import.meta.url);
const read = p => readFileSync(resolve(root, p), "utf8");
const A = require(resolve(root, "apps/web/land-assistant.js")), S = require(resolve(root, "apps/web/land-sources.js")), G = require(resolve(root, "apps/web/land-gazetteer.js")), P = require(resolve(root, "apps/web/land-prices.js"));
const html = read("apps/web/index.html"), page = read("apps/web/land-map.html"), desk = flat(strip(read("apps/web/land-desk.js"))), map = flat(strip(read("apps/web/land-map.mjs"))), assistant = flat(strip(read("apps/web/land-assistant.js")));
let count = 0;
const check = (name, fn) => {fn(); count++; console.log("PASS", name);};
const ask = q => A.parse(q, G, S);
const names = q => ask(q).places.map(p => p.name);

// ── parsing ──
check("place names: full, short, nested and ambiguous", () => {
  assert.deepEqual(names("板橋區"), ["新北市 板橋區"]);
  assert.deepEqual(names("臺北市大安區"), ["台北市 大安區"]);
  assert.deepEqual(names("新北板橋"), ["新北市 板橋區"]);
  assert.deepEqual(names("永和"), ["新北市 永和區"]);
  assert.deepEqual(names("大安"), ["台北市 大安區", "台中市 大安區"]);
  assert.equal(names("東區").length, 4);
  assert.deepEqual(names("台中市中區"), ["台中市 中區"]);
  assert.deepEqual(names("嘉義"), ["嘉義縣", "嘉義市"]);
  assert.deepEqual(names("台東市"), ["台東縣 台東市"]);
  assert.deepEqual(names("板橋跟三重"), ["新北市 板橋區", "新北市 三重區"]);
});
check("ordinary words are not mistaken for townships", () => {
  for (const q of ["成功機率", "今天天氣如何", "道路很多", ""]) assert.deepEqual(names(q), [], q);
  assert.equal(ask("成功機率").unknown, "成功機率");
});
check("every township can be found by its full name", () => {
  for (const t of G) assert.ok(ask(t[1] + t[2]).places.some(p => p.code === t[0]), t[1] + t[2]);
});
check("addresses stay whole and are not split into places", () => {
  const house = "示範路五段" + 7 + "號"; // synthetic address
  assert.equal(ask("台北市信義區" + house).address, "台北市信義區" + house);
  assert.equal(ask("基地在和平東路二段").address, "和平東路二段");
  assert.equal(ask(house).places.length, 0);
});
check("an address is split into district, village and road; a one-letter slip is corrected inside the named county only", () => {
  const p = ask("台北市信議區示範里合成路2段" + 7 + "號 附近行情 基地 500 平方公尺");
  assert.equal(p.where.typed, "信議區"); assert.equal(p.where.place.town, "信義區");
  assert.deepEqual([p.where.village, p.where.road], ["示範里", "合成路二段"]);
  assert.equal(p.where.search, "台北市信義區合成路2段" + 7 + "號", "the village is not sent: the place service cannot match it");
  assert.deepEqual([p.layersOn, p.params], [["priceNew"], {基地面積: 500}], "the rest of the sentence is still understood");
  assert.equal(ask("台北市大安區 房價").places[0].typed, undefined);
  assert.deepEqual(ask("台北市信議區 房價").places.map(x => [x.town, x.typed]), [["信義區", "信議區"]]);
  // 「大按區」同時像大安區和大同區；「合成區」誰都不像：兩種都不猜，只回到縣市。
  for (const typed of ["大按區", "合成區"]) {
    const q = ask("台北市" + typed + " 房價");
    assert.deepEqual([q.places.map(x => x.name), q.leftover], [["台北市"], typed]);
  }
});
check("questions about ratios, rules, floors and risks are understood", () => {
  assert.deepEqual([ask("容積率 建蔽率 是多少").actions, ask("容積率 建蔽率 是多少").params], [["zoning"], {}]);
  assert.deepEqual(ask("容積率建蔽率 60%").params, {建蔽率: 60}, "60 belongs to the nearer word");
  assert.deepEqual(ask("容積率 200% 建蔽率 60%").params, {容積率: 200, 建蔽率: 60});
  for (const q of ["可以蓋幾層", "找容積用滿的樓層數"]) assert.deepEqual([ask(q).actions, ask(q).params], [["fit"], {}], q);
  assert.deepEqual([ask("最大風險是什麼").actions, ask("都市更新").topics], [["drill"], ["paths"]]);
});
check("coordinates are accepted in either order and only inside Taiwan", () => {
  assert.deepEqual(ask("25.0339, 121.5645").coord, {lng: 121.5645, lat: 25.0339});
  assert.deepEqual(ask("121.5645 25.0339").coord, {lng: 121.5645, lat: 25.0339});
  assert.equal(ask("35.68, 139.76").coord, null);
});
check("conditions become form fields in the form's own units", () => {
  const p = ask("新北市板橋區 基地 800㎡ 容積率300% 獎勵 50% 蓋 12 層 營造 26 萬 30戶 共負多少");
  assert.deepEqual(p.params, {營造單價: 26, 獎勵率: 50, 容積率: 300, 基地面積: 800, 戶數: 30, 地上樓層: 12});
  assert.deepEqual(p.metrics, ["shared_cost_ratio"]);
  assert.deepEqual(p.places.map(x => x.town), ["板橋區"]);
  assert.equal(ask("基地 1,200 平方公尺").params.基地面積, 1200);
  const ping = ask("基地 300 坪 房價 95 萬/坪").params;
  assert.equal(ping.住宅單價, 95);
  assert.ok(Math.abs(ping.基地面積 - 991.74) < .01, "1 ping is 400/121 square metres");
});
check("market changes are percentages with a sign", () => {
  assert.deepEqual(ask("房價跌10%").changes, [{key: "住宅單價", percent: -10}]);
  assert.deepEqual(ask("房價漲一成").changes, [{key: "住宅單價", percent: 10}]);
  assert.deepEqual(ask("房價跌 10% 營造漲 15%").changes, [{key: "住宅單價", percent: -10}, {key: "營造單價", percent: 15}]);
});
check("layers, topics and commands", () => {
  assert.deepEqual(ask("板橋區 土壤液化").layersOn, ["SoilLiquefaction"]);
  assert.deepEqual(ask("關掉土壤液化").layersOff, ["SoilLiquefaction"]);
  assert.deepEqual(ask("近 30 天地震").layersOn, ["quake"]);
  assert.equal(ask("清除圖層").clearLayers, true);
  assert.deepEqual(ask("第二戶房貸成數").topics, ["credit"]);
  assert.deepEqual(ask("危老 同意門檻").topics, ["paths"]);
  assert.deepEqual(ask("我的案件").actions, ["cases"]);
  assert.deepEqual(ask("可以做嗎").metrics, ["verdict"]);
  assert.deepEqual([ask("風險演練").actions, ask("有哪些風險").actions], [["drill"], ["drill"]]);
});
check("every example chip and the placeholder are understood", () => {
  const chips = JSON.parse(/var CHIPS = (\[[^\]]+\])/.exec(desk)[1]).concat(/placeholder="例：([^"]+)"/.exec(html)[1]);
  assert.ok(chips.length >= 6);
  for (const q of chips) assert.equal(ask(q).unknown, null, q);
});
check("hostile input stays text", () => {
  const q = ask('<img src=x onerror=1> ' + "區".repeat(500));
  assert.ok(q.text.length <= 200);
  assert.match(desk, /看不懂「" \+ esc\(q\.unknown\)/);
  assert.match(desk, /'<p class="ask-q">' \+ esc\(question\)/);
});

// ── data and sources ──
check("the gazetteer covers Taiwan's 22 counties and 368 townships with public areas only", () => {
  assert.equal(G.length, 368);
  assert.equal(new Set(G.map(t => t[1])).size, 22);
  assert.ok(G.every(t => t.length === 6 && /^\d{8}$/.test(t[0]) && t[3] > 118 && t[3] < 123 && t[4] > 21.5 && t[4] < 26.6));
  const topo = JSON.parse(read("apps/web/land-boundaries.json"));
  assert.deepEqual(topo.objects.towns.geometries.map(g => g.id).sort(), G.map(t => t[0]).sort());
  assert.ok(topo.objects.towns.geometries.every(g => Object.keys(g).sort().join() === "arcs,id,type"), "no extra properties");
});
check("every layer names its source and what it cannot tell you", () => {
  assert.ok(S.LAYERS.length >= 8);
  for (const l of S.LAYERS) assert.ok(l.name && l.source && l.note.length > 8 && ["wmts", "quake", "price"].includes(l.kind) && S.GROUPS.includes(l.group), l.id);
  assert.match(S.layer("LANDSECT").note, /不是逐筆地號/);
  assert.match(S.layer("SoilLiquefaction").note, /不能當個案/);
});
check("district prices are aggregates of at least 20 sales, with no single transaction", () => {
  const source = read("apps/web/land-prices.js"), codes = new Set(G.map(t => t[0])), counties = new Set(G.map(t => t[1]));
  assert.ok(Object.keys(P.towns).length > 150 && Object.keys(P.towns).every(c => codes.has(c)) && Object.keys(P.counties).every(c => counties.has(c)));
  for (const pair of [...Object.values(P.towns), ...Object.values(P.counties)]) {
    assert.equal(pair.length, 2);
    for (const p of pair) if (p) assert.ok(p.length === 4 && p[1] <= p[0] && p[0] <= p[2] && p[3] >= P.min && P.min >= 20 && p[0] > 1 && p[0] < 1000);
  }
  assert.ok(!/[路街巷號]|建案名稱/.test(strip(source)), "no address or project name");
  assert.match(desk, /中位數不是個案估價/);
});
check("road prices are aggregates of at least 20 sales with no house number", () => {
  const R = require(resolve(root, "apps/web/land-road-prices.js")), codes = new Set(G.map(t => t[0]));
  assert.deepEqual([R.from, R.to, R.min], [P.from, P.to, P.min], "same source period as the district figures");
  const all = Object.values(R.towns).flatMap(t => Object.keys(t));
  assert.ok(all.length > 500);
  // 和段名守衛清單同字的公開路名也要有行情；樣式從守衛讀，不在這裡另寫一份。
  const guard = new RegExp(read("check_no_real_names.sh").match(/^NAMES="([^"]+)"/m)[1]);
  assert.ok(all.some(r => guard.test(r)), "public roads that share a word with the guard list are included");
  for (const [code, roads] of Object.entries(R.towns)) {
    assert.ok(codes.has(code), code);
    for (const [road, pair] of Object.entries(roads)) {
      assert.match(road, /^[\u4e00-\u9fff]+(?:路|街|大道)(?:[一二三四五六七八九十]+段)?$/);
      assert.ok(pair[0] || pair[1]);
      for (const p of pair) if (p) assert.ok(p.length === 4 && p[1] <= p[0] && p[0] <= p[2] && p[3] >= R.min, road);
    }
  }
});
check("zoning limits come from dated official documents; other districts say there is no record", () => {
  const Z = require(resolve(root, "apps/web/land-zoning.js")), codes = new Set(G.map(t => t[0]));
  for (const [code, town] of Object.entries(Z.TOWNS)) {
    assert.ok(codes.has(code)); assert.match(town.checked, /^\d{4}-\d\d-\d\d$/);
    for (const plan of town.plans) {
      assert.match(plan.url, /^https:\/\/[a-z.]+\.gov\.tw\//); assert.match(plan.date, /^\d{4}-\d\d-\d\d$/);
      for (const [name, cover, far] of plan.zones) assert.ok(name && cover > 0 && cover <= 100 && far >= cover && far < 1000, plan.name + name);
    }
  }
  const view = {esc: String, link: "官方圖台", now: "建蔽率 55%、容積率 300%", isDefault: true};
  const known = Z.html({...view, code: "68000010", label: "桃園市桃園區"}), none = Z.html({...view, code: "63000030", label: "台北市大安區"});
  assert.match(known, /哪一份、哪個分區/); assert.match(known, /這是預設值，不是這塊地的資料/);
  assert.match(none, /本站沒有收錄「台北市大安區」/); assert.ok(!/<button/.test(none), "no number is offered without a source");
  for (const [, q] of known.matchAll(/data-ask="([^"]+)"/g)) assert.deepEqual(Object.keys(ask(q).params).sort(), ["容積率", "建蔽率"].sort(), q);
});
check("price questions, rankings and the strategy summary are understood", () => {
  assert.deepEqual(ask("板橋區 房價").layersOn, ["priceNew"]);
  assert.deepEqual(ask("板橋區 成屋行情").layersOn, ["priceOld"]);
  assert.deepEqual([ask("新北市 預售房價 排行").layersOn, ask("新北市 預售房價 排行").actions], [["priceNew"], ["rank"]]);
  assert.deepEqual(ask("板橋區 策略摘要").actions, ["summary"]);
  assert.deepEqual([ask("房價 95").layersOn, ask("房價 95").params], [[], {住宅單價: 95}], "a stated price is an input, not a price question");
  assert.deepEqual(ask("房價跌 10%").layersOn, []);
  assert.deepEqual(ask("實價登錄").actions, ["sources"]);
});
check("the price map is one hue in even steps, reversed for the dark theme", () => {
  const {breaks, light, dark} = S.PRICE, lum = h => [1, 3, 5].reduce((t, i, k) => t + parseInt(h.slice(i, i + 2), 16) * [.2126, .7152, .0722][k], 0);
  assert.equal(light.length, breaks.length + 1); assert.deepEqual([...light].reverse(), dark);
  assert.ok(light.every((c, i) => !i || lum(c) < lum(light[i - 1])), "darker means dearer");
});
check("official links come from the user's source list and are https", () => {
  assert.ok(S.LINKS.every(l => /^https:\/\//.test(l.url) && S.LEVELS.includes(l.level)));
  for (const c of ["台北市", "新北市", "桃園市"]) assert.ok(S.linksFor(c).covered, c);
  const other = S.linksFor("台南市");
  assert.ok(!other.covered && other.national.length >= 5, "counties without a list say so and fall back to national systems");
  assert.match(desk, /的專屬系統還沒整理/);
});

// ── boundaries ──
check("only the map sub-page reaches the network, and only the hosts in its policy", () => {
  for (const [name, code] of [["land-desk", desk], ["land-assistant", assistant], ["home-sandbox", strip(read("apps/web/home-sandbox.js"))]]) assert.ok(!/fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|new Image/.test(code), name);
  const policy = /Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
  assert.match(policy, /default-src 'none'/); assert.match(policy, /script-src 'self';/);
  const allowed = new Set([...policy.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map(m => m[1]));
  const used = new Set([...map.matchAll(/"https:\/\/([a-z0-9.-]+)\//g)].map(m => m[1]));
  for (const h of used) assert.ok(allowed.has(h) || ["openfreemap.org", "www.openstreetmap.org"].includes(h), "undeclared host " + h);
  for (const h of allowed) assert.ok(used.has(h) || h === "tiles.openfreemap.org", "unused host " + h);
});
check("requests carry coordinates or a typed place name, never case data", () => {
  assert.ok(!/案件名稱|roster|owners|CaseBus|uros\.workflow/.test(map));
  assert.match(map, /credentials: "omit"/);
  assert.match(desk, /if \(!allowSearch\)/, "a place search needs an explicit press the first time");
  assert.match(desk, /座標會送到國土測繪中心/);
});
check("messages are same-origin and checked on both sides", () => {
  assert.match(desk, /e\.source !== frame\.contentWindow \|\| e\.origin !== location\.origin/);
  assert.match(map, /e\.source !== parent \|\| e\.origin !== location\.origin/);
  assert.ok(!/postMessage\([^)]*"\*"/.test(desk + map));
});
check("no development formula in the desk, the parser or the map", () => {
  for (const code of [desk, assistant, map]) {
    for (const re of [/允建容積\s*=/, /容積餘量\s*=/, /總銷\s*[*/]\s*[\w(]/, /容積率\s*[*/]\s*[\w(]/, /獎勵率\s*[*/]\s*[\w(]/, /\bIRR\b/]) assert.ok(!re.test(code), re);
    assert.ok(!/\b(?:r|a|b|result)\.[a-z]+_[a-z_]+\s*[*/+-]\s*[\w(]/.test(code), "Core result fields are never used in arithmetic");
  }
  assert.match(desk, /W\.run\(\{ 地上樓層: n \}\)/, "the full-allowance height is searched with Core, not derived");
});
check("a verdict is only quoted from the decision engine's bound snapshot", () => {
  assert.match(desk, /if \(v && v\.bound && v\.items\[0\]\.value\)/);
  assert.match(desk, /判定需要地主清冊、管理費與我方收支/);
});
check("the ask box says it is not an AI, and the drawn outline says it is not a survey", () => {
  assert.match(desk, /固定規則比對，不是 AI/);
  assert.match(desk, /不是地籍測量成果/);
  assert.match(desk, /不是配置建議/);
});
check("the map library is pinned and never committed", () => {
  const lock = JSON.parse(read("tools/land-map/maplibre.lock.json"));
  assert.match(lock.integrity, /^sha512-/); assert.equal(lock.license, "BSD-3-Clause");
  assert.ok(Object.values(lock.files).every(n => lock.sha256[n]));
  assert.match(map, /import\("\.\/land-map-vendor\/maplibre-gl\.mjs"\)/);
});
console.log(`LAND MAP: ${count} passed`);
