// Přihlašovací služba lyricon pro Google Disk (DEPLOY.md kap. 7): výměna kódu z Googlu za token
// a obnova tokenu (OAuth 2.0 Authorization Code + PKCE S256). Běží jako Cloudflare Pages Functions na
// stejném původu jako aplikace (functions/auth/google/[[path]].js → /auth/google/*), stejný vzor jako
// server/github-auth.mjs. Jediný úkol: přidat k požadavku client secret, který prohlížeč mít nesmí.
// Nic neukládá (žádné KV, cache ani cookies), nic neloguje (žádné console.*, výjimky se mění jen na
// kód chyby), data písní k ní nikdy nejdou.
//
//   GET  /auth/google/callback?code=…&state=…  návrat z Googlu (redirect URI OAuth klienta). Kód se tu
//        NEMĚNÍ (code_verifier PKCE je jen v prohlížeči): 303 na /#gd-code=…&gd-state=… – fragment
//        se neposílá na server ani v Referer a aplikace ho hned smaže z adresy (replaceState).
//        ?error=access_denied → /#gd-error=denied, jiná chyba nebo vadné parametry → /#gd-error=failed.
//   POST /auth/google/token    {client_id, code, code_verifier}  → tokeny
//   POST /auth/google/refresh  {client_id, refresh_token}        → nový access token
//   cokoli jiného: 404 (neznámá cesta) / 405 (jiná metoda)
//
// Odpověď 200: jen {access_token, expires_in, refresh_token, scope}; scope je jen
// "https://www.googleapis.com/auth/drive.file", nebo "" (uživatel na Googlu přístup k souborům
// nepovolil – granular consent). refresh_token posílá Google jen při výměně kódu (jinak null).
// Chyba: {error: "bad_code" | "bad_refresh" | "config" | "google" | "rate" | "bad_request" | "origin"}.
// Kontroly: Origin = původ služby (nebo ALLOWED_ORIGINS), JSON do 4 096 bajtů, formáty, client_id podle
// GOOGLE_CLIENT_ID (je-li nastavené), redirect_uri = <původ>/auth/google/callback (přesně ten, který
// aplikace poslala Googlu), timeout 10 s, volitelný Rate Limiting binding AUTH_RATE_LIMIT (stejný jako
// u GitHubu).
// Proměnné prostředí: GOOGLE_CLIENT_SECRET (Pages secret, povinné), GOOGLE_CLIENT_ID (doporučené,
// bez ní služba přijme jakékoli Client ID z config.js aplikace), ALLOWED_ORIGINS (volitelné, čárkami).

export const CALLBACK_PATH = '/auth/google/callback';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const MAX_BODY = 4096;
const TIMEOUT_MS = 10000;

// Kód z Googlu („4/0A…“) obsahuje lomítko; ve fragmentu jde zakódovaný.
const CODE_RE = /^[A-Za-z0-9._~/-]{1,512}$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const REFRESH_RE = /^[A-Za-z0-9._~/+-]{1,512}$/;
const CLIENT_ID_RE = /^[0-9]{1,30}-[a-z0-9]{1,64}\.apps\.googleusercontent\.com$/;
const TOKEN_RE = /^[A-Za-z0-9._~/+-]{1,2048}$/;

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

/** Přesměrování zpět do aplikace s výsledkem ve fragmentu. @param {URL} url @param {Record<string, string>} params @param {string} [page] */
function back(url, params, page = '/') {
  const frag = Object.entries(params).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  return new Response(null, { status: 303, headers: { ...BASE_HEADERS, Location: url.origin + page + '#' + frag } });
}

// SPIKE OnePick (jen větev bot/lyricon-disk-spike): state s předponou „spike“ = návrat na testovací
// stránku /?spike=onepick s klíči sp-… včetně picked_file_ids a scope (src/spike-onepick.js).
const PICKED_RE = /^[A-Za-z0-9_-]{1,200}(,[A-Za-z0-9_-]{1,200}){0,49}$/;
const SCOPE_RE = /^[A-Za-z0-9.:/_ -]{0,300}$/;

/** @param {URL} url @param {string} state */
function spikeCallback(url, state) {
  const q = url.searchParams;
  const page = '/?spike=onepick';
  if (q.has('error')) return back(url, { 'sp-error': String(q.get('error')).slice(0, 64).replace(/[^A-Za-z0-9_.-]/g, '_'), 'sp-state': state }, page);
  const code = q.get('code') || '';
  if (!CODE_RE.test(code)) return back(url, { 'sp-error': 'bad_code' }, page);
  const picked = q.get('picked_file_ids') || '';
  const scope = q.get('scope') || '';
  return back(url, { 'sp-code': code, 'sp-state': state, 'sp-picked': PICKED_RE.test(picked) ? picked : '', 'sp-scope': SCOPE_RE.test(scope) ? scope : '?' }, page);
}

/** Povolené původy: původ služby + ALLOWED_ORIGINS. @param {URL} url @param {Record<string, any>} env */
function allowedOrigins(url, env) {
  const extra = typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : [];
  return new Set([url.origin, ...extra]);
}

/** Návrat z Googlu (GET callback). @param {URL} url */
function callback(url) {
  const q = url.searchParams;
  const state = q.get('state') || '';
  const okState = STATE_RE.test(state);
  if (okState && state.startsWith('spike')) return spikeCallback(url, state);
  if (q.has('error')) {
    const error = q.get('error') === 'access_denied' ? 'denied' : 'failed';
    return back(url, okState ? { 'gd-error': error, 'gd-state': state } : { 'gd-error': error });
  }
  const code = q.get('code') || '';
  if (!CODE_RE.test(code) || !okState) return back(url, { 'gd-error': 'failed' });
  return back(url, { 'gd-code': code, 'gd-state': state });
}

/** Tělo POST: JSON objekt do 4 096 bajtů, jinak null. @param {Request} request */
async function readBody(request) {
  const type = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!type.startsWith('application/json')) return null;
  const len = Number(request.headers.get('Content-Length') || '0');
  if (len > MAX_BODY) return null;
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
 * Volání token endpointu Googlu (application/x-www-form-urlencoded) a převod odpovědi.
 * @param {Record<string, string>} params @param {(url: string, init: RequestInit) => Promise<Response>} fetchImpl
 * @param {'bad_code' | 'bad_refresh'} badKind
 */
async function exchange(params, fetchImpl, badKind) {
  let res;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return fail('google', 502);
  }
  if (res.status === 429) return fail('rate', 429);
  /** @type {any} */
  let j = null;
  try {
    j = await res.json();
  } catch {
    return fail('google', 502);
  }
  if (j && typeof j.error === 'string') {
    // invalid_grant = kód použitý / vypršelý / špatný verifier; u obnovy odvolaný přístup.
    if (j.error === 'invalid_grant') return fail(badKind, 401);
    if (j.error === 'invalid_client' || j.error === 'unauthorized_client' || j.error === 'redirect_uri_mismatch' || j.error === 'unsupported_grant_type') return fail('config', 502);
    return fail('google', 502);
  }
  if (!res.ok || !j || typeof j.access_token !== 'string' || !TOKEN_RE.test(j.access_token)) return fail('google', 502);
  const expires = typeof j.expires_in === 'number' && Number.isFinite(j.expires_in) && j.expires_in > 0 ? Math.floor(j.expires_in) : null;
  const refresh = typeof j.refresh_token === 'string' && REFRESH_RE.test(j.refresh_token) ? j.refresh_token : null;
  const scopes = typeof j.scope === 'string' ? j.scope.split(/\s+/) : [];
  // Jen tato pole, nic dalšího z odpovědi Googlu (token_type, id_token…) se nepropouští.
  return json(200, { access_token: j.access_token, expires_in: expires, refresh_token: refresh, scope: scopes.includes(SCOPE) ? SCOPE : '' });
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
    const known = route === CALLBACK_PATH || route === '/auth/google/token' || route === '/auth/google/refresh';
    if (!known) return new Response(null, { status: 404, headers: BASE_HEADERS });
    if (route === CALLBACK_PATH) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { ...BASE_HEADERS, Allow: 'GET' } });
      return callback(url);
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...BASE_HEADERS, Allow: 'POST' } });
    const origin = request.headers.get('Origin');
    if (!origin || !allowedOrigins(url, env).has(origin)) return fail('origin', 403);
    const secret = typeof env.GOOGLE_CLIENT_SECRET === 'string' ? env.GOOGLE_CLIENT_SECRET : '';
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
    if (typeof env.GOOGLE_CLIENT_ID === 'string' && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_ID !== clientId) return fail('config', 400);
    if (route === '/auth/google/token') {
      const { code, code_verifier: verifier } = body;
      if (typeof code !== 'string' || !CODE_RE.test(code) || typeof verifier !== 'string' || !VERIFIER_RE.test(verifier)) return fail('bad_request', 400);
      return await exchange({ client_id: clientId, client_secret: secret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: url.origin + CALLBACK_PATH }, fetchImpl, 'bad_code');
    }
    const rt = body.refresh_token;
    if (typeof rt !== 'string' || !REFRESH_RE.test(rt)) return fail('bad_request', 400);
    return await exchange({ client_id: clientId, client_secret: secret, grant_type: 'refresh_token', refresh_token: rt }, fetchImpl, 'bad_refresh');
  } catch {
    return fail('google', 502);
  }
}
