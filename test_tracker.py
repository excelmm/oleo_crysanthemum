import unittest, tempfile, pathlib, json
from tracker import canonical,key,parse_candidates,merge,build

SOURCE=dict(id='N1',company='Fixture Oleo',type='News',keywords='results,news',exclude='')
BASE='https://example.com/news'
DOC='<main><a href="/news/2026/12/10/launch?utm_source=a">New glycerine plant commissioned</a><a href="/news/2026/12/10/launch">New glycerine plant commissioned</a><a href="https://other.com/news/abc">News about a different company</a><a href="/news/other">Read more</a></main>'
TIME='2026-12-10T12:00:00+08:00'

class Tests(unittest.TestCase):
    def test_canonical(self):
        self.assertEqual(canonical('/news/?utm_source=x&a=1#top',BASE),BASE+'?a=1')
        self.assertEqual(key('http://www.example.com/a'),'example.com/a')
        for s in ('javascript:alert(1)','https://localhost/a','https://1.2.3.4/a','https://a:pass@example.com/a'):
            self.assertFalse(canonical(s,BASE))

    def test_html_candidates(self):
        rows=parse_candidates(DOC,BASE,SOURCE)
        self.assertEqual(len(rows),1); self.assertEqual(rows[0]['dateHint'],'2026-12-10')
        self.assertEqual(rows[0]['company'],SOURCE['company'])

    def test_atom(self):
        feed='<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>December Research Brief</title><link href="/research/example"/></entry></feed>'
        self.assertEqual(parse_candidates(feed,BASE,SOURCE,True)[0]['url'],'https://example.com/research/example')
        with self.assertRaises(ValueError):parse_candidates('<!DOCTYPE feed><feed/>',BASE,SOURCE,True)

    def test_baseline_then_new_then_no_change(self):
        a=parse_candidates(DOC,BASE,SOURCE); b=a+[dict(a[0],url=BASE+'/new',title='New earnings release')]
        scan=lambda r:[(SOURCE,'OK','test',r,TIME)]
        state=merge(scan(a),{})
        self.assertEqual(state['results']['N1']['status'],'Baseline');self.assertEqual(state['inbox'],[])
        state=merge(scan(b),state)
        self.assertEqual(state['results']['N1']['status'],'New links');self.assertEqual(len(state['inbox']),1)
        state=merge(scan(b),state)
        self.assertEqual(state['results']['N1']['status'],'No change');self.assertEqual(len(state['inbox']),1)
        state=merge([(SOURCE,'Blocked','test',[],TIME)],state)
        self.assertEqual(state['results']['N1']['status'],'Blocked');self.assertEqual(len(state['inbox']),1)

    def test_hosted_view_excludes_local_data_and_escapes_markup(self):
        with tempfile.TemporaryDirectory() as root:
            f=pathlib.Path(root)/'index.html'
            s=dict(SOURCE,id='local-nonpublic-id')
            b={'date':'2026-12-10','stories':[],'key':'</script>'}
            build([s],b,{'results':{'local-nonpublic-id':{}}},f,True)
            txt=f.read_text(encoding='utf-8')
            self.assertNotIn('local-nonpublic-id',txt);self.assertIn('\\u003c/script\\u003e',txt)
            self.assertIn('"sources":[]',txt)

if __name__=='__main__':unittest.main()
