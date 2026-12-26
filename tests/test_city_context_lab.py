"""City context lab HTTP boundary: the loopback lab serves only its own allowlisted files."""
import base64
import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "tools/city-context-lab/index.html"


def _server(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools"))
    import serve_city_context_lab as server
    return server


def test_city_lab_routes_cannot_escape(monkeypatch):
    server = _server(monkeypatch)
    handler = object.__new__(server.Handler)
    for route in ("/", "/index.html", "/city-context-lab.html"):
        assert Path(handler.translate_path(route)) == server.LAB / "index.html"
    assert Path(handler.translate_path("/city-context-lab/fixture.mjs")) == server.LAB / "fixture.mjs"
    assert Path(handler.translate_path("/os-unified.css?v=1")) == server.WEB / "os-unified.css"
    for path in ("/city-context-lab/../../LICENSE", "/city-context-lab/vendor/%2e%2e/%2e%2e/LICENSE",
                 "/city-context-lab/", "/city-context-lab/README.md", "/city-context-lab/vendor/three.lock.json",
                 "/city-context-lab/vendor/", "/city-context-lab/%2e%2e/%2e%2e/apps/web/dashboard.html"):
        assert Path(handler.translate_path(path)) == server.MISSING, path


def test_city_lab_serves_no_product_or_runtime_paths(monkeypatch):
    server = _server(monkeypatch)
    handler = object.__new__(server.Handler)
    for path in ("/dashboard.html", "/runtime/pyodide.js", "/spatial-prototype.html", "/core-runtime.js",
                 "/apps/web/os-unified.css", "/tools/city-context-lab/lab.mjs", "/.git/config", "/favicon.ico"):
        assert Path(handler.translate_path(path)) == server.MISSING, path
    assert not server.MISSING.exists()


def test_city_lab_import_map_hash_matches_page_and_server(monkeypatch):
    server = _server(monkeypatch)
    html = PAGE.read_text(encoding="utf-8")
    import_map = re.search(r'<script type="importmap">(.*?)</script>', html).group(1)
    assert import_map == server.IMPORT_MAP
    digest = base64.b64encode(hashlib.sha256(import_map.encode()).digest()).decode()
    assert digest == server.MAP_HASH
    meta = re.search(r'Content-Security-Policy" content="([^"]+)"', html).group(1)
    assert f"'sha256-{digest}'" in meta


def test_homepage_stage_shares_the_import_map_and_csp():
    policy = r'Content-Security-Policy" content="([^"]+)"'
    lab, stage = PAGE.read_text(encoding="utf-8"), (PAGE.parent / "stage.html").read_text(encoding="utf-8")
    import_map = r'<script type="importmap">(.*?)</script>'
    assert re.search(import_map, stage).group(1) == re.search(import_map, lab).group(1)
    assert re.search(policy, stage).group(1) == re.search(policy, lab).group(1)


def test_preview_server_serves_the_homepage_stage(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools"))
    import serve_web
    handler = object.__new__(serve_web.Handler)
    assert Path(handler.translate_path("/city-context-lab.html")) == ROOT / "tools/city-context-lab/index.html"
    assert Path(handler.translate_path("/city-stage.html")) == ROOT / "tools/city-context-lab/stage.html"
    for name in ("lab.mjs", "stage.mjs", "stage.css", "fixture.mjs"):
        assert Path(handler.translate_path("/city-context-lab/" + name)) == ROOT / "tools/city-context-lab" / name
    assert Path(handler.translate_path("/city-context-lab/vendor/three.module.min.js")) == serve_web.ARTIFACTS / "spatial-vendor/three.module.min.js"
    for path in ("/city-context-lab/README.md", "/city-context-lab/../../LICENSE", "/city-context-lab/vendor/three.lock.json"):
        assert Path(handler.translate_path(path)) == serve_web.WEB / "__invalid_path__", path


def test_preview_server_serves_only_the_pinned_map_library(monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "tools"))
    import serve_web
    handler = object.__new__(serve_web.Handler)
    assert Path(handler.translate_path("/land-map-vendor/maplibre-gl.mjs")) == serve_web.ARTIFACTS / "land-map-vendor/maplibre-gl.mjs"
    for path in ("/land-map-vendor/other.js", "/land-map-vendor/../backup-test.json"):
        assert Path(handler.translate_path(path)) == serve_web.WEB / "__invalid_path__", path
