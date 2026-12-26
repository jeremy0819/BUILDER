/* 建蔽率與容積率上限，抄自主管機關公告的條文；沒收錄就說沒有，不拿別區的數字代替。
   台北市看分區圖就能查到分區；桃園區一帶先判斷屬於哪份細部計畫，分區還是要到官方圖台確認；高雄市只有全市的附表。
   範圍檔另外放（land-zones-*.js），選到那個城市的地點才下載。這裡只比對位置和查表，不算開發量。 */
(function (root) {
  "use strict";
  var TYCG = "https://urplanning.tycg.gov.tw/tycgfiles/Plans/Final/";
  var ROAD = "容積率還不能超過「面前最寬道路的公尺數 × 50%」；算出來不到 300% 的，以 300% 計。";
  function narrow(far) {
    return "基地臨接道路的面寬在 16 公尺以下時，容積率上限降為 " + far + "%。";
  }
  // zones：[分區名稱, 建蔽率 %, 容積率 %, 附帶條件]
  var TOWNS = {
    68000010: {
      checked: "2026-12-26",
      plans: [
        {
          id: "nankan",
          name: "南崁地區都市計畫（高速公路南側地區）",
          date: "2023-11-21",
          url: TYCG + "PF000005000453.pdf",
          zones: [
            ["住宅區", 60, 200],
            ["低密度住宅區", 60, 120],
            ["商業區", 80, 350],
          ],
        },
        {
          id: "arts",
          name: "多功能藝文園區",
          date: "2022-09-30",
          url: TYCG + "PF000005000441.pdf",
          zones: [["商業區", 60, 350]],
          note: "住宅使用不得超過總樓地板面積的一半。",
        },
        {
          id: "taoyuan",
          name: "桃園細部計畫",
          date: "2022-08-29",
          url: TYCG + "PF000005000433.pdf",
          zones: [
            ["住宅區", 60, 230],
            ["住一", 60, 140],
            ["商業區", 80, 380],
          ],
        },
        {
          id: "sanmin",
          name: "三民路以北、民生路內側以東至南崁溪",
          date: "2025-09-22",
          url: TYCG + "PF000005000501.pdf",
          zones: [
            ["第一種住宅區", 50, 120],
            ["第二種住宅區", 60, 230],
            ["商業區", 80, 380],
          ],
          note: "商業區的住宅使用不得超過總樓地板面積的一半。",
        },
        {
          id: "jingguo",
          name: "經國特區第一期",
          date: "2025-12-09",
          url: TYCG + "PF000005000510.pdf",
          zones: [
            ["住宅區", 50, 200],
            ["商業區", 80, 274],
          ],
          note: "商業區繳交代金後，容積率可提高到 350%。",
        },
        {
          id: "zhonglu",
          name: "中路地區",
          date: "2025-12-09",
          url: TYCG + "PF000005000512.pdf",
          zones: [
            ["住宅區（再發展區）", 50, 150],
            ["住宅區", 50, 200],
            ["第一種住宅區", 60, 180],
            ["第一之一種住宅區", 50, 210],
            ["第一之二種住宅區", 50, 230],
            ["第二種住宅區", 60, 240],
          ],
          note: "安置街廓的建蔽率上限是 60%。",
        },
        {
          id: "nankan-housing",
          name: "南崁（部分工業區改為住宅區及商業區）",
          date: "2001-09-11",
          url: TYCG + "PF000005000011.pdf",
          zones: [
            ["住宅區", 45, 225],
            ["商業區", 80, 350],
          ],
        },
        {
          id: "industry6",
          name: "桃園（部分乙種工業區改為住宅區）",
          date: "2025-09-22",
          url: TYCG + "PF000005000502.pdf",
          zones: [["住宅區", 50, 230]],
          note: "建築基地至少 2,000 ㎡。容積獎勵加容積移轉，合計不得超過基準容積的 15%。",
        },
        {
          id: "office2",
          name: "桃園（原機二機關用地改為住宅區）",
          date: "1996-07-08",
          url: TYCG + "PF000005000229.pdf",
          zones: [["住宅區", 60, 200]],
        },
        {
          id: "school-west",
          name: "桃園高中西側",
          date: "2009-03-16",
          url: TYCG + "PF000005000235.pdf",
          zones: [["住宅區", 50, 230]],
        },
        {
          id: "market5",
          name: "桃園（原市五市場用地改為商業區）",
          date: "1995-06-28",
          url: TYCG + "PF000005000228.pdf",
          zones: [["商業區", 80, 350]],
        },
        {
          id: "industry7",
          name: "桃園（工乙七改為醫療專用區及公園）",
          date: "2018-10-05",
          url: TYCG + "PF000002001196.pdf",
          zones: [],
          note: "這份計畫只有醫療專用區和公園，沒有住宅區或商業區。",
        },
      ],
    },
  };
  // 全市共用的上限。key 是行政區代碼前五碼。
  var CITIES = {
    63000: {
      name: "台北市",
      rule: "臺北市土地使用分區管制自治條例第 10、25 條",
      date: "2025-07-09",
      url: "https://laws.gov.taipei/Law/LawSearch/LawArticleContent/FL003962",
      zones: [
        ["第一種住宅區", 30, 60],
        ["第二種住宅區", 35, 120],
        ["第二之一種住宅區", 35, 160, narrow(120)],
        ["第二之二種住宅區", 35, 225, narrow(120)],
        ["第三種住宅區", 45, 225],
        ["第三之一種住宅區", 45, 300, narrow(225)],
        ["第三之二種住宅區", 45, 400, narrow(225)],
        ["第四種住宅區", 50, 300],
        ["第四之一種住宅區", 50, 400, narrow(300)],
        ["第一種商業區", 55, 360, ROAD],
        ["第二種商業區", 65, 630, ROAD],
        ["第三種商業區", 65, 560, ROAD],
        ["第四種商業區", 75, 800, ROAD],
      ],
    },
    64000: {
      name: "高雄市",
      rule: "都市計畫法高雄市施行細則附表二",
      date: "2026-06-01",
      url:
        "https://urban-web.kcg.gov.tw/KDA/web_upload/KDA03/KDA0301/" +
        encodeURIComponent("都市計畫法高雄市施行細則(全條文)(115年6月1日修正發布)20260601103750-7.pdf"),
      zones: [
        ["第一種住宅區", 40, 80],
        ["第二種住宅區", 50, 150],
        ["第三種住宅區", 50, 240],
        ["第四種住宅區", 50, 300],
        ["第五種住宅區", 60, 420],
        ["第一種商業區", 40, 240],
        ["第二種商業區", 50, 300],
        ["第三種商業區", 60, 490],
        ["第四種商業區", 60, 630],
        ["第五種商業區", 70, 840],
      ],
      note: "都市計畫書另有規定時，以計畫書為準。",
    },
  };
  var FILES = { 63000: "land-zones-taipei.js", 68000: "land-zones-taoyuan.js" };

  // ── 位置比對 ─────────────────────────────────────────────
  function decode(text) {
    var ring = [],
      at = 0,
      now = [0, 0];
    while (at < text.length) {
      for (var axis = 0; axis < 2; axis++) {
        var value = 0,
          shift = 0,
          bits;
        do {
          bits = text.charCodeAt(at++) - 63;
          value |= (bits & 31) << shift;
          shift += 5;
        } while (bits >= 32);
        now[axis] += value & 1 ? ~(value >> 1) : value >> 1;
      }
      ring.push([now[0] / 1e5, now[1] / 1e5]);
    }
    return ring;
  }
  function partsOf(data) {
    if (data.parts) return data.parts;
    data.parts = [];
    data.zones.forEach(function (z) {
      z[2].forEach(function (text) {
        var rings = text.split(",").map(decode),
          xs = rings[0].map(function (p) {
            return p[0];
          }),
          ys = rings[0].map(function (p) {
            return p[1];
          });
        data.parts.push({
          name: z[0],
          was: z[1],
          rings: rings,
          box: [Math.min.apply(0, xs), Math.min.apply(0, ys), Math.max.apply(0, xs), Math.max.apply(0, ys)],
        });
      });
    });
    return data.parts;
  }
  // 一次走完所有邊：射線法判斷在不在裡面，同時求到邊的最短距離（公尺）。
  function measure(rings, p) {
    var kx = 111320 * Math.cos((p[1] * Math.PI) / 180),
      ky = 110574,
      inside = false,
      best = Infinity;
    rings.forEach(function (ring) {
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        var ax = (ring[j][0] - p[0]) * kx,
          ay = (ring[j][1] - p[1]) * ky,
          dx = (ring[i][0] - p[0]) * kx - ax,
          dy = (ring[i][1] - p[1]) * ky - ay;
        if (ay > 0 !== ay + dy > 0 && ax - (ay * dx) / dy > 0) inside = !inside;
        var t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
    });
    return { inside: inside, metres: best };
  }
  /* 沒描範圍就比對那一點；有描就比對每個角與每邊中點，中心點在範圍內才算（凹形基地的中心可能在別人地上）。 */
  function samples(point, outline) {
    if (!outline) return [point];
    var edge = outline.reduce(function (list, p, i) {
      var next = outline[(i + 1) % outline.length];
      return list.concat([p, [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2]]);
    }, []);
    return measure([outline], point).inside ? [point].concat(edge) : edge;
  }
  /* 回傳落在哪些範圍裡，以及附近（data.near 公尺內）還有哪些。
     描線會有誤差，所以邊上的點要進到範圍內 3 公尺以上才算碰到。 */
  function locate(data, point, outline) {
    var points = samples(point, outline),
      pad = data.near / 90000,
      inside = {},
      near = {};
    partsOf(data).forEach(function (part) {
      points.forEach(function (p) {
        var b = part.box;
        if (p[0] < b[0] - pad || p[0] > b[2] + pad || p[1] < b[1] - pad || p[1] > b[3] + pad) return;
        var m = measure(part.rings, p),
          key = part.name + "|" + part.was,
          item = { name: part.name, was: part.was, metres: m.metres, count: 1 };
        if (m.inside && (p === point || m.metres > 3)) {
          if (inside[key]) {
            inside[key].count++;
            inside[key].metres = Math.min(inside[key].metres, m.metres);
          } else inside[key] = item;
        } else if (m.metres <= data.near && !(near[key] && near[key].metres <= m.metres)) near[key] = item;
      });
    });
    var list = function (group) {
      return Object.keys(group).map(function (k) {
        return group[k];
      });
    };
    return {
      inside: list(inside).sort(function (a, b) {
        return b.count - a.count;
      }),
      near: list(near)
        .filter(function (n) {
          return !inside[n.name + "|" + n.was];
        })
        .sort(function (a, b) {
          return a.metres - b.metres;
        }),
    };
  }

  // ── 顯示 ─────────────────────────────────────────────────
  var city = function (code) {
    return String(code || "").slice(0, 5);
  };
  function fileOf(code) {
    return FILES[city(code)] || null;
  }
  function planOf(id) {
    return TOWNS[68000010].plans.filter(function (p) {
      return p.id === id;
    })[0];
  }
  function limitOf(code, name) {
    return ((CITIES[city(code)] || { zones: [] }).zones.filter(function (z) {
      return z[0] === name;
    }) || [])[0];
  }
  function words(z) {
    return "建蔽率 " + z[1] + "% 容積率 " + z[2] + "%";
  }
  function askButton(z, esc) {
    return '<button type="button" data-ask="' + words(z) + '">' + esc(z[0]) + "：" + words(z) + "</button>";
  }
  function source(name, date, url, esc) {
    return (
      '<p class="sbx-note">' +
      esc(name) +
      date +
      ' 公告，<a href="' +
      esc(url) +
      '" target="_blank" rel="noopener noreferrer">看原文 ↗</a></p>'
    );
  }
  function planHtml(plan, esc, open) {
    return (
      '<details class="sbx-more"' +
      (open ? " open" : "") +
      "><summary>" +
      esc(plan.name) +
      "</summary>" +
      (plan.zones.length
        ? '<div class="chips col">' +
          plan.zones
            .map(function (z) {
              return askButton(z, esc);
            })
            .join("") +
          "</div>"
        : "") +
      (plan.note ? "<p>" + esc(plan.note) + "</p>" : "") +
      source("", plan.date, plan.url, esc) +
      "</details>"
    );
  }
  function cityTable(rule, esc, open) {
    var notes = rule.zones
      .map(function (z) {
        return z[3];
      })
      .filter(function (n, i, all) {
        return n === ROAD && all.indexOf(n) === i;
      });
    return (
      '<details class="sbx-more"' +
      (open ? " open" : "") +
      "><summary>" +
      esc(rule.name) +
      '各分區的上限</summary><div class="chips col">' +
      rule.zones
        .map(function (z) {
          return askButton(z, esc);
        })
        .join("") +
      "</div>" +
      (notes.length ? "<p>商業區的" + esc(notes[0]) + "</p>" : "") +
      (rule.note ? "<p>" + esc(rule.note) + "</p>" : "") +
      source(rule.rule + "，", rule.date, rule.url, esc) +
      "</details>"
    );
  }
  // 查得到分區的城市：一個分區一段。
  function zoneText(code, item, esc, link) {
    var z = limitOf(code, item.name),
      name = "「" + esc(item.name) + "」";
    if (z)
      return (
        "<p>" +
        name +
        '的上限：</p><div class="chips col">' +
        askButton(z, esc) +
        "</div>" +
        (z[3] ? "<p>" + esc(z[3]) + "</p>" : "")
      );
    if (/[住商]|特定|專用區/.test(item.name))
      return (
        "<p>" +
        name +
        (item.was ? "（原本是" + esc(item.was) + "）" : "") +
        "的上限寫在這一帶的細部計畫書裡，本站沒有收錄，也不拿一般分區的數字代替。請先" +
        link +
        "查。</p>"
      );
    return "<p>" + name + "不是住宅區或商業區，本站沒有收錄它的上限。</p>";
  }
  function names(list, esc) {
    return list
      .map(function (n) {
        return "「" + esc(n.name) + "」";
      })
      .join("、");
  }
  function zonesHtml(view) {
    var esc = view.esc,
      f = view.found,
      one = f.inside.length ? f.inside : f.near.slice(0, 1);
    if (!one.length) return "<p>這個點不在分區範圍裡，可能是道路、河川或山區。請點在建築基地上。</p>";
    return (
      (f.inside.length > 1
        ? "<p>描出的範圍碰到 " +
          f.inside.length +
          " 個分區：" +
          names(f.inside, esc) +
          "。跨分區的基地要分開計算，請先確認界線。</p>"
        : f.inside.length
          ? ""
          : "<p>這個點在道路或未劃分區的地方，以下是旁邊的分區。</p>") +
      one
        .slice(0, 3)
        .map(function (item) {
          return zoneText(view.code, item, esc, view.link);
        })
        .join("") +
      '<p class="sbx-note">分區來自台北市政府公開的使用分區圖（' +
      view.date +
      " 更新）。之後變更過的看不出來，正式認定以分區證明為準。</p>"
    );
  }
  function plansHtml(view) {
    var esc = view.esc,
      f = view.found,
      all = f.inside.concat(f.near),
      total = TOWNS[68000010].plans.length;
    if (!all.length)
      return (
        "<p>這個點不在本站收錄的 " +
        total +
        " 份細部計畫範圍內，所以沒有數字可以給。請先" +
        view.link +
        "查，再輸入「建蔽率 60% 容積率 200%」這樣的句子。</p>"
      );
    var edge = f.inside.length === 1 && !f.near.length && f.inside[0].metres < view.near;
    return (
      "<p>" +
      (all.length > 1
        ? "這個位置靠近範圍線，可能屬於下面 " + all.length + " 份計畫其中一份。"
        : !f.inside.length
          ? "這個位置在範圍線外不到 " + view.near + " 公尺，可能屬於下面這份計畫。"
          : "這個位置在下面這份細部計畫裡" + (edge ? "，但離範圍線不到 " + view.near + " 公尺，請再確認。" : "。")) +
      "還要" +
      view.link +
      "確認是哪個分區，再按數字試算。</p>" +
      all
        .map(function (item) {
          return planHtml(planOf(item.name), esc, true);
        })
        .join("") +
      '<p class="sbx-note">範圍依公告計畫書的示意圖描繪，不是地籍線；正式認定以市府核發的分區證明為準。</p>'
    );
  }
  function listHtml(view) {
    var esc = view.esc,
      town = TOWNS[view.code];
    return town
      ? "<p>" +
          esc(view.label) +
          "收錄了 " +
          town.plans.length +
          " 份細部計畫。同樣叫住宅區，上限也不同，所以要先在地圖上點出這塊地，本站會判斷屬於哪一份。</p>" +
          town.plans
            .map(function (plan) {
              return planHtml(plan, esc);
            })
            .join("") +
          '<p class="sbx-note">' +
          town.checked +
          " 逐份讀原文抄錄。</p>"
      : "<p>本站沒有收錄" +
          (view.label ? "「" + esc(view.label) + "」" : "這個地方") +
          "的分區數字。請先" +
          view.link +
          "查，再輸入「建蔽率 60% 容積率 200%」這樣的句子。</p>";
  }
  /* view：{ code, label, link, now, isDefault, esc, state, found, date, near, rough }。
     state：none＝還沒有可以比對的位置或範圍檔；loading／failed／ready＝範圍檔的狀態。 */
  function html(view) {
    var esc = view.esc,
      rule = CITIES[city(view.code)],
      ready = view.state === "ready",
      body = "";
    if (view.rough && fileOf(view.code)) body += "<p>目前只找到路，還不能判斷分區。請在地圖上點出這塊地。</p>";
    if (view.state === "loading") body += '<p class="sbx-status">正在讀取分區範圍…</p>';
    if (view.state === "failed") body += '<p class="sbx-warn">分區範圍讀不到，請改到官方圖台查。</p>';
    if (rule) {
      if (ready) body += zonesHtml(view);
      else if (!fileOf(view.code))
        body += "<p>本站沒有" + esc(rule.name) + "的分區範圍，請先" + view.link + "確認分區，再按下面的數字試算。</p>";
      else if (view.state === "none" && !view.rough) body += "<p>在地圖上點出這塊地，本站會查它的使用分區。</p>";
      body += cityTable(rule, esc, !fileOf(view.code));
    } else if (ready) body += plansHtml(view);
    else if (view.state !== "loading") body += listHtml(view);
    return (
      '<h2 class="sbx-h3">容積率與建蔽率</h2>' +
      body +
      '<p class="sbx-note">試算目前用' +
      esc(view.now) +
      (view.isDefault ? "，這是預設值，不是這塊地的資料。" : "。") +
      "</p>"
    );
  }
  /* 地點卡片上的一列：[欄名, 內容 HTML]；沒有可說的就回傳 null。 */
  function brief(view) {
    var esc = view.esc,
      label = CITIES[city(view.code)] ? "使用分區" : "細部計畫";
    if (!fileOf(view.code)) return null;
    if (view.rough) return [label, "點出位置後判斷"];
    if (view.state === "loading") return [label, "查詢中…"];
    if (view.state !== "ready") return view.state === "failed" ? [label, "取不到"] : null;
    var f = view.found;
    if (label === "細部計畫") {
      var all = f.inside.concat(f.near).map(function (n) {
        return esc(planOf(n.name).name);
      });
      return [
        label,
        all.length ? all.join("<br>或 ") + (all.length > 1 ? "<small>靠近範圍線</small>" : "") : "不在收錄範圍",
      ];
    }
    var item = f.inside[0] || f.near[0],
      z = item && limitOf(view.code, item.name);
    return [
      label,
      !item
        ? "不在分區範圍"
        : (f.inside.length ? "" : "旁邊是") +
          esc(item.name) +
          (f.inside.length > 1 ? " 等 " + f.inside.length + " 種" : "") +
          (z ? "<small>建蔽率 " + z[1] + "%、容積率 " + z[2] + "%" + (z[3] ? "，有附帶條件" : "") + "</small>" : ""),
    ];
  }
  var api = { TOWNS: TOWNS, CITIES: CITIES, fileOf: fileOf, city: city, locate: locate, html: html, brief: brief };
  root.LandZoning = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
