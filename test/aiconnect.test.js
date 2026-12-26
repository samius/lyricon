// Připojení aplikace k mostu (src/aiconnect.js) nad falešným WebSocketem: párování kódem, víc mostů,
// chyby (neběží, zastaralý, neodpovídá, zablokováno), volání a zrušení, obnova po výpadku, resume po
// obnovení stránky, replaced (i duplikovaná karta), odpojení.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');

const A = LC.aiconnect;
const KEY = 'k'.repeat(43);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Falešná síť: na portu může běžet falešný most (jeho chování řídí test).
 * Most: { pairing, code, client, attempts, keys:Set, conn, onCall(msg, sock) }.
 */
function net() {
  /** @type {Map<number, any>} */
  const bridges = new Map();
  const opened = [];
  class FakeWS {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      this.onopen = this.onmessage = this.onerror = this.onclose = null;
      const port = Number(new URL(url).port);
      this.bridge = bridges.get(port);
      opened.push(this);
      setTimeout(() => {
        if (!this.bridge || this.bridge.down) {
          this.readyState = 3;
          if (this.onerror) this.onerror({});
          if (this.onclose) this.onclose({ code: 1006 });
          return;
        }
        if (this.bridge.silent) {
          this.readyState = 1;
          if (this.onopen) this.onopen({});
          return;
        }
        this.readyState = 1;
        if (this.onopen) this.onopen({});
      }, 1);
    }
    send(data) {
      if (this.readyState !== 1) return;
      const m = JSON.parse(data);
      this.sent.push(m);
      const b = this.bridge;
      if (b.silent) return;
      const reply = (x) => setTimeout(() => this.readyState === 1 && this.onmessage && this.onmessage({ data: JSON.stringify(x) }), 1);
      if (m.type === 'hello') {
        if (b.protocol && b.protocol !== m.protocol) {
          reply({ type: 'error', code: 'protocol', protocol: b.protocol });
          setTimeout(() => this.serverClose(4002), 2);
          return;
        }
        reply({ type: 'hello', bridge: 'lyricon-mcp', version: '0.1.0', protocol: 1, client: b.client || 'Claude Code', pairing: !!b.code, toolsMatch: true });
      } else if (m.type === 'pair') {
        if (!b.code) return reply({ type: 'pair_failed', reason: 'expired', attemptsLeft: 0 });
        if (m.code === b.code) {
          b.code = null;
          b.keys.add(KEY + b.port);
          this.attachTo(b);
          return reply({ type: 'paired', key: KEY + b.port, client: b.client || 'Claude Code', toolsMatch: true });
        }
        b.attempts = (b.attempts || 0) + 1;
        const left = 5 - b.attempts;
        if (left <= 0) b.code = null;
        reply({ type: 'pair_failed', reason: left > 0 ? 'wrong' : 'expired', attemptsLeft: Math.max(0, left) });
      } else if (m.type === 'resume') {
        if (b.keys.has(m.key)) {
          this.attachTo(b);
          reply({ type: 'paired', key: m.key, client: b.client || 'Claude Code', toolsMatch: true });
        } else reply({ type: 'resume_failed' });
      } else if (m.type === 'result') {
        b.results.push(m);
      } else if (m.type === 'unpair') {
        b.keys.clear();
        b.unpaired = true;
        setTimeout(() => this.serverClose(1000), 1);
      }
    }
    attachTo(b) {
      if (b.conn && b.conn !== this && b.conn.readyState === 1) {
        const old = b.conn;
        old.onmessage && old.onmessage({ data: JSON.stringify({ type: 'replaced' }) });
        old.serverClose(4001);
      }
      b.conn = this;
    }
    /** Most pošle zprávu kartě. */
    push(m) {
      if (this.readyState === 1 && this.onmessage) this.onmessage({ data: JSON.stringify(m) });
    }
    serverClose(code) {
      if (this.readyState === 3) return;
      this.readyState = 3;
      if (this.onclose) this.onclose({ code });
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      setTimeout(() => this.onclose && this.onclose({ code: 1005 }), 1);
    }
  }
  return {
    FakeWS,
    opened,
    bridges,
    add(port, b = {}) {
      const br = { port, keys: new Set(), results: [], conn: null, ...b };
      bridges.set(port, br);
      return br;
    },
  };
}

/** Sessionstorage v paměti. */
function memSession() {
  const m = new Map();
  return { map: m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function setup(n, opts = {}) {
  const events = [];
  const session = opts.session || memSession();
  const calls = [];
  const c = A.createConnector({
    WebSocket: n.FakeWS,
    session,
    toolsHash: async () => 'abc',
    handle: opts.handle || (async (name, input) => {
      calls.push({ name, input });
      return { ok: true, data: { name } };
    }),
    onEvent: (e) => events.push(e),
    permission: opts.permission,
    limits: { helloMs: 50, openMs: 200, pairMs: 200, retryMs: [5, 10, 15], ...(opts.limits || {}) },
    readOnly: (name) => name === 'lyricon_get_song',
  });
  return { c, events, session, calls };
}

async function until(fn, ms = 1000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('nesplnilo se: ' + fn);
    await sleep(2);
  }
}

test('connect: hello na všechny porty, kód jen mostu, který čeká; klíč do sessionStorage', async () => {
  const n = net();
  const idle = n.add(47815, { client: 'Claude Desktop' }); // běží, ale nečeká na kód
  const b = n.add(47817, { code: '482913', client: 'Claude Code' });
  const { c, events, session } = setup(n);
  const r = await c.connect('482 913');
  assert.deepEqual(r, { ok: true, client: 'Claude Code' });
  assert.equal(n.opened.length, 5, 'všech 5 portů');
  const hellos = n.opened.flatMap((w) => w.sent.filter((m) => m.type === 'hello'));
  assert.equal(hellos.length, 2);
  assert.deepEqual(hellos[0], { type: 'hello', app: 'lyricon', version: '1.2', protocol: 1, toolsHash: 'abc' });
  const pairs = n.opened.flatMap((w) => w.sent.filter((m) => m.type === 'pair'));
  assert.deepEqual(pairs, [{ type: 'pair', code: '482913' }], 'kód jen mostu s pairing');
  assert.equal(idle.attempts, undefined);
  assert.ok(c.connected);
  assert.deepEqual(c.clients.map((x) => [x.port, x.client, x.live]), [[47817, 'Claude Code', true]]);
  assert.deepEqual(JSON.parse(session.getItem(A.SESSION_KEY)).map((x) => [x.port, x.key]), [[47817, KEY + 47817]]);
  assert.deepEqual(events.map((e) => e.type), ['paired']);
  assert.ok(b.conn);
  // Spojení s mostem, který na kód nečekal, se zavřelo.
  assert.equal(n.opened.find((w) => w.bridge === idle).readyState, 3);
});

test('connect: chyby – špatný kód (zbývá), vypršený, nikdo nečeká, neběží, zablokováno, zastaralý, neodpovídá', async () => {
  let n = net();
  n.add(47815, { code: '111111' });
  let { c } = setup(n);
  assert.deepEqual(await c.connect('222222'), { ok: false, reason: 'wrong', attemptsLeft: 4 });
  assert.deepEqual(await c.connect('12345'), { ok: false, reason: 'wrong' }, 'méně číslic = ani se nepřipojuje');
  n = net();
  n.add(47815, {}); // běží, nečeká
  ({ c } = setup(n));
  assert.deepEqual(await c.connect('222222'), { ok: false, reason: 'expired', attemptsLeft: 0 });
  n = net();
  ({ c } = setup(n));
  assert.deepEqual(await c.connect('222222'), { ok: false, reason: 'not-running' });
  ({ c } = setup(n, { permission: async () => 'denied' }));
  assert.deepEqual(await c.connect('222222'), { ok: false, reason: 'blocked' });
  n = net();
  n.add(47816, { protocol: 2, code: '1' });
  ({ c } = setup(n));
  assert.deepEqual(await c.connect('222222'), { ok: false, reason: 'outdated' });
  n = net();
  n.add(47816, { silent: true });
  ({ c } = setup(n));
  assert.deepEqual(await c.connect('222222'), { ok: false, reason: 'no-answer' });
  assert.ok(!c.connected);
});

test('connect: dva mosty čekají na kód – popořadě, první, kterému sedí; u předchozího se počítá chybný pokus', async () => {
  const n = net();
  const first = n.add(47815, { code: '111111' });
  const second = n.add(47816, { code: '222222' });
  const { c } = setup(n);
  assert.equal((await c.connect('222222')).ok, true);
  assert.equal(first.attempts, 1, 'zdokumentované: kód pro druhý most je chybný pokus u prvního');
  assert.equal(first.code, '111111', 'první most dál čeká na svůj kód');
  assert.equal(second.code, null);
  // Druhý most už je spárovaný: další connect ho přeskočí a spáruje první.
  assert.equal((await c.connect('111111')).ok, true);
  assert.deepEqual(c.clients.map((x) => x.port).sort(), [47815, 47816]);
});

test('volání: handle dostane jméno a vstup, výsledek jde mostu; cancel zruší signal a odpověď se nepošle', async () => {
  const n = net();
  const b = n.add(47815, { code: '123456' });
  let signal = null;
  const { c, events } = setup(n, {
    handle: async (name, input, o) => {
      if (name === 'lyricon_delete_song') {
        signal = o.signal;
        await new Promise((r) => o.signal.addEventListener('abort', r));
        return { ok: false, error: { code: 'timeout', message: 'x' } };
      }
      return { ok: true, data: { name, input } };
    },
  });
  await c.connect('123456');
  b.conn.push({ type: 'call', id: 1, name: 'lyricon_get_song', input: { id: 'abc' } });
  await until(() => b.results.length === 1);
  assert.deepEqual(b.results[0], { type: 'result', id: 1, ok: true, data: { name: 'lyricon_get_song', input: { id: 'abc' } } });
  b.conn.push({ type: 'call', id: 2, name: 'lyricon_delete_song', input: {} });
  await until(() => signal);
  b.conn.push({ type: 'cancel', id: 2 });
  await sleep(10);
  assert.ok(signal.aborted);
  assert.equal(b.results.length, 1, 'po cancel se nic neposílá');
  assert.deepEqual(events.filter((e) => e.type.startsWith('call')).map((e) => [e.type, e.id, e.write]), [
    ['call-start', 1, false], ['call-end', 1, false], ['call-start', 2, true], ['call-end', 2, true],
  ]);
});

test('volání: výjimka v aplikaci → chyba app_error, ne pád', async () => {
  const n = net();
  const b = n.add(47815, { code: '123456' });
  const { c } = setup(n, { handle: async () => { throw new Error('x'); } });
  await c.connect('123456');
  b.conn.push({ type: 'call', id: 9, name: 'lyricon_status', input: {} });
  await until(() => b.results.length === 1);
  assert.equal(b.results[0].ok, false);
  assert.equal(b.results[0].error.code, 'app_error');
});

test('replaced (jiná karta, i duplikovaná se zkopírovaným sessionStorage): stará karta se znovu nepřipojí', async () => {
  const n = net();
  const b = n.add(47815, { code: '123456' });
  const one = setup(n);
  await one.c.connect('123456');
  // Duplikovaná karta: stejný sessionStorage (kopie) → resume tímtéž klíčem.
  const copy = memSession();
  for (const [k, v] of one.session.map) copy.setItem(k, v);
  const two = setup(n, { session: copy });
  await two.c.resumeAll();
  assert.ok(two.c.connected);
  await until(() => !one.c.connected);
  assert.deepEqual(one.events.map((e) => e.type), ['paired', 'replaced']);
  assert.equal(one.session.getItem(A.SESSION_KEY), null, 'stará karta klíč zahodila');
  const before = n.opened.length;
  await sleep(50);
  assert.equal(n.opened.length, before, 'stará karta se nepokouší o resume');
  assert.equal(b.conn.readyState, 1);
  assert.ok(two.c.connected);
});

test('výpadek spojení: tichá obnova klíčem; most skončil → po pokusech „lost“ a klíč pryč', async () => {
  const n = net();
  const b = n.add(47815, { code: '123456' });
  const { c, events, session } = setup(n);
  await c.connect('123456');
  b.conn.serverClose(1006);
  await until(() => c.clients[0] && c.clients[0].live);
  assert.deepEqual(events.map((e) => e.type), ['paired'], 'obnova potichu');
  b.down = true;
  b.conn.serverClose(1001);
  await until(() => !c.connected);
  assert.deepEqual(events.map((e) => e.type), ['paired', 'lost']);
  assert.equal(session.getItem(A.SESSION_KEY), null);
});

test('resume po obnovení stránky; neznámý klíč (nový běh AI) → lost; odpojení pošle unpair', async () => {
  const n = net();
  const b = n.add(47815, { code: '123456' });
  const one = setup(n);
  await one.c.connect('123456');
  // Obnovení stránky: nový konektor nad stejným sessionStorage.
  b.conn.serverClose(1001);
  const two = setup(n, { session: one.session });
  assert.ok(two.c.hasSaved);
  await two.c.resumeAll();
  assert.ok(two.c.connected);
  assert.deepEqual(two.events.map((e) => e.type), []);
  two.c.disconnect();
  assert.ok(!two.c.connected);
  await until(() => b.unpaired);
  assert.equal(two.session.getItem(A.SESSION_KEY), null);
  // Klíč, který most nezná.
  const s = memSession();
  s.setItem(A.SESSION_KEY, JSON.stringify([{ port: 47815, key: 'x'.repeat(43), client: 'Claude Code', since: 1 }]));
  const three = setup(n, { session: s });
  await three.c.resumeAll();
  assert.ok(!three.c.connected);
  assert.deepEqual(three.events.map((e) => e.type), ['lost']);
  // Nesmysl v sessionStorage se ignoruje.
  s.setItem(A.SESSION_KEY, '{"a":');
  assert.ok(!setup(n, { session: s }).c.hasSaved);
});

test('abort: zrušení během připojování (Esc)', async () => {
  const n = net();
  n.add(47815, { silent: true });
  const { c } = setup(n, { limits: { helloMs: 500 } });
  const p = c.connect('123456');
  await sleep(5);
  assert.ok(c.connecting);
  c.abort();
  assert.deepEqual(await p, { ok: false, reason: 'aborted' });
  assert.ok(!c.connecting);
});

test('toolsHash = SHA-256 obsahu mcp/tools.json', async () => {
  const fs = require('node:fs');
  const crypto = require('node:crypto');
  const text = fs.readFileSync(require('node:path').join(__dirname, '..', 'mcp', 'tools.json'));
  assert.equal(await A.toolsHash(), crypto.createHash('sha256').update(text).digest('hex'));
});
