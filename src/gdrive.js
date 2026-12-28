// @ts-check
// Poskytovatel úložiště Google Disk (rozhraní Provider v sync.js): soubory písní `<id>.lyricon` ve
// složce „Lyricon“ na Disku uživatele, přímo z prohlížeče na https://www.googleapis.com (CSP
// connect-src). Oprávnění jen drive.file: Lyricon vidí jen soubory, které sám vytvořil. O písních nic
// neví, jen přenáší soubory. Jediné místo s fetch na Google (lint).
//  - Složka: aplikace ji založí v kořeni Disku s appProperties {lyricon: "library"}; na novém zařízení
//    ji najde podle appProperties (drive.file vrátí jen složky, které Lyricon vytvořil), takže funguje
//    i po přejmenování nebo přesunu. Víc takových složek (souběžné první přihlášení na dvou
//    zařízeních) = nejstarší. Uložená je podle id; prepare() na začátku každého průchodu ověří, že
//    existuje a není v koši – jinak najde jinou / založí novou (id() se změní → sync.js zahodí záznamy
//    a jen slučuje, nikdy „co chybí, smaž“).
//  - Dvě složky po souběžném prvním připojení (Disk čerstvou složku druhého zařízení ještě nevypsal):
//    prepare() při startu synchronizace a pak nejvýš jednou za interval (env.scan, hlídá volající)
//    vypíše složky Lyriconu; je-li nejstarší jiná než uložená, přepne se na ni (`unified`) a sync.js
//    sloučí jako u jiného úložiště. Mladší složka zůstane na Disku beze změny (nic do koše).
//  - rev = headRevisionId souboru (verze obsahu; změna metadat ho nemění). read(name, rev) čte přesně
//    tuto verzi (revisions/<rev>?alt=media), takže jde přečíst i poslední dorovnaná verze pro slučování;
//    zmizelá revize = gh-not-found (sync.js pak udělá kopii).
//  - CAS zápisu (podmíněný zápis): Drive API v3 podmíněný zápis nemá, proto obsah a smazání jdou přes
//    Drive API v2 s If-Match: nejdřív v2 files.get (etag + headRevisionId) – jiná revize než baseRev =
//    conflict, pak PUT/PATCH v2 s If-Match: <etag> – mezitím jiný zápis = 412 = conflict. Etag se bere
//    jen z odpovědí v2 a nikdy z v3. Když v2 neodpovídá jako API (404 souboru, který podle v3 existuje,
//    410), zápis skončí chybou gh-server a nic se nepřepíše – žádný zápis bez kontroly verze.
//  - Nový soubor (baseRev null) přes v3 multipart. Souběh dvou zařízení (dva soubory se stejným
//    jménem): po založení se zkontroluje, jestli neexistuje starší se stejným jménem – pak se vlastní
//    přesune do koše a hlásí se conflict. Výpis bere pro jedno jméno vždy nejstarší soubor.
//  - Smazání = přesun do koše (trashed: true), nikdy trvale.
//  - Vyhazuje jen SyncError: síť = gh-offline, 401 po obnově = gh-auth, chybí drive.file = gd-scope,
//    plný Disk = gd-quota, limit = gh-rate, jinak gh-server. Token se nikdy nedostane do chyby.
(function (LC) {
  'use strict';

  const API = 'https://www.googleapis.com';
  const FOLDER_MIME = 'application/vnd.google-apps.folder';
  const FILE_MIME = 'application/json';
  const FOLDER_NAME = 'Lyricon';
  const APP_KEY = 'lyricon';
  const APP_VALUE = 'library';
  /** Stránek výpisu po 1 000 (víc písní lyricon zatím neumí ani u GitHubu). */
  const MAX_PAGES = 5;
  const ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
  const FILE_RE = /^[0-9a-z]{6,32}\.lyricon$/;
  const REV_RE = /^[A-Za-z0-9_./+=-]{1,300}$/;

  /**
   * Nastavení připojení v localStorage `lyricon:sync` (tech 1.2). Token v něm není (gauth.js).
   * @typedef {{ p: 'gdrive', fid: string, at: number }} DriveConfig
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} StorageLike
   */

  /** @param {StorageLike} storage @returns {DriveConfig | null} */
  function readConfig(storage) {
    let o;
    try {
      o = JSON.parse(storage.getItem(LC.sync.CONFIG_KEY) || 'null');
    } catch {
      return null;
    }
    if (!o || o.p !== 'gdrive' || typeof o.fid !== 'string' || !ID_RE.test(o.fid)) return null;
    return { p: 'gdrive', fid: o.fid, at: typeof o.at === 'number' ? o.at : 0 };
  }

  /** @param {StorageLike} storage @param {DriveConfig} cfg */
  function writeConfig(storage, cfg) {
    storage.setItem(LC.sync.CONFIG_KEY, JSON.stringify(cfg));
  }

  /** Změní pole uloženého nastavení; bez nastavení Disku nic. @param {StorageLike} storage @param {Partial<DriveConfig>} patch */
  function patchConfig(storage, patch) {
    const cfg = readConfig(storage);
    if (!cfg) return;
    try {
      writeConfig(storage, { ...cfg, ...patch });
    } catch {
      /* plné úložiště: čas se jen nezapamatuje */
    }
  }

  /** Složka na Google Disku (Otevřít na Google Disku). @param {string} fid */
  function folderUrl(fid) {
    return 'https://drive.google.com/drive/folders/' + encodeURIComponent(fid);
  }

  /** Řetězec do dotazu q (apostrof a zpětné lomítko escapovat). @param {string} s */
  function quote(s) {
    return "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  }

  /**
   * @param {{
   *   fetch?: (url: string, init: RequestInit) => Promise<Response>,
   *   auth: { token(): Promise<string>, refresh(failed?: string): Promise<boolean> },
   *   fid?: string | null,
   *   onFolder?: (fid: string) => void,
   *   scan?: { due(): boolean, done(): void },
   *   now?: () => number,
   * }} env fid = uložená složka (null = zatím žádná, locate ji najde nebo založí); onFolder = složka se
   *   změnila (prepare našel jinou nebo založil novou) – volající si ji uloží do nastavení; scan = má
   *   prepare vypsat složky a přejít na nejstarší (due), výpis proběhl (done); bez scan se nevypisují
   */
  function createDrive(env) {
    const SyncError = LC.sync.SyncError;
    const doFetch = env.fetch || ((url, init) => globalThis.fetch(url, init));
    const now = env.now || (() => Date.now());
    let fid = env.fid || null;
    /** Jméno souboru → id (z posledního výpisu). @type {Map<string, string>} */
    let ids = new Map();

    /**
     * Jeden request na API. Síťová chyba = gh-offline. 401 = jednou obnovit přihlášení a zopakovat.
     * @param {string} method @param {string} path
     * @param {{ body?: string, type?: string, ifMatch?: string }} [opts] @param {boolean} [retried]
     * @returns {Promise<Response>}
     */
    async function call(method, path, opts = {}, retried = false) {
      const token = await env.auth.token();
      /** @type {Record<string, string>} */
      const headers = { Authorization: 'Bearer ' + token };
      if (opts.type) headers['Content-Type'] = opts.type;
      if (opts.ifMatch) headers['If-Match'] = opts.ifMatch;
      let res;
      try {
        res = await doFetch(API + path, {
          method, headers, body: opts.body, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        });
      } catch {
        throw new SyncError('gh-offline');
      }
      if (res.status === 401 && !retried && (await env.auth.refresh(token))) return call(method, path, opts, true);
      return res;
    }

    /** @param {Response} res */
    async function json(res) {
      try {
        return await res.json();
      } catch {
        throw new SyncError('gh-server', { status: res.status });
      }
    }

    /** Důvod chyby z těla odpovědi Googlu (error.errors[0].reason / error.status). @param {Response} res */
    async function reason(res) {
      try {
        const j = await res.json();
        const e = j && j.error;
        const r = e && Array.isArray(e.errors) && e.errors[0] && typeof e.errors[0].reason === 'string' ? e.errors[0].reason : '';
        const details = e && Array.isArray(e.details) ? e.details.map((/** @type {any} */ d) => (d && typeof d.reason === 'string' ? d.reason : '')).join(' ') : '';
        return [r, e && typeof e.status === 'string' ? e.status : '', details].join(' ');
      } catch {
        return '';
      }
    }

    /** Chyba z odpovědi, která není úspěch ani stav řešený volajícím. @param {Response} res */
    async function failure(res) {
      const st = res.status;
      if (st === 401) return new SyncError('gh-auth', { status: st });
      if (st === 403 || st === 429) {
        const why = await reason(res);
        if (/storageQuotaExceeded|quotaExceeded/i.test(why) && !/rateLimit/i.test(why)) return new SyncError('gd-quota', { status: st });
        if (/insufficient(Permissions|Scopes)|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(why)) return new SyncError('gd-scope', { status: st });
        if (st === 429 || /rateLimit|dailyLimit|RESOURCE_EXHAUSTED/i.test(why)) {
          const retry = Number(res.headers.get('retry-after'));
          return new SyncError('gh-rate', { status: st, retryAt: now() + (retry > 0 ? retry * 1000 : 60000) });
        }
        return new SyncError('gh-server', { status: st });
      }
      return new SyncError('gh-server', { status: st });
    }

    /**
     * Výpis v3 (stránkovaný), pole files: id, name, createdTime + `fields` navíc.
     * @param {string} q @param {string} fields @returns {Promise<any[]>}
     */
    async function query(q, fields) {
      const out = [];
      let page = '';
      for (let i = 0; i < MAX_PAGES; i++) {
        const params = new URLSearchParams({ q, fields: 'nextPageToken,files(id,name,createdTime' + (fields ? ',' + fields : '') + ')', pageSize: '1000', spaces: 'drive', orderBy: 'createdTime' });
        if (page) params.set('pageToken', page);
        const res = await call('GET', '/drive/v3/files?' + params.toString());
        if (!res.ok) throw await failure(res);
        const j = await json(res);
        if (!j || !Array.isArray(j.files)) throw new SyncError('gh-server', { status: res.status });
        for (const f of j.files) if (f && typeof f.id === 'string' && ID_RE.test(f.id) && typeof f.name === 'string') out.push(f);
        page = typeof j.nextPageToken === 'string' ? j.nextPageToken : '';
        if (!page) return out;
      }
      throw new SyncError('gh-too-many');
    }

    /** Nejstarší napřed (createdTime, při shodě id). @param {any} a @param {any} b */
    const older = (a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')) || String(a.id).localeCompare(String(b.id));

    /** Složky Lyriconu (appProperties), nejstarší první. */
    async function folders() {
      const q = 'mimeType = ' + quote(FOLDER_MIME) + ' and trashed = false and appProperties has { key=' + quote(APP_KEY) + ' and value=' + quote(APP_VALUE) + ' }';
      return (await query(q, '')).sort(older);
    }

    /** Založí složku Lyricon v kořeni Disku. @returns {Promise<string>} */
    async function createFolder() {
      const res = await call('POST', '/drive/v3/files?fields=id', {
        type: 'application/json; charset=UTF-8',
        body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME, parents: ['root'], appProperties: { [APP_KEY]: APP_VALUE } }),
      });
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      if (!j || typeof j.id !== 'string' || !ID_RE.test(j.id)) throw new SyncError('gh-server', { status: res.status });
      return j.id;
    }

    /** Do koše (vlastní soubor nebo prázdná složka po souběhu); chyba se spolkne. @param {string} id */
    async function trashQuietly(id) {
      try {
        await call('PATCH', '/drive/v3/files/' + encodeURIComponent(id) + '?fields=id', { type: 'application/json; charset=UTF-8', body: JSON.stringify({ trashed: true }) });
      } catch {
        /* zůstane navíc, nevadí */
      }
    }

    /**
     * Najde složku Lyricon (nejstarší), nebo ji založí. Po založení znovu hledá: založilo-li ji mezitím
     * i jiné zařízení, platí nejstarší a vlastní prázdná jde do koše.
     * @returns {Promise<{ fid: string, created: boolean }>}
     */
    async function locate() {
      const found = await folders();
      if (found.length) return { fid: found[0].id, created: false };
      const mine = await createFolder();
      const again = await folders();
      const first = again.length ? again[0].id : mine;
      if (first !== mine) {
        await trashQuietly(mine);
        return { fid: first, created: false };
      }
      return { fid: mine, created: true };
    }

    /** Přejde na jinou složku (seznam souborů se zahodí) a ohlásí ji volajícímu. @param {string} id */
    function use(id) {
      fid = id;
      ids = new Map();
      if (env.onFolder) env.onFolder(fid);
    }

    /** Existuje uložená složka a není v koši? */
    async function folderOk() {
      if (!fid) return false;
      const res = await call('GET', '/drive/v3/files/' + encodeURIComponent(fid) + '?fields=id,trashed');
      if (res.status === 404) return false;
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      return !!j && j.trashed !== true;
    }

    /** id souboru podle jména (výpis, jinak dotaz), nebo null. @param {string} name */
    async function fileId(name) {
      if (!FILE_RE.test(name)) throw new SyncError('gh-server');
      const known = ids.get(name);
      if (known) return known;
      if (!fid) return null;
      const list = (await query('name = ' + quote(name) + ' and ' + quote(fid) + ' in parents and trashed = false', '')).sort(older);
      if (!list.length) return null;
      ids.set(name, list[0].id);
      return list[0].id;
    }

    /**
     * Metadata pro CAS z Drive API v2: etag a headRevisionId, nebo null (soubor chybí nebo je v koši).
     * 404 z v2 u souboru, který podle v3 existuje = v2 nefunguje → gh-server (nic se nezapíše naslepo).
     * @param {string} id @returns {Promise<{ etag: string, rev: string } | null>}
     */
    async function casMeta(id) {
      const res = await call('GET', '/drive/v2/files/' + encodeURIComponent(id) + '?fields=etag,headRevisionId,labels/trashed');
      if (res.status === 404) {
        if (await existsV3(id)) throw new SyncError('gh-server', { status: 404 });
        return null;
      }
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      if (j && j.labels && j.labels.trashed === true) return null;
      if (!j || typeof j.etag !== 'string' || !j.etag || typeof j.headRevisionId !== 'string') throw new SyncError('gh-server', { status: res.status });
      return { etag: j.etag, rev: j.headRevisionId };
    }

    /** Soubor podle v3 existuje a není v koši? @param {string} id */
    async function existsV3(id) {
      const res = await call('GET', '/drive/v3/files/' + encodeURIComponent(id) + '?fields=id,trashed');
      if (res.status === 404) return false;
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      return !!j && j.trashed !== true;
    }

    return {
      kind: 'gdrive',
      id: () => fid || '',
      /** Aktuální složka (Otevřít na Google Disku). */
      folder: () => fid,
      locate,
      /**
       * Začátek průchodu (sync.js, před výpočtem sync-of): uložená složka existuje? Jinak najde jinou
       * složku Lyricon, nebo založí novou; `recreated` = založila se nová (UI to ohlásí). Když je výpis
       * složek na řadě (env.scan) a nejstarší složka Lyriconu je jiná než uložená, přejde na ni;
       * `unified` = přešla (UI to ohlásí). Mladší složky se nemění. Přechod jen když je uložená složka
       * ve výpisu; chyba výpisu (kromě gh-auth) průchod neshodí a výpis se zkusí příště.
       * @returns {Promise<{ recreated: boolean, unified?: boolean }>}
       */
      async prepare() {
        const scan = env.scan && env.scan.due() ? env.scan : null;
        if (await folderOk()) {
          if (!scan) return { recreated: false };
          /** @type {any[]} */
          let found;
          try {
            found = await folders();
          } catch (e) {
            // Výpis složek je jen pojistka: chyba neshodí průchod, zkusí se příště (done() se nevolá).
            // Neplatné přihlášení ale platí pro celý průchod.
            if (e && /** @type {any} */ (e).code === 'gh-auth') throw e;
            return { recreated: false };
          }
          scan.done();
          // Přepnout jen tehdy, když je uložená složka ve výpisu: jinak (zpoždění výpisu, složka bez
          // appProperties) by nejstarší z výpisu mohla být mladší než uložená.
          if (!found.length || found[0].id === fid || !found.some((f) => f.id === fid)) return { recreated: false };
          use(found[0].id);
          return { recreated: false, unified: true };
        }
        const had = !!fid;
        const loc = await locate();
        if (scan) scan.done();
        use(loc.fid);
        return { recreated: had && loc.created };
      },
      async check() {
        await this.prepare();
      },
      /** @param {{ fresh?: boolean }} [_opts] Disk podmíněný výpis nemá: vždy úplný. */
      async list(_opts = {}) {
        if (!fid) throw new SyncError('gh-server');
        const list = await query(quote(fid) + ' in parents and trashed = false and mimeType != ' + quote(FOLDER_MIME), 'headRevisionId,size');
        list.sort(older);
        /** @type {Map<string, string>} */
        const next = new Map();
        const files = [];
        for (const f of list) {
          // Dva soubory se stejným jménem (souběh): platí nejstarší.
          if (next.has(f.name) || typeof f.headRevisionId !== 'string' || !REV_RE.test(f.headRevisionId)) continue;
          next.set(f.name, f.id);
          const size = Number(f.size);
          files.push({ name: f.name, rev: f.headRevisionId, size: Number.isFinite(size) ? size : undefined });
        }
        ids = next;
        return { changed: true, files };
      },
      /** @param {string} name @param {string} rev */
      async read(name, rev) {
        if (!REV_RE.test(rev)) throw new SyncError('gh-server');
        const id = await fileId(name);
        if (!id) throw new SyncError('gh-not-found', { status: 404 });
        const res = await call('GET', '/drive/v3/files/' + encodeURIComponent(id) + '/revisions/' + encodeURIComponent(rev) + '?alt=media');
        if (res.status === 404) throw new SyncError('gh-not-found', { status: 404 });
        if (!res.ok) throw await failure(res);
        try {
          return await res.text();
        } catch {
          throw new SyncError('gh-offline');
        }
      },
      /** @param {string} name @param {string} text @param {string | null} baseRev @param {string} _msg */
      async write(name, text, baseRev, _msg) {
        if (!fid) throw new SyncError('gh-server');
        const id = await fileId(name);
        if (baseRev === null) {
          if (id) throw new SyncError('conflict');
          return create(name, text);
        }
        if (!id) throw new SyncError('conflict');
        const meta = await casMeta(id);
        if (!meta || meta.rev !== baseRev) throw new SyncError('conflict');
        const res = await call('PUT', '/upload/drive/v2/files/' + encodeURIComponent(id) + '?uploadType=media&fields=etag,headRevisionId', { type: FILE_MIME, body: text, ifMatch: meta.etag });
        if (res.status === 412) throw new SyncError('conflict', { status: 412 });
        if (res.status === 404 || res.status === 410) throw new SyncError('gh-server', { status: res.status });
        if (!res.ok) throw await failure(res);
        const j = await json(res);
        if (!j || typeof j.headRevisionId !== 'string' || !REV_RE.test(j.headRevisionId)) throw new SyncError('gh-server', { status: res.status });
        return { rev: j.headRevisionId };
      },
      /** Do koše s kontrolou verze (v2 PATCH s If-Match). @param {string} name @param {string} baseRev @param {string} _msg */
      async remove(name, baseRev, _msg) {
        const id = await fileId(name);
        if (!id) return;
        const meta = await casMeta(id);
        if (!meta) {
          ids.delete(name);
          return;
        }
        if (meta.rev !== baseRev) throw new SyncError('conflict');
        const res = await call('PATCH', '/drive/v2/files/' + encodeURIComponent(id) + '?fields=etag', { type: 'application/json; charset=UTF-8', body: JSON.stringify({ labels: { trashed: true } }), ifMatch: meta.etag });
        if (res.status === 412) throw new SyncError('conflict', { status: 412 });
        if (res.status === 404 || res.status === 410) throw new SyncError('gh-server', { status: res.status });
        if (!res.ok) throw await failure(res);
        ids.delete(name);
      },
    };

    /**
     * Nový soubor (v3 multipart). Souběh: starší soubor se stejným jménem = vlastní do koše, conflict.
     * @param {string} name @param {string} text
     */
    async function create(name, text) {
      const boundary = 'lyricon-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      const meta = JSON.stringify({ name, parents: [fid], mimeType: FILE_MIME });
      const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + boundary +
        '\r\nContent-Type: ' + FILE_MIME + '\r\n\r\n' + text + '\r\n--' + boundary + '--';
      const res = await call('POST', '/upload/drive/v3/files?uploadType=multipart&fields=id,headRevisionId,createdTime', { type: 'multipart/related; boundary=' + boundary, body });
      if (!res.ok) throw await failure(res);
      const j = await json(res);
      if (!j || typeof j.id !== 'string' || !ID_RE.test(j.id) || typeof j.headRevisionId !== 'string' || !REV_RE.test(j.headRevisionId)) throw new SyncError('gh-server', { status: res.status });
      const same = (await query('name = ' + quote(name) + ' and ' + quote(/** @type {string} */ (fid)) + ' in parents and trashed = false', '')).sort(older);
      if (same.length && same[0].id !== j.id) {
        await trashQuietly(j.id);
        ids.set(name, same[0].id);
        throw new SyncError('conflict');
      }
      ids.set(name, j.id);
      return { rev: j.headRevisionId };
    }
  }

  const api = { createDrive, readConfig, writeConfig, patchConfig, folderUrl, API, FOLDER_NAME, APP_KEY, APP_VALUE };
  LC.gdrive = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
