// @ts-check
// Přihlášení ke Google Disku (DEPLOY.md kap. 7): OAuth 2.0 Authorization Code + PKCE S256 přes
// přihlašovací službu na vlastním původu (/auth/google/*, server/google-auth.mjs), obnova tokenu pod
// zámkem mezi kartami. Žádná knihovna ani skript Googlu: jen přechod na accounts.google.com ve stejné
// kartě a POST na vlastní původ. Rozhraní pro gdrive.js je jen `token()` / `refresh()`; odkud token
// je, ví jen tento modul (lint: klíč lyricon:gd-auth jen tady).
//  - Oprávnění vždy jen https://www.googleapis.com/auth/drive.file (soubory, které Lyricon sám
//    vytvořil). Když ho uživatel na Googlu odškrtne (granular consent), přihlášení se neuloží (gd-scope).
//  - Tokeny jsou jen v localStorage `lyricon:gd-auth`:
//      {"at":"<access token>","ae":<ms vypršení>,"rt":"<refresh token>"}
//      po odmítnuté obnově (přístup odvolaný v účtu Google) {"x":1} – přihlášení vypršelo, tokeny pryč
//    Nikdy v adrese, v souboru .lyricon, v záloze knihovny, v textu chyb ani v konzoli. Účet Google
//    (e-mail, jméno) aplikace nezná ani neukládá – scope ho ani nedává.
//  - Rozpracované přihlášení (state, code_verifier, kam se vrátit) je v sessionStorage `lyricon:gd-login`:
//    přežije přesměrování na Google ve stejné kartě, jiná karta ho nevidí, platí 10 min.
//  - Tok: aplikace → accounts.google.com/o/oauth2/v2/auth (state + code_challenge S256, access_type
//    offline, prompt consent – refresh token dá Google jen se souhlasem, i na druhém zařízení) → Google
//    → <origin>/auth/google/callback (Pages Function kód jen předá) → <origin>/#gd-code=…&gd-state=…
//    → aplikace hned smaže fragment, ověří state a pošle POST /auth/google/token {code, code_verifier}.
(function (LC) {
  'use strict';

  const KEY = 'lyricon:gd-auth';
  const LOGIN_KEY = 'lyricon:gd-login';
  const CALLBACK_PATH = '/auth/google/callback';
  const TOKEN_PATH = '/auth/google/token';
  const REFRESH_PATH = '/auth/google/refresh';
  const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const LOGIN_MAX_MS = 10 * 60 * 1000;
  /** Obnovit, když do vypršení zbývá míň než 5 min (access token Googlu platí 1 h). */
  const REFRESH_BEFORE_MS = 5 * 60 * 1000;
  const CLIENT_ID_RE = /^[0-9]{1,30}-[a-z0-9]{1,64}\.apps\.googleusercontent\.com$/;
  /** Znaky tokenů Googlu (ya29.…, 1//…); jiný znak by ani nešel poslat v hlavičce. */
  const TOKEN_RE = /^[A-Za-z0-9._~/+-]{1,2048}$/;
  const PARAM_RE = /^[A-Za-z0-9_-]{1,128}$/;
  const CODE_RE = /^[A-Za-z0-9._~/-]{1,512}$/;

  /**
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} StorageLike
   * @typedef {{ token(): Promise<string>, refresh(failed?: string): Promise<boolean> }} Auth
   * @typedef {{ at: string, ae: number | null, rt: string | null }} TokenRecord
   * @typedef {{ x: 1 }} ExpiredRecord
   * @typedef {{ clientId: string, origins: string[] }} GoogleConfig
   * @typedef {{ state: string, verifier: string, t: number, back: string }} LoginRecord
   * @typedef {(url: string, init: RequestInit) => Promise<Response>} FetchLike
   */

  /** @param {unknown} v */
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }

  /** @param {StorageLike} storage @returns {TokenRecord | ExpiredRecord | null} */
  function read(storage) {
    try {
      const o = JSON.parse(storage.getItem(KEY) || 'null');
      if (!o || typeof o !== 'object') return null;
      if (o.x === 1) return { x: 1 };
      if (typeof o.at === 'string' && TOKEN_RE.test(o.at)) {
        const rt = typeof o.rt === 'string' && TOKEN_RE.test(o.rt) ? o.rt : null;
        return { at: o.at, ae: num(o.ae), rt };
      }
    } catch {
      /* poškozený záznam = nepřihlášeno */
    }
    return null;
  }

  /** @param {StorageLike} storage @param {object} rec */
  function write(storage, rec) {
    storage.setItem(KEY, JSON.stringify(rec));
  }

  /** Je uložené přihlášení (i vypršelé)? @param {StorageLike} storage */
  function has(storage) {
    return read(storage) !== null;
  }

  /** Přihlášení vypršelo (obnova odmítnuta)? @param {StorageLike} storage */
  function expired(storage) {
    const r = read(storage);
    return !!r && 'x' in r;
  }

  /** Uloží přihlášení (záznam z finish). @param {StorageLike} storage @param {TokenRecord} rec */
  function save(storage, rec) {
    write(storage, rec);
  }

  /** Odhlásit. @param {StorageLike} storage */
  function forget(storage) {
    storage.removeItem(KEY);
  }

  /**
   * Nabízí se Google Disk? Jen s konfigurací (config.js), na http(s) a na původu, pro který je u OAuth
   * klienta zaregistrovaná redirect URI. file:// a vlastní instalace bez konfigurace = ne.
   * @param {{ google?: Partial<GoogleConfig> | null } | null | undefined} config @param {{ protocol: string, origin: string }} loc
   * @returns {GoogleConfig | null}
   */
  function loginConfig(config, loc) {
    const g = configured(config);
    if (!g) return null;
    if (loc.protocol !== 'https:' && loc.protocol !== 'http:') return null;
    if (!g.origins.includes(loc.origin)) return null;
    return g;
  }

  /**
   * Konfigurace Googlu bez ohledu na původ (file:// pak ukáže „funguje jen na webu …“), jinak null.
   * @param {{ google?: Partial<GoogleConfig> | null } | null | undefined} config @returns {GoogleConfig | null}
   */
  function configured(config) {
    const g = config && config.google;
    if (!g || typeof g.clientId !== 'string' || !CLIENT_ID_RE.test(g.clientId)) return null;
    if (!Array.isArray(g.origins) || !g.origins.every((o) => typeof o === 'string')) return null;
    return { clientId: g.clientId, origins: g.origins };
  }

  /** @param {Uint8Array} bytes */
  function base64url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** code_challenge = base64url(SHA-256(verifier)) (RFC 7636, S256). @param {string} verifier */
  async function challengeOf(verifier) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return base64url(new Uint8Array(buf));
  }

  /** 32 náhodných bajtů jako base64url (43 znaků). */
  function random() {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    return base64url(b);
  }

  /**
   * Začátek přihlášení: state a code_verifier do sessionStorage, vrátí adresu souhlasu na Googlu
   * (aplikace na ni přejde ve stejné kartě).
   * @param {{ session: StorageLike, config: GoogleConfig, origin: string, back: string, now?: number }} o
   */
  async function begin(o) {
    const state = random();
    const verifier = random();
    const challenge = await challengeOf(verifier);
    /** @type {LoginRecord} */
    const rec = { state, verifier, t: o.now ?? Date.now(), back: o.back };
    o.session.setItem(LOGIN_KEY, JSON.stringify(rec));
    const q = new URLSearchParams({
      client_id: o.config.clientId, redirect_uri: o.origin + CALLBACK_PATH, response_type: 'code', scope: SCOPE,
      state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent',
    });
    return AUTHORIZE_URL + '?' + q.toString();
  }

  /** @param {StorageLike} session @returns {LoginRecord | null} */
  function readLogin(session) {
    try {
      const o = JSON.parse(session.getItem(LOGIN_KEY) || 'null');
      if (o && typeof o.state === 'string' && typeof o.verifier === 'string' && typeof o.t === 'number') {
        return { state: o.state, verifier: o.verifier, t: o.t, back: typeof o.back === 'string' ? o.back : '' };
      }
    } catch {
      /* poškozené = žádné */
    }
    return null;
  }

  /**
   * Návrat z Googlu ve fragmentu adresy (od Pages Function, server/google-auth.mjs): kód, nebo chyba.
   * null = adresa návrat není.
   * @param {string} href @returns {{ code: string, state: string } | { error: 'denied' | 'failed', state: string } | null}
   */
  function parseReturn(href) {
    const i = href.indexOf('#');
    if (i < 0) return null;
    const frag = href.slice(i + 1);
    if (!/^gd-(code|error)=/.test(frag)) return null;
    /** @type {Record<string, string>} */
    const p = {};
    for (const part of frag.split('&')) {
      const j = part.indexOf('=');
      if (j < 0) continue;
      try {
        p[part.slice(0, j)] = decodeURIComponent(part.slice(j + 1));
      } catch {
        /* vadný díl se ignoruje */
      }
    }
    const state = PARAM_RE.test(p['gd-state'] || '') ? p['gd-state'] : '';
    if ('gd-error' in p) return { error: p['gd-error'] === 'denied' ? 'denied' : 'failed', state };
    if (!CODE_RE.test(p['gd-code'] || '')) return { error: 'failed', state };
    return { code: p['gd-code'], state };
  }

  /**
   * Kam se po návratu vrátit (uložená adresa písně ze začátku přihlášení), jen na stejném původu.
   * @param {StorageLike} session @param {string} origin
   */
  function backUrl(session, origin) {
    const rec = readLogin(session);
    const fallback = origin + '/';
    if (!rec || !rec.back) return fallback;
    try {
      return new URL(rec.back).origin === origin ? rec.back : fallback;
    } catch {
      return fallback;
    }
  }

  /**
   * POST na přihlašovací službu. Síť = gh-offline.
   * @param {FetchLike} doFetch @param {string} url @param {object} body
   * @returns {Promise<{ ok: true, data: any } | { ok: false, error: string }>}
   */
  async function post(doFetch, url, body) {
    let res;
    try {
      res = await doFetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new LC.sync.SyncError('gh-offline');
    }
    /** @type {any} */
    let j = null;
    try {
      j = await res.json();
    } catch {
      j = null;
    }
    if (res.ok && j && typeof j.access_token === 'string') return { ok: true, data: j };
    return { ok: false, error: j && typeof j.error === 'string' ? j.error : 'http-' + res.status };
  }

  /**
   * Záznam tokenů z odpovědi služby. Refresh token Google při obnově obvykle neposílá: zůstane starý.
   * @param {any} d @param {number} t @param {string | null} rtBefore @returns {TokenRecord}
   */
  function tokenRecord(d, t, rtBefore) {
    if (!TOKEN_RE.test(d.access_token)) throw new LC.sync.SyncError('gh-auth-server');
    const rt = typeof d.refresh_token === 'string' && TOKEN_RE.test(d.refresh_token) ? d.refresh_token : rtBefore;
    const ae = num(d.expires_in);
    return { at: d.access_token, ae: ae ? t + ae * 1000 : null, rt };
  }

  /**
   * Dokončení přihlášení: ověří state (přesná shoda, max. 10 min), vymění kód za tokeny a zkontroluje,
   * že uživatel povolil drive.file. Vrátí záznam tokenů, NEUKLÁDÁ ho (uloží volající, jen když tok
   * nikdo nezrušil). Rozpracované přihlášení se smaže vždy. Chyby (SyncError): gh-login-denied
   * (zrušeno na Googlu), gh-login-state (cizí/starý/chybějící state – nic se neposílá), gh-login-failed
   * (kód neplatí), gd-scope (bez přístupu k souborům), gh-auth-server (služba nejde), gh-offline.
   * @param {{ session: StorageLike, config: GoogleConfig, origin: string,
   *   ret: NonNullable<ReturnType<typeof parseReturn>>, fetch?: FetchLike, now?: () => number }} o
   * @returns {Promise<TokenRecord>}
   */
  async function finish(o) {
    const SyncError = LC.sync.SyncError;
    const now = o.now || (() => Date.now());
    const rec = readLogin(o.session);
    o.session.removeItem(LOGIN_KEY);
    const ret = o.ret;
    const stateOk = !!rec && !!ret.state && ret.state === rec.state && now() - rec.t >= 0 && now() - rec.t <= LOGIN_MAX_MS;
    if ('error' in ret) throw new SyncError(ret.error === 'denied' && stateOk ? 'gh-login-denied' : 'gh-login-failed');
    if (!stateOk || !rec) throw new SyncError('gh-login-state');
    const doFetch = o.fetch || ((u, i) => globalThis.fetch(u, i));
    const out = await post(doFetch, o.origin + TOKEN_PATH, { client_id: o.config.clientId, code: ret.code, code_verifier: rec.verifier });
    if (!out.ok) throw new SyncError(out.error === 'bad_code' ? 'gh-login-failed' : 'gh-auth-server');
    if (out.data.scope !== SCOPE) throw new SyncError('gd-scope');
    return tokenRecord(out.data, now(), null);
  }

  /** Smaže rozpracované přihlášení (odhlášení). @param {StorageLike} session */
  function forgetLogin(session) {
    session.removeItem(LOGIN_KEY);
  }

  /**
   * Přihlášení pro gdrive.js: token() obnoví 5 min před vypršením, refresh() po 401 (jednou na request,
   * hlídá gdrive.js). Obnova pod navigator.locks 'lyricon-gauth' a uvnitř zámku znovu přečte úložiště:
   * obnovila-li mezitím jiná karta, jen použije nový token. Obnova odmítnutá (přístup odvolaný v účtu
   * Google, invalid_grant) = přihlášení vypršelo ({"x":1}).
   * Chyby: gh-auth (nic uloženo), gh-login-expired (obnova odmítnuta), gh-auth-server (služba nejde),
   * gh-offline.
   * @param {StorageLike} storage
   * @param {{ fetch?: FetchLike, locks?: any, now?: () => number, config?: GoogleConfig | null, origin?: string }} [opts]
   * @returns {Auth}
   */
  function createAuth(storage, opts = {}) {
    const SyncError = () => LC.sync.SyncError;
    const now = opts.now || (() => Date.now());
    const doFetch = opts.fetch || ((u, i) => globalThis.fetch(u, i));
    /** @type {Promise<string> | null} */
    let inflight = null;

    /** @param {TokenRecord} r */
    const fresh = (r) => r.ae === null || r.ae - now() > REFRESH_BEFORE_MS;

    /** Je v úložišti pořád záznam, ze kterého obnova vyšla (mezitím se mohl uživatel odhlásit)? @param {TokenRecord} cur */
    function still(cur) {
      const r = read(storage);
      return !!r && !('x' in r) && r.at === cur.at && r.rt === cur.rt;
    }

    function markExpired() {
      try {
        write(storage, { x: 1 });
      } catch {
        /* plné úložiště: aspoň výjimka */
      }
      return new (SyncError())('gh-login-expired');
    }

    /** @param {string} seen token, který je zastaralý / dostal 401 @returns {Promise<string>} */
    async function renew(seen) {
      const run = async () => {
        const cur = read(storage);
        if (!cur) throw new (SyncError())('gh-auth');
        if ('x' in cur) throw new (SyncError())('gh-login-expired');
        if (cur.at !== seen && fresh(cur)) return cur.at; // obnovila jiná karta
        if (!cur.rt) throw markExpired();
        if (!opts.config || !opts.origin) throw new (SyncError())('gh-auth-server');
        const out = await post(doFetch, opts.origin + REFRESH_PATH, { client_id: opts.config.clientId, refresh_token: cur.rt });
        if (!out.ok) {
          if (out.error !== 'bad_refresh') throw new (SyncError())('gh-auth-server');
          const again = read(storage);
          if (again && !('x' in again) && again.at !== cur.at && fresh(again)) return again.at;
          if (!still(cur)) throw new (SyncError())('gh-auth');
          throw markExpired();
        }
        const rec = tokenRecord(out.data, now(), cur.rt);
        if (!still(cur)) throw new (SyncError())('gh-auth');
        write(storage, rec);
        return rec.at;
      };
      if (inflight) return inflight;
      const p = opts.locks && typeof opts.locks.request === 'function' ? opts.locks.request('lyricon-gauth', run) : run();
      inflight = p;
      try {
        return await p;
      } finally {
        if (inflight === p) inflight = null;
      }
    }

    return {
      async token() {
        const r = read(storage);
        if (!r) throw new (SyncError())('gh-auth');
        if ('x' in r) throw new (SyncError())('gh-login-expired');
        if (fresh(r)) return r.at;
        return renew(r.at);
      },
      /** Po 401: obnovit (true = je nový token, request zopakovat). @param {string} [failed] */
      async refresh(failed) {
        const r = read(storage);
        if (!r) return false;
        if ('x' in r) throw new (SyncError())('gh-login-expired');
        const next = await renew(failed || r.at);
        return next !== failed;
      },
    };
  }

  const api = {
    createAuth, has, expired, save, forget, loginConfig, configured, challengeOf, base64url, begin, parseReturn, backUrl,
    finish, forgetLogin, readLogin, KEY, LOGIN_KEY, CALLBACK_PATH, SCOPE, LOGIN_MAX_MS, REFRESH_BEFORE_MS,
  };
  LC.gauth = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
