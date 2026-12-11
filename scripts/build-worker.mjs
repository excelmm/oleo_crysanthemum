import {readFile,writeFile,mkdir,rm,cp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const root=fileURLToPath(new URL('..',import.meta.url));
const read=name=>readFile(join(root,'worker',name),'utf8');
async function constModule(file,name){
 const raw=(await read(file)).trim();
 if(!raw.startsWith('export default '))throw Error('Not a data-only module');
 const data=JSON.parse(raw.slice('export default '.length).replace(/;$/,''));
 return 'const '+name+'='+JSON.stringify(data)+';\n';
}
let crawler=await read('crawler.mjs');
crawler=crawler.replace(/^import sources from '\.\/sources\.mjs';\r?\n/m,'').replace(/^import baseline from '\.\/baseline\.mjs';\r?\n/m,'');
if(/^import /m.test(crawler))throw Error('Unexpected crawler dependency');
const html=await read('dashboard.html');
const content='// Built from the private dashboard and crawler source modules.\n'+await constModule('sources.mjs','sources')+await constModule('baseline.mjs','baseline')+await constModule('industry-topics.mjs','industryRules')+'const dashboard='+JSON.stringify(html)+';\n'+crawler+`
export default {
 async fetch(request,env) {
   const url=new URL(request.url);
   const crawl=await handleCrawl(request,env);
   if(crawl)return crawl;
   if(url.pathname!=='/'||!['GET','HEAD'].includes(request.method))return new Response('Not found',{status:404});
   return new Response(request.method==='HEAD'?null:dashboard,{headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; object-src 'none'"
   }});
 }
};\n`;
const dist=join(root,'dist');
await rm(dist,{recursive:true,force:true});await mkdir(join(dist,'server'),{recursive:true});await mkdir(join(dist,'.openai'),{recursive:true});
await writeFile(join(dist,'server','index.js'),content,'utf8');
await cp(join(root,'.openai','hosting.json'),join(dist,'.openai','hosting.json'));
await cp(join(root,'drizzle'),join(dist,'drizzle'),{recursive:true});
console.log('Built private Worker with dashboard and D1 migration.');
