# -*- coding: utf-8 -*-
"""Gate 0：local_calibration/ 不得有任何檔案進版控（在暫存的 git repo 內實際執行守衛）。"""
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def repo(tmp_path):
    (tmp_path / "tools").mkdir()
    shutil.copy(ROOT / "check_no_real_names.sh", tmp_path)
    shutil.copy(ROOT / "tools" / "check_real_data_patterns.py", tmp_path / "tools")
    (tmp_path / ".gitignore").write_text("/local_calibration/\n", encoding="utf-8")
    git(tmp_path, "init", "-q")
    git(tmp_path, "add", "-A")
    return tmp_path


def git(cwd, *args):
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)


def guard(cwd):
    done = subprocess.run(["bash", "check_no_real_names.sh"], cwd=cwd, capture_output=True, text=True, encoding="utf-8")
    return done.returncode, done.stdout


def put(repo, path):
    target = repo / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("synthetic\n", encoding="utf-8")


def test_untracked_local_file_is_allowed(repo):
    put(repo, "local_calibration/notes.md")
    code, out = guard(repo)
    assert code == 0, out


@pytest.mark.parametrize("path", [
    "local_calibration/secret-case.md",
    "local_calibration/deep/er/secret-case.xlsx",
    "docs/local_calibration/secret-case.md",
    "Local_Calibration/secret-case.md",
])
def test_tracked_file_fails_without_printing_its_name(repo, path):
    put(repo, path)
    git(repo, "add", "-f", path)
    code, out = guard(repo)
    assert code == 1
    assert "1 個檔案被 git 追蹤" in out
    assert "secret-case" not in out


def test_fails_closed_without_a_git_index(repo):
    shutil.rmtree(repo / ".git")
    code, out = guard(repo)
    assert code == 1
    assert "讀不到 git 索引" in out
