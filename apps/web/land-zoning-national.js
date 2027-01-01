/* 沒有分區範圍檔的地方，能用官方資料講到哪裡。
   都市計畫區外：國土測繪中心的非都市土地分區圖與使用地類別圖（110 年 4 月）讀那一點的顏色，對照官方圖例。
   都市計畫區內：只有各縣市施行細則的建蔽率上限；容積率寫在各計畫書裡，不拿別處的數字代替。
   這裡只查表，不算開發量。圖例：maps.nlsc.gov.tw/demo/20140924.png、20140925.png。 */
(function (root) {
  "use strict";
  var MOJ = "https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=";
  var PAINT = { zone: "nURBAN1", use: "nURBAN2", date: "110 年 4 月" };
  var NONURBAN = {
    rule: "非都市土地使用管制規則第 9 條",
    date: "2026-05-27",
    url: MOJ + "D0060013",
    define: "區域計畫法施行細則第 13 條",
    // 編定種類：[建蔽率 %, 容積率 %]
    uses: {
      甲種建築用地: [60, 240],
      乙種建築用地: [60, 240],
      丙種建築用地: [40, 120],
      丁種建築用地: [70, 300],
      窯業用地: [60, 120],
      交通用地: [40, 120],
      遊憩用地: [40, 120],
      殯葬用地: [40, 120],
      特定目的事業用地: [60, 180],
    },
  };
  var ZONE_COLOR = {
    ffff00: "特定農業區",
    ffa500: "一般農業區",
    ff0000: "鄉村區",
    730000: "工業區",
    267300: "森林區",
    "4ce600": "山坡地保育區",
    ff00c5: "風景區",
    "73004c": "國家公園區",
    "00c5ff": "特定專用區",
    "002673": "河川區",
    666666: "海域區",
  };
  // 實色一種顏色；斜線是底色加線色。甲、乙、丙種建築用地在官方圖例上同色，要配合分區才分得出來。
  var BUILDING = "甲、乙或丙種建築用地";
  var USE_COLOR = {
    fff100: "農牧用地",
    "81292d": "丁種建築用地",
    e60012: BUILDING,
    a50082: "暫未編定",
    "00a7ea": "養殖用地",
    "70b52c": "林業用地",
    "0075c2": "鹽業用地",
    e85298: "遊憩用地",
    "00693e+81292d": "窯業用地",
    "00693e+e60012": "特定目的事業用地",
    "231815+b5b5b6": "殯葬用地",
    "00693e+70b52c": "國土保安用地",
    "00693e+ffffff": "生態保護用地",
    "231815+ffffff": "古蹟保存用地",
    "0075c2+ffffff": "水利用地",
    "81292d+ffffff": "交通用地",
    "757cbb+81292d": "礦業用地",
  };
  /* colors：那一點周圍 9×9 像素裡出現的顏色 [[hex, 個數], …]，透明的不算。
     回傳名稱；沒有資料回 ""；兩種以上混在一起又不在圖例裡（靠近界線）回 null；單一顏色但圖例沒有，回 undefined。 */
  function named(colors, table) {
    var all = (colors || []).reduce(function (sum, c) {
        return sum + c[1];
      }, 0),
      main = (colors || []).filter(function (c) {
        return c[1] >= all * 0.04;
      });
    if (!main.length) return "";
    var key = main
      .map(function (c) {
        return c[0];
      })
      .sort()
      .join("+");
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : main.length > 1 ? null : undefined;
  }
  /* 甲乙丙怎麼分，照區域計畫法施行細則第 13 條。農業區內的建築用地要看是不是山坡地，圖上看不出來，所以兩種都列。 */
  function kinds(zone) {
    if (zone === "鄉村區") return ["乙種建築用地"];
    if (/森林|山坡地|風景/.test(zone)) return ["丙種建築用地"];
    if (/農業區/.test(zone)) return ["甲種建築用地", "丙種建築用地"];
    return ["甲種建築用地", "乙種建築用地", "丙種建築用地"];
  }
  /* paint：地圖頁讀回來的兩張圖 { zone:[…], use:[…] }，讀不到是 null。
     state：none＝沒讀；failed＝讀不到；outside＝兩張圖都沒有資料；edge＝靠近界線；ready＝判得出來。 */
  function read(paint) {
    if (paint === undefined) return { state: "none" };
    if (!paint) return { state: "failed" };
    var zone = named(paint.zone, ZONE_COLOR),
      use = named(paint.use, USE_COLOR);
    if (zone === undefined || use === undefined) return { state: "failed" }; // 官方換了配色：寧可說讀不到
    if (zone === "" && use === "") return { state: "outside" };
    if (use === null || zone === null) return { state: "edge", zone: zone || "", use: use || "" };
    var list = use === BUILDING ? kinds(zone) : use ? [use] : [];
    return {
      state: "ready",
      zone: zone,
      use: use === BUILDING && list.length === 1 ? list[0] : use,
      limits: list
        .filter(function (k) {
          return NONURBAN.uses[k];
        })
        .map(function (k) {
          return [k].concat(NONURBAN.uses[k]);
        }),
    };
  }

  // 都市計畫區內、沒有範圍檔的縣市：施行細則的建蔽率上限。容積率由各計畫書訂，所以不給可以直接試算的數字。
  var PROVINCE = {
    rule: "都市計畫法臺灣省施行細則第 32、34 條",
    date: "2026-08-12",
    url: MOJ + "D0070012",
    cover: [
      ["住宅區", 60],
      ["商業區", 80],
    ],
    far:
      "容積率以都市計畫書為準。計畫書沒寫的，住宅區最高 120% 到 240%、商業區最高 180% 到 320%，" +
      "看居住密度和鄰里公共設施的比例。計畫書也可能把建蔽率訂得更低。",
  };
  var NEWTAIPEI = {
    rule: "都市計畫法新北市施行細則附表一（第 36 條）",
    date: "2025-11-05",
    url: "https://web.law.ntpc.gov.tw/Scripts/FLAWDAT01.aspx?lncode=1C0150108",
    cover: [
      ["住宅區", 50],
      ["商業區", 70],
    ],
    far: "容積率由各都市計畫書訂定，全市沒有共同的數字。",
  };
  var BYLAWS = { 65000: NEWTAIPEI };
  // 臺灣省的 14 個縣市：代碼 10 開頭。金門、連江不屬於臺灣省，沒有收錄。
  function bylaw(code) {
    var city = String(code || "").slice(0, 5);
    return BYLAWS[city] || (/^10/.test(city) ? PROVINCE : null);
  }
  var api = {
    PAINT: PAINT,
    NONURBAN: NONURBAN,
    ZONE_COLOR: ZONE_COLOR,
    USE_COLOR: USE_COLOR,
    PROVINCE: PROVINCE,
    BYLAWS: BYLAWS,
    read: read,
    bylaw: bylaw,
  };
  root.LandZoningNational = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
