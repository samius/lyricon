'use strict';
// Google Disk: přihlášení (src/gauth.js) přes přihlašovací službu (server/google-auth.mjs) a poskytovatel
// úložiště (src/gdrive.js) se synchronizací (src/sync.js) nad falešným Google API (test/fake-google.js).
// Žádný požadavek nejde ven. Tokeny, soubory a Client ID jsou vymyšlené.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { LC, NOW, fromText } = require('./helpers.js');
const { FakeGoogle, SCOPE, FOLDER_MIME } = require('./fake-google.js');
require('../src/ghui.js');

const A = LC.gauth;
const D = LC.gdrive;
const S = LC.sync;
const SONG = LC.store.SONG_PREFIX;
const ORIGIN = 'https://lyricon.example';
const HREF = ORIGIN + '/';
const CLIENT_ID = '123456789012-testlyricon0000.apps.googleusercontent.com';
const SECRET = 'GOCSPX-falesny-' + crypto.randomBytes(8).toString('hex');
const CONFIG = { clientId: CLIENT_ID, origins: [ORIGIN] };

let server;
async function serverHandle() {
  if (!server) server = (await import('../server/google-auth.mjs')).handle;
  return server;
}

function memStorage() {
  const map = new Map();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function setup() {
  const fake = new FakeGoogle();
  fake.clientId = CLIENT_ID;
  fake.clientSecret = SECRET;
  return fake;
}

/** fetch aplikace na vlastní původ: /auth/google/* jde do přihlašovací služby (s falešným Googlem). */
function appFetch(fake, log = []) {
  return async (url, init) => {
    const handle = await serverHandle();
    log.push({ url, body: JSON.parse(init.body) });
    const req = new Request(url, { method: init.method, headers: { ...init.headers, Origin: ORIGIN }, body: init.body });
    return handle(req, { GOOGLE_CLIENT_SECRET: SECRET, GOOGLE_CLIENT_ID: CLIENT_ID }, fake.oauthFetch);
  };
}

/** Zavolá fn a vrátí kód SyncError (jiná výjimka shodí test); token nesmí být v chybě. */
async function code(fn) {
  try {
    await fn();
  } catch (e) {
    assert.ok(e instanceof S.SyncError, 'vyhazuje jen SyncError: ' + e);
    assert.ok(!/ya29\.|1\/\/fake/.test(JSON.stringify({ m: e.message, s: e.stack, ...e })), 'token není v chybě');
    return e.code;
  }
  return 'bez chyby';
}

/** Zařízení: vlastní localStorage, přihlášení (tokeny z fake.issue), poskytovatel a synchronizace. */
function device(fake, opts = {}) {
  const storage = opts.storage || memStorage();
  if (!opts.storage) {
    const t = fake.issue();
    A.save(storage, { at: t.access_token, ae: Date.now() + t.expires_in * 1000, rt: t.refresh_token });
  }
  const auth = A.createAuth(storage, { fetch: appFetch(fake), config: CONFIG, origin: ORIGIN });
  const cfg = D.readConfig(storage);
  const drive = D.createDrive({
    fetch: fake.fetch, auth, fid: cfg ? cfg.fid : null,
    onFolder: (fid) => D.writeConfig(storage, { p: 'gdrive', fid, at: 0 }),
    scan: opts.scan,
  });
  const sync = S.createSync({ storage, provider: drive, getHref: () => HREF, now: () => NOW });
  return {
    storage, drive, sync, auth,
    put(s) {
      storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
    },
    async get(id) {
      const url = storage.getItem(SONG + id);
      return url === null ? null : (await LC.codec.decode(url)).song;
    },
  };
}

function song(id, title = 'Noční vlak', note = 'základ') {
  const s0 = fromText('Na nádraží svítí lampa\nvlak už dávno odjel', title).song;
  return { ...LC.ops.apply(s0, { type: 'setSongNote', n: note }, { now: NOW }).song, id };
}
const edit = (x, n) => ({ ...LC.ops.apply(x, { type: 'setSongNote', n }, { now: NOW }).song, u: x.u + 1000 });

// --- přihlášení --------------------------------------------------------------------------------

test('gauth: konfigurace jen pro zaregistrovaný původ na http(s); file:// a vlastní instalace ne', () => {
  const config = { google: CONFIG };
  assert.deepEqual(A.loginConfig(config, { protocol: 'https:', origin: ORIGIN }), CONFIG);
  assert.equal(A.loginConfig(config, { protocol: 'file:', origin: 'null' }), null);
  assert.equal(A.loginConfig(config, { protocol: 'https:', origin: 'https://jinde.example' }), null);
  assert.deepEqual(A.configured(config), CONFIG, 'file:// pozná, že Google existuje (věta „funguje jen na webu“)');
  for (const bad of [null, {}, { google: null }, { google: { clientId: 'Iv1.github', origins: [] } }, { google: { clientId: CLIENT_ID } }]) {
    assert.equal(A.configured(bad), null, JSON.stringify(bad));
  }
  // config.js v repu: skutečné Client ID (veřejné) a jen app.lyricon.cz, žádný secret.
  const fs = require('node:fs');
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'config.js'), 'utf8');
  assert.doesNotMatch(src, /GOCSPX|client_secret\s*:/i);
});

test('gauth: begin = adresa souhlasu s PKCE S256, jen drive.file, offline + consent; state a verifier v sessionStorage', async () => {
  const session = memStorage();
  const url = new URL(await A.begin({ session, config: CONFIG, origin: ORIGIN, back: ORIGIN + '/#x', now: NOW }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const p = Object.fromEntries(url.searchParams);
  const rec = A.readLogin(session);
  assert.deepEqual(Object.keys(p).sort(), ['access_type', 'client_id', 'code_challenge', 'code_challenge_method', 'prompt', 'redirect_uri', 'response_type', 'scope', 'state']);
  assert.equal(p.scope, SCOPE);
  assert.equal(p.redirect_uri, ORIGIN + '/auth/google/callback');
  assert.deepEqual([p.response_type, p.code_challenge_method, p.access_type, p.prompt], ['code', 'S256', 'offline', 'consent']);
  assert.equal(p.state, rec.state);
  assert.equal(p.code_challenge, crypto.createHash('sha256').update(rec.verifier).digest('base64url'));
  assert.ok(rec.verifier.length >= 43 && !url.href.includes(rec.verifier), 'verifier nejde na Google');
  assert.equal(A.backUrl(session, ORIGIN), ORIGIN + '/#x');
  assert.equal(A.backUrl(session, 'https://jiny.example'), 'https://jiny.example/', 'zpět jen na stejný původ');
});

test('gauth: návrat (callback → fragment) → výměna kódu přes službu, state ověřený, záznam se neukládá sám', async () => {
  const fake = setup();
  const session = memStorage();
  const href = await A.begin({ session, config: CONFIG, origin: ORIGIN, back: HREF });
  const p = Object.fromEntries(new URL(href).searchParams);
  const gcode = fake.authorize(p);
  const handle = await serverHandle();
  const cb = await handle(new Request(ORIGIN + '/auth/google/callback?state=' + p.state + '&code=' + encodeURIComponent(gcode) + '&scope=' + encodeURIComponent(SCOPE)), { GOOGLE_CLIENT_SECRET: SECRET });
  const ret = A.parseReturn(cb.headers.get('location'));
  assert.deepEqual(ret, { code: gcode, state: p.state });
  const log = [];
  const rec = await A.finish({ session, config: CONFIG, origin: ORIGIN, ret, fetch: appFetch(fake, log) });
  assert.match(rec.at, /^ya29\./);
  assert.match(rec.rt, /^1\/\//);
  assert.ok(rec.ae > Date.now() + 3500 * 1000);
  assert.equal(log.length, 1);
  assert.equal(log[0].url, ORIGIN + '/auth/google/token');
  assert.deepEqual(Object.keys(log[0].body).sort(), ['client_id', 'code', 'code_verifier']);
  assert.equal(A.readLogin(session), null, 'rozpracované přihlášení smazané');
  const storage = memStorage();
  assert.equal(A.has(storage), false);
});

test('gauth: chyby návratu – cizí/starý state bez požadavku, zrušeno, odškrtnutý přístup, neplatný kód, služba, offline', async () => {
  const fake = setup();
  const start = async (now) => {
    const session = memStorage();
    const href = await A.begin({ session, config: CONFIG, origin: ORIGIN, back: HREF, now });
    return { session, p: Object.fromEntries(new URL(href).searchParams) };
  };
  const log = [];
  const fin = (session, ret, f = appFetch(fake, log)) => code(() => A.finish({ session, config: CONFIG, origin: ORIGIN, ret, fetch: f }));
  let s = await start();
  assert.equal(await fin(s.session, { code: 'abc', state: 'cizi-state-0000000000' }), 'gh-login-state');
  s = await start(Date.now() - A.LOGIN_MAX_MS - 1000);
  assert.equal(await fin(s.session, { code: fake.authorize(s.p), state: s.p.state }), 'gh-login-state', 'po 10 min');
  assert.equal(await fin(memStorage(), { code: 'abc', state: s.p.state }), 'gh-login-state', 'jiná karta / bez začátku');
  assert.equal(log.length, 0, 'bez platného state se nic neposílá');
  s = await start();
  assert.equal(await fin(s.session, { error: 'denied', state: s.p.state }), 'gh-login-denied');
  s = await start();
  assert.equal(await fin(s.session, { error: 'failed', state: s.p.state }), 'gh-login-failed');
  s = await start();
  assert.equal(await fin(s.session, { code: fake.authorize({ ...s.p, scope: '' }), state: s.p.state }), 'gd-scope', 'přístup k souborům odškrtnutý');
  s = await start();
  assert.equal(await fin(s.session, { code: '4/0Aneplatny', state: s.p.state }), 'gh-login-failed');
  s = await start();
  fake.oauthFailing = 1;
  assert.equal(await fin(s.session, { code: fake.authorize(s.p), state: s.p.state }), 'gh-auth-server');
  s = await start();
  assert.equal(await fin(s.session, { code: fake.authorize(s.p), state: s.p.state }, async () => {
    throw new TypeError('Failed to fetch');
  }), 'gh-offline');
  // Fragment: jen gd-code/gd-error, vadný kód = failed.
  assert.equal(A.parseReturn(ORIGIN + '/#gh-code=x&gh-state=y'), null);
  assert.deepEqual(A.parseReturn(ORIGIN + '/#gd-code=a%20b&gd-state=' + 's'.repeat(20)), { error: 'failed', state: 's'.repeat(20) });
});

test('gauth: token() obnoví před vypršením (refresh token zůstává), souběžné obnovy = jeden požadavek, jiná karta obnovila', async () => {
  const fake = setup();
  const storage = memStorage();
  const t = fake.issue();
  let now = Date.now();
  A.save(storage, { at: t.access_token, ae: now + 60 * 60 * 1000, rt: t.refresh_token });
  const log = [];
  const auth = A.createAuth(storage, { fetch: appFetch(fake, log), config: CONFIG, origin: ORIGIN, now: () => now });
  assert.equal(await auth.token(), t.access_token);
  now += 56 * 60 * 1000; // zbývají 4 min → obnovit
  const [x, y] = await Promise.all([auth.token(), auth.token()]);
  assert.equal(x, y);
  assert.notEqual(x, t.access_token);
  assert.equal(log.length, 1, 'jedna obnova');
  assert.deepEqual(Object.keys(log[0].body).sort(), ['client_id', 'refresh_token']);
  const rec = JSON.parse(storage.getItem(A.KEY));
  assert.equal(rec.rt, t.refresh_token, 'Google nový refresh token neposlal → zůstává starý');
  // Jiná karta mezitím obnovila: po 401 se jen vezme nový token z úložiště.
  const other = fake.issue();
  A.save(storage, { at: other.access_token, ae: now + 3600 * 1000, rt: t.refresh_token });
  assert.equal(await auth.refresh(x), true);
  assert.equal(await auth.token(), other.access_token);
  assert.equal(log.length, 1);
});

test('gauth: odvolaný přístup (invalid_grant) = přihlášení vypršelo {x:1}, tokeny pryč; nepřihlášeno = gh-auth', async () => {
  const fake = setup();
  const storage = memStorage();
  const t = fake.issue();
  A.save(storage, { at: t.access_token, ae: Date.now() - 1000, rt: t.refresh_token });
  fake.revoke();
  const auth = A.createAuth(storage, { fetch: appFetch(fake), config: CONFIG, origin: ORIGIN });
  assert.equal(await code(() => auth.token()), 'gh-login-expired');
  assert.equal(storage.getItem(A.KEY), '{"x":1}');
  assert.equal(A.expired(storage), true);
  assert.equal(await code(() => auth.token()), 'gh-login-expired');
  A.forget(storage);
  assert.equal(await code(() => auth.token()), 'gh-auth');
  // Výpadek služby při obnově přihlášení nezahodí.
  const t2 = fake.issue();
  A.save(storage, { at: t2.access_token, ae: Date.now() - 1000, rt: t2.refresh_token });
  fake.oauthFailing = 1;
  assert.equal(await code(() => auth.token()), 'gh-auth-server');
  assert.equal(JSON.parse(storage.getItem(A.KEY)).rt, t2.refresh_token);
});

// --- poskytovatel a synchronizace -----------------------------------------------------------

test('Disk: první synchronizace do prázdného Disku založí složku Lyricon (appProperties) a nahraje písně', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb', 'Druhá'));
  const r = await a.sync.run();
  assert.equal(r.error, null);
  assert.deepEqual(r.uploaded.sort(), ['aaaaaaaaaa', 'bbbbbbbbbb']);
  assert.equal(r.recreated, false, 'první založení není „chybí, vytvořila se nová“');
  const folders = fake.folders();
  assert.equal(folders.length, 1);
  assert.deepEqual([folders[0].name, folders[0].parents, folders[0].appProperties], ['Lyricon', ['root'], { lyricon: 'library' }]);
  const cfg = D.readConfig(a.storage);
  assert.equal(cfg.fid, folders[0].id);
  assert.equal(a.storage.getItem('lyricon:sync-of'), 'gdrive:' + folders[0].id);
  assert.equal(fake.songs(folders[0].id).length, 2);
  assert.ok(fake.text(folders[0].id, 'aaaaaaaaaa.lyricon').startsWith('{'), 'soubor .lyricon (JSON)');
  // Další průchod beze změn nic nezapíše.
  const writes = () => fake.requests.filter((x) => x.method !== 'GET').length;
  const w = writes();
  const r2 = await a.sync.run();
  assert.deepEqual([r2.error, r2.uploaded, r2.downloaded], [null, [], []]);
  assert.equal(writes(), w);
});

test('Disk: nové zařízení najde složku podle appProperties (i přejmenovanou) a obnoví písně; víc složek = nejstarší', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  await a.sync.run();
  const fid = D.readConfig(a.storage).fid;
  fake.files.get(fid).name = 'Moje texty';
  fake.addFolder(); // novější složka Lyricon (souběžné první přihlášení jinde)
  const b = device(fake);
  const loc = await b.drive.locate();
  assert.deepEqual(loc, { fid, created: false });
  const r = await b.sync.run();
  assert.equal(r.error, null);
  assert.deepEqual(r.downloaded, ['aaaaaaaaaa']);
  assert.equal((await b.get('aaaaaaaaaa')).t, 'Noční vlak');
  assert.equal(D.readConfig(b.storage).fid, fid);
});

test('Disk: souběžné založení složky na dvou zařízeních – platí nejstarší, vlastní prázdná jde do koše', async () => {
  const fake = setup();
  const b = device(fake);
  let other = null;
  // Těsně po založení složky na B ji založí i jiné zařízení – dřív (starší createdTime).
  const origHandle = fake.handle.bind(fake);
  fake.handle = (req) => {
    const out = origHandle(req);
    if (!other && req.method === 'POST' && new URL(req.url).pathname === '/drive/v3/files') other = fake.addFolder({ created: '2000-01-01T00:00:00.000Z' });
    return out;
  };
  const loc = await b.drive.locate();
  assert.deepEqual(loc, { fid: other, created: false });
  assert.equal(fake.folders().length, 1, 'vlastní prázdná složka v koši');
});

test('Disk CAS: souběžná úprava na dvou zařízeních (412 z v2 If-Match) = kopie, nic se neztratí', async () => {
  const fake = setup();
  const a = device(fake);
  const s = song('aaaaaaaaaa');
  a.put(s);
  await a.sync.run();
  const b = device(fake);
  await b.sync.run();
  a.put(edit(s, 'z A'));
  b.put(edit(s, 'z B'));
  // B si přečte metadata v2 (stejná revize jako základ), A mezitím zapíše → PUT z B dostane 412.
  let fired = false;
  const origHandle = fake.handle.bind(fake);
  fake.handle = (req) => {
    if (!fired && req.method === 'PUT' && req.url.includes('/upload/drive/v2/')) {
      fired = true;
      fake.handle = origHandle;
      return a.sync.run().then(() => origHandle(req));
    }
    return origHandle(req);
  };
  // fake.fetch volá handle synchronně; B dostane fetch, který na háček (zápis z A) počká.
  const drive = D.createDrive({
    fetch: async (url, init) => {
      const out = await fake.handle({ method: init.method || 'GET', url: String(url), headers: init.headers || {}, body: init.body || null });
      return new Response(out.status === 204 ? null : out.body, { status: out.status, headers: out.headers });
    },
    auth: b.auth, fid: D.readConfig(b.storage).fid,
  });
  const sync = S.createSync({ storage: b.storage, provider: drive, getHref: () => HREF, now: () => NOW });
  const rb = await sync.run();
  assert.ok(fired, 'kolize nastala');
  assert.ok(fake.requests.some((x) => x.method === 'PUT' && x.api === 'upload-v2' && x.ifMatch), 'zápis s If-Match');
  assert.equal(rb.error, null);
  assert.equal(rb.copies.length, 1);
  assert.equal((await b.get('aaaaaaaaaa')).n, 'z A', 'verze z Disku pod původním id');
  assert.equal((await b.get(rb.copies[0].id)).n, 'z B', 'místní jako kopie');
  const fid = D.readConfig(a.storage).fid;
  assert.ok(fake.text(fid, rb.copies[0].id + '.lyricon'), 'kopie je i na Disku');
});

test('Disk CAS: změna jen metadat mezi čtením a zápisem (412, stejná revize obsahu) = zápis znovu, žádná kopie', async () => {
  const fake = setup();
  const a = device(fake);
  const s = song('aaaaaaaaaa');
  a.put(s);
  await a.sync.run();
  const fid = D.readConfig(a.storage).fid;
  const fileId = fake.byName(fid, 'aaaaaaaaaa.lyricon').id;
  a.put(edit(s, 'nová poznámka'));
  let touched = 0;
  const orig = fake.handle.bind(fake);
  fake.handle = (req) => {
    if (!touched && req.method === 'PUT' && req.url.includes('/upload/drive/v2/')) {
      touched++;
      fake.touch(fileId); // např. otevřeno na drive.google.com: nový etag, stejná headRevisionId
    }
    return orig(req);
  };
  const r = await a.sync.run();
  assert.equal(touched, 1);
  assert.equal(r.error, null);
  assert.deepEqual(r.copies, []);
  assert.deepEqual(r.uploaded, ['aaaaaaaaaa']);
  const puts = fake.requests.filter((x) => x.api === 'upload-v2');
  assert.equal(puts.length, 2, 'první 412, druhý projde');
  assert.ok(fake.text(fid, 'aaaaaaaaaa.lyricon').includes('nová poznámka'));
  assert.equal(fake.songs(fid).length, 1);
});

test('Disk CAS: etag jen z v2, každý zápis obsahu a smazání s If-Match, v3 jen čtení a nové soubory', async () => {
  const fake = setup();
  const a = device(fake);
  const s = song('aaaaaaaaaa');
  a.put(s);
  await a.sync.run();
  a.put(edit(s, 'z A'));
  await a.sync.run();
  a.storage.removeItem(SONG + 'aaaaaaaaaa');
  a.sync.markDeleted('aaaaaaaaaa', 'Noční vlak');
  await a.sync.run();
  for (const r of fake.requests) {
    if (r.api === 'v3') assert.ok(!/etag/i.test(decodeURIComponent(r.path)), 'v3 bez etagu: ' + r.path);
    if (r.method === 'PUT' || (r.api === 'v2' && r.method === 'PATCH')) assert.ok(r.ifMatch && /^"/.test(r.ifMatch), 'If-Match: ' + r.path);
    if (r.method === 'PUT') assert.equal(r.api, 'upload-v2');
  }
  assert.ok(fake.requests.some((r) => r.api === 'v2' && r.method === 'GET'));
  for (const init of fake.inits) {
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.match(init.headers.Authorization, /^Bearer ya29\./);
  }
  for (const r of fake.requests) assert.ok(!/ya29\.|1\/\//.test(r.path), 'token není v adrese');
});

test('Disk: v2 nefunguje (404 / 410) = chyba gh-server, nic se nepřepíše naslepo ani přes v3', async () => {
  for (const status of [404, 410]) {
    const fake = setup();
    const a = device(fake);
    const s = song('aaaaaaaaaa');
    a.put(s);
    await a.sync.run();
    const fid = D.readConfig(a.storage).fid;
    const before = fake.text(fid, 'aaaaaaaaaa.lyricon');
    a.put(edit(s, 'po vypnutí v2'));
    fake.v2Gone = status;
    const mark = fake.requests.length;
    const r = await a.sync.run();
    assert.equal(r.error && r.error.code, 'gh-server', String(status));
    assert.equal(fake.text(fid, 'aaaaaaaaaa.lyricon'), before, 'obsah na Disku beze změny');
    assert.ok(!fake.requests.slice(mark).some((x) => x.api === 'upload-v3' || (x.api === 'v3' && x.method !== 'GET')), 'žádný zápis přes v3');
    assert.ok((await a.get('aaaaaaaaaa')).n === 'po vypnutí v2', 'místní úprava zůstala');
    // Po návratu v2 se úprava odešle.
    fake.v2Gone = 0;
    const r2 = await a.sync.run();
    assert.deepEqual([r2.error, r2.uploaded], [null, ['aaaaaaaaaa']]);
  }
  // Přímo poskytovatel: v2 GET 404 u souboru, který podle v3 existuje → gh-server (ne „neexistuje“).
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  await a.sync.run();
  const list = await a.drive.list();
  fake.v2Gone = 404;
  assert.equal(await code(() => a.drive.write('aaaaaaaaaa.lyricon', '{}', list.files[0].rev, '')), 'gh-server');
  assert.equal(await code(() => a.drive.remove('aaaaaaaaaa.lyricon', list.files[0].rev, '')), 'gh-server');
});

test('Disk: smazání = do koše (ne trvale), rozšíří se na druhé zařízení; upravená jinde se nesmaže', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb', 'Druhá'));
  await a.sync.run();
  const b = device(fake);
  await b.sync.run();
  const fid = D.readConfig(a.storage).fid;
  const id = fake.byName(fid, 'aaaaaaaaaa.lyricon').id;
  a.storage.removeItem(SONG + 'aaaaaaaaaa');
  a.sync.markDeleted('aaaaaaaaaa', 'Noční vlak');
  assert.deepEqual((await a.sync.run()).deletedRemote, ['aaaaaaaaaa']);
  assert.equal(fake.files.get(id).trashed, true, 'v koši');
  assert.ok(fake.files.has(id), 'ne trvale');
  assert.deepEqual((await b.sync.run()).deletedLocal, ['aaaaaaaaaa']);
  // B smaže druhou, ale jiné zařízení ji mezitím upravilo → nesmaže se, B ji dostane zpět.
  const id2 = fake.byName(fid, 'bbbbbbbbbb.lyricon').id;
  const s2 = edit(song('bbbbbbbbbb', 'Druhá'), 'jinde');
  fake.edit(id2, LC.codec.encodeFile(s2));
  b.storage.removeItem(SONG + 'bbbbbbbbbb');
  b.sync.markDeleted('bbbbbbbbbb', 'Druhá');
  const rb = await b.sync.run();
  assert.equal(rb.error, null);
  assert.equal(fake.files.get(id2).trashed, false, 'upravená jinde zůstala');
  assert.ok(await b.get('bbbbbbbbbb'), 'vrátila se');
});

test('Disk: složka v koši / smazaná = nová složka, písně z tohoto zařízení se nahrají, nic se místně nesmaže', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb', 'Druhá'));
  await a.sync.run();
  const old = D.readConfig(a.storage).fid;
  fake.trash(old);
  const r = await a.sync.run();
  assert.equal(r.error, null);
  assert.equal(r.recreated, true);
  assert.deepEqual(r.deletedLocal, []);
  assert.deepEqual(r.uploaded.sort(), ['aaaaaaaaaa', 'bbbbbbbbbb']);
  const fid = D.readConfig(a.storage).fid;
  assert.notEqual(fid, old);
  assert.equal(fake.songs(fid).length, 2);
  assert.ok(await a.get('aaaaaaaaaa'));
});

test('Disk: offline fronta – chyba gh-offline, nic se neztratí, po připojení se odešle', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  await a.sync.run();
  a.put(song('cccccccccc', 'Offline'));
  fake.offline = true;
  const r = await a.sync.run();
  assert.equal(r.error.code, 'gh-offline');
  assert.ok(await a.get('cccccccccc'));
  fake.offline = false;
  assert.deepEqual((await a.sync.run()).uploaded, ['cccccccccc']);
});

test('Disk: 401 = obnova tokenu a zopakování; odvolaný přístup = gh-login-expired, písně zůstanou', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  await a.sync.run();
  fake.expireAccess(); // Google token zneplatnil dřív, než aplikace čekala
  a.put(song('bbbbbbbbbb', 'Druhá'));
  const r = await a.sync.run();
  assert.equal(r.error, null);
  assert.deepEqual(r.uploaded, ['bbbbbbbbbb']);
  assert.equal(fake.oauthRequests.filter((x) => x.grant === 'refresh_token').length, 1);
  fake.revoke();
  a.put(song('cccccccccc', 'Třetí'));
  const r2 = await a.sync.run();
  assert.equal(r2.error.code, 'gh-login-expired');
  assert.equal(A.expired(a.storage), true);
  assert.ok(await a.get('cccccccccc'));
});

test('Disk: chyby API – plný Disk gd-quota, chybí oprávnění gd-scope, limit gh-rate s časem, výpadek gh-server', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  fake.quotaFull = true;
  assert.equal((await a.sync.run()).error.code, 'gd-quota');
  fake.quotaFull = false;
  fake.noScope = true;
  assert.equal((await a.sync.run()).error.code, 'gd-scope');
  fake.noScope = false;
  fake.rateLimited = 1;
  const r = await a.sync.run();
  assert.equal(r.error.code, 'gh-rate');
  assert.ok(r.error.retryAt > Date.now());
  fake.failing = 1;
  assert.equal((await a.sync.run()).error.code, 'gh-server');
  assert.deepEqual((await a.sync.run()).uploaded, ['aaaaaaaaaa']);
});

test('Disk: výpis po stránkách, duplicitní jméno = nejstarší, cizí soubory ve složce se ignorují', async () => {
  const fake = setup();
  fake.pageSize = 2;
  const a = device(fake);
  for (const id of ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', 'eeeeeeeeee']) a.put(song(id, 'Píseň ' + id));
  assert.equal((await a.sync.run()).uploaded.length, 5);
  const fid = D.readConfig(a.storage).fid;
  fake.addFile(fid, 'aaaaaaaaaa.lyricon', '{"novejsi":1}');
  fake.addFile(fid, 'poznamky.txt', 'cizí');
  const b = device(fake);
  const r = await b.sync.run();
  assert.equal(r.error, null);
  assert.equal(r.downloaded.length, 5);
  assert.equal((await b.get('aaaaaaaaaa')).t, 'Píseň aaaaaaaaaa');
  assert.ok(fake.requests.some((x) => x.path.includes('pageToken=')));
});

test('přepnutí GitHub ↔ Disk: jiné úložiště = jen slučování, žádná píseň se neztratí ani nesmaže', async () => {
  const { FakeGitHub } = require('./fake-github.js');
  const gfake = new FakeGitHub();
  const FULL = 'tomas-pise/lyricon-texty';
  const TOKEN = 'github_pat_11TOMASTESTTOKEN0000000000000000';
  gfake.addRepo(FULL);
  gfake.addToken(TOKEN, [FULL]);
  const storage = memStorage();
  const gh = () => LC.gh.createGitHub({ fetch: gfake.fetch, auth: LC.auth.createAuth(memStorage(), TOKEN), owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', now: () => NOW });
  const ghSync = async () => {
    const p = gh();
    const info = await p.check();
    const p2 = LC.gh.createGitHub({ fetch: gfake.fetch, auth: LC.auth.createAuth(memStorage(), TOKEN), owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', rid: info.rid, now: () => NOW });
    return S.createSync({ storage, provider: p2, getHref: () => HREF, now: () => NOW }).run();
  };
  const put = (s) => storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
  put(song('aaaaaaaaaa', 'Jen v GitHubu'));
  assert.equal((await ghSync()).error, null);
  // Na Disku už je jiná píseň (z jiného zařízení).
  const fake = setup();
  const other = device(fake);
  other.put(song('bbbbbbbbbb', 'Jen na Disku'));
  await other.sync.run();
  // Přepnutí na Disk: obě písně, nic smazáno.
  const t = fake.issue();
  A.save(storage, { at: t.access_token, ae: Date.now() + 3600e3, rt: t.refresh_token });
  const d = device(fake, { storage });
  const r = await d.sync.run();
  assert.equal(r.error, null);
  assert.deepEqual(r.deletedLocal, []);
  assert.deepEqual(r.uploaded, ['aaaaaaaaaa']);
  assert.deepEqual(r.downloaded, ['bbbbbbbbbb']);
  assert.equal(fake.songs(D.readConfig(storage).fid).length, 2);
  // A zpět na GitHub: píseň z Disku se nahraje, nic se nesmaže.
  const r2 = await ghSync();
  assert.equal(r2.error, null);
  assert.deepEqual(r2.deletedLocal, []);
  assert.deepEqual(r2.uploaded, ['bbbbbbbbbb']);
  assert.ok(storage.getItem(SONG + 'aaaaaaaaaa') && storage.getItem(SONG + 'bbbbbbbbbb'));
});

test('Disk: zmizelá stará revize (Google ji zahodil) při slučování = kopie, nic se neztratí', async () => {
  const fake = setup();
  fake.dropOldRevisions = true;
  const a = device(fake);
  const s = song('aaaaaaaaaa');
  a.put(s);
  await a.sync.run();
  const b = device(fake);
  await b.sync.run();
  a.put(edit(s, 'z A'));
  await a.sync.run();
  b.put(edit(s, 'z B'));
  const r = await b.sync.run();
  assert.equal(r.error, null);
  assert.equal(r.copies.length, 1);
  assert.equal((await b.get('aaaaaaaaaa')).n, 'z A');
});

test('Disk: důraz a počet slabik (st, sy písně, ruční sy varianty) projdou na druhé zařízení a sloučí se jako přes GitHub', async () => {
  const fake = setup();
  const a = device(fake);
  const apply = (x, o) => ({ ...LC.ops.apply(x, o, { now: NOW }).song, u: x.u + 1000 });
  const s0 = song('aaaaaaaaaa');
  const [l1, l2] = LC.model.lineOrder(s0);
  const v1 = s0.r[l1].m;
  let s = apply(apply(s0, { type: 'setStressMode', on: true }), { type: 'setSyllableMode', on: true });
  s = apply(s, { type: 'setSyllables', variant: v1, n: 9 });
  a.put(s);
  assert.equal((await a.sync.run()).error, null);
  const b = device(fake);
  assert.deepEqual((await b.sync.run()).downloaded, ['aaaaaaaaaa']);
  const got = await b.get('aaaaaaaaaa');
  assert.deepEqual([got.st, got.sy, got.a[v1].sy], [1, 1, s.a[v1].sy]);
  assert.equal(LC.canon.contentKey(got), LC.canon.contentKey(await a.get('aaaaaaaaaa')));
  // Vypnutý počet slabik na A + nová varianta na B → jedno sloučení se změnou obou, žádná kopie.
  a.put(apply(s, { type: 'setSyllableMode', on: false }));
  assert.equal((await a.sync.run()).error, null);
  b.put(apply(got, { type: 'addVariant', line: l2, x: 'jinde' }));
  const r = await b.sync.run();
  assert.deepEqual([r.error, r.joined, r.copies], [null, ['aaaaaaaaaa'], []]);
  const out = await b.get('aaaaaaaaaa');
  assert.deepEqual([out.st, out.sy, out.a[v1].sy], [1, undefined, s.a[v1].sy]);
  assert.ok(Object.values(out.a).some((v) => v.x === 'jinde'));
  assert.deepEqual((await a.sync.run()).downloaded, ['aaaaaaaaaa']);
  assert.equal(LC.canon.contentKey(await a.get('aaaaaaaaaa')), LC.canon.contentKey(out));
});

test('Disk: hlasy a Rozhodnuto projdou na druhé zařízení a souběžné přídavky se sloučí jako přes GitHub', async () => {
  const fake = setup();
  const a = device(fake);
  const apply = (x, o) => ({ ...LC.ops.apply(x, o, { now: NOW }).song, u: x.u + 1000 });
  const s0 = song('aaaaaaaaaa');
  const [l1, l2] = LC.model.lineOrder(s0);
  const s = apply(apply(s0, { type: 'setVote', variant: s0.r[l1].m, by: 'JN', on: true }), { type: 'setDecided', line: l1, d: true });
  a.put(s);
  assert.equal((await a.sync.run()).error, null);
  const b = device(fake);
  assert.deepEqual((await b.sync.run()).downloaded, ['aaaaaaaaaa']);
  const got = await b.get('aaaaaaaaaa');
  assert.deepEqual([got.a[s.r[l1].m].hb, got.r[l1].d], [['JN'], 1]);
  a.put(apply(s, { type: 'setVote', variant: s.r[l1].m, by: 'TK', on: true }));
  assert.equal((await a.sync.run()).error, null);
  b.put(apply(apply(got, { type: 'setVote', variant: s.r[l2].m, by: 'PM', on: true }), { type: 'setDecided', line: l2, d: true }));
  const r = await b.sync.run();
  assert.deepEqual([r.error, r.joined, r.copies], [null, ['aaaaaaaaaa'], []]);
  const out = await b.get('aaaaaaaaaa');
  assert.deepEqual([out.a[s.r[l1].m].hb, out.a[s.r[l2].m].hb, out.r[l1].d, out.r[l2].d], [['JN', 'TK'], ['PM'], 1, 1]);
  assert.deepEqual((await a.sync.run()).downloaded, ['aaaaaaaaaa']);
  assert.equal(LC.canon.contentKey(await a.get('aaaaaaaaaa')), LC.canon.contentKey(out));
});

test('Disk: nastavení lyricon:sync {p:"gdrive", fid} bez tokenu, odkaz na složku', () => {
  const storage = memStorage();
  assert.equal(D.readConfig(storage), null);
  D.writeConfig(storage, { p: 'gdrive', fid: 'fld123', at: 5 });
  assert.deepEqual(D.readConfig(storage), { p: 'gdrive', fid: 'fld123', at: 5 });
  D.patchConfig(storage, { at: 9 });
  assert.equal(D.readConfig(storage).at, 9);
  assert.doesNotMatch(storage.getItem('lyricon:sync'), /ya29|token/);
  storage.setItem('lyricon:sync', JSON.stringify({ p: 'gh', owner: 'x' }));
  assert.equal(D.readConfig(storage), null, 'nastavení GitHubu není Disk');
  storage.setItem('lyricon:sync', JSON.stringify({ p: 'gdrive', fid: '../x' }));
  assert.equal(D.readConfig(storage), null);
  assert.equal(D.folderUrl('fld123'), 'https://drive.google.com/drive/folders/fld123');
  assert.equal(FOLDER_MIME, 'application/vnd.google-apps.folder');
});

test('texty Disku (UX Google Disk kap. 4, 7): chyby, řádky výsledku, pády jména', () => {
  const G = LC.ghui;
  const t = (c, x) => G.driveError(c, x);
  assert.deepEqual([t('gh-login-expired').title, t('gh-login-expired').actions], ['Přihlášení ke Google Disku vypršelo.', ['login']]);
  assert.equal(t('gh-auth').title, 'Přihlášení ke Google Disku vypršelo.');
  assert.deepEqual([t('gd-scope').title, t('gd-scope').text], ['Lyricon nemá přístup k souborům na Disku.', 'Přihlas se znovu a přístup k souborům povol.']);
  assert.deepEqual([t('gd-quota').title, t('gd-quota').actions], ['Google Disk je plný.', ['web']]);
  assert.deepEqual([t('gh-offline').title, t('gh-offline').warn], ['Jsi offline.', false]);
  assert.equal(t('gh-server').title, 'Google Disk teď neodpovídá.');
  assert.equal(t('gh-auth-server').title, 'Přihlášení teď nejde dokončit.');
  assert.equal(t('gh-mass-delete', { massDelete: 3 }).title, 'Na Google Disku chybí 3 písně.');
  const empty = { downloaded: [], uploaded: [], adopted: [], copies: [], deletedLocal: [], deletedRemote: [], kept: [], restored: [], joined: [], broken: [] };
  assert.deepEqual(G.resultLines({ ...empty, downloaded: Array.from({ length: 12 }, (_, i) => 'x' + i) }, new Set(), 'gdrive'), ['Načteno 12 písní z Google Disku.']);
  assert.deepEqual(G.resultLines({ ...empty, uploaded: ['a', 'b', 'c', 'd', 'e'] }, new Set(), 'gdrive'), ['Na Google Disk se nahrálo 5 písní.']);
  assert.deepEqual(G.resultLines(empty, new Set(), 'gdrive'), ['Složka Lyricon je připravená. Nové písně se do ní budou ukládat samy.']);
  assert.deepEqual(G.NAMES.gdrive, { nom: 'Google Disk', loc: 'na Google Disku', from: 'z Google Disku', to: 'na Google Disk', dat: 'ke Google Disku' });
});

test('Disk CAS: smazání po změně jen metadat (412, stejná revize) = smazání znovu, píseň se nestahuje zpět', async () => {
  const fake = setup();
  const a = device(fake);
  a.put(song('aaaaaaaaaa'));
  await a.sync.run();
  const fid = D.readConfig(a.storage).fid;
  const fileId = fake.byName(fid, 'aaaaaaaaaa.lyricon').id;
  a.storage.removeItem(SONG + 'aaaaaaaaaa');
  a.sync.markDeleted('aaaaaaaaaa', 'Noční vlak');
  let touched = 0;
  const orig = fake.handle.bind(fake);
  fake.handle = (req) => {
    if (!touched && req.method === 'PATCH' && req.url.includes('/drive/v2/')) {
      touched++;
      fake.touch(fileId);
    }
    return orig(req);
  };
  const r = await a.sync.run();
  assert.equal(touched, 1);
  assert.equal(r.error, null);
  assert.deepEqual([r.deletedRemote, r.downloaded], [['aaaaaaaaaa'], []]);
  assert.equal(fake.files.get(fileId).trashed, true);
  assert.equal(await a.get('aaaaaaaaaa'), null);
});

// --- dvě složky Lyricon (souběžné první připojení) ------------------------------------------------

/** Výpisy složek knihovny (dotaz na appProperties) v požadavcích falešného Disku. */
const folderScans = (fake) => fake.requests.filter((x) => x.method === 'GET' && x.api === 'v3' && (new URL('https://x' + x.path).searchParams.get('q') || '').includes('appProperties has')).length;

/** Výpis složek „na řadě“ jako v ghui: při startu a pak jednou za interval (čas z clock.t). */
function scanEvery(clock, ms) {
  let at = 0;
  return { due: () => !at || clock.t - at >= ms, done: () => (at = clock.t || 1) };
}

/**
 * Dvě zařízení si při souběžném prvním připojení založila každé svou složku: A starší, B mladší.
 * Každé synchronizuje do své (B bez výpisu složek). Vrátí zařízení, složky a písně.
 */
async function twoFolders(fake, scanB) {
  const a = device(fake);
  const shared = song('cccccccccc', 'Společná');
  const both = song('dddddddddd', 'Na obou', 'základ');
  a.put(song('aaaaaaaaaa', 'Jen A'));
  a.put(shared);
  a.put(edit(both, 'z A'));
  assert.equal((await a.sync.run()).error, null);
  const older = D.readConfig(a.storage).fid;
  const younger = fake.addFolder();
  const storage = memStorage();
  const t = fake.issue();
  A.save(storage, { at: t.access_token, ae: Date.now() + t.expires_in * 1000, rt: t.refresh_token });
  D.writeConfig(storage, { p: 'gdrive', fid: younger, at: 0 });
  const b = device(fake, { storage, scan: scanB });
  b.put(song('bbbbbbbbbb', 'Jen B'));
  b.put(shared);
  b.put(edit(both, 'z B'));
  return { a, b, older, younger, shared };
}

/** Obsah složky na Disku (jméno → id, revize, koš) pro kontrolu „beze změny“. */
const snapshot = (fake, fid) => [...fake.files.values()].filter((f) => f.id === fid || f.parents.includes(fid))
  .map((f) => [f.id, f.name, f.head, f.trashed, f.etag, f.parents.join(',')].join('|')).sort();

test('Disk, dvě složky: zařízení v mladší přejde při výpisu složek na nejstarší a sloučí do ní; mladší beze změny, nic se neztratí', async () => {
  const fake = setup();
  const clock = { t: 1000 };
  const scan = scanEvery(clock, 3600000);
  // B nejdřív synchronizuje do mladší složky bez výpisu složek (stav po souběžném prvním připojení).
  const { a, b, older, younger } = await twoFolders(fake, { due: () => false, done: () => {} });
  const r0 = await b.sync.run();
  assert.equal(r0.error, null);
  assert.equal(r0.unified, false);
  assert.equal(fake.songs(younger).length, 3, 'B píše do mladší složky');
  const youngerBefore = snapshot(fake, younger);

  // B při startu synchronizace vypíše složky → nejstarší je jiná → přechod a sloučení.
  const b2 = device(fake, { storage: b.storage, scan });
  const scans = folderScans(fake);
  const r = await b2.sync.run();
  assert.equal(r.error, null);
  assert.equal(r.unified, true);
  assert.equal(r.recreated, false);
  assert.equal(folderScans(fake), scans + 1, 'jeden výpis složek');
  assert.equal(D.readConfig(b.storage).fid, older);
  assert.equal(b.storage.getItem('lyricon:sync-of'), 'gdrive:' + older);
  assert.deepEqual(r.deletedLocal, [], 'nic se místně nesmaže');
  assert.deepEqual(r.deletedRemote, []);
  assert.deepEqual(r.downloaded, ['aaaaaaaaaa'], 'píseň jen z A se stáhla');
  assert.equal(r.copies.length, 1, 'píseň upravená na obou → kopie');
  assert.equal(r.copies[0].from, 'dddddddddd');
  assert.ok(r.uploaded.includes('bbbbbbbbbb'));
  assert.ok(!r.uploaded.includes('cccccccccc') && r.adopted.includes('cccccccccc'), 'stejná píseň se převzala, nenahrála znovu');
  // V nejstarší složce je všechno; žádná píseň se neztratila.
  const names = fake.songs(older).map((f) => f.name).sort();
  assert.deepEqual(names, ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', r.copies[0].id].map((x) => x + '.lyricon').sort());
  assert.equal((await b.get('dddddddddd')).n, 'z A', 'verze z nejstarší složky pod původním id');
  assert.equal((await b.get(r.copies[0].id)).n, 'z B', 'místní úprava jako kopie');
  // Mladší složka zůstala přesně jak byla (nic do koše, nic nepřepsané).
  assert.equal(fake.folders().length, 2);
  assert.deepEqual(snapshot(fake, younger), youngerBefore);

  // Další průchod do intervalu složky nevypisuje a nic nemění.
  clock.t += 60000;
  const scans2 = folderScans(fake);
  const r2 = await b2.sync.run();
  assert.deepEqual([r2.error, r2.unified, r2.uploaded, r2.downloaded], [null, false, [], []]);
  assert.equal(folderScans(fake), scans2, 'mezi intervaly bez výpisu složek');
  // Po intervalu znovu vypíše, ale už je v nejstarší → nic.
  clock.t += 3600000;
  const r3 = await b2.sync.run();
  assert.deepEqual([r3.error, r3.unified], [null, false]);
  assert.equal(folderScans(fake), scans2 + 1);

  // A (v nejstarší) při výpisu složek nic nepřepíná a stáhne písně z B.
  const a2 = device(fake, { storage: a.storage, scan: scanEvery(clock, 3600000) });
  const ra = await a2.sync.run();
  assert.deepEqual([ra.error, ra.unified], [null, false]);
  assert.equal(D.readConfig(a.storage).fid, older);
  assert.deepEqual(ra.downloaded.sort(), ['bbbbbbbbbb', r.copies[0].id].sort());
  assert.deepEqual(snapshot(fake, younger), youngerBefore, 'mladší složka pořád beze změny');
});

test('Disk, dvě složky: bez výpisu složek (scan nezadaný) zůstává uložená složka, žádný dotaz na složky', async () => {
  const fake = setup();
  const { b, younger } = await twoFolders(fake, undefined);
  const scans = folderScans(fake);
  const r = await b.sync.run();
  assert.deepEqual([r.error, r.unified], [null, false]);
  assert.equal(D.readConfig(b.storage).fid, younger);
  assert.equal(folderScans(fake), scans);
});

test('Disk, dvě složky v aplikaci (ghui): přechod při startu s lištou, další výpis složek až po hodině', async () => {
  const fake = setup();
  const { b, older, younger } = await twoFolders(fake, undefined);
  assert.equal((await b.sync.run()).error, null);
  const youngerBefore = snapshot(fake, younger);
  let t = Date.now();
  const toasts = [];
  const googleFetch = appFetch(fake);
  const cloud = LC.ghui.create({
    storage: b.storage,
    fetch: (url, init) => (String(url).startsWith(D.API) ? fake.fetch(url, init) : googleFetch(url, init)),
    config: { google: CONFIG }, protocol: 'https:', origin: ORIGIN,
    online: () => true, getHref: () => HREF, locks: null, now: () => t,
    flush: async () => {}, localIds: () => new Set(), songCount: () => 0, requestPersist: () => {},
    toast: (x) => toasts.push(x), onSynced: () => {}, onChange: () => {}, deleteAllSongs: async () => {}, openDialog: () => {},
  });
  assert.equal(cloud.connected(), true);
  const scans = folderScans(fake);
  await cloud.syncNow();
  assert.equal(folderScans(fake), scans + 1);
  assert.equal(D.readConfig(b.storage).fid, older);
  // Píseň „Na obou“ se lišila na obou zařízeních → kopie; souhrn je připojený za lištou o sloučení.
  assert.equal(toasts.at(-1), 'Na Google Disku byly dvě složky Lyricon. Písně se sloučily do starší z nich a Lyricon teď používá jen ji. Nemusíš nic dělat.'
    + ' 1 píseň se změnila na dvou zařízeních – máš obě verze.');
  assert.equal(fake.songs(older).length, 5);
  assert.deepEqual(snapshot(fake, younger), youngerBefore);
  // Do hodiny bez výpisu složek, potom jednou; žádná další lišta o sloučení.
  t += LC.ghui.FOLDER_SCAN_MS - 1000;
  await cloud.syncNow();
  assert.equal(folderScans(fake), scans + 1);
  t += 1000;
  const n = toasts.filter((x) => x.startsWith(LC.ghui.UNIFIED_TEXT)).length;
  await cloud.syncNow();
  assert.equal(folderScans(fake), scans + 2);
  assert.equal(toasts.filter((x) => x.startsWith(LC.ghui.UNIFIED_TEXT)).length, n);
});

/** Výpis složek knihovny (dotaz na appProperties) v požadavku falešného Disku? */
const isFolderScan = (req) => req.method === 'GET' && (new URL(req.url).searchParams.get('q') || '').includes('appProperties has');

test('Disk, dvě složky: uložená složka ve výpisu chybí (bez appProperties) → žádné přepnutí na mladší', async () => {
  const fake = setup();
  // Uložená složka je starší, ale ve výpisu není (bez appProperties); ve výpisu je jen mladší.
  const stored = fake.addFolder({ appProperties: null });
  const younger = fake.addFolder();
  const storage = memStorage();
  const t = fake.issue();
  A.save(storage, { at: t.access_token, ae: Date.now() + t.expires_in * 1000, rt: t.refresh_token });
  D.writeConfig(storage, { p: 'gdrive', fid: stored, at: 0 });
  const clock = { t: 1000 };
  const b = device(fake, { storage, scan: scanEvery(clock, 3600000) });
  b.put(song('bbbbbbbbbb', 'Jen B'));
  const youngerBefore = snapshot(fake, younger);
  const scans = folderScans(fake);
  const r = await b.sync.run();
  assert.deepEqual([r.error, r.unified, r.recreated], [null, false, false]);
  assert.equal(folderScans(fake), scans + 1, 'výpis složek proběhl');
  assert.equal(D.readConfig(storage).fid, stored, 'zůstává uložená složka');
  assert.deepEqual(fake.songs(stored).map((f) => f.name), ['bbbbbbbbbb.lyricon']);
  assert.deepEqual(snapshot(fake, younger), youngerBefore, 'mladší složka beze změny');
});

test('Disk, dvě složky: chyba výpisu složek neshodí průchod, výpis se zkusí příště; gh-auth probublá', async () => {
  const fake = setup();
  const clock = { t: 1000 };
  const { b, older, younger } = await twoFolders(fake, { due: () => false, done: () => {} });
  assert.equal((await b.sync.run()).error, null);
  let done = 0;
  const inner = scanEvery(clock, 3600000);
  const scan = { due: inner.due, done: () => (done++, inner.done()) };
  const b2 = device(fake, { storage: b.storage, scan });
  const orig = fake.handle.bind(fake);
  let failWith = 502;
  fake.handle = (req) => {
    if (failWith && isFolderScan(req)) {
      fake.requests.push({ method: req.method, path: '', api: 'v3' });
      return { status: failWith, headers: { 'content-type': 'application/json; charset=UTF-8', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { code: failWith, message: 'x' } }) };
    }
    return orig(req);
  };
  // 502 při výpisu: průchod projde v uložené (mladší) složce, done() se nezavolá.
  const r = await b2.sync.run();
  assert.deepEqual([r.error, r.unified], [null, false]);
  assert.equal(done, 0, 'výpis se nepočítá jako proběhlý');
  assert.equal(D.readConfig(b.storage).fid, younger);
  // 401 při výpisu (i po obnově tokenu): gh-auth průchod zastaví.
  failWith = 401;
  const ra = await b2.sync.run();
  assert.equal(ra.error && ra.error.code, 'gh-auth');
  assert.equal(done, 0);
  // Další průchod výpis zkusí znovu a přejde na nejstarší.
  failWith = 0;
  const r2 = await b2.sync.run();
  assert.deepEqual([r2.error, r2.unified], [null, true]);
  assert.equal(done, 1);
  assert.equal(D.readConfig(b.storage).fid, older);
});

test('Disk, dvě složky v aplikaci (ghui): průchod s přechodem skončí chybou → lišta o sloučení až po prvním úspěšném', async () => {
  const fake = setup();
  const { b, older } = await twoFolders(fake, undefined);
  assert.equal((await b.sync.run()).error, null);
  const toasts = [];
  const googleFetch = appFetch(fake);
  const cloud = LC.ghui.create({
    storage: b.storage,
    fetch: (url, init) => (String(url).startsWith(D.API) ? fake.fetch(url, init) : googleFetch(url, init)),
    config: { google: CONFIG }, protocol: 'https:', origin: ORIGIN,
    online: () => true, getHref: () => HREF, locks: null, now: () => Date.now(),
    flush: async () => {}, localIds: () => new Set(), songCount: () => 0, requestPersist: () => {},
    toast: (x) => toasts.push(x), onSynced: () => {}, onChange: () => {}, deleteAllSongs: async () => {}, openDialog: () => {},
  });
  // Nahrávání do nejstarší složky selže (502) → průchod s přechodem skončí chybou.
  const orig = fake.handle.bind(fake);
  let fail = true;
  fake.handle = (req) => {
    if (fail && new URL(req.url).pathname.startsWith('/upload/')) {
      return { status: 502, headers: { 'content-type': 'application/json; charset=UTF-8', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { code: 502, message: 'Bad Gateway' } }) };
    }
    return orig(req);
  };
  await cloud.syncNow();
  assert.equal(D.readConfig(b.storage).fid, older, 'přechod proběhl');
  assert.equal(toasts.filter((x) => x.startsWith(LC.ghui.UNIFIED_TEXT)).length, 0, 'po chybě lišta o sloučení není');
  fail = false;
  await cloud.syncNow();
  assert.equal(toasts.filter((x) => x.startsWith(LC.ghui.UNIFIED_TEXT)).length, 1, 'lišta po prvním úspěšném průchodu');
  assert.ok(toasts.at(-1).startsWith(LC.ghui.UNIFIED_TEXT));
  await cloud.syncNow();
  assert.equal(toasts.filter((x) => x.startsWith(LC.ghui.UNIFIED_TEXT)).length, 1, 'jen jednou');
});

test('Disk odhlášení s knihovnou kapely na GitHubu: bez smazání přihlášení ke GitHubu zůstane, se smazáním písní zmizí i ono', async () => {
  for (const [del, app] of [[false, false], [true, false], [false, true], [true, true]]) {
    const fake = setup();
    const { b } = await twoFolders(fake, undefined);
    assert.equal((await b.sync.run()).error, null);
    if (app) LC.auth.saveApp(b.storage, { k: 'app', at: 'ghu_BANDAPPTOKEN0000000000000000000000', ae: Date.now() + 3600e3, rt: null, re: null, u: 'tomas-pise' });
    else LC.auth.savePat(b.storage, 'github_pat_11BANDTOKEN000000000000000000');
    assert.equal(LC.libs.add(b.storage, { name: 'Modrá louka', kind: 'github', owner: 'tomas-pise', repo: 'kapela-pisne', rid: 77, etag: null, at: 0 }).ok, true);
    const toasts = [];
    /** @type {boolean[]} */
    const wiped = [];
    const googleFetch = appFetch(fake);
    const cloud = LC.ghui.create({
      storage: b.storage,
      fetch: (url, init) => (String(url).startsWith(D.API) ? fake.fetch(url, init) : googleFetch(url, init)),
      config: { google: CONFIG }, protocol: 'https:', origin: ORIGIN,
      online: () => true, getHref: () => HREF, locks: null, now: () => Date.now(),
      flush: async () => {}, localIds: () => new Set(), songCount: () => 0, requestPersist: () => {},
      toast: (x) => toasts.push(x), onSynced: () => {}, onChange: () => {}, deleteAllSongs: async (bands) => void wiped.push(bands), openDialog: () => {},
    });
    await cloud.disconnect(del);
    assert.equal(LC.gauth.has(b.storage), false, 'přihlášení ke Googlu pryč');
    assert.equal(LC.auth.has(b.storage), !del, del ? 'se smazáním písní pryč i přihlášení ke GitHubu' : 'přihlášení ke GitHubu kapele zůstane');
    assert.deepEqual(wiped, del ? [true] : [], 'se smazáním písní i místní kopie knihoven kapel');
    // O odhlášení z GitHubu jen u přihlášení přes GitHub App, u vlastního tokenu o tokenu.
    assert.equal(toasts.at(-1), !del ? 'Odhlášeno z Google Disku.' : app ? 'Odhlášeno z Google Disku i z GitHubu.' : 'Odhlášeno z Google Disku, token GitHubu zapomenut.');
  }
});

/**
 * ghui nad dvěma složkami (B v mladší) s úpravou výsledků průchodů: `tweak.fn(res)` upraví výsledek
 * skutečné synchronizace dřív, než ho ghui uvidí. Vrátí lišty (text, akce, ms), aplikaci a úklid.
 */
async function unifiedApp(fake, tweak) {
  const { b, older } = await twoFolders(fake, undefined);
  assert.equal((await b.sync.run()).error, null);
  /** @type {{ text: string, actions: any[], ms: number | undefined }[]} */
  const toasts = [];
  /** @type {string[]} */
  const opened = [];
  const googleFetch = appFetch(fake);
  const orig = S.createSync;
  S.createSync = (env) => {
    const real = orig(env);
    return { ...real, run: async (o) => {
      const r = await real.run(o);
      return tweak.fn ? tweak.fn(r) : r;
    } };
  };
  const cloud = LC.ghui.create({
    storage: b.storage,
    fetch: (url, init) => (String(url).startsWith(D.API) ? fake.fetch(url, init) : googleFetch(url, init)),
    config: { google: CONFIG }, protocol: 'https:', origin: ORIGIN,
    online: () => true, getHref: () => HREF, locks: null, now: () => Date.now(),
    flush: async () => {}, localIds: () => new Set(), songCount: () => 0, requestPersist: () => {},
    toast: (text, actions, ms) => toasts.push({ text, actions: actions || [], ms }),
    onSynced: () => {}, onChange: () => {}, deleteAllSongs: async () => {}, openDialog: () => {},
    openSong: (id) => opened.push(id),
  });
  return { cloud, toasts, opened, older, storage: b.storage, restore: () => (S.createSync = orig) };
}

const unifiedShown = (toasts) => toasts.filter((x) => x.text.startsWith(LC.ghui.UNIFIED_TEXT)).length;

test('Disk, dvě složky v aplikaci (ghui): zadržené hromadné mazání má přednost před lištou o sloučení', async () => {
  const fake = setup();
  const tweak = { fn: (r) => ({ ...r, massDelete: 3 }) };
  const app = await unifiedApp(fake, tweak);
  try {
    await app.cloud.syncNow();
    assert.equal(D.readConfig(app.storage).fid, app.older, 'přechod proběhl');
    assert.equal(unifiedShown(app.toasts), 0, 'lišta o sloučení varování nepřebije');
    assert.match(app.toasts.at(-1).text, /^Na Google Disku chybí 3 písně\./);
    assert.deepEqual(app.toasts.at(-1).actions.map((a) => a.label), ['Smazat i tady']);
    tweak.fn = null;
    await app.cloud.syncNow();
    assert.equal(unifiedShown(app.toasts), 1, 'lišta o sloučení po průchodu bez varování');
    assert.equal(app.toasts.at(-1).text, LC.ghui.UNIFIED_TEXT);
    assert.equal(app.toasts.at(-1).ms, 10000, 'lišta o sloučení svítí 10 s');
  } finally {
    app.restore();
  }
});

test('Disk, dvě složky v aplikaci (ghui): po „Složka Lyricon chybí, vytvořila se nová“ už lišta o sloučení nepřijde', async () => {
  const fake = setup();
  // Průchod s přechodem skončí chybou (lišta o sloučení čeká), další založí novou složku.
  const tweak = { fn: (r) => ({ ...r, error: { code: 'gh-server' } }) };
  const app = await unifiedApp(fake, tweak);
  try {
    await app.cloud.syncNow();
    assert.equal(unifiedShown(app.toasts), 0);
    tweak.fn = (r) => ({ ...r, recreated: true });
    await app.cloud.syncNow();
    assert.match(app.toasts.at(-1).text, /^Složka Lyricon na Google Disku chybí\./);
    assert.equal(app.toasts.at(-1).ms, LC.ghui.NOTICE_MS);
    tweak.fn = null;
    await app.cloud.syncNow();
    await app.cloud.syncNow();
    assert.equal(unifiedShown(app.toasts), 0, 'zastaralá lišta o sloučení se neukáže');
  } finally {
    app.restore();
  }
});

test('Disk, dvě složky v aplikaci (ghui): souhrn průchodu s přechodem se připojí za lištu o sloučení, i se Zobrazit', async () => {
  const fake = setup();
  const tweak = { fn: (r) => ({ ...r, copies: [{ id: 'kopie00001', from: 'dddddddddd' }], broken: ['vadna.lyricon'] }) };
  const app = await unifiedApp(fake, tweak);
  try {
    const before = app.toasts.length;
    await app.cloud.syncNow();
    assert.equal(app.toasts.length, before + 1, 'jedna lišta');
    const last = app.toasts.at(-1);
    assert.equal(last.text, LC.ghui.UNIFIED_TEXT + ' 1 píseň se změnila na dvou zařízeních – máš obě verze. '
      + LC.ghui.brokenText(['vadna.lyricon'], 'gdrive'));
    assert.deepEqual(last.actions.map((a) => a.label), ['Zobrazit']);
    // Dlouhý souhrn svítí podle počtu slov (300 ms na slovo), ne jen NOTICE_MS.
    const words = last.text.split(/\s+/).filter(Boolean).length;
    assert.ok(words * 300 > LC.ghui.NOTICE_MS, 'souhrn je delší než 10 s čtení: ' + words + ' slov');
    assert.equal(last.ms, words * 300);
    // Zobrazit otevře kopii a žádnou další lištu nepřidá.
    last.actions[0].run();
    assert.deepEqual(app.opened, ['kopie00001']);
    assert.equal(app.toasts.length, before + 1, 'po Zobrazit pořád jen jedna lišta');
  } finally {
    app.restore();
  }
});
