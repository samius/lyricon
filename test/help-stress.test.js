'use strict';
// Nápověda „Důraz a slabiky“ (UX nápovědy kap. 5): jeden zdroj textu docs/duraz-a-slabiky.md pro aplikaci
// i README a příklady v nápovědě odpovídají tomu, co aplikace skutečně vykreslí a spočítá.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { LC } = require('./helpers.js');
const help = require('../tools/build-help.js');

/** @param {[string, string][]} runs */
const text = (runs) => runs.map((r) => r[0]).join('');
/** Úseky jako text s [podtrženými]. @param {[string, string][]} runs */
const marked = (runs) => runs.map((r) => (r[1].includes('u') ? '[' + r[0] + ']' : r[0])).join('');

test('src/help-stress.js a blok v README odpovídají docs/duraz-a-slabiky.md (npm run help)', () => {
  const out = help.generate();
  assert.equal(fs.readFileSync(help.JS, 'utf8'), out.js, 'spusť npm run help');
  assert.equal(fs.readFileSync(help.README, 'utf8'), out.readme, 'spusť npm run help');
  assert.equal(LC.helpStress.TITLE, 'Důraz a slabiky');
  assert.ok(LC.helpStress.BLOCKS.length > 10);
  // Nápověda nemluví o porovnání počtu slabik (zatím se neporovnává).
  assert.doesNotMatch(fs.readFileSync(help.SOURCE, 'utf8'), /podbarv|nesoulad/i);
});

test('příklady „Napíšeš → Uvidíš“ = vykreslení mimo editaci (LC.stress.segments, Čtení)', () => {
  let n = 0;
  for (const b of LC.helpStress.BLOCKS) {
    if (!b.table || b.table.head[0] !== 'Napíšeš') continue;
    for (const [left, right] of b.table.rows) {
      const got = LC.stress.segments(text(left), 'read').map((p) => (p.on ? '[' + p.t + ']' : p.t)).join('');
      assert.equal(got, marked(right), text(left));
      n++;
    }
  }
  assert.ok(n >= 10, 'příkladů: ' + n);
});

test('tabulka počtu slabik: každé slovo má uvedený počet (LC.syllables.count)', () => {
  const table = LC.helpStress.BLOCKS.find((b) => b.table && b.table.head[0] === 'Slovo').table;
  for (const [left, right] of table.rows) {
    const want = Number(/^\d+/.exec(text(right))[0]);
    for (const w of text(left).split(',')) {
      const word = w.trim().replace(/-/g, '');
      assert.equal(LC.syllables.count(word).n, want, word);
    }
  }
});

test('inline: escape, tučně, kurzíva, podtržení', () => {
  assert.deepEqual(help.inline('a **\\\\+Ano** → *b* <ins>c</ins>'), [['a ', ''], ['\\+Ano', 'b'], [' → ', ''], ['b', 'i'], [' ', ''], ['c', 'u']]);
  assert.throws(() => help.inline('**neuzavřené'));
});
