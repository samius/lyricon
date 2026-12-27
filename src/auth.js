// @ts-check
// Přihlášení ke GitHubu (tech v2.0 kap. 5): přihlášení přes GitHub App (tok s PKCE, obnova tokenu pod
// zámkem mezi kartami) a vlastní (fine-grained) token jako záloha. Rozhraní pro gh.js je jen
// `token()` / `refresh()`; odkud token je, ví jen tento modul.
//  - Tokeny jsou jen v localStorage `lyricon:gh-auth`:
//      aplikace {"k":"app","at":"ghu_…","ae":<ms>,"rt":"ghr_…","re":<ms>,"u":"<login>"}
//      po odmítnuté obnově {"k":"app","x":1,"u":"<login>"} (přihlášení vypršelo, tokeny pryč)
//      vlastní token {"k":"pat","at":"github_pat_…"}
//    Nikdy v adrese, v souboru .lyricon, v záloze knihovny, v textu chyb ani v konzoli (lint hlídá,
//    že klíč a předpony tokenů jsou jen tady).
//  - Rozpracované přihlášení (state, code_verifier, kam se vrátit) je v sessionStorage `lyricon:gh-login`:
//    přežije přesměrování na GitHub ve stejné kartě, jiná karta ho nevidí, platí 10 min.
//  - Tok (DEPLOY.md kap. 6.1): aplikace → github.com/login/oauth/authorize (state + code_challenge S256)
//    → GitHub → <origin>/auth/github/callback (Pages Function kód jen předá) → <origin>/#gh-code=…&gh-state=…
//    → aplikace hned smaže fragment, ověří state a pošle POST /auth/github/token {code, code_verifier}.
//    Token tak nikdy nejde v URL a kód bez verifieru (je jen v této kartě) nikdo nevymění.
//  - Síť jen na vlastní původ (/auth/github/*), CSP connect-src 'self'.
(function (LC) {
  'use strict';

  const KEY = 'lyricon:gh-auth';
  const LOGIN_KEY = 'lyricon:gh-login';
  /** Kdy aplikace sama poslala uživatele na instalaci GitHub App (jen jednou za pokus, žádná smyčka). */
  const INSTALL_KEY = 'lyricon:gh-install';
  const CALLBACK_PATH = '/auth/github/callback';
  const TOKEN_PATH = '/auth/github/token';
  const REFRESH_PATH = '/auth/github/refresh';
  const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
  /** Rozpracované přihlášení platí 10 min (kód z GitHubu stejně). */
  const LOGIN_MAX_MS = 10 * 60 * 1000;
  /** Instalace spuštěná aplikací: příznak platí 30 min. */
  const INSTALL_MAX_MS = 30 * 60 * 1000;
  /** Obnovit, když do vypršení zbývá míň než 5 min. */
  const REFRESH_BEFORE_MS = 5 * 60 * 1000;
  /** Znaky tokenu GitHubu (ghp_…, github_pat_…, ghu_…, ghr_…); jiný znak by ani nešel poslat v hlavičce. */
  const TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;
  const ANY_TOKEN_RE = /^[A-Za-z0-9_]{1,255}$/;
  const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
  const PARAM_RE = /^[A-Za-z0-9_-]{1,128}$/;

  /**
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} StorageLike
   * @typedef {{ token(): Promise<string>, refresh(failed?: string): Promise<boolean> }} Auth
   * @typedef {{ k: 'pat', at: string }} PatRecord
   * @typedef {{ k: 'app', at: string, ae: number | null, rt: string | null, re: number | null, u: string, x?: 0 }} AppRecord
   * @typedef {{ k: 'app', x: 1, u: string }} ExpiredRecord
   * @typedef {{ clientId: string, appSlug: string, appName?: string, origins: string[] }} GithubConfig
   * @typedef {{ state: string, verifier: string, t: number, back: string }} LoginRecord
   * @typedef {(url: string, init: RequestInit) => Promise<Response>} FetchLike
   */

  /** Token z vloženého textu: ořízne mezery a zalomení na koncích. @param {string} text */
  function clean(text) {
    return String(text || '').trim();
  }

  /** Vypadá text jako token GitHubu? @param {string} token */
  function validToken(token) {
    return TOKEN_RE.test(token);
  }

  /**
   * Druh tokenu podle předpony (nic se neposílá): fine = fine-grained, classic = klasický
   * (obvykle přístup ke všem repům, UX 3.2), other = něco jiného.
   * @param {string} token @returns {'fine' | 'classic' | 'other'}
   */
  function kind(token) {
    if (token.startsWith('github_pat_')) return 'fine';
    if (token.startsWith('ghp_')) return 'classic';
    return 'other';
  }

  /** @param {unknown} v */
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }

  /** @param {StorageLike} storage @returns {PatRecord | AppRecord | ExpiredRecord | null} */
  function read(storage) {
    try {
      const o = JSON.parse(storage.getItem(KEY) || 'null');
      if (!o || typeof o !== 'object') return null;
      if (o.k === 'pat' && typeof o.at === 'string' && validToken(o.at)) return { k: 'pat', at: o.at };
      if (o.k === 'app') {
        const u = typeof o.u === 'string' && LOGIN_RE.test(o.u) ? o.u : '';
        if (o.x === 1) return { k: 'app', x: 1, u };
        if (typeof o.at === 'string' && ANY_TOKEN_RE.test(o.at)) {
          const rt = typeof o.rt === 'string' && ANY_TOKEN_RE.test(o.rt) ? o.rt : null;
          return { k: 'app', at: o.at, ae: num(o.ae), rt, re: rt ? num(o.re) : null, u };
        }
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

  /** Uloží vlastní token (po ověření). @param {StorageLike} storage @param {string} token */
  function savePat(storage, token) {
    write(storage, { k: 'pat', at: token });
  }

  /** Je uložené přihlášení (token, i vypršelé přihlášení přes aplikaci)? @param {StorageLike} storage */
  function has(storage) {
    return read(storage) !== null;
  }

  /** Způsob přihlášení: 'app' (GitHub App), 'pat' (vlastní token), null. @param {StorageLike} storage */
  function via(storage) {
    const r = read(storage);
    return r ? r.k : null;
  }

  /** Přihlášení přes aplikaci vypršelo (obnova odmítnuta)? @param {StorageLike} storage */
  function expired(storage) {
    const r = read(storage);
    return !!(r && r.k === 'app' && r.x === 1);
  }

  /** Přihlášený účet GitHubu (jen u přihlášení přes aplikaci), jinak ''. @param {StorageLike} storage */
  function user(storage) {
    const r = read(storage);
    return r && r.k === 'app' ? r.u : '';
  }

  /** Zapamatuje si účet (GET /user po přihlášení). @param {StorageLike} storage @param {string} login */
  function setUser(storage, login) {
    const r = read(storage);
    if (!r || r.k !== 'app' || !LOGIN_RE.test(login)) return;
    write(storage, { ...r, u: login });
  }

  /** Uloží přihlášení přes aplikaci (záznam z finish). @param {StorageLike} storage @param {AppRecord} rec */
  function saveApp(storage, rec) {
    write(storage, rec);
  }

  /**
   * Přechod z vlastního tokenu na přihlášení po volbě repa (UX 4.1): uloží přihlášení a hned zavolá
   * `commit` (zápis nastavení). Když commit selže (plné úložiště), vrátí původní záznam (vlastní
   * token) a výjimku pustí dál – nikdy nezůstane nastavení „vlastní token“ s tokenem aplikace.
   * @param {StorageLike} storage @param {AppRecord} rec @param {() => void} commit
   */
  function switchToApp(storage, rec, commit) {
    const old = storage.getItem(KEY);
    write(storage, rec);
    try {
      commit();
    } catch (e) {
      if (old === null) storage.removeItem(KEY);
      else storage.setItem(KEY, old);
      throw e;
    }
  }

  /** Odhlásit / zapomenout token. @param {StorageLike} storage */
  function forget(storage) {
    storage.removeItem(KEY);
  }

  /**
   * Nabízí se přihlášení přes GitHub? Jen s konfigurací (config.js), na http(s) a na původu, pro
   * který je zaregistrovaný callback (UX 3.6: file://, vlastní instalace bez konfigurace = jen token).
   * @param {{ github?: Partial<GithubConfig> | null } | null | undefined} config @param {{ protocol: string, origin: string }} loc
   * @returns {GithubConfig | null}
   */
  function loginConfig(config, loc) {
    const g = config && config.github;
    if (!g || typeof g.clientId !== 'string' || !/^Iv[0-9A-Za-z.]+$/.test(g.clientId)) return null;
    if (typeof g.appSlug !== 'string' || !/^[a-z0-9-]+$/.test(g.appSlug)) return null;
    if (loc.protocol !== 'https:' && loc.protocol !== 'http:') return null;
    if (!Array.isArray(g.origins) || !g.origins.includes(loc.origin)) return null;
    return { clientId: g.clientId, appSlug: g.appSlug, appName: appName(g), origins: g.origins };
  }

  /** Název GitHub App, jak ho GitHub ukazuje v Settings → Applications (bez něj slug). @param {Partial<GithubConfig>} g */
  function appName(g) {
    return typeof g.appName === 'string' && g.appName.trim() ? g.appName.trim() : String(g.appSlug || '');
  }

  /** Adresa instalace GitHub App (výběr rep; u hotové instalace její nastavení). @param {GithubConfig} cfg */
  function installUrl(cfg) {
    return 'https://github.com/apps/' + encodeURIComponent(cfg.appSlug) + '/installations/new';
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
   * Začátek přihlášení (tech 5.2 body 1–3): state a code_verifier do sessionStorage, vrátí adresu
   * autorizace na GitHubu (aplikace na ni přejde ve stejné kartě).
   * @param {{ session: StorageLike, config: GithubConfig, origin: string, back: string, now?: number }} o
   */
  async function begin(o) {
    const state = random();
    const verifier = random();
    const challenge = await challengeOf(verifier);
    /** @type {LoginRecord} */
    const rec = { state, verifier, t: o.now ?? Date.now(), back: o.back };
    o.session.setItem(LOGIN_KEY, JSON.stringify(rec));
    const q = new URLSearchParams({
      client_id: o.config.clientId, redirect_uri: o.origin + CALLBACK_PATH, state,
      code_challenge: challenge, code_challenge_method: 'S256',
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
   * Návrat z GitHubu ve fragmentu adresy (od Pages Function, server/github-auth.mjs): kód, nebo chyba.
   * null = adresa návrat není.
   * @param {string} href @returns {{ code: string, state: string } | { error: 'denied' | 'failed', state: string } | null}
   */
  function parseReturn(href) {
    const i = href.indexOf('#');
    if (i < 0) return null;
    const frag = href.slice(i + 1);
    if (!/^gh-(code|error)=/.test(frag)) return null;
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
    const state = PARAM_RE.test(p['gh-state'] || '') ? p['gh-state'] : '';
    if ('gh-error' in p) return { error: p['gh-error'] === 'denied' ? 'denied' : 'failed', state };
    if (!PARAM_RE.test(p['gh-code'] || '')) return { error: 'failed', state };
    return { code: p['gh-code'], state };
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
   * POST na přihlašovací službu. Síť = gh-offline, služba nejde / špatná konfigurace = gh-auth-server.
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

  /** Záznam tokenů z odpovědi služby. @param {any} d @param {number} t @param {string} u @returns {AppRecord} */
  function appRecord(d, t, u) {
    if (!ANY_TOKEN_RE.test(d.access_token)) throw new LC.sync.SyncError('gh-auth-server');
    const rt = typeof d.refresh_token === 'string' && ANY_TOKEN_RE.test(d.refresh_token) ? d.refresh_token : null;
    const ae = num(d.expires_in);
    const re = num(d.refresh_token_expires_in);
    return { k: 'app', at: d.access_token, ae: ae ? t + ae * 1000 : null, rt, re: rt && re ? t + re * 1000 : null, u };
  }

  /**
   * Dokončení přihlášení (tech 5.2 bod 4): ověří state (přesná shoda, max. 10 min) a vymění kód za
   * tokeny. Vrátí záznam tokenů, NEUKLÁDÁ ho: uloží ho volající (saveApp), jen když tok mezitím nikdo
   * nezrušil (Odhlásit / Zrušit během „Dokončuji…“), a při přechodu z vlastního tokenu až po volbě
   * repa (UX 4.1, kontrola D1). Rozpracované přihlášení se smaže vždy. Chyby (SyncError): gh-login-denied (zrušeno na
   * GitHubu), gh-login-state (cizí/starý/chybějící state – nic se neposílá), gh-login-failed (kód
   * neplatí, chyba na GitHubu), gh-auth-server (služba nejde), gh-offline.
   * @param {{ session: StorageLike, storage: StorageLike, config: GithubConfig, origin: string,
   *   ret: NonNullable<ReturnType<typeof parseReturn>>, fetch?: FetchLike, now?: () => number }} o
   * @returns {Promise<AppRecord>}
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
    return appRecord(out.data, now(), '');
  }

  /** Smaže rozpracované přihlášení a příznak instalace (odhlášení). @param {StorageLike} session */
  function forgetLogin(session) {
    session.removeItem(LOGIN_KEY);
    session.removeItem(INSTALL_KEY);
  }

  /**
   * Aplikace už uživatele na instalaci poslala (v posledních 30 min)? Jinak si to poznamená a vrátí
   * false: na instalaci se jde sám jen jednou za pokus (tech 5.4, žádná smyčka).
   * @param {StorageLike} session @param {number} t
   */
  function installTried(session, t) {
    const v = Number(session.getItem(INSTALL_KEY) || '0');
    if (v && t - v >= 0 && t - v < INSTALL_MAX_MS) return true;
    session.setItem(INSTALL_KEY, String(t));
    return false;
  }

  /**
   * Přihlášení pro gh.js. `token` = pevný token (ověření ve formuláři před uložením), jinak uložený.
   * U přihlášení přes aplikaci obnova (tech 5.5): token() obnoví 5 min před vypršením, refresh() po 401
   * (jednou na request, hlídá gh.js). Obnova pod navigator.locks 'lyricon-auth' a uvnitř zámku znovu
   * přečte úložiště: obnovila-li mezitím jiná karta, jen použije nový token (refresh token je
   * jednorázový). Bez Web Locks se při bad_refresh ještě jednou podívá do úložiště.
   * Chyby: gh-auth (nic uloženo), gh-login-expired (obnova odmítnuta nebo refresh token vypršel),
   * gh-auth-server (služba nejde), gh-offline.
   * @param {StorageLike} storage @param {string} [token]
   * @param {{ fetch?: FetchLike, locks?: any, now?: () => number, config?: GithubConfig | null, origin?: string }} [opts]
   * @returns {Auth}
   */
  function createAuth(storage, token, opts = {}) {
    const SyncError = () => LC.sync.SyncError;
    const now = opts.now || (() => Date.now());
    const doFetch = opts.fetch || ((u, i) => globalThis.fetch(u, i));
    /** Obnova v této kartě, která právě běží (dvě volání naráz = jedna obnova). @type {Promise<string> | null} */
    let inflight = null;

    /** @param {AppRecord} r */
    const fresh = (r) => r.ae === null || r.ae - now() > REFRESH_BEFORE_MS;

    /**
     * Je v úložišti pořád ten záznam, ze kterého obnova vyšla? Během čekání na službu se mohl uživatel
     * odhlásit (i v jiné kartě), přejít na vlastní token nebo se přihlásit znovu: pak obnova nesmí nic
     * zapsat (review kola 1, B1). @param {AppRecord} cur
     */
    function still(cur) {
      const r = read(storage);
      return !!r && r.k === 'app' && r.x !== 1 && r.at === cur.at && r.rt === cur.rt;
    }

    /** @param {string} u */
    function markExpired(u) {
      try {
        write(storage, { k: 'app', x: 1, u });
      } catch {
        /* plné úložiště: aspoň výjimka */
      }
      return new (SyncError())('gh-login-expired');
    }

    /** Obnova pod zámkem; `seen` = token, který je zastaralý / dostal 401. @param {string} seen @returns {Promise<string>} */
    async function renew(seen) {
      const run = async () => {
        const cur = read(storage);
        if (!cur) throw new (SyncError())('gh-auth');
        if (cur.k !== 'app') return cur.at;
        if (cur.x === 1) throw new (SyncError())('gh-login-expired');
        if (cur.at !== seen && fresh(cur)) return cur.at; // obnovila jiná karta
        if (!cur.rt || (cur.re !== null && cur.re <= now())) throw markExpired(cur.u);
        if (!opts.config || !opts.origin) throw new (SyncError())('gh-auth-server');
        const out = await post(doFetch, opts.origin + REFRESH_PATH, { client_id: opts.config.clientId, refresh_token: cur.rt });
        if (!out.ok) {
          if (out.error !== 'bad_refresh') throw new (SyncError())('gh-auth-server');
          // Bez Web Locks mohla obnovit jiná karta mezi naším čtením a požadavkem.
          const again = read(storage);
          if (again && again.k === 'app' && again.x !== 1 && again.rt !== cur.rt) return again.at;
          if (!still(cur)) throw new (SyncError())('gh-auth');
          throw markExpired(cur.u);
        }
        const rec = appRecord(out.data, now(), cur.u);
        // Odhlášeno (nebo jiné přihlášení) během čekání na službu: nový pár zahodit, nic nezapsat.
        if (!still(cur)) throw new (SyncError())('gh-auth');
        write(storage, rec);
        return rec.at;
      };
      if (inflight) return inflight;
      const p = opts.locks && typeof opts.locks.request === 'function' ? opts.locks.request('lyricon-auth', run) : run();
      inflight = p;
      try {
        return await p;
      } finally {
        if (inflight === p) inflight = null;
      }
    }

    return {
      async token() {
        if (token) return token;
        const r = read(storage);
        if (!r) throw new (SyncError())('gh-auth');
        if (r.k === 'pat') return r.at;
        if (r.x === 1) throw new (SyncError())('gh-login-expired');
        if (fresh(r)) return r.at;
        return renew(r.at);
      },
      /** Po 401: obnovit (true = je nový token, request zopakovat). Vlastní token obnovit nejde. @param {string} [failed] */
      async refresh(failed) {
        if (token) return false;
        const r = read(storage);
        if (!r || r.k !== 'app') return false;
        if (r.x === 1) throw new (SyncError())('gh-login-expired');
        const next = await renew(failed || r.at);
        return next !== failed;
      },
    };
  }

  const api = {
    createAuth, clean, validToken, kind, has, via, expired, user, setUser, savePat, saveApp, switchToApp, forget,
    loginConfig, appName, installUrl, challengeOf, base64url, begin, parseReturn, backUrl, finish, forgetLogin, installTried, readLogin,
    KEY, LOGIN_KEY, INSTALL_KEY, CALLBACK_PATH, LOGIN_MAX_MS, REFRESH_BEFORE_MS,
  };
  LC.auth = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
