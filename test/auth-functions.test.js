'use strict';
// v1.1 kroky 5+6: přihlašovací služba (server/github-auth.mjs, Pages Functions /auth/github/*) proti
// falešnému token endpointu GitHubu (test/fake-github.js). Client ID a secret jsou falešné hodnoty
// jen pro tento test (skutečný secret je jen v Pages secret GITHUB_CLIENT_SECRET).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FakeGitHub } = require('./fake-github.js');

const ORIGIN = 'https://lyricon.example';
const CLIENT_ID = 'Iv1.testlyricon0000';
const SECRET = 'falesny-secret-' + crypto.randomBytes(8).toString('hex');
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const ENV = { GITHUB_CLIENT_SECRET: SECRET };

let mod;
async function load() {
  if (!mod) mod = await import('../server/github-auth.mjs');
  return mod;
}

function setup() {
  const fake = new FakeGitHub();
  fake.clientId = CLIENT_ID;
  fake.clientSecret = SECRET;
  fake.addUser('tomas-pise');
  return fake;
}

function post(pathname, body, opts = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: opts.origin === undefined ? ORIGIN : opts.origin, ...(opts.headers || {}) };
  if (opts.origin === null) delete headers.Origin;
  return new Request(ORIGIN + pathname, { method: opts.method || 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

/** Odpověď jako { status, headers, json, text } a kontrola, že v ní není secret. */
async function read(res) {
  const text = await res.text();
  const headers = Object.fromEntries(res.headers.entries());
  assert.ok(!text.includes(SECRET) && !JSON.stringify(headers).includes(SECRET), 'secret v odpovědi');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* bez těla */
  }
  return { status: res.status, headers, json, text };
}

function code(fake, over = {}) {
  return fake.authorize('tomas-pise', { client_id: CLIENT_ID, redirect_uri: ORIGIN + '/auth/github/callback', code_challenge: CHALLENGE, code_challenge_method: 'S256', ...over });
}

test('Functions: soubor trasy jen předá požadavek jádru, _routes.json pouští do Functions jen /auth/*', () => {
  const route = fs.readFileSync(path.join(__dirname, '..', 'functions', 'auth', 'github', '[[path]].js'), 'utf8');
  assert.match(route, /import \{ handle \} from '\.\.\/\.\.\/\.\.\/server\/github-auth\.mjs';/);
  assert.match(route, /export function onRequest\(context\) \{\s*return handle\(context\.request, context\.env\);\s*\}/);
  const routes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cloudflare', '_routes.json'), 'utf8'));
  assert.deepEqual(routes, { version: 1, include: ['/auth/*'], exclude: [] });
});

test('callback: kód a state jdou zpět do aplikace jen ve fragmentu (303), zrušení a chyby bez kódu', async () => {
  const { handle } = await load();
  const state = 'S'.repeat(43);
  let r = await read(await handle(new Request(ORIGIN + '/auth/github/callback?code=abc_123-x&state=' + state), ENV));
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, ORIGIN + '/#gh-code=abc_123-x&gh-state=' + state);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
  r = await read(await handle(new Request(ORIGIN + '/auth/github/callback?error=access_denied&error_description=x&state=' + state), ENV));
  assert.equal(r.headers.location, ORIGIN + '/#gh-error=denied&gh-state=' + state);
  r = await read(await handle(new Request(ORIGIN + '/auth/github/callback?error=redirect_uri_mismatch&state=' + state), ENV));
  assert.equal(r.headers.location, ORIGIN + '/#gh-error=failed&gh-state=' + state);
  // Vadný kód / state / chybí → jen chyba, nic z parametrů neprojde.
  for (const q of ['code=a%22b&state=' + state, 'code=abc&state=kratky', 'code=abc', '', 'state=' + state]) {
    r = await read(await handle(new Request(ORIGIN + '/auth/github/callback?' + q), ENV));
    assert.equal(r.headers.location, ORIGIN + '/#gh-error=failed', q);
  }
  r = await read(await handle(new Request(ORIGIN + '/auth/github/callback?code=abc&state=' + state, { method: 'POST' }), ENV));
  assert.equal(r.status, 405);
});

test('token: výměna s PKCE (verifier, secret, redirect_uri), odpověď jen se čtyřmi poli', async () => {
  const { handle } = await load();
  const fake = setup();
  const c = code(fake);
  const r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: c, code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['access_token', 'expires_in', 'refresh_token', 'refresh_token_expires_in']);
  assert.match(r.json.access_token, /^ghu_/);
  assert.match(r.json.refresh_token, /^ghr_/);
  assert.equal(r.json.expires_in, 28800);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.headers['content-type'], /^application\/json/);
  // Kód je jednorázový; s jiným verifierem neprojde (PKCE).
  const again = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: c, code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.deepEqual([again.status, again.json], [401, { error: 'bad_code' }]);
  const other = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: 'x'.repeat(43) }), ENV, fake.oauthFetch));
  assert.deepEqual(other.json, { error: 'bad_code' });
});

test('token: redirect_uri = callback na původu služby; jiný callback, špatný secret a výpadek GitHubu', async () => {
  const { handle } = await load();
  const fake = setup();
  let seen = null;
  const spy = async (url, init) => {
    seen = JSON.parse(init.body);
    return fake.oauthFetch(url, init);
  };
  await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER }), ENV, spy);
  assert.deepEqual(Object.keys(seen).sort(), ['client_id', 'client_secret', 'code', 'code_verifier', 'redirect_uri']);
  assert.equal(seen.redirect_uri, ORIGIN + '/auth/github/callback');
  // Kód vydaný pro jiný callback (redirect_uri_mismatch) = chyba konfigurace.
  let r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake, { redirect_uri: 'https://jinde.example/auth/github/callback' }), code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [502, { error: 'config' }]);
  r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER }), { GITHUB_CLIENT_SECRET: 'spatny' }, fake.oauthFetch));
  assert.deepEqual(r.json, { error: 'config' });
  fake.oauthFailing = 1;
  r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [502, { error: 'github' }]);
  fake.oauthOffline = true;
  r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.deepEqual(r.json, { error: 'github' });
  // Odpověď GitHubu, která není JSON, ani výjimka nic neprozradí.
  r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, async () => new Response('<html>' + SECRET)));
  assert.deepEqual(r.json, { error: 'github' });
  r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, async () => {
    throw new Error('chyba s ' + SECRET);
  }));
  assert.deepEqual(r.json, { error: 'github' });
});

test('timeout volání GitHubu (10 s) → github', async () => {
  const { handle } = await load();
  const orig = AbortSignal.timeout;
  AbortSignal.timeout = () => AbortSignal.abort();
  try {
    const r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, (url, init) => new Promise((_, rej) => {
      if (init.signal.aborted) rej(new DOMException('timeout', 'TimeoutError'));
    })));
    assert.deepEqual(r.json, { error: 'github' });
  } finally {
    AbortSignal.timeout = orig;
  }
});

test('refresh: nový pár, starý refresh token je jednorázový, vypršelý/zrušený → bad_refresh', async () => {
  const { handle } = await load();
  const fake = setup();
  const first = fake.issue('tomas-pise');
  let r = await read(await handle(post('/auth/github/refresh', { client_id: CLIENT_ID, refresh_token: first.refresh_token }), ENV, fake.oauthFetch));
  assert.equal(r.status, 200);
  assert.notEqual(r.json.refresh_token, first.refresh_token);
  assert.deepEqual(Object.keys(r.json).sort(), ['access_token', 'expires_in', 'refresh_token', 'refresh_token_expires_in']);
  assert.ok(!fake.tokens.has(first.access_token), 'starý access token po obnově neplatí');
  r = await read(await handle(post('/auth/github/refresh', { client_id: CLIENT_ID, refresh_token: first.refresh_token }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [401, { error: 'bad_refresh' }]);
  r = await read(await handle(post('/auth/github/refresh', { client_id: CLIENT_ID, refresh_token: 'ghr_neexistuje' }), ENV, fake.oauthFetch));
  assert.deepEqual(r.json, { error: 'bad_refresh' });
  for (const rt of ['ghu_spatnapredpona', 'ghr_', 'ghr_' + 'x'.repeat(300), 42]) {
    r = await read(await handle(post('/auth/github/refresh', { client_id: CLIENT_ID, refresh_token: rt }), ENV, fake.oauthFetch));
    assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }], String(rt));
  }
});

test('Origin: jen vlastní původ (a ALLOWED_ORIGINS), jinak 403 bez volání GitHubu; žádné CORS hlavičky', async () => {
  const { handle } = await load();
  const fake = setup();
  const body = { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER };
  for (const origin of ['https://zly.example', 'null', null, 'http://lyricon.example']) {
    const r = await read(await handle(post('/auth/github/token', body, { origin }), ENV, fake.oauthFetch));
    assert.deepEqual([r.status, r.json], [403, { error: 'origin' }], String(origin));
    assert.ok(!('access-control-allow-origin' in r.headers));
  }
  assert.equal(fake.oauthRequests.length, 0, 'GitHub se nevolal');
  const r = await read(await handle(post('/auth/github/token', { ...body, code: code(fake) }, { origin: 'https://druhy.example' }), { ...ENV, ALLOWED_ORIGINS: 'https://druhy.example, https://treti.example' }, fake.oauthFetch));
  assert.equal(r.status, 200);
});

test('špatné požadavky: metoda, cesta, typ, velikost, formáty, client_id; chybějící secret', async () => {
  const { handle } = await load();
  const fake = setup();
  const ok = { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER };
  let r = await read(await handle(new Request(ORIGIN + '/auth/github/token', { headers: { Origin: ORIGIN } }), ENV, fake.oauthFetch));
  assert.equal(r.status, 405);
  assert.equal(r.headers.allow, 'POST');
  for (const p of ['/auth/github', '/auth/github/revoke', '/auth/jinde', '/']) {
    r = await read(await handle(post(p, ok), ENV, fake.oauthFetch));
    assert.equal(r.status, 404, p);
    assert.equal(r.text, '');
  }
  r = await read(await handle(post('/auth/github/token', ok, { headers: { 'Content-Type': 'text/plain' } }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }]);
  r = await read(await handle(post('/auth/github/token', JSON.stringify({ ...ok, x: 'y'.repeat(5000) })), ENV, fake.oauthFetch));
  assert.equal(r.status, 400);
  for (const bad of ['nejson', '[]', '"x"', JSON.stringify({ ...ok, code: 'a b' }), JSON.stringify({ ...ok, code_verifier: 'kratky' }),
    JSON.stringify({ ...ok, client_id: 'jine-id' }), JSON.stringify({ code: 'abc', code_verifier: VERIFIER })]) {
    r = await read(await handle(post('/auth/github/token', bad), ENV, fake.oauthFetch));
    assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }], bad);
  }
  r = await read(await handle(post('/auth/github/token', ok), { ...ENV, GITHUB_CLIENT_ID: 'Iv1.jineid' }, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [400, { error: 'config' }]);
  r = await read(await handle(post('/auth/github/token', ok), {}, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [500, { error: 'config' }]);
  assert.equal(fake.oauthRequests.length, 0, 'GitHub se nevolal');
});

test('rate limit: binding AUTH_RATE_LIMIT po IP a cestě → 429; výpadek bindingu přihlášení neblokuje', async () => {
  const { handle } = await load();
  const fake = setup();
  const keys = [];
  let allow = 2;
  const limiter = { limit: async ({ key }) => {
    keys.push(key);
    return { success: allow-- > 0 };
  } };
  const req = () => post('/auth/github/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER }, { headers: { 'CF-Connecting-IP': '203.0.113.7' } });
  assert.equal((await handle(req(), { ...ENV, AUTH_RATE_LIMIT: limiter }, fake.oauthFetch)).status, 200);
  assert.equal((await handle(req(), { ...ENV, AUTH_RATE_LIMIT: limiter }, fake.oauthFetch)).status, 200);
  const r = await read(await handle(req(), { ...ENV, AUTH_RATE_LIMIT: limiter }, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [429, { error: 'rate' }]);
  assert.deepEqual(keys[0], '203.0.113.7:/auth/github/token');
  const broken = { limit: async () => {
    throw new Error('x');
  } };
  assert.equal((await handle(req(), { ...ENV, AUTH_RATE_LIMIT: broken }, fake.oauthFetch)).status, 200);
});

test('GitHub vrátí 429 s tělem, které není JSON (HTML, prázdné) → rate/429, ne github/502', async () => {
  const { handle } = await load();
  for (const body of ['<html>Too many requests</html>', '']) {
    const gh = async () => new Response(body, { status: 429, headers: { 'Content-Type': 'text/html' } });
    const r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, gh));
    assert.deepEqual([r.status, r.json], [429, { error: 'rate' }], JSON.stringify(body));
  }
  const gh5 = async () => new Response('<html>chyba</html>', { status: 503 });
  const r = await read(await handle(post('/auth/github/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, gh5));
  assert.deepEqual([r.status, r.json], [502, { error: 'github' }]);
});

test('tělo POST: limit 4 096 bajtů (ne znaků) i bez Content-Length; neplatné UTF-8 = bad_request', async () => {
  const { handle } = await load();
  const fake = setup();
  const base = JSON.stringify({ client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER, x: '' });
  // 2 500 znaků „ř“ = 5 000 bajtů: pod 4 096 znaky, ale nad 4 096 bajty.
  const big = base.replace('"x":""', '"x":"' + 'ř'.repeat(2500) + '"');
  assert.ok(big.length < 4096 && Buffer.byteLength(big) > 4096);
  const stream = (text) => new Request(ORIGIN + '/auth/github/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: new ReadableStream({ start(c) {
      c.enqueue(typeof text === 'string' ? new TextEncoder().encode(text) : text);
      c.close();
    } }), duplex: 'half',
  });
  let r = await read(await handle(stream(big), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }], 'bez Content-Length, přes bajty');
  r = await read(await handle(stream(new Uint8Array([0x7b, 0xff, 0x7d])), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }], 'neplatné UTF-8');
  const small = base.replace('"x":""', '"x":"' + 'ř'.repeat(100) + '"');
  r = await read(await handle(stream(small), ENV, fake.oauthFetch));
  assert.equal(r.status, 200, 'pod limitem projde');
});

test('přihlašovací služba nic neloguje a nic neukládá (žádné console, KV, cache, cookies)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'github-auth.mjs'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/console\s*\./.test(src));
  assert.ok(!/Set-Cookie|caches\.|\.put\(|KV/i.test(src));
});
