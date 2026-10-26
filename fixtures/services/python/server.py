# Order service fixture for packaged release validation (#17), standard library only.
# The candidate keeps a per-request response cache that is never evicted: a realistic memory
# regression. Baseline and candidate differ only in VARIANT, fixed when the image is built.
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VARIANT = os.environ.get("VARIANT", "baseline")
cache = []


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            body = b"ready"
        else:
            order = {"id": len(cache), "items": [{"sku": f"sku-{i}", "qty": i % 3 + 1} for i in range(20)]}
            if VARIANT == "candidate":
                cache.append(bytearray(2 * 1024 * 1024))
            body = json.dumps({"ok": True, "variant": VARIANT, "order": order}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("0.0.0.0", 3000), Handler).serve_forever()
