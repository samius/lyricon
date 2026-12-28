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

/**
 * Píseň se vzkazem „základ“: edit() ho pak přepíše (ne jen doplní), takže souběžné úpravy
 * nejdou sloučit a vznikne kopie (LC.merge.forSync 'changed').
 */
function clashing(s) {
  return run(s, { type: 'setSongNote', n: 'základ' }).song;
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
  const lists = ['downloaded', 'uploaded', 'adopted', 'copies', 'deletedLocal', 'deletedRemote', 'kept', 'restored', 'broken', 'skipped', 'held', 'merged', 'badLocal', 'joined'];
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

test('4.1 upravená na obou stranách (nejde sloučit) → konflikt: verze z repa pod původním id, místní jako kopie, nic neztraceno', async () => {
  const repo = new FakeRepo();
  const s = clashing(song('aaaaaaaaaa', 'Noční vlak'));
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
  const s = clashing(song('aaaaaaaaaa'));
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

test('poškozený místní záznam se neodešle ani nepřepíše; průchod kvůli němu nezůstane nedokončený', async () => {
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

test('poškozený soubor se hlásí i při výpisu beze změny a stejná verze se znovu nečte; opravený zmizí', async () => {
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

test('soubor větší než limit se nečte, hlásí se jako poškozený', async () => {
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

test('opakovaný souběh při zápisu (409 pořád dokola) → píseň přeskočit, žádná chyba s interním kódem', async () => {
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

test('slučování: kopie „(z odkazu)“ stejná jako píseň v repu se neodešle jako duplikát a splyne s ní; jiná kopie se odešle', async () => {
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

test('Duplikát synchronizované písně přejmenovaný zpět na stejný název nesplyne s originálem a odešle se', async () => {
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

/** Ukázka „Ranní tramvaj“ tak, jak ji skládaly dřívější verze aplikace (src/demo.js do změny ukázky). */
function legacyDemo(id) {
  const O = LC.ops;
  const o = { now: NOW };
  let s = LC.model.createSong({ id, t: LC.demo.LEGACY[0].TITLE, now: NOW });
  const text = ['Ranní tramvaj zvoní v mlze,', 'okna mají dech jak sklo,', 'v kapse lístek, v hlavě píseň,', 'co mi v noci uteklo.', '', 'Refrén:', 'Jedu dál a město zpívá,', 'každá zastávka má svůj hlas.'].join('\n');
  const first = s.p[0].i;
  s = O.apply(s, { type: 'insertParts', index: 0, parts: LC.paste.parseText(text) }, o).song;
  s = O.apply(s, { type: 'deletePart', part: first }, o).song;
  const [, l2, , l4, r1] = LC.model.lineOrder(s);
  const B1 = s.r[l2].m;
  const D1 = s.r[l4].m;
  const op = (x) => {
    const res = O.apply(s, x, o);
    s = res.song;
    return res.created[0];
  };
  const B2 = op({ type: 'addVariant', line: l2, x: 'na skle kreslím prstem kruh,' });
  const D2 = op({ type: 'addVariant', line: l4, x: 'co si v noci zpíval vzduch.' });
  const R2 = op({ type: 'addVariant', line: r1, x: 'Jedu dál, i když se stmívá,' });
  op({ type: 'setHeart', variant: B1, h: true });
  op({ type: 'setHeart', variant: D2, h: true });
  op({ type: 'setHeart', variant: R2, h: true });
  op({ type: 'setVariantNote', variant: B2, n: 'Kruh na skle – možná moc kreslené? Rozhodnu se podle refrénu.' });
  const K1 = op({ type: 'addCombo', m: { [l2]: B1, [l4]: D1 }, t: 'Rým sklo – uteklo' });
  op({ type: 'addCombo', m: { [l2]: B2, [l4]: D2 }, t: 'Rým kruh – vzduch' });
  op({ type: 'setComboHeart', combo: K1, h: true });
  op({ type: 'setSongNote', n: 'Ukázka: řádky s číslem v okraji mají víc variant. Čipy nad slokou přepnou celou dvojici rýmů naráz.' });
  return s;
}

test('starší ukázka Ranní tramvaj: otisk LC.demo.LEGACY sedí, nedotčená se neodešle, upravená ano', async () => {
  const old = legacyDemo('gggggggggg');
  assert.equal(LC.canon.contentKey(old), LC.demo.LEGACY[0].KEY);
  const repo = new FakeRepo();
  const d = device(repo);
  d.put(old);
  d.put(run(legacyDemo('hhhhhhhhhh'), { type: 'setSongNote', n: 'moje' }).song);
  d.put(run(legacyDemo('iiiiiiiiii'), { type: 'setHeart', variant: old.r[LC.model.lineOrder(old)[0]].m, h: true }).song);
  const res = await d.sync.run();
  ok(res, { uploaded: ['hhhhhhhhhh', 'iiiiiiiiii'] });
  assert.equal(res.demo, 1);
  assert.equal(repo.files.has('gggggggggg.lyricon'), false);
  assert.equal(await d.sync.pending(), 0, 'nedotčená starší ukázka nečeká na odeslání');
});

/** Marešův song před zapnutím důrazných slabik: stejný text bez značek důrazu a bez `st` a `sy`. */
function demoBeforeStress(id) {
  const s = LC.demo.create({ now: NOW, id });
  const a = {};
  for (const [k, v] of Object.entries(s.a)) a[k] = { ...v, x: LC.stress.readText(v.x) };
  const out = { ...s, a };
  delete out.st;
  delete out.sy;
  return out;
}

test('ukázka Marešův song z verze před důrazem: otisk v LC.demo.LEGACY, nedotčená se neodešle, upravená ano', async () => {
  const old = demoBeforeStress('jjjjjjjjjj');
  assert.equal(old.t, LC.demo.TITLE);
  assert.equal(LC.canon.contentKey(old), LC.demo.LEGACY[1].KEY);
  assert.notEqual(LC.canon.contentKey(LC.demo.create({ now: NOW })), LC.demo.LEGACY[1].KEY);
  const repo = new FakeRepo();
  const d = device(repo);
  d.put(old);
  d.put(run(demoBeforeStress('kkkkkkkkkk'), { type: 'setSongNote', n: 'moje' }).song);
  d.put(LC.demo.create({ now: NOW, id: 'llllllllll' }));
  const res = await d.sync.run();
  ok(res, { uploaded: ['kkkkkkkkkk'] });
  assert.equal(res.demo, 2);
  assert.equal(repo.files.has('jjjjjjjjjj.lyricon'), false);
  assert.equal(repo.files.has('llllllllll.lyricon'), false);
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
  const s = clashing(song('aaaaaaaaaa'));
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

test('potvrzení hromadného mazání během běžícího průchodu se nezahodí: po něm proběhne nový', async () => {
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

// --- sloučení souběžných úprav (kapela a, 2. část) ------------------------------------------

/** Úprava operací s posunutým časem. */
function op(s, o) {
  return { ...run(s, o).song, u: s.u + 1000 };
}

/** Texty všech znění písně (seřazené). */
function texts(s) {
  return Object.values(s.a).map((v) => v.x).sort();
}

test('souběžné přídavky na obou stranách → sloučí se pod původním id, žádná kopie, odešle se jednou', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Noční vlak');
  const [l1, l2] = LC.model.lineOrder(s);
  const d = await synced(repo, s);
  d.put({ ...op(op(s, { type: 'addVariant', line: l1, x: 'tady' }), { type: 'setTags', tags: ['folk'] }), ui: { w: 'r', s: l2 } });
  const theirs = op(op(s, { type: 'addVariant', line: l2, x: 'jinde' }), { type: 'setSongNote', n: 'vzkaz', b: 'JN' });
  const rev = remotePut(repo, theirs);
  const log = repo.log.length;
  const res = await d.sync.run();
  ok(res, { joined: [s.id], uploaded: [s.id] });
  const out = await d.get(s.id);
  assert.deepEqual(texts(out), ['druhý řádek', 'jinde', 'první řádek', 'tady']);
  assert.deepEqual(out.g, ['folk']);
  assert.equal(out.n, 'vzkaz');
  assert.equal(out.t, 'Noční vlak');
  // Verze z repu je základ i s ID, místní stav prohlížeče zůstal (řádek z base má stejné id).
  for (const [vid, v] of Object.entries(theirs.a)) assert.equal(out.a[vid].x, v.x);
  assert.deepEqual(out.ui, { w: 'r', s: l2 });
  assert.equal(repo.log.length, log + 1, 'jeden zápis');
  assert.notEqual(d.rec(s.id).r, rev);
  assert.equal(LC.canon.contentKey(await remoteSong(repo, s.id)), LC.canon.contentKey(out));
  assert.equal(await d.sync.pending(), 0);
  ok(await d.sync.run());
  assert.equal(repo.log.length, log + 1);
});

test('sloučení: počet slabik u řádků zapnutý v jednom zařízení + přídavek v jiném → sloučí se se zapnutým, žádná kopie', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa', 'Noční vlak');
  const [, l2] = LC.model.lineOrder(s);
  const d = await synced(repo, s);
  d.put(op(s, { type: 'setSyllableMode', on: true }));
  remotePut(repo, op(s, { type: 'addVariant', line: l2, x: 'jinde' }));
  ok(await d.sync.run(), { joined: [s.id], uploaded: [s.id] });
  const out = await d.get(s.id);
  assert.equal(out.sy, 1);
  assert.deepEqual(texts(out), ['druhý řádek', 'jinde', 'první řádek']);
  assert.equal((await remoteSong(repo, s.id)).sy, 1);
  // Vypnutí jinde (verze z repu se zapnutým = base) se taky přijme.
  remotePut(repo, op(await remoteSong(repo, s.id), { type: 'setSyllableMode', on: false }));
  ok(await d.sync.run(), { downloaded: [s.id] });
  assert.equal((await d.get(s.id)).sy, undefined);
});

test('sloučení: hlasy z obou zařízení a nové Rozhodnuto se sloučí; odebraný hlas proti přídavku jinde = kopie', async () => {
  const repo = new FakeRepo();
  const s0 = song('aaaaaaaaaa', 'Noční vlak');
  const [l1, l2] = LC.model.lineOrder(s0);
  const s = op(s0, { type: 'setVote', variant: s0.r[l1].m, by: 'JN', on: true });
  const d = await synced(repo, s);
  d.put(op(op(s, { type: 'setVote', variant: s.r[l1].m, by: 'TK', on: true }), { type: 'setDecided', line: l2, d: true }));
  remotePut(repo, op(s, { type: 'setVote', variant: s.r[l2].m, by: 'PM', on: true }));
  ok(await d.sync.run(), { joined: [s.id], uploaded: [s.id] });
  const out = await d.get(s.id);
  assert.deepEqual(out.a[s.r[l1].m].hb, ['JN', 'TK']);
  assert.deepEqual(out.a[s.r[l2].m].hb, ['PM']);
  assert.equal(out.r[l2].d, 1);
  assert.equal(LC.canon.contentKey(await remoteSong(repo, s.id)), LC.canon.contentKey(out));
  // Vzatý hlas tady, přídavek jinde: sloučení by hlas vrátilo → kopie jako dřív.
  d.put(op(out, { type: 'setVote', variant: s.r[l1].m, by: 'TK', on: false }));
  remotePut(repo, op(await remoteSong(repo, s.id), { type: 'addVariant', line: l1, x: 'jinde' }));
  const res = await d.sync.run();
  assert.deepEqual(res.joined, []);
  assert.equal(res.copies.length, 1);
});

test('sloučení: výběr na místně přidaném řádku se zahodí (řádek má po sloučení jiné id)', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  const mine = op(s, { type: 'insertLine', part: s.p[0].i, index: 2, text: 'tady' });
  const added = mine.p[0].r[2];
  d.put({ ...mine, ui: { s: added } });
  remotePut(repo, op(s, { type: 'insertLine', part: s.p[0].i, index: 0, text: 'jinde' }));
  ok(await d.sync.run(), { joined: [s.id], uploaded: [s.id] });
  const out = await d.get(s.id);
  assert.deepEqual(LC.model.lineOrder(out).map((l) => out.a[out.r[l].m].x), ['jinde', 'první řádek', 'druhý řádek', 'tady']);
  assert.equal(out.ui, undefined);
});

test('nejde sloučit → kopie jako dřív: změna hlavní volby, názvu, přepsaný text, smazaný řádek, spor nových řádků', async () => {
  const cases = {
    'hlavní volba': (s, [l1]) => op(op(s, { type: 'addVariant', line: l1, x: 'nové' }), { type: 'setMain', line: l1, variant: op(s, { type: 'addVariant', line: l1, x: 'nové' }).r[l1].v[1] }),
    'název': (s) => op(s, { type: 'setTitle', t: 'Jiný název' }),
    'přepsaný text': (s, [l1]) => op(s, { type: 'setText', variant: s.r[l1].m, x: 'opraveno' }),
    'smazaný řádek': (s, [, l2]) => op(s, { type: 'deleteLine', line: l2 }),
    'přepsaný vzkaz': (s) => op(s, { type: 'setSongNote', n: 'jiný' }),
  };
  for (const [name, change] of Object.entries(cases)) {
    for (const side of ['místně', 'v repu']) {
      const repo = new FakeRepo();
      const s = op(song('aaaaaaaaaa', 'Píseň'), { type: 'setSongNote', n: 'vzkaz' });
      const lines = LC.model.lineOrder(s);
      const d = await synced(repo, s);
      const changed = change(s, lines);
      const added = op(s, { type: 'addVariant', line: lines[1], x: 'přídavek' });
      d.put(side === 'místně' ? changed : added);
      remotePut(repo, side === 'místně' ? added : changed);
      const res = await d.sync.run();
      const msg = name + ' ' + side;
      assert.equal(res.error, null, msg);
      assert.deepEqual(res.joined, [], msg);
      assert.deepEqual(res.copies.map((c) => c.from), [s.id], msg);
      // Nic neztraceno: verze z repu pod id, místní v kopii.
      assert.equal(LC.canon.contentKey(await d.get(s.id)), LC.canon.contentKey(side === 'místně' ? added : changed), msg);
      assert.equal(LC.canon.contentKey(await d.get(res.copies[0].id)), LC.canon.contentKey(side === 'místně' ? changed : added), msg);
    }
  }
  // Oba přidali stejný nový řádek se dvěma zněními, každý s jiným hlavním = spor hlavní volby → kopie.
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const d = await synced(repo, s);
  const added = op(s, { type: 'insertLine', part: s.p[0].i, index: 1, text: 'nový' });
  const nl = added.p[0].r[1];
  const two = op(added, { type: 'addVariant', line: nl, x: 'jiný' });
  const mine = op(two, { type: 'setMain', line: nl, variant: two.r[nl].v[1] });
  d.put(mine);
  remotePut(repo, two);
  assert.equal(LC.merge.forSync(s, mine, two).reason, 'conflict');
  const res = await d.sync.run();
  ok(res, { copies: [s.id], uploaded: [res.copies[0].id] });
});

test('sloučení potřebuje starou verzi: bez záznamu, s chybějícím blobem nebo jiným otiskem → kopie', async () => {
  for (const how of ['bez záznamu', 'blob chybí', 'jiný otisk']) {
    const repo = new FakeRepo();
    const s = song('aaaaaaaaaa');
    const [l1, l2] = LC.model.lineOrder(s);
    let d;
    if (how === 'bez záznamu') {
      remotePut(repo, s);
      d = device(repo);
    } else d = await synced(repo, s);
    const rec = d.rec(s.id);
    if (how === 'blob chybí') repo.blobs.delete(rec.r);
    if (how === 'jiný otisk') d.storage.setItem(S.REC_PREFIX + s.id, JSON.stringify({ r: rec.r, h: 'f0000000000000000' }));
    d.put(op(s, { type: 'addVariant', line: l1, x: 'tady' }));
    remotePut(repo, op(s, { type: 'addVariant', line: l2, x: 'jinde' }));
    const res = await d.sync.run();
    assert.equal(res.error, null, how);
    assert.deepEqual(res.joined, [], how);
    assert.equal(res.copies.length, 1, how);
  }
});

test('sloučení: výpadek při čtení staré verze ukončí průchod bez zápisu, příště se sloučí', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const [l1, l2] = LC.model.lineOrder(s);
  const d = await synced(repo, s);
  const mine = op(s, { type: 'addVariant', line: l1, x: 'tady' });
  d.put(mine);
  remotePut(repo, op(s, { type: 'addVariant', line: l2, x: 'jinde' }));
  repo.before('read', () => {}); // verze z repu
  repo.before('read', () => {
    throw new S.SyncError('gh-offline');
  });
  const res = await d.sync.run();
  assert.equal(res.error.code, 'gh-offline');
  assert.equal(LC.canon.contentKey(await d.get(s.id)), LC.canon.contentKey(mine), 'místní beze změny');
  ok(await d.sync.run(), { joined: [s.id], uploaded: [s.id] });
});

test('sloučení: selhání zápisu uprostřed → sloučená verze zůstane místně a odešle se příště; nový souběh se sloučí znovu', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const [l1, l2] = LC.model.lineOrder(s);
  const d = await synced(repo, s);
  d.put(op(s, { type: 'addVariant', line: l1, x: 'tady' }));
  const theirs = op(s, { type: 'addVariant', line: l2, x: 'jinde' });
  remotePut(repo, theirs);
  repo.before('write', () => {
    throw new S.SyncError('gh-offline');
  });
  const res = await d.sync.run();
  assert.equal(res.error.code, 'gh-offline');
  assert.deepEqual(res.joined, [s.id]);
  assert.deepEqual(texts(await d.get(s.id)), ['druhý řádek', 'jinde', 'první řádek', 'tady']);
  assert.equal(await d.sync.pending(), 1);
  // Mezitím další přídavek v repu (nad verzí z repu): sloučí se znovu, nic se nezdvojí.
  remotePut(repo, op(theirs, { type: 'addVariant', line: l1, x: 'potřetí' }));
  ok(await d.sync.run(), { joined: [s.id], uploaded: [s.id] });
  const out = await d.get(s.id);
  assert.deepEqual(texts(out), ['druhý řádek', 'jinde', 'potřetí', 'první řádek', 'tady']);
  assert.equal(LC.canon.contentKey(await remoteSong(repo, s.id)), LC.canon.contentKey(out));
  ok(await d.sync.run());
});

test('sloučení: 409 na odeslání sloučené verze → nové sloučení; píseň je v joined jednou', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const [l1, l2] = LC.model.lineOrder(s);
  const d = await synced(repo, s);
  d.put(op(s, { type: 'addVariant', line: l1, x: 'tady' }));
  const theirs = op(s, { type: 'addVariant', line: l2, x: 'jinde' });
  remotePut(repo, theirs);
  // Těsně před odesláním sloučené verze přibude v repu další přídavek → 409 → sloučit znovu.
  repo.before('write', () => remotePut(repo, op(theirs, { type: 'addVariant', line: l1, x: 'potřetí' })));
  const res = await d.sync.run();
  ok(res, { joined: [s.id], uploaded: [s.id] });
  assert.deepEqual(res.joined, [s.id], 'jednou');
  const out = await d.get(s.id);
  assert.deepEqual(texts(out), ['druhý řádek', 'jinde', 'potřetí', 'první řádek', 'tady']);
  assert.equal(LC.canon.contentKey(await remoteSong(repo, s.id)), LC.canon.contentKey(out));
  ok(await d.sync.run());
});

test('sloučení: 409 na odeslání sloučené verze a novější verze nejde sloučit → jen kopie, ne joined', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const [l1, l2] = LC.model.lineOrder(s);
  const d = await synced(repo, s);
  d.put(op(s, { type: 'addVariant', line: l1, x: 'tady' }));
  const theirs = op(s, { type: 'addVariant', line: l2, x: 'jinde' });
  remotePut(repo, theirs);
  const renamed = op(theirs, { type: 'setTitle', t: 'Jiný název' });
  repo.before('write', () => remotePut(repo, renamed));
  const res = await d.sync.run();
  ok(res, { copies: [s.id], uploaded: [res.copies[0].id] });
  assert.equal(LC.canon.contentKey(await d.get(s.id)), LC.canon.contentKey(renamed));
  assert.deepEqual(texts(await d.get(res.copies[0].id)), ['druhý řádek', 'jinde', 'první řádek', 'tady']);
});

test('sloučení: smazání na jedné straně a přídavek na druhé → beze změny (přídavek vyhraje, nic dalšího se nemaže)', async () => {
  // Smazáno v repu, tady přidáno → odešle se zpět (kept).
  let repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const [l1] = LC.model.lineOrder(s);
  let d = await synced(repo, s, song('bbbbbbbbbb'));
  d.put(op(s, { type: 'addVariant', line: l1, x: 'tady' }));
  repo.del(S.fileName(s.id));
  ok(await d.sync.run(), { uploaded: [s.id], kept: [s.id] });
  // Smazáno tady, v repu přidáno → stáhne se zpět (restored).
  repo = new FakeRepo();
  d = await synced(repo, s);
  d.remove(s.id);
  d.sync.markDeleted(s.id, s.t);
  remotePut(repo, op(s, { type: 'addVariant', line: l1, x: 'jinde' }));
  ok(await d.sync.run(), { downloaded: [s.id], restored: [s.id] });
  assert.ok(texts(await d.get(s.id)).includes('jinde'));
});

test('dvě zařízení, 3 kola souběžných přídavků (A, B, A): stejný obsah, nic nezdvojené, pak žádné zápisy', async () => {
  const repo = new FakeRepo();
  const s = song('aaaaaaaaaa');
  const A = await synced(repo, s);
  const B = device(repo);
  ok(await B.sync.run(), { downloaded: [s.id] });
  for (let k = 1; k <= 3; k++) {
    for (const [dev, who] of [[A, 'TK'], [B, 'JN']]) {
      const cur = await dev.get(s.id);
      const [l1] = LC.model.lineOrder(cur);
      let next = op(cur, { type: 'addVariant', line: l1, x: who + ' ' + k });
      next = op(next, { type: 'setVariantNote', variant: next.r[l1].v.at(-1), n: 'pozn ' + who + k, b: who });
      next = op(next, { type: 'setSongNote', n: (cur.n ? cur.n + '\n\n' : '') + who + ' ' + k, b: who === 'TK' ? 'TK' : cur.nb });
      dev.put(next);
    }
    ok(await A.sync.run(), { uploaded: [s.id] });
    ok(await B.sync.run(), { joined: [s.id], uploaded: [s.id] });
    ok(await A.sync.run(), { downloaded: [s.id] });
  }
  const a = await A.get(s.id);
  const b = await B.get(s.id);
  assert.equal(LC.canon.contentKey(a), LC.canon.contentKey(b));
  const t = texts(a);
  assert.equal(new Set(t).size, t.length, 'žádné zdvojené znění');
  for (let k = 1; k <= 3; k++) for (const who of ['TK', 'JN']) assert.ok(t.includes(who + ' ' + k));
  const notes = Object.values(a.a).filter((v) => v.n).map((v) => v.n);
  assert.equal(notes.length, 6);
  for (const n of notes) assert.match(n, /^pozn (TK|JN)\d$/);
  const paras = a.n.split('\n\n').map((p) => p.replace(/^[A-Z]{2}: /, ''));
  assert.equal(new Set(paras).size, paras.length, 'vzkaz bez zdvojení: ' + a.n);
  assert.equal(paras.length, 6);
  const log = repo.log.length;
  for (const dev of [A, B, A, B]) ok(await dev.sync.run());
  assert.equal(repo.log.length, log);
});

// --- vlastnosti: sloučení v synchronizaci na náhodných úpravách dvou zařízení -----------------

function xorshift(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

const WORDS = ['svítá', 'město', 'tma', 'ráno', 'most', 'řeka', 'ulice', 'spí', 'dál', 'zpívej'];

/**
 * Složená úprava pro fuzz akordů: akord za koncem předchozího řádku (délka + 0…4), akord na pozici 0
 * řádku `lid`, pak joinLine. Null, když řádek nemá předchozí řádek ve stejné části.
 * @returns {object[] | null}
 */
function joinWithChords(song, lid, rand, pick) {
  const part = song.p.find((p) => p.r.includes(lid));
  const idx = part ? part.r.indexOf(lid) : -1;
  if (idx < 1) return null;
  const prev = song.r[part.r[idx - 1]];
  const at = Array.from(song.a[prev.m].x).length + Math.floor(rand() * 5);
  return [
    { type: 'setChord', variant: prev.m, at, chord: pick(['Am', 'G', 'C', 'F#m']) },
    { type: 'setChord', variant: song.r[lid].m, at: 0, chord: pick(['Am', 'G', 'C']) },
    { type: 'joinLine', line: lid },
  ];
}

/**
 * Náhodné platné úpravy jednoho zařízení; additive = jen přídavky (ty se mají sloučit).
 * band = i hlasy a Rozhodnuto, chords = i akordy (jen na vyžádání, ať se náhodné řady starších seedů nemění).
 */
function randomEdits(song, rand, n, who, additive, band = false, chords = false) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const word = () => pick(WORDS) + ' ' + pick(WORDS);
  for (let k = 0; k < n; k++) {
    const lines = LC.model.lineOrder(song);
    const lid = pick(lines);
    const vid = pick(song.r[lid].v);
    const add = [
      () => ({ type: 'addVariant', line: lid, x: word() }),
      () => ({ type: 'insertLine', part: pick(song.p).i, index: Math.floor(rand() * 4), text: word() }),
      () => ({ type: 'addPart', index: Math.floor(rand() * (song.p.length + 1)), t: pick(['Most', 'Sloka 3', 'Outro']), lines: [word(), word()] }),
      () => ({ type: 'setHeart', variant: vid, h: true }),
      () => ({ type: 'setVariantNote', variant: vid, n: (song.a[vid].n ? song.a[vid].n + ' ' : '') + word(), b: song.a[vid].n ? song.a[vid].nb : who }),
      () => ({ type: 'addCombo', lines: [pick(lines), pick(lines), pick(lines)] }),
      () => ({ type: 'setTags', tags: (song.g || []).concat([pick(WORDS)]) }),
      () => ({ type: 'setSongNote', n: (song.n ? song.n + '\n\n' : '') + word(), b: song.n ? song.nb : who }),
      // Přízvuky (docs/url-format.md kap. 2b): režim důrazu na jedné straně se přijme, nový ruční počet slabik je přídavek.
      () => ({ type: 'setStressMode', on: !song.st }),
      () => ({ type: 'setSyllableMode', on: !song.sy }),
      () => (song.a[vid].sy ? null : { type: 'setSyllables', variant: vid, n: 1 + Math.floor(rand() * 9) }),
      // Hlasy a Rozhodnuto (kapela): nový hlas a nové rozhodnutí jsou přídavky.
      ...(band ? [
        () => ({ type: 'setVote', variant: vid, by: who, on: true }),
        () => ({ type: 'setVote', variant: vid, by: pick(['AB', 'PM']), on: true }),
        () => ({ type: 'setDecided', line: lid, d: true }),
      ] : []),
      // Akordy (třícestně jako st): změna akordů na jedné straně se sloučí, dvě různé změny téže varianty = kopie.
      ...(chords ? [
        () => ({ type: 'setChord', variant: vid, at: Math.floor(rand() * 8), chord: pick(['Am', 'G', 'C', 'F#m', 'N.C.', '']) }),
        // Často na konci textu a za ním (čekající akordy, at až délka + 4) a na začátku dalšího řádku.
        () => {
          const len = Array.from(song.a[vid].x).length;
          return { type: 'setChord', variant: vid, at: rand() < 0.5 ? len + Math.floor(rand() * 5) : Math.floor(rand() * (len + 5)), chord: pick(['Am', 'G', 'C', 'F#m', 'N.C.']) };
        },
        () => {
          const next = lines[lines.indexOf(lid) + 1];
          return next ? { type: 'setChord', variant: song.r[next].m, at: 0, chord: pick(['Am', 'G', 'C']) } : null;
        },
        () => ({ type: 'transposeChords', n: 1 + Math.floor(rand() * 11) }),
        () => ({ type: 'transposeChords', n: -1, variant: vid }),
      ] : []),
    ];
    const other = [
      () => ({ type: 'setText', variant: vid, x: word() }),
      () => ({ type: 'setMain', line: lid, variant: vid }),
      () => ({ type: 'setHeart', variant: vid, h: false }),
      () => ({ type: 'deleteVariant', variant: vid }),
      () => ({ type: 'deleteLine', line: lid }),
      () => ({ type: 'setTitle', t: word() }),
      () => ({ type: 'setLanguage', lg: pick(['cs', 'en', 'sk']) }),
      () => ({ type: 'setSyllables', variant: vid, n: rand() < 0.3 ? null : Math.floor(rand() * 9) }),
      ...(band ? [
        () => ({ type: 'setVote', variant: vid, by: who, on: false }),
        () => ({ type: 'setDecided', line: lid, d: false }),
      ] : []),
      // Rozdělení a spojení řádků s akordy (akordy jdou s textem).
      ...(chords ? [
        () => ({ type: 'splitLine', line: lid, at: Math.floor(rand() * 12) }),
        () => ({ type: 'joinLine', line: lid }),
        // Složená úprava: akord za koncem předchozího řádku, akord na začátku tohoto, pak spojení řádků.
        () => joinWithChords(song, lid, rand, pick),
      ] : []),
    ];
    try {
      const o = pick(additive || rand() < 0.7 ? add : other)();
      if (o) song = (Array.isArray(o) ? o : [o]).reduce((cur, x) => op(cur, x), song);
    } catch {
      /* neplatná operace – přeskočit */
    }
    for (const x of [...Object.values(song.a), ...Object.values(song.r)]) {
      if (x.k !== undefined) assert.ok(LC.validate.validChords(x.k), 'po op: platné akordy ' + JSON.stringify(x.k));
    }
  }
  return song;
}

/** Texty znění, štítky a odstavce poznámek, které musí po synchronizaci někde být. */
function atoms(s) {
  const out = new Set();
  for (const v of Object.values(s.a)) {
    out.add('x:' + v.x);
    for (const p of (v.n || '').split(/\s+/)) if (p) out.add('n:' + p);
    if (v.sy) out.add('sy:' + v.x + ':' + v.sy[0]);
    if (v.k) out.add('k:' + v.x + ':' + JSON.stringify(v.k));
    for (const by of v.hb || []) out.add('hb:' + v.x + ':' + by);
  }
  for (const g of s.g || []) out.add('g:' + g.toLowerCase());
  for (const p of (s.n || '').split(/\s+/)) if (p) out.add('n:' + p);
  return out;
}

test('vlastnosti: dvě zařízení s náhodnými souběžnými úpravami → nic nezmizí, konvergence, žádné nekonečné zápisy', async () => {
  // Víc případů: SYNC_MERGE_SEEDS=1-3000 npm test (výchozí 1-150, 1001-1075 a 2001-2075). Seedy nad 1000 přidávají
  // hlasy a Rozhodnuto (jako MERGE_SEEDS v test/merge.test.js), nad 2000 i akordy, takže 1-3000 je zahrne.
  const [from, to] = (process.env.SYNC_MERGE_SEEDS || '1-150').split('-').map(Number);
  const extra = process.env.SYNC_MERGE_SEEDS ? [] : [1001, 2001].flatMap((f) => Array.from({ length: 75 }, (_, i) => f + i));
  const seeds = [...Array.from({ length: to - from + 1 }, (_, i) => from + i), ...extra];
  let joined = 0;
  let copies = 0;
  for (const seed of seeds) {
    const msg = 'seed ' + seed;
    const band = seed > 1000;
    const chords = seed > 2000;
    const rand = xorshift(seed * 7919);
    const additive = seed % 2 === 0;
    const repo = new FakeRepo();
    const base = song('aaaaaaaaaa', 'Nad městem', 'Ulice prázdné jsou\nJeště je tma\n\nAť zůstane tma\nA ráno nás nenajde');
    const A = await synced(repo, base);
    const B = device(repo);
    ok(await B.sync.run(), { downloaded: [base.id] });
    const a = randomEdits(base, rand, 1 + Math.floor(rand() * 12), 'TK', additive, band, chords);
    const b = randomEdits(base, rand, 1 + Math.floor(rand() * 12), 'JN', additive, band, chords);
    A.put(a);
    B.put(b);
    // Musí zůstat všechno ze zařízení, které píseň změnilo (nezměněná strana převezme druhou i se smazáním).
    const changed = (x) => x.t !== base.t || LC.canon.contentKey(x) !== LC.canon.contentKey(base);
    const want = new Set([...(changed(a) ? atoms(a) : []), ...(changed(b) ? atoms(b) : [])]);
    for (const dev of [A, B, A, B]) {
      const r = await dev.sync.run();
      assert.equal(r.error, null, msg + ' ' + (r.error && r.error.code + ' ' + (r.error.cause && r.error.cause.stack)));
      joined += r.joined.length;
      copies += r.copies.length;
    }
    // Konvergence: stejné písně se stejným obsahem na obou zařízeních i v repu.
    const sa = await A.songs();
    const sb = await B.songs();
    assert.deepEqual(Object.keys(sa).sort(), Object.keys(sb).sort(), msg);
    assert.equal(repo.files.size, Object.keys(sa).length, msg);
    for (const id of Object.keys(sa)) {
      const key = (x) => JSON.stringify([x.t, LC.canon.contentKey(x)]);
      assert.equal(key(sa[id]), key(sb[id]), msg + ' ' + id);
      assert.equal(key(await remoteSong(repo, id)), key(sa[id]), msg + ' repo ' + id);
    }
    // Nic nezmizelo: všechno z obou úprav je v některé písni.
    const have = new Set(Object.values(sa).flatMap((x) => [...atoms(x)]));
    for (const x of want) assert.ok(have.has(x), msg + ': chybí ' + x);
    // Sloučená píseň nemá víc znění než obě strany dohromady (nic se nezdvojilo).
    if (Object.keys(sa).length === 1) {
      const n = Object.keys(sa.aaaaaaaaaa.a).length;
      assert.ok(n <= Object.keys(a.a).length + Object.keys(b.a).length - Object.keys(base.a).length, msg + ': zdvojená znění');
    }
    // Další průchody nic nezapíšou.
    const log = repo.log.length;
    for (const dev of [A, B, A]) ok(await dev.sync.run());
    assert.equal(repo.log.length, log, msg + ': další zápisy');
    assert.equal(await A.sync.pending(), 0, msg);
    assert.equal(await B.sync.pending(), 0, msg);
  }
  // Přídavky se většinou sloučí, přepisy dají kopii.
  if (process.env.SYNC_MERGE_STATS) console.log('sloučeno', joined, 'kopie', copies);
  assert.ok(joined > seeds.length / 4, 'sloučeno ' + joined);
  assert.ok(copies > 0, 'kopie ' + copies);
});

test('přízvuková pole st, lg, sy (píseň i varianta) i neznámé pole z novější verze projdou synchronizací tam i zpět beze ztráty', async () => {
  const repo = new FakeRepo();
  let s = song('pppppppppp', 'Přízvuky', 'PRAha je +Eva\nsvítá');
  const vid = s.r[s.p[0].r[0]].m;
  for (const o of [{ type: 'setStressMode', on: true }, { type: 'setSyllableMode', on: true }, { type: 'setLanguage', lg: 'sk' }, { type: 'setSyllables', variant: vid, n: 5 }]) s = run(s, o).song;
  assert.equal(s.sy, 1);
  s = { ...s, novePole: { a: [1, 2] }, a: { ...s.a, [vid]: { ...s.a[vid], zitra: 'x' } } };
  const want = LC.canon.stringify({ ...s, ui: undefined });
  await synced(repo, s);
  assert.equal(LC.canon.stringify(await remoteSong(repo, s.id)), want, 'soubor v repu');
  const B = device(repo);
  ok(await B.sync.run(), { downloaded: [s.id] });
  const got = await B.get(s.id);
  assert.equal(LC.canon.stringify({ ...got, ui: undefined }), want, 'druhé zařízení');
  // Další průchody nic nezapíšou (otisk obsahu se nemění).
  const log = repo.log.length;
  ok(await B.sync.run());
  assert.equal(repo.log.length, log);
});
