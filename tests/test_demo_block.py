"""The homepage demo block tables are generated from their synthetic source and Core, never hand-edited."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_demo_block_matches_generator():
    spec = importlib.util.spec_from_file_location("build_demo_block", ROOT / "tools/build_demo_block.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert (ROOT / "apps/web/demo-block.js").read_text(encoding="utf-8") == module.build()
