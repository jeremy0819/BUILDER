#!/usr/bin/env bash
# 真實案件段名檢查（資料紀律紅線）。PASS=exit 0，FAIL=exit 1。
# 唯一允許含這些字串的檔案：本腳本本身（樣式清單）。
# 2026-08：原有的「歷史乾淨度報告.md」白名單例外已移除——白名單例外等於在紅線上開洞，不保留。
# /local_calibration/ 為 M4.5 憲章明定的本機校準專區，內容掃描刻意略過它（本機檔案本來就含真實資料）。
# 但 .gitignore 管不到已被追蹤或強制加入的檔案，所以下面另外確認：這個資料夾沒有任何檔案進版控。
# （2026-12-26 前該報告其實仍被追蹤，而本腳本略過該目錄，因此沒有發現。）
# 用法：在 repo 根目錄執行  bash check_no_real_names.sh
set -u
FAIL=0
# 2026-12-26 使用者裁決：兩個與公開行政區同字的詞，後面緊接「區」時放行（全台行政區清單需要）。
# 同字的段名、路名照擋。需要 grep -P；先自測，不支援或樣式失效時直接 FAIL，不會靜默放行。
NAMES="竹蓮|安和|安民|中正(?!區)|龜山(?!區)|永盛"
for w in 竹蓮 安和 安民 中正 龜山 永盛 中正段 龜山路 中正區中正段; do
  if ! printf '%s\n' "$w" | grep -qP "$NAMES"; then echo "FAIL：段名守衛自測未通過（$w）"; exit 1; fi
done
if printf '%s\n' 中正區 龜山區 | grep -qP "$NAMES"; then echo "FAIL：段名守衛自測未通過（行政區名）"; exit 1; fi
if grep -rnP "$NAMES" \
     --exclude-dir=.git --exclude-dir=__pycache__ --exclude-dir=node_modules \
     --exclude-dir=local_calibration \
     --exclude=check_no_real_names.sh --exclude=land-road-prices.js . ; then
  FAIL=1
fi
# 2026-12-26 使用者要求公開路名也要有路段行情。land-road-prices.js 由官方開放資料產生，裡面只放行
# 「"完整路名":[行情數字」這一種寫法；拿掉這些之後照樣用同一份清單檢查，段名、門牌、註解都還是會擋。
# 其他檔案一律不放行路名。同樣先自測，樣式失效時直接 FAIL。
ROAD_KEY='s/"(?:(?!段)\p{Han}){1,8}(?:路|街|大道)(?:[一二三四五六七八九十]{1,3}段)?":\[(?=null|\[\d)//g'
strip_roads() { perl -CSD -Mutf8 -pe "$ROAD_KEY" "$@"; }
if printf '%s\n' '"中正路":[[50.1,' '"中正路一段":[null,' | strip_roads | grep -qP "$NAMES"; then
  echo "FAIL：路名放行規則自測未通過（路名）"; exit 1
fi
for w in '"中正段":[[50.1,' '"中正段中正路":[[50.1,' '"中正路12號":[[50.1,' '"中正路":"案名"' '// 中正路'; do
  if ! printf '%s\n' "$w" | strip_roads | grep -qP "$NAMES"; then echo "FAIL：路名放行規則自測未通過（該擋未擋）"; exit 1; fi
done
while IFS= read -r f; do
  [ -z "$f" ] && continue
  if ! REST=$(strip_roads "$f"); then echo "FAIL：讀不到 $f"; FAIL=1; continue; fi
  if printf '%s\n' "$REST" | grep -oP ".{0,12}(?:$NAMES).{0,12}"; then echo "FAIL：$f 有路名以外的命中"; FAIL=1; fi
done < <(find . -name land-road-prices.js -not -path './.git/*')
if find . -path ./.git -prune -o -path ./local_calibration -prune -o -print \
     | grep -P "$NAMES" ; then
  FAIL=1
fi
# ── 本機校準專區不得進版控（任何層級、不分大小寫，含只加到暫存區的）──────────
# 只印數量，不印檔名：檔名也可能是真實案名，而 CI 紀錄是公開的。讀不到 git 索引時直接 FAIL。
if TRACKED=$(git ls-files -- ':(icase,glob)**/local_calibration' ':(icase,glob)**/local_calibration/**' 2>/dev/null); then
  if [ -n "$TRACKED" ]; then
    echo "FAIL：local_calibration/ 有 $(printf '%s\n' "$TRACKED" | wc -l | tr -d ' ') 個檔案被 git 追蹤（檔名請在本機用 git ls-files 查）"
    echo "  → 先備份檔案，再執行 git rm -r --cached local_calibration"
    FAIL=1
  fi
else
  echo "FAIL：讀不到 git 索引，無法確認 local_calibration/ 沒有進版控"; FAIL=1
fi
# ── 結構式守衛（補列舉式的洞）──────────────────────────────────
# 上面的清單只認「已知」段名，新案子一律放行——曾有含「○○段 809 地號」的文件
# 因此通過 Gate 0。下面改以地籍／門牌的**格式特徵**攔截，不必把真實段名寫進版控。
# 兩者互補：列舉式擋裸段名，結構式擋帶數字的地籍格式。
if ! python3 tools/check_real_data_patterns.py ; then
  FAIL=1
fi

if [ "$FAIL" -eq 1 ]; then
  echo "FAIL：發現疑似真實案件資料（上列命中處需去識別化）"; exit 1
else
  echo "PASS：零命中"; exit 0
fi
