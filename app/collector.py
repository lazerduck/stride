"""One-way importer for the official Garmin Connect Personal API."""
from contextlib import contextmanager
import fcntl
from datetime import date, datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPRedirectHandler, Request

BASE = 'https://personal.connectapi.garmin.com'
TOKEN = '/personalapitoken-service/personal-api/personal-api-key/token'
SEARCH = '/activitylist-service/activities/search/activities'
SUMMARY = '/usersummary-service/v2/dailysummaries'
DATA = Path(os.getenv('DATA_DIR', '/data'))
ONE_DAY = timedelta(days=1)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # Never pass an Authorization header to another origin.


class ImportFailure(Exception):
    pass


class Client:
    def __init__(self, key):
        self.authorization = 'ApiKey ' + key.strip()
        token = self.request(TOKEN)
        if not token or any(c.isspace() for c in token):
            raise ImportFailure('Unexpected token response')
        self.authorization = 'Bearer ' + token

    def request(self, path, **params):
        auth = path == TOKEN
        url = BASE + path + ('?' + urlencode(params) if params else '')
        request = Request(url, method='POST' if auth else 'GET', headers={
            'Authorization': self.authorization, 'Accept': '*/*', 'User-Agent': 'Stride/1.0'})
        for attempt in range(4):
            delay = 2 ** (attempt + 1)
            try:
                if not auth:
                    time.sleep(0.45)
                with build_opener(NoRedirect).open(request, timeout=30) as res:
                    if res.status == 204:
                        return []
                    if auth:
                        return res.read().decode().strip()
                    return json.load(res)
            except HTTPError as exc:
                code = exc.code
                retry = exc.headers.get('Retry-After', '')
                exc.close()
                if code not in (408, 429, 500, 502, 503, 504) or attempt == 3:
                    raise ImportFailure(f"Garmin {path.split('/')[1]} HTTP {code}") from None
                if retry.isdigit():
                    delay = max(delay, int(retry))
                if delay > 120:
                    raise ImportFailure('Garmin requested a longer pause') from None
            except (URLError, OSError, TimeoutError):
                if attempt == 3:
                    raise ImportFailure('Garmin connection failed') from None
            print(f"Garmin {path.split('/')[1]} request retry in {delay}s", flush=True)
            time.sleep(delay)


def number(value, digits=0):
    if isinstance(value, (float, int)) and math.isfinite(value) and value >= 0:
        return round(value, digits) if digits else round(value)
    return None


def compact(values):
    return {k: v for k, v in values.items() if v is not None}


def cycling(kind):
    return kind == 'cycling' or kind.endswith(('_cycling', '_biking')) or kind in {
        'biking', 'cyclocross', 'bmx', 'e_bike', 'e_bike_fitness', 'e_bike_mountain',
        'indoor_bike', 'gravel_bike', 'virtual_ride', 'bike_commute', 'handcycling',
    }


def speed_kmh(mps):
    if isinstance(mps, (float, int)) and math.isfinite(mps) and mps >= 0:
        return round(mps * 3.6, 2)
    return None


def activity(row):
    """Whitelist fields. Discard locations, titles, owner details and device identifiers."""
    parts = {x['splitType']: x for x in row.get('splitSummaries') or []}
    run = parts.get('RWD_RUN', {})
    walk = parts.get('RWD_WALK', {})
    kind = row['activityType']['typeKey']
    ride = cycling(kind)
    return compact({
        'id': str(row['activityId']), 'date': date.fromisoformat(row['startTimeLocal'][:10]).isoformat(),
        'time': row['startTimeLocal'][11:16], 'type': kind,
        'metres': number(row.get('distance'), 2), 'seconds': number(row.get('duration'), 2),
        'movingSeconds': number(row.get('movingDuration'), 2),
        'ascentM': number(row.get('elevationGain')), 'avgHR': number(row.get('averageHR')),
        'maxHR': number(row.get('maxHR')), 'steps': number(row.get('steps')),
        'kcal': number(row.get('calories')), 'load': number(row.get('activityTrainingLoad')),
        'runM': number(run.get('distance'), 2), 'runSec': number(run.get('duration'), 2),
        'walkM': number(walk.get('distance'), 2), 'walkSec': number(walk.get('duration'), 2),
        'standSec': number(parts.get('RWD_STAND', {}).get('duration'), 2),
        'runCadence': number(run.get('avgStepFrequency')), 'runBouts': number(run.get('noOfSplits')),
        'longestRunM': number(run.get('maxDistanceWithPrecision', run.get('maxDistance')), 2),
        'avgSpeedKmh': speed_kmh(row.get('averageSpeed')) if ride else None,
        'maxSpeedKmh': speed_kmh(row.get('maxSpeed')) if ride else None,
        'bikeCadence': number(row.get('averageBikingCadenceInRevPerMinute')) if ride else None,
        'avgPowerW': number(row.get('avgPower')) if ride else None,
        'zonesSec': [number(row.get(f'hrTimeInZone_{i}')) for i in range(1, 6)]
        if any(row.get(f'hrTimeInZone_{i}') for i in range(1, 6)) else None,
    })


def daily(row):
    movement = row.get('movement') or {}
    steps = movement.get('steps') or {}
    battery = row.get('bodyBattery') or {}
    return compact({
        'steps': number(steps.get('value')), 'goal': number(steps.get('goal')),
        'metres': number(steps.get('distanceInMeters')),
        'floors': number((movement.get('floorsAscended') or {}).get('value')),
        'activeKcal': number((row.get('calories') or {}).get('burnedActive')),
        'restHR': number((row.get('heartRate') or {}).get('restingValue')),
        'stress': number((row.get('stress') or {}).get('avgLevel')),
        'batteryHigh': number(battery.get('maxValue')), 'batteryLow': number(battery.get('minValue')),
        'moderateMin': number((row.get('intensityMinutes') or {}).get('moderate')),
        'vigorousMin': number((row.get('intensityMinutes') or {}).get('vigorous')),
    })


def sleep(row):
    score = (row.get('sleepScores') or {}).get('overall') or {}
    return compact({'sleepSec': number(row.get('sleepTimeSeconds')),
                    'sleepScore': number(score.get('value')),
                    'deepSec': number(row.get('deepSleepSeconds')),
                    'remSec': number(row.get('remSleepSeconds'))})


def windows(first, last, days):
    while first <= last:
        end = min(last, first + timedelta(days=days-1))
        yield first.isoformat(), end.isoformat()
        first = end + ONE_DAY


def activities(client, start, end):
    results = {}
    offset = 0
    while True:
        page = client.request(SEARCH, startDate=start, endDate=end, start=offset, limit=99)
        if not isinstance(page, list):
            raise ImportFailure('Unexpected activity page')
        before = len(results)
        for row in page:
            item = activity(row)
            if start <= item['date'] <= end:
                results[item['id']] = item
        if len(page) < 99:
            return results
        if len(results) == before:
            raise ImportFailure('Repeated activity page')
        offset += len(page)


def collect(client, old, today, history=365):
    # Always reconcile seven prior days and today. Catch up after outages.
    prev = old.get('through')
    first = today - timedelta(days=history-1)
    if prev:
        first = min(today - timedelta(days=7), date.fromisoformat(prev) - timedelta(days=1))
    start, end = first.isoformat(), today.isoformat()
    print(f'Importing {start} through {end}', flush=True)
    items = {x['id']: x for x in old.get('activities', []) if not start <= x['date'] <= end}
    new_items = activities(client, start, end)
    items.update(new_items)
    print(f'{len(new_items)} activities in this window', flush=True)
    days = {x['date']: x.copy() for x in old.get('days', [])}

    def add(row, fields):
        key = date.fromisoformat(row['calendarDate']).isoformat()
        if start <= key <= end and fields:
            days.setdefault(key, {'date': key}).update(fields)

    count = 0
    for lo, hi in windows(first, today, 365):
        for row in client.request(SUMMARY, startDate=lo, endDate=hi)['data']:
            add(row, daily(row))
            count += 1
    if not count:
        raise ImportFailure('Empty daily summary response')
    print(f'{count} daily records in this window', flush=True)
    for lo, hi in windows(first, today, 28):
        for row in client.request('/sleep-service/sleep/dailySleepSummariesByDate', startDate=lo, endDate=hi):
            add(row, sleep(row))
        data = client.request(f'/hrv-service/hrv/daily/{lo}/{hi}') or {}
        for row in data.get('hrvSummaries') or []:
            add(row, compact({'hrv': number(row.get('lastNightAvg')), 'hrv7': number(row.get('weeklyAvg'))}))
        for entry in client.request(f'/metrics-service/metrics/maxmet/daily/{lo}/{hi}'):
            row = entry.get('generic') or {}
            if row.get('calendarDate') and row.get('sport') in ('RUNNING', 'WALKING'):
                add(row, compact({'vo2': number(row.get('vo2MaxPreciseValue', row.get('vo2MaxValue')), 1),
                                  'vo2Sport': row.get('sport').lower()}))
    return {'schema': 1, 'through': end, 'updated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            'days': sorted(days.values(), key=lambda x: x['date']),
            'activities': sorted(items.values(), key=lambda x: (x['date'], x['time']), reverse=True)}


def save(path, data):
    # Keep readers on the last complete file until the replacement is durable.
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', delete=False) as fp:
            tmp = Path(fp.name)
            json.dump(data, fp, allow_nan=False, separators=(',', ':'))
            fp.flush()
            os.fsync(fp.fileno())
        os.replace(tmp, path)
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)


@contextmanager
def writer_lock(directory):
    # Both pods lock the same permanent inode. A crashed process releases the lock.
    with (directory / '.import.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def main():
    with writer_lock(DATA):
        return import_snapshot()


def import_snapshot():
    file = DATA / 'snapshot.json'
    old = json.loads(file.read_bytes()) if file.exists() else {}
    key = Path(os.getenv('KEY_FILE', '/run/garmin/key')).read_text().strip()
    print('Connecting to Garmin', flush=True)
    client = Client(key)
    new = collect(client, old, datetime.now(timezone.utc).date(), int(os.getenv('HISTORY_DAYS', '365')))
    if old:
        save(DATA / 'previous.json', old)
    save(file, new)
    print('Committed', len(new['days']), 'days and', len(new['activities']), 'activities')
    return new['updated']


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        # Avoid dumping response bodies, private fields or authentication headers into logs.
        print(str(exc) if isinstance(exc, ImportFailure) else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
