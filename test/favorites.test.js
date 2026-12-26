'use strict';
// Pohled Oblíbené (krok 4, UX kap. 6): výpočet z modelu, změna hlavní varianty, srdíčka kombinací
// nezávislá na srdíčkách řádků, pohled v odkazu.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, chain, fromText } = require('./helpers.js');
const { example1, example2 } = require('./examples.js');

const M = LC.model;

/** Položky pohledu jako krátký zápis: K:<id> = kombinace, L:<id>:<hlavní>:<ostatní>[:fav]. */
function shape(song) {
  return M.favorites(song).parts.map((p) => p.items.map((it) => ('combo' in it
    ? 'K:' + it.combo
    : ['L', it.line, it.main, it.others.join(','), it.fav ? 'fav' : ''].join(':'))));
}

test('favorites: bez srdíček je pohled prázdný, ale celá píseň je v pořadí', () => {
  const { song, lines } = fromText('a\nb\n\nc');
  const f = M.favorites(song);
  assert.equal(f.empty, true);
  assert.deepEqual(f.parts.map((p) => p.part), song.p.map((p) => p.i));
  assert.deepEqual(f.parts.flatMap((p) => p.items.map((it) => 'line' in it && it.line)), lines);
});

test('favorites: hlavní varianta a pod ní ostatní oblíbené v pořadí řádku', () => {
  const { song, lines } = fromText('a\nb');
  const l = lines[1];
  const r = chain(song, [
    { type: 'addVariant', line: l, x: 'b2' },
    { type: 'addVariant', line: l, x: 'b3' },
  ]);
  const [b1, b2, b3] = r.song.r[l].v;
  let s = chain(r.song, [
    { type: 'setHeart', variant: b3, h: true },
    { type: 'setHeart', variant: b2, h: true },
  ]).song;
  assert.equal(M.favorites(s).empty, false);
  assert.deepEqual(shape(s)[0][1], ['L', l, b1, [b2, b3].join(','), 'fav'].join(':'), 'hlavní bez srdíčka, oblíbené pod ní');
  assert.deepEqual(shape(s)[0][0], ['L', lines[0], s.r[lines[0]].m, '', ''].join(':'), 'řádek bez srdíček zůstane pro souvislost');
  // Změna hlavní přímo v pohledu = setMain: nová hlavní zmizí z „ostatních“, srdíčka se nemění.
  s = run(s, { type: 'setMain', line: l, variant: b3 }).song;
  assert.deepEqual(shape(s)[0][1], ['L', l, b3, b2, 'fav'].join(':'));
  assert.ok(s.a[b2].h && s.a[b3].h && !s.a[b1].h);
  // Odebrání srdíčka hlavní varianty nezmění hlavní; řádek zůstane oblíbený kvůli b2.
  s = run(s, { type: 'setHeart', variant: b3, h: false }).song;
  assert.equal(s.r[l].m, b3);
  assert.deepEqual(shape(s)[0][1], ['L', l, b3, b2, 'fav'].join(':'));
  s = run(s, { type: 'setHeart', variant: b2, h: false }).song;
  assert.equal(M.favorites(s).empty, true);
  assert.equal(s.r[l].m, b3);
});

test('favorites, příklad 1: obě oblíbené dvojice A+B1 / A+B2 před prvním řádkem, srdíčka nezávislá', () => {
  const e = example1();
  let s = e.song;
  assert.equal(M.favorites(s).empty, true, 'kombinace bez ♥ v pohledu nejsou');
  s = chain(s, [
    { type: 'setComboHeart', combo: e.K1, h: true },
    { type: 'setComboHeart', combo: e.K2, h: true },
  ]).song;
  const f = M.favorites(s);
  assert.equal(f.empty, false);
  assert.deepEqual(shape(s)[0], ['K:' + e.K1, 'K:' + e.K2, ['L', e.l1, e.A, '', ''].join(':'), ['L', e.l2, e.B1, '', ''].join(':')]);
  assert.ok([e.A, e.B1, e.B2].every((v) => !s.a[v].h), 'srdíčko kombinace nedá srdíčka variantám');
  // Přepínání jako celek.
  s = run(s, { type: 'applyCombo', combo: e.K2 }).song;
  assert.ok(M.isComboActive(s, s.c[1]) && !M.isComboActive(s, s.c[0]));
  s = run(s, { type: 'applyCombo', combo: e.K1 }).song;
  assert.ok(M.isComboActive(s, s.c[0]) && !M.isComboActive(s, s.c[1]));
  // Srdíčko varianty nezmění srdíčka kombinací a naopak.
  s = run(s, { type: 'setHeart', variant: e.B2, h: true }).song;
  assert.ok(s.c.every((c) => c.h === 1));
  s = run(s, { type: 'setComboHeart', combo: e.K1, h: false }).song;
  assert.ok(s.a[e.B2].h && !s.c[0].h);
  assert.deepEqual(shape(s)[0], ['K:' + e.K2, ['L', e.l1, e.A, '', ''].join(':'), ['L', e.l2, e.B1, e.B2, 'fav'].join(':')]);
});

test('favorites, příklad 2: kombinace přes refrén je v místě prvního řádku i po vložení řádku před refrén', () => {
  const e = example2();
  let s = run(e.song, { type: 'setComboHeart', combo: e.K2, h: true }).song;
  assert.deepEqual(shape(s)[1][0], 'K:' + e.K2);
  s = run(s, { type: 'insertLine', part: s.p[0].i, index: 2, x: 'nový' }).song;
  assert.deepEqual(shape(s)[1][0], 'K:' + e.K2);
  assert.equal(shape(s)[0].length, 3);
  // Kombinace přes dvě části: v části s prvním řádkem.
  const r = run(s, { type: 'addCombo', lines: [e.lines[1], e.d], t: 'přes části' });
  s = run(r.song, { type: 'setComboHeart', combo: r.created[0], h: true }).song;
  assert.equal(shape(s)[0][1], 'K:' + r.created[0], 'před druhým řádkem první části');
});

test('isComboFixed: kombinace z řádků s jediným zněním', () => {
  const { song, lines } = fromText('a\nb\nc');
  let r = run(song, { type: 'addCombo', lines: [lines[0], lines[1]] });
  let s = r.song;
  assert.equal(M.isComboFixed(s, s.c[0]), true);
  assert.equal(M.isComboActive(s, s.c[0]), true, 'proto vždy použitá');
  s = run(s, { type: 'addVariant', line: lines[1], x: 'b2' }).song;
  assert.equal(M.isComboFixed(s, s.c[0]), false);
});

test('pohled Oblíbené je v odkazu (ui.w = f) a přežije kódování', async () => {
  const e = example1();
  const s = run(e.song, { type: 'setUi', ui: { w: 'f' } }).song;
  const back = (await LC.codec.decode(await LC.codec.encode(s))).song;
  assert.equal(back.ui && back.ui.w, 'f');
});
