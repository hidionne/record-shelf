"""Serves the site on http://localhost:8765 and tells the browser never to cache,
so every edit shows up on reload. Run from the project folder: python3 tools/serve.py"""
import functools
import http.server
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


handler = functools.partial(NoCache, directory=str(ROOT))
http.server.ThreadingHTTPServer(("127.0.0.1", 8765), handler).serve_forever()
