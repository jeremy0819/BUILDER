/* 法規條件是「已確認」還是「待確認」。
   只有使用者自己對過文件、填了文件種類和日期，才算已確認；數字一改就回到待確認。本站不查證，也不會自動確認。
   狀態存成候選證據（evidence-ledger.js），verification_status 一律是 unverified，不另設第二套來源紀錄。
   這裡只整理狀態與文字，不算任何開發數字。 */
(function (root) {
  "use strict";
  var ZONE = "使用分區",
    ROUTE = "劃定方式";
  var DOCS = [
    "土地使用分區證明書",
    "都市計畫書或土管要點",
    "土地登記謄本",
    "主管機關公告或核准函",
    "建築師或測量技師簽證文件",
    "其他官方文件",
  ];
  // volume：會影響允建容積、共同負擔比、投報率。extra：有填才列。doc：通常看哪一份文件。
  var ITEMS = [
    { k: ZONE, label: "使用分區", doc: 0, volume: true },
    { k: "基地面積", label: "基地面積", unit: " ㎡", doc: 2, volume: true },
    { k: "容積率", label: "法定容積率", unit: "%", doc: 1, volume: true },
    { k: "建蔽率", label: "建蔽率", unit: "%", doc: 1, volume: true },
    { k: "獎勵率", label: "容積獎勵", unit: "%", doc: 3, volume: true },
    { k: "容積移轉", label: "容積移轉", unit: " ㎡", doc: 3, volume: true, extra: true },
    { k: "人行廣場", label: "退縮／人行廣場", unit: " ㎡", doc: 1, volume: true, extra: true },
    { k: ROUTE, label: "劃定方式", doc: 3 },
  ];
  var CARRIED = "帶入：",
    TYPED = "使用者填寫，未附來源";

  function blank(v) {
    return v === "" || v === null || v === undefined;
  }
  function same(a, b) {
    return !blank(a) && !blank(b) && (String(a) === String(b) || Number(a) === Number(b));
  }
  function day(text) {
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && !isNaN(Date.parse(text + "T00:00:00Z"));
  }
  /* ctx：form＝目前輸入；unset＝還是預設值的欄位；sample＝其中屬於範例數字的；
     zone＝{name, from}；route＝{label, unset}；from／ok＝每個欄位的出處與確認紀錄，都綁著當時的值；
     moved＝換地點之前填的值。 */
  function valueOf(item, ctx) {
    if (item.k === ZONE) return (ctx.zone && ctx.zone.name) || "";
    if (item.k === ROUTE) return (ctx.route && ctx.route.label) || "";
    return ctx.form[item.k];
  }
  function why(item, value, ctx) {
    var k = item.k,
      from = k === ZONE ? ctx.zone && ctx.zone.name && ctx.zone.from && { value: value, text: ctx.zone.from } : ctx.from[k];
    if (blank(value)) return k === ZONE ? "還不知道。在地圖點出基地，或看土地使用分區證明書" : "還沒填";
    if (from && same(from.value, value))
      return k === ZONE ? "讀自" + from.text + "，地圖不能當證明" : "從「" + from.text + "」帶入，還沒對過這塊地的文件";
    if (ctx.moved && same(ctx.moved[k], value)) return "換地點前填的，這塊地要重新確認";
    if (k === ROUTE) return ctx.route.unset ? "預設值，要看主管機關有沒有公告" : "你選的，還沒對過公告";
    if (ctx.sample.indexOf(k) >= 0) return "範例數字，不是這塊地的資料";
    if (ctx.unset.indexOf(k) >= 0) return "預設值，不是這塊地的資料";
    return TYPED;
  }
  function rows(ctx) {
    return ITEMS.filter(function (item) {
      return !item.extra || Number(ctx.form[item.k]) > 0;
    }).map(function (item) {
      var value = valueOf(item, ctx),
        ok = ctx.ok[item.k],
        sure = !!ok && same(ok.value, value);
      return {
        k: item.k,
        label: item.label,
        value: value,
        text: blank(value) ? "" : (item.unit ? Number(value).toLocaleString("zh-TW") : String(value)) + (item.unit || ""),
        volume: !!item.volume,
        ok: sure,
        doc: DOCS[item.doc],
        why: sure ? "對過" + ok.doc + "，文件日期 " + ok.date : why(item, value, ctx),
      };
    });
  }
  function pending(list, volumeOnly) {
    return list.filter(function (r) {
      return !r.ok && (!volumeOnly || r.volume);
    });
  }
  function title(list) {
    var n = pending(list).length;
    return n ? "法規條件：" + n + " 項待確認" : "法規條件：全部已確認";
  }
  /* 標為已確認前先檢查：要有值、文件種類、不在未來的日期。回傳錯誤文字，沒問題是空字串。 */
  function problem(value, doc, date, today) {
    if (blank(value)) return "還沒有內容，填好才能確認。";
    if (DOCS.indexOf(doc) < 0) return "請選你對過哪一種文件。";
    if (!day(date)) return "請填文件上的日期。";
    if (date > today) return "文件日期不能在今天之後。";
    return "";
  }

  // ── 存檔：每個欄位只在狀態變了才多記一筆，讀回時以最後一筆為準 ──
  // 使用者在「案件總覽」另外登錄的證據不是這裡寫的，不拿來改變狀態。
  function ours(f) {
    var label = f.source.label;
    return f.evidence_type === "observed"
      ? DOCS.indexOf(label) >= 0
      : f.evidence_type === "assumed" && (label === TYPED || label.indexOf(CARRIED) === 0);
  }
  function last(facts) {
    var out = {};
    facts.forEach(function (f) {
      if (f.subject.kind === "case" && ours(f)) out[f.field] = f;
    });
    return out;
  }
  function wanted(row, item, ctx) {
    var ok = ctx.ok[item.k];
    if (row.ok) return { value: row.value, evidence_type: "observed", source: ok.doc, observed_at: ok.date };
    if (blank(row.value) || (item.k === ROUTE ? ctx.route.unset : ctx.unset.indexOf(item.k) >= 0)) return null;
    var from = item.k === ZONE ? { value: row.value, text: ctx.zone.from } : ctx.from[item.k];
    return {
      value: row.value,
      evidence_type: "assumed",
      source: from && from.text && same(from.value, row.value) ? (CARRIED + from.text).slice(0, 160) : TYPED,
      observed_at: null,
    };
  }
  function write(rec, ctx, makeId, now) {
    var ledger = root.EvidenceLedger,
      old = last(ledger.list(rec)),
      list = rows(ctx);
    ITEMS.forEach(function (item) {
      var row = list.filter(function (r) {
          return r.k === item.k;
        })[0],
        want = row && wanted(row, item, ctx),
        had = old[item.label];
      if (!want) return;
      if (!had && !row.ok && item.k === ROUTE) return; // 選了什麼方式，案件本身就有
      if (
        had &&
        same(had.value, want.value) &&
        had.evidence_type === want.evidence_type &&
        had.source.label === want.source &&
        had.observed_at === want.observed_at
      )
        return;
      rec = ledger.append(
        rec,
        ledger.caseFact(rec, Object.assign({ field: item.label, confidence: "unknown" }, want), makeId(), now),
      );
    });
    return rec;
  }
  /* 從案件讀回：確認紀錄、數字出處、分區，以及案件本來沒存的建蔽率。紀錄壞掉時當成全部待確認。 */
  function read(rec) {
    var out = { ok: {}, from: {}, zone: null, cover: null },
      facts;
    try {
      facts = last(root.EvidenceLedger.list(rec));
    } catch (e) {
      console.warn("rule-status: evidence unreadable", e.message);
      return out;
    }
    ITEMS.forEach(function (item) {
      var f = facts[item.label];
      if (!f) return;
      var sure = f.evidence_type === "observed",
        from = !sure && f.source.label !== TYPED ? f.source.label.slice(CARRIED.length) : "";
      if (sure) out.ok[item.k] = { value: f.value, doc: f.source.label, date: f.observed_at };
      if (from) out.from[item.k] = { value: f.value, text: from };
      if (item.k === ZONE) out.zone = { name: String(f.value), from: from };
      if (item.k === "建蔽率" && Number(f.value) > 0) out.cover = Number(f.value);
    });
    return out;
  }
  /* 已儲存案件的狀態，給會議摘要和案件總覽用。 */
  function of(rec) {
    var bus = root.CaseBus,
      stored = read(rec),
      form = Object.assign({}, bus.formOf(rec)),
      unset = (rec.defaults || []).slice(),
      rule = root.ConsentRules.rule(rec.engine.case_type, (rec.snap || {}).consent_route, rec.engine.mode);
    if (stored.cover) form.建蔽率 = stored.cover;
    return rows({
      form: form,
      unset: unset,
      sample: [],
      zone: stored.zone,
      route: { label: rule.label, unset: isDefaultRoute(rule) },
      from: stored.from,
      ok: stored.ok,
    });
  }
  function isDefaultRoute(rule) {
    return rule.id === root.ConsentRules.data.default_route;
  }

  // ── 畫面 ──
  function form(row, esc, today) {
    return (
      '<form class="rule-form" data-rule-form="' +
      esc(row.k) +
      '">' +
      (row.k === ZONE
        ? '<label>文件上寫的分區<input name="value" type="text" maxlength="60" autocomplete="off" value="' + esc(row.value) + '"></label>'
        : "<p>文件上寫的是 <b>" + esc(row.text) + "</b> 才按確認。不一樣的話，先改上面的欄位。</p>") +
      '<label>對過的文件<select name="doc">' +
      DOCS.map(function (d) {
        return "<option" + (d === row.doc ? " selected" : "") + ">" + esc(d) + "</option>";
      }).join("") +
      '</select></label><label>文件日期<input name="date" type="date" max="' +
      esc(today) +
      '"></label><p class="rule-err" role="alert"></p>' +
      '<div class="sbx-btns"><button type="submit" class="sbx-btn">確認</button>' +
      '<button type="button" class="sbx-btn" data-rule-cancel>取消</button></div></form>'
    );
  }
  function html(list, openKey, esc, today) {
    return (
      '<h3 class="sbx-h3">' +
      title(list) +
      '</h3><p class="sbx-note">「已確認」是你自己對過文件後標的，本站沒有查證。數字改了會回到待確認。</p><ul class="rule-list">' +
      list
        .map(function (r) {
          var act = r.ok
            ? '<button type="button" class="link" data-rule-undo="' + esc(r.k) + '" aria-label="取消確認' + esc(r.label) + '">取消確認</button>'
            : blank(r.value) && r.k !== ZONE
              ? ""
              : '<button type="button" class="link" data-rule-open="' +
                esc(r.k) +
                '" aria-expanded="' +
                (openKey === r.k) +
                '" aria-label="' +
                esc(r.label) +
                '，我對過文件了">我對過文件了</button>';
          return (
            '<li data-rule="' +
            esc(r.k) +
            '" data-ok="' +
            r.ok +
            '"><div class="rule-row"><span class="rule-name">' +
            esc(r.label) +
            (r.text ? " <b>" + esc(r.text) + "</b>" : "") +
            '</span><span class="rule-tag">' +
            (r.ok ? "已確認" : "待確認") +
            '</span></div><div class="rule-row"><small>' +
            esc(r.why) +
            "</small>" +
            act +
            "</div>" +
            (openKey === r.k ? form(r, esc, today) : "") +
            "</li>"
          );
        })
        .join("") +
      "</ul>"
    );
  }
  root.RuleStatus = {
    ITEMS: ITEMS,
    DOCS: DOCS,
    ZONE: ZONE,
    rows: rows,
    pending: pending,
    title: title,
    problem: problem,
    write: write,
    read: read,
    of: of,
    isDefaultRoute: isDefaultRoute,
    html: html,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = root.RuleStatus;
})(typeof self !== "undefined" ? self : this);
