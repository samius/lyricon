'use strict';
// Nápověda „Akordy“: jediný zdroj textu docs/akordy.md, src/help-chords.js je z něj vygenerovaný (npm run help).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { LC } = require('./helpers.js');
const help = require('../tools/build-help.js');

/** @param {[string, string][]} runs */
const text = (runs) => runs.map((r) => r[0]).join('');

test('src/help-chords.js odpovídá docs/akordy.md (npm run help)', () => {
  assert.equal(fs.readFileSync(help.CHORDS_JS, 'utf8'), help.generate().chords, 'spusť npm run help');
  assert.equal(LC.helpChords.TITLE, 'Akordy');
  assert.ok(LC.helpChords.BLOCKS.some((b) => b.h === 'Zapsat akord'));
});

test('nápověda k akordům vede přes tlačítko Píseň a popisky panelu', () => {
  const all = LC.helpChords.BLOCKS.map((b) => (b.p ? text(b.p) : b.ul ? b.ul.map(text).join('\n') : b.h || '')).join('\n');
  for (const label of ['Píseň', 'Zapsat akord', 'Alt+K', 'Zobrazit akordy', 'Alt+Shift+K', 'Přepsat akordy v písni', 'Vrátit tóninu', 'Zápis']) {
    assert.ok(all.includes(label), label);
  }
  // Tlačítko ♪ a nabídka Akordy v hlavičce už nejsou.
  assert.doesNotMatch(all, /♪|nabídk/);
});

test('tabulka zápisů: 3 sloupce, „Po transpozici +2“ odpovídá transpozici sloupce Uvidíš', () => {
  /** @param {any} c */
  const cell = (c) => (typeof c === 'string' ? c : text(c));
  const tab = LC.helpChords.BLOCKS.find((b) => b.table && cell(b.table.head[0]) === 'Napíšeš');
  assert.ok(tab, 'tabulka Napíšeš | Uvidíš | Po transpozici +2');
  assert.deepEqual(tab.table.head.map(cell), ['Napíšeš', 'Uvidíš', 'Po transpozici +2']);
  for (const row of tab.table.rows) {
    const [, seen, plus2] = row.map(text);
    const want = seen.split(' · ').map((item) => item.split(' ').map((c) => LC.chords.transpose(c, 2, { names: 'cs', flat: false })).join(' ')).join(' · ');
    assert.equal(plus2, want, seen);
  }
  assert.ok(tab.table.rows.some((r) => text(r[0]) === 'C,G,Am'), 'řádek se sledem');
  assert.ok(tab.table.rows.some((r) => text(r[0]).startsWith('D/H')), 'řádek s lomeným akordem');
});
