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
    ["stock", "庫存（戶）"],
  ];
  // 沒選過地點時先看新北市；之後跟著地圖上選的地方走。
  var area = COUNTIES["新北市"],
    typed = {},
    preset = "same",
    shown = null,
    request = 0,
    trial = 0,
    drawnWidth = 0;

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
  // 模擬後的房價已經放進試算時，原本的房價跟著出處一起存（存檔再打開也在）。沒放過就是 null。
  function carried() {
    var from = W.priceSource();
    return from && from.base ? { from: from.base, to: Number(from.value) } : null;
  }
  // 試算房價只有使用者填過才拿來套用。已經套用過的，要從原本的房價重新算，不然每按一次就再跌一次。
  function basePrice() {
    var now = Number(W.form().住宅單價),
      kept = carried();
    if (kept) return kept.from.value;
    return W.unset().indexOf("住宅單價") < 0 && now > 0 && isFinite(now) ? now : null;
  }
  function query() {
    return Object.assign({ area: area, price: basePrice() }, typed);
  }
  function why(error) {
    if (window.HomeCore.failed()) return "計算核心目前無法使用，模擬不能進行。";
    var text = String((error && error.message) || error);
    if (/沒有這個縣市/.test(text)) return "這個縣市沒有預售資料，換一個試試。";
    if (/必須是/.test(text)) return "數字超出可以計算的範圍，已改回實際值。";
    return "這次沒有算成功，請再試一次。";
  }
  function refresh(notice) {
    var mine = ++request;
    return ask(query()).then(
      function (got) {
        if (mine !== request) return;
        shown = got;
        render(notice);
      },
      function (error) {
        if (mine !== request) return;
        var text = why(error);
        if (Object.keys(typed).length) {
          typed = {};
          preset = "same";
          refresh(text);
          return;
        }
        shown = null;
        host.innerHTML = head() + '<p class="sbx-warn">' + text + "</p>" + picker();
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
    return v == null ? "一戶都沒賣，算不出來" : v > 240 ? "超過 20 年" : num(v) + " 個月";
  };
  var signed = function (v) {
    return (v >= 0 ? "+" : "−") + pct(Math.abs(v));
  };
  var season = function (text) {
    return text.replace(/^(\d+)Q(\d)$/, "$1 年第 $2 季");
  };
  // 統計季結束到今天過了幾個月。庫存每季才公布一次，看的人要知道這是多久以前的。
  function monthsAgo(text) {
    var part = text.split("Q").map(Number),
      today = new Date();
    return (today.getFullYear() - 1911 - part[0]) * 12 + today.getMonth() + 1 - part[1] * 3;
  }
  function row(name, value, note) {
    return '<div class="sbx-row"><span>' + name + "</span><b>" + value + (note ? "<small>" + note + "</small>" : "") + "</b></div>";
  }
  function head() {
    return (
      '<h3 class="sbx-h2">市況模擬</h3>' +
      '<p class="sbx-note">先假設接下來一年賣幾戶、推幾戶，再推算庫存和房價。這是假設推算，不是預測。</p>'
    );
  }
  // 由北到南、再到東部與離島，找起來比照代碼排快。
  var ORDER = (
    "基隆市 台北市 新北市 桃園市 新竹市 新竹縣 苗栗縣 台中市 彰化縣 南投縣 雲林縣 嘉義市 嘉義縣 " +
    "台南市 高雄市 屏東縣 宜蘭縣 花蓮縣 台東縣 澎湖縣 金門縣 連江縣"
  ).split(" ");
  function picker() {
    return (
      '<label class="sim-in"><span>縣市</span><select id="sim-area">' +
      Object.keys(COUNTIES)
        .sort(function (a, b) {
          return ORDER.indexOf(a) - ORDER.indexOf(b);
        })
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
      row("還沒賣掉的預售屋", num(a.stock) + " 戶", season(r.as_of) + "底，" + monthsAgo(r.as_of) + " 個月前的統計，含地主保留戶") +
      row("照近一年速度，賣完要", months(a.months), "一年賣 " + num(a.sales) + " 戶、新推 " + num(a.supply) + " 戶") +
      (r.town
        ? row(esc(townName()), num(r.town.stock) + " 戶", "賣完要 " + months(r.town.months) + "，近一年賣 " + num(r.town.sales) + " 戶")
        : "") +
      "</div>" +
      (r.few_sales ? '<p class="sbx-warn">這裡近一年只賣 ' + num(a.sales) + " 戶，樣本太少，月數沒有參考價值。</p>" : "") +
      (r.town && r.town.few_sales ? '<p class="sbx-warn">' + esc(townName()) + "近一年只賣 " + num(r.town.sales) + " 戶，樣本太少，月數沒有參考價值。</p>" : "")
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
          return (
            '<button type="button" data-preset="' +
            p.id +
            '" aria-pressed="' +
            (preset === p.id) +
            '">' +
            esc(p.label) +
            "<small>賣 " +
            num(p.sales) +
            "・推 " +
            num(p.supply) +
            "</small></button>"
          );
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
      (priced ? '<th scope="col">房價和現在比</th>' : "") +
      "</tr></thead><tbody>" +
      r.years
        .map(function (y) {
          return (
            '<tr><th scope="row">第 ' +
            y.year +
            " 年</th><td>" +
            num(y.stock) +
            " 戶</td><td>" +
            (y.months == null ? "—" : months(y.months)) +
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
      });
    return (
      (beyond
        ? '<p class="sbx-warn">' +
          esc(r.area.name) +
          "自己的歷史是 " +
          r.own_range.map(num).join("–") +
          " 個月賣完。這個假設超出範圍，房價的推算更不可靠。</p>"
        : "") + (out ? '<p class="sbx-warn">假設的銷售量比手上的房子還多，只能賣到賣完為止。</p>' : "")
    );
  }
  // 碰到歷史邊界的那一側，實際只會更偏，所以寫「或更低／或更高」，那一側的界線寫算不出來。
  function result(r, end) {
    var low = r.open_side.indexOf("high") >= 0,
      high = r.open_side.indexOf("low") >= 0;
    return {
      value: pct(end.index) + (low ? " 或更低" : high ? " 或更高" : ""),
      span: (low ? "下限算不出來" : "低 " + pct(end.index_low)) + "，" + (high ? "上限算不出來" : "高 " + pct(end.index_high)),
      low: low,
      high: high,
    };
  }
  function priceLine(r, end) {
    var one = function (v) {
        return num(v, 1);
      },
      kept = carried(),
      got = result(r, end);
    return (
      '<p class="sim-price">三年後的房價約是現在的 <b>' +
      got.value +
      "</b><small>" +
      got.span +
      "。就算銷售和推案都猜對，六都合起來過去也只有約三分之二落在這個範圍，個別縣市可能更差。</small></p>" +
      (kept
        ? '<p class="sbx-note">試算現在用的是模擬後的 ' + one(kept.to) + " 萬／坪，原本是 " + one(kept.from.value) + " 萬。</p>" +
          '<div class="sbx-btns"><button type="button" class="sbx-btn" id="sim-undo">改回原本的房價</button></div>'
        : end.price
          ? "<p>試算現在的房價是 " +
            one(r.start.price) +
            " 萬／坪" +
            (W.priceSource() ? "（" + esc(W.priceSource().text) + "）" : "（你填的）") +
            "，套用後是 <b>" +
            one(end.price) +
            " 萬" +
            (got.low ? "或更低" : got.high ? "或更高" : "") +
            "</b>。這個關係來自成屋，套到新案是假設兩者同幅度變動。</p>" +
            '<div class="sbx-btns"><button type="button" class="sbx-go" id="sim-apply">用這個房價重算開發試算</button></div><div id="sim-dev" aria-live="polite"></div>'
          : '<p class="sbx-note">' +
            (Number(W.form().住宅單價) > 0 ? "開發試算的房價是範例數字" : "開發試算還沒填房價") +
            "。先在上面填這塊地的房價，才能把模擬結果套進去。</p>")
    );
  }
  function method(r) {
    var m = r.model;
    return (
      '<details class="sbx-more"><summary>怎麼算的，可以信多少</summary><ul class="todo">' +
      "<li>庫存＝備查的預售戶數，減掉已簽約的。契約有 " +
      pct(m.matched, 0) +
      " 對得上建案，對不上的不猜，所以庫存會略為高估。完工後還沒賣掉的新成屋沒有收錄。</li>" +
      "<li>房價用的是六都過去 " +
      m.quarters +
      " 季的關係：賣完要的時間越長，同一年的成屋價格越弱（解釋力 R² " +
      m.r2 +
      "）。其中一大半是全國一起漲跌；只有一個縣市賣得比較差時，反應約是這裡算的 " +
      pct(m.local_share, 0) +
      "。</li>" +
      "<li>回測：" +
      m.tests
        .map(function (x, i) {
          return i + 1 + " 年誤差 " + pct(x.error) + "（" + x.starts + " 個起點；直接猜房價不變是 " + pct(x.error_if_flat) + "）";
        })
        .join("、") +
      "。三年的驗證很薄弱，只能看方向。</li>" +
      "<li>上面的誤差，前提是銷售和推案都猜對。如果只假設「維持近一年」，一年後只有 " +
      pct(m.tests[0].hit_same, 0) +
      " 落在範圍內。</li>" +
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
        "成屋價格（" + season(r.as_of) + "＝100）",
        names.concat(later),
        r.history.index,
        of("index").map(hundred),
        r.open_side.length ? null : [of("index_low").map(hundred), of("index_high").map(hundred)],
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
      '<figcaption class="sbx-chart-h"><b>' + title + '</b><span class="sim-read">實線是歷史，虛線是模擬' + (band ? "，色塊是過去的誤差" : "") + "</span></figcaption>" +
      '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" role="img" aria-label="' + title + "，現在 " + num(past[last]) + (end == null ? "" : "，三年後 " + num(end)) + '">' +
      grid + shade +
      '<line class="now" x1="' + x(last) + '" x2="' + x(last) + '" y1="' + box.t + '" y2="' + (h - box.b) + '"/>' +
      '<text class="t" text-anchor="middle" x="' + x(last) + '" y="' + (h - 6) + '">' + names[last].replace(/ 年第 (\d) 季/, "Q$1") + "</text>" +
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
  var spoken = document.createElement("p");
  spoken.className = "ask-label";
  spoken.setAttribute("role", "status");
  host.after(spoken);
  function render(notice) {
    var r = shown,
      open = host.querySelector("details") && host.querySelector("details").open,
      active = host.contains(document.activeElement) ? document.activeElement : null,
      field = active && active.getAttribute("data-sim"),
      pressed = active && active.getAttribute("data-preset"),
      chose = active && active.id === "sim-area",
      writing = field && active.value;
    trial++;
    drawnWidth = host.clientWidth;
    host.innerHTML =
      head() +
      picker() +
      (typeof notice === "string" ? '<p class="sbx-warn">' + notice + "</p>" : "") +
      facts(r) +
      controls(r) +
      '<div id="sim-out">' +
      outcome(r) +
      "</div>" +
      charts(r) +
      method(r);
    host.querySelector("details").open = !!open;
    if (field) {
      // 正在打字的欄位留著打到一半的內容。
      var again = host.querySelector('[data-sim="' + field + '"]');
      again.value = writing;
      again.focus();
    }
    if (pressed) host.querySelector('[data-preset="' + pressed + '"]').focus();
    if (chose) document.getElementById("sim-area").focus();
    // 整塊重畫時讀屏軟體不會念新結果，所以另外放一行不重建的。
    spoken.textContent = r.years ? "市況模擬已更新：" + (host.querySelector(".sim-price b") || { textContent: "只推庫存" }).textContent : "";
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
    var undo = document.getElementById("sim-undo");
    if (undo)
      undo.addEventListener("click", function () {
        var from = carried().from;
        W.set({ 住宅單價: from.value }, from.text ? { text: from.text, place: from.place } : null);
      });
  }
  // 房價改變後的試算由 Core 重算；使用者按了才放進表單。
  // 賣得慢的市況通常不只跌價，所以用風險演練現成的牌，再算一次同時晚賣、漲價、升息。
  var TOGETHER = [
    { event: "slow_sales", size: 12 },
    { event: "cost_up", size: 10 },
    { event: "rate_up", size: 1 },
  ];
  // 房價帶走以後，紙本上只剩這一句，所以假設、範圍和「不是預測」都要跟著走。
  function assumption(r, end) {
    return (
      "市況模擬，" + r.area.name + "三年後的假設價：假設每年賣 " + num(r.start.sales) + " 戶、推 " + num(r.start.supply) + " 戶，推算是現在的 " +
      result(r, end).value + "（" + result(r, end).span + "）" +
      (r.years.some(function (y) { return y.beyond_history; }) ? "，超出當地歷史範圍" : "") + "，不是預測"
    );
  }
  function develop() {
    var end = shown.years[shown.years.length - 1],
      out = document.getElementById("sim-dev");
    if (!W.latest()) {
      out.innerHTML = '<p class="sbx-warn">開發試算現在沒有結果。' + esc(W.missing() || "請先看上面的說明") + "。</p>";
      return;
    }
    var before = W.priceSource() || {},
      from = { value: shown.start.price, text: before.text, place: before.place },
      next = { 住宅單價: Number(end.price.toFixed(1)) },
      mine = ++trial,
      engine = JSON.parse(JSON.stringify(W.latest().engine));
    engine.params.住宅單價 = next.住宅單價;
    out.innerHTML = '<p class="sbx-status">Core 計算中…</p>';
    Promise.all([
      window.LandDesk.compareWith(next),
      window.HomeCore.whenReady().then(function (core) {
        return core.drill(engine, TOGETHER);
      }),
    ]).then(
      function (both) {
        if (mine !== trial || !out.isConnected) return;
        var c = both[0],
          worse = both[1].drill.final;
        out.innerHTML =
          c.html +
          c.warns.join("") +
          "<p>這張表只改了房價。如果同時晚賣 12 個月、營造漲 10%、利率升 1 個百分點，投報率是 <b>" +
          pct(worse.return_rate) +
          "</b>、共同負擔比 " +
          pct(worse.shared_cost_ratio) +
          '。這三個幅度是演練假設，可以在「風險演練」調整。</p><div class="sbx-btns"><button type="button" class="sbx-btn" id="sim-use">把這個房價放進試算</button></div>';
        document.getElementById("sim-use").addEventListener("click", function () {
          W.set(next, { text: assumption(shown, end), base: from });
          document.getElementById("sec-dev").scrollIntoView({ block: "start", behavior: H.glide() });
        });
      },
      function (error) {
        if (mine === trial && out.isConnected) out.innerHTML = '<p class="sbx-warn">' + esc(W.why(error)) + "</p>";
      },
    );
  }

  // 對話框的短答：庫存事實和「維持近一年」的結果，細節到模擬區看。code 是行政區或縣市代碼；沒有選地方就說是舉例。
  function brief(code) {
    goto(code);
    return ask({ area: area }).then(
      function (r) {
        var end = r.years[r.years.length - 1];
        return (
          "<p>" +
          (code ? "" : "還沒選地方，先用" + esc(r.area.name) + "舉例。") +
          esc(r.area.name) +
          "還有 <b>" +
          num(r.actual.stock) +
          " 戶</b>預售屋沒賣掉（" +
          season(r.as_of) +
          "，含地主保留戶，不含完工後待售的新成屋）。照近一年的速度，賣完要 " +
          months(r.actual.months) +
          "。" +
          (r.few_sales ? "近一年只賣 " + num(r.actual.sales) + " 戶，樣本太少，這個月數沒有參考價值。" : "") +
          (r.town
            ? townName() + "還有 <b>" + num(r.town.stock) + " 戶</b>，賣完要 " + months(r.town.months) + "，近一年賣 " + num(r.town.sales) + " 戶" +
              (r.town.few_sales ? "，樣本太少，這個月數沒有參考價值" : "") + "。下面的房價是用全縣市的庫存推的。"
            : "") +
          "</p>" +
          (end.index == null
            ? "<p>" + esc(r.price_reason) + "。</p>"
            : "<p>如果買氣和推案都維持近一年的樣子，三年後的成屋價格約是現在的 " +
              result(r, end).value +
              "（" +
              result(r, end).span +
              "）。這是假設推算，不是預測：只猜「維持近一年」，一年後實際落在推算範圍內的只有 " +
              pct(r.model.tests[0].hit_same, 0) +
              "。</p>" + warnings(r))
        );
      },
      function (error) {
        return '<p class="sbx-warn">' + why(error) + "</p>";
      },
    );
  }

  document.addEventListener("home-place", function (e) {
    var place = e.detail || {};
    goto(place.town || COUNTIES[place.county]);
  });
  // 試算條件一改，舊的比較表就不算數；房價改了，模擬裡的房價也要跟著改。
  document.addEventListener("home-input", function () {
    trial++;
    var out = document.getElementById("sim-dev");
    if (out) out.textContent = "";
  });
  document.addEventListener("home-result", function () {
    if (!shown || shown.start.price !== basePrice() || !!carried() !== !!document.getElementById("sim-undo")) refresh();
  });
  // 數字清空或算不出來時，不能還留著上一次的房價。
  document.addEventListener("home-blank", function () {
    if (shown && shown.start.price !== basePrice()) refresh();
  });
  // 收合時量不到寬度，打開後照實際寬度重畫。
  document.getElementById("fold-sim").addEventListener("toggle", function () {
    if (shown && this.open) render();
  });
  // 手機轉向後照新的寬度重畫，不然圖上的字會被放大。
  window.addEventListener("resize", function () {
    if (shown && host.clientWidth && Math.abs(host.clientWidth - drawnWidth) > 40) render();
  });
  window.HomeMarket = { brief: brief };
  host.innerHTML = head() + '<p class="sbx-status">計算核心啟動中…</p>';
  refresh();
})();
