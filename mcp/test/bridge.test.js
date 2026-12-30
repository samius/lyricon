// Most v procesu testu (tech v1.2 kap. 5.2): Origin/Host, párování, resume, jedna karta,
// timeouty, omezení rychlosti, toolsHash, porty. Falešná aplikace = WebSocket klient.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createRequire } from 'node:module';
import { startBridge, connect, fakeApp, codeFrom, freePort, sleep, TOOLS_HASH } from './helpers.js';
import { cleanArg, clientName, originAllowed, normalizeOrigin, hostAllowed, printable, CLOSE, PROTOCOL, createBridge, LIMITS } from '../bridge.js';

/** Hodiny pro testy: posun přes clock.t. */
function clock() {
  const c = { t: 1_000_000, now: () => c.t };
  return c;
}

/** Most + spárovaná karta. */
async function paired(opts = {}, appOpts = {}) {
  const env = await startBridge(opts);
  const pair = await env.bridge.callTool('lyricon_pair', {});
  const app = await fakeApp(env.port, appOpts);
  const res = await app.pair(codeFrom(pair.text));
  assert.equal(res.type, 'paired');
  return { ...env, app, key: res.key, res };
}

// --- Origin a Host -------------------------------------------------------------------------

test('Origin: výchozí seznam, localhost a 127.0.0.1 s portem; null jen s volbou', () => {
  for (const o of ['https://app.lyricon.cz', 'http://localhost:8000', 'http://127.0.0.1:47000', 'http://localhost']) {
    assert.ok(originAllowed(o), o);
  }
  for (const o of [undefined, '', 'null', 'https://evil.example', 'http://lyricon.cz', 'https://app.lyricon.cz.evil.example', 'https://app.lyricon.cz/', 'https://lyricon.cz', 'https://lyricon.samius.cz', 'https://localhost:8000', 'http://127.0.0.2:80', 'http://localhost.evil.example', 'https://www.lyricon.cz']) {
    assert.ok(!originAllowed(o), String(o));
  }
  assert.ok(originAllowed('null', ['null']));
  assert.ok(originAllowed('https://moje.example', ['https://moje.example']));
  assert.equal(normalizeOrigin('https://Moje.Example/'), 'https://moje.example');
  assert.equal(normalizeOrigin('null'), 'null');
  for (const bad of ['moje.example', 'ftp://x.example', 'https://x.example/cesta', 'https://u:p@x.example', 'https://x.example?a=1']) assert.equal(normalizeOrigin(bad), null, bad);
  assert.ok(hostAllowed('127.0.0.1:47815', 47815));
  for (const h of ['localhost:47815', '127.0.0.1', '127.0.0.1:47816', 'evil.example:47815', undefined]) assert.ok(!hostAllowed(h, 47815), String(h));
});

test('spojení: cizí Origin, chybějící Origin, null, cizí Host a jiná cesta odmítnuty před první zprávou (403)', async (t) => {
  const { bridge, port, logs } = await startBridge();
  t.after(() => bridge.close());
  for (const origin of ['https://app.lyricon.cz', 'http://localhost:8000', 'http://127.0.0.1:9']) {
    const r = await connect(port, { origin });
    assert.ok(r.ws, origin);
    r.ws.close();
  }
  for (const o of [{ origin: 'https://evil.example' }, { origin: null }, { origin: 'null' }, { host: 'localhost:' + port }, { host: 'evil.example:' + port }, { path: '/jinam' }]) {
    const r = await connect(port, o);
    assert.equal(r.status, 403, JSON.stringify(o));
  }
  assert.ok(logs.some((l) => /odmítnuto spojení: Origin https:\/\/evil\.example/.test(l)));
  // Obyčejný HTTP požadavek → 404 bez těla.
  const res = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/' }, resolve));
  let body = '';
  for await (const c of res) body += c;
  assert.equal(res.statusCode, 404);
  assert.equal(body, '');
});

test('--allow-origin: null (file://) a vlastní adresa', async (t) => {
  const { bridge, port } = await startBridge({ allowOrigins: ['null', 'https://moje.example/'] });
  t.after(() => bridge.close());
  for (const origin of ['null', 'https://moje.example', 'https://app.lyricon.cz']) {
    const r = await connect(port, { origin });
    assert.ok(r.ws, origin);
    r.ws.close();
  }
  assert.equal((await connect(port, { origin: 'https://jina.example' })).status, 403);
});

test('most poslouchá jen na 127.0.0.1', async (t) => {
  const { bridge, port } = await startBridge();
  t.after(() => bridge.close());
  const ok = await new Promise((resolve) => {
    const s = net.connect({ host: '::1', port }, () => (s.destroy(), resolve(true)));
    s.on('error', () => resolve(false));
  });
  assert.equal(ok, false, 'na ::1 nesmí poslouchat');
});

// --- protokol --------------------------------------------------------------------------------

test('hello: odpověď mostu; jiná verze protokolu a zpráva před hello = konec', async (t) => {
  const { bridge, port } = await startBridge();
  t.after(() => bridge.close());
  bridge.setClient({ name: 'claude-ai', version: '1' });
  const app = await fakeApp(port);
  assert.deepEqual(app.helloReply, { type: 'hello', bridge: 'lyricon-mcp', version: '0.0.0-test', protocol: PROTOCOL, client: 'Claude Desktop', pairing: false, toolsMatch: true });
  app.send({ type: 'ping' });
  assert.equal((await app.next()).type, 'pong');
  await app.close();

  const old = await fakeApp(port, { protocol: 999, hello: true });
  assert.deepEqual(old.helloReply, { type: 'error', code: 'protocol', protocol: PROTOCOL });
  assert.equal(await old.waitClose(), CLOSE.protocol);

  const rude = await fakeApp(port, { hello: false });
  rude.send({ type: 'pair', code: '123456' });
  assert.equal(await rude.waitClose(), CLOSE.policy);

  const junk = await fakeApp(port, { hello: false });
  junk.ws.send('není JSON');
  assert.equal(await junk.waitClose(), CLOSE.policy);
});

test('jméno klienta z clientInfo', () => {
  assert.equal(clientName({ name: 'claude-code' }), 'Claude Code');
  assert.equal(clientName({ name: 'claude-ai' }), 'Claude Desktop');
  assert.equal(clientName({ name: 'cursor', title: 'Cursor' }), 'Cursor');
  assert.equal(clientName({ name: 'x\u0007y'.repeat(30) }).length, 40);
  assert.equal(clientName(undefined), 'AI');
  assert.equal(clientName({ name: ' \n' }), 'AI');
});

// --- nespárováno a párování ----------------------------------------------------------------

test('nespárováno: nástroj vrátí not_paired s kódem, status pokyny, lyricon_pair tentýž kód', async (t) => {
  const { bridge } = await startBridge();
  t.after(() => bridge.close());
  const r = await bridge.callTool('lyricon_list_songs', {});
  assert.equal(r.isError, true);
  assert.match(r.text, /^Lyricon není připojený\./);
  assert.match(r.text, /\*\*Kód pro Lyricon: \d{3} \d{3}\*\* \(platí 5 minut\)\. Otevři Lyricon v prohlížeči, dole v knihovně klikni na \*\*✦ Připojit AI\*\* a kód tam napiš\./);
  assert.match(r.text, /\(kód chyby: not_paired\)$/);
  const code = codeFrom(r.text);

  const st = await bridge.callTool('lyricon_status', {});
  assert.ok(!st.isError);
  const data = JSON.parse(st.text);
  assert.equal(data.paired, false);
  assert.equal(codeFrom(data.message), code);

  const p = await bridge.callTool('lyricon_pair', {});
  assert.ok(!p.isError);
  assert.equal(codeFrom(p.text), code, 'jeden platný kód na most');
  assert.match(p.text, /Řekni uživateli přesně text výše/);
});

test('párování: správný kód → klíč relace, volání jdou do karty a zpět', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  assert.match(env.key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(env.res.toolsMatch, true);
  assert.equal(env.res.client, 'AI');
  env.app.onCall = (msg) => ({ ok: true, data: { songs: [{ id: 'abc123', title: 'Noční vlak' }], got: msg.input } });
  const r = await env.bridge.callTool('lyricon_list_songs', { query: 'vlak' });
  assert.ok(!r.isError, r.text);
  assert.deepEqual(JSON.parse(r.text), { songs: [{ id: 'abc123', title: 'Noční vlak' }], got: { query: 'vlak' } });
  assert.deepEqual(env.app.calls.map((c) => [c.name, c.input]), [['lyricon_list_songs', { query: 'vlak' }]]);
  // Chyba z aplikace jde AI s kódem.
  env.app.onCall = () => ({ ok: false, error: { code: 'stale', message: 'Uživatel píseň mezitím upravil.' } });
  const e = await env.bridge.callTool('lyricon_edit_song', { id: 'abc123', baseHash: 'x', ops: [] });
  assert.equal(e.isError, true);
  assert.equal(e.text, 'Uživatel píseň mezitím upravil.\n(kód chyby: stale)');
  // Kód je jednorázový.
  const other = await fakeApp(env.port);
  assert.equal(other.helloReply.pairing, false);
  const again = await other.pair(codeFrom((await env.bridge.callTool('lyricon_pair', {})).text).replace(/./, (d) => String((+d + 1) % 10)));
  assert.equal(again.type, 'pair_failed');
});

test('kód: mezery a pomlčky se ignorují; 5 chybných pokusů = kód neplatí ani správný', async (t) => {
  const { bridge, port } = await startBridge();
  t.after(() => bridge.close());
  const code = codeFrom((await bridge.callTool('lyricon_pair', {})).text);
  const wrong = code === '000000' ? '111111' : '000000';
  const app = await fakeApp(port);
  assert.equal(app.helloReply.pairing, true);
  for (let left = 4; left >= 1; left--) assert.deepEqual(await app.pair(wrong), { type: 'pair_failed', reason: 'wrong', attemptsLeft: left });
  assert.deepEqual(await app.pair('12'), { type: 'pair_failed', reason: 'expired', attemptsLeft: 0 }, 'pátý chybný (i nesmyslný) pokus');
  assert.deepEqual(await app.pair(code), { type: 'pair_failed', reason: 'expired', attemptsLeft: 0 });
  // Nový kód přes lyricon_pair, zadaný s mezerou.
  const code2 = codeFrom((await bridge.callTool('lyricon_pair', {})).text);
  const ok = await app.pair(code2.slice(0, 3) + ' ' + code2.slice(3));
  assert.equal(ok.type, 'paired');
});

test('kód vyprší za 5 minut; s méně než minutou platnosti dá lyricon_pair nový', async (t) => {
  const c = clock();
  const { bridge, port } = await startBridge({ now: c.now });
  t.after(() => bridge.close());
  const first = await bridge.callTool('lyricon_pair', {});
  const code = codeFrom(first.text);
  c.t += 3.5 * 60_000;
  const reused = await bridge.callTool('lyricon_pair', {});
  assert.equal(codeFrom(reused.text), code);
  assert.match(reused.text, /platí ještě 1 minutu/);
  c.t += 40_000; // zbývá < 1 min
  const fresh = await bridge.callTool('lyricon_pair', {});
  const code2 = codeFrom(fresh.text);
  assert.match(fresh.text, /platí 5 minut/);
  const app = await fakeApp(port);
  if (code2 !== code) assert.deepEqual(await app.pair(code), { type: 'pair_failed', reason: 'wrong', attemptsLeft: 4 });
  c.t += 5 * 60_000;
  assert.deepEqual(await app.pair(code2), { type: 'pair_failed', reason: 'expired', attemptsLeft: 0 });
  assert.equal(bridge.state().paired, false);
});

test('pevný kód jen přes volbu fixedCode (e2e)', async (t) => {
  const { bridge } = await startBridge({ fixedCode: '424242' });
  t.after(() => bridge.close());
  assert.equal(codeFrom((await bridge.callTool('lyricon_pair', {})).text), '424242');
});

test('lyricon_pair ve spárovaném stavu: „Připojeno k Lyriconu (karta s knihovnou N písní)“ + kód pro jinou kartu', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  env.app.onCall = (msg) => (msg.name === 'lyricon_status' ? { ok: true, data: { songs: 14 } } : undefined);
  const r = await env.bridge.callTool('lyricon_pair', {});
  assert.match(r.text, /^Připojeno k Lyriconu \(karta s knihovnou 14 písní\)\. Můžu pokračovat\. Kdyby uživatel chtěl AI připojit v jiné kartě Lyriconu, kód je \d{3} \d{3}\.$/);
  env.app.onCall = () => ({ ok: true, data: { songs: 1 } });
  assert.match((await env.bridge.callTool('lyricon_pair', {})).text, /knihovnou 1 písně\)/);
});

// --- resume, jedna karta, odpojení -----------------------------------------------------------

test('resume: obnovená karta se připojí klíčem bez kódu; špatný klíč 3× = konec', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  await env.app.close();
  await sleep(20);
  assert.deepEqual(env.bridge.state().connected, false);
  const r = await env.bridge.callTool('lyricon_get_song', { id: 'abc123' });
  assert.match(r.text, /^Lyricon není otevřený/);
  assert.match(r.text, /kód chyby: app_closed/);

  const reloaded = await fakeApp(env.port);
  reloaded.send({ type: 'resume', key: env.key });
  const res = await reloaded.next();
  assert.equal(res.type, 'paired');
  assert.equal(res.key, env.key);
  const ok = await env.bridge.callTool('lyricon_get_song', { id: 'abc123' });
  assert.ok(!ok.isError, ok.text);

  const stranger = await fakeApp(env.port);
  for (let i = 0; i < 3; i++) {
    stranger.send({ type: 'resume', key: 'x'.repeat(43) });
    assert.equal((await stranger.next()).type, 'resume_failed');
  }
  assert.equal(await stranger.waitClose(), CLOSE.policy);
  assert.equal(env.bridge.state().connected, true, 'cizí pokusy spárovanou kartu neodpojí');
});

test('jedna karta: spárování z druhé karty odpojí první (replaced), starý klíč neplatí', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  const second = await fakeApp(env.port);
  env.app.onCall = () => ({ ok: true, data: { songs: 2 } });
  const res = await second.pair(codeFrom((await env.bridge.callTool('lyricon_pair', {})).text));
  assert.equal(res.type, 'paired');
  assert.notEqual(res.key, env.key);
  env.app.calls.length = 0; // lyricon_status kvůli počtu písní v lyricon_pair
  assert.equal((await env.app.next('replaced')).type, 'replaced');
  assert.equal(await env.app.waitClose(), CLOSE.replaced);
  await env.bridge.callTool('lyricon_list_songs', {});
  assert.deepEqual(env.app.calls.map((c) => c.name), [], 'stará karta nic nedostane');
  assert.deepEqual(second.calls.map((c) => c.name), ['lyricon_list_songs']);
  const third = await fakeApp(env.port);
  third.send({ type: 'resume', key: env.key });
  assert.equal((await third.next()).type, 'resume_failed');
});

test('odpojení z aplikace (unpair): klíč zapomenut, nástroje vrací not_paired', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  env.app.send({ type: 'unpair' });
  assert.equal(await env.app.waitClose(), CLOSE.normal);
  const r = await env.bridge.callTool('lyricon_list_songs', {});
  assert.match(r.text, /^Lyricon není připojený/);
  const back = await fakeApp(env.port);
  back.send({ type: 'resume', key: env.key });
  assert.equal((await back.next()).type, 'resume_failed');
});

test('zavření karty během volání → app_closed „nevím, jestli se změna provedla“', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  env.app.onCall = () => {
    env.app.ws.close();
    return undefined;
  };
  const r = await env.bridge.callTool('lyricon_edit_song', { id: 'abc123', baseHash: 'h', ops: [] });
  assert.equal(r.isError, true);
  assert.match(r.text, /^Spojení s Lyriconem spadlo během volání\. Nevím, jestli se změna provedla/);
  assert.match(r.text, /kód chyby: app_closed/);
});

// --- timeouty, limity, chybné odpovědi ---------------------------------------------------------

test('timeout: aplikace neodpoví → timeout (zápis: načti znovu), karta dostane cancel, pozdní odpověď se zahodí', async (t) => {
  const env = await paired({ limits: { callTimeoutMs: 80, confirmTimeoutMs: 250 } });
  t.after(() => env.bridge.close());
  let late = null;
  env.app.onCall = (msg) => {
    late = msg;
    return undefined;
  };
  const t0 = Date.now();
  const w = await env.bridge.callTool('lyricon_edit_song', { id: 'abc123', baseHash: 'h', ops: [] });
  assert.ok(Date.now() - t0 < 240);
  assert.match(w.text, /^Lyricon neodpověděl do 15 s\. Nevím, jestli se změna provedla/);
  assert.match(w.text, /kód chyby: timeout/);
  assert.deepEqual(await env.app.next('cancel'), { type: 'cancel', id: late.id });
  env.app.send({ type: 'result', id: late.id, ok: true, data: { pozde: true } });
  const rd = await env.bridge.callTool('lyricon_get_song', { id: 'abc123' });
  assert.match(rd.text, /^Lyricon neodpověděl do 15 s\. Zkus to znovu/);
  // Smazání čeká na potvrzení déle.
  const t1 = Date.now();
  const d = await env.bridge.callTool('lyricon_delete_song', { id: 'abc123', baseHash: 'h' });
  assert.ok(Date.now() - t1 >= 240, 'smazání má delší timeout');
  assert.match(d.text, /^Uživatel smazání v Lyriconu nepotvrdil, píseň zůstala\./);
  assert.equal(env.bridge.state().pending, 0);
});

test('omezení: nejvýš N zápisů za okno (čtení dál), souběžná volání', async (t) => {
  const c = clock();
  const env = await paired({ now: c.now, limits: { writesPerWindow: 3, callsPerWindow: 6, maxPending: 2 } });
  t.after(() => env.bridge.close());
  for (let i = 0; i < 3; i++) assert.ok(!(await env.bridge.callTool('lyricon_create_song', { title: 'P' + i, text: 'a' })).isError);
  const limited = await env.bridge.callTool('lyricon_create_song', { title: 'P4', text: 'a' });
  assert.match(limited.text, /^Příliš mnoho volání naráz/);
  assert.match(limited.text, /kód chyby: rate_limited/);
  assert.ok(!(await env.bridge.callTool('lyricon_list_songs', {})).isError, 'čtení jde dál');
  c.t += 10_001;
  assert.ok(!(await env.bridge.callTool('lyricon_create_song', { title: 'P5', text: 'a' })).isError);
  // Souběžná volání nad maxPending.
  const hold = [];
  env.app.onCall = () => new Promise((r) => hold.push(() => r({ ok: true, data: {} })));
  const a = env.bridge.callTool('lyricon_get_song', { id: 'a1b2c3' });
  const b = env.bridge.callTool('lyricon_get_song', { id: 'a1b2c3' });
  const third = await env.bridge.callTool('lyricon_get_song', { id: 'a1b2c3' });
  assert.match(third.text, /rate_limited/);
  while (hold.length < 2) await sleep(5);
  hold.forEach((f) => f());
  assert.ok(!(await a).isError);
  assert.ok(!(await b).isError);
});

test('neplatná odpověď aplikace, neznámý nástroj, argumenty ne-objekt, příliš velký výsledek', async (t) => {
  const env = await paired({ limits: { maxResult: 1000 } });
  t.after(() => env.bridge.close());
  env.app.onCall = () => ({ ok: true, data: [1, 2] });
  assert.match((await env.bridge.callTool('lyricon_list_songs', {})).text, /kód chyby: app_error/);
  env.app.onCall = () => ({ ok: false, error: { code: 1 } });
  assert.match((await env.bridge.callTool('lyricon_list_songs', {})).text, /kód chyby: app_error/);
  env.app.onCall = () => ({ ok: true, data: { x: 'a'.repeat(2000) } });
  assert.match((await env.bridge.callTool('lyricon_list_songs', {})).text, /kód chyby: too_big/);
  assert.equal((await env.bridge.callTool('lyricon_hack', {})).text, 'Neznámý nástroj lyricon_hack.\n(kód chyby: invalid)');
  assert.match((await env.bridge.callTool('lyricon_list_songs', [1])).text, /argumenty musí být objekt/);
  assert.match((await env.bridge.callTool('lyricon_list_songs', 'x')).text, /kód chyby: invalid/);
  assert.equal(env.app.calls.length, 3);
});

test('toolsHash: shoda bez varování; jiná verze nástrojů → toolsMatch false a varování v lyricon_status', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  env.bridge.setClient({ name: 'claude-code' });
  env.app.onCall = () => ({ ok: true, data: { version: '1.2', songs: 3 } });
  const st = JSON.parse((await env.bridge.callTool('lyricon_status', {})).text);
  assert.deepEqual(st, { paired: true, connected: true, version: '1.2', songs: 3, bridge: { version: '0.0.0-test', client: 'Claude Code' } });

  const old = await fakeApp(env.port, { toolsHash: 'jina' });
  assert.equal(old.helloReply.toolsMatch, false);
  const res = await old.pair(codeFrom((await env.bridge.callTool('lyricon_pair', {})).text));
  assert.equal(res.toolsMatch, false);
  old.onCall = () => ({ ok: true, data: { songs: 3 } });
  const st2 = JSON.parse((await env.bridge.callTool('lyricon_status', {})).text);
  assert.equal(st2.warning, 'Verze lyricon-mcp a otevřené aplikace Lyricon se liší. Některé nástroje nemusí fungovat; když úprava písně nejde, řekni uživateli, ať ji udělá přímo v aplikaci Lyricon. Nevyzývej ho k aktualizaci lyricon-mcp, novější verze zatím není.');
  // Novější most nemusí existovat: model uživatele k aktualizaci nevyzve, varování mu to výslovně zakazuje.
  assert.ok(st2.warning.endsWith(' Nevyzývej ho k aktualizaci lyricon-mcp, novější verze zatím není.'));
  assert.doesNotMatch(st2.warning, /aktualizuj|přeinstaluj|nainstaluj/i);
  assert.notEqual(TOOLS_HASH, 'jina');
});

// --- porty ------------------------------------------------------------------------------------

test('porty: obsazený → další; všechny obsazené → nástroje vrací no_port', async (t) => {
  const busy = await freePort();
  const free = await freePort();
  const blocker = net.createServer().listen(busy, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  t.after(() => blocker.close());
  const logs = [];
  const b = createBridge({ tools: [{ name: 'lyricon_pair' }], toolsHash: '', version: 't', ports: [busy, free], log: (m) => logs.push(m) });
  assert.equal(await b.listen(), free);
  assert.ok(logs.includes('port ' + busy + ' je obsazený'));
  const b2 = createBridge({ tools: [{ name: 'lyricon_pair' }], toolsHash: '', version: 't', ports: [busy, free] });
  assert.equal(await b2.listen(), null);
  assert.match((await b2.callTool('lyricon_pair', {})).text, /kód chyby: no_port/);
  await b.close();
  await b2.close();
  // Po zavření je port volný.
  const again = net.createServer().listen(free, '127.0.0.1');
  await new Promise((r, j) => (again.once('listening', r), again.once('error', j)));
  again.close();
});

test('nespárovaná spojení: nečinné se zavřou, nejvýš N naráz', async (t) => {
  const { bridge, port } = await startBridge({ limits: { unpairedIdleMs: 100, maxUnpaired: 2 } });
  t.after(() => bridge.close());
  const a = await fakeApp(port);
  const b = await fakeApp(port, { hello: false });
  const c = await connect(port);
  const code = await new Promise((resolve) => c.ws.once('close', resolve));
  assert.equal(code, CLOSE.tooMany);
  assert.equal(await a.waitClose(), CLOSE.idle);
  assert.equal(await b.waitClose(), CLOSE.idle);
});

// --- celý řetězec se skutečnými akcemi ------------------------------------------------------

test('integrace: falešná aplikace se skutečnými LC.actions nad paměťovým úložištěm', async (t) => {
  const require = createRequire(import.meta.url);
  const LC = require('../../test/load.js');
  const map = new Map();
  const storage = {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const HREF = 'http://127.0.0.1:8000/index.html';
  const store = LC.store.createStore({ storage, getHref: () => HREF + '#x', replaceUrl: () => {}, debounceMs: 0 });
  const ctx = { store, confirm: async () => 'no' };
  const env = await paired({}, { onCall: (msg) => LC.actions.call(ctx, msg.name, msg.input) });
  t.after(() => env.bridge.close());
  const created = await env.bridge.callTool('lyricon_create_song', { title: 'Kopec', text: 'Na kopci stojí strom\nvítr ho ohýbá\n\nRefrén:\nhou hou' });
  assert.ok(!created.isError, created.text);
  const { id, hash } = JSON.parse(created.text);
  const got = JSON.parse((await env.bridge.callTool('lyricon_get_song', { id, format: 'structure' })).text);
  assert.equal(got.hash, hash);
  const del = await env.bridge.callTool('lyricon_delete_song', { id, baseHash: hash });
  assert.equal(del.isError, true);
  assert.match(del.text, /kód chyby: declined/);
  const bad = await env.bridge.callTool('lyricon_edit_song', { id, baseHash: 'stary', ops: [{ type: 'setTitle', t: 'X' }] });
  assert.match(bad.text, /kód chyby: stale/);
  const list = JSON.parse((await env.bridge.callTool('lyricon_list_songs', {})).text);
  assert.equal(list.songs.length, 1);
});

test('integrace: most propustí přízvuková pole st, lg, sy (píseň i varianta) beze ztráty (create, read, edit)', async (t) => {
  // Most data písní nečte, takže nová volitelná pole (docs/url-format.md kap. 2b) projdou i bez nové verze mostu.
  const require = createRequire(import.meta.url);
  const LC = require('../../test/load.js');
  const map = new Map();
  const storage = {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const HREF = 'http://127.0.0.1:8000/index.html';
  const store = LC.store.createStore({ storage, getHref: () => HREF + '#x', replaceUrl: () => {}, debounceMs: 0 });
  const ctx = { store, confirm: async () => 'no' };
  const env = await paired({}, { onCall: (msg) => LC.actions.call(ctx, msg.name, msg.input) });
  t.after(() => env.bridge.close());
  const load = async (id) => (await LC.codec.decode(storage.getItem('lyricon:song:' + id))).song;
  // create přes most, pak režim důrazu, jazyk a ruční počet v aplikaci
  const created = await env.bridge.callTool('lyricon_create_song', { title: 'Kopec', text: 'Na KOpci stojí +Eva\nvítr ho ohýbá' });
  assert.ok(!created.isError, created.text);
  const { id } = JSON.parse(created.text);
  let song = await load(id);
  const vid = song.r[song.p[0].r[0]].m;
  for (const op of [{ type: 'setStressMode', on: true }, { type: 'setSyllableMode', on: true }, { type: 'setLanguage', lg: 'sk' }, { type: 'setSyllables', variant: vid, n: 6 }]) {
    song = LC.ops.apply(song, op, { now: 1 }).song;
  }
  assert.equal(await store.replace(song, storage.getItem('lyricon:song:' + id)), 'ok');
  // read přes most: text se značením beze změny, hash ze stejné písně
  const got = JSON.parse((await env.bridge.callTool('lyricon_get_song', { id, format: 'structure' })).text);
  assert.equal(got.hash, await LC.sync.contentHash(song));
  assert.equal(got.parts[0].lines[0].variants[0].text, 'Na KOpci stojí +Eva');
  // edit přes most: pole zůstanou (i neznámé pole z novější verze)
  const edited = await env.bridge.callTool('lyricon_edit_song', { id, baseHash: got.hash, ops: [{ type: 'insertLine', part: song.p[0].i, index: 2, text: 'a zpívá' }] });
  assert.ok(!edited.isError, edited.text);
  const after = await load(id);
  assert.equal(after.st, 1);
  assert.equal(after.sy, 1);
  assert.equal(after.lg, 'sk');
  assert.deepEqual(after.a[vid].sy, song.a[vid].sy);
  assert.equal(LC.stress.manualCount(after.a[vid], true), 6);
  assert.equal(after.a[vid].x, 'Na KOpci stojí +Eva');
});

test('zrušení klientem (notifications/cancelled → signal): aplikace dostane cancel, pozdní odpověď se zahodí', async (t) => {
  const env = await paired();
  t.after(() => env.bridge.close());
  let call = null;
  env.app.onCall = (msg) => {
    call = msg;
    return undefined;
  };
  const ac = new AbortController();
  const p = env.bridge.callTool('lyricon_delete_song', { id: 'abc123', baseHash: 'h' }, ac.signal);
  while (!call) await sleep(5);
  ac.abort();
  const r = await p;
  assert.equal(r.isError, true);
  assert.match(r.text, /kód chyby: cancelled/);
  assert.deepEqual(await env.app.next('cancel'), { type: 'cancel', id: call.id });
  env.app.send({ type: 'result', id: call.id, ok: true, data: { deleted: true } });
  assert.equal(env.bridge.state().pending, 0);
  // Už zrušený signal: do aplikace nic nejde.
  const before = env.app.calls.length;
  const r2 = await env.bridge.callTool('lyricon_get_song', { id: 'abc123' }, AbortSignal.abort());
  assert.match(r2.text, /kód chyby: cancelled/);
  assert.equal(env.app.calls.length, before);
});

test('timeout smazání je pod 60 s (výchozí limit klientů MCP) a delší než dialog v aplikaci (45 s)', () => {
  assert.ok(LIMITS.confirmTimeoutMs < 60_000);
  assert.ok(LIMITS.confirmTimeoutMs > 45_000);
});

test('log: Origin bez řídicích znaků', () => {
  assert.equal(printable('https://a\r\nfalešný řádek\u0007\u2028'), 'https://a??falešný řádek??');
});

test('aplikace a most se shodnou: porty, verze protokolu, dialog smazání kratší než timeout mostu', async () => {
  const req = createRequire(import.meta.url);
  const LCapp = req('../../test/load.js');
  const { PORTS } = await import('../bridge.js');
  assert.deepEqual(LCapp.aiconnect.PORTS, PORTS);
  assert.equal(LCapp.aiconnect.PROTOCOL, PROTOCOL);
  assert.ok(LCapp.aiconnect.CONFIRM_MS + 5_000 <= LIMITS.confirmTimeoutMs, 'aplikace odpoví timeoutem dřív, než most');
});

test('cleanArg: neviditelné znaky z argumentu pryč (přepínač zkopírovaný ze stránky)', () => {
  assert.equal(cleanArg('-\u2060-\u2060allow-\u2060origin'), '--allow-origin');
  assert.equal(cleanArg('\ufeff--port\u200b'), '--port');
  assert.equal(cleanArg('https://moje\u00ad.example\u00a0'), 'https://moje.example');
  assert.equal(cleanArg('\u200e--allow-origin=https://moje.example\u200f'), '--allow-origin=https://moje.example');
  assert.equal(cleanArg('https://písně.example'), 'https://písně.example');
  assert.equal(cleanArg('\u2060'), '');
});
