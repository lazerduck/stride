from datetime import date
import json
import queue
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from app import collector, manual, web


class CyclingTests(unittest.TestCase):
    def test_cycling_stats_and_export(self):
        sample = {
            'activityId': 1, 'startTimeLocal': '2026-05-03 10:20:00',
            'activityType': {'typeKey': 'road_biking'}, 'averageSpeed': 5.5,
            'maxSpeed': 8.2, 'averageBikingCadenceInRevPerMinute': 78.9, 'avgPower': 141.2,
        }
        ride = collector.activity(sample)
        self.assertEqual((ride['avgSpeedKmh'], ride['maxSpeedKmh']), (19.8, 29.52))
        self.assertEqual((ride['bikeCadence'], ride['avgPowerW']), (79, 141))
        data = {'through': '2026-05-04', 'activities': [ride, dict(ride, type='running')]}
        result = web.export(data, 7, 'cycling')
        self.assertEqual(len(result['activities']), 1)
        self.assertNotIn('time', result['activities'][0])
        self.assertNotIn('id', result['activities'][0])
        self.assertNotIn('days', result)

    def test_not_all_power_is_cycling(self):
        self.assertNotIn('avgPowerW', collector.activity({
            'activityId': 2, 'startTimeLocal': '2026-01-03 14:00:00', 'avgPower': 160,
            'activityType': {'typeKey': 'running'}}))
        for sport in ('cycling', 'road_cycling', 'mountain_biking', 'indoor_cycling', 'gravel_cycling'):
            self.assertTrue(collector.cycling(sport), sport)
        for sport in ('running', 'walking', 'kayaking_v2', 'boating_v2', 'motorcycling'):
            self.assertFalse(collector.cycling(sport), sport)


class ManualTests(unittest.TestCase):
    def completion(self, worker):
        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            status = worker.status()
            if status['state'] != 'running':
                return status
            time.sleep(.005)
        self.fail('Worker did not finish')

    def test_single_import_and_cooldown(self):
        started, release = threading.Event(), threading.Event()
        def run():
            started.set()
            release.wait(2)
            return '2026-01-01T14:00:00+00:00'
        worker = manual.Manual(run)
        self.assertEqual(worker.status()['state'], 'idle')
        code, first = worker.start()
        self.assertEqual(code, 202)
        self.assertTrue(started.wait(1))
        other = worker.start()[1]
        self.assertEqual(first['request'], other['request'])
        release.set()
        self.assertEqual(self.completion(worker)['state'], 'complete')
        self.assertEqual(worker.start()[0], 429)

    def test_failure_is_sanitised_and_retry_is_possible(self):
        def run():
            raise RuntimeError('sensitive failure')
        worker = manual.Manual(run, cooldown=0)
        worker.start()
        status = self.completion(worker)
        self.assertEqual(status['state'], 'failed')
        self.assertNotIn('sensitive', json.dumps(status))
        worker.run = lambda: 'done'
        worker.start()
        self.assertEqual(self.completion(worker)['updated'], 'done')

    def test_scheduled_and_manual_writers_serialize(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            entered = threading.Event()
            def second():
                with collector.writer_lock(path):
                    entered.set()
            with collector.writer_lock(path):
                t = threading.Thread(target=second)
                t.start()
                self.assertFalse(entered.wait(.04))
            t.join(timeout=2)
            self.assertTrue(entered.is_set())

    def test_reject_untrusted_triggers(self):
        handler = object.__new__(manual.Handler)
        handler.path = '/api/sync'
        handler.reply = lambda code, data: code
        safe = {'Host': 'localhost:8000', 'Origin': 'http://localhost:8000', 'X-Stride-Sync': '1'}
        for additional in ({'Origin': 'https://elsewhere.example'}, {'Origin': 'null'},
                           {'Sec-Fetch-Site': 'cross-site'}, {'X-Stride-Sync': ''},
                           {'Content-Length': '4'}, {'Transfer-Encoding': 'chunked'},
                           {'Host': 'unknown', 'Origin': 'http://unknown'}):
            handler.headers = {**safe, **additional}
            self.assertEqual(handler.do_POST(), 403)
        handler.headers = safe
        handler.path = '/api/sync?request=other'
        self.assertEqual(handler.do_POST(), 403)
        handler.path = '/api/sync'
        with patch.object(handler, 'server', create=True) as server:
            server.worker.start.return_value = (202, {})
            self.assertEqual(handler.do_POST(), 202)
            server.worker.start.assert_called_once_with()

    def test_no_full_history_on_manual_import(self):
        with tempfile.TemporaryDirectory() as folder:
            data_dir = Path(folder)
            key_path = data_dir / 'key'
            key_path.write_text('placeholder')
            old = {'through': '2026-06-08', 'activities': [], 'days': []}
            collector.save(data_dir / 'snapshot.json', old)
            dates = queue.Queue()
            class Source:
                def request(self, path, **params):
                    if path == collector.SEARCH:
                        dates.put((params['startDate'], params['endDate']))
                    if path == collector.SUMMARY:
                        return {'data': [{'calendarDate': params['endDate']}]}
                    return []
            with patch.object(collector, 'DATA', data_dir), patch.dict('os.environ', KEY_FILE=str(key_path)), \
                    patch.object(collector, 'Client', return_value=Source()), patch.object(collector, 'datetime') as dt:
                dt.now.return_value.date.return_value = date(2026, 6, 9)
                dt.now.return_value.isoformat.return_value = '2026-06-09T09:30:00+00:00'
                worker = manual.Manual()
                worker.start()
                self.assertEqual(self.completion(worker)['state'], 'complete')
                self.assertEqual(dates.get_nowait(), ('2026-06-02','2026-06-09'))
                self.assertEqual(json.loads((data_dir / 'previous.json').read_bytes()), old)


if __name__ == '__main__':
    unittest.main()
