"""Loopback-only city context lab.

Serves exactly the lab page, its allowlisted module/style files, the vendored three.js files and the
shared stylesheet. Every other path is a 404: no product pages, no runtime artifacts, no directory listings.
"""
import argparse
import base64
import hashlib
from http.server import ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

from serve_web import Handler as WebHandler, ROOT, WEB
from prepare_spatial_prototype import check

LAB = ROOT / "tools/city-context-lab"
VENDOR = ROOT / "tools/browser/artifacts/spatial-vendor"
LAB_FILES = {"lab.css", "lab.mjs", "fixture.mjs"}
VENDOR_FILES = {"three.module.min.js", "three.core.min.js", "OrbitControls.js", "LICENSE"}
PAGE_ROUTES = {"/", "/index.html", "/city-context-lab.html"}
MISSING = LAB / "__missing__"
IMPORT_MAP = '{"imports":{"three":"./city-context-lab/vendor/three.module.min.js"}}'
MAP_HASH = base64.b64encode(hashlib.sha256(IMPORT_MAP.encode()).digest()).decode()


def resolve_route(decoded):
    """Map a decoded URL path to an allowlisted file, or MISSING."""
    if decoded in PAGE_ROUTES:
        return LAB / "index.html"
    if decoded == "/os-unified.css":
        return WEB / "os-unified.css"
    for prefix, base, allowed in (("/city-context-lab/vendor/", VENDOR, VENDOR_FILES),
                                  ("/city-context-lab/", LAB, LAB_FILES)):
        if decoded.startswith(prefix):
            relative = decoded[len(prefix):]
            target = (base / relative).resolve()
            if relative in allowed and target.is_relative_to(base.resolve()) and target.is_file():
                return target
            return MISSING
    return MISSING


class Handler(WebHandler):
    def translate_path(self, path):
        return str(resolve_route(unquote(urlsplit(path).path)))

    def list_directory(self, path):
        self.send_error(404, "Not found")
        return None

    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; "
                         f"script-src 'self' 'sha256-{MAP_HASH}'; "
                         "style-src 'self'; connect-src 'self'; img-src 'self' data:; object-src 'none'; "
                         "base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8768)
    args = parser.parse_args()
    if not (VENDOR / "three.module.min.js").is_file():
        parser.error("Run python tools/prepare_spatial_prototype.py first")
    check()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Synthetic city context lab: http://127.0.0.1:{server.server_port}/", flush=True)
    server.serve_forever()
