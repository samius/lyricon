'use strict';
// Falešný GitHub REST API (jen to, co volá src/gh.js) pro unit testy i smoke: repa v paměti,
// tokeny s právy, Contents API (výpis s ETag/304, PUT/DELETE s kontrolou sha, 409/422), bloby,
// větve, prázdné repo, archivované repo, rate limit. Nic nejde ven.
//  - Unit testy: fake.fetch(url, init) místo globálního fetch (vrací Response).
//  - Smoke: fake.handle({ method, url, headers, body }) v page.route, CORS hlavičky jako GitHub.
//  - GitHub App (v1.1 kroky 5+6): uživatelé s instalacemi (addUser, addInstallation), autorizace
//    s PKCE (authorize → kód), token endpoint github.com/login/oauth/access_token (oauthFetch – volá
//    ho přihlašovací služba), user tokeny ghu_ (8 h) a jednorázové refresh tokeny ghr_, /user,
//    /user/installations, /user/installations/{id}/repositories, permissions.push v /repos.
//  - Knihovny kapel (tech kapela-repo kap. 6): spolupracovníci repa (addCollaborator, push po repu).
//    Uživatel vidí instalaci, kterou založil, nebo ve které je aspoň jedno repo, kam má přístup
//    (vlastník nebo spolupracovník); zápis user tokenem jen do repa instalace, kam má push.
// Tokeny i jména jsou vymyšlené.
const crypto = require('node:crypto');

const API = 'https://api.github.com';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'ETag, Link, Location, Retry-After, X-GitHub-OTP, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Used, X-RateLimit-Resource, X-RateLimit-Reset, X-OAuth-Scopes, X-Accepted-OAuth-Scopes, X-Poll-Interval, X-GitHub-Media-Type, X-GitHub-SSO, X-GitHub-Request-Id, Deprecation, Sunset',
};

function blobSha(text) {
  const buf = Buffer.from(text, 'utf8');
  return crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
}

class FakeGitHub {
  constructor() {
    /** 'vlastník/repo' → { id, private, archived, defaultBranch, branches: Map<větev, Map<cesta, {text, sha}>> } */
    this.repos = new Map();
    /** token → { repos: Set<'vlastník/repo'> | '*', write: boolean } */
    this.tokens = new Map();
    /** požadavky: { method, path, auth, ifNoneMatch } */
    this.requests = [];
    /** commity: { repo, branch, op, path, message } */
    this.commits = [];
    /** Příští požadavky odpoví rate limitem (403 + x-ratelimit-remaining: 0). */
    this.rateLimited = 0;
    /** Příští požadavky odpoví 502. */
    this.failing = 0;
    /** Háčky před operací: (req) => void | response */
    this.hooks = [];
    this.nextId = 1000;
    /** login → { installations: number[], push: boolean } */
    this.users = new Map();
    /** id instalace → { account, repos: Set<'vlastník/repo'>, all: boolean } */
    this.installations = new Map();
    /** kód → { login, challenge, redirectUri, clientId, t, used } */
    this.codes = new Map();
    /** refresh token → { login, used } */
    this.refreshTokens = new Map();
    /** požadavky na token endpoint (bez tajemství): { grant, ok } */
    this.oauthRequests = [];
    /** Očekávané Client ID a secret přihlašovací služby (nastaví test, falešné hodnoty). */
    this.clientId = null;
    this.clientSecret = null;
    this.seq = 1;
    /** 'vlastník/repo' → Map<login, push> (spolupracovníci repa) */
    this.collabs = new Map();
  }

  /** Spolupracovník repa (pozvánka přijatá). push = smí zapisovat (false = jen čtení). */
  addCollaborator(full, login, opts = {}) {
    if (!this.collabs.has(full)) this.collabs.set(full, new Map());
    this.collabs.get(full).set(login, opts.push !== false);
  }

  /** Má uživatel k repu přístup sám za sebe (vlastník nebo spolupracovník)? */
  ownsOrCollab(login, full) {
    return full.split('/')[0] === login || !!(this.collabs.get(full) && this.collabs.get(full).has(login));
  }

  /** Repa instalace (výběr, nebo všechna repa účtu). */
  instRepos(inst) {
    return inst.all ? [...this.repos.keys()].filter((f) => f.startsWith(inst.account + '/')) : [...inst.repos].filter((f) => this.repos.has(f));
  }

  /** Instalace, které uživatel vidí: založil je, nebo v nich má přístup aspoň k jednomu repu. */
  visibleInstallations(login) {
    const u = this.users.get(login);
    const out = [];
    for (const [id, inst] of this.installations) {
      if ((u && u.installations.includes(id)) || this.instRepos(inst).some((f) => this.ownsOrCollab(login, f))) out.push(id);
    }
    return out;
  }

  /** Smí uživatel do repa zapisovat (user token)? Spolupracovník podle push, jinak podle účtu. */
  userPush(login, full) {
    const c = this.collabs.get(full);
    if (c && c.has(login) && full.split('/')[0] !== login) return c.get(login) && this.users.get(login).push;
    return this.users.get(login).push;
  }

  /** Uživatel GitHubu (pro přihlášení přes GitHub App). push = má do rep právo zápisu. */
  addUser(login, opts = {}) {
    this.users.set(login, { installations: [], push: opts.push !== false });
  }

  /** Instalace aplikace u uživatele: repa (nebo all = všechna jeho). */
  addInstallation(login, repos, opts = {}) {
    const id = opts.id || 5000 + this.installations.size;
    this.installations.set(id, { account: opts.account || login, repos: new Set(repos), all: !!opts.all });
    this.users.get(login).installations.push(id);
    return id;
  }

  /**
   * Repa, ke kterým má user token přístup (průnik instalací a práv uživatele): repa instalací, které
   * založil, a v cizích instalacích repa, kde je vlastník nebo spolupracovník.
   */
  userRepos(login) {
    const u = this.users.get(login);
    const out = new Set();
    if (!u) return out;
    for (const id of this.visibleInstallations(login)) {
      const inst = this.installations.get(id);
      const mine = u.installations.includes(id);
      for (const full of this.instRepos(inst)) if (mine || this.ownsOrCollab(login, full)) out.add(full);
    }
    return out;
  }

  /** Autorizace na GitHubu (smoke ji volá z falešné stránky authorize): vydá kód pro PKCE. */
  authorize(login, params) {
    const code = 'kod' + (this.seq++) + crypto.randomBytes(6).toString('hex');
    this.codes.set(code, { login, challenge: params.code_challenge, method: params.code_challenge_method, redirectUri: params.redirect_uri, clientId: params.client_id, t: Date.now(), used: false });
    return code;
  }

  /** Nový pár tokenů uživatele (ghu_ 8 h, ghr_ 6 měsíců). */
  issue(login, opts = {}) {
    const at = 'ghu_' + login.replace(/-/g, '') + 'AT' + (this.seq++) + crypto.randomBytes(8).toString('hex');
    const rt = 'ghr_' + login.replace(/-/g, '') + 'RT' + (this.seq++) + crypto.randomBytes(8).toString('hex');
    this.tokens.set(at, { user: login, write: this.users.get(login).push, pair: rt });
    this.refreshTokens.set(rt, { login, used: false });
    return { access_token: at, expires_in: opts.expiresIn || 28800, refresh_token: rt, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '' };
  }

  /** Zneplatní všechny tokeny uživatele (zrušená autorizace aplikace na GitHubu). */
  revoke(login) {
    for (const [t, v] of this.tokens) if (v.user === login) this.tokens.delete(t);
    for (const v of this.refreshTokens.values()) if (v.login === login) v.used = true;
  }

  /** Token endpoint GitHubu (POST github.com/login/oauth/access_token) – chyby se stavem 200 jako GitHub. */
  oauth(body) {
    const ok = (o) => ({ status: 200, body: o });
    const err = (e) => ok({ error: e, error_description: e });
    if (this.oauthFailing > 0) {
      this.oauthFailing--;
      this.oauthRequests.push({ grant: body.grant_type || 'code', ok: false });
      return { status: 502, body: { message: 'Server Error' } };
    }
    if (body.client_id !== this.clientId || body.client_secret !== this.clientSecret) {
      this.oauthRequests.push({ grant: body.grant_type || 'code', ok: false });
      return err('incorrect_client_credentials');
    }
    if (body.grant_type === 'refresh_token') {
      const r = this.refreshTokens.get(body.refresh_token);
      this.oauthRequests.push({ grant: 'refresh', ok: !!(r && !r.used) });
      if (!r || r.used) return err('bad_refresh_token');
      r.used = true;
      // Refresh je jednorázový: starý access token tím přestane platit.
      for (const [t, v] of this.tokens) if (v.pair === body.refresh_token) this.tokens.delete(t);
      const out = this.issue(r.login);
      return ok(out);
    }
    const c = this.codes.get(body.code);
    const verifierOk = c && body.code_verifier && crypto.createHash('sha256').update(body.code_verifier).digest('base64url') === c.challenge && c.method === 'S256';
    const good = c && !c.used && verifierOk && c.redirectUri === body.redirect_uri && Date.now() - c.t < 600000;
    this.oauthRequests.push({ grant: 'code', ok: !!good });
    if (c && c.redirectUri !== body.redirect_uri) return err('redirect_uri_mismatch');
    if (!good) return err('bad_verification_code');
    c.used = true;
    return ok(this.issue(c.login));
  }

  /** fetch pro přihlašovací službu (server/github-auth.mjs): jen token endpoint GitHubu. */
  get oauthFetch() {
    return async (url, init = {}) => {
      if (String(url) !== 'https://github.com/login/oauth/access_token') throw new Error('přihlašovací služba volá něco jiného: ' + url);
      if (this.oauthOffline) throw new TypeError('fetch failed');
      const out = this.oauth(JSON.parse(init.body || '{}'));
      return new Response(JSON.stringify(out.body), { status: out.status, headers: { 'content-type': 'application/json; charset=utf-8' } });
    };
  }

  /** Nové repo. empty = bez jediného commitu (výchozí větev ještě neexistuje). */
  addRepo(full, opts = {}) {
    const r = {
      id: opts.id || this.nextId++, private: opts.private !== false, archived: !!opts.archived,
      defaultBranch: opts.defaultBranch || 'main', branches: new Map(),
    };
    if (!opts.empty) r.branches.set(r.defaultBranch, new Map());
    this.repos.set(full, r);
    return r;
  }

  addToken(token, repos, write = true) {
    this.tokens.set(token, { repos: repos === '*' ? '*' : new Set(repos), write });
  }

  /** Soubory větve (výchozí, nebo jmenovaná). */
  files(full, branch) {
    const r = this.repos.get(full);
    return r && r.branches.get(branch || r.defaultBranch);
  }

  /** Zápis mimo aplikaci (jiné zařízení, ruční úprava na GitHubu). */
  put(full, path, text, branch) {
    const r = this.repos.get(full);
    const b = branch || r.defaultBranch;
    if (!r.branches.has(b)) r.branches.set(b, new Map());
    const sha = blobSha(text);
    r.branches.get(b).set(path, { text, sha });
    this.commits.push({ repo: full, branch: b, op: 'write', path, message: 'cizí zápis' });
    return sha;
  }

  del(full, path, branch) {
    const f = this.files(full, branch);
    f.delete(path);
    this.commits.push({ repo: full, branch: branch || this.repos.get(full).defaultBranch, op: 'remove', path, message: 'cizí smazání' });
  }

  text(full, path, branch) {
    const f = this.files(full, branch);
    const e = f && f.get(path);
    return e ? e.text : undefined;
  }

  /** Všechny bloby (pro git/blobs). */
  blob(full, sha) {
    const r = this.repos.get(full);
    for (const files of r.branches.values()) for (const e of files.values()) if (e.sha === sha) return e.text;
    return this.oldBlobs && this.oldBlobs.get(sha);
  }

  /** @param {{ method: string, url: string, headers: Record<string, string>, body?: string | null }} req */
  handle(req) {
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    const h = {};
    for (const [k, v] of Object.entries(req.headers || {})) h[k.toLowerCase()] = v;
    if (method === 'OPTIONS') {
      return { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE', 'access-control-allow-headers': 'Authorization, Content-Type, If-None-Match, X-GitHub-Api-Version, Accept', 'access-control-max-age': '86400' }, body: '' };
    }
    const auth = h.authorization || '';
    this.requests.push({ method, path: url.pathname + url.search, auth, ifNoneMatch: h['if-none-match'] || null, url: req.url });
    for (const hook of this.hooks.splice(0)) {
      const out = hook({ method, url, headers: h });
      if (out) return out;
    }
    const json = (status, obj, extra = {}) => ({ status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', ...extra }, body: JSON.stringify(obj) });
    if (this.failing > 0) {
      this.failing--;
      return json(502, { message: 'Server Error' });
    }
    if (this.rateLimited > 0) {
      this.rateLimited--;
      return json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 300) });
    }
    const tok = this.tokens.get(auth.replace(/^Bearer /, ''));
    if (!tok) return json(401, { message: 'Bad credentials' });
    const allowed = tok.user ? this.userRepos(tok.user) : tok.repos;
    if (tok.user && method === 'GET') {
      const pageOf = (list) => {
        const per = Number(url.searchParams.get('per_page') || '30');
        const page = Number(url.searchParams.get('page') || '1');
        return list.slice((page - 1) * per, page * per);
      };
      if (url.pathname === '/user') return json(200, { login: tok.user, id: 1 });
      if (url.pathname === '/user/installations') {
        const list = this.visibleInstallations(tok.user).map((id) => ({ id, account: { login: this.installations.get(id).account }, repository_selection: this.installations.get(id).all ? 'all' : 'selected', app_slug: 'lyricon-test' }));
        return json(200, { total_count: list.length, installations: pageOf(list) });
      }
      const im = /^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname);
      if (im) {
        const inst = this.installations.get(Number(im[1]));
        if (!inst || !this.visibleInstallations(tok.user).includes(Number(im[1]))) return json(404, { message: 'Not Found' });
        const mine = this.users.get(tok.user).installations.includes(Number(im[1]));
        const names = this.instRepos(inst).filter((f) => mine || this.ownsOrCollab(tok.user, f));
        const list = names.map((f) => ({ id: this.repos.get(f).id, name: f.split('/')[1], full_name: f, owner: { login: f.split('/')[0] }, private: this.repos.get(f).private, permissions: { admin: false, push: this.userPush(tok.user, f), pull: true } }));
        return json(200, { total_count: list.length, repositories: pageOf(list) });
      }
    }
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (!m) return json(404, { message: 'Not Found' });
    const full = decodeURIComponent(m[1]) + '/' + decodeURIComponent(m[2]);
    const repo = this.repos.get(full);
    if (!repo || (allowed !== '*' && !allowed.has(full))) return json(404, { message: 'Not Found' });
    const rest = m[3] || '';
    if (rest === '') {
      const perms = tok.user ? { permissions: { admin: false, push: this.userPush(tok.user, full), pull: true } } : {};
      return json(200, { id: repo.id, full_name: full, private: repo.private, archived: repo.archived, default_branch: repo.defaultBranch, ...perms });
    }
    let mm = /^\/branches\/(.+)$/.exec(rest);
    if (mm && method === 'GET') {
      const b = decodeURIComponent(mm[1]);
      return repo.branches.has(b) ? json(200, { name: b }) : json(404, { message: 'Branch not found' });
    }
    mm = /^\/git\/blobs\/([0-9a-f]+)$/.exec(rest);
    if (mm && method === 'GET') {
      const text = this.blob(full, mm[1]);
      if (text === undefined) return json(404, { message: 'Not Found' });
      if ((h.accept || '').includes('raw')) return { status: 200, headers: { ...CORS, 'content-type': 'application/vnd.github.raw+json; charset=utf-8' }, body: text };
      return json(200, { sha: mm[1], encoding: 'base64', content: Buffer.from(text).toString('base64') });
    }
    mm = /^\/contents(?:\/(.*))?$/.exec(rest);
    if (!mm) return json(404, { message: 'Not Found' });
    const path = (mm[1] || '').split('/').map(decodeURIComponent).join('/');
    let body = {};
    if (req.body) {
      try {
        body = JSON.parse(req.body);
      } catch {
        return json(400, { message: 'Problems parsing JSON' });
      }
    }
    const branchName = (method === 'GET' ? url.searchParams.get('ref') : body.branch) || repo.defaultBranch;
    const files = repo.branches.get(branchName);
    if (method === 'GET') {
      if (!repo.branches.size) return json(404, { message: 'This repository is empty.' });
      if (!files) return json(404, { message: 'No commit found for the ref ' + branchName });
      const e = files.get(path);
      if (e) return json(200, { type: 'file', name: path.split('/').pop(), path, sha: e.sha, size: Buffer.byteLength(e.text), encoding: 'base64', content: Buffer.from(e.text).toString('base64') });
      const prefix = path ? path + '/' : '';
      const seen = new Map();
      for (const [p, f] of files) {
        if (!p.startsWith(prefix)) continue;
        const rel = p.slice(prefix.length);
        const name = rel.split('/')[0];
        if (rel.includes('/')) seen.set(name, { type: 'dir', name, path: prefix + name, sha: 'd'.repeat(40), size: 0 });
        else seen.set(name, { type: 'file', name, path: p, sha: f.sha, size: Buffer.byteLength(f.text) });
      }
      if (!seen.size) return json(404, { message: 'Not Found' });
      const list = [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
      const etag = 'W/"' + crypto.createHash('sha1').update(JSON.stringify(list)).digest('hex') + '"';
      if (h['if-none-match'] === etag) return { status: 304, headers: { ...CORS, etag }, body: '' };
      return json(200, list, { etag, 'cache-control': 'private, max-age=60, s-maxage=60' });
    }
    if (method !== 'PUT' && method !== 'DELETE') return json(404, { message: 'Not Found' });
    if (tok.user ? !this.userPush(tok.user, full) : !tok.write) return json(403, { message: tok.user ? 'Resource not accessible by integration' : 'Resource not accessible by personal access token' });
    if (repo.archived) return json(403, { message: 'Repository was archived so is read-only.' });
    if (typeof body.message !== 'string' || !body.message) return json(422, { message: 'Invalid request.' });
    if (!files && repo.branches.size) return json(404, { message: 'Branch ' + branchName + ' not found' });
    const target = files || new Map();
    const cur = target.get(path);
    if (method === 'PUT') {
      if (typeof body.content !== 'string') return json(422, { message: 'Invalid request.' });
      if (cur && !body.sha) return json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
      if (cur && body.sha !== cur.sha) return json(409, { message: path + ' does not match ' + body.sha });
      if (!cur && body.sha) return json(409, { message: path + ' does not match' });
      const text = Buffer.from(body.content, 'base64').toString('utf8');
      if (!files) repo.branches.set(branchName, target);
      if (cur) (this.oldBlobs || (this.oldBlobs = new Map())).set(cur.sha, cur.text);
      const sha = blobSha(text);
      target.set(path, { text, sha });
      this.commits.push({ repo: full, branch: branchName, op: 'write', path, message: body.message });
      return json(cur ? 200 : 201, { content: { name: path.split('/').pop(), path, sha }, commit: { sha: crypto.randomBytes(20).toString('hex') } });
    }
    if (!cur) return json(404, { message: 'Not Found' });
    if (body.sha !== cur.sha) return json(409, { message: path + ' does not match ' + body.sha });
    (this.oldBlobs || (this.oldBlobs = new Map())).set(cur.sha, cur.text);
    target.delete(path);
    this.commits.push({ repo: full, branch: branchName, op: 'remove', path, message: body.message });
    return json(200, { content: null, commit: {} });
  }

  /** fetch pro unit testy: požadavky mimo api.github.com shodí test. offline = TypeError jako prohlížeč. */
  get fetch() {
    return async (url, init = {}) => {
      if (this.offline) throw new TypeError('Failed to fetch');
      if (!String(url).startsWith(API + '/')) throw new Error('požadavek mimo api.github.com: ' + url);
      (this.inits || (this.inits = [])).push(init);
      const out = this.handle({ method: init.method || 'GET', url: String(url), headers: init.headers || {}, body: init.body || null });
      return new Response(out.status === 204 || out.status === 304 ? null : out.body, { status: out.status, headers: out.headers });
    };
  }
}

module.exports = { FakeGitHub, blobSha, API };
