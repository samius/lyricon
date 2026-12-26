'use strict';
// v1.1 krok 2: synchronizace (tech v1.1 kap. 1, 4, 8.1) nad falešným poskytovatelem.
// Každý řádek rozhodovací tabulky 4.1, konflikt = kopie, falešný konflikt, pojistka hromadného
// mazání, slučování, obnova do prázdného prohlížeče, dvě zařízení, offline, souběh karet.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, UUID_RE, run, fromText } = require('./helpers.js');
const { FakeRepo } = require('./fake-provider.js');

const S = LC.sync;
const SONG = LC.store.SONG_PREFIX;
const HREF = 'file:///home/x/lyricon/index.html';
const COPY_SUFFIX = ' (souběžná úprava ' + LC.util.shortDate(NOW) + ')';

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

/** Deterministická „náhoda“ s různými id. */
function seq() {
  let i = 1;
  return () => ((i++ * 0.6180339887498949) % 1);
}

/** Píseň s daným id, názvem a textem. */
function song(id, t = 'Píseň ' + id, text = 'první řádek\ndruhý řádek') {
  return { ...fromText(text, t).song, id };
}

/** Úprava obsahu (vzkaz k písni) s posunutým časem. */
function edit(s, n) {
  return { ...run(s, { type: 'setSongNote', n }).song, u: s.u + 1000 };
}

/** Jedno zařízení (prohlížeč) nad sdíleným repem. */
function device(repo, opts = {}) {
  const storage = opts.storage || memStorage();
  const provider = opts.provider || repo.provider(opts);
  const sync = S.createSync({ storage, provider, getHref: () => HREF + '#x', now: () => NOW, rng: seq(), locks: opts.locks, online: opts.online, connected: opts.connected });
  return {
    storage,
    provider,
    sync,
    /** Uloží píseň do úložiště jako editor. */
    put(s) {
      storage.setItem(SONG + s.id, LC.codec.withFragment(HREF, LC.codec.encodeSync(s)));
    },
    async get(id) {
      const url = storage.getItem(SONG + id);
      return url === null ? null : (await LC.codec.decode(url)).song;
    },
    async songs() {
      const out = {};
      for (const [k, v] of storage.map) if (k.startsWith(SONG)) out[k.slice(SONG.length)] = (await LC.codec.decode(v)).song;
      return out;
    },
    rec(id) {
      return S.parseRecord(storage.getItem(S.REC_PREFIX + id));
    },
    remove(id) {
      storage.removeItem(SONG + id);
    },
  };
}

/** Píseň v repu pod jejím id (jako by ji tam uložilo jiné zařízení). */
function remotePut(repo, s) {
  return repo.put(S.fileName(s.id), S.fileText(s));
}

async function remoteSong(repo, id) {
  const t = repo.text(S.fileName(id));
  return t === undefined ? null : LC.codec.decodeFile(t).song;
}

/** Bez chyby a beze změn kromě vyjmenovaných polí. */
function ok(res, expect = {}) {
  assert.equal(res.error, null, res.error && (res.error.code + ' ' + (res.error.cause && res.error.cause.stack)));
  const lists = ['downloaded', 'uploaded', 'adopted', 'copies', 'deletedLocal', 'deletedRemote', 'kept', 'restored', 'broken', 'skipped', 'held', 'merged', 'badLocal'];
  for (const k of lists) {
    if (k in expect) {
      if (k === 'copies') assert.deepEqual(res.copies.map((c) => c.from), expect.copies, k);
      else if (k === 'merged') assert.deepEqual(res.merged.map((c) => c.id + '>' + c.into), expect.merged, k);
      else assert.deepEqual([...res[k]].sort(), [...expect[k]].sort(), k);
    } else assert.deepEqual(res[k], [], k);
  }
}

/** Zařízení po první synchronizaci s jednou písní (záznam = verze v repu). */
async function synced(repo, ...songs) {
  const d = device(repo);
  for (const s of songs) d.put(s);
  ok(await d.sync.run(), { uploaded: songs.map((s) => s.id) });
  return d;
}

// --- formát souboru ---------------------------------------------------------------

test('soubor v repu: .lyricon bez ui a f, kanonický (stejná píseň = stejné bajty), jméno podle id', () => {
  const s = { ...song('aaaaaaaaaa'), ui: { w: 'r' }, f: 1 };
  const text = S.fileText(s);
  const obj = JSON.parse(text);
  assert.equal(obj.format, 'lyricon');
  assert.equal(obj.song.ui, undefined);
  assert.equal(obj.song.f, undefined);
  assert.equal(S.fileText({ ...s, ui: { w: 'f' } }), text);
  assert.deepEqual(LC.codec.decodeFile(text).song.id, 'aaaaaaaaaa');
  assert.equal(S.fileName('aaaaaaaaaa'), 'aaaaaaaaaa.lyricon');
  assert.equal(S.idOf('aaaaaaaaaa.lyricon'), 'aaaaaaaaaa');
  for (const bad of ['README.md', 'AAAAAAAAAA.lyricon', 'abc.lyricon', 'aaaaaaaaaa.lyricon.txt', '../aaaaaaaaaa.lyricon']) assert.equal(S.idOf(bad), null, bad);
});

test('otisk: mění ho název a obsah, ne čas, pohled, štítek z odkazu ani id', async () => {
  const d = device(new FakeRepo());
  const s = song('aaaaaaaaaa');
  const h = await d.sync.fingerprint(s);
  assert.match(h, /^[0-9a-f]{32}$/);
  assert.equal(await d.sync.fingerprint({ ...s, u: s.u + 5, ui: { w: 'r', s: 'x' }, f: 1, id: 'bbbbbbbbbb' }), h);
  assert.notEqual(await d.sync.fingerprint({ ...s, t: 'Jiný' }), h);
  assert.notEqual(await d.sync.fingerprint(edit(s, 'vzkaz')), h);
  assert.match(S.fnv('x'), /^f[0-9a-f]{16}$/);
});

// --- tabulka 4.1 ------------------------------------------------------------------

test('4.1 nová místní píseň → odeslat s null; záznam {r, h}; commit s názvem písně', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Noční vlak');
  const d = await synced(repo, s);
  assert.deepEqual(await remoteSong(repo, s.id), s);
  const rec = d.rec(s.id);
  assert.equal(rec.r, repo.files.get('aaaaaaaaaa.lyricon').rev);
  assert.equal(rec.h, await d.sync.fingerprint(s));
  assert.equal(repo.log[0].message, 'lyricon: Noční vlak');
});

test('4.1 beze změn na obou stranách → nic (a výpis beze změny = žádné čtení ani zápis)', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'));
  const before = { ...d.provider.calls };
  // Vlastní zápis změnil složku: úplný výpis, ale nic ke čtení ani zápisu.
  const res = await d.sync.run();
  ok(res);
  assert.equal(res.unchanged, false);
  const res2 = await d.sync.run();
  ok(res2);
  assert.equal(res2.unchanged, true);
  assert.equal(d.provider.calls.write, before.write);
  assert.equal(d.provider.calls.read, before.read);
});

test('4.1 místně beze změny, v repu novější → stáhnout (místní ui a štítek z odkazu zůstanou)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  d.put({ ...s, ui: { w: 'r' } }); // jen pohled: otisk se nemění
  const s2 = edit(s, 'z jiného zařízení');
  const rev = remotePut(repo, s2);
  ok(await d.sync.run(), { downloaded: [s.id] });
  const got = await d.get(s.id);
  assert.equal(got.n, 'z jiného zařízení');
  assert.deepEqual(got.ui, { w: 'r' });
  assert.equal(d.rec(s.id).r, rev);
  assert.equal(d.rec(s.id).h, await d.sync.fingerprint(s2));
});

test('4.1 místně upravená, v repu beze změny → odeslat s r', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  const s2 = edit(s, 'tady');
  d.put(s2);
  ok(await d.sync.run(), { uploaded: [s.id] });
  assert.equal((await remoteSong(repo, s.id)).n, 'tady');
  assert.equal(d.rec(s.id).r, repo.files.get(S.fileName(s.id)).rev);
});

test('4.1 změna jen pohledu (ui) nic neodešle', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  d.put({ ...s, ui: { w: 'f' }, u: s.u + 99 });
  const w = d.provider.calls.write;
  ok(await d.sync.run());
  assert.equal(d.provider.calls.write, w);
});

test('4.1 upravená na obou stranách → konflikt: verze z repa pod původním id, místní jako kopie, nic neztraceno', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Noční vlak');
  const d = await synced(repo, s);
  d.put({ ...edit(s, 'tady'), ui: { w: 'r' } });
  const theirs = edit(s, 'jinde');
  const rev = remotePut(repo, theirs);
  const res = await d.sync.run();
  ok(res, { copies: [s.id], uploaded: [res.copies[0].id] });
  const copyId = res.copies[0].id;
  const orig = await d.get(s.id);
  assert.equal(orig.n, 'jinde');
  assert.deepEqual(orig.ui, { w: 'r' });
  assert.equal(d.rec(s.id).r, rev);
  const copy = await d.get(copyId);
  assert.equal(copy.n, 'tady');
  assert.match(copyId, UUID_RE);
  assert.equal(copy.o, s.id);
  assert.equal(copy.t, 'Noční vlak' + COPY_SUFFIX);
  assert.equal(copy.f, undefined);
  // Kopie je v repu jako každá jiná píseň, původní soubor má verzi z jiného zařízení.
  assert.equal((await remoteSong(repo, copyId)).n, 'tady');
  assert.equal((await remoteSong(repo, s.id)).n, 'jinde');
  ok(await d.sync.run());
});

test('4.1 místně beze změny, v repu smazaná → smazat místně (i lyricon:last)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s, song('bbbbbbbbbb'));
  d.storage.setItem(LC.store.LAST_KEY, d.storage.getItem(SONG + s.id));
  repo.del(S.fileName(s.id));
  ok(await d.sync.run(), { deletedLocal: [s.id] });
  assert.equal(await d.get(s.id), null);
  assert.equal(d.rec(s.id), null);
  assert.equal(d.storage.getItem(LC.store.LAST_KEY), null);
  assert.ok(await d.get('bbbbbbbbbb'));
});

test('4.1 místně upravená, v repu smazaná → úprava vyhrává: odeslat jako nový soubor (kept)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s, song('bbbbbbbbbb'));
  d.put(edit(s, 'tady'));
  repo.del(S.fileName(s.id));
  ok(await d.sync.run(), { uploaded: [s.id], kept: [s.id] });
  assert.equal((await remoteSong(repo, s.id)).n, 'tady');
});

test('4.1 místní píseň bez záznamu, v repu stejná → slučování: jen převzít rev (bez kopie)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const rev = remotePut(repo, s);
  const d = device(repo);
  d.put({ ...s, ui: { w: 'r' }, u: s.u + 7 });
  ok(await d.sync.run(), { adopted: [s.id] });
  assert.equal(d.rec(s.id).r, rev);
  assert.equal(repo.log.length, 1, 'žádný commit navíc');
});

test('4.1 místní píseň bez záznamu, v repu jiná → verze z repa pod id, místní jako kopie', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Zimní');
  remotePut(repo, edit(s, 'repo'));
  const d = device(repo);
  d.put(edit(s, 'místní'));
  const res = await d.sync.run();
  ok(res, { copies: [s.id], uploaded: [res.copies[0].id] });
  assert.equal((await d.get(s.id)).n, 'repo');
  assert.equal((await d.get(res.copies[0].id)).t, 'Zimní' + COPY_SUFFIX);
});

test('4.1 čekající smazání, v repu beze změny → smazat v repu, záznam pryč', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Zimní');
  const d = await synced(repo, s);
  d.remove(s.id);
  d.sync.markDeleted(s.id, s.t);
  assert.equal(d.rec(s.id).d, 1);
  ok(await d.sync.run(), { deletedRemote: [s.id] });
  assert.equal(repo.files.has(S.fileName(s.id)), false);
  assert.equal(d.rec(s.id), null);
  assert.equal(repo.log.at(-1).message, 'lyricon: smazáno – Zimní');
});

test('4.1 čekající smazání, v repu mezitím upravená → nemazat, stáhnout zpět (restored)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  d.remove(s.id);
  d.sync.markDeleted(s.id);
  remotePut(repo, edit(s, 'jinde'));
  ok(await d.sync.run(), { downloaded: [s.id], restored: [s.id] });
  assert.equal((await d.get(s.id)).n, 'jinde');
  assert.ok(repo.files.has(S.fileName(s.id)));
  assert.equal(d.rec(s.id).d, undefined);
});

test('4.1 čekající smazání, upravená jinde až mezi výpisem a smazáním (409) → stáhnout zpět', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  d.remove(s.id);
  d.sync.markDeleted(s.id);
  repo.before('remove', () => remotePut(repo, edit(s, 'těsně předtím')));
  ok(await d.sync.run(), { downloaded: [s.id], restored: [s.id] });
  assert.equal((await d.get(s.id)).n, 'těsně předtím');
});

test('4.1 záznam (i čekající smazání), v repu chybí, místně není → jen záznam pryč', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'), song('bbbbbbbbbb'), song('cccccccccc'));
  d.remove('aaaaaaaaaa');
  d.sync.markDeleted('aaaaaaaaaa');
  d.remove('bbbbbbbbbb');
  repo.del('aaaaaaaaaa.lyricon');
  repo.del('bbbbbbbbbb.lyricon');
  ok(await d.sync.run());
  assert.equal(d.rec('aaaaaaaaaa'), null);
  assert.equal(d.rec('bbbbbbbbbb'), null);
  assert.equal(d.provider.calls.remove, 0);
});

test('4.1 v repu nová píseň, místně nic → stáhnout', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const rev = remotePut(repo, s);
  const d = device(repo);
  ok(await d.sync.run(), { downloaded: [s.id] });
  assert.deepEqual(await d.get(s.id), s);
  assert.equal(d.rec(s.id).r, rev);
});

test('záznam bez čekajícího smazání, píseň místně chybí (smazaná mimo synchronizaci) → stáhne se zpět', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  d.remove(s.id);
  ok(await d.sync.run(), { downloaded: [s.id] });
  assert.equal(repo.files.has(S.fileName(s.id)), true);
});

test('Vrátit po smazání: unmarkDeleted, nebo píseň zpět v úložišti s d:1 → nic se nesmaže ani neodešle', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const t = song('bbbbbbbbbb');
  const d = await synced(repo, s, t);
  const url = d.storage.getItem(SONG + s.id);
  d.remove(s.id);
  d.sync.markDeleted(s.id);
  d.sync.unmarkDeleted(s.id);
  d.storage.setItem(SONG + s.id, url);
  // Druhá píseň: Vrátit v jiné kartě, která o synchronizaci neví (záznam zůstal s d:1).
  const urlT = d.storage.getItem(SONG + t.id);
  d.remove(t.id);
  d.sync.markDeleted(t.id);
  d.storage.setItem(SONG + t.id, urlT);
  const w = d.provider.calls.write;
  ok(await d.sync.run());
  assert.equal(d.provider.calls.write, w);
  assert.equal(d.provider.calls.remove, 0);
  assert.equal(d.rec(t.id).d, undefined);
  assert.equal(repo.files.size, 2);
});

test('Vrátit během mazání v repu → píseň se příště odešle znovu, nesmaže se', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  const url = d.storage.getItem(SONG + s.id);
  d.remove(s.id);
  d.sync.markDeleted(s.id);
  repo.before('remove', () => d.storage.setItem(SONG + s.id, url));
  ok(await d.sync.run(), { deletedRemote: [s.id] });
  ok(await d.sync.run(), { uploaded: [s.id] });
  assert.ok(repo.files.has(S.fileName(s.id)));
  assert.ok(await d.get(s.id));
});

// --- konflikty ----------------------------------------------------------------------

test('falešný konflikt: obě strany změněné na stejný obsah → převzít rev, žádná kopie', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  const s2 = edit(s, 'stejně');
  d.put(s2);
  const rev = remotePut(repo, { ...s2, u: s2.u + 5 });
  ok(await d.sync.run(), { adopted: [s.id] });
  assert.equal(d.rec(s.id).r, rev);
});

test('cizí zápis mezi výpisem a zápisem (409) → kopie; stejný obsah → jen převzít rev', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const t = song('bbbbbbbbbb');
  const d = await synced(repo, s, t);
  d.put(edit(s, 'tady'));
  d.put(edit(t, 'stejné'));
  // Pořadí id: aaaaaaaaaa, pak bbbbbbbbbb.
  repo.before('write', () => remotePut(repo, edit(s, 'jinde')));
  repo.before('write', () => {}); // zápis kopie
  repo.before('write', () => remotePut(repo, edit(t, 'stejné')));
  const res = await d.sync.run();
  ok(res, { copies: [s.id], uploaded: [res.copies[0].id], adopted: [t.id] });
  assert.equal((await d.get(s.id)).n, 'jinde');
  assert.equal((await d.get(res.copies[0].id)).n, 'tady');
  // Úplný výpis uprostřed průchodu: příště se nesmí věřit „beze změny“.
  assert.ok(d.storage.getItem(S.DIRTY_KEY));
  const res2 = await d.sync.run();
  ok(res2);
  assert.equal(res2.unchanged, false);
  assert.equal(d.storage.getItem(S.DIRTY_KEY), null);
});

test('poškozený soubor v repu (nebo s cizím id) → přeskočit a ohlásit, nic místně nemazat ani nepřepsat', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  const rec = d.rec(s.id);
  repo.put('aaaaaaaaaa.lyricon', '{"format":"lyricon","v":1,"song":{"id":"x"}}');
  repo.put('bbbbbbbbbb.lyricon', S.fileText(song('cccccccccc')));
  repo.put('README.md', 'ahoj');
  ok(await d.sync.run(), { broken: ['aaaaaaaaaa.lyricon', 'bbbbbbbbbb.lyricon'] });
  assert.deepEqual(await d.get(s.id), s);
  assert.deepEqual(d.rec(s.id), rec);
  assert.equal(await d.get('bbbbbbbbbb'), null);
  assert.equal(await d.get('cccccccccc'), null);
});

test('poškozený místní záznam se neodešle ani nepřepíše; průchod kvůli němu nezůstane nedokončený (review 7)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  remotePut(repo, s);
  const d = device(repo);
  d.storage.setItem(SONG + s.id, HREF + '#lc1.zpokazene');
  const res = await d.sync.run();
  ok(res, { badLocal: [s.id] });
  assert.equal(d.storage.getItem(SONG + s.id), HREF + '#lc1.zpokazene');
  assert.equal(d.storage.getItem(S.DIRTY_KEY), null);
  const res2 = await d.sync.run();
  assert.equal(res2.unchanged, true, 'příště stačí výpis „beze změny“');
  ok(res2, { badLocal: [s.id] });
});

test('poškozený soubor se hlásí i při výpisu beze změny a stejná verze se znovu nečte; opravený zmizí (review 3)', async () => {
  const repo = new FakeRepo();
  const d = device(repo);
  repo.put('aaaaaaaaaa.lyricon', 'není json');
  ok(await d.sync.run(), { broken: ['aaaaaaaaaa.lyricon'] });
  assert.equal(d.storage.getItem(S.DIRTY_KEY), null, 'poškozený soubor průchod nezablokuje');
  const reads = d.provider.calls.read;
  const res2 = await d.sync.run();
  assert.equal(res2.unchanged, true);
  ok(res2, { broken: ['aaaaaaaaaa.lyricon'] });
  // Jiný soubor se změnil → úplný výpis; poškozený ve stejné verzi se nečte znovu.
  remotePut(repo, song('bbbbbbbbbb'));
  ok(await d.sync.run(), { broken: ['aaaaaaaaaa.lyricon'], downloaded: ['bbbbbbbbbb'] });
  assert.equal(d.provider.calls.read, reads + 1, 'čte se jen nová píseň');
  // Opravený soubor: stáhne se a ze seznamu poškozených zmizí.
  remotePut(repo, song('aaaaaaaaaa'));
  ok(await d.sync.run(), { downloaded: ['aaaaaaaaaa'] });
  assert.equal(d.storage.getItem(S.BROKEN_KEY), null);
  ok(await d.sync.run());
});

test('soubor větší než limit se nečte, hlásí se jako poškozený (review 5)', async () => {
  const repo = new FakeRepo();
  const d = device(repo);
  remotePut(repo, song('aaaaaaaaaa'));
  const provider = { ...d.provider, async list(o) {
    const l = await d.provider.list(o);
    if (l.files) l.files = l.files.map((f) => ({ ...f, size: LC.util.LIMITS.fileBytes + 1 }));
    return l;
  } };
  const big = device(repo, { storage: d.storage, provider });
  ok(await big.sync.run(), { broken: ['aaaaaaaaaa.lyricon'] });
  assert.equal(d.provider.calls.read, 0);
});

test('opakovaný souběh při zápisu (409 pořád dokola) → píseň přeskočit, žádná chyba s interním kódem (review 6)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  d.put(edit(s, 'tady'));
  // Poskytovatel každý zápis odmítne jako souběh (někdo zapisuje pořád dokola).
  const provider = { ...d.provider, async write() {
    throw new S.SyncError('conflict', { status: 409 });
  } };
  const busy = device(repo, { storage: d.storage, provider });
  const res = await busy.sync.run();
  assert.equal(res.error, null);
  assert.ok(res.skipped.length >= 1, JSON.stringify(res.skipped));
  assert.notEqual(d.storage.getItem(S.DIRTY_KEY), null, 'příště úplný výpis');
});

test('slučování: kopie „(z odkazu)“ stejná jako píseň v repu se neodešle jako duplikát a splyne s ní; jiná kopie se odešle (review 4)', async () => {
  const repo = new FakeRepo();
  const orig = song('aaaaaaaaaa', 'Noční vlak');
  const v2 = edit(orig, 'v2');
  remotePut(repo, v2);
  const d = device(repo);
  d.put(orig); // stará verze pod původním id
  const same = { ...v2, id: 'bbbbbbbbbb', o: orig.id, f: 1, t: LC.importer.copyTitle(v2.t, NOW) };
  const other = { ...edit(orig, 'jiná'), id: 'cccccccccc', o: orig.id, f: 1, t: LC.importer.copyTitle(v2.t, NOW) };
  d.put(same);
  d.put(other);
  d.storage.setItem(LC.store.LAST_KEY, d.storage.getItem(SONG + same.id));
  const res = await d.sync.run();
  ok(res, { copies: [orig.id], uploaded: [res.copies[0] && res.copies[0].id, other.id], merged: ['bbbbbbbbbb>aaaaaaaaaa'] });
  const local = await d.songs();
  assert.equal(local.bbbbbbbbbb, undefined, 'stejná kopie zmizela');
  assert.equal(LC.canon.contentKey(local.aaaaaaaaaa), LC.canon.contentKey(v2), 'obsah je v knihovně pod původním id');
  assert.ok(local.cccccccccc, 'jiná kopie zůstala');
  assert.equal(repo.text('bbbbbbbbbb.lyricon'), undefined, 'žádný duplikát v repu');
  assert.equal(d.storage.getItem(LC.store.LAST_KEY), d.storage.getItem(SONG + orig.id), 'lyricon:last ukazuje na originál');
  ok(await d.sync.run());
  assert.equal(await d.sync.pending(), 0);
});

test('kopie „(z odkazu)“ stejná jako píseň v repu, originál místně jiný → konflikt, kopie i tak splyne s verzí z repa', async () => {
  const repo = new FakeRepo();
  const orig = song('aaaaaaaaaa', 'Noční vlak');
  const v2 = edit(orig, 'v2');
  remotePut(repo, v2);
  const d = device(repo);
  d.put(edit(orig, 'tady'));
  d.put({ ...v2, id: 'bbbbbbbbbb', o: orig.id, f: 1, t: LC.importer.copyTitle(v2.t, NOW) });
  const res = await d.sync.run();
  ok(res, { copies: [orig.id], uploaded: [res.copies[0] && res.copies[0].id], merged: ['bbbbbbbbbb>aaaaaaaaaa'] });
});

test('Duplikát synchronizované písně přejmenovaný zpět na stejný název nesplyne s originálem a odešle se (R1 v1.2)', async () => {
  const repo = new FakeRepo();
  const orig = song('aaaaaaaaaa', 'Noční vlak');
  const d = await synced(repo, orig);
  // Duplikovat (app.js duplicateSong): nové id, o = původní, bez f; uživatel vrátí název.
  const dup = { ...orig, id: 'bbbbbbbbbb', o: orig.id, u: orig.u + 5000 };
  d.put(dup);
  const res = await d.sync.run();
  ok(res, { uploaded: [dup.id] });
  assert.ok(await d.get(dup.id), 'duplikát zůstal v knihovně');
  assert.ok(repo.text('bbbbbbbbbb.lyricon'), 'duplikát je v repu');
  // Kopie ze souběhu karet (taky bez f) se stejným názvem a obsahem: totéž.
  const conc = { ...orig, id: 'cccccccccc', o: orig.id, u: orig.u + 6000 };
  d.put(conc);
  ok(await d.sync.run(), { uploaded: [conc.id] });
  assert.ok(await d.get(conc.id));
});

// --- smazání a pojistka -----------------------------------------------------------------

test('pojistka hromadného mazání: zmizí víc než polovina (a víc než 3) → místně nic nemazat; po potvrzení smazat', async () => {
  const repo = new FakeRepo();
  const ids = ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', 'eeeeeeeeee', 'ffffffffff'];
  const d = await synced(repo, ...ids.map((id) => song(id)));
  for (const id of ids.slice(0, 4)) repo.del(S.fileName(id));
  d.put(edit(song('eeeeeeeeee'), 'tady')); // ostatní řádky tabulky běží dál
  const res = await d.sync.run();
  ok(res, { held: ids.slice(0, 4), uploaded: ['eeeeeeeeee'] });
  assert.equal(res.massDelete, 4);
  assert.equal(Object.keys(await d.songs()).length, 6);
  assert.equal(repo.files.size, 2, 'nic se ani neodeslalo zpět');
  // Znovu bez potvrzení: pořád nic.
  ok(await d.sync.run(), { held: ids.slice(0, 4) });
  const res2 = await d.sync.run({ confirmMassDelete: true });
  ok(res2, { deletedLocal: ids.slice(0, 4) });
  assert.equal(res2.massDelete, 0);
  assert.equal(Object.keys(await d.songs()).length, 2);
});

test('pojistka nezasáhne: přesně polovina, nebo nejvýš 3 písně', async () => {
  const repo = new FakeRepo();
  const ids = ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', 'eeeeeeeeee', 'ffffffffff', 'gggggggggg', 'hhhhhhhhhh'];
  const d = await synced(repo, ...ids.map((id) => song(id)));
  for (const id of ids.slice(0, 4)) repo.del(S.fileName(id));
  ok(await d.sync.run(), { deletedLocal: ids.slice(0, 4) });
  const repo2 = new FakeRepo();
  const d2 = await synced(repo2, ...ids.slice(0, 4).map((id) => song(id)));
  for (const id of ids.slice(0, 3)) repo2.del(S.fileName(id));
  ok(await d2.sync.run(), { deletedLocal: ids.slice(0, 3) });
});

// --- slučování, obnova, odpojení -----------------------------------------------------------

test('první připojení se slučováním: jen v repu stáhnout, jen místně odeslat, rozdílné = kopie, nedotčená ukázka se neodešle', async () => {
  const repo = new FakeRepo();
  const both = song('aaaaaaaaaa', 'Společná');
  const diff = song('bbbbbbbbbb', 'Rozdílná');
  remotePut(repo, both);
  remotePut(repo, edit(diff, 'repo'));
  remotePut(repo, song('cccccccccc', 'Jen v repu'));
  const d = device(repo);
  d.put(both);
  d.put(edit(diff, 'místní'));
  d.put(song('dddddddddd', 'Jen místní'));
  const demo = LC.demo.create({ now: NOW + 5, id: 'eeeeeeeeee' });
  d.put(demo);
  const touched = run(LC.demo.create({ now: NOW, id: 'ffffffffff' }), { type: 'setSongNote', n: 'moje' }).song;
  d.put(touched);
  const res = await d.sync.run();
  ok(res, { adopted: ['aaaaaaaaaa'], copies: ['bbbbbbbbbb'], downloaded: ['cccccccccc'], uploaded: ['dddddddddd', 'ffffffffff', res.copies[0].id] });
  assert.equal(res.demo, 1);
  assert.equal(repo.files.has('eeeeeeeeee.lyricon'), false);
  assert.equal(await d.sync.pending(), 0, 'nedotčená ukázka nečeká na odeslání');
  assert.equal(Object.keys(await d.songs()).length, 7);
  assert.equal(repo.files.size, 6);
});

test('obnova do prázdného prohlížeče: všechno se stáhne, nic se nesmaže', async () => {
  const repo = new FakeRepo();
  const songs = ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc'].map((id) => song(id));
  await synced(repo, ...songs);
  const fresh = device(repo);
  ok(await fresh.sync.run(), { downloaded: songs.map((s) => s.id) });
  for (const s of songs) assert.deepEqual(await fresh.get(s.id), s);
  assert.equal(repo.files.size, 3);
});

test('odpojení (forget) smaže nastavení a záznamy, písně zůstanou; nová synchronizace nic nemaže', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'), song('bbbbbbbbbb'));
  d.storage.setItem(S.CONFIG_KEY, '{"p":"github"}');
  d.storage.setItem('lyricon:gh-token', 'jen-pro-test');
  d.storage.setItem('lyricon:persist-tip', '1');
  S.forget(d.storage);
  const keys = [...d.storage.map.keys()];
  assert.deepEqual(keys.filter((k) => k.startsWith('lyricon:sync')), []);
  assert.ok(keys.includes('lyricon:gh-token'), 'token maže kód nastavení (krok 3)');
  assert.ok(keys.includes('lyricon:persist-tip'));
  assert.equal(Object.keys(await d.songs()).length, 2);
  // Mezitím jinde smazaná píseň: bez záznamů se nesmaže, ale odešle zpět (slučování).
  repo.del('aaaaaaaaaa.lyricon');
  const d2 = device(repo, { storage: d.storage });
  ok(await d2.sync.run(), { adopted: ['bbbbbbbbbb'], uploaded: ['aaaaaaaaaa'] });
});

test('jiné úložiště (repo, složka) → staré záznamy neplatí, začíná se slučováním, nic se nemaže', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'), song('bbbbbbbbbb'), song('cccccccccc'), song('dddddddddd'));
  const other = new FakeRepo();
  const d2 = device(other, { storage: d.storage, id: 'repo-2' });
  ok(await d2.sync.run(), { uploaded: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd'] });
  assert.equal(other.files.size, 4);
  assert.equal(d.storage.getItem(S.OF_KEY), 'fake:repo-2');
});

test('D-a: odpojení v jiné kartě během průchodu (sync-of pryč, událost storage ještě nedorazila) → nic se nezapíše', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'));
  remotePut(repo, song('bbbbbbbbbb', 'Z jiného zařízení'));
  // Jiná karta odpojí (forget) těsně před čtením nové písně; tato karta o tom zatím neví.
  repo.before('read', async () => S.forget(d.storage));
  const res = await d.sync.run();
  assert.equal(res.error && res.error.code, 'stopped');
  assert.equal(d.storage.getItem(SONG + 'bbbbbbbbbb'), null, 'píseň se nezapsala');
  assert.deepEqual([...d.storage.map.keys()].filter((k) => k.startsWith(S.CONFIG_KEY)), [], 'žádný záznam ani sync-of');
  assert.equal((await d.sync.run()).error.code, 'stopped', 'zastavené zůstane');
  d.sync.markDeleted('aaaaaaaaaa', 'x');
  assert.equal(d.rec('aaaaaaaaaa'), null, 'ani čekající smazání');
});

test('D-a: zmizí připojení (connected, u GitHubu token) během průchodu → nic se nezapíše', async () => {
  const repo = new FakeRepo();
  remotePut(repo, song('aaaaaaaaaa'));
  let on = true;
  const d = device(repo, { connected: () => on });
  repo.before('read', async () => {
    on = false;
  });
  const res = await d.sync.run();
  assert.equal(res.error && res.error.code, 'stopped');
  assert.equal(d.storage.getItem(SONG + 'aaaaaaaaaa'), null);
  assert.equal(d.rec('aaaaaaaaaa'), null);
});

test('D-b: nové připojení (jiné nebo znovu stejné úložiště) začne úplným výpisem, starý ETag nevadí', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'), song('bbbbbbbbbb'));
  ok(await d.sync.run());
  ok(await d.sync.run());
  assert.equal(d.provider.calls.unchanged, 1, 'poskytovatel má ETag aktuálního výpisu');
  // Odpojit a smazat písně; poskytovatel si pamatuje ETag starého připojení (jako ETag zapsaný
  // starým připojením do nového nastavení).
  S.forget(d.storage);
  d.storage.map.clear();
  const again = device(repo, { storage: d.storage, provider: d.provider });
  const unchanged = d.provider.calls.unchanged;
  ok(await again.sync.run(), { downloaded: ['aaaaaaaaaa', 'bbbbbbbbbb'] });
  assert.equal(d.provider.calls.unchanged, unchanged, 'první výpis nového připojení není „beze změny“');
  // Další průchod už ETag smí použít.
  ok(await again.sync.run());
  assert.equal(d.provider.calls.unchanged, unchanged + 1);
});

// --- dvě zařízení, offline ------------------------------------------------------------------

test('dvě zařízení: střídavé úpravy, souběžná úprava → kopie, smazání se rozšíří, úprava vyhraje nad smazáním', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Noční vlak');
  const t = song('bbbbbbbbbb', 'Zimní');
  const A = await synced(repo, s, t);
  const B = device(repo);
  ok(await B.sync.run(), { downloaded: [s.id, t.id] });

  // A upraví, B stáhne.
  A.put(edit(s, 'A1'));
  ok(await A.sync.run(), { uploaded: [s.id] });
  ok(await B.sync.run(), { downloaded: [s.id] });
  assert.equal((await B.get(s.id)).n, 'A1');

  // B upraví, A stáhne.
  B.put(edit(await B.get(s.id), 'B1'));
  ok(await B.sync.run(), { uploaded: [s.id] });
  ok(await A.sync.run(), { downloaded: [s.id] });
  assert.equal((await A.get(s.id)).n, 'B1');

  // Obě offline upraví stejnou píseň: kdo první, ten v repu; druhé zařízení dostane kopii.
  A.put(edit(await A.get(s.id), 'A2'));
  B.put(edit(await B.get(s.id), 'B2'));
  ok(await A.sync.run(), { uploaded: [s.id] });
  const rb = await B.sync.run();
  ok(rb, { copies: [s.id], uploaded: [rb.copies[0].id] });
  ok(await A.sync.run(), { downloaded: [rb.copies[0].id] });
  for (const dev of [A, B]) {
    assert.equal((await dev.get(s.id)).n, 'A2');
    assert.equal((await dev.get(rb.copies[0].id)).n, 'B2');
  }

  // A smaže Zimní, B ji ještě nezměnila → zmizí i na B.
  A.remove(t.id);
  A.sync.markDeleted(t.id, t.t);
  ok(await A.sync.run(), { deletedRemote: [t.id] });
  ok(await B.sync.run(), { deletedLocal: [t.id] });
  assert.equal(await B.get(t.id), null);

  // B smaže Noční vlak, A ji mezitím upraví → vyhraje úprava na obou.
  B.remove(s.id);
  B.sync.markDeleted(s.id);
  A.put(edit(await A.get(s.id), 'A3'));
  ok(await A.sync.run(), { uploaded: [s.id] });
  ok(await B.sync.run(), { downloaded: [s.id], restored: [s.id] });
  assert.equal((await B.get(s.id)).n, 'A3');

  // Opačně: A smaže, B mezitím upraví a synchronizuje až po A → píseň se vrátí (kept).
  const c = rb.copies[0].id;
  A.remove(c);
  A.sync.markDeleted(c);
  B.put(edit(await B.get(c), 'B3'));
  ok(await A.sync.run(), { deletedRemote: [c] });
  ok(await B.sync.run(), { uploaded: [c], kept: [c] });
  ok(await A.sync.run(), { downloaded: [c] });
  assert.equal((await A.get(c)).n, 'B3');

  assert.deepEqual(Object.keys(await A.songs()).sort(), Object.keys(await B.songs()).sort());
  assert.equal(await A.sync.pending(), 0);
  assert.equal(await B.sync.pending(), 0);
});

test('offline: nic se nezkouší; úpravy čekají (pending) a po připojení se odešlou', async () => {
  const repo = new FakeRepo();
  let online = true;
  const s = song('aaaaaaaaaa');
  const d = device(repo, { online: () => online });
  d.put(s);
  ok(await d.sync.run(), { uploaded: [s.id] });
  online = false;
  d.put(edit(s, 'offline 1'));
  d.put(song('bbbbbbbbbb'));
  d.remove('aaaaaaaaaa');
  d.put(edit(s, 'offline 2'));
  const calls = { ...d.provider.calls };
  const res = await d.sync.run();
  assert.equal(res.error.code, 'gh-offline');
  assert.deepEqual(d.provider.calls, calls);
  assert.equal(await d.sync.pending(), 2);
  online = true;
  ok(await d.sync.run(), { uploaded: ['aaaaaaaaaa', 'bbbbbbbbbb'] });
  assert.equal((await remoteSong(repo, 'aaaaaaaaaa')).n, 'offline 2');
  assert.equal(await d.sync.pending(), 0);
});

test('výpadek uprostřed průchodu: chyba v error, hotové zůstane, příště úplný výpis a dokončení', async () => {
  const repo = new FakeRepo();
  const d = device(repo);
  for (const id of ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc']) d.put(song(id));
  repo.before('write', () => {});
  repo.before('write', () => {
    throw new S.SyncError('gh-offline');
  });
  const res = await d.sync.run();
  assert.equal(res.error.code, 'gh-offline');
  assert.deepEqual(res.uploaded, ['aaaaaaaaaa']);
  assert.ok(d.storage.getItem(S.DIRTY_KEY));
  assert.equal(await d.sync.pending(), 2);
  // Mezitím jiné zařízení přidá píseň; výpis nesmí odpovědět „beze změny“ podle starého stavu.
  remotePut(repo, song('dddddddddd'));
  const res2 = await d.sync.run();
  ok(res2, { uploaded: ['bbbbbbbbbb', 'cccccccccc'], downloaded: ['dddddddddd'] });
  assert.equal(res2.unchanged, false);
  assert.equal(d.storage.getItem(S.DIRTY_KEY), null);
});

test('chyba programu mimo poskytovatele → gh-server s původní výjimkou, průchod skončí', async () => {
  const repo = new FakeRepo();
  const d = device(repo);
  d.put(song('aaaaaaaaaa'));
  repo.before('list', () => {
    throw new TypeError('rozbité');
  });
  const res = await d.sync.run();
  assert.equal(res.error.code, 'gh-server');
  assert.ok(res.error.cause instanceof TypeError);
});

test('plné úložiště při stahování → chyba quota', async () => {
  const repo = new FakeRepo();
  remotePut(repo, song('aaaaaaaaaa'));
  const d = device(repo);
  const set = d.storage.setItem;
  d.storage.setItem = (k, v) => {
    if (k.startsWith(SONG)) throw new Error('QuotaExceededError');
    set(k, v);
  };
  const res = await d.sync.run();
  assert.equal(res.error.code, 'quota');
  assert.equal(d.rec('aaaaaaaaaa'), null);
});

// --- souběh karet ------------------------------------------------------------------------

test('píseň změněná v jiné kartě během průchodu se nepřepíše: přeskočit, dorovnat příště', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  remotePut(repo, edit(s, 'jinde'));
  // Během stahování uloží editor v jiné kartě úpravu.
  repo.before('read', () => d.put(edit(s, 'karta')));
  const res = await d.sync.run();
  ok(res, { skipped: [s.id] });
  assert.equal((await d.get(s.id)).n, 'karta');
  assert.ok(d.storage.getItem(S.DIRTY_KEY));
  // Další průchod: obě strany změněné → kopie, nic neztraceno.
  const res2 = await d.sync.run();
  ok(res2, { copies: [s.id], uploaded: [res2.copies[0].id] });
  assert.equal((await d.get(s.id)).n, 'jinde');
  assert.equal((await d.get(res2.copies[0].id)).n, 'karta');
});

test('nová píseň z repa, kterou mezitím jiná karta založila se stejným id → nepřepsat', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  remotePut(repo, edit(s, 'repo'));
  const d = device(repo);
  repo.before('read', () => d.put(edit(s, 'karta')));
  ok(await d.sync.run(), { skipped: [s.id] });
  assert.equal((await d.get(s.id)).n, 'karta');
});

test('Web Locks: druhá karta během průchodu dostane busy; v jedné kartě se sdílí běžící průchod', async () => {
  const repo = new FakeRepo();
  const held = new Set();
  const locks = {
    async request(name, opts, cb) {
      assert.equal(opts.ifAvailable, true);
      if (held.has(name)) return cb(null);
      held.add(name);
      try {
        return await cb({ name });
      } finally {
        held.delete(name);
      }
    },
  };
  const storage = memStorage();
  const t1 = device(repo, { storage, locks });
  const t2 = device(repo, { storage, locks });
  t1.put(song('aaaaaaaaaa'));
  const p1 = t1.sync.run();
  const p1b = t1.sync.run();
  const r2 = await t2.sync.run();
  assert.equal(r2.busy, true);
  assert.equal(t2.provider.calls.list, 0);
  const r1 = await p1;
  assert.equal(await p1b, r1);
  ok(r1, { uploaded: ['aaaaaaaaaa'] });
  assert.equal((await t2.sync.run()).busy, false);
});

test('potvrzení hromadného mazání během běžícího průchodu se nezahodí: po něm proběhne nový (review 1)', async () => {
  const repo = new FakeRepo();
  const ids = ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', 'eeeeeeeeee'];
  const d = await synced(repo, ...ids.map((id) => song(id)));
  for (const id of ids.slice(0, 4)) repo.del(S.fileName(id));
  const p1 = d.sync.run();
  const p2 = d.sync.run({ confirmMassDelete: true });
  const r1 = await p1;
  assert.equal(r1.massDelete, 4);
  const r2 = await p2;
  assert.notEqual(r2, r1);
  ok(r2, { deletedLocal: ids.slice(0, 4) });
});

test('bez Web Locks: dva průchody ve dvou kartách naráz nic neztratí, nezdvojí ani dočasně nesmažou (různá prokládání)', async () => {
  for (let round = 0; round < 40; round++) {
    const repo = new FakeRepo();
    const s = song('aaaaaaaaaa');
    const t = song('bbbbbbbbbb');
    const A = await synced(repo, s, t);
    A.put(edit(s, 'nové'));
    A.put(song('cccccccccc'));
    remotePut(repo, edit(t, 'jinde'));
    remotePut(repo, song('dddddddddd'));
    // Zpoždění operací poskytovatele podle kola: 0–3 kola smyčky událostí.
    let x = round + 1;
    const delay = () => {
      x = (x * 7 + 3) % 11;
      const n = x % 4;
      return new Promise((r) => {
        let i = 0;
        const step = () => (i++ >= n ? r() : setImmediate(step));
        step();
      });
    };
    const A2 = device(repo, { storage: A.storage, delay });
    const B = device(repo, { storage: A.storage, delay });
    const [r1, r2] = await Promise.all([A2.sync.run(), B.sync.run()]);
    for (const r of [r1, r2]) {
      assert.equal(r.error, null, 'kolo ' + round);
      assert.deepEqual(r.copies, [], 'kolo ' + round + ': stejný obsah na obou stranách není konflikt');
      assert.deepEqual(r.deletedLocal, [], 'kolo ' + round);
      assert.deepEqual(r.deletedRemote, [], 'kolo ' + round);
    }
    await A.sync.run();
    ok(await A.sync.run());
    const songs = await A.songs();
    assert.deepEqual(Object.keys(songs).sort(), ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd'], 'kolo ' + round);
    assert.equal(songs.aaaaaaaaaa.n, 'nové');
    assert.equal(songs.bbbbbbbbbb.n, 'jinde');
    assert.equal(repo.files.size, 4);
    assert.equal((await remoteSong(repo, 'aaaaaaaaaa')).n, 'nové');
    assert.equal(await A.sync.pending(), 0);
  }
});

test('píseň smazaná během odesílání → smazání platí a příště se provede i v repu', async () => {
  const repo = new FakeRepo();
  const d = device(repo);
  d.put(song('aaaaaaaaaa', 'Nová'));
  repo.before('write', () => {
    d.remove('aaaaaaaaaa');
    d.sync.markDeleted('aaaaaaaaaa'); // bez záznamu nic nezapíše
  });
  ok(await d.sync.run(), { uploaded: ['aaaaaaaaaa'] });
  assert.equal(d.rec('aaaaaaaaaa').d, 1);
  ok(await d.sync.run(), { deletedRemote: ['aaaaaaaaaa'] });
  assert.equal(repo.files.size, 0);
  assert.equal(repo.log.at(-1).message, 'lyricon: smazáno – Nová');
});

test('markDeleted bez záznamu nic nezapíše; pending počítá i čekající smazání', async () => {
  const repo = new FakeRepo();
  const d = await synced(repo, song('aaaaaaaaaa'));
  d.put(song('bbbbbbbbbb'));
  d.sync.markDeleted('bbbbbbbbbb');
  assert.equal(d.rec('bbbbbbbbbb'), null);
  d.remove('aaaaaaaaaa');
  d.sync.markDeleted('aaaaaaaaaa', 'x'.repeat(200));
  assert.equal(d.rec('aaaaaaaaaa').t.length, 80);
  assert.equal(await d.sync.pending(), 2);
});
