// Skutečný proces mcp/index.js se stdio klientem MCP (tech v1.2 kap. 5.2): initialize, tools/list,
// chyby JSON-RPC, celé párování s falešnou aplikací, stdout jen JSON-RPC, konec stdin = konec procesu.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawnBridge, fakeApp, freePort, codeFrom, connect, TOOLS } from './helpers.js';
import { createServer, PROTOCOL_VERSIONS } from '../mcp.js';

/** Všechny řádky stdout jsou JSON-RPC 2.0. @param {string[]} lines */
function onlyJsonRpc(lines) {
  assert.ok(lines.length > 0);
  for (const l of lines) assert.equal(JSON.parse(l).jsonrpc, '2.0', l);
}

/** Port je zase volný. @param {number} port */
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

test('proces: initialize, tools/list = mcp/tools.json, ping, chyby JSON-RPC; stdout jen JSON-RPC; EOF = konec a volný port', async () => {
  const port = await freePort();
  const p = spawnBridge(['--port', String(port)]);
  await p.ready();
  const init = await p.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  assert.equal(init.result.serverInfo.name, 'lyricon-mcp');
  assert.match(init.result.instructions, /lyricon_pair/);
  p.notify('notifications/initialized');
  const list = await p.request('tools/list', {});
  assert.deepEqual(list.result.tools, TOOLS);
  assert.deepEqual((await p.request('ping')).result, {});
  assert.equal((await p.request('resources/list', {})).error.code, -32601);
  p.raw('{tohle není json\n');
  p.raw('\n');
  p.raw(JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'tools/call', params: {} }) + '\n');
  const pair = await p.callTool('lyricon_pair', {});
  assert.match(pair.content[0].text, /Kód pro Lyricon: \d{3} \d{3}/);
  assert.equal(pair.isError, undefined);
  p.child.stdin.end();
  assert.equal(await p.exited, 0);
  onlyJsonRpc(p.lines);
  const parsed = p.lines.map((l) => JSON.parse(l));
  assert.ok(parsed.some((m) => m.id === null && m.error && m.error.code === -32700), 'parse error');
  assert.ok(parsed.some((m) => m.id === 99 && m.error && m.error.code === -32602), 'chybí name');
  assert.equal(parsed.filter((m) => !('id' in m)).length, 0, 'na notifikace se neodpovídá');
  assert.match(p.stderr, /čekám na Lyricon na ws:\/\/127\.0\.0\.1:/);
  assert.ok(await portFree(port), 'port po skončení volný');
});

test('proces: celé párování s falešnou aplikací (pevný kód jen s LYRICON_MCP_TEST=1), volání a odpověď', async () => {
  const port = await freePort();
  const p = spawnBridge(['--port', String(port)], { LYRICON_MCP_TEST: '1', LYRICON_MCP_TEST_CODE: '135790' });
  await p.ready();
  await p.request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-ai' } });
  // S pevným kódem je kód platný hned po startu (aplikace v e2e se spáruje dřív, než AI něco zavolá).
  const app = await fakeApp(port, { onCall: (m) => ({ ok: true, data: { name: m.name, songs: [] } }) });
  assert.equal(app.helloReply.client, 'Claude Desktop');
  assert.equal(app.helloReply.pairing, true);
  const res = await app.pair('135 790');
  assert.equal(res.type, 'paired');
  const r = await p.callTool('lyricon_list_songs', { limit: 5 });
  assert.equal(r.isError, undefined);
  assert.deepEqual(JSON.parse(r.content[0].text), { name: 'lyricon_list_songs', songs: [] });
  assert.deepEqual(app.calls[0].input, { limit: 5 });
  p.child.stdin.end();
  assert.equal(await p.exited, 0);
  assert.ok((await app.waitClose()) === 1001 || app.closed, 'karta dostane konec spojení');
  onlyJsonRpc(p.lines);
  assert.doesNotMatch(p.stderr, /lyricon_list_songs|songs/, 'logy bez obsahu volání');
});

test('proces: bez LYRICON_MCP_TEST se pevný kód nepoužije', async () => {
  const port = await freePort();
  const p = spawnBridge(['--port', String(port)], { LYRICON_MCP_TEST_CODE: '135790' });
  await p.ready();
  const app = await fakeApp(port);
  assert.equal(app.helloReply.pairing, false, 'bez testovacího režimu žádný kód předem');
  const r = await p.callTool('lyricon_pair', {});
  p.child.stdin.end();
  await p.exited;
  // Náhodný kód se s pevným shoduje s pravděpodobností 1 : 1 000 000.
  assert.notEqual(codeFrom(r.content[0].text), '135790');
});

test('proces: --allow-origin null a vlastní adresa; neplatné volby = konec s kódem 2', async () => {
  const port = await freePort();
  // Druhý přepínač s U+2060 a nezlomitelnou mezerou, jak by se zkopíroval ze staré hlášky aplikace.
  const p = spawnBridge(['--port', String(port), '--allow-origin', 'null', '-\u2060-\u2060allow-\u2060origin=https://moje.example\u00a0']);
  await p.ready();
  for (const origin of ['null', 'https://moje.example']) {
    const r = await connect(port, { origin });
    assert.ok(r.ws, origin);
    r.ws.close();
  }
  assert.equal((await connect(port, { origin: 'https://jina.example' })).status, 403);
  p.child.stdin.end();
  assert.equal(await p.exited, 0);

  for (const args of [['--allow-origin', 'moje.example'], ['--port', '80'], ['--port'], ['--neznama']]) {
    const bad = spawnBridge(args);
    bad.child.stdin.end();
    assert.equal(await bad.exited, 2, args.join(' '));
    assert.match(bad.stderr, /Použití: lyricon-mcp/);
    assert.equal(bad.lines.length, 0, 'na stdout nic');
  }
});

test('proces: obsazený port u --port → nástroje vrací no_port, proces běží dál', async () => {
  const port = await freePort();
  const blocker = net.createServer().listen(port, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  try {
    const p = spawnBridge(['--port', String(port)]);
    await p.ready();
    const r = await p.callTool('lyricon_status', {});
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /kód chyby: no_port/);
    p.child.stdin.end();
    assert.equal(await p.exited, 0);
  } finally {
    blocker.close();
  }
});

test('MCP: neznámá verze protokolu → nejnovější podporovaná; notifikace a odpovědi klienta bez odpovědi', async () => {
  const s = createServer({ tools: [], info: { name: 'x', version: '1' }, callTool: async () => ({ text: 'ok' }) });
  assert.equal((await s.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).result.protocolVersion, PROTOCOL_VERSIONS[0]);
  assert.equal(await s.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } }), null);
  assert.equal(await s.handle({ jsonrpc: '2.0', id: 5, result: {} }), null);
  assert.equal((await s.handle({ id: 1, method: 'ping' })).error.code, -32600);
  assert.equal((await s.handle([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).error.code, -32600);
  const failing = createServer({ tools: [], info: { name: 'x', version: '1' }, callTool: async () => { throw new Error('x'); } });
  assert.equal((await failing.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'a' } })).error.code, -32603);
});

test('MCP: id typu objekt / pole / boolean = Invalid Request (ne notifikace)', async () => {
  const s = createServer({ tools: [], info: { name: 'x', version: '1' }, callTool: async () => ({ text: 'ok' }) });
  for (const id of [{ a: 1 }, [1], true]) {
    const r = await s.handle({ jsonrpc: '2.0', id, method: 'ping' });
    assert.equal(r.error.code, -32600, JSON.stringify(id));
    assert.equal(r.id, null, 'neplatné id se nevrací');
  }
  assert.equal((await s.handle({ id: { x: 1 }, method: 'ping' })).id, null);
});

test('MCP: notifications/cancelled zruší běžící tools/call (signal), odpověď se už nepošle', async () => {
  /** @type {AbortSignal | undefined} */
  let seen;
  const s = createServer({
    tools: [],
    info: { name: 'x', version: '1' },
    callTool: (name, args, signal) => new Promise((resolve) => {
      seen = signal;
      signal.addEventListener('abort', () => resolve({ text: 'zrušeno', isError: true }));
    }),
  });
  const pending = s.handle({ jsonrpc: '2.0', id: 'a7', method: 'tools/call', params: { name: 'lyricon_delete_song' } });
  await new Promise((r) => setImmediate(r));
  assert.ok(seen && !seen.aborted);
  // Jiné id (číslo vs. řetězec) nic nezruší.
  assert.equal(await s.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } }), null);
  assert.ok(!seen.aborted);
  assert.equal(await s.handle({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'a7', reason: 'timeout' } }), null);
  assert.ok(seen.aborted);
  assert.equal(await pending, null, 'na zrušený požadavek se neodpovídá');
});
