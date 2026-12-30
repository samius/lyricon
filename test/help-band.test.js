'use strict';
// Nápověda „Knihovna kapely“: jediný zdroj textu docs/knihovna-kapely.md, src/help-band.js je z něj vygenerovaný (npm run help).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { LC } = require('./helpers.js');
const help = require('../tools/build-help.js');

/** @param {[string, string][]} runs */
const text = (runs) => runs.map((r) => r[0]).join('');

test('src/help-band.js odpovídá docs/knihovna-kapely.md (npm run help)', () => {
  assert.equal(fs.readFileSync(help.BAND_JS, 'utf8'), help.generate().band, 'spusť npm run help');
  assert.equal(LC.helpBand.TITLE, 'Knihovna kapely');
});

test('nápověda ke kapelám: přesun i smazání zmizí všem, Disk v ní zatím není', () => {
  const all = LC.helpBand.BLOCKS.map((b) => (b.p ? text(b.p) : b.ul ? b.ul.map(text).join('\n') : b.h || '')).join('\n');
  assert.match(all, /zmizí všem členům kapely\. Na GitHubu zůstane v historii repa\./);
  for (const h of ['GitHub – vlastník repa', 'GitHub – člen kapely', 'Kam se ukládá nová píseň', 'Přesunout a kopírovat', 'Odpojení']) {
    assert.ok(LC.helpBand.BLOCKS.some((b) => b.h === h), h);
  }
  assert.match(all, /Menu ⋯ u písně → Přesunout do… nebo Kopírovat do…\. Když píseň přesuneš nebo smažeš z knihovny kapely, zmizí všem členům kapely\./);
  assert.doesNotMatch(all, /Google Disk/);
});
