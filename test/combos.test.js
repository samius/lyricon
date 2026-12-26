'use strict';
// Kombinace (krok 3, UX kap. 5): pomocné výpočty modelu, výchozí název, Použít jako jeden krok
// Zpět, rozpracovaný výběr (ui.d) v odkazu a v historii, kombinace přes víc částí.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, chain, fromText } = require('./helpers.js');
const { example1, example2 } = require('./examples.js');

const M = LC.model;

test('lineRange: souvislý úsek v pořadí písně i přes hranici části, směr nehraje roli', () => {
  const { song, lines } = fromText('a\nb\n\nc\nd\ne');
  assert.deepEqual(M.lineRange(song, lines[1], lines[3]), [lines[1], lines[2], lines[3]]);
  assert.deepEqual(M.lineRange(song, lines[3], lines[1]), [lines[1], lines[2], lines[3]]);
  assert.deepEqual(M.lineRange(song, lines[4], lines[4]), [lines[4]]);
  assert.deepEqual(M.lineRange(song, 'zz', lines[0]), [lines[0]], 'neznámý začátek = jen cíl');
});

test('inSongOrder a comboLines: pořadí písně, ne pořadí označení; comboHome = část prvního řádku', () => {
  const { song, lines } = fromText('a\nb\n\nc\nd');
  assert.deepEqual(M.inSongOrder(song, [lines[3], lines[0], lines[3], 'zz']), [lines[0], lines[3]]);
  const r = run(song, { type: 'addCombo', lines: [lines[3], lines[1]] });
  const combo = r.song.c[0];
  assert.deepEqual(M.comboLines(r.song, combo), [lines[1], lines[3]]);
  assert.equal(M.comboHome(r.song, combo), r.song.p[0].i, 'kombinace přes dvě části má čip v první');
  // Po přesunu řádku do druhé části se domov kombinace přesune taky.
  const moved = run(r.song, { type: 'moveLine', line: lines[1], part: r.song.p[1].i, index: 0 }).song;
  assert.equal(M.comboHome(moved, moved.c[0]), moved.p[1].i);
});

test('výchozí název „Kombinace N“: po smazání se název neopakuje', () => {
  const { song, lines } = fromText('a\nb\nc');
  let s = chain(song, [
    { type: 'addCombo', lines: [lines[0], lines[1]] },
    { type: 'addCombo', lines: [lines[1], lines[2]] },
  ]).song;
  assert.deepEqual(s.c.map((c) => c.t), ['Kombinace 1', 'Kombinace 2']);
  s = run(s, { type: 'deleteCombo', combo: s.c[0].i }).song;
  s = run(s, { type: 'addCombo', lines: [lines[0], lines[2]] }).song;
  assert.deepEqual(s.c.map((c) => c.t), ['Kombinace 2', 'Kombinace 3']);
  assert.equal(LC.ops.comboTitle(s), 'Kombinace 4');
});

test('bez horní meze na dvojice: kombinace z celé části i přes víc částí, sdílený řádek i varianta', () => {
  const { song, lines } = fromText('a\nb\nc\nd\ne\n\nf\ng');
  const s = chain(song, [
    { type: 'addCombo', lines: lines.slice(0, 5), t: 'celá sloka' },
    { type: 'addCombo', lines: [lines[4], lines[5], lines[6]], t: 'přes části' },
  ]).song;
  assert.equal(Object.keys(s.c[0].m).length, 5);
  assert.equal(s.c[0].m[lines[4]], s.c[1].m[lines[4]], 'obě kombinace sdílí řádek i variantu');
  assert.deepEqual(M.combosWithLine(s, lines[4]).map((c) => c.t), ['celá sloka', 'přes části']);
});

test('Použít kombinaci = jeden krok Zpět; srdíčka a ostatní řádky beze změny', () => {
  const e = example2();
  // Nejdřív použitá druhá, pak první – Zpět vrátí přesně druhou čtveřici.
  let s = run(e.song, { type: 'applyCombo', combo: e.K2 }).song;
  const h = LC.history.createHistory(s);
  h.commit(run(s, { type: 'applyCombo', combo: e.K1 }).song);
  assert.deepEqual(M.activeCombos(h.present), [e.K1]);
  h.undo();
  assert.deepEqual(M.activeCombos(h.present), [e.K2]);
  assert.equal(h.present.r[e.b].m, e.B2);
  assert.equal(h.present.r[e.c].m, e.C2);
  assert.equal(h.present.r[e.lines[0]].m, s.r[e.lines[0]].m, 'řádek mimo kombinaci se nezměnil');
});

test('karta kombinace: změna varianty řádku, přejmenování, srdíčko – nezávislé na řádcích', () => {
  const e = example1();
  let s = chain(e.song, [
    { type: 'setComboVariant', combo: e.K1, line: e.l2, variant: e.B2 },
    { type: 'renameCombo', combo: e.K1, t: 'Rým na „pryč“' },
    { type: 'setComboHeart', combo: e.K1, h: true },
  ]).song;
  const k1 = s.c.find((c) => c.i === e.K1);
  assert.equal(k1.m[e.l2], e.B2);
  assert.equal(k1.t, 'Rým na „pryč“');
  assert.equal(k1.h, 1);
  assert.ok(!s.a[e.B2].h && !s.a[e.A].h, 'srdíčko kombinace srdíčka variant nemění');
  assert.equal(s.r[e.l2].m, e.B1, 'změna v kartě nemění používanou variantu');
  assert.throws(() => run(s, { type: 'setComboVariant', combo: e.K1, line: e.l2, variant: e.A }), /nepatří/);
});

test('kombinace má v modelu připravenou poznámku (UI v kroku 5)', () => {
  const e = example1();
  const s = run(e.song, { type: 'setComboNote', combo: e.K2, n: 'lepší do druhé sloky' }).song;
  assert.equal(s.c[1].n, 'lepší do druhé sloky');
  assert.equal(run(s, { type: 'setComboNote', combo: e.K2, n: '' }).song.c[1].n, undefined);
});

test('rozpracovaný výběr ui.d: v odkazu se zachová v pořadí, neplatné ID se zahodí', async () => {
  const { song, lines } = fromText('a\nb\nc');
  const s = run(song, { type: 'setUi', ui: { d: [lines[2], lines[0]] } }).song;
  const frag = await LC.codec.encode(s);
  const back = await LC.codec.decode('#' + frag);
  assert.deepEqual(back.song.ui.d, [lines[2], lines[0]]);
  // Prázdný výběr se do odkazu nepíše.
  const none = run(s, { type: 'setUi', ui: { d: [] } }).song;
  assert.equal(LC.canon.stringify(none).includes('"d"'), false);
  // Ruční odkaz s neexistujícím řádkem ve výběru: píseň se otevře, výběr se zahodí.
  const bad = JSON.parse(LC.canon.stringify(s));
  bad.ui.d = [lines[0], 'zz'];
  const opened = await LC.codec.decode('#lc1.j.' + LC.codec.toBase64Url(new TextEncoder().encode(JSON.stringify(bad))));
  assert.equal(opened.song.ui, undefined);
  assert.ok(opened.warnings.some((w) => w.code === 'ui-dropped'));
});

test('rozpracovaný výběr není krok Zpět; Zpět po uložení kombinace ji odebere a výběr nechá', () => {
  const { song, lines } = fromText('a\nb\nc');
  const h = LC.history.createHistory(song);
  h.setUi(run(h.present, { type: 'setUi', ui: { d: [lines[0], lines[1]] } }).song);
  assert.equal(h.canUndo, false);
  h.commit(run(h.present, { type: 'addCombo', lines: h.present.ui.d }).song);
  h.setUi(run(h.present, { type: 'setUi', ui: { d: [] } }).song);
  h.undo();
  assert.equal(M.combos(h.present).length, 0);
  assert.deepEqual(h.present.ui.d, []);
});

test('vložení řádku do kombinace (mezi její řádky) ani smazání nesouvisejícího řádku ji nemění', () => {
  const e = example2();
  const before = JSON.stringify(e.song.c);
  const part = e.song.p[1].i;
  let s = run(e.song, { type: 'insertLine', part, index: 2, text: 'vložený' }).song;
  s = run(s, { type: 'deleteLine', line: e.lines[0] }).song;
  assert.equal(JSON.stringify(s.c), before);
  assert.deepEqual(LC.ops.affectedCombos(e.song, { type: 'deleteLine', line: e.lines[0] }), []);
});
