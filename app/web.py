"""Read-only LAN dashboard. No API credentials are mounted in this process."""
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

if __package__:
    from .collector import cycling
else:
    from collector import cycling

ROOT = Path(__file__).resolve().parent
DATA = Path(os.getenv('DATA_DIR', '/data')) / 'snapshot.json'
HOST = os.getenv('DASHBOARD_HOST', 'stride.home.lan')
ASSETS = {'/': ('index.html', 'text/html; charset=utf-8'),
          '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
          '/style.css': ('style.css', 'text/css; charset=utf-8'),
          '/icons.svg': ('icons.svg', 'image/svg+xml'),
          '/logo.svg': ('logo.svg', 'image/svg+xml'),
          '/manrope.woff2': ('manrope.woff2', 'font/woff2'),
          '/space.woff2': ('space.woff2', 'font/woff2'),
          '/LICENSES.txt': ('LICENSES.txt', 'text/plain; charset=utf-8')}


def running(item):
    return 'running' in item['type'] or item['type'] in ('run', 'treadmill_run', 'trail_run', 'track_run')


def export(data, period, scope):
    if period not in (7, 28, 90, 365) or scope not in ('running', 'cycling', 'activities', 'all'):
        raise ValueError('Invalid export options')
    start = (date.fromisoformat(data['through']) - timedelta(days=period-1)).isoformat()
    acts = [{k: v for k, v in a.items() if k not in ('id', 'time')}
            for a in data['activities'] if a['date'] >= start and (scope != 'running' or running(a))
            and (scope != 'cycling' or cycling(a['type']))]
    result = {
        'source': 'Garmin Connect Personal API', 'scope': scope, 'from': start, 'through': data['through'],
        'notes': [
            'Dates are local calendar days. The last day may be incomplete. Missing measurements are unknown.',
            'metres and seconds are whole sessions including walks and warm-ups. Moving time excludes stops.',
            'runM and runSec are Garmin-detected running segments, walkM and walkSec are walking segments.',
            'Pace in seconds/km = 1000 * seconds / metres. Use runSec and runM together for running-only pace.',
            'Compare similar session types. Segment sums are not a continuous race time or a race prediction.',
            'longestRunM is the longest detected running segment. runCadence in steps/min. HR in bpm.',
            'zonesSec lists heart rate zones 1 to 5. ascentM in metres. kcal is session energy.'
        ], 'activities': acts,
    }
    if scope != 'running':
        result['notes'].append('Cycling speed in km/h, bikeCadence in rpm, avgPowerW in watts.')
    if scope == 'all':
        result['days'] = [d for d in data['days'] if d['date'] >= start]
        result['notes'].append('Daily metres and steps already include activities. Do not add them again. '
                               'Sleep duration in seconds, HRV in ms, VO2 max in ml/kg/min, battery and stress 0-100.')
    return result


class Handler(BaseHTTPRequestHandler):
    server_version = 'Stride'
    sys_version = ''

    def log_message(self, *args):
        pass

    def reply(self, status, body, kind='text/plain', download=None):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'private, no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        if download:
            self.send_header('Content-Disposition', f'attachment; filename="{download}"')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if self.path == '/healthz':
            return self.reply(200, b'ok')
        host = self.headers.get('Host', '').split(':')[0].lower()
        if host not in {HOST, 'localhost', '127.0.0.1'}:
            return self.reply(403, b'Unknown host')
        try:
            url = urlsplit(self.path)
            if url.path in ASSETS:
                filename, kind = ASSETS[url.path]
                return self.reply(200, (ROOT / filename).read_bytes(), kind)
            if url.path not in ('/api/data', '/api/export'):
                return self.reply(404, b'Not found')
            if self.headers.get('Sec-Fetch-Site') == 'cross-site':
                return self.reply(403, b'Same origin only')
            data = json.loads(DATA.read_bytes())
            for item in data['activities']:
                item.pop('id', None)
            data['manualSync'] = os.getenv('MANUAL_SYNC') == '1'
            data['device'] = os.getenv('WATCH_LABEL', 'Garmin Connect')
            download = None
            if url.path == '/api/export':
                query = parse_qs(url.query)
                scope = query.get('scope', ['running'])[0]
                data = export(data, int(query.get('days', ['28'])[0]), scope)
                download = f"stride-{scope}-{data['through']}.json"
            else:
                for item in data['activities']:
                    if cycling(item['type']):
                        item['ride'] = True
            return self.reply(200, json.dumps(data, allow_nan=False).encode(), 'application/json', download)
        except (OSError, json.JSONDecodeError, KeyError):
            return self.reply(503, b'No readable snapshot')
        except ValueError:
            return self.reply(400, b'Invalid request')


if __name__ == '__main__':
    ThreadingHTTPServer((os.getenv('BIND', '0.0.0.0'), int(os.getenv('PORT', '8080'))), Handler).serve_forever()
