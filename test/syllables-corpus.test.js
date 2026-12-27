'use strict';
// Přízvuky krok A: korpus českých řádků s ručně spočítanými slabikami (tech. poznámka přízvuků kap. 4.3).
// Korpus: test/data/syllables-cs.txt, vzorek k ruční kontrole: test/data/syllables-cs-vzorek.txt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LC } = require('./helpers.js');

const n = (x) => LC.syllables.count(x).n;

/** Řádky korpusu: { text, n }. @param {string} file */
function readCorpus(file) {
  return fs
    .readFileSync(path.join(__dirname, 'data', file), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf(' → ');
      assert.ok(i > 0, 'řádek korpusu bez „ → “: ' + l);
      const m = l.slice(i + 3).match(/^(\d+)/);
      assert.ok(m, 'řádek korpusu bez počtu: ' + l);
      return { text: l.slice(0, i), n: Number(m[1]) };
    });
}

test('korpus českých řádků: aspoň 97 % řádků přesně', (t) => {
  const corpus = readCorpus('syllables-cs.txt');
  assert.ok(corpus.length >= 300, 'korpus má ' + corpus.length + ' řádků');
  const bad = corpus.filter((r) => n(r.text) !== r.n).map((r) => `„${r.text}“: ${n(r.text)} ≠ ${r.n}`);
  const ok = 1 - bad.length / corpus.length;
  // Chybné řádky vypsat, aby šlo doplnit výjimky.
  if (bad.length) t.diagnostic(`korpus ${(ok * 100).toFixed(1)} % (${corpus.length - bad.length}/${corpus.length}), chyby: ${bad.join('; ')}`);
  assert.ok(ok >= 0.97, `přesnost ${(ok * 100).toFixed(1)} %: ${bad.join('; ')}`);
});

test('vzorek k ruční kontrole je z korpusu a má stejné počty', () => {
  const corpus = new Map(readCorpus('syllables-cs.txt').map((r) => [r.text, r.n]));
  const sample = readCorpus('syllables-cs-vzorek.txt');
  assert.ok(sample.length >= 25 && sample.length <= 40, 'vzorek má ' + sample.length + ' řádků');
  for (const r of sample) assert.equal(corpus.get(r.text), r.n, r.text);
});
