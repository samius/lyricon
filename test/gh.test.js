'use strict';
// v1.1 krok 3: poskytovatel GitHub (src/gh.js) a vlastní token (src/auth.js) nad falešným GitHubem
// (test/fake-github.js) – žádný požadavek nejde ven. Tokeny, účty a repa jsou vymyšlené.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, fromText } = require('./helpers.js');
const { FakeGitHub, blobSha } = require('./fake-github.js');

const G = LC.gh;
const S = LC.sync;
const TOKEN = 'github_pat_11TOMASTESTTOKEN0000000000000000';
const RO_TOKEN = 'github_pat_11TOMASREADONLY000000000000000000';
const FULL = 'tomas-pise/lyricon-texty';
const SONG = LC.store.SONG_PREFIX;
const HREF = 'file:///home/x/lyricon/index.html';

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

function setup(opts = {}) {
  const fake = new FakeGitHub();
  fake.addRepo(FULL, opts.repo);
  fake.addToken(TOKEN, [FULL]);
  fake.addToken(RO_TOKEN, [FULL], false);
  return fake;
}

function provider(fake, opts = {}) {
  const [owner, repo] = (opts.full || FULL).split('/');
  return G.createGitHub({
    fetch: fake.fetch, auth: LC.auth.createAuth(memStorage(), opts.token || TOKEN), owner, repo,
    branch: opts.branch || '', dir: opts.dir, rid: opts.rid, etag: opts.etag, onEtag: opts.onEtag, now: () => NOW,
  });
}

/** Zavolá fn a vrátí kód SyncError (jiná výjimka shodí test). */
async function code(fn) {
  try {
    await fn();
  } catch (e) {
    assert.ok(e instanceof S.SyncError, 'vyhazuje jen SyncError: ' + e);
    assert.ok(!JSON.stringify({ m: e.message, s: e.stack, ...e }).includes('github_pat_'), 'token není v chybě');
    return e.code;
  }
  return 'bez chyby';
}

test('pole Repo: vlastník/repo, adresa z prohlížeče (i .git, lomítko, cesta navíc), git@; nesmysly ne', () => {
  for (const ok of ['tomas-pise/lyricon-texty', ' tomas-pise/lyricon-texty ', 'https://github.com/tomas-pise/lyricon-texty',
    'https://github.com/tomas-pise/lyricon-texty.git', 'github.com/tomas-pise/lyricon-texty/', 'http://www.github.com/tomas-pise/lyricon-texty/tree/main/lyricon',
    'git@github.com:tomas-pise/lyricon-texty.git', 'https://github.com/tomas-pise/lyricon-texty?tab=readme']) {
    assert.deepEqual(G.parseRepo(ok), { owner: 'tomas-pise', repo: 'lyricon-texty' }, ok);
  }
  for (const bad of ['', 'lyricon-texty', 'tomas pise/x', '-tomas/x', 'tomas/..', 'https://gitlab.com/', 'tomas/repo s mezerou', 'tomas/ř']) {
    assert.equal(G.parseRepo(bad), null, bad);
  }
});

test('složka a větev: povolené znaky, bez .. a skrytých složek; prázdná = kořen / výchozí větev', () => {
  assert.equal(G.normDir(''), '');
  assert.equal(G.normDir(' /lyricon/ '), 'lyricon');
  assert.equal(G.normDir('texty/pisne-2026'), 'texty/pisne-2026');
  for (const bad of ['a/../b', '..', '.git', 'a//b', 'písně', 'a b', 'a/.skryta']) assert.equal(G.normDir(bad), null, bad);
  assert.equal(G.normBranch(''), '');
  assert.equal(G.normBranch(' main '), 'main');
  assert.equal(G.normBranch('feature/texty'), 'feature/texty');
  for (const bad of ['a b', 'a..b', '/a', 'a/', 'a.lock', 'a~1', 'a:b', '-a', 'a\\b']) assert.equal(G.normBranch(bad), null, bad);
});

test('token: ořez, kontrola znaků (jiný znak nejde ani poslat), druh podle předpony', () => {
  assert.equal(LC.auth.clean('  ' + TOKEN + '\n'), TOKEN);
  assert.ok(LC.auth.validToken(TOKEN));
  assert.ok(!LC.auth.validToken('github_pat_ s mezerou 0000000000'));
  assert.ok(!LC.auth.validToken('krátký'));
  assert.ok(!LC.auth.validToken('github_pat_ř000000000000000000000'));
  assert.equal(LC.auth.kind(TOKEN), 'fine');
  assert.equal(LC.auth.kind('ghp_0000000000000000000000000000000000'), 'classic');
  assert.equal(LC.auth.kind('gho_0000000000000000000000000000000000'), 'other');
});

test('token jen v localStorage lyricon:gh-auth; odpojení ho smaže; bez tokenu gh-auth', async () => {
  const st = memStorage();
  assert.equal(await code(() => LC.auth.createAuth(st).token()), 'gh-auth');
  LC.auth.savePat(st, TOKEN);
  assert.ok(LC.auth.has(st));
  assert.deepEqual(JSON.parse(st.getItem('lyricon:gh-auth')), { k: 'pat', at: TOKEN });
  assert.equal(await LC.auth.createAuth(st).token(), TOKEN);
  assert.equal(await LC.auth.createAuth(st).refresh(), false);
  st.setItem('lyricon:gh-auth', '{"k":"pat","at":"nesmysl s mezerou"}');
  assert.ok(!LC.auth.has(st), 'poškozený záznam = nepřipojeno');
  LC.auth.savePat(st, TOKEN);
  LC.auth.forget(st);
  assert.equal(st.getItem('lyricon:gh-auth'), null);
});

test('nastavení lyricon:sync: zápis a čtení, poškozené = null, patch, adresa na GitHubu', () => {
  const st = memStorage();
  assert.equal(G.readConfig(st), null);
  const cfg = { p: 'github', owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon', rid: 7, etag: null, at: 0, via: 'pat' };
  G.writeConfig(st, cfg);
  // Bez txt (nastavení z kroku 3) = TXT vedle písně vypnutý (krok 4).
  assert.deepEqual(G.readConfig(st), { ...cfg, txt: 0 });
  G.writeConfig(st, { ...cfg, txt: 1 });
  assert.equal(G.readConfig(st).txt, 1);
  G.writeConfig(st, cfg);
  G.patchConfig(st, { etag: 'W/"x"', at: NOW });
  assert.equal(G.readConfig(st).etag, 'W/"x"');
  assert.ok(!st.getItem(S.CONFIG_KEY).includes('github_pat_'), 'token v nastavení není');
  for (const bad of ['nesmysl', '{"p":"github","owner":"a b","repo":"x","rid":1}', '{"p":"github","owner":"a","repo":"x","rid":1,"dir":"../x"}', '{"p":"drive"}']) {
    st.setItem(S.CONFIG_KEY, bad);
    assert.equal(G.readConfig(st), null, bad);
  }
  assert.equal(G.webUrl(cfg), 'https://github.com/tomas-pise/lyricon-texty/tree/HEAD/lyricon');
  assert.equal(G.webUrl({ ...cfg, branch: 'texty', dir: '' }), 'https://github.com/tomas-pise/lyricon-texty/tree/texty');
  assert.equal(G.webUrl({ ...cfg, dir: '' }), 'https://github.com/tomas-pise/lyricon-texty');
});

test('check: repo, README ve složce (jednou, commit „lyricon: README“), id = rid + větev + složka', async () => {
  const fake = setup();
  const p = provider(fake);
  const info = await p.check();
  assert.equal(info.private, true);
  assert.equal(typeof info.rid, 'number');
  assert.equal(fake.text(FULL, 'lyricon/README.md'), G.README_TEXT);
  assert.deepEqual(fake.commits.map((c) => c.message), ['lyricon: README']);
  await provider(fake).check();
  assert.equal(fake.commits.length, 1, 'README už je, znovu se nezakládá');
  assert.equal(p.id(), info.rid + '::lyricon');
  assert.notEqual(provider(fake, { rid: info.rid, dir: 'jinde' }).id(), p.id());
  assert.notEqual(provider(fake, { rid: info.rid, branch: 'texty' }).id(), p.id());
  // Kořen repa: README v kořeni se nepřepíše, když už tam je.
  fake.put(FULL, 'README.md', '# moje repo');
  await provider(fake, { dir: '' }).check();
  assert.equal(fake.text(FULL, 'README.md'), '# moje repo');
});

test('check: prázdné repo bez commitu, veřejné repo (info), archivované, neexistující, cizí, špatný token, bez zápisu, chybí větev', async () => {
  const fake = setup({ repo: { empty: true } });
  await provider(fake).check();
  assert.equal(fake.text(FULL, 'lyricon/README.md'), G.README_TEXT, 'Contents API zapíše první soubor i do prázdného repa');
  fake.addRepo('tomas-pise/verejne', { private: false });
  fake.addRepo('tomas-pise/stare', { archived: true });
  fake.addRepo('jana-pise/cizi');
  fake.addToken(TOKEN, [FULL, 'tomas-pise/verejne', 'tomas-pise/stare']);
  assert.equal((await provider(fake, { full: 'tomas-pise/verejne' }).inspect()).private, false);
  assert.equal(await code(() => provider(fake, { full: 'tomas-pise/stare' }).check()), 'gh-readonly');
  assert.equal(await code(() => provider(fake, { full: 'tomas-pise/neni' }).check()), 'gh-not-found');
  assert.equal(await code(() => provider(fake, { full: 'jana-pise/cizi' }).check()), 'gh-not-found', 'GitHub nerozliší chybějící a nepřístupné');
  assert.equal(await code(() => provider(fake, { token: 'github_pat_11NEPLATNY0000000000000000000' }).check()), 'gh-auth');
  fake.del(FULL, 'lyricon/README.md');
  assert.equal(await code(() => provider(fake, { token: RO_TOKEN }).check()), 'gh-forbidden');
  assert.equal(await code(() => provider(fake, { branch: 'main2' }).check()), 'gh-branch');
});

test('list: prázdná knihovna (404), soubory se sha a velikostí, ETag → 304 beze změny, fresh bez podmínky', async () => {
  const fake = setup();
  const etags = [];
  let p = provider(fake, { onEtag: (e) => etags.push(e) });
  await p.check();
  assert.deepEqual(await p.list(), { changed: true, files: [] });
  const sha = fake.put(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon', 'obsah');
  fake.put(FULL, 'lyricon/songs/podsložka/x.txt', 'x');
  const l = await p.list();
  assert.deepEqual(l, { changed: true, files: [{ name: 'aaaaaaaaaa.lyricon', rev: sha, size: 5 }] }, 'jen soubory, ne složky');
  assert.equal(etags.length, 1);
  assert.deepEqual(await p.list(), { changed: false });
  assert.equal(fake.requests.at(-1).ifNoneMatch, etags[0]);
  assert.deepEqual((await p.list({ fresh: true })).changed, true);
  assert.equal(fake.requests.at(-1).ifNoneMatch, null, 'fresh neposílá If-None-Match');
  // ETag přežije nový objekt poskytovatele (uložený v nastavení).
  p = provider(fake, { etag: etags[0] });
  assert.deepEqual(await p.list(), { changed: false });
  fake.put(FULL, 'lyricon/songs/bbbbbbbbbb.lyricon', 'další');
  assert.equal((await p.list()).files.length, 2);
});

test('list: chybí repo nebo větev → gh-not-found / gh-branch; přes 1 000 souborů → gh-too-many; složka je soubor → gh-server', async () => {
  const fake = setup();
  const p = provider(fake);
  fake.repos.delete(FULL);
  assert.equal(await code(() => p.list()), 'gh-not-found');
  setupRepo(fake);
  assert.equal(await code(() => provider(fake, { branch: 'neni' }).list()), 'gh-branch');
  fake.hooks.push(() => ({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ type: 'file', name: i + '.lyricon', sha: 'a'.repeat(40) }))) }));
  assert.equal(await code(() => p.list()), 'gh-too-many');
  fake.put(FULL, 'lyricon/songs', 'soubor místo složky');
  assert.equal(await code(() => p.list()), 'gh-server');
});

function setupRepo(fake) {
  fake.addRepo(FULL);
}

test('write / read / remove: commit na soubor, kontrola sha (409 i 422 = conflict), 404 při mazání = OK', async () => {
  const fake = setup();
  const p = provider(fake);
  const text = '{"český": "text ✓"}\n';
  const { rev } = await p.write('aaaaaaaaaa.lyricon', text, null, 'lyricon: Noční vlak');
  assert.equal(rev, blobSha(text));
  assert.equal(fake.text(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon'), text, 'UTF-8 přes Base64');
  assert.equal(fake.commits.at(-1).message, 'lyricon: Noční vlak');
  assert.equal(await p.read('aaaaaaaaaa.lyricon', rev), text);
  assert.equal(await code(() => p.write('aaaaaaaaaa.lyricon', 'x', null, 'm')), 'conflict', 'soubor už je (422)');
  assert.equal(await code(() => p.write('aaaaaaaaaa.lyricon', 'x', 'b'.repeat(40), 'm')), 'conflict', 'jiné sha (409)');
  const { rev: rev2 } = await p.write('aaaaaaaaaa.lyricon', 'v2', rev, 'm');
  assert.equal(await p.read('aaaaaaaaaa.lyricon', rev), text, 'stará verze jde přečíst podle sha');
  assert.equal(await code(() => p.remove('aaaaaaaaaa.lyricon', rev, 'm')), 'conflict');
  await p.remove('aaaaaaaaaa.lyricon', rev2, 'lyricon: smazáno – Noční vlak');
  assert.equal(fake.text(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon'), undefined);
  await p.remove('aaaaaaaaaa.lyricon', rev2, 'm');
  assert.equal(await code(() => p.write('../x', 'x', null, 'm')), 'gh-server', 'jméno souboru nesmí ven ze složky');
  assert.equal(await code(() => p.read('aaaaaaaaaa.lyricon', '../../x')), 'gh-server');
  // Jiná větev: zápis jde do ní.
  fake.repos.get(FULL).branches.set('texty', new Map());
  await provider(fake, { branch: 'texty' }).write('bbbbbbbbbb.lyricon', 'b', null, 'm');
  assert.equal(fake.text(FULL, 'lyricon/songs/bbbbbbbbbb.lyricon', 'texty'), 'b');
  assert.equal(fake.text(FULL, 'lyricon/songs/bbbbbbbbbb.lyricon'), undefined);
});

test('chyby: síť (TypeError) = gh-offline, rate limit s časem dalšího pokusu, 5xx = gh-server, archivace při zápisu = gh-readonly', async () => {
  const fake = setup();
  const p = provider(fake);
  fake.offline = true;
  assert.equal(await code(() => p.list()), 'gh-offline');
  fake.offline = false;
  fake.rateLimited = 1;
  let err;
  try {
    await p.list();
  } catch (e) {
    err = e;
  }
  assert.equal(err.code, 'gh-rate');
  assert.ok(err.retryAt > Date.now());
  fake.hooks.push(() => ({ status: 429, headers: { 'retry-after': '30' }, body: '' }));
  try {
    await p.list();
  } catch (e) {
    err = e;
  }
  assert.equal(err.code, 'gh-rate');
  assert.equal(err.retryAt, NOW + 30000);
  fake.failing = 1;
  assert.equal(await code(() => p.list()), 'gh-server');
  fake.hooks.push(() => ({ status: 200, headers: {}, body: 'není json' }));
  assert.equal(await code(() => p.list()), 'gh-server');
  fake.repos.get(FULL).archived = true;
  assert.equal(await code(() => p.write('aaaaaaaaaa.lyricon', 'x', null, 'm')), 'gh-readonly');
  fake.hooks.push(() => ({ status: 403, headers: {}, body: '{"message":"Resource not accessible by personal access token"}' }));
  assert.equal(await code(() => p.list()), 'gh-forbidden');
});

test('každý request: cache no-store, token jen v hlavičce Authorization (nikdy v adrese), verze API', async () => {
  const fake = setup();
  const p = provider(fake);
  await p.check();
  await p.write('aaaaaaaaaa.lyricon', 'x', null, 'm');
  await p.list();
  for (const init of fake.inits) {
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.headers.Authorization, 'Bearer ' + TOKEN);
    assert.equal(init.headers['X-GitHub-Api-Version'], '2022-11-28');
  }
  for (const r of fake.requests) assert.ok(!r.url.includes('github_pat_'), r.url);
  for (const c of fake.commits) assert.ok(!c.message.includes('github_pat_'));
});

// --- synchronizace nad GitHubem ------------------------------------------------------------

function device(fake, rid) {
  const storage = memStorage();
  const [owner, repo] = FULL.split('/');
  const gh = G.createGitHub({ fetch: fake.fetch, auth: LC.auth.createAuth(storage, TOKEN), owner, repo, rid, etag: null, now: () => NOW });
  const sync = S.createSync({ storage, provider: gh, getHref: () => HREF, now: () => NOW });
  return {
    storage, sync,
    put(s) {
      storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
    },
    async get(id) {
      const url = storage.getItem(SONG + id);
      return url === null ? null : (await LC.codec.decode(url)).song;
    },
  };
}

test('synchronizace přes falešný GitHub: dvě zařízení, 304 bez čtení, souběh = kopie, smazání se rozšíří', async () => {
  const fake = setup();
  const info = await provider(fake).check();
  const a = device(fake, info.rid);
  const b = device(fake, info.rid);
  // Vzkaz „základ“: souběžné úpravy ho přepíšou, takže nejdou sloučit (kopie).
  const s = { ...LC.ops.apply(fromText('Na nádraží svítí lampa\nvlak už dávno odjel', 'Noční vlak').song, { type: 'setSongNote', n: 'základ' }, { now: NOW }).song, id: 'aaaaaaaaaa' };
  a.put(s);
  const r1 = await a.sync.run();
  assert.equal(r1.error, null);
  assert.deepEqual(r1.uploaded, ['aaaaaaaaaa']);
  assert.equal(fake.commits.at(-1).message, 'lyricon: Noční vlak');
  const r2 = await b.sync.run();
  assert.deepEqual(r2.downloaded, ['aaaaaaaaaa']);
  assert.equal((await b.get('aaaaaaaaaa')).t, 'Noční vlak');
  const before = fake.requests.length;
  const r3 = await b.sync.run();
  assert.equal(r3.unchanged, true);
  assert.equal(fake.requests.length, before + 1, 'beze změny = jeden podmíněný request');
  // Souběžná úprava na obou zařízeních.
  const edit = (x, n) => ({ ...LC.ops.apply(x, { type: 'setSongNote', n }, { now: NOW }).song, u: x.u + 1000 });
  a.put(edit(s, 'z A'));
  b.put(edit(s, 'z B'));
  assert.deepEqual((await a.sync.run()).uploaded, ['aaaaaaaaaa']);
  const rb = await b.sync.run();
  assert.equal(rb.error, null);
  assert.equal(rb.copies.length, 1);
  assert.equal((await b.get('aaaaaaaaaa')).n, 'z A', 'verze z GitHubu pod původním id');
  assert.equal((await b.get(rb.copies[0].id)).n, 'z B', 'místní jako kopie, nic neztraceno');
  assert.ok(fake.text(FULL, 'lyricon/songs/' + rb.copies[0].id + '.lyricon'), 'kopie je i v GitHubu');
  // Smazání na A se rozšíří na B.
  a.storage.removeItem(SONG + 'aaaaaaaaaa');
  a.sync.markDeleted('aaaaaaaaaa', 'Noční vlak');
  assert.deepEqual((await a.sync.run()).deletedRemote, ['aaaaaaaaaa']);
  assert.equal(fake.commits.at(-1).message, 'lyricon: smazáno – Noční vlak');
  assert.deepEqual((await b.sync.run()).deletedLocal, ['aaaaaaaaaa']);
  // Výpadek sítě: chyba gh-offline, nic se neztratí, po připojení se dorovná.
  b.put(edit({ ...s, id: 'cccccccccc' }, 'offline'));
  fake.offline = true;
  assert.equal((await b.sync.run()).error.code, 'gh-offline');
  fake.offline = false;
  assert.deepEqual((await b.sync.run()).uploaded, ['cccccccccc']);
});

test('synchronizace přes falešný GitHub: souběžné přídavky se sloučí (stará verze z blobu podle sha), další průchody nic nezapíšou', async () => {
  const fake = setup();
  const info = await provider(fake).check();
  const a = device(fake, info.rid);
  const b = device(fake, info.rid);
  const { song: s0, lines } = fromText('Na nádraží svítí lampa\nvlak už dávno odjel', 'Noční vlak');
  const s = { ...s0, id: 'aaaaaaaaaa' };
  a.put(s);
  assert.equal((await a.sync.run()).error, null);
  assert.deepEqual((await b.sync.run()).downloaded, ['aaaaaaaaaa']);
  const op = (x, o) => ({ ...LC.ops.apply(x, o, { now: NOW }).song, u: x.u + 1000 });
  a.put(op(s, { type: 'addVariant', line: lines[0], x: 'z A' }));
  b.put(op(s, { type: 'addVariant', line: lines[1], x: 'z B' }));
  assert.deepEqual((await a.sync.run()).uploaded, ['aaaaaaaaaa']);
  const commits = fake.commits.length;
  const rb = await b.sync.run();
  assert.equal(rb.error, null);
  assert.deepEqual(rb.copies, []);
  assert.deepEqual(rb.joined, ['aaaaaaaaaa']);
  assert.deepEqual(rb.uploaded, ['aaaaaaaaaa']);
  assert.equal(fake.commits.length, commits + 1, 'jeden commit se sloučenou verzí');
  assert.ok(fake.requests.some((r) => r.url.includes('/git/blobs/')), 'stará verze čtená jako blob');
  const ra = await a.sync.run();
  assert.deepEqual(ra.downloaded, ['aaaaaaaaaa']);
  const texts = (x) => Object.values(x.a).map((v) => v.x).sort();
  const sa = await a.get('aaaaaaaaaa');
  const sb = await b.get('aaaaaaaaaa');
  assert.deepEqual(texts(sa), texts(sb));
  assert.ok(texts(sa).includes('z A') && texts(sa).includes('z B'));
  const n = fake.commits.length;
  for (const d of [a, b, a]) assert.deepEqual((await d.sync.run()).uploaded, []);
  assert.equal(fake.commits.length, n, 'žádné další zápisy');
});

test('vlastní zápis zahodí ETag výpisu: smazání jinde, které vrátí složku do stavu výpisu (ABA), se promítne', async () => {
  const fake = setup();
  const info = await provider(fake).check();
  const b = device(fake, info.rid);
  b.put({ ...fromText('Ráno je chladné', 'Ráno').song, id: 'bbbbbbbbbb' });
  assert.deepEqual((await b.sync.run()).uploaded, ['bbbbbbbbbb']);
  const a = device(fake, info.rid);
  // Výpis L0 (jen B) uloží ETag, pak průchod nahraje X → složka už stavu L0 neodpovídá.
  const x = { ...fromText('Na nádraží svítí lampa', 'Noční vlak').song, id: 'aaaaaaaaaa' };
  a.put(x);
  const r1 = await a.sync.run();
  assert.equal(r1.error, null);
  assert.deepEqual(r1.uploaded, ['aaaaaaaaaa']);
  assert.deepEqual(r1.downloaded, ['bbbbbbbbbb']);
  // Někdo X na GitHubu smaže: složka má zase přesně obsah L0 (stejný ETag).
  fake.del(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon');
  const r2 = await a.sync.run();
  assert.equal(r2.error, null);
  assert.notEqual(r2.unchanged, true, 'po vlastním zápisu ne „beze změny“');
  assert.deepEqual(r2.deletedLocal, ['aaaaaaaaaa']);
  assert.equal(await a.get('aaaaaaaaaa'), null, 'X je smazaná i lokálně');
  assert.ok(await a.get('bbbbbbbbbb'));
});

test('vlastní smazání zahodí ETag výpisu: soubor vrácený jinde se stejným obsahem (revert) se znovu stáhne', async () => {
  const fake = setup();
  const info = await provider(fake).check();
  const a = device(fake, info.rid);
  const x = { ...fromText('Na nádraží svítí lampa', 'Noční vlak').song, id: 'aaaaaaaaaa' };
  a.put(x);
  assert.deepEqual((await a.sync.run()).uploaded, ['aaaaaaaaaa']);
  // Plný výpis po zápisu uloží ETag složky s X.
  assert.equal((await a.sync.run()).error, null);
  assert.equal((await a.sync.run()).unchanged, true);
  const path = 'lyricon/songs/aaaaaaaaaa.lyricon';
  const text = fake.text(FULL, path);
  a.storage.removeItem(SONG + 'aaaaaaaaaa');
  a.sync.markDeleted('aaaaaaaaaa', 'Noční vlak');
  assert.deepEqual((await a.sync.run()).deletedRemote, ['aaaaaaaaaa']);
  // Někdo smazání na GitHubu vrátí: složka má zase obsah z doby uloženého ETagu.
  fake.put(FULL, path, text);
  const r = await a.sync.run();
  assert.equal(r.error, null);
  assert.notEqual(r.unchanged, true, 'po vlastním smazání ne „beze změny“');
  assert.deepEqual(r.downloaded, ['aaaaaaaaaa']);
  assert.equal((await a.get('aaaaaaaaaa')).t, 'Noční vlak');
});

test('smazání už smazaného souboru (404) zahodí ETag výpisu: soubor vrácený jinde se ukáže ve výpisu', async () => {
  const fake = setup();
  await provider(fake).check();
  const path = 'lyricon/songs/aaaaaaaaaa.lyricon';
  const sha = fake.put(FULL, path, 'x');
  const etags = [];
  const p = provider(fake, { onEtag: (e) => etags.push(e) });
  assert.equal((await p.list()).files.length, 1);
  fake.del(FULL, path);
  await p.remove('aaaaaaaaaa.lyricon', sha, 'm');
  assert.equal(etags.at(-1), null, 'ETag zahozen i u 404');
  fake.put(FULL, path, 'x');
  const l = await p.list();
  assert.equal(l.changed, true, 'výpis bez podmínky, ne 304');
  assert.equal(l.files.length, 1);
});

test('env.etag jako funkce: ETag se čte při každém výpisu (jiná karta ho zahodila → bez podmínky)', async () => {
  const fake = setup();
  await provider(fake).check();
  fake.put(FULL, 'lyricon/songs/aaaaaaaaaa.lyricon', 'x');
  let stored = null;
  const p = provider(fake, { etag: () => stored, onEtag: (e) => (stored = e) });
  assert.equal((await p.list()).changed, true);
  assert.ok(stored);
  assert.equal((await p.list()).changed, false, 'uložený ETag → 304');
  stored = null; // jiná karta zapisovala
  assert.equal((await p.list()).changed, true);
  assert.equal(fake.requests.at(-1).ifNoneMatch ?? null, null);
});

test('bez vlastního zápisu se 304 dál využije: žádný výpis navíc', async () => {
  const fake = setup();
  const info = await provider(fake).check();
  const b = device(fake, info.rid);
  b.put({ ...fromText('Ráno je chladné', 'Ráno').song, id: 'bbbbbbbbbb' });
  assert.deepEqual((await b.sync.run()).uploaded, ['bbbbbbbbbb']);
  const a = device(fake, info.rid);
  const r1 = await a.sync.run();
  assert.deepEqual(r1.downloaded, ['bbbbbbbbbb']);
  assert.deepEqual(r1.uploaded, []);
  const before = fake.requests.length;
  const r2 = await a.sync.run();
  assert.equal(r2.unchanged, true);
  assert.equal(fake.requests.length, before + 1, 'jeden podmíněný výpis');
  assert.ok(fake.requests.at(-1).ifNoneMatch, 'výpis s If-None-Match');
});

test('token jen pro čtení: s README ve složce připojení projde (permissions.push = práva uživatele), první zápis = gh-forbidden', async () => {
  const fake = setup();
  await provider(fake).check();
  const ro = provider(fake, { token: RO_TOKEN });
  await ro.check();
  assert.equal(await code(() => ro.write('aaaaaaaaaa.lyricon', 'x', null, 'm')), 'gh-forbidden');
});
