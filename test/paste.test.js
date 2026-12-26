'use strict';
// Parser vloženého textu (plán 2.4, UX 3.2) a migrace (plán 3.5).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC, run, empty } = require('./helpers.js');
const { fragOf } = require('./examples.js');

const P = LC.paste;

// Vlastní fiktivní text (ne z reference).
const TEXT = [
  'Sloka 1',
  'Na nádraží svítí lampa,',
  '  vlak už dávno odjel „pryč“  ',
  '',
  '',
  '[Refrén]',
  'Pojď, ještě kousek dál,',
  'než se rozední…',
  '',
  'R:',
  'Pojď, ještě kousek dál',
  '',
  'kufr plný starých map',
  'it’s ‚všechno‘ v pořádku',
  '',
  'Mezihra',
  '',
  '2.',
  'druhá sloka začíná',
].join('\r\n');

test('vložený text: prázdný řádek = hranice části, názvy částí, text beze změny', () => {
  const parts = P.parseText(TEXT);
  assert.deepEqual(parts, [
    { t: 'Sloka 1', lines: ['Na nádraží svítí lampa,', 'vlak už dávno odjel „pryč“'] },
    { t: 'Refrén', lines: ['Pojď, ještě kousek dál,', 'než se rozední…'] },
    { t: 'Refrén', lines: ['Pojď, ještě kousek dál'] },
    { t: 'Sloka 2', lines: ['kufr plný starých map', 'it’s ‚všechno‘ v pořádku'] },
    { t: 'Mezihra', lines: [] },
    { t: 'Sloka 2', lines: ['druhá sloka začíná'] },
  ]);
});

test('rozpoznání názvů části', () => {
  const cases = {
    '[Refrén]': 'Refrén', '[Bridge 2]': 'Bridge 2', 'Refrén:': 'Refrén', 'R:': 'Refrén', 'R2:': 'Refrén 2',
    R: 'Refrén', 'S2.': 'Sloka 2', 'Sloka 3': 'Sloka 3', '3.': 'Sloka 3', 'Mezihra': 'Mezihra',
    'Předrefrén:': 'Předrefrén', 'Outro.': 'Outro', 'Konec písně:': 'Konec písně', 'Chorus': 'Chorus',
  };
  for (const [line, t] of Object.entries(cases)) assert.equal(P.headingOf(line), t, line);
  for (const line of ['Na nádraží svítí lampa', 'a pak řekla tohle všechno:', 'Refrén je tady dlouhý řádek', '2. den jsem šel', 'r']) {
    assert.equal(P.headingOf(line), null, line);
  }
});

test('text bez názvů: části se očíslují Sloka 1, 2…', () => {
  assert.deepEqual(P.parseText('a\nb\n\nc\n\n\nd').map((p) => p.t), ['Sloka 1', 'Sloka 2', 'Sloka 3']);
  assert.deepEqual(P.parseText(''), []);
  assert.deepEqual(P.parseText('\n \n\t\n'), []);
});

test('vložení do písně: každý řádek je řádek s jednou variantou', () => {
  const s0 = empty();
  const res = run(s0, { type: 'insertParts', index: 1, parts: P.parseText(TEXT) });
  const s = res.song;
  assert.equal(s.p.length, 7);
  assert.equal(s.p[0].i, s0.p[0].i);
  assert.equal(LC.model.mainText(s, s.p[1].r[1]), 'vlak už dávno odjel „pryč“');
  for (const lid of LC.model.lineOrder(s)) assert.equal(s.r[lid].v.length, 1);
});

test('řídicí znaky z vloženého textu zmizí, tabulátor zůstane', () => {
  assert.deepEqual(P.parseText('a\u0007b\tc\u000c'), [{ t: 'Sloka 1', lines: ['ab\tc'] }]);
});

// --- migrace ---

test('migrace: verze 1 projde beze změny, vyšší než podporovaná → newer-version', () => {
  const o = { a: 1 };
  assert.equal(LC.migrate.migrate(o, 1), o);
  assert.throws(() => LC.migrate.migrate(o, 2), { code: 'newer-version' });
  assert.throws(() => LC.migrate.migrate(o, 0), { code: 'not-lyricon' });
});

test('migrace: řetěz kroků převede starší odkaz na aktuální verzi (simulace v1 → v3)', async () => {
  // Hypotetická budoucnost: v2 přejmenuje název písně na `name`, v3 ho vrátí do `t`.
  const steps = {
    1: (o) => ({ ...o, name: o.t, t: undefined }),
    2: (o) => {
      const { name, ...rest } = o;
      return { ...rest, t: name + ' (migrováno)' };
    },
  };
  const v1 = JSON.parse(LC.canon.stringify(empty('Stará')));
  const { song, version } = await LC.codec.decode(fragOf(v1, 'z', 1), { steps, current: 3 });
  assert.equal(version, 1);
  assert.equal(song.t, 'Stará (migrováno)');
  await assert.rejects(LC.codec.decode(fragOf(v1, 'z', 4), { steps, current: 3 }), { code: 'newer-version' });
  assert.throws(() => LC.migrate.migrate(v1, 1, { steps: {}, current: 2 }), { code: 'invalid' });
});

test('vložení obrovského textu: limit velikosti (LcError), ne přetečení zásobníku', () => {
  const lines = Array.from({ length: 100000 }, () => 'a');
  assert.throws(() => run(empty(), { type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] }), (e) => e instanceof LC.util.LcError && e.code === 'limit');
  // Na hraně limitu projde a vrátí všechna nová ID (část + řádek a varianta na každý řádek).
  const max = LC.util.LIMITS.lines - 1;
  const res = run(empty(), { type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines: lines.slice(0, max) }] });
  assert.equal(res.created.length, 1 + 2 * max);
});
