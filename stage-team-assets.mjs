import {readFile, writeFile, mkdir, rm} from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const output = new URL('./team-dist/',root);
let page = await readFile(new URL('index.html',root),'utf8');
const catalog = await readFile(new URL('catalog.json',root));
const data = JSON.parse(catalog.toString('utf8'));
if (!Array.isArray(data.news) || !Array.isArray(data.reports?.documents) || !data.financials?.statements || !data.fx) {
  throw new Error('Approved catalog has an unexpected structure');
}
if (/libfile_|appgprj_|crysanthemum-radar\.|chatgpt\.com\/library|\/api\/crawl|\/workspace\//i.test(catalog.toString('utf8'))) {
  throw new Error('Catalog contains private fields');
}

const catalogFetch = /fetch\('\.\/catalog\.json',\{([^}]+)\}\)/g;
const matches = [...page.matchAll(catalogFetch)];
if (matches.length !== 1 || !matches[0][1].includes("credentials:'omit'")) {
  throw new Error('Dashboard catalog loader changed. Review authenticated fetching before deployment.');
}
page = page.replace(catalogFetch,(_, options)=>`fetch('/catalog.json',{${options.replace("credentials:'omit'","credentials:'same-origin'")}})`);
const header = /(<header class="hero"><div class="shell"><h1>.*?<\/h1>)(<\/div><\/header>)/;
if (!header.test(page)) throw new Error('Dashboard header changed');
const logout = '<form action="/logout" method="post"><button type="submit" style="background:none;border:0;color:inherit;font:inherit;text-decoration:underline;white-space:nowrap;cursor:pointer">Sign out</button></form>';
page = page.replace(header, '$1'+logout+'$2');
page = page.replace('</style>','header.hero > .shell{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}</style>');
await rm(output,{recursive:true,force:true});
await mkdir(output,{recursive:true});
await writeFile(new URL('index.html',output),page);
await writeFile(new URL('catalog.json',output),catalog);
console.log(`Prepared protected dashboard with ${data.news.length} articles.`);
