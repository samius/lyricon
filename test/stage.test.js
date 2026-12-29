'use strict';
// Hraní – zkouška a koncert (UX zkoušky/koncertu kap. 2.2, 3.3–3.6, 9): klávesy, ťuk, posun, texty, stav hraní.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');

const ST = LC.stage;

test('nastavení: poškozené = výchozí, stupeň jen 1–5, režim zkouška / koncert', () => {
  assert.deepEqual(ST.settings(null), { size: null, mode: 'rehearsal' });
  assert.deepEqual(ST.settings('{'), { size: null, mode: 'rehearsal' });
  assert.deepEqual(ST.settings('[]'), { size: null, mode: 'rehearsal' });
  assert.deepEqual(ST.settings('{"size":4,"mode":"concert"}'), { size: 4, mode: 'concert' });
  assert.deepEqual(ST.settings('{"size":6,"mode":"x"}'), { size: null, mode: 'rehearsal' });
  assert.deepEqual(ST.settings('{"size":2.5}'), { size: null, mode: 'rehearsal' });
});

test('velikost písma: výchozí telefon 2, tablet a počítač 3; krok na krajích beze změny', () => {
  assert.equal(ST.defaultLevel(390), 2);
  assert.equal(ST.defaultLevel(759), 2);
  assert.equal(ST.defaultLevel(760), 3);
  assert.equal(ST.sizeOf({ size: null, mode: 'rehearsal' }, 1280), 3);
  assert.equal(ST.sizeOf({ size: 5, mode: 'rehearsal' }, 390), 5);
  assert.equal(ST.stepLevel(5, 1), 5);
  assert.equal(ST.stepLevel(1, -1), 1);
  assert.equal(ST.stepLevel(3, 1), 4);
  assert.deepEqual(ST.SIZES.map((x) => x.size), [21, 24, 28, 34, 40]);
  assert.deepEqual(ST.SIZES.map((x) => x.lh), [32, 36, 40, 48, 56]);
  assert.equal(ST.sizeText(4), 'Velikost písma 4 z 5');
});

test('klávesy a pedál: dál, zpět, písně, začátek/konec, písmo, Esc; repeat a modifikátory nic', () => {
  const k = (/** @type {string} */ key, extra = {}) => ST.keyAction({ key, ...extra });
  for (const key of ['PageDown', 'ArrowDown', 'ArrowRight', ' ', 'Enter']) assert.equal(k(key), 'next', key);
  for (const key of ['PageUp', 'ArrowUp', 'ArrowLeft']) assert.equal(k(key), 'prev', key);
  assert.equal(k(' ', { shiftKey: true }), 'prev');
  assert.equal(k('n'), 'nextSong');
  assert.equal(k('N'), 'nextSong');
  assert.equal(k('p'), 'prevSong');
  assert.equal(k('Home'), 'home');
  assert.equal(k('End'), 'end');
  assert.equal(k('+'), 'bigger');
  assert.equal(k('='), 'bigger');
  assert.equal(k('-'), 'smaller');
  assert.equal(k('Escape'), 'exit');
  // Podržený pedál neotočí tři stránky; Esc platí i jako opakovaná.
  assert.equal(k('PageDown', { repeat: true }), null);
  assert.equal(k('Escape', { repeat: true }), 'exit');
  assert.equal(k('PageDown', { ctrlKey: true }), null);
  assert.equal(k('p', { metaKey: true }), null);
  assert.equal(k('ArrowDown', { altKey: true }), null);
  assert.equal(k('a'), null);
  assert.equal(k('Tab'), null);
});

test('ťuk: bez pohybu přes 10 px a do 300 ms; zóny levá třetina / zbytek / horní pás', () => {
  assert.ok(ST.isTap({ x: 0, y: 0, t: 0 }, { x: 6, y: 8, t: 300 }));
  assert.ok(!ST.isTap({ x: 0, y: 0, t: 0 }, { x: 8, y: 8, t: 100 }));
  assert.ok(!ST.isTap({ x: 0, y: 0, t: 0 }, { x: 0, y: 0, t: 301 }));
  assert.equal(ST.zone(10, 30, 900), 'controls');
  assert.equal(ST.zone(10, 300, 900), 'prev');
  assert.equal(ST.zone(299, 300, 900), 'prev');
  assert.equal(ST.zone(300, 300, 900), 'next');
  assert.equal(ST.zone(800, 300, 900), 'next');
  assert.equal(ST.zone(800, 70, 900, 90), 'controls');
});

test('Dál: posun o stránku, na konci (karta Další celá vidět) další píseň, na poslední písni nic', () => {
  const base = { view: 800, height: 3000, cardBottom: 2950, step: 720, last: false };
  assert.deepEqual(ST.forward({ ...base, top: 0 }), { kind: 'scroll', top: 720 });
  // Uživatel mezitím posunul prstem: cíl z aktuální polohy.
  assert.deepEqual(ST.forward({ ...base, top: 1000 }), { kind: 'scroll', top: 1720 });
  // Poslední kus: jen na konec obsahu.
  assert.deepEqual(ST.forward({ ...base, top: 1900 }), { kind: 'scroll', top: 2200 });
  assert.deepEqual(ST.forward({ ...base, top: 2200 }), { kind: 'song' });
  assert.deepEqual(ST.forward({ ...base, top: 2200, last: true }), { kind: 'none' });
  // Krátká píseň: karta je vidět hned.
  assert.deepEqual(ST.forward({ view: 800, height: 600, cardBottom: 580, step: 720, top: 0, last: false }), { kind: 'song' });
});

test('Zpět: posun zpět, na začátku předchozí píseň, na první písni nic', () => {
  assert.deepEqual(ST.backward({ top: 1000, step: 720, first: false }), { kind: 'scroll', top: 280 });
  assert.deepEqual(ST.backward({ top: 300, step: 720, first: false }), { kind: 'scroll', top: 0 });
  assert.deepEqual(ST.backward({ top: 0, step: 720, first: false }), { kind: 'song' });
  assert.deepEqual(ST.backward({ top: 0, step: 720, first: true }), { kind: 'none' });
});

test('texty lišty, nabídky a čtečky podle UX kap. 7', () => {
  assert.equal(ST.position(2, 9), '3/9');
  assert.equal(ST.position(0, 1), '');
  assert.equal(ST.announceSong(3, 9, 'Ticho po bouřce'), 'Píseň 4 z 9: Ticho po bouřce');
  assert.equal(ST.announceSong(0, 1, 'Sama'), 'Sama');
  assert.equal(ST.positionLabel(2, 9, 'Noční město'), 'Píseň 3 z 9: Noční město. Seznam písní');
  assert.equal(ST.undecidedText(2), '2 varianty · nerozhodnuto');
  assert.equal(ST.undecidedText(4), '4 varianty · nerozhodnuto');
  assert.equal(ST.undecidedText(5), '5 variant · nerozhodnuto');
  assert.equal(ST.listHeading('Koncert Vánoce', 9), 'Koncert Vánoce · 9 písní');
  assert.equal(ST.listHeading('Koncert', 1), 'Koncert · 1 píseň');
  assert.equal(ST.listHeading('Koncert', 3), 'Koncert · 3 písně');
  assert.equal(ST.meta('Capo 3 · transpozice +2', ['Koncert Vánoce']), 'Capo 3 · transpozice +2 · štítky Koncert Vánoce');
  assert.equal(ST.meta('', ['A', 'B']), 'štítky A, B');
  assert.equal(ST.meta('Transpozice +2', []), 'Transpozice +2');
  assert.equal(ST.meta('', []), '');
});

test('nerozhodnutý řádek = víc variant a ne Rozhodnuto', () => {
  assert.ok(ST.undecided({ v: ['a', 'b'] }));
  assert.ok(!ST.undecided({ v: ['a', 'b'], d: 1 }));
  assert.ok(!ST.undecided({ v: ['a'] }));
});

test('stav hraní v sessionStorage: kontrola, ořez indexu, poškozený = null', () => {
  assert.equal(ST.run(null), null);
  assert.equal(ST.run('x'), null);
  assert.equal(ST.run('{"src":"one","ids":[]}'), null);
  assert.deepEqual(ST.run('{"src":"t:koncert","ids":["a","b",3,""],"i":7,"mode":"concert"}'), { src: 't:koncert', ids: ['a', 'b'], i: 1, mode: 'concert' });
  assert.deepEqual(ST.run('{"src":"one","ids":["a"],"i":-2}'), { src: 'one', ids: ['a'], i: 0, mode: 'rehearsal' });
  const r = { src: 'one', ids: ['a'], i: 0, mode: /** @type {'concert'} */ ('concert') };
  assert.deepEqual(ST.run(ST.runText(r)), r);
});

test('výchozí zdroj dialogu Hrát: filtr s jedním štítkem písně, jinak štítek z minula, jinak jen píseň', () => {
  assert.equal(ST.defaultSource(['koncert'], ['koncert', 'zkouška'], null), 't:koncert');
  assert.equal(ST.defaultSource(['jiný'], ['koncert'], null), 'one');
  assert.equal(ST.defaultSource(['a', 'b'], ['a', 'b'], null), 'one');
  assert.equal(ST.defaultSource([], ['koncert'], 'koncert'), 't:koncert');
  assert.equal(ST.defaultSource([], ['koncert'], 'jiný'), 'one');
  assert.equal(ST.defaultSource([], [], null), 'one');
});

test('iPhone podle UA (jen pro tip)', () => {
  assert.ok(ST.isIPhone({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }));
  assert.ok(!ST.isIPhone({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' }));
  assert.ok(!ST.isIPhone({}));
});
