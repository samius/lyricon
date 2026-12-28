'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, fromText } = require('./helpers.js');

function clock() {
  let t = 0;
  const now = () => t;
  now.advance = (ms) => (t += ms);
  return now;
}

test('psaní do jednoho řádku se slučuje do jednoho kroku do pauzy 1 s', () => {
  const { song, lines } = fromText('x');
  const v = song.r[lines[0]].m;
  const now = clock();
  const h = LC.history.createHistory(song, { now });
  let s = song;
  for (const x of ['a', 'ah', 'aho', 'ahoj']) {
    s = run(s, { type: 'setText', variant: v, x }).song;
    h.commit(s, 'text:' + v);
    now.advance(300);
  }
  now.advance(1500);
  s = run(s, { type: 'setText', variant: v, x: 'ahoj!' }).song;
  h.commit(s, 'text:' + v);
  assert.equal(h.undo().a[v].x, 'ahoj');
  assert.equal(h.undo().a[v].x, 'x');
  assert.ok(!h.canUndo);
  assert.equal(h.redo().a[v].x, 'ahoj');
  assert.equal(h.redo().a[v].x, 'ahoj!');
});

test('jiný klíč nebo seal ukončí slučování', () => {
  const { song, lines } = fromText('x\ny');
  const [v1, v2] = lines.map((l) => song.r[l].m);
  const now = clock();
  const h = LC.history.createHistory(song, { now });
  let s = run(song, { type: 'setText', variant: v1, x: '1' }).song;
  h.commit(s, 'text:' + v1);
  s = run(s, { type: 'setText', variant: v2, x: '2' }).song;
  h.commit(s, 'text:' + v2);
  h.seal();
  s = run(s, { type: 'setText', variant: v2, x: '22' }).song;
  h.commit(s, 'text:' + v2);
  assert.equal(h.undo().a[v2].x, '2');
  assert.equal(h.undo().a[v2].x, 'y');
  assert.equal(h.present.a[v1].x, '1');
});

test('nový zápis po Zpět zahodí Znovu; limit 200 kroků', () => {
  const { song, lines } = fromText('x');
  const v = song.r[lines[0]].m;
  const h = LC.history.createHistory(song, { limit: 200 });
  let s = song;
  for (let i = 0; i < 250; i++) {
    s = run(s, { type: 'setText', variant: v, x: String(i) }).song;
    h.commit(s);
  }
  let n = 0;
  while (h.canUndo) {
    h.undo();
    n++;
  }
  assert.equal(n, 200);
  assert.equal(h.present.a[v].x, '49');
  h.redo();
  h.commit(run(h.present, { type: 'setText', variant: v, x: 'nové' }).song);
  assert.ok(!h.canRedo);
});

test('UI stav není krok historie a Zpět ho nevrací; neexistující výběr se zahodí', () => {
  const { song, lines } = fromText('x');
  const h = LC.history.createHistory(song);
  const ins = run(song, { type: 'insertLine', part: song.p[0].i, index: 1, text: 'nový' });
  h.commit(ins.song);
  const newLine = ins.created[0];
  h.setUi(run(h.present, { type: 'setUi', ui: { w: 'r', s: newLine, d: [lines[0], newLine] } }).song);
  const back = h.undo();
  assert.equal(back.r[newLine], undefined);
  assert.deepEqual(back.ui, { w: 'r', d: [lines[0]] });
});

test('revert zahodí poslední krok bez možnosti Znovu', () => {
  const { song, lines } = fromText('a');
  const h = LC.history.createHistory(song);
  const added = run(song, { type: 'addVariant', line: lines[0] }).song;
  h.commit(added);
  h.revert();
  assert.equal(h.present.r[lines[0]].v.length, 1);
  assert.equal(h.canRedo, false);
  assert.equal(h.canUndo, false);
});

test('hold: kroky se stejným klíčem se sloučí i po pauze (jedno otevření bubliny akordů = jeden krok)', () => {
  const { song, lines } = fromText('Když Praha spí');
  const v = song.r[lines[0]].m;
  const now = clock();
  const h = LC.history.createHistory(song, { now });
  let s = song;
  for (const [at, chord] of [[0, 'Am'], [5, 'G'], [11, 'C']]) {
    s = run(s, { type: 'setChord', variant: v, at, chord }).song;
    h.commit(s, 'chord-ed:1', true);
    now.advance(5000);
  }
  s = run(s, { type: 'setChord', variant: v, at: 0, chord: 'Dm' }).song;
  h.commit(s, 'chord-ed:2', true);
  assert.deepEqual(h.undo().a[v].k, [[0, 'Am'], [5, 'G'], [11, 'C']]);
  assert.equal(h.undo().a[v].k, undefined);
  assert.ok(!h.canUndo);
});
