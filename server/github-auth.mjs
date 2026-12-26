// Přihlašovací služba lyricon (tech v2.0 kap. 6, DEPLOY.md kap. 6): výměna kódu z GitHubu za token
// a obnova tokenu pro GitHub App. Běží jako Cloudflare Pages Functions na stejném původu jako aplikace
// (functions/auth/github/[[path]].js → /auth/github/*). Jediný úkol: přidat k požadavku client secret,
// který prohlížeč mít nesmí. Nic neukládá (žádné KV, cache ani cookies), nic neloguje (žádné console.*,
// výjimky se mění jen na kód chyby), data písní k ní nikdy nejdou.
//
//   GET  /auth/github/callback?code=…&state=…  návrat z GitHubu (callback GitHub App). Kód se tu
//        NEMĚNÍ (code_verifier PKCE je jen v prohlížeči): 303 na /#gh-code=…&gh-state=… – fragment
//        se neposílá na server ani v Referer a aplikace ho hned smaže z adresy (replaceState).
//        ?error=access_denied → /#gh-error=denied, jiná chyba nebo vadné parametry → /#gh-error=failed.
//   POST /auth/github/token    {client_id, code, code_verifier}  → tokeny
//   POST /auth/github/refresh  {client_id, refresh_token}        → nový pár tokenů (refresh je jednorázový)
//   cokoli jiného: 404 (neznámá cesta) / 405 (jiná metoda)
//
// Odpověď 200: jen {access_token, expires_in, refresh_token, refresh_token_expires_in}. Chyba:
// {error: "bad_code" | "bad_refresh" | "config" | "github" | "rate" | "bad_request" | "origin"}.
// Kontroly: Origin = původ služby (nebo ALLOWED_ORIGINS), JSON do 4 096 bajtů, formáty, client_id podle
// GITHUB_CLIENT_ID (je-li nastavené), redirect_uri = <původ>/auth/github/callback (přesně ten, který
// aplikace poslala GitHubu), timeout 10 s, volitelný Rate Limiting binding AUTH_RATE_LIMIT.
// Proměnné prostředí: GITHUB_CLIENT_SECRET (Pages secret, povinné), GITHUB_CLIENT_ID (nastavit vždy,
// DEPLOY.md 6.3 – bez ní služba přijme jakékoli Client ID z config.js aplikace), ALLOWED_ORIGINS (volitelné, čárkami).

export const CALLBACK_PATH = '/auth/github/callback';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const MAX_BODY = 4096;
const TIMEOUT_MS = 10000;

const CODE_RE = /^[A-Za-z0-9_-]{1,100}$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const REFRESH_RE = /^ghr_[A-Za-z0-9_]{1,250}$/;
const CLIENT_ID_RE = /^Iv[0-9A-Za-z.]{1,60}$/;
const TOKEN_RE = /^[A-Za-z0-9_]{1,255}$/;

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

/** @param {number} status @param {object} obj */
function json(status, obj) {
  return new Response(JSON.stringify(obj), { status, headers: { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } });
}

/** @param {string} error @param {number} status */
function fail(error, status) {
  return json(status, { error });
}

/** Přesměrování zpět do aplikace s výsledkem ve fragmentu. @param {URL} url @param {Record<string, string>} params */
function back(url, params) {
  const frag = Object.entries(params).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  return new Response(null, { status: 303, headers: { ...BASE_HEADERS, Location: url.origin + '/#' + frag } });
}

/** Povolené původy: původ služby + ALLOWED_ORIGINS. @param {URL} url @param {Record<string, any>} env */
function allowedOrigins(url, env) {
  const extra = typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : [];
  return new Set([url.origin, ...extra]);
}

/** Návrat z GitHubu (GET callback). @param {URL} url */
function callback(url) {
  const q = url.searchParams;
  const state = q.get('state') || '';
  const okState = STATE_RE.test(state);
  if (q.has('error')) {
    const error = q.get('error') === 'access_denied' ? 'denied' : 'failed';
    return back(url, okState ? { 'gh-error': error, 'gh-state': state } : { 'gh-error': error });
  }
  const code = q.get('code') || '';
  if (!CODE_RE.test(code) || !okState) return back(url, { 'gh-error': 'failed' });
  return back(url, { 'gh-code': code, 'gh-state': state });
}

/** Tělo POST: JSON objekt do 4 096 bajtů, jinak null. @param {Request} request */
async function readBody(request) {
  const type = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!type.startsWith('application/json')) return null;
  const len = Number(request.headers.get('Content-Length') || '0');
  if (len > MAX_BODY) return null;
  // Limit v bajtech (Content-Length může chybět nebo lhát, znak UTF-8 má až 4 bajty).
  let bytes;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return null;
  }
  if (bytes.byteLength > MAX_BODY) return null;
  try {
    const o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

/**
 * Volání token endpointu GitHubu a převod odpovědi. GitHub vrací chyby se stavem 200 a polem error.
 * @param {Record<string, string>} params @param {(url: string, init: RequestInit) => Promise<Response>} fetchImpl
 * @param {'bad_code' | 'bad_refresh'} badKind
 */
async function exchange(params, fetchImpl, badKind) {
  let res;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'lyricon-auth' },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return fail('github', 502);
  }
  // Limit GitHubu (429) často s tělem v HTML / prázdným: rozhodnout podle stavu ještě před čtením JSON.
  if (res.status === 429) return fail('rate', 429);
  /** @type {any} */
  let j = null;
  try {
    j = await res.json();
  } catch {
    return fail('github', 502);
  }
  if (!res.ok && !(j && j.error)) return fail('github', 502);
  if (j && typeof j.error === 'string') {
    if (j.error === 'bad_verification_code' || j.error === 'bad_refresh_token') return fail(badKind, 401);
    if (j.error === 'incorrect_client_credentials' || j.error === 'redirect_uri_mismatch' || j.error === 'unsupported_grant_type') return fail('config', 502);
    return fail('github', 502);
  }
  if (!j || typeof j.access_token !== 'string' || !TOKEN_RE.test(j.access_token)) return fail('github', 502);
  const num = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : null);
  const refresh = typeof j.refresh_token === 'string' && TOKEN_RE.test(j.refresh_token) ? j.refresh_token : null;
  // Jen tato pole, nic dalšího z odpovědi GitHubu (scope, token_type…) se nepropouští.
  return json(200, {
    access_token: j.access_token,
    expires_in: num(j.expires_in),
    refresh_token: refresh,
    refresh_token_expires_in: refresh ? num(j.refresh_token_expires_in) : null,
  });
}

/**
 * Jádro služby (testy volají přímo s falešným fetch a env).
 * @param {Request} request @param {Record<string, any>} env
 * @param {(url: string, init: RequestInit) => Promise<Response>} [fetchImpl]
 * @returns {Promise<Response>}
 */
export async function handle(request, env = {}, fetchImpl = (u, i) => fetch(u, i)) {
  try {
    const url = new URL(request.url);
    const route = url.pathname.replace(/\/+$/, '');
    const known = route === CALLBACK_PATH || route === '/auth/github/token' || route === '/auth/github/refresh';
    if (!known) return new Response(null, { status: 404, headers: BASE_HEADERS });
    if (route === CALLBACK_PATH) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { ...BASE_HEADERS, Allow: 'GET' } });
      return callback(url);
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...BASE_HEADERS, Allow: 'POST' } });
    // Stejný původ (fetch z aplikace posílá Origin vždy u POST). Cizí web službu nepoužije;
    // mimo prohlížeč jde Origin podvrhnout, ochranou je pak PKCE a jednorázový refresh token.
    const origin = request.headers.get('Origin');
    if (!origin || !allowedOrigins(url, env).has(origin)) return fail('origin', 403);
    const secret = typeof env.GITHUB_CLIENT_SECRET === 'string' ? env.GITHUB_CLIENT_SECRET : '';
    if (!secret) return fail('config', 500);
    if (env.AUTH_RATE_LIMIT && typeof env.AUTH_RATE_LIMIT.limit === 'function') {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      let ok = true;
      try {
        ok = (await env.AUTH_RATE_LIMIT.limit({ key: ip + ':' + route })).success !== false;
      } catch {
        ok = true; // výpadek limitu nesmí zablokovat přihlášení
      }
      if (!ok) return fail('rate', 429);
    }
    const body = await readBody(request);
    if (!body) return fail('bad_request', 400);
    const clientId = body.client_id;
    if (typeof clientId !== 'string' || !CLIENT_ID_RE.test(clientId)) return fail('bad_request', 400);
    if (typeof env.GITHUB_CLIENT_ID === 'string' && env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_ID !== clientId) return fail('config', 400);
    if (route === '/auth/github/token') {
      const { code, code_verifier: verifier } = body;
      if (typeof code !== 'string' || !CODE_RE.test(code) || typeof verifier !== 'string' || !VERIFIER_RE.test(verifier)) return fail('bad_request', 400);
      return await exchange({ client_id: clientId, client_secret: secret, code, code_verifier: verifier, redirect_uri: url.origin + CALLBACK_PATH }, fetchImpl, 'bad_code');
    }
    const rt = body.refresh_token;
    if (typeof rt !== 'string' || !REFRESH_RE.test(rt)) return fail('bad_request', 400);
    return await exchange({ client_id: clientId, client_secret: secret, grant_type: 'refresh_token', refresh_token: rt }, fetchImpl, 'bad_refresh');
  } catch {
    // Nic z výjimky ven (ani do logu).
    return fail('github', 502);
  }
}
