# CHANGELOG — Urban Renewal OS（core/redcf）

> 記錄 CORE_VERSION 的每次變動（VERSION_POLICY：公式、費率、law_db、合約結構變動才 bump）。
> UI 版本（app.py v4.x）與 OS release tag（os-vX.Y.Z）另有軸線，不在此表。

## Core 0.10.1 — 2027-01-01（`claude/rule-status`，待合併）

起因：十二種專業角色的第三輪測試。**計算公式沒有變**，舊案件的數字與 `input_hash` 不變；改的是提醒和說明。網站的修正列在審查文件 E46–E58。

- **判定附理由**（`explain_decision`）：說出判 GO、CAUTION 或 STOP 是因為哪個數字、下一步做什麼、整案照目前條件會不會虧錢、缺哪幾個欄位。判定的合約與規則沒有改。
- **送審結果多帶 `trial_loan`**：試算用的貸款成數、利率、年期、平均動用比例與利息金額。
- **提醒改寫或新增**：`JOINT_SPLIT` 說明算出來的比例是上限，不是建議；`SPLIT_LOOKS_SMALL`（分配比例低於 1%，多半是把六成填成 0.6）；
  費用欄大於總銷時提醒 `PRICE_UNIT`（多半是把元填成萬元）。
- **市況模擬**：行政區近一年賣不到 30 戶時，也標樣本太少。**風險演練**：營造漲幅可以填到小數一位。

## Core 0.10.0 — 2026-12-30（2027-01-01 合併到 `main`）

起因：使用者指定的四件事，以及 2026-12-30 裁決「權利變換改用新公式，合建維持 2%」。舊案件的 `input_hash` 不變；
**判定、送審口徑，以及權利變換的試算（共同負擔、分回、投報率）會變**。合建、買賣、危老的試算不變。

- **判定引擎 0.3.0：不賺錢的案子不會是 GO。** 期望值在成功那一側沒有扣掉投入，賠 500 萬的案子在後期會判成 GO。
  現在投入整筆扣。舊的判定綁著舊的 Core 版本，打開時會要求重算。地主的分回改讀 Core 的結果，不再用共負比回推。
- **合建的分配比例**（`params.地主分配比例`，0–1，按總銷價值分）：地主分回照比例，成本由建商出，`return_rate` 是建商利潤÷總成本。
  提醒 `JOINT_SPLIT` 說明建商賺賠多少、地主分到多少時打平；建商會虧就是紅色等級。沒填時維持 `DEVELOPER_SHARE_MISSING`；
  不是合建卻填了，提醒 `SPLIT_NOT_USED`。
- **四個選填費用**：`拆除費用`、`其他工程費用` 進工程費用（A，會加算融資利息，不加算管維費），`鑽探費用`、`鄰房鑑定費用` 進權變費用（C）。
  放在哪一類照新北市權利變換計畫範本第 10-1、10-2 頁。沒填就是 0。
- **權利變換的營業稅改照財政部原文，試算和送審共用同一個公式**（`calc_權變營業稅`）：109 年 9 月 14 日台財稅字第 10900611910 號令
  第 1 點第 1 款，（總價值−共同負擔）×（不含營業稅的共同負擔÷總價值）×5%。原本用房地總銷的 2%，稅額是新算法的 1.5 到 1.7 倍。
  測試用的虛構案（房價 70 萬）：試算投報率 108.7%→111.5%，送審共負比 47.3%→46.6%。
- **合建、買賣、危老維持房地總銷的 2% 概算**：那份號令只管權利變換。`財務率預設["營業稅率"]` 由 0.02 改成 `None`（＝照規則決定），
  2% 移到 `營業稅概算率`。案件在 `財務覆寫` 自己填的稅率照填的算，黃金測試的期望值沒有改。
- `recompute_review` 多帶 `trial_vat`：試算的稅額、比率，以及是不是使用者自己填的。

## Core 0.9.1 — 2026-12-29（已合併，`main` `993de73`）

起因：同一批十二種專業角色的第二輪測試。**計算公式沒有變**，舊案件的數字與 `input_hash` 不變；改的是輸入檢查、提醒與規則說明。網站的修正列在審查文件 E36–E45。

- **輸入檢查**：地主戶數要是 1 以上的整數。原本 0 戶或 2.5 戶會被網頁默默改掉。
- **新提醒**：`PRICE_UNIT`（單價高得不像萬元）、`BASEMENT_OVER_SITE`（地下室比基地大）、`PARKING_WITHOUT_BASEMENT`（沒有地下室卻賣車位）。
- **共負比提醒**：自己買地的合建不再寫「地主通常較難接受」。
- **同意規則說明**：危老的全體同意與撤回、免計人數、未劃定地區；門檻數字不變。
- **風險演練**（牌組 0.3.0）：利率上限的代價也算進土地貸款；價格下跌多一個「等了但沒回來」的結果。
- **送審口徑**帶出利率是哪個月的（`rate_as_of`）；市況模擬的情境名稱寫出倍數。

## Core 0.9.0 — 2026-12-27（已合併，`main` `9909c18`）

起因：使用者要求用十二種專業角色各測一次。以下是會改變結果或提醒的部分，網站的修正列在審查文件 E21–E30。

- **都更合建改用全體同意**（都市更新條例第 43 條）。原本套用權利變換的五分之四，會少算需要的戶數。
- **不可能的輸入直接說明原因**（新檔 `inputs.py`）：負數、非數字、基地面積 0、超過 1,000 公頃、廣場比基地大、公設比 100% 以上。試算和推樓層都先過這一關。
- **輸入彼此對不起來時提醒**，照算不擋：`SLAB_OVER_SITE`、`SHOP_OVER_SALEABLE`、`SALEABLE_OVER_FLOOR`、`PARKING_OVER_BASEMENT`、`DEVELOPER_SHARE_MISSING`（合建沒扣建商的那一份）。
- **危老獎勵上限依基地大小算**：30% 加規模獎勵 0–10%。原本一律 40%，小基地填太高不會提醒。
- **共負比的提醒改寫**：說明 45% 與 50% 是本工具的參考線，不是法規標準。數值不變。
- **風險演練**：有圖說面積表的案件，選「縮小上面的樓層」會真的縮樓板；延後的情境也計入土地貸款利息（原本只算建融）。
- **市況模擬**（合約 `market-scenario-0.2`）：房子賣光時，庫存月數用假設的銷售速度算。原本會變成「賣不動」，房價反而大跌。碰到歷史邊界時寫「或更低／或更高」。
- 公開展覽的依據改為第 32 條第 3 項（對照全國法規資料庫）。

## Core 0.8.0 — 2026-12-26（已合併，`main` `43feb67`）

起因：使用者拿一件已送審的實案和我們的試算對照，試算的共同負擔比少了約 10 個百分點。實案資料不進版控，以下只寫做法。

- **共同負擔新增「H 容積移轉費用」**（`params.容積移轉費用`，單位萬）。沒填就是 0，舊案件的數字與 `input_hash` 都不變。
  有移入容積卻沒填費用、也沒填土地成本時，提醒 `TRANSFER_COST_MISSING`。
- **新增送審口徑的共同負擔**（`recompute_review`，合約 `review-cost-0.1`）：利息與管理費照新北市提列基準逐項算，和原本的試算並列，不取代它。
  公式已對照市府範本；**費率級距、施工月數與利率取自實務試算表，還沒核對提列基準原文**，都在 `review_cost_basis.json`。
- **總樓地板太小時提醒**（`GROSS_FLOOR_LOW`）：低於計入容積的 1.5 倍，多半是地下室、梯廳、機電沒畫，營造費會少算。示範案 C 因此多一則提醒，數字不變。
- **依容積推樓層改由 Core 做**（`massing.fit_typical_floors`），首頁不再逐層呼叫。
- 同意規則新增「新北市防災都更專案」：超過十分之八。
- 首頁預設量體改掉：原本 7 層加 1 層地下室，總樓地板只有計入容積的 1.2 倍；現在樓層由 Core 推、地下 3 層、車位依地下室大小，比例 1.79。
  **首頁預設案共同負擔比 39.0%→47.9%，投報率 156.7%→108.7%**。已存的案件不變。
- 首頁對話框看得懂「同意要幾戶」「地下幾層」「車位幾個」「容積移轉費用」「防災都更」；同一區路段價差大時會說明，不建議直接用全區中位數。

## Core 0.7.2 — 2026-12-26（已合併，`main` `43feb67`）

- **危老獎勵上限表改成現行條文**（使用者指示）：時程 30%→0%（條例第 6 條第 2 項，施行滿 8 年後新申請案已無時程獎勵）、智慧建築 5%→10%；
  補上原本漏列的退縮 10%、無障礙 5%、公共設施 5%，條號改依危老條例（112-12-06）與容積獎勵辦法（114-03-04）。只影響 Streamlit 版的逐項查核。
- 危老範本 B、D 的獎勵拆解改用現行項目，合計不變（36%、40%），所以黃金值與所有投報率都沒有變。兩案的規模獎勵比依面積可得的略高，因為總獎勵率由黃金測試固定。
- 同批首頁變更（不影響 Core）：點到台北市的地會說出使用分區與上限；桃園區一帶會判斷屬於 12 份細部計畫的哪一份；高雄市列出全市各分區上限。和段名守衛同字的公開路名補上路段行情。

## Core 0.7.1 — 2026-12-26（已合併，`main` `e7ef46d`）

- **獎勵率超過法定一般上限時提醒**（`BONUS_OVER_CAP`，黃燈）：都更 50%（都市更新條例第 65 條）、危老 40%（危老條例第 6 條，30% 加時程與規模最多 10%）。
  上限寫在 `law_db.BONUS_TOTAL_CAP`，已對照全國法規資料庫條文。只提醒，不改任何數字，因為原容積較高、高氯離子、策略性更新地區另有規定。
  示範案 C（86%）與《整合人》「積極拉滿」（52%）因此多一則提醒；投報率等欄位都沒有變。
- **剛好用滿容積不再被判成超出**：超出的判斷改看小數第二位以後的結果。首頁組輸入時，每層面積改為捨去到小數第二位；原本四捨五入會讓梯廳、陽台超過免計基準一點點，
  結果「找容積用滿的樓層數」會少一整層。

## Core 0.7.0 — 2026-12-26（已合併，`main` `335adfd`）

- **銷售坪數改用「允建容積」與「實際計入容積」中較小的那個**（使用者同意）。原本只看允建容積，營造費卻依畫出來的樓板算，所以樓層越少投報率越高。
  容積已畫滿或超出的案件數字不變（示範案 A、C、D）；沒畫滿的會下降：示範案 B 剩 620 ㎡，97.0%→77.2%；首頁預設案 158.55%→156.73%，同案只畫 3 層 238%→114%。
  `calc_坪效` 新增必填參數 `計入容積`，舊的呼叫方式會直接報錯。黃金值 `min_input` 銷售坪數 1461.5→1336.1；《整合人》「積極拉滿」投報率 58.9%→52.2%。
- **同意門檻改成單一來源** `core/redcf/consent_rules.json`＋`consent.py`（使用者提供第 37 條整理）：未劃定地區 4/5、更新地區內 3/4、第 7 條劃定與公辦 1/2，都是「超過」；危老全體同意。
  原本前後端各寫一份 80% 與 75%。首頁可選劃定方式，存進案件；它不影響財務數字，也不改變 `input_hash`。面積比率尚未計算，畫面有寫明。
- 決策與策略引擎在沒有指定門檻時的預設，由 75% 改為 80%。
- 用 0.6.0 算過的案件會標示為舊版快照；從首頁打開會用 0.7.0 重算，按「採用」才寫回。

## Unreleased — 2026-09-26 OS 0.7.0 工作批次

- 2026-12-27 市況模擬（使用者指示，分支 `claude/market-scenario`，未合併前不部署）：首頁「房市與政策」最上面，選縣市、假設一年賣幾戶與推幾戶，推算三年的預售庫存、賣完要幾個月與房價，
  並可拿模擬後的房價重算開發試算。新模組 `core/redcf/market_scenario.py`，依據 `market_basis.json` 0.1.0 由 `tools/build_market_basis.py` 從內政部開放資料算出。不改既有公式，CORE_VERSION 不變。做法、誤差與限制見 `docs/architecture/ADR_LIVE_LAND_MAP.md`「市況模擬」。
- 2026-12-26 工程審查與風險演練（分支 `claude/engineer-critique`，未合併前不部署）：首頁新增「風險演練」，題材取自《整合人》，數字由新模組 `core/redcf/risk_drill.py` 逐關重算（事件牌自有版本 0.1.0，公式與 CORE_VERSION 不變）。修正從首頁修改舊案件會清掉清冊、店舖、樓板與財務覆寫。結果下方列出仍是預設值的欄位與兩種口徑限制。新增 CI Gate 28（太長的行與被吞掉的錯誤只准減少）。審查結論見 `docs/architecture/ENGINEERING_REVIEW-2026-12.md`。
- 2026-12-26 首頁改為全台土地策略儀表板（使用者指示，分支 `claude/land-strategy`，未合併前不部署）：3D 地圖由單一街廓擴大到全台，疊上國土測繪中心九個公開圖層、近 30 天地震與實價登錄行情；點地圖即時查地段、地政事務所與現況用途。取消分頁，改成一張策略卡與規則式對話框，新增情境比較、逐層找容積用滿的樓層數、描基地範圍與策略摘要。所有開發數字仍由 Core 計算。取代 M8.5 方案 B，見 `docs/architecture/ADR_LIVE_LAND_MAP.md`。Core／Schema／版本號不變。
- 2026-12-25 首頁簡化為「模型桌」（使用者指示，分支未合併前不部署）：分頁由四章改為「看城市／算開發／我的案件」，少用的連結、主題切換與模型資訊收進「更多」。第一次來先看城市，有案件的人直接回到「我的案件」。3D 改用專用舞台頁 `city-stage.html`，房市五個主題以標籤標在模型上並可點開；街廓四種更新路徑可切換。示範四步仍由瀏覽器內 Core 計算，流程與數字不變；房市數字並列時標示「不進入計算」。瀏覽器上一頁可回到前一個畫面。
- 2026-12-25 房市快照更新到儀表板 2026-12-12 版，另以 `supplement` 補登 2026-12-17 央行理監事會決議（依新聞報導，公告原文未逐條核對，畫面有註明）。首頁數字改用自帶的 Barlow Semi Condensed 字型（SIL OFL 1.1，`apps/web/fonts/`）。Core／凍結 Schema／部署設定不變。

- 2026-12-11 首頁改為沙盒介面（使用者指示）：左側同源嵌入合成街廓 3D（`city-context-lab.html?embed=1&stage=1`，首頁本身不載入 three.js），右側章節面板＝工作台（原首頁內容與流程不變）／示範街廓・四步（示範輸入表 `apps/web/demo-block.js` 送進與工作台共用的瀏覽器內 Core，數字全為 Core 結果；設計超出允建容積時 3D 以紅色樓層預覽）／房市（儀表板 2026-11-21 快照）／教學沙盒（逐項獎勵、日照、城市模擬留在 BUILDER 外）。Pages 組裝與本機預覽加入實驗頁；Gate 4 認得組裝頁；新增 `test_home_sandbox.mjs`（Gate 18）、`test_demo_block.py`、首頁與 Pages 瀏覽器檢查。Core、凍結 Schema 不變。
- 2026-12-11 CI 修正：固定 ubuntu-24.04（26.04 無法安裝 Playwright 瀏覽器）、修正三處瀏覽器測試時序競態；新增 `docs/architecture/REPO_STATUS-2026-12.md` 全庫盤點。

- 2026-11-21 新增獨立、說明用的合成「街廓情境 3D」實驗頁（`tools/city-context-lab/`，第二個 Three.js 實驗頁，合併前需核准 ADR 範圍延伸）：同一合成老街廓切換現況／老宅延壽／危老／都更並可和現況左右對照，附分區、道路層級、步行、防災與合成屋齡分組圖層及圖例。只呈現合成幾何，不計算容積、財務或法規門檻，不判定申請資格；沿用 three 0.180 供應鏈，資源預算以每一幀計（含對照模式，≤12 draw calls、<2,000 triangles、無陰影、無貼圖；實測最差 9 calls、1,578 triangles）。新增 Gate 25（字詞與存取防護，非公式偵測）與 Gate 19 瀏覽器驗證；未接四步、未進 Pages（組裝與嵌入待核准）。整合提案與法規路徑候選資料見 `docs/architecture/CITY_CONTEXT_INTEGRATION_PROPOSAL.md`、`docs/architecture/M9_2_ROUTE_CANDIDATES-2026-11.md`。Core、凍結 Schema、部署設定不變。

- 2026-10-07 整合主管 Dashboard／建案引導與 main 的 M9 候選證據交付；兩份新增契約共同納入凍結檢核，合計 24 檔。待審核分支不代表已部署。

- 2026-10-06 M9 Evidence & Calibration 基礎：新增未核驗候選證據契約與本機追加式紀錄面板；同步 M7／M8／M9 路線敘事，加入證據類型 CI 門檻。Core 與既有 Project Schema 不變。

- 2026-10-05 首頁新增本機 Lucide 圖示與三段數字建案提示；建案與四步工作分開，未儲存草稿不可誤進舊案件。補上儲存失敗重試、重複輸入的案件 ID 碰撞防護，並限制示範升級為已索取集合。新增 34 項狀態與 53 項真瀏覽器驗證；Core／凍結 Schema／部署設定不變。詳見 `docs/releases/HOME_ONBOARDING-2026-10-05.md`。

- 2026-10-05 主管 Dashboard 與四步 Workspace 分家：新增唯讀案件／期間／指標查詢、六項摘要、時間序列、Core 成本科目比較與事件追溯。3D 與編輯不進主管頁。
- 歷史重播明示現行 Core 版本；已採用事件與方案建立分開，缺完整輸入保留缺口，不推估建商利潤或淨資金缺口。新增 dashboard-0.1 獨立查詢契約、23 檔凍結；既有公式與 22 檔契約不變。詳見 `docs/releases/EXECUTIVE_DASHBOARD-2026-10-05.md`。

- 2026-10-01 ③④介面收斂：住戶清冊與單戶事件改為可收合，新增戶別／家族搜尋與狀態篩選；記錄後保留展開、篩選與鍵盤焦點。④觀察與財務假設收合，優先行動獨立呈現，縮短決策圖並確認文字完整。
- 完整四步與逐戶操作至沙盤結算，確認模擬不改寫實際同意紀錄；詳見 `docs/releases/PEOPLE_DECISION_UX-2026-10-01.md`。

- 2026-09-30 開發輸入：①新增分案地塊草圖、既有本機地籍底圖與土地查核欄位；②接回 Core 成本科目及八期均勻分期，嚴格綁定輸入及版本，未宣稱完整淨現金流。
- ③推演改為每週八點、角色與接觸歷史差異化台詞；逐戶同意事實與事件同步至四步及策略輸入。補上修改失效、示範升級保留附件、手機導覽穩定與產品頁統一樣式。
- 新增獨立 site-intake／cashflow-view 0.1 契約，凍結表二十至二十二份；既有 Core 公式與凍結契約未改。詳見 `docs/releases/DEVELOPMENT_INTAKE_REPORT-2026-09-30.md`。

- 2026-09-27 介面接續：首頁、案件工作室與①直接呈現合成 3D 工作台；父頁不傳遞案件資料，場景持續標示非本案量體。新增嵌入物件來源檢視，沿用 WebGL fallback。
- 首頁與四步改為綠／橘配色、中央視窗與工具列，簡化重複標語；保留鍵盤焦點、窄版操作與減少動態效果設定。

- 將 Workspace 單案工具抽成共用面板，接回四步；舊連結轉到對應工具，③區分案件紀錄與示意推演。
- 面板儲存失敗保留輸入；跨分頁更新提示重新讀取；歸因拒收已過時的非同步回應。
- ①提供獨立合成 3D 展示入口，增加物件聚焦、可見性、完整重置、操作說明與座標／來源對照。
- 延續 Schema Audit 與幾何、選配溯源提案；沒有幾何的案件維持樓層面積示意。Core、凍結 Schema 與發布版號未變。

## Unreleased — 2026-09-25 本機備份還原驗證

- 完整備份拒絕損壞的案件映射與紀錄、重複或空白索引，以及原型繼承鍵；驗證失敗時不進入儲存寫入。
- 新增 13 項前端回歸案例及瀏覽器檔案匯入案例；新增驗證機制與憑證邊界文件。
- 這是備份輸入邊界修正，Core／凍結 schema／release 版本不變，尚未發布。

## 0.6.0（續）— 2026-09-09（Decision v0.2：溯源身分改為二元組）

> **CORE_VERSION 不再 bump**，仍為 0.6.0。理由：0.6.0 尚未打 tag、無任何消費端跑過，
> 把本次併進同一個未發布版本，`os-v0.6.0` 就是一次完整自洽的「溯源語意升級」——
> 鍵的**穩定性**（上節的數值正規化）與鍵的**完整性**（本節的二元組）同時到位。
> 拆成兩版會產生一個沒人用過的幽靈版號。

**問題**：快照的身分本來就是「哪一份輸入」×「哪一版公式」兩件事，
但 `matchDecision()` 只比 `input_hash`。於是同一份輸入、不同 Core 版本算出的 verdict
會被判定相符——而畫面只顯示「已綁定」，**不會報錯**。上節的正規化讓這個鍵更可靠，
反而放大了單鍵誤用的風險，故兩者必須在同一個 release 前一起收斂。

- **新增 `schemas/decision.schema.v0.2.json`**（新增檔；v0.1 位元組續凍）：必填 `core_version`。
- **`core/redcf/decision.py`**：`ENGINE_VERSION` 0.1.0 → **0.2.0**。
  · `decide()` 輸出補 `core_version`，**verbatim 取自 `result.core_version`**——
    不得回填執行中的 `CORE_VERSION`（那記錄的是「誰在跑」，不是「我消費的這份結果是誰算的」）；
    取不到標 `"unknown"` 並記入 `insufficient_fields`，不臆造。
  · 新增 `snapshot_matches()` / `match_snapshot_in()`：比對規則由 **Core** 擁有，
    UI 只是鏡像——UI 不得自行發明綁定邏輯。
- **三個邊界情形依使用者裁決一律從嚴**：
  · `core_version` 為 `"unknown"`（v0.1 舊檔）→ **拒絕綁定**，不提供「僅供參考」的軟綁定。
  · 快照與 decision 版本不同 → **視為不相符**。
  · 只有 patch 差（0.6.0 vs 0.6.1）→ **仍不相符**；整串比對，**不拆 semver**。
    公式相容與否不該由版號字面推定——patch 也可能改係數。
- **凍結清單三處同步**：`check_schema_freeze.py`（19→20 檔）／`VERSION_POLICY §1`／`CHECKLIST §C`。
- 測試：pytest 234 → 253；workspace headless 49 → 61。

---

## 0.6.0 — 2026-08-13（`input_hash` 數值正規化：溯源鍵跨語言邊界穩定）

> **版本裁定（使用者核准）**：依 `docs/architecture/DECISION-input_hash_canonicalization.md`
> 方案 A，在 Core 的 `input_hash()` 定義處處理。**Project Schema 零變更**、
> 既有凍結 schema 位元組不動、Core 計算公式零變動（容積／坪效／共負／投報／估值
> 期望值全部不變，234 pytest 綠可證）。

**問題**：`input_hash` 雜湊的是 **Python 的型別表示**而非**數值**——`65.0` 與 `65`
產生不同雜湊。那是 `json.dumps` 保留 int/float 型別的實作細節洩漏進溯源契約；
在本領域，`65.0` 與 `65` 是同一個單價、同一塊樓板面積。

**為何非修不可**：JavaScript **沒有 int／float 之分**（`65.0` 在 JS 裡就是 `65`），
故任何 engine 一經 postMessage／localStorage／IndexedDB／`JSON.stringify` 往返，
整數值浮點即永久塌陷為整數，雜湊隨之改變。M5.5 B1 起「同一份 Core 在瀏覽器內執行」
是既定架構，溯源鍵就必須跨邊界穩定，否則 Pyodide 這條路上的所有溯源都是脆的。
且 `input_hash` 被當**等值比對鍵**用（`matchDecision()` 把 decision 綁到 snapshot），
失配會**靜默**發生、畫面不報錯。

- **`core/redcf/recompute.py`**：新增 `_canonical_number()`，序列化前遞迴正規化。
  · `bool` **先於** `int` 攔截——Python 的 `isinstance(True, int)` 為真，
    不先擋會把 `True` 變成 `1`，那是型別竄改不是正規化。
  · 非有限數值（NaN／±Infinity）**明確拒絕**：非合法 JSON，跨語言無法重現，
    靜默放行等於製造假溯源。
  · `-0.0` → `0`（與 JS 的 `-0` 行為一致）。
  · **不得就地修改輸入**，一律回傳新結構。
- **黃金範例**：5 檔 `provenance.input_hash` 重新產生（舊值留在 git 歷史）。
  依 VERSION_POLICY §5「舊 Result JSON 不重寫：重算＝產新戳，舊檔保留」，
  舊檔仍可讀可重算（`verify` 比對數值欄位，不比 `input_hash`），
  但**不得宣稱與新版雜湊相同**——已由回歸釘住。
- **`tests/test_hash_canonical.py`**（新增 22 測）：涵蓋使用者核定的八項驗收——
  `65 == 65.0`／巢狀 dict・list／`bool` 不得當 `int`／`-0.0 == 0`／非有限數值拒絕／
  Python↔JS 往返雜湊相同／輸入不可變／舊版可讀但雜湊不同。
- `CORE_VERSION` 0.5.0 → **0.6.0**；`version.js` 與各頁徽章同步。
  **`os-v0.5.0` tag 不移動、不重打**（release 軸獨立，`version.js` 的 release 欄位維持）。
- `core-bundle.js` 重建（Gate 9 綠）。

> ⚠️ **未解**：`matchDecision()` 仍為 `input_hash` 單鍵比對，`decision.schema.v0.1`
> 未攜帶 `core_version`。數值正規化解決 Python／JS 失配，**解決不了跨 Core 版本誤掛**——
> 且正規化讓雜湊更像可靠身分鍵，反而**放大**單鍵誤用風險。
> 見 `docs/architecture/P1-decision_core_version_binding.md`，須於 `os-v0.6.0` 發布前完成。

## Unreleased — M8 THE VIEWFINDER

> M8.1／M8.2 僅加厚 Presentation 層；不修改 Core 公式、Project Schema 或 `CORE_VERSION`。

- **M8.1 Chart Contract**：新增並凍結 `chart_contract.schema.v0.1`；圖表必須宣告來源、
  `must_not_read_as`、權威不確定性欄位與唯讀互動。Gate 16 驗證 schema、UI 綁定、
  凍結 hash 與瀏覽器 bundle 同步。
- **M8.2 Attribution Waterfall**：Workspace 將 M7.4 表格升級為可鍵盤選取的瀑布圖與
  證據抽屜；端點、貢獻、殘差、進位對帳逐欄取自 Core `presentation`，瀏覽器只做版面
  幾何。精確 Shapley／OAT 方向性、不可誤讀項目與法源未提供狀態皆明示。Gate 17
  驗證唯讀互動、無障礙、窄版與零領域公式；首次載入 Core 時按鈕會等待 ready，
  不再送出過早請求。

## 0.5.0 — 2026-08-07（M7 THE CASE OS：Memory 層＋歸因引擎）

> **版本裁定**：依 `docs/releases/M7_4_ATTRIBUTION_VISUAL_PLAN.md` §3.5 版本治理，
> M7.4 為**新增 Core 能力**，`CORE_VERSION` 由 0.4.0 → **0.5.0**（minor：純新增，
> 既有黃金公式零變動，容積/坪效/共負/投報/估值期望值不變）。
> 既有凍結範例的 provenance **不回填**（歷史快照，可溯源原則）。
> OS release tag 為獨立軸，`os-v0.5.0` 待走 `docs/releases/CHECKLIST.md` 後另行發布。

- **M7.1 Case OS Foundation**：`apps/web/case-store.js`（IndexedDB）＋合約
  **`activity.schema.v0.1`** 凍結。Activity append-only、Session ＝事件流上的命名區間
  （非第二真源）、localStorage 一次性遷移（舊資料保留為唯讀備援不刪）、Local-first 備份三條。
  `assertNoInference()` 擋下推論欄位寫入（Gate 11／12）。
- **M7.2 Watchtower**：`core/redcf/timeline.py`——`build_today()`＋`build_timeline()`。
  合約 **`milestone.schema.v0.1`** 凍結（`source=statute` 條件式必附 `legal_basis`）。
  法定期限庫每筆附法條出處與 `verification`；「72hr 風險窗」明確標為 heuristic、允許被推翻。
- **M7.3 Scenario**：多方案管理＋合約 **`scenario.schema.v0.1`** 凍結。三條硬規則機器守衛：
  只改 Input 不改 Output、**恰好一個 authoritative**、攜帶**完整 input set 而非 diff**（Gate 13）。
- **M7.4 Attribution**（`core/redcf/attribution.py`，`attribution-0.1`）：
  把決策報告從「結論」變成**可質詢的結論**。Shapley 精確歸因（核可特徵 ≤10，2ⁿ 次重算，
  加總完全等於 delta 且順序無關）／OAT 退路；raw 層恆滿足
  **`Σ contributions[].impact + residual.impact == delta`**（容差 1e-9）。
  · **可歸因特徵**＝`params.*` 與 **`params.財務覆寫.*`** 的純量葉節點，
    以正規路徑（`params.住宅單價`）為 `feature_id`，標籤由 Core 給、UI 不得自創。
  · **結構化拒答**：`floors`／`owners`／`case_type`／`mode`／未知結構路徑一律
    `AttributionUnsupported`（帶 `reason_code`／`paths`），**不併成一根「其他」長條**。
  · **呈現由 Core 產出**（`presentation`）：瀏覽器各自進位會讓可見列加不回可見 delta；
    顯示進位誤差獨立為 `rounding_reconciliation`，**不得偽裝成經濟意義上的交互作用殘差**。
  · **單位誠實**：`return_rate` ＝「**全案投報率**」，顯示單位 **ppt**，**非 IRR**
    （回歸測試斷言輸出全文不得出現 IRR 字樣）。
  · 合約 **`attribution.schema.v0.1`** 凍結；報告離開 Core 前必過 schema 驗證。
  · 驗收矩陣 A–I 共 37 測（`tests/test_attribution.py`），含零公式複製斷言。
- **M7.5 Visualization**：`apps/web/massing-view.js` 量體／逐層視圖，讀既有 `floors[]`
  純呈現、零領域公式、無寫入路徑；合計只從 Core result 取，取不到顯示「—」（Gate 14）。
  **GIS 疊圖延後**：外部圖磚違反零依賴／可離線的靜態純度紅線，需先決定離線圖資方案。

## 0.4.0 — 2026-07-24（M4–M5.5＋B1.5：決策引擎／選配映射／B 系列並版）

> **版本裁定（使用者核准）**：0.3.0 後 `core/redcf` 新增了計算能力——`decision.py`（三方 EV）、
> `allocation.py`（選配映射）、`valuation.py` B 系列係數函式。依 VERSION_POLICY「新增計算公式即 bump」，
> `CORE_VERSION` 由 0.3.0 → **0.4.0**（minor：純新增、未改既有黃金公式，故容積/坪效/共負/投報/估值
> 既有期望值零變動）。決策引擎另有獨立軸 `ENGINE_VERSION 0.1.0`。
> ⚠️ 既有凍結範例（`schemas/examples/`）的 provenance 仍記 `0.3.0`——那是**當時**算出的歷史快照，
> 依可溯源原則**不回填**；recompute 驗證已排除 `core_version` 比對（`recompute.py`），故不影響黃金測試。

- **M4 Decision Engine v0.1**（`core/redcf/decision.py`，`ENGINE_VERSION 0.1.0`）：
  三方 EV／完工機率（`stage_tree.json`）／verdict（GO/CAUTION/STOP，帶 `breakpoint_stakeholder`）／
  Exit Signal（沉沒成本防火牆）／urgency；引擎只讀 result＋workflow state，不反算 Core。
  合約 **`decision.schema.v0.1`** 凍結（Gate 6）；三對抗案例回歸 `tests/test_decision.py`。
- **M4 選配映射**（`core/redcf/allocation.py`）：§56 分回 → 權狀坪/室內實坪/可配單元/車位序位；
  合約 **`household_outcome.schema.v0.1`** 凍結。
- **B 系列**（`valuation.py`＋`coefficients.json`）：路寬×分區×建物型態×樓層（1F 店面溢價）
  係數矩陣；`_note`「非估價值」為核准紅線不得移除。Python↔JS 逐位元一致（LCG）測試守衛。
- **M4.5 試金石**：財務/係數與真實案比對 ×2 ✅（`/local_calibration/`，gitignored、未進版控）；
  stage_tree 存活率未校準 → verdict＝**方向性判斷、非投資結論**（UI 全程標示）。
- **M5 THE WORKFLOW**（決策流程 IA）：P0 三段動線（Site→Product→People→Decision）／
  P1 Case Workspace（單案容器）／P2 Developer Board。工作流零推論，只呈現引擎輸出。
- **M5.5 傳動軸駕駛艙**：B1 **Pyodide** 在瀏覽器內跑「同一份」`core/redcf`（`core-bundle.js`＝
  被 Gate 9 守衛的衍生產物，非第二真源）／B2 同框即時評估（改產品→即時重算）／B3 依賴高亮。
- **B1.5 零步啟動與介面收斂**：駕駛艙預載合成示範案（`apps/web/demo-case.js`，源自
  synthetic 案例D，`tools/build_demo_case.mjs` 可重現）＝**開頁即可拖滑桿看數字、免匯入**；
  空狀態改為可運作狀態；前門（`index.html`）收斂為「駕駛艙／沙盤／決策報告」三個表面，
  其餘工具收進「延伸資源」；駕駛艙加案件切換 dropdown＋傳動軸漸進揭露（4 主參數＋進階摺疊）。
- 里程碑正名：**M5＝THE WORKFLOW**、**M6＝THE STRATEGIST**（逐型對策，下一站）；
  同框駕駛艙屬 **M5.5 B2**，不屬 M6。

## 0.3.0 — 2026-07-12（M3・Rights & Compensation 第一批）

- **新增** `core/redcf/rights.py`：`calc_權利變換`（都更條例 §56——依更新前權利價值
  比例分配更新後可分配總值 → 逐戶 `return_value`）、`calc_找補`（equalization ＝
  選配 − 分回；正=補入/負=找出；未選配=None）、`build_owner_allocations`。
  結構性分配公式，**零校準費率**；更新前價值之路寬/分區/建物型態係數待使用者核准。
- **合約** schema **v2.1**（minor：純選填新增）：`input.owners[]` 逐戶欄位定義
  （含 `selected_value`）＋ `result.owner_allocations[]`；權威檔
  `schemas/project_schema_v2_1.json`（凍結，Gate 6）；遷移鏈補 `2.0 → 2.1`。
- **recompute**：owners 帶 `pre_value` 時附逐戶分回表（委派 rights.py，本體零公式）。
- **新增** `core/redcf/cashflow.py`：`calc_現金流分期`——共同負擔 A–G 科目 ×
  期別權重的**純算術分配**（逐期出資/累積/峰值，守恆到分）。權重為輸入；
  未提供＝均勻分佈並標記 `structural=True`（結構示意）。**實案 S 曲線與
  IRR/NPV 屬 M4 校準範圍（🔴 使用者核准）**，本版不臆造。
- **資料紀律**：`check_no_real_names.sh` 守衛清單納入關係企業名稱（工作區已全數移除）。
- 既有黃金測試期望值**零變動**；v2.0 檔案位元組不變（凍結維持）。

## 0.2.0 — 2026-07（M1–M2 基準）

- 三庫合併後的計算核心基準：容積查核（§162）/坪效/共同負擔 L6/投報/估值；
  schema v2.0 完整可重算合約（recompute/verify/input_hash）；遷移鏈 1.0→1.1→2.0；
  四動詞門面 `api.py`。詳見 `docs/releases/M2_CLOSE_REPORT.md`。
