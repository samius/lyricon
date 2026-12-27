// Pomůcky pro testy mostu: falešná aplikace (WebSocket klient jako karta lyriconu),
// stdio klient MCP pro skutečný proces mcp/index.js a volný port.
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createBridge, hashTools, PROTOCOL } from '../bridge.js';

export const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TOOLS_TEXT = fs.readFileSync(path.join(DIR, 'tools.json'), 'utf8');
export const TOOLS = JSON.parse(TOOLS_TEXT).tools;
export const TOOLS_HASH = hashTools(TOOLS_TEXT);
export const ORIGIN = 'https://lyricon.samius.cz';

/** Volný port na 127.0.0.1. @returns {Promise<number>} */
export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = /** @type {net.AddressInfo} */ (s.address());
      s.close(() => resolve(addr.port));
    });
  });
}

/** Most v procesu testu na náhodném portu. @param {Partial<Parameters<typeof createBridge>[0]>} [opts] */
export async function startBridge(opts = {}) {
  const logs = [];
  const bridge = createBridge({
    tools: TOOLS,
    toolsHash: TOOLS_HASH,
    version: '0.0.0-test',
    ports: [0],
    log: (m) => logs.push(m),
    ...opts,
  });
  const port = await bridge.listen();
  return { bridge, port, logs };
}

/**
 * Pokus o WebSocket spojení. Vrátí { ws } nebo { status } (HTTP kód odmítnutí).
 * @param {number} port @param {{ origin?: string | null, host?: string, path?: string }} [o]
 * @returns {Promise<{ ws?: WebSocket, status?: number }>}
 */
export function connect(port, o = {}) {
  return new Promise((resolve) => {
    const headers = {};
    if (o.host) headers.Host = o.host;
    const opts = { headers, ...(o.origin === null ? {} : { origin: o.origin || ORIGIN }) };
    const ws = new WebSocket('ws://127.0.0.1:' + port + (o.path || '/'), opts);
    ws.once('open', () => resolve({ ws }));
    ws.once('unexpected-response', (_req, res) => {
      resolve({ status: res.statusCode });
      res.resume();
      ws.terminate();
    });
    ws.once('error', () => resolve({ status: -1 }));
  });
}

/**
 * Falešná karta lyriconu. Zprávy od mostu řadí do fronty; na `call` odpovídá handler.
 * @param {number} port
 * @param {{ origin?: string, toolsHash?: string, protocol?: number, onCall?: (msg: any) => any, hello?: boolean }} [o]
 */
export async function fakeApp(port, o = {}) {
  const { ws, status } = await connect(port, { origin: o.origin });
  if (!ws) throw new Error('spojení odmítnuto: ' + status);
  const queue = [];
  const waiters = [];
  const calls = [];
  let closed = null;
  const app = {
    ws,
    calls,
    /** @type {(msg: any) => any} */
    onCall: o.onCall || ((msg) => ({ ok: true, data: { echo: msg.name, input: msg.input } })),
    get closed() {
      return closed;
    },
    send(msg) {
      ws.send(JSON.stringify(msg));
    },
    /** Další zpráva (volitelně daného typu; jiné typy se přeskočí). */
    next(type, ms = 2000) {
      const types = type ? [].concat(type) : null;
      const match = (m) => !types || types.includes(m.type);
      const i = queue.findIndex(match);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const w = { match, resolve: (m) => (clearTimeout(t), resolve(m)) };
        const t = setTimeout(() => {
          waiters.splice(waiters.indexOf(w), 1);
          reject(new Error('nepřišla zpráva ' + (type || '')));
        }, ms);
        waiters.push(w);
      });
    },
    /** Počká na zavření, vrátí kód. */
    waitClose(ms = 2000) {
      if (closed) return Promise.resolve(closed.code);
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('spojení se nezavřelo')), ms);
        ws.once('close', (code) => (clearTimeout(t), resolve(code)));
      });
    },
    async pair(code) {
      app.send({ type: 'pair', code });
      return app.next(['paired', 'pair_failed']);
    },
    close() {
      ws.close();
      return app.waitClose();
    },
  };
  ws.on('message', async (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.type === 'call') {
      calls.push(msg);
      const r = await app.onCall(msg);
      if (r !== undefined && ws.readyState === ws.OPEN) app.send({ type: 'result', id: msg.id, ...r });
      return;
    }
    const w = waiters.findIndex((x) => x.match(msg));
    if (w >= 0) waiters.splice(w, 1)[0].resolve(msg);
    else queue.push(msg);
  });
  ws.on('close', (code) => {
    closed = { code };
  });
  if (o.hello !== false) {
    app.send({ type: 'hello', app: 'lyricon', version: 'test', protocol: o.protocol ?? PROTOCOL, toolsHash: o.toolsHash ?? TOOLS_HASH });
    app.helloReply = await app.next();
  }
  return app;
}

/** Kód z textu mostu („Kód pro Lyricon: 123 456“). @param {string} text */
export function codeFrom(text) {
  const m = /(\d{3}) (\d{3})/.exec(text);
  if (!m) throw new Error('v textu není kód: ' + text);
  return m[1] + m[2];
}

/**
 * Skutečný proces mcp/index.js se stdio klientem MCP.
 * @param {string[]} args @param {Record<string, string>} [env]
 */
export function spawnBridge(args, env = {}) {
  const child = spawn(process.execPath, [path.join(DIR, 'index.js'), ...args], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  const lines = [];
  const waiters = new Map();
  let nextId = 1;
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    out += chunk;
    let nl;
    while ((nl = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, nl);
      out = out.slice(nl + 1);
      lines.push(line);
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // test pak zkontroluje, že všechny řádky jsou JSON
      }
      if (msg && waiters.has(msg.id)) {
        waiters.get(msg.id)(msg);
        waiters.delete(msg.id);
      }
    }
  });
  child.stderr.on('data', (c) => (err += c));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  return {
    child,
    lines,
    exited,
    get stderr() {
      return err;
    },
    /** Pošle požadavek a počká na odpověď. */
    request(method, params, ms = 5000) {
      const id = nextId++;
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }) + '\n');
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('bez odpovědi: ' + method)), ms);
        waiters.set(id, (m) => (clearTimeout(t), resolve(m)));
      });
    },
    notify(method, params) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n');
    },
    raw(text) {
      child.stdin.write(text);
    },
    /** Počká, až most vypíše, že poslouchá. */
    async ready(ms = 5000) {
      const t0 = Date.now();
      while (!/čekám na Lyricon|žádný volný port/.test(err)) {
        if (Date.now() - t0 > ms) throw new Error('most nenaběhl: ' + err);
        await new Promise((r) => setTimeout(r, 20));
      }
    },
    async callTool(name, args) {
      const r = await this.request('tools/call', { name, arguments: args });
      return r.result;
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
