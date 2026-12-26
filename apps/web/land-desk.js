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
    mapState = "loading",
    quakes = null,
    asked = 0,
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
    if (!pid || !spot.point) return;
    var d = readSaved();
    d.cases[pid] = { point: spot.point, outline: spot.outline, area: spot.area, town: spot.town, label: spot.label };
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
  function sync() {
    send({
      type: "land-map-state",
      theme: document.documentElement.getAttribute("data-theme"),
      inset: H.inset(),
      drawing: drawing,
      layers: layers.map(function (id) {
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
      cases: caseSpots().filter(function (c) {
        return c.id !== W.pid() || !spot.point;
      }),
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
      (spot.area ? '<p class="sbx-note">範圍是你自己描的，不是地籍測量成果；面積以謄本為準。</p>' : "")
    );
  }
  function renderPlace() {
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
    var openLinks = place.querySelector(".gov") && place.querySelector(".gov").open;
    place.innerHTML =
      '<h1 class="sbx-h1">' +
      esc(name) +
      "</h1>" +
      (spot.point || spot.label
        ? '<div class="facts">' + factRows() + "</div>"
        : '<p class="sbx-lead">點地圖選一塊地，或輸入地名、路名和試算條件。</p>') +
      '<div class="sbx-btns"><button type="button" class="sbx-btn" id="draw-site" aria-pressed="' +
      drawing +
      '">' +
      (spot.outline ? "重描基地範圍" : "描出基地範圍") +
      "</button>" +
      (spot.point || spot.label ? '<button type="button" class="sbx-btn" id="clear-spot">清除選取</button>' : "") +
      "</div>" +
      '<div id="area-price"></div><h2 class="sbx-h3">疊上圖層</h2>' +
      groups +
      '<ul class="lyr-on" id="lyr-on"></ul>' +
      '<details class="sbx-more gov"' +
      (openLinks ? " open" : "") +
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
      '<p class="sbx-note">點地圖時，座標會送到國土測繪中心查地段。案件與試算只留在這台裝置。3D 建物來自 OpenStreetMap，有些高度是推估的。</p>';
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
    renderPrice();
    renderLayerNotes();
    fillSummary();
  }

  // ── 區域行情 ─────────────────────────────────────────────
  // 統計值來自 land-prices.js（建置時彙整好的實價登錄），這裡只查表與排序。
  var PERIOD = P.from.replace("-", "/") + "–" + P.to.replace("-", "/");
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
  function priceHtml(s) {
    var p = pricesOf(s);
    if (!p) return "";
    return (
      (p.wide ? '<p class="sbx-note">這一區成交太少或沒有分區資料，以下是' + esc(p.of) + "全市的統計。</p>" : "") +
      '<div class="sbx-rows">' +
      priceRow("預售中位數", p.rows[0]) +
      priceRow("成屋中位數", p.rows[1]) +
      "</div>"
    );
  }
  function useHtml(s) {
    var p = pricesOf(s),
      v = p && p.rows[0];
    if (!v || Number(W.form().住宅單價) === v[0]) return "";
    return (
      '<button type="button" class="sbx-btn" data-ask="房價 ' +
      v[0] +
      '">用預售中位數 ' +
      num(v[0], 1) +
      " 萬試算</button>"
    );
  }
  var PRICE_NOTE =
    '<p class="sbx-note">內政部實價登錄 ' + PERIOD + " 的成交，已排除親友、標售等特殊交易。中位數不是個案估價。</p>";
  // 你的假設落在區內成交的哪一段：只比大小，不下判斷。
  function mineRow(s) {
    var p = pricesOf(s),
      v = p && p.rows[0],
      mine = Number(W.form().住宅單價);
    if (!v || !(mine > 0)) return "";
    var where =
      mine > v[2] ? "高於四分之三的預售成交" : mine < v[1] ? "低於四分之三的預售成交" : "在預售成交的中間一半";
    return (
      '<div class="sbx-rows join">' + row("你的試算房價", perPing(mine) + "<small>" + where + "</small>") + "</div>"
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
    sync();
    if (on && !desktop()) window.scrollTo(0, 0);
  }
  function townLabel(code) {
    var t = byCode[code];
    return t ? t[1] + t[2] : "";
  }
  function setSpot(next, move) {
    spot = next;
    facts = null;
    factsId++;
    renderPlace();
    sync();
    if (spot.point) send({ type: "land-map-lookup", id: factsId, point: spot.point });
    if (move) fly(move);
  }
  function pickPoint(point, town, move, name) {
    var t = byCode[town];
    setSpot(
      {
        point: point,
        outline: null,
        area: null,
        town: town || null,
        county: t ? t[1] : null,
        label: name || townLabel(town) || "臺灣外海",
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

  // ── 對話框 ───────────────────────────────────────────────
  var FIELD = {};
  window.CaseBus.FIELDS.forEach(function (f) {
    FIELD[f.k] = f;
  });
  var fieldText = function (k, v) {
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
  };
  var figure = function (r, k) {
    return r && r[k] != null ? (METRIC[k][1] ? num(r[k]) + " " + METRIC[k][1] : pct(r[k])) : "—";
  };
  var CHIPS = [
    "板橋區 策略摘要",
    "新北市 預售房價 排行",
    "大同區 土壤液化",
    "基地 300 坪 容積率 225 房價 95",
    "房價跌 10%",
    "近 30 天地震",
    "第二戶房貸成數",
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
  function bindAsk(host) {
    host.querySelectorAll("[data-ask]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("ask-input").value = b.getAttribute("data-ask");
        ask(b.getAttribute("data-ask"));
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
    out.querySelectorAll("[data-to]").forEach(function (b) {
      b.addEventListener("click", function () {
        $(b.getAttribute("data-to")).scrollIntoView({ block: "start", behavior: "smooth" });
      });
    });
  }
  function welcome() {
    answer("", ['<p class="ask-tip">可以這樣問</p>', chips(CHIPS)]);
  }

  function whenCore(run) {
    var c = window.HomeCore;
    if (c.ready()) return run();
    if (c.failed()) return Promise.reject(new Error("core"));
    return new Promise(function (ok, no) {
      document.addEventListener(
        "home-core-ready",
        function () {
          ok(run());
        },
        { once: true },
      );
      document.addEventListener(
        "home-core-failed",
        function () {
          no(new Error("core"));
        },
        { once: true },
      );
    });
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
  function resultTable(r, keys) {
    return (
      '<div class="sbx-rows">' +
      keys
        .map(function (k) {
          return (
            '<div class="sbx-row' +
            (k === "remaining_floor_area" && r[k] < 0 ? " neg" : "") +
            '"><span>' +
            METRIC[k][0] +
            "</span><b>" +
            figure(r, k) +
            "</b></div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function warn(r) {
    return (r.warnings || [])
      .filter(function (w) {
        return w && w.message && w.level !== "info";
      })
      .slice(0, 3)
      .map(function (w) {
        return '<p class="sbx-warn">Core 提醒：' + esc(w.message) + "</p>";
      });
  }

  // 情境比較：同一組輸入改一兩個條件，兩邊都由 Core 算。
  var COMPARE = ["total_sales", "shared_cost_ratio", "return_rate", "owner_return_value"];
  function changed(changes) {
    var f = W.form(),
      next = {};
    changes.forEach(function (c) {
      var base = next[c.key] != null ? next[c.key] : f[c.key] != null ? Number(f[c.key]) : FIELD[c.key].def;
      next[c.key] = Math.round(base * (100 + c.percent)) / 100;
    });
    return next;
  }
  function changeText(c) {
    return (c.key === "住宅單價" ? "房價" : "營造單價") + (c.percent < 0 ? "跌 " : "漲 ") + Math.abs(c.percent) + "%";
  }
  function compare(changes) {
    var next = changed(changes);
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
          COMPARE.map(function (k) {
            return (
              '<tr><th scope="row">' +
              METRIC[k][0] +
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
      function () {
        if (token === scnToken) host.innerHTML = '<p class="sbx-warn">計算核心目前無法使用，這裡不顯示估算值。</p>';
      },
    );
  }

  // 樓層數不用公式推：逐層請 Core 算，找到容積餘量還沒變負的最高一層。
  function fitFloors() {
    var button = $("fit-floors"),
      host = $("scn-out"),
      token = ++scnToken,
      from = Math.max(1, Math.round(Number(W.form().地上樓層) || 7));
    button.disabled = true;
    host.innerHTML = '<p class="sbx-status">Core 逐層試算中…</p>';
    var fits = function (n) {
      return W.run({ 地上樓層: n }).then(function (m) {
        return m.result.remaining_floor_area >= 0;
      });
    };
    var walk = function (n, up) {
      if (n < 1) return Promise.resolve(0);
      if (n > 60) return Promise.resolve(60);
      return fits(n).then(function (ok) {
        return up ? (ok ? walk(n + 1, true) : n - 1) : ok ? n : walk(n - 1, false);
      });
    };
    whenCore(function () {
      return fits(from).then(function (ok) {
        return walk(ok ? from + 1 : from - 1, ok);
      });
    }).then(
      function (n) {
        button.disabled = false;
        if (token !== scnToken) return;
        if (n < 1) {
          host.innerHTML = '<p class="sbx-warn">這個標準層樓板連一層都放不下，請縮小標準層或提高容積條件。</p>';
          return;
        }
        W.set({ 地上樓層: n });
        $("scn-out").innerHTML =
          '<p class="sbx-note">已改成 ' +
          n +
          " 層：Core 逐層試算，再加一層就會超出允建容積。每層樓板依目前的建蔽率假設。</p>";
      },
      function () {
        button.disabled = false;
        if (token === scnToken) host.innerHTML = '<p class="sbx-warn">計算核心目前無法使用，這裡不顯示估算值。</p>';
      },
    );
  }

  var searches = {};
  function searchPlace(q, address) {
    var token = asked;
    if (mapState !== "ready") {
      answer(q, ["地圖沒有載入，現在不能查地名。可以改用行政區，例如「台北市大安區」。"]);
      return;
    }
    if (!allowSearch) {
      answer(q, [
        "要查「" + esc(address) + "」在哪裡嗎？這幾個字會送到 OpenStreetMap 的地名服務，其他資料不會送出。",
        '<div class="sbx-btns"><button type="button" class="sbx-go" id="allow-search">查位置</button></div>',
      ]);
      $("allow-search").addEventListener("click", function () {
        allowSearch = true;
        searchPlace(q, address);
      });
      return;
    }
    answer(q, ["正在查「" + esc(address) + "」…"]);
    searches[token] = { q: q, address: address };
    send({ type: "land-map-search", id: token, q: address });
  }
  function searchDone(d) {
    var s = searches[d.id];
    delete searches[d.id];
    if (!s || d.id !== asked) return;
    if (d.failed) {
      answer(s.q, ["地名服務沒有回應，稍後再試，或直接在地圖上點位置。"]);
      return;
    }
    if (!d.items.length) {
      answer(s.q, ["找不到「" + esc(s.address) + "」。換成路名或附近的車站、學校試試，或直接點地圖。"]);
      return;
    }
    var use = function (i) {
      pickPoint(d.items[i].point, null, { centre: d.items[i].point, zoom: 17, pitch: 55 }, s.address);
    };
    use(0);
    answer(
      s.q,
      [
        d.roadOnly
          ? "門牌查不到，先移到這條路。實際位置請在地圖上點。"
          : "已移到「" + esc(s.address) + "」。位置來自 OpenStreetMap，請在地圖上確認。",
      ].concat(
        d.items.length > 1
          ? [
              '<details class="sbx-more"><summary>其他 ' +
                (d.items.length - 1) +
                ' 個結果</summary><div class="chips col">' +
                d.items
                  .slice(1)
                  .map(function (x, i) {
                    return '<button type="button" data-hit="' + (i + 1) + '">' + esc(x.name) + "</button>";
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
        "看不懂「" + esc(q.unknown) + "」。這裡用固定規則比對，不是 AI，問法要貼近下面這些。",
        chips(CHIPS),
      ]);
      return;
    }
    if (q.actions.indexOf("help") >= 0) {
      answer(text, [
        "可以問六種事：去哪裡（縣市、鄉鎮市區、路名、座標）、那一區的行情、疊什麼圖層、改試算條件、市場情境、房市與政策。要全部一起看就說「策略摘要」。一句話可以混著問。",
        chips(CHIPS),
      ]);
      return;
    }

    // 1 位置
    if (q.coord) {
      pickPoint([q.coord.lng, q.coord.lat], null, { centre: [q.coord.lng, q.coord.lat], zoom: 17, pitch: 55 });
      say.push("已移到座標 " + q.coord.lat + ", " + q.coord.lng + "。");
    } else if (q.places.length === 1) {
      goPlace(q.places[0]);
      say.push("已移到" + esc(spot.label) + "。");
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
    var prices = q.layersOn.filter(function (id) {
        return S.layer(id).kind === "price";
      }),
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
      var one = q.places[0] || spot,
        stats = priceHtml(one);
      if (stats && !summing)
        say.push(
          "<p>" + esc(pricesOf(one).of) + "的住宅成交行情：</p>",
          stats,
          one.town ? '<div class="sbx-btns">' + useHtml(spot) + "</div>" : "",
        );
      if (ranking || !stats || !one.town)
        say.push(
          rankHtml(prices[prices.length - 1], one.county, /最便宜|最低/.test(q.text)) ||
            "這個範圍的成交太少，排不出來。",
        );
      say.push(PRICE_NOTE);
    }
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
    q.topics.forEach(function (id) {
      var t = H.topicOf(id);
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
      var rec = window.CaseBus.activeRecord();
      say.push(
        rec
          ? "你的案件在下方的開發試算，也可以打開案件總覽。"
          : "這台裝置還沒有案件。填好條件按「快速評估」，再存成案件。",
        rec ? '<div class="sbx-btns"><a class="sbx-btn" href="overview.html">案件總覽</a></div>' : "",
      );
    }
    if (q.actions.indexOf("new") >= 0) {
      $("new-case").click();
      say.push("已換成新的試算，原本的案件還在。");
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
        q.actions.indexOf("save") >= 0;
    if (keys.length) {
      W.set(q.params);
      say.push(
        "試算條件改成：" +
          keys
            .map(function (k) {
              return (
                esc(fieldText(k, q.params[k])) +
                (k === "基地面積" && q.ping ? "（" + num(q.ping, q.ping % 1 ? 1 : 0) + " 坪）" : "")
              );
            })
            .join("、") +
          "。",
      );
    }
    if (wantsDev) say.push('<div id="dev-say"><p class="sbx-status">Core 計算中…</p></div>');
    if (q.address) {
      searchPlace(text, q.address);
      if (wantsDev)
        out.insertAdjacentHTML("beforeend", '<div id="dev-say"><p class="sbx-status">Core 計算中…</p></div>');
    } else answer(text, say.filter(Boolean));
    if (wantsDev) develop(q, token);
    // 摘要已經列出位置與行情，下面那張卡就先收起重複的部分。
    place.classList.toggle("in-summary", summing && !q.address);
    if (summing) summarise(token);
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
        function () {
          mine.core = '<p class="sbx-warn">計算核心目前無法使用，這裡不顯示估算值。</p>';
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
      rec = window.CaseBus.activeRecord(),
      todo = [];
    if (!spot.point) todo.push("在地圖上點出基地，才查得到地段與現況用途。");
    if (!spot.area) todo.push("描出基地範圍，或把謄本面積填進試算。");
    todo.push(
      "使用分區與法定容積率：" +
        (zone
          ? '<a href="' + esc(zone.url) + '" target="_blank" rel="noopener noreferrer">' + esc(zone.name) + " ↗</a>"
          : spot.point
            ? '<a href="' +
              esc(S.officialMap(spot.point)) +
              '" target="_blank" rel="noopener noreferrer">官方圖台 ↗</a>'
            : "點出基地後可直接開官方圖台") +
        "。試算目前用 " +
        num(W.form().容積率) +
        "%，還沒對照官方資料。",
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
      '<h2 class="sbx-h3">試算</h2><p>' +
      inputs(W.form()) +
      "。</p>" +
      summary.core +
      '<h2 class="sbx-h3">還沒確認的事</h2><ul class="todo"><li>' +
      todo.join("</li><li>") +
      "</li></ul>";
    bindAsk(host);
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
              resultTable(
                r,
                metrics.length
                  ? metrics
                  : ["allow_floor_area", "remaining_floor_area", "shared_cost_ratio", "return_rate"],
              ) +
              warn(r).join("");
          if (q.metrics.indexOf("verdict") >= 0) html += verdictSay();
          return (
            html +
            '<div class="sbx-btns"><button type="button" class="sbx-btn" data-to="sec-dev">看完整試算</button>' +
            (r.remaining_floor_area < 0
              ? '<button type="button" class="sbx-btn" data-fit>找容積用滿的樓層數</button>'
              : "") +
            "</div>"
          );
        });
    work
      .then(
        function (html) {
          return html;
        },
        function () {
          return '<p class="sbx-warn">計算核心目前無法使用，這裡不顯示估算值。你填的條件已保留。</p>';
        },
      )
      .then(function (html) {
        var host = $("dev-say");
        if (token !== asked || !host) return;
        host.innerHTML = html;
        var b = host.querySelector("[data-to]");
        if (b)
          b.addEventListener("click", function () {
            $("sec-dev").scrollIntoView({ block: "start", behavior: "smooth" });
          });
        if (host.querySelector("[data-fit]"))
          host.querySelector("[data-fit]").addEventListener("click", function () {
            $("sec-dev").scrollIntoView({ block: "start" });
            fitFloors();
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
    var rec = window.CaseBus.activeRecord(),
      v = rec && window.CaseBus.stepValues(rec).decision;
    if (v && v.bound && v.items[0].value)
      return "<p>作用中案件的判定是 <b>" + esc(v.items[0].value) + "</b>（決策引擎，依已儲存的快照）。</p>";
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
    if (d.type === "land-map-ready") {
      mapState = "ready";
      sync();
      arrive();
    }
    if (d.type === "land-map-unavailable") {
      mapState = "off";
      renderLayerNotes();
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
        sync();
      }
      if (!spot.town && d.town) {
        spot.town = d.town;
        spot.county = byCode[d.town] ? byCode[d.town][1] : null;
        if (!spot.label || spot.label === "臺灣外海") spot.label = townLabel(d.town);
        sync();
      }
      renderPlace();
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
        var c = d.ring.reduce(
          function (a, p) {
            return [a[0] + p[0] / d.ring.length, a[1] + p[1] / d.ring.length];
          },
          [0, 0],
        );
        spot = { point: c, outline: d.ring, area: d.area, town: null, county: null, label: "" };
        facts = null;
        factsId++;
        send({ type: "land-map-lookup", id: factsId, point: c });
        W.set({ 基地面積: d.area });
        answer("描出基地範圍", [
          "描出約 " + num(d.area) + " ㎡，已填進試算。樓層照這個形狀示意，不是配置建議。",
          '<div id="dev-say"><p class="sbx-status">Core 計算中…</p></div>',
        ]);
        develop({ params: { 基地面積: d.area }, changes: [], metrics: [] }, ++asked);
        fly({ centre: c, zoom: 17.2, pitch: 58, bearing: -20 });
      }
      renderPlace();
      sync();
    }
    if (d.type === "land-map-case") {
      var saved = readSaved().cases[d.id];
      if (saved && window.CaseBus.readStore().projects[d.id]) {
        window.CaseBus.setActive(d.id);
        location.assign("index.html");
      }
    }
  });
  // 有作用中案件而且存過位置，就從那裡開始。
  function arrive() {
    var pid = W.pid(),
      saved = pid && readSaved().cases[pid];
    if (!spot.point && saved && validPoint(saved.point))
      setSpot(Object.assign(blank(), saved, { county: byCode[saved.town] ? byCode[saved.town][1] : null }), {
        centre: saved.point,
        zoom: 16.5,
        pitch: 55,
      });
  }
  document.addEventListener("home-result", sync);
  document.addEventListener("home-input", function () {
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

  renderScenarios();
  renderPlace();
  welcome();
})();
