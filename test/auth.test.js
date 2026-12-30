'use strict';
// v1.1 kroky 5+6: přihlášení přes GitHub App v aplikaci (src/auth.js, gh.js createAccount a obnova po
// 401) proti přihlašovací službě (server/github-auth.mjs) a falešnému GitHubu. Client ID a secret jsou
// falešné hodnoty jen pro testy, účty vymyšlené (Tomáš TK, Jana JN).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const LC = require('./load.js');
const { FakeGitHub } = require('./fake-github.js');

const A = LC.auth;
const ORIGIN = 'https://lyricon.example';
const CONFIG = { clientId: 'Iv1.testlyricon0000', appSlug: 'lyricon-test', appName: 'Lyricon Test (falešná)', origins: [ORIGIN] };
const SECRET = 'falesny-secret-' + crypto.randomBytes(8).toString('hex');
const FULL = 'tomas-pise/lyricon-texty';

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    map: m,
  };
}

/** Prohlížeč → přihlašovací služba (v procesu) → falešný GitHub; Origin přidává prohlížeč sám. */
async function setup() {
  const { handle } = await import('../server/github-auth.mjs');
  const fake = new FakeGitHub();
  fake.clientId = CONFIG.clientId;
  fake.clientSecret = SECRET;
  fake.addRepo(FULL);
  fake.addUser('tomas-pise');
  fake.addInstallation('tomas-pise', [FULL]);
  const calls = [];
  const serviceFetch = async (url, init = {}) => {
    if (fake.serviceOffline) throw new TypeError('Failed to fetch');
    calls.push(String(url));
    if (!String(url).startsWith(ORIGIN + '/auth/')) throw new Error('mimo službu: ' + url);
    const req = new Request(url, { ...init, headers: { ...(init.headers || {}), Origin: ORIGIN } });
    return handle(req, { GITHUB_CLIENT_SECRET: fake.serviceSecret || SECRET }, fake.oauthFetch);
  };
  /** fetch aplikace: /auth/* na službu, api.github.com na falešné API. */
  const fetch = (url, init) => (String(url).startsWith(ORIGIN) ? serviceFetch(url, init) : fake.fetch(url, init));
  return { fake, fetch, calls };
}

/** Falešné navigator.locks: zámek se jménem = fronta. */
function fakeLocks() {
  const chains = new Map();
  return {
    request(name, fn) {
      const prev = chains.get(name) || Promise.resolve();
      const run = prev.then(() => fn(), () => fn());
      chains.set(name, run.catch(() => {}));
      return run;
    },
  };
}

async function loggedIn(fetch, fake, storage, now = Date.now()) {
  const session = memStorage();
  const url = new URL(await A.begin({ session, config: CONFIG, origin: ORIGIN, back: ORIGIN + '/#lc1.x', now }));
  const code = fake.authorize('tomas-pise', Object.fromEntries(url.searchParams));
  A.saveApp(storage, await A.finish({ session, storage, config: CONFIG, origin: ORIGIN, ret: { code, state: url.searchParams.get('state') }, fetch, now: () => now }));
}

test('PKCE: code_challenge = base64url(SHA-256(verifier)) podle RFC 7636 (příloha B)', async () => {
  assert.equal(await A.challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.equal(A.base64url(new Uint8Array([251, 255, 0])), '-_8A');
});

test('kdy se přihlášení nabízí: jen s konfigurací, na http(s) a na zaregistrovaném původu (UX 3.6)', () => {
  const cfg = { github: CONFIG };
  assert.deepEqual(A.loginConfig(cfg, { protocol: 'https:', origin: ORIGIN }), CONFIG);
  assert.equal(A.loginConfig(cfg, { protocol: 'file:', origin: 'null' }), null);
  assert.equal(A.loginConfig(cfg, { protocol: 'https:', origin: 'https://zpevnik.example.cz' }), null);
  assert.equal(A.loginConfig({ github: null }, { protocol: 'https:', origin: ORIGIN }), null);
  assert.equal(A.loginConfig({ github: { ...CONFIG, clientId: 'spatne' } }, { protocol: 'https:', origin: ORIGIN }), null);
  assert.equal(A.loginConfig({ github: { ...CONFIG, appSlug: 'Velka Pismena' } }, { protocol: 'https:', origin: ORIGIN }), null);
  assert.equal(A.loginConfig(null, { protocol: 'https:', origin: ORIGIN }), null);
  assert.equal(A.installUrl(CONFIG), 'https://github.com/apps/lyricon-test/installations/new');
});

test('název GitHub App: z config.js, bez něj slug', () => {
  const loc = { protocol: 'https:', origin: ORIGIN };
  assert.equal(A.loginConfig({ github: CONFIG }, loc)?.appName, 'Lyricon Test (falešná)');
  const { appName: _n, ...noName } = CONFIG;
  assert.equal(A.loginConfig({ github: noName }, loc)?.appName, 'lyricon-test');
  assert.equal(A.loginConfig({ github: { ...CONFIG, appName: '  ' } }, loc)?.appName, 'lyricon-test');
});

test('config.js v repu: Client ID a slug GitHub App, přihlášení jen na app.lyricon.cz, žádné tajemství', () => {
  const c = require('../config.js');
  assert.equal(LC.config, c);
  assert.ok(A.loginConfig(c, { protocol: 'https:', origin: c.github.origins[0] }));
  assert.equal(A.loginConfig(c, { protocol: 'https:', origin: 'https://zpevnik.example.cz' }), null);
  assert.deepEqual(Object.keys(c.github).sort(), ['appName', 'appSlug', 'clientId', 'origins']);
  assert.ok(typeof c.github.appName === 'string' && c.github.appName.trim().length > 0);
});

test('začátek přihlášení: state + verifier v sessionStorage, adresa autorizace s PKCE S256 a callbackem služby', async () => {
  const session = memStorage();
  const url = new URL(await A.begin({ session, config: CONFIG, origin: ORIGIN, back: ORIGIN + '/#lc1.abc', now: 1000 }));
  assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize');
  const q = Object.fromEntries(url.searchParams);
  assert.deepEqual(Object.keys(q).sort(), ['client_id', 'code_challenge', 'code_challenge_method', 'redirect_uri', 'state']);
  assert.equal(q.client_id, CONFIG.clientId);
  assert.equal(q.redirect_uri, ORIGIN + '/auth/github/callback');
  assert.equal(q.code_challenge_method, 'S256');
  const rec = A.readLogin(session);
  assert.equal(rec.state, q.state);
  assert.equal(rec.state.length, 43);
  assert.equal(rec.verifier.length, 43);
  assert.equal(q.code_challenge, await A.challengeOf(rec.verifier));
  assert.deepEqual([rec.t, rec.back], [1000, ORIGIN + '/#lc1.abc']);
  // Každý pokus nový state i verifier.
  await A.begin({ session, config: CONFIG, origin: ORIGIN, back: '' });
  assert.notEqual(A.readLogin(session).state, rec.state);
  assert.notEqual(A.readLogin(session).verifier, rec.verifier);
});

test('návrat z GitHubu ve fragmentu: kód, zrušení, chyba; jiný fragment není návrat; zpět jen na stejný původ', () => {
  const s = 'S'.repeat(43);
  assert.deepEqual(A.parseReturn(ORIGIN + '/#gh-code=abc_1&gh-state=' + s), { code: 'abc_1', state: s });
  assert.deepEqual(A.parseReturn(ORIGIN + '/#gh-error=denied&gh-state=' + s), { error: 'denied', state: s });
  assert.deepEqual(A.parseReturn(ORIGIN + '/#gh-error=failed'), { error: 'failed', state: '' });
  assert.deepEqual(A.parseReturn(ORIGIN + '/#gh-code=a%20b&gh-state=' + s), { error: 'failed', state: s });
  assert.equal(A.parseReturn(ORIGIN + '/#lc1.abc'), null);
  assert.equal(A.parseReturn(ORIGIN + '/?code=abc&state=' + s), null);
  const session = memStorage();
  assert.equal(A.backUrl(session, ORIGIN), ORIGIN + '/');
  session.setItem(A.LOGIN_KEY, JSON.stringify({ state: s, verifier: 'v', t: 1, back: ORIGIN + '/#lc1.pisen' }));
  assert.equal(A.backUrl(session, ORIGIN), ORIGIN + '/#lc1.pisen');
  session.setItem(A.LOGIN_KEY, JSON.stringify({ state: s, verifier: 'v', t: 1, back: 'https://zly.example/#x' }));
  assert.equal(A.backUrl(session, ORIGIN), ORIGIN + '/');
});

test('dokončení: platný state → tokeny až po saveApp jen v lyricon:gh-auth; rozpracované přihlášení se smaže vždy', async () => {
  const { fake, fetch, calls } = await setup();
  const storage = memStorage();
  const session = memStorage();
  const url = new URL(await A.begin({ session, config: CONFIG, origin: ORIGIN, back: '', now: 5000 }));
  const code = fake.authorize('tomas-pise', Object.fromEntries(url.searchParams));
  const got = await A.finish({ session, storage, config: CONFIG, origin: ORIGIN, ret: { code, state: url.searchParams.get('state') }, fetch, now: () => 6000 });
  assert.equal(session.getItem(A.LOGIN_KEY), null);
  assert.equal(storage.getItem(A.KEY), null, 'finish sám nic neukládá (zrušený tok token zahodí)');
  A.saveApp(storage, got);
  assert.deepEqual(calls, [ORIGIN + '/auth/github/token']);
  const rec = JSON.parse(storage.getItem(A.KEY));
  assert.equal(rec.k, 'app');
  assert.match(rec.at, /^ghu_/);
  assert.match(rec.rt, /^ghr_/);
  assert.equal(rec.ae, 6000 + 28800 * 1000);
  assert.equal(rec.re, 6000 + 15897600 * 1000);
  assert.equal(A.via(storage), 'app');
  assert.ok(A.has(storage));
  assert.deepEqual([...storage.map.keys()], [A.KEY], 'nic dalšího se neukládá');
});

test('dokončení: cizí, starý a chybějící state = gh-login-state bez požadavku; zrušení; neplatný kód; služba nejde', async () => {
  const { fake, fetch, calls } = await setup();
  const storage = memStorage();
  const start = async (now = 1000) => {
    const session = memStorage();
    const url = new URL(await A.begin({ session, config: CONFIG, origin: ORIGIN, back: '', now }));
    return { session, url, state: url.searchParams.get('state'), code: fake.authorize('tomas-pise', Object.fromEntries(url.searchParams)) };
  };
  const fin = (x, ret, now = 2000) => A.finish({ session: x.session, storage, config: CONFIG, origin: ORIGIN, ret, fetch, now: () => now });
  const code = async (p) => {
    try {
      await p;
      return 'ok';
    } catch (e) {
      return e.code;
    }
  };
  let x = await start();
  assert.equal(await code(fin(x, { code: x.code, state: 'X'.repeat(43) })), 'gh-login-state');
  assert.equal(x.session.getItem(A.LOGIN_KEY), null, 'smazáno i při chybě');
  x = await start(1000);
  assert.equal(await code(fin(x, { code: x.code, state: x.state }, 1000 + A.LOGIN_MAX_MS + 1)), 'gh-login-state', 'po 10 min');
  x = await start();
  x.session.removeItem(A.LOGIN_KEY);
  assert.equal(await code(fin(x, { code: x.code, state: x.state })), 'gh-login-state', 'jiná karta / bez sessionStorage');
  assert.equal(calls.length, 0, 'služba se nevolala');
  x = await start();
  assert.equal(await code(fin(x, { error: 'denied', state: x.state })), 'gh-login-denied');
  x = await start();
  assert.equal(await code(fin(x, { error: 'denied', state: 'X'.repeat(43) })), 'gh-login-failed');
  x = await start();
  assert.equal(await code(fin(x, { error: 'failed', state: x.state })), 'gh-login-failed');
  x = await start();
  assert.equal(await code(fin(x, { code: 'kodkterynebyl', state: x.state })), 'gh-login-failed', 'bad_code');
  x = await start();
  fake.serviceSecret = 'spatny';
  assert.equal(await code(fin(x, { code: x.code, state: x.state })), 'gh-auth-server', 'špatná konfigurace služby');
  fake.serviceSecret = null;
  x = await start();
  fake.oauthFailing = 1;
  assert.equal(await code(fin(x, { code: x.code, state: x.state })), 'gh-auth-server', 'GitHub 5xx');
  x = await start();
  fake.serviceOffline = true;
  assert.equal(await code(fin(x, { code: x.code, state: x.state })), 'gh-offline');
  fake.serviceOffline = false;
  assert.equal(storage.getItem(A.KEY), null, 'nic se neuložilo');
});

test('obnova: token platí → bez požadavku; 5 min před vypršením jedna obnova; nový pár uložen', async () => {
  const { fake, fetch } = await setup();
  const storage = memStorage();
  const t0 = 1_000_000;
  await loggedIn(fetch, fake, storage, t0);
  const first = JSON.parse(storage.getItem(A.KEY));
  let now = t0 + 60_000;
  const auth = A.createAuth(storage, undefined, { fetch, now: () => now, config: CONFIG, origin: ORIGIN });
  assert.equal(await auth.token(), first.at);
  assert.equal(fake.oauthRequests.filter((r) => r.grant === 'refresh').length, 0);
  now = first.ae - A.REFRESH_BEFORE_MS + 1;
  const next = await auth.token();
  assert.notEqual(next, first.at);
  const rec = JSON.parse(storage.getItem(A.KEY));
  assert.equal(rec.at, next);
  assert.notEqual(rec.rt, first.rt);
  assert.equal(rec.ae, now + 28800 * 1000);
  assert.equal(fake.oauthRequests.filter((r) => r.grant === 'refresh').length, 1);
  assert.equal(await auth.token(), next, 'čerstvý token už bez obnovy');
});

test('dvě karty obnovují současně: GitHub dostane refresh token jen jednou (s Web Locks i bez nich se nikdo neodhlásí)', async () => {
  for (const locks of [fakeLocks(), null]) {
    const { fake, fetch } = await setup();
    const storage = memStorage();
    const t0 = 1_000_000;
    await loggedIn(fetch, fake, storage, t0);
    const exp = JSON.parse(storage.getItem(A.KEY)).ae;
    const now = () => exp - 1000;
    const tab1 = A.createAuth(storage, undefined, { fetch, locks, now, config: CONFIG, origin: ORIGIN });
    const tab2 = A.createAuth(storage, undefined, { fetch, locks, now, config: CONFIG, origin: ORIGIN });
    const [a, b] = await Promise.all([tab1.token(), tab2.token()]);
    const refreshes = fake.oauthRequests.filter((r) => r.grant === 'refresh');
    if (locks) {
      assert.equal(refreshes.length, 1, 'se zámkem jedna obnova');
      assert.equal(a, b);
    } else {
      // Bez Web Locks může jít refresh token dvakrát; druhá karta pak převezme nový pár z úložiště.
      assert.ok(refreshes.filter((r) => r.ok).length === 1);
    }
    assert.equal(A.expired(storage), false, 'nikdo se neodhlásil');
    assert.ok(fake.tokens.has(JSON.parse(storage.getItem(A.KEY)).at), 'uložený token platí');
  }
});

test('obnova odmítnuta (zrušeno na GitHubu) nebo refresh token vypršel → gh-login-expired, tokeny pryč, písně neřeší', async () => {
  const { fake, fetch } = await setup();
  const storage = memStorage();
  const t0 = 1_000_000;
  await loggedIn(fetch, fake, storage, t0);
  const rec = JSON.parse(storage.getItem(A.KEY));
  fake.revoke('tomas-pise');
  const auth = A.createAuth(storage, undefined, { fetch, now: () => rec.ae, config: CONFIG, origin: ORIGIN });
  await assert.rejects(auth.token(), (e) => e.code === 'gh-login-expired');
  assert.deepEqual(JSON.parse(storage.getItem(A.KEY)), { k: 'app', x: 1, u: '' });
  assert.ok(A.expired(storage) && A.has(storage));
  const before = fake.oauthRequests.length;
  await assert.rejects(auth.token(), (e) => e.code === 'gh-login-expired');
  assert.equal(fake.oauthRequests.length, before, 'vypršelé přihlášení už nic neposílá');
  // Refresh token po 6 měsících: vyprší bez požadavku.
  const s2 = memStorage();
  await loggedIn(fetch, fake, s2, t0);
  const r2 = JSON.parse(s2.getItem(A.KEY));
  const n = fake.oauthRequests.length;
  await assert.rejects(A.createAuth(s2, undefined, { fetch, now: () => r2.re + 1, config: CONFIG, origin: ORIGIN }).token(), (e) => e.code === 'gh-login-expired');
  assert.equal(fake.oauthRequests.length, n);
  // Služba nejde → gh-auth-server, přihlášení zůstane.
  const s3 = memStorage();
  await loggedIn(fetch, fake, s3, t0);
  const r3 = JSON.parse(s3.getItem(A.KEY));
  fake.oauthFailing = 1;
  await assert.rejects(A.createAuth(s3, undefined, { fetch, now: () => r3.ae, config: CONFIG, origin: ORIGIN }).token(), (e) => e.code === 'gh-auth-server');
  assert.equal(A.expired(s3), false);
  fake.serviceOffline = true;
  await assert.rejects(A.createAuth(s3, undefined, { fetch, now: () => r3.ae, config: CONFIG, origin: ORIGIN }).token(), (e) => e.code === 'gh-offline');
});

test('odhlášení během obnovy – nový pár z čekající obnovy se nezapíše; ani „vypršelo“ po odhlášení', async () => {
  for (const locks of [fakeLocks(), null]) {
    const { fake, fetch } = await setup();
    const storage = memStorage();
    await loggedIn(fetch, fake, storage, 1_000_000);
    const rec = JSON.parse(storage.getItem(A.KEY));
    // Služba odpoví až po odhlášení (třeba v jiné kartě).
    let release;
    const gate = new Promise((r) => (release = r));
    const slow = async (u, i) => {
      const res = await fetch(u, i);
      await gate;
      return res;
    };
    const auth = A.createAuth(storage, undefined, { fetch: slow, locks, now: () => rec.ae, config: CONFIG, origin: ORIGIN });
    const p = auth.token();
    await new Promise((r) => setTimeout(r, 20));
    A.forget(storage);
    release();
    await assert.rejects(p, (e) => e.code === 'gh-auth');
    assert.equal(storage.getItem(A.KEY), null, 'po odhlášení žádný token');
    // Odmítnutá obnova po odhlášení nezapíše ani záznam „vypršelo“.
    await loggedIn(fetch, fake, storage, 1_000_000);
    const r2 = JSON.parse(storage.getItem(A.KEY));
    fake.revoke('tomas-pise');
    let release2;
    const gate2 = new Promise((r) => (release2 = r));
    const slow2 = async (u, i) => {
      const res = await fetch(u, i);
      await gate2;
      return res;
    };
    const p2 = A.createAuth(storage, undefined, { fetch: slow2, locks, now: () => r2.ae, config: CONFIG, origin: ORIGIN }).token();
    await new Promise((r) => setTimeout(r, 20));
    A.forget(storage);
    release2();
    await assert.rejects(p2, (e) => e.code === 'gh-auth');
    assert.equal(storage.getItem(A.KEY), null);
    // Přechod na vlastní token během obnovy: token zůstane.
    await loggedIn(fetch, fake, storage, 1_000_000);
    const r3 = JSON.parse(storage.getItem(A.KEY));
    let release3;
    const gate3 = new Promise((r) => (release3 = r));
    const p3 = A.createAuth(storage, undefined, { fetch: async (u, i) => { const res = await fetch(u, i); await gate3; return res; }, locks, now: () => r3.ae, config: CONFIG, origin: ORIGIN }).token();
    await new Promise((r) => setTimeout(r, 20));
    A.savePat(storage, 'github_pat_11TOMASJINYTOKEN00000000000000');
    release3();
    await assert.rejects(p3, (e) => e.code === 'gh-auth');
    assert.equal(A.via(storage), 'pat');
  }
});

test('přechod z vlastního tokenu: switchToApp při chybě zápisu nastavení vrátí vlastní token', () => {
  const storage = memStorage();
  A.savePat(storage, 'github_pat_11TOMASPUVODNI0000000000000000');
  const rec = { k: 'app', at: 'ghu_falesny000000000000', ae: null, rt: null, re: null, u: 'tomas-pise' };
  assert.throws(() => A.switchToApp(storage, rec, () => {
    throw new Error('QuotaExceededError');
  }));
  assert.equal(A.via(storage), 'pat');
  A.switchToApp(storage, rec, () => {});
  assert.equal(A.via(storage), 'app');
  assert.equal(A.user(storage), 'tomas-pise');
});

test('gh.js po 401 jednou obnoví a zopakuje; podruhé 401 = konec, žádná smyčka; vlastní token se neobnovuje', async () => {
  const { fake, fetch } = await setup();
  const storage = memStorage();
  await loggedIn(fetch, fake, storage, Date.now());
  const rec = JSON.parse(storage.getItem(A.KEY));
  fake.tokens.delete(rec.at); // access token zneplatněný (třeba obnoven jinde), refresh platí
  const auth = A.createAuth(storage, undefined, { fetch, config: CONFIG, origin: ORIGIN });
  const gh = LC.gh.createGitHub({ fetch, auth, owner: 'tomas-pise', repo: 'lyricon-texty' });
  const info = await gh.inspect();
  assert.equal(info.push, true, 'user token: právo zápisu z permissions.push');
  assert.equal(fake.oauthRequests.filter((r) => r.grant === 'refresh').length, 1);
  // Nový token hned zase neplatí a refresh token je spotřebovaný → vypršelo, bez dalšího kola.
  const now = JSON.parse(storage.getItem(A.KEY));
  fake.tokens.delete(now.at);
  fake.revoke('tomas-pise');
  const n = fake.requests.length;
  await assert.rejects(gh.inspect(), (e) => e.code === 'gh-login-expired');
  assert.equal(fake.requests.length, n + 1, 'jen jeden request na API');
  // Vlastní token: 401 = gh-auth bez obnovy.
  const pat = memStorage();
  A.savePat(pat, 'github_pat_11TOMASNEPLATNY000000000000000');
  const g2 = LC.gh.createGitHub({ fetch, auth: A.createAuth(pat), owner: 'tomas-pise', repo: 'lyricon-texty' });
  await assert.rejects(g2.inspect(), (e) => e.code === 'gh-auth');
});

test('účet: přihlášený login, instalace (All repositories), repa se stránkováním, složka lyricon', async () => {
  const { fake, fetch } = await setup();
  for (let i = 0; i < 130; i++) fake.addRepo('jana-pise/repo-' + String(i).padStart(3, '0'), { private: i % 2 === 0 });
  fake.addUser('jana-pise');
  const all = fake.addInstallation('jana-pise', [], { all: true });
  const storage = memStorage();
  const session = memStorage();
  const url = new URL(await A.begin({ session, config: CONFIG, origin: ORIGIN, back: '' }));
  const code = fake.authorize('jana-pise', Object.fromEntries(url.searchParams));
  A.saveApp(storage, await A.finish({ session, storage, config: CONFIG, origin: ORIGIN, ret: { code, state: url.searchParams.get('state') }, fetch }));
  const acct = LC.gh.createAccount({ fetch, auth: A.createAuth(storage, undefined, { fetch, config: CONFIG, origin: ORIGIN }) });
  assert.equal(await acct.user(), 'jana-pise');
  assert.deepEqual(await acct.installations(), [{ id: all, all: true, account: 'jana-pise' }]);
  const repos = await acct.repos(all);
  assert.equal(repos.length, 130);
  assert.ok(fake.requests.some((r) => /repositories\?per_page=100&page=2$/.test(r.path)), 'druhá stránka');
  assert.deepEqual(Object.keys(repos[0]).sort(), ['inst', 'owner', 'private', 'push', 'repo', 'rid']);
  assert.equal(repos[0].push, true, 'vlastník repa smí zapisovat');
  fake.put('jana-pise/repo-005', 'lyricon/README.md', '# x');
  assert.equal(await acct.hasDir('jana-pise', 'repo-005', 'lyricon'), true);
  assert.equal(await acct.hasDir('jana-pise', 'repo-006', 'lyricon'), false);
  // Uživatel bez instalace: prázdný seznam (aplikace pak jednou sama na instalaci).
  fake.addUser('tomas-novy');
  assert.equal(A.installTried(session, 1000), false);
  assert.equal(A.installTried(session, 2000), true, 'podruhé už ne (žádná smyčka)');
  assert.equal(A.installTried(session, 1000 + 31 * 60 * 1000), false, 'po 30 min nový pokus');
});

test('repo zmizelo z instalace → gh-not-found (UI: lyricon už nemá přístup); bez práva zápisu → gh-forbidden', async () => {
  const { fake, fetch } = await setup();
  const storage = memStorage();
  await loggedIn(fetch, fake, storage, Date.now());
  const auth = A.createAuth(storage, undefined, { fetch, config: CONFIG, origin: ORIGIN });
  fake.installations.get(fake.users.get('tomas-pise').installations[0]).repos.delete(FULL);
  await assert.rejects(LC.gh.createGitHub({ fetch, auth, owner: 'tomas-pise', repo: 'lyricon-texty' }).inspect(), (e) => e.code === 'gh-not-found');
  fake.installations.get(fake.users.get('tomas-pise').installations[0]).repos.add(FULL);
  fake.users.get('tomas-pise').push = false;
  for (const t of fake.tokens.values()) if (t.user) t.write = false;
  const gh = LC.gh.createGitHub({ fetch, auth, owner: 'tomas-pise', repo: 'lyricon-texty' });
  await assert.rejects(gh.check(), (e) => e.code === 'gh-forbidden');
});

test('odhlášení smaže přihlášení i rozpracované přihlášení; účet se pamatuje u tokenů', async () => {
  const { fake, fetch } = await setup();
  const storage = memStorage();
  await loggedIn(fetch, fake, storage, Date.now());
  A.setUser(storage, 'tomas-pise');
  assert.equal(A.user(storage), 'tomas-pise');
  A.setUser(storage, 'zlý <login>');
  assert.equal(A.user(storage), 'tomas-pise');
  const session = memStorage();
  session.setItem(A.LOGIN_KEY, '{}');
  session.setItem(A.INSTALL_KEY, '1');
  A.forget(storage);
  A.forgetLogin(session);
  assert.equal(storage.length + session.length, 0);
  assert.equal(A.via(storage), null);
});
