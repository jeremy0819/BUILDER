# 城市更新沙盒 × BUILDER 整合提案

狀態：**Proposal，部分實作於 feature branch `claude/city-context-lab`，尚未核准、未合併、未部署**。
本文件說明外部教學工具「城市更新沙盒」哪些能力可以進 BUILDER、放在哪一層、需要哪些核准。
不修改 `ARCHITECTURE.md`、Core、凍結 Schema、Pages 組裝或部署設定。

## 1. 來源與問題

「城市更新沙盒」是另行製作的靜態教學網站（知識庫 `architecture-study-notes` 分支 `claude/city-renewal-sandbox`）：
一個虛構老街廓（2,560 ㎡、67 戶），比較現況／老宅延壽／危老／都更，含容積獎勵逐項試算、冬至日照與
§39-1 檢核、權利變換分回、2026–2046 街區模擬。它的財務與容積公式寫在前端 JS——
**直接搬進 BUILDER 會違反紅線 1（公式只在 Core）與 D2（不得新增前端公式）**。

本提案只搬「BUILDER 缺、且不需要前端公式」的部分，其餘改由 Core 承接或不搬。

## 2. 四題關卡（knowledge/00_FIRST_PRINCIPLES.md）

| 題 | 回答 |
|---|---|
| 支援哪一層 | **L0 診斷**（這塊地該走哪條路）＋ **L1 結構化**（整體開發或個別重建的合作設計） |
| 幫使用者做哪個決策 | 「這個街廓走整體都更、個別危老，還是老宅延壽？」——在看數字前，先看懂開放空間是否連續、量體是否碎片化、與鄰房的關係；也用於對地主、鄰里說明 |
| 是否只是 Calculator 包裝 | 否。實驗頁不產生任何數字；數字回到四步由 Core 計算 |
| 是否遵守 SSOT | 是。只呈現合成 fixture 幾何；Gate 25 掃描並拒絕容積率、獎勵、共負、投報、坪效、分回等詞與儲存／Core 存取 |

## 3. 能力對照

| 沙盒能力 | BUILDER 歸屬 | 本分支狀態 | 下一步需要 |
|---|---|---|---|
| 3D 街廓與周邊脈絡、四路徑切換、左右對照 | Presentation（合成） | ✅ `tools/city-context-lab/` | Pages 組裝與①嵌入（§5，🔴 部署） |
| 分區、道路層級、步行、防災圖層 | Presentation（合成） | ✅ 同上 | 真實資料走 M8.5 本機 GIS |
| 容積獎勵逐項試算與總上限 | Core（`law_db`＋`capacity`） | ❌ 不搬前端公式 | 官方條文核對後更新 `law_db`；engine 目前只收單一獎勵率（§4） |
| 冬至日照時數、§39-1 檢核 | Core 新模組＋ADR 修訂 | ❌ 不搬 | 核准陰影例外；新增 Core 日照模組；法規門檻核對 |
| 權利變換、共同負擔、分回 | Core（`rights`／`finance`／`allocation` 已有且經校準） | 不搬（重複） | — |
| 2026–2046 街區模擬 | 無對應決策層 | 不搬 | 待 M9 校準門檻後再評估 |
| 地主「權狀 1:1、室內約七成」說明 | Strategy 啟發（heuristic） | 未做 | 若採用，須標 `source: heuristic` 並加回歸測試 |

## 4. 盤點時發現的 Core 法規資料落差（未修改，列入 M9.2）

| 位置 | 現況 | 外部查得（未核驗） |
|---|---|---|
| `law_db.BONUS_危老` 時程 | 30%／20%／10% | 時程獎勵已逐年遞減，**2025-05-12 歸零**；現存規模獎勵（200 ㎡ 起 2%，每 100 ㎡ 加 0.5%，與時程合計 ≤ 10%） |
| 總量上限 | Core 無 1.5×／1.3×／1.15× | 都更條例 §65：1.5 倍基準容積（原容積高於基準另有 0.3 倍＋原容積或 1.2 倍原容積）；危老條例 §6：1.3 倍基準或 1.15 倍原容積，時程＋規模在上限外 |
| `law_db.BONUS_都更` 項目 | 更新基本、防災加成、TOD 等 8 項 | 中央《都市更新建築容積獎勵辦法》（2025-01-13 修正）各款與名稱不同；地方加給另計 |
| `statutory_deadlines.json` | 無危老申請期限 | 危老重建計畫申請期限 **2027-05-31**；行政院 2026-07-16 草案擬刪除，截至 2026-11-20 未三讀 |

依 M9 計畫，以上只能當**待查提議**，不得直接寫成程式常數。逐項來源與信心見
[`M9_2_ROUTE_CANDIDATES-2026-11.md`](M9_2_ROUTE_CANDIDATES-2026-11.md)。

## 5. 待核准後套用的接線（本分支未改）

Pages 與四步頁面屬部署／產品範圍（MAINTENANCE 🔴），以下只列做法：

1. `tools/build_pages.py`：比照 spatial-prototype，把 `tools/city-context-lab/index.html` 複製為
   `city-context-lab.html`，`LAB_FILES` 白名單加 `city-context-lab/{lab.css,lab.mjs,fixture.mjs}`，vendor 沿用同一組四檔。
2. `tools/serve_web.py`：加入 `/city-context-lab.html` 與 `/city-context-lab/` 白名單路由（同 spatial-prototype 寫法）。
3. `.github/workflows/pages.yml`：觸發路徑加 `tools/city-context-lab/**`。
4. `tests/test_pages_build.py`、`tools/browser/verify_pages.mjs`：比照 spatial-prototype 斷言檔案存在、CSP、
   專案前綴與「Three.js 只在子頁載入」。
5. ①嵌入：新增與 `spatial-stage.js` 同型的固定網址 iframe（`city-context-lab.html?embed=1`），放在預設關閉的
   `<details>`，標示「合成場景 · 非本案量體」，不傳案件資料。

## 6. 分階段

| 階段 | 內容 | 前提 |
|---|---|---|
| P0（本分支） | 合成實驗頁、Gate 25、Gate 19 瀏覽器驗證、本提案與 M9.2 候選資料 | — |
| P1 | §5 接線，Pages 發布與①嵌入 | 使用者核准部署 |
| P2 | Core 日照模組（太陽位置、陰影柵格、日照時數），實驗頁接受 Core 產出的陰影／熱圖；ADR 加陰影預算 | 核准 ADR 例外；§39-1 門檻官方核對 |
| P3 | `law_db` 版本化更新（獎勵項目、總上限、危老時程歸零、申請期限）＋ engine 逐項輸入 | M9.2 官方條文核對；黃金測試期望值不變或經核准 |
| P4 | 真實案件幾何 | Site Geometry 提案（PR #41）的契約與驗證層 |

## 7. 待決事項

1. 是否核准 P1：把實驗頁發布到 Pages 並嵌入①（預設關閉）。
2. P2 的陰影：放寬 ADR「無動態陰影」限制，或改由 Core 產生陰影／熱圖貼圖、前端仍不開陰影。
3. P3 的法規資料：由誰、用什麼來源完成官方條文核對；`law_db` 是否加生效日與適用縣市欄位。
4. 是否把「權狀與室內坪數差異」納入 Strategy 的說明規則（heuristic）。

## 8. 驗證（本分支）

| 指令 | 結果 |
|---|---|
| `node tests/web/test_city_context_lab.mjs` | 35 passed |
| `python -m pytest -q` | 全綠（含 `tests/test_city_context_lab.py`） |
| `node tools/browser/verify_city_context.mjs` | 28 passed（桌機、手機、對照、圖層、預算、fallback） |
| `bash check_no_real_names.sh`、`python tools/check_ci_gates.py` | PASS |

本機環境無法下載 Pyodide（CDN 被網路政策阻擋），既有 `verify_spatial.mjs` 的 Core 共存步驟未能在本機重跑；
新實驗頁不使用 Pyodide，不受影響。
