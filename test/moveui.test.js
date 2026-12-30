'use strict';
// Přesunout do… / Kopírovat do… (UX kapela-repo kap. 7, UX kroku C kap. 2): texty dialogu, lišt
// a důvody neúspěšného Vrátit. Dialog sám ověřuje smoke 41 (tools/smoke-band.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { LC } = require('./helpers.js');

const M = LC.moveui;
const band = { L: 'g42', name: 'Modrá louka', kind: 'github', owner: 'tomas', repo: 'kapela', off: '' };
const mineGh = { L: '', name: 'Moje písně', kind: 'github', owner: 'tomas', repo: 'moje', off: '' };
const mineDrive = { L: '', name: 'Moje písně', kind: 'gdrive', off: '' };
const mineLocal = { L: '', name: 'Moje písně', kind: 'browser', off: '' };

test('dialog: nadpis, „Teď v knihovně“, popis možností a věta o viditelnosti', () => {
  assert.equal(M.heading(true, 'Píseň o louce'), 'Přesunout „Píseň o louce“');
  assert.equal(M.heading(false, 'Píseň o louce'), 'Kopírovat „Píseň o louce“');
  assert.equal(M.heading(true, 'Píseň o louce', true), 'AI chce přesunout „Píseň o louce“');
  assert.equal(M.nowIn(mineGh), 'Teď v knihovně Moje písně (GitHub)');
  assert.equal(M.nowIn(mineLocal), 'Teď v knihovně Moje písně (jen v tomto prohlížeči)');
  assert.equal(M.nowIn(band), 'Teď v knihovně Modrá louka (GitHub)');
  assert.equal(M.optionDetail(band), 'GitHub · tomas/kapela');
  assert.equal(M.optionDetail(mineDrive), 'Google Disk');
  assert.equal(M.optionDetail({ ...band, off: 'jen ke čtení' }), 'jen ke čtení');
  assert.equal(M.visibility(band), 'Uvidí ji všichni, kdo mají přístup k repu tomas/kapela.');
  assert.equal(M.visibility(mineGh), null);
});

test('věta o zdroji (C 2.2): kapela vždy „zmizí všem členům kapely“, Moje písně podle úložiště', () => {
  assert.equal(M.sourceText(band), 'Z knihovny Modrá louka zmizí všem členům kapely. V historii repa tomas/kapela na GitHubu zůstane.');
  assert.equal(M.sourceText(mineGh), 'Z Moje písně zmizí. V historii repa tomas/moje na GitHubu zůstane.');
  assert.equal(M.sourceText(mineDrive), 'Z Moje písně zmizí. Na Google Disku půjde do koše.');
  assert.equal(M.sourceText(mineLocal), 'Z Moje písně zmizí.');
  assert.equal(M.copyText(mineGh, band), 'Vznikne kopie v knihovně Modrá louka. Původní píseň zůstane v Moje písně.');
});

test('přesun z kapely do Mých písní bez úložiště (C 2.3): žlutý rámeček, jinak žádný', () => {
  assert.equal(M.browserOnlyWarning(band, mineLocal), 'Z knihovny Modrá louka zmizí všem členům kapely hned při příští synchronizaci. Píseň pak bude jen v tomto prohlížeči: Moje písně nemáš uložené na GitHubu ani na Google Disku.');
  assert.equal(M.browserOnlyWarning(band, mineGh), null);
  assert.equal(M.browserOnlyWarning(mineLocal, band), null);
});

test('řetězený přesun (C 2.4): rámeček, zdroj bez práva zápisu bez Synchronizovat teď', () => {
  assert.deepEqual(M.pendingText('Modrá louka', mineGh), { first: 'Píseň se teprve přesouvá do knihovny Modrá louka.', second: 'Jinam ji přesuneš, až se dokončí synchronizace.', sync: true });
  const ro = M.pendingText('Moje písně', { ...band, off: 'jen ke čtení' });
  assert.equal(ro.sync, false);
  assert.equal(ro.second, 'Z knihovny Modrá louka ji Lyricon nemůže smazat, protože tam teď nemáš právo zápisu. Přesun se dokončí, až ti vlastník repa zápis vrátí. Když knihovnu Modrá louka odpojíš, píseň v ní ostatním členům zůstane.');
  assert.equal(M.pendingText('Moje písně', null).sync, true);
  assert.equal(M.OFFLINE_TEXT, 'Jsi offline. Přesun se dokončí po připojení k internetu.');
});

test('lišty po akci a chyby přesunu', () => {
  assert.equal(M.doneText(true, 'Píseň o louce', 'Modrá louka'), '„Píseň o louce“ je teď v knihovně Modrá louka.');
  assert.equal(M.doneText(false, 'Píseň o louce', 'Modrá louka'), 'Kopie je v knihovně Modrá louka.');
  // Neuložená nová píseň (C 2.7a): jen knihovna prvního uložení, u Přesunout i Kopírovat stejně.
  assert.equal(M.unsavedText('Modrá louka'), 'Píseň ještě není uložená. Uloží se do knihovny Modrá louka.');
  assert.equal(M.unsavedDoneText('Moje písně'), 'Píseň se uloží do knihovny Moje písně.');
  assert.equal(M.failText(true, 'stale', 'Modrá louka'), 'Přesun se nepovedl: píseň se mezitím změnila. Zkus to znovu.');
  assert.equal(M.failText(false, 'read_only', 'Modrá louka'), 'Kopie se nepovedla: do knihovny Modrá louka teď nemůžeš zapisovat.');
  assert.equal(M.failText(true, 'quota', 'X'), 'Přesun se nepovedl: úložiště prohlížeče je plné.');
});

test('Vrátit (C 2.5): důvod v pořadí odpojená → jen ke čtení → změněná → plné úložiště; texty', () => {
  const SONG = LC.store.SONG_PREFIX;
  const store = new Map([[SONG + 'new1', 'url-1']]);
  const st = { getItem: (k) => (store.has(k) ? store.get(k) : null) };
  const t = { from: 'g42', to: '', move: true, oldId: 'old1', oldUrl: 'u0', newId: 'new1', newUrl: 'url-1' };
  assert.equal(M.undoReason(st, t, () => null), 'gone');
  assert.equal(M.undoReason(st, t, () => ({ writable: false })), 'readonly');
  assert.equal(M.undoReason(st, { ...t, newUrl: 'jiná' }, () => ({ writable: true })), 'changed');
  assert.equal(M.undoReason(st, t, () => ({ writable: true })), 'quota');
  // Kopie se na zdroj neptá.
  assert.equal(M.undoReason(st, { ...t, move: false }, () => null), 'quota');
  assert.equal(M.undoFailText(true, 'gone', 'Modrá louka', 'Moje písně'), 'Přesun nejde vrátit: knihovna Modrá louka už není připojená. Píseň zůstává v knihovně Moje písně.');
  assert.equal(M.undoFailText(true, 'readonly', 'Modrá louka', 'Moje písně'), 'Přesun nejde vrátit: do knihovny Modrá louka teď nemůžeš zapisovat. Píseň zůstává v knihovně Moje písně.');
  assert.equal(M.undoFailText(true, 'changed', 'Modrá louka', 'Moje písně'), 'Píseň se mezitím změnila, proto ji Vrátit nevrátí. Zpátky ji přesuneš v ⋯ → Přesunout do…, až se přesun dokončí.');
  assert.equal(M.undoFailText(false, 'changed', 'a', 'b'), 'Kopii nejde vrátit, mezitím se změnila. Smaž ji v ⋯ → Smazat.');
  assert.equal(M.undoFailText(false, 'quota', 'a', 'b'), 'Vrátit se nepovedlo: úložiště prohlížeče je plné.');
  assert.equal(M.undoOkText(true, 'Píseň o louce', 'Modrá louka'), 'Přesun je vrácený. „Píseň o louce“ je zase v knihovně Modrá louka.');
  assert.equal(M.undoOkText(false, 'x', 'y'), 'Kopie je zrušená.');
});

test('lišty po synchronizaci zdroje (C 2.6): přesun se nedokončil / zůstala v obou knihovnách', () => {
  const titles = { a1: 'Píseň o louce', b1: 'Noční vlak' };
  const res = { unmoved: [{ id: 'a1', to: 'n1', lib: 'g42' }, { id: 'b1', to: 'n2', lib: 'g9' }], restored: ['b1'] };
  const out = M.syncNotes(res, 'Moje písně', (L) => (L === 'g42' ? 'Modrá louka' : null), (id) => titles[id]);
  assert.deepEqual(out.lines, [
    'Přesun „Píseň o louce“ do knihovny Modrá louka se nedokončil. Píseň je zase v knihovně Moje písně.',
    '„Noční vlak“ mezitím někdo upravil v knihovně Moje písně, takže zůstala v obou knihovnách.',
  ]);
  assert.deepEqual(out.ids, ['b1']);
  // Odpojená cílová knihovna: bez názvu.
  assert.equal(M.syncNotes({ unmoved: [{ id: 'a1', to: 'n1', lib: 'g7' }], restored: [] }, 'Moje písně', () => null, (id) => titles[id]).lines[0], 'Přesun „Píseň o louce“ se nedokončil. Píseň je zase v knihovně Moje písně.');
});
