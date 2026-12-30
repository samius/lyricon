// Most lyricon-mcp (tech v1.2 kap. 2): WebSocket server jen na 127.0.0.1, kontrola Host a Origin,
// párování jednorázovým kódem, klíč relace, jedna spárovaná karta, předávání volání nástrojů do
// aplikace, timeouty a omezení rychlosti. Protokol most ↔ aplikace popisuje docs/mcp-protocol.md.
// Nic nepíše na stdout (patří MCP); logy jdou přes opts.log (stderr) a nikdy neobsahují text písní.
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

/** Verze protokolu most ↔ aplikace (docs/mcp-protocol.md). */
export const PROTOCOL = 1;
/** Porty, které most zkouší popořadě (CSP aplikace je má napevno, tech 3.2). */
export const PORTS = [47815, 47816, 47817, 47818, 47819];
/** Stránky, ze kterých se smí připojit, bez voleb (k tomu http://localhost:* a http://127.0.0.1:*). */
export const DEFAULT_ORIGINS = ['https://app.lyricon.cz'];
const HOST = '127.0.0.1';

export const LIMITS = {
  codeTtlMs: 5 * 60_000, // kód platí 5 min
  codeMinLeftMs: 60_000, // kratší zbytek platnosti = při dalším lyricon_pair nový kód
  codeAttempts: 5, // chybných pokusů na kód
  callTimeoutMs: 15_000, // odpověď aplikace
  // Nástroje, které čekají na potvrzení v aplikaci (smazání): pod 60 s, výchozím limitem volání
  // v TS SDK MCP a Claude Desktop. Dialog v aplikaci čeká 45 s (src/aiconnect.js CONFIRM_MS) a vrátí
  // timeout sám; most čeká o chvíli déle, aby odpověď aplikace stihl předat.
  confirmTimeoutMs: 55_000,
  windowMs: 10_000,
  writesPerWindow: 20, // zápisů za 10 s (tech 1.5)
  callsPerWindow: 100, // všech volání za 10 s
  maxPending: 8, // souběžných volání do aplikace
  maxPayload: 8 * 1024 * 1024,
  maxResult: 4 * 1024 * 1024, // nejdelší výsledek, který předáme AI (znaky JSON)
  unpairedIdleMs: 120_000, // nespárované spojení se zavře
  maxUnpaired: 8,
  heartbeatMs: 20_000,
  resumeFailures: 3,
};

/** Kódy zavření WebSocketu (docs/mcp-protocol.md). */
export const CLOSE = { normal: 1000, going: 1001, policy: 1008, tooMany: 1013, replaced: 4001, protocol: 4002, idle: 4003 };

/**
 * Argument příkazové řádky bez neviditelných znaků (formátovací znaky Unicode – U+2060 word joiner,
 * U+200B–U+200F, U+FEFF, měkký spojovník…) a bez bílých znaků na krajích (i nezlomitelná mezera).
 * Přepínač zkopírovaný z webu nebo z hlášky je pak pořád platný.
 * @param {string} s
 */
export function cleanArg(s) {
  return String(s).replace(/\p{Cf}/gu, '').replace(/^\s+|\s+$/g, '');
}

/**
 * Normalizuje hodnotu --allow-origin: 'null', nebo přesný původ http(s)://host[:port] bez cesty.
 * @param {string} s @returns {string | null}
 */
export function normalizeOrigin(s) {
  const v = String(s).trim().replace(/\/+$/, '');
  if (v === 'null') return 'null';
  let u;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || u.search || u.hash || (u.pathname && u.pathname !== '/')) return null;
  return u.origin;
}

/**
 * Smí se stránka s tímto Origin připojit? (tech 2.4)
 * @param {string | undefined} origin @param {string[]} extra normalizované --allow-origin
 */
export function originAllowed(origin, extra = []) {
  if (!origin) return false;
  if (origin === 'null') return extra.includes('null');
  let u;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.origin !== origin) return false;
  if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  return DEFAULT_ORIGINS.includes(origin) || extra.includes(origin);
}

/** Host musí být přesně 127.0.0.1:<port> (proti DNS rebindingu). @param {string | undefined} host @param {number} port */
export function hostAllowed(host, port) {
  return host === HOST + ':' + port;
}

/** Hezké jméno klienta z MCP clientInfo (UX 3.3). @param {any} info */
export function clientName(info) {
  const raw = info && typeof info.name === 'string' ? info.name : '';
  const known = { 'claude-code': 'Claude Code', 'claude-ai': 'Claude Desktop' };
  if (Object.prototype.hasOwnProperty.call(known, raw)) return known[/** @type {keyof typeof known} */ (raw)];
  const title = info && typeof info.title === 'string' ? info.title : raw;
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
  return clean || 'AI';
}

/** Text do logu bez řídicích znaků (Origin posílá prohlížeč, ale i cokoli jiného na portu). @param {string} s */
export function printable(s) {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '?');
}

/** @param {number} n */
function minutes(n) {
  if (n === 1) return '1 minutu';
  if (n >= 2 && n <= 4) return n + ' minuty';
  return n + ' minut';
}

/** „482913“ → „482 913“. @param {string} code */
export function spaced(code) {
  return code.slice(0, 3) + ' ' + code.slice(3);
}

/** Texty, které most vrací AI (UX MCP kap. 3.1 a 5). */
export const TEXT = {
  /** @param {string} code @param {number} ms */
  code: (code, ms) =>
    '**Kód pro Lyricon: ' + spaced(code) + '** (platí ' + (ms >= LIMITS.codeTtlMs - 1000 ? '5 minut' : 'ještě ' + minutes(Math.max(1, Math.floor(ms / 60_000)))) + '). ' +
    'Otevři Lyricon v prohlížeči, dole v knihovně klikni na **✦ Připojit AI** a kód tam napiš.',
  pairHint: 'Řekni uživateli přesně text výše. Až kód zadá, pokračuj v úkolu (lyricon_status ukáže, že je připojeno). Když kód nesedí nebo vypršel, zavolej lyricon_pair znovu.',
  /** @param {number | null} songs */
  paired: (songs) =>
    'Připojeno k Lyriconu' + (songs === null ? '' : ' (karta s knihovnou ' + songs + ' ' + (songs === 1 ? 'písně' : 'písní') + ')') + '. Můžu pokračovat.',
  /** @param {string} code */
  otherTab: (code) => 'Kdyby uživatel chtěl AI připojit v jiné kartě Lyriconu, kód je ' + spaced(code) + '.',
  notPaired: 'Lyricon není připojený. Řekni uživateli tento text a počkej, až kód zadá; pak nástroj zavolej znovu:',
  appClosed: 'Lyricon není otevřený (karta se zavřela nebo spadlo spojení). Po obnovení stránky se připojí sám; když ne, řekni uživateli tento text:',
  lostDuringCall: 'Spojení s Lyriconem spadlo během volání. Nevím, jestli se změna provedla: až bude Lyricon zase připojený, načti stav znovu (lyricon_get_song / lyricon_list_songs).',
  timeoutRead: 'Lyricon neodpověděl do 15 s. Zkus to znovu; když to trvá, ať uživatel zkontroluje, že je karta Lyriconu otevřená.',
  timeoutWrite: 'Lyricon neodpověděl do 15 s. Nevím, jestli se změna provedla: načti stav znovu (lyricon_get_song / lyricon_list_songs) a teprve pak to případně zkus znovu.',
  timeoutConfirm: 'Uživatel smazání v Lyriconu nepotvrdil, píseň zůstala.',
  cancelled: 'Volání bylo zrušeno; Lyricon dostal pokyn ho nedokončit. Když šlo o úpravu, načti stav znovu.',
  rateLimited: 'Příliš mnoho volání naráz (nejvýš 20 úprav za 10 s). Chvíli počkej a pokračuj; víc změn jedné písně dej do jednoho lyricon_edit_song.',
  noPort: 'lyricon-mcp nemohl na tomto počítači otevřít port pro spojení s Lyriconem (47815–47819 jsou obsazené). Řekni uživateli, ať zavře ostatní AI klienty, které používají lyricon-mcp, nebo restartuje Claude.',
  badResult: 'Lyricon vrátil neplatnou odpověď. Zkus to znovu; když to trvá, ať uživatel obnoví stránku Lyriconu.',
  tooBig: 'Výsledek je příliš velký na předání. Zkus menší dotaz (např. limit u lyricon_list_songs).',
  toolsMismatch: 'Verze lyricon-mcp a otevřené aplikace Lyricon se liší. Některé nástroje nemusí fungovat; když úprava písně nejde, řekni uživateli, ať ji udělá přímo v aplikaci Lyricon. Nevyzývej ho k aktualizaci lyricon-mcp, novější verze zatím není.',
  /** @param {string} name */
  unknownTool: (name) => 'Neznámý nástroj ' + name + '.',
  badArgs: 'Neplatný vstup: argumenty musí být objekt. Nic se nezměnilo.',
};

/**
 * @typedef {{ name: string, annotations?: { readOnlyHint?: boolean, destructiveHint?: boolean } }} ToolDef
 * @typedef {{ ok: true, data: any } | { ok: false, error: { code: string, message: string } }} CallResult
 * @typedef {{
 *   tools: ToolDef[],
 *   toolsHash: string,
 *   version: string,
 *   ports?: number[],
 *   allowOrigins?: string[],
 *   log?: (msg: string) => void,
 *   now?: () => number,
 *   fixedCode?: string,
 *   limits?: Partial<typeof LIMITS>,
 * }} BridgeOptions
 */

/** SHA-256 obsahu mcp/tools.json (hex) = toolsHash (docs/mcp-protocol.md). @param {string | Buffer} text */
export function hashTools(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** @param {string} a @param {string} b */
function sameSecret(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) {
    crypto.timingSafeEqual(y, y); // stejná práce i při jiné délce
    return false;
  }
  return crypto.timingSafeEqual(x, y);
}

/** @param {BridgeOptions} opts */
export function createBridge(opts) {
  const L = { ...LIMITS, ...(opts.limits || {}) };
  const now = opts.now || Date.now;
  const log = opts.log || (() => {});
  const extra = (opts.allowOrigins || []).map((o) => normalizeOrigin(o)).filter((o) => o !== null);
  const toolByName = new Map(opts.tools.map((t) => [t.name, t]));

  let client = 'AI';
  /** @type {number | null} */
  let port = null;
  /** @type {http.Server | null} */
  let server = null;
  const wss = new WebSocketServer({ noServer: true, maxPayload: L.maxPayload, clientTracking: true });

  /** @type {{ value: string, expires: number, attempts: number } | null} */
  let code = null;
  /** @type {{ key: string, conn: Conn | null, toolsMatch: boolean } | null} */
  let session = null;
  let seq = 0;
  /** @type {Map<number, { resolve: (r: CallResult) => void, timer: NodeJS.Timeout, conn: Conn }>} */
  const pending = new Map();
  /** @type {{ t: number, write: boolean }[]} */
  let recent = [];

  /**
   * @typedef {{ ws: import('ws').WebSocket, origin: string, state: 'new' | 'hello' | 'paired', alive: boolean,
   *   resumeFails: number, idle: NodeJS.Timeout | null, toolsHash: string, appVersion: string }} Conn
   */
  /** @type {Set<Conn>} */
  const conns = new Set();

  // --- kód --------------------------------------------------------------------------------

  function codeValid() {
    return !!code && now() < code.expires && code.attempts < L.codeAttempts;
  }

  /** Platný kód s dost dlouhou zbývající platností (jinak nový). Jeden platný kód na most. */
  function ensureCode() {
    if (!codeValid() || /** @type {NonNullable<typeof code>} */ (code).expires - now() < L.codeMinLeftMs) {
      const value = opts.fixedCode || String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      code = { value, expires: now() + L.codeTtlMs, attempts: 0 };
      log('nový kód pro párování (platí ' + Math.round(L.codeTtlMs / 60_000) + ' min)');
    }
    const c = /** @type {NonNullable<typeof code>} */ (code);
    return { value: c.value, left: c.expires - now() };
  }

  /** @param {unknown} input @returns {{ ok: true } | { ok: false, reason: 'wrong' | 'expired', attemptsLeft: number }} */
  function tryCode(input) {
    if (!codeValid()) {
      code = null;
      return { ok: false, reason: 'expired', attemptsLeft: 0 };
    }
    const c = /** @type {NonNullable<typeof code>} */ (code);
    const given = typeof input === 'string' ? input.replace(/[\s-]/g, '') : '';
    if (/^\d{6}$/.test(given) && sameSecret(given, c.value)) {
      code = null; // kód je jednorázový
      return { ok: true };
    }
    c.attempts++;
    const left = L.codeAttempts - c.attempts;
    if (left <= 0) {
      code = null;
      return { ok: false, reason: 'expired', attemptsLeft: 0 };
    }
    return { ok: false, reason: 'wrong', attemptsLeft: left };
  }

  // --- spojení s aplikací -----------------------------------------------------------------

  /** @param {Conn} conn @param {object} msg */
  function send(conn, msg) {
    if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(msg));
  }

  /** @param {Conn} conn @param {number} closeCode @param {string} [reason] */
  function drop(conn, closeCode, reason = '') {
    try {
      conn.ws.close(closeCode, reason);
    } catch {
      conn.ws.terminate();
    }
  }

  /** Ukončí čekající volání dané karty. @param {Conn} conn @param {CallResult} result */
  function failPending(conn, result) {
    for (const [id, p] of pending) {
      if (p.conn !== conn) continue;
      clearTimeout(p.timer);
      pending.delete(id);
      p.resolve(result);
    }
  }

  /** Spáruje kartu: starou spárovanou kartu odpojí (jedna karta na most, tech 2.5). @param {Conn} conn @param {string} key */
  function attach(conn, key) {
    const old = session && session.conn;
    if (old && old !== conn) {
      send(old, { type: 'replaced' });
      failPending(old, { ok: false, error: { code: 'app_closed', message: TEXT.lostDuringCall } });
      old.state = 'hello';
      drop(old, CLOSE.replaced, 'replaced');
    }
    const toolsMatch = conn.toolsHash === opts.toolsHash;
    session = { key, conn, toolsMatch };
    conn.state = 'paired';
    if (conn.idle) clearTimeout(conn.idle);
    conn.idle = null;
    send(conn, { type: 'paired', key, client, toolsMatch });
    log('karta připojena (' + conn.origin + ')' + (toolsMatch ? '' : ', jiná verze nástrojů'));
  }

  /** @param {Conn} conn @param {any} msg */
  function onMessage(conn, msg) {
    conn.alive = true;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return drop(conn, CLOSE.policy, 'bad message');
    if (msg.type === 'ping') return send(conn, { type: 'pong' });
    if (conn.state === 'new') {
      if (msg.type !== 'hello') return drop(conn, CLOSE.policy, 'hello first');
      if (msg.protocol !== PROTOCOL) {
        send(conn, { type: 'error', code: 'protocol', protocol: PROTOCOL });
        return drop(conn, CLOSE.protocol, 'protocol');
      }
      conn.state = 'hello';
      conn.toolsHash = typeof msg.toolsHash === 'string' ? msg.toolsHash : '';
      conn.appVersion = typeof msg.version === 'string' ? msg.version.slice(0, 40) : '';
      return send(conn, {
        type: 'hello',
        bridge: 'lyricon-mcp',
        version: opts.version,
        protocol: PROTOCOL,
        client,
        pairing: codeValid(),
        toolsMatch: conn.toolsHash === opts.toolsHash,
      });
    }
    switch (msg.type) {
      case 'pair': {
        const r = tryCode(msg.code);
        if (!r.ok) {
          log(r.reason === 'wrong' ? 'chybný kód (zbývá ' + r.attemptsLeft + ')' : 'kód neplatí');
          return send(conn, { type: 'pair_failed', reason: r.reason, attemptsLeft: r.attemptsLeft });
        }
        return attach(conn, crypto.randomBytes(32).toString('base64url'));
      }
      case 'resume': {
        if (session && typeof msg.key === 'string' && sameSecret(msg.key, session.key)) return attach(conn, session.key);
        send(conn, { type: 'resume_failed' });
        if (++conn.resumeFails >= L.resumeFailures) drop(conn, CLOSE.policy, 'resume');
        return;
      }
      case 'result': {
        if (conn.state !== 'paired' || !session || session.conn !== conn) return;
        const p = pending.get(msg.id);
        if (!p || p.conn !== conn) return; // pozdní odpověď po timeoutu
        clearTimeout(p.timer);
        pending.delete(msg.id);
        return p.resolve(checkResult(msg));
      }
      case 'unpair': {
        if (conn.state === 'paired' && session && session.conn === conn) {
          session = null;
          failPending(conn, { ok: false, error: { code: 'not_paired', message: TEXT.lostDuringCall } });
          log('uživatel AI odpojil');
        }
        conn.state = 'hello';
        return drop(conn, CLOSE.normal, 'unpaired');
      }
      default:
        return send(conn, { type: 'error', code: 'unknown_type' });
    }
  }

  /** Výsledek od aplikace → CallResult (cokoli jiného = chyba). @param {any} msg @returns {CallResult} */
  function checkResult(msg) {
    if (msg.ok === true && msg.data && typeof msg.data === 'object' && !Array.isArray(msg.data)) return { ok: true, data: msg.data };
    const e = msg.error;
    if (msg.ok === false && e && typeof e.code === 'string' && typeof e.message === 'string') {
      return { ok: false, error: { code: e.code.slice(0, 40), message: e.message.slice(0, 2000) } };
    }
    return { ok: false, error: { code: 'app_error', message: TEXT.badResult } };
  }

  /** @param {import('ws').WebSocket} ws @param {string} origin */
  function onConnection(ws, origin) {
    const unpaired = [...conns].filter((c) => c.state !== 'paired').length;
    /** @type {Conn} */
    const conn = { ws, origin, state: 'new', alive: true, resumeFails: 0, idle: null, toolsHash: '', appVersion: '' };
    if (unpaired >= L.maxUnpaired) {
      ws.close(CLOSE.tooMany, 'too many');
      return;
    }
    conns.add(conn);
    conn.idle = setTimeout(() => {
      if (conn.state !== 'paired') drop(conn, CLOSE.idle, 'idle');
    }, L.unpairedIdleMs);
    conn.idle.unref();
    ws.on('pong', () => {
      conn.alive = true;
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return drop(conn, CLOSE.policy, 'binary');
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return drop(conn, CLOSE.policy, 'bad json');
      }
      onMessage(conn, msg);
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      conns.delete(conn);
      if (conn.idle) clearTimeout(conn.idle);
      if (session && session.conn === conn) {
        session.conn = null; // klíč platí dál: obnovení stránky = resume
        failPending(conn, { ok: false, error: { code: 'app_closed', message: TEXT.lostDuringCall } });
        log('karta odpojena');
      }
    });
  }

  const heartbeat = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      try {
        c.ws.ping();
      } catch {
        /* zavírá se */
      }
    }
  }, L.heartbeatMs);
  heartbeat.unref();

  /** @param {http.IncomingMessage} req @param {import('node:stream').Duplex} socket @param {Buffer} head */
  function onUpgrade(req, socket, head) {
    const origin = req.headers.origin;
    const path = (req.url || '').split('?')[0];
    if (port === null || !hostAllowed(req.headers.host, port) || !originAllowed(origin, extra) || path !== '/') {
      log('odmítnuto spojení: ' + (!hostAllowed(req.headers.host, port || 0) ? 'Host' : path !== '/' ? 'cesta' : 'Origin ' + printable(String(origin || '(žádný)')).slice(0, 100)));
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, /** @type {string} */ (origin)));
  }

  /** @param {number} p @returns {Promise<http.Server | null>} */
  function tryListen(p) {
    return new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => {
        res.writeHead(404, { 'Content-Length': '0', Connection: 'close' });
        res.end();
      });
      s.on('upgrade', onUpgrade);
      s.once('error', (/** @type {NodeJS.ErrnoException} */ e) => (e.code === 'EADDRINUSE' || e.code === 'EACCES' ? resolve(null) : reject(e)));
      s.listen(p, HOST, () => resolve(s));
    });
  }

  /** Otevře první volný port z opts.ports. @returns {Promise<number | null>} */
  async function listen() {
    for (const p of opts.ports || PORTS) {
      const s = await tryListen(p);
      if (s) {
        server = s;
        const addr = s.address();
        port = addr && typeof addr === 'object' ? addr.port : p;
        log('čekám na Lyricon na ws://' + HOST + ':' + port);
        return port;
      }
      log('port ' + p + ' je obsazený');
    }
    log('žádný volný port (' + (opts.ports || PORTS).join(', ') + '), Lyricon se nepřipojí');
    return null;
  }

  // --- volání nástrojů ---------------------------------------------------------------------

  /** @param {boolean} write */
  function rateLimited(write) {
    const t = now();
    recent = recent.filter((r) => t - r.t < L.windowMs);
    if (recent.length >= L.callsPerWindow) return true;
    if (write && recent.filter((r) => r.write).length >= L.writesPerWindow) return true;
    recent.push({ t, write });
    return false;
  }

  /**
   * Předá volání spárované kartě a počká na výsledek. `signal` = klient volání zrušil
   * (notifications/cancelled): aplikace dostane cancel jako při timeoutu.
   * @param {string} name @param {object} input @param {AbortSignal} [signal] @returns {Promise<CallResult>}
   */
  function callApp(name, input, signal) {
    const tool = toolByName.get(name);
    const write = !(tool && tool.annotations && tool.annotations.readOnlyHint);
    const confirm = !!(tool && tool.annotations && tool.annotations.destructiveHint);
    const conn = session && session.conn;
    if (!conn) return Promise.resolve({ ok: false, error: { code: session ? 'app_closed' : 'not_paired', message: '' } });
    if (pending.size >= L.maxPending || rateLimited(write)) return Promise.resolve({ ok: false, error: { code: 'rate_limited', message: TEXT.rateLimited } });
    if (signal && signal.aborted) return Promise.resolve({ ok: false, error: { code: 'cancelled', message: TEXT.cancelled } });
    const id = ++seq;
    return new Promise((resolve) => {
      const ms = confirm ? L.confirmTimeoutMs : L.callTimeoutMs;
      /** @param {CallResult} r */
      const stop = (r) => {
        if (!pending.has(id)) return;
        clearTimeout(timer);
        pending.delete(id);
        if (signal) signal.removeEventListener('abort', onAbort);
        send(conn, { type: 'cancel', id });
        resolve(r);
      };
      const onAbort = () => {
        log('klient volání zrušil');
        stop({ ok: false, error: { code: 'cancelled', message: TEXT.cancelled } });
      };
      const timer = setTimeout(() => {
        stop({ ok: false, error: { code: 'timeout', message: confirm ? TEXT.timeoutConfirm : write ? TEXT.timeoutWrite : TEXT.timeoutRead } });
      }, ms);
      timer.unref();
      pending.set(id, {
        resolve: (r) => {
          if (signal) signal.removeEventListener('abort', onAbort);
          resolve(r);
        },
        timer,
        conn,
      });
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      send(conn, { type: 'call', id, name, input });
    });
  }

  /** Text s kódem pro AI (nespárováno / zavřená karta). */
  function codeText() {
    const c = ensureCode();
    return { code: c.value, text: TEXT.code(c.value, c.left) };
  }

  /** @param {CallResult} r @returns {{ text: string, isError?: boolean }} */
  function format(r) {
    if (r.ok) {
      const text = JSON.stringify(r.data);
      return text.length > L.maxResult ? { text: TEXT.tooBig + '\n(kód chyby: too_big)', isError: true } : { text };
    }
    return { text: r.error.message + '\n(kód chyby: ' + r.error.code + ')', isError: true };
  }

  /** lyricon_pair (tech 2.3, UX 3.1): řeší most sám. */
  async function pair() {
    if (session && session.conn) {
      const st = await callApp('lyricon_status', {});
      const songs = st.ok && typeof st.data.songs === 'number' ? st.data.songs : null;
      return { text: TEXT.paired(songs) + ' ' + TEXT.otherTab(codeText().code) };
    }
    return { text: codeText().text + '\n\n' + TEXT.pairHint };
  }

  /**
   * Zavolá nástroj MCP. Nikdy nevyhodí výjimku kvůli vstupu od AI.
   * @param {string} name @param {unknown} args @param {AbortSignal} [signal] zrušení klientem
   * @returns {Promise<{ text: string, isError?: boolean }>}
   */
  async function callTool(name, args, signal) {
    if (!toolByName.has(name)) return format({ ok: false, error: { code: 'invalid', message: TEXT.unknownTool(name) } });
    const input = args === undefined || args === null ? {} : args;
    if (typeof input !== 'object' || Array.isArray(input)) return format({ ok: false, error: { code: 'invalid', message: TEXT.badArgs } });
    if (port === null) return format({ ok: false, error: { code: 'no_port', message: TEXT.noPort } });
    if (name === 'lyricon_pair') return pair();
    if (name === 'lyricon_status' && !(session && session.conn)) {
      const c = codeText();
      const lead = session ? TEXT.appClosed : TEXT.notPaired;
      return format({ ok: true, data: { paired: false, connected: false, message: lead + '\n\n' + c.text } });
    }
    let r = await callApp(name, input, signal);
    if (!r.ok && (r.error.code === 'not_paired' || r.error.code === 'app_closed') && !r.error.message) {
      const lead = r.error.code === 'app_closed' ? TEXT.appClosed : TEXT.notPaired;
      r = { ok: false, error: { code: r.error.code, message: lead + '\n\n' + codeText().text } };
    }
    if (r.ok && name === 'lyricon_status') {
      const s = /** @type {NonNullable<typeof session>} */ (session);
      r = {
        ok: true,
        data: { paired: true, connected: true, ...r.data, bridge: { version: opts.version, client }, ...(s && !s.toolsMatch ? { warning: TEXT.toolsMismatch } : {}) },
      };
    }
    return format(r);
  }

  /** Ukončí server, odpojí karty, zruší čekající volání. */
  async function close() {
    clearInterval(heartbeat);
    for (const c of conns) {
      failPending(c, { ok: false, error: { code: 'app_closed', message: TEXT.lostDuringCall } });
      drop(c, CLOSE.going, 'bye');
    }
    wss.close();
    if (server) {
      const s = server;
      server = null;
      s.closeAllConnections();
      await new Promise((resolve) => s.close(() => resolve(undefined)));
    }
    for (const c of conns) c.ws.terminate();
  }

  return {
    listen,
    close,
    callTool,
    /** Připraví kód předem (jen e2e s pevným kódem: aplikace se spáruje hned po startu mostu). */
    startPairing() {
      return ensureCode().value;
    },
    /** @param {any} info clientInfo z MCP initialize */
    setClient(info) {
      client = clientName(info);
    },
    get port() {
      return port;
    },
    /** Stav pro testy a logy. */
    state() {
      return {
        port,
        client,
        paired: !!session,
        connected: !!(session && session.conn),
        code: codeValid() ? { attempts: /** @type {NonNullable<typeof code>} */ (code).attempts } : null,
        conns: conns.size,
        pending: pending.size,
      };
    },
  };
}
