'use strict';
// Texty rozhraní a export TXT (UX kap. 7, 9).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, fromText } = require('./helpers.js');

const T = LC.text;

test('„v 1 kombinaci / ve 2 kombinacích / v 5 kombinacích“', () => {
  const got = [1, 2, 3, 4, 5, 10, 11, 12, 14, 15, 21, 34, 50, 100, 250, 500, 1000, 2000].map(T.inCombos);
  assert.deepEqual(got, [
    'v 1 kombinaci', 've 2 kombinacích', 've 3 kombinacích', 've 4 kombinacích', 'v 5 kombinacích',
    'v 10 kombinacích', 'v 11 kombinacích', 've 12 kombinacích', 've 14 kombinacích', 'v 15 kombinacích',
    've 21 kombinacích', 've 34 kombinacích', 'v 50 kombinacích', 've 100 kombinacích', 've 250 kombinacích',
    'v 500 kombinacích', 'v 1000 kombinacích', 've 2000 kombinacích',
  ]);
  assert.equal(T.inParts(1), 'v 1 části');
  assert.equal(T.inParts(5), 'v 5 částech');
  assert.deepEqual([0, 1, 2, 4, 5, 24].map(T.lines), ['0 řádků', '1 řádek', '2 řádky', '4 řádky', '5 řádků', '24 řádků']);
});

test('datum v knihovně: dnes hh:mm, včera, d. m., jiný rok s rokem', () => {
  const now = new Date(2026, 11, 26, 15, 30).getTime();
  assert.equal(T.libraryDate(new Date(2026, 11, 26, 14, 2).getTime(), now), 'dnes 14:02');
  assert.equal(T.libraryDate(new Date(2026, 11, 26, 0, 5).getTime(), now), 'dnes 0:05');
  assert.equal(T.libraryDate(new Date(2026, 11, 25, 23, 59).getTime(), now), 'včera');
  assert.equal(T.libraryDate(new Date(2026, 11, 12, 8).getTime(), now), '12. 12.');
  assert.equal(T.libraryDate(new Date(2025, 0, 3, 8).getTime(), now), '3. 1. 2025');
});

test('TXT: název, [části], používané varianty, prázdné řádky vynechané, \\n', () => {
  const { song, lines } = fromText('Refrén:\nPojď, ještě „kousek“ dál\nnež se rozední\n\nvlak už dávno odjel\n', 'Noční vlak');
  let s = run(song, { type: 'addVariant', line: lines[2], x: 'v kapse nosím starý klíč' }).song;
  s = run(s, { type: 'setMain', line: lines[2], variant: s.r[lines[2]].v[1] }).song;
  s = run(s, { type: 'insertLine', part: s.p[1].i, index: 0 }).song; // prázdný řádek
  s = run(s, { type: 'addPart', t: 'Mezihra' }).song; // část bez textu
  assert.equal(T.toTxt(s), 'Noční vlak\n\n[Refrén]\nPojď, ještě „kousek“ dál\nnež se rozední\n\n[Sloka 1]\nv kapse nosím starý klíč\n');
  assert.equal(T.toTxt(LC.model.createSong({ id: 'abcdefghij' })), 'Bez názvu\n');
});

test('jméno souboru: malá písmena, pomlčky, diakritika zůstane, zakázané znaky pryč', () => {
  const f = (t) => T.fileName({ t }, '.txt');
  assert.equal(f('Noční vlak'), 'noční-vlak.txt');
  assert.equal(f('  A/B: "C"?  '), 'ab-c.txt');
  assert.equal(f(''), 'bez-názvu.txt');
  assert.equal(f('...'), 'bez-názvu.txt');
  assert.ok(f('x'.repeat(300)).length <= 84);
});

test('„Varianta 2 ze 2“, „1 z 5“: předložka z/ze podle vyslovení číslovky', () => {
  const T = LC.text;
  assert.equal(T.variantOf(2, 2), 'Varianta 2 ze 2');
  assert.equal(T.variantOf(1, 3), 'Varianta 1 ze 3');
  assert.equal(T.variantOf(4, 4), 'Varianta 4 ze 4');
  assert.equal(T.variantOf(1, 5), 'Varianta 1 z 5');
  const ze = [2, 3, 4, 6, 7, 13, 14, 16, 17, 20, 23, 30, 45, 60, 77, 100, 150, 200, 2000];
  const z = [1, 5, 8, 9, 10, 11, 12, 15, 18, 19, 50, 58, 80, 99, 500, 800, 1000, 1500];
  for (const n of ze) assert.equal(T.zPrep(n), 'ze', String(n));
  for (const n of z) assert.equal(T.zPrep(n), 'z', String(n));
});

test('lišta označení: Označen 1 řádek, Označeny 2–4 řádky, Označeno 5+ řádků', () => {
  assert.equal(T.markedLines(1), 'Označen 1 řádek');
  assert.equal(T.markedLines(3), 'Označeny 3 řádky');
  assert.equal(T.markedLines(5), 'Označeno 5 řádků');
  assert.equal(T.markedLines(22), 'Označeno 22 řádků');
});

test('název kombinace: prázdný nebo jen mezery = „Bez názvu“', () => {
  assert.equal(T.comboName({ t: 'A+B1' }), 'A+B1');
  assert.equal(T.comboName({ t: '' }), 'Bez názvu');
  assert.equal(T.comboName({ t: '   ' }), 'Bez názvu');
});

test('Rýmy: slovo z řádku a z výběru, URL na rymovac.cz (UX Rýmy kap. 2)', () => {
  const T = LC.text;
  const cases = [
    ['a já jdu pryč.', 'pryč'],
    ['kam dál?!“', 'dál'],
    ['(domů)', 'domů'],
    ["nemoh'", 'nemoh'],
    ['černo-bílý', 'bílý'],
    ['Lásko', 'lásko'],
    ['ŽLUŤOUČKÝ kůň 123', 'kůň'],
    ['tma 🌙', 'tma'],
    ['', null],
    ['…', null],
    ['123', null],
    ['🌙 ✦', null],
  ];
  for (const [x, w] of cases) assert.equal(T.rhymeWord(x), w, x);
  // Výběr uvnitř řádku: poslední slovo výběru.
  const line = 'vlak dávno odjel domů';
  assert.equal(T.rhymeWord(line, 5, 16), 'odjel');
  assert.equal(T.rhymeWord(line, 5, 8), 'dáv', 'výběr kousku slova = ten kousek');
  assert.equal(T.rhymeWord(line, 4, 5), 'domů', 'výběr bez slova → poslední slovo řádku');
  assert.equal(T.rhymeUrl('pryč'), 'https://rymovac.cz/rymy/pry%C4%8D');
  assert.equal(T.rhymeUrl('láska'), 'https://rymovac.cz/rymy/l%C3%A1ska');
  // Rozložená diakritika (NFD, např. text z macOS) → stejné slovo i adresa jako psané (NFC).
  const nfd = 'Moje Láska'.normalize('NFD');
  assert.notEqual(nfd, 'Moje Láska');
  assert.equal(T.rhymeWord(nfd), 'láska');
  assert.equal(T.rhymeUrl(T.rhymeWord(nfd) || ''), 'https://rymovac.cz/rymy/l%C3%A1ska');
  assert.equal(T.rhymeWord(nfd, 5, nfd.length), 'láska');
});

test('quotaFileNote: věta v liště plného úložiště po stažení souboru (jiná karta, jiné zařízení, smazáno)', () => {
  assert.equal(T.quotaFileNote('píseň.lyricon', 'tab', false),
    'Staženo: píseň.lyricon. Píseň se mezitím změnila v jiné kartě. Soubor je verze z této karty, takže v něm může zůstat i to, co se tam mezitím smazalo. Než ho pošleš dál, zkontroluj ho.');
  assert.equal(T.quotaFileNote('píseň.lyricon', 'device', false),
    'Staženo: píseň.lyricon. Píseň se mezitím změnila na jiném zařízení. Soubor je verze z této karty, takže v něm může zůstat i to, co se tam mezitím smazalo. Než ho pošleš dál, zkontroluj ho.');
  assert.equal(T.quotaFileNote('píseň.lyricon', 'tab', true),
    'Staženo: píseň.lyricon. Píseň byla mezitím smazána v jiné kartě. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.');
  assert.match(T.quotaFileNote('x.lyricon', 'device', true), /smazána na jiném zařízení/);
  assert.equal(T.quotaFileNote('píseň.lyricon', 'merged', true),
    'Staženo: píseň.lyricon. Synchronizace mezitím spojila píseň s původní písní v knihovně. Soubor je verze z této karty, i s tím, co se zatím nepodařilo uložit.');
});
