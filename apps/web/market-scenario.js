/* 首頁「市況模擬」：選地區、假設一年賣幾戶與推幾戶，請 Core 推算庫存與房價。
   庫存怎麼推、房價怎麼換算都在 core/redcf/market_scenario.py；這裡只收輸入、畫結果，沒有公式。 */
(function () {
  "use strict";
  var host = document.getElementById("market-sim"),
    G = window.LAND_GAZETTEER,
    H = window.HomeDesk,
    W = window.HomeWork;
  if (!host || !G || !H || !W) return;
  var esc = H.esc,
    num = H.num,
    pct = H.pct;
  var COUNTIES = {};
  G.forEach(function (t) {
    COUNTIES[t[1]] = t[0].slice(0, 5);
  });
  var FIELDS = [
    ["sales", "一年賣幾戶"],
    ["supply", "一年新推幾戶"],
    ["stock", "現在庫存（戶）"],
  ];
  // 沒選過地點時先看新北市；之後跟著地圖上選的地方走。
  var area = COUNTIES["新北市"],
    typed = {},
    preset = "same",
    shown = null,
    request = 0;

  // ── 計算 ───────────────────────────────────────────────
  function ask(query) {
    return window.HomeCore.whenReady()
      .then(function (core) {
        return core.market(query);
      })
      .then(function (got) {
        return got.market;
      });
  }
  function query() {
    return Object.assign({ area: area, price: Number(W.form().住宅單價) || null }, typed);
  }
  function refresh() {
    var mine = ++request;
    return ask(query()).then(
      function (got) {
        if (mine !== request) return;
        shown = got;
        render();
      },
      function () {
        if (mine !== request) return;
        shown = null;
        host.innerHTML =
          head() +
          '<p class="sbx-warn">' +
          (window.HomeCore.failed() ? "計算核心目前無法使用，模擬不能進行。" : "這個地區沒有預售資料，換一個縣市試試。") +
          "</p>" +
          picker();
        bindPicker();
      },
    );
  }
  function goto(code) {
    if (!code || code === area) return;
    area = code;
    typed = {};
    preset = "same";
    refresh();
  }

  // ── 文字 ───────────────────────────────────────────────
  var months = function (v) {
    return v == null ? "賣不動，算不出月數" : num(v) + " 個月";
  };
  var signed = function (v) {
    return (v >= 0 ? "+" : "−") + pct(Math.abs(v));
  };
  var season = function (text) {
    return text.replace(/^(\d+)Q(\d)$/, "$1 年第 $2 季");
  };
  function row(name, value, note) {
    return '<div class="sbx-row"><span>' + name + "</span><b>" + value + (note ? "<small>" + note + "</small>" : "") + "</b></div>";
  }
  function head() {
    return (
      '<h3 class="sbx-h2">市況模擬</h3>' +
      '<p class="sbx-note">先假設接下來一年賣幾戶、推幾戶，再推算庫存和房價。這是假設推算，不是預測。</p>'
    );
  }
  function picker() {
    return (
      '<label class="sim-in"><span>縣市</span><select id="sim-area">' +
      Object.keys(COUNTIES)
        .map(function (name) {
          var code = COUNTIES[name];
          return '<option value="' + code + '"' + (code === area.slice(0, 5) ? " selected" : "") + ">" + esc(name) + "</option>";
        })
        .join("") +
      "</select></label>"
    );
  }
  function facts(r) {
    var a = r.actual;
    return (
      '<div class="sbx-rows">' +
      row("還沒賣掉的預售屋", num(a.stock) + " 戶", "含地主保留戶") +
      row("照近一年速度，賣完要", months(a.months), "一年賣 " + num(a.sales) + " 戶、新推 " + num(a.supply) + " 戶") +
      (r.town
        ? row(esc(townName()), num(r.town.stock) + " 戶", "賣完要 " + months(r.town.months) + "，近一年賣 " + num(r.town.sales) + " 戶")
        : "") +
      "</div>"
    );
  }
  function townName() {
    var t = G.filter(function (x) {
      return x[0] === area;
    })[0];
    return t ? "其中" + t[2] : "";
  }
  function controls(r) {
    return (
      '<div class="sbx-seg sim-presets" role="group" aria-label="市況假設">' +
      r.presets
        .map(function (p) {
          return '<button type="button" data-preset="' + p.id + '" aria-pressed="' + (preset === p.id) + '">' + esc(p.label) + "</button>";
        })
        .join("") +
      '</div><div class="sim-fields">' +
      FIELDS.map(function (f) {
        return (
          '<label class="sim-in"><span>' +
          f[1] +
          '</span><input type="number" inputmode="numeric" min="0" step="100" data-sim="' +
          f[0] +
          '" value="' +
          Math.round(r.start[f[0]]) +
          '"></label>'
        );
      }).join("") +
      "</div>"
    );
  }
  function outcome(r) {
    var end = r.years[r.years.length - 1],
      priced = end.index != null;
    return (
      '<table class="sbx-table"><caption>' +
      esc(r.area.name) +
      '，照上面的假設連續三年</caption><thead><tr><th scope="col">之後</th><th scope="col">庫存</th><th scope="col">賣完要</th>' +
      (priced ? '<th scope="col">那年房價</th>' : "") +
      "</tr></thead><tbody>" +
      r.years
        .map(function (y) {
          return (
            '<tr><th scope="row">第 ' +
            y.year +
            " 年</th><td>" +
            num(y.stock) +
            " 戶</td><td>" +
            (y.months == null ? "—" : num(y.months) + " 月") +
            "</td>" +
            (priced ? "<td>" + signed(y.change) + "</td>" : "") +
            "</tr>"
          );
        })
        .join("") +
      "</tbody></table>" +
      '<p class="sbx-note">三年內另有約 ' +
      num(r.unsold_completed) +
      " 戶會在完工時還沒賣掉（含地主保留戶），之後算新成屋，不在上面的庫存裡。</p>" +
      warnings(r) +
      (priced ? priceLine(r, end) : '<p class="sbx-note">' + esc(r.price_reason) + "。</p>")
    );
  }
  function warnings(r) {
    var beyond = r.years.some(function (y) {
        return y.beyond_history;
      }),
      out = r.years.some(function (y) {
        return y.sold_out;
      }),
      seen = r.model.observed_months;
    return (
      (beyond
        ? '<p class="sbx-warn">賣完的時間超出歷史範圍（' + seen[0] + "–" + seen[1] + " 個月），房價只算到範圍邊界，實際變動可能更大。</p>"
        : "") + (out ? '<p class="sbx-warn">假設的銷售量比手上的房子還多，只能賣到賣完為止。</p>' : "")
    );
  }
  function priceLine(r, end) {
    var one = function (v) {
      return num(v, 1);
    };
    return (
      '<p class="sim-price">三年後的房價是現在的 <b>' +
      pct(end.index) +
      "</b><small>歷史誤差範圍 " +
      pct(end.index_low) +
      "–" +
      pct(end.index_high) +
      "</small></p>" +
      (end.price
        ? "<p>你的試算房價 " +
          one(r.start.price) +
          " 萬／坪，套用後是 " +
          one(end.price) +
          " 萬（" +
          one(end.price_low) +
          "–" +
          one(end.price_high) +
          ' 萬）。模型算的是成屋，這裡假設新案跟著同幅度變動。</p><div class="sbx-btns"><button type="button" class="sbx-go" id="sim-apply">用這個房價重算開發試算</button></div><div id="sim-dev" aria-live="polite"></div>'
        : "")
    );
  }
  function method(r) {
    var m = r.model;
    return (
      '<details class="sbx-more"><summary>怎麼算的，可以信多少</summary><ul class="todo">' +
      "<li>庫存＝備查的預售戶數，減掉已簽約的。完工後還沒賣掉的新成屋由內政部另外公布，這裡還沒收錄，實際賣壓會更大。</li>" +
      "<li>房價用的是歷史關係：六都過去 " +
      m.quarters +
      " 季，賣完要的時間越長，同一年的成屋價格越弱（解釋力 R² " +
      m.r2 +
      "）。預售價和庫存的關係比較弱。</li>" +
      "<li>回測：只用當時的資料，再代入後來真實的銷售和推案，累計誤差約 " +
      m.error_by_year
        .map(function (v, i) {
          return i + 1 + " 年 " + pct(v);
        })
        .join("、") +
      "。</li>" +
      "<li>只拿現在的庫存去猜明年房價，歷史上沒有解釋力。所以結果好不好，取決於你假設的銷售量。</li>" +
      "<li>資料只涵蓋 110 年 7 月以後一次上漲和一次量縮。利率、貸款管制、地震都沒有單獨計算。</li>" +
      '</ul><p class="sbx-note">' +
      esc(r.source.text) +
      "，截至 " +
      season(r.as_of) +
      '。<a href="' +
      esc(r.source.url) +
      '" target="_blank" rel="noopener noreferrer">開放資料 ↗</a></p></details>'
    );
  }

  // ── 圖：歷史（實線）接模擬（虛線），一張圖只有一種量 ───────────────
  function quarters(from, count) {
    var part = from.split("Q").map(Number);
    return Array.from({ length: count }, function (_, i) {
      var n = part[0] * 4 + part[1] - 1 + i;
      return Math.floor(n / 4) + "Q" + ((n % 4) + 1);
    });
  }
  function charts(r) {
    if (!r.history) return "";
    var names = quarters(r.history.from, r.history.months.length).map(season),
      later = r.years.map(function (y) {
        return "第 " + y.year + " 年（模擬）";
      }),
      of = function (key) {
        return r.years.map(function (y) {
          return y[key];
        });
      };
    return (
      chart("賣完預售庫存要幾個月", names.concat(later), r.history.months, of("months"), null, 0, " 個月") +
      chart(
        "成屋價格（現在＝100）",
        names.concat(later),
        r.history.index,
        of("index").map(hundred),
        [of("index_low").map(hundred), of("index_high").map(hundred)],
        null,
        "",
      )
    );
  }
  function hundred(v) {
    return v * 100; // 指數的寫法：1 → 100
  }
  function chart(title, names, past, next, band, floor, unit) {
    var w = Math.max(280, Math.min(520, host.clientWidth || 360)),
      h = 150,
      box = { l: 38, r: 46, t: 12, b: 24 };
    var values = past.concat(next, band ? band[0].concat(band[1]) : []).filter(function (v) {
      return v != null;
    });
    var low = floor == null ? Math.floor(Math.min.apply(null, values) / 10) * 10 : floor,
      high = Math.ceil(Math.max.apply(null, values) / 10) * 10,
      last = past.length - 1,
      span = last + next.length * 4;
    var x = function (i) {
        return box.l + ((i <= last ? i : last + (i - last) * 4) / span) * (w - box.l - box.r);
      },
      y = function (v) {
        return box.t + (1 - (v - low) / (high - low)) * (h - box.t - box.b);
      },
      at = function (v, i) {
        return x(i).toFixed(1) + "," + y(v).toFixed(1);
      };
    var points = past.concat(next),
      ahead = [past[last]].concat(next).map(function (v, i) {
        return v == null ? null : at(v, last + i);
      });
    var grid = [low, (low + high) / 2, high]
      .map(function (v) {
        return (
          '<line class="g" x1="' + box.l + '" x2="' + (w - box.r) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
          '<text class="t" text-anchor="end" x="' + (box.l - 6) + '" y="' + (y(v) + 4.5) + '">' + num(v) + "</text>"
        );
      })
      .join("");
    var shade = band
      ? '<polygon class="band" points="' +
        [at(past[last], last)]
          .concat(
            band[1].map(function (v, i) {
              return at(v, last + 1 + i);
            }),
            band[0]
              .map(function (v, i) {
                return at(v, last + 1 + i);
              })
              .reverse(),
          )
          .join(" ") +
        '"/>'
      : "";
    var end = next[next.length - 1];
    return (
      '<figure class="sbx-chart sim-chart" data-names="' + esc(JSON.stringify(names)) + '" data-values="' + esc(JSON.stringify(points)) + '" data-unit="' + unit + '">' +
      '<figcaption class="sbx-chart-h"><b>' + title + '</b><span class="sim-read">實線是歷史，虛線是模擬' + (band ? "，色塊是歷史誤差" : "") + "</span></figcaption>" +
      '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" role="img" aria-label="' + title + "，現在 " + num(past[last]) + (end == null ? "" : "，三年後 " + num(end)) + '">' +
      grid + shade +
      '<line class="now" x1="' + x(last) + '" x2="' + x(last) + '" y1="' + box.t + '" y2="' + (h - box.b) + '"/>' +
      '<text class="t" text-anchor="middle" x="' + x(last) + '" y="' + (h - 6) + '">現在</text>' +
      '<text class="t" x="' + box.l + '" y="' + (h - 6) + '">' + names[0].replace(/ 年第 (\d) 季/, "Q$1") + "</text>" +
      '<path class="c2" d="M' + past.map(at).join("L") + '"/>' +
      '<path class="c2 next" d="M' + ahead.filter(Boolean).join("L") + '"/>' +
      (end == null
        ? ""
        : '<circle class="c2" r="4" cx="' + x(points.length - 1) + '" cy="' + y(end) + '"/>' +
          '<text class="t end" x="' + (x(points.length - 1) + 8) + '" y="' + (y(end) + 4.5) + '">' + num(end) + "</text>") +
      '<circle class="c2 dot" r="5" hidden/>' +
      "</svg></figure>"
    );
  }
  // 指到或點到圖上，標題旁就顯示最近那一點的數字；移開就換回說明。
  function bindChart(figure) {
    var svg = figure.querySelector("svg"),
      read = figure.querySelector(".sim-read"),
      dot = figure.querySelector(".dot"),
      rest = read.textContent,
      names = JSON.parse(figure.getAttribute("data-names")),
      values = JSON.parse(figure.getAttribute("data-values")),
      path = Array.from(figure.querySelectorAll("path.c2"))
        .map(function (p, i) {
          var pts = p.getAttribute("d").slice(1).split("L");
          return i ? pts.slice(1) : pts;
        })
        .reduce(function (a, b) {
          return a.concat(b);
        })
        .map(function (p) {
          return p.split(",").map(Number);
        });
    svg.addEventListener("pointermove", function (e) {
      var rect = svg.getBoundingClientRect(),
        px = ((e.clientX - rect.left) / rect.width) * svg.viewBox.baseVal.width,
        best = path.reduce(function (a, p, i) {
          return Math.abs(p[0] - px) < Math.abs(path[a][0] - px) ? i : a;
        }, 0);
      read.textContent = names[best] + "：" + num(values[best], 1) + figure.getAttribute("data-unit");
      dot.removeAttribute("hidden");
      dot.setAttribute("cx", path[best][0]);
      dot.setAttribute("cy", path[best][1]);
    });
    svg.addEventListener("pointerleave", function () {
      read.textContent = rest;
      dot.setAttribute("hidden", "");
    });
  }

  // ── 畫面 ───────────────────────────────────────────────
  function render() {
    var r = shown,
      open = host.querySelector("details") && host.querySelector("details").open;
    var focus = document.activeElement && host.contains(document.activeElement) && document.activeElement.getAttribute("data-sim");
    host.innerHTML = head() + picker() + facts(r) + controls(r) + '<div id="sim-out" aria-live="polite">' + outcome(r) + "</div>" + charts(r) + method(r);
    host.querySelector("details").open = !!open;
    if (focus) host.querySelector('[data-sim="' + focus + '"]').focus();
    bind(r);
  }
  function bindPicker() {
    document.getElementById("sim-area").addEventListener("change", function () {
      goto(this.value);
    });
  }
  function bind(r) {
    bindPicker();
    host.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        preset = b.getAttribute("data-preset");
        var p = r.presets.filter(function (x) {
          return x.id === preset;
        })[0];
        typed = Object.assign({}, typed, { sales: p.sales, supply: p.supply });
        refresh();
      });
    });
    host.querySelectorAll("[data-sim]").forEach(function (input) {
      input.addEventListener("change", function () {
        var key = input.getAttribute("data-sim");
        if (input.value === "" || !(Number(input.value) >= 0)) delete typed[key];
        else typed[key] = Number(input.value);
        preset = null;
        refresh();
      });
    });
    host.querySelectorAll(".sim-chart").forEach(bindChart);
    var apply = document.getElementById("sim-apply");
    if (apply) apply.addEventListener("click", develop);
  }
  // 房價改變後的試算由 Core 重算；使用者按了才放進表單。
  function develop() {
    var end = shown.years[shown.years.length - 1],
      out = document.getElementById("sim-dev"),
      next = { 住宅單價: Number(end.price.toFixed(1)) };
    out.innerHTML = '<p class="sbx-status">Core 計算中…</p>';
    window.LandDesk.compareWith(next).then(
      function (c) {
        out.innerHTML = c.html + c.warns.join("") + '<div class="sbx-btns"><button type="button" class="sbx-btn" id="sim-use">把這個房價放進試算</button></div>';
        document.getElementById("sim-use").addEventListener("click", function () {
          W.set(next);
          document.getElementById("sec-dev").scrollIntoView({ block: "start", behavior: "smooth" });
        });
      },
      function () {
        out.innerHTML = '<p class="sbx-warn">計算核心目前無法使用，這裡不顯示估算值。</p>';
      },
    );
  }

  // 對話框的短答：庫存事實和目前假設的結果，細節到模擬區看。
  function brief(code) {
    goto(code);
    return ask({ area: area }).then(function (r) {
      var end = r.years[r.years.length - 1];
      return (
        "<p>" +
        esc(r.area.name) +
        "還有 <b>" +
        num(r.actual.stock) +
        " 戶</b>預售屋沒賣掉，照近一年的速度，賣完要 " +
        months(r.actual.months) +
        "。</p>" +
        (end.index == null
          ? "<p>" + esc(r.price_reason) + "。</p>"
          : "<p>如果買氣和推案都維持近一年的樣子，三年後房價約是現在的 " +
            pct(end.index) +
            "（歷史誤差 " +
            pct(end.index_low) +
            "–" +
            pct(end.index_high) +
            "）。這是假設推算，不是預測。</p>")
      );
    });
  }

  document.addEventListener("home-place", function (e) {
    var place = e.detail || {};
    goto(place.town || COUNTIES[place.county]);
  });
  // 試算房價改了，模擬裡的「你的試算房價」要跟著改。
  document.addEventListener("home-result", function () {
    if (shown && shown.start.price !== (Number(W.form().住宅單價) || null)) refresh();
  });
  window.HomeMarket = { brief: brief, area: function () { return area; } };
  host.innerHTML = head() + '<p class="sbx-status">計算核心啟動中…</p>';
  refresh();
})();
