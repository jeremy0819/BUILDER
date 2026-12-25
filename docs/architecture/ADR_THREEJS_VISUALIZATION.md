# ADR — Three.js Visualization Dependency

日期：2026-09-23。狀態：隔離原型已驗證；正式 Viewer 導入待核准。
這不是對 `ARCHITECTURE.md` D6「零依賴」的自行改寫。

發布補充（同日使用者授權）：允許將合成原型部署於獨立 Pages 路徑 `spatial-prototype.html`。
公開版與正式頁面同源，不宣稱獨立網域／安全沙箱隔離；原型仍不讀寫案件。
2026-09-26 使用者要求執行 0.7.0 與加入合宜 3D 功能後，①新增「3D 操作展示」次要連結，維持四步主導覽。
套件只在本機／部署產物中組裝。公開版隱藏本機 Core 診斷面板；正式案件 Viewer 的依賴例外仍待核准。

2026-09-27 使用者明確要求 3D 在專案工作區內呈現，因此首頁、案件工作室與①基地頁可嵌入同一合成頁的 `?embed=1` 版本。父頁不 import Three.js、不傳遞案件資料、hash 或選配資料；子文件仍只載入固定合成 fixture。這是同源子文件的呈現隔離，並非安全沙箱。頁面持續標示「合成場景 · 非本案量體」，不將展示改稱正式案件 Viewer；②③④不需要此依賴。

2026-12-11 使用者指示「將 BUILDER 首頁改為沙盒介面」（分支 `claude/sandbox-home`，未合併前不部署）：首頁左側以同源 iframe 嵌入合成街廓實驗頁（`tools/city-context-lab/`，`city-context-lab.html?embed=1&stage=1`），右側為章節面板。延續 09-27 的原則：父頁不 import Three.js、不傳案件資料；子頁只接受同源父頁的「情境＋示範塔樓層數」幾何指令，資源預算不變（每幀 ≤ 12 draw calls、< 2,000 triangles，預覽超出樓層時多 1 個量體）。這同時是對第二個合成實驗頁的核准；合併前請確認。

2026-12-25 使用者指示「優化當前介面，整體使用上太複雜……介面要再有設計感」（分支 `claude/model-desk`，未合併前不部署）：首頁改嵌專用舞台頁 `city-stage.html`（原始檔 `tools/city-context-lab/stage.html|css|mjs`），取代前一則的 `embed=1&stage=1` 模式；該模式的程式已自 `lab.mjs` 移除。舞台與實驗頁共用同一份合成 fixture、同一套 vendor、CSP 與 import map。父頁仍不載入 Three.js，只以同源 `postMessage` 傳遞畫面狀態：情境、示範塔樓的樓層數、以 Core 回傳比例切分的雙色段、標籤文字與鏡頭位置；不傳案件資料。舞台不計算、不讀案件、不寫儲存。

**舞台資源預算（與下方原型／實驗頁預算分開，待使用者確認）**：draw calls ≤ 16、triangles < 8,000（實測 6／約 2,500）；像素比上限 1.5；按需 render，閒置不渲染。與「無動態陰影、無動畫」的差異有兩項：(1) 使用一張靜態陰影圖，`autoUpdate=false`，只在幾何改變時重算一次；(2) 切換時有短暫的鏡頭移動與量體生長，結束即停止渲染，系統設定「減少動態效果」時直接跳到結果。仍無貼圖、外部模型、外部請求。低階手機實機效能尚未量測。

## 決策範圍

允許在 `tools/spatial-prototype/` 建立 synthetic-only 測試頁，以獨立 loopback origin 運行。
原始碼不放進 `apps/web/`、不新增主要操作步驟，不讓 Three.js 成為 Core 或四步流程的必要依賴。
原型用既有 Core Worker 做一次合成運算共存測試，但不把該運算結果綁到展示幾何。

## 依賴與供應鏈

| 問題 | 本輪決定 |
|---|---|
| 固定版本 | Three.js 0.180.0；不是「永遠最新」，升級要重驗 hash 與互動 |
| 來源 | 官方 npm three package，`three.lock.json` 固定 tarball URL、SHA-512 及四個檔案 SHA-256 |
| 載入 | 同源原生 ES modules + 固定 import map；無 bundler，無框架 |
| 最小檔案 | three.module.min.js、three.core.min.js、OrbitControls.js、LICENSE |
| 大小 | 實測合計 759,816 bytes（含 LICENSE，未壓縮），預算上限 1,200,000 bytes |
| Repository | 只提交工具、lock、合成 fixture；下載物在既有 ignored `tools/browser/artifacts/spatial-vendor/` |
| 安裝 | `python tools/prepare_spatial_prototype.py`；限制壓縮檔大小、僅抽取明確列舉的普通檔案、驗證完整性 |
| 啟動檢查 | `--check` 可離線驗證四檔；server 啟動先驗證，損壞即拒絕 |
| License | 官方 r180 為 MIT；本機保留原 LICENSE。正式散布的授權檢核待正式導入決議 |
| 更新安全 | 完整性不代表無漏洞；正式導入前需依固定版本重新做依賴安全檢視 |

## Offline／CSP／Deployment

預先備妥本機檔案後不需要外部 API、CDN、字型、材質或圖磚。
「可離線」指本機 HTTP server + 已準備資源，不宣稱 `file://` 或未安裝資源也能啟動。
本機資源缺失明示 fallback，永不偷偷連 CDN。安裝步驟需要網路，但只下載公開套件、不攜案件資料。

隔離 server 綁 `127.0.0.1`；禁目錄列表、路徑逃逸、外部連線、iframe 與表單送出。
CSP `script-src 'self'` 搭配固定 import-map hash；`wasm-unsafe-eval` 只為既有 Pyodide 共存。
不開放 `unsafe-eval`、通配遠端網域或動態搜尋代理。
公開合成頁以 CSP meta 保留限制與固定 import-map hash；Pages 不部署測試 server。
正式四步 CSP 與 Pyodide runtime 供應方式不變；Pages 僅增加原型組裝步驟。

## Mobile／資源釋放

Orthographic Camera + OrbitControls；旋轉／縮放／平移／重置／選取均只改視角。
無材質貼圖、動態陰影、人物、動畫或外部模型。像素比上限 1.5；按需 render，閒置不持續渲染。
scene 預算：draw calls <= 12、triangles < 2,000。ResizeObserver、controls、geometry、material 在離頁清理。
桌機與手機 viewport 驗證畫布像素非空、相機操作、觸控、文字不溢出。
本輪 Chromium 行動模擬不是實體手機 GPU 效能證明；正式接受前要補低階 Android／iOS 實機量測。

## Fallback

WebGL 缺失、context loss、依賴缺失：顯示明確狀態，停用相機控制，保留既有合成物件資料。
不改用假 3D，不用截圖冒充可操作模型。正式版亦需保留原本面積／表格路徑。

## 撤回與正式導入

移除展示 iframe 與入口即可撤回；案件計算與表格不依賴原型。
正式導入需要使用者核准 D6 的有限例外、供應與授權方式、空間契約及真實來源驗證。
不以原型跑通等同正式架構接受，也不把 OS 0.7.0 的發布日期當成核准。

## 官方來源

- [Three.js installation](https://threejs.org/manual/pages/installation.html)：模組與 addons 需正確載入及版本一致。
- [r180 LICENSE](https://raw.githubusercontent.com/mrdoob/three.js/r180/LICENSE)：固定版本授權原文。
- [npm 0.180.0 metadata](https://registry.npmjs.org/three/0.180.0)：套件版本、完整性與授權資訊。
