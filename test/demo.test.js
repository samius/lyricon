'use strict';
// Ukázková píseň (krok 6): vlastní fiktivní text, platná píseň s variantami, srdíčky a kombinacemi.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC } = require('./helpers.js');

test('ukázka je platná píseň a projde odkazem beze změny', async () => {
  const s = LC.demo.create({ id: 'ukazka0001', now: 1766750000000 });
  const { song, warnings } = LC.validate.validateSong(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(warnings, []);
  assert.equal(song.t, 'Ranní tramvaj (ukázka)');
  const url = 'file:///x/index.html#' + (await LC.codec.encode(s));
  const back = (await LC.codec.decode(url)).song;
  assert.equal(LC.canon.contentKey(back), LC.canon.contentKey(s));
});

test('ukázka: varianty, srdíčka, poznámka, vzkaz a dvě kombinace, které sdílejí řádky', () => {
  const s = LC.demo.create();
  assert.equal(s.p.length, 2);
  assert.equal(s.p[1].t, 'Refrén');
  const multi = Object.values(s.r).filter((l) => l.v.length > 1);
  assert.equal(multi.length, 3);
  assert.ok(Object.values(s.a).filter((v) => v.h).length >= 3);
  assert.ok(Object.values(s.a).some((v) => v.n));
  assert.ok(s.n);
  assert.equal(s.c.length, 2);
  const [k1, k2] = s.c;
  assert.deepEqual(Object.keys(k1.m).sort(), Object.keys(k2.m).sort());
  assert.ok(k1.h && !k2.h);
  // Použitá je první kombinace (hlavní varianty), druhá přepne obě řádky naráz.
  assert.ok(LC.model.isComboActive(s, k1));
  assert.ok(!LC.model.isComboActive(s, k2));
  // Bez iniciál: ukázka nikoho nepodepisuje.
  assert.ok(!s.nb && Object.values(s.a).every((v) => !v.nb));
});

test('každá ukázka má vlastní id (dvě otevření = dvě písně)', () => {
  assert.notEqual(LC.demo.create().id, LC.demo.create().id);
});
