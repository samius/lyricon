'use strict';
// Sdílené ukázkové písně a pomocné funkce pro testy (příklady ze zadání).
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { LC, run, chain, fromText } = require('./helpers.js');

const codec = LC.codec;

/** Příklad 1 ze zadání: řádek 1 má A, řádek 2 má B1 a B2, kombinace A+B1 a A+B2. */
function example1() {
  let { song, lines } = fromText('verš A\nverš B1');
  const [l1, l2] = lines;
  const A = song.r[l1].m;
  const B1 = song.r[l2].m;
  const res = run(song, { type: 'addVariant', line: l2, x: 'verš B2' });
  song = res.song;
  const B2 = res.created[0];
  const c1 = run(song, { type: 'addCombo', m: { [l1]: A, [l2]: B1 }, t: 'A+B1' });
  const c2 = run(c1.song, { type: 'addCombo', m: { [l1]: A, [l2]: B2 }, t: 'A+B2' });
  song = c2.song;
  return { song, l1, l2, A, B1, B2, K1: c1.created[0], K2: c2.created[0] };
}

/** Příklad 2: čtyřřádkový refrén A1+B1+C1+D1 a A1+B2+C2+D1. */
function example2() {
  let { song, lines } = fromText('Sloka jedna\nSloka dvě\n\n[Refrén]\nA1\nB1\nC1\nD1');
  const [, , a, b, c, d] = lines;
  const v = (l) => song.r[l].m;
  const A1 = v(a), B1 = v(b), C1 = v(c), D1 = v(d);
  const rb = run(song, { type: 'addVariant', line: b, x: 'B2' });
  const rc = run(rb.song, { type: 'addVariant', line: c, x: 'C2' });
  song = rc.song;
  const B2 = rb.created[0], C2 = rc.created[0];
  const k1 = run(song, { type: 'addCombo', lines: [a, b, c, d], t: 'první' });
  const k2 = run(k1.song, { type: 'addCombo', m: { [a]: A1, [b]: B2, [c]: C2, [d]: D1 }, t: 'druhá' });
  return { song: k2.song, lines, a, b, c, d, A1, B1, C1, D1, B2, C2, K1: k1.created[0], K2: k2.created[0] };
}

/** Fragment z libovolného JSON (obchází kanonizaci – pro negativní testy). */
function fragOf(obj, mode = 'z', version = 1) {
  const bytes = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  const body = mode === 'z' ? zlib.gzipSync(bytes) : bytes;
  return 'lc' + version + '.' + mode + '.' + codec.toBase64Url(new Uint8Array(body));
}

async function rejects(input, code) {
  await assert.rejects(codec.decode(input), (e) => {
    assert.equal(e.code, code, e.message);
    return true;
  });
}

function rich() {
  const e = example1();
  return chain(e.song, [
    { type: 'setTitle', t: 'Píseň „o vlaku“ – ’70s' },
    { type: 'setSongNote', n: 'vzkaz\nna dva řádky' },
    { type: 'setVariantNote', variant: e.B1, n: 'poznámka 🎸 𝄞' },
    { type: 'setHeart', variant: e.B2, h: true },
    { type: 'setComboHeart', combo: e.K1, h: true },
    { type: 'setComboNote', combo: e.K2, n: 'lepší do druhé sloky' },
    { type: 'setUi', ui: { w: 'f', s: e.l2, d: [e.l1, e.l2] } },
  ]).song;
}

module.exports = { example1, example2, fragOf, rejects, rich };
