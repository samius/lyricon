'use strict';
// Vzhled (src/theme.js): volba pro zařízení, uložení, výsledný režim, theme-color, živé sledování systému.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');
const T = LC.theme;

/** Paměťové úložiště; fail = každá operace hodí (soukromé okno, zakázané úložiště). */
function memStorage(fail = false) {
  const m = new Map();
  return {
    m,
    getItem: (k) => { if (fail) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (fail) throw new Error('blocked'); m.set(k, String(v)); },
    removeItem: (k) => { if (fail) throw new Error('blocked'); m.delete(k); },
  };
}

/** Falešný <html>, media query systému, dvě meta theme-color a okno (událost storage). */
function env({ dark = false, stored = null, fail = false } = {}) {
  const storage = memStorage(fail);
  if (stored) storage.m.set(T.KEY, stored);
  const attrs = new Map();
  const classes = new Set();
  /** @type {string[][]} */
  const classLog = [];
  const root = {
    setAttribute: (n, v) => attrs.set(n, v),
    removeAttribute: (n) => attrs.delete(n),
    classList: { add: (c) => { classes.add(c); classLog.push(['add', c]); }, remove: (c) => { classes.delete(c); classLog.push(['remove', c]); } },
  };
  /** @type {(() => void)[]} */
  const mediaFns = [];
  const media = { matches: dark, addEventListener: (_t, fn) => mediaFns.push(fn) };
  const metas = [{ media: '(prefers-color-scheme: light)', content: '#ffffff' }, { media: '(prefers-color-scheme: dark)', content: '#0e1430' }];
  /** @type {((e: { key: string | null }) => void)[]} */
  const winFns = [];
  const win = { addEventListener: (_t, fn) => winFns.push(fn) };
  let flushes = 0;
  const flush = () => { flushes++; classLog.push(['flush', [...classes].join()]); };
  const theme = T.createTheme({ root, storage: /** @type {any} */ (storage), media, metas: () => metas, flush, win });
  return {
    theme, storage, attrs, classes, classLog, metas, media,
    get flushes() { return flushes; },
    system: (d) => { media.matches = d; for (const fn of mediaFns) fn(); },
    otherTab: (v) => { if (v === null) storage.m.delete(T.KEY); else storage.m.set(T.KEY, v); for (const fn of winFns) fn({ key: T.KEY }); },
  };
}

const state = (e) => ({ theme: e.attrs.get('data-theme'), fixed: e.attrs.has('data-theme-fixed'), metas: e.metas.map((m) => m.content) });

test('vzhled: výchozí Podle systému – režim podle systému, meta theme-color každá svou barvu', () => {
  for (const dark of [false, true]) {
    const e = env({ dark });
    assert.equal(e.theme.choice(), 'system');
    assert.deepEqual(state(e), { theme: dark ? 'dark' : 'light', fixed: false, metas: ['#ffffff', '#0e1430'] });
    assert.equal(e.storage.m.size, 0, 'nic se neukládá');
  }
});

test('vzhled: uložená volba platí hned při startu i proti opačnému systému', () => {
  const a = env({ dark: true, stored: 'light' });
  assert.deepEqual(state(a), { theme: 'light', fixed: true, metas: ['#ffffff', '#ffffff'] });
  const b = env({ dark: false, stored: 'dark' });
  assert.deepEqual(state(b), { theme: 'dark', fixed: true, metas: ['#0e1430', '#0e1430'] });
  assert.equal(a.flushes + b.flushes, 0, 'první použití bez vypínání přechodů (nic se nepřekresluje)');
});

test('vzhled: neplatná uložená hodnota = Podle systému', () => {
  for (const v of ['system', 'auto', 'DARK', '']) assert.equal(env({ dark: true, stored: v }).theme.choice(), 'system', v);
});

test('vzhled: změna volby se použije hned a uloží; Podle systému klíč smaže', () => {
  const e = env({ dark: false });
  let n = 0;
  e.theme.onChange(() => n++);
  e.theme.set('dark');
  assert.deepEqual(state(e), { theme: 'dark', fixed: true, metas: ['#0e1430', '#0e1430'] });
  assert.equal(e.storage.m.get(T.KEY), 'dark');
  e.theme.set('light');
  assert.deepEqual(state(e), { theme: 'light', fixed: true, metas: ['#ffffff', '#ffffff'] });
  assert.equal(e.storage.m.get(T.KEY), 'light');
  e.theme.set('system');
  assert.deepEqual(state(e), { theme: 'light', fixed: false, metas: ['#ffffff', '#0e1430'] });
  assert.equal(e.storage.m.has(T.KEY), false);
  assert.equal(n, 3);
  e.theme.set('system');
  e.theme.set(/** @type {any} */ ('auto'));
  assert.equal(n, 3, 'stejná nebo neplatná volba nic nemění');
});

test('vzhled: přepnutí za běhu vypne přechody jen na dobu přepnutí (třída, přepočet stylu, pryč)', () => {
  const e = env({ dark: false });
  e.theme.set('dark');
  assert.deepEqual(e.classLog, [['add', 'theme-switch'], ['flush', 'theme-switch'], ['remove', 'theme-switch']]);
  assert.equal(e.classes.size, 0);
});

test('vzhled: Podle systému sleduje systém živě, pevná volba ne', () => {
  const e = env({ dark: false });
  let n = 0;
  e.theme.onChange(() => n++);
  e.system(true);
  assert.equal(state(e).theme, 'dark');
  assert.equal(n, 1);
  e.theme.set('light');
  e.system(false);
  e.system(true);
  assert.equal(state(e).theme, 'light');
  assert.equal(n, 2, 'změna systému při pevné volbě nic nehlásí');
  e.theme.set('system');
  assert.equal(state(e).theme, 'dark', 'návrat na Podle systému = aktuální stav systému');
});

test('vzhled: volba z jiné karty (událost storage) se převezme', () => {
  const e = env({ dark: false });
  let n = 0;
  e.theme.onChange(() => n++);
  e.otherTab('dark');
  assert.equal(e.theme.choice(), 'dark');
  assert.equal(state(e).theme, 'dark');
  e.otherTab(null);
  assert.equal(e.theme.choice(), 'system');
  assert.equal(state(e).theme, 'light');
  assert.equal(n, 2);
});

test('vzhled: bez úložiště platí volba jen v paměti (do obnovení stránky), bez chyby', () => {
  const e = env({ dark: true, fail: true });
  assert.equal(e.theme.choice(), 'system');
  e.theme.set('light');
  assert.equal(e.theme.choice(), 'light');
  assert.equal(state(e).theme, 'light');
  assert.equal(T.read(null), 'system');
  assert.equal(T.write(null, 'dark'), false);
});

test('vzhled: v Node se přepínač sám nespustí', () => {
  assert.equal(T.current, null);
  assert.deepEqual([...T.CHOICES], ['system', 'light', 'dark']);
  assert.equal(T.resolve('system', true), 'dark');
  assert.equal(T.metaColor('(prefers-color-scheme: dark)', 'light'), '#ffffff');
});
