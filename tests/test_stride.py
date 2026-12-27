from datetime import date
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock
from urllib.error import HTTPError

from app import collector as c, web


def fixture(n=1, day='2026-04-20'):
    return dict(activityId=n, startTimeLocal=day+' 09:40:00', activityType=dict(typeKey='running'),
                activityName='Private title', ownerFullName='Private name', startLatitude=42,
                distance=3000, duration=1800, averageHR=123, splitSummaries=[
                    dict(splitType='RWD_RUN', distance=1000, duration=400, noOfSplits=5),
                    dict(splitType='RWD_WALK', distance=2000, duration=1400),
                    dict(splitType='INTERVAL_ACTIVE', distance=2000, duration=1050)])


class Fake:
    def request(self, path, **params):
        if path == c.SEARCH:
            return [fixture()]
        if path == c.SUMMARY:
            return {'data': [dict(calendarDate='2026-04-20', movement={'steps': {'value': 6000}})]}
        if 'hrv-service' in path:
            return {'hrvSummaries': []}
        if 'sleep-service' in path:
            return [dict(calendarDate='2026-04-20', sleepTimeSeconds=26000)]
        return []


class CollectorTest(unittest.TestCase):
    def test_token_plain_text(self):
        with patch.object(c, 'build_opener') as op:
            op.return_value.open.return_value.__enter__.return_value.read.return_value = b'opaque\n'
            client = c.Client('example\n')
            request = op.return_value.open.call_args.args[0]
            self.assertEqual(request.get_header('Authorization'), 'ApiKey example')
            self.assertEqual(request.get_method(), 'POST')
            self.assertEqual(client.authorization, 'Bearer opaque')

    def test_retry_and_scrub(self):
        error = HTTPError('url', 429, 'sensitive response', {'Retry-After': '4'}, None)
        with patch.object(c, 'build_opener') as op, patch.object(c.time, 'sleep') as wait:
            op.return_value.open.side_effect = error
            with self.assertRaisesRegex(c.ImportFailure, '^Garmin personalapitoken-service HTTP 429$'):
                c.Client('example')
            self.assertEqual(wait.call_count, 3)
            self.assertEqual(wait.call_args_list[0].args, (4,))

    def test_resume_windows(self):
        self.assertEqual(list(c.windows(date(2024,2,2), date(2024,3,2), 28)),
                         [('2024-02-02','2024-02-29'), ('2024-03-01','2024-03-02')])

    def test_split_sources_not_added_twice(self):
        a = c.activity(fixture())
        self.assertEqual((a['metres'], a['runM'], a['runSec'], a['walkSec']), (3000,1000,400,1400))
        self.assertFalse({'ownerFullName','activityName','startLatitude'} & a.keys())
        row = fixture()
        row['splitSummaries'] = None
        self.assertNotIn('runSec', c.activity(row))

    def test_missing_is_not_zero(self):
        d = c.daily({'movement': {'steps': {'value': 0}}, 'stress': {'avgLevel': -1}})
        self.assertEqual(d, {'steps': 0})
        self.assertEqual(c.sleep({'sleepScores': {'overall': {'value': 80}}}), {'sleepScore': 80})

    def test_pagination(self):
        fake = MagicMock()
        fake.request.side_effect = [[fixture(i) for i in range(99)], [fixture(99)]]
        self.assertEqual(len(c.activities(fake,'2026-04-01','2026-04-30')), 100)
        self.assertEqual(fake.request.call_args.kwargs['start'], 99)

    def test_reconcile_incrementally(self):
        old = {'through':'2026-04-19','days':[{'date':'2026-03-01','steps':99}],
               'activities':[c.activity(fixture(2,'2026-03-01')), c.activity(fixture(3,'2026-04-18'))]}
        one = c.collect(Fake(),old,date(2026,4,20))
        two = c.collect(Fake(),one,date(2026,4,20))
        self.assertEqual(one['days'],two['days'])
        self.assertEqual(one['activities'],two['activities'])
        self.assertEqual([a['id'] for a in two['activities']],['1','2'])
        self.assertEqual(two['days'][-1]['sleepSec'],26000)
        self.assertEqual(two['days'][-1]['steps'],6000)

    def test_atomic_failure(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/'snapshot.json'
            c.save(path,{'good': True})
            with self.assertRaises(ValueError):
                c.save(path,{'bad': float('nan')})
            self.assertEqual(json.loads(path.read_bytes()),{'good': True})
            self.assertEqual(list(Path(d).iterdir()),[path])


class ExportTest(unittest.TestCase):
    def setUp(self):
        self.data = {'through':'2026-04-20', 'days':[{'date':'2026-04-18','steps':3300}],
                     'activities':[c.activity(fixture()), c.activity(fixture(2,'2026-04-13')),
                                   {'date':'2026-04-14','type':'walking','time':'13:10','id':'4'}]}

    def test_private_export(self):
        data = web.export(self.data,7,'running')
        self.assertNotIn('days',data)
        self.assertEqual(len(data['activities']),1)
        self.assertFalse({'time','id'} & data['activities'][0].keys())
        self.assertEqual(data['activities'][0]['runSec'],400)
        self.assertNotIn('Private',json.dumps(data))

    def test_ranges_and_scopes(self):
        self.assertEqual(len(web.export(self.data,7,'all')['activities']),2)
        self.assertEqual(len(web.export(self.data,28,'all')['days']),1)
        self.assertEqual(len(web.export(self.data,28,'activities')['activities']),3)
        self.assertNotIn('days',web.export(self.data,28,'activities'))
        with self.assertRaises(ValueError):
            web.export(self.data,365,'unknown')
        with self.assertRaises(ValueError):
            web.export(self.data,366,'all')


if __name__ == '__main__':
    unittest.main()
