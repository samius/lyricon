// MCP server bez SDK (tech v1.2 kap. 2.1): JSON-RPC 2.0 po řádcích přes stdio.
// Umí jen to, co lyricon-mcp potřebuje: initialize, notifications/*, ping, tools/list, tools/call.
// stdout patří jen MCP: jediné místo, které do něj píše, je serveStdio (hlídá tools/lint.js).

/** Verze protokolu MCP, kterým rozumíme (nejnovější první). */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/** Nejdelší řádek ze stdin (ochrana paměti); delší se zahodí s chybou parse. */
export const MAX_LINE = 32 * 1024 * 1024;

const ERR = { parse: -32700, request: -32600, method: -32601, params: -32602, internal: -32603 };

/**
 * @typedef {{ text: string, isError?: boolean }} ToolResult
 * @typedef {{
 *   tools: object[],
 *   info: { name: string, version: string },
 *   instructions?: string,
 *   callTool: (name: string, args: unknown, signal?: AbortSignal) => Promise<ToolResult>,
 *   onInitialize?: (params: any) => void,
 * }} ServerOptions
 */

/** @param {unknown} id @param {number} code @param {string} message */
function error(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

/** Klíč požadavku podle id (1 a '1' jsou různé). @param {string | number} id */
function idKey(id) {
  return typeof id + ':' + id;
}

/** @param {ServerOptions} opts */
export function createServer(opts) {
  /** Běžící tools/call podle id požadavku → zrušení přes notifications/cancelled. */
  /** @type {Map<string, AbortController>} */
  const inflight = new Map();

  /**
   * Zpracuje jednu zprávu od klienta. Vrátí odpověď, nebo null (notifikace, odpověď klienta).
   * @param {any} msg
   * @returns {Promise<object | null>}
   */
  async function handle(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0') {
      const bad = msg && typeof msg === 'object' && !Array.isArray(msg) ? msg.id : null;
      return error(typeof bad === 'string' || typeof bad === 'number' ? bad : null, ERR.request, 'Invalid Request');
    }
    // id smí být jen řetězec nebo číslo (JSON-RPC 2.0); objekt, pole nebo boolean = neplatný požadavek.
    if ('id' in msg && msg.id !== null && typeof msg.id !== 'string' && typeof msg.id !== 'number') return error(null, ERR.request, 'Invalid Request');
    const isRequest = 'id' in msg && msg.id !== null;
    if (typeof msg.method !== 'string') {
      // Odpověď klienta na náš požadavek (žádné neposíláme) – ignorovat.
      return isRequest || 'result' in msg || 'error' in msg ? null : error(null, ERR.request, 'Invalid Request');
    }
    const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
    if (!isRequest) {
      // Klient volání zrušil (timeout klienta, uživatel přerušil): most pošle aplikaci cancel.
      if (msg.method === 'notifications/cancelled' && (typeof params.requestId === 'string' || typeof params.requestId === 'number')) {
        const ac = inflight.get(idKey(params.requestId));
        if (ac) ac.abort();
      }
      return null; // notifikace (initialized, cancelled…) nic nevrací
    }
    const id = msg.id;
    switch (msg.method) {
      case 'initialize': {
        const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        if (opts.onInitialize) opts.onInitialize(params);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: opts.info,
            ...(opts.instructions ? { instructions: opts.instructions } : {}),
          },
        };
      }
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: opts.tools } };
      case 'tools/call': {
        if (typeof params.name !== 'string') return error(id, ERR.params, 'tools/call: missing name');
        const key = idKey(id);
        const ac = new AbortController();
        inflight.set(key, ac);
        let res;
        try {
          res = await opts.callTool(params.name, params.arguments, ac.signal);
        } catch (e) {
          return ac.signal.aborted ? null : error(id, ERR.internal, 'Internal error');
        } finally {
          if (inflight.get(key) === ac) inflight.delete(key);
        }
        // Zrušený požadavek: odpověď se už neposílá (MCP, cancellation).
        if (ac.signal.aborted) return null;
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: res.text }], ...(res.isError ? { isError: true } : {}) },
        };
      }
      default:
        return error(id, ERR.method, 'Method not found: ' + msg.method);
    }
  }
  return { handle };
}

/**
 * Obsluhuje JSON-RPC po řádcích: čte `input`, odpovědi píše do `output` (každá na jeden řádek).
 * Požadavky běží souběžně (tools/call může čekat na aplikaci). Vrátí slib, který se splní na konci vstupu.
 * @param {{ handle: (msg: any) => Promise<object | null> }} server
 * @param {NodeJS.ReadableStream} input
 * @param {NodeJS.WritableStream} output
 */
export function serveStdio(server, input, output) {
  const write = (/** @type {object} */ obj) => {
    output.write(JSON.stringify(obj) + '\n');
  };
  /** @param {string} line */
  const onLine = (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      write(error(null, ERR.parse, 'Parse error'));
      return;
    }
    server.handle(msg).then(
      (res) => {
        if (res) write(res);
      },
      () => write(error(msg && msg.id, ERR.internal, 'Internal error')),
    );
  };
  return new Promise((resolve) => {
    let buf = '';
    let skipping = false;
    if ('setEncoding' in input && typeof input.setEncoding === 'function') input.setEncoding('utf8');
    input.on('data', (/** @type {string} */ chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (skipping) skipping = false;
        else onLine(line.replace(/\r$/, ''));
      }
      if (buf.length > MAX_LINE) {
        buf = '';
        if (!skipping) write(error(null, ERR.parse, 'Parse error: message too long'));
        skipping = true;
      }
    });
    input.on('end', () => {
      if (buf && !skipping) onLine(buf);
      resolve(undefined);
    });
    input.on('close', () => resolve(undefined));
  });
}
