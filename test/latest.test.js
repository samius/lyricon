'use strict';
// Souběh načítání knihovny (refreshLibrary): starší výsledek, který doběhne později, nepřepíše novější.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');

/** Načítání, které doběhne, až ho test pustí. */
function gated() {
  /** @type {{ value: string, go: () => void }[]} */
  const calls = [];
  const load = () => new Promise((resolve) => {
    const value = 'v' + (calls.length + 1);
    calls.push({ value, go: () => resolve(value) });
  });
  return { calls, load };
}

test('dvě načtení doběhnou v opačném pořadí: platí novější, starší se zahodí', async () => {
  const { calls, load } = gated();
  const applied = [];
  const refresh = LC.util.latestOnly(load, (v) => applied.push(v));
  let firstDone = false;
  const a = refresh().then(() => { firstDone = true; });
  const b = refresh();
  assert.equal(calls.length, 2);
  calls[1].go(); // novější (sync) doběhne první
  await b;
  assert.deepEqual(applied, ['v2']);
  calls[0].go(); // starší (uložení) doběhne až po něm
  await a;
  assert.deepEqual(applied, ['v2'], 'starší výsledek nepřepíše novější');
  assert.equal(firstDone, true);
});

test('starší volání čeká na nejnovější, takže await po něm vidí aktuální knihovnu', async () => {
  const { calls, load } = gated();
  const applied = [];
  const refresh = LC.util.latestOnly(load, (v) => applied.push(v));
  const a = refresh();
  refresh();
  let aDone = false;
  void a.then(() => { aDone = true; });
  calls[0].go();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(aDone, false, 'starší ještě nedoběhlo, novější běží');
  assert.deepEqual(applied, []);
  calls[1].go();
  await a;
  assert.deepEqual(applied, ['v2']);
});

test('v pořadí doběhnutá načtení se uplatní obě; samostatné volání se uplatní', async () => {
  const { calls, load } = gated();
  const applied = [];
  const refresh = LC.util.latestOnly(load, (v) => applied.push(v));
  const a = refresh();
  calls[0].go();
  await a;
  const b = refresh();
  calls[1].go();
  await b;
  assert.deepEqual(applied, ['v1', 'v2']);
});
