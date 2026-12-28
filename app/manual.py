"""Same-origin control for a single background Garmin import. No Kubernetes API access."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from threading import Lock, Thread
import time
from uuid import uuid4

if __package__:
    from . import collector
else:
    import collector

HOST = os.getenv('DASHBOARD_HOST', 'stride.home.lan')


class Manual:
    def __init__(self, run=collector.main, cooldown=60):
        self.run = run
        self.cooldown = cooldown
        self.lock = Lock()
        self.result = {'state': 'idle'}
        self.next_start = 0

    def status(self):
        with self.lock:
            return self._snapshot()

    def _snapshot(self):
        delay = max(0, math.ceil(self.next_start - time.monotonic()))
        return dict(self.result, retryAfter=delay)

    def start(self):
        with self.lock:
            if self.result['state'] == 'running':
                return 202, self._snapshot()
            if self.next_start > time.monotonic():
                return 429, self._snapshot()
            self.result = {'state': 'running', 'request': uuid4().hex}
            self.next_start = time.monotonic() + self.cooldown
            Thread(target=self._execute, daemon=True).start()
            return 202, self._snapshot()

    def _execute(self):
        try:
            updated = self.run()
            outcome = {'state': 'complete', 'updated': updated}
        except Exception as exc:
            # Never expose upstream bodies, headers, or exceptions to the browser.
            print(str(exc) if isinstance(exc, collector.ImportFailure) else type(exc).__name__, flush=True)
            outcome = {'state': 'failed'}
        with self.lock:
            self.result.update(outcome)


class Handler(BaseHTTPRequestHandler):
    server_version = 'Stride'
    sys_version = ''
    timeout = 10

    def log_message(self, *args):
        pass

    def reply(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'private, no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Length', str(len(body)))
        if code == 429:
            self.send_header('Retry-After', str(payload['retryAfter']))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        host = self.headers.get('Host', '').lower()
        return (host.split(':')[0] in {HOST, 'localhost', '127.0.0.1'}
                and self.headers.get('Sec-Fetch-Site', 'same-origin') == 'same-origin')

    def do_GET(self):
        if self.path == '/healthz':
            return self.reply(200, {'ready': True})
        if self.path != '/api/sync' or not self.allowed():
            return self.reply(403, {})
        return self.reply(200, self.server.worker.status())

    def do_POST(self):
        host = self.headers.get('Host', '').lower()
        if (self.path != '/api/sync' or not self.allowed()
                or self.headers.get('Origin') not in {f'http://{host}', f'https://{host}'}
                or self.headers.get('X-Stride-Sync') != '1'
                or self.headers.get('Content-Length', '0') != '0' or 'Transfer-Encoding' in self.headers):
            return self.reply(403, {})
        return self.reply(*self.server.worker.start())


if __name__ == '__main__':
    server = ThreadingHTTPServer((os.getenv('BIND', '0.0.0.0'), int(os.getenv('PORT', '8080'))), Handler)
    server.worker = Manual()
    server.serve_forever()
