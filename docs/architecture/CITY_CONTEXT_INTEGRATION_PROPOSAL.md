# 城市更新沙盒 × BUILDER 整合提案

狀態：**Proposal，P0 實作於 `claude/city-context-lab`；P1 依使用者 2026-12-11 指示實作於 `claude/sandbox-home`（首頁沙盒介面），皆未合併、未部署**。
本文件說明外部教學工具「城市更新沙盒」哪些能力可以進 BUILDER、放在哪一層、需要哪些核准。
不修改 `ARCHITECTURE.md`、ADR、Core、凍結 Schema、Pages 組裝或部署設定。

> **P0 本身也需要核准**：[Three.js ADR](ADR_THREEJS_VISUALIZATION.md) 的「決策範圍」只涵蓋
> `tools/spatial-prototype/`。本分支的 `tools/city-context-lab/` 是第二個 synthetic-only Three.js 實驗頁，
> 必須經使用者核准延伸 ADR 範圍後才可合併（§7 第 1 項）。不核准時，本分支只保留本提案與 M9.2 候選資料。

## 1. 來源與問題

「城市更新沙盒」是另行製作的靜態教學網站（知識庫 `architecture-study-notes` 分支 `claude/city-renewal-sandbox`）：
一個虛構老街廓（2,560 ㎡、67 戶），比較現況／老宅延壽／危老／都更，含容積獎勵逐項試算、冬至日照與
§39-1 檢核、權利變換分回、2026–2046 街區模擬。它的財務與容積公式寫在前端 JS——
**直接搬進 BUILDER 會違反紅線 1（公式只在 Core）與 D2（不得新增前端公式）**。

本提案只搬「BUILDER 缺、且不需要前端公式」的部分，其餘改由 Core 承接或不搬。

## 2. 四題關卡（knowledge/00_FIRST_PRINCIPLES.md）

| 題 | 回答 |
|---|---|
| 支援哪一層 | **說明用（explanatory）**：在 L0 診斷與 L1 結構化之前，先讓人看懂整體開發與個別重建的空間差異；不產生判斷 |
| 幫使用者做哪個決策 | 「這個街廓走整體都更、個別危老，還是老宅延壽？」——看數字前先看懂開放空間是否連續、量體是否碎片化、與鄰房的關係；也用於對地主、鄰里說明。決策本身仍在四步流程 |
| 是否只是 Calculator 包裝 | 否。實驗頁不產生任何數字；畫面上的高度、棟數都是讀 fixture 的值，案件數字回到四步由 Core 計算 |
| 是否遵守 SSOT | 是。只讀合成 fixture。Gate 25 是**字詞與存取防護**：原始碼出現容積率、獎勵率、共負、投報、坪效、分回等詞，或儲存／Core 存取，即失敗；它**不偵測公式**，真正的保證是頁面只讀固定 fixture、沒有輸入欄位 |

## 3. 能力對照

| 沙盒能力 | BUILDER 歸屬 | 本分支狀態 | 下一步需要 |
|---|---|---|---|
| 3D 街廓與周邊脈絡、四路徑切換、左右對照 | Presentation（合成、說明用） | ✅ `tools/city-context-lab/` | ADR 範圍核准（P0）；Pages 組裝與①嵌入（P1，§5，🔴 部署） |
| 分區、道路層級、步行、防災、屋齡分組圖層 | Presentation（合成） | ✅ 同上；屋齡分組是 fixture 欄位，頁面不計算年齡、不判定資格 | 真實資料走 M8.5 本機 GIS |
| 容積獎勵逐項試算與總上限 | Core（`law_db`＋`capacity`） | ❌ 不搬前端公式 | 官方條文核對後更新 `law_db`；engine 目前只收單一獎勵率（§4） |
| 冬至日照時數、§39-1 檢核 | Core 新模組＋ADR 修訂 | ❌ 不搬 | 見 §7 第 3 項；新增 Core 日照模組；法規門檻核對 |
| 權利變換、共同負擔、分回 | Core（`rights`／`finance`／`allocation` 已有） | 不搬（重複） | 校準有範圍限制：README M4.5 記「財務與係數對真實案校準 ✅（存活率未校準）」，DOMAIN_DEPTH_LEDGER Gate 3 仍列「公共基金＋信託費」子科目缺口 |
| 2026–2046 街區模擬 | 無對應決策層 | 不搬 | 待 M9 校準門檻後再評估 |
| 地主「權狀 1:1、室內約七成」說明 | Strategy 啟發（heuristic） | 未做 | 若採用，須標 `source: heuristic` 並加回歸測試 |

## 4. 盤點時發現的 Core 法規資料落差（未修改，列入 M9.2）

| 位置 | 現況 | 外部查得（未核驗） |
|---|---|---|
| `law_db.BONUS_危老` 時程 | 30%／20%／10% | 時程獎勵已逐年遞減，**2025-05-12 歸零**；現存規模獎勵（200 ㎡ 起 2%，每 100 ㎡ 加 0.5%，與時程合計 ≤ 10%） |
| 總量上限 | Core 無 1.5×／1.3×／1.15× | 都更條例 §65：1.5 倍基準容積（原容積高於基準另有 0.3 倍＋原容積或 1.2 倍原容積）；危老條例 §6：1.3 倍基準或 1.15 倍原容積，時程＋規模在上限外 |
| `law_db.BONUS_都更` 項目 | 更新基本、防災加成、TOD 等 8 項 | 中央《都市更新建築容積獎勵辦法》（2025-01-13 修正）各款與名稱不同；地方加給另計 |
| `statutory_deadlines.json` | 無危老申請期限 | 危老重建計畫申請期限 **2027-05-31**；行政院 2026-07-16 草案擬刪除，截至 2026-11-20 未三讀 |
| `statutory_deadlines.json` `_law_version_note` | 「第57、61、65條於 110.05.28 修正公布」 | 搜尋摘要稱 §65 現行文字 2024-11-13 公布——**日期互相衝突**，需查全國法規資料庫沿革 |

依 M9 計畫，以上只能當**待查提議**，不得直接寫成程式常數。逐項來源與信心見
[`M9_2_ROUTE_CANDIDATES-2026-11.md`](M9_2_ROUTE_CANDIDATES-2026-11.md)。

## 5. 接線（`claude/sandbox-home` 已套用）

Pages 與四步頁面屬部署／產品範圍（MAINTENANCE 🔴），以下只列做法：

1. `tools/build_pages.py`：現有 `LAB_FILES` 與複製迴圈專屬 spatial-prototype（含 `core-fixture.json`），不可直接擴充。
   新增獨立的 `CITY_LAB_FILES = ("lab.css", "lab.mjs", "fixture.mjs")` 與自己的迴圈：
   `index.html` → `city-context-lab.html`、三檔 → `city-context-lab/`、vendor 四檔 → `city-context-lab/vendor/`
   （頁面 import map 指向這裡）；`build-info.json` 加 `"city_context_lab": "synthetic-only"`。
   vendor 會重複約 760 KB；若要共用 `spatial-prototype/vendor/`，需改 import map 與 CSP hash（§7 第 6 項）。
2. `tools/serve_web.py`：加入 `/city-context-lab.html` 與 `/city-context-lab/`（含 `vendor/`）路由，
   使用自己的白名單（不含 `core-fixture.json`），寫法同 spatial-prototype 區塊。
3. `.github/workflows/pages.yml`：觸發路徑加 `tools/city-context-lab/**`。
4. `tests/test_pages_build.py`、`tools/browser/verify_pages.mjs`：比照 spatial-prototype 斷言檔案存在、CSP、
   專案前綴與「Three.js 只在子頁載入」。
5. ①嵌入：新增與 `spatial-stage.js` 同型的固定網址 iframe（`city-context-lab.html?embed=1`），放在預設關閉的
   `<details>`，標示「合成場景 · 非本案量體」，不傳案件資料。嵌入模式已在本分支驗證：路徑資料收在「路徑資料」
   按鈕後、Esc 可關閉，合成說明列保留可見。

## 6. 分階段

| 階段 | 內容 | 前提 |
|---|---|---|
| P0（本分支） | 說明用合成實驗頁、Gate 25、Gate 19 瀏覽器驗證、本提案與 M9.2 候選資料 | **使用者核准 ADR 範圍延伸至第二個合成實驗頁** |
| P1 | §5 接線與 Pages 發布；依 2026-12-11 指示改為**首頁 3D 舞台**（取代①嵌入），首頁另有示範街廓 BUILDER 四步（瀏覽器內 Core）、房市快照、教學沙盒連結 | ✅ 實作於 `claude/sandbox-home`；合併即部署，需使用者確認 |
| P2 | Core 日照模組（太陽位置、陰影柵格、日照時數），實驗頁顯示 Core 產出的結果 | §7 第 3 項的 ADR 例外；§39-1 門檻官方核對 |
| P3 | `law_db` 版本化更新（獎勵項目、總上限、危老時程歸零、申請期限）＋ engine 逐項輸入 | M9.2 官方條文核對；黃金測試期望值不變或經核准 |
| P4 | 真實案件幾何 | Site Geometry 提案（PR #41）的契約與驗證層 |

## 7. 待決事項

1. **是否核准第二個 Three.js 實驗頁**（P0）：ADR「決策範圍」只寫 `tools/spatial-prototype/`；
   本分支沿用同一供應鏈、CSP 與資源預算，但仍是新的頁面。
2. P1：使用者 2026-12-11 指示把首頁改為沙盒介面，已實作於 `claude/sandbox-home`；剩下的決定是何時合併（合併即部署 Pages）。
3. P2 的陰影呈現，三條路都要改 ADR：(a) 放寬「無動態陰影」；(b) 由 Core 產生陰影／熱圖**貼圖**——ADR 也寫「無材質貼圖」，
   同樣需要例外；(c) 用頂點色網格呈現 Core 柵格——不需貼圖，但細網格會超過 < 2,000 triangles 預算。
4. P3 的法規資料：由誰、用什麼來源完成官方條文核對；`law_db` 是否加生效日與適用縣市欄位。
5. 是否把「權狀與室內坪數差異」納入 Strategy 的說明規則（heuristic）。
6. P1 vendor：複製一份到 `city-context-lab/vendor/`（簡單、重複約 760 KB），或兩頁共用（省空間、兩頁耦合）。

## 8. 驗證（本分支）

| 指令 | 結果 |
|---|---|
| `node tests/web/test_city_context_lab.mjs`（Gate 25） | 49 passed：fixture 契約與錯誤訊息、巢狀鍵序 hash、每幀三角形預算、字詞與存取防護、圖例與可及性結構 |
| `python -m pytest -q` | 307 passed（含 `tests/test_city_context_lab.py`：路由白名單、其他路徑一律 404、import map 與 server／CSP 一致） |
| `node tools/browser/verify_city_context.mjs`（Gate 19） | 68 passed：桌機、手機、觸控（單指旋轉、雙指縮放與平移、分割線拖曳）、對照、圖層顏色、相機操作、嵌入模式、無 WebGL、context loss、缺 vendor |
| `bash check_no_real_names.sh`、`python tools/check_ci_gates.py` | PASS |

資源預算以**每一幀**計（對照模式含在內）：共用圖層每幀只畫一次，再以 scissor 各畫一側基地。
實測最差一幀 9 draw calls、1,578 triangles（全部圖層＋現況｜老宅延壽），與 fixture 靜態估算相等。

合併注意：`CLAUDE.md` 狀態表寫「27 steps（26 個 Gate 編號）」，對 base 正確；本分支新增 Gate 25 後為
**28 steps、27 個 Gate 編號**。依指示本分支不改 `CLAUDE.md`，合併時請一併更新。

本機環境無法下載 Pyodide（CDN 被網路政策阻擋），既有 `verify_spatial.mjs` 的 Core 共存步驟未能在本機重跑；
新實驗頁不使用 Pyodide，不受影響。
