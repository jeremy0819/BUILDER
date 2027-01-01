/* 風險演練：題材取自《整合人》，數字由 Core 回答。
   事件牌、抽牌、重算、差額都在 core/redcf/risk_drill.py；這裡只出題、記錄選擇、呈現結果。 */
(function () {
  "use strict";
  var host = document.getElementById("drill");
  var esc = window.HomeDesk.esc,
    num = window.HomeDesk.num,
    pct = window.HomeDesk.pct;

  var game = null; // { seed, stages, events, steps, size }；null＝還沒開始
  var request = 0; // 只畫最後一次請求的結果

  // ── 文字 ───────────────────────────────────────────────
  function points(delta) {
    var text = Math.abs(delta * 100).toFixed(1);
    if (text === "0.0") return "不變";
    return (delta > 0 ? "+" : "−") + text + " 個百分點";
  }
  function button(id, text, main) {
    return '<button type="button" class="' + (main ? "sbx-go" : "sbx-btn") + '" id="' + id + '">' + text + "</button>";
  }
  function note(text) {
    return '<p class="sbx-note">' + text + "</p>";
  }
  function heading() {
    return '<h3 class="sbx-h2" id="drill-title" tabindex="-1">風險演練</h3>';
  }

  // ── 流程 ───────────────────────────────────────────────
  function start(seed) {
    var mine = ++request;
    host.innerHTML = heading() + '<p class="sbx-status">Core 抽牌中…</p>';
    return window.HomeCore.whenReady()
      .then(function (core) {
        return core.drillDeck(seed);
      })
      .then(function (got) {
        if (mine !== request) return;
        var events = got.drawn.map(function (id) {
          return got.deck.events.find(function (event) {
            return event.id === id;
          });
        });
        game = { seed: seed, stages: got.deck.stages, events: events, steps: [], size: events[0].size };
        render(true);
      })
      .catch(unavailable(mine));
  }
  function choose(responseId) {
    var event = game.events[game.steps.length];
    game.steps.push({ event: event.id, size: game.size, response: responseId });
    var next = game.events[game.steps.length];
    game.size = next ? next.size : undefined;
    render(true);
  }
  function render(moveFocus) {
    var done = game.steps.length === game.events.length;
    return (done ? renderSummary() : renderEvent()).then(function (drawn) {
      if (drawn && moveFocus) document.getElementById("drill-title").focus();
    });
  }
  function unavailable(mine) {
    return function () {
      if (mine !== request) return;
      game = null;
      host.innerHTML =
        heading() +
        '<p class="sbx-warn">計算核心目前無法使用，演練不能開始。</p>' +
        '<div class="sbx-btns">' +
        button("drill-start", "再試一次") +
        "</div>";
      bindStart();
    };
  }
  function play(steps) {
    return window.HomeCore.whenReady()
      .then(function (core) {
        return core.drill(window.HomeWork.engine(), steps);
      })
      .then(function (got) {
        return got.drill;
      });
  }

  // ── 開場 ───────────────────────────────────────────────
  function renderIntro() {
    host.innerHTML =
      heading() +
      note("從整合到銷售共五關，每關抽一個風險，你選對策，Core 用你現在的條件重算。") +
      '<div class="sbx-btns">' +
      button("drill-start", "開始演練") +
      "</div>";
    bindStart();
  }
  function rate() {
    var f = window.HomeWork.form();
    return window.CaseBus.returnLabel(f.mode, f.土地成本, f.地主分配比例);
  }
  function bindStart() {
    document.getElementById("drill-start").addEventListener("click", function () {
      start(Date.now());
    });
  }

  // ── 每一關 ─────────────────────────────────────────────
  function renderEvent() {
    var mine = ++request,
      event = game.events[game.steps.length];
    var runs = event.responses.map(function (response) {
      return play(game.steps.concat({ event: event.id, size: game.size, response: response.id }));
    });
    return Promise.all(runs)
      .then(function (results) {
        if (mine !== request) return false;
        var steps = results[0].steps,
          current = steps[steps.length - 1];
        var before = steps.length > 1 ? steps[steps.length - 2].after : results[0].base;
        host.innerHTML =
          heading() +
          path(game.steps.length) +
          '<h4 class="drill-event">' +
          esc(event.title) +
          "</h4>" +
          '<p class="drill-why">' +
          esc(event.why) +
          "</p>" +
          sizeField(event) +
          '<p class="drill-now">目前' +
          rate() +
          " <b>" +
          pct(before.return_rate) +
          "</b></p>" +
          (before.remaining_floor_area < 0 ? overBase(before) : "") +
          limits(event, current) +
          '<div class="drill-choices">' +
          event.responses
            .map(function (response, i) {
              return choice(response, last(results[i].steps), current.modelled && current.moved, before);
            })
            .join("") +
          "</div>";
        bindEvent();
        return true;
      })
      .catch(unavailable(mine));
  }
  function last(list) {
    return list[list.length - 1];
  }
  function path(at) {
    return (
      '<ol class="drill-path" aria-label="演練進度">' +
      game.stages
        .map(function (stage, i) {
          var state = i < at ? "done" : i === at ? "now" : "next";
          return (
            '<li data-state="' + state + '"' + (i === at ? ' aria-current="step"' : "") + ">" + esc(stage) + "</li>"
          );
        })
        .join("") +
      "</ol>"
    );
  }
  function sizeField(event) {
    if (event.size == null) return "";
    return (
      '<label class="drill-size">假設' +
      esc(event.size_label) +
      '<input id="drill-size" type="number" inputmode="decimal" min="0" max="' +
      event.max +
      '" step="' +
      (event.step || 1) +
      '" value="' +
      game.size +
      '">' +
      esc(event.unit) +
      "</label>" +
      '<p class="sbx-note" id="drill-size-note">幅度可以改。它和對策的代價都是演練假設，不是發生機率。</p>'
    );
  }
  function limits(event, step) {
    if (!step.modelled) return '<p class="sbx-warn">' + esc(event.unmodelled) + "</p>";
    if (!step.moved && game.size > 0) {
      return '<p class="sbx-warn">你的案件沒有填到這個項目，所以 Core 算不出差別。這不代表沒有風險。</p>';
    }
    return "";
  }
  // 一開始就超出容積的設計，每個對策都會寫超出，看不出差別；改成在上面提醒一次。
  function overBase(before) {
    return (
      '<p class="sbx-warn">你的設計已經超出允建容積 ' +
      num(-before.remaining_floor_area) +
      " ㎡，先改樓層，演練的數字才有意義。</p>" +
      '<div class="sbx-btns">' +
      button("drill-fit", "找容積用滿的樓層數") +
      "</div>"
    );
  }
  function choice(response, step, hasNumber, before) {
    var over = step.after.remaining_floor_area < Math.min(0, before.remaining_floor_area);
    return (
      '<button type="button" class="drill-choice" data-response="' +
      esc(response.id) +
      '">' +
      "<b>" +
      esc(response.label) +
      "</b>" +
      (response.assume ? "<span>" + esc(response.assume) + "</span>" : "") +
      (hasNumber
        ? "<strong>投報率 " +
          pct(step.after.return_rate) +
          "<small>" +
          points(step.after_delta.return_rate) +
          "</small></strong>"
        : "") +
      (over ? '<span class="neg">容積超出 ' + num(Math.abs(step.after.remaining_floor_area)) + " ㎡</span>" : "") +
      (response.unmodelled ? "<span>沒算進去的代價：" + esc(response.unmodelled) + "</span>" : "") +
      "</button>"
    );
  }
  function bindEvent() {
    host.querySelectorAll("[data-response]").forEach(function (b) {
      b.addEventListener("click", function () {
        // 重算要一點時間，先鎖住，連點兩下才不會一次跳過兩關。
        host.querySelectorAll("[data-response]").forEach(function (x) {
          x.disabled = true;
        });
        choose(b.getAttribute("data-response"));
      });
    });
    var fit = document.getElementById("drill-fit");
    if (fit)
      fit.addEventListener("click", function () {
        fit.disabled = true;
        window.LandDesk.fitFloors(); // 樓層改好會觸發 home-result，同一局自動重算
      });
    var size = document.getElementById("drill-size");
    if (!size) return;
    size.addEventListener("change", function () {
      if (size.value === "" || !size.checkValidity()) {
        size.setAttribute("aria-invalid", "true");
        document.getElementById("drill-size-note").textContent = "請填 0 到 " + size.max + "，間隔 " + size.step + "。下面還是改之前的結果。";
        return;
      }
      game.size = Number(size.value);
      render(false);
    });
  }

  // ── 結果 ───────────────────────────────────────────────
  function renderSummary() {
    var mine = ++request;
    return play(game.steps)
      .then(function (result) {
        if (mine !== request) return false;
        host.innerHTML =
          heading() +
          path(game.stages.length) +
          totals(result) +
          ledger(result) +
          worst(result) +
          todos() +
          note("各關的差額會受順序影響，只能看大概。整合拖長的時間成本不在 Core 裡，所以沒有算進去。") +
          '<div class="sbx-btns">' +
          button("drill-again", "同樣的風險再來一次") +
          button("drill-new", "換一組風險") +
          "</div>" +
          '<p class="sbx-note"><a href="os-simulator.html">想練習跟地主談：開啟《整合人》沙盤</a></p>';
        document.getElementById("drill-again").addEventListener("click", function () {
          start(game.seed);
        });
        document.getElementById("drill-new").addEventListener("click", function () {
          start(Date.now());
        });
        return true;
      })
      .catch(unavailable(mine));
  }
  function totals(result) {
    var row = function (label, key) {
      return (
        '<tr><th scope="row">' +
        label +
        "</th><td>" +
        pct(result.base[key]) +
        "</td><td>" +
        pct(result.final[key]) +
        "</td></tr>"
      );
    };
    return (
      '<table class="sbx-table"><caption>五關走完之後</caption><thead><tr><th scope="col">Core 結果</th>' +
      '<th scope="col">開始</th><th scope="col">結束</th></tr></thead><tbody>' +
      row(rate(), "return_rate") +
      row("共同負擔比", "shared_cost_ratio") +
      "</tbody></table>"
    );
  }
  function ledger(result) {
    return (
      '<table class="sbx-table"><thead><tr><th scope="col">風險與對策</th><th scope="col">投報率</th></tr></thead><tbody>' +
      result.steps
        .map(function (step, i) {
          var event = game.events[i],
            response = picked(i);
          return (
            '<tr><th scope="row">' +
            esc(event.title) +
            "<small>" +
            esc(response.label) +
            "</small></th><td>" +
            (step.modelled && step.moved ? points(step.after_delta.return_rate).replace(" 個百分點", "") : "算不出來") +
            "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table>"
    );
  }
  function picked(i) {
    return game.events[i].responses.find(function (response) {
      return response.id === game.steps[i].response;
    });
  }
  function worst(result) {
    if (!result.worst) return "";
    var event = game.events.find(function (e) {
      return e.id === result.worst;
    });
    return "<p>這一局傷害最大的是「" + esc(event.title) + "」。</p>";
  }
  function todos() {
    var list = game.steps
      .map(function (_, i) {
        return picked(i).todo;
      })
      .filter(Boolean);
    if (!list.length) return "";
    return (
      '<h4 class="drill-event">你選的對策，要做這些事</h4><ul class="todo">' +
      list
        .map(function (text) {
          return "<li>" + esc(text) + "</li>";
        })
        .join("") +
      "</ul>"
    );
  }

  // 條件改了，就用新條件重算同一局。
  document.addEventListener("home-result", function () {
    if (game) render(false);
  });

  window.HomeDrill = {
    start: function () {
      host.scrollIntoView({ block: "start", behavior: window.HomeDesk.glide() });
      return start(Date.now());
    },
  };
  renderIntro();
})();
