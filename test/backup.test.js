'use strict';
// Záloha knihovny (tech v1.1 kap. 6, UX 7): formát souboru, rozlišení podle `format`, sloučení bez přepsání.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, UUID_RE, run, fromText } = require('./helpers.js');

const B = LC.backup;

function seq() {
  let i = 0;
  return () => ((i++ * 7) % 36) / 36;
}

/** Píseň s daným id, názvem a textem. */
function song(id, t, text, extra = {}) {
  return { ...fromText(text, t).song, id, ...extra };
}

const DAY = new Date(2026, 11, 26, 12).getTime();

test('formát: {format: lyricon-library, v, exported, songs}, písně kanonicky, bez ui, nejnovější první', () => {
  const a = song('aaaaaaaaaa', 'Starší', 'a', { u: NOW - 1000 });
  const { song: b0, lines } = fromText('b\nc', 'Novější');
  const b = run({ ...b0, id: 'bbbbbbbbbb' }, { type: 'setUi', ui: { w: 'r', s: lines[0] } }).song;
  const text = B.encodeLibrary([a, b], DAY);
  const obj = JSON.parse(text);
  assert.deepEqual(Object.keys(obj), ['format', 'v', 'exported', 'songs']);
  assert.equal(obj.format, 'lyricon-library');
  assert.equal(obj.v, 1);
  assert.equal(obj.exported, DAY);
  assert.deepEqual(obj.songs.map((s) => s.id), ['bbbbbbbbbb', 'aaaaaaaaaa']);
  assert.equal(obj.songs[0].ui, undefined);
  assert.equal(JSON.stringify(obj.songs[1]), LC.canon.stringify(a));
  // Jedna píseň na řádek: čitelné a stejná knihovna = stejné bajty.
  assert.equal(text.split('\n').length, 2 + 2 + 1);
  assert.equal(B.encodeLibrary([b, a], DAY), text);
  assert.ok(text.endsWith(']}\n'));
});

test('formát: prázdná knihovna je platná záloha', () => {
  const obj = JSON.parse(B.encodeLibrary([], DAY));
  assert.deepEqual(obj.songs, []);
  const res = B.decodeAny(B.encodeLibrary([], DAY));
  assert.equal(res.kind, 'library');
  assert.deepEqual(res.songs, []);
});

test('jméno souboru: lyricon-zaloha-knihovny-RRRR-MM-DD.lyricon-knihovna (místní datum)', () => {
  assert.equal(B.fileName(new Date(2026, 0, 5, 23, 59).getTime()), 'lyricon-zaloha-knihovny-2026-01-05.lyricon-knihovna');
  assert.equal(B.EXT, '.lyricon-knihovna');
});

test('round-trip: záloha → decodeAny vrátí stejné písně (i diakritika, emoji, poznámky)', () => {
  let a = song('aaaaaaaaaa', 'Noční vlak 🚂', 'Žluťoučký kůň\núpěl', { u: NOW - 5 });
  a = run(a, { type: 'setSongNote', n: 'vzkaz', nb: 'TK' }).song;
  const b = song('bbbbbbbbbb', 'Druhá', 'x', { f: 1 });
  const res = B.decodeAny(B.encodeLibrary([a, b], DAY));
  assert.equal(res.kind, 'library');
  assert.equal(res.broken, 0);
  assert.equal(res.exported, DAY);
  const byId = Object.fromEntries(res.songs.map((s) => [s.id, s]));
  assert.equal(LC.canon.stringify(byId.aaaaaaaaaa), LC.canon.stringify(a));
  assert.equal(byId.bbbbbbbbbb.f, 1);
});

test('rozlišení podle format, ne podle přípony: soubor s písní i záloha, BOM, cizí JSON a ne-JSON', () => {
  const a = song('aaaaaaaaaa', 'Píseň', 'a');
  const file = LC.codec.encodeFile(a);
  const one = B.decodeAny(file);
  assert.equal(one.kind, 'song');
  assert.equal(one.decoded.song.id, 'aaaaaaaaaa');
  assert.equal(B.decodeAny('﻿' + B.encodeLibrary([a], DAY)).kind, 'library');
  for (const bad of ['{"format":"jiny","songs":[]}', '[1,2]', 'nákupní seznam', '{"song":{}}', '']) {
    assert.throws(() => B.decodeAny(bad), (e) => e.code === 'not-ours', bad);
  }
});

test('záloha z novější verze, bez seznamu písní, příliš velká', () => {
  assert.throws(() => B.decodeAny('{"format":"lyricon-library","v":2,"songs":[]}'), (e) => e.code === 'newer-version');
  // Hlásí se jako záloha (format), ale je poškozená: vlastní kód, ne „tohle není soubor s písní“.
  for (const bad of ['{"format":"lyricon-library","v":1}', '{"format":"lyricon-library","v":1,"songs":{}}', '{"format":"lyricon-library","v":1,"songs":null}',
    '{"format":"lyricon-library","v":0,"songs":[]}', '{"format":"lyricon-library","songs":[]}']) {
    assert.throws(() => B.decodeAny(bad), (e) => e.code === 'bad-backup', bad);
  }
  assert.throws(() => B.decodeAny(' '.repeat(B.MAX_BYTES + 1)), (e) => e.code === 'too-large');
  // Soubor s písní má dál svůj menší limit.
  const big = '{"format":"lyricon","v":1,"song":{}}' + ' '.repeat(LC.util.LIMITS.fileBytes);
  assert.throws(() => B.decodeAny(big), (e) => e.code === 'too-large');
});

test('poškozená píseň v záloze nezastaví zbytek, jen se započítá', () => {
  const a = song('aaaaaaaaaa', 'Dobrá', 'a');
  const obj = JSON.parse(B.encodeLibrary([a], DAY));
  obj.songs.push({ id: 'BAD!', t: 1 }, 'text', null, { ...obj.songs[0], id: 'cccccccccc', p: 'x' });
  const res = B.decodeAny(JSON.stringify(obj));
  assert.equal(res.songs.length, 1);
  assert.equal(res.broken, 4);
});

test('sloučení do prázdné knihovny: vše přidat se stejným id, nic jiného', () => {
  const a = song('aaaaaaaaaa', 'A', 'a');
  const b = song('bbbbbbbbbb', 'B', 'b', { f: 1 });
  const res = B.merge([], [a, b], { now: DAY, rng: seq() });
  assert.deepEqual(res.add.map((s) => s.id), ['aaaaaaaaaa', 'bbbbbbbbbb']);
  assert.equal(res.same, 0);
  assert.equal(res.copies, 0);
  assert.equal(res.add[1].f, 1, 'štítek z odkazu ze zálohy zůstane');
});

test('sloučení do plné knihovny: stejné přeskočit, nové přidat, jiný obsah se stejným id = kopie; nic stávajícího se nemění', () => {
  const same = song('aaaaaaaaaa', 'Stejná', 'a');
  const mine = song('bbbbbbbbbb', 'Noční vlak', 'moje verze');
  const other = song('cccccccccc', 'Jen v knihovně', 'c');
  const library = [same, mine, other];
  const before = JSON.stringify(library);
  const theirs = song('bbbbbbbbbb', 'Noční vlak', 'verze ze zálohy');
  const fresh = song('dddddddddd', 'Nová', 'd');
  const res = B.merge(library, [{ ...same, u: NOW + 99 }, theirs, fresh], { now: DAY, rng: seq() });
  assert.equal(JSON.stringify(library), before, 'knihovna se nemění');
  assert.equal(res.same, 1);
  assert.equal(res.copies, 1);
  assert.equal(res.add.length, 2);
  const copy = res.add.find((s) => s.o === 'bbbbbbbbbb');
  assert.ok(copy);
  assert.notEqual(copy.id, 'bbbbbbbbbb');
  assert.match(copy.id, UUID_RE);
  assert.ok(!library.some((s) => s.id === copy.id));
  assert.equal(copy.t, 'Noční vlak (ze zálohy 26. 12.)');
  assert.deepEqual(res.copyIds, [copy.id]);
  assert.equal(LC.canon.contentKey(copy), LC.canon.contentKey(theirs));
  assert.equal(res.add.find((s) => s.id === 'dddddddddd').t, 'Nová');
});

test('stejný obsah, ale jiný název = jiná píseň → kopie (přejmenování se neztratí)', () => {
  const mine = song('aaaaaaaaaa', 'Přejmenovaná', 'a');
  const res = B.merge([mine], [{ ...mine, t: 'Původní' }], { now: DAY, rng: seq() });
  assert.equal(res.copies, 1);
  assert.equal(res.add[0].t, 'Původní (ze zálohy 26. 12.)');
});

test('obnovení stejné zálohy podruhé nic nepřidá (kopie z prvního obnovení se pozná)', () => {
  const mine = song('aaaaaaaaaa', 'Noční vlak', 'moje');
  const backup = [song('aaaaaaaaaa', 'Noční vlak', 'ze zálohy'), song('bbbbbbbbbb', 'B', 'b')];
  const first = B.merge([mine], backup, { now: DAY, rng: seq() });
  assert.equal(first.add.length, 2);
  const second = B.merge([mine, ...first.add], backup, { now: DAY + 86400000 * 3, rng: seq() });
  assert.deepEqual(second, { add: [], same: 2, copies: 0, copyIds: [] });
});

test('kopie z odkazu v knihovně = stejná píseň (importer.sameSong)', () => {
  const orig = song('aaaaaaaaaa', 'Píseň', 'a');
  const linkCopy = { ...orig, id: 'zzzzzzzzzz', o: 'aaaaaaaaaa', f: 1, t: 'Píseň (z odkazu 3. 4.)' };
  const res = B.merge([linkCopy], [orig], { now: DAY });
  assert.equal(res.same, 1);
  assert.equal(res.add.length, 0);
});

test('duplicitní id uvnitř zálohy: druhá s jiným obsahem jako kopie, nové id se neopakuje', () => {
  const a1 = song('aaaaaaaaaa', 'A', 'jedna');
  const a2 = song('aaaaaaaaaa', 'A', 'dvě');
  const a3 = song('aaaaaaaaaa', 'A', 'tři');
  const res = B.merge([], [a1, a2, a3], { now: DAY });
  assert.equal(res.add.length, 3);
  assert.equal(new Set(res.add.map((s) => s.id)).size, 3);
  assert.equal(res.copies, 2);
});

test('dlouhý název kopie se zkrátí tak, aby se vešla přípona, a pořád se pozná při dalším obnovení', () => {
  const long = 'x'.repeat(LC.util.LIMITS.title);
  const mine = song('aaaaaaaaaa', long, 'moje');
  const theirs = song('aaaaaaaaaa', long, 'jiná');
  const first = B.merge([mine], [theirs], { now: DAY });
  assert.equal(first.add[0].t.length, LC.util.LIMITS.title);
  assert.ok(first.add[0].t.endsWith(' (ze zálohy 26. 12.)'));
  assert.equal(B.merge([mine, ...first.add], [theirs], { now: DAY }).same, 1);
});

test('export → obnovení do prázdné knihovny dá stejné písně (celý průchod)', () => {
  const songs = [song('aaaaaaaaaa', 'A', 'a\n\nb'), song('bbbbbbbbbb', 'B', 'c')];
  const dec = B.decodeAny(B.encodeLibrary(songs, DAY));
  const res = B.merge([], dec.songs, { now: DAY });
  assert.deepEqual(res.add.map((s) => LC.canon.stringify(s)).sort(), songs.map((s) => LC.canon.stringify(s)).sort());
});

test('poškozený záznam v úložišti (reserved) se nepřepíše: píseň se stejným id přijde jako kopie', () => {
  const inc = song('aaaaaaaaaa', 'A', 'a');
  const res = B.merge([], [inc], { now: DAY, reserved: ['aaaaaaaaaa'] });
  assert.equal(res.copies, 1);
  assert.notEqual(res.add[0].id, 'aaaaaaaaaa');
});

test('text výsledku obnovení: tvary podle počtu, nuly se nevypisují', () => {
  assert.equal(B.summary({ added: 12, same: 2, copies: 0, broken: 0, failed: 0 }), 'Obnoveno: přidáno 12 písní, 2 už v knihovně byly.');
  assert.equal(B.summary({ added: 1, same: 1, copies: 1, broken: 1, failed: 0 }), 'Obnoveno: přidána 1 píseň, 1 už v knihovně byla, 1 se lišila – máš obě verze, 1 byla v záloze poškozená.');
  assert.equal(B.summary({ added: 3, same: 0, copies: 2, broken: 0, failed: 0 }), 'Obnoveno: přidány 3 písně, 2 se lišily – máš obě verze.');
  assert.equal(B.summary({ added: 0, same: 5, copies: 0, broken: 0, failed: 0 }), 'Obnoveno: nic nového, 5 už v knihovně bylo.');
  assert.equal(B.summary({ added: 2, same: 0, copies: 0, broken: 0, failed: 3 }), 'Obnoveno: přidány 2 písně. 3 písně se nevešly – úložiště prohlížeče je plné.');
});

test('datum zálohy: jen platné datum, jinak null (1e20 by dalo „NaN. NaN.“)', () => {
  const ex = (v) => B.decodeAny(JSON.stringify({ format: 'lyricon-library', v: 1, exported: v, songs: [] })).exported;
  assert.equal(ex(DAY), DAY);
  for (const bad of [1e20, 8.64e15 + 1, -5, 0, '2026-12-26', null, NaN, Infinity]) assert.equal(ex(bad), null, String(bad));
  assert.equal(ex(8.64e15), 8.64e15, 'nejzazší platné datum');
});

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

function makeStore(storage) {
  return LC.store.createStore({ storage, getHref: () => 'file:///x/index.html#x', replaceUrl: () => {}, setTimer: () => 1, clearTimer: () => {} });
}

/** Obnovení jako v app.js: write() přes store.putNew a čtení toho, co je v úložišti teď. */
function restoreInto(store, plan) {
  return B.write(plan, {
    putNew: (s) => store.putNew(s),
    read: async (id) => {
      const url = store.urlOf(id);
      return url ? (await LC.codec.decode(url)).song : null;
    },
    now: DAY,
    rng: seq(),
  });
}

async function stored(storage) {
  const out = {};
  for (const [k, v] of storage.map) if (k.startsWith(LC.store.SONG_PREFIX)) out[k.slice(LC.store.SONG_PREFIX.length)] = (await LC.codec.decode(v)).song;
  return out;
}

test('putNew: zapíše jen na volný klíč; klíč obsazený během kódování se nepřepíše (taken)', async () => {
  const storage = memStorage();
  const store = makeStore(storage);
  const a = song('aaaaaaaaaa', 'A', 'a');
  const ok = await store.putNew(a);
  assert.equal(ok.result, 'ok');
  assert.equal(storage.getItem('lyricon:song:aaaaaaaaaa'), ok.url);
  const b = song('bbbbbbbbbb', 'B', 'b');
  const encode = LC.codec.encode;
  LC.codec.encode = async (s) => {
    const out = await encode(s);
    storage.setItem('lyricon:song:bbbbbbbbbb', 'jina-karta');
    return out;
  };
  try {
    assert.deepEqual(await store.putNew(b), { result: 'taken', url: null });
  } finally {
    LC.codec.encode = encode;
  }
  assert.equal(storage.getItem('lyricon:song:bbbbbbbbbb'), 'jina-karta');
  assert.deepEqual(await makeStore(null).putNew(a), { result: 'failed', url: null });
});

test('obnovení: píseň, kterou jiná karta uložila mezi sloučením a zápisem, se nepřepíše – jiná verze = kopie', async () => {
  const storage = memStorage();
  const store = makeStore(storage);
  const fromBackup = song('zzzzzzzzzz', 'Zimní', 'ze zálohy');
  const other = song('xxxxxxxxxx', 'Jiná', 'x');
  const plan = B.merge([], [fromBackup, other], { now: DAY });
  assert.equal(plan.add.length, 2);
  // Karta B mezitím otevře jinou verzi Z (Vložit soubor) a upraví ji.
  const edited = song('zzzzzzzzzz', 'Zimní', 'úprava z karty B');
  const urlB = LC.codec.withFragment('file:///x/index.html#x', await LC.codec.encode(edited));
  storage.setItem('lyricon:song:zzzzzzzzzz', urlB);
  const res = await restoreInto(store, plan);
  assert.deepEqual(res, { added: 1, same: 0, copies: 1, failed: 0 });
  assert.equal(storage.getItem('lyricon:song:zzzzzzzzzz'), urlB, 'úpravy karty B zůstaly');
  const all = await stored(storage);
  const copy = Object.values(all).find((s) => s.o === 'zzzzzzzzzz');
  assert.ok(copy, 'verze ze zálohy je jako kopie');
  assert.match(Object.keys(all).find((id) => all[id] === copy), UUID_RE, 'kopie při zápisu má nové UUID');
  assert.match(copy.id, UUID_RE);
  assert.equal(copy.t, 'Zimní (ze zálohy 26. 12.)');
  assert.equal(LC.canon.contentKey(copy), LC.canon.contentKey(fromBackup));
  assert.ok(all.xxxxxxxxxx);
  assert.equal(Object.keys(all).length, 3);
});

test('obnovení: stejná píseň, která se objevila mezi sloučením a zápisem, se započítá jako stejná', async () => {
  const storage = memStorage();
  const store = makeStore(storage);
  const a = song('aaaaaaaaaa', 'A', 'a');
  const plan = B.merge([], [a], { now: DAY });
  const url = LC.codec.withFragment('file:///x/index.html#x', await LC.codec.encode(a));
  storage.setItem('lyricon:song:aaaaaaaaaa', url);
  assert.deepEqual(await restoreInto(store, plan), { added: 0, same: 1, copies: 0, failed: 0 });
  assert.equal(storage.map.size, 1);
  assert.equal(storage.getItem('lyricon:song:aaaaaaaaaa'), url);
});

test('obnovení: obsazené id kopie i poškozený záznam pod id → nová kopie; plné úložiště zastaví zbytek', async () => {
  const storage = memStorage();
  const store = makeStore(storage);
  const mine = song('aaaaaaaaaa', 'A', 'moje');
  const theirs = song('aaaaaaaaaa', 'A', 'jiná');
  const plan = B.merge([mine], [theirs], { now: DAY, rng: seq() });
  storage.setItem('lyricon:song:aaaaaaaaaa', 'x');
  storage.setItem(LC.store.SONG_PREFIX + plan.copyIds[0], 'poškozený záznam jiné karty');
  const res = await restoreInto(store, plan);
  assert.deepEqual(res, { added: 0, same: 0, copies: 1, failed: 0 });
  assert.equal(storage.getItem(LC.store.SONG_PREFIX + plan.copyIds[0]), 'poškozený záznam jiné karty');
  assert.equal(storage.map.size, 3);
  // Nové id, ale poškozený záznam pod původním id: jiná verze = kopie.
  const s2 = memStorage();
  s2.setItem('lyricon:song:bbbbbbbbbb', 'poškozený');
  const r2 = await B.write(B.merge([], [song('bbbbbbbbbb', 'B', 'b')], { now: DAY }), {
    putNew: (s) => makeStore(s2).putNew(s),
    read: async () => null,
    now: DAY,
  });
  assert.deepEqual(r2, { added: 0, same: 0, copies: 1, failed: 0 });
  // Plné úložiště.
  const full = memStorage();
  full.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  const r3 = await restoreInto(makeStore(full), B.merge([], [song('cccccccccc', 'C', 'c'), song('dddddddddd', 'D', 'd')], { now: DAY }));
  assert.deepEqual(r3, { added: 0, same: 0, copies: 0, failed: 2 });
});
