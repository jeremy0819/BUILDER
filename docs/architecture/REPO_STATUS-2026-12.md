# BUILDER 現況盤點（2026-12-11）

範圍：`main`（`a4eb9df`，2026-10-10 最後一次合併）與兩條待審分支。數字以本文件「怎麼查」欄的指令實測。
本文件只盤點與提出建議；需要使用者核准的項目在第 3、7 節標明，未自行處理。

## 1. 快照

| 項目 | 值 | 怎麼查 |
|---|---|---|
| CORE_VERSION／最新標籤 | 0.6.0／os-v0.6.0 | `core/redcf/_version.py`、`git tag` |
| Core | 23 個模組、3,350 行 Python | `wc -l core/redcf/*.py` |
| 前端 `apps/web` | 13 頁 HTML、41 支 JS、約 18,200 行 | `ls apps/web` |
| 測試 | pytest 304 項；`tests/web` 25 支 headless；`tools/browser` 7 支真瀏覽器腳本 | `python -m pytest -q`、`ls tests/web tools/browser` |
| CI | 27 個步驟、26 個 Gate 編號 | `python tools/check_ci_gates.py` |
| 凍結 schema | 24 檔 | `python tools/check_schema_freeze.py` |
| 開啟中的 PR／Issue | 0／0 | GitHub API |
| 待審分支 | `claude/city-context-lab`（合成街廓 3D 實驗頁＋整合提案）、`claude/repo-health`（本文件與 CI 修正） | `git ls-remote --heads` |

## 2. CI 健康狀態

| 問題 | 證據 | 處理（`claude/repo-health`） |
|---|---|---|
| `ubuntu-latest` 改為 Ubuntu 26.04，Playwright 1.58.2 無法安裝瀏覽器，所有分支在「Install browser verification tools」失敗，Gate 19、22–25 被跳過 | CI run 44890064763：`Playwright does not support chromium on ubuntu26.04-x64` | `ci.yml` 固定 `runs-on: ubuntu-24.04` |
| main 自 2026-10-10 起為紅：`verify_scenario_compare.mjs` 在「採用情境」重新載入時，下一步在半載入頁面上執行（`CaseBus is not defined`） | CI run 38034590585 | 改為等待新頁面的 `load` 事件；本機連跑 3 次 9/9 通過 |
| `verify.mjs` 兩處同類競態：點連結後立刻讀取目標頁元素（`url: blank`、`Cannot read properties of null`） | 本機重現 | 等待 `waitForURL` 後再檢查；等待條件改為容許元素尚未出現 |

本機完整驗證（Pyodide 0.26.4 由 GitHub release 取得，全部通過 `tools/pyodide-assets.lock.json` 的 SHA-256 核對）：

| 指令 | 結果 |
|---|---|
| `bash check_no_real_names.sh` 及所有 Python 檢查腳本 | PASS |
| `python -m pytest -q` | 304 passed |
| `tests/web/*.mjs`（Gate 5–25 的 headless 部分） | 全部通過 |
| `verify.mjs` | 133 passed（「本機缺 runtime 時退回 CDN」一項在本環境以本機檔案代替 CDN 驗證，CI 會實際連 CDN） |
| `verify_scenario_compare`／`verify_spatial`／`verify_pages`／`verify_dashboard`／`verify_home` | 9／38／65／36／53 passed |

尚未處理：GitHub Actions 提示 `actions/checkout@v4`、`setup-python@v5`、`upload-artifact@v4` 以 Node 20 為目標、已被強制改用 Node 24；建議日後升級到新版 action，並同步評估 `pages.yml`（部署設定，需核准）。

## 3. 紅線發現：真實段名仍在公開版控中（需使用者決定）

> **2026-12-26 更新**：建議 1 已依使用者指示完成（取消追蹤＋Gate 0 守衛＋測試）。建議 2（改寫歷史）仍待決定。以下為當時的紀錄。

- `local_calibration/歷史乾淨度報告.md` **仍被 git 追蹤**，內容列出真實段名作為搜尋樣式與命中次數。repo 為公開。
- `check_no_real_names.sh` 的註解寫「2026-08 已移出版控」，但只把 `/local_calibration/` 加進 `.gitignore`，**已追蹤的檔案不會因此脫離版控**；
  同一支腳本又以「CI 的乾淨 checkout 本來就沒有它」為由排除該目錄，所以 Gate 0 看不到這個檔案。
- 違反紅線 3（零真實案件資料進版控）。刪除檔案屬 MAINTENANCE 🔴，本分支**未處理**。

建議（待核准）：

1. `git rm --cached "local_calibration/歷史乾淨度報告.md"`（本機檔案保留），並在 Gate 0 加一條「`local_calibration/` 下不得有任何被追蹤的檔案」（`git ls-files local_calibration` 必須為空）。
2. 舊 commit 仍可取得該檔；若要從公開歷史移除，需改寫歷史（`git filter-repo`）並強制推送，所有 clone 需重新取得——這是使用者的決定。

## 4. Core 法規資料落差（未修改，詳見 M9.2 候選資料）

`law_db.BONUS_危老` 的時程獎勵仍為 30／20／10%（外部資料指 2025-05-12 已歸零）；Core 沒有 1.5×／1.3×／1.15× 總量上限；
`statutory_deadlines.json` 沒有危老 2027-05-31 申請期限；都更條例 §65 公布日兩份紀錄衝突。
任何修正都需先核對官方條文（`docs/architecture/M9_2_ROUTE_CANDIDATES-2026-11.md`，位於 `claude/city-context-lab`）。

## 5. 文件與程式碼漂移

| 項目 | 狀態 |
|---|---|
| `CLAUDE.md` 現況段寫「PR #42 待使用者審核」 | 已過時（#42 於 10-07、#41 於 10-10 合併）；本分支已更新，舊版備份於 `docs/backups/CLAUDE-2026-12-11.md` |
| `CLAUDE.md` 寫「真實校準一律 `/local_calibration/`（gitignored）」 | 與第 3 節事實不符，待第 3 節處理後即一致 |
| `dashboard.html`、`workspace.html`、`os-simulator.html` 沒有 `<!doctype html>`（`index.html` 已隨沙盒首頁補上） | 以 quirks mode 渲染；補上前需逐頁實測版面，列為後續 |
| `apps/web/demo-cases.js` 5,076 行（124 KB）內嵌合成示範資料 | 可改為獨立 JSON 並按需載入，非急迫 |

## 6. 進行中的工作

- `claude/city-context-lab`：合成街廓 3D 實驗頁、Gate 25、整合提案（`CITY_CONTEXT_INTEGRATION_PROPOSAL.md`）。已併入 `claude/sandbox-home`，隨 PR #45 進 main。
- `claude/sandbox-home`：依使用者 2026-12-11 指示把首頁改為沙盒式介面（建立在上一條分支之上；PR #45）。首頁＝左側合成街廓 3D（同源子頁）＋右側章節面板；示範街廓四步的數字全部由瀏覽器內 Core 算出；本機全部 Gate 通過（verify_home 75 項、verify_pages 66 項、verify_city_context 76 項）。

## 7. 建議優先序

1. ~~**第 3 節**：取消追蹤含真實段名的檔案、補 Gate 0 守衛。~~ 已完成（2026-12-26）；歷史改寫另行決定。
2. ~~合併 `claude/repo-health`，讓 CI 恢復可信。~~ 已完成：PR #44（2026-12-11）。
3. ~~審查 `claude/city-context-lab` 與 `claude/sandbox-home`（3D 首頁），決定是否部署。~~ 使用者 2026-12-11 指示合併：PR #45。
4. M9.2 官方條文核對後更新 `law_db`（黃金測試期望值若需變動須另行核准）。
5. GitHub Actions 版本升級、補 `<!doctype html>`、示範資料拆檔。
