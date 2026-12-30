'use strict';
// Prázdný řádek jde smazat: co je prázdné (neviditelné znaky), co řádek skrývá, text lišty.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, chain, fromText } = require('./helpers.js');

const U = LC.util;
const M = LC.model;

test('isBlank: mezery, NBSP, nulová šířka, \\r, měkký spojovník, BOM a směr textu = prázdné', () => {
  for (const x of ['', ' ', ' ', '​', '‌‍', '⁠', '﻿', '­', '\r', '\t  ​\r\n', '‎‏', ' ', '　', '⁦⁩']) {
    assert.equal(U.isBlank(x), true, JSON.stringify(x));
  }
  for (const x of ['a', ' a ', '+', '*', '.', ' x', '́']) assert.equal(U.isBlank(x), false, JSON.stringify(x));
});

test('vložený řádek s neviditelnými znaky zůstane v písni prázdný (cleanLine je nesmaže, isBlank ano)', () => {
  const { song, lines } = fromText('raz\ndva\ntri');
  const s = run(song, { type: 'setText', variant: song.r[lines[1]].m, x: ' ​\r' }).song;
  const x = M.mainText(s, lines[1]);
  assert.notEqual(x, '');
  assert.equal(U.isBlank(x), true);
});

test('lineExtras: prázdný řádek bez ničeho', () => {
  const { song, lines } = fromText('raz\n \ntri');
  assert.deepEqual(M.lineExtras(song, lines[1]), { variants: 0, note: false, chords: false, votes: false, any: false });
  assert.equal(M.lineExtras(song, 'neni').any, false);
});

test('lineExtras: další varianta s textem, prázdná varianta se nepočítá, používaná se nepočítá', () => {
  const { song, lines } = fromText('raz\nx\ntri');
  const lid = lines[1];
  let s = run(song, { type: 'setText', variant: song.r[lid].m, x: '' }).song;
  s = chain(s, [{ type: 'addVariant', line: lid, x: 'skryté' }, { type: 'addVariant', line: lid, x: '​' }]).song;
  assert.equal(M.lineExtras(s, lid).variants, 1);
  s = run(s, { type: 'addVariant', line: lid, x: 'další' }).song;
  assert.equal(M.lineExtras(s, lid).variants, 2);
  // Používaná je „\u200b“ (řádek je pořád prázdný) – počítají se jen ostatní s textem.
  s = run(s, { type: 'setMain', line: lid, variant: s.r[lid].v[2] }).song;
  assert.equal(M.lineExtras(s, lid).variants, 2);
  // Používaná „skryté“: z ostatních má text jen „další“.
  s = run(s, { type: 'setMain', line: lid, variant: s.r[lid].v[1] }).song;
  assert.equal(M.lineExtras(s, lid).variants, 1);
});

test('lineExtras: poznámka, akordy (i na pozici 0 a za koncem), hlasy; rozhodnutí samo ne', () => {
  const { song, lines } = fromText('raz\nx\ntri');
  const lid = lines[1];
  const vid = song.r[lid].m;
  const s0 = run(song, { type: 'setText', variant: vid, x: '' }).song;
  assert.equal(M.lineExtras(run(s0, { type: 'setVariantNote', variant: vid, n: 'pozor' }).song, lid).note, true);
  const c0 = run(s0, { type: 'setChord', variant: vid, at: 0, chord: 'Am' }).song;
  assert.equal(M.lineExtras(c0, lid).chords, true);
  const c9 = run(s0, { type: 'setChord', variant: vid, at: 9, chord: 'G' }).song;
  assert.equal(M.lineExtras(c9, lid).chords, true);
  const h = run(s0, { type: 'setHeart', variant: vid, h: true }).song;
  assert.equal(M.lineExtras(h, lid).votes, true);
  const d = chain(s0, [{ type: 'addVariant', line: lid, x: '' }, { type: 'setDecided', line: lid, d: true }]).song;
  assert.equal(d.r[lid].d, 1);
  assert.equal(M.lineExtras(d, lid).any, false);
});

test('text lišty se skrytým obsahem: jedna věta, seznam s čárkou a „a“', () => {
  const T = LC.text;
  const none = { variants: 0, note: false, chords: false, votes: false };
  assert.equal(T.lineExtras({ ...none, variants: 1 }), 'Řádek má ještě další variantu s textem.');
  assert.equal(T.lineExtras({ ...none, variants: 1, note: true }), 'Řádek má ještě další variantu s textem a poznámku.');
  assert.equal(T.lineExtras({ ...none, variants: 2, note: true, chords: true, votes: true }), 'Řádek má ještě 2 další varianty s textem, poznámku, akordy a hlasy.');
  assert.equal(T.lineExtras({ ...none, variants: 5 }), 'Řádek má ještě 5 dalších variant s textem.');
  assert.equal(T.lineExtras({ ...none, variants: 4 }), 'Řádek má ještě 4 další varianty s textem.');
  assert.equal(T.lineExtras({ ...none, variants: 12, votes: true }), 'Řádek má ještě 12 dalších variant s textem a hlasy.');
  assert.equal(T.lineExtras({ ...none, chords: true }), 'Řádek má ještě akordy.');
});

test('smazání prázdného řádku pod řádkem s variantami: deleteLine projde, joinLine ne', () => {
  const { song, lines } = fromText('raz\nx\ntri');
  let s = run(song, { type: 'addVariant', line: lines[0], x: 'jiné' }).song;
  s = run(s, { type: 'setText', variant: s.r[lines[1]].m, x: ' ' }).song;
  assert.throws(() => run(s, { type: 'joinLine', line: lines[1] }));
  const out = run(s, { type: 'deleteLine', line: lines[1] }).song;
  assert.deepEqual(M.lineOrder(out).map((l) => M.mainText(out, l)), ['raz', 'tri']);
});
