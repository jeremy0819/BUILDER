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
  /* 新北市各計畫的土管要點（都是核定公告的原文）：分區 → [建蔽率, 容積率]。分區名稱要完全相同才算，
     例如板橋的「第二種住宅區」屬於別的細部計畫，不在這張表裡。建蔽率沒寫的照施行細則附表一。
     road：臨路不到 8 公尺時的上限 [住宅區, 商業區]，沒有限制是 null；都更案臨路 6 公尺以上可到 240%。 */
  var NTPC = "https://www.planning.ntpc.gov.tw/home.jsp?id=24&act=be4f48068b2b0031&dataserno=";
  function book(point, date, id, zones, road) {
    return { point: point, date: date, url: NTPC + id, zones: zones, road: road || null };
  }
  var NARROW = [200, 320],
    LIVING = [50, 300],
    SPECIAL = [50, 250];
  var PLANS = {
    板橋都市計畫: book(
      "第五點",
      "2023-12-26",
      "68849ec2b2ae8efb8f1020f3e5c6bf70",
      { 住宅區: LIVING, 商業區: [70, 460] },
      NARROW,
    ),
    三重都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efbe2ea96a6255d864b",
      { 住宅區: LIVING, "住宅區(特)": SPECIAL, 商業區: [70, 440] },
      NARROW,
    ),
    中和都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efbc623056541afba9f",
      { 住宅區: LIVING, 商業區: [70, 440] },
      NARROW,
    ),
    永和都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efbb3a775651942aa27",
      { 住宅區: LIVING, 商業區: [70, 440] },
      NARROW,
    ),
    新莊都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efb7ddc164c9cda422b",
      { 住宅區: LIVING, "住宅區(特)": SPECIAL, 商業區: [70, 440] },
      NARROW,
    ),
    新店都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efb28c53168bcab8165",
      {
        第三種住宅區: [50, 280],
        第四種住宅區: LIVING,
        第二種商業區: [70, 420],
        第三種商業區: [70, 440],
        景觀商業區: [60, 300],
      },
      NARROW,
    ),
    樹林都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efbff7766b0cb970b3f",
      { 第一種住宅區: [50, 260], 第二種住宅區: SPECIAL, 第三種住宅區: [50, 120], 商業區: [70, 380] },
      NARROW,
    ),
    汐止都市計畫: book(
      "第四點",
      "2023-12-26",
      "68849ec2b2ae8efbeeabc672f6827cb6",
      { 第一種住宅區: [50, 200], 第二種住宅區: [50, 240], 商業區: [70, 320] },
      [200, null],
    ),
    土城都市計畫: book("第四點", "2024-10-01", "f10b1995803e6e92277a843303ff0502", {
      第一種住宅區: [50, 180],
      第二種住宅區: [50, 240],
      第一種商業區: [70, 240],
      第二種商業區: [70, 320],
      第三種商業區: [70, 300],
    }),
    蘆洲都市計畫: book("第三點", "2022-05-05", "8c87eca730f4002b7fede1facbf25802", {
      住宅區: [50, 200],
      商業區: [60, 320],
    }),
    五股都市計畫: book("第三點", "2020-12-09", "81abc92811fb6876f05932b9ae46fa3e", {
      住宅區: [50, 200],
      商業區: [70, 300],
    }),
    淡水都市計畫: book("第四點", "2020-11-30", "8c137af2735f10ce0dd8324ba9fe9874", {
      住宅區: [50, 200],
      商業區: [70, 320],
    }),
  };
  /* 這個計畫、這個分區的上限；沒收錄回 null。narrow 是臨路不到 8 公尺時的容積率（比一般上限低才有）。 */
  function planLimit(plan, zone) {
    var b = Object.prototype.hasOwnProperty.call(PLANS, plan || "") ? PLANS[plan] : null,
      z = b && Object.prototype.hasOwnProperty.call(b.zones, zone) ? b.zones[zone] : null;
    if (!z) return null;
    var living = zone.indexOf("住宅區") >= 0,
      cap = b.road && b.road[living ? 0 : 1];
    return {
      cover: z[0],
      far: z[1],
      narrow: cap && cap < z[1] ? cap : null,
      renewal: living && cap && cap < z[1] && z[1] >= 240 ? 240 : null,
      rule: plan.replace("都市計畫", "") + "土管要點" + b.point,
      date: b.date,
      url: b.url,
    };
  }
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
    PLANS: PLANS,
    planLimit: planLimit,
    read: read,
    bylaw: bylaw,
  };
  root.LandZoningNational = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
