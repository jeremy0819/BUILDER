/* 對話框的解析器：把一句話拆成「去哪裡、看什麼圖、改哪個條件、問哪個數字」。
   規則式比對，不是語言模型：看不懂就說看不懂，不猜、不編答案。
   本檔不計算任何開發結果；條件只轉成表單欄位，數字一律由 Core 回答。 */
(function (root) {
  "use strict";
  var FAQ = root.LandFaq || require("./land-faq.js");
  var PING_SQM = 400 / 121; // 1 坪的法定換算，只用來把使用者輸入的面積改成表單的單位

  var TOPICS = [
    ["credit", /房貸|貸款|利率|成數|央行|升息|信用管制|限貸/],
    ["supply", /供給|建照|開工|使照|交屋/],
    ["renew", /老屋|老宅|屋齡|延壽|補助|電梯/],
    ["household", /家戶|人口|一人戶|單身|戶量/],
    ["trend", /趨勢|產品走向|小宅|區域與產品/],
    ["paths", /更新路徑|哪條路|危老|都更|都市更新/],
    ["news", /動態|新聞|消息/],
  ];
  var METRICS = [
    ["remaining_floor_area", /容積餘量|超出容積|超過容積|餘量/],
    ["allow_floor_area", /允建容積|允建|能蓋多少|可以蓋多少|蓋多大/],
    ["saleable_area", /銷售坪數|可售面積|可售/],
    ["total_sales", /總銷/],
    ["shared_cost_ratio", /共同負擔比?|共負比?/],
    ["return_rate", /投報率?|報酬率?|划算|賺不賺|會?不?會?[賺賠]錢?/],
    ["owner_return_value", /地主分回|分回/],
    ["verdict", /判定|可不可行|可行嗎|可以做嗎|能不能做|值不值得|決策/],
  ];
  var ACTIONS = [
    ["disaster", /防災(?:都更|專案|型都更|型)?/],
    [
      "consent",
      /[一1兩2三3幾][戶人](?:還)?(?:不|沒)(?:肯|願意?)?同意|\d+(?:成|%).{0,4}同意|同意(?:門檻|比率|比例|戶數)?(?:至少|最少)?(?:要|需要)?(?:幾|多少)戶|(?:要|需要|至少|最少)?(?:幾|多少)戶(?:才)?(?:要|能)?同意|同意(?:門檻|比率|比例|戶數)/,
    ],
    ["market", /市況(?:模擬)?|(?:房市|市場)(?:模擬|情境)|庫存(?:量|月數)?|餘屋|賣得掉|好賣|去化(?:量|速度|時間)?(?:多久|多少)?/],
    ["fit", /容積(?:用滿|用足|蓋滿)(?:的?樓層數?)?|(?:可以|能|最多|要)蓋幾[層樓]|幾層樓?/],
    ["zoning", /[住商][一二三四五](?![樓層戶])|容積率|建蔽率|土管要點|(?:使用)?分區(?:管制)?(?:是什麼|是哪[種個一])?|(?:什麼|哪[種個一])(?:使用)?分區|[甲乙丙丁](?:種)?建(?:築用)?地?|(?:相關)?法規/],
    ["summary", /策略(?:摘要|分析|儀表板|整理)?|摘要|總整理|分析|評估/],
    ["rank", /排行榜?|排名|最貴|最便宜|最高|最低|各區比較|比較/],
    ["save", /存成案件|儲存案件|存起來|存檔|儲存|建立案件/],
    ["cases", /我的案件|繼續案件|上次的案件/],
    ["new", /新案件|新增案件|重新開始/],
    ["demo", /示範街廓|練習/],
    ["home", /全台灣?|全國|整個台灣/],
    ["help", /怎麼用|可以問什麼|使用說明|^\?$/],
    ["drill", /風險(?:演練|模擬|遊戲)|抽風險|演練|有(?:什麼|哪些)風險|(?:最大|主要)的?風險|風險(?:是什麼|在哪裡?)/],
    ["sources", /官方系統|官方網站|去哪(裡)?查|謄本|實價登錄|實價查詢|使用分區|都市計畫/],
    ["calc", /試算|算算看|算一下|開發|模擬/],
  ];
  var OUTLOOK = new RegExp(
    "(?:未來|之後|以後|明年|後年|(?:[幾一二兩三四五六]|\\d+)\\s*年後)(?:[幾一二三]年)?的?(?:房價|行情|房市|市場)(?:會不會|會|還會)?(?:再|繼續)?(?:跌|漲|崩)?|" +
      "(?:房價|行情|房市)的?(?:未來|之後|以後|走勢|明年)|(?:房價|行情|房市)(?:會不會|會|還會)(?:再|繼續)?(?:跌|漲|崩)",
  );
  // 常被問、答案就在同意規則裡的問題。左邊是 consent_rules.json 的說明代號，文字不另寫一份。
  var LAWS = [
    ["danger", /危老.{0,8}(?:到期|期限|什麼時候|何時|截止|來得及)/],
    ["negotiated", /合建.{0,10}(?:全部|全體|所有|每個?|都).{0,8}同意/],
    ["withdraw", /同意書?.{0,8}(?:撤回|撤銷|反悔|取消)|(?:撤回|撤銷|反悔).{0,6}同意/],
    ["area", /(?:共有|兄弟|持分).{0,12}(?:幾戶|幾人|幾個人|幾票|怎麼算)/],
    ["exemption", /(?:9成|90%|十分之九).{0,10}(?:人數|幾戶|戶數)/],
    ["undesignated", /自(?:己|行|辦).{0,6}都更|都更.{0,8}(?:自己辦|自行|自辦)|劃定基準/],
  ];
  // 「給滿 50% 對嗎」是在問，不是要改條件。
  // 「會賺嗎」「可以做嗎」是拿這組條件問結果，條件要套用，所以排除。
  var ASKING = new RegExp(
    "對嗎|對不對|是嗎|是不是|合理嗎|正常嗎|夠嗎|[高低貴]嗎|太[高低多少貴](?:嗎|了)|可以送件|怎麼辦|(?:拿|賣|過|批)得[到掉過]嗎|" +
      "還要.{0,12}嗎|可以(?!做嗎).{0,12}嗎|會(?!不會|.{0,3}[賺賠划]).{0,12}嗎",
  );
  // 「不要危老」「房價不是 70 萬」：這裡的規則看不懂否定句，所以整句都不執行。「要不要」「是不是」是問句，不算。
  var NEGATED = new RegExp(
    "(?:^|[^要是需必用])(?:不要|不是|不用|不想|不考慮|不需要|不必|取消)|無須|無需|毋須|" +
      "(?:^|[，,。；;\\s]|請|千萬|先)別(?!墅)|別再?(?:改|開|查|設|用|把|動|清|套|算|看)|關掉|關閉|隱藏|移除",
  );
  // 面積前面寫的是這些東西時，講的不是基地面積。
  var OTHER_AREA = new RegExp(
    "(人行廣場|人行步道|廣場|退縮|地下室|標準層|每層|樓板|總?樓地板|陽台|梯廳|建築|建蔽|法定空地|空地|" +
      "每戶|一戶|室內|公設|店舖|店面|銷售|可售|車位|車道|機房|屋突)(?:面積)?[^\\d，,。；;]{0,4}$",
  );
  var ONE_HOME = /(?:我家|我們家|自己家|爸媽|家裡|公寓|大樓|華廈|透天|房子|房屋|權狀|住家)(?:(?!基地|土地|整塊)[^\d，,。；;]){0,6}$/;
  var ONE_HOME_AFTER = /^\s*的?(?:老|舊)?(?:公寓|房子|房屋|住家|華廈|透天)/;
  // 地名簡稱後面直接接這些詞，也算說完地名（「台南庫存」）。
  var SUBJECT =
    "新?成屋|中古|二手|預售|新案|建案|公寓|華廈|大樓|房價|房市|房子|房屋|行情|實價|市況|市場|庫存|去化|餘屋|成交|車位|未來|明年|後年|" +
    "都更|危老|合建|防災|容積|建蔽|分區|同意|土地|基地|公有|段籍|地震|液化|策略|分析|評估|風險|試算|法規|哪[個一]?區|各區";
  var FILLER = new RegExp(
    "要不要做?|是不是|我想要?|想要?|房子|房屋|一坪|每坪|請問?|幫我|給我|看一下|看看|顯示|打開|開啟|切換到?|告訴我|" +
      "帶我|查詢|查|移到|前往|去|到|在|附近|那邊|這裡|裡面|" +
      "有沒有|怎麼樣|如何|多少|什麼|情況|資訊|資料|圖層|地圖|的|了|" +
      "嗎|呢|吧|跟|和|與|及|並|再|也|看|有|" +
      "是",
    "g",
  );

  function digit(c) {
    return Number(c) || "一二三四五六七八九".indexOf(c === "兩" ? "二" : c) + 1;
  }
  function clean(text) {
    return String(text == null ? "" : text)
      .slice(0, 200)
      .replace(/[\uff01-\uff5e]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
      })
      .replace(/臺/g, "台")
      .replace(/(\d),(?=\d{3})/g, "$1")
      // 「兩成五」「一成半」是 25%、15%。先換掉，不然後面那個數字會不見。後面接單位的（五成三年）不算。
      .replace(/([一二兩三四五六七八九1-9])成([一二三四五六七八九半1-9])(?![\d.年個月週戶人坪層樓萬點倍])/g, function (_, a, b) {
        return digit(a) * 10 + (b === "半" ? 5 : digit(b)) + "%";
      })
      .replace(/([一二兩三四五六七八九])成/g, function (_, d) {
        return digit(d) + "成";
      })
      .replace(/\s+/g, " ")
      .trim();
  }
  function short(name) {
    return name.replace(/[鄉鎮市區縣]$/, "");
  }

  function townPlace(t) {
    return {
      kind: "town",
      code: t[0],
      county: t[1],
      town: t[2],
      name: t[1] + " " + t[2],
      lng: t[3],
      lat: t[4],
      bbox: t[5],
    };
  }
  function countyPlace(name, towns) {
    var box = towns.reduce(
      function (b, t) {
        return [Math.min(b[0], t[5][0]), Math.min(b[1], t[5][1]), Math.max(b[2], t[5][2]), Math.max(b[3], t[5][3])];
      },
      [180, 90, -180, -90],
    );
    return {
      kind: "county",
      county: name,
      town: null,
      name: name,
      lng: (box[0] + box[2]) / 2,
      lat: (box[1] + box[3]) / 2,
      bbox: box,
    };
  }

  /* 地名：縣市與鄉鎮市區全名先比，再比省略「區」的簡稱；同名的全部列出來讓使用者選。
     簡稱前後必須是語句邊界，免得「成功機率」被當成成功鎮。 */
  var EDGE = "$|[^\\u4e00-\\u9fff]|" + SUBJECT + "|" + FILLER.source;
  function cut(state, word, tail) {
    var m = new RegExp(
      "(^|[^\\u4e00-\\u9fff]|" + FILLER.source + ")" + word + "(?=" + (tail ? tail + "|" : "") + EDGE + ")",
    ).exec(state.text);
    if (!m) return false;
    state.text = state.text.slice(0, m.index) + m[1] + " " + state.text.slice(m.index + m[0].length);
    return true;
  }
  function places(state, gazetteer) {
    var counties = {},
      order = [];
    gazetteer.forEach(function (t) {
      if (!counties[t[1]]) {
        counties[t[1]] = [];
        order.push(t[1]);
      }
      counties[t[1]].push(t);
    });
    var whole = state.text;
    var hitCounties = order.filter(function (c) {
      return state.text.indexOf(c) >= 0;
    });
    hitCounties.forEach(function (c) {
      state.text = state.text.split(c).join(" ");
    });
    if (!hitCounties.length) {
      var before = state.text;
      hitCounties = order.filter(function (c) {
        var probe = { text: before },
          hit = cut(
            probe,
            short(c),
            counties[c]
              .map(function (t) {
                return short(t[2]).length > 1 ? short(t[2]) : t[2];
              })
              .join("|"),
          );
        if (hit) state.text = probe.text;
        return hit;
      });
    }
    var pool = hitCounties.length
      ? gazetteer.filter(function (t) {
          return hitCounties.indexOf(t[1]) >= 0;
        })
      : gazetteer;
    var full = pool.filter(function (t) {
      return state.text.indexOf(t[2]) >= 0;
    });
    // 「東區」也藏在「中東區域」這類字裡：較長的全名優先，被包住的不算。
    full = full.filter(function (t) {
      return !full.some(function (u) {
        return u[2] !== t[2] && u[2].indexOf(t[2]) >= 0;
      });
    });
    full.forEach(function (t) {
      state.text = state.text.split(t[2]).join(" ");
    });
    if (!full.length) {
      var rest = state.text;
      full = pool.filter(function (t) {
        return short(t[2]).length >= 2 && cut({ text: rest }, short(t[2]));
      });
      full.forEach(function (t) {
        cut(state, short(t[2]));
      });
    }
    if (full.length) return full.map(townPlace);
    if (hitCounties.length === 1) {
      var near = nearTown(whole.slice(whole.indexOf(hitCounties[0]) + hitCounties[0].length), pool);
      if (near) {
        state.text = state.text.replace(near.typed, " ");
        return [Object.assign(townPlace(near.town), { typed: near.typed })];
      }
    }
    return hitCounties.map(function (c) {
      return countyPlace(c, counties[c]);
    });
  }

  /* 門牌拆成 縣市、行政區、里、路。行政區在這個縣市裡只差一個字時改成正確的名稱，並記下改了什麼。
     里名不拿去查（地名服務查不到「區＋里＋路」），留著和找到的位置比對。 */
  // 使用者可能連人名一起打（「幫某某看他在某條路的房子」）；路名前面的話不是地址，不能跟著送去查。
  function onlyRoad(text, gazetteer) {
    var from = 0;
    gazetteer.forEach(function (t) {
      from = Math.max(from, text.indexOf(t[1]), text.indexOf(t[2]));
    });
    return text.slice(from).replace(/^.*[在到看的住找於](?=[\u4e00-\u9fff\d]{2,})/, "");
  }
  function locate(text, gazetteer) {
    var found = null;
    gazetteer.forEach(function (t) {
      var at = text.indexOf(t[1]);
      if (at < 0) return;
      if (!found || found.at > at) found = { at: at, county: t[1] };
    });
    var rest = found ? text.slice(found.at + found.county.length) : text;
    var pool = gazetteer.filter(function (t) {
      return !found || t[1] === found.county;
    });
    var hits = pool.filter(function (t) {
        return found ? rest.indexOf(t[2]) === 0 : rest.indexOf(t[2]) >= 0;
      }),
      typed = null;
    if (!hits.length && found) {
      var near = nearTown(rest, pool);
      if (near) {
        typed = near.typed;
        hits = [near.town];
      }
    }
    if (hits.length !== 1) return null;
    var town = hits[0],
      name = typed || town[2];
    rest = rest.slice(rest.indexOf(name) + name.length);
    var village = /^([\u4e00-\u9fff]{2,3}[里村])(?:\d+鄰)?(?=[\u4e00-\u9fff\d]+(?:路|街|大道))/.exec(rest);
    if (village) rest = rest.slice(village[0].length);
    var road = /^([\u4e00-\u9fff\d]+?(?:路|街|大道))(?:([一二三四五六七八九十\d]+)段)?/.exec(rest);
    return {
      place: townPlace(town),
      typed: typed,
      village: village ? village[1] : null,
      road: road ? road[1] + (road[2] ? section(road[2]) + "段" : "") : null,
      search: town[1] + town[2] + rest,
      address: town[1] + town[2] + (village ? village[1] : "") + rest,
    };
  }
  /* 縣市後面接的行政區名稱找不到時，同縣市裡只有一個「差一個字」的才更正；有兩個就不猜。 */
  function nearTown(rest, pool) {
    var typed = (/^\s*([\u4e00-\u9fff]{1,3}?[鄉鎮市區])/.exec(rest) || [])[1];
    if (!typed) return null;
    var near = pool.filter(function (t) {
      return short(t[2]).length > 1 && oneApart(t[2], typed);
    });
    return near.length === 1 ? { typed: typed, town: near[0] } : null;
  }
  function oneApart(a, b) {
    if (a.length !== b.length) return false;
    var differ = 0;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) differ++;
    return differ === 1;
  }
  function section(n) {
    return /^[1-9]$/.test(n) ? "一二三四五六七八九"[n - 1] : n;
  }

  function blank() {
    return {
      text: "",
      coord: null,
      address: null,
      where: null,
      places: [],
      layersOn: [],
      layersOff: [],
      clearLayers: false,
      params: {},
      changes: [],
      topics: [],
      metrics: [],
      actions: [],
      faq: [], // 固定問答的代號（land-faq.js）
      laws: [], // 直接引用條文說明就能回答的問題
      skipped: [], // 看懂了但沒有套用的數字
      hints: [], // 要請使用者換個說法的句子
      asking: false, // 問句：句子裡的數字不套用
      progress: false, // 說的是同意進度，不是總戶數
      negated: false,
      unknown: null,
    };
  }
  function squareMetres(v, unit) {
    return unit === "坪" ? Math.round(v * PING_SQM * 100) / 100 : unit === "公頃" ? v * 10000 : v;
  }
  function parse(input, gazetteer, sources) {
    var state = { text: clean(input) },
      out = Object.assign(blank(), { text: state.text });
    if (!state.text) return out;
    out.laws = LAWS.filter(function (l) {
      return l[1].test(out.text);
    }).map(function (l) {
      return l[0];
    });
    out.asking = ASKING.test(out.text);
    function take(re, use) {
      var m = re.exec(state.text);
      if (!m || use(m) === false) return false;
      state.text = state.text.slice(0, m.index) + " " + state.text.slice(m.index + m[0].length);
      return true;
    }
    var n = function (v) {
      return Number(v);
    };

    function share(a, b) {
      var sum = a + b;
      if (sum !== 10 && sum !== 100) return false;
      out.params.地主分配比例 = sum === 10 ? a * 10 : a;
      out.params.mode = "合建";
    }
    function splits() {
      // 「地主六建商四」「地主60建商40」「六四分」「五五分」。加起來要等於十或一百才收。
      take(/地主\s*([一二三四五六七八九]|\d{1,2})\s*(?:%|成)?[\s,，、比:]*建商\s*([一二三四五六七八九]|\d{1,2})(?!\d)\s*(?:%|成)?/, function (m) {
        return share(digit(m[1]), digit(m[2]));
      });
      take(/(?:地主)?([一二三四五六七八九])([一二三四五六七八九])分/, function (m) {
        return share(digit(m[1]), digit(m[2]));
      });
      // 「分配比例 6:4」照業界習慣，前面是地主。回答會寫出「地主分配比例 60%」，讀反了看得出來。
      take(/(?:分配(?:比例)?|合建(?:比例)?|地主(?:和|跟|與|比|:)?建商)[^\d]{0,4}(\d{1,2})\s*[:比]\s*(\d{1,2})(?!\d)/, function (m) {
        return share(n(m[1]), n(m[2]));
      });
      // 「地主分 6 成」「建商分 40%」說的是合建怎麼分。「地主分回」是結果，不是條件。
      take(/(地主|建商)(?:的)?(?:分配比例|分配|分到|可以分|分(?!回)|拿)[^\d]{0,3}([\d.]+)(?![\d.])(?:\s*(%|成)|(?!\s*[坪㎡平戶間個萬億元層樓]))/, function (m) {
        var v = n(m[2]) * (m[3] === "成" ? 10 : 1);
        if (!(v > 0 && v < 100)) return false;
        out.params.地主分配比例 = m[1] === "地主" ? v : Math.round((100 - v) * 100) / 100;
        out.params.mode = "合建";
      });
    }

    // 座標：先緯後經或先經後緯都收，但必須落在臺灣範圍。
    take(/(-?\d{2,3}\.\d+)\s*[, ]\s*(-?\d{2,3}\.\d+)/, function (m) {
      var a = n(m[1]),
        b = n(m[2]),
        lat = a < b ? a : b,
        lng = a < b ? b : a;
      if (lat < 21 || lat > 27 || lng < 117 || lng > 124) return false;
      out.coord = { lng: lng, lat: lat };
    });

    // 「地主分七成建商還有賺嗎」有問題也有條件：先把分配比例讀走，剩下的才當問題。
    splits();
    out.faq = FAQ.find(take).map(function (f) {
      return f.id;
    });

    // 條件：只搬成表單欄位（單位與首頁表單相同）。
    var DOWN = "下修|跌|降|減少?|少|掉|低|便宜",
      UP = "上修|漲|升|增加?|加|多|高|貴",
      isDown = function (word) {
        return new RegExp(DOWN).test(word);
      };
    var change = function (key) {
      return function (m) {
        out.changes.push({ key: key, percent: (isDown(m[2]) ? -1 : 1) * n(m[3]) * (/成/.test(m[4]) ? 10 : 1) });
      };
    };
    // 「打 9 折」「×0.9」「-10%」「+5 萬」「跌 5 萬」都是相對現在的房價，不能當成新的房價。
    var other = function (key) {
      return function (m) {
        if (m[2]) out.changes.push({ key: key, percent: Math.round((n(m[2]) * (n(m[2]) < 10 ? 10 : 1) - 100) * 10) / 10 });
        else if (m[3]) out.changes.push({ key: key, percent: Math.round((n(m[3]) * 100 - 100) * 10) / 10 });
        else if (m[4]) {
          var v = (m[4] === "+" ? 1 : -1) * n(m[5]);
          out.changes.push(m[6] === "%" ? { key: key, percent: v } : { key: key, amount: v });
        } else out.changes.push({ key: key, amount: (isDown(m[7]) ? -1 : 1) * n(m[8]) });
      };
    };
    // 「從 70 跌到 60」「80 降為 70」說的是新的數字；「70 降 10%」是先用 70，再看少一成。
    var fromTo = function (names, key) {
      take(
        new RegExp("(?:" + names + ")[^\\d]{0,4}[\\d.]+\\s*萬?元?\\s*(?:" + DOWN + "|" + UP + "|改|調整?|變)[^\\d]{0,2}(?:到|為|成|至)[^\\d]{0,2}([\\d.]+)\\s*(萬)?(元)?"),
        price(key),
      );
      // 「從 100 變 90」沒有「到」也是新的數字。後面是 % 或成的不算。
      take(
        new RegExp("(?:" + names + ")[^\\d]{0,4}[\\d.]+\\s*萬?元?\\s*(?:改|變|→|->)\\s*([\\d.]+)(?![\\d.]|\\s*(?:%|成))\\s*(萬)?(元)?"),
        price(key),
      );
      take(new RegExp("(" + names + ")[^\\d]{0,4}([\\d.]+)\\s*萬?元?\\s*(" + DOWN + "|" + UP + ")[^\\d]{0,2}([\\d.]+)\\s*(%|成)"), function (m) {
        out.params[key] = n(m[2]);
        out.changes.push({ key: key, percent: (isDown(m[3]) ? -1 : 1) * n(m[4]) * (m[5] === "成" ? 10 : 1) });
      });
    };
    // 表單的單價是萬元。說「700000 元」就換算；「70 元」多半是漏字，不猜。
    var price = function (key) {
      return function (m) {
        var v = n(m[1]),
          yuan = m[3] && !m[2];
        if (!isFinite(v) || v < 0) return false;
        if (yuan && v < 10000) {
          out.hints.push("「" + m[0].trim() + "」的單位看不懂，沒有套用。單價請用萬元說，例如「房價 70 萬」。");
          return;
        }
        if (out.params[key] == null) out.params[key] = yuan ? v / 10000 : v;
      };
    };
    var COST = "營造(?:單價|成本|費)?|造價",
      SALE = "房價|單價|售價",
      relative = function (names) {
        return new RegExp(
          "(" + names + ")[^\\d]{0,2}?(?:打?\\s*(\\d(?:\\.\\d)?|\\d\\d)\\s*折|[×xX*乘]\\s*([0-2](?:\\.\\d+)?)(?![\\d.])|([-+−–])\\s*([\\d.]+)\\s*(%|萬)|(" +
            DOWN + "|" + UP + ")(?![於過])[^\\d]{0,2}([\\d.]+)\\s*萬)",
        );
      };
    var set = function (key, i) {
      return function (m) {
        var v = n(m[i || 1]);
        if (!isFinite(v) || v < 0) return false;
        out.params[key] = /成\s*$/.test(m[0]) ? v * 10 : v;
      };
    };
    // 先看營造：「營造單價漲 15%」裡也有「單價」，順序反了會變成改房價。
    var percent = "[^\\d]{0,4}?(" + DOWN + "|" + UP + ")(?![於過])[^\\d]{0,3}([\\d.]+)\\s*(%|成)";
    fromTo(COST, "營造單價");
    fromTo(SALE, "住宅單價");
    take(new RegExp("(" + COST + ")" + percent), change("營造單價"));
    take(relative(COST), other("營造單價"));
    take(new RegExp("(" + SALE + ")" + percent), change("住宅單價"));
    take(relative(SALE), other("住宅單價"));
    out.changes.sort(function (a, b) {
      return (a.key === "住宅單價" ? 0 : 1) - (b.key === "住宅單價" ? 0 : 1);
    });
    take(/(?:營造(?:單價|成本|費)?|造價)[^\d]{0,4}([\d.]+)\s*(萬)?(元)?(?:\s*(?:\/|每|一)\s*坪)?/, price("營造單價"));
    take(/(?:房價|單價|售價|賣|開價)[^\d]{0,4}([\d.]+)\s*(萬)?(元)?(?:\s*(?:\/|每|一)\s*坪)?/, price("住宅單價")) ||
      take(/([\d.]+)\s*萬\s*(?:\/|每|一)\s*坪/, set("住宅單價"));
    take(/(?:容積)?獎勵率?[^\d]{0,4}([\d.]+)\s*(?:%|成)?/, set("獎勵率"));
    take(/(?:容積移轉|容移)(?:的)?(?:費用|費|代金|成本)[^\d]{0,4}([\d.]+)\s*(億|萬)?/, function (m) {
      out.params.容積移轉費用 = Math.round(n(m[1]) * (m[2] === "億" ? 10000 : 1));
    });
    // 拆除、鑽探這幾筆一定要說是幾萬或幾億，「拆除 5 戶」不是費用。
    [
      ["拆除費用", "拆除"],
      ["鑽探費用", "鑽探"],
      ["鄰房鑑定費用", "鄰房鑑定"],
      ["其他工程費用", "其他工程|地質改良|特殊基礎"],
    ].forEach(function (cost) {
      take(new RegExp("(?:" + cost[1] + ")(?:的)?(?:工程)?(?:費用|費|成本)?[^\\d]{0,3}([\\d.]+)\\s*(億|萬)"), function (m) {
        out.params[cost[0]] = n(m[1]) * (m[2] === "億" ? 10000 : 1);
      });
      take(new RegExp("(" + cost[1] + ")(?:的)?(?:工程)?(?:費用|費|成本)[^\\d]{0,3}([\\d.]+)(?![\\d.]|\\s*(?:元|%|成))"), function (m) {
        out.hints.push("「" + m[0].trim() + "」沒有寫單位，沒有套用。請寫成「" + m[1] + "費用 " + m[2] + " 萬」。");
      });
    });
    take(/(?:容積移轉|容移)[^\d]{0,4}([\d.]+)\s*(?:%|成)/, function (m) {
      out.hints.push("「" + m[0].trim() + "」沒有套用：容積移轉要填面積，請說「容積移轉 300 ㎡」。");
    });
    take(/(?:容積移轉|容移)[^\d]{0,4}([\d.]+)\s*(坪|㎡|平方公尺|平方米|m2|m²)?/, function (m) {
      out.params.容積移轉 = squareMetres(n(m[1]), m[2]);
    });
    // 「容積率建蔽率 60%」的 60 是建蔽率：中間隔著別的欄位名稱就不收。
    take(/(?:法定)?容積率?[^\d建獎]{0,4}([\d.]+)\s*%?/, set("容積率"));
    take(/建蔽(?!面積)率?[^\d]{0,4}([\d.]+)\s*(?:%|成)?/, set("建蔽率"));
    take(/公設(?!面積)比?[^\d]{0,4}([\d.]+)\s*(?:%|成)?/, set("公設比"));
    // 一句話可能有好幾個面積：前面寫明是廣場、地下室這類的不能當基地，留著告訴使用者沒有套用。
    take(/(?:基地|土地|面積|長寬)[^\d]{0,4}[\d.]+\s*(?:公尺|米|m)?\s*[*×xX乘]\s*[\d.]+\s*(?:公尺|米|m)?(?![\d²2])/, function (m) {
      out.hints.push("「" + m[0].trim() + "」看起來是長和寬，沒有套用。請直接說面積，例如「基地 1200 ㎡」。");
    });
    take(/標準層(?:的)?(?:樓地板|樓板)?(?:面積)?[^\d]{0,3}([\d.]+)\s*(坪|㎡|平方公尺|平方米|m2|m²)?/i, function (m) {
      out.params.標準樓板 = squareMetres(n(m[1]), m[2]);
    });
    while (
      take(/([\d.]+)\s*(萬\s*)?(坪|㎡|平方公尺|平方米|m2|m²|公頃)/i, function (m) {
        var v = n(m[1]) * (m[2] ? 10000 : 1),
          what = OTHER_AREA.exec(state.text.slice(0, m.index));
        if (what) {
          out.skipped.push(what[1] + " " + m[1] + " " + (m[2] || "") + m[3]);
          state.text = state.text.slice(0, what.index) + " ".repeat(m.index - what.index) + state.text.slice(m.index);
          return true;
        }
        // 「我家公寓 30 坪」講的是自己那一戶。整塊基地不會這麼小，也不會寫成公寓幾坪。
        if (m[3] === "坪" && v < 200 && (ONE_HOME.test(state.text.slice(0, m.index)) || ONE_HOME_AFTER.test(state.text.slice(m.index + m[0].length)))) {
          out.hints.push(m[1] + " 坪看起來是一戶的坪數，不是整塊基地，沒有套用。基地面積要把全部地號的土地謄本加起來，知道的話請說「基地 300 坪」。");
          return true;
        }
        if (!(v > 0) || out.params.基地面積) return false;
        out.params.基地面積 = squareMetres(v, m[3]);
        if (m[3] === "坪") out.ping = v;
      })
    );
    // 「面積超過 9 成」的 9 不是面積。
    if (!out.params.基地面積) take(/(?:基地|土地面積|(?:^|[^\u4e00-\u9fff])面積)[^\d]{0,4}([\d.]+)(?!\s*(?:成|%|分之|[\d.]))/, set("基地面積"));
    take(/(退縮|人行廣場|廣場)[^\d]{0,4}([\d.]+)\s*(?:公尺|米|m)?/, function (m) {
      out.skipped.push(m[0].trim());
    });
    // 「已經有 36 戶同意」「還差 3 戶」講的是進度。當成總戶數，門檻會跟著變低，看起來像過關。
    while (
      take(/([1-9]\d*)\s*戶/, function (m) {
        var before = state.text.slice(Math.max(0, m.index - 6), m.index),
          after = state.text.slice(m.index + m[0].length);
        if (
          /同意|簽|差|剩|反對|已經|已有/.test(before) ||
          (/^[\s已經都也還]*(?:沒|不)?(?:同意|反對|簽)/.test(after) && !/^\s*同意\s*(?:\d|要|需|門檻|比|幾|多少)/.test(after))
        )
          out.progress = true;
        else if (out.params.戶數 == null) out.params.戶數 = n(m[1]);
      })
    );
    if (out.progress) out.actions.push("consent");
    else if (out.params.戶數 == null)
      take(/(?:^|[^意])戶數\s*(?:[:：=是為有])?\s*([1-9]\d*)(?![\d.]|\s*%)/, set("戶數"));
    take(/地下(?:室)?\s*(\d+)\s*[層樓]/, set("地下樓層"));
    take(/(?:車位|停車位)(?:單價|價格|售價|一個|每個)?[^\d]{0,4}(\d+)\s*萬(?:\s*(?:\/|每|一)\s*[個位])?/, set("車位單價"));
    take(/(?:車位|停車位)[^\d]{0,4}(\d+)\s*[個位部]?|(\d+)\s*個?(?:車位|停車位)/, function (m) {
      out.params.車位數 = n(m[1] || m[2]);
    });
    take(/(?:蓋|地上|樓層)\s*([1-9]\d*)\s*(?:層|樓)?|([1-9]\d*)\s*層/, function (m) {
      out.params.地上樓層 = n(m[1] || m[2]);
    });

    // 圖層
    var off = /關掉|關閉|隱藏|取消|移除|不要/.test(state.text.replace(/要不要/g, ""));
    if (/清除圖層|清空圖層|全部關掉|關掉全部|關掉圖層/.test(state.text)) {
      out.clearLayers = true;
      state.text = state.text.replace(/清除圖層|清空圖層|全部關掉|關掉全部|關掉圖層/, " ");
    }
    // 門牌與路名要整句送去查，不能先被圖層或地名規則拆掉。
    var STREET =
      /[\u4e00-\u9fff\d]+(?:路|街|大道)(?:[一二三四五六七八九十\d]+段)?(?:\d+巷)?(?:\d+弄)?(?:\d+(?:之\d+)?號)?/;
    var LANDMARK = /[\u4e00-\u9fff]{2,}(?:車站|捷運站|國小|國中|高中|大學|醫院|機場|夜市|公園)/;
    var ROAD = new RegExp(STREET.source + "|" + LANDMARK.source),
      road = ROAD.exec(state.text);
    // 「番路鄉」的路不是路名：拿掉鄉鎮市區全名後還找得到路，才算地址。
    if (
      road &&
      !ROAD.test(
        (gazetteer || []).reduce(function (t, g) {
          return t.replace(g[2], " ");
        }, state.text),
      )
    )
      road = null;
    if (road && !/哪條路|街道圖|道路/.test(road[0])) {
      out.address = road[0].replace(
        /^(?:我想|想|請|幫我|現在|看一下|看看|看|查詢|查|找到|找|移到|前往|去|到|基地|土地|位於|在)+/,
        "",
      );
      out.where = locate(out.address, gazetteer || []);
      if (out.where) out.address = out.where.address;
      else out.address = onlyRoad(out.address, gazetteer || []);
      state.text = state.text.slice(0, road.index) + " " + state.text.slice(road.index + road[0].length);
    }
    // 「未來房價」問的是市況模擬；先收走，不然「房價」會被當成要疊行情圖層。
    take(OUTLOOK, function () {
      out.actions.push("market");
    });
    (sources ? sources.LAYERS : []).forEach(function (l) {
      if (
        take(l.words, function () {
          return true;
        })
      )
        (off ? out.layersOff : out.layersOn).push(l.id);
    });
    if (NEGATED.test(out.text) && !out.layersOff.length && !out.clearLayers && !out.laws.length)
      return Object.assign(blank(), { text: out.text, negated: true });
    state.text = state.text.replace(/要不要做?|關掉|關閉|隱藏|取消|移除|不要/g, " ");
    if (!out.address) out.places = places(state, gazetteer || []);

    var all = function (list, hits) {
      list.forEach(function (t) {
        while (
          take(t[1], function () {
            return true;
          })
        )
          if (hits.indexOf(t[0]) < 0) hits.push(t[0]);
      });
    };
    all(TOPICS, out.topics);
    // 問電梯交期不是在問老屋補助：這幾題已經答完，不再附別的題目。
    if (FAQ.LIST.some(function (f) { return f.only && out.faq.indexOf(f.id) >= 0; })) out.topics = [];
    all(METRICS, out.metrics);
    all(ACTIONS, out.actions);

    // 和其他條件一起說的「危老、都更、合建」也是條件；單獨說時只是想看說明。
    var TURN = /改成|換成|改用|改走|改為|切到|切換到?|[改換](?=權|合建|危老|都更|都市更新|全案)/g;
    if (Object.keys(out.params).length || out.text.search(TURN) >= 0) {
      // 「危老改成都更」要的是後面那一個。
      var KIND = /危老|都更|都市更新|合建|權變|權利變換|全案管理/,
        last = out.text.split(TURN).pop(),
        aim = (KIND.test(last) ? last : out.text).replace(/防災都更/g, "");
      if (/危老/.test(aim)) out.params.case_type = "danger_building";
      else if (/都更|都市更新/.test(aim)) out.params.case_type = "urban_renewal";
      if (/合建/.test(aim)) out.params.mode = "合建";
      else if (/權變|權利變換|全案管理/.test(aim)) out.params.mode = "全案管理";
      state.text = state.text.replace(TURN, " ").replace(/合建|權變|權利變換|全案管理/g, " ");
    }
    var rest = state.text
      .replace(/基地|土地|面積/g, " ")
      .replace(FILLER, " ")
      .replace(/[^\u4e00-\u9fffA-Za-z0-9]+/g, " ")
      .trim();
    var understood =
      out.places.length ||
      out.coord ||
      out.address ||
      out.layersOn.length ||
      out.layersOff.length ||
      out.clearLayers ||
      Object.keys(out.params).length ||
      out.changes.length ||
      out.topics.length ||
      out.metrics.length ||
      out.skipped.length ||
      out.hints.length ||
      out.laws.length ||
      out.faq.length ||
      out.actions.length;
    if (!understood) out.unknown = rest || state.text || out.text;
    else if (rest.length >= 2) {
      out.leftover = rest;
      var near = !out.places.length && !out.where && nearTown(rest, gazetteer || []);
      if (near) out.guess = near.town[1] + near.town[2];
    }
    if (out.asking) {
      // 「房價跌 10% 會賠嗎」是情境比較，不會改到試算，照算。
      out.asking = Object.keys(out.params).length > 0;
      out.params = {};
    }
    return out;
  }
  // 用代碼或縣市名稱找回地點（案件只存了行政區時用）。
  function placeOf(code, county, gazetteer) {
    var towns = gazetteer.filter(function (t) {
      return code ? t[0] === code : t[1] === county;
    });
    return !towns.length ? null : code ? townPlace(towns[0]) : countyPlace(county, towns);
  }
  /* 貼進數字欄的文字。回傳 {value, say}；看不懂或單位不同就只有 say，不猜。 */
  function pasted(text, unit) {
    var t = clean(text).replace(/\s+/g, ""),
      m = /^(-?\d+(?:\.\d+)?)(.*)$/.exec(t),
      area = { "": 1, "㎡": 1, m2: 1, "m²": 1, 平方公尺: 1, 平方米: 1, 坪: 1, 公頃: 1 },
      same = { "%": /^%?$/, 戶: /^戶?$/, 層: /^[層樓]?$/, 個: /^[個位]?$/, 萬: /^萬?元?$/, "萬/坪": /^(?:萬元?)?(?:[\/每]一?坪)?$/, "萬/個": /^(?:萬元?)?(?:[\/每]一?[個位])?$/ },
      no = { value: null, say: "貼上的「" + t.slice(0, 20) + "」不是單純的數字，沒有填入。請只貼數字。" };
    if (!m) return no;
    var tail = m[2].toLowerCase(),
      v = Number(m[1]);
    if (unit === "㎡") {
      if (!(tail in area)) return no;
      var sqm = squareMetres(v, tail);
      return { value: sqm, say: tail === "坪" || tail === "公頃" ? m[1] + " " + tail + "，換算成 " + sqm + " ㎡。" : "已填入 " + v + " ㎡。" };
    }
    if (tail === "元" || !same[unit] || !same[unit].test(tail)) return no;
    return { value: v, say: "已填入 " + v + " " + unit + "。" };
  }
  var api = { placeOf: placeOf, parse: parse, clean: clean, pasted: pasted, PING_SQM: PING_SQM };
  root.LandAssistant = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : this);
