'use strict';
// navigator.storage.persist() (tech v1.1 kap. 7, UX 8): kdy se žádá a kdy se ukáže jednorázová lišta.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');

const P = LC.persist;

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    map: m,
  };
}

function manager(state, answer) {
  const calls = { persist: 0 };
  return {
    calls,
    persisted: async () => state.on,
    persist: async () => {
      calls.persist++;
      if (answer) state.on = true;
      return answer;
    },
  };
}

test('file:// a prohlížeč bez API: nepodporováno, nic se nevolá', async () => {
  const state = { on: false };
  const m = manager(state, true);
  const p = P.createPersist({ manager: m, protocol: 'file:', storage: memStorage() });
  assert.equal(p.supported, false);
  assert.equal(await p.persisted(), null);
  assert.equal(await p.request(), null);
  assert.equal(m.calls.persist, 0);
  assert.equal(P.createPersist({ manager: undefined, protocol: 'https:', storage: null }).supported, false);
  assert.equal(P.createPersist({ manager: { persisted: async () => false }, protocol: 'https:', storage: null }).supported, false);
});

test('už povolené: persist() se nevolá', async () => {
  const m = manager({ on: true }, true);
  const p = P.createPersist({ manager: m, protocol: 'https:', storage: memStorage() });
  assert.equal(await p.persisted(), true);
  assert.equal(await p.request(), null);
  assert.equal(m.calls.persist, 0);
});

test('nepovolené: žádost vrátí výsledek; once = jen jednou za relaci stránky', async () => {
  const state = { on: false };
  const m = manager(state, false);
  const p = P.createPersist({ manager: m, protocol: 'http:', storage: memStorage() });
  assert.equal(await p.request({ once: true }), false);
  assert.equal(await p.request({ once: true }), null);
  assert.equal(m.calls.persist, 1);
  // Stažení zálohy žádá znovu (bez once).
  assert.equal(await p.request(), false);
  assert.equal(m.calls.persist, 2);
});

test('povolení: persisted() potom vrátí true', async () => {
  const state = { on: false };
  const p = P.createPersist({ manager: manager(state, true), protocol: 'https:', storage: memStorage() });
  assert.equal(await p.request(), true);
  assert.equal(await p.persisted(), true);
});

test('výjimka z API aplikaci neshodí', async () => {
  const p = P.createPersist({
    manager: { persisted: async () => { throw new Error('x'); }, persist: async () => { throw new Error('y'); } },
    protocol: 'https:', storage: memStorage(),
  });
  assert.equal(await p.persisted(), null);
  assert.equal(await p.request(), null);
  const q = P.createPersist({ manager: { persisted: async () => false, persist: async () => { throw new Error('y'); } }, protocol: 'https:', storage: memStorage() });
  assert.equal(await q.request(), null);
});

test('jednorázová lišta: až od 3 vlastních písní, po zavření už nikdy (lyricon:persist-tip)', () => {
  const st = memStorage();
  const p = P.createPersist({ manager: manager({ on: false }, false), protocol: 'https:', storage: st });
  assert.equal(p.tipDue(2), false);
  assert.equal(p.tipDue(3), true);
  p.tipDone();
  assert.equal(st.getItem(P.TIP_KEY), '1');
  assert.equal(p.tipDue(10), false);
  // Na file:// nikdy.
  assert.equal(P.createPersist({ manager: manager({ on: false }, false), protocol: 'file:', storage: memStorage() }).tipDue(10), false);
});
