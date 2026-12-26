'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, UUID_RE, run, chain, empty, fromText } = require('./helpers.js');
const { example1, example2 } = require('./examples.js');

const M = LC.model;

test('příklad 1: A + B1 a A + B2 sdílí jednu variantu A', () => {
  const e = example1();
  let s = e.song;
  // Obě kombinace se srdíčkem.
  s = chain(s, [
    { type: 'setComboHeart', combo: e.K1, h: true },
    { type: 'setComboHeart', combo: e.K2, h: true },
  ]).song;
  assert.equal(M.combos(s).length, 2);
  assert.ok(M.combos(s).every((c) => c.h === 1));
  // A je v obou kombinacích tatáž varianta.
  assert.equal(M.combos(s)[0].m[e.l1], e.A);
  assert.equal(M.combos(s)[1].m[e.l1], e.A);

  // Přepínání jako celek.
  s = run(s, { type: 'applyCombo', combo: e.K2 }).song;
  assert.equal(s.r[e.l2].m, e.B2);
  assert.deepEqual(M.activeCombos(s), [e.K2]);
  s = run(s, { type: 'applyCombo', combo: e.K1 }).song;
  assert.equal(s.r[e.l2].m, e.B1);
  assert.deepEqual(M.activeCombos(s), [e.K1]);
  // Přepnutí nezměnilo srdíčka kombinací ani variant.
  assert.ok(M.combos(s).every((c) => c.h === 1));

  // Oprava překlepu v A se projeví v obou dvojicích.
  s = run(s, { type: 'setText', variant: e.A, x: 'verš A (opraveno)' }).song;
  for (const c of M.combos(s)) assert.equal(s.a[c.m[e.l1]].x, 'verš A (opraveno)');

  // Jiné A jen pro jednu dvojici = nová varianta A2 a úprava té kombinace.
  const a2 = run(s, { type: 'addVariant', line: e.l1, x: 'verš A2' });
  s = run(a2.song, { type: 'setComboVariant', combo: e.K2, line: e.l1, variant: a2.created[0] }).song;
  assert.equal(M.combos(s)[0].m[e.l1], e.A);
  assert.equal(M.combos(s)[1].m[e.l1], a2.created[0]);
  // Přidání A2 nezměnilo hlavní variantu řádku 1.
  assert.equal(s.r[e.l1].m, e.A);
});

test('příklad 1: srdíčka variant a kombinací jsou nezávislá na hlavní variantě', () => {
  const e = example1();
  let s = chain(e.song, [
    { type: 'setHeart', variant: e.B1, h: true },
    { type: 'setHeart', variant: e.B2, h: true },
    { type: 'setComboHeart', combo: e.K2, h: true },
    { type: 'setMain', line: e.l2, variant: e.B2 },
    { type: 'setMain', line: e.l2, variant: e.B1 },
    { type: 'applyCombo', combo: e.K2 },
  ]).song;
  assert.equal(s.a[e.B1].h, 1);
  assert.equal(s.a[e.B2].h, 1);
  assert.equal(M.combos(s)[0].h, undefined);
  assert.equal(M.combos(s)[1].h, 1);
  s = run(s, { type: 'setHeart', variant: e.B1, h: false }).song;
  assert.equal(s.a[e.B1].h, undefined);
  assert.equal(s.a[e.B2].h, 1);
});

test('příklad 2: přepnutí vybere přesně příslušnou čtveřici, A1 a D1 společné', () => {
  const e = example2();
  let s = run(e.song, { type: 'applyCombo', combo: e.K2 }).song;
  assert.deepEqual([e.a, e.b, e.c, e.d].map((l) => s.r[l].m), [e.A1, e.B2, e.C2, e.D1]);
  assert.deepEqual(M.activeCombos(s), [e.K2]);
  s = run(s, { type: 'applyCombo', combo: e.K1 }).song;
  assert.deepEqual([e.a, e.b, e.c, e.d].map((l) => s.r[l].m), [e.A1, e.B1, e.C1, e.D1]);
  assert.deepEqual(M.activeCombos(s), [e.K1]);
  const [k1, k2] = M.combos(s);
  assert.equal(k1.m[e.a], k2.m[e.a]);
  assert.equal(k1.m[e.d], k2.m[e.d]);
});

test('příklad 2: vložení řádku před refrén ani přesuny neposunou odkazy kombinací', () => {
  const e = example2();
  const refren = e.song.p[1].i;
  const sloka = e.song.p[0].i;
  let s = chain(e.song, [
    { type: 'insertLine', part: refren, index: 0, text: 'nový první řádek refrénu' },
    { type: 'insertLine', part: sloka, index: 2, text: 'nový řádek na konci sloky' },
    { type: 'moveLine', line: e.d, part: refren, index: 1 },
    { type: 'movePart', part: refren, index: 0 },
  ]).song;
  // Kombinace odkazují stále na stejné řádky a varianty (stejné texty).
  const texts = (c) => Object.keys(c.m).map((l) => s.a[c.m[l]].x).sort();
  assert.deepEqual(texts(M.combos(s)[0]), ['A1', 'B1', 'C1', 'D1']);
  assert.deepEqual(texts(M.combos(s)[1]), ['A1', 'B2', 'C2', 'D1']);
  s = run(s, { type: 'applyCombo', combo: e.K2 }).song;
  assert.equal(s.a[s.r[e.b].m].x, 'B2');
  assert.equal(s.a[s.r[e.c].m].x, 'C2');
  // Nové řádky kombinace nezměnily.
  assert.equal(Object.keys(M.combos(s)[0].m).length, 4);
});

test('aktivních kombinací může být víc najednou, pokud se nepřekrývají', () => {
  const { song, lines } = fromText('a\nb\nc\nd');
  let s = run(song, { type: 'addCombo', lines: [lines[0], lines[1]] }).song;
  s = run(s, { type: 'addCombo', lines: [lines[2], lines[3]] }).song;
  assert.equal(M.activeCombos(s).length, 2);
});

test('kombinace potřebuje aspoň 2 řádky a varianty svých řádků', () => {
  const { song, lines } = fromText('a\nb');
  assert.throws(() => run(song, { type: 'addCombo', lines: [lines[0]] }), { code: 'op' });
  const foreign = song.r[lines[1]].m;
  assert.throws(() => run(song, { type: 'addCombo', m: { [lines[0]]: foreign, [lines[1]]: foreign } }), { code: 'op' });
});

test('poznámka zůstává u varianty i po změně hlavní', () => {
  const e = example1();
  let s = run(e.song, { type: 'setVariantNote', variant: e.B1, n: 'rytmus?\ndruhý řádek' }).song;
  s = run(s, { type: 'setMain', line: e.l2, variant: e.B2 }).song;
  assert.equal(s.a[e.B1].n, 'rytmus?\ndruhý řádek');
  assert.equal(s.a[e.B2].n, undefined);
  s = run(s, { type: 'setVariantNote', variant: e.B1, n: '' }).song;
  assert.equal('n' in s.a[e.B1], false);
});

test('nová varianta je kopie hlavního znění a hlavní se nemění', () => {
  const { song, lines } = fromText('původní znění');
  const res = run(song, { type: 'addVariant', line: lines[0] });
  const v = res.created[0];
  assert.equal(res.song.a[v].x, 'původní znění');
  assert.equal(res.song.r[lines[0]].m, song.r[lines[0]].m);
  assert.deepEqual(res.song.r[lines[0]].v, [song.r[lines[0]].m, v]);
});

test('ID se nikdy znovu nepoužije, ani po smazání', () => {
  const { song, lines } = fromText('a\nb');
  const r1 = run(song, { type: 'addVariant', line: lines[0], x: 'x' });
  const r2 = run(r1.song, { type: 'deleteVariant', variant: r1.created[0] });
  const r3 = run(r2.song, { type: 'addVariant', line: lines[0], x: 'y' });
  assert.notEqual(r3.created[0], r1.created[0]);
});

test('apply nemění vstupní píseň (neměnnost)', () => {
  const e = example1();
  const before = JSON.stringify(e.song);
  const frozen = deepFreeze(JSON.parse(before));
  for (const op of [
    { type: 'setText', variant: e.A, x: 'změna' },
    { type: 'deleteVariant', variant: e.B1 },
    { type: 'deleteLine', line: e.l1 },
    { type: 'deletePart', part: frozen.p[0].i },
    { type: 'duplicatePart', part: frozen.p[0].i },
    { type: 'applyCombo', combo: e.K2 },
    { type: 'moveLine', line: e.l2, part: frozen.p[0].i, index: 0 },
    { type: 'setUi', ui: { w: 'r', s: e.l1 } },
  ]) {
    run(frozen, op); // deepFreeze by na zápis do vstupu hodil výjimku (strict mode)
  }
  assert.equal(JSON.stringify(frozen), before);
});

function deepFreeze(o) {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

test('duplikát části (opakovaný refrén) má nová ID a kombinace se nekopírují', () => {
  const e = example2();
  const refren = e.song.p[1];
  const res = run(e.song, { type: 'duplicatePart', part: refren.i });
  const s = res.song;
  assert.equal(s.p.length, 3);
  const copy = s.p[2];
  assert.equal(copy.t, 'Refrén');
  assert.equal(copy.r.length, 4);
  assert.ok(copy.r.every((l) => !refren.r.includes(l)));
  assert.deepEqual(copy.r.map((l) => s.a[s.r[l].m].x), ['A1', 'B1', 'C1', 'D1']);
  assert.equal(s.r[copy.r[1]].v.length, 2);
  assert.equal(M.combos(s).length, 2);
  // Úprava kopie nemění originál.
  const s2 = run(s, { type: 'setText', variant: s.r[copy.r[0]].m, x: 'jiné A1' }).song;
  assert.equal(s2.a[e.A1].x, 'A1');
});

test('text řádku: konce řádků a řídicí znaky pryč, diakritika a uvozovky zůstanou', () => {
  const { song, lines } = fromText('x');
  const v = song.r[lines[0]].m;
  const s = run(song, { type: 'setText', variant: v, x: 'Ž„luťoučký“ ‚kůň‘ it’s\r\ndál\u0007\tkonec 🎸' }).song;
  assert.equal(s.a[v].x, 'Ž„luťoučký“ ‚kůň‘ it’s dál\tkonec 🎸');
});

test('neznámá operace a neznámé ID hodí chybu op', () => {
  const s = empty();
  assert.throws(() => run(s, { type: 'nic' }), { code: 'op' });
  assert.throws(() => run(s, { type: 'setText', variant: 'zz', x: '' }), { code: 'op' });
  assert.throws(() => run(s, { type: 'setText', variant: '__proto__', x: '' }), { code: 'op' });
});

test('limit počtu řádků hlídá i apply', () => {
  const s = empty();
  const lines = Array.from({ length: LC.util.LIMITS.lines + 1 }, (_, i) => 'r' + i);
  assert.throws(() => run(s, { type: 'addPart', lines }), { code: 'limit' });
});

test('createSong: jedna část Sloka 1 s prázdným řádkem', () => {
  const s = LC.model.createSong({ id: 'abcdef1234', now: 5 });
  assert.equal(s.p.length, 1);
  assert.equal(s.p[0].t, 'Sloka 1');
  assert.equal(LC.model.mainText(s, s.p[0].r[0]), '');
  assert.match(LC.model.createSong().id, UUID_RE);
});

