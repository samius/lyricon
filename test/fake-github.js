'use strict';
// Falešný GitHub REST API (jen to, co volá src/gh.js) pro unit testy i smoke: repa v paměti,
// tokeny s právy, Contents API (výpis s ETag/304, PUT/DELETE s kontrolou sha, 409/422), bloby,
// větve, prázdné repo, archivované repo, rate limit. Nic nejde ven.
//  - Unit testy: fake.fetch(url, init) místo globálního fetch (vrací Response).
//  - Smoke: fake.handle({ method, url, headers, body }) v page.route, CORS hlavičky jako GitHub.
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
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (!m) return json(404, { message: 'Not Found' });
    const full = decodeURIComponent(m[1]) + '/' + decodeURIComponent(m[2]);
    const repo = this.repos.get(full);
    if (!repo || (tok.repos !== '*' && !tok.repos.has(full))) return json(404, { message: 'Not Found' });
    const rest = m[3] || '';
    if (rest === '') {
      return json(200, { id: repo.id, full_name: full, private: repo.private, archived: repo.archived, default_branch: repo.defaultBranch });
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
    if (!tok.write) return json(403, { message: 'Resource not accessible by personal access token' });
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
