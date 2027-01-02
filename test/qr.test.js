'use strict';
// QR kód v dialogu Sdílet (UX sdílení QR kap. 4): vlastní generátor src/qr.js.
// Referenční matice v test/data/qr-vectors.json pocházejí z nezávislých generátorů (zxing-js,
// npm qrcode), ne z tohoto generátoru; dekódování ze snímků aplikace běží mimo repozitář.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const LC = require('./load.js');

const Q = LC.qr;
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'qr-vectors.json'), 'utf8'));

/** Stejná výplň jako skript, který vektory vytvořil. @param {number} n */
function filler(n) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  return Array.from({ length: n }, (_, i) => A[(i * 7919 + 13) % 64]).join('');
}

/** @param {{ size: number, dark: Uint8Array }} c @param {number} x @param {number} y */
const at = (c, x, y) => c.dark[y * c.size + x];

test('referenční vektory: stejná verze, maska i matice jako nezávislé generátory', () => {
  assert.ok(DATA.vectors.length >= 8);
  for (const v of DATA.vectors) {
    const text = v.text + filler(v.fill);
    // qrcode (npm) volí masku jiným skóre: tam se maska vynutí, u zxing se volí stejně.
    const c = Q.encode(text, v.source === 'qrcode' ? { mask: v.mask } : {});
    const name = v.source + ' ' + Buffer.byteLength(text) + ' B';
    assert.ok(c, name);
    assert.equal(c.version, v.version, name + ': verze');
    assert.equal(c.mask, v.mask, name + ': maska');
    const rows = Q.rows(c);
    if (v.rows) assert.deepEqual(rows, v.rows, name + ': matice');
    else assert.equal(crypto.createHash('sha256').update(rows.join('\n')).digest('hex'), v.sha256, name + ': otisk matice');
  }
  assert.ok(DATA.vectors.some((v) => /[^\x00-\x7f]/.test(v.text)), 'vektor s diakritikou (UTF-8)');
});

test('kapacita bajtového režimu úrovně L podle normy; nejmenší verze, do které se text vejde', () => {
  // Tabulka kapacit (verze 1–40) převzatá z nezávislého generátoru qrcode (npm), shodná s tabulkou normy.
  const table = [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091,
    1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953];
  table.forEach((cap, i) => assert.equal(Q.capacity(i + 1), cap, 'verze ' + (i + 1)));
  assert.equal(Q.versionFor(17), 1);
  assert.equal(Q.versionFor(18), 2);
  assert.equal(Q.versionFor(1952), 32);
  assert.equal(Q.versionFor(1953), 33);
  assert.equal(Q.versionFor(2953), 40);
  assert.equal(Q.versionFor(2954), 0, 'nad stropem verze 40');
  assert.equal(Q.encode('x'.repeat(2954)), null);
  assert.equal(Q.encode('ž'.repeat(1477)), null, 'počítají se bajty UTF-8, ne znaky');
});

test('QR v dialogu bez vlastní hranice: až do největší verze normy (40), nad ní null', () => {
  assert.equal(Q.MAX_VERSION, 40);
  const cap = Q.capacity(Q.MAX_VERSION);
  const under = Q.encode('a'.repeat(cap), { maxVersion: Q.MAX_VERSION });
  assert.ok(under);
  assert.equal(under.version, 40);
  assert.equal(under.size, 177);
  assert.equal(Q.encode('a'.repeat(cap + 1), { maxVersion: Q.MAX_VERSION }), null, 'o bajt víc = nevejde se');
  assert.equal(Q.encode('a'.repeat(1953), { maxVersion: Q.MAX_VERSION }).version, 33, 'dřívější hranice 1 952 bajtů neplatí');
  // Orientační délky ze zadání: ukázka 1 508 znaků, 32 řádků po 2 zněních 1 824, po 4 zněních 2 968.
  assert.equal(Q.encode('a'.repeat(1508), { maxVersion: 32 }).version, 28);
  assert.equal(Q.encode('a'.repeat(1824), { maxVersion: 32 }).version, 31);
  assert.equal(Q.encode('a'.repeat(2968), { maxVersion: 32 }), null);
});

test('struktura: vyhledávací vzory, oddělovače, časování, tmavý modul, zarovnání', () => {
  for (const len of [5, 100, 400, 1000, 1952]) {
    const c = /** @type {NonNullable<ReturnType<typeof Q.encode>>} */ (Q.encode('k'.repeat(len)));
    const n = c.size;
    assert.equal(n, c.version * 4 + 17);
    for (const [ox, oy] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      for (let dy = 0; dy < 7; dy++) {
        for (let dx = 0; dx < 7; dx++) {
          const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          assert.equal(at(c, ox + dx, oy + dy), d === 2 ? 0 : 1, 'vyhledávací vzor ' + ox + ',' + oy);
        }
      }
    }
    // Světlý oddělovač kolem vyhledávacích vzorů.
    for (let i = 0; i < 8; i++) {
      assert.equal(at(c, 7, i), 0);
      assert.equal(at(c, i, 7), 0);
      assert.equal(at(c, n - 8, i), 0);
      assert.equal(at(c, n - 1 - i, 7), 0);
      assert.equal(at(c, 7, n - 1 - i), 0);
      assert.equal(at(c, i, n - 8), 0);
    }
    for (let i = 8; i < n - 8; i++) {
      assert.equal(at(c, i, 6), i % 2 === 0 ? 1 : 0, 'časování v řádku');
      assert.equal(at(c, 6, i), i % 2 === 0 ? 1 : 0, 'časování ve sloupci');
    }
    assert.equal(at(c, 8, n - 8), 1, 'tmavý modul');
    const pos = Q.alignPositions(c.version);
    for (const x of pos) {
      for (const y of pos) {
        if ((x === 6 && y === 6) || (x === 6 && y === n - 7) || (x === n - 7 && y === 6)) continue;
        assert.equal(at(c, x, y), 1, 'střed zarovnání');
        assert.equal(at(c, x + 1, y), 0);
        assert.equal(at(c, x + 2, y + 2), 1);
      }
    }
  }
  // Polohy zarovnávacích vzorů z tabulky normy (příloha E).
  assert.deepEqual(Q.alignPositions(1), []);
  assert.deepEqual(Q.alignPositions(2), [6, 18]);
  assert.deepEqual(Q.alignPositions(7), [6, 22, 38]);
  assert.deepEqual(Q.alignPositions(28), [6, 26, 50, 74, 98, 122]);
  assert.deepEqual(Q.alignPositions(32), [6, 34, 60, 86, 112, 138]);
  assert.deepEqual(Q.alignPositions(36), [6, 24, 50, 76, 102, 128, 154]);
  assert.deepEqual(Q.alignPositions(40), [6, 30, 58, 86, 114, 142, 170]);
});

test('formát a verze: obě kopie formátu sedí s úrovní L a maskou, informace o verzi od verze 7', () => {
  // Bity formátu úrovně L podle tabulky normy (příloha C).
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((m) => Q.formatBits(m).toString(2).padStart(15, '0')), [
    '111011111000100', '111001011110011', '111110110101010', '111100010011101',
    '110011000101111', '110001100011000', '110110001000001', '110100101110110',
  ]);
  for (const len of [10, 150, 700]) {
    const c = /** @type {NonNullable<ReturnType<typeof Q.encode>>} */ (Q.encode('f'.repeat(len)));
    const n = c.size;
    const bits = Q.formatBits(c.mask);
    const bit = (/** @type {number} */ i) => (bits >>> i) & 1;
    const first = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    first.forEach(([x, y], i) => assert.equal(at(c, x, y), bit(i), 'formát u levého horního rohu, bit ' + i));
    for (let i = 0; i < 8; i++) assert.equal(at(c, n - 1 - i, 8), bit(i), 'formát vpravo nahoře, bit ' + i);
    for (let i = 8; i < 15; i++) assert.equal(at(c, 8, n - 15 + i), bit(i), 'formát vlevo dole, bit ' + i);
    if (c.version >= 7) {
      // Verze 7: 000111110010010100 (příloha D), bloky 6×3 u pravého horního a levého dolního rohu.
      let read = 0;
      for (let i = 17; i >= 0; i--) read = (read << 1) | at(c, n - 11 + (i % 3), Math.floor(i / 3));
      let read2 = 0;
      for (let i = 17; i >= 0; i--) read2 = (read2 << 1) | at(c, Math.floor(i / 3), n - 11 + (i % 3));
      assert.equal(read, read2);
      assert.equal(read >>> 12, c.version);
    }
  }
  const v7 = /** @type {NonNullable<ReturnType<typeof Q.encode>>} */ (Q.encode('g'.repeat(140)));
  assert.equal(v7.version, 7);
  let read = 0;
  for (let i = 17; i >= 0; i--) read = (read << 1) | at(v7, v7.size - 11 + (i % 3), Math.floor(i / 3));
  assert.equal(read.toString(2).padStart(18, '0'), '000111110010010100');
});

test('SVG cesta: moduly posunuté o tichou zónu, souvislé úseky v řádku jako jeden obdélník', () => {
  const c = /** @type {NonNullable<ReturnType<typeof Q.encode>>} */ (Q.encode('lyricon'));
  const d = Q.path(c);
  assert.match(d, /^M4 4h7v1h-7z/, 'první řádek začíná vyhledávacím vzorem 7 modulů');
  let count = 0;
  for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) count += Number(m[3]);
  assert.equal(count, c.dark.reduce((a, b) => a + b, 0), 'cesta pokryje přesně tmavé moduly');
  assert.equal(Q.QUIET, 4);
});

test('velikost modulu: celé zařízení pixely, nejmenší 1', () => {
  // UX kap. 4.2: telefon 390 px, DPR 3, verze 31 (149 modulů s okrajem) → 7 px; počítač DPR 1, verze 32, strop 480 px → 3 px.
  assert.equal(Q.modulePixels(149, 358, 3), 7);
  assert.equal(Q.modulePixels(153, 480, 1), 3);
  assert.equal(Q.modulePixels(185, 600, 1), 3, 'největší kód na počítači');
  assert.equal(Q.modulePixels(185, 358, 3), 5, 'největší kód na telefonu');
  assert.equal(Q.modulePixels(153, 300, 1), 1, 'kód se ukáže vždy');
  assert.equal(Q.modulePixels(153, 306, 1), 2);
});
