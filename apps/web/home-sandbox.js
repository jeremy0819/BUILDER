/* 首頁的兩個副畫面：房市主題（從對話或清單打開），以及示範街廓（合成 3D 模型＋四步試算）。
   主畫面在 land-desk.js。紀律（沿用首頁）：本檔零公式。
     · 示範街廓的每個數字都由瀏覽器內的 Core 算出，與「開發試算」共用同一個 Worker（window.HomeCore）。
       本檔只從 demo-block.js 挑輸入表、把 Core 的 result／decision 原樣搬上畫面；Core 未就緒時不顯示估算值。
     · 房市主題只顯示 market-snapshot.js 的快照數值與教學整理的路徑說明，不換算、不判定資格。
     · 示範模型只收合成幾何指令與要顯示的文字，不傳任何案件資料。 */
(function () {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  var D = window.DEMO_BLOCK,
    M = window.MARKET_SNAPSHOT;
  var VIEWS = ["land", "topic", "demo"];
  var frame = $("sbx-frame"),
    shell = document.querySelector(".sbx-shell");
  if (!frame || !shell || !$("pane-land")) return;

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var pct = function (v) {
    return window.PMWorkflow ? window.PMWorkflow.percent(v) : "—";
  };
  var num = function (v, d) {
    return typeof v === "number" && isFinite(v)
      ? v.toLocaleString("zh-TW", { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 })
      : "—";
  };
  var current = "land",
    topic = null,
    path = "now";

  // ── 四條更新的路。教學整理（法規數字未逐條核驗，見 docs/architecture/M9_2_ROUTE_CANDIDATES-2026-11.md），
  //    只供閱讀，不作為 Core 或任何資格判定的輸入。 ─────────────────
  // 同意門檻從 consent-rules.js 查（來源在 Core），這裡不另寫一份比率。
  var CONSENT = window.ConsentRules.data;
  var CONSENT_ROWS = CONSENT.routes.map(function (r) {
    return [r.label, r.text + "同意"];
  });
  // 寫在頁面上的期限會過期，所以每次都跟今天比。
  function until(date) {
    return today() > date ? date + " 已過" : date;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  var PATHS = [
    { id: "now", name: "現況", say: "六棟 2–5 層老屋，都沒有電梯，三棟有頂樓加蓋。", facts: [] },
    {
      id: "renovate",
      name: "老宅延壽",
      say: "房子留著，外掛電梯、整修立面與管線。不增加樓地板。",
      subsidy: true,
      facts: [["屋齡", "30 年以上"]],
      topic: "renew",
    },
    {
      id: "dangerous",
      name: "危老",
      say: "四塊地各自重建，量體分棟，沒有整體廣場。",
      facts: [
        ["同意門檻", CONSENT.danger_building.text],
        ["容積上限", "基準 1.3 倍或原容積 1.15 倍"],
        ["申請期限", until(CONSENT.danger_building.deadline) + "（資料日時草案擬刪除期限，未三讀）"],
      ],
    },
    {
      id: "urban",
      name: "都更",
      say: "整個街廓一次開發，換到廣場與連續人行道，審議時間較長。",
      facts: CONSENT_ROWS.concat([
        ["容積上限", "基準 1.5 倍"],
        ["常見時程", "約 7–10 年（經驗值）"],
      ]),
    },
  ];
  function pathOf(id) {
    return (
      PATHS.filter(function (p) {
        return p.id === id;
      })[0] || PATHS[0]
    );
  }

  // ── 房市快照：儀表板原列；supplement 是儀表板之後的補登 ────────────
  var extra = (M && M.supplement) || {};
  function mkRows(id) {
    return M && M.datasets[id] ? M.datasets[id].rows : [];
  }
  function pick(id, key, value) {
    return (
      mkRows(id).filter(function (r) {
        return r[key] === value;
      })[0] || {}
    );
  }
  function news() {
    var gone = extra.supersedes || [];
    return (extra.updates || [])
      .concat(
        mkRows("updates").filter(function (u) {
          return gone.indexOf(u.id) < 0;
        }),
      )
      .sort(function (a, b) {
        return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
      });
  }
  // 日期晚於資料日的是「即將生效」的節點，不混進已發生的動態。
  function ahead(u) {
    return u.date > (extra.as_of || M.as_of);
  }
  function past() {
    return news().filter(function (u) {
      return !ahead(u);
    });
  }
  function safeUrl(u) {
    return /^https?:\/\//.test(u || "") ? u : "";
  }
  function link(name, url) {
    var u = safeUrl(url);
    return u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(name) + "</a>" : esc(name);
  }
  var signed = function (v) {
    return (v > 0 ? "年增 +" : "年減 ") + pct(v).replace("-", "");
  };
  // 房市快照專用：只改寫法（元 → 萬元／億元、比例 → %），不換算成別的量，也不碰 Core 結果。
  function snapshotFigure(value, unit) {
    if (unit === "比例") return pct(value);
    var scale = !/^元/.test(unit) || value < 1e4 ? 1 : value < 1e8 ? 1e4 : 1e8;
    return num(value / scale, value < 100 ? 2 : 0) + " " + ({ 10000: "萬", 100000000: "億" }[scale] || "") + esc(unit);
  }
  var permit = pick("ytd_2026", "key", "permit"),
    oldShare = pick("households", "metric", "old_stock_share"),
    single = pick("households", "metric", "single_share");
  var second =
    (extra.credit_rules || []).filter(function (r) {
      return r.buyer === "自然人第二戶";
    })[0] || pick("credit_rules", "buyer", "自然人第二戶");
  var ltv = function (r) {
    return r.ltv == null ? "不設上限" : pct(r.ltv).replace(".0%", "%");
  };
  // 有 pin 的主題在示範模型上各有一根大頭針；其餘只在清單。
  var TOPICS = [
    {
      id: "supply",
      name: "住宅供給",
      pin: "建照 " + String(permit.scope || "").replace("全國・", ""),
      value: num(permit.value) + " " + (permit.unit || ""),
      body: supplyBody,
    },
    { id: "credit", name: "房貸與利率", pin: "第二戶房貸成數", value: ltv(second), body: creditBody },
    { id: "renew", name: "老屋與延壽補助", pin: "屋齡 30 年以上住宅", value: pct(oldShare.value), body: renewBody },
    { id: "household", name: "家戶結構", pin: "一人戶占比", value: pct(single.value), body: householdBody },
    { id: "trend", name: "區域與產品", pin: "產品走向", value: "捷運沿線小宅", body: trendBody },
    {
      id: "news",
      name: "近期動態",
      note: (past()[0] || {}).date,
      value: (past()[0] || {}).short || (past()[0] || {}).category || "",
      body: newsBody,
    },
    { id: "paths", name: "更新路徑", note: "門檻、容積上限、時程", value: "延壽、危老、都更", body: pathsBody },
  ];
  function topicOf(id) {
    return (
      TOPICS.filter(function (t) {
        return t.id === id;
      })[0] || null
    );
  }

  // ── 3D 舞台：每次送完整狀態（合成幾何＋要顯示的文字） ───────────────
  function fitFor(bonus) {
    var hit = D
      ? D.fit.filter(function (f) {
          return f.bonus === bonus;
        })[0]
      : null;
    return hit ? hit.floors : null;
  }
  function ownerHome(id) {
    var floor = /-(\d+)F/.exec(id);
    return { building: "old-" + id.charAt(0), floor: floor ? Number(floor[1]) : 1 };
  }
  function inset() {
    if (!window.matchMedia("(min-width:900px)").matches) return { left: 0, right: 0, top: 54, bottom: 16 };
    return {
      left: 0,
      right: Math.max(
        0,
        Math.round(window.innerWidth - document.querySelector(".sbx-panel").getBoundingClientRect().left),
      ),
      top: 74,
      bottom: 20,
    };
  }
  function postStage() {
    if (!frame.contentWindow || !frame.src) return;
    var msg = {
      type: "builder-stage",
      theme: document.documentElement.getAttribute("data-theme"),
      inset: inset(),
      scenario: "now",
      tower: null,
      split: null,
      owner: null,
      flag: null,
      pins: [],
      focus: null,
    };
    if (demo && demo.step === "path" && M) {
      msg.scenario = path;
      msg.focus = topic;
      msg.flag = { label: "示範街廓", value: pathOf(path).name };
      msg.pins = TOPICS.filter(function (t) {
        return t.pin;
      }).map(function (t) {
        return { id: t.id, label: t.pin, value: t.value };
      });
    }
    if (demo && demo.step !== "path" && D) {
      var r = demo.out && demo.out.result,
        d = demo.out && demo.out.decision,
        fit = fitFor(demo.bonus);
      msg.focus = "site";
      if (demo.step === "people") {
        msg.owner = ownerHome(demo.owner);
        msg.flag = { label: "我的舊家", value: demo.owner };
      } else {
        msg.scenario = "urban";
        msg.tower = { floors: towerFloors(), fit: fit, typH: D.meta.typ_h };
        if (demo.step === "site")
          msg.flag = { label: towerFloors() > fit ? "超過 Core 可行上限" : "塔樓標準層", value: towerFloors() + " 層" };
        if (demo.step === "product" && r) {
          msg.split = r.shared_cost_ratio;
          msg.flag = { label: "深色段＝共同負擔", value: pct(r.shared_cost_ratio) };
        }
        if (demo.step === "decision" && d) msg.flag = { label: "Core 判定", value: String(d.verdict) };
      }
    }
    frame.contentWindow.postMessage(msg, location.origin);
  }
  window.addEventListener("message", function (e) {
    if (!(e.source === frame.contentWindow && e.origin === location.origin && e.data)) return;
    if (e.data.type === "builder-stage-ready") postStage();
    if (e.data.type === "builder-stage-pick" && topicOf(e.data.pin)) openTopic(e.data.pin);
  });
  window.addEventListener("resize", postStage);

  // ── 畫面與網址：沒有分頁。#demo 是示範街廓，#supply 等直接開主題，其餘都是主畫面 ──
  var SECTIONS = { entry: "sec-dev", work: "sec-dev", market: "sec-market", learn: "sec-market" };
  function route() {
    var h = location.hash.slice(1);
    return h === "demo"
      ? { view: "demo", topic: null }
      : topicOf(h)
        ? { view: "topic", topic: h }
        : { view: "land", topic: null, section: SECTIONS[h] };
  }
  // 每次切換留一筆紀錄，瀏覽器的上一頁（手機返回手勢）才會回到前一個畫面，而不是離開網站。
  function setHash(h) {
    if (location.hash !== (h ? "#" + h : ""))
      history.pushState(null, "", location.pathname + location.search + (h ? "#" + h : ""));
  }
  function toTop() {
    $("desk-card").scrollTop = 0;
    if (!window.matchMedia("(min-width:900px)").matches) window.scrollTo(0, 0);
  }
  // 主題蓋在原本的 3D 畫面上看；只有進出示範街廓才換地圖。
  function show(view) {
    current = VIEWS.indexOf(view) < 0 ? "land" : view;
    VIEWS.forEach(function (x) {
      $("pane-" + x).hidden = x !== current;
    });
    if (current !== "topic") {
      shell.setAttribute("data-stage", current === "demo" ? "model" : "map");
      frame.hidden = current !== "demo";
      if (current === "demo" && !frame.src) frame.src = frame.getAttribute("data-src");
    }
    if (current === "topic") renderTopic();
    if (current === "demo") startDemo();
    postStage();
    document.dispatchEvent(new CustomEvent("desk-view", { detail: { view: current } }));
  }
  function go() {
    var r = route();
    topic = r.topic;
    show(r.view);
    toTop();
    if (r.section) $(r.section).scrollIntoView({ block: "start" });
  }
  window.addEventListener("hashchange", go);
  window.addEventListener("popstate", go);
  function focusHead(pane) {
    var h = pane.querySelector(".sbx-back");
    if (h) h.focus({ preventScroll: true });
  }
  function openTopic(id) {
    topic = id;
    setHash(id);
    show("topic");
    toTop();
    focusHead($("pane-topic"));
  }
  function openDemo() {
    topic = null;
    setHash("demo");
    show("demo");
    toTop();
    focusHead($("pane-demo"));
  }
  function openLand() {
    topic = null;
    setHash("");
    show("land");
    toTop();
  }

  // ── 房市主題與更新路徑 ──────────────────────────────────────────────────
  var row = function (k, v, cls) {
    return '<div class="sbx-row' + (cls ? " " + cls : "") + '"><span>' + k + "</span><b>" + v + "</b></div>";
  };
  var big = function (k, v, cls) {
    return '<div class="sbx-big' + (cls ? " " + cls : "") + '"><span>' + k + "</span><b>" + v + "</b></div>";
  };
  function pathCard(p) {
    var facts = p.facts.map(function (f) {
      return row(esc(f[0]), esc(f[1]));
    });
    if (p.subsidy)
      mkRows("renewal_subsidy")
        .slice(0, 2)
        .forEach(function (r) {
          facts.push(row(esc(r.label), snapshotFigure(r.value, r.unit)));
        });
    return (
      '<p class="sbx-lead">' +
      esc(p.say) +
      "</p>" +
      (facts.length ? '<div class="sbx-rows">' + facts.join("") + "</div>" : "")
    );
  }
  var PATH_NOTE = '<p class="sbx-note">教學整理，條文未逐條核驗；申請前以主管機關公告為準。</p>';
  function pathsBody() {
    return (
      PATHS.slice(1)
        .map(function (p) {
          return '<h2 class="sbx-h2">' + p.name + "</h2>" + pathCard(p);
        })
        .join("") +
      PATH_NOTE +
      '<div class="sbx-btns"><button type="button" class="sbx-btn" data-demo>用示範街廓看三條路的量體</button></div>'
    );
  }
  function renderTopic() {
    var pane = $("pane-topic"),
      t = topicOf(topic);
    if (!t) {
      openLand();
      return;
    }
    pane.innerHTML =
      '<button type="button" class="sbx-back" data-back>← ' +
      (shell.getAttribute("data-stage") === "model" ? "回到示範街廓" : "回到地圖") +
      '</button><h1 class="sbx-h1">' +
      esc(t.name) +
      "</h1>" +
      t.body();
    pane.querySelector("[data-back]").addEventListener("click", function () {
      if (shell.getAttribute("data-stage") === "model") openDemo();
      else openLand();
    });
    bindTopics(pane);
    if (t.id === "supply") drawChart();
  }
  function renderMarket() {
    $("sec-market").innerHTML =
      '<h2 class="sbx-h1">房市</h2><details class="sbx-fold" id="fold-sim"><summary>市況模擬：庫存和房價</summary><div id="market-sim"></div></details>' +
      '<details class="sbx-fold" id="fold-trend"><summary>全國趨勢與政策</summary>' +
      (M
        ? '<p class="sbx-note">全國統計，資料至 ' +
          esc(M.as_of) +
          '。</p><ul class="sbx-topics">' +
          TOPICS.map(function (x) {
            return (
              '<li><button type="button" data-topic="' +
              x.id +
              '"><span>' +
              esc(x.name) +
              "<small>" +
              esc(x.pin || x.note) +
              "</small></span><b>" +
              esc(x.value) +
              "</b></button></li>"
            );
          }).join("") +
          "</ul>"
        : '<p class="sbx-warn">房市資料沒有載入，請重新整理。</p>') +
      "</details>";
    bindTopics($("sec-market"));
  }
  function bindTopics(root) {
    root.querySelectorAll("[data-topic]").forEach(function (b) {
      b.addEventListener("click", function () {
        openTopic(b.getAttribute("data-topic"));
      });
    });
    root.querySelectorAll("[data-demo]").forEach(function (b) {
      b.addEventListener("click", openDemo);
    });
  }
  function dated() {
    var days = Math.floor((Date.parse(today()) - Date.parse(M.as_of)) / 86400000);
    return (
      (days > 60 ? '<p class="sbx-warn">這份資料是 ' + num(days) + " 天前整理的，之後的政策與數字沒有更新，使用前請再查一次。</p>" : "") +
      '<p class="sbx-prov">來源：' +
      link("房市儀表板", M.source) +
      "，資料至 " +
      esc(M.as_of) +
      "。</p>"
    );
  }
  function supplyBody() {
    return (
      '<p class="sbx-lead">建照和開工同時縮手，現在交屋的是前幾年開工的案子。</p>' +
      '<div class="sbx-rows">' +
      mkRows("ytd_2026")
        .map(function (r) {
          return row(
            esc(r.indicator) + "，" + esc(r.scope.replace("全國・", "")) + "<br>" + signed(r.yoy),
            num(r.value) + " " + esc(r.unit),
          );
        })
        .join("") +
      "</div>" +
      '<div class="sbx-chart" id="mk-chart"></div>' +
      dated()
    );
  }
  function creditBody() {
    var rows = extra.credit_rules || mkRows("credit_rules"),
      bank = mkRows("bank_exposure")[0],
      rate = extra.policy_rate;
    return (
      (rate
        ? '<p class="sbx-lead">央行 12/17 升息，同時放寬房貸管制，' +
          esc(rate.since) +
          " 起實施。</p>" +
          big(esc(rate.label) + "（原 " + num(rate.previous * 100, 0) + "%）", num(rate.value * 100, 3) + "%")
        : "") +
      '<table class="sbx-table"><thead><tr><th scope="col">貸款對象</th><th scope="col">成數上限</th></tr></thead><tbody>' +
      rows
        .map(function (r) {
          return (
            '<tr><th scope="row">' +
            esc(r.buyer) +
            "<small>" +
            esc(r.note) +
            "</small></th><td>" +
            ltv(r) +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>" +
      (bank
        ? '<h2 class="sbx-h3">' +
          esc(bank.label) +
          '</h2><div class="sbx-rows">' +
          row(esc(bank.as_of), num(bank.value * 100, 2) + "%") +
          '</div><p class="sbx-note">' +
          esc(bank.note) +
          "</p>"
        : "") +
      (extra.note
        ? '<p class="sbx-prov">' +
          esc(extra.note) +
          "（" +
          extra.sources
            .map(function (s) {
              return link(s.name, s.url);
            })
            .join("、") +
          "）</p>"
        : "") +
      dated()
    );
  }
  function renewBody() {
    var p = mkRows("renewal_subsidy").filter(function (r) {
      return r.unit !== "項";
    });
    return (
      '<p class="sbx-lead">模型上越橘的房子越老（合成示意）。全國的比例是：</p>' +
      big(esc(oldShare.label), num(oldShare.value * 100, 2) + "%") +
      '<h2 class="sbx-h3">老宅延壽補助</h2><div class="sbx-rows">' +
      p
        .map(function (r) {
          return row(esc(r.label), snapshotFigure(r.value, r.unit));
        })
        .join("") +
      "</div>" +
      '<h2 class="sbx-h3">申請條件</h2><ul class="sbx-list">' +
      mkRows("renewal_rules")
        .map(function (r) {
          return "<li>" + esc(r.rule) + "</li>";
        })
        .join("") +
      "</ul>" +
      '<p class="sbx-note">資格要逐棟、逐戶查證，這裡不替建物判定。</p>' +
      dated()
    );
  }
  function householdBody() {
    return (
      '<p class="sbx-lead">家戶變小、變老，影響要蓋多大的房子。</p>' +
      big(esc(single.label), pct(single.value)) +
      '<div class="sbx-rows">' +
      mkRows("households")
        .filter(function (r) {
          return r !== single;
        })
        .map(function (r) {
          return row(esc(r.label), snapshotFigure(r.value, r.unit));
        })
        .join("") +
      "</div>" +
      dated()
    );
  }
  function trendBody() {
    var list = function (g) {
      return (
        '<ul class="sbx-list">' +
        mkRows("trends")
          .filter(function (r) {
            return r.group === g;
          })
          .map(function (r) {
            return "<li>" + esc(r.text) + "</li>";
          })
          .join("") +
        "</ul>"
      );
    };
    return (
      '<p class="sbx-lead">這是使用者提供的報告整理出來的看法（' +
      esc(String(M.datasets.trends.updated).slice(0, 10)) +
      "），不是統計，本站沒有驗證，也和本站的成交、庫存資料無關，兩邊可能說法相反；「抗跌」「較強」都是報告的用詞。模型上的橘線是走到捷運的路。</p>" +
      '<h2 class="sbx-h3">產品</h2>' +
      list("product") +
      '<h2 class="sbx-h3">報告認為較強的區域（沒有驗證）</h2>' +
      list("strong") +
      '<h2 class="sbx-h3">報告認為盤整的區域（沒有驗證）</h2>' +
      list("weak") +
      dated()
    );
  }
  function newsBody() {
    var all = past(),
      next = news().filter(ahead),
      item = function (u) {
        return (
          '<li><span class="sbx-date">' +
          esc(u.date) +
          "</span>" +
          esc(u.event) +
          (ahead(u) && u.date <= today() ? "（這是資料日之前的預告，日期已到，是否施行請查來源）" : "") +
          "（" +
          link(u.source, u.url) +
          "）</li>"
        );
      };
    return (
      (next.length
        ? '<h2 class="sbx-h3">接下來</h2><ul class="sbx-list sbx-news">' +
          next.map(item).join("") +
          '</ul><h2 class="sbx-h3">已發生</h2>'
        : "") +
      '<ul class="sbx-list sbx-news">' +
      all.slice(0, 8).map(item).join("") +
      '</ul><details class="sbx-more"><summary>更早的 ' +
      all.slice(8).length +
      ' 則</summary><ul class="sbx-list sbx-news">' +
      all.slice(8).map(item).join("") +
      "</ul></details>" +
      dated()
    );
  }
  function drawChart() {
    var box = $("mk-chart");
    if (!box || box.offsetParent === null) return;
    var rows = mkRows("q1_supply");
    if (!rows.length) return;
    var keys = [
      ["permit", "建照", "c1"],
      ["start", "開工", "c2"],
      ["complete", "使照", "c3"],
    ];
    var W = Math.max(260, box.clientWidth || 320),
      H = 190,
      m = { l: 40, r: 10, t: 10, b: 26 };
    var all = [];
    rows.forEach(function (r) {
      keys.forEach(function (k) {
        all.push(r[k[0]]);
      });
    });
    var top = Math.ceil(Math.max.apply(null, all) / 10000) * 10000;
    var x = function (i) {
      return m.l + (i / (rows.length - 1)) * (W - m.l - m.r);
    };
    var y = function (v) {
      return m.t + (1 - v / top) * (H - m.t - m.b);
    };
    var svg = [0, top / 2, top]
      .map(function (v) {
        return (
          '<line x1="' +
          m.l +
          '" x2="' +
          (W - m.r) +
          '" y1="' +
          y(v) +
          '" y2="' +
          y(v) +
          '" class="g"/><text x="' +
          (m.l - 6) +
          '" y="' +
          (y(v) + 4.5) +
          '" class="t" text-anchor="end">' +
          v / 10000 +
          " 萬</text>"
        );
      })
      .join("");
    svg += rows
      .map(function (r, i) {
        return i % 3 === 0
          ? '<text x="' +
              x(i) +
              '" y="' +
              (H - 6) +
              '" class="t" text-anchor="' +
              (i === rows.length - 1 ? "end" : "middle") +
              '">' +
              r.year +
              "</text>"
          : "";
      })
      .join("");
    keys.forEach(function (k) {
      svg +=
        '<path class="' +
        k[2] +
        '" d="' +
        rows
          .map(function (r, i) {
            return (i ? "L" : "M") + x(i).toFixed(1) + "," + y(r[k[0]]).toFixed(1);
          })
          .join("") +
        '"/>';
      svg += rows
        .map(function (r, i) {
          return (
            '<circle class="' +
            k[2] +
            '" cx="' +
            x(i).toFixed(1) +
            '" cy="' +
            y(r[k[0]]).toFixed(1) +
            '" r="' +
            (i === rows.length - 1 ? 4 : 2.4) +
            '"><title>' +
            esc(r.quarter + " " + k[1] + " " + num(r[k[0]]) + " 宅") +
            "</title></circle>"
          );
        })
        .join("");
    });
    var notes = rows
      .filter(function (r) {
        return /待/.test(r.note || "");
      })
      .map(function (r) {
        return esc(r.quarter + "：" + r.note);
      })
      .join("；");
    box.innerHTML =
      '<div class="sbx-chart-h"><b>歷年第一季住宅宅數</b>' +
      keys
        .map(function (k) {
          return '<span class="lg ' + k[2] + '">' + k[1] + "</span>";
        })
        .join("") +
      "</div>" +
      '<svg viewBox="0 0 ' +
      W +
      " " +
      H +
      '" width="100%" role="img" aria-label="2017 到 2026 年第一季住宅建照、開工、使照宅數">' +
      svg +
      "</svg>" +
      (notes ? '<p class="sbx-note">' + notes + "</p>" : "");
  }
  if (window.ResizeObserver)
    new ResizeObserver(function () {
      if (current === "topic" && topic === "supply") drawChart();
    }).observe($("pane-topic"));

  // ── 示範街廓：BUILDER 四步（Core 即時計算） ─────────────────────
  var demo = D
    ? {
        started: false,
        step: "path",
        bonus: D.defaults.bonus,
        floors: null,
        price: D.defaults.price,
        cost: D.defaults.cost,
        stage: D.defaults.stage,
        owner: D.owners[0].owner_id,
        out: null,
        error: "",
        token: 0,
      }
    : null;
  function towerFloors() {
    return demo.step === "site" && demo.floors !== null ? demo.floors : fitFor(demo.bonus);
  }
  function engine() {
    var t = D.towers[String(towerFloors())];
    var params = Object.assign({}, D.base_params, {
      獎勵率: demo.bonus,
      住宅單價: demo.price,
      營造單價: demo.cost,
      戶數: t.戶數,
      車位數: t.車位數,
    });
    return { params: params, floors: t.floors, case_type: "都更", mode: "全案管理", owners: D.owners };
  }
  function core() {
    return window.HomeCore || null;
  }
  function compute() {
    var c = core();
    if (!c || !c.ready()) {
      demo.out = null;
      demo.error = c && c.failed() ? "計算核心目前無法使用，這裡不顯示估算值；請重新整理後再試。" : "";
      renderOut();
      return;
    }
    var token = ++demo.token;
    setStatus("Core 計算中…");
    c.runtime()
      .decide(engine(), { stage: demo.stage }, D.decision_inputs)
      .then(
        function (m) {
          if (token !== demo.token) return;
          demo.out = m;
          demo.error = "";
          renderOut();
          postStage();
        },
        function (err) {
          if (token !== demo.token) return;
          demo.out = null;
          demo.error =
            (window.corePlainError ? window.corePlainError(err && err.message) : String(err && err.message)) ||
            "計算失敗";
          renderOut();
        },
      );
  }
  var later = window.coreDebounce ? window.coreDebounce(compute, 250) : compute;
  document.addEventListener("home-core-ready", function () {
    if (demo && demo.started) compute();
  });
  document.addEventListener("home-core-failed", function () {
    if (demo && demo.started) compute();
  });

  function setStatus(text, done) {
    var el = $("demo-status");
    if (el) {
      el.textContent = text;
      el.classList.toggle("is-done", !!done);
    }
  }
  function startDemo() {
    if (!D) {
      $("pane-demo").innerHTML = '<p class="sbx-warn">示範街廓資料沒有載入，請重新整理。</p>';
      return;
    }
    if (demo.started) return;
    demo.started = true;
    renderControls();
    compute();
  }
  var STEPS = [
    ["path", "路徑"],
    ["site", "基地"],
    ["product", "產品"],
    ["people", "地主"],
    ["decision", "決策"],
  ];
  function setStep(s) {
    demo.step = s;
    renderControls();
    toTop();
    compute();
    postStage();
  }
  function range(id, label, min, max, step, value, unit) {
    return (
      '<div class="sbx-field"><label for="' +
      id +
      '">' +
      label +
      ' <output id="' +
      id +
      '-v">' +
      esc(unit(value)) +
      "</output></label>" +
      '<input type="range" id="' +
      id +
      '" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '" value="' +
      value +
      '"></div>'
    );
  }
  var unitBonus = function (v) {
    return pct(v).replace(".0%", "%");
  };
  var unitFloors = function (v) {
    return v + " 層";
  };
  var unitPrice = function (v) {
    return v + " 萬／坪";
  };
  var MARKETS = [
    ["基準", 80, 24],
    ["房價回落", 70, 24],
    ["營造上漲", 80, 28],
    ["兩者同時", 70, 28],
  ];
  function controlsFor(step) {
    var R = D.ranges;
    if (step === "path") {
      return (
        '<div class="sbx-seg" role="group" aria-label="更新路徑" id="city-paths">' +
        PATHS.map(function (p) {
          return (
            '<button type="button" data-path="' +
            p.id +
            '" aria-pressed="' +
            (p.id === path) +
            '">' +
            p.name +
            "</button>"
          );
        }).join("") +
        '</div><div id="path-card" aria-live="polite">' +
        pathCard(pathOf(path)) +
        "</div>" +
        (path === "now" ? "" : PATH_NOTE)
      );
    }
    if (step === "site") {
      return (
        range("demo-bonus", "容積獎勵率", R.bonus[0], R.bonus[1], R.bonus[2], demo.bonus, unitBonus) +
        range(
          "demo-floors",
          "塔樓標準層（裙樓 " + D.meta.podium_floors + " 層另計）",
          R.floors[0],
          R.floors[1],
          R.floors[2],
          towerFloors(),
          unitFloors,
        )
      );
    }
    if (step === "product") {
      return (
        '<div class="sbx-seg" role="group" aria-label="市場情境">' +
        MARKETS.map(function (p) {
          return (
            '<button type="button" data-preset="' +
            p[1] +
            "," +
            p[2] +
            '" aria-pressed="' +
            (demo.price === p[1] && demo.cost === p[2]) +
            '">' +
            p[0] +
            "</button>"
          );
        }).join("") +
        "</div>" +
        range("demo-price", "新屋住宅單價", R.price[0], R.price[1], R.price[2], demo.price, unitPrice) +
        range("demo-cost", "營造單價（含地下室）", R.cost[0], R.cost[1], R.cost[2], demo.cost, unitPrice)
      );
    }
    if (step === "people") {
      var names = {};
      D.groups.forEach(function (g) {
        g.members.forEach(function (id) {
          names[id] = g.label;
        });
      });
      return (
        '<div class="sbx-field"><label for="demo-owner">我的舊家</label><select id="demo-owner">' +
        D.owners
          .map(function (o) {
            return (
              '<option value="' +
              esc(o.owner_id) +
              '"' +
              (o.owner_id === demo.owner ? " selected" : "") +
              ">" +
              esc(o.owner_id + "，" + names[o.owner_id]) +
              "</option>"
            );
          })
          .join("") +
        "</select></div>"
      );
    }
    return (
      '<div class="sbx-seg" role="group" aria-label="案件階段" id="demo-stage">' +
      D.stages
        .map(function (s) {
          return (
            '<button type="button" data-stage="' +
            s.id +
            '" aria-pressed="' +
            (s.id === demo.stage) +
            '">' +
            esc(s.label) +
            "</button>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  // 每一步帶一則相關的房市資料，點了回到模型上的位置；只是並排參考，不進入計算。
  function marketRef(step) {
    if (!M || step === "path") return "";
    var down = pick("ytd_2026", "key", "demolish"),
      cost = pick("updates", "id", "u20"),
      rate = extra.policy_rate;
    var ref = {
      site: [
        "supply",
        down.indicator &&
          "全國拆照 " +
            down.scope.replace("全國・", "") +
            " " +
            num(down.value) +
            " " +
            down.unit +
            "，" +
            signed(down.yoy),
      ],
      product: ["news", cost.event],
      people: ["renew", oldShare.label && oldShare.label + " " + pct(oldShare.value)],
      decision: ["credit", rate && rate.label + " " + num(rate.value * 100, 3) + "%（" + rate.since + " 起）"],
    }[step];
    return ref[1]
      ? '<button type="button" class="sbx-ref" data-topic="' +
          ref[0] +
          '"><span>房市參考，不進入計算</span>' +
          esc(ref[1]) +
          " →</button>"
      : "";
  }
  function renderControls() {
    var pane = $("pane-demo"),
      i = STEPS.map(function (s) {
        return s[0];
      }).indexOf(demo.step),
      next = STEPS[i + 1];
    pane.innerHTML =
      '<button type="button" class="sbx-back" data-land>← 回到地圖</button><h1 class="sbx-h1">示範街廓</h1>' +
      '<p class="sbx-lead">虛構的老街廓，用來練習看四步。輸入是示範假設，數字由 Core 算出。</p>' +
      '<div class="sbx-seg" role="group" aria-label="四步" id="demo-steps">' +
      STEPS.map(function (s, n) {
        return (
          '<button type="button" data-step="' +
          s[0] +
          '" aria-pressed="' +
          (s[0] === demo.step) +
          '">' +
          (n ? n + " " : "") +
          s[1] +
          "</button>"
        );
      }).join("") +
      "</div>" +
      '<div id="demo-controls">' +
      controlsFor(demo.step) +
      "</div>" +
      '<p class="sbx-status" id="demo-status" role="status" aria-live="polite"></p>' +
      '<div id="demo-out"></div>' +
      marketRef(demo.step) +
      '<div class="sbx-cta">' +
      (next
        ? '<button type="button" class="sbx-go" data-next="' + next[0] + '">下一步：' + next[1] + "</button>"
        : '<button type="button" class="sbx-go" id="demo-case">換成真的地</button>') +
      "</div>";
    bindControls();
    renderOut();
  }
  function bindControls() {
    var pane = $("pane-demo");
    pane.querySelectorAll("[data-step]").forEach(function (b) {
      b.addEventListener("click", function () {
        setStep(b.getAttribute("data-step"));
      });
    });
    pane.querySelectorAll("[data-next]").forEach(function (b) {
      b.addEventListener("click", function () {
        setStep(b.getAttribute("data-next"));
      });
    });
    if ($("demo-case")) $("demo-case").addEventListener("click", openLand);
    pane.querySelector("[data-land]").addEventListener("click", openLand);
    pane.querySelectorAll("[data-path]").forEach(function (b) {
      b.addEventListener("click", function () {
        path = b.getAttribute("data-path");
        renderControls();
        postStage();
        pane.querySelector('[data-path="' + path + '"]').focus({ preventScroll: true });
      });
    });
    bindTopics(pane);
    var live = function (id, apply, unit) {
      var el = $(id);
      if (!el) return;
      el.addEventListener("input", function () {
        apply(Number(el.value));
        $(id + "-v").textContent = unit(Number(el.value));
        markPreset();
        postStage();
        later();
      });
    };
    live(
      "demo-bonus",
      function (v) {
        demo.bonus = v;
      },
      unitBonus,
    );
    live(
      "demo-floors",
      function (v) {
        demo.floors = v;
      },
      unitFloors,
    );
    live(
      "demo-price",
      function (v) {
        demo.price = v;
      },
      unitPrice,
    );
    live(
      "demo-cost",
      function (v) {
        demo.cost = v;
      },
      unitPrice,
    );
    var own = $("demo-owner");
    if (own)
      own.addEventListener("change", function () {
        demo.owner = own.value;
        renderOut();
        postStage();
      });
    pane.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-preset").split(",");
        demo.price = Number(v[0]);
        demo.cost = Number(v[1]);
        renderControls();
        compute();
      });
    });
    pane.querySelectorAll("[data-stage]").forEach(function (b) {
      b.addEventListener("click", function () {
        demo.stage = b.getAttribute("data-stage");
        pane.querySelectorAll("[data-stage]").forEach(function (x) {
          x.setAttribute("aria-pressed", String(x === b));
        });
        compute();
      });
    });
  }
  function markPreset() {
    $("pane-demo")
      .querySelectorAll("[data-preset]")
      .forEach(function (b) {
        b.setAttribute("aria-pressed", String(b.getAttribute("data-preset") === demo.price + "," + demo.cost));
      });
  }
  function warnings(list) {
    var ws = (list || []).filter(function (w) {
      return w && (w.message || w.code);
    });
    return ws.length
      ? '<ul class="sbx-warns">' +
          ws
            .map(function (w) {
              return '<li class="lvl-' + esc(w.level || "info") + '">Core 警示：' + esc(w.message || w.code) + "</li>";
            })
            .join("") +
          "</ul>"
      : "";
  }
  function renderOut() {
    var host = $("demo-out");
    if (!host) return;
    if (demo.step === "path") {
      setStatus("");
      host.innerHTML = "";
      return;
    }
    if (demo.error) {
      setStatus("");
      host.innerHTML = '<p class="sbx-warn">' + esc(demo.error) + "</p>";
      return;
    }
    if (!demo.out) {
      setStatus("計算核心啟動中，完成後顯示結果。");
      host.innerHTML = "";
      return;
    }
    var r = demo.out.result,
      d = demo.out.decision,
      fit = fitFor(demo.bonus),
      html = "";
    setStatus("Core " + (r.core_version || "") + " 已完成計算", true);
    if (demo.step === "site") {
      var over = (r.warnings || []).some(function (w) {
        return w.code === "VOLUME_EXCEEDED";
      });
      html =
        big("容積餘量", num(r.remaining_floor_area) + "<small>㎡</small>", r.remaining_floor_area < 0 ? "neg" : "") +
        '<div class="sbx-rows">' +
        row("基準容積", num(r.baseline_far) + " ㎡") +
        row("允建容積", num(r.allow_floor_area) + " ㎡") +
        row("設計計入容積", num(r.used_floor_area) + " ㎡") +
        "</div>" +
        warnings(r.warnings) +
        (over
          ? '<p class="sbx-warn">模型上的紅色樓層超出允建容積。這個獎勵率下，Core 可行的上限是 ' +
            fit +
            " 層。</p>" +
            '<div class="sbx-btns"><button type="button" class="sbx-btn" id="demo-fit">改用可行的 ' +
            fit +
            " 層</button></div>"
          : '<p class="sbx-note">這個獎勵率下，Core 逐層試算的可行上限是 ' + fit + " 層標準層。</p>");
    } else if (demo.step === "product") {
      html =
        big("共同負擔比", pct(r.shared_cost_ratio)) +
        '<div class="sbx-rows">' +
        row("總銷", num(r.total_sales) + " 萬元") +
        row("共同負擔", num(r.shared_cost) + " 萬元") +
        row("地主分回，占總銷 " + pct(r.owner_return_ratio), num(r.owner_return_value) + " 萬元") +
        row("可售面積，銷坪比 " + num(r.efficiency_ratio, 3), num(r.saleable_area) + " 坪") +
        row("全案投報率（地主分回 ÷ 共同負擔）", pct(r.return_rate)) +
        "</div>" +
        warnings(r.warnings);
    } else if (demo.step === "people") {
      var alloc = {};
      (r.owner_allocations || []).forEach(function (a) {
        alloc[a.owner_id] = a;
      });
      var mine = alloc[demo.owner] || {};
      html =
        big("分回價值", num(mine.return_value) + "<small>萬元</small>") +
        '<div class="sbx-rows">' +
        row("更新前權利價值（示範假設）", num(mine.pre_value) + " 萬元") +
        row("權值比例，依都更條例第 52 條", pct(mine.value_share)) +
        row("地主分回總額", num(r.owner_return_value) + " 萬元") +
        "</div>" +
        '<details class="sbx-more"><summary>各類住戶的分回</summary><table class="sbx-table"><caption>單位：萬元</caption>' +
        '<thead><tr><th scope="col">住戶</th><th scope="col">戶數</th><th scope="col">更新前</th><th scope="col">分回</th></tr></thead><tbody>' +
        D.groups
          .map(function (g) {
            var a = alloc[g.members[0]] || {},
              mineRow = g.members.indexOf(demo.owner) >= 0;
            return (
              "<tr" +
              (mineRow ? ' class="sel"' : "") +
              '><th scope="row">' +
              esc(g.label) +
              "</th><td>" +
              g.members.length +
              "</td><td>" +
              num(a.pre_value) +
              "</td><td>" +
              num(a.return_value) +
              "</td></tr>"
            );
          })
          .join("") +
        "</tbody></table></details>";
    } else {
      var ev = d.ev || {};
      var evRow = function (who) {
        var e = ev[who] || {};
        return (
          '<tr><th scope="row">' +
          who +
          "</th><td>" +
          num(e.nominal) +
          '</td><td class="' +
          (typeof e.ev === "number" && e.ev <= 0 ? "neg" : "") +
          '">' +
          num(e.ev) +
          "</td></tr>"
        );
      };
      html =
        '<div class="sbx-verdict v-' +
        esc(String(d.verdict).toLowerCase()) +
        '"><span>' +
        (d.breakpoint_stakeholder ? "最先轉負：" + esc(d.breakpoint_stakeholder) : "三方期望值皆為正") +
        "</span><b>" +
        esc(d.verdict) +
        "</b></div>" +
        '<div class="sbx-rows">' +
        row("完工機率（示意預設，未校準）", pct(d.completion_probability)) +
        row("到交屋結算的剩餘年期", num(d.T_remaining_yr, 2) + " 年") +
        "</div>" +
        '<table class="sbx-table"><caption>三方期望值，萬元</caption><thead><tr><th scope="col">對象</th><th scope="col">名目</th><th scope="col">期望值</th></tr></thead><tbody>' +
        evRow("地主") +
        evRow("實施者") +
        evRow("我方") +
        "</tbody></table>" +
        '<p class="sbx-note">方向性判斷，不是投資結論。實施者與我方的收支是決策引擎測試的示意值。</p>';
    }
    host.innerHTML =
      html +
      '<p class="sbx-prov">BUILDER Core ' +
      esc(r.core_version || "") +
      "，input_hash <code>" +
      esc(String(demo.out.input_hash || "").slice(0, 19)) +
      "…</code></p>";
    var fitBtn = $("demo-fit");
    if (fitBtn)
      fitBtn.addEventListener("click", function () {
        demo.floors = null;
        renderControls();
        compute();
        postStage();
      });
  }

  // ── 更多選單、主題 ─────────────────────────────────────────
  var menu = $("more-menu"),
    toggle = $("theme-toggle"),
    rootEl = document.documentElement;
  function themeLabel() {
    toggle.textContent = rootEl.getAttribute("data-theme") === "light" ? "切換深色" : "切換淺色";
  }
  toggle.addEventListener("click", function () {
    var t = rootEl.getAttribute("data-theme") === "light" ? "dark" : "light";
    rootEl.setAttribute("data-theme", t);
    try {
      localStorage.setItem("uros.theme", t);
    } catch (e) {
      /* 無法保存時只影響本次 */
    }
    themeLabel();
    postStage();
    document.dispatchEvent(new Event("desk-theme"));
  });
  themeLabel();
  document.addEventListener("click", function (e) {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  });
  window.addEventListener("blur", function () {
    if (document.activeElement && document.activeElement.tagName === "IFRAME") menu.open = false;
  });
  menu.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });

  renderMarket();
  window.HomeDesk = {
    esc: esc,
    num: num,
    pct: pct,
    inset: inset,
    // 捲動要尊重作業系統的「減少動態」設定。
    glide: function () {
      return window.matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth";
    },
    topicOf: topicOf,
    openTopic: openTopic,
    openDemo: openDemo,
    openLand: openLand,
    view: function () {
      return current;
    },
  };
  document.addEventListener("DOMContentLoaded", go);
})();
