'use strict';
// Krok 5 (spolupráce): poznámky s iniciálami (UX 8, 8.1), soubor .lyricon (plán 6.3),
// souběh dvou karet – compare-and-swap (plán 4.3), podpis v úložišti jen jako URL.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, UUID_RE, run, fromText } = require('./helpers.js');

const U = LC.util;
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

/** Store jako jedna karta prohlížeče nad sdíleným úložištěm (časovače ručně: flush). */
function tab(storage, extra = {}) {
  const conflicts = [];
  const store = LC.store.createStore({
    storage,
    getHref: () => HREF + '#x',
    replaceUrl: () => {},
    setTimer: () => 1,
    clearTimer: () => {},
    onConflict: (copy, from) => conflicts.push({ copy, from }),
    ...extra,
  });
  return { store, conflicts };
}

test('cleanSign: 1–3 písmena jakékoli abecedy velkými, ostatní znaky pryč', () => {
  assert.equal(U.cleanSign('t. k.'), 'TK');
  assert.equal(U.cleanSign('tk2 '), 'TK');
  assert.equal(U.cleanSign('abcd'), 'ABC');
  assert.equal(U.cleanSign('čšž'), 'ČŠŽ');
  assert.equal(U.cleanSign('ян'), 'ЯН');
  assert.equal(U.cleanSign('éx'), 'ÉX'); // kombinující čárka zůstane u písmene
  assert.equal(U.cleanSign('1. 2.'), '');
  assert.equal(U.cleanSign(undefined), '');
  assert.ok(U.isSign('TK'));
  assert.ok(!U.isSign('tk'));
  assert.ok(!U.isSign('M K'));
  assert.ok(!U.isSign(''));
  assert.ok(!U.isSign(7));
});

test('poznámka varianty nese iniciály posledního autora; prázdná zmizí i s podpisem', () => {
  const { song, lines } = fromText('a');
  const vid = song.r[lines[0]].m;
  let s = run(song, { type: 'setVariantNote', variant: vid, n: 'rytmus sedí', b: 't.k.' }).song;
  assert.deepEqual(s.a[vid], { x: 'a', n: 'rytmus sedí', nb: 'TK' });
  s = run(s, { type: 'setVariantNote', variant: vid, n: 'rytmus sedí, rým slabší', b: 'JN' }).song;
  assert.equal(s.a[vid].nb, 'JN');
  s = run(s, { type: 'setVariantNote', variant: vid, n: 'bez podpisu', b: '' }).song;
  assert.equal(s.a[vid].nb, undefined);
  s = run(s, { type: 'setVariantNote', variant: vid, n: 'x', b: 'TK' }).song;
  s = run(s, { type: 'setVariantNote', variant: vid, n: '', b: 'TK' }).song;
  assert.deepEqual(s.a[vid], { x: 'a' });
});

test('poznámka zůstane u původní varianty i s iniciálami po změně hlavní (zadání bod 6)', () => {
  const { song, lines } = fromText('a');
  const l = lines[0];
  const v1 = song.r[l].m;
  let s = run(song, { type: 'setVariantNote', variant: v1, n: 'původní', b: 'TK' }).song;
  const add = run(s, { type: 'addVariant', line: l, x: 'b' });
  s = run(add.song, { type: 'setMain', line: l, variant: add.created[0] }).song;
  assert.equal(s.a[v1].n, 'původní');
  assert.equal(s.a[v1].nb, 'TK');
  assert.equal(s.a[add.created[0]].n, undefined);
});

test('vzkaz k písni a poznámka kombinace s iniciálami; Zpět vrátí text i původní podpis', () => {
  const { song, lines } = fromText('a\nb');
  const h = LC.history.createHistory(song, { mergeMs: 0 });
  h.commit(run(song, { type: 'setSongNote', n: 'vzkaz', b: 'TK' }).song);
  const c = run(h.present, { type: 'addCombo', lines });
  h.commit(c.song);
  const cid = c.created[0];
  h.commit(run(h.present, { type: 'setComboNote', combo: cid, n: 'lepší do druhé sloky', b: 'JN' }).song);
  assert.equal(h.present.nb, 'TK');
  assert.equal(h.present.c[0].nb, 'JN');
  h.commit(run(h.present, { type: 'setSongNote', n: 'vzkaz upravený', b: 'JN' }).song);
  assert.equal(h.present.nb, 'JN');
  h.undo();
  assert.equal(h.present.n, 'vzkaz');
  assert.equal(h.present.nb, 'TK');
});

test('kanonický JSON: nb hned za n, bez poznámky se nezapíše', () => {
  const { song, lines } = fromText('a');
  const vid = song.r[lines[0]].m;
  const s = run(song, { type: 'setVariantNote', variant: vid, n: 'p', b: 'TK' }).song;
  assert.match(LC.canon.stringify(s), /"x":"a","n":"p","nb":"TK"/);
  const orphan = { ...song, nb: 'TK', a: { ...song.a, [vid]: { x: 'a', nb: 'TK' } } };
  assert.doesNotMatch(LC.canon.stringify(orphan), /"nb"/);
});

test('odkaz s iniciálami projde z i j; neplatné iniciály se zahodí s varováním, poznámka zůstane', async () => {
  const { song, lines } = fromText('a\nb');
  let s = run(song, { type: 'setSongNote', n: 'vzkaz', b: 'ČŠ' }).song;
  s = run(s, { type: 'setVariantNote', variant: s.r[lines[0]].m, n: 'p', b: 'TK' }).song;
  const c = run(s, { type: 'addCombo', lines });
  s = run(c.song, { type: 'setComboNote', combo: c.created[0], n: 'k', b: 'JN' }).song;
  for (const mode of ['z', 'j']) {
    const frag = await LC.codec.encode(s, { mode });
    assert.match(frag, /^lc1\./, 'verze odkazu se nemění');
    const back = (await LC.codec.decode(frag)).song;
    assert.equal(LC.canon.stringify(back), LC.canon.stringify(s));
  }
  const obj = JSON.parse(LC.canon.stringify(s));
  obj.a[s.r[lines[0]].m].nb = 'tk';
  obj.c[0].nb = '<b>';
  obj.nb = 'ABCD';
  const res = LC.validate.validateSong(obj);
  assert.equal(res.song.nb, undefined);
  assert.equal(res.song.n, 'vzkaz');
  assert.equal(res.song.a[s.r[lines[0]].m].nb, undefined);
  assert.equal(res.song.a[s.r[lines[0]].m].n, 'p');
  assert.equal(res.song.c[0].nb, undefined);
  assert.equal(res.song.c[0].n, 'k');
  assert.deepEqual(res.warnings, [{ code: 'sign-dropped', count: 3 }]);
});

test('starší odkaz bez iniciál se otevře beze změny a zůstane lc1 (stejný odkaz po novém zakódování)', async () => {
  // Odkaz ve tvaru kroku 4: poznámky bez nb.
  const old = { id: 'starapisen', t: 'Stará', n: 'vzkaz bez podpisu', u: NOW, nx: 4, p: [{ i: '1', t: 'Sloka 1', r: ['2'] }], r: { 2: { m: '3', v: ['3'] } }, a: { 3: { x: 'verš', n: 'poznámka' } } };
  const frag = 'lc1.j.' + LC.codec.toBase64Url(new TextEncoder().encode(JSON.stringify(old)));
  const { song, warnings } = await LC.codec.decode(frag);
  assert.deepEqual(warnings, []);
  assert.equal(song.nb, undefined);
  assert.equal(song.a['3'].n, 'poznámka');
  assert.equal(await LC.codec.encode(song, { mode: 'j' }), frag);
});

test('soubor .lyricon: čitelný JSON se stejnou písní, tam a zpět', () => {
  const { song, lines } = fromText('Na nádraží „lampa“\nřádek 😀');
  const s = run(run(song, { type: 'setVariantNote', variant: song.r[lines[0]].m, n: 'víc\nřádků', b: 'TK' }).song, { type: 'setUi', ui: { w: 'f' } }).song;
  const text = LC.codec.encodeFile(s);
  const obj = JSON.parse(text);
  assert.equal(obj.format, 'lyricon');
  assert.equal(obj.v, 1);
  assert.match(text, /Na nádraží „lampa“/);
  const back = LC.codec.decodeFile(text);
  assert.equal(LC.canon.stringify(back.song), LC.canon.stringify(s));
  assert.equal(LC.codec.decodeFile('﻿' + text).song.id, s.id);
});

test('soubor .lyricon: chybové stavy (cizí soubor, novější verze, velký, poškozená píseň)', () => {
  const { song } = fromText('a');
  const ok = JSON.parse(LC.codec.encodeFile(song));
  const code = (t) => {
    try {
      LC.codec.decodeFile(t);
      return 'ok';
    } catch (e) {
      return e.code;
    }
  };
  assert.equal(code('ahoj'), 'bad-file');
  assert.equal(code('{"a":1}'), 'bad-file');
  assert.equal(code(JSON.stringify({ format: 'jiny', v: 1, song: ok.song })), 'bad-file');
  assert.equal(code(JSON.stringify({ format: 'lyricon', v: 1 })), 'bad-file');
  assert.equal(code(JSON.stringify({ ...ok, v: 2 })), 'newer-version');
  assert.equal(code(JSON.stringify({ ...ok, song: { ...ok.song, p: 'x' } })), 'invalid');
  assert.equal(code('x'.repeat(U.LIMITS.fileBytes + 1)), 'too-large');
  const big = { ...ok, song: { ...ok.song, pad: 'x'.repeat(U.LIMITS.jsonBytes) } };
  assert.equal(code(JSON.stringify(big)), 'too-large');
  assert.equal(code(JSON.stringify(ok)), 'ok');
});

test('openDecoded: soubor otevře stejnou logikou jako odkaz (nová / stejná / sloučení, jako kopie)', async () => {
  const storage = memStorage();
  const { store } = tab(storage);
  const { song, lines } = fromText('a');
  const first = await store.openDecoded(LC.codec.decodeFile(LC.codec.encodeFile(song)));
  assert.equal(first.kind, 'new');
  const same = await store.openDecoded(LC.codec.decodeFile(LC.codec.encodeFile(song)));
  assert.equal(same.kind, 'same');
  const theirs = run(song, { type: 'setVariantNote', variant: song.r[lines[0]].m, n: 'od spoluautora', b: 'JN' }).song;
  const merge = await store.openDecoded(LC.codec.decodeFile(LC.codec.encodeFile(theirs)));
  assert.equal(merge.kind, 'merge');
  assert.equal(merge.song.id, song.id);
  const copy = await store.openCopy(LC.codec.decodeFile(LC.codec.encodeFile(theirs)));
  assert.equal(copy.kind, 'copy');
  assert.match(copy.song.id, UUID_RE);
  assert.equal(copy.song.o, song.id);
  assert.equal(copy.song.a[copy.song.r[lines[0]].m].nb, 'JN');
});

test('dvě karty (CAS): novější verzi z jiné karty nepřepíše, uloží kopii a ohlásí to', async () => {
  const storage = memStorage();
  const A = tab(storage);
  const B = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  // Karta B otevře stejnou píseň z úložiště.
  const urlB = storage.getItem(LC.store.SONG_PREFIX + song.id);
  B.store.adopt(song.id, urlB);
  // A upraví a uloží.
  const sA = run(song, { type: 'setText', variant: v, x: 'z karty A' }).song;
  A.store.schedule(sA);
  await A.store.flush();
  assert.ok(B.store.changedElsewhere(song.id));
  assert.ok(!A.store.changedElsewhere(song.id));
  // B upraví starší stav a ukládá: nepřepíše A, vznikne kopie.
  const sB = run(song, { type: 'setText', variant: v, x: 'z karty B' }).song;
  B.store.schedule(sB);
  const url = await B.store.flush();
  const stored = (await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song;
  assert.equal(stored.a[v].x, 'z karty A', 'verze z karty A zůstala');
  assert.equal(B.conflicts.length, 1);
  const copy = B.conflicts[0].copy;
  assert.equal(B.conflicts[0].from, song.id);
  assert.notEqual(copy.id, song.id);
  assert.match(copy.id, UUID_RE);
  assert.equal(copy.o, song.id);
  assert.match(copy.t, /^Zkouška \(souběžná úprava \d+\. \d+\.\)$/);
  const savedCopy = (await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + copy.id))).song;
  assert.equal(savedCopy.a[v].x, 'z karty B');
  assert.equal((await LC.codec.decode(url)).song.id, copy.id, 'adresa karty B ukazuje na kopii');
  // Pozdější stav naplánovaný se starým id jde do kopie, ne přes verzi A.
  B.store.schedule(run(sB, { type: 'setText', variant: v, x: 'z karty B 2' }).song);
  await B.store.flush();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'z karty A');
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + copy.id))).song.a[v].x, 'z karty B 2');
  assert.equal(B.conflicts.length, 1);
  // Karta B pak výslovně otevře původní píseň: zápisy jdou zase do ní, ne do kopie.
  const cur = storage.getItem(LC.store.SONG_PREFIX + song.id);
  const orig = (await LC.codec.decode(cur)).song;
  await B.store.save(orig, { adopt: true });
  B.store.schedule(run(orig, { type: 'setText', variant: v, x: 'z karty B do původní' }).song);
  await B.store.flush();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'z karty B do původní');
  assert.equal(B.conflicts.length, 1);
});

test('CAS při otevření: zápis jiné karty během čtení knihovny nepřepíše novější verzi (kopie)', async () => {
  const P = LC.store.SONG_PREFIX;
  for (const how of ['resume', 'same', 'new']) {
    const storage = memStorage();
    const { song, lines } = fromText('a');
    const v = song.r[lines[0]].m;
    const newer = run(song, { type: 'setText', variant: v, x: 'novější z jiné karty' }).song;
    const newerUrl = LC.codec.withFragment(HREF + '#x', await LC.codec.encode(newer));
    const other = { ...fromText('b').song, id: 'jinapisen1' };
    if (how === 'new') storage.setItem(P + other.id, LC.codec.withFragment(HREF + '#x', await LC.codec.encode(other)));
    else storage.setItem(P + song.id, LC.codec.withFragment(HREF + '#x', await LC.codec.encode(song)));
    // Jiná karta uloží píseň hned po tom, co ji (nebo jinou píseň) knihovna přečetla.
    let fired = false;
    const get = storage.getItem;
    storage.getItem = (k) => {
      const val = get(k);
      if (!fired && k.startsWith(P)) {
        fired = true;
        storage.setItem(P + song.id, newerUrl);
      }
      return val;
    };
    const A = tab(storage);
    const res = how === 'resume'
      ? await A.store.open(LC.codec.withFragment(HREF, await LC.codec.encode(song)), { resume: song.id })
      : await A.store.openDecoded({ song: how === 'same' ? { ...song, ui: { w: 'f' } } : song, warnings: [] });
    assert.ok(fired, how);
    assert.equal(res.kind, how, how);
    assert.equal(get(P + song.id), newerUrl, how + ': novější verze zůstala');
    assert.equal(A.conflicts.length, 1, how);
    assert.match(A.conflicts[0].copy.t, /\(souběžná úprava /, how);
    assert.equal((await LC.codec.decode(get(P + A.conflicts[0].copy.id))).song.a[v].x, 'a', how);
  }
});

test('CAS: vlastní postupné zápisy, přejmenování v knihovně a smazání + Vrátit souběh nehlásí', async () => {
  const storage = memStorage();
  const A = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  let s = song;
  for (const x of ['b', 'c', 'd']) {
    s = run(s, { type: 'setText', variant: v, x }).song;
    A.store.schedule(s);
    await A.store.flush();
  }
  A.store.flushSync();
  await A.store.put(run(s, { type: 'setTitle', t: 'Nový' }).song);
  const removed = A.store.remove(song.id);
  A.store.restore(removed);
  A.store.schedule(run(s, { type: 'setText', variant: v, x: 'e' }).song);
  await A.store.flush();
  assert.equal(A.conflicts.length, 0);
});

test('CAS při odchodu ze stránky (flushSync) a při odchodu od písně (detach) také uloží kopii', async () => {
  for (const how of ['flushSync', 'detach']) {
    const storage = memStorage();
    const A = tab(storage);
    const B = tab(storage);
    const { song, lines } = fromText('a');
    const v = song.r[lines[0]].m;
    await A.store.save(song, { adopt: true });
    B.store.adopt(song.id);
    A.store.schedule(run(song, { type: 'setText', variant: v, x: 'A' }).song);
    await A.store.flush();
    B.store.schedule(run(song, { type: 'setText', variant: v, x: 'B' }).song);
    B.store[how]();
    assert.equal(B.conflicts.length, 1, how);
    assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'A', how);
    assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + B.conflicts[0].copy.id))).song.a[v].x, 'B', how);
  }
});

test('podpis je v úložišti jen jako URL (#podpis=…); prázdný = tip už se neukazuje', async () => {
  const storage = memStorage();
  const { store } = tab(storage);
  assert.deepEqual(store.readSign(), { sign: '', set: false });
  store.writeSign('t. k.');
  assert.equal(storage.getItem(LC.store.SIGN_KEY), HREF + '#podpis=TK');
  assert.deepEqual(store.readSign(), { sign: 'TK', set: true });
  store.writeSign('Čš');
  assert.deepEqual(store.readSign(), { sign: 'ČŠ', set: true });
  assert.match(storage.getItem(LC.store.SIGN_KEY), /^file:\/\/\/.*#podpis=%C4%8C%C5%A0$/);
  store.writeSign('');
  assert.deepEqual(store.readSign(), { sign: '', set: true });
  storage.setItem(LC.store.SIGN_KEY, HREF + '#podpis=%zz');
  assert.deepEqual(store.readSign(), { sign: '', set: true });
  store.writeSign('TK');
  // Knihovna podpis nečte jako píseň.
  const { song } = fromText('a');
  await store.save(song);
  const lib = await store.library();
  assert.equal(lib.songs.length, 1);
  assert.deepEqual(lib.broken, []);
  for (const k of storage.map.keys()) assert.match(storage.getItem(k), /^file:\/\//, k);
});

test('history.rebase přepíše všechny stavy (kopie při souběhu), kroky Zpět zůstanou', () => {
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  const h = LC.history.createHistory(song, { mergeMs: 0 });
  h.commit(run(song, { type: 'setText', variant: v, x: 'b' }).song);
  h.commit(run(h.present, { type: 'setText', variant: v, x: 'c' }).song);
  h.undo();
  h.rebase((s) => ({ ...s, id: 'novaid0001' }));
  assert.equal(h.present.id, 'novaid0001');
  h.undo();
  assert.equal(h.present.id, 'novaid0001');
  assert.equal(h.present.a[v].x, 'a');
  h.redo();
  h.redo();
  assert.equal(h.present.id, 'novaid0001');
  assert.equal(h.present.a[v].x, 'c');
});

test('store.onNew: první zápis nové písně se ohlásí předem (knihovna kapely), kopie při souběhu nese původní id', async () => {
  const storage = memStorage();
  /** @type {[string, string | null, boolean][]} */
  const calls = [];
  const onNew = (/** @type {string} */ id, /** @type {string | null} */ from) => calls.push([id, from, storage.getItem(LC.store.SONG_PREFIX + id) !== null]);
  const A = tab(storage, { onNew });
  const B = tab(storage, { onNew });
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  assert.deepEqual(calls, [[song.id, null, false]], 'ohlášeno před zápisem klíče písně');
  B.store.adopt(song.id, storage.getItem(LC.store.SONG_PREFIX + song.id));
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'A' }).song);
  await A.store.flush();
  assert.equal(calls.length, 1, 'další zápis už se neohlašuje');
  B.store.schedule(run(song, { type: 'setText', variant: v, x: 'B' }).song);
  await B.store.flush();
  const copy = B.conflicts[0].copy;
  assert.deepEqual(calls[1], [copy.id, song.id, false]);
});

/** Úložiště, do kterého se dočasně nedá zapsat (plné: setItem hází jako QuotaExceededError). */
function fullableStorage() {
  const s = memStorage();
  const set = s.setItem;
  s.full = false;
  s.setItem = (k, v) => {
    if (s.full) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    set(k, v);
  };
  return s;
}

test('plné úložiště: nezapsaná změna dál čeká (idle, contentPending), flushSync ji zkusí znovu a po uvolnění místa uloží', async () => {
  const storage = fullableStorage();
  const statuses = [];
  const A = tab(storage, { onStatus: (s) => statuses.push(s) });
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  const key = LC.store.SONG_PREFIX + song.id;
  const saved = storage.getItem(key);
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
  await A.store.flush();
  assert.equal(A.store.status, 'quota');
  assert.equal(storage.getItem(key), saved, 'v úložišti zůstala starší verze');
  assert.equal(A.store.idle, false, 'nezapsaná změna čeká');
  assert.equal(A.store.contentPending, true);
  // Pořád plno: flushSync to zkusí, ale nic nepředstírá.
  A.store.flushSync();
  assert.equal(A.store.idle, false);
  assert.equal(A.store.contentPending, true);
  // Místo se uvolnilo: flushSync (odchod ze stránky) změnu zapíše.
  storage.full = false;
  assert.ok(A.store.flushSync());
  assert.equal((await LC.codec.decode(storage.getItem(key))).song.a[v].x, 'rozepsaný text');
  assert.equal(A.store.idle, true);
  assert.equal(A.store.contentPending, false);
  assert.equal(A.store.status, 'saved');
  assert.equal(A.conflicts.length, 0);
});

test('plné úložiště: detach (odchod od písně) nezapsanou změnu zkusí zapsat znovu', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
  await A.store.flush();
  assert.equal(A.store.status, 'quota');
  storage.full = false;
  A.store.detach();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'rozepsaný text');
  assert.equal(A.store.idle, true);
  assert.equal(A.conflicts.length, 0);
});

test('plné úložiště: detach při odchodu od písně vrátí ok:false a znovu naplánovaný stav se po uvolnění místa zapíše (i jako kopie smazané písně)', async () => {
  for (const deleted of [false, true]) {
    const storage = fullableStorage();
    const A = tab(storage);
    const { song, lines } = fromText('a');
    const v = song.r[lines[0]].m;
    const key = LC.store.SONG_PREFIX + song.id;
    await A.store.save(song, { adopt: true });
    storage.full = true;
    const cur = run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song;
    A.store.schedule(cur);
    await A.store.flush();
    assert.equal(A.store.quotaPending, true);
    // Synchronizace píseň mezitím smazala (odebrání klíče plné úložiště nezastaví).
    if (deleted) storage.removeItem(key);
    const res = A.store.detach();
    assert.ok(res && !res.ok, 'zápis při odchodu selhal');
    assert.equal(A.store.contentPending, false, 'detach stav pustí – aplikace ho musí naplánovat znovu');
    A.store.schedule(cur);
    assert.equal(A.store.quotaPending, true, 'stav zase čeká a lišta o plném úložišti platí');
    storage.full = false;
    await A.store.flush();
    assert.equal(A.store.idle, true);
    if (deleted) {
      assert.equal(storage.getItem(key), null, 'smazaná píseň se nevrátila');
      assert.equal(A.conflicts.length, 1);
      assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + A.conflicts[0].copy.id))).song.a[v].x, 'rozepsaný text');
    } else {
      assert.equal((await LC.codec.decode(storage.getItem(key))).song.a[v].x, 'rozepsaný text');
      assert.equal(A.conflicts.length, 0);
    }
  }
});

test('plné úložiště: pozdě doběhlý starší zápis nepřepíše adresu ani stav novější nezapsané změny', async () => {
  const storage = fullableStorage();
  const urls = [];
  const A = tab(storage, { replaceUrl: (u) => urls.push(u) });
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'starší' }).song);
  const older = A.store.flush();
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'novější' }).song);
  A.store.flushSync();
  storage.full = false;
  await older;
  assert.equal((await LC.codec.decode(urls[urls.length - 1])).song.a[v].x, 'novější', 'adresa drží novější stav');
  assert.equal(A.store.contentPending, true, 'novější změna pořád čeká');
  A.store.flushSync();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'novější');
  assert.equal(A.store.idle, true);
});

test('otevřenou píseň smazala jiná karta během psaní: detach uloží rozepsaný text jako kopii, drop nic', async () => {
  for (const how of ['detach', 'drop']) {
    const storage = memStorage();
    const A = tab(storage);
    const B = tab(storage);
    const { song, lines } = fromText('a');
    const v = song.r[lines[0]].m;
    await A.store.save(song, { adopt: true });
    B.store.adopt(song.id);
    A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
    B.store.remove(song.id);
    assert.equal(A.store.contentPending, true, how);
    A.store[how]();
    assert.equal(storage.getItem(LC.store.SONG_PREFIX + song.id), null, how + ': smazaná píseň se nevrátí');
    assert.equal(A.store.idle, true, how);
    if (how === 'drop') {
      assert.equal(A.conflicts.length, 0);
      continue;
    }
    assert.equal(A.conflicts.length, 1);
    const copy = A.conflicts[0].copy;
    assert.notEqual(copy.id, song.id);
    assert.equal(copy.o, song.id);
    assert.match(copy.t, /^Zkouška \(souběžná úprava \d+\. \d+\.\)$/);
    assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + copy.id))).song.a[v].x, 'rozepsaný text');
  }
});

test('plné úložiště: flush bez nové úpravy nepovedený zápis zopakuje', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
  await A.store.flush();
  await A.store.flush();
  assert.equal(A.store.idle, false);
  storage.full = false;
  await A.store.flush();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'rozepsaný text');
  assert.equal(A.store.idle, true);
  assert.equal(A.store.status, 'saved');
  assert.equal(A.conflicts.length, 0);
});

test('plné úložiště: smazání otevřené písně zahodí nezapsanou změnu, flush ani detach ji nevrátí', async () => {
  for (const after of [['flush', 'detach'], ['detach'], ['flushSync']]) {
    const storage = fullableStorage();
    const A = tab(storage);
    const { song, lines } = fromText('a');
    const v = song.r[lines[0]].m;
    await A.store.save(song, { adopt: true });
    storage.full = true;
    A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
    await A.store.flush();
    assert.equal(A.store.status, 'quota');
    // Smazání uvolní místo.
    A.store.remove(song.id);
    storage.full = false;
    for (const how of after) await A.store[how]();
    const label = after.join('+');
    assert.equal(storage.getItem(LC.store.SONG_PREFIX + song.id), null, label + ': smazaná píseň se nevrátí');
    assert.equal(A.store.idle, true, label);
    assert.equal(A.store.contentPending, false, label);
    assert.equal(A.conflicts.length, 0, label);
  }
});

test('smazání jiné než otevřené písně nezapsanou změnu otevřené písně nezahodí', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const { song, lines } = fromText('a');
  const other = { ...fromText('b').song, id: 'jinapisen01' };
  const v = song.r[lines[0]].m;
  await A.store.save(other, { adopt: true });
  await A.store.save(song, { adopt: true });
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
  await A.store.flush();
  A.store.remove(other.id);
  storage.full = false;
  await A.store.flush();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song.a[v].x, 'rozepsaný text');
  assert.equal(A.store.idle, true);
});

// Odpojit a smazat písně (LC.store.wipeSongs) při plném úložišti: smazání ostatních písní místo
// uvolní a newSong (flush + detach) by otevřenou píseň zapsal zpět.

/** Plné úložiště, které se uvolní prvním smazáním (removeItem). */
function fullUntilRemove() {
  const s = fullableStorage();
  const remove = s.removeItem;
  s.removeItem = (k) => {
    s.full = false;
    return remove(k);
  };
  return s;
}

/** Jako newSong v aplikaci: odchod od otevřené písně. @param {any} store */
async function leave(store) {
  await store.flush();
  store.detach();
}

/** Píseň z textu s vlastním id (fromText dává vždy stejné). */
function own(text) {
  const r = fromText(text);
  return { song: { ...r.song, id: U.newSongId() }, lines: r.lines };
}

const songKeys = (storage) => [...storage.map.keys()].filter((k) => k.startsWith(LC.store.SONG_PREFIX));

test('wipeSongs: otevřená nová píseň, kterou plné úložiště nezapsalo, po smazání nezůstane (ani v lyricon:last)', async () => {
  const storage = fullUntilRemove();
  const A = tab(storage);
  const old = own('a').song;
  await A.store.save(old, { adopt: true });
  A.store.detach();
  const { song, lines } = own('b');
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: song.r[lines[0]].m, x: 'nezapsaná nová' }).song);
  await A.store.flush();
  assert.equal(A.store.status, 'quota');
  assert.equal(storage.getItem(LC.store.SONG_PREFIX + song.id), null, 'nová píseň v úložišti není');
  await LC.store.wipeSongs(A.store, { withBands: false, openId: song.id, isBand: () => false, wipeBands: async () => {} });
  await leave(A.store);
  assert.deepEqual(songKeys(storage), [], 'v úložišti nezůstala žádná píseň');
  assert.equal(storage.getItem(LC.store.LAST_KEY), null);
  assert.equal(A.conflicts.length, 0);
});

/** Píseň kapely otevřená s nezapsanou změnou při plném úložišti + moje píseň. */
async function bandSetup() {
  const storage = fullUntilRemove();
  const A = tab(storage);
  const mine = own('moje').song;
  await A.store.save(mine, { adopt: true });
  A.store.detach();
  const { song, lines } = own('kapela');
  await A.store.save(song, { adopt: true });
  const band = new Set([song.id]);
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: song.r[lines[0]].m, x: 'nezapsaná změna' }).song);
  await A.store.flush();
  assert.equal(A.store.status, 'quota');
  // Jako bands.wipeAll: písně kapel se mažou přímo v úložišti, ne přes store.remove.
  const wipeBands = async () => {
    for (const id of band) storage.removeItem(LC.store.SONG_PREFIX + id);
    band.clear();
  };
  const o = { openId: song.id, isBand: (id) => band.has(id), wipeBands };
  return { storage, A, mine, song, o };
}

test('wipeSongs s knihovnami kapel: otevřená píseň kapely se nevrátí ani jako kopie „(souběžná úprava)“', async () => {
  const { storage, A, o } = await bandSetup();
  await LC.store.wipeSongs(A.store, { withBands: true, ...o });
  await leave(A.store);
  assert.deepEqual(songKeys(storage), [], 'v úložišti nezůstala žádná píseň');
  assert.equal(A.conflicts.length, 0, 'žádná kopie při souběhu');
});

test('wipeSongs bez knihoven kapel: otevřená píseň kapely na zařízení zůstane i s nezapsanou změnou', async () => {
  const { storage, A, mine, song, o } = await bandSetup();
  await LC.store.wipeSongs(A.store, { withBands: false, ...o });
  await leave(A.store);
  assert.equal(storage.getItem(LC.store.SONG_PREFIX + mine.id), null, 'moje píseň je smazaná');
  assert.deepEqual(songKeys(storage), [LC.store.SONG_PREFIX + song.id]);
  const kept = (await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + song.id))).song;
  assert.equal(kept.a[kept.r[LC.model.lineOrder(kept)[0]].m].x, 'nezapsaná změna');
  assert.equal(A.conflicts.length, 0);
});

test('remove původní písně po souběhu nezahodí nezapsanou kopii (stav patří kopii)', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const B = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  B.store.adopt(song.id);
  await B.store.save(run(song, { type: 'setText', variant: v, x: 'z jiné karty' }).song);
  // A zapíše souběžnou změnu → kopie; její další úprava se kvůli plnému úložišti nezapíše.
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'první' }).song);
  await A.store.flush();
  assert.equal(A.conflicts.length, 1);
  const copy = A.conflicts[0].copy;
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaná kopie' }).song);
  await A.store.flush();
  assert.equal(A.store.contentPending, true);
  storage.full = false;
  A.store.remove(song.id);
  assert.equal(A.store.contentPending, true, 'nezapsaná kopie dál čeká');
  A.store.detach();
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + copy.id))).song.a[v].x, 'rozepsaná kopie');
});

test('plné úložiště a souběh: nezapsaná kopie se neohlásí, stav čeká pod původním id, po uvolnění místa vznikne kopie', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const B = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  B.store.adopt(song.id);
  const key = LC.store.SONG_PREFIX + song.id;
  // Jiná karta uloží novější verzi, tahle má rozepsanou změnu a úložiště je plné.
  await B.store.save(run(song, { type: 'setText', variant: v, x: 'z jiné karty' }).song);
  const other = storage.getItem(key);
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song);
  const before = [...storage.map.keys()].sort();
  const url = await A.store.flush();
  assert.equal(A.store.status, 'quota');
  assert.equal(A.conflicts.length, 0, 'kopie neexistuje, nic se neohlásí');
  assert.deepEqual([...storage.map.keys()].sort(), before, 'žádná nová píseň v úložišti');
  assert.equal(storage.getItem(key), other, 'verze z jiné karty beze změny');
  assert.equal(A.store.contentPending, true, 'rozepsaná změna dál čeká');
  assert.equal(A.store.changedElsewhere(song.id), true, 'souběh trvá');
  assert.equal((await LC.codec.decode(/** @type {string} */ (url))).song.id, song.id, 'adresa drží původní id, ne nezapsanou kopii');
  // Místo se uvolní: další pokus uloží kopii a ohlásí ji.
  storage.full = false;
  await A.store.flush();
  assert.equal(A.conflicts.length, 1);
  const copy = A.conflicts[0].copy;
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + copy.id))).song.a[v].x, 'rozepsaný text');
  assert.equal(storage.getItem(key), other);
  assert.equal(A.store.contentPending, false);
});

test('store.seq: mění se s každou naplánovanou změnou (pojistka Sdílet)', async () => {
  const A = tab(memStorage());
  const { song, lines } = fromText('a');
  await A.store.save(song, { adopt: true });
  const n = A.store.seq;
  await A.store.flush();
  assert.equal(A.store.seq, n, 'flush bez změny seq nemění');
  A.store.schedule(run(song, { type: 'setText', variant: song.r[lines[0]].m, x: 'b' }).song);
  assert.equal(A.store.seq, n + 1);
});

test('quotaPending: jen změna, kterou plné úložiště nezapsalo; ne změna, která přišla až během zápisu', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  assert.equal(A.store.quotaPending, false);
  // Změna během zápisu (jako úprava od AI): čeká, ale úložiště plné není.
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'b' }).song);
  const p = A.store.flush();
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'od AI' }).song);
  await p;
  assert.equal(A.store.contentPending, true);
  assert.equal(A.store.quotaPending, false, 'falešná quota po flush');
  await A.store.flush();
  // Plné úložiště: nezapsaná změna = quotaPending.
  storage.full = true;
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'c' }).song);
  await A.store.flush();
  assert.equal(A.store.status, 'quota');
  assert.equal(A.store.quotaPending, true);
  // Místo se uvolnilo a během zápisu přišla další změna: status 'quota' z minula už neplatí.
  storage.full = false;
  const q = A.store.flush();
  A.store.schedule(run(song, { type: 'setText', variant: v, x: 'd' }).song);
  await q;
  assert.equal(A.store.contentPending, true);
  assert.equal(A.store.quotaPending, false);
  // Změna pohledu při plném úložišti quotaPending není.
  await A.store.flush();
  storage.full = true;
  A.store.schedule({ ...song, ui: { s: lines[0] } }, { ui: true });
  await A.store.flush();
  assert.equal(A.store.status, 'quota');
  assert.equal(A.store.quotaPending, false);
});

test('plné úložiště + píseň smazaná v jiné kartě: nepovedený detach nic neztratí, nový zápis po uvolnění místa uloží kopii', async () => {
  const storage = fullableStorage();
  const A = tab(storage);
  const B = tab(storage);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await A.store.save(song, { adopt: true });
  B.store.adopt(song.id);
  storage.full = true;
  const cur = run(song, { type: 'setText', variant: v, x: 'rozepsaný text' }).song;
  A.store.schedule(cur);
  await A.store.flush();
  assert.equal(A.store.quotaPending, true);
  B.store.remove(song.id);
  assert.equal(A.store.changedElsewhere(song.id), true);
  // Aplikace (goneElsewhere): detach se nepovede → stav karty znovu naplánovat.
  const res = A.store.detach();
  assert.equal(res && res.ok, false);
  A.store.schedule(cur);
  await A.store.flush();
  assert.equal(A.store.quotaPending, true, 'rozepsaná změna dál čeká');
  assert.equal(A.conflicts.length, 0);
  assert.equal(storage.getItem(LC.store.SONG_PREFIX + song.id), null, 'smazaná píseň se nevrátila');
  storage.full = false;
  await A.store.flush();
  assert.equal(A.conflicts.length, 1);
  const copy = A.conflicts[0].copy;
  assert.equal(A.conflicts[0].from, song.id);
  assert.equal((await LC.codec.decode(storage.getItem(LC.store.SONG_PREFIX + copy.id))).song.a[v].x, 'rozepsaný text');
  assert.equal(storage.getItem(LC.store.SONG_PREFIX + song.id), null, 'smazaná píseň se nevrátila ani po uvolnění místa');
  assert.equal(A.store.contentPending, false);
});
