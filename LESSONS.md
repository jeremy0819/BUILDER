# LESSONS — 踩雷教訓（格式見 governance/MAINTENANCE.md §2；超過 100 行時歸併精簡）

## 2026-07-06 改 import 只掃檔頭，漏掉深處延遲 import
症狀：app.py 頂部 import 已改 core.redcf，Streamlit 實開仍炸 `ModuleNotFoundError: calc_engine`。
根因：`app.py:725` 函式內有延遲 `from calc_engine import ...`，sed 只處理了檔頭區塊。
規則：改 import 路徑時，用 `grep -n "舊模組名" 整個檔案` 確認零殘留才算改完；
　　　驗收必須實跑（R2-3），py_compile 與 pytest 都抓不到 UI 路徑上的延遲 import。

## 2026-07-06 pkill 把自己的 shell 一起殺掉
症狀：`pkill -f "streamlit run" && 後續指令` 以 exit 144 中斷，後續 commit/push 沒跑。
根因：`pkill -f` 的 pattern 匹配到當前 shell 的指令字串本身（指令列含同字串）。
規則：kill 背景程序用獨立的一次 Bash 呼叫，不要與重要指令串在同一條 `&&` 鏈；
　　　pattern 儘量用完整啟動指令字串降低誤殺。

## 2026-12-26 Core 默默忽略放錯位置的參數
症狀：`params.建融利率` 從 3% 改 4%，投報率完全不變、沒有警告，但 `input_hash` 變了，看起來像「利率沒影響」。
根因：`recompute._組p` 只取固定幾個鍵，其餘財務率要放在 `params.財務覆寫`。
規則：接新的敏感度變數前，先直接呼叫 Core 確認結果真的會動，再做畫面。

## 2026-12-26 Playwright 版本不同，Worker 請求的歸屬不同
症狀：「對外請求都來自地圖子頁」本機過、CI 連紅兩次。
根因：CI 的 1.58 把 Web Worker 的請求記在最上層頁面，較新版記在發出的子頁。
規則：檢查請求來源時，用 CI 鎖定的版本在本機先跑一次；失敗訊息要列出網址。

## 2026-12-26 加進 .gitignore 不等於移出版控
症狀：文件寫「2026-08 已移出版控」，但含真實段名的報告到 12 月仍在公開 repo。
根因：`.gitignore` 只管還沒追蹤的檔案；Gate 0 又略過該目錄，所以沒人發現。
規則：移出版控要跑 `git ls-files <路徑>` 確認是空的；守衛略過某目錄時，必須另外檢查它沒有被追蹤。
　　　提醒 clone 的使用者先備份：取消追蹤的提交在 `git pull` 時會刪掉他們工作區的檔案。
