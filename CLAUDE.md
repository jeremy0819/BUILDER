# BUILDER（→ Urban-Renewal-OS）— Session 索引

> 本 repo 是 Urban Renewal OS 的目標容器（monorepo）。**入口＝OS shell（`apps/web/index.html`）**；
> **整合主線＝`main`**；待審核交付使用 feature branch，未合併不等於已部署。真實校準一律 `/local_calibration/`（gitignored）。
> 本檔只做路由——保持 ≤150 行。**改動現況段時，數字一律以下方指令實測，不得憑印象寫。**
>
> ### 現況（2027-01-01｜`main` 已含 `claude/profit-and-costs`；`claude/rule-status` 待使用者同意合併）
>
> | 座標 | 值 | 怎麼查 |
> |---|---|---|
> | CORE_VERSION | **0.10.1** | `grep CORE_VERSION core/redcf/_version.py` |
> | 最新 release tag | **os-v0.6.0** | `git tag -l \| tail -1` |
> | 凍結 schema | **24 檔** | `python tools/check_schema_freeze.py` |
> | CI Gate steps | **29 steps**（28 個 Gate 編號） | `grep -c 'name: "Gate' .github/workflows/ci.yml` |
>
> **新架構基線（使用者 2026-12-26 裁決）**：BUILDER＝土地策略工作平台。首頁是全台灣 3D 地圖＋一張策略卡
> （對話框、這塊地、開發試算、房市），流程為 選地 → 基地分析 → 開發試算 → 策略判斷。
> **地圖給空間資訊、資料層給事實、Core 計算、決策層解釋**；UI 不自己算，對話框不繞過 Core。
> 差距、施工單與驗收：`docs/architecture/LAND_STRATEGY_BASELINE.md`。交接：`docs/releases/WORKSTATION_HANDOFF-2026-12-26.md`。
>
> **下一步**：P0-1 法規待確認狀態（已在 `claude/rule-status` 做完）→ P0-2 圖層資料可信度 → P0-3 基地計算精度 → P1。**這個階段不加圖層。**
>
> **每次改動先過檢查表**（使用者 2026-12-26 指定的優化方式）：`docs/architecture/ENGINEERING_REVIEW-2026-12.md` §4。
> 畫面上每句話都要指得出程式或資料來源；算不出來就寫算不出來；不准用「AI 分析／精準預測／成功率」這類沒有根據的說法。
>
> **已知陷阱**：同意門檻只改 `core/redcf/consent_rules.json`，再跑 `tools/build_core_bundle.py`，頁面不得另寫比率；它只算戶數，沒算面積；
> 容積沒畫滿時銷坪比會低於正常帶，是正確的提醒；有容積移轉就要填 `params.容積移轉費用`；
> 送審口徑（`recompute_review`）的公式對照過市府範本，費率級距與施工月數沒有，改之前先找到提列基準原文；《整合人》存的是 Core 結果，改公式要重算；
> `params.建融利率` 會被 Core 默默忽略，要放在 `params.財務覆寫`；直接呼叫 Core 而沒給容積率時用預設 300%（首頁四個數字沒填齊就不算）；
> 地點物件的 `town` 是名稱、選取物件的 `town` 是代碼，查表前先確認是哪一個；容積率上限只收讀過公告原文的（`apps/web/land-zoning.js`、`land-zoning-national.js`）；「已確認」只有使用者自己對過文件才算（`rule-status.js`），程式不准代標；桃園的計畫範圍是描圖不是地籍線，離線 30 公尺內要列出兩份；
> 市況模擬是「使用者假設銷售與推案」的推算，不是預測，不得拿現在的庫存直接推明年房價（驗證過沒有解釋力）；
> 頁面有內容安全政策，禁止 `eval` 與外站連線，測試的等待條件要在 Node 端判斷；匯入的檔案一律當文字；存本機資料的鍵要以 `.案件編號` 結尾，刪案才清得到；
> 合建填了 `params.地主分配比例`，投報率就是建商的，不是地主分回；拆除、鑽探、鄰房鑑定沒填就是沒算，畫面要說出來；
> 判定的期望值要扣掉全部投入，名目不賺錢不得 GO；權利變換的營業稅照財政部公式（試算、送審同一個），合建、買賣、危老概算 2%，`財務覆寫` 填了就照填的；
> 都更合建要全體同意（第 43 條），不是五分之四；欄位清空就是沒填，不准偷偷改用預設值；
> 進站一律空白：打開的案件只記在分頁的 `sessionStorage`，一律經 `CaseBus.activePid()`／`setActive()` 讀寫，不得退回第一件或自動帶入；
> 投報率是誰的，一律用 `CaseBus.returnLabelOf()`，各頁不得另取名字；對話框是固定規則（問答文字在 `land-faq.js`），不得稱為 AI；3D 建物高度不得拿來推導可建容積。
>
> **已出貨**：M4 決策引擎 → M5 WORKFLOW → M5.5 瀏覽器內 Core（Pyodide）→ M6 STRATEGIST → M7 CASE OS →
> M8.1–M8.4 圖表契約／歸因瀑布／互動量體／敏感度地圖 → M9.0／M9.1 候選證據（一律未核驗，沒有正式 M9 tag）→
> M8.5 改為連線圖資（`docs/architecture/ADR_LIVE_LAND_MAP.md` 取代方案 B）。
> `input_hash` 已數值正規化；Decision v0.2 綁定 `input_hash` × `core_version`。
>
> **部署**：合併到 main 且動到 `apps/web/` 就更新公開網站，每次先問使用者。`pages.yml` 分建置與部署兩個工作，失敗會自動重試一次。正式站的 Pyodide 仍走 CDN。
> **待裁決**：見交接文件 §4。`local_calibration/` 已無檔案進版控，Gate 0 會擋；**git 歷史仍含舊報告**，是否改寫歷史待使用者決定。
> **P3 未開工**——卡在「stage_tree 存活率僅 n=1 錨定」與「真實清冊 PII 隔離方案未定案」。

## 開工前必讀（依序，共約 10 分鐘）

1. `governance/MODEL_DISPATCH.md` — 怎麼派工、選模型、驗收（**先讀這份再動手**）
2. `ARCHITECTURE.md` — 架構凍結：六大裁決、資料流、SSOT 執法（最高權威文件）
3. `governance/JUDGMENT_RUBRICS.md` — 何時升級／何時算完成／何時停下問人

## 紅線（違反任何一條＝立即停止並回報）

1. 計算公式只存在 `core/`（合併後 `core/redcf/`）——前端/Dashboard 一條公式都不准寫
2. `schemas/project_schema.json` v1.1 凍結中，位元組不可變
3. 零真實案件資料進版控（段名/姓名/金額，含檔名與 commit 訊息）
4. 改公式必跑 `pytest`，不綠不 commit
5. `simulator.html` V4 封版，不重寫
6. **Workspace 永不自行推論**：只呈現 Core Output／Workflow State／Decision Engine Output；
   任何取不到的資訊（EV、GO/CAUTION/STOP、風險窗、三型分類）**不得由 UI 自算**——schema 先行。
   每個元件先答「這是 DISPLAY 資訊，還是 ADVANCE 決策？」（見 `knowledge/00_FIRST_PRINCIPLES.md` 四題關卡）
   **語意釐清**：「UI 零推論」限制的是**權威**（UI 不得自行發明邏輯），不是**頻率**——
   即時/高頻呼叫 Core 完全合規；「批次計算才合規」是誤讀（DUAL_TRACK/M5.5 B 軌裁定）。

## 路由表

| 要做的事 | 讀哪份 |
|---|---|
| **新架構基線／四層分工／P0–P1 施工單與驗收** | `docs/architecture/LAND_STRATEGY_BASELINE.md` |
| **改任何畫面或計算前的檢查表／各儀表板的已知問題** | `docs/architecture/ENGINEERING_REVIEW-2026-12.md`（§4 必過，§1 是問題清單） |
| 土地圖資連到哪裡、送出什麼、行情怎麼統計、市況模擬怎麼算 | `docs/architecture/ADR_LIVE_LAND_MAP.md` |
| 產品第一性原理／四層決策框架／新頁面關卡 | `knowledge/00_FIRST_PRINCIPLES.md`（決策脊椎；每新增頁面前必過四題關卡） |
| 派 subagent／選模型／驗收產出 | `governance/MODEL_DISPATCH.md`、`governance/TASK_TEMPLATES.md` |
| 判斷「該不該／算不算完成／要不要問」 | `governance/JUDGMENT_RUBRICS.md` |
| 改檔案前查權限（🟢🟡🔴） | `governance/MAINTENANCE.md` |
| 執行兩庫搬遷（P0） | `docs/architecture/MIGRATION_PLAN.md`（逐步驗收，照做） |
| M7 Case OS（記憶層／Timeline／Attribution） | `docs/architecture/M7_CASE_OS_SPEC.md`（憲章：Local-first、只記事實不記推論） |
| M9 證據分類／模型成熟度／校準施工順序 | `docs/architecture/M9_EVIDENCE_CALIBRATION_PLAN.md`（人工候選證據不等於已核驗資料） |
| 動 schema／查版本規則 | `docs/architecture/SCHEMA_STRATEGY.md` |
| 查實體定義／要不要建模 | `docs/architecture/DOMAIN_MODEL.md` |
| 排優先序／判斷某功能該不該現在做 | `docs/architecture/ROADMAP.md`（P0–P3） |
| 2026-08 的施工序（歷史；現行見新架構基線） | `docs/architecture/NEXT_PLAN-2026-08.md`（N1–N7） |
| 2026-09 工程師工單（歷史，附驗收指令） | `docs/architecture/ENGINEER_WORKSHEET-2026-09-14.md` |
| 介面複雜度與技術缺口的稽核與理由 | `docs/architecture/ENGINEER_BACKLOG-2026-09.md` |
| 遊玩介面 UI/UX 規劃／元件規格／狀態矩陣 | `docs/design/UI_UX_PLAN-2026-09.md`（文字版）＋同名畫布 |
| 了解已知風險與文件衝突裁決 | `docs/architecture/ARCH_REVIEW.md`、`docs/architecture/FREEZE_REVIEW-2026-07.md` |
| 版本規則／發布流程／授權 | `governance/VERSION_POLICY.md`、`docs/releases/`（CHECKLIST、LICENSE_ANALYSIS） |
| 都更開發模式／整合方法論／遊戲架構 | `docs/handbook/`（整合人手冊、整合人沙盤架構手冊）；狀態報告 `docs/releases/PROGRESS_REPORT-2026-07.md` |
| CI Gate 怎麼跑／怎麼修（數量以 ci.yml 為準） | `.github/workflows/ci.yml`＋`tools/check_*.py` |
| harness 常見翻車與修法 | `governance/DIAGNOSIS.md` |
| 交接脈絡與低信心警示 | `governance/LETTER_TO_FUTURE_SESSIONS.md` |
| 踩了新雷 | 寫進 `LESSONS.md`（格式見 MAINTENANCE §2） |

## 文件權威順序（衝突時）

使用者指示 > ARCHITECTURE.md＋governance/ > 各 repo CLAUDE.md > ROADMAP > 其餘 docs。

## 相關 repo

- `jeremy0819/RE-DCF-Tool` — 計算核心（搬入前的家）；`jeremy0819/Urban-Renewal` — 靜態站與方法論。
- session 若未掛載，用 add_repo 加入。搬遷完成後兩舊庫轉私有封存。
