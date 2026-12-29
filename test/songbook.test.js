'use strict';
// Zpěvník a pořadí písní (UX zkoušky/koncertu kap. 4): výběr podle štítku, pořadí, vynechané, číslování.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');

const SB = LC.songbook;

/** Píseň knihovny. @param {string} id @param {string} t @param {string[]} g @param {number} [u] */
const ref = (id, t, g, u = 0) => ({ id, t, g, u });

const LIB = [
  ref('a', 'Ranní vlak', ['Koncert'], 5),
  ref('b', 'Most přes řeku', ['koncert', 'zkouška'], 9),
  ref('c', 'Noční město', ['KONCERT'], 3),
  ref('d', 'Čajovna', ['Koncert'], 7),
  ref('e', '', ['Koncert'], 1),
  ref('f', 'Jiná', ['zkouška'], 8),
  ref('g', 'Bez štítku', [], 2),
];

/** Id v pořadí. @param {{ song: { id: string } }[]} items */
const ids = (items) => items.map((it) => it.song.id);

/** Úložiště v paměti. */
function memStorage() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return {
    getItem: (/** @type {string} */ k) => (m.has(k) ? /** @type {string} */ (m.get(k)) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, String(v)),
    removeItem: (/** @type {string} */ k) => void m.delete(k),
    m,
  };
}

test('výběr podle štítku bez rozlišení velikosti písmen, ALL = všechny', () => {
  assert.deepEqual(SB.select(LIB, 'koncert').map((s) => s.id), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(SB.select(LIB, 'zkouška').map((s) => s.id), ['b', 'f']);
  assert.deepEqual(SB.select(LIB, 'nic'), []);
  assert.equal(SB.select(LIB, SB.ALL).length, LIB.length);
});

test('výchozí pořadí podle názvu česky (Č za C, bez názvu jako „Bez názvu“), všechny zařazené a očíslované', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), null);
  assert.deepEqual(ids(items), ['e', 'd', 'b', 'c', 'a']);
  assert.deepEqual(items.map((it) => it.n), [1, 2, 3, 4, 5]);
  assert.ok(items.every((it) => it.on));
});

test('uložené pořadí; nové písně na konec podle názvu; id bez štítku / smazané se vynechají', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), { o: ['c', 'zz', 'a', 'f'], x: [] });
  assert.deepEqual(ids(items), ['c', 'a', 'e', 'd', 'b']);
});

test('vynechané písně: číslo 0, ostatní se číslují bez nich', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), { o: ['a', 'b', 'c', 'd', 'e'], x: ['b', 'd'] });
  assert.deepEqual(items.map((it) => [it.song.id, it.on, it.n]), [['a', true, 1], ['b', false, 0], ['c', true, 2], ['d', false, 0], ['e', true, 3]]);
  assert.equal(SB.count(items), 3);
});

test('přesun drží místa skrytých id (píseň, která štítek ztratila, se vrátí na místo)', () => {
  const saved = { o: ['a', 'f', 'b', 'c'], x: [] };
  const songs = SB.select(LIB, 'koncert');
  const items = SB.order(songs, saved);
  assert.deepEqual(ids(items), ['a', 'b', 'c', 'e', 'd']);
  const r = SB.move(saved, items, 'c', -2);
  assert.ok(r);
  assert.equal(r.at, 0);
  // f (bez štítku koncert) zůstal na 2. místě.
  assert.deepEqual(r.list.o, ['c', 'f', 'a', 'b', 'e', 'd']);
  assert.deepEqual(ids(SB.order(songs, r.list)), ['c', 'a', 'b', 'e', 'd']);
  // Kdyby f štítek dostal zpátky, je mezi c a a.
  const back = [...songs, ref('f', 'Jiná', ['koncert'])];
  assert.deepEqual(ids(SB.order(back, r.list)), ['c', 'f', 'a', 'b', 'e', 'd']);
});

test('přesun na krajích nic nedělá, o víc míst se zastaví na kraji', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), null);
  assert.equal(SB.move(null, items, 'e', -1), null);
  assert.equal(SB.move(null, items, 'a', 1), null);
  assert.equal(SB.move(null, items, 'nic', 1), null);
  const r = SB.move(null, items, 'd', 10);
  assert.ok(r);
  assert.equal(r.at, 4);
  assert.deepEqual(r.list.o, ['e', 'b', 'c', 'a', 'd']);
});

test('zařadit / vynechat', () => {
  let l = SB.setOn(null, 'a', false);
  assert.deepEqual(l.x, ['a']);
  l = SB.setOn(l, 'a', false);
  assert.deepEqual(l.x, ['a'], 'bez duplicit');
  l = SB.setOn(l, 'b', false);
  l = SB.setOn(l, 'a', true);
  assert.deepEqual(l.x, ['b']);
});

test('Seřadit podle názvu / nejnovější první; vynechané zůstanou vynechané', () => {
  const songs = SB.select(LIB, 'koncert');
  const saved = { o: ['a', 'b', 'c', 'd', 'e'], x: ['c'] };
  const items = SB.order(songs, saved);
  const byNew = SB.sort(saved, items, 'new');
  assert.deepEqual(byNew.o, ['b', 'd', 'a', 'c', 'e']);
  assert.deepEqual(byNew.x, ['c']);
  const byTitle = SB.sort(byNew, SB.order(songs, byNew), 'title');
  assert.deepEqual(byTitle.o, ['e', 'd', 'b', 'c', 'a']);
});

test('hlášení po přesunu', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), { o: ['a', 'b', 'c', 'd', 'e'], x: ['d'] });
  assert.equal(SB.moved(items, 'b'), 'Most přes řeku je teď 2. z 4.');
  assert.equal(SB.moved(items, 'd'), 'Čajovna je teď na 4. místě z 5 (vynechaná).');
  assert.equal(SB.moved(items, 'nic'), '');
});

test('Kopírovat pořadí: jen zařazené, capo jen > 0, transpozice ne', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), { o: ['a', 'b', 'c', 'd', 'e'], x: ['b'] });
  const capo = (/** @type {string} */ id) => (id === 'c' ? 3 : 0);
  assert.equal(SB.copyText('Koncert', items, capo), 'Koncert\n1. Ranní vlak\n2. Noční město (capo 3)\n3. Čajovna\n4. Bez názvu\n');
  assert.equal(SB.copyText('  ', items.slice(0, 1), capo), '1. Ranní vlak\n');
});

test('obsah zpěvníku: čísla, názvy a kotvy jen zařazených písní', () => {
  const items = SB.order(SB.select(LIB, 'koncert'), { o: ['a', 'b'], x: ['a'] });
  assert.deepEqual(SB.toc(items).slice(0, 2), [
    { n: 1, title: 'Most přes řeku', id: 'b', anchor: 'sb-1' },
    { n: 2, title: 'Bez názvu', id: 'e', anchor: 'sb-2' },
  ]);
});

test('krok stránky = výška − 2 řádky, aspoň jeden řádek', () => {
  assert.equal(SB.pageStep(800, 40), 720);
  assert.equal(SB.pageStep(60, 40), 40);
  assert.equal(SB.pageStep(0, 0), 1);
});

test('uložený seznam po kontrole: neplatná data = prázdný, duplicity a ne-texty pryč', () => {
  assert.deepEqual(SB.clean(null), { o: [], x: [] });
  assert.deepEqual(SB.clean('x'), { o: [], x: [] });
  assert.deepEqual(SB.clean({ o: ['a', 'a', 3, '', 'b'], x: 'a', t: ' Koncert ', u: 5 }), { o: ['a', 'b'], x: [], t: ' Koncert ', u: 5 });
  assert.deepEqual(SB.clean({ o: [], x: [], t: '   ' }), { o: [], x: [] });
});

test('úložiště: get/set, poškozený záznam = prázdný, ořez na 50 nejdéle nepoužitých', () => {
  const st = memStorage();
  let t = 0;
  const store = SB.createStore(/** @type {any} */ (st), () => ++t);
  assert.deepEqual(store.get('koncert'), { o: [], x: [] });
  store.set('koncert', { o: ['a', 'b'], x: ['b'] });
  assert.deepEqual(store.get('koncert'), { o: ['a', 'b'], x: ['b'], u: 1 });
  // Klíč podobný číslu i prázdný klíč (Všechny písně) se ukládají normálně.
  store.set('2024', { o: ['c'], x: [] });
  store.set(SB.ALL, { o: ['d'], x: [] });
  assert.deepEqual(store.get('2024').o, ['c']);
  assert.deepEqual(store.get(SB.ALL).o, ['d']);
  for (let i = 0; i < 60; i++) store.set('s' + i, { o: ['x' + i], x: [] });
  const all = JSON.parse(/** @type {string} */ (st.getItem(SB.KEY)));
  assert.equal(Object.keys(all).length, SB.MAX_LISTS);
  assert.deepEqual(store.get('koncert'), { o: [], x: [] }, 'nejstarší vypadl');
  assert.deepEqual(store.get('s59').o, ['x59']);
  // Znovu uložený starý seznam je zase nejnovější.
  store.set('s10', { o: ['y'], x: [] });
  store.set('nový', { o: [], x: [] });
  assert.deepEqual(store.get('s10').o, ['y']);
  st.setItem(SB.KEY, '{rozbité');
  assert.deepEqual(store.get('s10'), { o: [], x: [] });
  st.setItem(SB.KEY, '[1,2]');
  assert.deepEqual(store.get('s10'), { o: [], x: [] });
  // Klíč z prototypu objektu není seznam.
  assert.deepEqual(store.get('constructor'), { o: [], x: [] });
});

test('štítek „__proto__“ se uloží a přečte jako obyčejný klíč (úložiště i paměť)', () => {
  const st = memStorage();
  const store = SB.createStore(/** @type {any} */ (st), () => 1);
  store.set('__proto__', { o: ['a', 'b'], x: ['b'] });
  store.set('koncert', { o: ['c'], x: [] });
  assert.deepEqual(store.get('__proto__'), { o: ['a', 'b'], x: ['b'], u: 1 });
  assert.deepEqual(store.get('koncert').o, ['c']);
  assert.deepEqual(Object.keys(JSON.parse(/** @type {string} */ (st.getItem(SB.KEY)))).sort(), ['__proto__', 'koncert']);
  const mem = SB.createStore(null);
  mem.set('__proto__', { o: ['d'], x: [] });
  assert.deepEqual(mem.get('__proto__').o, ['d']);
  assert.deepEqual(mem.get('koncert'), { o: [], x: [] });
});

test('plné pořadí (MAX_IDS): přesun nové písně se neztratí, vypadnou nejdřív id mimo knihovnu', () => {
  const N = SB.MAX_IDS;
  // Plný seznam: polovina id smazaných písní (mimo knihovnu), polovina písní bez štítku (v knihovně).
  const gone = Array.from({ length: N / 2 }, (_, i) => 'gone' + i);
  const other = Array.from({ length: N / 2 }, (_, i) => 'other' + i);
  const saved = { o: [...gone, ...other], x: [] };
  const songs = [ref('new1', 'Nová', ['Koncert']), ref('new2', 'Další', ['Koncert'])];
  const items = SB.order(songs, saved);
  assert.deepEqual(items.map((it) => it.song.id), ['new2', 'new1']);
  const known = [...other, 'new1', 'new2'];
  const r = /** @type {NonNullable<ReturnType<typeof SB.move>>} */ (SB.move(saved, items, 'new1', -1, known));
  assert.equal(r.list.o.length, N);
  assert.deepEqual(SB.order(songs, r.list).map((it) => it.song.id), ['new1', 'new2'], 'přesun drží');
  assert.ok(other.every((id) => r.list.o.includes(id)), 'písně knihovny zůstaly');
  assert.ok(!r.list.o.includes('gone0') && !r.list.o.includes('gone1'), 'vypadla nejstarší id mimo knihovnu');
  // Bez knihovny (nebo když jsou všechna id v knihovně) se ořezává od začátku, zobrazené zůstanou.
  const r2 = /** @type {NonNullable<ReturnType<typeof SB.move>>} */ (SB.move(saved, items, 'new1', -1));
  assert.equal(r2.list.o.length, N);
  assert.deepEqual(SB.order(songs, r2.list).map((it) => it.song.id), ['new1', 'new2']);
  assert.deepEqual(r2.list.o.slice(0, 2), ['gone2', 'gone3']);
  // Seřadit stejně.
  const s = SB.sort(saved, items, 'title', known);
  assert.deepEqual(SB.order(songs, s).map((it) => it.song.id), ['new2', 'new1']);
  assert.equal(s.o.length, N);
});

test('úložiště bez localStorage nebo plné: platí v paměti', () => {
  const store = SB.createStore(null);
  store.set('k', { o: ['a'], x: [] });
  assert.deepEqual(store.get('k').o, ['a']);
  const full = SB.createStore(/** @type {any} */ ({ getItem: () => null, setItem: () => { throw new Error('quota'); } }));
  full.set('k', { o: ['b'], x: [] });
  assert.deepEqual(full.get('k').o, ['b']);
});

test('pořadí písní nemění formát písně: songbook nesahá na pole písně', () => {
  const s = ref('a', 'Ranní vlak', ['Koncert'], 5);
  const before = JSON.stringify(s);
  SB.order([s], { o: ['a'], x: ['a'] });
  SB.copyText('x', SB.order([s], null), () => 2);
  assert.equal(JSON.stringify(s), before);
});

// ---------- zpěvník: možnosti a texty (UX koncertu kap. 3.7, 6, 7) ----------

test('možnosti zpěvníku: výchozí, platné hodnoty, poškozený záznam', () => {
  const def = { cover: true, num: true, chords: null, key: true, pages: 'flow', font: 'm' };
  assert.deepEqual(SB.options(null), def);
  assert.deepEqual(SB.options('{'), def);
  assert.deepEqual(SB.options('[1]'), def);
  assert.deepEqual(SB.options({ cover: 'ne', pages: 'x', font: 'xl', chords: 1 }), def);
  assert.deepEqual(SB.options(JSON.stringify({ cover: false, num: false, chords: false, key: false, pages: 'page', font: 's' })),
    { cover: false, num: false, chords: false, key: false, pages: 'page', font: 's' });
  assert.equal(SB.options({ chords: true, font: 'l' }).chords, true);
  assert.equal(SB.options({ font: 'l' }).font, 'l');
  assert.deepEqual(SB.FONT_PT, { s: 10.5, m: 12, l: 14 });
});

test('počty písní a hlavička', () => {
  assert.equal(SB.songsWord(1), '1 píseň');
  assert.equal(SB.songsWord(3), '3 písně');
  assert.equal(SB.songsWord(5), '5 písní');
  assert.equal(SB.songsWord(0), '0 písní');
  assert.equal(SB.heading(9), 'Zpěvník · 9 písní');
  assert.equal(SB.coverLine(9, new Date(2026, 11, 28)), '9 písní · 28. 12. 2026');
  assert.equal(SB.coverLine(2, new Date(2027, 0, 3)), '2 písně · 3. 1. 2027');
});

test('popisek transpozice a capa: 0, 1, 3 a víc písní', () => {
  assert.equal(SB.keyNote([]), 'Žádná vybraná píseň nemá transpozici ani capo.');
  assert.equal(SB.keyNote([{ title: 'A', t: 0, c: 0 }]), 'Žádná vybraná píseň nemá transpozici ani capo.');
  assert.equal(SB.keyNote([{ title: 'X', t: 0, c: 0 }, { title: 'Noční město', t: 2, c: 3 }]), 'Týká se 1 písně: Noční město (+2, capo 3).');
  assert.equal(SB.keyNote([{ title: 'A', t: 2, c: 0 }, { title: 'B', t: 0, c: 1 }, { title: 'C', t: -1, c: 0 }]),
    'Týká se 3 písní: A (+2), B (capo 1), C (−1).');
  const five = ['A', 'B', 'C', 'D', 'E'].map((title) => ({ title, t: 1, c: 0 }));
  assert.equal(SB.keyNote(five), 'Týká se 5 písní: A (+1), B (+1), C (+1) a další 2.');
});

test('chybějící písně a nápověda k PDF podle platformy', () => {
  assert.equal(SB.brokenNote([]), '');
  assert.equal(SB.brokenNote(['A']), '1 píseň se nepodařilo načíst a ve zpěvníku chybí: A.');
  assert.equal(SB.brokenNote(['A', 'B']), '2 písně se nepodařilo načíst a ve zpěvníku chybí: A, B.');
  assert.equal(SB.platformOf({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), 'ios');
  assert.equal(SB.platformOf({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }), 'ios');
  assert.equal(SB.platformOf({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }), 'other');
  assert.equal(SB.platformOf({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }), 'android');
  assert.equal(SB.platformOf({}), 'other');
  assert.equal(SB.pdfHint('ios'), 'V náhledu tisku klepni na Sdílet ↑ → Uložit do Souborů. Vznikne PDF. Když se okno tisku neotevře, otevři Lyricon v Safari.');
  assert.equal(SB.pdfHint('android'), 'V okně tisku zvol tiskárnu „Uložit jako PDF“.');
  assert.equal(SB.pdfHint('other'), 'V okně tisku zvol „Uložit jako PDF“ a vypni Záhlaví a zápatí.');
});

test('název zpěvníku: zadaný, jinak štítek, jinak prázdný', () => {
  assert.equal(SB.bookTitle(' Vánoce 2026 ', 'Koncert'), 'Vánoce 2026');
  assert.equal(SB.bookTitle('', 'Koncert'), 'Koncert');
  assert.equal(SB.bookTitle(undefined, ''), '');
});
