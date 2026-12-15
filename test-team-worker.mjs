import assert from 'node:assert/strict';
import worker from './team-worker.mjs';

const PASSWORD = 'test-only-password-123456789';
const CATALOG = '{"news":[{"title":"Test article"}]}';
let rateAllowed = true;
const env = {
  TEAM_PASSWORD:PASSWORD,
  SESSION_SECRET:'test-only-session-secret-1234567890abcdef',
  LOGIN_LIMIT:{async limit(){return {success:rateAllowed};}},
  ASSETS:{async fetch(request){
    const path=new URL(request.url).pathname;
    if(path==='/catalog.json') return new Response(CATALOG,{headers:{'Content-Type':'application/json'}});
    return new Response('<h1>Dashboard</h1>');
  }}
};
const origin='https://oleoradar.example.org';
function call(path, options={}, overrides={}) {
  return worker.fetch(new Request(origin+path, options), {...env,...overrides});
}
function login(password, source=origin) {
  return call('/login',{method:'POST',headers:{Origin:source,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password})});
}

const root = await call('/');
assert.equal(root.status,200);
assert.match(await root.text(),/Access password/);
for (const path of ['/catalog.json','/index.html','/catalog.json?foo=1','/team-worker.mjs','/api/crawl/status']) {
  const response = await call(path);
  assert.equal(response.status,401);
  assert.doesNotMatch(await response.text(),/Test article|Dashboard/);
}
const digest = await call('/catalog.json',{method:'HEAD'});
assert.equal(digest.status,401);
const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(CATALOG)));
assert.equal(digest.headers.get('X-OleoRadar-Catalog-SHA256'),Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(''));
assert.equal((await login('invalid')).status,401);
assert.equal((await login(PASSWORD,'https://different.example.org')).status,403);
rateAllowed=false;
assert.equal((await login(PASSWORD)).status,429);
rateAllowed=true;
const authorized = await login(PASSWORD);
assert.equal(authorized.status,303);
const setCookie = authorized.headers.get('Set-Cookie');
assert.match(setCookie,/HttpOnly; Secure; SameSite=Lax; Max-Age=2592000/);
assert.ok(!setCookie.includes(PASSWORD));
const token=setCookie.split(';')[0];
const headers={Cookie:token};
const catalog=await call('/catalog.json',{headers});
assert.equal(catalog.status,200);
assert.equal(await catalog.text(),CATALOG);
assert.match(catalog.headers.get('Cache-Control'),/no-store/);
assert.equal(await (await call('/',{headers})).text(),'<h1>Dashboard</h1>');
assert.equal((await call('/team-worker.mjs',{headers})).status,404);
assert.equal((await call('/api/crawl/status',{headers})).status,404);
assert.equal((await call('/catalog.json',{headers:{Cookie:token.slice(0,-2)+'xx'}})).status,401);
assert.equal((await call('/catalog.json',{headers},{TEAM_PASSWORD:'different-test-password'})).status,401);
assert.equal((await call('/catalog.json',{headers},{SESSION_SECRET:''})).status,503);
assert.equal((await call('/catalog.json',{}, {TEAM_PASSWORD:''})).status,503);
assert.equal((await call('/logout',{method:'POST',headers:{...headers,Origin:origin}})).status,303);
console.log('PASS: credential gate, catalog digest, rate limiting, cross-origin submission, 30-day session, tampering, password rotation, logout and fail-closed configuration.');
