'use strict';
// Falešné Google API (jen to, co volají src/gdrive.js, src/gauth.js a server/google-auth.mjs) pro unit
// testy i smoke. Nic nejde ven. Tokeny a soubory jsou vymyšlené.
//  - OAuth: authorize() vydá kód s PKCE (S256), token endpoint oauth2.googleapis.com/token
//    (oauthFetch – volá ho přihlašovací služba, form-urlencoded, client secret), access token 1 h,
//    refresh token bez rotace (jako Google), revoke() = uživatel odebral Lyriconu přístup v účtu Google
//    (refresh → invalid_grant, access token → 401).
//  - Drive v3: files.list s dotazem q (rodič, trashed, mimeType, name, appProperties), files.get,
//    files.create (složka JSON, soubor multipart), files.update (trashed), revisions.get alt=media.
//  - Drive v2 (podmíněný zápis): files.get vrací etag + headRevisionId, PUT /upload/drive/v2 a PATCH
//    s If-Match: jiný etag = 412 conditionNotMet. Etag se mění při každé změně (obsah i metadata),
//    headRevisionId jen při změně obsahu – jako u Googlu.
//  - Chyby: failing (502), rateLimited (403 rateLimitExceeded), quotaFull (403 storageQuotaExceeded),
//    noScope (403 insufficientPermissions), v2Gone (404/410 na všechno z v2), hooks před požadavkem.
//  - Unit testy: fake.fetch(url, init) (vrací Response); smoke: fake.handle({method, url, headers, body}).
const crypto = require('node:crypto');

const API = 'https://www.googleapis.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'Content-Length, Content-Type, Date, ETag, Server, Vary, X-Goog-Upload-Url',
};

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function gerr(status, reason, message, extra = {}) {
  return { status, body: { error: { code: status, message: message || reason, errors: [{ domain: 'global', reason, message: message || reason }], ...extra } } };
}

class FakeGoogle {
  constructor() {
    /** Očekávané Client ID a secret přihlašovací služby (falešné hodnoty z testu). */
    this.clientId = null;
    this.clientSecret = null;
    /** kód → { challenge, redirectUri, clientId, scope, used } */
    this.codes = new Map();
    /** refresh token → { revoked } */
    this.refreshTokens = new Map();
    /** access token → { exp, revoked } */
    this.tokens = new Map();
    /** Požadavky na token endpoint (bez tajemství): { grant, ok }. */
    this.oauthRequests = [];
    this.oauthFailing = 0;
    this.oauthOffline = false;
    /** Hodiny (ms) pro platnost access tokenů. */
    this.now = () => Date.now();
    /** id → soubor { id, name, mimeType, parents, appProperties, trashed, created, revs: [{ id, text }], head, etag } */
    this.files = new Map();
    /** Požadavky na Drive API: { method, path, ifMatch, api: 'v2' | 'v3' | 'upload-v2' | 'upload-v3', auth }. */
    this.requests = [];
    /** Háčky před požadavkem na Drive: (req) => void | { status, body }; každý se spustí jednou. */
    this.hooks = [];
    this.failing = 0;
    this.rateLimited = 0;
    this.quotaFull = false;
    this.noScope = false;
    /** Drive API v2 ukončené: 404 nebo 410 na každý požadavek v2. */
    this.v2Gone = 0;
    /** Velikost stránky výpisu (test stránkování). */
    this.pageSize = 1000;
    /** Staré revize zahodit (Google drží revize omezeně). */
    this.dropOldRevisions = false;
    this.offline = false;
    this.seq = 1;
    this.clock = Date.parse('2026-12-28T08:00:00Z');
  }

  nextId(prefix) {
    return prefix + crypto.randomBytes(9).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x') + String(this.seq++);
  }

  tick() {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  // --- OAuth -------------------------------------------------------------------------------------

  /** Souhlas na Googlu: vrátí kód. scope '' = uživatel odškrtl přístup k souborům (granular consent). */
  authorize(params) {
    const code = '4/0A' + crypto.randomBytes(18).toString('base64url');
    this.codes.set(code, {
      challenge: params.code_challenge, method: params.code_challenge_method, redirectUri: params.redirect_uri,
      clientId: params.client_id, scope: params.scope === undefined ? SCOPE : params.scope, used: false,
    });
    return code;
  }

  /** Vydá pár tokenů rovnou (unit testy bez přihlášení). @returns {{ access_token: string, refresh_token: string, expires_in: number }} */
  issue(opts = {}) {
    const access = 'ya29.fake-' + crypto.randomBytes(12).toString('base64url');
    const refresh = opts.refresh === false ? null : '1//fake-' + crypto.randomBytes(12).toString('base64url');
    const expiresIn = opts.expiresIn || 3599;
    this.tokens.set(access, { exp: this.now() + expiresIn * 1000, revoked: false });
    if (refresh) this.refreshTokens.set(refresh, { revoked: false });
    return { access_token: access, refresh_token: refresh, expires_in: expiresIn };
  }

  /** Uživatel odebral Lyriconu přístup (myaccount.google.com/connections). */
  revoke() {
    for (const t of this.tokens.values()) t.revoked = true;
    for (const r of this.refreshTokens.values()) r.revoked = true;
  }

  /** Všechny access tokeny vypršely (refresh tokeny platí dál). */
  expireAccess() {
    for (const t of this.tokens.values()) t.exp = 0;
  }

  /** fetch token endpointu pro přihlašovací službu (form-urlencoded, jako Google). */
  get oauthFetch() {
    return async (url, init = {}) => {
      if (this.oauthOffline) throw new TypeError('fetch failed');
      if (String(url) !== TOKEN_URL) throw new Error('požadavek mimo token endpoint: ' + url);
      const out = this.oauth(String(init.body || ''), init.headers || {});
      return new Response(JSON.stringify(out.body), { status: out.status, headers: { 'content-type': 'application/json; charset=utf-8' } });
    };
  }

  oauth(bodyText, headers) {
    const type = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type');
    const p = new URLSearchParams(bodyText);
    const grant = p.get('grant_type') || '';
    const done = (status, body) => {
      this.oauthRequests.push({ grant, ok: status === 200 });
      return { status, body };
    };
    if (this.oauthFailing > 0) {
      this.oauthFailing--;
      return done(500, { error: 'internal_failure' });
    }
    if (!type || !/^application\/x-www-form-urlencoded/.test(type[1])) return done(400, { error: 'invalid_request' });
    if (p.get('client_id') !== this.clientId || p.get('client_secret') !== this.clientSecret) return done(401, { error: 'invalid_client', error_description: 'Unauthorized' });
    if (grant === 'authorization_code') {
      const c = this.codes.get(p.get('code') || '');
      if (!c || c.used) return done(400, { error: 'invalid_grant', error_description: 'Bad Request' });
      if (c.redirectUri !== p.get('redirect_uri')) return done(400, { error: 'redirect_uri_mismatch', error_description: 'Bad Request' });
      const verifier = p.get('code_verifier') || '';
      if (c.method !== 'S256' || b64url(crypto.createHash('sha256').update(verifier).digest()) !== c.challenge) return done(400, { error: 'invalid_grant', error_description: 'Missing code verifier.' });
      c.used = true;
      const t = this.issue();
      return done(200, { access_token: t.access_token, expires_in: t.expires_in, refresh_token: t.refresh_token, scope: c.scope, token_type: 'Bearer', id_token: 'nemelo-projit' });
    }
    if (grant === 'refresh_token') {
      const r = this.refreshTokens.get(p.get('refresh_token') || '');
      if (!r || r.revoked) return done(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
      const t = this.issue({ refresh: false });
      return done(200, { access_token: t.access_token, expires_in: t.expires_in, scope: SCOPE, token_type: 'Bearer' });
    }
    return done(400, { error: 'unsupported_grant_type' });
  }

  // --- Drive: stav -------------------------------------------------------------------------------

  etagOf(f) {
    return '"' + f.id + '/' + f.etag + '"';
  }

  /** Složka Lyricon založená „jinde“ (jiné zařízení). */
  addFolder(opts = {}) {
    const id = this.nextId('fld');
    this.files.set(id, {
      id, name: opts.name || 'Lyricon', mimeType: FOLDER_MIME, parents: [opts.parent || 'root'],
      appProperties: opts.appProperties === undefined ? { lyricon: 'library' } : opts.appProperties, trashed: false, created: opts.created || this.tick(), revs: [], head: null, etag: 1,
    });
    return id;
  }

  /** Soubor v (fake) složce, jako by ho nahrálo jiné zařízení. */
  addFile(parent, name, text, opts = {}) {
    const id = this.nextId('fil');
    const rev = this.nextId('rev');
    this.files.set(id, { id, name, mimeType: 'application/json', parents: [parent], appProperties: {}, trashed: false, created: opts.created || this.tick(), revs: [{ id: rev, text }], head: rev, etag: 1 });
    return id;
  }

  /** Úprava obsahu jinde (nová revize). */
  edit(id, text) {
    const f = this.files.get(id);
    const rev = this.nextId('rev');
    f.revs.push({ id: rev, text });
    if (this.dropOldRevisions) f.revs = f.revs.slice(-1);
    f.head = rev;
    f.etag++;
  }

  /** Změna jen metadat (např. viewedByMeTime, přejmenování): nový etag, stejná revize obsahu. */
  touch(id) {
    this.files.get(id).etag++;
  }

  trash(id) {
    const f = this.files.get(id);
    f.trashed = true;
    f.etag++;
  }

  /** Soubor podle jména ve složce (nejstarší nesmazaný). */
  byName(parent, name) {
    return [...this.files.values()].filter((f) => f.parents.includes(parent) && f.name === name && !f.trashed).sort((a, b) => a.created.localeCompare(b.created))[0] || null;
  }

  /** Text poslední revize souboru podle jména (nebo null). */
  text(parent, name) {
    const f = this.byName(parent, name);
    return f ? f.revs.find((r) => r.id === f.head).text : null;
  }

  /** Složky Lyriconu (nesmazané), nejstarší první. */
  folders() {
    return [...this.files.values()].filter((f) => f.mimeType === FOLDER_MIME && !f.trashed && f.appProperties.lyricon === 'library').sort((a, b) => a.created.localeCompare(b.created));
  }

  /** Nesmazané soubory písní ve složce. */
  songs(parent) {
    return [...this.files.values()].filter((f) => f.parents.includes(parent) && f.mimeType !== FOLDER_MIME && !f.trashed);
  }

  // --- Drive: dotaz q ----------------------------------------------------------------------------

  /** Jednoduchý parser dotazu q, jaký posílá gdrive.js; neznámá klauzule = 400 (chyba testu). */
  matcher(q) {
    const conds = [];
    let rest = q.replace(/appProperties has \{ key='([^']*)' and value='([^']*)' \}/g, (_, k, v) => {
      conds.push((f) => f.appProperties[k] === v);
      return '__APP__';
    });
    const unq = (s) => s.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    for (const part of rest.split(' and ')) {
      let m;
      if (part === '__APP__') continue;
      if ((m = /^('(?:[^'\\]|\\.)*') in parents$/.exec(part))) {
        const p = unq(m[1]);
        conds.push((f) => f.parents.includes(p));
      } else if ((m = /^trashed = (true|false)$/.exec(part))) {
        const t = m[1] === 'true';
        conds.push((f) => f.trashed === t);
      } else if ((m = /^mimeType (=|!=) ('(?:[^'\\]|\\.)*')$/.exec(part))) {
        const v = unq(m[2]);
        const eq = m[1] === '=';
        conds.push((f) => (f.mimeType === v) === eq);
      } else if ((m = /^name = ('(?:[^'\\]|\\.)*')$/.exec(part))) {
        const v = unq(m[1]);
        conds.push((f) => f.name === v);
      } else return null;
    }
    rest = null;
    return (f) => conds.every((c) => c(f));
  }

  // --- Drive: požadavky --------------------------------------------------------------------------

  /** @param {{ method: string, url: string, headers: Record<string, string>, body?: string | null }} req */
  handle(req) {
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const h = {};
    for (const [k, v] of Object.entries(req.headers || {})) h[k.toLowerCase()] = v;
    if (method === 'OPTIONS') {
      return { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE', 'access-control-allow-headers': 'authorization, content-type, if-match', 'access-control-max-age': '3600' }, body: '' };
    }
    const json = (status, obj, extra = {}) => ({ status, headers: { ...CORS, 'content-type': 'application/json; charset=UTF-8', ...extra }, body: JSON.stringify(obj) });
    const err = (e) => json(e.status, e.body);
    const p = url.pathname;
    const api = p.startsWith('/upload/drive/v2/') ? 'upload-v2' : p.startsWith('/upload/drive/v3/') ? 'upload-v3' : p.startsWith('/drive/v2/') ? 'v2' : p.startsWith('/drive/v3/') ? 'v3' : '';
    const auth = (h.authorization || '').replace(/^Bearer /, '');
    const entry = { method, path: p + url.search, ifMatch: h['if-match'] || null, api, auth };
    this.requests.push(entry);
    if (!api) return json(404, { error: { code: 404, message: 'Not Found' } });
    for (const hook of this.hooks.splice(0)) {
      const out = hook({ method, url, headers: h, api, body: req.body });
      if (out) return json(out.status, out.body);
    }
    const tok = this.tokens.get(auth);
    if (!tok || tok.revoked || tok.exp <= this.now()) return json(401, { error: { code: 401, message: 'Request had invalid authentication credentials.', errors: [{ reason: 'authError', domain: 'global' }], status: 'UNAUTHENTICATED' } }, { 'www-authenticate': 'Bearer realm="https://accounts.google.com/", error="invalid_token"' });
    if (this.failing > 0) {
      this.failing--;
      return json(502, { error: { code: 502, message: 'Bad Gateway' } });
    }
    if (this.rateLimited > 0) {
      this.rateLimited--;
      return err(gerr(403, 'userRateLimitExceeded', 'User Rate Limit Exceeded'));
    }
    if (this.noScope) return err(gerr(403, 'insufficientPermissions', 'Request had insufficient authentication scopes.', { status: 'PERMISSION_DENIED', details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] }));
    if ((api === 'v2' || api === 'upload-v2') && this.v2Gone) return json(this.v2Gone, { error: { code: this.v2Gone, message: 'Drive API v2 is no longer available.' } });
    const segs = p.split('/').filter(Boolean);
    const write = method !== 'GET';
    if (write && this.quotaFull && method !== 'PATCH') return err(gerr(403, 'storageQuotaExceeded', 'The user\'s Drive storage quota has been exceeded.'));
    let body = null;
    if (typeof req.body === 'string' && /json/.test(h['content-type'] || '')) {
      try {
        body = JSON.parse(req.body);
      } catch {
        return json(400, { error: { code: 400, message: 'Invalid JSON' } });
      }
    }

    // v3 /drive/v3/files[/{id}[/revisions/{rev}]]
    if (api === 'v3') {
      if (segs.length === 3 && method === 'GET') return this.list(url, json);
      if (segs.length === 3 && method === 'POST') {
        if (!body || body.mimeType !== FOLDER_MIME) return json(400, { error: { code: 400, message: 'Jen složky (soubory přes upload)' } });
        const id = this.nextId('fld');
        this.files.set(id, { id, name: body.name, mimeType: FOLDER_MIME, parents: body.parents || ['root'], appProperties: body.appProperties || {}, trashed: false, created: this.tick(), revs: [], head: null, etag: 1 });
        return json(200, { id });
      }
      const f = this.files.get(segs[3]);
      if (!f) return err(gerr(404, 'notFound', 'File not found: ' + segs[3] + '.'));
      if (segs.length === 4 && method === 'GET') return json(200, { id: f.id, trashed: f.trashed });
      if (segs.length === 4 && method === 'PATCH') {
        if (body && typeof body.trashed === 'boolean') f.trashed = body.trashed;
        f.etag++;
        return json(200, { id: f.id });
      }
      if (segs.length === 6 && segs[4] === 'revisions' && method === 'GET' && url.searchParams.get('alt') === 'media') {
        const rev = f.revs.find((r) => r.id === decodeURIComponent(segs[5]));
        if (!rev) return err(gerr(404, 'notFound', 'Revision not found: ' + segs[5] + '.'));
        return { status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: rev.text };
      }
      return json(400, { error: { code: 400, message: 'Nepodporováno' } });
    }

    if (api === 'upload-v3') {
      if (method !== 'POST' || url.searchParams.get('uploadType') !== 'multipart') return json(400, { error: { code: 400, message: 'Nepodporováno' } });
      const m = /boundary=([^;]+)/.exec(h['content-type'] || '');
      if (!m) return json(400, { error: { code: 400, message: 'Chybí boundary' } });
      const parts = String(req.body || '').split('--' + m[1]).slice(1, -1).map((s) => {
        const i = s.indexOf('\r\n\r\n');
        return s.slice(i + 4, s.endsWith('\r\n') ? -2 : undefined);
      });
      if (parts.length !== 2) return json(400, { error: { code: 400, message: 'Multipart' } });
      const meta = JSON.parse(parts[0]);
      const parent = (meta.parents || [])[0];
      const pf = this.files.get(parent);
      if (!pf || pf.trashed) return err(gerr(404, 'notFound', 'File not found: ' + parent + '.'));
      const id = this.nextId('fil');
      const rev = this.nextId('rev');
      const created = this.tick();
      this.files.set(id, { id, name: meta.name, mimeType: meta.mimeType || 'application/octet-stream', parents: [parent], appProperties: meta.appProperties || {}, trashed: false, created, revs: [{ id: rev, text: parts[1] }], head: rev, etag: 1 });
      return json(200, { id, headRevisionId: rev, createdTime: created });
    }

    // v2: files.get (metadata pro CAS), upload PUT a PATCH s If-Match
    const f = this.files.get(api === 'v2' ? segs[3] : segs[4]);
    if (!f) return err(gerr(404, 'notFound', 'File not found'));
    if (api === 'v2' && method === 'GET') return json(200, { etag: this.etagOf(f), headRevisionId: f.head, labels: { trashed: f.trashed } });
    if (h['if-match'] !== undefined && h['if-match'] !== this.etagOf(f)) return err(gerr(412, 'conditionNotMet', 'Precondition Failed'));
    if (api === 'upload-v2' && method === 'PUT') {
      const rev = this.nextId('rev');
      f.revs.push({ id: rev, text: String(req.body || '') });
      if (this.dropOldRevisions) f.revs = f.revs.slice(-1);
      f.head = rev;
      f.etag++;
      return json(200, { etag: this.etagOf(f), headRevisionId: rev });
    }
    if (api === 'v2' && method === 'PATCH') {
      if (body && body.labels && typeof body.labels.trashed === 'boolean') f.trashed = body.labels.trashed;
      f.etag++;
      return json(200, { etag: this.etagOf(f) });
    }
    return json(400, { error: { code: 400, message: 'Nepodporováno' } });
  }

  list(url, json) {
    const q = url.searchParams.get('q') || '';
    const match = this.matcher(q);
    if (!match) return json(400, { error: { code: 400, message: 'Invalid Value', errors: [{ reason: 'invalid', location: 'q' }] } });
    const all = [...this.files.values()].filter(match).sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
    const start = Number(url.searchParams.get('pageToken') || '0');
    const size = Math.min(this.pageSize, Number(url.searchParams.get('pageSize') || '100'));
    const page = all.slice(start, start + size);
    const out = { files: page.map((f) => ({ id: f.id, name: f.name, createdTime: f.created, ...(f.head ? { headRevisionId: f.head, size: String(Buffer.byteLength(f.revs.find((r) => r.id === f.head).text)) } : {}) })) };
    if (start + size < all.length) out.nextPageToken = String(start + size);
    return json(200, out);
  }

  /** fetch pro unit testy: jen www.googleapis.com; offline = TypeError jako prohlížeč. */
  get fetch() {
    return async (url, init = {}) => {
      if (this.offline) throw new TypeError('Failed to fetch');
      if (!String(url).startsWith(API + '/')) throw new Error('požadavek mimo www.googleapis.com: ' + url);
      (this.inits || (this.inits = [])).push(init);
      const out = this.handle({ method: init.method || 'GET', url: String(url), headers: init.headers || {}, body: init.body || null });
      return new Response(out.status === 204 ? null : out.body, { status: out.status, headers: out.headers });
    };
  }
}

module.exports = { FakeGoogle, API, TOKEN_URL, SCOPE, FOLDER_MIME };
