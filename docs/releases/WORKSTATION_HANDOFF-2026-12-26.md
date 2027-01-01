# 交接計畫（2026-12-26）

給下一位代理。先讀 `CLAUDE.md`、`governance/MODEL_DISPATCH.md`，再讀 `docs/architecture/LAND_STRATEGY_BASELINE.md`（新架構基線與施工單）、
`docs/architecture/ENGINEERING_REVIEW-2026-12.md`（已知問題，以及每次改動都要過的檢查表）。
本文件只交代現況、下一步與待決事項；取代 `WORKSTATION_HANDOFF-2026-12-11.md`。

## 1. 一句話

首頁已改成全台灣土地策略儀表板並上線。使用者把它定為新架構基線，下一階段**不加圖層**，先做到每筆資料能追溯、每次計算能重現、每個結論有依據。

## 2. 現況

| 位置 | 內容 | 狀態 |
|---|---|---|
| `main` `f874f8b` | 土地策略儀表板首頁 | 2026-12-26 已部署到 https://jeremy0819.github.io/BUILDER/ 。GitHub 回報部署成功；**雲端環境連不到 `github.io`，正式網址的畫面還沒有人確認** |
| `main` `d5e540e` | 工程審查、首頁風險演練、修正「從首頁改舊案件會清掉清冊」、可讀性檢查 | 2026-12-26 經使用者同意合併，網站部署成功 |
| `main` `335adfd` | Core 0.7.0：銷售坪數口徑（E1）、同意門檻單一來源（E5）、首頁劃定方式、欄位說明在手機上消失的修正 | 2026-12-26 經使用者同意合併，網站部署成功 |
| `main` `e7ef46d` | Core 0.7.1 與實地試玩修正（審查文件 E8–E15）：區名行情查錯、整句地址、路段行情、獎勵上限提醒、樓層用滿 | 2026-12-26 經使用者同意合併，網站部署成功 |
| `main` `43feb67` | Core 0.7.2 危老獎勵表、分區與計畫範圍自動判斷（E16、E17）、被守衛擋掉的路段行情、CI 逾時修正 | 2026-12-27 經使用者同意合併，main 的 CI 與網站部署都成功 |
| 同上 | Core 0.8.0：容積移轉費用、送審口徑的共同負擔、首頁預設量體、防災都更（E18–E20） | 同上 |
| `main` `3b49c2c` | 首頁「市況模擬」：庫存、推案、銷售與房價的三年推算 | 2026-12-27 經使用者同意合併，main 的 CI 與網站部署都成功 |
| `main` `9909c18` | Core 0.9.0 與十二種專業角色測試後的修正（審查文件 E21–E30、§5 待決事項） | 2026-12-28 經使用者同意合併，main 的 CI 成功；**網站部署在 GitHub 端失敗**（找不到剛上傳的成品） |
| `main` `a5c8185` | 測試人員回報後的修正：進站空白、首頁精簡、重做描基地範圍（審查文件 E31–E35） | 2026-12-29 經使用者同意合併，main 的 CI 成功；網站部署又失敗，原因相同，隨下一列一起上線 |
| `main` `993de73` | Core 0.9.1 與第二輪測試後的修正（審查文件 E36–E45）；`pages.yml` 拆成建置與部署兩個工作並重試一次 | 2026-12-29 經使用者同意合併，**網站部署一次成功，公開網站已是這一版** |
| `main`（2027-01-01 合併 `claude/profit-and-costs`） | Core 0.10.0：不賺錢的案子不會是 GO、合建分配比例、拆除等費用欄位、權利變換的營業稅照財政部原文；刪除全部示範案 | 經使用者同意合併；網站部署結果看 Actions 的「Deploy apps/web to GitHub Pages」 |
| `claude/rule-status` | Core 0.10.1；P0-1 法規條件標「已確認／待確認」；新北市、都市計畫區外與臺灣省 14 縣市的分區資料；第三輪測試修正（審查文件 E46–E58） | 2027-01-01 完成並推送，**等使用者同意合併** |
| `claude/profit-and-costs`、`claude/second-review`、`claude/clean-start`、`claude/expert-review`、`claude/market-scenario`、`claude/review-basis-cost`、`claude/plan-boundaries`、`claude/field-test`、`claude/saleable-and-consent`、`claude/engineer-critique`、`claude/land-baseline-handoff`、`claude/land-strategy`、`claude/model-desk` | 已全部在 main 內 | 可刪，刪前問使用者 |
| 上一個可退回的版本 | `6b4b507` | — |

首頁怎麼運作：`land-map.html` 是唯一對外連線的子頁（CSP 只列六個網域），以 postMessage 和首頁溝通；`land-desk.js` 是控制器；
`land-assistant.js` 是固定規則的對話解析；試算一律經 `window.HomeWork` 交給瀏覽器內的 Core。細節見 `docs/architecture/ADR_LIVE_LAND_MAP.md`。

## 3. 下一步（依序，規格與驗收在基線文件 §4）

| 順序 | 工作 | 為什麼排這裡 |
|---|---|---|
| 1 | ~~P0-1 法規待確認狀態~~ | 已在 `claude/rule-status` 做完。還缺台中市、台南市、桃園市其他區與高雄市的分區範圍，原因見 ADR「分區與計畫範圍」 |
| 2 | **P0-2 圖層資料可信度** | 只動 `land-sources.js` 與圖例，風險低；四層缺日期 |
| 3 | **P0-3 基地計算精度** | 把面積計算從地圖頁移到 Core；描繪不得蓋掉謄本面積 |
| 4 | P1-1 Core 參數守衛 | P1-2 的前置：Core 現在會默默忽略放錯位置的利率 |
| 5 | P1-2 四變數敏感度 | 房價、營造、利率可先做；銷售速度等使用者定義 |
| 6 | P1-3 行情口徑 | 38／135 區的預售行情有一半以上來自單一建案 |
| 7 | P1-4 決策追溯 | 先定 schema 給使用者看，再實作 |

一張單一個分支、一次交付。不要把 P0-1 和 P0-3 併在一起做：前者改畫面，後者動 Core。

## 4. 等使用者決定（不要自行處理）

1. **是否改寫 git 歷史。** 含真實段名與合作方名稱的報告已在 2026-12-26 依使用者指示取消追蹤，Gate 0 現在會擋下 `local_calibration/` 的任何追蹤檔；
   但舊提交與標籤 `os-v0.5.0`、`os-v0.6.0` 仍含這份檔案。清除要改寫歷史、強制推送、重建標籤，所有 clone 重新取得。目前沒有 fork。
2. 銷售速度的定義（基線文件 §6 第 1 項）。
3. 是否把四層分工寫進 `ARCHITECTURE.md` 成為 D7。
4. 第 37 條已於 2026-12-26 對照全國法規資料庫，內容與 `core/redcf/consent_rules.json` 一致。還要決定：要不要打 `os-v0.7.0` 標籤；`governance/VERSION_POLICY.md` 的「現值」仍寫 0.6.0（該資料夾要先問）。
5. 示範案 A、B、C 已在 2026-12-30 依使用者指示刪除（`demo-cases.js` 與產生它的工具）；案例 A 的虛構資料移到 `tests/web/fixtures/saved-case.json`，只給測試當舊存檔用。
   案例 D（`demo-case.js`、產生它的工具、「載入示範案件」按鈕）在 2027-01-01 依使用者指示刪除，網站不再附示範案。
   `schemas/examples/v2/` 裡的範例檔是凍結合約與自動測試用的，不是示範案，沒有動。此項已結案。
6. `pages.yml` 的觸發路徑要不要加 `tools/land-map/` 與 `tools/city-context-lab/`。目前只改這兩處不會自動部署。
7. `law_db.BONUS_危老` 已在 Core 0.7.2 改成現行條文。同檔的 `BONUS_都更` 條號看起來也過期，要不要核對等使用者決定。
8. 要不要付費申請全國圖資：逐筆地籍向國土測繪中心，都市計畫分區向國土管理署（簽約服務，受理到 116-11-30）。這是其他縣市能自動判斷分區的最快做法。
9. 高雄市開放資料主機拒絕本環境連線。使用者若能自行下載分區圖檔，照台北市的腳本就能轉。
10. 兩輪專家測試留下的公式、費率與部署問題：審查文件 §5 沒有標「已改」的項目。

## 5. 定期工作

行情統計到 115 年 9 月。每季實價登錄開放資料更新後，下載季度檔重跑 `tools/build_price_index.py`，原始檔不進版控。
市況模擬的依據到 115 年第 2 季。同一批季檔（110S3 起）加上每月更新的預售屋備查檔，重跑 `tools/build_market_basis.py`，再跑 `tools/build_core_bundle.py`。

## 6. 驗證

```bash
export PYTHON=python3 PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome
python tools/prepare_spatial_prototype.py   # 含 MapLibre
python tools/prepare_pyodide.py
python -m pytest -q                         # 578 passed
for f in tests/web/*.mjs; do node "$f" || break; done   # 29 支
node tools/browser/verify_land.mjs          # 202 passed；後面可接組名，分幾路同時跑
node tools/browser/verify_home.mjs          # 112 passed
node tools/browser/verify_pages.mjs         # 67 passed
bash check_no_real_names.sh
```

其餘以 `.github/workflows/ci.yml` 為準（29 個 Gate 步驟、28 個 Gate 編號）。CI 一輪約 12 分鐘。

## 7. 環境注意事項（雲端代理）

- 瀏覽器測試找不到 `playwright` 時，在 repo 上一層建 `node_modules/playwright` 與 `playwright-core` 的暫時連結，指向 `/opt/node-tools/node_modules/`，跑完移除。
- CI 用 Playwright 1.58.2，雲端環境是較新版。**1.58 會把 Web Worker 的請求記在最上層頁面**；寫「請求來自哪一頁」的檢查時兩個版本都要跑。
- 官方網域已由使用者核准加入環境（國土測繪中心三個網域、OpenFreeMap、USGS、Nominatim、台北開放資料、實價登錄）。`cdn.jsdelivr.net` 與 `github.io` 仍連不到；`verify.mjs` 的 CDN 備援一項在本機會停住，CI 會過。
- Pyodide 檔案可從 GitHub release 取得，做法見 `WORKSTATION_HANDOFF-2026-12-11.md` §6。
- GitHub 用 `gh api` REST；`gh pr` 這類指令不能用。
- Gate 0 對「中正區」「龜山區」兩個區名全名放行（使用者 2026-12-26 裁決），其他含這兩個詞的字串照擋。測試不要寫真實路名門牌，連假地址也會被結構檢查擋下。

## 8. 紅線提醒

公式只在 `core/redcf`；凍結 schema 位元組不變；零真實案件資料（含檔名與 commit 訊息）；改公式必跑 pytest；`simulator.html` 封版。
合併到 main 就會更新公開網站，**每次都要先問使用者**。刪檔、部署設定、`governance/`、`ARCHITECTURE.md` 動前先問。
