// @ts-check
// Připojení aplikace k mostu lyricon-mcp (tech v1.2 kap. 2.6, protokol docs/mcp-protocol.md).
// Bez DOM: WebSocket, sessionStorage a časovače dostane zvenku, takže jde testovat v Node
// (test/aiconnect.test.js s falešným WebSocketem). UI je v src/aiui.js.
//
// Pravidla:
//  - Připojuje se jen po výslovném kliknutí (connect s kódem), nikdy při startu; po obnovení
//    stránky jen s klíčem relace ze sessionStorage karty (resumeAll).
//  - Víc mostů (víc AI klientů) = víc spojení. Kód se posílá jen mostům, které čekají na kód
//    (hello.pairing), popořadě, a skončí u prvního, kterému sedí. U mostů před ním se kód počítá jako
//    chybný pokus (z 5) – víc AI klientů, které čekají na kód naráz, je vzácné a AI pak dá nový kód.
//  - Po `replaced` (4001: AI se připojila v jiné kartě, i v duplikované kartě se zkopírovaným
//    sessionStorage) se karta znovu nepřipojuje a klíč zahodí – jinak by se karty střídaly.
//  - Výpadek spojení: 3 tiché pokusy o obnovu během ~10 s (UX MCP 4.4), pak „AI se odpojila“.
(function (LC) {
  'use strict';

  /** Verze protokolu most ↔ aplikace. */
  const PROTOCOL = 1;
  /** Porty mostu (CSP index.html je má napevno, tech 3.2). */
  const PORTS = [47815, 47816, 47817, 47818, 47819];
  /** Klíč v sessionStorage karty: [{ port, key, client, since }]. */
  const SESSION_KEY = 'lyricon:ai';
  const APP_VERSION = '1.2';
  /** Jak dlouho dialog smazání čeká na odpověď (pod limitem klienta MCP 60 s, most čeká 55 s). */
  const CONFIRM_MS = 45_000;

  const LIMITS = {
    helloMs: 10_000, // most přijal spojení, ale neodpověděl na hello (UX 3.4 „neodpovídá“)
    openMs: 60_000, // spojení se neotevřelo (Chrome čeká na odpověď na dotaz na místní síť)
    pairMs: 10_000, // odpověď na pair / resume
    retryMs: [500, 3_000, 6_500], // tiché pokusy o obnovu spojení (celkem ~10 s)
  };

  /**
   * @typedef {{ readyState: number, send(data: string): void, close(code?: number, reason?: string): void,
   *   onopen: ((ev: any) => void) | null, onmessage: ((ev: { data: any }) => void) | null,
   *   onerror: ((ev: any) => void) | null, onclose: ((ev: { code: number }) => void) | null }} Socket
   * @typedef {{ ok: boolean, data?: unknown, error?: { code: string, message: string } }} CallResult
   * @typedef {{ port: number, key: string, client: string, since: number }} Saved
   * @typedef {{ port: number, key: string, client: string, since: number, ws: Socket | null,
   *   toolsMatch: boolean, retries: number, closing: boolean, calls: Map<number, AbortController> }} Conn
   * @typedef {{ ok: true, client: string } | { ok: false, reason: 'wrong' | 'expired' | 'not-running' | 'blocked' | 'outdated' | 'no-answer' | 'aborted' | 'busy', attemptsLeft?: number }} ConnectResult
   * @typedef {{
   *   WebSocket?: new (url: string) => Socket,
   *   session?: { getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void } | null,
   *   handle: (name: string, input: unknown, opts: { signal: AbortSignal }) => Promise<CallResult>,
   *   toolsHash: () => Promise<string>,
   *   onChange?: () => void,
   *   onEvent?: (ev: { type: string, client?: string, name?: string, write?: boolean, id?: number }) => void,
   *   permission?: () => Promise<string | null>,
   *   ports?: number[],
   *   setTimer?: (fn: () => void, ms: number) => any,
   *   clearTimer?: (t: any) => void,
   *   now?: () => number,
   *   limits?: Partial<typeof LIMITS>,
   *   readOnly?: (name: string) => boolean,
   * }} Env
   */

  /** @param {unknown} data @returns {any} */
  function parse(data) {
    if (typeof data !== 'string') return null;
    try {
      const m = JSON.parse(data);
      return m && typeof m === 'object' && typeof m.type === 'string' ? m : null;
    } catch {
      return null;
    }
  }

  /** Klíč relace z mostu: 43 znaků base64url (32 B). @param {unknown} k */
  function validKey(k) {
    return typeof k === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(k);
  }

  /** Jméno klienta z mostu (jen zobrazení; bez řídicích znaků, krátké). @param {unknown} c */
  function clientOf(c) {
    // eslint-disable-next-line no-control-regex
    const s = typeof c === 'string' ? c.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '';
    return s || 'AI';
  }

  /** @param {Env} env */
  function createConnector(env) {
    const L = { ...LIMITS, ...(env.limits || {}) };
    const ports = env.ports || PORTS;
    const setTimer = env.setTimer || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = env.clearTimer || ((t) => clearTimeout(t));
    const now = env.now || (() => Date.now());
    /** @type {new (url: string) => Socket} */
    const WS = env.WebSocket || /** @type {any} */ (globalThis).WebSocket;
    /** @type {Conn[]} */
    let conns = [];
    /** Probíhající connect (pro zrušení Esc). @type {{ aborted: boolean, sockets: Set<Socket> } | null} */
    let attempt = null;

    function changed() {
      if (env.onChange) env.onChange();
    }
    /** @param {{ type: string, client?: string, name?: string, write?: boolean, id?: number }} ev */
    function emit(ev) {
      if (env.onEvent) env.onEvent(ev);
    }

    // --- sessionStorage ---------------------------------------------------------------------

    /** @returns {Saved[]} */
    function readSaved() {
      if (!env.session) return [];
      try {
        const v = JSON.parse(env.session.getItem(SESSION_KEY) || '[]');
        return Array.isArray(v) ? v.filter((x) => x && ports.includes(x.port) && validKey(x.key)).map((x) => ({ port: x.port, key: x.key, client: clientOf(x.client), since: Number(x.since) || now() })) : [];
      } catch {
        return [];
      }
    }
    function save() {
      if (!env.session) return;
      try {
        const list = conns.map((c) => ({ port: c.port, key: c.key, client: c.client, since: c.since }));
        if (list.length) env.session.setItem(SESSION_KEY, JSON.stringify(list));
        else env.session.removeItem(SESSION_KEY);
      } catch {
        /* nedostupné sessionStorage: po obnovení stránky bude potřeba nový kód */
      }
    }

    // --- otevření spojení a hello ---------------------------------------------------------------

    /**
     * Otevře spojení s mostem na portu a prohodí hello.
     * @param {number} port @param {Set<Socket> | null} track
     * @returns {Promise<{ ws: Socket, hello: any } | { ws: null, fail: 'refused' | 'outdated' | 'no-answer' }>}
     */
    async function open(port, track) {
      const hash = await env.toolsHash();
      return new Promise((resolve) => {
        let ws;
        try {
          ws = new WS('ws://127.0.0.1:' + port + '/');
        } catch {
          resolve({ ws: null, fail: 'refused' });
          return;
        }
        const sock = ws;
        if (track) track.add(sock);
        let done = false;
        /** @type {any} */
        let timer = setTimer(() => finish({ ws: null, fail: 'refused' }), L.openMs);
        /** @param {{ ws: Socket, hello: any } | { ws: null, fail: 'refused' | 'outdated' | 'no-answer' }} r */
        const finish = (r) => {
          if (done) return;
          done = true;
          clearTimer(timer);
          if (track) track.delete(sock);
          sock.onopen = null;
          sock.onerror = null;
          if (!r.ws) {
            sock.onmessage = null;
            sock.onclose = null;
            try {
              sock.close();
            } catch {
              /* už zavřené */
            }
          }
          resolve(r);
        };
        sock.onopen = () => {
          clearTimer(timer);
          timer = setTimer(() => finish({ ws: null, fail: 'no-answer' }), L.helloMs);
          sock.send(JSON.stringify({ type: 'hello', app: 'lyricon', version: APP_VERSION, protocol: PROTOCOL, toolsHash: hash }));
        };
        sock.onmessage = (ev) => {
          const m = parse(ev.data);
          if (!m) return;
          if (m.type === 'hello' && m.protocol === PROTOCOL) finish({ ws: sock, hello: m });
          else if (m.type === 'error' && m.code === 'protocol') finish({ ws: null, fail: 'outdated' });
        };
        sock.onerror = () => {};
        sock.onclose = (ev) => finish({ ws: null, fail: ev && ev.code === 4002 ? 'outdated' : 'refused' });
      });
    }

    /**
     * Pošle zprávu a počká na odpověď jednoho z typů (nebo zavření / timeout → null).
     * @param {Socket} ws @param {object} msg @param {string[]} types @returns {Promise<any>}
     */
    function ask(ws, msg, types) {
      return new Promise((resolve) => {
        let done = false;
        const timer = setTimer(() => finish(null), L.pairMs);
        /** @param {any} r */
        const finish = (r) => {
          if (done) return;
          done = true;
          clearTimer(timer);
          ws.onmessage = null;
          ws.onclose = null;
          resolve(r);
        };
        ws.onmessage = (ev) => {
          const m = parse(ev.data);
          if (m && types.includes(m.type)) finish(m);
        };
        ws.onclose = () => finish(null);
        ws.send(JSON.stringify(msg));
      });
    }

    // --- spárované spojení --------------------------------------------------------------------

    /** @param {Conn} c @param {object} msg */
    function send(c, msg) {
      if (c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
    }

    /** Spojení je spárované: obsluha volání, zavření, obnova. @param {Conn} c @param {Socket} ws */
    function attach(c, ws) {
      c.ws = ws;
      c.retries = 0;
      ws.onmessage = (ev) => onMessage(c, parse(ev.data));
      ws.onerror = () => {};
      ws.onclose = (ev) => onClose(c, ws, ev && typeof ev.code === 'number' ? ev.code : 1006);
    }

    /** @param {Conn} c @param {any} m */
    function onMessage(c, m) {
      if (!m) return;
      if (m.type === 'call' && typeof m.id === 'number' && typeof m.name === 'string') void runCall(c, m);
      else if (m.type === 'cancel' && typeof m.id === 'number') {
        const ac = c.calls.get(m.id);
        if (ac) ac.abort();
      } else if (m.type === 'replaced') replaced(c);
    }

    /** @param {Conn} c @param {{ id: number, name: string, input: unknown }} m */
    async function runCall(c, m) {
      const ac = new AbortController();
      c.calls.set(m.id, ac);
      const write = !(env.readOnly && env.readOnly(m.name));
      emit({ type: 'call-start', id: m.id, name: m.name, write });
      /** @type {CallResult} */
      let r;
      try {
        r = await env.handle(m.name, m.input, { signal: ac.signal });
      } catch {
        r = { ok: false, error: { code: 'app_error', message: 'V aplikaci Lyricon nastala chyba. Zkus to znovu; když to trvá, ať uživatel obnoví stránku.' } };
      } finally {
        c.calls.delete(m.id);
        emit({ type: 'call-end', id: m.id, name: m.name, write });
      }
      if (ac.signal.aborted) return; // most už odpověděl AI timeoutem nebo zrušením
      send(c, r.ok ? { type: 'result', id: m.id, ok: true, data: r.data } : { type: 'result', id: m.id, ok: false, error: r.error });
    }

    /** Zruší čekající volání spojení (dialog smazání se zavře jako Nechat). @param {Conn} c */
    function abortCalls(c) {
      for (const ac of c.calls.values()) ac.abort();
      c.calls.clear();
    }

    /** @param {Conn} c */
    function forget(c) {
      abortCalls(c);
      conns = conns.filter((x) => x !== c);
      save();
      changed();
    }

    /** AI se připojila v jiné kartě: tahle se už nepřipojuje (ani přes resume). @param {Conn} c */
    function replaced(c) {
      if (c.closing) return;
      c.closing = true;
      const ws = c.ws;
      c.ws = null;
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        try {
          ws.close();
        } catch {
          /* už zavřené */
        }
      }
      forget(c);
      emit({ type: 'replaced', client: c.client });
    }

    /** @param {Conn} c @param {Socket} ws @param {number} code */
    function onClose(c, ws, code) {
      if (c.ws !== ws || c.closing) return;
      c.ws = null;
      abortCalls(c);
      if (code === 4001) return replaced(c);
      if (code === 1000) {
        forget(c);
        return;
      }
      changed();
      retry(c);
    }

    /** Tichá obnova spojení klíčem relace (UX 4.4). @param {Conn} c */
    function retry(c) {
      if (c.retries >= L.retryMs.length) {
        forget(c);
        emit({ type: 'lost', client: c.client });
        return;
      }
      const ms = L.retryMs[c.retries++];
      setTimer(() => {
        if (c.closing || !conns.includes(c)) return;
        void resumeOne(c).then((ok) => {
          if (ok === true) {
            changed();
            return;
          }
          if (ok === 'failed') {
            // Most běží, ale klíč nezná (nový běh AI klienta): nemá smysl zkoušet dál.
            forget(c);
            emit({ type: 'lost', client: c.client });
          } else retry(c);
        });
      }, ms);
    }

    /**
     * Obnoví spojení klíčem. true = spárováno, 'failed' = most klíč nezná, false = most neběží.
     * @param {Conn} c @returns {Promise<true | false | 'failed'>}
     */
    async function resumeOne(c) {
      const r = await open(c.port, null);
      if (!r.ws) return false;
      const ws = r.ws;
      const m = await ask(ws, { type: 'resume', key: c.key }, ['paired', 'resume_failed']);
      if (!m || m.type !== 'paired' || c.closing || !conns.includes(c)) {
        try {
          ws.close();
        } catch {
          /* už zavřené */
        }
        return m && m.type === 'resume_failed' ? 'failed' : false;
      }
      c.client = clientOf(m.client);
      c.toolsMatch = m.toolsMatch !== false;
      attach(c, ws);
      save();
      return true;
    }

    // --- veřejné API -----------------------------------------------------------------------------

    /**
     * Připojení kódem od AI (UX 3.1). Zkusí všechny porty, kód pošle mostům, které na něj čekají.
     * @param {string} code @returns {Promise<ConnectResult>}
     */
    async function connect(code) {
      const digits = String(code).replace(/[\s-]/g, '');
      if (!/^\d{6}$/.test(digits)) return { ok: false, reason: 'wrong' };
      if (attempt) return { ok: false, reason: 'busy' };
      const me = { aborted: false, sockets: new Set() };
      attempt = me;
      changed();
      try {
        const mine = new Set(conns.filter((c) => c.ws).map((c) => c.port));
        const results = await Promise.all(ports.filter((p) => !mine.has(p)).map(async (port) => ({ port, r: await open(port, me.sockets) })));
        /** @type {{ port: number, ws: Socket, hello: any }[]} */
        const bridges = [];
        for (const { port, r } of results) if (r.ws) bridges.push({ port, ws: r.ws, hello: r.hello });
        const closeRest = (/** @type {Socket | null} */ keep) => {
          for (const b of bridges) {
            if (b.ws === keep) continue;
            b.ws.onmessage = null;
            b.ws.onclose = null;
            try {
              b.ws.close();
            } catch {
              /* už zavřené */
            }
          }
        };
        if (me.aborted) {
          closeRest(null);
          return { ok: false, reason: 'aborted' };
        }
        const waiting = bridges.filter((b) => b.hello.pairing === true);
        /** @type {number[]} */
        const left = [];
        let expired = false;
        for (const b of waiting) {
          const m = await ask(b.ws, { type: 'pair', code: digits }, ['paired', 'pair_failed']);
          if (me.aborted) break;
          if (m && m.type === 'paired' && validKey(m.key)) {
            closeRest(b.ws);
            /** @type {Conn} */
            const c = { port: b.port, key: m.key, client: clientOf(m.client || b.hello.client), since: now(), ws: null, toolsMatch: m.toolsMatch !== false, retries: 0, closing: false, calls: new Map() };
            conns = conns.filter((x) => x.port !== b.port).concat(c);
            attach(c, b.ws);
            save();
            emit({ type: 'paired', client: c.client });
            return { ok: true, client: c.client };
          }
          if (m && m.type === 'pair_failed' && m.reason === 'wrong') left.push(Number(m.attemptsLeft) || 0);
          else expired = true;
        }
        closeRest(null);
        if (me.aborted) return { ok: false, reason: 'aborted' };
        if (left.length) return { ok: false, reason: 'wrong', attemptsLeft: Math.max(...left) };
        if (expired || bridges.length) return { ok: false, reason: 'expired', attemptsLeft: 0 };
        const fails = results.map((x) => (x.r.ws ? null : x.r.fail));
        if (fails.includes('outdated')) return { ok: false, reason: 'outdated' };
        if (fails.includes('no-answer')) return { ok: false, reason: 'no-answer' };
        const perm = env.permission ? await env.permission() : null;
        return { ok: false, reason: perm === 'denied' ? 'blocked' : 'not-running' };
      } finally {
        if (attempt === me) attempt = null;
        changed();
      }
    }

    /** Zruší probíhající connect (Esc v dialogu). */
    function abort() {
      if (!attempt) return;
      attempt.aborted = true;
      for (const s of attempt.sockets) {
        try {
          s.close();
        } catch {
          /* už zavřené */
        }
      }
    }

    /** Po obnovení stránky: připojit se znovu klíči ze sessionStorage (bez kódu, bez lišty). */
    async function resumeAll() {
      const saved = readSaved();
      if (!saved.length) return;
      for (const s of saved) {
        if (conns.some((c) => c.port === s.port)) continue;
        conns.push({ ...s, ws: null, toolsMatch: true, retries: 0, closing: false, calls: new Map() });
      }
      changed();
      await Promise.all(conns.filter((c) => !c.ws).map(async (c) => {
        const ok = await resumeOne(c);
        if (ok !== true) {
          forget(c);
          emit({ type: 'lost', client: c.client });
        }
      }));
      changed();
    }

    /** Odpojit AI (tlačítko): most zapomene klíč. */
    function disconnect() {
      for (const c of conns) {
        c.closing = true;
        abortCalls(c);
        if (c.ws) {
          const ws = c.ws;
          send(c, { type: 'unpair' });
          ws.onclose = null;
          ws.onmessage = null;
          // Most zavře spojení sám (1000); zavřít i z naší strany, kdyby už neběžel.
          setTimer(() => {
            try {
              ws.close();
            } catch {
              /* už zavřené */
            }
          }, 1000);
        }
        c.ws = null;
      }
      conns = [];
      save();
      changed();
    }

    return {
      connect,
      abort,
      resumeAll,
      disconnect,
      /** Připojené AI (spojení navázané nebo právě obnovované). */
      get clients() {
        return conns.map((c) => ({ port: c.port, client: c.client, since: c.since, live: !!c.ws, toolsMatch: c.toolsMatch }));
      },
      get connected() {
        return conns.length > 0;
      },
      get connecting() {
        return !!attempt;
      },
      /** Má karta klíč relace z dřívějška (obnovení stránky)? */
      get hasSaved() {
        return readSaved().length > 0;
      },
    };
  }

  /** toolsHash = SHA-256 (hex) přesného obsahu mcp/tools.json (docs/mcp-protocol.md). */
  async function toolsHash() {
    const text = JSON.stringify({ tools: LC.actions.toolList() }, null, 2) + '\n';
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle) return '';
    const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  const api = { createConnector, toolsHash, PORTS, PROTOCOL, SESSION_KEY, CONFIRM_MS, LIMITS };
  LC.aiconnect = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
