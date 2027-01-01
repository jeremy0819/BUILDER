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

check("the dangerous-building deadline is compared with the reader's own date", () => {
  const scope = {};
  new Function("self", read("apps/web/consent-rules.js"))(scope);
  const C = scope.ConsentRules, rule = C.rule("危老"), on = (y, m, d) => C.deadlineText(rule, new Date(y, m - 1, d, 23, 50));
  assert.match(on(2026, 12, 29), /還有 153 天/);
  assert.match(on(2027, 5, 31), /今天是最後一天/);
  assert.match(on(2027, 6, 1), /已經過了/);
  assert.equal(C.deadlineText(C.rule("都更")), "");
});

check("a joint-building split and site costs are read as inputs, not as results", () => {
  const p = q => ask(q).params;
  for (const [q, share] of [["地主分六成", 60], ["地主分 55%", 55], ["建商分 4 成", 60], ["合建 地主可以分到6成", 60]])
    assert.deepEqual(p(q), { 地主分配比例: share, mode: "合建" }, q);
  for (const q of ["地主分回 60%", "地主分回多少", "地主分 0 成", "地主分 100%", "建商分多少"]) assert.ok(!("地主分配比例" in p(q)), q);
  assert.deepEqual(p("拆除費用800萬 鑽探費30萬 鄰房鑑定費 60 萬"), { 拆除費用: 800, 鑽探費用: 30, 鄰房鑑定費用: 60 });
  assert.deepEqual(p("地質改良 1200 萬"), { 其他工程費用: 1200 });
  assert.equal(p("拆除工程 0.1 億").拆除費用, 1000);
  assert.ok(!("拆除費用" in p("拆除 5 戶")), "a count of buildings is not a cost");
});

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
check("basements, parking and transfer cost are conditions too", () => {
  assert.deepEqual(ask("地上 12 層 地下 4 層 車位 60 容積移轉 500 容積移轉費用 0.6 億").params,
    {容積移轉費用: 6000, 容積移轉: 500, 地上樓層: 12, 地下樓層: 4, 車位數: 60});
  assert.deepEqual(ask("容移代金 900 萬").params, {容積移轉費用: 900}, "the fee is not read as floor area");
});
check("the consent question is answered by Core, not by a topic card", () => {
  for (const q of ["同意要幾戶", "要幾戶才能同意", "同意門檻", "30 戶要多少戶同意"]) assert.deepEqual([ask(q).actions, ask(q).topics, ask(q).unknown], [["consent"], [], null], q);
  assert.deepEqual(ask("防災都更").actions, ["disaster"]);
  assert.match(desk, /need\.required/);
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
  assert.match(desk, /看不懂「" \+ esc\(q\.text\.slice\(0, 40\)\)/);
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
const Z = require(resolve(root, "apps/web/land-zoning.js"));
const ZONES = {63000: require(resolve(root, "apps/web/land-zones-taipei.js")), 68000: require(resolve(root, "apps/web/land-zones-taoyuan.js"))};
const zoneView = (code, more) => ({esc: String, link: "到官方圖台", label: "某區", now: "建蔽率 55%、容積率 300%", isDefault: true, code, state: "none", ...more});
const BANQIAO_HOME = [121.455, 25.0028];
const zoneAt = (code, point, outline) => {
  const data = ZONES[Z.city(code)];
  return zoneView(code, {state: "ready", date: data.date, near: data.near, found: Z.locate(data, point, outline)});
};
const inside = view => view.found.inside.map(i => i.name);
check("zoning limits come from dated official documents, and every offered number can be read back", () => {
  const codes = new Set(G.map(t => t[0])), cities = new Set(G.map(t => Z.city(t[0])));
  const limits = (zones, where) => {
    for (const [name, cover, far] of zones) assert.ok(name && cover > 0 && cover <= 100 && far >= cover && far < 1000, where + name);
  };
  const dated = x => { assert.match(x.url, /^https:\/\/[a-z.-]+\.gov\.t(?:w|aipei)\//); assert.match(x.date, /^\d{4}-\d\d-\d\d$/); };
  for (const [code, town] of Object.entries(Z.TOWNS)) {
    assert.ok(codes.has(code)); assert.match(town.checked, /^\d{4}-\d\d-\d\d$/);
    for (const plan of town.plans) { dated(plan); limits(plan.zones, plan.name); }
  }
  for (const [code, city] of Object.entries(Z.CITIES)) { assert.ok(cities.has(code), code); dated(city); limits(city.zones, city.name); }
  const pages = [Z.html(zoneView("68000010")), Z.html(zoneView("63000030")), Z.html(zoneView("64000010"))];
  for (const page of pages) {
    const offers = [...page.matchAll(/data-ask="([^"]+)"/g)];
    assert.ok(offers.length >= 10); assert.match(page, /是預設值，不是這塊地的資料/);
    for (const [, q] of offers) assert.deepEqual(Object.keys(ask(q).params).sort(), ["容積率", "建蔽率"].sort(), q);
  }
  assert.match(pages[2], /沒有高雄市的分區範圍/); assert.match(pages[2], /以計畫書為準/);
  const none = Z.html(zoneView("66000010", {label: "台中市中區"}));
  assert.match(none, /本站沒有收錄「台中市中區」/); assert.ok(!/<button/.test(none), "no number is offered without a source");
});
check("a point is matched to its zone, holes and nearby lines included", () => {
  // 100 公尺見方，中間挖掉 40 公尺見方；右邊緊鄰另一區。
  const number = v => {
    let out = "", rest = v < 0 ? ~(v << 1) : v << 1;
    for (; rest >= 32; rest >>= 5) out += String.fromCharCode((32 | rest & 31) + 63);
    return out + String.fromCharCode(rest + 63);
  };
  const enc = ring => ring.map(p => p.map(v => Math.round(v * 1e5)))
    .map((p, i, all) => p.map((v, k) => number(v - (i ? all[i - 1][k] : 0))).join("")).join("");
  const at = (x, y) => [121 + x / (111320 * Math.cos(24 * Math.PI / 180)), 24 + y / 110574];
  const box = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)];
  const data = {near: 20, zones: [["甲", "", [enc(box(0, 0, 100, 100)) + "," + enc(box(30, 30, 70, 70))]], ["乙", "", [enc(box(100, 0, 200, 100))]]]};
  const look = (p, o) => { const f = Z.locate(data, p, o); return [f.inside.map(i => i.name), f.near.map(i => i.name)]; };
  assert.deepEqual(look(at(15, 50)), [["甲"], []]);
  assert.deepEqual(look(at(50, 50)), [[], ["甲"]], "a hole is not part of the zone");
  assert.deepEqual(look(at(90, 50)), [["甲"], ["乙"]], "the zone across the line is reported too");
  assert.deepEqual(look(at(400, 50)), [[], []]);
  assert.deepEqual(look(at(100, 80), box(80, 75, 120, 95))[0].sort(), ["乙", "甲"], "an outline across the line touches both");
  assert.deepEqual(look(at(85, 85), box(72, 72, 101, 98))[0], ["甲"], "two metres of drawing error is not a second zone");
});
check("Taipei: the zone and its limits follow the point; special zones get no number", () => {
  const park = zoneAt("63000030", [121.5355, 25.03]);
  assert.deepEqual(inside(park), ["公園用地"]);
  assert.match(Z.html(park), /不是住宅區或商業區/); assert.equal(Z.brief(park)[0], "使用分區");
  const only = name => zoneView("63000030", {state: "ready", date: "2025-01", near: 20, found: {inside: [{name, was: "", metres: 40, count: 1}], near: []}});
  const three = Z.html(only("第三種住宅區")).split("<details")[0], four = Z.html(only("第四之一種住宅區")), shop = Z.html(only("第三種商業區"));
  assert.match(three, /建蔽率 45% 容積率 225%/); assert.equal(three.match(/<button/g).length, 1);
  assert.match(four, /16 公尺以下時，容積率上限降為 300%/); assert.match(shop, /最寬道路的公尺數 × 50%/);
  const special = Z.html(only("第三種商業區(特)")).split("<details")[0];
  assert.ok(!/<button/.test(special)); assert.match(special, /不拿一般分區的數字代替/);
  assert.match(Z.html(zoneView("63000030", {state: "ready", date: "2025-01", near: 20, found: {inside: [], near: []}})), /不在分區範圍裡/);
  const known = new Set(ZONES[63000].zones.map(z => z[0]));
  for (const [name] of Z.CITIES[63000].zones) assert.ok(known.has(name), name + " is spelled as in the zoning file");
});
check("Taoyuan: the plan follows the point, and a point near a line lists both plans", () => {
  const ids = new Set(Z.TOWNS[68000010].plans.map(p => p.id));
  assert.deepEqual(new Set(ZONES[68000].zones.map(z => z[0])), ids, "every recorded plan has a boundary");
  // 公開地標的座標取自 OpenStreetMap。
  const landmarks = [["桃園車站", [121.3135, 24.9893], "taoyuan"], ["桃園市政府", [121.30168, 24.9928], "taoyuan"], ["會稽國中", [121.31343, 25.01714], "nankan"],
    ["桃園地方法院", [121.28993, 25.00645], "zhonglu"], ["桃園展演中心", [121.29872, 25.01755], "arts"]];
  for (const [name, point, id] of landmarks)
    assert.deepEqual(inside(zoneAt("68000010", point)), [id], name);
  const edge = zoneAt("68000010", [121.3015, 25.0165]);
  assert.deepEqual([inside(edge), edge.found.near.map(n => n.name)], [["nankan"], ["arts"]]);
  assert.match(Z.html(edge), /可能屬於下面 2 份計畫其中一份/); assert.match(Z.brief(edge)[1], /靠近範圍線/);
  const out = zoneAt("68000020", [121.22, 24.95]);
  assert.match(Z.html(out), /不在本站收錄的 12 份細部計畫範圍內/); assert.ok(!/<button/.test(Z.html(out)));
  for (const id of ids) assert.ok(Z.html({...edge, found: {inside: [{name: id, was: "", metres: 99, count: 1}], near: []}}).includes("在下面這份細部計畫裡"), id);
});
const N = require(resolve(root, "apps/web/land-zoning-national.js"));
const solid = hex => [[hex, 81]], hatch = (a, b) => [[a, 65], [b, 16]];
check("outside the city plans: the two official maps give the land class, and only the national rule gives numbers", () => {
  const at = (zone, use, code = "10008010") => zoneView(code, {label: "某鎮", paint: {zone, use}});
  const offers = view => [...Z.html(view).matchAll(/data-ask="([^"]+)" data-zone="([^"]+)" data-from="([^"]+)"/g)].map(m => m.slice(1));
  // 甲、乙、丙種在官方圖上同色，要靠分區分；農業區分不出甲種或山坡地的丙種，兩個都列。
  assert.deepEqual(offers(at(solid("ff0000"), solid("e60012"))), [["建蔽率 60% 容積率 240%", "乙種建築用地", "非都市土地使用管制規則第 9 條"]]);
  assert.deepEqual(offers(at(solid("4ce600"), solid("e60012"))).map(o => o.slice(0, 2)), [["建蔽率 40% 容積率 120%", "丙種建築用地"]]);
  assert.deepEqual(offers(at(solid("ffa500"), solid("e60012"))).map(o => o[1]), ["甲種建築用地", "丙種建築用地"]);
  assert.match(Z.html(at(solid("ffa500"), solid("e60012"))), /編定使用種類/);
  for (const [use, say] of [["fff100", /不是建築用地/], ["81292d", /給工廠用的，不能蓋住宅/]]) {
    assert.deepEqual(offers(at(solid("ffff00"), solid(use))), [], "no number is offered for land that cannot hold homes");
    assert.match(Z.html(at(solid("ffff00"), solid(use))), say);
  }
  assert.match(Z.html(at(solid("ffff00"), hatch("81292d", "ffffff"))), /多半是道路/);
  assert.equal(N.read({zone: solid("ffff00"), use: hatch("e60012", "00693e")}).use, "特定目的事業用地", "hatching is not the solid class of the same colour");
  // 靠近界線、讀不到、不在非都市土地範圍，三種都要說清楚，不猜。
  assert.match(Z.html(at(solid("ffff00"), [["fff100", 40], ["e60012", 30], ["00693e", 11]])), /靠近兩種用地的界線/);
  assert.equal(N.read({zone: solid("ffff00"), use: [["fff100", 79], ["123456", 2]]}).use, "農牧用地", "a stray pixel is ignored");
  assert.match(Z.html(zoneView("66000010", {paint: null})), /分區圖讀不到/);
  assert.equal(N.read({zone: solid("123456"), use: solid("fff100")}).state, "failed", "a colour missing from the legend is not guessed");
  const city = zoneView("10017010", {label: "基隆市中正區", paint: {zone: [], use: []}});
  assert.match(Z.html(city), /多半在都市計畫區內/); assert.match(Z.html(city), /住宅區 60%、商業區 80%/);
  assert.deepEqual(offers(city), [], "a coverage limit alone is not offered as a pair of numbers");
  // 官方資料說在都市計畫區外，就不再列那個城市的住宅區清單。
  assert.ok(!/住一/.test(Z.html(at(solid("ff0000"), solid("e60012"), "64000380"))));
  for (const [name, [cover, far]] of Object.entries(N.NONURBAN.uses)) assert.ok(name.endsWith("用地") && cover <= 70 && far >= cover && far <= 300, name);
  for (const law of [N.NONURBAN, N.PROVINCE, ...Object.values(N.BYLAWS)]) {
    assert.match(law.url, /^https:\/\/[a-z.-]+\.gov\.tw\//); assert.match(law.date, /^\d{4}-\d\d-\d\d$/);
  }
  assert.equal(N.bylaw("65000010").cover[0][1], 50); assert.equal(N.bylaw("09020010"), null, "Kinmen is not under the provincial rule");
});
check("the zone handed to the rule list is one zone with its source, or nothing", () => {
  const rural = {zone: solid("ff0000"), use: solid("e60012")};
  assert.deepEqual(Z.zoneOf(zoneView("10008010", {paint: rural})), {name: "鄉村區，乙種建築用地", from: "國土測繪中心非都市土地圖（110 年 4 月）"});
  assert.equal(Z.zoneOf(zoneAt("63000030", [121.5355, 25.03])).name, "公園用地");
  assert.equal(Z.zoneOf(zoneView("63000030")), null);
  assert.equal(Z.zoneOf(zoneAt("68000010", [121.3135, 24.9893])), null, "a plan boundary is not a zone");
});
check("New Taipei: a point gets its zone and plan, and a limit only when that plan's rules were read", () => {
  const data = require(resolve(root, "apps/web/zones/65000010.js"));
  const at = (point, outline) => zoneView("65000010", {
    state: "ready", date: data.date, near: data.near, found: Z.locate(data, point, outline), plan: Z.planAt(data, point),
  });
  assert.equal(Z.keyOf("65000010"), "65000010"); assert.equal(Z.fileOf("65000010"), "zones/65000010.js");
  assert.equal(Z.fileOf("65000"), null, "a whole city has no single file");
  const home = at(BANQIAO_HOME);
  assert.deepEqual([home.found.inside.map(i => i.name), home.plan], [["住宅區"], "板橋都市計畫"]);
  assert.match(Z.html(home), /臨路不到 8 公尺/); assert.match(Z.html(home), /2023-12-26/); assert.match(Z.brief(home)[1], /容積率 300%，臨路不到 8 公尺 200%/);
  assert.deepEqual(Z.siteOf(home), {names: ["住宅區"], blocked: false, cap: {cover: 50, far: 300, rule: "板橋土管要點第五點"}});
  // 計畫書沒讀過：只說分區、計畫和建蔽率上限，不給容積率。
  const unread = at([121.4417, 25.0053]);
  assert.equal(unread.plan, "板橋(浮洲地區)都市計畫"); assert.equal(Z.siteOf(unread).cap, null);
  assert.ok(!/data-ask/.test(Z.html(unread)), "no far is offered for a plan nobody read"); assert.match(Z.html(unread), /浮洲地區/);
  assert.equal(N.planLimit("板橋(浮洲地區)都市計畫", "第二種住宅區"), null); assert.equal(N.planLimit("板橋都市計畫", "不存在"), null);
  // 農業區、道路用地不能蓋住宅，試算上方要提醒。
  assert.equal(Z.siteOf(at([121.4485, 24.9934])).blocked, true);
  // 描到兩種以上的分區：列出來，不給上限。
  const k = 150 / 111000, [x, y] = BANQIAO_HOME, wide = at(BANQIAO_HOME, [[x - k, y - k], [x + k, y - k], [x + k, y + k], [x - k, y + k]]);
  assert.ok(Z.siteOf(wide).names.length > 1); assert.equal(Z.siteOf(wide).cap, null); assert.match(Z.brief(wide)[1], /還碰到/);
  for (const [name, plan] of Object.entries(N.PLANS)) {
    assert.match(plan.url, /^https:\/\/[a-z.-]+\.ntpc\.gov\.tw\//, name); assert.match(plan.date, /^\d{4}-\d\d-\d\d$/);
    for (const [zone, [cover, far]] of Object.entries(plan.zones)) {
      assert.ok(cover > 0 && cover <= 100 && far >= cover && far < 1000, name + zone);
      const limit = N.planLimit(name, zone);
      assert.ok(limit.narrow === null || limit.narrow < far, name + zone);
    }
  }
});
check("questions with a fixed answer are answered, and do not change the inputs", () => {
  const F = require(resolve(root, "apps/web/land-faq.js"));
  const cases = {
    "地主要分多少才打平": "split", "建商賺多少": "split", "房價多少才打平": "price", "建議售價": "price", "我家公寓30坪 重建可以分幾坪": "share",
    "權變和合建哪個對地主比較好": "routes", "工期延誤 6 個月": "delay", "電梯和鋼筋交期要多久": "supply", "缺工怎麼辦": "tender",
    "拆除費用要抓多少": "fees", "西屯 車位行情": "parking", "利息算多少": "loan", "營業稅怎麼算": "vat", "幫我清掉資料": "privacy", "這個網站可以做什麼": "about",
  };
  for (const [q, id] of Object.entries(cases)) { assert.deepEqual(ask(q).faq, [id], q); assert.deepEqual(ask(q).params, {}, q); }
  assert.deepEqual(new Set(F.LIST.map(f => f.id)), new Set(Object.values(cases)), "every fixed answer has a test sentence");
  for (const f of F.LIST) for (const q of f.chips || []) assert.equal(ask(q).unknown, null, q);
  for (const word of ["AI 分析", "精準", "成功率"]) assert.ok(!F.LIST.some(f => f.say.includes(word)));
  // 同一句裡有條件也有問題：條件照用，沒套用的要講。
  const both = ask("地下4層 營造漲15% 工期延一年");
  assert.deepEqual([both.params.地下樓層, both.changes[0].percent, both.faq], [4, 15, ["delay"]]);
  assert.deepEqual([ask("地主分七成建商還有賺嗎").params.地主分配比例, ask("地主分七成建商還有賺嗎").faq], [70, ["split"]]);
  assert.deepEqual(ask("電梯補助").topics, ["renew"]); assert.deepEqual(ask("拆除費用 500 萬").params, {拆除費用: 500});
});
check("landowner shares, one flat's size and the standard floor are read the way people write them", () => {
  for (const q of ["地主六建商四", "六四分", "地主60建商40", "地主分 6 成", "分配比例 6:4"]) assert.equal(ask(q).params.地主分配比例, 60, q);
  assert.equal(ask("地主五五分").params.地主分配比例, 50);
  for (const q of ["我家公寓30坪 重建可以分幾坪", "30坪的公寓可以換幾坪"]) {
    assert.equal(ask(q).params.基地面積, undefined, q); assert.equal(ask(q).hints.length, 1, q);
  }
  assert.ok(ask("老公寓 基地 150 坪").params.基地面積 > 495); assert.ok(ask("基地300坪 公寓").params.基地面積 > 991);
  assert.deepEqual(ask("蓋25層 標準層樓板 300").params, {標準樓板: 300, 地上樓層: 25});
  assert.equal(ask("容積率 200 房價 55 戶數 20").params.戶數, 20);
  assert.equal(ask("房價跌一成半會賠嗎").changes[0].percent, -15);
});
check("without an exact position, or without the file, no zone is claimed", () => {
  const rough = zoneView("63000030", {rough: true});
  assert.match(Z.html(rough), /目前只找到路/); assert.equal(Z.brief(rough)[1], "點出位置後判斷");
  assert.match(Z.html(zoneView("63000030", {state: "loading"})), /正在讀取/); assert.match(Z.html(zoneView("63000030", {state: "failed"})), /讀不到/);
  assert.equal(Z.brief(zoneView("66000010")), null); assert.equal(Z.fileOf("64000010"), null);
});
check("zoning can be asked for by name, and a labelled household count is read", () => {
  for (const q of ["分區", "使用分區", "這裡是什麼分區", "板橋區 分區", "丙建"]) assert.ok(ask(q).actions.includes("zoning"), q);
  assert.deepEqual(ask("房價 50 戶數 12").params, {住宅單價: 50, 戶數: 12});
  assert.equal(ask("同意戶數 12").params.戶數, undefined);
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
// 專家實測找到的誤讀：每一句以前都會給錯的數字，或改到不該改的條件。
check("glued place names, consent progress, questions and other areas are read as meant", () => {
  assert.deepEqual(ask("台南庫存").places.map((p) => p.county), ["台南市"]);
  assert.ok(ask("中正區 市況").places.length > 1);
  assert.equal(ask("地主 48 戶").params.戶數, 48);
  for (const q of ["已經有 36 戶同意", "還差 3 戶同意"]) {
    assert.deepEqual(ask(q).params, {}, q);
    assert.ok(ask(q).progress, q);
  }
  assert.equal(ask("48 戶要幾戶同意").params.戶數, 48);
  assert.deepEqual(ask("建商說容積獎勵都給滿 50% 對嗎").params, {});
  for (const q of ["人行廣場 200 平方公尺", "容積移轉 100 坪", "標準層樓板 500 平方公尺"]) assert.equal(ask(q).params.基地面積, undefined, q);
  assert.deepEqual(ask("危老 獎勵率45").params, { 獎勵率: 45, case_type: "danger_building" });
  assert.equal(ask("車位價格 150 萬").params.車位單價, 150);
  assert.ok(ask("不要危老").negated);
  assert.deepEqual([ask("改成合建").params, ask("改成合建").unknown], [{ mode: "合建" }, null]);
  assert.deepEqual(ask("合建要全部人同意嗎").laws, ["negotiated"]);
  assert.deepEqual(ask("危老什麼時候到期").laws, ["danger"]);
});
check("the map starts only after every homepage script has loaded", () => {
  // 地圖繪製會佔住同一條執行緒：先啟動的話，後面的程式要等它畫完，開頁從一秒變成八秒。
  const html = readFileSync(resolve(root, "apps/web/index.html"), "utf8"), desk = readFileSync(resolve(root, "apps/web/land-desk.js"), "utf8");
  assert.match(html, /<iframe id="map-frame" data-src="land-map\.html"/);
  assert.equal([...html.matchAll(/<script src="([^"]+)"/g)].at(-1)[1], "land-desk.js");
  assert.ok(desk.indexOf("frame.src = frame.dataset.src") > desk.lastIndexOf('addEventListener("message"'));
});
check("only the road and house number are looked up, not the words before them", () => {
  const house = "測試路" + 5 + "號";
  assert.equal(ask("幫地主測試甲看他在" + house + "的房子").address, house);
});
check("requests carry coordinates or a typed place name, never case data", () => {
  assert.ok(!/案件名稱|roster|owners|CaseBus|uros\.workflow/.test(map));
  assert.match(map, /credentials: "omit"/);
  assert.match(desk, /if \(!\(allowSearch && plain\) && allowed !== address\)/, "a place search needs an explicit press");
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
  assert.match(desk, /whenCore\(W\.fit\)/, "the full-allowance height is searched with Core, not derived");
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
check("the market simulator only shows Core output and says what it is", () => {
  const sim = read("apps/web/market-scenario.js");
  assert.match(sim, /這是假設推算，不是預測/);
  assert.match(sim, /core\.market\(query\)/);
  for (const re of [/Math\.(?:log|exp|pow)/, /slope|intercept|exit_rate/, /\b(?:stock|sales|supply|index|price)\s*[*/+-]\s*[\w(]/]) assert.ok(!re.test(sim), re);
});
check("questions about stock and future prices reach the market simulator", () => {
  for (const q of ["市況模擬", "新店區 庫存", "桃園市 未來房價", "去化多久", "未來三年的房市", "台中 房市模擬"]) assert.ok(ask(q).actions.includes("market"), q);
  for (const q of ["房價跌10%", "住宅供給", "試算", "台中市 房價"]) assert.ok(!ask(q).actions.includes("market"), q);
});
check("changes, new values, negations and units are told apart", () => {
  const changes = { "房價少10%": { percent: -10 }, "房價+5萬": { amount: 5 }, "房價×0.9": { percent: -10 }, "房價高一成": { percent: 10 }, "房價 85 折": { percent: -15 }, "房價便宜 5 萬": { amount: -5 } };
  for (const [q, want] of Object.entries(changes)) assert.deepEqual([ask(q).changes, ask(q).params], [[{ key: "住宅單價", ...want }], {}], q);
  const values = { "房價80降為70": 70, "房價從70跌到60": 60, "房價 700000 元": 70, "房價 70 萬元": 70, "房價高於 80 萬": 80 };
  for (const [q, want] of Object.entries(values)) assert.deepEqual([ask(q).params, ask(q).changes], [{ 住宅單價: want }, []], q);
  assert.deepEqual(ask("房價 70降10%"), { ...ask("房價 70降10%"), params: { 住宅單價: 70 }, changes: [{ key: "住宅單價", percent: -10 }] });
  for (const q of ["房價別改成60", "不需要危老，房價90", "別開新案件", "無須新案件", "別查液化"]) assert.ok(ask(q).negated, q);
  for (const q of ["需不需要危老", "要不要都更", "蓋別墅"]) assert.ok(!ask(q).negated, q);
  assert.equal(ask("基地 1萬坪").params.基地面積, 33057.85);
  for (const q of ["基地 30*40", "房價 70 元", "容積移轉 30%"]) assert.deepEqual([ask(q).params, ask(q).hints.length], [{}, 1], q);
  assert.deepEqual(ask("退縮 200").skipped, ["退縮 200"]);
  assert.ok(ask("三年後房價").actions.includes("market"));
});
check("questions keep their numbers out of the form, and a changed plan means the later one", () => {
  for (const q of ["容積獎勵 50% 拿得到嗎", "房價 100 萬賣得掉嗎", "房價 80 高嗎", "基地 300 平方公尺可以自己辦都更嗎"]) assert.deepEqual([ask(q).params, ask(q).asking], [{}, true], q);
  assert.deepEqual([ask("面積超過九成還要算人數嗎").params, ask("面積超過九成還要算人數嗎").laws], [{}, ["exemption"]]);
  assert.deepEqual(ask("房價跌10%會賠嗎").changes, [{ key: "住宅單價", percent: -10 }]);
  assert.deepEqual([ask("房價 90 會賺錢嗎").params, ask("房價 90 會賺錢嗎").metrics], [{ 住宅單價: 90 }, ["return_rate"]]);
  for (const q of ["危老改成都更", "危老談不成改走都更"]) assert.deepEqual(ask(q).params, { case_type: "urban_renewal" }, q);
  assert.deepEqual(ask("合建改成權變").params, { mode: "全案管理" });
  assert.deepEqual(ask("危老 房價改成90").params, { 住宅單價: 90, case_type: "danger_building" });
});
check("pasted text becomes a number only when its unit is understood", () => {
  const paste = A.pasted;
  assert.equal(paste("300坪", "㎡").value, 991.74); assert.match(paste("300坪", "㎡").say, /換算成 991.74 ㎡/);
  assert.equal(paste("1,234.5 ㎡", "㎡").value, 1234.5); assert.equal(paste("２２５％", "%").value, 225); assert.equal(paste("70 萬/坪", "萬/坪").value, 70);
  for (const [t, u] of [["基地300坪容積率225", "㎡"], ["700000元", "萬/坪"], ["30%", "㎡"], ["約 20", "戶"]]) assert.equal(paste(t, u).value, null, t);
});
check("the map library is pinned and never committed", () => {
  const lock = JSON.parse(read("tools/land-map/maplibre.lock.json"));
  assert.match(lock.integrity, /^sha512-/); assert.equal(lock.license, "BSD-3-Clause");
  assert.ok(Object.values(lock.files).every(n => lock.sha256[n]));
  assert.match(map, /import\("\.\/land-map-vendor\/maplibre-gl\.mjs"\)/);
});
console.log(`LAND MAP: ${count} passed`);
