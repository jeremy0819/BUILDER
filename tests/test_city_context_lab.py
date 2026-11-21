"""City context lab HTTP boundary: loopback lab only serves its own allowlisted files."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_city_lab_routes_cannot_escape(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools"))
    import serve_city_context_lab as server
    handler = object.__new__(server.Handler)
    assert Path(handler.translate_path("/")) == server.LAB / "index.html"
    assert Path(handler.translate_path("/city-context-lab.html")) == server.LAB / "index.html"
    assert Path(handler.translate_path("/city-context-lab/fixture.mjs")) == server.LAB / "fixture.mjs"
    for path in ("/city-context-lab/../../LICENSE", "/city-context-lab/vendor/%2e%2e/%2e%2e/LICENSE",
                 "/city-context-lab/", "/city-context-lab/README.md", "/city-context-lab/vendor/three.lock.json"):
        assert Path(handler.translate_path(path)) == server.LAB / "__missing__"
    assert handler.translate_path("/os-unified.css") == str(server.ROOT / "apps/web/os-unified.css")


def test_city_lab_import_map_hash_matches_page():
    import base64
    import hashlib
    import re
    html = (ROOT / "tools/city-context-lab/index.html").read_text(encoding="utf-8")
    import_map = re.search(r'<script type="importmap">(.*?)</script>', html).group(1)
    digest = base64.b64encode(hashlib.sha256(import_map.encode()).digest()).decode()
    assert f"'sha256-{digest}'" in html
