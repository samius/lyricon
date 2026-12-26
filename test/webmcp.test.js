'use strict';
// WebMCP adaptér (src/webmcp.js): zapne se jen s navigator.modelContext, registruje tytéž akce jako most
// (mcp/tools.json) a volá je napřímo. Falešný modelContext v obou tvarech návrhu API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LC, fromText } = require('./helpers.js');

const W = LC.webmcp;
const TOOLS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'mcp', 'tools.json'), 'utf8')).tools;

function memStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

/** Falešný modelContext s registerTool (vrací { unregister }). */
function fakeRegisterTool() {
  const tools = new Map();
  return {
    tools,
    registerTool(t) {
      if (tools.has(t.name)) throw new Error('duplicitní nástroj ' + t.name);
      tools.set(t.name, t);
      return { unregister: () => tools.delete(t.name) };
    },
  };
}

test('bez navigator.modelContext se nic nezapne', () => {
  assert.equal(W.register({ modelContext: undefined, call: async () => ({ ok: true, data: null }) }), null);
  assert.equal(W.register({ modelContext: {}, call: async () => ({ ok: true, data: null }) }), null);
});

test('registerTool: tytéž definice jako mcp/tools.json bez nástroje mostu, unregister je zase odebere', () => {
  const mc = fakeRegisterTool();
  const reg = W.register({ modelContext: mc, call: async () => ({ ok: true, data: {} }) });
  const expected = TOOLS.filter((t) => t.name !== 'lyricon_pair');
  assert.deepEqual(reg.names, expected.map((t) => t.name));
  for (const t of expected) {
    const got = mc.tools.get(t.name);
    assert.equal(got.description, t.description, t.name);
    assert.deepEqual(got.inputSchema, t.inputSchema, t.name);
    assert.deepEqual(got.annotations, t.annotations, t.name);
    assert.equal(typeof got.execute, 'function');
  }
  assert.ok(!mc.tools.has('lyricon_pair'));
  reg.unregister();
  assert.equal(mc.tools.size, 0);
});

test('starší provideContext({ tools }) a clearContext', () => {
  let ctx = null;
  let cleared = false;
  const reg = W.register({ modelContext: { provideContext: (c) => (ctx = c), clearContext: () => (cleared = true) }, call: async () => ({ ok: true, data: {} }) });
  assert.equal(ctx.tools.length, reg.names.length);
  reg.unregister();
  assert.ok(cleared);
});

test('execute volá akce napřímo nad knihovnou: výsledek i chyba ve tvaru MCP', async () => {
  const storage = memStorage();
  const HREF = 'file:///x/index.html';
  const store = LC.store.createStore({ storage, getHref: () => HREF + '#x', replaceUrl: () => {}, debounceMs: 0 });
  const calls = [];
  const ctx = { store, now: () => Date.now(), notify: () => {} };
  const mc = fakeRegisterTool();
  W.register({ modelContext: mc, call: (name, input) => {
    calls.push(name);
    return LC.actions.call(ctx, name, input);
  } });
  const created = await mc.tools.get('lyricon_create_song').execute({ title: 'Kopec', text: 'Na kopci stojí strom\nvítr ho ohýbá', tags: ['Dejavu'] });
  assert.equal(created.isError, undefined);
  const data = JSON.parse(created.content[0].text);
  assert.equal(data.title, 'Kopec');
  assert.deepEqual(data.tags, ['Dejavu']);
  const list = JSON.parse((await mc.tools.get('lyricon_list_songs').execute({ tags: ['dejavu'] })).content[0].text);
  assert.deepEqual(list.songs.map((s) => s.title), ['Kopec']);
  const bad = await mc.tools.get('lyricon_get_song').execute({ id: 'neexistuje' });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /\(kód chyby: [a-z_]+\)$/);
  const invalid = await mc.tools.get('lyricon_set_tags').execute({ nesmysl: 1 });
  assert.equal(invalid.isError, true);
  assert.deepEqual(calls, ['lyricon_create_song', 'lyricon_list_songs', 'lyricon_get_song', 'lyricon_set_tags']);
  void fromText;
});

test('výjimka v akci = chyba nástroje, ne pád stránky', async () => {
  const mc = fakeRegisterTool();
  W.register({ modelContext: mc, call: async () => {
    throw new Error('úložiště nedostupné');
  } });
  const r = await mc.tools.get('lyricon_status').execute({});
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /úložiště nedostupné/);
});
