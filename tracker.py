"""Crysanthemum: bounded, public-source link discovery. Python 3.10+, stdlib only."""
import argparse, concurrent.futures, datetime as dt, html, json, os, pathlib, re, tempfile, threading, time
from email.utils import parsedate_to_datetime
import urllib.request as req
import urllib.error as err
from urllib.parse import urlsplit, urlunsplit, urljoin, parse_qsl, urlencode
from urllib.robotparser import RobotFileParser
from html.parser import HTMLParser
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ROOT=pathlib.Path(__file__).resolve().parent
TOPIC_FILE=ROOT/'industry_topics.json'
INDUSTRY_TOPICS=[(label,re.compile(pattern,re.I)) for label,pattern in json.loads(TOPIC_FILE.read_text(encoding='utf-8'))] if TOPIC_FILE.is_file() else []
INDUSTRY_NOISE=re.compile(r'(?i)apply now|job vacancies?|tender|call for speakers?|register now|subscribe|exhibit with us|terms of use|privacy policy|our services|podcast library|product overview|consultant vacancy|careers|what are surfactants|how surfactants are made|^about surfactants|^surfactants and sustainability')
def industry_topic(title,path=''):
    text=title+' '+path.rstrip('/').split('/')[-1].replace('-', ' ').replace('_',' ')
    if INDUSTRY_NOISE.search(text) or len(title.strip())<20 or re.match(r'^[a-z]{2}(?:-[a-z]{2})?\s+\w+$',title.strip(),re.I) or re.search(r'/(?:commodities|solutions|topics|certification-schemes|events?|about|category|tag)(?:/|$)',path,re.I):return ''
    return next((label for label,rx in INDUSTRY_TOPICS if rx.search(text)),'')

UA='CrysanthemumTracker'
LIMIT=2500000
LOCKS={}
LOCK=threading.Lock()
GENERIC=re.compile(r'^(read more|learn more|click here|view|download|home|about us|news|press releases?|investor relations|contact us|annual reports?|quarterly results|next|previous|page \d+|\d+)$',re.I)
NOISE=re.compile(r'/(?:wp-admin|wp-json|careers?|contact|privacy|search|tags?|author|login|category|products?|events?/page)(?:/|$)',re.I)
BUSINESS=re.compile(r'oleochem|fatty (?:acid|alcohol)|glycerin|glycerol|methyl ester|soap noodle|surfactant|palm kernel|caprylic|capric',re.I)
SIGNAL=re.compile(r'acquisit|expansion|capacity|commission|joint venture|investment|earnings|results|certif|sustainab|production|supply|impairment|new plant|closure|merger',re.I)
PATH_NEWS=re.compile(r'news|press|release|announc|reports?|investor|insight|blogs?|\.pdf|/20\d{2}/|\.ashx',re.I)

def timestamp():
    try: zone=ZoneInfo('Asia/Singapore')
    except ZoneInfoNotFoundError: zone=dt.timezone(dt.timedelta(hours=8))
    return dt.datetime.now(zone).isoformat(timespec='seconds')

def host(url):
    return (urlsplit(url).hostname or '').lower().removeprefix('www.')

def canonical(url,base=''):
    try:
        p=urlsplit(urljoin(base,url))
        if p.scheme not in ('http','https') or not p.hostname or p.username or p.password or p.port not in (None,80,443): return ''
        if not re.fullmatch(r'[a-z0-9.-]+\.[a-z]{2,}',p.hostname,re.I) or p.hostname.endswith(('.local','.internal','.localhost')): return ''
        qs=sorted((k,v) for k,v in parse_qsl(p.query,keep_blank_values=True)
                  if not k.lower().startswith('utm_') and k.lower() not in ('fbclid','gclid','mc_cid','mc_eid'))
        return urlunsplit((p.scheme,p.netloc.lower(),p.path.rstrip('/') or '/',urlencode(qs),''))
    except ValueError: return ''

def key(url):
    p=urlsplit(url)
    return host(url)+p.path+('?' + p.query if p.query else '')

class Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links=[];self.cur=None;self.copy=[];self.ignore=0
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag in ('script','style'): self.ignore+=1
        if tag=='a' and a.get('href'):
            self.handle_endtag('a'); self.cur=(a['href'],[a.get('aria-label') or a.get('title') or ''])
        if tag=='img' and self.cur and a.get('alt'):self.cur[1].append(a['alt'])
    def handle_data(self,s):
        if self.ignore:return
        if self.cur:self.cur[1].append(s)
        if len(self.copy)<100:self.copy.append(s)
    def handle_endtag(self,tag):
        if tag in ('script','style'):self.ignore=max(0,self.ignore-1)
        if tag=='a' and self.cur:
            self.links.append((self.cur[0],re.sub(r'\s+',' ',' '.join(self.cur[1])).strip()));self.cur=None

class NoRedirect(req.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

def fetch(url, allowed=lambda _u:True, timeout=9, limit=LIMIT):
    op=req.build_opener(NoRedirect)
    for _ in range(4):
        if not canonical(url) or not allowed(url):raise ValueError('Redirect or URL outside the approved scope')
        try:
            with op.open(req.Request(url,headers={'User-Agent':UA+'/1.0','Accept':'text/html, application/rss+xml, application/atom+xml, text/plain, application/xml;q=0.8'}),timeout=timeout) as r:
                raw=r.read(limit+1)
                if len(raw)>limit:raise ValueError('Page exceeds size cap')
                return url,r.headers.get_content_type(),raw.decode(r.headers.get_content_charset() or 'utf-8','replace')
        except err.HTTPError as e:
            with e:
                target=e.headers.get('Location')
                if e.code not in (301,302,303,307,308) or not target:raise
                new=urljoin(url,target)
                if host(new)!=host(url) or (urlsplit(url).scheme=='https' and urlsplit(new).scheme!='https'):
                    raise ValueError('Redirects to another publisher or to insecure HTTP; review source URL')
                url=new
    raise ValueError('Too many redirects')

def robots(url):
    p=urlsplit(url); endpoint=urlunsplit((p.scheme,p.netloc,'/robots.txt','',''))
    try:
        _, mime, content=fetch(endpoint,timeout=6,limit=400000)
        if mime not in ('text/plain','application/octet-stream'):raise ValueError('robots.txt response needs review')
    except err.HTTPError as e:
        if e.code in (404,410):return lambda _u: True
        raise
    rp=RobotFileParser();rp.parse(content.splitlines())
    if rp.crawl_delay(UA) or rp.crawl_delay('*') or rp.request_rate(UA) or rp.request_rate('*'):
        raise ValueError('Publisher sets an explicit crawl rate; use a manually approved feed')
    return lambda u:rp.can_fetch(UA,u)

def parse_candidates(body,base,source,feed=False):
    if feed:
        import xml.etree.ElementTree as ET
        if re.search(r'<!DOCTYPE|<!ENTITY',body,re.I):raise ValueError('Feed document type not supported')
        root=ET.fromstring(body)
        tag=lambda n:n.tag.rsplit('}',1)[-1]
        pairs=[]
        for node in root.iter():
            if tag(node) not in ('item','entry'):continue
            title=next((n.text or '' for n in node if tag(n)=='title'),'')
            link=next((n.get('href') or n.text or '' for n in node if tag(n)=='link' and n.get('rel','alternate')=='alternate'),'')
            date=next((n.text or '' for n in node if tag(n) in ('pubDate','published','updated','date')),'')
            pairs.append((link,title,date))
    else:
        parser=Links();parser.feed(body);parser.close();parser.handle_endtag('a');pairs=[(*v,'') for v in parser.links]
    excluded=[x.strip().lower() for x in source.get('exclude','').split(',') if x.strip() and not x.strip().isalpha()]
    terms=[x.strip().lower() for x in source.get('keywords','').split(',') if len(x.strip())>=4]
    found={}
    for raw,title,pubdate in pairs:
        title=re.sub(r'\s+',' ',html.unescape(title)).strip()
        url=canonical(raw,base)
        if not url or key(url)==key(canonical(base)) or len(title)<13 or len(title)>400 or GENERIC.fullmatch(title):continue
        p=urlsplit(url)
        if host(url)!=host(base) and not host(url).endswith('.'+host(base)) and not (host(url)=='sgx.com' and source.get('company')=='First Resources'):continue
        if NOISE.search(p.path) or re.search(r'\.(?:jpg|png|svg|css|zip|gif|js|webp|mp4)$',p.path,re.I):continue
        blob=title+' '+p.path
        topic=industry_topic(title,p.path) if source['type']=='Industry' else ''
        if source['type']=='Industry' and not topic:continue
        if any(x in p.path.lower() for x in excluded):continue
        if not (topic or feed or PATH_NEWS.search(blob) or BUSINESS.search(title) or SIGNAL.search(title) or any(x in blob.lower() for x in terms)):continue
        if re.fullmatch(r'(?i)(?:download |view |read )?(?:annual reports?|news & (?:media|events)|press releases?|quarterly results?|investor relations|all news)',title):continue
        score=2*bool(BUSINESS.search(title))+bool(SIGNAL.search(title))+bool(PATH_NEWS.search(p.path))
        m=re.search(r'(?<!\d)(20\d{2})[-/](\d{2})[-/](\d{2})(?!\d)',p.path)
        hint=''
        if m:
            try:hint=dt.date(*map(int,m.groups())).isoformat()
            except ValueError:pass
        item=dict(title=title,url=url,company=source['company'],source=source['id'],type=source['type'],score=score,dateHint=hint,topic=topic)
        if pubdate:
            try:hint=dt.date.fromisoformat(pubdate[:10]).isoformat()
            except ValueError:
                try:hint=parsedate_to_datetime(pubdate).date().isoformat()
                except (ValueError,TypeError,OverflowError):pass
        item['dateHint']=hint
        if topic and hint and (dt.date.today()-dt.date.fromisoformat(hint)).days>120:continue
        if key(url) not in found or found[key(url)]['score']<score:found[key(url)]=item
    return sorted(found.values(),key=lambda x:(x['score'],x['dateHint']),reverse=True)[:100]

def scan_one(source):
    attempted=timestamp()
    url=source['feed'] or source['url']
    try:
        if not canonical(url):raise ValueError('Invalid or non-public URL')
        with LOCK:lock=LOCKS.setdefault(host(url),threading.Lock())
        with lock:
            try:
                permit=robots(url)
                if not permit(url):return source,'Blocked','Disallowed by publisher robots.txt',[],attempted
                final,mime,body=fetch(url,permit)
                if re.search(r'<title[^>]*>\s*(?:just a moment|access denied|request rejected|attention required)',body[:12000],re.I):
                    return source,'Blocked','Publisher returned an access challenge; no retry',[],attempted
                if mime not in ('text/html','application/xhtml+xml','text/xml','application/xml','application/rss+xml','application/atom+xml'):
                    return source,'Review','Response is not a supported listing or feed',[],attempted
                items=parse_candidates(body,final,source,bool(source['feed']))
                return source,'OK' if items else 'Review',f'{len(items)} candidate links' if items else 'No usable links; check for JavaScript, selector changes or an empty listing',items,attempted
            finally:time.sleep(.45)
    except err.HTTPError as e:
        return source,'Blocked' if e.code in (401,403,429) else 'Error',f'HTTP {e.code} (listing or robots.txt)',[],attempted
    except Exception as e:
        return source,'Error',str(e)[:180],[],attempted

def merge(scan,old):
    seen=set(old.get('seen',[]));initialized=set(old.get('initialized',[]))
    results=dict(old.get('results',{})); current=dict(old.get('candidates',{}))
    fresh=[]
    for s,status,detail,items,attempted in scan:
        sid=s['id']
        if status=='OK':
            keys=[key(x['url']) for x in items]
            if sid not in initialized:
                status='Baseline'; initialized.add(sid)
                detail+=' · first scan, not treated as new'
            else:
                unseen=[x for x in items if key(x['url']) not in seen]
                for x in unseen: fresh.append(dict(x,discovered=attempted))
                status='New links' if unseen else 'No change'
                detail+=f' · {len(unseen)} new'
            seen.update(keys)
            current[sid]=[dict(x,crawledAt=attempted) for x in items]
        results[sid]=dict(status=status,detail=detail,checked=attempted,count=len(items))
    inbox={key(x['url']):x for x in old.get('inbox',[])}
    for x in fresh:inbox[key(x['url'])]=x
    return dict(seen=sorted(seen),initialized=sorted(initialized),results=results,candidates=current,
                inbox=sorted(inbox.values(),key=lambda x:x['discovered'],reverse=True)[:500],runAt=timestamp())

def write(path,buf):
    path.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8',newline='\n') as f:f.write(buf)
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

def build(sources,brief,state,out,public_preview=False,live_crawl=False,news_archive=None):
    # A private live view can show the configured source directory without crawl state or source rules.
    directory=[{k:s[k] for k in ('id','company','type','url')} for s in sources if s.get('active') and canonical(s.get('url',''))]
    if public_preview:
        sources=[];state={}
        if not live_crawl:directory=[]
    reports=json.loads((ROOT/'reports.json').read_text(encoding='utf-8'))
    financials=json.loads((ROOT/'financials.json').read_text(encoding='utf-8'))
    industry_file=ROOT/'industry_highlights.json'
    inds=ROOT/'industry_recent.json'
    industry=dict(highlights=json.loads(industry_file.read_text(encoding='utf-8')) if industry_file.exists() else [],
                  recent=json.loads(inds.read_text(encoding='utf-8')) if inds.exists() else [],
                  topics=[label for label,_ in INDUSTRY_TOPICS])
    if not public_preview:
        latest={}
        for rows in state.get('candidates',{}).values():
            for x in rows:
                if x.get('type')=='Industry':latest[key(x['url'])]=x
        if latest:industry['recent']=sorted(latest.values(),key=lambda x:(x.get('dateHint',''),x.get('score',0)),reverse=True)[:132]
    fx_path=ROOT/'fx.json'
    fx=json.loads(fx_path.read_text(encoding='utf-8')) if fx_path.exists() else {}
    data=dict(sources=sources,sourceDirectory=directory,brief=brief,reports=reports,financials=financials,fx=fx,industry=industry,newsArchive=news_archive or {},state={k:v for k,v in state.items() if k not in ('seen','initialized')},preview=public_preview,liveCrawl=live_crawl)
    payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    template=(ROOT/'dashboard.template.html').read_text(encoding='utf-8')
    write(out,template.replace('__CRYS_DATA__',payload))

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--refresh',action='store_true',help='Run a one-off public-source check')
    p.add_argument('--only',nargs='+',help='Limit refresh to these source IDs')
    p.add_argument('--out',type=pathlib.Path,default=ROOT/'Crysanthemum.html')
    p.add_argument('--state',type=pathlib.Path,default=ROOT/'local'/'state.json')
    p.add_argument('--preview',action='store_true',help='Generate the hosted edition: editorial content only')
    p.add_argument('--live',action='store_true',help='Build for the private hosted Worker with the crawl API')
    p.add_argument('--news-archive',type=pathlib.Path,help='Optional sanitized news crawl archive to include')
    a=p.parse_args()
    if a.live and not a.preview:p.error('--live requires --preview')
    if a.preview and a.refresh:p.error('A static preview does not run a crawl')
    if a.only and not a.refresh:p.error('--only requires --refresh')
    sources=json.loads((ROOT/'sources.json').read_text(encoding='utf-8'))
    brief=json.loads((ROOT/'brief.json').read_text(encoding='utf-8'))
    state=json.loads(a.state.read_text(encoding='utf-8')) if a.state.exists() and not a.preview else {}
    if a.refresh:
        ids=set(a.only or [])
        if ids-set(s['id'] for s in sources if s['active']):p.error('Unknown or disabled source IDs')
        active=[s for s in sources if s['active'] and (not ids or s['id'] in ids)]
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:state=merge(pool.map(scan_one,active),state)
        write(a.state,json.dumps(state,ensure_ascii=False,indent=2)+'\n')
        for s in active:
            row=state['results'][s['id']]
            print(f"{s['id']:12} {row['status']:10} {s['company']}: {row['detail']}")
    build(sources,brief,state,a.out,a.preview,a.live,json.loads(a.news_archive.read_text(encoding="utf-8")) if a.news_archive else None)
    print('Dashboard:',a.out)

if __name__=='__main__':main()
