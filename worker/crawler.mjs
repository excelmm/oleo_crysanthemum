import sources from './sources.mjs';
import baseline from './baseline.mjs';

const UA='CrysanthemumTracker';
const industryPatterns=industryRules.map(([label,pattern])=>[label,new RegExp(pattern,'i')]);
const industryNoise=/apply now|job vacancies?|tender|call for speakers?|register now|subscribe|exhibit with us|terms of use|privacy policy|our services|podcast library|product overview|consultant vacancy|careers|what are surfactants|how surfactants are made|^about surfactants|^surfactants and sustainability/i;
export function industryTopic(title,url){
 const path=String(url||'').split('?')[0].replace(/\/$/,'').split('/').at(-1)||'';
 const text=title+' '+path.replace(/[_-]+/g,' ');
 if(industryNoise.test(text)||title.trim().length<20||/^[a-z]{2}(?:-[a-z]{2})?\s+\w+$/i.test(title.trim())||/\/(?:commodities|solutions|topics|certification-schemes|events?|about|category|tag)(?:\/|$)/i.test(String(url).split('?')[0]))return '';
 return industryPatterns.find(([,rx])=>rx.test(text))?.[0]||'';
}
const industryCutoff=()=>new Date(Date.now()-120*86400000).toISOString().slice(0,10);
const STEP=2, LEASE=90_000, ABANDONED=6*60*60*1000, COOLDOWN=90_000;
const DEFAULT_READ_LIMIT=875_000, ROBOT_READ_LIMIT=128_000;
const GENERIC=/^(?:(?:download|view|read) (?:more|all|report|pdf)|click here|download|view|here|home|about us|news|press releases?|investor relations|contact us|annual reports?|quarterly results|next|previous|page \d+|\d+)$/i;
const NOISE=/\/(?:wp-admin|wp-json|careers?|contact|privacy|search|tags?|author|login|category|products?)(?:\/|$)/i;
const BUSINESS=/oleochem|fatty (?:acid|alcohol)|glycerin|glycerol|methyl ester|soap noodle|surfactant|palm kernel|caprylic|capric/i;
const SIGNAL=/acquisit|expansion|capacity|commission|joint venture|investment|earnings|results|certif|sustainab|production|supply|impairment|new plant|closure|merger/i;
const LISTING=/news|press|release|announc|reports?|investor|insight|blogs?|\.pdf|\/20\d{2}\/|\.ashx|财报|公告|报告/i;
const knownPublicHost=h=>/^[a-z\d.-]+\.[a-z]{2,}$/i.test(h)&&!/[.]?(?:localhost|\.local|\.internal|\.test)$/i.test(h);
export const sourceCount=sources.length;
const host=u=>new URL(u).hostname.toLowerCase().replace(/^www\./,'');
export function canonical(value,base){
  try{
    const p=base?new URL(value,base):new URL(value);
    if (!['http:','https:'].includes(p.protocol)||p.username||p.password||p.port||!knownPublicHost(p.hostname))return '';
    p.hash='';p.pathname=p.pathname.replace(/\/+$/,'')||'/';
    for(const k of [...p.searchParams.keys()])if(/^utm_/i.test(k)||/^(fbclid|gclid|mc_cid|mc_eid)$/i.test(k))p.searchParams.delete(k);
    p.searchParams.sort();return p.href;
  }catch(_){return '';}
}
const key=url=>{const p=new URL(url);return host(url)+p.pathname+p.search;};
const msg=(status,detail)=>Object.assign(new Error(detail),{crawlStatus:status});
const safeRedirect=(initial,next)=>host(initial)===host(next)&&!(new URL(initial).protocol==='https:'&&new URL(next).protocol!=='https:');
const cancel=res=>{try{const p=res.body?.cancel();if(p)p.catch(()=>{});}catch(_){}};

// Per-source budget is four outbound requests, including redirects and robots.
// Two sources per request => at most eight publisher requests. No asset or article fetches.
async function fetchPage(raw,budget,opts={}){
  let url=canonical(raw);
  if(!url)throw msg('Review','Source is not an allowed public HTTP URL');
  const initial=url;
  for(let redirects=0;redirects<2;redirects++){
    if(opts.permit&&!opts.permit(url))throw msg('Blocked','Publisher robots.txt disallows the target URL or redirected origin');
    if(budget.left--<=0)throw msg('Review','Publisher redirect budget exhausted');
    const signal=AbortSignal.timeout(8_000);
    let res;
    try{
      res=await fetch(url,{redirect:'manual',signal,headers:{'User-Agent':UA+'/1.0','Accept':opts.robots?'text/plain':'text/html, application/xhtml+xml, application/rss+xml, application/atom+xml, text/xml;q=0.8'}});
    }catch(_){throw msg('Error','Publisher unavailable or request timed out');}
    const code=res.status;
    if([301,302,303,307,308].includes(code)){
      const next=canonical(res.headers.get('location')||'',url);cancel(res);
      if(!next||next===url||!safeRedirect(initial,next))throw msg('Review','Publisher redirects outside the configured host; review source URL');
      url=next;continue;
    }
    if((code===404||code===410)&&opts.robots){cancel(res);return {url,mime:'text/plain',body:''};}
    if(!res.ok){
      cancel(res);if([401,403,429].includes(code))throw msg('Blocked',`Publisher returned HTTP ${code}; no retry`);
      throw msg('Error',`Publisher returned HTTP ${code}`);
    }
    const mime=(res.headers.get('content-type')||'').split(';',1)[0].toLowerCase().trim();
    const max=opts.robots?ROBOT_READ_LIMIT:DEFAULT_READ_LIMIT;
    if(opts.robots&&!['text/plain','application/octet-stream'].includes(mime)){cancel(res);throw msg('Review','robots.txt response was not plain text');}
    if(!opts.robots&&!['text/html','application/xhtml+xml','application/rss+xml','application/atom+xml','text/xml','application/xml'].includes(mime)){cancel(res);throw msg('Review','Publisher response is not a supported listing or feed');}
    if(Number(res.headers.get('content-length'))>max){cancel(res);throw msg('Review','Publisher listing exceeded the size limit');}
    if(!res.body)return {url,mime,body:''};
    const reader=res.body.getReader(), decoder=new TextDecoder();
    let bytes=0, body='';
    try{
      for(;;){
        const chunk=await reader.read();if(chunk.done)break;
        bytes+=chunk.value.byteLength;if(bytes>max)throw msg('Review','Publisher listing exceeded the size limit');
        body+=decoder.decode(chunk.value,{stream:true});
      }
      body+=decoder.decode();
    }catch(e){
      try{await reader.cancel();}catch(_){}
      throw e?.crawlStatus?e:msg('Error','Publisher response was interrupted or timed out');
    }
    return {url,mime,body};
  }
  throw msg('Review','Publisher redirect limit exceeded');
}
const cleanPercent=s=>s.replace(/%[\da-f]{2}/gi,h=>{const c=String.fromCharCode(parseInt(h.slice(1),16));return /[\w.~-]/.test(c)?c:h.toUpperCase();});
const literal=s=>s.replace(/[|\\{}()[\]^$+?.]/g,'\\$&');
export function robotsPolicy(body,origin){
  if(body.length>ROBOT_READ_LIMIT||/<(?:html|script|body)\b/i.test(body.slice(0,3000)))throw msg('Review','robots.txt needs manual review');
  let groups=[];let group={agents:[],rules:[]};let seenRules=false;
  for(let l of body.replace(/^\uFEFF/,'').split(/\r?\n/)){
    l=l.split('#',1)[0].trim();
    let i=l.indexOf(':');if(i<0)continue;
    const name=l.slice(0,i).trim().toLowerCase(),v=l.slice(i+1).trim();
    if(name==='user-agent'){
      if(seenRules){groups.push(group);group={agents:[],rules:[]};seenRules=false;}
      if(v)group.agents.push(v.toLowerCase());
    }else if(group.agents.length&&['allow','disallow','crawl-delay','request-rate'].includes(name)){
      seenRules=true;group.rules.push([name,v]);
    }
  }
  if(group.agents.length)groups.push(group);
  const user=UA.toLowerCase();
  const best=Math.max(0,...groups.flatMap(g=>g.agents).filter(a=>a!=='*'&&user.startsWith(a)).map(a=>a.length));
  const selected=groups.filter(g=>g.agents.some(a=>best?a.length===best&&user.startsWith(a):a==='*'));
  const rules=selected.flatMap(g=>g.rules);
  if(rules.some(([n,v])=>['crawl-delay','request-rate'].includes(n)&&v&&v!=='0'))throw msg('Review','Publisher specifies a crawl rate; not fetched');
  if(rules.length>2000)throw msg('Review','robots.txt rule count needs manual review');
  const parsed=[];
  for(const [n,v] of rules){
    if(!['allow','disallow'].includes(n)||!v)continue;
    if(v.length>400||v.split('*').length>18)throw msg('Review','robots.txt pattern needs manual review');
    const p=cleanPercent(v.endsWith('$')?v.slice(0,-1):v);
    // Use a bounded ordered-substring matcher instead of a wildcard regex.
    const parts=p.split('*');
    parsed.push({allow:n==='allow',len:p.replace(/\*/g,'').length,parts,anchored:v.endsWith('$')});
  }
  function match(target,{parts,anchored}){
    if(!target.startsWith(parts[0]))return false;
    if(parts.length===1)return !anchored||target===parts[0];
    let at=parts[0].length;
    for(let i=1;i<parts.length;i++){
      const p=parts[i];
      if(anchored&&i===parts.length-1)return target.endsWith(p)&&target.length-p.length>=at;
      const k=target.indexOf(p,at);if(k<0)return false;at=k+p.length;
    }
    return true;
  }
  return url=>{
    const p=new URL(url);if(p.origin!==origin)return false;
    const target=cleanPercent(p.pathname+p.search);
    let weight=-1, result=true;
    for(const r of parsed)if((r.len>weight||r.len===weight&&r.allow)&&match(target,r)){
      weight=r.len;result=r.allow;
    }
    return result;
  };
}
const named={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' ',ndash:'–',mdash:'—',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”'};
function entities(raw){
  return raw.replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi,(all,x)=>{
    if(x[0]!=='#')return Object.hasOwn(named,x.toLowerCase())?named[x.toLowerCase()]:all;
    const n=x[1]?.toLowerCase()==='x'?parseInt(x.slice(2),16):parseInt(x.slice(1),10);
    try{return Number.isInteger(n)&&n>0?String.fromCodePoint(n):all;}catch(_){return all;}
  });
}
function attr(inside,word){
  const re=new RegExp('(?:^|\\s)'+word+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>\u0060]+))','i');
  const a=inside.match(re);return a?entities(a[1]??a[2]??a[3]??''):'';
}
const textOf=s=>entities(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]{0,2000}>/g,' ')).replace(/[\x00-\x1f\x7f\u200b\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim();
function matches(body,isFeed){
  if(isFeed){
    if(/<!DOCTYPE|<!ENTITY/i.test(body))throw msg('Review','Feed uses an unsupported document type');
    return [...body.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].slice(0,1000).map(m=>{
      const t=m[2].match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
      const l=m[2].match(/<link\b([^>]*)>([^<]{0,1600})(?:<\/link\s*>)?/i);
      const stamp=m[2].match(/<(pubDate|published|updated|dc:date)\b[^>]*>([^<]{1,100})<\/\1\s*>/i);
      return [l?(attr(l[1],'href')||entities(l[2].trim())):'',t?textOf(t[1]):'',stamp?stamp[2].trim():''];
    });
  }
  const clean=body.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
  const pairs=[];
  for(const m of clean.matchAll(/<a\b([^>]{0,1700})>([\s\S]{0,4500}?)<\/a\s*>/gi)){
    const href=attr(m[1],'href');
    const text=textOf(m[2])||attr(m[1],'aria-label')||attr(m[1],'title')||attr((m[2].match(/<img\b([^>]*)>/i)||[])[1]||'','alt');
    if(href&&text)pairs.push([href,text]);
    if(pairs.length>=2100)break;
  }
  return pairs;
}
export function parseCandidates(body,base,source,isFeed=false){
  const exclude=(source.exclude||'').toLowerCase().split(',').map(v=>v.trim()).filter(v=>v.length>=4);
  const terms=(source.keywords||'').toLowerCase().split(',').map(v=>v.trim()).filter(v=>v.length>=4);
  const found=new Map(), baseKey=key(canonical(base)), publisher=host(base);
  for(const [href,titleRaw,feedStamp] of matches(body,isFeed)){
    const title=titleRaw.trim().slice(0,260), url=canonical(href,base);
    if(!url||url.length>1700||title.length<13||GENERIC.test(title)||key(url)===baseKey)continue;
    const p=new URL(url),h=host(url);
    if(h!==publisher&&!h.endsWith('.'+publisher)&&!(source.company==='First Resources'&&h==='links.sgx.com'))continue;
    if(NOISE.test(p.pathname)||/\.(?:jpg|png|svg|css|zip|gif|js|webp|mp4)$/i.test(p.pathname))continue;
    const path=p.pathname.toLowerCase(),blob=(title+' '+path).toLowerCase();
    const topic=source.type==='Industry'?industryTopic(title,url):'';
    if(source.type==='Industry'&&!topic)continue;
    if(exclude.some(v=>path.includes(v))||!(topic||isFeed||LISTING.test(blob)||BUSINESS.test(title)||SIGNAL.test(title)||terms.some(v=>blob.includes(v))))continue;
    const k=key(url),score=2*Number(BUSINESS.test(title))+Number(SIGNAL.test(title))+Number(LISTING.test(path));
    const rawDate=path.match(/(?<!\d)(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])(?!\d)/);
    const feedDate=feedStamp?Date.parse(feedStamp):NaN;
    const stamp=Number.isFinite(feedDate)?new Date(feedDate).toISOString().slice(0,10):rawDate?.slice(1).join('-')||'';
    const dateHint=stamp&&!Number.isNaN(Date.parse(stamp))&&new Date(stamp).toISOString().startsWith(stamp)?stamp:'';
    if(topic&&dateHint&&dateHint<industryCutoff())continue;
    if(!found.has(k)||found.get(k).score<score)found.set(k,{key:k,url,title,company:source.company,source:source.id,type:source.type,dateHint,score});
  }
  return [...found.values()].sort((a,b)=>b.score-a.score||b.dateHint.localeCompare(a.dateHint)).slice(0,50);
}
export async function crawlOne(source){
  try{
    const url=canonical(source.feed||source.url);
    const budget={left:4};
    const robots=await fetchPage(new URL('/robots.txt',url).href,budget,{robots:true});
    // A cross-origin robots redirect supplies policy for the origin that requested it.
    // A cross-origin content redirect needs separate robots evidence; stop rather than guess.
    const permit=robotsPolicy(robots.body,new URL(url).origin);
    const page=await fetchPage(url,budget,{permit});
    if(/<title[^>]*>\s*(?:(?:just a moment|access denied|request rejected|attention required|verify you are human)\b)/i.test(page.body.slice(0,15000)))throw msg('Blocked','Publisher returned an access challenge; no retry');
    const items=parseCandidates(page.body,page.url,source,Boolean(source.feed)||!/html/.test(page.mime));
    return {source,checked:Date.now(),status:items.length?'OK':'Review',detail:items.length?'':'No dated/content links found; dynamic, empty or changed listing',items};
  }catch(e){
    return {source,checked:Date.now(),status:e?.crawlStatus||'Error',detail:e?.crawlStatus?e.message:'Publisher result could not be parsed',items:[]};
  }
}

const seededSource = new Set(baseline.initialized);
const seededSeen = new Set(baseline.seen.map(s=>{const u=canonical('https://'+s);return u?key(u):s;}));
const rowGuard="EXISTS(SELECT 1 FROM crawl_control WHERE id=1 AND run_id=? AND lease=? AND state='running')";
const readControl = db=> db.prepare("SELECT * FROM crawl_control WHERE id=1").first();
const iso=x=>x?new Date(x).toISOString():null;
const sgt=x=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Singapore',year:'numeric',month:'2-digit',day:'2-digit'}).format(x);
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...headers}});
const runShape=r=>r.run_id?{
  id:r.run_id,kind:r.kind,status:r.state,startedAt:iso(r.started),updatedAt:iso(r.updated),
  completedAt:r.state==='completed'?iso(r.updated):null,processed:r.cursor,total:r.total,
  newCount:r.new_count,issueCount:r.issue_count,successCount:r.checked_count
}:null;
async function getSnapshot(db,control,compact=false,extra={}){
  const r=control||await readControl(db);
  if(!r)throw new Error('Crawler migration is not installed');
  const result={schema:1,sourceCount,run:runShape(r),lastCompleted:r.last_completed?JSON.parse(r.last_completed):null,inbox:[],industry:[],sources:[],...extra};
  if(compact)return result;
  const [records,inbox,industry]=await Promise.all([
    db.prepare("SELECT id,company,type,status,detail,checked,item_count,new_count FROM crawl_source ORDER BY id").all(),
    db.prepare("SELECT url,title,company,source,type,date_hint,discovered FROM crawl_seen WHERE discovered IS NOT NULL AND type!='Industry' ORDER BY discovered DESC, key LIMIT 120").all(),
    db.prepare(`
     SELECT url,title,company,source,type,date_hint,first_seen FROM (
       SELECT url,title,company,source,type,date_hint,first_seen,
         row_number() OVER (PARTITION BY source ORDER BY (date_hint!='') DESC,date_hint DESC,first_seen DESC,key) AS rn
       FROM crawl_seen WHERE type='Industry' AND (date_hint='' OR date_hint>=?)
     ) WHERE rn<=7 AND (date_hint!='' OR rn<=2) ORDER BY date_hint DESC,first_seen DESC LIMIT 144
    `).bind(industryCutoff()).all(),
  ]);
  result.sources=records.results.map(s=>({id:s.id,company:s.company,type:s.type,status:s.status,detail:s.detail,checked:iso(s.checked),count:s.item_count,newCount:s.new_count}));
  result.inbox=inbox.results.map(x=>({company:x.company,title:x.title,url:x.url,source:x.source,type:x.type,dateHint:x.date_hint,discovered:iso(x.discovered),crawledAt:iso(x.discovered)}));
  result.industry=industry.results.map(x=>({company:x.company,title:x.title,url:x.url,source:x.source,type:x.type,topic:industryTopic(x.title,x.url),dateHint:x.date_hint,crawledAt:iso(x.first_seen)})).filter(x=>x.topic);
  return result;
}
const archiveDaySql="date(first_seen/1000,'unixepoch','+8 hours')";
const archiveTypeSql="type IN ('News','Industry')";
async function newsHistory(db,day){
  const control=await readControl(db);
  const [dated,runs,content]=await Promise.all([
    db.prepare(`SELECT DISTINCT ${archiveDaySql} AS day FROM crawl_seen WHERE ${archiveTypeSql} AND first_seen>0 ORDER BY day DESC`).all(),
    db.prepare("SELECT DISTINCT day FROM crawl_run_history ORDER BY day DESC").all(),
    day?db.prepare(`SELECT url,title,company,type,date_hint,first_seen FROM crawl_seen WHERE ${archiveTypeSql} AND first_seen>=? AND first_seen<? ORDER BY (discovered IS NOT NULL) DESC, date_hint DESC, first_seen DESC, key`)
      .bind(Date.parse(day+'T00:00:00+08:00'),Date.parse(day+'T00:00:00+08:00')+86400000).all():Promise.resolve({results:[]})
  ]);
  const previous=control?.last_completed?JSON.parse(control.last_completed):null;
  const days=[...new Set([...dated.results,...runs.results].map(x=>x.day).concat(previous?.startedAt?[sgt(new Date(previous.startedAt))]:[]))].sort().reverse();
  const entries=content.results.map(x=>({company:x.company,title:x.title,url:x.url,type:x.type,dateHint:x.date_hint,crawledAt:iso(x.first_seen),topic:x.type==='Industry'?industryTopic(x.title,x.url):''})).filter(x=>x.type==='News'||x.topic);
  return {schema:1,days,entries};
}
async function begin(db,kind,now){
  const slot=sgt(now), control=await readControl(db);
  if(!control)throw new Error('Crawler migration is not installed');
  if(control.state==='running'&&control.updated>now-ABANDONED)return {r:control};
  if(kind==='daily'&&control.daily_slot===slot)return {r:control,extra:{alreadyRan:true}};
  if(kind==='manual'&&control.updated>now-COOLDOWN&&control.state==='completed'){
    return {r:control,extra:{cooldown:true,retryAfterMs:COOLDOWN-(now-control.updated)}};
  }
  let r=await db.prepare(`
    UPDATE crawl_control SET run_id=?,kind=?,started=?,updated=?,cursor=0,total=?,state='running',
      lease=NULL,lease_until=0,new_count=0,checked_count=0,issue_count=0
    WHERE id=1 AND updated=? AND state=? AND coalesce(run_id,'')=coalesce(?, '')
    RETURNING *
  `).bind(crypto.randomUUID(),kind,now,now,sourceCount,control.updated,control.state,control.run_id).first();
  return {r:r||await readControl(db)};
}
async function markEntries(db,control,lease,scanned,now){
  const rows=[];
  const sourceIdList=scanned.map(x=>x.source.id);
  const keys=scanned.flatMap(x=>x.items.map(y=>y.key));
  const [priorSources,priorLinks]=await Promise.all([
    db.prepare("SELECT id,initialized FROM crawl_source WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(sourceIdList)).all(),
    db.prepare("SELECT key FROM crawl_seen WHERE key IN (SELECT value FROM json_each(?))").bind(JSON.stringify(keys)).all()
  ]);
  const oldSource=new Map(priorSources.results.map(x=>[x.id,x.initialized]));
  const oldLink=new Set(priorLinks.results.map(x=>x.key));
  let n=0, problems=0, successes=0;
  for(const v of scanned){
    const ok=v.status==='OK';
    const initialized=Boolean(oldSource.get(v.source.id)||seededSource.has(v.source.id));
    let num=0,state=v.status,detail=v.detail;
    if(ok){
      successes++;
      for(const y of v.items){
        const isNew=initialized&&!oldLink.has(y.key)&&!seededSeen.has(y.key);
        if(isNew)num++;
        oldLink.add(y.key);
        rows.push({...y,seen:v.checked,discovered:isNew?v.checked:null});
      }
      n+=num;
      state=!initialized?'Baseline':num?'New links':'No change';
      detail=!initialized?`${v.items.length} links set the first baseline`:num?`${num} new candidate${num===1?'':'s'}`:`${v.items.length} links checked; none newly seen`;
    }else problems++;
    v.update={id:v.source.id,company:v.source.company,type:v.source.type,status:state,detail,checked:v.checked,count:v.items.length,newCount:num,initialized:initialized||ok?1:0};
  }
  const processed=control.cursor+scanned.length, done=processed>=control.total;
  const updated={...control,updated:now,cursor:processed,state:done?'completed':'running',
    new_count:control.new_count+n,checked_count:control.checked_count+successes,issue_count:control.issue_count+problems};
  const statements=[
    db.prepare(`
      INSERT INTO crawl_seen(key,url,title,company,source,type,date_hint,first_seen,last_seen,discovered)
      SELECT json_extract(value,'$.key'),json_extract(value,'$.url'),json_extract(value,'$.title'),
        json_extract(value,'$.company'),json_extract(value,'$.source'),json_extract(value,'$.type'),
        json_extract(value,'$.dateHint'),json_extract(value,'$.seen'),json_extract(value,'$.seen'),json_extract(value,'$.discovered')
      FROM json_each(?) WHERE ${rowGuard}
      ON CONFLICT(key) DO UPDATE SET last_seen=excluded.last_seen
    `).bind(JSON.stringify(rows),control.run_id,lease),
    db.prepare(`
      INSERT INTO crawl_source(id,company,type,status,detail,checked,item_count,new_count,initialized)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.company'),json_extract(value,'$.type'),
        json_extract(value,'$.status'),json_extract(value,'$.detail'),json_extract(value,'$.checked'),
        json_extract(value,'$.count'),json_extract(value,'$.newCount'),json_extract(value,'$.initialized')
      FROM json_each(?) WHERE ${rowGuard}
      ON CONFLICT(id) DO UPDATE SET company=excluded.company,type=excluded.type,status=excluded.status,
        detail=excluded.detail,checked=excluded.checked,item_count=excluded.item_count,
        new_count=excluded.new_count,initialized=excluded.initialized
    `).bind(JSON.stringify(scanned.map(x=>x.update)),control.run_id,lease),
    ...(done?[db.prepare(`INSERT OR IGNORE INTO crawl_run_history(run_id,day,completed,kind)
      SELECT ?,?,?,? WHERE ${rowGuard}`).bind(control.run_id,sgt(control.started),now,control.kind,control.run_id,lease)]:[]),
    db.prepare(`
      UPDATE crawl_control SET cursor=?,updated=?,state=?,new_count=?,checked_count=?,issue_count=?,
        lease=NULL,lease_until=0,daily_slot=coalesce(?,daily_slot),last_completed=coalesce(?,last_completed)
      WHERE id=1 AND run_id=? AND lease=? AND state='running'
    `).bind(processed,now,updated.state,updated.new_count,updated.checked_count,updated.issue_count,
      done&&control.kind==='daily'?sgt(control.started):null,done?JSON.stringify(runShape(updated)):null,control.run_id,lease)
  ];
  await db.batch(statements);
  if(done){
    // Keep at most the 30,000 most recently observed URLs. This limits storage without activity histories accumulating forever.
    await db.prepare("DELETE FROM crawl_seen WHERE key IN (SELECT key FROM crawl_seen ORDER BY last_seen DESC LIMIT -1 OFFSET 30000)").run();
  }
}
async function step(db,id,now){
  const lease=crypto.randomUUID();
  const control=await db.prepare(`
    UPDATE crawl_control SET lease=?,lease_until=? WHERE id=1 AND run_id=? AND state='running'
      AND (lease IS NULL OR lease_until<=?) RETURNING *
  `).bind(lease,now+LEASE,id,now).first();
  if(!control){
    const r=await readControl(db);
    return {r,extra:r?.run_id===id&&r.state==='running'?{busy:true,retryAfterMs:1600}:{}};
  }
  const batch=sources.slice(control.cursor,Math.min(control.total,control.cursor+STEP));
  try{
    let scanned;
    const h=batch.map(s=>{try{return host(s.feed||s.url)}catch(_){return ''}});
    if(new Set(h).size<h.length){
      scanned=[];for(const s of batch){if(scanned.length)await new Promise(r=>setTimeout(r,750));scanned.push(await crawlOne(s));}
    }else scanned=await Promise.all(batch.map(crawlOne));
    await markEntries(db,control,lease,scanned,Date.now());
  }catch(e){
    await db.prepare("UPDATE crawl_control SET lease=NULL,lease_until=0 WHERE id=1 AND run_id=? AND lease=?").bind(id,lease).run();
    throw e;
  }
  return {r:await readControl(db)};
}
async function readSmallJson(request){
  if((request.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase()!=='application/json'||Number(request.headers.get('Content-Length'))>2000||!request.body)return null;
  const reader=request.body.getReader(),d=new TextDecoder();
  let out='', n=0;
  try{
    for(;;){
      const v=await reader.read();if(v.done)break;
      n+=v.value.length;if(n>2000){await reader.cancel();return null;}
      out+=d.decode(v.value,{stream:true});
    }
    const body=JSON.parse(out+d.decode());
    return body&&typeof body==='object'&&!Array.isArray(body)?body:null;
  }catch(_){return null;}
}
function sameOriginBrowser(request){
  const o=request.headers.get('Origin'),s=request.headers.get('Sec-Fetch-Site');
  if(s&&s!=='same-origin'&&s!=='none')return false;
  if(o&&o!==new URL(request.url).origin)return false;
  // A browser writer must be signed in. A service request without Origin is authenticated
  // by dispatch on this owner-private Site, not by an identity header.
  if(o&&!request.headers.get('oai-authenticated-user-id'))return false;
  return true;
}
export async function handleCrawl(request,env){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/crawl/'))return null;
  const path=url.pathname.slice('/api/crawl/'.length);
  const correctMethod=['status','news'].includes(path)?'GET':['start','step'].includes(path)?'POST':null;
  if(!correctMethod)return json({error:'Unknown crawler endpoint'},404);
  if(request.method!==correctMethod)return json({error:'Method not allowed'},405,{Allow:correctMethod});
  if(!env?.DB)return json({error:'The crawler database has not been connected'},503);
  if(correctMethod==='POST'&&!sameOriginBrowser(request))return json({error:'Crawl requests must come from the signed-in private dashboard'},403);
  const compact=url.searchParams.get('compact')==='1';
  try{
    if(path==='news'){
      const day=url.searchParams.get('day');
      if(day&&(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00:00+08:00'))||sgt(new Date(day+'T00:00:00+08:00'))!==day))return json({error:'Invalid Singapore crawl date'},400);
      return json(await newsHistory(env.DB,day));
    }
    if(path==='status')return json(await getSnapshot(env.DB,null,compact));
    const args=await readSmallJson(request);
    if(!args)return json({error:'Expected a small JSON body'},400);
    if(path==='start'){
      if(!['daily','manual'].includes(args.kind))return json({error:'Unknown crawl kind'},400);
      if(args.kind==='daily'&&request.headers.get('Origin'))return json({error:'Scheduled crawl requires service access'},403);
      const {r,extra}=await begin(env.DB,args.kind,Date.now());
      return json(await getSnapshot(env.DB,r,compact,extra));
    }
    if(typeof args.runId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args.runId))return json({error:'Invalid crawl run ID'},400);
    const {r,extra}=await step(env.DB,args.runId,Date.now());
    return json(await getSnapshot(env.DB,r,compact,extra));
  }catch(e){
    console.error('Crysanthemum crawl state operation failed',e?.message?.slice(0,120)||'Unknown state error');
    return json({error:'Crawler data could not be updated. Retry safely; completed steps are saved.'},503);
  }
}
