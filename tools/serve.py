"""Local server for the Floorplan page: no caching (edits show on refresh) and the right type for .js/.mjs.

    python tools/serve.py            -> http://127.0.0.1:5561
"""
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5561
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".glb": "model/gltf-binary"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


print(f"Floorplan page: http://127.0.0.1:{PORT}")
class Server(http.server.ThreadingHTTPServer):
    # the page asks for 40-odd modules at once: the default queue of 5 refused some (a headless tool then never loaded)
    request_queue_size = 128
    daemon_threads = True


Server(("127.0.0.1", PORT), Handler).serve_forever()
