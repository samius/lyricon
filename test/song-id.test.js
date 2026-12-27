'use strict';
// v1.1 krok 3: ID písně (zadání UUID, docs/url-format.md kap. 2). Nová píseň = UUID v4 jako
// 32 hex znaků, staré 10znakové ID platí dál beze změny, kopie mají nové UUID a v `o` původní ID,
// párování jen přes id / o, nikdy přes název.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, UUID_RE, run, fromText } = require('./helpers.js');

const U = LC.util;
const HREF = 'file:///home/x/lyricon/index.html';
const OLD_ID = 'k3j9x2qa7m';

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

function tab(storage) {
  const conflicts = [];
  const store = LC.store.createStore({
    storage, getHref: () => HREF + '#x', replaceUrl: () => {}, setTimer: () => 1, clearTimer: () => {},
    onConflict: (copy, from) => conflicts.push({ copy, from }),
  });
  return { store, conflicts };
}

test('nové ID: UUID v4 jako 32 malých hex znaků (verze 4, varianta 10xx), vejde se do SONG_ID_RE, různá', () => {
  const ids = new Set();
  for (let i = 0; i < 500; i++) {
    const id = U.randomSongId();
    assert.match(id, UUID_RE);
    assert.match(id, U.SONG_ID_RE);
    ids.add(id);
  }
  assert.equal(ids.size, 500);
  assert.match(LC.model.createSong().id, UUID_RE);
  // Platná píseň s novým ID projde odkazem i souborem beze změny ID (verze lc1 se nemění).
  const s = { ...fromText('a').song, id: U.randomSongId() };
  const url = LC.codec.encodeSync(s);
  assert.match(url, /^lc1\./);
  assert.equal(LC.codec.decodeFile(LC.codec.encodeFile(s)).song.id, s.id);
});

test('crypto.randomUUID: pomlčky pryč, nic jiného se nemění', () => {
  const id = U.randomSongId(undefined, { randomUUID: () => '3f2b8c1e-9a4d-4e7f-b0c5-d6a7e8f90123' });
  assert.equal(id, '3f2b8c1e9a4d4e7fb0c5d6a7e8f90123');
});

test('záloha bez randomUUID: getRandomValues se správně nastavenými bity verze a varianty', () => {
  for (const fill of [0x00, 0xff, 0x5a]) {
    let calls = 0;
    const id = U.randomSongId(undefined, {
      getRandomValues: (b) => {
        calls++;
        b.fill(fill);
        return b;
      },
    });
    assert.equal(calls, 1);
    assert.match(id, UUID_RE, 'bajty 0x' + fill.toString(16));
    const hex = fill.toString(16).padStart(2, '0');
    assert.equal(id.slice(0, 12), hex.repeat(6), 'ostatní bajty z getRandomValues');
  }
  // Úplně bez crypto (Math.random) i s rng pro testy: pořád UUID v4.
  assert.match(U.randomSongId(undefined, /** @type {any} */ ({})), UUID_RE);
  assert.match(U.randomSongId(() => 0.999), UUID_RE);
  assert.match(U.randomSongId(() => 0), UUID_RE);
});

test('newSongId: obsazené ID přeskočí', () => {
  let n = 0;
  const first = U.randomSongId(() => 0);
  const id = U.newSongId((x) => {
    n++;
    return x === first;
  }, () => (n < 1 ? 0 : 0.5));
  assert.equal(n, 2);
  assert.notEqual(id, first);
  assert.match(id, UUID_RE);
});

test('staré 10znakové ID: otevře se beze změny, po úpravě a přejmenování zůstane, nepřečísluje se', async () => {
  const storage = memStorage();
  const { store } = tab(storage);
  const old = { ...fromText('Na nádraží svítí lampa', 'Noční vlak').song, id: OLD_ID };
  const opened = await store.open(LC.codec.withFragment(HREF, LC.codec.encodeSync(old)));
  assert.equal(opened.kind, 'new');
  assert.equal(opened.song.id, OLD_ID);
  let s = run(opened.song, { type: 'setTitle', t: 'Ranní vlak' }).song;
  s = run(s, { type: 'setText', variant: s.r[LC.model.lineOrder(s)[0]].m, x: 'Na nádraží zhasla lampa' }).song;
  assert.equal(s.id, OLD_ID);
  store.schedule(s);
  await store.flush();
  const lib = await store.library();
  assert.deepEqual(lib.songs.map((x) => x.song.id), [OLD_ID]);
  assert.equal(lib.songs[0].song.t, 'Ranní vlak');
  assert.equal(lib.songs[0].song.o, undefined);
  // Znovu otevřený odkaz s upraveným stavem = stejná píseň, žádná kopie.
  const again = await store.open(LC.codec.withFragment(HREF, LC.codec.encodeSync(lib.songs[0].song)));
  assert.equal(again.kind, 'same');
  assert.equal(again.song.id, OLD_ID);
});

test('nové ID se nemění při přejmenování ani úpravách', () => {
  const s0 = LC.model.createSong({ t: 'Zkouška', now: NOW });
  const s1 = run(run(s0, { type: 'setTitle', t: 'Jiný název' }).song, { type: 'setSongNote', n: 'vzkaz' }).song;
  assert.equal(s1.id, s0.id);
  assert.match(s1.id, UUID_RE);
});

test('kopie ze staré písně (10 znaků) dostane nové UUID a v o staré ID', () => {
  const { song, lines } = fromText('a');
  const mine = { ...song, id: OLD_ID };
  const theirs = run(mine, { type: 'addVariant', line: lines[0], x: 'návrh' }).song;
  assert.equal(LC.importer.resolve([mine], theirs, { now: NOW }).kind, 'merge');
  const res = LC.importer.copyFor([mine], theirs, { now: NOW });
  assert.equal(res.kind, 'copy');
  assert.match(res.song.id, UUID_RE);
  assert.equal(res.song.o, OLD_ID);
});

test('párování jen přes id / o: stejný název i obsah pod jiným id není stejná píseň', () => {
  const a = { ...fromText('a', 'Noční vlak').song, id: 'aaaaaaaaaa' };
  const b = { ...a, id: 'bbbbbbbbbb' };
  const key = LC.canon.contentKey(b);
  assert.equal(LC.importer.sameSong(a, b, key), false);
  const res = LC.importer.resolve([a], b, { now: NOW });
  assert.equal(res.kind, 'new');
  assert.equal(res.song.id, 'bbbbbbbbbb');
  // Kopie z odkazu se stejným názvem, ale o = jiná píseň: není kopií téhle.
  const copy = { ...a, id: 'cccccccccc', o: 'dddddddddd', t: 'Noční vlak (z odkazu 26. 12.)' };
  assert.equal(LC.importer.sameSong(copy, b, key), false);
  // Záloha: stejný název i obsah pod jiným id se přidá jako další píseň.
  const merged = LC.backup.merge([a], [b], { now: NOW });
  assert.deepEqual(merged.add.map((s) => s.id), ['bbbbbbbbbb']);
  assert.equal(merged.same, 0);
});
