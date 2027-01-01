#!/usr/bin/env python3
"""可讀性防退化：太長的行、被吞掉的錯誤，只准減少，不准增加。

來源：docs/architecture/ENGINEERING_REVIEW-2026-12.md。舊檔的數量記在 readability_baseline.json，
每個檔案只能等於或低於自己的紀錄；沒有紀錄的檔案（新檔）上限是 0。改善後用 --update 調低紀錄。
"""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
BASELINE = pathlib.Path(__file__).with_name("readability_baseline.json")
MAX_LINE = 200
SOURCES = re.compile(r"^(apps/web|core|tools|tests)/.*\.(js|mjs|css|html|py)$")
GENERATED = {f"apps/web/{name}.js" for name in (
    "core-bundle", "demo-block", "land-gazetteer", "land-prices",
    "land-road-prices", "land-zones-taipei", "land-zones-taoyuan", "market-snapshot", "calibration-data", "chart-contracts")}
GENERATED |= {f"apps/web/zones/{path.name}" for path in (ROOT / "apps/web/zones").glob("*.js")}
SWALLOWED = re.compile(r"catch\s*(?:\([^)]*\))?\s*\{\s*\}|except[^\n:]*:\s*\n?\s*pass\b")


def measure(text):
    return {"long_lines": sum(len(line) > MAX_LINE for line in text.splitlines()),
            "swallowed_errors": len(SWALLOWED.findall(text))}


def survey():
    listed = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                            cwd=ROOT, capture_output=True, check=True).stdout.decode("utf-8")
    found = {}
    for name in listed.split("\0"):
        path = ROOT / name
        if SOURCES.match(name) and name not in GENERATED and path.is_file():
            counts = {k: v for k, v in measure(path.read_text(encoding="utf-8")).items() if v}
            if counts:
                found[name] = counts
    return found


def compare(found, allowed):
    worse, better = [], []
    for name in sorted(set(found) | set(allowed)):
        for kind in ("long_lines", "swallowed_errors"):
            now, limit = found.get(name, {}).get(kind, 0), allowed.get(name, {}).get(kind, 0)
            if now > limit:
                worse.append(f"{name}：{kind} {limit} → {now}")
            elif now < limit:
                better.append(f"{name}：{kind} {limit} → {now}")
    return worse, better


def self_test():
    assert measure("x" * 201 + "\ntry{}catch(e){}\n") == {"long_lines": 1, "swallowed_errors": 1}
    assert measure("try:\n    a()\nexcept OSError:\n    pass\n")["swallowed_errors"] == 1
    assert measure("try{}catch(e){report(e);}")["swallowed_errors"] == 0
    assert compare({"new.js": {"long_lines": 1}}, {})[0], "新檔不得有太長的行"
    assert compare({"a.js": {"long_lines": 1}}, {"a.js": {"long_lines": 2}}) == ([], ["a.js：long_lines 2 → 1"])


def main():
    self_test()
    found = survey()
    allowed = json.loads(BASELINE.read_text(encoding="utf-8")) if BASELINE.exists() else {}
    worse, better = compare(found, allowed)
    if "--update" in sys.argv:
        if worse and BASELINE.exists() and "--allow-worse" not in sys.argv:
            raise SystemExit("紀錄只能調低。變多的有：\n" + "\n".join(worse))
        BASELINE.write_text(json.dumps(found, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        print(f"已更新紀錄：{len(found)} 個檔案")
        return
    if worse:
        raise SystemExit("可讀性變差：每行不超過 200 字、錯誤不要空接。\n" + "\n".join(worse))
    total = {k: sum(c.get(k, 0) for c in found.values()) for k in ("long_lines", "swallowed_errors")}
    print(f"PASS 可讀性沒有變差（太長的行 {total['long_lines']}、被吞掉的錯誤 {total['swallowed_errors']}）")
    if better:
        print("已改善，請執行 --update 調低紀錄：\n" + "\n".join(better))


if __name__ == "__main__":
    main()
