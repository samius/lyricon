// @ts-check
// Poskytovatel úložiště GitHub (tech v2.0 kap. 1.1, 2, 3): soubory písní v repu uživatele přes
// REST Contents API přímo z prohlížeče na https://api.github.com (CSP connect-src). O písních nic
// neví, jen přenáší soubory `<složka>/songs/<jméno>` (rozhraní Provider v sync.js).
//  - check(): repo (id, soukromé, archivované), větev, README ve složce (zároveň zkouška zápisu).
//  - list(): výpis složky songs s If-None-Match (304 = beze změny, nepočítá se do limitu);
//    list({ fresh: true }) podmínku neposílá. ETag si pamatuje přes onEtag (nastavení lyricon:sync);
//    env.etag jako funkce = ETag se čte při každém výpisu (jiná karta ho mohla zahodit).
//  - read(): blob podle sha (verze se nemění); write()/remove(): 1 request = 1 commit, kontrola sha
//    na jeden soubor (409/422 = conflict).
//  - id() = číselné id repa + větev + složka: jiná větev nebo složka = jiné úložiště (slučování).
//  - Vždy fetch(…, { cache: 'no-store' }) (API posílá max-age=60). Vyhazuje jen SyncError: síťová
//    chyba = gh-offline, kódy chyb podle tech v1.1 kap. 5. Token se nikdy nedostane do chyby.
(function (LC) {
  'use strict';

  const API = 'https://api.github.com';
  const API_VERSION = '2022-11-28';
  /** Výpis složky vrací nejvýš 1 000 položek (tech 3.1). */
  const MAX_FILES = 1000;
  const SONGS = 'songs';
  const README = 'README.md';
  const DEFAULT_DIR = 'lyricon';
  const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
  const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
  const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
  const FILE_RE = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;
  const SHA_RE = /^[0-9a-f]{40,64}$/;

  /** README ve složce písní (tech kap. 2): co tam je a že to spravuje aplikace. */
  const README_TEXT = [
    '# Texty písní z Lyricon',
    '',
    'Tuto složku spravuje aplikace Lyricon. Každá píseň je jeden soubor `songs/<id>.lyricon`',
    '(čitelný JSON). Uložení písně v aplikaci = commit, historie verzí písně je historie jejího souboru.',
    '',
    'Soubory needituj ručně, nebo jen opatrně: soubor, který aplikace nedokáže přečíst, ukáže jako',
    'poškozený a nic s ním nedělá (nesmaže ho ani nepřepíše).',
    '',
  ].join('\n');

  /**
   * Repo z pole formuláře: `vlastník/repo`, adresa https://github.com/vlastník/repo (i s .git,
   * lomítkem nebo cestou navíc) nebo git@github.com:vlastník/repo.git. Jinak null.
   * @param {string} input @returns {{ owner: string, repo: string } | null}
   */
  function parseRepo(input) {
    let s = String(input || '').trim();
    s = s.replace(/^git@github\.com:/i, '').replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '');
    s = s.replace(/[?#].*$/, '');
    const parts = s.split('/').filter((p) => p !== '');
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..') return null;
    return { owner, repo };
  }

  /**
   * Složka v repu: znaky [A-Za-z0-9._-] a `/`, bez `..` a skrytých složek; lomítka na začátku
   * a konci se odříznou. Prázdná = kořen repa. Neplatná = null.
   * @param {string} input
   */
  function normDir(input) {
    const s = String(input || '').trim().replace(/^\/+|\/+$/g, '');
    if (s === '') return '';
    if (s.length > 200) return null;
    const parts = s.split('/');
    return parts.every((p) => SEGMENT_RE.test(p) && !p.startsWith('.')) ? s : null;
  }

  /**
   * Větev: prázdná = výchozí větev repa. Zjednodušená pravidla gitu (bez mezer, `..`, `~^:?*[\`,
   * lomítka na kraji, `.lock`). Neplatná = null.
   * @param {string} input
   */
  function normBranch(input) {
    const s = String(input || '').trim();
    if (s === '') return '';
    if (s.length > 250 || /[\s~^:?*[\\\x00-\x1f\x7f]|\.\.|@\{|\/\/|^[/.-]|[/.]$|\.lock$/.test(s)) return null;
    return s;
  }

  /** UTF-8 → Base64 (obsah souboru pro Contents API). @param {string} text */
  function base64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  /** Cesta v URL: každý díl zvlášť zakódovaný. @param {string} p */
  function enc(p) {
    return p.split('/').map(encodeURIComponent).join('/');
  }

  /**
   * Nastavení připojení v localStorage `lyricon:sync` (tech 1.2). Token v něm není (auth.js).
   * @typedef {{ p: 'github', owner: string, repo: string, branch: string, dir: string, rid: number,
   *   etag: string | null, at: number, via: 'pat' | 'app', txt?: 0 | 1, inst?: number, nr?: number }} GhConfig
   *   txt = 1: vedle každé písně i čitelný `txt/<id>.txt` (tech kap. 2, výchozí vypnuto); via = jak je
   *   uživatel přihlášený (app = GitHub App, pat = vlastní token); inst = id instalace GitHub App
   *   (tech 5.4), nr = k kolika repům má aplikace přístup (Změnit repo jen při víc než jednom, UX 5.5)
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} StorageLike
   */

  /** @param {StorageLike} storage @returns {GhConfig | null} */
  function readConfig(storage) {
    let o;
    try {
      o = JSON.parse(storage.getItem(LC.sync.CONFIG_KEY) || 'null');
    } catch {
      return null;
    }
    if (!o || o.p !== 'github' || typeof o.rid !== 'number') return null;
    const repo = parseRepo(String(o.owner) + '/' + String(o.repo));
    const dir = normDir(String(o.dir ?? DEFAULT_DIR));
    const branch = normBranch(String(o.branch || ''));
    if (!repo || dir === null || branch === null) return null;
    return {
      p: 'github', owner: repo.owner, repo: repo.repo, branch, dir, rid: o.rid,
      etag: typeof o.etag === 'string' ? o.etag : null, at: typeof o.at === 'number' ? o.at : 0, via: o.via === 'app' ? 'app' : 'pat',
      txt: o.txt === 1 ? 1 : 0,
      ...(typeof o.inst === 'number' ? { inst: o.inst } : {}),
      ...(typeof o.nr === 'number' ? { nr: o.nr } : {}),
    };
  }

  /** @param {StorageLike} storage @param {GhConfig} cfg */
  function writeConfig(storage, cfg) {
    storage.setItem(LC.sync.CONFIG_KEY, JSON.stringify(cfg));
  }

  /** Změní pole uloženého nastavení (ETag, čas synchronizace); bez nastavení nic. @param {StorageLike} storage @param {Partial<GhConfig>} patch */
  function patchConfig(storage, patch) {
    const cfg = readConfig(storage);
    if (!cfg) return;
    try {
      writeConfig(storage, { ...cfg, ...patch });
    } catch {
      /* plné úložiště: ETag/čas se jen nezapamatuje */
    }
  }

  /** Adresa složky písní na GitHubu (Otevřít na GitHubu). @param {{ owner: string, repo: string, branch: string, dir: string }} c */
  function webUrl(c) {
    const base = 'https://github.com/' + enc(c.owner) + '/' + enc(c.repo);
    if (!c.dir && !c.branch) return base;
    return base + '/tree/' + (c.branch ? enc(c.branch) : 'HEAD') + (c.dir ? '/' + enc(c.dir) : '');
  }

  /**
   * @param {{
   *   fetch?: (url: string, init: RequestInit) => Promise<Response>,
   *   auth: { token(): Promise<string>, refresh(): Promise<boolean> },
   *   owner: string, repo: string, branch?: string, dir?: string, rid?: number | null,
   *   etag?: string | null, onEtag?: (etag: string | null) => void, now?: () => number,
   * }} env
   */
  /**
   * Volání API sdílené repem i účtem: hlavičky, no-store, po 401 jednou obnova přihlášení (tech 5.5)
   * a opakování, převod chyb na SyncError.
   * @param {{ fetch?: (url: string, init: RequestInit) => Promise<Response>, auth: { token(): Promise<string>, refresh(failed?: string): Promise<boolean> }, now?: () => number }} env
   */
  function makeApi(env) {
    const SyncError = LC.sync.SyncError;
    const doFetch = env.fetch || ((url, init) => globalThis.fetch(url, init));
    const now = env.now || (() => Date.now());

    /**
     * Jeden request na API. Síťová chyba (TypeError z fetch, přerušení) = gh-offline. 401 = jednou
     * obnovit přihlášení (jen GitHub App) a zopakovat.
     * @param {string} method @param {string} path
     * @param {{ body?: object, accept?: string, ifNoneMatch?: string | null }} [opts] @param {boolean} [retried]
     * @returns {Promise<Response>}
     */
    async function call(method, path, opts = {}, retried = false) {
      const token = await env.auth.token();
      /** @type {Record<string, string>} */
      const headers = {
        Accept: opts.accept || 'application/vnd.github+json',
        'X-GitHub-Api-Version': API_VERSION,
        Authorization: 'Bearer ' + token,
      };
      if (opts.ifNoneMatch) headers['If-None-Match'] = opts.ifNoneMatch;
      if (opts.body) headers['Content-Type'] = 'application/json';
      let res;
      try {
        res = await doFetch(API + path, {
          method, headers, body: opts.body ? JSON.stringify(opts.body) : undefined,
          cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        });
      } catch {
        throw new SyncError('gh-offline');
      }
      if (res.status === 401 && !retried && (await env.auth.refresh(token))) return call(method, path, opts, true);
      return res;
    }

    /** Tělo odpovědi jako JSON; nečitelné = gh-server. @param {Response} res */
    async function json(res) {
      try {
        return await res.json();
      } catch {
        throw new SyncError('gh-server', { status: res.status });
      }
    }

    /** Zpráva z těla chybové odpovědi (jen pro rozlišení druhu chyby, nikam se nezobrazuje). @param {Response} res */
    async function message(res) {
      try {
        const j = await res.json();
        return j && typeof j.message === 'string' ? j.message : '';
      } catch {
        return '';
      }
    }

    /**
     * Chyba z odpovědi, která není úspěch ani stav, který volající řeší sám.
     * @param {Response} res @returns {Promise<InstanceType<typeof SyncError>>}
     */
    async function failure(res) {
      const st = res.status;
      if (st === 401) return new SyncError('gh-auth', { status: st });
      if (st === 403 || st === 429) {
        const remaining = res.headers.get('x-ratelimit-remaining');
        const retry = Number(res.headers.get('retry-after'));
        const reset = Number(res.headers.get('x-ratelimit-reset'));
        const msg = await message(res);
        if (st === 429 || remaining === '0' || retry > 0 || /rate limit/i.test(msg)) {
          const retryAt = retry > 0 ? now() + retry * 1000 : reset > 0 ? reset * 1000 : now() + 60000;
          return new SyncError('gh-rate', { status: st, retryAt });
        }
        if (/archiv/i.test(msg)) return new SyncError('gh-readonly', { status: st });
        return new SyncError('gh-forbidden', { status: st });
      }
      return new SyncError('gh-server', { status: st });
    }

    return { call, json, failure };
  }

  /**
   * @param {{
   *   fetch?: (url: string, init: RequestInit) => Promise<Response>,
   *   auth: { token(): Promise<string>, refresh(failed?: string): Promise<boolean> },
   *   owner: string, repo: string, branch?: string, dir?: string, rid?: number | null,
   *   etag?: string | null | (() => string | null), onEtag?: (etag: string | null) => void, now?: () => number,
   * }} env
   */
  function createGitHub(env) {
    const SyncError = LC.sync.SyncError;
    const { call, json, failure } = makeApi(env);
    const owner = env.owner;
    const repo = env.repo;
    const branch = env.branch || '';
    const dir = env.dir === undefined ? DEFAULT_DIR : env.dir;
    let rid = env.rid ?? null;
    const readEtag = typeof env.etag === 'function' ? env.etag : null;
    let etag = typeof env.etag === 'string' ? env.etag : null;
    const repoPath = '/repos/' + enc(owner) + '/' + enc(repo);
    const songsDir = dir ? dir + '/' + SONGS : SONGS;
    const refQuery = branch ? '?ref=' + encodeURIComponent(branch) : '';

    /** @param {string | null} v */
    function setEtag(v) {
      if (v === etag) return;
      etag = v;
      if (env.onEtag) env.onEtag(v);
    }

    /** Proč složka chybí: repo nebo větev neexistuje (jinak prostě prázdná knihovna). */
    async function whyMissing() {
      const res = await call('GET', repoPath);
      if (res.status === 404) throw new SyncError('gh-not-found', { status: 404 });
      if (!res.ok) throw await failure(res);
      if (!branch) return;
      const b = await call('GET', repoPath + '/branches/' + enc(branch));
      if (b.status === 404) throw new SyncError('gh-branch', { status: 404 });
      if (!b.ok) throw await failure(b);
    }

    /** @param {string} name */
    function songPath(name) {
      if (!FILE_RE.test(name)) throw new SyncError('gh-server');
      return repoPath + '/contents/' + enc(songsDir + '/' + name);
    }

    /**
     * Repo: id, viditelnost, archivace, výchozí větev, právo zápisu (u user tokenu).
     * @returns {Promise<{ rid: number, private: boolean, archived: boolean, defaultBranch: string, fullName: string, push: boolean | null }>}
     */
    async function inspect() {
      const res = await call('GET', repoPath);
      if (res.status === 404) throw new SyncError('gh-not-found', { status: 404 });
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      if (!j || typeof j.id !== 'number') throw new SyncError('gh-server', { status: res.status });
      rid = j.id;
      return {
        rid: j.id,
        private: j.private === true,
        archived: j.archived === true,
        defaultBranch: typeof j.default_branch === 'string' ? j.default_branch : '',
        fullName: typeof j.full_name === 'string' ? j.full_name : owner + '/' + repo,
        push: j.permissions && typeof j.permissions.push === 'boolean' ? j.permissions.push : null,
      };
    }

    /**
     * Ověření před připojením: repo (inspect, nebo už zjištěné `info`), archivace, větev a README
     * ve složce (když chybí, vytvoří ho – tím se ověří i právo zápisu, tech 2 a 3.1).
     * @param {Awaited<ReturnType<typeof inspect>>} [known]
     */
    async function check(known) {
      const info = known || (await inspect());
      if (info.archived) throw new SyncError('gh-readonly');
      if (info.push === false) throw new SyncError('gh-forbidden');
      if (branch) {
        const b = await call('GET', repoPath + '/branches/' + enc(branch));
        if (b.status === 404) throw new SyncError('gh-branch', { status: 404 });
        if (!b.ok) throw await failure(b);
      }
      const path = repoPath + '/contents/' + enc(dir ? dir + '/' + README : README);
      const got = await call('GET', path + refQuery);
      if (got.ok) return info;
      if (got.status !== 404) throw await failure(got);
      /** @type {Record<string, string>} */
      const body = { message: 'lyricon: README', content: base64(README_TEXT) };
      if (branch) body.branch = branch;
      const put = await call('PUT', path, { body });
      if (put.ok || put.status === 422) return info; // 422 = mezitím ho založilo jiné zařízení
      if (put.status === 409) throw new SyncError('gh-empty', { status: 409 });
      if (put.status === 404) throw new SyncError(branch ? 'gh-branch' : 'gh-forbidden', { status: 404 });
      throw await failure(put);
    }

    /** Cesta odvozeného souboru (relativně ke složce, např. txt/<id>.txt). @param {string} p */
    function derivedPath(p) {
      const parts = p.split('/');
      if (!parts.length || parts.length > 2 || !parts.every((x) => SEGMENT_RE.test(x) && x !== '.' && x !== '..') || !FILE_RE.test(parts[parts.length - 1])) throw new SyncError('gh-server');
      return repoPath + '/contents/' + enc(dir ? dir + '/' + p : p);
    }

    /** sha souboru, nebo null, když chybí. @param {string} path */
    async function shaOf(path) {
      const res = await call('GET', path + refQuery);
      if (res.status === 404) return null;
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      return j && typeof j.sha === 'string' ? j.sha : null;
    }

    return {
      kind: 'github',
      id: () => (rid === null ? owner + '/' + repo : String(rid)) + ':' + branch + ':' + dir,
      inspect,
      check,
      /** @param {{ fresh?: boolean }} [opts] */
      async list(opts = {}) {
        // Sdílené nastavení: zápis nebo smazání v jiné kartě ETag zahodil, starý ETag z paměti by
        // smazání na GitHubu schoval za 304.
        if (readEtag) etag = readEtag();
        const res = await call('GET', repoPath + '/contents/' + enc(songsDir) + refQuery, { ifNoneMatch: opts.fresh ? null : etag });
        if (res.status === 304) return { changed: false };
        if (res.status === 404) {
          await whyMissing();
          setEtag(null);
          return { changed: true, files: [] };
        }
        if (!res.ok) throw await failure(res);
        const j = await json(res);
        if (!Array.isArray(j)) throw new SyncError('gh-server', { status: res.status });
        if (j.length >= MAX_FILES) throw new SyncError('gh-too-many');
        const files = [];
        for (const e of j) {
          if (!e || e.type !== 'file' || typeof e.name !== 'string' || typeof e.sha !== 'string') continue;
          files.push({ name: e.name, rev: e.sha, size: typeof e.size === 'number' ? e.size : undefined });
        }
        setEtag(res.headers.get('etag'));
        return { changed: true, files };
      },
      /** @param {string} name @param {string} rev */
      async read(name, rev) {
        if (!SHA_RE.test(rev) || !FILE_RE.test(name)) throw new SyncError('gh-server');
        const res = await call('GET', repoPath + '/git/blobs/' + rev, { accept: 'application/vnd.github.raw+json' });
        if (res.status === 404) throw new SyncError('gh-not-found', { status: 404 });
        if (!res.ok) throw await failure(res);
        try {
          return await res.text();
        } catch {
          throw new SyncError('gh-offline');
        }
      },
      /** @param {string} name @param {string} text @param {string | null} baseRev @param {string} msg */
      async write(name, text, baseRev, msg) {
        /** @type {Record<string, string>} */
        const body = { message: msg, content: base64(text) };
        if (baseRev) body.sha = baseRev;
        if (branch) body.branch = branch;
        const res = await call('PUT', songPath(name), { body });
        if (res.status === 409 || res.status === 422) throw new SyncError('conflict', { status: res.status });
        if (res.status === 404) throw new SyncError(branch ? 'gh-branch' : 'gh-not-found', { status: 404 });
        if (!res.ok) throw await failure(res);
        // Vlastní zápis změnil složku: ETag výpisu ji už nepopisuje. Kdyby ji někdo vrátil do stavu
        // výpisu (smazal tento soubor), 304 by smazání schovalo – příští výpis půjde bez podmínky.
        setEtag(null);
        const j = await json(res);
        const sha = j && j.content && j.content.sha;
        if (typeof sha !== 'string') throw new SyncError('gh-server', { status: res.status });
        return { rev: sha };
      },
      /** @param {string} name @param {string} baseRev @param {string} msg */
      async remove(name, baseRev, msg) {
        /** @type {Record<string, string>} */
        const body = { message: msg, sha: baseRev };
        if (branch) body.branch = branch;
        const res = await call('DELETE', songPath(name), { body });
        if (res.status === 404) {
          setEtag(null); // už smazané – složka se od výpisu změnila i tak
          return;
        }
        if (res.status === 409 || res.status === 422) throw new SyncError('conflict', { status: res.status });
        if (!res.ok) throw await failure(res);
        setEtag(null); // jako u write: složka se změnila, ETag výpisu neplatí
      },
      /**
       * Odvozený soubor (čitelný TXT vedle písně): přepíše bez kontroly verze, commit jen když se
       * obsah opravdu změnil (sha blobu jako Git). Aplikace ho nikdy nečte.
       * @param {string} p cesta relativně ke složce @param {string} text @param {string} msg
       */
      async writeDerived(p, text, msg) {
        const path = derivedPath(p);
        const want = await blobSha(text);
        for (let attempt = 0; ; attempt++) {
          const sha = await shaOf(path);
          if (sha && sha === want) return;
          /** @type {Record<string, string>} */
          const body = { message: msg, content: base64(text) };
          if (sha) body.sha = sha;
          if (branch) body.branch = branch;
          const res = await call('PUT', path, { body });
          if (res.ok) return;
          // Mezitím ho zapsalo jiné zařízení: jednou znovu s novým sha.
          if ((res.status === 409 || res.status === 422) && attempt === 0) continue;
          throw await failure(res);
        }
      },
      /** Smaže odvozený soubor (chybí = v pořádku). @param {string} p @param {string} msg */
      async removeDerived(p, msg) {
        const path = derivedPath(p);
        for (let attempt = 0; ; attempt++) {
          const sha = await shaOf(path);
          if (!sha) return;
          /** @type {Record<string, string>} */
          const body = { message: msg, sha };
          if (branch) body.branch = branch;
          const res = await call('DELETE', path, { body });
          if (res.ok || res.status === 404) return;
          if ((res.status === 409 || res.status === 422) && attempt === 0) continue;
          throw await failure(res);
        }
      },
    };
  }

  /**
   * Účet přihlášený přes GitHub App (tech 5.4): kdo je přihlášený a ke kterým repům má aplikace
   * i uživatel přístup (instalace a jejich repa). Repo se pak připojí přes createGitHub jako dřív.
   * @param {{ fetch?: (url: string, init: RequestInit) => Promise<Response>, auth: { token(): Promise<string>, refresh(failed?: string): Promise<boolean> }, now?: () => number }} env
   */
  function createAccount(env) {
    const SyncError = LC.sync.SyncError;
    const { call, json, failure } = makeApi(env);
    /** Kolik stránek po 100 nejvýš (víc rep v jedné instalaci lyricon nepotřebuje). */
    const MAX_PAGES = 10;

    /** @param {string} path */
    async function get(path) {
      const res = await call('GET', path);
      if (!res.ok) throw await failure(res);
      return json(res);
    }

    return {
      /** Přihlášený účet (login). @returns {Promise<string>} */
      async user() {
        const j = await get('/user');
        if (!j || typeof j.login !== 'string' || !OWNER_RE.test(j.login)) throw new SyncError('gh-server');
        return j.login;
      },
      /**
       * Instalace aplikace, ke kterým má uživatel přístup. all = „All repositories“ (varování UX 3.3).
       * @returns {Promise<{ id: number, all: boolean, account: string }[]>}
       */
      async installations() {
        /** @type {{ id: number, all: boolean, account: string }[]} */
        const out = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
          const j = await get('/user/installations?per_page=100&page=' + page);
          const list = j && Array.isArray(j.installations) ? j.installations : null;
          if (!list) throw new SyncError('gh-server');
          for (const i of list) {
            if (!i || typeof i.id !== 'number') continue;
            out.push({ id: i.id, all: i.repository_selection === 'all', account: i.account && typeof i.account.login === 'string' ? i.account.login : '' });
          }
          if (list.length < 100) break;
        }
        return out;
      },
      /**
       * Repa jedné instalace (stránkování po 100). push = uživatel smí do repa zapisovat (GitHub ho
       * vrací v permissions; chybí = nevíme, ověří check() při připojení).
       * @param {number} inst
       * @returns {Promise<{ rid: number, owner: string, repo: string, private: boolean, inst: number, push: boolean }[]>}
       */
      async repos(inst) {
        /** @type {{ rid: number, owner: string, repo: string, private: boolean, inst: number, push: boolean }[]} */
        const out = [];
        for (let page = 1; page <= MAX_PAGES; page++) {
          const j = await get('/user/installations/' + encodeURIComponent(String(inst)) + '/repositories?per_page=100&page=' + page);
          const list = j && Array.isArray(j.repositories) ? j.repositories : null;
          if (!list) throw new SyncError('gh-server');
          for (const r of list) {
            const full = r && typeof r.full_name === 'string' ? parseRepo(r.full_name) : null;
            if (!full || typeof r.id !== 'number') continue;
            out.push({ rid: r.id, owner: full.owner, repo: full.repo, private: r.private === true, inst, push: !(r.permissions && r.permissions.push === false) });
          }
          if (list.length < 100) break;
        }
        return out;
      },
      /** Je v repu složka (předvýběr repa se složkou lyricon, UX 3.3)? Chyba = ne. @param {string} owner @param {string} repo @param {string} dir */
      async hasDir(owner, repo, dir) {
        try {
          const res = await call('GET', '/repos/' + enc(owner) + '/' + enc(repo) + '/contents/' + enc(dir));
          return res.ok;
        } catch {
          return false;
        }
      },
    };
  }

  /**
   * sha blobu jako Git (SHA-1 z „blob <bajty>\0“ + obsah v UTF-8); bez crypto.subtle null.
   * @param {string} text @returns {Promise<string | null>}
   */
  async function blobSha(text) {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle) return null;
    const body = new TextEncoder().encode(text);
    const head = new TextEncoder().encode('blob ' + body.length + '\0');
    const all = new Uint8Array(head.length + body.length);
    all.set(head);
    all.set(body, head.length);
    try {
      const buf = await subtle.digest('SHA-1', all);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return null;
    }
  }

  const api = {
    createGitHub, createAccount, parseRepo, normDir, normBranch, base64, readConfig, writeConfig, patchConfig, webUrl, blobSha,
    API, DEFAULT_DIR, MAX_FILES, README_TEXT,
  };
  LC.gh = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
