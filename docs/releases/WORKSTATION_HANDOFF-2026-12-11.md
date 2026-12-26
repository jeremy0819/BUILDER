# 交接計畫（2026-12-11）

> 已由 `WORKSTATION_HANDOFF-2026-12-26.md` 取代；環境注意事項 §6 仍適用。

給下一位代理。先讀 `CLAUDE.md` 與 `governance/MODEL_DISPATCH.md`；本文件只交代這一輪的狀態、待決事項與下一步。
全庫盤點見 `docs/architecture/REPO_STATUS-2026-12.md`。

## 1. 現況一覽

| 位置 | 內容 | 狀態 |
|---|---|---|
| `main`（`a4eb9df`，2026-10-10） | 最後一次合併 | 未變動；CI 自 10-10 起紅 |
| `claude/repo-health` | CI 固定 ubuntu-24.04、修三處瀏覽器測試競態、`CLAUDE.md` 現況更新（備份在 `docs/backups/`）、`REPO_STATUS-2026-12.md` | 已推送；GitHub CI **綠**（run 48707638322） |
| `claude/city-context-lab` | 合成街廓 3D 實驗頁（`tools/city-context-lab/`）、Gate 25、整合提案、M9.2 法規候選資料 | 已推送；舊 CI 紅是 runner 問題，修正在 repo-health |
| `claude/sandbox-home` | 上一條＋合併 repo-health；**首頁改為沙盒介面**（使用者 2026-12-11 指示） | 已推送；本機全部 Gate 通過，GitHub CI 見下方「CI」 |
| 知識庫 `jeremy0819/architecture-study-notes`，分支 `claude/city-renewal-sandbox` | 〈25 城市更新沙盒〉、沙盒網站原始碼、BUILDER 四步與房市章、產生工具 | 已推送 |
| 城市更新沙盒（artifact） | https://claude.ai/artifact/YEM9AHxjfc1mSkHV8nzyVj ，version 3，公開連結 | 已發布 |
| 房市儀表板（artifact） | https://claude.ai/artifact/N9HnLsT8NB46aZa8f2hQm2 ，資料到 2026-11-21 | 已發布 |

合併順序建議：`claude/repo-health` → `claude/sandbox-home`（已含 city-context-lab）。**沒有開 PR**；使用者要求才開。

## 2. 首頁沙盒介面（`claude/sandbox-home`）怎麼運作

- 版面：左側同源 iframe `city-context-lab.html?embed=1&stage=1`（首頁本身不載入 three.js）；右側章節面板。手機改上下排列。
- 章節：
  - **工作台**：原首頁全部內容與元素 id，流程不變（verify_home 原 53 項照過）。
  - **示範街廓・四步**：`apps/web/demo-block.js` 只提供輸入表（由 `tools/build_demo_block.py` 從 `tools/demo-block/source.json` 與 Core 產生）；
    首頁挑表後送進與工作台**共用**的瀏覽器內 Core（`window.HomeCore.runtime().decide`），畫面上的數字全是 Core 的 result／decision。
    設計超出允建容積時，以 postMessage 通知 3D 子頁畫紅色樓層。
  - **房市**：`apps/web/market-snapshot.js`，房市儀表板 2026-11-21 快照，只顯示不換算。
  - **教學沙盒**：連到 artifact；逐項獎勵、日照、簡化分回、城市模擬使用教學公式，刻意不放進 BUILDER（紅線 1）。
- 子頁只接受同源父頁的 `{type:"builder-stage", scenario, tower:{floors, fit, typH}}`；本機實驗頁伺服器為 `frame-ancestors 'self'`。
- 組裝：`tools/build_pages.py` 的 `CITY_LAB_FILES`；本機預覽 `tools/serve_web.py`；Gate 4 認得 Pages 組裝頁（`tools/check_web_links.py` 的 `組裝頁`）。

## 3. 待使用者決定（不要自行處理）

1. **紅線 3：`local_calibration/歷史乾淨度報告.md` 仍在公開版控**，內含真實段名。建議 `git rm --cached` 並在 Gate 0 加「`local_calibration/` 不得有追蹤檔」；
   是否改寫歷史（`git filter-repo`＋強制推送）由使用者決定。刪除檔案屬 MAINTENANCE 🔴。
2. 合併 `claude/sandbox-home` 即部署首頁到 Pages（部署屬 🔴）。ADR 已補記 2026-12-11 指示，等使用者確認（含「第二個 Three.js 實驗頁」）。
3. `law_db` 危老時程獎勵（仍為 30／20／10%）、總量上限、危老 2027-05-31 期限、§65 公布日衝突：需官方條文核對後再改；黃金測試期望值變動需另行核准。
4. 是否把 `pages.yml` 也固定 runner、升級 GitHub Actions 版本（部署設定，🔴）。

## 4. 下一步（依序）

| # | 工作 | 完成條件 |
|---|---|---|
| 1 | 確認 `claude/sandbox-home` GitHub CI 結果；紅就照「Driving a PR to green」規則修 | CI 綠 |
| 2 | 使用者核准後處理第 3 節第 1 項（取消追蹤＋Gate 0 守衛） | `git ls-files local_calibration` 為空；Gate 0 有對應自我測試 |
| 3 | 使用者要求時開 PR（repo-health 先、sandbox-home 後），PR 描述列出部署影響與 ADR 補記 | PR 建立並訂閱 CI |
| 4 | 合併後更新 `CLAUDE.md` 現況段：Gate 數改為 **28 steps／27 個 Gate 編號**（Gate 25 加入），PR 狀態 | `python tools/check_ci_gates.py` 通過；改前備份 |
| 5 | 首頁沙盒後續：桌機版 3D 工具列兩列可再收合（嵌入模式的「更多」選單，比照 spatial-prototype）；淺色主題下實驗頁仍是深色 | verify_home／verify_city_context 增加對應檢查 |
| 6 | M9.2：法規候選資料逐列核對官方條文（`docs/architecture/M9_2_ROUTE_CANDIDATES-2026-11.md`） | 每列有官方出處；未核對前不改 Core |
| 7 | 補 `<!doctype html>`：`dashboard.html`、`workspace.html`、`os-simulator.html`（首頁已補）；逐頁實測版面 | 各頁 verify 照過 |

## 5. 驗證方式（本機）

```bash
export PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome PYTHON=python3
python tools/prepare_spatial_prototype.py
python tools/prepare_pyodide.py        # 雲端環境擋 cdn.jsdelivr.net，見下方
python -m pytest -q                    # sandbox-home：309 passed
node tests/web/test_home_sandbox.mjs   # 11 passed
node tests/web/test_city_context_lab.mjs   # 51 passed
node tools/browser/verify_home.mjs     # 75 passed
node tools/browser/verify_city_context.mjs # 76 passed
node tools/browser/verify_pages.mjs    # 66 passed
node tools/browser/verify.mjs          # 133 passed（CDN 備援一項需能連 jsDelivr）
```

其餘 Gate 指令以 `.github/workflows/ci.yml` 為準。

## 6. 環境注意事項（雲端代理）

- `cdn.jsdelivr.net` 被網路政策擋：Pyodide 0.26.4 可從 GitHub release（`pyodide-0.26.4.tar.bz2`）取出 lock 列出的 12 個檔放進
  `tools/browser/artifacts/runtime/pyodide-0.26.4/`，再跑 `prepare_pyodide.py` 以 SHA-256 核對（不會重新下載）。
- `verify.mjs` 的「本機缺 runtime 時退回 CDN」一項需要 jsDelivr；本機可複製成未追蹤的 `tools/browser/verify.local.mjs`，
  只在那一個 context 把 CDN 路徑導向本機檔（加進 `.git/info/exclude`，不可提交）。
- GitHub：`gh api` REST 可用（PR、check-runs、actions runs）；GraphQL 型的 `gh pr` 指令不可用。
- 這個 clone 的 `remote.origin.fetch` 只對應部分分支；新分支要 `git config --add remote.origin.fetch "+refs/heads/<branch>:refs/remotes/origin/<branch>"`，
  否則 `git status` 看不到上游、Stop hook 會誤報「未推送」。
- artifact（claude.ai 連結）用 Artifact 工具讀寫；房市儀表板是 Data 型別，資料用 ArtifactData 寫入資料集，不要發布檔案。

## 7. 紅線提醒

公式只在 `core/redcf`（首頁與實驗頁不得換算 Core 欄位）；凍結 Schema 位元組不變；零真實案件資料（含檔名與 commit 訊息）；
改公式必跑 pytest；`simulator.html` 封版；Workspace 不自行推論。部署設定、刪檔、`governance/`、`ARCHITECTURE.md` 動前先問。
