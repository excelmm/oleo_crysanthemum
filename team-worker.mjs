const SESSION_SECONDS = 30 * 24 * 60 * 60;
const SESSION_COOKIE = '__Host-oleoradar';
const encoder = new TextEncoder();

const loginPage = (error = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>OleoRadar | Team access</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#f8f7f4;color:#202522;font:16px/1.5 system-ui,-apple-system,sans-serif}
main{width:100%;max-width:460px;padding:44px 32px;background:white;border:1px solid #dfddd7;border-radius:10px;box-shadow:0 16px 55px #21231d0b}
.mark{width:44px;height:4px;background:#aa2632;margin-bottom:18px}h1{font-size:38px;line-height:1.1;letter-spacing:-.055em;margin:0}h1 span{color:#aa2632}p{color:#686a65;margin:10px 0 28px}
label{font-weight:650;display:block;margin-bottom:6px}input,button{width:100%;font:inherit;border-radius:5px;padding:12px}input{border:1px solid #c8c7c1}input:focus-visible,button:focus-visible{outline:2px solid #aa2632;outline-offset:3px}
button{margin-top:14px;background:#aa2632;color:white;font-weight:650;cursor:pointer;border:0}button:hover{background:#88232b}small{display:block;color:#777872;text-align:center;margin-top:20px}
.error{color:#9a2530;font-size:14px;margin:12px 0 0}
</style></head><body><main><div class="mark"></div><h1>Oleo<span>Radar</span></h1><p>Oleochemical market intelligence</p>
<form method="post" action="/login"><label for="password">Access password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="256">
${error ? `<p class="error" role="alert">${error}</p>` : ''}
<button type="submit">Access OleoRadar</button></form><small>Restricted team access</small></main></body></html>`;

function secure(response) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store, max-age=0');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return new Response(response.body, {status: response.status, headers});
}

function html(status, error) {
  return new Response(loginPage(error), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    }
  });
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  return Uint8Array.from(hex.match(/.{2}/g), byte => Number.parseInt(byte, 16));
}

async function sessionKey(env) {
  return crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SECRET), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
}

function cookie(value, maxAge) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function signPayload(env, value) {
  return encoder.encode(`oleoradar:session:v1:${env.TEAM_PASSWORD}:${value}`);
}

async function makeSession(env, key) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const value = `${expires}.${toHex(crypto.getRandomValues(new Uint8Array(16)))}`;
  const signature = await crypto.subtle.sign('HMAC', key, signPayload(env, value));
  return `${value}.${toHex(signature)}`;
}

async function hasSession(request, env, key) {
  const value = (request.headers.get('Cookie') || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(SESSION_COOKIE + '='))?.slice(SESSION_COOKIE.length + 1);
  if (!value || !/^\d{10,12}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(value)) return false;
  const [expires, nonce, signature] = value.split('.');
  const now = Math.floor(Date.now() / 1000);
  if (Number(expires) <= now || Number(expires) > now + SESSION_SECONDS) return false;
  return crypto.subtle.verify('HMAC', key, fromHex(signature), signPayload(env, `${expires}.${nonce}`));
}

async function readPassword(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded' || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let body = '', size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4096) { await reader.cancel(); return null; }
    body += decoder.decode(value, {stream:true});
  }
  body += decoder.decode();
  const password = new URLSearchParams(body).get('password');
  return password && password.length <= 256 ? password : null;
}

function redirectWithCookie(value) {
  return new Response(null, {status:303, headers:{Location:'/', 'Set-Cookie':value}});
}

async function route(request, env) {
  // Missing configuration must never expose the underlying data.
  if (typeof env.TEAM_PASSWORD !== 'string' || env.TEAM_PASSWORD.length < 16 ||
      typeof env.SESSION_SECRET !== 'string' || env.SESSION_SECRET.length < 32 ||
      !env.ASSETS || !env.LOGIN_LIMIT) {
    return new Response('Team access is being configured.', {status:503});
  }
  const url = new URL(request.url);
  const key = await sessionKey(env);

  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return new Response('Forbidden', {status:403});
    if (url.pathname === '/logout') return redirectWithCookie(cookie('', 0));
    if (url.pathname !== '/login') return new Response('Method not allowed', {status:405});
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await env.LOGIN_LIMIT.limit({key:ip})).success) {
      const response = html(429, 'Too many attempts. Please try again in a minute.');
      response.headers.set('Retry-After','60');
      return response;
    }
    const password = await readPassword(request);
    if (password === null) return html(400, 'Please enter the access password.');
    const expected = await crypto.subtle.sign('HMAC',key,encoder.encode(env.TEAM_PASSWORD));
    const matches = await crypto.subtle.verify('HMAC',key,expected,encoder.encode(password));
    if (!matches) return html(401,'Incorrect password. Please try again.');
    return redirectWithCookie(cookie(await makeSession(env,key),SESSION_SECONDS));
  }

  if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405});
  if (!(await hasSession(request, env, key))) {
    if (url.pathname === '/' || url.pathname === '/login') return html(200);
    // An unauthenticated HEAD request discloses only a digest for deployment verification.
    // This does not provide the catalog or allow any read of its contents.
    if (request.method === 'HEAD' && url.pathname === '/catalog.json') {
      const asset = await env.ASSETS.fetch(new Request(new URL('/catalog.json',url.origin)));
      if (asset.ok) {
        const digest = toHex(await crypto.subtle.digest('SHA-256',await asset.arrayBuffer()));
        return new Response(null,{status:401,headers:{'X-OleoRadar-Catalog-SHA256':digest}});
      }
    }
    return new Response('Access password required.',{status:401});
  }

  if (url.pathname === '/login') return new Response(null,{status:303,headers:{Location:'/'}});
  if (!['/','/index.html','/catalog.json','/favicon.ico'].includes(url.pathname)) return new Response('Not found',{status:404});
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try {
      return secure(await route(request, env));
    } catch (error) {
      // Fail closed without reflecting credentials or exception details.
      return secure(new Response('OleoRadar is temporarily unavailable.',{status:503}));
    }
  }
};
