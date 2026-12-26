'use strict';
// v1.1 krok 3: texty GitHubu v aplikaci (src/ghui.js) – hlášky podle kódů chyb (UX v1.0 6.2, v2.0 7.3)
// a souhrny synchronizace (UX v1.0 3.2, 4.2). DOM se tu netestuje (smoke).
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');
require('../src/ghui.js');

const UI = LC.ghui;
const C = { owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon' };

function res(over = {}) {
  return {
    busy: false, unchanged: false, error: null, downloaded: [], uploaded: [], adopted: [], copies: [],
    deletedLocal: [], deletedRemote: [], kept: [], restored: [], broken: [], skipped: [], held: [],
    massDelete: 0, demo: 0, merged: [], badLocal: [], ...over,
  };
}

test('hláška při připojování: každý kód míří k poli, které má uživatel opravit', () => {
  const f = (code, c = C) => UI.formError(code, c);
  assert.deepEqual(f('gh-auth'), { field: 'token', text: 'Token nefunguje. Zkontroluj, že jsi ho vložil(a) celý, nebo vytvoř nový.' });
  assert.equal(f('gh-not-found').field, 'repo');
  assert.match(f('gh-not-found').text, /„tomas-pise\/lyricon-texty“ se nenašlo.*Repository access/);
  assert.match(f('gh-forbidden').text, /Contents: Read and write/);
  assert.deepEqual(f('gh-branch', { ...C, branch: 'main2' }), { field: 'branch', text: 'Větev „main2“ v repu není. Nech pole prázdné pro výchozí větev.' });
  assert.equal(f('gh-empty').field, 'repo');
  assert.match(f('gh-readonly').text, /archivované/);
  assert.match(f('gh-offline').text, /^Jsi offline/);
  assert.match(UI.formError('gh-rate', C, 1000 + 3 * 60000, 1000).text, /za 3 minuty/);
  assert.match(f('gh-server').text, /neodpovídá/);
  assert.match(f('nesmysl').text, /neodpovídá/);
});

test('hláška v provozu: nadpis, co dělat a akce; offline není chyba; pojistka mazání nabídne potvrzení', () => {
  const r = (code, x) => UI.runError(code, C, x);
  assert.deepEqual(r('gh-auth'), { title: 'GitHub token přestal fungovat.', text: 'Písně se ukládají jen do zařízení.', actions: ['token'], warn: true });
  assert.deepEqual(r('gh-not-found').actions, ['edit']);
  assert.equal(r('gh-offline').warn, false);
  assert.match(r('gh-rate', { retryAt: new Date(2026, 11, 26, 14, 35).getTime() }).text, /v 14:35/);
  const m = r('gh-mass-delete', { massDelete: 5 });
  assert.equal(m.title, 'V GitHubu chybí 5 písní, které tu máš.');
  assert.deepEqual(m.actions, ['edit', 'confirm']);
  for (const code of ['gh-auth', 'gh-forbidden', 'gh-not-found', 'gh-branch', 'gh-readonly', 'gh-rate', 'gh-offline', 'gh-server', 'gh-too-many', 'gh-mass-delete', 'quota', 'busy']) {
    const e = r(code);
    assert.ok(e.title && !/github_pat_|ghp_/.test(e.title + e.text), code);
  }
});

test('výsledek první synchronizace: řádky s nulou se nevypisují, čísla a slovesa podle počtu', () => {
  const before = new Set(['bbbbbbbbbb']);
  assert.deepEqual(UI.resultLines(res(), before), []);
  assert.deepEqual(UI.resultLines(res({
    downloaded: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd', 'eeeeeeeeee', 'ffffffffff', 'gggggggggg', 'hhhhhhhhhh', 'iiiiiiiiii', 'jjjjjjjjjj', 'kkkkkkkkkk', 'llllllllll'],
    uploaded: ['xxxxxxxxxx', 'yyyyyyyyyy', 'zzzzzzzzzz', 'kopie00001'],
    copies: [{ id: 'kopie00001', from: 'bbbbbbbbbb' }],
  }), before), [
    'Z GitHubu přidáno 12 písní.',
    'Z tohoto zařízení uloženy 3 písně.',
    '1 píseň se lišila – máš obě verze (souběžná úprava).',
  ]);
  assert.deepEqual(UI.resultLines(res({ downloaded: ['aaaaaaaaaa'], uploaded: ['xxxxxxxxxx'] }), before), ['Z GitHubu přidána 1 píseň.', 'Z tohoto zařízení uložena 1 píseň.']);
});

test('lišta po Synchronizovat teď: přidané / aktualizované / kopie / smazané jinde / poškozené, jinak „Synchronizováno.“', () => {
  const before = new Set(['bbbbbbbbbb', 'cccccccccc']);
  assert.equal(UI.summary(res(), before), 'Synchronizováno.');
  assert.equal(UI.summary(res({ uploaded: ['bbbbbbbbbb'] }), before), 'Synchronizováno.');
  assert.equal(UI.summary(res({ downloaded: ['aaaaaaaaaa', 'dddddddddd'] }), before), 'Z GitHubu přidány 2 písně.');
  assert.equal(UI.summary(res({ downloaded: ['bbbbbbbbbb', 'cccccccccc'] }), before), 'Aktualizovány 2 písně.');
  assert.equal(UI.summary(res({ downloaded: ['bbbbbbbbbb'] }), before), 'Aktualizována 1 píseň.');
  assert.equal(UI.summary(res({ copies: [{ id: 'x', from: 'bbbbbbbbbb' }] }), before), '1 píseň se změnila na dvou zařízeních – máš obě verze.');
  assert.equal(UI.summary(res({ deletedLocal: ['bbbbbbbbbb'] }), before), '1 píseň byla smazána na jiném zařízení.');
  assert.equal(UI.summary(res({ broken: ['aaaaaaaaaa.lyricon', 'bbbbbbbbbb.lyricon', 'cccccccccc.lyricon'] }), before),
    '3 soubory v repu se nepodařilo přečíst (aaaaaaaaaa.lyricon, bbbbbbbbbb.lyricon, …). Ostatní písně jsou v pořádku.');
});

test('kde se ukládá: repo, složka nebo kořen, větev', () => {
  assert.equal(UI.where(C), 'tomas-pise/lyricon-texty (složka lyricon)');
  assert.equal(UI.where({ ...C, dir: '', branch: 'texty' }), 'tomas-pise/lyricon-texty (kořen repa, větev texty)');
});
