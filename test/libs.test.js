'use strict';
// Knihovny kapel krok A (tech kapela-repo kap. 2, 3, 6): jmenné prostory synchronizace, výběr členů,
// duplicitní soubor, přesun a kopie mezi knihovnami (smazání ve zdroji až po zápisu do cíle,
// vrácení), odpojení knihovny, úklid při startu a přemapování pořadí štítků. Dvě knihovny v jednom
// prohlížeči nad falešným poskytovatelem (test/fake-provider.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, fromText, run } = require('./helpers.js');
const { FakeRepo } = require('./fake-provider.js');

const S = LC.sync;
const B = LC.libs;
const SONG = LC.store.SONG_PREFIX;
const HREF = 'file:///home/x/lyricon/index.html';
const BAND = 'g4242';
const BAND2 = 'dAbC-12_x';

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

function song(id, t = 'Píseň ' + id, text = 'první řádek\ndruhý řádek') {
  return { ...fromText(text, t).song, id };
}

function edit(s, n) {
  return { ...run(s, { type: 'setSongNote', n }).song, u: s.u + 1000 };
}

function seq(start = 1) {
  let i = start;
  return () => ((i++ * 0.6180339887498949) % 1);
}

const APP_LOGIN = { k: 'app', at: 'ghu_LIBSTESTTOKEN00000000000000000000', ae: NOW + 3600e3, rt: null, re: null, u: 'tomas' };
const MINE_CFG = JSON.stringify({ p: 'github', owner: 'tomas', repo: 'moje', branch: '', dir: 'lyricon', rid: 1, etag: null, at: 0, via: 'app' });

/**
 * Prohlížeč s Mými písněmi (repo mine, nastavení `lyricon:sync`) a knihovnou kapely L (repo band).
 * @param {{ mine?: FakeRepo | null, bands?: Record<string, FakeRepo>, storage?: any, login?: boolean }} o
 */
function browser(o = {}) {
  const storage = o.storage || memStorage();
  // Přihlášení přes GitHub App: kapely smí synchronizovat (LC.libs.syncable).
  if (!o.storage && o.login !== false) LC.auth.saveApp(storage, APP_LOGIN);
  const syncs = {};
  const mk = (L, repo) =>
    S.createSync({ storage, provider: repo.provider(), getHref: () => HREF + '#x', now: () => NOW, rng: seq(L.length + 7), ...(L ? { connected: () => B.syncable(storage, L) } : {}), ...B.syncEnv(storage, L) });
  if (o.mine) {
    if (!o.storage) storage.setItem(S.CONFIG_KEY, MINE_CFG);
    syncs[''] = mk('', o.mine);
  }
  for (const [L, repo] of Object.entries(o.bands || {})) {
    if (!B.get(storage, L)) {
      const r = L[0] === 'g' ? B.add(storage, { kind: 'github', owner: 'kapela', repo: 'r' + L, rid: Number(L.slice(1)), name: '' }) : B.add(storage, { kind: 'gdrive', fid: L.slice(1), name: 'Složka' });
      assert.ok(r.ok, JSON.stringify(r));
    }
    syncs[L] = mk(L, repo);
  }
  return {
    storage,
    syncs,
    mk,
    put(s, L = '') {
      B.setIn(storage, s.id, L);
      storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
    },
    async get(id) {
      const url = storage.getItem(SONG + id);
      return url === null ? null : (await LC.codec.decode(url)).song;
    },
    rec(L, id) {
      return S.parseRecord(storage.getItem(S.recKey(L, id)));
    },
    async runAll() {
      const out = {};
      for (const L of Object.keys(syncs)) {
        out[L] = await syncs[L].run();
        assert.equal(out[L].error, null, L + ': ' + (out[L].error && out[L].error.code + ' ' + (out[L].error.cause && out[L].error.cause.stack)));
      }
      return out;
    },
    transfer(id, to, move) {
      return B.transfer(storage, { id, to, move, getHref: () => HREF + '#x' });
    },
  };
}

function remoteIds(repo) {
  return [...repo.files.keys()].map(S.idOf).filter(Boolean).sort();
}

function put(repo, s) {
  return repo.put(S.fileName(s.id), S.fileText(s));
}

// --- jmenné prostory ---------------------------------------------------------------

test('keysFor: Moje písně = dnešní klíče, kapela lyricon:sync@L…, neplatný jmenný prostor = výjimka', () => {
  assert.deepEqual(S.keysFor(''), { config: 'lyricon:sync', rec: 'lyricon:sync:', of: 'lyricon:sync-of', dirty: 'lyricon:sync-dirty', broken: 'lyricon:sync-broken', lock: 'lyricon-sync' });
  assert.deepEqual(S.keysFor(BAND), { config: 'lyricon:sync@g4242', rec: 'lyricon:sync@g4242:', of: 'lyricon:sync@g4242/of', dirty: 'lyricon:sync@g4242/dirty', broken: 'lyricon:sync@g4242/broken', lock: 'lyricon-sync@g4242' });
  assert.equal(S.recKey(BAND2, 'aaaaaaaaaa'), 'lyricon:sync@dAbC-12_x:aaaaaaaaaa');
  for (const bad of ['x1', 'g', 'gabc', 'd', 'd a', 'g1:2', '@']) assert.throws(() => S.keysFor(bad), bad);
});

test('forget Mých písní nesmaže klíče kapel a forget kapely nesmaže Moje písně ani jinou kapelu (i s „-“ v id složky)', () => {
  const st = memStorage();
  const keys = [
    'lyricon:sync', 'lyricon:sync:aaaaaaaaaa', 'lyricon:sync-of', 'lyricon:sync-dirty', 'lyricon:sync-broken',
    'lyricon:sync@g4242:aaaaaaaaaa', 'lyricon:sync@g4242/of', 'lyricon:sync@g4242/dirty',
    'lyricon:sync@dAbC:bbbbbbbbbb', 'lyricon:sync@dAbC/of', 'lyricon:sync@dAbC-12_x:cccccccccc', 'lyricon:sync@dAbC-12_x/of',
  ];
  for (const k of keys) st.setItem(k, '{"r":"x"}');
  S.forget(st, 'dAbC');
  assert.deepEqual([...st.map.keys()], keys.filter((k) => !k.startsWith('lyricon:sync@dAbC:') && k !== 'lyricon:sync@dAbC/of'));
  S.forget(st);
  assert.deepEqual([...st.map.keys()], ['lyricon:sync@g4242:aaaaaaaaaa', 'lyricon:sync@g4242/of', 'lyricon:sync@g4242/dirty', 'lyricon:sync@dAbC-12_x:cccccccccc', 'lyricon:sync@dAbC-12_x/of']);
  S.forget(st, BAND);
  assert.deepEqual([...st.map.keys()], ['lyricon:sync@dAbC-12_x:cccccccccc', 'lyricon:sync@dAbC-12_x/of']);
});

test('klíče kapely jsou jednoznačné i pro složku Disku končící na „-of“: nsOfKey, forget a úklid', async () => {
  const X = 'dSlozka', XOF = 'dSlozka-of';
  assert.equal(S.keysFor(XOF).config, 'lyricon:sync@dSlozka-of');
  assert.equal(S.keysFor(X).of, 'lyricon:sync@dSlozka/of');
  assert.notEqual(S.keysFor(XOF).config, S.keysFor(X).of);
  const cases = {
    'lyricon:sync@dSlozka-of': XOF, 'lyricon:sync@dSlozka/of': X, 'lyricon:sync@dSlozka-of/of': XOF,
    'lyricon:sync@dSlozka-of:aaaaaaaaaa': XOF, 'lyricon:sync@dSlozka/dirty': X, 'lyricon:sync@g1/broken': 'g1',
    'lyricon:sync': null, 'lyricon:sync:aaaaaaaaaa': null, 'lyricon:sync-of': null, 'lyricon:sync@x1': null,
    'lyricon:sync@g1/jine': null, 'lyricon:sync@g1:a/b': null, 'lyricon:sync@g1:a:b': null, 'lyricon:sync@': null,
  };
  for (const [k, ns] of Object.entries(cases)) assert.equal(S.nsOfKey(k), ns, k);
  // Úklid: připojená je jen složka „…-of“, klíče neznámé „dSlozka“ pryč, klíče „dSlozka-of“ zůstanou.
  const st = memStorage();
  assert.ok(B.add(st, { kind: 'gdrive', fid: 'Slozka-of', name: 'Kapela' }).ok);
  const keep = [S.keysFor(XOF).config, S.keysFor(XOF).of, S.recKey(XOF, 'aaaaaaaaaa')];
  for (const k of [...keep, S.keysFor(X).config, S.keysFor(X).of, S.keysFor(X).dirty, S.recKey(X, 'bbbbbbbbbb')]) st.setItem(k, '{"r":"1"}');
  B.prune(st);
  assert.deepEqual([...st.map.keys()].filter((k) => k.startsWith('lyricon:sync')).sort(), keep.sort());
  S.forget(st, XOF);
  assert.deepEqual([...st.map.keys()].filter((k) => k.startsWith('lyricon:sync')), []);
});

test('recordedIn a parseMove', () => {
  const st = memStorage();
  st.setItem('lyricon:sync:aaaaaaaaaa', '{"r":"1"}');
  st.setItem('lyricon:sync@g4242:aaaaaaaaaa', '{"r":"1"}');
  st.setItem('lyricon:sync@g4242:aaaaaaaaaab', '{"r":"1"}');
  st.setItem('lyricon:song:aaaaaaaaaa', 'x');
  assert.deepEqual(S.recordedIn(st, 'aaaaaaaaaa').sort(), ['', 'g4242']);
  assert.deepEqual(S.parseMove('bbbbbbbbbb@g4242'), { id: 'bbbbbbbbbb', to: 'g4242' });
  assert.deepEqual(S.parseMove('bbbbbbbbbb@'), { id: 'bbbbbbbbbb', to: '' });
  assert.equal(S.parseMove('bbbbbbbbbb@x1'), null);
  assert.equal(S.parseMove('BB@g1'), null);
  assert.deepEqual(S.parseRecord('{"r":"1","d":1,"m":"bbbbbbbbbb@g4242"}'), { r: '1', d: 1, m: 'bbbbbbbbbb@g4242' });
  assert.deepEqual(S.parseRecord('{"r":"1","m":"bbbbbbbbbb@g4242"}'), { r: '1' }, 'm jen u čekajícího smazání');
});

// --- dvě knihovny v jednom prohlížeči ------------------------------------------------

test('dvě knihovny: každá synchronizuje jen své písně do svého úložiště, se svými klíči', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb'), BAND);
  const r = await a.runAll();
  assert.deepEqual(r[''].uploaded, ['aaaaaaaaaa']);
  assert.deepEqual(r[BAND].uploaded, ['bbbbbbbbbb']);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), ['bbbbbbbbbb']);
  assert.ok(a.rec('', 'aaaaaaaaaa') && !a.rec(BAND, 'aaaaaaaaaa'));
  assert.ok(a.rec(BAND, 'bbbbbbbbbb') && !a.rec('', 'bbbbbbbbbb'));
  assert.equal(a.storage.getItem('lyricon:sync-of'), 'fake:repo-1');
  assert.equal(a.storage.getItem('lyricon:sync@g4242/of'), 'fake:repo-1');
  assert.equal(await a.syncs[''].pending(), 0);
  assert.equal(await a.syncs[BAND].pending(), 0);
  // Úprava v kapele = čekající jen v kapele.
  a.put(edit(await a.get('bbbbbbbbbb'), 'nové'), BAND);
  assert.equal(await a.syncs[''].pending(), 0);
  assert.equal(await a.syncs[BAND].pending(), 1);
  // Úprava jiného zařízení v kapele se stáhne jen do kapely.
  put(band, edit(song('cccccccccc'), 'od B'));
  const r2 = await a.runAll();
  assert.deepEqual(r2[''].downloaded, []);
  assert.deepEqual(r2[BAND].downloaded, ['cccccccccc']);
  assert.equal(B.libOf(a.storage, 'cccccccccc'), BAND);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
});

test('nová píseň kapely ze druhého zařízení: in se zapíše před klíčem písně', async () => {
  const band = new FakeRepo();
  put(band, song('cccccccccc'));
  const st = memStorage();
  const order = [];
  const spy = { ...st, get length() { return st.length; }, setItem: (k, v) => { order.push(k); st.setItem(k, v); } };
  const sync = S.createSync({ storage: spy, provider: band.provider(), getHref: () => HREF, now: () => NOW, ns: BAND, member: B.member(spy, BAND) });
  const r = await sync.run();
  assert.equal(r.error, null);
  assert.ok(order.indexOf('lyricon:in:cccccccccc') >= 0 && order.indexOf('lyricon:in:cccccccccc') < order.indexOf(SONG + 'cccccccccc'));
});

test('soubor, jehož id je místně v jiné knihovně: nestahuje se, hlásí se duplicate, průchod není nedokončený', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  const s = song('aaaaaaaaaa');
  a.put(s);
  await a.runAll();
  // Někdo ručně zkopíroval soubor z Mých písní do repa kapely.
  put(band, edit(s, 'v kapele'));
  const r = await a.runAll();
  assert.deepEqual(r[BAND].duplicate, ['aaaaaaaaaa']);
  assert.deepEqual(r[BAND].downloaded, []);
  assert.equal(B.libOf(a.storage, 'aaaaaaaaaa'), '');
  assert.equal((await a.get('aaaaaaaaaa')).n, undefined, 'místní píseň beze změny');
  assert.equal(a.storage.getItem('lyricon:sync@g4242/dirty'), null);
  assert.ok(!a.rec(BAND, 'aaaaaaaaaa'));
  // Píseň zmizí místně (smazaná mimo synchronizaci), záznam Mých písní zůstal: pořád duplicate.
  a.storage.removeItem(SONG + 'aaaaaaaaaa');
  put(band, song('ffffffffff'));
  const r2 = await a.syncs[BAND].run();
  assert.deepEqual(r2.duplicate, ['aaaaaaaaaa']);
  assert.equal(a.storage.getItem('lyricon:in:aaaaaaaaaa'), null);
});

test('Moje písně s písněmi kapely v úložišti: bez výběru členů jako dřív, s ním píseň kapely nikdy neodešle', async () => {
  const mine = new FakeRepo();
  const a = browser({ mine });
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb'), BAND);
  const r = await a.runAll();
  assert.deepEqual(r[''].uploaded, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.equal(await a.syncs[''].pending(), 0);
  // Bez member (dnešní aplikace bez knihoven) se chová přesně jako dřív: všechno.
  const st2 = memStorage();
  const old = S.createSync({ storage: st2, provider: new FakeRepo().provider(), getHref: () => HREF, now: () => NOW });
  st2.setItem(SONG + 'aaaaaaaaaa', LC.codec.withFragment(HREF, LC.codec.encodeSync(song('aaaaaaaaaa'))));
  assert.deepEqual((await old.run()).uploaded, ['aaaaaaaaaa']);
});

test('ukázka se z kapely odešle (ukázka a kopie z odkazu jen v Mých písních), kopie ze souběhu zůstane v kapele', async () => {
  const band = new FakeRepo();
  const a = browser({ bands: { [BAND]: band } });
  a.put({ ...LC.demo.create({ now: NOW }), id: 'dddddddddd' }, BAND);
  const r = await a.runAll();
  assert.deepEqual(r[BAND].uploaded, ['dddddddddd']);
  assert.equal(r[BAND].demo, 0);
  // Souběh, který nejde sloučit: kopie dědí knihovnu.
  const s = run(song('eeeeeeeeee'), { type: 'setSongNote', n: 'základ' }).song;
  a.put(s, BAND);
  await a.runAll();
  put(band, edit(s, 'jinde'));
  a.put(edit(s, 'tady'), BAND);
  const r2 = await a.runAll();
  assert.equal(r2[BAND].copies.length, 1);
  assert.equal(B.libOf(a.storage, r2[BAND].copies[0].id), BAND);
  assert.ok(remoteIds(band).includes(r2[BAND].copies[0].id));
});

// --- přesun a kopie ----------------------------------------------------------------

test('kopie do kapely: nové id, o = původní, bez ui/f, zdroj beze změny, odešle ji kapela', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put({ ...song('aaaaaaaaaa'), ui: { w: 'r' }, f: 1 });
  await a.runAll();
  const t = await a.transfer('aaaaaaaaaa', BAND, false);
  assert.ok(t.ok);
  const c = await a.get(t.id);
  assert.equal(c.o, 'aaaaaaaaaa');
  assert.equal(c.t, 'Píseň aaaaaaaaaa', 'stejný název, bez „(kopie)“');
  assert.equal(c.ui, undefined);
  assert.equal(c.f, undefined);
  assert.equal(B.libOf(a.storage, t.id), BAND);
  assert.ok(await a.get('aaaaaaaaaa'));
  const r = await a.runAll();
  assert.deepEqual(r[BAND].uploaded, [t.id]);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), [t.id]);
  // Vrátit kopii po odeslání = smazat ji v kapele.
  assert.ok(B.undo(a.storage, t.undo));
  assert.equal(await a.get(t.id), null);
  await a.runAll();
  assert.deepEqual(remoteIds(band), []);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
});

test('přesun Moje → kapela: zápis do cíle před smazáním ve zdroji, last a pořadí štítku na nové id', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  const s = { ...song('aaaaaaaaaa'), ui: { w: 'r' } };
  a.put(s);
  await a.runAll();
  const url = a.storage.getItem(SONG + 'aaaaaaaaaa');
  a.storage.setItem(LC.store.LAST_KEY, url);
  a.storage.setItem(LC.songbook.KEY, JSON.stringify({ zkouska: { o: ['bbbbbbbbbb', 'aaaaaaaaaa'], x: ['aaaaaaaaaa'], u: 5 } }));
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  assert.ok(t.ok);
  assert.equal(await a.get('aaaaaaaaaa'), null);
  assert.equal(a.storage.getItem('lyricon:in:aaaaaaaaaa'), null);
  assert.equal((await a.get(t.id)).ui.w, 'r', 'přesunutá píseň si nechá pohled');
  assert.equal(a.storage.getItem(LC.store.LAST_KEY), t.url);
  assert.deepEqual(JSON.parse(a.storage.getItem(LC.songbook.KEY)), { zkouska: { o: ['bbbbbbbbbb', t.id], x: [t.id], u: 5 } });
  const rec = a.rec('', 'aaaaaaaaaa');
  assert.equal(rec.d, 1);
  assert.equal(rec.m, t.id + '@' + BAND);
  assert.equal(await a.syncs[''].pending(), 1);
  // Nejdřív průchod Mých písní: smazání čeká na zápis do kapely.
  const r1 = await a.syncs[''].run();
  assert.deepEqual(r1.moving, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.equal(a.storage.getItem('lyricon:sync-dirty'), null, 'čekání není nedokončený průchod');
  // Beze změny v repu: rozhoduje se podle záznamů, pořád čeká.
  assert.deepEqual((await a.syncs[''].run()).moving, ['aaaaaaaaaa']);
  const r2 = await a.syncs[BAND].run();
  assert.deepEqual(r2.uploaded, [t.id]);
  const r3 = await a.syncs[''].run();
  assert.deepEqual(r3.deletedRemote, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(mine), []);
  assert.deepEqual(remoteIds(band), [t.id]);
  assert.equal(a.rec('', 'aaaaaaaaaa'), null);
  assert.deepEqual(band.log.map((x) => x.op), ['write']);
  assert.deepEqual(mine.log.map((x) => x.op), ['write', 'remove']);
});

test('přesun z kapely do Mých písní bez úložiště: smazání v kapele hned, kapela ho nemusí čekat', async () => {
  const band = new FakeRepo();
  const a = browser({ bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'), BAND);
  await a.runAll();
  const t = await a.transfer('aaaaaaaaaa', '', true);
  assert.ok(t.ok);
  assert.equal(B.libOf(a.storage, t.id), '');
  assert.equal(a.storage.getItem('lyricon:in:' + t.id), null);
  const r = await a.runAll();
  assert.deepEqual(r[BAND].deletedRemote, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), []);
});

test('přesun: zápis do cíle selže (403) → zdroj se nesmaže, Vrátit vrátí píseň pod původním id', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'));
  await a.runAll();
  a.storage.setItem(LC.store.LAST_KEY, a.storage.getItem(SONG + 'aaaaaaaaaa'));
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  band.before('write', () => {
    throw new S.SyncError('gh-forbidden', { status: 403 });
  });
  const rb = await a.syncs[BAND].run();
  assert.equal(rb.error.code, 'gh-forbidden');
  assert.deepEqual((await a.syncs[''].run()).moving, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), []);
  assert.equal(await a.syncs[BAND].pending(), 1);
  assert.ok(B.undo(a.storage, t.undo));
  assert.equal(await a.get(t.id), null);
  assert.ok(await a.get('aaaaaaaaaa'));
  assert.equal(a.storage.getItem(LC.store.LAST_KEY), t.undo.oldUrl);
  assert.deepEqual(a.rec('', 'aaaaaaaaaa').d, undefined);
  const r = await a.runAll();
  assert.deepEqual(r[''].uploaded, []);
  assert.deepEqual(r[''].downloaded, []);
  assert.deepEqual(r[BAND].uploaded, []);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), []);
  assert.equal(await a.syncs[''].pending(), 0);
});

test('přesun vrácený po dokončení: píseň zpět do zdroje (odešle se znovu), z cíle se smaže', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'));
  await a.runAll();
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  await a.syncs[BAND].run();
  await a.syncs[''].run();
  assert.deepEqual(remoteIds(mine), []);
  assert.ok(B.undo(a.storage, t.undo));
  const r = await a.runAll();
  assert.deepEqual(r[''].uploaded, ['aaaaaaaaaa']);
  assert.deepEqual(r[BAND].deletedRemote, [t.id]);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), []);
});

for (const [what, change] of /** @type {[string, (st: any) => void][]} */ ([
  ['odpojená', (st) => B.disconnect(st, BAND)],
  ['jen pro čtení', (st) => B.update(st, BAND, { writable: false })],
])) {
  test('Vrátit přesun z kapely odmítne, když je kapela ' + what + ' (nic se nezmění, píseň zůstane v Mých písních)', async () => {
    const mine = new FakeRepo();
    const band = new FakeRepo();
    const a = browser({ mine, bands: { [BAND]: band } });
    a.put(song('aaaaaaaaaa'), BAND);
    await a.runAll();
    const t = await a.transfer('aaaaaaaaaa', '', true);
    assert.ok(t.ok);
    await a.runAll();
    assert.deepEqual(remoteIds(band), []);
    await a.syncs[BAND].stop();
    await a.syncs[BAND].idle();
    change(a.storage);
    const before = new Map(a.storage.map);
    assert.equal(B.undo(a.storage, t.undo), false);
    assert.deepEqual(new Map(a.storage.map), before);
    assert.ok(await a.get(t.id));
    assert.equal(B.libOf(a.storage, t.id), '');
  });
}

test('Vrátit odmítne, když novou píseň mezitím někdo upravil', async () => {
  const a = browser({ bands: { [BAND]: new FakeRepo() } });
  a.put(song('aaaaaaaaaa'));
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  a.put(edit(await a.get(t.id), 'upraveno'), BAND);
  assert.equal(B.undo(a.storage, t.undo), false);
  assert.equal(await a.get('aaaaaaaaaa'), null);
});

test('přesun: smazání ve zdroji dostane konflikt (upraveno jinde) → píseň zůstane v obou knihovnách (unmoved)', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  const s = run(song('aaaaaaaaaa'), { type: 'setSongNote', n: 'základ' }).song;
  a.put(s);
  await a.runAll();
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  assert.deepEqual(B.pendingFrom(a.storage, t.id), { from: '' });
  assert.equal(B.pendingFrom(a.storage, 'aaaaaaaaaa'), null);
  await a.syncs[BAND].run();
  put(mine, edit(s, 'jinde'));
  const r = await a.syncs[''].run();
  assert.deepEqual(r.restored, ['aaaaaaaaaa']);
  assert.deepEqual(r.unmoved, [{ id: 'aaaaaaaaaa', to: t.id, lib: BAND }]);
  assert.equal((await a.get('aaaaaaaaaa')).n, 'jinde');
  assert.equal(B.libOf(a.storage, 'aaaaaaaaaa'), '');
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), [t.id]);
});

test('přesun mezi kapelami: kapela → kapela, zdroj se v kapele smaže až po zápisu do druhé', async () => {
  const b1 = new FakeRepo();
  const b2 = new FakeRepo();
  const a = browser({ bands: { [BAND]: b1, [BAND2]: b2 } });
  a.put(song('aaaaaaaaaa'), BAND);
  await a.runAll();
  const t = await a.transfer('aaaaaaaaaa', BAND2, true);
  assert.ok(t.ok);
  assert.equal(B.libOf(a.storage, t.id), BAND2);
  assert.deepEqual(B.pendingFrom(a.storage, t.id), { from: BAND });
  assert.deepEqual((await a.syncs[BAND].run()).moving, ['aaaaaaaaaa']);
  await a.syncs[BAND2].run();
  assert.deepEqual((await a.syncs[BAND].run()).deletedRemote, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(b1), []);
  assert.deepEqual(remoteIds(b2), [t.id]);
});

/** Úložiště, jehož n-tý zápis (setItem) selže jako plné úložiště; vrací funkci, která to vypne. */
function failAt(storage, n) {
  const orig = storage.setItem;
  let i = 0;
  storage.setItem = (k, v) => {
    if (++i === n) throw new Error('QuotaExceededError');
    orig(k, v);
  };
  return () => {
    storage.setItem = orig;
    return i;
  };
}

/** Prohlížeč po prvním přesunu A → N1 v kapele (Moje písně i kapela A už znaly, N1 je odeslaná, smazání A čeká). */
async function afterFirstMove() {
  const mine = new FakeRepo();
  const b1 = new FakeRepo();
  const b2 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: b1, [BAND2]: b2 } });
  a.put(song('aaaaaaaaaa'));
  await a.runAll();
  const t1 = await a.transfer('aaaaaaaaaa', BAND, true);
  assert.ok(t1.ok);
  await a.syncs[BAND].run();
  assert.deepEqual(remoteIds(b1), [t1.id]);
  assert.equal(a.rec('', 'aaaaaaaaaa').m, t1.id + '@' + BAND);
  return { a, mine, b1, b2, t1 };
}

/** Jedna píseň v jedné knihovně: A pryč, N1 jen v kapele (místně i v úložišti). */
async function onlyN1(a, mine, b1, b2, id) {
  await a.runAll();
  await a.runAll();
  assert.deepEqual(remoteIds(mine), []);
  assert.deepEqual(remoteIds(b1), [id]);
  assert.deepEqual(remoteIds(b2), []);
  assert.equal(await a.get('aaaaaaaaaa'), null);
  assert.ok(await a.get(id));
  assert.equal(a.rec('', 'aaaaaaaaaa'), null);
}

test('řetězený přesun se nedělá: cíl nedokončeného přesunu jde dál až po smazání ve zdroji (pending, nic se nezmění)', async () => {
  for (const sent of [false, true]) {
    for (const to of [BAND2, '']) {
      const mine = new FakeRepo();
      const b1 = new FakeRepo();
      const b2 = new FakeRepo();
      const a = browser({ mine, bands: { [BAND]: b1, [BAND2]: b2 } });
      a.put(song('aaaaaaaaaa'));
      await a.runAll();
      const t1 = await a.transfer('aaaaaaaaaa', BAND, true);
      if (sent) await a.syncs[BAND].run();
      assert.ok(B.pendingTo(a.storage, t1.id));
      const before = new Map(a.storage.map);
      assert.deepEqual(await a.transfer(t1.id, to, true), { ok: false, code: 'pending' });
      assert.deepEqual(new Map(a.storage.map), before, 'odmítnutí nic nezapíše');
      // Kopie jde i tak (čekající přesun se jí netýká).
      const c = await a.transfer(t1.id, BAND2, false);
      assert.ok(c.ok);
      assert.ok(B.undo(a.storage, c.undo));
      // Po synchronizaci (smazání A) jde N1 přesunout dál: přesun, ne kopie.
      await a.runAll();
      await a.runAll();
      assert.equal(B.pendingTo(a.storage, t1.id), false);
      const t2 = await a.transfer(t1.id, to, true);
      assert.ok(t2.ok, JSON.stringify(t2));
      await a.runAll();
      await a.runAll();
      assert.deepEqual(remoteIds(b1), []);
      assert.deepEqual(remoteIds(mine), to ? [] : [t2.id]);
      assert.deepEqual(remoteIds(b2), to ? [t2.id] : []);
      assert.equal(await a.get('aaaaaaaaaa'), null);
    }
  }
});

test('řetězený přesun odmítnutý, pak odpojení druhé kapely: píseň jen jednou (B3a)', async () => {
  const { a, mine, b1, b2, t1 } = await afterFirstMove();
  assert.deepEqual(await a.transfer(t1.id, BAND2, true), { ok: false, code: 'pending' });
  a.syncs[BAND2].stop();
  await a.syncs[BAND2].idle();
  B.disconnect(a.storage, BAND2);
  delete a.syncs[BAND2];
  await onlyN1(a, mine, b1, b2, t1.id);
});

test('řetězený přesun odmítnutý, neodeslaná kopie smazaná: píseň jen jednou (B3b)', async () => {
  const { a, mine, b1, b2, t1 } = await afterFirstMove();
  assert.deepEqual(await a.transfer(t1.id, BAND2, true), { ok: false, code: 'pending' });
  const c = await a.transfer(t1.id, BAND2, false);
  assert.ok(c.ok);
  // Smazání neodeslané písně: jen místní klíče, záznam synchronizace nemá.
  assert.equal(a.rec(BAND2, c.id), null);
  a.storage.removeItem(SONG + c.id);
  a.storage.removeItem('lyricon:in:' + c.id);
  await onlyN1(a, mine, b1, b2, t1.id);
});

test('řetězený přesun odmítnutý, cizí úprava N1 a Vrátit prvního přesunu: píseň jen jednou (B3c)', async () => {
  const { a, mine, b1, b2, t1 } = await afterFirstMove();
  assert.deepEqual(await a.transfer(t1.id, BAND2, true), { ok: false, code: 'pending' });
  put(b1, edit(await a.get(t1.id), 'jinde'));
  const r = await a.syncs[BAND].run();
  assert.deepEqual(r.downloaded, [t1.id]);
  assert.equal(B.undo(a.storage, t1.undo), false, 'N1 se mezitím změnila: Vrátit nic neudělá');
  await onlyN1(a, mine, b1, b2, t1.id);
  assert.equal((await a.get(t1.id)).n, 'jinde');
});

test('přesun: plné úložiště v kterémkoli zápisu → nic se nezmění; pak řetězený přesun = pending (B4)', async () => {
  for (let n = 1; ; n++) {
    const mine = new FakeRepo();
    const band = new FakeRepo();
    const a = browser({ mine, bands: { [BAND]: band, [BAND2]: new FakeRepo() } });
    a.put(song('aaaaaaaaaa'));
    await a.runAll();
    a.storage.setItem(LC.store.LAST_KEY, a.storage.getItem(SONG + 'aaaaaaaaaa'));
    const before = new Map(a.storage.map);
    const off = failAt(a.storage, n);
    const t = await a.transfer('aaaaaaaaaa', BAND, true);
    const writes = off();
    if (t.ok) {
      assert.ok(writes < n, 'zápis ' + n + ' neproběhl');
      // Druhý přesun z cíle nedokončeného přesunu: odmítnutý dřív, než se cokoli zapíše.
      const mid = new Map(a.storage.map);
      const off2 = failAt(a.storage, 1);
      assert.deepEqual(await a.transfer(t.id, BAND2, true), { ok: false, code: 'pending' });
      assert.equal(off2(), 0);
      assert.deepEqual(new Map(a.storage.map), mid);
      break;
    }
    assert.deepEqual(t, { ok: false, code: 'quota' }, 'zápis ' + n);
    assert.deepEqual(new Map(a.storage.map), before, 'zápis ' + n);
    await a.runAll();
    assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
    assert.deepEqual(remoteIds(band), []);
  }
});

test('Vrátit: plné úložiště v kterémkoli zápisu → nic se nezmění, píseň se neztratí ani nezdvojí (B5)', async () => {
  for (const sent of [false, true]) {
    for (let n = 1; ; n++) {
      const mine = new FakeRepo();
      const band = new FakeRepo();
      const a = browser({ mine, bands: { [BAND]: band } });
      a.put(song('aaaaaaaaaa'));
      await a.runAll();
      a.storage.setItem(LC.store.LAST_KEY, a.storage.getItem(SONG + 'aaaaaaaaaa'));
      const t = await a.transfer('aaaaaaaaaa', BAND, true);
      if (sent) await a.syncs[BAND].run();
      const before = new Map(a.storage.map);
      const off = failAt(a.storage, n);
      const ok = B.undo(a.storage, t.undo);
      const writes = off();
      if (ok) {
        assert.ok(writes < n);
        await a.runAll();
        await a.runAll();
        assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
        assert.deepEqual(remoteIds(band), []);
        break;
      }
      assert.deepEqual(new Map(a.storage.map), before, 'zápis ' + n);
      // Vrátit se nepovedlo: přesun doběhne, píseň je jen v kapele.
      await a.runAll();
      await a.runAll();
      assert.deepEqual(remoteIds(mine), [], 'zápis ' + n);
      assert.deepEqual(remoteIds(band), [t.id], 'zápis ' + n);
      assert.equal(await a.get('aaaaaaaaaa'), null);
    }
  }
});

test('přesun: chyby a jen pro čtení', async () => {
  const a = browser({ bands: { [BAND]: new FakeRepo() } });
  a.put(song('aaaaaaaaaa'));
  assert.deepEqual(await a.transfer('nenienienie', BAND, true), { ok: false, code: 'missing' });
  assert.deepEqual(await a.transfer('aaaaaaaaaa', '', true), { ok: false, code: 'same' });
  assert.deepEqual(await a.transfer('aaaaaaaaaa', 'g999', true), { ok: false, code: 'unknown' });
  a.storage.setItem(SONG + 'cccccccccc', 'poškozené');
  assert.deepEqual(await a.transfer('cccccccccc', BAND, false), { ok: false, code: 'bad' });
  B.update(a.storage, BAND, { writable: false });
  assert.deepEqual(await a.transfer('aaaaaaaaaa', BAND, false), { ok: false, code: 'read_only' });
  a.put(song('bbbbbbbbbb'), BAND);
  assert.deepEqual(await a.transfer('bbbbbbbbbb', '', true), { ok: false, code: 'read_only' });
  assert.ok((await a.transfer('bbbbbbbbbb', '', false)).ok, 'z knihovny jen pro čtení jde kopírovat');
});

test('přesun: plné úložiště → nic se nezmění', async () => {
  const a = browser({ mine: new FakeRepo(), bands: { [BAND]: new FakeRepo() } });
  a.put(song('aaaaaaaaaa'));
  await a.runAll();
  const before = new Map(a.storage.map);
  const orig = a.storage.setItem;
  let full = true;
  a.storage.setItem = (k, v) => {
    if (full && k.startsWith('lyricon:sync:')) {
      full = false;
      throw new Error('QuotaExceededError');
    }
    orig(k, v);
  };
  assert.deepEqual(await a.transfer('aaaaaaaaaa', BAND, true), { ok: false, code: 'quota' });
  a.storage.setItem = orig;
  assert.deepEqual(new Map(a.storage.map), before);
});

test('přesun během odesílání zdroje: čekající přesun (m) zůstane i po zápisu', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'));
  await a.runAll();
  a.put(edit(await a.get('aaaaaaaaaa'), 'úprava'));
  let t;
  mine.before('write', async () => {
    t = await a.transfer('aaaaaaaaaa', BAND, true);
  });
  await a.syncs[''].run();
  assert.ok(t.ok);
  assert.equal(a.rec('', 'aaaaaaaaaa').m, t.id + '@' + BAND);
  assert.deepEqual((await a.syncs[''].run()).moving, ['aaaaaaaaaa']);
  await a.syncs[BAND].run();
  await a.syncs[''].run();
  assert.deepEqual(remoteIds(mine), []);
  assert.equal(LC.codec.decodeFile(band.text(S.fileName(t.id))).song.n, 'úprava');
});

// Mezera z posudku D2 (b): píseň bez záznamu přesunutá během svého prvního odeslání. Zápis skončí,
// když už ve zdroji není – záznam musí nést čekající přesun, jinak by se zdroj smazal dřív, než se
// cíl odešle (a při chybě zápisu do cíle by píseň nebyla v žádném úložišti).
test('přesun během PRVNÍHO odesílání zdroje (bez záznamu): smazání ve zdroji čeká na odeslání cíle', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'));
  let t;
  mine.before('write', async () => {
    t = await a.transfer('aaaaaaaaaa', BAND, true);
  });
  await a.syncs[''].run();
  assert.ok(t.ok);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.equal(a.rec('', 'aaaaaaaaaa').m, t.id + '@' + BAND);
  assert.equal(B.pendingTo(a.storage, t.id), true);
  // Zápis do kapely selže: zdroj se nesmaže.
  band.before('write', () => {
    throw new S.SyncError('gh-forbidden', { status: 403 });
  });
  const rb = await a.syncs[BAND].run();
  assert.equal(rb.error.code, 'gh-forbidden');
  assert.deepEqual((await a.syncs[''].run()).moving, ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  await a.syncs[BAND].run();
  await a.syncs[''].run();
  assert.deepEqual(remoteIds(mine), []);
  assert.deepEqual(remoteIds(band), [t.id]);
  assert.deepEqual([...a.storage.map.keys()].filter((k) => k.startsWith(S.MOVING_PREFIX)), []);
});

test('značka přesunu z kapely Nepřihlášeno cíl nedrží; odhlášení během prvního odeslání zdroj nesmaže', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const band2 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band, [BAND2]: band2 } });
  a.put(song('aaaaaaaaaa'), BAND);
  // Přesun během prvního odeslání v kapele; mezitím odhlášení z GitHubu.
  let t;
  band.before('write', async () => {
    t = await a.transfer('aaaaaaaaaa', '', true);
    LC.auth.forget(a.storage);
  });
  const r = await a.syncs[BAND].run();
  assert.ok(t.ok);
  assert.equal(r.error && r.error.code, 'stopped', 'po odhlášení průchod nic nezapíše');
  assert.equal(a.rec(BAND, 'aaaaaaaaaa'), null);
  assert.equal(a.storage.getItem(S.MOVING_PREFIX + 'aaaaaaaaaa') !== null, true, 'značka zůstala (nikdo ji neuklidí)');
  // Nepřihlášeno: značka cíl nedrží, přesun dál jde.
  assert.equal(B.pendingTo(a.storage, t.id), false);
  LC.auth.saveApp(a.storage, APP_LOGIN);
  assert.equal(B.pendingTo(a.storage, t.id), true, 'po přihlášení platí, dokud ji průchod kapely neuklidí');
  LC.auth.forget(a.storage);
  const t2 = await a.transfer(t.id, BAND2, true);
  assert.ok(t2.ok);
  // Znovu přihlášení: nic se nesmaže dřív, než je cíl zapsaný; soubor zdroje v repu kapely zůstane.
  LC.auth.saveApp(a.storage, APP_LOGIN);
  a.syncs[BAND] = a.mk(BAND, band);
  await a.runAll();
  await a.runAll();
  assert.deepEqual(remoteIds(band), ['aaaaaaaaaa'], 'zdroj v repu kapely zůstal');
  assert.deepEqual(remoteIds(band2), [t2.id], 'přesunutá píseň je v cíli');
  assert.ok(await a.get(t2.id));
  assert.deepEqual([...a.storage.map.keys()].filter((k) => k.startsWith(S.MOVING_PREFIX)), []);
});

test('vypršené přihlášení: kapela nesynchronizuje a značka přesunu z ní cíl nedrží', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  assert.equal(B.syncable(a.storage, BAND), true);
  a.put(song('aaaaaaaaaa'), BAND);
  // Přesun během prvního odeslání v kapele; mezitím přihlášení vyprší (obnova odmítnuta):
  // druh přihlášení zůstane GitHub App, token ne.
  let t;
  band.before('write', async () => {
    t = await a.transfer('aaaaaaaaaa', '', true);
    a.storage.setItem(LC.auth.KEY, JSON.stringify({ k: 'app', x: 1, u: 'tomas' }));
  });
  const r = await a.syncs[BAND].run();
  assert.ok(t.ok);
  assert.equal(LC.auth.via(a.storage), 'app');
  assert.equal(LC.auth.expired(a.storage), true);
  assert.equal(B.syncable(a.storage, BAND), false, 'vypršené přihlášení = nesynchronizuje');
  assert.equal(r.error && r.error.code, 'stopped', 'po vypršení průchod nic nezapíše');
  assert.notEqual(a.storage.getItem(S.MOVING_PREFIX + 'aaaaaaaaaa'), null);
  assert.equal(B.pendingTo(a.storage, t.id), false, 'značka cíl nedrží (nikdo ji neuklidí)');
  LC.auth.saveApp(a.storage, APP_LOGIN);
  assert.equal(B.syncable(a.storage, BAND), true, 'po novém přihlášení zase ano');
  assert.equal(B.pendingTo(a.storage, t.id), true);
});

test('značka přesunu se uklidí i průchodem zdroje, který skončí offline', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const band2 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band, [BAND2]: band2 } });
  a.put(song('aaaaaaaaaa'));
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  assert.equal(B.pendingTo(a.storage, t.id), true);
  const off = S.createSync({ storage: a.storage, provider: mine.provider(), getHref: () => HREF + '#x', now: () => NOW, online: () => false, ...B.syncEnv(a.storage, '') });
  assert.equal((await off.run()).error.code, 'gh-offline');
  assert.equal(B.pendingTo(a.storage, t.id), false, 'cíl už se nepřesouvá');
  const t2 = await a.transfer(t.id, BAND2, true);
  assert.ok(t2.ok);
  await a.runAll();
  await a.runAll();
  assert.deepEqual(remoteIds(mine), []);
  assert.deepEqual(remoteIds(band), []);
  assert.deepEqual(remoteIds(band2), [t2.id]);
});

test('přesun během prvního odesílání a Vrátit před koncem zápisu: píseň zůstane ve zdroji, nic se nesmaže', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band } });
  a.put(song('aaaaaaaaaa'));
  let t;
  mine.before('write', async () => {
    t = await a.transfer('aaaaaaaaaa', BAND, true);
    assert.equal(B.undo(a.storage, t.undo), true);
  });
  await a.syncs[''].run();
  assert.deepEqual(a.rec('', 'aaaaaaaaaa').d, undefined);
  await a.runAll();
  await a.runAll();
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), []);
  assert.ok(await a.get('aaaaaaaaaa'));
  assert.deepEqual([...a.storage.map.keys()].filter((k) => k.startsWith(S.MOVING_PREFIX)), []);
});

test('přesun neodeslané písně bez probíhajícího zápisu: značka se při průchodu zdroje uklidí, řetězený přesun pak jde', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const band2 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band, [BAND2]: band2 } });
  a.put(song('aaaaaaaaaa'));
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  assert.ok(t.ok);
  // Do průchodu zdroje může zápis běžet (v jiné kartě): pending.
  assert.equal(B.pendingTo(a.storage, t.id), true);
  assert.deepEqual(B.pendingFrom(a.storage, t.id), { from: '' });
  assert.equal((await a.transfer(t.id, BAND2, true)).code, 'pending');
  await a.syncs[''].run();
  assert.equal(B.pendingTo(a.storage, t.id), false);
  assert.deepEqual(remoteIds(mine), []);
  const t2 = await a.transfer(t.id, BAND2, true);
  assert.ok(t2.ok);
  await a.runAll();
  await a.runAll();
  assert.deepEqual(remoteIds(band), []);
  assert.deepEqual(remoteIds(band2), [t2.id]);
});

// Mezera z posudku D2 (a): cílová knihovna přesunu přejde na jiné úložiště (sync-of), záznamy se
// zahodí. Odeslaný cíl přesunu (tady ještě místně smazaný) nesmí zdroj vrátit: přesun se převede na
// obyčejné smazání zdroje, stejně jako při odpojení cílové knihovny.
for (const del of [true, false]) {
  test('cíl přesunu přejde na jiné úložiště, odeslaný cíl ' + (del ? 'místně smazaný' : 'zůstal') + ': zdroj se smaže, píseň se nevrátí', async () => {
    const mine = new FakeRepo();
    const band = new FakeRepo();
    const a = browser({ mine, bands: { [BAND]: band } });
    a.put(song('aaaaaaaaaa'), BAND);
    await a.runAll();
    const t = await a.transfer('aaaaaaaaaa', '', true);
    assert.ok(t.ok);
    await a.syncs[''].run();
    assert.deepEqual(remoteIds(mine), [t.id]);
    if (del) {
      a.storage.removeItem(SONG + t.id);
      a.syncs[''].markDeleted(t.id, 'Píseň aaaaaaaaaa');
    }
    // Moje písně v jiném repu (jiná větev / jiné repo): záznamy Mých písní se zahodí.
    const mine2 = new FakeRepo();
    a.syncs[''] = S.createSync({ storage: a.storage, provider: mine2.provider({ id: 'repo-2' }), getHref: () => HREF + '#x', now: () => NOW, rng: seq(3), ...B.syncEnv(a.storage, '') });
    await a.syncs[''].run();
    await a.runAll();
    await a.runAll();
    assert.deepEqual(remoteIds(band), [], 'zdroj se v kapele smaže');
    assert.equal(await a.get('aaaaaaaaaa'), null, 'zdroj se nevrátí');
    assert.equal(a.rec(BAND, 'aaaaaaaaaa'), null);
    assert.deepEqual(remoteIds(mine2), del ? [] : [t.id]);
  });
}

// --- odpojení a úklid --------------------------------------------------------------

test('odpojení kapely: místní písně a klíče kapely pryč, úložiště kapely, Moje písně i druhá kapela beze změny', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const band2 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band, [BAND2]: band2 } });
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb'), BAND);
  a.put(song('cccccccccc'), BAND2);
  await a.runAll();
  a.storage.setItem(LC.store.LAST_KEY, a.storage.getItem(SONG + 'bbbbbbbbbb'));
  const auth = a.storage.getItem('lyricon:gh-auth');
  assert.ok(auth);
  const logs = band.log.length;
  a.syncs[BAND].stop();
  await a.syncs[BAND].idle();
  assert.deepEqual(B.disconnect(a.storage, BAND), { songs: ['bbbbbbbbbb'] });
  assert.equal(await a.get('bbbbbbbbbb'), null);
  assert.equal(a.storage.getItem(LC.store.LAST_KEY), null);
  assert.deepEqual([...a.storage.map.keys()].filter((k) => k.includes('g4242')), []);
  assert.equal(B.get(a.storage, BAND), null);
  assert.ok(B.get(a.storage, BAND2));
  assert.equal(a.storage.getItem('lyricon:gh-auth'), auth);
  assert.equal(band.log.length, logs);
  assert.deepEqual(remoteIds(band), ['bbbbbbbbbb']);
  delete a.syncs[BAND];
  const r = await a.runAll();
  assert.deepEqual(r[''].uploaded, []);
  assert.deepEqual(r[BAND2].uploaded, []);
  assert.throws(() => B.disconnect(a.storage, ''));
});

test('odpojení cíle čekajícího přesunu: neodeslaný přesun se zruší (píseň zpět do zdroje), odeslaný doběhne', async () => {
  const mine = new FakeRepo();
  const band = new FakeRepo();
  const band2 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: band, [BAND2]: band2 } });
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb'));
  await a.runAll();
  const t1 = await a.transfer('aaaaaaaaaa', BAND, true);
  const t2 = await a.transfer('bbbbbbbbbb', BAND2, true);
  await a.syncs[BAND2].run();
  B.disconnect(a.storage, BAND);
  B.disconnect(a.storage, BAND2);
  assert.equal(a.rec('', 'aaaaaaaaaa').d, undefined);
  assert.equal(a.rec('', 'bbbbbbbbbb').d, 1);
  assert.equal(a.rec('', 'bbbbbbbbbb').m, undefined);
  const r = await a.syncs[''].run();
  assert.deepEqual(r.downloaded, ['aaaaaaaaaa']);
  assert.deepEqual(r.deletedRemote, ['bbbbbbbbbb']);
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
  assert.deepEqual(remoteIds(band), []);
  assert.deepEqual(remoteIds(band2), [t2.id]);
  assert.ok(t1.ok);
});

test('cílová píseň zmizela bez odeslání (pád při odpojení): přesun se zruší a píseň se do zdroje vrátí', async () => {
  const mine = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: new FakeRepo() } });
  a.put(song('aaaaaaaaaa'));
  await a.runAll();
  const t = await a.transfer('aaaaaaaaaa', BAND, true);
  a.storage.removeItem(SONG + t.id);
  const r = await a.syncs[''].run();
  assert.deepEqual(r.unmoved, [{ id: 'aaaaaaaaaa', to: t.id, lib: BAND }]);
  assert.deepEqual(r.downloaded, ['aaaaaaaaaa']);
  assert.ok(await a.get('aaaaaaaaaa'));
  assert.deepEqual(remoteIds(mine), ['aaaaaaaaaa']);
});

// Odeslaná cílová píseň přesunu, která pak zmizela: zdroj se smaže (obyčejné smazání), nevrací se.
// Zmizelý neodeslaný cíl přesun dál ruší (test výše). Obě pořadí průchodů: kapela dřív, nebo Moje písně dřív.
for (const first of [BAND, '']) {
  const order = first ? 'kapela dřív' : 'Moje písně dřív';
  const rest = async (a) => {
    await a.syncs[first].run();
    await a.runAll();
    await a.runAll();
  };

  test('odeslaný cíl přesunu smazaný v tomto zařízení (' + order + '): zdroj se smaže, píseň se nevrátí', async () => {
    const { a, mine, b1, b2, t1 } = await afterFirstMove();
    a.storage.removeItem(SONG + t1.id);
    a.syncs[BAND].markDeleted(t1.id, 'Píseň aaaaaaaaaa');
    await rest(a);
    assert.deepEqual(remoteIds(mine), []);
    assert.deepEqual(remoteIds(b1), []);
    assert.deepEqual(remoteIds(b2), []);
    assert.equal(await a.get('aaaaaaaaaa'), null);
    assert.equal(await a.get(t1.id), null);
    assert.equal(a.rec('', 'aaaaaaaaaa'), null);
    assert.equal(a.rec(BAND, t1.id), null);
    assert.equal(B.pendingTo(a.storage, t1.id), false);
  });

  test('odeslaný cíl přesunu smazal jiný člen v úložišti kapely (' + order + '): zdroj se smaže, píseň se nevrátí', async () => {
    const { a, mine, b1, b2, t1 } = await afterFirstMove();
    b1.del(S.fileName(t1.id));
    await rest(a);
    assert.deepEqual(remoteIds(mine), []);
    assert.deepEqual(remoteIds(b1), []);
    assert.deepEqual(remoteIds(b2), []);
    assert.equal(await a.get('aaaaaaaaaa'), null);
    assert.equal(await a.get(t1.id), null);
    assert.equal(a.rec('', 'aaaaaaaaaa'), null);
  });

  test('odeslaný cíl přesunu jiný člen přesunul do další připojené knihovny (' + order + '): píseň jen jednou', async () => {
    const { a, mine, b1, b2, t1 } = await afterFirstMove();
    const n1 = LC.codec.decodeFile(b1.text(S.fileName(t1.id))).song;
    const n2 = { ...n1, id: 'cccccccccc', o: t1.id };
    put(b2, n2);
    b1.del(S.fileName(t1.id));
    await rest(a);
    assert.deepEqual(remoteIds(mine), []);
    assert.deepEqual(remoteIds(b1), []);
    assert.deepEqual(remoteIds(b2), ['cccccccccc']);
    assert.equal(await a.get('aaaaaaaaaa'), null);
    assert.equal(await a.get(t1.id), null);
    assert.equal((await a.get('cccccccccc')).t, 'Píseň aaaaaaaaaa');
    assert.equal(B.libOf(a.storage, 'cccccccccc'), BAND2);
    assert.equal(a.rec('', 'aaaaaaaaaa'), null);
  });
}

test('dva čekající přesuny do stejné knihovny: zmizí odeslaný cíl, neodeslaný přesun zůstane a po odpojení cíle se vrátí', async () => {
  const mine = new FakeRepo();
  const b1 = new FakeRepo();
  const a = browser({ mine, bands: { [BAND]: b1 } });
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb'));
  await a.runAll();
  // Nová id pevně: odeslaný cíl se v průchodu kapely zpracuje před neodeslaným (řazení podle id).
  const t1 = await B.transfer(a.storage, { id: 'aaaaaaaaaa', to: BAND, move: true, getHref: () => HREF + '#x', rng: () => 0.01 });
  assert.ok(t1.ok);
  await a.syncs[BAND].run();
  assert.deepEqual(remoteIds(b1), [t1.id]);
  const t2 = await B.transfer(a.storage, { id: 'bbbbbbbbbb', to: BAND, move: true, getHref: () => HREF + '#x', rng: () => 0.99 });
  assert.ok(t2.ok);
  assert.ok(t1.id < t2.id);
  // Jiný člen smaže odeslaný cíl; zápis neodeslaného cíle selže (výpadek).
  b1.del(S.fileName(t1.id));
  b1.before('write', () => {
    throw new S.SyncError('gh-offline');
  });
  const r = await a.syncs[BAND].run();
  assert.equal(r.error && r.error.code, 'gh-offline');
  assert.deepEqual(r.deletedLocal, [t1.id]);
  assert.deepEqual(remoteIds(b1), []);
  // Jen přesun na zmizelou píseň se změnil v obyčejné smazání, druhý čeká dál.
  assert.equal(a.rec('', 'aaaaaaaaaa').m, undefined);
  assert.equal(a.rec('', 'aaaaaaaaaa').d, 1);
  assert.equal(a.rec('', 'bbbbbbbbbb').m, t2.id + '@' + BAND);
  a.syncs[BAND].stop();
  await a.syncs[BAND].idle();
  B.disconnect(a.storage, BAND);
  delete a.syncs[BAND];
  await a.runAll();
  assert.deepEqual(remoteIds(mine), ['bbbbbbbbbb']);
  assert.equal(await a.get('aaaaaaaaaa'), null);
  assert.equal((await a.get('bbbbbbbbbb')).t, 'Píseň bbbbbbbbbb');
});

test('úklid při startu: písně a klíče neznámé knihovny pryč, známé a Moje písně zůstanou; poškozený seznam = nic', async () => {
  const a = browser({ bands: { [BAND]: new FakeRepo() } });
  a.put(song('aaaaaaaaaa'));
  a.put(song('bbbbbbbbbb'), BAND);
  a.put(song('cccccccccc'), 'g777');
  a.storage.setItem('lyricon:in:dddddddddd', 'g777');
  a.storage.setItem('lyricon:in:eeeeeeeeee', '');
  a.storage.setItem('lyricon:sync@g777:cccccccccc', '{"r":"1"}');
  a.storage.setItem('lyricon:sync@g777/of', 'x');
  a.storage.setItem('lyricon:sync@dAbC-12_x/of', 'x');
  a.storage.setItem('lyricon:sync@g4242/of', 'x');
  const raw = a.storage.getItem(B.KEY);
  a.storage.setItem(B.KEY, '{poškozené');
  assert.deepEqual(B.prune(a.storage), []);
  assert.ok(await a.get('cccccccccc'));
  a.storage.setItem(B.KEY, raw);
  assert.deepEqual(B.prune(a.storage), ['cccccccccc']);
  assert.equal(await a.get('cccccccccc'), null);
  assert.ok(await a.get('aaaaaaaaaa'));
  assert.ok(await a.get('bbbbbbbbbb'));
  assert.deepEqual([...a.storage.map.keys()].filter((k) => /lyricon:(in|sync)/.test(k)).sort(), ['lyricon:in:bbbbbbbbbb', 'lyricon:sync@g4242/of']);
});

test('jedna vadná nebo duplicitní položka lyricon:libs = poškozený seznam: úklid nic nesmaže, přidání odmítne', async () => {
  const a = browser({ bands: { [BAND]: new FakeRepo(), [BAND2]: new FakeRepo() } });
  a.put(song('aaaaaaaaaa'), BAND);
  a.put(song('bbbbbbbbbb'), BAND2);
  a.storage.setItem('lyricon:sync@' + BAND + ':aaaaaaaaaa', '{"r":"1","d":1,"m":"cccccccccc@"}');
  const libs = JSON.parse(a.storage.getItem(B.KEY));
  const bad = [
    // Chybí vlastník repa (kontrola položky neprojde).
    [{ ...libs[0], owner: undefined }, libs[1]],
    // Neznámý druh úložiště.
    [libs[0], { ...libs[1], kind: 'dropbox' }],
    // Stejná knihovna dvakrát.
    [libs[0], libs[1], { ...libs[0], name: 'jinak' }],
  ];
  for (const v of bad) {
    a.storage.setItem(B.KEY, JSON.stringify(v));
    const before = [...a.storage.map.entries()];
    assert.deepEqual(B.list(a.storage), [], JSON.stringify(v));
    assert.deepEqual(B.prune(a.storage), [], JSON.stringify(v));
    assert.deepEqual(B.add(a.storage, { kind: 'github', owner: 'x', repo: 'y', rid: 9, name: '' }), { ok: false, code: 'broken' });
    assert.equal(B.rename(a.storage, BAND, 'x'), false);
    assert.deepEqual([...a.storage.map.entries()], before, 'nic se nezměnilo');
  }
  a.storage.setItem(B.KEY, JSON.stringify(libs));
  assert.deepEqual(B.prune(a.storage), []);
  assert.deepEqual(B.list(a.storage).map((l) => l.L), [BAND, BAND2]);
});

// --- seznam knihoven ---------------------------------------------------------------

test('lyricon:libs: přidání, stejné úložiště jen jednou, ne úložiště Mých písní, název jen v zařízení', () => {
  const st = memStorage();
  st.setItem(S.CONFIG_KEY, MINE_CFG);
  assert.deepEqual(B.add(st, { kind: 'github', owner: 'tomas', repo: 'moje', rid: 1, name: '' }), { ok: false, code: 'mine' });
  assert.deepEqual(B.add(st, { kind: 'github', owner: 'x', repo: 'y', rid: 0, name: '' }), { ok: false, code: 'invalid' });
  assert.deepEqual(B.add(st, { kind: 'gdrive', fid: 'a b', name: '' }), { ok: false, code: 'invalid' });
  const r = B.add(st, { kind: 'github', owner: 'kapela', repo: 'modra-louka', rid: 4242, inst: 7, name: '  ', at: 5 });
  assert.deepEqual(r, { ok: true, lib: { L: 'g4242', name: 'modra-louka', kind: 'github', at: 5, writable: true, owner: 'kapela', repo: 'modra-louka', rid: 4242, inst: 7, etag: null } });
  assert.deepEqual(B.add(st, { kind: 'github', owner: 'kapela', repo: 'jine-jmeno', rid: 4242, name: '' }), { ok: false, code: 'exists' });
  assert.ok(B.add(st, { kind: 'gdrive', fid: 'AbC-12_x', name: 'Strunobraní', at: 6 }).ok);
  assert.deepEqual(B.list(st).map((l) => l.L), ['g4242', 'dAbC-12_x']);
  assert.ok(B.rename(st, 'g4242', 'Modrá louka – zkoušky a koncerty 2027, dlouhý název'));
  assert.ok(B.get(st, 'g4242').name.startsWith('Modrá louka – zkoušky a koncerty 2027'));
  assert.equal([...B.get(st, 'g4242').name].length, B.NAME_MAX);
  assert.ok(B.rename(st, 'g4242', ''));
  assert.equal(B.get(st, 'g4242').name, 'modra-louka');
  assert.ok(B.update(st, 'g4242', { etag: 'W/"1"', rid: 5 }));
  assert.equal(B.get(st, 'g4242').etag, 'W/"1"');
  assert.equal(B.get(st, 'g4242').rid, 4242, 'úložiště se nemění');
  assert.equal(B.update(st, 'g1', { name: 'x' }), false);
  st.setItem(B.KEY, 'nesmysl');
  assert.deepEqual(B.list(st), []);
  assert.deepEqual(B.add(st, { kind: 'github', owner: 'a', repo: 'b', rid: 9, name: '' }), { ok: false, code: 'broken' });
});

test('providerFor: GitHub = repo kapely s ETagem v lyricon:libs, Disk zatím null', async () => {
  const st = memStorage();
  const lib = B.add(st, { kind: 'github', owner: 'kapela', repo: 'louka', rid: 4242, name: '' }).lib;
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, h: init.headers });
    return new Response(JSON.stringify([]), { status: 200, headers: { etag: 'W/"abc"' } });
  };
  const p = B.providerFor(st, lib, { fetch, auth: { token: async () => 'ghu_x', refresh: async () => false } });
  assert.equal(p.kind, 'github');
  assert.match(p.id(), /4242/);
  await p.list();
  assert.match(calls[0].url, /\/repos\/kapela\/louka\/contents\/lyricon\/songs/);
  assert.equal(B.get(st, 'g4242').etag, 'W/"abc"');
  const d = B.add(st, { kind: 'gdrive', fid: 'AbC', name: '' }).lib;
  assert.equal(B.providerFor(st, d, { auth: { token: async () => '', refresh: async () => false } }), null);
});

// --- fuzz: tři knihovny, úpravy, cizí zařízení, přesuny, vrácení a výpadky --------------

/** Deterministická náhoda podle seedu (mulberry32). */
function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Název písně bez přípony kopie ze souběhu („S3 (souběžná úprava …)“ → „S3“). */
function marker(t) {
  return t.replace(/ \(souběžná úprava.*\)$/, '');
}

async function fuzzOne(seed) {
  const rnd = rngOf(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const repos = { '': new FakeRepo(), [BAND]: new FakeRepo(), [BAND2]: new FakeRepo() };
  const bands = [BAND, BAND2];
  const storage = memStorage();
  storage.setItem(S.CONFIG_KEY, MINE_CFG);
  const connect = (L) =>
    assert.ok((L === BAND ? B.add(storage, { kind: 'github', owner: 'kapela', repo: 'louka', rid: 4242, name: '' }) : B.add(storage, { kind: 'gdrive', fid: BAND2.slice(1), name: '' })).ok);
  const syncs = {};
  /** Id odeslaných písní, které zmizely z úložiště (smazané nebo přesunuté jiným členem). */
  const goneSent = new Set();
  /** Přesunuté písně: staré id → { id: nové, to, from } (Vrátit a odpojení zdroje ho smažou). */
  const movedTo = new Map();
  const makeSync = (L) => {
    const provider = repos[L].provider();
    const remove = provider.remove;
    // Pořadí přesunu: soubor ve zdroji se smaže, jen když je cílová píseň už v cílovém úložišti.
    provider.remove = async (name, rev, msg) => {
      const rec = S.parseRecord(storage.getItem(S.recKey(L, S.idOf(name))));
      // Přesun i bez m v záznamu (přesun během prvního odeslání zdroje, mezera D2 b).
      const mv = rec && rec.m ? S.parseMove(rec.m) : movedTo.get(S.idOf(name)) || null;
      // Cíl odeslaný a pak smazaný (gone níž) se počítá: zápis do cíle proběhl.
      if (mv) assert.ok(repos[mv.to].files.has(S.fileName(mv.id)) || goneSent.has(mv.id), 'zdroj smazán před zápisem do cíle (seed ' + seed + ') ' + name + ' ' + JSON.stringify(mv) + '\n' + log.join('\n'));
      return remove(name, rev, msg);
    };
    syncs[L] = S.createSync({ storage, provider, getHref: () => HREF + '#x', now: () => NOW, rng: rnd, ...B.syncEnv(storage, L) });
  };
  for (const L of bands) connect(L);
  for (const L of Object.keys(repos)) makeSync(L);
  const libsOf = Object.keys(repos);
  let n = 0;
  /** Názvy, které nesmí zmizet (kromě smazaných neodeslaných písní a ztracených při odpojení). */
  const alive = new Set();
  /** Název podle id (kopie i přesun ho nesou dál) a kolik souborů se stejným názvem smí být navíc. */
  const titleOf = new Map();
  const extra = new Map();
  const more = (t, d) => extra.set(t, (extra.get(t) || 0) + d);
  const undos = [];
  const localIds = () => [...storage.map.keys()].filter((k) => k.startsWith(SONG)).map((k) => k.slice(SONG.length));
  // Je píseň cílem přesunu, jehož zdroj má záznam s čekajícím smazáním (ten se při zrušení přesunu
  // vrátí)? Značka přesunu neodeslané písně (S.MOVING_PREFIX) nic nevrátí: zdroj v úložišti není.
  const movedFrom = (id) =>
    S.allRecordKeys(storage).some((k) => {
      const r = S.parseRecord(storage.getItem(k));
      const mv = r && r.d && r.m ? S.parseMove(r.m) : null;
      return !!mv && mv.id === id;
    });
  const log = [];
  for (let step = 0; step < 40; step++) {
    const r = rnd();
    if (r < 0.15) {
      const L = pick(libsOf);
      const s = song(LC.util.newSongId(null, rnd), 'S' + ++n);
      alive.add(s.t);
      titleOf.set(s.id, s.t);
      B.setIn(storage, s.id, L);
      storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
      log.push('new ' + s.id + ' ' + (L || 'mine'));
    } else if (r < 0.3) {
      const id = pick(localIds());
      if (!id) continue;
      const s = (await LC.codec.decode(storage.getItem(SONG + id))).song;
      storage.setItem(SONG + id, LC.codec.withFragment(HREF, LC.codec.encodeSync(edit(s, 'místní ' + step))));
      log.push('edit ' + id);
    } else if (r < 0.4) {
      const L = pick(libsOf);
      const name = pick([...repos[L].files.keys()]);
      if (!name) continue;
      const s = LC.codec.decodeFile(repos[L].text(name)).song;
      repos[L].put(name, S.fileText(edit(s, 'jinde ' + step)));
      log.push('remote ' + name + ' ' + (L || 'mine'));
    } else if (r < 0.6) {
      const id = pick(localIds());
      if (!id) continue;
      const to = pick(libsOf.filter((L) => L !== B.libOf(storage, id)));
      const move = rnd() < 0.7;
      const go = async (late) => {
        if (late && (storage.getItem(SONG + id) === null || B.libOf(storage, id) === to)) return log.push('late ' + id + ' skip');
        const pending = B.pendingTo(storage, id);
        const t = await B.transfer(storage, { id, to, move, getHref: () => HREF + '#x', rng: rnd });
        if (!t.ok) {
          // Řetězený přesun se nedělá: cíl nedokončeného přesunu čeká na synchronizaci zdroje.
          assert.deepEqual([t.code, move, pending], ['pending', true, true], JSON.stringify(t));
          log.push('move ' + id + ' pending');
          return;
        }
        titleOf.set(t.id, titleOf.get(id));
        // Kopie, nebo přesun písně, kterou mezitím jinde smazali či přesunuli (souběh dvou lidí).
        if (!move || goneSent.has(id)) more(titleOf.get(id), 1);
        undos.push(t.undo);
        if (move) movedTo.set(id, { id: t.id, to, from: t.undo.from });
        log.push((late ? 'late ' : '') + (move ? 'move ' : 'copy ') + id + ' → ' + t.id);
      };
      // Někdy až uprostřed odesílání ve zdrojové knihovně (zápis souboru právě běží).
      if (rnd() < 0.3) repos[B.libOf(storage, id)].before('write', () => go(true));
      else await go(false);
    } else if (r < 0.67) {
      const u = undos.pop();
      if (!u) continue;
      const ok = B.undo(storage, u);
      if (ok && u.move) movedTo.delete(u.oldId);
      if (ok && !u.move) more(titleOf.get(u.newId), -1);
      log.push('undo ' + u.newId + ' ' + ok);
    } else if (r < 0.71) {
      // Smazání neodeslané písně (bez záznamu synchronizace): jen místní klíče.
      const id = pick(localIds().filter((x) => !S.parseRecord(storage.getItem(S.recKey(B.libOf(storage, x), x)))));
      if (!id) continue;
      // Byla-li cílem nedokončeného přesunu, přesun se zruší a zdroj se vrátí (název zůstane).
      if (!movedFrom(id)) alive.delete(titleOf.get(id));
      storage.removeItem(SONG + id);
      storage.removeItem('lyricon:in:' + id);
      for (const [x, mv] of movedTo) if (mv.id === id) movedTo.delete(x);
      log.push('delete ' + id);
    } else if (r < 0.79) {
      // Odeslaná píseň zmizí: smazaná tady, smazaná jiným členem, nebo jím přesunutá do jiné knihovny.
      // Byla-li cílem čekajícího přesunu, zdroj se smaže taky (nevrátí se, ani jako duplikát).
      const L = pick(libsOf);
      const id = pick(localIds().filter((x) => B.libOf(storage, x) === L && S.parseRecord(storage.getItem(S.recKey(L, x)))));
      if (!id || !repos[L].files.has(S.fileName(id))) continue;
      const t = titleOf.get(id);
      const how = pick(['local', 'remote', 'moved']);
      goneSent.add(id);
      if (how === 'local') {
        storage.removeItem(SONG + id);
        syncs[L].markDeleted(id, t);
        alive.delete(t);
      } else {
        const name = S.fileName(id);
        const loc = (await LC.codec.decode(storage.getItem(SONG + id))).song;
        const rec = S.parseRecord(storage.getItem(S.recKey(L, id)));
        // Čekající smazání (přesun dál) přebije cizí smazání: píseň legitimně dvakrát.
        // Místní úprava vrátí píseň jako kept (počítá se v sync), tady jen čekající smazání.
        if (rec.d) more(t, 1);
        if (how === 'moved') {
          const to = pick(libsOf.filter((x) => x !== L));
          const s = { ...LC.codec.decodeFile(repos[L].text(name)).song, id: LC.util.newSongId(null, rnd), o: id };
          put(repos[to], s);
          titleOf.set(s.id, t);
          log.push('moved elsewhere ' + id + ' → ' + s.id + ' ' + (to || 'mine'));
        } else alive.delete(t);
        repos[L].del(name);
        // Vrátit přesunu z/do této písně by ji vrátil vedle cizí kopie: tlačítko už zmizelo.
        for (let i = undos.length - 1; i >= 0; i--) if (undos[i].newId === id || undos[i].oldId === id) undos.splice(i, 1);
      }
      log.push('gone ' + how + ' ' + id + ' ' + (L || 'mine'));
    } else if (r < 0.82) {
      // Odpojení kapely a hned zase připojení (nová synchronizace stáhne úložiště kapely).
      const L = pick(bands);
      syncs[L].stop();
      await syncs[L].idle();
      for (const id of B.idsIn(storage, L)) {
        if (!S.parseRecord(storage.getItem(S.recKey(L, id))) && !movedFrom(id)) alive.delete(titleOf.get(id));
      }
      // Čekající smazání v kapele (přesun ven, vrácená kopie) se ztratí: soubor se po připojení stáhne znovu.
      for (const [k, v] of storage.map) {
        const rec = k.startsWith(S.keysFor(L).rec) ? S.parseRecord(v) : null;
        if (rec && rec.d) more(titleOf.get(k.slice(S.keysFor(L).rec.length)), 1);
      }
      B.disconnect(storage, L);
      // Čekající smazání ve zdroji se odpojením ztratí: soubor se znovu stáhne jako obyčejná píseň.
      for (const [id, mv] of movedTo) if (mv.from === L) movedTo.delete(id);
      // Vrátit přesun/kopii z odpojené kapely i do ní se odmítne a nic nezapíše (píseň nezmizí).
      for (let i = undos.length - 1; i >= 0; i--) {
        const u = undos[i];
        if (u.from !== L && u.to !== L) continue;
        undos.splice(i, 1);
        if (u.from === L && !u.move) {
          // Kopie z kapely: Vrátit jen smaže kopii, originál zůstává v úložišti kapely.
          if (B.undo(storage, u)) more(titleOf.get(u.newId), -1);
          continue;
        }
        const before = new Map(storage.map);
        assert.equal(B.undo(storage, u), false, 'Vrátit po odpojení ' + u.newId + '\n' + log.join('\n'));
        assert.deepEqual(new Map(storage.map), before, 'Vrátit po odpojení nic nezapíše\n' + log.join('\n'));
      }
      connect(L);
      makeSync(L);
      log.push('disconnect ' + L);
    } else {
      const L = pick(libsOf);
      if (rnd() < 0.25) {
        const op = pick(['list', 'read', 'write', 'remove']);
        repos[L].before(op, () => {
          throw new S.SyncError('gh-offline');
        });
      }
      const res = await syncs[L].run();
      // Smazání, které přebila úprava jinde, píseň legitimně vrátí (i druhou kopii po přesunu).
      for (const id of [...res.restored, ...res.kept]) more(titleOf.get(id), 1);
      // Zrušený přesun (zdroj se vrátil): další smazání zdroje už je obyčejné.
      for (const id of [...res.restored, ...res.downloaded, ...res.unmoved.map((x) => x.id)]) movedTo.delete(id);
      assert.ok(!res.error || res.error.code === 'gh-offline', res.error && res.error.code + ' ' + (res.error.cause && res.error.cause.stack));
      log.push('sync ' + (L || 'mine') + (res.error ? ' offline' : ''));
    }
  }
  // Výpadky skončily: synchronizovat, dokud se něco děje.
  for (const repo of Object.values(repos)) repo.hooks.clear();
  for (let round = 0; round < 8; round++) {
    let busy = false;
    for (const L of libsOf) {
      const res = await syncs[L].run();
      assert.equal(res.error, null, log.join('\n'));
      for (const id of [...res.restored, ...res.kept]) more(titleOf.get(id), 1);
      // Zrušený přesun (zdroj se vrátil): další smazání zdroje už je obyčejné.
      for (const id of [...res.restored, ...res.downloaded, ...res.unmoved.map((x) => x.id)]) movedTo.delete(id);
      if (res.uploaded.length || res.downloaded.length || res.deletedRemote.length || res.copies.length || res.moving.length) busy = true;
    }
    if (!busy) break;
  }
  const ctx = 'seed ' + seed + '\n' + log.join('\n');
  const seen = new Map();
  for (const L of libsOf) {
    const local = localIds().filter((id) => B.libOf(storage, id) === L).sort();
    assert.deepEqual(local, remoteIds(repos[L]), 'knihovna ' + (L || 'mine') + ' = její úložiště\n' + ctx);
    assert.equal(await syncs[L].pending(), 0, ctx);
    for (const id of local) {
      assert.ok(!seen.has(id), 'id ve dvou knihovnách ' + id + '\n' + ctx);
      seen.set(id, L);
      const text = repos[L].text(S.fileName(id));
      const loc = (await LC.codec.decode(storage.getItem(SONG + id))).song;
      assert.equal(S.fileText(loc), text, 'místní = úložiště\n' + ctx);
    }
  }
  const keys = [...storage.map.keys()];
  for (const k of keys) {
    if (k.startsWith('lyricon:in:')) assert.ok(storage.getItem(SONG + k.slice(11)) !== null && bands.includes(storage.getItem(k)), 'in bez písně ' + k + '\n' + ctx);
    if (libsOf.some((L) => k.startsWith(S.keysFor(L).rec))) assert.ok(!S.parseRecord(storage.getItem(k)).d, 'čekající smazání ' + k + '\n' + ctx);
  }
  const titles = new Set();
  for (const L of libsOf) for (const name of repos[L].files.keys()) titles.add(marker(LC.codec.decodeFile(repos[L].text(name)).song.t));
  for (const t of alive) assert.ok(titles.has(t), 'ztracená píseň ' + t + '\n' + ctx);
  // Žádný duplikát: soubor s přesně tímto názvem (bez kopie ze souběhu) jen jednou, navíc jen kopie
  // a písně vrácené kvůli úpravě jinde. Přesun se nesmí změnit v kopii.
  const count = new Map();
  for (const L of libsOf) {
    for (const name of repos[L].files.keys()) {
      const t = LC.codec.decodeFile(repos[L].text(name)).song.t;
      count.set(t, (count.get(t) || 0) + 1);
    }
  }
  for (const t of alive) assert.ok((count.get(t) || 0) <= 1 + (extra.get(t) || 0), 'duplikát ' + t + ' ×' + count.get(t) + '\n' + ctx);
}

test('fuzz: tři knihovny s přesuny, kopiemi, vrácením, mazáním, odpojením, cizími úpravami a výpadky – nic se neztratí, knihovna = její úložiště', async () => {
  // Víc případů: LIBS_FUZZ_SEEDS=1-2000 npm test (výchozí 1-80).
  const [from, to] = (process.env.LIBS_FUZZ_SEEDS || '1-80').split('-').map(Number);
  for (let seed = from; seed <= to; seed++) await fuzzOne(seed);
});
