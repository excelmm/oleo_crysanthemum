"""Run and write the private daily Crysanthemum report without API keys."""
import argparse, collections, json, subprocess, sys
from pathlib import Path
from urllib.parse import quote
from tracker import ROOT, key, write

BASE=ROOT/'local'/'scheduled'
STATE=BASE/'state.json'
OUTPUT=BASE/'Crysanthemum 9am Crawl.md'
def read(p):
    return json.loads(p.read_text(encoding='utf-8'))
def esc(s):
    return ''.join(('\\'+c if c in r'\`*_[]<>|#' else c) for c in str(s)).replace('\n',' ')
def mklink(a,u):
    return '['+esc(a)+']('+quote(u,safe=":/?&=%._~-+!$@;,") +')'

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--report-only',action='store_true');a=p.parse_args()
    BASE.mkdir(parents=True,exist_ok=True)
    if not STATE.exists():write(STATE,(ROOT/'local/state.json').read_text(encoding='utf-8'))
    old=read(STATE)
    if not a.report_only:
        subprocess.run([sys.executable,str(ROOT/'tracker.py'),'--refresh','--state',str(STATE),'--out',str(BASE/'Latest_Crysanthemum.html')],check=True)
    d=read(STATE)
    prev=set() if a.report_only else {key(x['url']) for x in old.get('inbox',[])}
    fresh=[x for x in d.get('inbox',[]) if key(x['url']) not in prev]
    updated=d['runAt']
    industry_new=[x for x in fresh if x.get('type')=='Industry']
    company_new=[x for x in fresh if x.get('type')!='Industry']
    industries=[]
    for sid,items in d.get('candidates',{}).items():
        if not sid.startswith('IND_'):continue
        v=[x for x in items if x.get('topic') and x.get('dateHint')]
        industries.extend(sorted(v,key=lambda x:x.get('dateHint',''),reverse=True)[:5])
    industries=sorted({key(x['url']):x for x in industries}.values(),key=lambda x:x['dateHint'],reverse=True)[:18]
    sr=[s for s in read(ROOT/'sources.json') if s.get('active')]
    statuses=collections.Counter(x.get('status','Not checked') for x in d['results'].values())
    ok=sum(statuses[s] for s in ('Baseline','New links','No change'))
    lines=['# Crysanthemum daily crawl','',f"**Latest run:** {esc(updated.replace('T',' '))} (Singapore time)",'',f"**Coverage:** {ok} of {len(sr)} sources returned candidate links. **{len(sr)-ok}** returned an error, were blocked, or need review.",'',f'## Company news and reports ({len(company_new)} new links)','']
    if not company_new:lines+=['No new company links in this run.','']
    else:
        for x in sorted(company_new,key=lambda x:(-x['score'],x['company'])):
            lines+=['- '+esc(x['company'])+': '+mklink(x['title'],x['url'])+' • '+esc(x['type'])]
        lines+=['','Candidates come from publisher listing pages; publication dates and relevance may still need review.','']
    lines+=['## Industry news','',f'{len(industry_new)} new industry links in this run.','']
    if industry_new:
        for x in sorted(industry_new,key=lambda x:(-x['score'],x['company']))[:28]:
            lines+=['- '+esc(x.get('topic') or 'Industry news')+' · '+esc(x['company'])+': '+mklink(x['title'],x['url'])]
        lines+=['']
    if industries:
        lines+=['**Recent dated items**','']
        for x in industries:
            lines+=['- '+esc(x['dateHint'])+' · '+esc(x['company'])+': '+mklink(x['title'],x['url'])]
        lines+=['','Dates come from the publisher feed or link.','']
    lines+=['## Sources needing review','']
    for s in sr:
        v=d['results'].get(s['id'],{});status=v.get('status','Not checked')
        if status in ('Baseline','New links','No change'):continue
        lines+=['- '+esc(s['company'])+' ('+esc(s['type'])+'): '+esc(status)+' · '+esc(v.get('detail',''))]
    write(OUTPUT,'\n'.join(lines)+'\n')
    print(json.dumps({'tracked':len(sr),'returnedLinks':ok,'new':len(fresh),'industryNew':len(industry_new),'industrySources':sum(x['type']=='Industry' for x in sr),'issues':len(sr)-ok,'runAt':updated,'path':str(OUTPUT)}),flush=True)
if __name__=='__main__':main()
