"""Produce a dated, sanitized archive from saved crawl snapshots. No network access."""
import argparse
import datetime as dt
import json
import re
from pathlib import Path
from urllib.parse import urlsplit
from tracker import key

SG = dt.timezone(dt.timedelta(hours=8))
SIGNAL = re.compile(r'acquisit|expansion|capacity|commission|joint venture|invest|earnings|results|certif|sustainab|production|supply|new plant|closure|merger|dividend|launch|partnership|facility|oleochem|fatty (?:acid|alcohol)|glycerin|surfactant|palm oil|palm kernel',re.I)
NOISE = re.compile(r'^switch to |^about |^results, presentations and reports$|^certificates|^sustainable supply chains$|^consolidated (?:results|operating results|cash flows)|^.+ as an investment case$|^fatty acid refers|^efficacy and action|careers|contact us',re.I)

def singapore_day(stamp):
    try:
        when=dt.datetime.fromisoformat(stamp.replace('Z','+00:00'))
        return when.astimezone(SG).date().isoformat() if when.tzinfo else ''
    except (AttributeError, ValueError, OverflowError):
        return ''

def archive(states, selected=(), supplements=(), curated=()):
    candidates={}
    days=set()
    editorial={key(x['url']):x for x in curated if x.get('url')}
    def take(row, stamp, trusted=False):
        d=singapore_day(stamp)
        if not d or row.get('type') not in ('News','Industry'):return
        title=row.get('title','').strip()
        url=row.get('url','')
        try:
            p=urlsplit(url)
            if p.scheme not in ('http','https') or not p.hostname or p.username or p.password:return
        except ValueError:return
        k=key(url)
        supplied=editorial.get(k,{})
        if not (title and (trusted or supplied or row.get('topic') or (len(title)>=25 and SIGNAL.search(title) and not NOISE.search(title)))):return
        item={n:v for n,v in {**row,**supplied,'crawledAt':stamp,'url':url}.items() if n in ('company','type','title','url','topic','date','dateHint','summary','why','priority') and isinstance(v,str) and v}
        item.update(type=row['type'],crawledAt=stamp)
        old=candidates.get(k)
        if old is None or d<singapore_day(old['crawledAt']):candidates[k]=item
    for state in states:
        if d:=singapore_day(state.get('runAt')):days.add(d)
        for row in state.get('inbox',[]):take(row,row.get('discovered') or row.get('crawledAt'),True)
        for sid,rows in state.get('candidates',{}).items():
            check=state.get('results',{}).get(sid,{})
            for row in rows:
                stamp=row.get('crawledAt') or (check.get('checked') if check.get('status') in ('OK','Baseline','New links','No change') else None)
                take(row,stamp)
    for row in selected:take(row,row.get('crawledAt'),True)
    for row in supplements:
        d=row.get('foundOn','')
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',d) or not row.get('url'):continue
        days.add(d)
        if key(row['url']) not in candidates:
            candidates[key(row['url'])]={k:v for k,v in row.items() if k in ('company','type','title','url','topic','date','summary','foundOn')}
    return {'days':sorted(days,reverse=True),'entries':sorted(candidates.values(),key=lambda r:r.get('crawledAt',r.get('foundOn','')),reverse=True)}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--state',type=Path,nargs='+',required=True);p.add_argument('--selected',type=Path)
    p.add_argument('--curated',type=Path,nargs='*',default=[]);p.add_argument('--supplements',type=Path);p.add_argument('--out',type=Path,required=True)
    a=p.parse_args()
    def read(path):return json.loads(path.read_text(encoding='utf-8'))
    editorial=[]
    for path in a.curated:
        rows=read(path); editorial.extend(rows if isinstance(rows,list) else rows['stories'])
    out=archive([read(p) for p in a.state],read(a.selected) if a.selected else [],read(a.supplements) if a.supplements else [],editorial)
    a.out.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f"{len(out['entries'])} archived headlines; {len(out['days'])} recorded days")
if __name__=='__main__':main()
