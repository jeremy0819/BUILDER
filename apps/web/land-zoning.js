/* 各行政區細部計畫的建蔽率與容積率上限，逐份抄自主管機關公告的「土地使用分區管制要點」。
   只收已經讀過原文的計畫；沒收錄就說沒有，不拿別區的數字代替。
   這裡沒有計畫範圍線，所以不能替使用者判斷某塊地屬於哪一份，只列出來讓使用者對照官方圖台。 */
(function (root) {
  "use strict";
  var TYCG = "https://urplanning.tycg.gov.tw/tycgfiles/Plans/Final/";
  // zones：[分區名稱, 建蔽率 %, 容積率 %]
  var TOWNS = {
    68000010: {
      checked: "2026-12-26",
      plans: [
        {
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
          name: "多功能藝文園區",
          date: "2022-09-30",
          url: TYCG + "PF000005000441.pdf",
          zones: [["商業區", 60, 350]],
          note: "住宅使用不得超過總樓地板面積的一半。",
        },
        {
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
      ],
    },
  };

  function planHtml(plan, esc) {
    return (
      '<details class="sbx-more"><summary>' +
      esc(plan.name) +
      '</summary><div class="chips col">' +
      plan.zones
        .map(function (z) {
          var words = "建蔽率 " + z[1] + "% 容積率 " + z[2] + "%";
          return '<button type="button" data-ask="' + words + '">' + esc(z[0]) + "：" + words + "</button>";
        })
        .join("") +
      '</div><p class="sbx-note">' +
      (plan.note ? esc(plan.note) : "") +
      plan.date +
      ' 公告，<a href="' +
      esc(plan.url) +
      '" target="_blank" rel="noopener noreferrer">看原文 ↗</a></p></details>'
    );
  }
  /* view：{ code, label, link, now, isDefault, esc }。回傳對話框要顯示的段落。 */
  function html(view) {
    var esc = view.esc,
      town = TOWNS[view.code];
    return (
      '<h2 class="sbx-h3">容積率與建蔽率</h2>' +
      (town
        ? "<p>" +
          esc(view.label) +
          "收錄了 " +
          town.plans.length +
          " 份細部計畫。同樣叫住宅區，上限也不同，所以要先" +
          view.link +
          "確認這塊地屬於哪一份、哪個分區，再按下面的數字試算。</p>" +
          town.plans
            .map(function (plan) {
              return planHtml(plan, esc);
            })
            .join("") +
          '<p class="sbx-note">' +
          town.checked +
          " 逐份讀原文抄錄。這一區可能還有沒收錄的計畫。</p>"
        : "<p>本站沒有收錄" +
          (view.label ? "「" + esc(view.label) + "」" : "這個地方") +
          "的分區數字。請先" +
          view.link +
          "查，再輸入「建蔽率 60% 容積率 200%」這樣的句子。</p>") +
      '<p class="sbx-note">試算目前用' +
      esc(view.now) +
      (view.isDefault ? "，這是預設值，不是這塊地的資料。" : "。") +
      "</p>"
    );
  }
  var api = { TOWNS: TOWNS, html: html };
  root.LandZoning = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
