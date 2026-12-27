/* 土地圖資來源表：地圖能直接疊的公開圖層，以及只能開官方網站查的系統。
   入口清單來自 docs/methodology/圖資來源包-縣市模組.md（使用者提供，連結未逐條實測）；
   本檔只有公開網址與圖層名稱，沒有任何地號、地址或案件資料。 */
(function (root) {
  "use strict";
  var NLSC = "內政部國土測繪中心";
  var GSMMA = "經濟部地質調查及礦業管理中心";
  /* kind: wmts＝國土測繪中心公開圖磚；quake＝USGS 地震目錄；price＝本站彙整的實價統計。
     圖磚代碼、起始縮放層級、資料日期與圖例顏色，2026-12-26 對官方 WMTS 目錄與圖層說明逐一核對。
     solid＝圖磚本身不透明，疊圖時要調淡才看得到底下的路。legend 是官方圖例的顏色；沒有固定顏色意義的圖層不附。 */
  var LAYERS = [
    { id: "priceOld", name: "成屋房價", group: "行情", kind: "price", minzoom: 0, source: "內政部實價登錄（本站彙整）", note: "各行政區住宅大樓、華廈與公寓的成交單價中位數。", words: /(?:新?成屋|中古屋?|二手屋?)的?(?:房價|行情|單價|價格|實價)?/ },
    { id: "priceNew", name: "預售房價", group: "行情", kind: "price", minzoom: 0, source: "內政部實價登錄（本站彙整）", note: "各行政區預售屋的成交單價中位數，不是開價。", words: /預售(?:屋|案)?的?(?:房價|行情|單價|價格|實價)?|(?:房價|行情|實價(?!登錄|查詢)|成交價)(?:地圖|分布)?|(?:房子|房屋)?(?:一坪|每坪)多少錢?/ },
    { id: "LANDSECT", name: "段籍圖", group: "權屬", kind: "wmts", minzoom: 11, source: NLSC, note: "115 年 10 月資料。各地段的外圍線，不是逐筆地號的界線。", legend: [["#0000ff", "地段界線與段名"]], words: /地籍圖?|段籍圖?|地段|地號/ },
    { id: "LAND_OPENDATA", name: "公有土地", group: "權屬", kind: "wmts", minzoom: 13, source: NLSC, note: "114 年 8 月資料。只有管理機關同意公開的公有地，沒標出來的不代表是私有。", legend: [["#e06060", "公有土地與地號"]], words: /公有地|公有土地|國有地|國有土地|公家/ },
    { id: "LUIMAP", name: "國土利用現況", group: "管制", kind: "wmts", minzoom: 11, source: NLSC, note: "調查時的實際使用情形，不是法定分區。點地圖會顯示那一點的用途。", solid: true, words: /土地利用|國土利用|利用現況|現況用途/ },
    { id: "nURBAN1", name: "非都市土地分區", group: "管制", kind: "wmts", minzoom: 9, source: NLSC, note: "只涵蓋都市計畫區以外的土地。都市計畫分區要到官方系統查。", solid: true,
      legend: [["#ffff00", "特定農業區"], ["#ffa500", "一般農業區"], ["#ff0000", "鄉村區"], ["#730000", "工業區"], ["#267300", "森林區"], ["#4ce600", "山坡地保育區"], ["#ff00c5", "風景區"], ["#73004c", "國家公園區"], ["#00c5ff", "特定專用區"], ["#002673", "河川區"], ["#666666", "海域區"]], words: /非都市土地分區|非都市土地|非都市|非都|農地|農業區/ },
    { id: "SoilLiquefaction", name: "土壤液化潛勢", group: "風險", kind: "wmts", minzoom: 9, source: GSMMA, note: "108 年資料，初級精度，不能當個案的工程依據。沒有顏色的地方不在評估範圍。", legend: [["#ff0034", "高潛勢"], ["#ffff00", "中潛勢"], ["#00ff00", "低潛勢"]], words: /土壤液化(?:潛勢)?|液化/ },
    { id: "GeoSensitive", name: "地質敏感區", group: "風險", kind: "wmts", minzoom: 8, source: GSMMA, note: "111 年 12 月資料。山崩與地滑是另一層。開發前要到官方系統正式查詢。", legend: [["#ff0000", "活動斷層"], ["#0000ff", "地下水補注"], ["#00ff00", "地質遺跡"]], words: /地質敏感區?|(?:活動)?斷層|地質|敏感區/ },
    { id: "GeoSensitive2", name: "山崩與地滑", group: "風險", kind: "wmts", minzoom: 9, source: GSMMA, note: "111 年 12 月資料。地質敏感區的一種，開發前要到官方系統正式查詢。", legend: [["#660033", "山崩與地滑"]], words: /山崩(?:與|和)?(?:地滑)?|地滑|坡地災害/ },
    { id: "quake", name: "近 30 天地震", group: "風險", kind: "quake", minzoom: 0, source: "USGS 地震目錄", note: "規模 4 以上，自動定位可能會再修正。臺灣官方震度以中央氣象署為準。", words: /(?:近期|最近|即時)?地震|震央/ },
    { id: "PHOTO2", name: "航照影像", group: "底圖", kind: "wmts", minzoom: 0, source: NLSC, note: "正射影像，拍攝年份各區不同，影像上有浮水印。", words: /航照|空照|衛星|影像|空拍/ },
    { id: "EMAP", name: "電子地圖", group: "底圖", kind: "wmts", minzoom: 0, source: NLSC, note: "臺灣通用電子地圖。", words: /電子地圖|街道圖|門牌圖/ }
  ];
  var GROUPS = ["行情", "權屬", "管制", "風險", "底圖"];
  /* 一次只看一張的組別：兩張底圖或兩種行情疊在一起讀不出來。 */
  var SINGLE = ["行情", "底圖"];
  /* 行情面量圖：單一色相由淺到深（深色主題反向），六級，萬元／坪。 */
  var PRICE = {
    breaks: [20, 30, 40, 60, 90],
    light: ["#cce3fd", "#9dc8f7", "#6aabf1", "#257de0", "#1b64be", "#0e3d7e"],
    dark: ["#0e3d7e", "#1b64be", "#257de0", "#6aabf1", "#9dc8f7", "#cce3fd"]
  };
  /* 官方圖台的定點連結：開啟後可勾選地籍圖與都市計畫使用分區。只有使用者按下時才會帶座標過去。 */
  function officialMap(point) { return "https://maps.nlsc.gov.tw/go/" + point[0].toFixed(6) + "/" + point[1].toFixed(6) + "/18"; }

  /* 五層取用順序，沿用圖資來源包 §1。 */
  var LEVELS = ["定位", "權屬", "管制", "現況"];
  var ALL = "全國";
  var LINKS = [
    [ALL, "權屬", "地籍圖資網路便民系統", "https://easymap.land.moi.gov.tw/Index", "逐筆地號位置"],
    [ALL, "權屬", "電子謄本", "https://ep.land.nat.gov.tw/Home/SNWorkItem", "登記、面積、公告現值（需付費）"],
    [ALL, "現況", "不動產交易實價查詢", "https://lvr.land.moi.gov.tw/", "買賣、租賃與預售成交"],
    [ALL, "定位", "國土測繪圖資服務雲", "https://maps.nlsc.gov.tw/", "地籍、建號與地形圖"],
    [ALL, "定位", "國土規劃地理資訊圖台", "https://nsp.tcd.gov.tw/ngis/", "上位計畫"],
    [ALL, "管制", "土壤液化潛勢查詢", "https://www.liquid.net.tw/cgs/Web/Map.aspx", "經濟部"],
    [ALL, "管制", "航空禁限建查詢", "https://web-gis2000.caa.gov.tw/caaPublic/Taipei.aspx", "民航局"],
    ["台北市", "定位", "都市計畫整合查詢", "https://webgis.udd.gov.taipei/upis_v2", "計畫內容、都審範圍、地形圖"],
    ["台北市", "定位", "更新單元查詢", "https://gis.uro.taipei/ua_frmEasyQuery.aspx", "都更處"],
    ["台北市", "權屬", "地政雲：公有地", "https://cloud.land.gov.taipei/LandDevel/PubLand.aspx", ""],
    ["台北市", "權屬", "新舊地號查詢", "https://w3.land.gov.taipei/LBN", ""],
    ["台北市", "管制", "使用分區圖", "https://zonemap.udd.gov.taipei/ZoneMapOP/indexZoneMap_op.aspx", "公共設施標示較清楚"],
    ["台北市", "管制", "捷運兩側禁限建", "https://mobile.dorts.gov.taipei/BR4NET/prog/brfirststart", ""],
    ["台北市", "管制", "台北市土壤液化", "https://soil.taipei/Taipei2019/Web/Map.aspx", ""],
    ["台北市", "現況", "執照存根影像", "https://img2.gov.taipei/F100/F100.aspx", "使照、建照"],
    ["台北市", "現況", "門牌檢索", "https://houseno.civil.taipei/myHouseno/", ""],
    ["台北市", "現況", "歷史圖資", "https://www.historygis.udd.gov.taipei/urban/", ""],
    ["新北市", "定位", "更新地區公告", "https://www.uro.ntpc.gov.tw/PageService/Delineation", "都更處"],
    ["新北市", "權屬", "建築物地籍套繪", "https://building-apply.publicwork.ntpc.gov.tw/geoViewer/geoViewAction.do?infopage=1&pas=I30", ""],
    ["新北市", "管制", "愛連網：使用分區與公有地", "https://i.land.ntpc.gov.tw/webgis/", ""],
    ["新北市", "現況", "使照、建照存根", "https://building-management.publicwork.ntpc.gov.tw/bm_query.jsp?rt=3", ""],
    ["新北市", "現況", "門牌編訂", "https://addr.ris.ntpc.gov.tw/tpcaddr/?func=htr", ""],
    ["桃園市", "定位", "都市計畫地理資訊", "https://urplanning.tycg.gov.tw/upgis/", ""],
    ["桃園市", "管制", "使用分區查詢", "https://landuse.tycg.gov.tw/Sys/QueryLandUse/QueryLandUse.aspx", ""]
  ].map(function (r) { return { county: r[0], level: r[1], name: r[2], url: r[3], note: r[4] }; });

  function layer(id) { return LAYERS.filter(function (l) { return l.id === id; })[0] || null; }
  /* 這個縣市的專屬系統排前面；清單還沒整理到的縣市只回全國通用，不湊。 */
  function linksFor(county) {
    var own = LINKS.filter(function (l) { return l.county === county; });
    return { own: own, national: LINKS.filter(function (l) { return l.county === ALL; }), covered: own.length > 0 };
  }
  var api = { LAYERS: LAYERS, GROUPS: GROUPS, SINGLE: SINGLE, PRICE: PRICE, officialMap: officialMap, LEVELS: LEVELS, LINKS: LINKS, layer: layer, linksFor: linksFor };
  root.LandSources = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
