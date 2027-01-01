/* 首頁主畫面：對話框、這塊地、開發試算的情境比較，以及它們和 3D 地圖之間的往來。
   紀律：
     · 零開發公式。試算數字只來自 HomeWork.latest()／HomeWork.run()（同一個 Core Worker），逐欄搬運。
     · 本頁不對外連線。查地段、查地名、抓地震都由 land-map.html 代辦，送出去的只有座標或使用者按下查詢的地名。
     · 案件與地點的對應只存在這台瀏覽器（uros.land.v1），隨「備份」一起匯出，不會上傳。 */
(function () {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  var H = window.HomeDesk,
    W = window.HomeWork,
    S = window.LandSources,
    G = window.LAND_GAZETTEER,
    A = window.LandAssistant,
    P = window.LAND_PRICES;
  var frame = $("map-frame"),
    out = $("ask-out"),
    place = $("sec-place"),
    KEY = "uros.land.v1";
  if (!H || !W || !S || !G || !A || !P || !frame) return;
  var esc = H.esc,
    num = H.num,
    pct = H.pct;
  var byCode = {};
  G.forEach(function (t) {
    byCode[t[0]] = t;
  });

  // ── 狀態 ────────────────────────────────────────────────
  var layers = [],
    status = {},
    zoom = 7,
    drawing = false,
    drawnArea = 0, // 上次由描範圍填進去的面積；再描一次可以直接換掉
    mapState = "loading",
    quakes = null,
    asked = 0,
    outlook = 0, // 正在等市況短答的那一次提問
    lost = false, // 位置查不到縣市（海上、地名找不到、圖台沒回應）
    allowed = null, // 剛剛按下同意、要送去查的那一串字
    allowSearch = false;
  var spot = blank(),
    facts = null,
    factsId = 0;
  function blank() {
    return { point: null, outline: null, area: null, town: null, county: null, label: "" };
  }
  function readSaved() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || "{}");
      return d && typeof d.cases === "object" && d.cases ? d : { cases: {} };
    } catch (e) {
      return { cases: {} };
    }
  }
  function validPoint(p) {
    return (
      Array.isArray(p) &&
      p.length === 2 &&
      p.every(function (v) {
        return typeof v === "number" && isFinite(v);
      })
    );
  }
  function saveSpot(pid) {
    if (!pid || !(spot.point || spot.town || spot.county)) return;
    var d = readSaved();
    d.cases[pid] = {
      point: spot.point,
      outline: spot.outline,
      area: spot.area,
      town: spot.town,
      county: spot.county,
      label: spot.label,
      rough: !!spot.rough,
    };
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch (e) {
      /* 存不下時案件本身仍已儲存，只是下次不會自動飛到這裡 */
    }
  }
  function caseSpots() {
    var saved = readSaved().cases,
      store = window.CaseBus.readStore();
    return Object.keys(saved)
      .filter(function (id) {
        return store.projects[id] && validPoint(saved[id].point);
      })
      .map(function (id) {
        var r = store.projects[id];
        return { id: id, name: (r.snap && r.snap.code_name) || "案件", point: saved[id].point };
      });
  }

  // 存過的案件平常不標在地圖上，問「我的案件」才標。
  var pins = false;

  // ── 地圖往來 ─────────────────────────────────────────────
  function send(msg) {
    if (frame.contentWindow) frame.contentWindow.postMessage(msg, location.origin);
  }
  function plan() {
    var got = W.latest();
    if (!got || !got.engine || !(spot.point || spot.outline)) return null;
    var r = got.result || {};
    return {
      site: got.engine.params.基地面積,
      over: r.remaining_floor_area < 0,
      floors: got.engine.floors
        .filter(function (f) {
          return f.啟用 !== false && !/^B/.test(f.樓層);
        })
        .map(function (f) {
          return f.樓板;
        }),
    };
  }
  // 描範圍時只留底圖：沒有選底圖就先借航照影像，描完自動換回來。
  function shownLayers() {
    if (!drawing) return layers;
    var base = layers.filter(function (id) {
      return S.layer(id).group === "底圖";
    });
    return base.length ? base : ["PHOTO2"];
  }
  var flat = false;
  function sync() {
    if (flat && spot.outline && plan()) {
      flat = false;
      fly({ centre: spot.point, zoom: 17.2, pitch: 58, bearing: -20 });
    }
    $("sec-place").closest(".sbx-shell").classList.toggle("is-drawing", drawing);
    send({
      type: "land-map-state",
      theme: document.documentElement.getAttribute("data-theme"),
      inset: H.inset(),
      drawing: drawing,
      layers: shownLayers().map(function (id) {
        var l = S.layer(id);
        return {
          id: l.id,
          kind: l.kind,
          base: l.group === "底圖",
          solid: l.solid === true,
          minzoom: l.minzoom,
          source: l.source,
        };
      }),
      point: spot.point,
      outline: spot.outline,
      town: spot.town,
      plan: plan(),
      cases: pins ? caseSpots() : [],
    });
  }
  function fly(p) {
    send(Object.assign({ type: "land-map-fly" }, p));
  }

  // ── 這塊地 ───────────────────────────────────────────────
  var row = function (k, v) {
    return '<div class="sbx-row"><span>' + k + "</span><b>" + v + "</b></div>";
  };
  function ext(l) {
    return (
      '<li><a href="' +
      esc(l.url) +
      '" target="_blank" rel="noopener noreferrer">' +
      esc(l.name) +
      " ↗" +
      (l.note ? "<small>" + esc(l.note) + "</small>" : "") +
      "</a></li>"
    );
  }
  function layerState(id) {
    var l = S.layer(id),
      s = status[id];
    if (mapState === "off") return "地圖沒有載入";
    if (s === "failed") return "現在取不到，稍後再試或到官方網站看";
    if (l.kind === "wmts" && zoom < l.minzoom) return "再放大一點才會出現";
    if (id === "quake" && quakes && s === "ok") return quakes.length + " 起";
    return s === "ok" ? "已顯示" : "載入中";
  }
  function factRows() {
    if (!spot.point) return "";
    var live = facts && facts.live,
      waiting = !facts || facts.pending;
    var rows = [
      row(
        "地段",
        live && live.section
          ? esc(live.section) + (live.sectionCode ? "<small>" + esc(live.sectionCode) + "</small>" : "")
          : waiting
            ? "查詢中…"
            : "取不到",
      ),
    ];
    var zone = window.LandZoning.brief(zoneView());
    if (zone) rows.push(row(zone[0], zone[1]));
    if (live && live.use)
      rows.push(
        row(
          "現況用途",
          live.use.name
            ? esc(live.use.name) +
                "<small>" +
                esc(live.use.group) +
                (live.use.year ? "，" + esc(live.use.year) + " 年 " + esc(live.use.month) + " 月調查" : "") +
                "</small>"
            : "沒有調查資料",
        ),
      );
    if (live && live.office) rows.push(row("地政事務所", esc(live.office)));
    if (live && live.village) rows.push(row("村里", esc(live.village)));
    if (spot.area) rows.push(row("描出的範圍", num(spot.area) + " ㎡"));
    if (facts && facts.elevation != null)
      rows.push(row("地面高程", "約 " + num(facts.elevation) + " 公尺<small>衛星地形資料，市區可能偏高</small>"));
    rows.push(row("座標", spot.point[1].toFixed(5) + ", " + spot.point[0].toFixed(5)));
    return (
      '<div class="sbx-rows">' +
      rows.join("") +
      "</div>" +
      '<ul class="gov-list"><li><a href="' +
      esc(S.officialMap(spot.point)) +
      '" target="_blank" rel="noopener noreferrer">在官方圖台打開這一點 ↗<small>國土測繪圖資服務雲，可勾選逐筆地籍圖與都市計畫分區</small></a></li></ul>' +
      (facts && facts.failed ? '<p class="sbx-note">國土測繪中心沒有回應。地段可到下方的官方系統查。</p>' : "") +
      (spot.area
        ? '<div id="area-gap"></div><p class="sbx-note">範圍是你自己描的，不是地籍測量成果；面積以謄本為準。</p>'
        : '<div id="area-gap"></div><p class="sbx-note">還沒描範圍，地圖上的量體是同面積的正方形，只是示意，不是這塊地的形狀或配置。</p>')
    );
  }
  // 每一條都對得到程式：面積進試算（W.set）、範圍比對計畫（LandZoning.locate）、形狀給地圖示意（planShapes）。
  var DRAW_WHY =
    "<summary>描範圍會影響什麼？</summary><ul class=\"todo\">" +
    "<li><b>基地面積</b>：描好自動填進開發試算，能蓋多少、總銷和投報率都跟著重算。你已經填過面積的話，會先問要用哪一個。</li>" +
    "<li><b>位置資料</b>：地段、行政區和行情，用範圍的中心點查。</li>" +
    "<li><b>都市計畫</b>：有收錄計畫範圍的地方，用整塊範圍判斷落在哪一份計畫。</li>" +
    "<li><b>地圖上的樓層</b>：照你描的形狀示意，不是配置建議。</li>" +
    "<li><b>不會影響</b>：容積率、房價和戶數，這三個要自己填。</li></ul>" +
    '<p class="sbx-note">手上有謄本，直接在開發試算填面積就好，不一定要描。</p>';
  // 填的面積和描的對不上時，地圖上的樓層會超出框或只占一角，要講清楚是照哪一個。
  function fillGap() {
    var filled = Number(W.form().基地面積),
      host = $("area-gap");
    if (!host) return;
    if (!spot.area)
      host.innerHTML =
        filled > 0 && filled === drawnArea ? '<p class="sbx-warn">試算的 ' + num(filled) + " ㎡ 是上一塊地描出來的，不是這裡。請重描，或改填這塊地的面積。</p>" : "";
    else
      host.innerHTML =
        filled > 0 && Math.abs(filled / spot.area - 1) > 0.1
          ? '<p class="sbx-warn">試算用你填的 ' + num(filled) + " ㎡，和描出的 " + num(spot.area) + " ㎡ 差超過一成。地圖上的樓層照填的面積畫，會和框對不上。</p>"
          : "";
  }
  function drawLabel() {
    return drawing ? "停止描範圍" : spot.outline ? "調整基地範圍" : "描出基地範圍";
  }
  function renderPlace() {
    W.zone(window.LandZoning.zoneOf(zoneView()));
    W.site(window.LandZoning.siteOf(zoneView()));
    var links = S.linksFor(spot.county),
      name = spot.label || "全台灣";
    var groups = S.GROUPS.map(function (g) {
      return (
        '<div class="lyr"><span id="lyr-' +
        g +
        '">' +
        g +
        '</span><div role="group" aria-labelledby="lyr-' +
        g +
        '">' +
        S.LAYERS.filter(function (l) {
          return l.group === g;
        })
          .map(function (l) {
            return (
              '<button type="button" class="sbx-btn" data-layer="' +
              l.id +
              '" aria-pressed="' +
              (layers.indexOf(l.id) >= 0) +
              '">' +
              l.name +
              "</button>"
            );
          })
          .join("") +
        "</div></div>"
      );
    }).join("");
    var isOpen = function (name) {
      var d = place.querySelector("details." + name);
      return d && d.open ? " open" : "";
    };
    place.innerHTML =
      '<h1 class="sbx-h1">' +
      esc(name) +
      "</h1>" +
      (spot.point || spot.label
        ? '<div class="facts">' + factRows() + "</div>"
        : '<p class="sbx-lead">還沒選位置。</p>') +
      '<div class="sbx-btns"><button type="button" class="sbx-btn" id="draw-site" aria-pressed="' +
      drawing +
      '">' +
      drawLabel() +
      "</button>" +
      (spot.point || spot.label ? '<button type="button" class="sbx-btn" id="clear-spot">清除選取</button>' : "") +
      "</div>" +
      '<details class="sbx-more draw-why"' +
      isOpen("draw-why") +
      ">" +
      DRAW_WHY +
      "</details>" +
      '<div id="area-price"></div>' +
      '<ul class="lyr-on" id="lyr-on"></ul>' +
      '<details class="sbx-more lyrs"' +
      isOpen("lyrs") +
      "><summary>疊上圖層</summary>" +
      groups +
      '<p class="sbx-note">3D 建物來自 OpenStreetMap，有些高度是推估的。高度與外形供空間參考，不能推算可建容積。</p></details>' +
      '<details class="sbx-more gov"' +
      isOpen("gov") +
      "><summary>" +
      (links.covered ? esc(spot.county) + "的官方系統" : "官方查詢系統") +
      "</summary>" +
      (spot.county && !links.covered
        ? '<p class="sbx-note">' + esc(spot.county) + "的專屬系統還沒整理，先列全國通用的。</p>"
        : "") +
      S.LEVELS.map(function (lv) {
        var list = links.own.concat(links.national).filter(function (l) {
          return l.level === lv;
        });
        return list.length
          ? '<h3 class="sbx-h3">' + lv + '</h3><ul class="gov-list">' + list.map(ext).join("") + "</ul>"
          : "";
      }).join("") +
      "</details>" +
      '<p class="sbx-note">點地圖或描完範圍時，那一點（描範圍是中心點）的座標會送到國土測繪中心查地段。案件與試算只留在這台裝置。</p>';
    place.querySelectorAll("[data-layer]").forEach(function (b) {
      b.addEventListener("click", function () {
        toggle(b.getAttribute("data-layer"));
      });
    });
    $("draw-site").addEventListener("click", function () {
      setDrawing(!drawing);
    });
    if ($("clear-spot"))
      $("clear-spot").addEventListener("click", function () {
        setSpot(blank());
        fly({ home: true });
      });
    fillGap();
    renderPrice();
    renderLayerNotes();
    fillSummary();
  }

  // ── 區域行情 ─────────────────────────────────────────────
  // 統計值來自 land-prices.js（建置時彙整好的實價登錄），這裡只查表與排序。
  var PERIOD = P.from.replace("-", "/") + "–" + P.to.replace("-", "/");
  // 路段統計另外放一個檔，第一次顯示某一區的行情才下載。null＝還沒讀到，false＝讀取失敗。
  var roadPrices = null,
    roadJob = null;
  function needRoads() {
    if (roadJob) return;
    roadJob = document.createElement("script");
    roadJob.src = "land-road-prices.js";
    var done = function () {
      roadPrices = window.LAND_ROAD_PRICES ? window.LAND_ROAD_PRICES.towns : false;
      if (!roadPrices) roadJob = null; // 下次問到再試一次
      renderPrice();
      fillArea();
      fillSummary();
    };
    roadJob.addEventListener("load", done);
    roadJob.addEventListener("error", done);
    document.head.appendChild(roadJob);
  }
  // 分區範圍檔一個城市一份，選到那個城市的地點才下載。沒有這個 key＝還沒要，null＝下載中，false＝讀取失敗。
  var zoneFiles = {};
  function needZones() {
    var file = spot.point && !spot.rough && window.LandZoning.fileOf(spot.town),
      key = window.LandZoning.keyOf(spot.town);
    if (!file || zoneFiles[key] || zoneFiles[key] === null) return;
    zoneFiles[key] = null;
    var job = document.createElement("script"),
      done = function () {
        zoneFiles[key] = (window.LAND_ZONES && window.LAND_ZONES[key]) || false; // 失敗的話，下次選地點再試一次
        renderPlace();
        fillArea();
      };
    job.src = file;
    job.addEventListener("load", done);
    job.addEventListener("error", done);
    document.head.appendChild(job);
  }
  // 比對結果跟著地點走：同一個地點只算一次。
  var zoneHit = {};
  function zoneView() {
    var Z = window.LandZoning,
      data = zoneFiles[Z.keyOf(spot.town)],
      view = { esc: esc, code: spot.town, rough: !!(spot.point && spot.rough), state: "none" };
    if (facts && spot.point && !spot.rough) view.paint = facts.paint; // 非都市土地的分區只有圖，讀那一點的顏色
    if (!spot.point || spot.rough || !Z.fileOf(spot.town)) return view;
    view.state = data ? "ready" : data === false ? "failed" : "loading";
    if (!data) return view;
    if (zoneHit.spot !== spot || zoneHit.data !== data)
      zoneHit = { spot: spot, data: data, found: Z.locate(data, spot.point, spot.outline), plan: Z.planAt(data, spot.point) };
    return Object.assign(view, { found: zoneHit.found, plan: zoneHit.plan, date: data.date, near: data.near });
  }
  function roadName(s) {
    return townLabel(s.roadTown) + s.road;
  }
  function roadRows(s) {
    var town = s.road && roadPrices && roadPrices[s.roadTown];
    return (town && town[s.road]) || null;
  }
  // 只打路名沒打段：列出這條路有統計的各段。
  function partsOf(s) {
    return Object.keys((s.road && roadPrices && roadPrices[s.roadTown]) || {}).filter(function (name) {
      return name !== s.road && name.indexOf(s.road) === 0;
    });
  }
  function onRoad(where) {
    if (!where || !where.road) return;
    spot.road = where.road;
    spot.roadTown = where.place.code;
    needRoads();
  }
  function pricesOf(s) {
    var town = s.town && P.towns[s.town],
      county = s.county && P.counties[s.county];
    return town
      ? { of: townLabel(s.town), rows: town }
      : county
        ? { of: s.county, rows: county, wide: !!s.town }
        : null;
  }
  var perPing = function (v) {
    return num(v, 1) + " 萬／坪";
  };
  function priceRow(name, p) {
    return row(
      name,
      p
        ? perPing(p[0]) + "<small>中間一半 " + num(p[1], 1) + "–" + num(p[2], 1) + "，" + num(p[3]) + " 筆</small>"
        : "成交不到 " + P.min + " 筆",
    );
  }
  function roadHtml(s) {
    if (!s.road) return "";
    var rows = roadRows(s);
    if (rows)
      return (
        '<h3 class="sbx-h3">' +
        esc(s.road) +
        '</h3><div class="sbx-rows">' +
        priceRow("預售中位數", rows[0]) +
        priceRow("成屋中位數", rows[1]) +
        '</div><h3 class="sbx-h3">' +
        esc(townLabel(s.town || s.roadTown)) +
        "全區</h3>"
      );
    return (
      '<p class="sbx-note">' +
      (roadPrices === null
        ? "正在讀取路段行情…"
        : roadPrices === false
          ? "路段行情讀不到，以下是全區的統計。"
          : partsOf(s).length
            ? "「" + esc(s.road) + "」是分段統計的，要看哪一段？以下先列全區。"
            : "本站沒有「" +
              esc(s.road) +
              "」的統計：一年內成交不到 " +
              P.min +
              " 筆，或這個路名沒有收錄。以下是全區。") +
      "</p>" +
      (partsOf(s).length
        ? chips(
            partsOf(s).map(function (name) {
              return townLabel(s.town || s.roadTown) + name + " 行情";
            }),
          )
        : "")
    );
  }
  // 一區的中位數常常只代表一個重劃區：路段差很多時講清楚，免得拿去當這塊地的售價。
  function spreadHtml(s) {
    var town = s.town && !roadRows(s) && roadPrices && roadPrices[s.town],
      whole = s.town && P.towns[s.town] && P.towns[s.town][0],
      roads = Object.keys(town || {})
        .filter(function (name) {
          return town[name][0];
        })
        .map(function (name) {
          return { name: name, price: town[name][0][0], count: town[name][0][3] };
        })
        .sort(function (a, b) {
          return a.price - b.price;
        });
    if (!whole || roads.length < 2) return "";
    var low = roads[0],
      high = roads[roads.length - 1],
      most = roads.reduce(function (a, b) {
        return b.count > a.count ? b : a;
      });
    if (high.price < low.price * 1.25) return "";
    return (
      '<p class="sbx-warn">同一區各路段差很多：預售中位數從' +
      esc(low.name) +
      " " +
      num(low.price, 1) +
      " 萬到" +
      esc(high.name) +
      " " +
      num(high.price, 1) +
      " 萬" +
      (most.count >= whole[3] * 0.4
        ? "，而且全區 " + num(whole[3]) + " 筆裡有 " + num(most.count) + " 筆來自" + esc(most.name)
        : "") +
      "。全區中位數不能直接當這塊地的售價，請輸入路名再查。</p>"
    );
  }
  function priceHtml(s) {
    var p = pricesOf(s);
    if (!p) return "";
    if (s.town) needRoads();
    return (
      roadHtml(s) +
      (p.wide ? '<p class="sbx-note">這一區成交太少或沒有分區資料，以下是' + esc(p.of) + "全市的統計。</p>" : "") +
      '<div class="sbx-rows">' +
      priceRow("預售中位數", p.rows[0]) +
      priceRow("成屋中位數", p.rows[1]) +
      "</div>" +
      spreadHtml(s)
    );
  }
  // 新建案的售價看預售。這段路沒有預售統計時，才另外給成屋，並寫明是成屋。
  function useHtml(s) {
    var p = pricesOf(s),
      road = roadRows(s),
      now = Number(W.form().住宅單價);
    var button = function (v, name, where) {
      if (!v || now === v[0]) return "";
      return (
        '<button type="button" class="sbx-btn" data-ask="房價 ' +
        v[0] +
        '" data-from="' +
        esc(where + name.replace(/^這段路|^全區/, "") + "中位數（" + PERIOD + "，" + num(v[3]) + " 筆）") +
        '">' +
        (spreadHtml(s) ? "還是用全區" : "用") +
        name +
        "中位數 " +
        num(v[0], 1) +
        " 萬試算</button>"
      );
    };
    return (
      (road
        ? button(road[0], "這段路預售", roadName(s)) || button(!road[0] && road[1], "這段路成屋", roadName(s))
        : "") + button(p && p.rows[0], road ? "全區預售" : "預售", p && p.of)
    );
  }
  var PRICE_NOTE =
    '<p class="sbx-note">內政部實價登錄 ' + PERIOD + " 的成交，已排除親友、標售等特殊交易。中位數不是個案估價。</p>";
  // 你的假設落在區內成交的哪一段：只比大小，不下判斷。
  function mineRow(s) {
    var p = pricesOf(s),
      v = p && p.rows[0],
      mine = Number(W.form().住宅單價);
    if (!(mine > 0) || (!v && !s.town)) return "";
    var where = !v ? "這裡的預售成交太少，沒有可以比的" :
        mine > v[2] ? "高於四分之三的預售成交" : mine < v[1] ? "低於四分之三的預售成交" : "在預售成交的中間一半",
      sample = W.unset().indexOf("住宅單價") >= 0,
      from = W.priceSource();
    return (
      '<div class="sbx-rows join">' +
      row(sample ? "範例房價" : "你的試算房價", perPing(mine) + "<small>" + where + "</small>") +
      "</div>" +
      (sample ? '<p class="sbx-note">這是範例數字，不是你的基地，也不是這裡的行情。</p>' : "") +
      (from && from.place && s.town && from.place !== s.town
        ? '<p class="sbx-warn">試算用的房價是從別的地方帶進來的：' + esc(from.text) + "。</p>"
        : "")
    );
  }
  /* 問了行情或分區、但位置還在查的時候，先留一格，找到位置再填。
     只跟著「這一次問到的地方」更新；之後另外點地圖，舊的回答不會跟著變。 */
  var area = null;
  function fillArea() {
    var host = $("area-say");
    if (!host || !area || area.token !== asked || area.spot !== spot) return;
    if (area.waiting && !spot.town) {
      host.innerHTML = '<p class="sbx-status">找到位置後，這裡會顯示行情與分區。</p>';
      return;
    }
    host.innerHTML =
      (area.price && pricesOf(spot)
        ? "<p>" +
          esc(pricesOf(spot).of) +
          "的住宅成交行情：</p>" +
          priceHtml(spot) +
          (spot.town ? '<div class="sbx-btns">' + useHtml(spot) + "</div>" : "") +
          PRICE_NOTE
        : "") + (area.zoning ? zoneHtml() : "");
    bindAsk(host);
  }
  function zoneHtml() {
    var f = W.form(),
      unset = W.unset(),
      own = S.linksFor(spot.county).own.filter(function (l) {
        return /分區/.test(l.name);
      })[0],
      url = own ? own.url : S.officialMap(spot.point || [121, 23.7]);
    return window.LandZoning.html(
      Object.assign(zoneView(), {
        label: spot.town ? townLabel(spot.town) : spot.county || "",
        link: '到<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">官方圖台 ↗</a>',
        now: "建蔽率 " + num(f.建蔽率) + "%、容積率 " + (f.容積率 === "" ? "還沒填" : num(f.容積率) + "%"),
        isDefault: ["建蔽率", "容積率"]
          .filter(function (k) {
            return f[k] !== "" && unset.indexOf(k) >= 0;
          })
          .join("和"),
      }),
    );
  }
  // 同意戶數由 Core 算（分母是試算裡的地主戶數），規則來自 consent-rules.js。
  function consentHtml() {
    var f = W.form(),
      rule = window.ConsentRules.rule(f.case_type, f.consent_route, f.mode),
      until = window.ConsentRules.deadlineText(rule);
    if (W.missing()) {
      return Promise.resolve(
        "<p>" +
          esc(rule.label) +
          "要" +
          esc(rule.text) +
          "同意。填好開發試算的數字後，會算出最少要幾戶。</p>" +
          (until ? "<p>" + esc(until) + "</p>" : "") +
          lawLink(rule),
      );
    }
    return whenCore(function () {
      return W.run({});
    }).then(function (m) {
      var need = m.consent;
      return (
        "<p>" +
        esc(need.label) +
        "：" +
        num(need.total) +
        " 戶要" +
        esc(need.text) +
        "，最少 <b>" +
        num(need.required) +
        " 戶</b>同意。</p>" +
        (until ? "<p>" + esc(until) + "</p>" : "") +
        '<ul class="todo">' +
        need.notes
          .map(function (t) {
            return "<li>" + esc(t) + "</li>";
          })
          .join("") +
        "</ul>" +
        lawLink(need) +
        '<p class="sbx-note">案件類型、實施模式與劃定方式可以在「其他條件與預設值」改。</p>'
      );
    });
  }
  var DISASTER = { case_type: "urban_renewal", 獎勵率: 50, consent_route: "ntpc_disaster" };
  function disasterHtml() {
    return (
      "<p>新北市的防災都更專案可以用原規定容積率、新建時容積率或原總樓地板面積的 1.5 倍重建，但不能再申請其他容積獎勵。" +
      "走都市更新程序時，同意的人數和面積都要超過八成，或只剩一戶不同意；逕行申請建照的那條路要全體同意。" +
      "建築物要先鑑定為危險建築物，新建案還要取得規定等級的綠建築和結構安全標章。" +
      "113 年版的計畫寫明自 111 年 9 月 1 日起實施五年，也就是到 116 年 8 月 31 日；最新期限請向市府確認。</p>" +
      '<ul class="todo"><li>原容積怎麼認定，可以在送件前先請市府審查；三種算法差很多，要都比過。</li>' +
      "<li>容積移轉是另一套制度，能不能一起用要向市府確認。移入的容積要付費，記得填容積移轉費用。</li></ul>" +
      (spot.county && spot.county !== "新北市"
        ? '<p class="sbx-warn">這塊地在' + esc(spot.county) + "，不適用新北市的專案。當地的規定本站沒有收錄。</p>"
        : '<div class="sbx-btns"><button type="button" class="sbx-go" data-disaster>用這個專案試算</button></div>') +
      '<p class="sbx-note">新北市都市更新處，114 年 11 月 10 日修正的專案計畫。其他縣市的規定不同。</p>'
    );
  }
  function lawLink(rule) {
    var all = window.ConsentRules.data;
    return (
      '<p class="sbx-note">依據：<a href="' +
      esc(rule.url || all.url) +
      '" target="_blank" rel="noopener noreferrer">' +
      esc(rule.law || all.law) +
      " ↗</a></p>"
    );
  }
  function lawHtml() {
    var rule = window.ConsentRules.data;
    return (
      '<h2 class="sbx-h3">都更法規</h2><ul class="todo"><li>同意門檻：' +
      rule.routes
        .map(function (r) {
          return esc(r.label) + esc(r.text);
        })
        .join("；") +
      "；危老和都更合建要全體同意。" +
      esc(rule.notes.area) +
      "</li><li>容積獎勵有法定上限（第 65 條）。獎勵率填超過時，Core 會提醒。</li></ul>" +
      '<p class="sbx-note"><a href="https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=D0070008"' +
      ' target="_blank" rel="noopener noreferrer">都市更新條例全文 ↗</a></p>'
    );
  }
  function renderPrice() {
    var host = $("area-price");
    if (!host) return;
    var html = priceHtml(spot);
    host.innerHTML =
      html &&
      '<h2 class="sbx-h3">' +
        (spot.point ? "這一區的行情" : "行情") +
        "</h2>" +
        html +
        mineRow(spot) +
        '<div class="sbx-btns">' +
        useHtml(spot) +
        "</div>" +
        PRICE_NOTE;
    bindAsk(host);
  }
  function rankHtml(id, county, low) {
    var i = id === "priceNew" ? 0 : 1,
      list = G.filter(function (t) {
        return (!county || t[1] === county) && P.towns[t[0]] && P.towns[t[0]][i];
      })
        .map(function (t) {
          return { t: t, p: P.towns[t[0]][i] };
        })
        .sort(function (a, b) {
          return low ? a.p[0] - b.p[0] : b.p[0] - a.p[0];
        });
    if (!list.length) return "";
    var shown = list.slice(0, 10);
    return (
      '<table class="sbx-table"><caption>' +
      (county ? esc(county) : "全台灣") +
      (i ? "成屋" : "預售") +
      "中位數，由" +
      (low ? "低到高" : "高到低") +
      (list.length > shown.length ? "（前 10，共 " + list.length + " 區）" : "") +
      '</caption><thead><tr><th scope="col">行政區</th><th scope="col">萬／坪</th><th scope="col">筆數</th></tr></thead><tbody>' +
      shown
        .map(function (x) {
          return (
            '<tr><th scope="row"><button type="button" class="link" data-ask="' +
            esc(x.t[1] + x.t[2]) +
            '">' +
            esc((county ? "" : x.t[1]) + x.t[2]) +
            "</button></th><td>" +
            num(x.p[0], 1) +
            "</td><td>" +
            num(x.p[3]) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>"
    );
  }
  function legendOf(l) {
    if (l.kind !== "price") return l.legend || [];
    var b = S.PRICE.breaks,
      ramp = S.PRICE[document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark"];
    return ramp.map(function (c, i) {
      return [c, i === 0 ? "不到 " + b[0] : i === b.length ? b[i - 1] + " 以上" : b[i - 1] + "–" + b[i]];
    });
  }

  function renderLayerNotes() {
    var host = $("lyr-on");
    if (!host) return;
    host.innerHTML = layers
      .map(function (id) {
        var l = S.layer(id);
        return (
          "<li><b>" +
          l.name +
          "</b> " +
          layerState(id) +
          (legendOf(l).length
            ? '<ul class="legend" aria-label="' +
              l.name +
              '圖例">' +
              legendOf(l)
                .map(function (g) {
                  return '<li><i data-c="' + g[0] + '"></i>' + g[1] + "</li>";
                })
                .join("") +
              (l.kind === "price" ? "<li>萬／坪，沒上色是成交太少</li>" : "") +
              "</ul>"
            : "") +
          "<small>" +
          esc(l.note) +
          "來源：" +
          esc(l.source) +
          (l.kind === "price" ? "，" + PERIOD : "") +
          "。</small></li>"
        );
      })
      .join("");
    host.querySelectorAll("[data-c]").forEach(function (i) {
      i.style.background = i.getAttribute("data-c");
    });
  }
  function toggle(id, on) {
    var has = layers.indexOf(id) >= 0,
      want = on === undefined ? !has : on;
    if (want === has) return;
    // 底圖與行情一次一張；其餘可疊加。
    var g = S.layer(id).group,
      single = S.SINGLE.indexOf(g) >= 0;
    layers = layers.filter(function (x) {
      return x !== id && !(want && single && S.layer(x).group === g);
    });
    if (want) layers.push(id);
    delete status[id];
    place.querySelectorAll("[data-layer]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(layers.indexOf(b.getAttribute("data-layer")) >= 0));
    });
    renderLayerNotes();
    sync();
  }
  function setDrawing(on) {
    if (on && mapState !== "ready") {
      answer("描範圍", ["地圖還沒準備好，這台裝置可能無法顯示 3D 地圖。面積可以直接填在開發試算。"]);
      return;
    }
    drawing = on;
    $("draw-site").setAttribute("aria-pressed", String(on));
    $("draw-site").textContent = drawLabel();
    sync();
    if (on && !desktop()) window.scrollTo(0, 0);
  }
  function townLabel(code) {
    var t = byCode[code];
    return t ? t[1] + t[2] : "";
  }
  /* 換成另一塊地：行政區不同，或離原本的點超過 100 公尺。第一次選地點不算。 */
  function otherSite(now, next) {
    if (now.town && next.town && now.town !== next.town) return true;
    if (!now.point || !next.point) return false;
    var x = (now.point[0] - next.point[0]) * 111320 * Math.cos((now.point[1] * Math.PI) / 180),
      y = (now.point[1] - next.point[1]) * 110574;
    return Math.hypot(x, y) > 100;
  }
  function setSpot(next, move) {
    if (drawing) setDrawing(false); // 換了地方，描到一半的角就不算數
    if (otherSite(spot, next)) W.moved();
    spot = next;
    lost = false;
    facts = null;
    factsId++;
    needZones();
    renderPlace();
    sync();
    if (spot.point) send({ type: "land-map-lookup", id: factsId, point: spot.point });
    if (move) fly(move);
    placed();
  }
  // rough：只找到路、沒找到門牌，位置還不能拿來判斷分區。
  function pickPoint(point, town, move, name, rough) {
    var t = byCode[town];
    setSpot(
      {
        point: point,
        outline: null,
        area: null,
        town: town || null,
        county: t ? t[1] : null,
        label: name || townLabel(town) || "臺灣外海",
        rough: !!rough,
      },
      move,
    );
  }
  function goPlace(p) {
    setSpot(
      {
        point: null,
        outline: null,
        area: null,
        town: p.code || null,
        county: p.county,
        label: p.county + (p.town || ""),
      },
      { bbox: p.bbox, pitch: p.town ? 45 : 30 },
    );
  }

  // 縣市或行政區確定、或改變時，告訴市況模擬。只有座標時要等圖台回答，所以會晚一步。
  function placed() {
    W.place(spot.label === "臺灣外海" ? "" : spot.label);
    document.dispatchEvent(new CustomEvent("home-place", { detail: { town: spot.town, county: spot.county } }));
    fillMarket();
  }
  function fillMarket() {
    var host = $("market-say"),
      token = asked;
    if (!host || outlook !== token) return;
    if (!spot.town && (spot.point || (area && area.waiting))) {
      host.innerHTML = lost
        ? '<p class="sbx-warn">查不到這個位置在哪個縣市，所以不給市況。請直接打縣市名稱，例如「高雄市 庫存」。</p>'
        : '<p class="sbx-status">正在確認位置在哪個縣市…</p>';
      return;
    }
    var at = spot;
    window.HomeMarket.brief(spot.town || countyCode(spot.county)).then(function (html) {
      if (token === asked && at === spot) host.innerHTML = html;
    });
  }
  function countyCode(name) {
    var t = G.filter(function (x) {
      return x[1] === name;
    })[0];
    return t ? t[0].slice(0, 5) : null;
  }

  // ── 對話框 ───────────────────────────────────────────────
  var FIELD = {};
  window.CaseBus.FIELDS.forEach(function (f) {
    FIELD[f.k] = f;
  });
  var CHOICE = { danger_building: "危老重建", urban_renewal: "都市更新" };
  var fieldText = function (k, v) {
    if (k === "case_type") return "案件類型 " + CHOICE[v];
    if (k === "mode") return "實施模式 " + v;
    return (
      FIELD[k].label
        .replace("基地有多大", "基地")
        .replace("附近新房子賣多少", "房價")
        .replace("現在有幾戶地主", "地主") +
      " " +
      num(v, v % 1 ? 2 : 0) +
      (FIELD[k].unit === "%" ? "%" : " " + FIELD[k].unit)
    );
  };
  var METRIC = {
    allow_floor_area: ["允建容積", "㎡"],
    remaining_floor_area: ["容積餘量", "㎡"],
    saleable_area: ["銷售坪數", "坪"],
    total_sales: ["總銷", "萬元"],
    shared_cost_ratio: ["共同負擔比"],
    return_rate: ["全案投報率"],
    owner_return_value: ["地主分回", "萬元"],
    value_multiple: ["地主更新後是更新前的", "倍"],
  };
  // 買地自己蓋，或合建談定分配比例時，投報率是建商的。
  var metricLabel = function (k) {
    var f = W.form();
    return k === "return_rate" ? window.CaseBus.returnLabel(f.mode, f.土地成本, f.地主分配比例) : METRIC[k][0];
  };
  var figure = function (r, k) {
    if (k === "value_multiple" && r && r[k] != null) return num(r[k], 2) + " 倍";
    return r && r[k] != null ? (METRIC[k][1] ? num(r[k]) + " " + METRIC[k][1] : pct(r[k])) : "—";
  };
  var CHIPS = [
    "板橋區 策略摘要",
    "大同區 土壤液化",
    "300 坪 容積率 225 房價 95 20 戶",
    "新北市 預售房價 排行",
    "房價跌 10%",
    "高雄市 庫存",
    "近 30 天地震",
    "第二戶房貸成數",
    "風險演練",
  ];
  function chips(list) {
    return (
      '<div class="chips">' +
      list
        .map(function (c) {
          return '<button type="button" data-ask="' + esc(c) + '">' + esc(c) + "</button>";
        })
        .join("") +
      "</div>"
    );
  }
  // 按行情按鈕帶進試算的房價，要記得是哪裡、哪一種中位數。只在那一次點擊有效。
  var priceFrom = null,
    zoneFrom = null,
    DRAWN = { text: "地圖上描的範圍" };
  function bindAsk(host) {
    host.querySelectorAll("[data-ask]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("ask-input").value = b.getAttribute("data-ask");
        priceFrom = b.getAttribute("data-from");
        zoneFrom = b.getAttribute("data-zone");
        ask(b.getAttribute("data-ask"));
        priceFrom = zoneFrom = null;
      });
    });
  }
  function answer(question, parts) {
    out.innerHTML =
      (question ? '<p class="ask-q">' + esc(question) + "</p>" : "") +
      parts
        .map(function (p) {
          return /^</.test(p) ? p : "<p>" + p + "</p>";
        })
        .join("");
    bindAsk(out);
    out.querySelectorAll("[data-open]").forEach(function (b) {
      b.addEventListener("click", function () {
        H.openTopic(b.getAttribute("data-open"));
      });
    });
    out.querySelectorAll("[data-demo]").forEach(function (b) {
      b.addEventListener("click", H.openDemo);
    });
    out.querySelectorAll("[data-disaster]").forEach(function (b) {
      b.addEventListener("click", function () {
        var joint = W.form().mode === "合建";
        W.set(joint ? Object.assign({ mode: "全案管理" }, DISASTER) : DISASTER);
        b.disabled = true;
        b.textContent = "已改成法定容積的 1.5 倍" + (joint ? "、全案管理（權利變換）" : "") + "，同意門檻也換成專案的";
      });
    });
    bindGo(out);
  }
  // 捲到那一段；收合著就先打開。
  function bindGo(host) {
    host.querySelectorAll("[data-to]").forEach(function (b) {
      b.addEventListener("click", function () {
        var target = $(b.getAttribute("data-to")),
          fold = target.closest("details");
        if (fold) fold.open = true;
        target.scrollIntoView({ block: "start", behavior: H.glide() });
      });
    });
  }
  // 還沒填齊四個數字：說還差哪幾個，不拿預設值代算。
  function notYet(error) {
    return W.missing()
      ? "<p>" + esc(W.missing()) + '。</p><div class="sbx-btns"><button type="button" class="sbx-btn" data-to="sec-dev">去填數字</button></div>'
      : '<p class="sbx-warn">' + esc(W.why(error)) + "</p>";
  }
  function welcome() {
    answer("", ["往下填四個數字，就會算這塊地能蓋多少、划不划算。想先看位置和行情，點地圖或輸入地址。", '<div class="start-chips">' + chips(CHIPS.slice(0, 3).concat("高雄市 庫存")) + "</div>"]);
  }

  function whenCore(run) {
    return window.HomeCore.whenReady().then(run);
  }
  function inputs(f) {
    return (
      "基地 " +
      num(f.基地面積) +
      " ㎡、容積率 " +
      num(f.容積率) +
      "%、房價 " +
      num(f.住宅單價, f.住宅單價 % 1 ? 1 : 0) +
      " 萬／坪"
    );
  }
  /* 法規條件還沒確認時，結果旁邊固定說出來。 */
  function rulesSay() {
    var open = window.RuleStatus.pending(W.rules(), true);
    return !open.length
      ? ""
      : '<p class="sbx-note"><b class="rule-tag">待確認</b> ' +
          open
            .map(function (r) {
              return esc(r.label);
            })
            .join("、") +
          "還沒對過官方文件，改了上面的數字就會跟著變。</p>";
  }
  function resultTable(r, keys) {
    return (
      '<div class="sbx-rows">' +
      keys
        .map(function (k) {
          return (
            '<div class="sbx-row' +
            (k === "remaining_floor_area" && r[k] < 0 ? " neg" : "") +
            '"><span>' +
            metricLabel(k) +
            "</span><b>" +
            figure(r, k) +
            "</b></div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function warn(r, said) {
    var all = (r.warnings || []).filter(function (w) {
      return w && w.message && w.level !== "info" && w.code !== said;
    });
    var first = all
      .filter(function (w) {
        return w.level === "error";
      })
      .concat(
        all.filter(function (w) {
          return w.level !== "error";
        }),
      )
      .slice(0, 3)
      .map(function (w) {
        return '<p class="sbx-warn">Core 提醒：' + esc(w.message) + "</p>";
      });
    if (all.length > 3) first.push('<p class="sbx-note">另有 ' + (all.length - 3) + " 則提醒，列在開發試算。</p>");
    return first;
  }

  // 情境比較：同一組輸入改一兩個條件，兩邊都由 Core 算。
  var COMPARE = ["total_sales", "shared_cost_ratio", "return_rate", "owner_return_value", "value_multiple"];
  function changed(changes) {
    var f = W.form(),
      next = {};
    changes.forEach(function (c) {
      var base = next[c.key] != null ? next[c.key] : f[c.key] != null ? Number(f[c.key]) : FIELD[c.key].def;
      next[c.key] = Math.max(0, Math.round(c.amount == null ? base * (100 + c.percent) : (base + c.amount) * 100) / 100);
    });
    return next;
  }
  function changeText(c) {
    var by = c.amount == null ? c.percent : c.amount;
    return (c.key === "住宅單價" ? "房價" : "營造單價") + (by < 0 ? "跌 " : "漲 ") + Math.abs(by) + (c.amount == null ? "%" : " 萬");
  }
  function compare(changes) {
    return compareWith(changed(changes));
  }
  function compareWith(next) {
    return whenCore(function () {
      return Promise.all([W.run({}), W.run(next)]);
    }).then(function (two) {
      var a = two[0].result,
        b = two[1].result;
      return {
        next: next,
        html:
          '<table class="sbx-table"><caption>' +
          Object.keys(next)
            .map(function (k) {
              return fieldText(k, next[k]);
            })
            .join("，") +
          '</caption><thead><tr><th scope="col">Core 結果</th><th scope="col">目前</th><th scope="col">情境</th></tr></thead><tbody>' +
          COMPARE.filter(function (k) {
            return k !== "value_multiple" || a[k] != null; // 沒填土地單價就沒有更新前價值可以比
          }).map(function (k) {
            return (
              '<tr><th scope="row">' +
              metricLabel(k) +
              (METRIC[k][1] ? "<small>" + METRIC[k][1] + "</small>" : "") +
              "</th><td>" +
              figure(a, k).replace(" 萬元", "") +
              "</td><td>" +
              figure(b, k).replace(" 萬元", "") +
              "</td></tr>"
            );
          }).join("") +
          "</tbody></table>",
        warns: warn(b),
      };
    });
  }
  var SCENARIOS = [
    ["房價 −10%", [{ key: "住宅單價", percent: -10 }]],
    ["營造 +15%", [{ key: "營造單價", percent: 15 }]],
    [
      "兩者同時",
      [
        { key: "住宅單價", percent: -10 },
        { key: "營造單價", percent: 15 },
      ],
    ],
  ];
  function renderScenarios() {
    var host = $("scn");
    host.hidden = false;
    host.innerHTML =
      '<h3 class="sbx-h3">如果市場變了</h3><div class="sbx-seg" role="group" aria-label="市場情境">' +
      SCENARIOS.map(function (s, i) {
        return '<button type="button" data-scn="' + i + '" aria-pressed="false">' + s[0] + "</button>";
      }).join("") +
      '</div><div id="scn-out" aria-live="polite"></div><div class="sbx-btns"><button type="button" class="sbx-btn" id="fit-floors">找容積用滿的樓層數</button></div>';
    $("fit-floors").addEventListener("click", function () {
      fitFloors();
    });
    host.querySelectorAll("[data-scn]").forEach(function (b) {
      b.addEventListener("click", function () {
        var on = b.getAttribute("aria-pressed") !== "true";
        host.querySelectorAll("[data-scn]").forEach(function (x) {
          x.setAttribute("aria-pressed", String(x === b && on));
        });
        runScenario(on ? SCENARIOS[Number(b.getAttribute("data-scn"))][1] : null);
      });
    });
  }
  var scnToken = 0;
  function runScenario(changes) {
    var token = ++scnToken,
      host = $("scn-out");
    if (!changes) {
      host.innerHTML = "";
      return;
    }
    host.innerHTML = '<p class="sbx-status">Core 計算中…</p>';
    compare(changes).then(
      function (c) {
        if (token === scnToken) host.innerHTML = c.html + c.warns.join("");
      },
      function (error) {
        if (token === scnToken) host.innerHTML = '<p class="sbx-warn">' + esc(W.why(error)) + "</p>";
      },
    );
  }

  // 樓層數不用公式推：Core 用標準層逐層試，停在再加一層就超出允建容積的地方。
  function fitFloors() {
    var button = $("fit-floors"),
      host = $("scn-out"),
      token = ++scnToken;
    button.disabled = true;
    host.innerHTML = '<p class="sbx-status">Core 逐層試算中…</p>';
    var show = function (html) {
      if (token === scnToken) host.innerHTML = html;
      return html;
    };
    return whenCore(W.fit).then(
      function (n) {
        button.disabled = false;
        if (token !== scnToken) return "";
        if (n < 1) return show('<p class="sbx-warn">這個標準層樓板連一層都放不下，請縮小標準層或提高容積條件。</p>');
        var done =
          '<p class="sbx-note">已改成 ' +
          n +
          (n >= 60 ? " 層：這是試算的上限，容積還沒用完，基地或標準層可能填錯。" : " 層：Core 逐層試算，再加一層就會超出允建容積。") +
          "每層樓板依目前的建蔽率假設。這裡只看容積，沒有檢查高度、退縮、臨路寬度與日照，要請建築師確認。</p>";
        W.set({ 地上樓層: n }); // 會重畫情境區，所以結果要寫進重畫後的那一格
        $("scn-out").innerHTML = done;
        return done;
      },
      function (error) {
        button.disabled = false;
        return show('<p class="sbx-warn">' + esc(W.why(error)) + "</p>");
      },
    );
  }
  window.LandDesk = { fitFloors: fitFloors, compareWith: compareWith };

  var searches = {},
    waiting = null; // 地圖還沒好時先問的地名
  function resume() {
    var w = waiting;
    waiting = null;
    if (w && w.token === asked) searchPlace(w.address, w.where);
  }
  // 位置的進度只寫在自己這一格，同一句話裡的行情、條件、圖層回答留著。
  function whereSay(parts) {
    $("where-say").innerHTML = parts
      .map(function (p) {
        return /^</.test(p) ? p : "<p>" + p + "</p>";
      })
      .join("");
  }
  function searchPlace(address, where) {
    var token = asked;
    if (mapState === "loading") {
      whereSay(["地圖還在載入，好了就接著查。"]);
      waiting = { token: asked, address: address, where: where };
      return;
    }
    if (mapState !== "ready") {
      whereSay(["地圖沒有載入，現在不能查地名。可以改用行政區，例如「台北市大安區」。"]);
      return;
    }
    // 同意過之後，只有「縣市＋行政區＋路名」的地址才直接查；其他說法可能夾帶別的字，每次都先給使用者看。
    var plain = where && where.road && /^.{2,6}(?:路|街|大道)/.test(where.road) && !/[^\u4e00-\u9fff\d]/.test(address);
    if (!(allowSearch && plain) && allowed !== address) {
      whereSay([
        "要查「" + esc(address) + "」在哪裡嗎？只有引號裡的字會送到 OpenStreetMap 的地名服務，其他資料不會送出。",
        '<div class="sbx-btns"><button type="button" class="sbx-go" id="allow-search">查位置</button></div>',
      ]);
      $("allow-search").addEventListener("click", function () {
        allowSearch = true;
        allowed = address;
        searchPlace(address, where);
      });
      return;
    }
    whereSay(["正在查「" + esc(address) + "」…"]);
    searches[token] = { address: address, where: where };
    send({ type: "land-map-search", id: token, q: address });
  }
  function searchDone(d) {
    var s = searches[d.id];
    delete searches[d.id];
    if (!s || d.id !== asked) return;
    lost = d.failed || !d.items.length;
    if (lost) fillMarket();
    if (d.failed) {
      whereSay(["地名服務沒有回應，稍後再試，或直接在地圖上點位置。"]);
      return;
    }
    if (!d.items.length) {
      whereSay(["找不到「" + esc(s.address) + "」。換成路名或附近的車站、學校試試，或直接點地圖。"]);
      return;
    }
    // 使用者寫了里名：優先用落在那個里的結果。一個都沒有就講出來，但地名服務不會列出整條路，所以不能說里名一定錯。
    var village = s.where && s.where.village,
      inside = d.items.findIndex(function (x) {
        return village && x.name.indexOf(village) >= 0;
      }),
      first = Math.max(0, inside),
      found = villagesOf(d.items),
      road = s.where && s.where.road,
      label = d.roadOnly ? s.address.replace(/(?:\d+巷)?(?:\d+弄)?\d+(?:之\d+)?號$/, "") : s.address;
    var use = function (i) {
      pickPoint(
        d.items[i].point,
        s.where ? s.where.place.code : null,
        { centre: d.items[i].point, zoom: 17, pitch: 55 },
        label,
        d.roadOnly || /(?:路|街|大道|段|巷|弄)$/.test(label),
      );
      onRoad(s.where);
      if (area) area.spot = spot;
      renderPrice();
      fillArea();
    };
    use(first);
    whereSay(
      [
        d.roadOnly
          ? "門牌查不到，先移到" + (road ? "「" + esc(road) + "」" : "這條路") + "。實際位置請在地圖上點。"
          : "已移到「" + esc(s.address) + "」。位置來自 OpenStreetMap，請在地圖上確認。",
        village && inside < 0 && found.length
          ? '<p class="sbx-warn">你寫的是' +
            esc(village) +
            "，找到的位置在" +
            esc(found.join("、")) +
            "。可能是路段或里名不對，也可能這條路還有別段沒列出來。請在地圖上點出正確位置，分區會跟著不同。</p>"
          : "<!-- -->",
      ].concat(
        d.items.length > 1
          ? [
              '<details class="sbx-more"><summary>其他 ' +
                (d.items.length - 1) +
                ' 個結果</summary><div class="chips col">' +
                d.items
                  .map(function (x, i) {
                    return i === first ? "" : '<button type="button" data-hit="' + i + '">' + esc(x.name) + "</button>";
                  })
                  .join("") +
                "</div></details>",
            ]
          : [],
      ),
    );
    out.querySelectorAll("[data-hit]").forEach(function (b) {
      b.addEventListener("click", function () {
        use(Number(b.getAttribute("data-hit")));
      });
    });
  }

  // 地名服務的回答形如「○○路二段, 中埔里, 桃園區, …」：只取里、村那一段。
  function villagesOf(items) {
    var names = {};
    items.forEach(function (x) {
      x.name.split(/[,，]\s*/).forEach(function (part) {
        if (/^[\u4e00-\u9fff]{2,3}[里村]$/.test(part)) names[part] = 1;
      });
    });
    return Object.keys(names);
  }

  function quakeSay() {
    if (!quakes) return "";
    if (!quakes.length) return "近 30 天臺灣周邊沒有規模 4 以上的地震紀錄。";
    var top = quakes.reduce(function (a, b) {
        return b.mag > a.mag ? b : a;
      }),
      text = function (q) {
        return (
          new Date(q.time).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric" }) +
          (q.town ? " 在" + townLabel(q.town) : " 在外海") +
          "，規模 " +
          q.mag.toFixed(1) +
          "、深 " +
          num(q.depth) +
          " 公里"
        );
      };
    return (
      "近 30 天臺灣周邊有 " +
      quakes.length +
      " 起規模 4 以上的地震。最近一起：" +
      text(quakes[0]) +
      "。最大一起：" +
      text(top) +
      "。"
    );
  }

  function isPrice(id) {
    return S.layer(id).kind === "price";
  }
  function ask(text) {
    var q = A.parse(text, G, S),
      say = [],
      token = ++asked;
    place.classList.remove("in-summary");
    if (!q.text) {
      welcome();
      return;
    }
    if (H.view() !== "land") H.openLand();
    if (!desktop()) {
      document.activeElement.blur();
      window.scrollTo(0, 0);
    }
    if (q.unknown) {
      answer(text, [
        "看不懂「" + esc(q.text.slice(0, 40)) + "」。這裡用固定規則比對，不是 AI，問法要貼近下面這些。",
        chips(CHIPS),
      ]);
      return;
    }
    if (q.negated) {
      answer(text, ["這裡看不懂「不要、不是、取消」這類否定句，所以什麼都沒有改。請直接說要改成什麼，例如「房價 65 萬」。"]);
      return;
    }
    // 有一段字認不出來、又沒有認出地方時，不能拿上一個地方或全台的數字來回答。
    var nowhere = !q.places.length && !q.where && !q.address && !q.coord,
      numbers = q.layersOn.some(isPrice) || q.actions.indexOf("market") >= 0;
    if (q.leftover && nowhere && numbers) {
      answer(text, [
        "認不出「" + esc(q.leftover) + "」是哪裡，先不給數字，免得答成別的地方。請打縣市加行政區，例如「台中市西屯區 房價」。",
        q.guess ? chips([text.replace(q.leftover, q.guess)]) : "",
      ]);
      return;
    }
    if (q.actions.indexOf("help") >= 0) {
      answer(text, [
        "可以問七種事：去哪裡（縣市、鄉鎮市區、路名、座標）、那一區的行情、疊什麼圖層、" +
          "改試算條件、市場情境、風險演練、市況模擬、房市與政策。要全部一起看就說「策略摘要」。一句話可以混著問。",
        chips(CHIPS),
      ]);
      return;
    }

    // 1 位置
    var missing = false;
    if (q.coord) {
      pickPoint([q.coord.lng, q.coord.lat], null, { centre: [q.coord.lng, q.coord.lat], zoom: 17, pitch: 55 });
      say.push("已移到座標 " + q.coord.lat + ", " + q.coord.lng + "。");
    } else if (q.where) {
      goPlace(q.where.place);
      onRoad(q.where);
      if (q.where.typed) say.push(typoSay(q.where.typed, q.where.place));
    } else if (q.places.length === 1) {
      var one = q.places[0],
        townless = !one.town && /^[\u4e00-\u9fff]{1,3}[鄉鎮市區]$/.test(q.leftover || "");
      missing = townless;
      goPlace(one);
      if (one.typed) say.push(typoSay(one.typed, one));
      say.push(
        (missing ? esc(one.county) + "沒有「" + esc(q.leftover) + "」，先" : "已") + "移到" + esc(spot.label) + "。",
      );
    } else if (q.places.length > 1) {
      var rest = q.text;
      say.push(
        "有 " + q.places.length + " 個地方符合，要看哪一個？",
        '<div class="chips">' +
          q.places
            .slice(0, 12)
            .map(function (p) {
              return (
                '<button type="button" data-ask="' +
                esc(
                  p.county +
                    (p.town || "") +
                    " " +
                    rest
                      .replace(p.town || p.county, "")
                      .replace((p.town || p.county).slice(0, -1), "")
                      .trim(),
                ) +
                '">' +
                esc(p.name) +
                "</button>"
              );
            })
            .join("") +
          "</div>",
      );
    } else if (q.actions.indexOf("home") >= 0) {
      setSpot(blank());
      fly({ home: true });
      say.push("回到全台灣。");
    }

    if (q.address && !q.coord) say.push('<div id="where-say"></div>');

    if (q.asking) say.push("這句看起來是在問問題，裡面的數字沒有套用到試算。要改條件請直接說，例如「獎勵率 50%」。");
    if (q.progress) say.push("你說的是同意進度，總戶數沒有改。這裡不記進度，存成案件後在地主整合頁逐戶登錄。");
    // 同一個問題，危老和都更的答案不同：句子講危老，或目前選的是危老，就用危老條例回答。
    var danger = /危老/.test(q.text) || (W.form().case_type === "danger_building" && !/都更|都市更新/.test(q.text));
    q.laws.forEach(function (key) {
      if (danger && (key === "negotiated" || key === "withdraw")) key = key === "negotiated" ? "danger_all" : "danger_withdraw";
      var rule = window.ConsentRules.data[/^danger/.test(key) ? "danger_building" : key === "negotiated" ? "negotiated" : ""] || {};
      var until = window.ConsentRules.deadlineText(rule);
      say.push(
        (until ? "<p><b>" + esc(until) + "</b></p>" : "") +
          "<p>" +
          esc(window.ConsentRules.data.notes[key]) +
          "</p>" +
          lawLink(rule),
      );
    });
    q.hints.forEach(function (text) {
      say.push(esc(text));
    });
    window.LandFaq.LIST.filter(function (f) {
      return q.faq.indexOf(f.id) >= 0;
    }).forEach(function (f) {
      // 要用 Core 數字回答的，先放固定說明，算好再換掉。
      var fixed = "<p>" + esc(f.say) + "</p>";
      say.push((f.need ? '<div class="faq-core" data-need="' + f.need + '">' + fixed + "</div>" : fixed) + (f.chips ? chips(f.chips) : ""));
    });
    if (q.skipped.length) say.push("「" + esc(q.skipped.join("」「")) + "」不是基地面積，沒有套用。這一項請到試算的「其他條件」填。");
    if (q.leftover && (q.places.length === 1 || q.where) && !missing)
      say.push("「" + esc(q.leftover) + "」看不懂，或本站沒有這項資料，以下只回答看得懂的部分。");

    // 2 圖層
    if (q.clearLayers) {
      layers.slice().forEach(function (id) {
        toggle(id, false);
      });
      say.push("圖層都關掉了。");
    }
    q.layersOff.forEach(function (id) {
      toggle(id, false);
      say.push("已關掉" + S.layer(id).name + "。");
    });
    var prices = q.layersOn.filter(isPrice),
      ranking = q.actions.indexOf("rank") >= 0,
      summing = q.actions.indexOf("summary") >= 0;
    if (ranking && !prices.length) {
      prices = ["priceNew"];
      toggle("priceNew", true);
    }
    if (prices.length) {
      prices.forEach(function (id) {
        toggle(id, true);
      });
    }
    // 有好幾個同名的地方時還不知道是哪一個，先不給數字；選了之後會帶著原本的問題再問一次。
    var unsure = q.places.length > 1,
      waiting = !!q.address && !q.where,
      zoning =
        (q.actions.indexOf("zoning") >= 0 && q.params.容積率 == null && q.params.建蔽率 == null) ||
        (q.actions.indexOf("sources") >= 0 && /分區|都市計畫/.test(q.text));
    area = {
      token: token,
      spot: spot,
      waiting: waiting,
      price: prices.length > 0 && !summing,
      zoning: zoning,
    };
    if ((area.price || zoning) && !unsure) say.push('<div id="area-say"></div>');
    if (prices.length && !unsure && !waiting && (ranking || !pricesOf(spot) || !spot.town))
      say.push(
        rankHtml(prices[prices.length - 1], spot.county, /最便宜|最低/.test(q.text)) ||
          "這個範圍的成交太少，排不出來。",
        pricesOf(spot) ? "" : PRICE_NOTE,
      );
    if (/法規/.test(q.text)) say.push(lawHtml());
    if (q.actions.indexOf("disaster") >= 0) say.push(disasterHtml());
    q.layersOn
      .filter(function (id) {
        return prices.indexOf(id) < 0;
      })
      .forEach(function (id) {
        var l = S.layer(id);
        toggle(id, true);
        if (id === "quake") say.push('<p id="quake-say">' + (quakeSay() || "正在讀取地震目錄…") + "</p>");
        else
          say.push(
            "已疊上" +
              l.name +
              "。" +
              l.note +
              (zoom < l.minzoom && !q.places.length && !q.coord ? "要放大到街區才看得到。" : ""),
          );
      });

    // 3 房市
    if (/交屋/.test(q.text)) say.push("本站沒有交屋戶數。下面是全國的住宅建照件數，不能當成交屋量。");
    if (/餘屋/.test(q.text))
      say.push("「餘屋」一般指完工後還沒賣掉的新成屋，本站沒有這項資料。下面是還沒賣掉的預售屋，兩個不一樣。");
    // 房貸題目很多種，只有問第二戶才拿第二戶回答。
    var asksSecond = /第\s*[二2]\s*戶|二房/.test(q.text),
      asksLand = /購地|土地|土融|素地/.test(q.text);
    if (q.topics.indexOf("credit") >= 0 && asksLand)
      say.push("買土地的貸款上限是取得成本和鑑價較低者的 5 成，其中 1 成要動工後才撥。都更、危老有證明文件的可以不適用，細節問承貸銀行。");
    q.topics.forEach(function (id) {
      var t = H.topicOf(id);
      if (t && id === "credit" && !asksSecond) t = { name: t.name, pin: "各類貸款的成數上限", value: "看清單" };
      if (t)
        say.push(
          '<button type="button" class="sbx-ref" data-open="' +
            id +
            '"><span>' +
            esc(t.name + "・" + (t.pin || t.note || "")) +
            "</span>" +
            esc(t.value) +
            " →</button>",
        );
    });

    // 4 官方系統
    if (q.actions.indexOf("sources") >= 0) {
      var links = S.linksFor(spot.county),
        want = /謄本|權屬/.test(q.text)
          ? "權屬"
          : /實價/.test(q.text)
            ? "現況"
            : /分區|都市計畫/.test(q.text)
              ? "管制"
              : null;
      var list = links.own.concat(links.national).filter(function (l) {
        return !want || l.level === want || (want === "管制" && /都市計畫/.test(l.name));
      });
      say.push(
        (spot.county ? esc(spot.county) : "全國") + "的官方系統，資料要到那邊查：",
        '<ul class="gov-list">' + list.slice(0, 7).map(ext).join("") + "</ul>",
      );
    }
    if (q.actions.indexOf("demo") >= 0)
      say.push('<div class="sbx-btns"><button type="button" class="sbx-btn" data-demo>打開示範街廓</button></div>');
    if (q.actions.indexOf("cases") >= 0) {
      var kept = window.CaseBus.readStore().order.length;
      pins = kept > 0;
      say.push(
        kept
          ? "這台裝置存有 " + kept + " 件案件，存過位置的已標在地圖上。"
          : "這台裝置還沒有案件。在開發試算填好四個數字，就能存成案件。",
        kept ? '<div class="sbx-btns"><a class="sbx-btn" href="overview.html">打開案件</a></div>' : "",
      );
      sync();
    }
    if (q.actions.indexOf("drill") >= 0) {
      if (!W.missing()) window.HomeDrill.start();
      say.push(W.missing() ? "風險演練會用你的試算條件重算。" + esc(W.missing()) + "。" : "風險演練開始了，在「開發試算」下面。");
    }
    if (q.actions.indexOf("new") >= 0) {
      if (W.pid()) location.assign("index.html?new=1");
      else $("btn-reset").click();
      say.push("已清空，從新的一塊地開始。存過的案件還在。");
    }

    // 5 策略摘要：把這塊地、行情、試算與還沒確認的事放在一起
    if (summing) say.push('<div id="sum-say"></div>');

    // 6 試算
    var keys = Object.keys(q.params),
      wantsDev =
        keys.length ||
        q.changes.length ||
        q.metrics.length ||
        q.actions.indexOf("calc") >= 0 ||
        q.actions.indexOf("fit") >= 0;
    // 存檔要使用者自己按：先說還沒存，再指到按鈕。
    if (q.actions.indexOf("save") >= 0)
      say.unshift(
        "<p><b>還沒有存。</b>" +
          (W.missing() ? esc(W.missing()) + "。" : "請按「開發試算」最下面的「" + esc($("btn-go-label").textContent) + "」。") +
          '</p><div class="sbx-btns"><button type="button" class="sbx-go" data-to="' +
          (W.missing() ? "sec-dev" : "case-name") +
          '">帶我去</button></div>',
      );
    var was = W.form(),
      typed = keys.filter(function (k) {
        return W.typed(k) !== "" && String(was[k]) !== String(q.params[k]);
      });
    if (keys.length) {
      W.set(q.params, priceFrom && { text: priceFrom, place: spot.town, zone: zoneFrom });
      say.push(
        "試算條件改成：" +
          keys
            .map(function (k) {
              return (
                esc(fieldText(k, q.params[k])) +
                (k === "基地面積" && q.ping ? "（" + num(q.ping, q.ping % 1 ? 1 : 0) + " 坪）" : "") +
                (typed.indexOf(k) >= 0 ? "（原本 " + esc(fieldText(k, was[k]).replace(/^[^\d]*/, "")) + "）" : "")
              );
            })
            .join("、") +
          "。",
      );
    }
    var consenting = q.actions.indexOf("consent") >= 0;
    outlook = q.actions.indexOf("market") >= 0 && !unsure ? token : 0;
    if (outlook)
      say.push(
        '<div id="market-say"><p class="sbx-status">Core 計算中…</p></div>',
        '<div class="sbx-btns"><button type="button" class="sbx-btn" data-to="market-sim">改假設、看完整模擬</button></div>',
      );
    if (consenting && !q.laws.length) say.push('<div id="consent-say"><p class="sbx-status">Core 計算中…</p></div>');
    if (wantsDev) say.push('<div id="dev-say"><p class="sbx-status">Core 計算中…</p></div>');
    answer(text, say.filter(Boolean));
    fillFaq(token);
    fillArea();
    if (q.address && !q.coord) searchPlace(q.where ? q.where.search : q.address, q.where);
    fillMarket();
    if (consenting && !q.laws.length)
      consentHtml()
        .catch(function (error) {
          return '<p class="sbx-warn">' + esc(W.why(error)) + "</p>";
        })
        .then(function (html) {
          if (token === asked) $("consent-say").innerHTML = html;
        });
    if (q.actions.indexOf("fit") >= 0) fitThenDevelop(q, token);
    else if (wantsDev) develop(q, token);
    // 摘要已經列出位置與行情，下面那張卡就先收起重複的部分。
    place.classList.toggle("in-summary", summing && !q.address);
    if (summing) summarise(token);
  }
  // 貸款、營業稅、合建分配的答案要用 Core 剛算出的那一份。還沒填齊就說還差什麼。
  function fillFaq(token) {
    var hosts = out.querySelectorAll(".faq-core");
    if (!hosts.length) return;
    if (W.missing()) {
      hosts[0].insertAdjacentHTML("beforeend", "<p>" + esc(W.missing()) + "。</p>");
      return;
    }
    var put = function (html) {
      if (token !== asked) return;
      hosts.forEach(function (h) {
        var text = html(h.getAttribute("data-need"));
        if (text) h.innerHTML = text;
      });
    };
    whenCore(function () {
      return W.run({});
    }).then(
      function (m) {
        put(function (need) {
          var note = (m.result.warnings || []).filter(function (w) {
            return w.code === "JOINT_SPLIT";
          })[0];
          var text = need === "loan" ? W.loanText(m.review) : need === "vat" ? W.vatText(m.review) : note ? note.message + "。" : "";
          return text && "<p>" + esc(text) + "</p>";
        });
      },
      function (error) {
        put(function () {
          return '<p class="sbx-warn">' + esc(W.why(error)) + "</p>";
        });
      },
    );
  }
  function typoSay(typed, p) {
    return esc(p.county) + "沒有「" + esc(typed) + "」，改用「" + esc(p.town) + "」查。";
  }
  // 這一頁正在調整的案件。分頁裡記著的可能是另一件，不能拿它的判定來回答這塊地。
  function openCase() {
    return (W.pid() && window.CaseBus.readStore().projects[W.pid()]) || null;
  }
  var summary = null;
  function summarise(token) {
    var mine = (summary = { token: token, core: '<p class="sbx-status">Core 計算中…</p>' });
    fillSummary();
    compare([{ key: "住宅單價", percent: -10 }])
      .then(
        function (c) {
          mine.core = c.html + c.warns.join("");
        },
        function (error) {
          mine.core = notYet(error);
        },
      )
      .then(function () {
        if (mine === summary) fillSummary();
      });
  }
  function fillSummary() {
    var host = $("sum-say");
    if (!host || !summary || summary.token !== asked) return;
    var links = S.linksFor(spot.county),
      zone = links.own.filter(function (l) {
        return /分區/.test(l.name);
      })[0],
      rec = openCase(),
      todo = [];
    if (!spot.point) todo.push("在地圖上點出基地，才查得到地段與現況用途。");
    if (!spot.area) todo.push("描出基地範圍，或把謄本面積填進試算。");
    var open = window.RuleStatus.pending(W.rules());
    todo.push(
      (open.length
        ? "法規條件有 " +
          open.length +
          " 項待確認：" +
          open
            .map(function (r) {
              return esc(r.label);
            })
            .join("、") +
          "。分區與容積率可以查"
        : "法規條件都標為已確認。要再查分區：") +
        (zone
          ? '<a href="' + esc(zone.url) + '" target="_blank" rel="noopener noreferrer">' + esc(zone.name) + " ↗</a>"
          : spot.point
            ? '<a href="' +
              esc(S.officialMap(spot.point)) +
              '" target="_blank" rel="noopener noreferrer">官方圖台 ↗</a>'
            : "點出基地後可直接開官方圖台") +
        "。",
    );
    todo.push("液化與地質敏感區：疊圖層看大範圍，個案以主管機關查詢為準。");
    if (!rec) todo.push("地主清冊與收支：存成案件後補上，才會有 GO／CAUTION／STOP 判定。");
    host.innerHTML =
      '<h2 class="sbx-h3">位置</h2>' +
      (spot.point ? factRows() : "<p>" + esc(spot.label || "還沒選位置") + "</p>") +
      (pricesOf(spot)
        ? '<h2 class="sbx-h3">行情</h2>' +
          priceHtml(spot) +
          mineRow(spot) +
          '<div class="sbx-btns">' +
          useHtml(spot) +
          "</div>"
        : "") +
      '<h2 class="sbx-h3">試算</h2>' +
      (W.missing() ? "" : "<p>" + inputs(W.form()) + "。</p>") +
      summary.core +
      (W.missing() ? "" : rulesSay()) +
      '<h2 class="sbx-h3">還沒確認的事</h2><ul class="todo"><li>' +
      todo.join("</li><li>") +
      "</li></ul>";
    bindAsk(host);
    bindGo(host);
  }
  // 先改樓層再重算，結果接在同一則回答裡，上面的行情與分區留著。
  function fitThenDevelop(q, token) {
    fitFloors().then(function (said) {
      if (token !== asked) return;
      var old = out.querySelector(".fit-say");
      if (old) old.remove();
      $("dev-say").insertAdjacentHTML("beforebegin", '<div class="fit-say">' + said + "</div>");
      develop(q, token);
    });
  }
  // 樓層超出允建容積時，投報率會被「蓋了卻不能賣」的樓板拉低，要先改樓層再看。
  function overHtml(r, form) {
    if (!(r.remaining_floor_area < 0)) return "";
    return (
      '<p class="sbx-warn">現在設定 ' +
      num(form.地上樓層 || FIELD.地上樓層.def) +
      " 層，超出允建容積 " +
      num(-r.remaining_floor_area) +
      " ㎡。超出的樓板要花營造費卻不能賣，先改樓層再看投報率。</p>" +
      '<div class="sbx-btns"><button type="button" class="sbx-go" data-fit>找容積用滿的樓層數</button></div>'
    );
  }
  // 「划算嗎」「分回多少」最容易誤會的地方，跟著數字一起說。
  function meaning(metrics) {
    var unset = W.unset(),
      say = [];
    var joint = W.form().mode === "合建",
      split = joint && Number(W.form().地主分配比例) > 0, // 談定分配比例：投報率是建商的，地主分回照比例
      bought = joint && !split && Number(W.form().土地成本) > 0; // 買地自己蓋：沒有地主，算出來的是開發商的利潤
    if (metrics.indexOf("return_rate") >= 0)
      say.push(
        split
          ? "這是建商的投報率：建商分到的價值扣掉成本，再除以成本，稅前。不是年報酬。"
          : bought
          ? "你填了土地取得成本，所以這裡的投報率是開發商的稅前利潤除以含土地的總成本，不是年報酬。"
          : "投報率是地主分回除以共同負擔，稅前；不是建商的利潤，也不是年報酬。",
      );
    if (metrics.indexOf("owner_return_value") >= 0)
      say.push(
        split
          ? "地主分回是總銷乘上你填的分配比例，全體地主合計，不是一戶分到的。"
          : bought
          ? "你填了土地取得成本，所以「地主分回」這個數字其實是開發商的稅前利潤。"
          : "地主分回是全體地主合計，不是一戶分到的；送審的算法不同，在開發試算有並列。",
      );
    if (unset.length)
      say.push(
        "還有 " +
          unset.length +
          " 項是預設值，不是這塊地的資料" +
          (unset.indexOf("住宅單價") >= 0 ? "，包含房價 " + num(W.form().住宅單價) + " 萬" : "") +
          "。",
      );
    return say.length ? '<p class="sbx-note">' + say.join("") + "</p>" : "";
  }
  function develop(q, token) {
    var metrics = q.metrics.filter(function (k) {
        return METRIC[k];
      }),
      form = W.form();
    var work = q.changes.length
      ? compare(q.changes).then(function (c) {
          return (
            "<p>" +
            q.changes.map(changeText).join("，") +
            "，其他條件不變：</p>" +
            c.html +
            c.warns.join("") +
            '<div class="sbx-btns"><button type="button" class="sbx-btn" id="use-scn">把這組條件放進試算</button></div>'
          );
        })
      : whenCore(function () {
          return W.run({});
        }).then(function (m) {
          var r = m.result,
            html =
              (Object.keys(q.params).length ? "" : "<p>依目前的條件（" + inputs(form) + "）：</p>") +
              overHtml(r, form) +
              resultTable(
                r,
                metrics.length
                  ? metrics
                  : ["allow_floor_area", "remaining_floor_area", "shared_cost_ratio", "return_rate"],
              ) +
              rulesSay() +
              meaning(metrics) +
              warn(r, "VOLUME_EXCEEDED").join(""); // 超出容積已經寫在最上面
          if (q.metrics.indexOf("verdict") >= 0) html += verdictSay();
          return (
            html +
            '<div class="sbx-btns"><button type="button" class="sbx-btn" data-to="sec-dev">看完整試算</button></div>'
          );
        });
    work
      .then(
        function (html) {
          return html;
        },
        notYet,
      )
      .then(function (html) {
        var host = $("dev-say");
        if (token !== asked || !host) return;
        host.innerHTML = html;
        bindGo(host);
        if (host.querySelector("[data-fit]"))
          host.querySelector("[data-fit]").addEventListener("click", function () {
            this.disabled = true;
            fitThenDevelop(q, token);
          });
        if ($("use-scn"))
          $("use-scn").addEventListener("click", function () {
            var next = changed(q.changes);
            W.set(next);
            $("use-scn").disabled = true;
            $("use-scn").textContent = "已放進試算";
          });
      });
  }
  // 判定只引用決策引擎對這份快照的輸出；沒有清冊與收支就說沒有，不拿投報率代替。
  function verdictSay() {
    var rec = openCase(),
      v = rec && window.CaseBus.stepValues(rec).decision;
    if (v && v.bound && v.items[0].value)
      return "<p>這件案件的判定是 <b>" + esc(v.items[0].value) + "</b>（決策引擎，依已儲存的快照）。</p>";
    return "<p>GO／CAUTION／STOP 還判不出來：判定需要地主清冊、管理費與我方收支。存成案件後可在四步工作補上。</p>";
  }

  // ── 事件 ────────────────────────────────────────────────
  function desktop() {
    return window.matchMedia("(min-width:900px)").matches;
  }
  $("ask").addEventListener("submit", function (e) {
    e.preventDefault();
    ask($("ask-input").value);
  });
  window.addEventListener("message", function (e) {
    if (e.source !== frame.contentWindow || e.origin !== location.origin || !e.data) return;
    var d = e.data;
    if (d.type === "land-map-ready" && mapState !== "ready") {
      mapState = "ready";
      sync();
      arrive();
      resume();
    }
    if (d.type === "land-map-unavailable") {
      mapState = "off";
      renderLayerNotes();
      resume();
    }
    if (d.type === "land-map-status") {
      status = d.status || {};
      renderLayerNotes();
      if (status.quake === "failed" && $("quake-say")) $("quake-say").textContent = "地震目錄現在取不到，稍後再試。";
    }
    if (d.type === "land-map-view") {
      var before = zoom;
      zoom = d.zoom;
      if (
        layers.some(function (id) {
          var m = S.layer(id).minzoom;
          return before < m !== zoom < m;
        })
      )
        renderLayerNotes();
    }
    if (d.type === "land-map-pick" && validPoint(d.point)) {
      if (!$("sum-say")) place.classList.remove("in-summary");
      pickPoint(d.point, d.town, d.zoom < 14 ? { centre: d.point, zoom: 15.5, pitch: 50 } : null);
      if (H.view() !== "land") H.openLand();
    }
    if (d.type === "land-map-facts" && d.id === factsId) {
      facts = d;
      // 離線界線有簡化，靠近區界時以國土測繪中心的回答為準。
      var official =
        d.live &&
        G.filter(function (t) {
          return t[1] === d.live.county.replace(/臺/g, "台") && t[2] === d.live.town.replace(/臺/g, "台");
        })[0];
      if (official && official[0] !== spot.town) {
        if (spot.label === townLabel(spot.town) || spot.label === "臺灣外海") spot.label = official[1] + official[2];
        spot.town = official[0];
        spot.county = official[1];
        placed();
        sync();
      }
      if (!spot.town && d.town) {
        spot.town = d.town;
        spot.county = byCode[d.town] ? byCode[d.town][1] : null;
        if (!spot.label || spot.label === "臺灣外海") spot.label = townLabel(d.town);
        placed();
        sync();
      }
      lost = !spot.town;
      if (lost) fillMarket();
      needZones();
      renderPlace();
      fillArea();
    }
    if (d.type === "land-map-search") searchDone(d);
    if (d.type === "land-map-quakes") {
      quakes = d.list;
      renderLayerNotes();
      if ($("quake-say")) $("quake-say").textContent = quakeSay();
    }
    if (d.type === "land-map-outline") {
      drawing = false;
      if (d.ring && d.area > 0) {
        var c = d.centre;
        var next = { point: c, outline: d.ring, area: d.area, town: null, county: null, label: "" };
        if (otherSite(spot, next)) W.moved();
        spot = next;
        facts = null;
        factsId++;
        send({ type: "land-map-lookup", id: factsId, point: c });
        var typed = Number(W.typed("基地面積")),
          kept = typed > 0 && typed !== drawnArea && typed !== d.area; // 自己填過的面積（多半是謄本）不直接蓋掉
        if (!kept) W.set({ 基地面積: (drawnArea = d.area) }, DRAWN);
        answer("描出基地範圍", [
          "約 " +
            num(d.area) +
            (kept
              ? " ㎡。你原本填的是 " + num(typed) + " ㎡，試算先照原本的；謄本面積比描的準。"
              : " ㎡，已填進開發試算的「基地面積」。"),
          kept ? '<div class="sbx-btns"><button type="button" class="sbx-btn" id="use-drawn">改用描出的面積</button></div>' : "",
          '<div id="dev-say"><p class="sbx-status">Core 計算中…</p></div>',
        ].filter(Boolean));
        if (kept)
          $("use-drawn").addEventListener("click", function () {
            W.set({ 基地面積: (drawnArea = d.area) }, DRAWN);
            this.disabled = true;
            this.textContent = "已改用 " + num(d.area) + " ㎡";
            develop({ params: {}, changes: [], metrics: [] }, ++asked);
          });
        develop({ params: kept ? {} : { 基地面積: d.area }, changes: [], metrics: [] }, ++asked);
        // 還沒有樓層可看時保持俯視，不然剛描好的範圍會被旁邊的建物擋住。
        flat = !!W.missing();
        fly({ centre: c, zoom: 17.2, pitch: flat ? 0 : 58, bearing: flat ? 0 : -20 });
      }
      renderPlace();
      sync();
    }
    if (d.type === "land-map-case") {
      var saved = readSaved().cases[d.id];
      if (saved && window.CaseBus.readStore().projects[d.id]) {
        window.CaseBus.setActive(d.id);
        location.assign("overview.html");
      }
    }
  });
  // 有作用中案件而且存過位置，就從那裡開始。
  function arrive() {
    var pid = W.pid(),
      saved = pid && readSaved().cases[pid];
    if (spot.point || spot.town || spot.county || !saved) return;
    drawnArea = saved.area || 0;
    // 只選到行政區、沒有點位置的案件，也要回到那個區，不然市況會變成別的縣市。
    if (!validPoint(saved.point)) {
      var p = A.placeOf(saved.town, saved.county, G);
      if (p) goPlace(p);
    } else
      setSpot(Object.assign(blank(), saved, { county: byCode[saved.town] ? byCode[saved.town][1] : null }), {
        centre: saved.point,
        zoom: 16.5,
        pitch: 55,
      });
  }
  document.addEventListener("home-result", sync);
  document.addEventListener("home-blank", sync);
  document.addEventListener("home-input", function () {
    fillGap();
    renderPrice();
    runScenario(null);
    $("scn")
      .querySelectorAll("[data-scn]")
      .forEach(function (b) {
        b.setAttribute("aria-pressed", "false");
      });
  });
  document.addEventListener("home-case-saved", function (e) {
    saveSpot(e.detail.pid);
  });
  document.addEventListener("desk-theme", function () {
    renderLayerNotes();
    sync();
  });
  document.addEventListener("desk-view", sync);
  window.addEventListener("resize", sync);

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && drawing) setDrawing(false);
  });

  renderScenarios();
  renderPlace();
  welcome();
  frame.src = frame.dataset.src; // 接收訊息的程式都掛好了才啟動，地圖的「準備好了」不會漏掉
})();
