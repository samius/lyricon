'use strict';
// Google Disk: přihlašovací služba (server/google-auth.mjs, Pages Functions /auth/google/*) proti
// falešnému token endpointu Googlu (test/fake-google.js). Client ID a secret jsou falešné hodnoty jen
// pro tento test (skutečný secret je jen v Pages secret GOOGLE_CLIENT_SECRET).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FakeGoogle, SCOPE } = require('./fake-google.js');

const ORIGIN = 'https://lyricon.example';
const CLIENT_ID = '123456789012-testlyricon0000.apps.googleusercontent.com';
const SECRET = 'GOCSPX-falesny-' + crypto.randomBytes(8).toString('hex');
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const ENV = { GOOGLE_CLIENT_SECRET: SECRET };

let mod;
async function load() {
  if (!mod) mod = await import('../server/google-auth.mjs');
  return mod;
}

function setup() {
  const fake = new FakeGoogle();
  fake.clientId = CLIENT_ID;
  fake.clientSecret = SECRET;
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
  return fake.authorize({ client_id: CLIENT_ID, redirect_uri: ORIGIN + '/auth/google/callback', code_challenge: CHALLENGE, code_challenge_method: 'S256', scope: SCOPE, ...over });
}

test('Google Functions: soubor trasy jen předá požadavek jádru, /auth/* jde do Functions', () => {
  const route = fs.readFileSync(path.join(__dirname, '..', 'functions', 'auth', 'google', '[[path]].js'), 'utf8');
  assert.match(route, /import \{ handle \} from '\.\.\/\.\.\/\.\.\/server\/google-auth\.mjs';/);
  assert.match(route, /export function onRequest\(context\) \{\s*return handle\(context\.request, context\.env\);\s*\}/);
  const routes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cloudflare', '_routes.json'), 'utf8'));
  assert.ok(routes.include.includes('/auth/*'));
});

test('Google callback: kód a state jen ve fragmentu (303), zrušení a chyby bez kódu', async () => {
  const { handle } = await load();
  const state = 'S'.repeat(43);
  let r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?state=' + state + '&code=4/0AbC_d-1.x&scope=' + encodeURIComponent(SCOPE)), ENV));
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, ORIGIN + '/#gd-code=4%2F0AbC_d-1.x&gd-state=' + state);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
  r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?error=access_denied&state=' + state), ENV));
  assert.equal(r.headers.location, ORIGIN + '/#gd-error=denied&gd-state=' + state);
  r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?error=admin_policy_enforced&state=' + state), ENV));
  assert.equal(r.headers.location, ORIGIN + '/#gd-error=failed&gd-state=' + state);
  for (const q of ['code=a%22b&state=' + state, 'code=abc&state=kratky', 'code=abc', '', 'state=' + state]) {
    r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?' + q), ENV));
    assert.equal(r.headers.location, ORIGIN + '/#gd-error=failed', q);
  }
  r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?code=abc&state=' + state, { method: 'POST' }), ENV));
  assert.equal(r.status, 405);
});

test('Google token: výměna s PKCE (form-urlencoded, secret, redirect_uri), odpověď jen se čtyřmi poli', async () => {
  const { handle } = await load();
  const fake = setup();
  let seen = null;
  const spy = async (url, init) => {
    seen = { url, type: init.headers['Content-Type'], body: Object.fromEntries(new URLSearchParams(init.body)) };
    return fake.oauthFetch(url, init);
  };
  const c = code(fake);
  const r = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: c, code_verifier: VERIFIER }), ENV, spy));
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['access_token', 'expires_in', 'refresh_token', 'scope']);
  assert.match(r.json.access_token, /^ya29\./);
  assert.match(r.json.refresh_token, /^1\/\//);
  assert.equal(r.json.scope, SCOPE);
  assert.ok(!r.text.includes('id_token') && !r.text.includes('nemelo-projit'), 'nic navíc z odpovědi Googlu');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(seen.url, 'https://oauth2.googleapis.com/token');
  assert.equal(seen.type, 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.keys(seen.body).sort(), ['client_id', 'client_secret', 'code', 'code_verifier', 'grant_type', 'redirect_uri']);
  assert.equal(seen.body.redirect_uri, ORIGIN + '/auth/google/callback');
  assert.equal(seen.body.grant_type, 'authorization_code');
  // Kód je jednorázový; s jiným verifierem neprojde (PKCE).
  const again = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: c, code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.deepEqual([again.status, again.json], [401, { error: 'bad_code' }]);
  const other = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: 'x'.repeat(43) }), ENV, fake.oauthFetch));
  assert.deepEqual(other.json, { error: 'bad_code' });
});

test('Google token: odškrtnutý přístup k souborům = scope "", jiné scope se nepropouští', async () => {
  const { handle } = await load();
  const fake = setup();
  let r = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: code(fake, { scope: '' }), code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.equal(r.status, 200);
  assert.equal(r.json.scope, '');
  r = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: code(fake, { scope: 'openid email ' + SCOPE }), code_verifier: VERIFIER }), ENV, fake.oauthFetch));
  assert.equal(r.json.scope, SCOPE);
});

test('Google token: jiný callback, špatný secret, výpadek a nesmyslná odpověď Googlu', async () => {
  const { handle } = await load();
  const fake = setup();
  const ok = () => ({ client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER });
  let r = await read(await handle(post('/auth/google/token', { ...ok(), code: code(fake, { redirect_uri: 'https://jinde.example/auth/google/callback' }) }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [502, { error: 'config' }]);
  r = await read(await handle(post('/auth/google/token', ok()), { GOOGLE_CLIENT_SECRET: 'spatny' }, fake.oauthFetch));
  assert.deepEqual(r.json, { error: 'config' });
  fake.oauthFailing = 1;
  r = await read(await handle(post('/auth/google/token', ok()), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [502, { error: 'google' }]);
  fake.oauthOffline = true;
  r = await read(await handle(post('/auth/google/token', ok()), ENV, fake.oauthFetch));
  assert.deepEqual(r.json, { error: 'google' });
  r = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, async () => new Response('<html>' + SECRET)));
  assert.deepEqual(r.json, { error: 'google' });
  r = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, async () => {
    throw new Error('chyba s ' + SECRET);
  }));
  assert.deepEqual(r.json, { error: 'google' });
  for (const body of ['<html>Too many</html>', '']) {
    r = await read(await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, async () => new Response(body, { status: 429 })));
    assert.deepEqual([r.status, r.json], [429, { error: 'rate' }]);
  }
});

test('Google refresh: nový access token, refresh token zůstává (null), odvolaný přístup → bad_refresh', async () => {
  const { handle } = await load();
  const fake = setup();
  const first = fake.issue();
  let seen = null;
  const spy = async (url, init) => {
    seen = Object.fromEntries(new URLSearchParams(init.body));
    return fake.oauthFetch(url, init);
  };
  let r = await read(await handle(post('/auth/google/refresh', { client_id: CLIENT_ID, refresh_token: first.refresh_token }), ENV, spy));
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(seen).sort(), ['client_id', 'client_secret', 'grant_type', 'refresh_token']);
  assert.notEqual(r.json.access_token, first.access_token);
  assert.equal(r.json.refresh_token, null);
  assert.equal(r.json.scope, SCOPE);
  fake.revoke();
  r = await read(await handle(post('/auth/google/refresh', { client_id: CLIENT_ID, refresh_token: first.refresh_token }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [401, { error: 'bad_refresh' }]);
  for (const rt of ['', 'a b', 'x'.repeat(600), 42]) {
    r = await read(await handle(post('/auth/google/refresh', { client_id: CLIENT_ID, refresh_token: rt }), ENV, fake.oauthFetch));
    assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }], String(rt));
  }
});

test('Google Origin: jen vlastní původ (a ALLOWED_ORIGINS), jinak 403 bez volání Googlu; žádné CORS', async () => {
  const { handle } = await load();
  const fake = setup();
  const body = { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER };
  for (const origin of ['https://zly.example', 'null', null, 'http://lyricon.example']) {
    const r = await read(await handle(post('/auth/google/token', body, { origin }), ENV, fake.oauthFetch));
    assert.deepEqual([r.status, r.json], [403, { error: 'origin' }], String(origin));
    assert.ok(!('access-control-allow-origin' in r.headers));
  }
  assert.equal(fake.oauthRequests.length, 0, 'Google se nevolal');
  const r = await read(await handle(post('/auth/google/token', { ...body, code: code(fake) }, { origin: 'https://druhy.example' }), { ...ENV, ALLOWED_ORIGINS: 'https://druhy.example' }, fake.oauthFetch));
  assert.equal(r.status, 200);
});

test('Google: špatné požadavky, chybějící secret, GOOGLE_CLIENT_ID, rate limit binding', async () => {
  const { handle } = await load();
  const fake = setup();
  const ok = { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER };
  let r = await read(await handle(new Request(ORIGIN + '/auth/google/token', { headers: { Origin: ORIGIN } }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.headers.allow], [405, 'POST']);
  for (const p of ['/auth/google', '/auth/google/revoke', '/auth/googlex/token']) {
    r = await read(await handle(post(p, ok), ENV, fake.oauthFetch));
    assert.equal(r.status, 404, p);
    assert.equal(r.text, '');
  }
  r = await read(await handle(post('/auth/google/token', ok, { headers: { 'Content-Type': 'text/plain' } }), ENV, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }]);
  r = await read(await handle(post('/auth/google/token', JSON.stringify({ ...ok, x: 'y'.repeat(5000) })), ENV, fake.oauthFetch));
  assert.equal(r.status, 400);
  for (const bad of ['nejson', '[]', JSON.stringify({ ...ok, code: 'a b' }), JSON.stringify({ ...ok, code_verifier: 'kratky' }),
    JSON.stringify({ ...ok, client_id: 'Iv1.githubid' }), JSON.stringify({ code: 'abc', code_verifier: VERIFIER })]) {
    r = await read(await handle(post('/auth/google/token', bad), ENV, fake.oauthFetch));
    assert.deepEqual([r.status, r.json], [400, { error: 'bad_request' }], bad);
  }
  r = await read(await handle(post('/auth/google/token', ok), { ...ENV, GOOGLE_CLIENT_ID: '999-jine.apps.googleusercontent.com' }, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [400, { error: 'config' }]);
  r = await read(await handle(post('/auth/google/token', ok), { GITHUB_CLIENT_SECRET: 'jen-github' }, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [500, { error: 'config' }], 'secret GitHubu nestačí');
  assert.equal(fake.oauthRequests.length, 0, 'Google se nevolal');
  const keys = [];
  const limiter = { limit: async ({ key }) => {
    keys.push(key);
    return { success: false };
  } };
  r = await read(await handle(post('/auth/google/token', ok, { headers: { 'CF-Connecting-IP': '203.0.113.7' } }), { ...ENV, AUTH_RATE_LIMIT: limiter }, fake.oauthFetch));
  assert.deepEqual([r.status, r.json], [429, { error: 'rate' }]);
  assert.deepEqual(keys, ['203.0.113.7:/auth/google/token']);
});

test('Google přihlašovací služba nic neloguje a nic neukládá (žádné console, KV, cache, cookies)', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'google-auth.mjs'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/console\s*\./.test(src));
  assert.ok(!/Set-Cookie|caches\.|\.put\(|KV/i.test(src));
  // Ani za běhu: zachytit console a projít úspěch i chyby.
  const { handle } = await load();
  const fake = setup();
  const calls = [];
  const orig = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    orig[k] = console[k];
    console[k] = (...a) => calls.push(a);
  }
  try {
    await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: code(fake), code_verifier: VERIFIER }), ENV, fake.oauthFetch);
    await handle(post('/auth/google/token', { client_id: CLIENT_ID, code: 'abc', code_verifier: VERIFIER }), ENV, async () => {
      throw new Error('x');
    });
    await handle(new Request(ORIGIN + '/auth/google/callback?code=abc&state=' + 'S'.repeat(20)), ENV);
  } finally {
    Object.assign(console, orig);
  }
  assert.deepEqual(calls, []);
});

test('SPIKE OnePick: state „spike…“ vrací na /?spike=onepick s picked_file_ids a scope, běžný návrat beze změny', async () => {
  const { handle } = await load();
  const state = 'spike' + 'S'.repeat(43);
  const picked = '1AbC-d_E,2xYz';
  let r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?picked_file_ids=' + picked + '&code=4/0AbC&scope=' + encodeURIComponent(SCOPE) + '&state=' + state), ENV));
  assert.equal(r.status, 303);
  assert.equal(r.headers.location, ORIGIN + '/?spike=onepick#sp-code=4%2F0AbC&sp-state=' + state + '&sp-picked=' + encodeURIComponent(picked) + '&sp-scope=' + encodeURIComponent(SCOPE));
  r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?picked_file_ids=a%22b&code=4/0AbC&state=' + state), ENV));
  assert.equal(r.headers.location, ORIGIN + '/?spike=onepick#sp-code=4%2F0AbC&sp-state=' + state + '&sp-picked=&sp-scope=');
  r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?error=access_denied&state=' + state), ENV));
  assert.equal(r.headers.location, ORIGIN + '/?spike=onepick#sp-error=access_denied&sp-state=' + state);
  r = await read(await handle(new Request(ORIGIN + '/auth/google/callback?picked_file_ids=x&code=4/0AbC&state=' + 'S'.repeat(43)), ENV));
  assert.equal(r.headers.location, ORIGIN + '/#gd-code=4%2F0AbC&gd-state=' + 'S'.repeat(43));
});
