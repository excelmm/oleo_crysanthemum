import unittest
from news_archive import archive, singapore_day

class NewsArchiveTest(unittest.TestCase):
    def test_singapore_day_boundary(self):
        self.assertEqual(singapore_day('2026-12-10T16:01:00Z'), '2026-12-11')
        self.assertEqual(singapore_day('2026-12-10T15:59:00Z'), '2026-12-10')
        self.assertEqual(singapore_day('2026-12-10T16:01:00'), '')

    def test_earliest_actual_crawl_wins(self):
        row = {'url':'https://example.org/news/one','title':'Oleochemical facility launches new pilot line','type':'News','company':'Example','date':'2026-12-08'}
        older = {'runAt':'2026-12-10T20:00:00+08:00','results':{'N':{'status':'Baseline','checked':'2026-12-10T19:00:00+08:00'}},'candidates':{'N':[row]}}
        newer = {'runAt':'2026-12-11T09:00:00+08:00','inbox':[dict(row,discovered='2026-12-11T09:00:00+08:00')]}
        result = archive([newer, older])
        self.assertEqual(result['days'], ['2026-12-11','2026-12-10'])
        self.assertEqual(len(result['entries']), 1)
        self.assertEqual(result['entries'][0]['crawledAt'], '2026-12-10T19:00:00+08:00')
        self.assertEqual(result['entries'][0]['date'], '2026-12-08')

if __name__ == '__main__':
    unittest.main()
