'use strict';
// Otevření odkazu bez tichého přepsání (plán 4.3, rozhodnutí PM 2) a úložiště jen s URL (plán 4.1, 4.2).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, NOW, UUID_RE, run, fromText } = require('./helpers.js');

const I = LC.importer;

function seq() {
  let i = 0;
  return () => ((i++ * 7) % 36) / 36;
}

test('píseň, kterou v knihovně nemám → nová se stejným id a štítkem z odkazu', () => {
  const { song } = fromText('a');
  const res = I.resolve([], song, { now: NOW });
  assert.equal(res.kind, 'new');
  assert.equal(res.song.id, song.id);
  assert.equal(res.song.f, 1);
});

test('stejný obsah → otevře uloženou, nic nového nevznikne (UI stav z odkazu)', () => {
  const { song, lines } = fromText('a');
  const incoming = run(song, { type: 'setUi', ui: { w: 'r', s: lines[0] } }).song;
  const stored = { ...song, u: song.u - 5000 };
  const res = I.resolve([stored], { ...incoming, u: NOW + 1 }, { now: NOW });
  assert.equal(res.kind, 'same');
  assert.equal(res.song.id, song.id);
  assert.equal(res.song.u, stored.u);
  assert.deepEqual(res.song.ui, { w: 'r', s: lines[0] });
});

test('jiná verze stejné písně → nabídka sloučení do mé písně (nic se nemění)', () => {
  const { song, lines } = fromText('a');
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'návrh spoluautora' }).song;
  const res = I.resolve([song], theirs, { now: NOW });
  assert.equal(res.kind, 'merge');
  assert.equal(res.song, song);
  assert.equal(res.incoming, theirs);
  assert.deepEqual(res.plan.items.map((i) => i.label), ['Nové znění řádku 1']);
});

test('id odkazu v knihovně není, ale o odkazu ano → sloučení do písně o; bez o → nová píseň', () => {
  const { song, lines } = fromText('a');
  const theirs = { ...run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song, id: 'cizipisen01', o: song.id };
  const res = I.resolve([song], theirs, { now: NOW });
  assert.equal(res.kind, 'merge');
  assert.equal(res.song.id, song.id);
  const stranger = { ...theirs, o: undefined };
  assert.equal(I.resolve([song], stranger, { now: NOW }).kind, 'new');
  // Stejné id má přednost před o.
  const other = { ...song, id: 'jinapisen01', t: 'Jiná' };
  const both = { ...theirs, id: other.id, o: song.id };
  assert.equal(I.resolve([song, other], both, { now: NOW }).song.id, other.id);
});

test('párování nikdy přes název: jiné id i o, stejný název → nová píseň', () => {
  const { song } = fromText('a');
  const twin = { ...fromText('b').song, id: 'jinapisen02', t: song.t };
  assert.equal(I.resolve([song], twin, { now: NOW }).kind, 'new');
});

test('Otevřít jako kopii (copyFor): jiná verze stejné písně → nová kopie, původní beze změny', () => {
  const { song, lines } = fromText('a');
  const mine = song;
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'návrh spoluautora' }).song;
  const res = I.copyFor([mine], theirs, { now: new Date(2026, 11, 26, 12).getTime(), rng: seq() });
  assert.equal(res.kind, 'copy');
  assert.notEqual(res.song.id, mine.id);
  assert.match(res.song.id, UUID_RE);
  assert.equal(res.song.o, mine.id);
  assert.equal(res.song.f, 1);
  assert.equal(res.song.t, 'Zkouška (z odkazu 26. 12.)');
  assert.equal(res.originalId, mine.id);
  assert.equal(res.song.r[lines[0]].v.length, 2);
  // Původní objekt nezměněn.
  assert.equal(mine.r[lines[0]].v.length, 1);
});

test('stejný vrácený odkaz podruhé → otevře už vytvořenou kopii', () => {
  const { song, lines } = fromText('a');
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song;
  const first = I.copyFor([song], theirs, { now: NOW });
  const again = I.resolve([song, first.song], theirs, { now: NOW + 86400000 });
  assert.equal(again.kind, 'same');
  assert.equal(again.song.id, first.song.id);
});

test('upravená kopie a nový vrácený odkaz → sloučení do mé písně, jako kopie další kopie', () => {
  const { song, lines } = fromText('a');
  const v1 = run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song;
  const copy = I.copyFor([song], v1, { now: NOW }).song;
  const v2 = run(v1, { type: 'addVariant', line: lines[0], x: 'c' }).song;
  const res = I.resolve([song, copy], v2, { now: NOW });
  assert.equal(res.kind, 'merge');
  assert.equal(res.song.id, song.id);
  const again = I.copyFor([song, copy], v2, { now: NOW });
  assert.equal(again.kind, 'copy');
  assert.notEqual(again.song.id, copy.id);
});

test('změna jen názvu je jiný obsah → sloučení se sporem názvu', () => {
  const { song } = fromText('a');
  const renamed = run(song, { type: 'setTitle', t: 'Nový název' }).song;
  const res = I.resolve([song], renamed, { now: NOW });
  assert.equal(res.kind, 'merge');
  assert.deepEqual(res.plan.conflicts.map((c) => c.kind), ['title']);
});

test('Nahradit moji verzi jen výslovně: obsah příchozí, id moje', () => {
  const { song, lines } = fromText('a');
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song;
  const copy = I.copyFor([song], theirs, { now: NOW }).song;
  const replaced = I.replaceExisting(song, copy);
  assert.equal(replaced.id, song.id);
  assert.equal(replaced.o, undefined);
  assert.equal(replaced.f, undefined);
  assert.equal(replaced.t, 'Zkouška');
  assert.equal(replaced.r[lines[0]].v.length, 2);
});

// --- úložiště ---

function fakeStorage(opts = {}) {
  const map = new Map();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (opts.quota && !k.endsWith('probe') && [...map.values()].join('').length + v.length > opts.quota) {
        const e = new Error('quota');
        e.name = 'QuotaExceededError';
        throw e;
      }
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
  };
}

function fakeTimers() {
  const list = [];
  return {
    set: (fn, ms) => {
      const t = { fn, ms };
      list.push(t);
      return t;
    },
    clear: (t) => {
      const i = list.indexOf(t);
      if (i >= 0) list.splice(i, 1);
    },
    list,
  };
}

function makeStore(storage, extra = {}) {
  const urls = [];
  const timers = fakeTimers();
  const store = LC.store.createStore({
    storage,
    getHref: () => 'file:///home/x/lyricon/index.html#stare',
    replaceUrl: (u) => urls.push(u),
    setTimer: timers.set,
    clearTimer: timers.clear,
    ...extra,
  });
  return { store, urls, timers };
}

test('v localStorage jsou jen URL písní pod klíči lyricon:*', async () => {
  const st = fakeStorage();
  const { store, urls } = makeStore(st);
  const a = fromText('první píseň').song;
  const b = { ...fromText('druhá píseň', 'Druhá').song, id: 'druha00001' };
  await store.save(a);
  await store.save(b);
  assert.deepEqual([...st.map.keys()].sort(), ['lyricon:last', 'lyricon:song:druha00001', 'lyricon:song:testsong01']);
  for (const v of st.map.values()) {
    assert.match(v, /^file:\/\/\/home\/x\/lyricon\/index\.html#lc1\.[zj]\./);
    await LC.codec.decode(v);
  }
  assert.equal(st.getItem('lyricon:last'), urls[urls.length - 1]);
  const lib = await store.library();
  assert.deepEqual(lib.songs.map((x) => x.song.t).sort(), ['Druhá', 'Zkouška']);
  assert.deepEqual(lib.broken, []);
});

test('rychlé změny: debounce sloučí zápisy, flush uloží hned poslední stav', async () => {
  const st = fakeStorage();
  const { store, urls, timers } = makeStore(st);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  let s = song;
  for (const x of ['a1', 'a12', 'a123']) {
    s = run(s, { type: 'setText', variant: v, x }).song;
    store.schedule(s);
  }
  assert.equal(timers.list.length, 1);
  assert.equal(timers.list[0].ms, 400);
  assert.equal(store.status, 'saving');
  assert.equal(urls.length, 0);
  // „Kopírovat odkaz“ hned po posledním znaku.
  const url = await store.flush();
  assert.equal(timers.list.length, 0);
  assert.equal(urls.length, 1);
  const { song: back } = await LC.codec.decode(url);
  assert.equal(back.a[v].x, 'a123');
  assert.equal(store.status, 'saved');
  // flush bez čekající změny vrátí poslední URL a nic nezapisuje.
  assert.equal(await store.flush(), url);
  assert.equal(urls.length, 1);
});

test('časovač debounce zapíše sám; starší zápis nikdy nepřepíše novější', async () => {
  const st = fakeStorage();
  const { store, urls, timers } = makeStore(st);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  store.schedule(run(song, { type: 'setText', variant: v, x: 'starší' }).song);
  timers.list[0].fn();
  store.schedule(run(song, { type: 'setText', variant: v, x: 'novější' }).song);
  const last = await store.flush();
  assert.equal(urls.length, 2);
  assert.equal((await LC.codec.decode(urls[1])).song.a[v].x, 'novější');
  assert.equal(st.getItem('lyricon:song:testsong01'), last);
});

test('plné úložiště: aplikace nespadne, stav quota, adresa se aktualizuje', async () => {
  const st = fakeStorage({ quota: 50 });
  const statuses = [];
  const { store, urls } = makeStore(st, { onStatus: (s) => statuses.push(s) });
  const url = await store.save(fromText('a').song);
  assert.ok(url);
  assert.equal(urls.length, 1);
  assert.equal(store.status, 'quota');
  assert.ok(statuses.includes('quota'));
});

test('nedostupné úložiště → režim jen odkaz', async () => {
  const broken = { get length() { return 0; }, key: () => null, getItem: () => null, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
  const { store, urls } = makeStore(broken);
  assert.equal(store.status, 'no-storage');
  await store.save(fromText('a').song);
  assert.equal(urls.length, 1);
  assert.deepEqual(await store.library(), { songs: [], broken: [] });
  const { store: s2 } = makeStore(null);
  assert.equal(s2.status, 'no-storage');
});

test('store.open: nová, stejná a odlišná verze; původní záznam se nepřepíše', async () => {
  const st = fakeStorage();
  const { store } = makeStore(st);
  const { song, lines } = fromText('a');
  const link1 = 'file:///jiny/pocitac/index.html#' + (await LC.codec.encode(song));
  const r1 = await store.open(link1);
  assert.equal(r1.kind, 'new');
  assert.equal(r1.song.f, 1);
  const stored = st.getItem('lyricon:song:' + song.id);
  // Znovu stejný odkaz → stejná píseň, nic nového.
  const r2 = await store.open(link1);
  assert.equal(r2.kind, 'same');
  assert.equal(st.map.size, 2);
  // Vrácená verze → nabídka sloučení: otevře se moje píseň, nic se nezapíše, kopie nevznikne.
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song;
  const encoded = '#' + (await LC.codec.encode(theirs));
  const r3 = await store.open(encoded);
  assert.equal(r3.kind, 'merge');
  assert.equal(r3.song.id, song.id);
  assert.equal(st.getItem('lyricon:song:' + song.id), stored);
  assert.equal(st.map.size, 2);
  // Otevřít jako kopii → kopie, původní záznam beze změny.
  const r4 = await store.openCopy(await LC.codec.decode(encoded));
  assert.equal(r4.kind, 'copy');
  assert.equal(st.getItem('lyricon:song:' + song.id), stored);
  assert.ok(st.getItem('lyricon:song:' + r4.song.id));
  assert.equal(st.map.size, 3);
  // Poškozený odkaz nic nezapíše.
  await assert.rejects(store.open('#lc1.z.poskozeny!'), { code: 'corrupt' });
  assert.equal(st.map.size, 3);
});

test('poškozený záznam v knihovně se ohlásí, ostatní se načtou', async () => {
  const st = fakeStorage();
  const { store } = makeStore(st);
  await store.save(fromText('a').song);
  st.setItem('lyricon:song:rozbita001', 'file:///x#lc1.z.AAAA');
  const lib = await store.library();
  assert.equal(lib.songs.length, 1);
  assert.deepEqual(lib.broken, [{ key: 'lyricon:song:rozbita001', error: 'corrupt' }]);
});

test('jiný čítač nx při stejném obsahu → stejná píseň, žádná kopie (vrácený odkaz po přidání a smazání varianty)', () => {
  const { song, lines } = fromText('a\nb');
  const added = run(song, { type: 'addVariant', line: lines[0] });
  const back = run(added.song, { type: 'deleteVariant', variant: added.created[0] }).song;
  assert.ok(back.nx > song.nx);
  assert.equal(LC.canon.contentKey(back), LC.canon.contentKey(song));
  const res = I.resolve([back], { ...song, u: NOW + 1 }, { now: NOW });
  assert.equal(res.kind, 'same');
  assert.equal(res.song.nx, back.nx);
});

test('flushSync: čekající stav zapíše hned synchronně jako lc1.j, pozdní async zápis ho nepřepíše', async () => {
  const st = fakeStorage();
  const session = fakeStorage();
  const { store, urls, timers } = makeStore(st, { session });
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  const first = run(song, { type: 'setText', variant: v, x: 'prvni' }).song;
  store.schedule(first);
  // debounce doběhne, async zápis (gzip) běží…
  timers.list[0].fn();
  const second = run(first, { type: 'setText', variant: v, x: 'prvniXYZ' }).song;
  store.schedule(second);
  const pendingTimer = timers.list[timers.list.length - 1];
  // …a stránka odchází: synchronní zápis posledního stavu.
  const url = store.flushSync();
  assert.match(url, /#lc1\.j\./);
  assert.ok(!timers.list.includes(pendingTimer));
  assert.equal(st.getItem('lyricon:song:testsong01'), url);
  assert.equal(st.getItem('lyricon:last'), url);
  assert.equal(urls[urls.length - 1], url);
  assert.equal(session.getItem('lyricon:tab'), 'testsong01');
  assert.equal((await LC.codec.decode(url)).song.a[v].x, 'prvniXYZ');
  // Starší async zápis doběhne až teď a nic nepřepíše.
  assert.equal(await store.flush(), url);
  assert.equal(st.getItem('lyricon:song:testsong01'), url);
  assert.equal(urls[urls.length - 1], url);
  // Nic nečeká → flushSync nic nezapíše.
  assert.equal(store.flushSync(), null);
  // Další úprava zapíše zase lc1.z.
  store.schedule(run(second, { type: 'setText', variant: v, x: 'prvniXYZ!' }).song);
  assert.match(await store.flush(), /#lc1\.z\./);
});

test('reload se starším fragmentem stejné písně z této karty → otevře uloženou verzi, žádná kopie', async () => {
  const st = fakeStorage();
  const { store } = makeStore(st);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  const older = LC.ops.apply(song, { type: 'setText', variant: v, x: 'prvni' }, { now: NOW + 1000 }).song;
  const olderUrl = await store.save(older);
  const newer = LC.ops.apply(older, { type: 'setText', variant: v, x: 'prvniXYZ' }, { now: NOW + 2000 }).song;
  store.schedule(newer);
  const newerUrl = store.flushSync();
  const res = await store.open(olderUrl, { resume: song.id, now: NOW + 3000 });
  assert.equal(res.kind, 'resume');
  assert.equal(res.song.a[v].x, 'prvniXYZ');
  const lib = await store.library();
  assert.equal(lib.songs.length, 1);
  assert.equal((await LC.codec.decode(st.getItem('lyricon:last'))).song.a[v].x, 'prvniXYZ');
  assert.ok(newerUrl);
  // Bez `resume` (jiná karta, vložený starý odkaz) platí dál pravidla otevření (sloučení).
  const copy = await store.open(olderUrl, { now: NOW + 3000 });
  assert.equal(copy.kind, 'merge');
  // Novější fragment než uložená verze se neobnovuje, ale řeší podle pravidel (sloučení).
  const newest = LC.ops.apply(newer, { type: 'setText', variant: v, x: 'cizi' }, { now: NOW + 9000 }).song;
  const res2 = await store.open(await LC.codec.encode(newest), { resume: song.id, now: NOW + 9500 });
  assert.equal(res2.kind, 'merge');
});

test('kopie písně bez názvu: stejný odkaz podruhé otevře tu samou kopii', () => {
  const { song, lines } = fromText('a', '');
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song;
  const first = I.copyFor([song], theirs, { now: NOW });
  assert.equal(first.kind, 'copy');
  assert.match(first.song.t, /^Bez názvu \(z odkazu \d+\. \d+\.\)$/);
  const again = I.resolve([song, first.song], theirs, { now: NOW + 86400000 });
  assert.equal(again.kind, 'same');
  assert.equal(again.song.id, first.song.id);
});

test('kopie písně s dlouhým (zkráceným) názvem: stejný odkaz podruhé otevře tu samou kopii', () => {
  const long = 'Dlouhý název '.repeat(30).slice(0, LC.util.LIMITS.title);
  const { song, lines } = fromText('a', long);
  const theirs = run(song, { type: 'addVariant', line: lines[0], x: 'b' }).song;
  const first = I.copyFor([song], theirs, { now: NOW });
  assert.equal(first.kind, 'copy');
  assert.equal(first.song.t.length, LC.util.LIMITS.title);
  const again = I.resolve([song, first.song], theirs, { now: NOW });
  assert.equal(again.kind, 'same');
  assert.equal(again.song.id, first.song.id);
  // Jiný název (liší se v části, která v kopii zůstala) → nová kopie.
  const other = { ...theirs, t: 'X' + long.slice(1) };
  assert.equal(I.resolve([song, first.song], other, { now: NOW }).kind, 'merge');
  assert.equal(I.copyFor([song, first.song], other, { now: NOW }).kind, 'copy');
});

test('název kopie: shoda přesně podle pravidel copyTitle', () => {
  assert.equal(I.copyTitleMatches('Noc (z odkazu 1. 2.)', 'Noc'), true);
  assert.equal(I.copyTitleMatches('Noc (z odkazu 1. 2.)', 'Den'), false);
  assert.equal(I.copyTitleMatches('Bez názvu (z odkazu 26. 12.)', ''), true);
  assert.equal(I.copyTitleMatches('Přejmenovaná', 'Noc'), false);
});

test('obnova uložené verze jen při reloadu a Zpět/Vpřed, běžná navigace ne', () => {
  assert.equal(LC.store.resumeFor('reload', 'abc'), 'abc');
  assert.equal(LC.store.resumeFor('back_forward', 'abc'), 'abc');
  assert.equal(LC.store.resumeFor('navigate', 'abc'), null);
  assert.equal(LC.store.resumeFor(undefined, 'abc'), null);
});

test('Zpět mezi písněmi v aplikaci (resume *) otevře uloženou verzi bez kopie', async () => {
  const st = fakeStorage();
  const { store } = makeStore(st);
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  const oldUrl = await store.save(song);
  await store.save(LC.ops.apply(song, { type: 'setText', variant: v, x: 'novější' }, { now: NOW + 1000 }).song);
  const res = await store.open(oldUrl, { resume: '*' });
  assert.equal(res.kind, 'resume');
  assert.equal(res.song.a[v].x, 'novější');
});

test('knihovna: put zapíše jinou píseň bez změny adresy, remove + restore ji vrátí', async () => {
  const st = fakeStorage();
  const { store, urls } = makeStore(st);
  const a = fromText('a').song;
  const b = { ...fromText('b', 'Druhá').song, id: 'druha00001' };
  await store.save(a);
  const n = urls.length;
  const bUrl = await store.put(b);
  assert.equal(urls.length, n, 'adresa se nemění');
  assert.equal(store.urlOf('druha00001'), bUrl);
  assert.notEqual(st.getItem('lyricon:last'), bUrl);
  // Smazání otevřené písně smaže i lyricon:last, Vrátit oboje vrátí.
  const lastBefore = st.getItem('lyricon:last');
  const removed = store.remove(a.id);
  assert.equal(store.urlOf(a.id), null);
  assert.equal(st.getItem('lyricon:last'), null);
  assert.deepEqual((await store.library()).songs.map((x) => x.song.id), ['druha00001']);
  store.restore(removed);
  assert.equal(st.getItem('lyricon:last'), lastBefore);
  assert.equal((await store.library()).songs.length, 2);
  // Smazání jiné písně lyricon:last nechá.
  store.remove('druha00001');
  assert.equal(st.getItem('lyricon:last'), lastBefore);
});

test('detach (Zpět/Vpřed hned po psaní): čekající i rozepsaný async zápis jen do úložiště, adresa se nemění', async () => {
  const st = fakeStorage();
  let href = 'file:///home/x/lyricon/index.html#lc1.z.AAAA';
  const { store, urls, timers } = makeStore(st, { getHref: () => href, session: fakeStorage() });
  const { song, lines } = fromText('a');
  const v = song.r[lines[0]].m;
  await store.save(song);
  const before = urls.length;
  // 1) debounce doběhl, async zápis běží; mezitím ještě jedna změna čeká na debounce.
  const first = run(song, { type: 'setText', variant: v, x: 'a ZZ' }).song;
  store.schedule(first);
  timers.list[0].fn();
  const second = run(first, { type: 'setText', variant: v, x: 'a ZZZ' }).song;
  store.schedule(second);
  const pendingTimer = timers.list[timers.list.length - 1];
  // 2) prohlížeč přešel na jiný záznam historie (adresa jiné písně).
  href = 'file:///home/x/lyricon/index.html#lc1.z.BBBB';
  store.detach();
  // Uloženo hned synchronně (lc1.j), ještě před doběhnutím rozepsaného async zápisu (review kola 2).
  const saved = st.getItem('lyricon:song:testsong01');
  assert.match(saved, /#lc1\.j\./);
  assert.equal((await LC.codec.decode(saved)).song.a[v].x, 'a ZZZ');
  await store.flush(); // počká na rozepsaný async zápis (ten se má zahodit)
  assert.equal(urls.length, before, 'do adresy se nic nezapsalo');
  assert.ok(!timers.list.includes(pendingTimer), 'debounce zrušen');
  assert.equal(st.getItem('lyricon:song:testsong01'), saved, 'pozdní async zápis starší verze zahozen');
  // Nic nečeká: odchod ze stránky nic nezapíše do adresy cizího záznamu.
  assert.equal(store.flushSync(), null);
  assert.equal(urls.length, before);
  // Další píseň se zapisuje normálně.
  const other = { ...fromText('b', 'B').song, id: 'jina000001' };
  const url = await store.save(other);
  assert.equal(urls[urls.length - 1], url);
  assert.equal(st.getItem('lyricon:last'), url, 'lyricon:last ukazuje na novou píseň');
  assert.equal(store.tabSongId(), 'jina000001');
});

test('detach bez čekajících změn nic nezapíše', async () => {
  const st = fakeStorage();
  const { store, urls } = makeStore(st);
  await store.save(fromText('a').song);
  const n = urls.length;
  const val = st.getItem('lyricon:song:testsong01');
  store.detach();
  await store.flush();
  assert.equal(urls.length, n);
  assert.equal(st.getItem('lyricon:song:testsong01'), val);
});
