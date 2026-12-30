// @ts-check
// SPIKE (jen větev bot/lyricon-disk-spike, nemerguje se): Google OnePick přes OAuth redirect bez Google JS.
// Adresa ?spike=onepick místo aplikace ukáže testovací stránku: přihlášení s výběrem složky
// (scope jen drive.file, PKCE, prompt=consent&trigger_onepick=true&allow_folder_selection=true),
// pak nad vybranou složkou výpis, čtení, zápis, úprava cizího souboru, obnova tokenu a koš/smazání/
// odebrání ze složky u cizího souboru. Výsledky jako text (ano/ne, ID souborů, texty chyb) ke zkopírování.
// Tokeny se nikdy neukazují ani nekopírují; leží jen v localStorage lyricon:spike-onepick (tlačítko Zapomenout).
// Návrat z Googlu: Pages Function pozná state s předponou „spike“ a přesměruje na
// /?spike=onepick#sp-code=…&sp-state=…&sp-picked=…&sp-scope=… (server/google-auth.mjs).
(function (LC) {
  'use strict';

  const KEY = 'lyricon:spike-onepick';
  const LOGIN_KEY = 'lyricon:spike-onepick-login';
  const LOG_KEY = 'lyricon:spike-onepick-log';
  const ROLE_KEY = 'lyricon:spike-onepick-role';
  const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com';
  const ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
  const FILE_FIELDS = 'id,name,mimeType,ownedByMe,createdTime,trashed,parents,capabilities(canEdit,canTrash,canDelete,canListChildren,canAddChildren,canRemoveChildren,canRemoveMyDriveParent)';

  /** @returns {boolean} */
  function active() {
    try {
      return typeof location === 'object' && new URLSearchParams(location.search).get('spike') === 'onepick';
    } catch {
      return false;
    }
  }

  /** @param {Uint8Array} bytes */
  function base64url(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function random() {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    return base64url(b);
  }

  /** @param {string} k @returns {any} */
  function load(k) {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch {
      return null;
    }
  }

  /** @param {string} k @param {any} v */
  function store(k, v) {
    localStorage.setItem(k, JSON.stringify(v));
  }

  function clientId() {
    const g = LC.config && LC.config.google;
    return g ? g.clientId : '';
  }

  function role() {
    return localStorage.getItem(ROLE_KEY) || '?';
  }

  /** @type {HTMLPreElement | null} */
  let out = null;

  /** @param {string} line */
  function log(line) {
    const t = new Date().toTimeString().slice(0, 8);
    const lines = load(LOG_KEY) || [];
    lines.push('[' + t + ' ' + role() + '] ' + line);
    store(LOG_KEY, lines.slice(-400));
    if (out) out.textContent = lines.join('\n');
  }

  /** Popis chyby z odpovědi Googlu (kód, reason, message). @param {Response} res */
  async function errText(res) {
    let body = '';
    try {
      body = await res.text();
    } catch {
      /* bez těla */
    }
    try {
      const j = JSON.parse(body);
      const e = j && j.error;
      if (e && typeof e === 'object') {
        const reason = Array.isArray(e.errors) && e.errors[0] ? e.errors[0].reason : e.status;
        return 'HTTP ' + res.status + ' ' + (reason || '') + ': ' + (e.message || '');
      }
      if (j && typeof j.error === 'string') return 'HTTP ' + res.status + ' ' + j.error;
    } catch {
      /* není JSON */
    }
    return 'HTTP ' + res.status + ' ' + body.slice(0, 200);
  }

  // ---- přihlášení ----

  async function begin() {
    const state = 'spike' + random();
    const verifier = random();
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(LOGIN_KEY, JSON.stringify({ state, verifier }));
    const q = new URLSearchParams({
      client_id: clientId(), redirect_uri: location.origin + '/auth/google/callback', response_type: 'code', scope: SCOPE,
      state, code_challenge: base64url(new Uint8Array(buf)), code_challenge_method: 'S256', access_type: 'offline',
      prompt: 'consent', trigger_onepick: 'true', allow_folder_selection: 'true',
    });
    log('Přihlášení: přechod na Google (OnePick, jen drive.file).');
    location.assign(AUTHORIZE_URL + '?' + q.toString());
  }

  /** Návrat z Googlu ve fragmentu. */
  async function finishIfReturn() {
    const h = location.hash;
    if (!/^#sp-(code|error)=/.test(h)) return;
    history.replaceState(null, '', location.pathname + location.search);
    /** @type {Record<string, string>} */
    const p = {};
    for (const part of h.slice(1).split('&')) {
      const j = part.indexOf('=');
      if (j > 0) {
        try {
          p[part.slice(0, j)] = decodeURIComponent(part.slice(j + 1));
        } catch {
          /* vadný díl */
        }
      }
    }
    const login = (() => {
      try {
        return JSON.parse(sessionStorage.getItem(LOGIN_KEY) || 'null');
      } catch {
        return null;
      }
    })();
    sessionStorage.removeItem(LOGIN_KEY);
    const picked = (p['sp-picked'] || '').split(',').filter((s) => ID_RE.test(s));
    log('1) Picker / návrat z Googlu: ' + ('sp-error' in p ? 'chyba „' + p['sp-error'] + '“' : 'ano, kód přišel'));
    log('2) picked_file_ids v callbacku: ' + (picked.length ? 'ano – ' + picked.join(', ') : 'NE (prázdné)'));
    log('   scope v callbacku: ' + (p['sp-scope'] || '(žádný)'));
    if ('sp-error' in p) return;
    if (!login || login.state !== p['sp-state']) {
      log('   NE – state nesedí (jiná karta / starý návrat), kód se neposílá.');
      return;
    }
    const res = await fetch('/auth/google/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', credentials: 'omit',
      body: JSON.stringify({ client_id: clientId(), code: p['sp-code'], code_verifier: login.verifier }),
    });
    if (!res.ok) {
      log('   Výměna kódu za token: NE – ' + (await errText(res)));
      return;
    }
    const d = await res.json();
    store(KEY, { at: d.access_token, rt: d.refresh_token || null, ae: Date.now() + (d.expires_in || 3600) * 1000, picked, folder: picked[0] || '' });
    log('   Výměna kódu za token: ano; scope „' + (d.scope || '') + '“; refresh token: ' + (d.refresh_token ? 'ano' : 'NE'));
  }

  async function refresh() {
    const s = load(KEY);
    if (!s || !s.rt) {
      log('4) Obnova tokenu: NE – chybí refresh token (přihlas se znovu).');
      return false;
    }
    const res = await fetch('/auth/google/refresh', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', credentials: 'omit',
      body: JSON.stringify({ client_id: clientId(), refresh_token: s.rt }),
    });
    if (!res.ok) {
      log('4) Obnova tokenu: NE – ' + (await errText(res)));
      return false;
    }
    const d = await res.json();
    const changed = d.access_token !== s.at;
    store(KEY, { ...s, at: d.access_token, ae: Date.now() + (d.expires_in || 3600) * 1000 });
    log('4) Obnova tokenu: ano; nový access token ' + (changed ? 'se liší od starého' : 'je STEJNÝ') + '; scope „' + (d.scope || '') + '“');
    return true;
  }

  // ---- Drive ----

  /** @param {string} path @param {RequestInit} [init] */
  async function api(path, init = {}) {
    const s = load(KEY);
    if (!s || !s.at) throw new Error('nepřihlášeno');
    const headers = Object.assign({ Authorization: 'Bearer ' + s.at }, init.headers || {});
    return fetch(API + path, { ...init, headers, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  }

  function folder() {
    const s = load(KEY);
    return s && s.folder ? String(s.folder) : '';
  }

  /** @type {any[]} */
  let lastList = [];

  async function folderInfo() {
    const f = folder();
    const res = await api('/drive/v3/files/' + f + '?supportsAllDrives=true&fields=' + encodeURIComponent(FILE_FIELDS));
    if (!res.ok) return log('3a) Metadata vybrané složky ' + f + ': NE – ' + (await errText(res)));
    const j = await res.json();
    log('3a) Metadata vybrané složky: ano – ' + j.id + ' „' + j.name + '“ ' + j.mimeType + ', moje: ' + (j.ownedByMe ? 'ano' : 'ne') + ', capabilities ' + JSON.stringify(j.capabilities));
  }

  async function list(label = '3b) Výpis složky') {
    const f = folder();
    const q = encodeURIComponent("'" + f + "' in parents and trashed = false");
    const res = await api('/drive/v3/files?q=' + q + '&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=' + encodeURIComponent('files(' + FILE_FIELDS + ')'));
    if (!res.ok) {
      log(label + ': NE – ' + (await errText(res)));
      return;
    }
    const j = await res.json();
    lastList = j.files || [];
    log(label + ': ano – ' + lastList.length + ' souborů' + (lastList.length ? ':' : ''));
    for (const x of lastList) {
      log('     ' + x.id + ' „' + x.name + '“ ' + (x.ownedByMe ? 'MŮJ' : 'cizí') + ', vytvořen ' + x.createdTime + ', canEdit ' + x.capabilities?.canEdit + ', canTrash ' + x.capabilities?.canTrash + ', canDelete ' + x.capabilities?.canDelete + ', canRemoveMyDriveParent ' + x.capabilities?.canRemoveMyDriveParent);
    }
    renderTargets();
  }

  async function readAll() {
    if (!lastList.length) await list();
    for (const x of lastList) {
      if (x.mimeType === 'application/vnd.google-apps.folder') continue;
      const res = await api('/drive/v3/files/' + x.id + '?alt=media&supportsAllDrives=true');
      if (!res.ok) {
        log('3c) Čtení ' + x.id + ' „' + x.name + '“ (' + (x.ownedByMe ? 'můj' : 'cizí') + '): NE – ' + (await errText(res)));
        continue;
      }
      const t = await res.text();
      log('3c) Čtení ' + x.id + ' „' + x.name + '“ (' + (x.ownedByMe ? 'můj' : 'cizí') + '): ano – ' + t.length + ' znaků, začátek „' + t.slice(0, 60).replace(/\s+/g, ' ') + '“');
    }
  }

  async function create() {
    const n = (Number(localStorage.getItem(KEY + '-n')) || 0) + 1;
    localStorage.setItem(KEY + '-n', String(n));
    const name = 'spike-' + role() + '-' + n + '.txt';
    const boundary = 'spike' + random();
    const meta = JSON.stringify({ name, parents: [folder()], mimeType: 'text/plain' });
    const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + boundary
      + '\r\nContent-Type: text/plain\r\n\r\nZapsal ' + role() + ' ' + new Date().toISOString() + '\r\n--' + boundary + '--';
    const res = await api('/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
    });
    if (!res.ok) return log('3d) Zápis nového souboru „' + name + '“: NE – ' + (await errText(res)));
    const j = await res.json();
    log('3d) Zápis nového souboru: ano – ' + j.id + ' „' + j.name + '“');
  }

  /** @param {string} id */
  function nameOf(id) {
    const x = lastList.find((f) => f.id === id);
    return x ? '„' + x.name + '“' : '';
  }

  /** @param {string} id */
  async function updateOther(id) {
    const res = await api('/upload/drive/v3/files/' + id + '?uploadType=media&supportsAllDrives=true&fields=id,name,headRevisionId', {
      method: 'PATCH', headers: { 'Content-Type': 'text/plain' }, body: 'Upravil ' + role() + ' ' + new Date().toISOString(),
    });
    if (!res.ok) return log('3e) Úprava cizího souboru ' + id + ' ' + nameOf(id) + ': NE – ' + (await errText(res)));
    log('3e) Úprava cizího souboru ' + id + ' ' + nameOf(id) + ': ano');
  }

  /** @param {string} id */
  async function trash(id) {
    const res = await api('/drive/v3/files/' + id + '?supportsAllDrives=true&fields=id,trashed', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
    });
    if (!res.ok) return log('5a) Koš u ' + id + ' ' + nameOf(id) + ': NE – ' + (await errText(res)));
    log('5a) Koš u ' + id + ' ' + nameOf(id) + ': ano (soubor je v koši)');
  }

  /** @param {string} id */
  async function del(id) {
    const res = await api('/drive/v3/files/' + id + '?supportsAllDrives=true', { method: 'DELETE' });
    if (!res.ok) return log('5b) Trvalé smazání ' + id + ' ' + nameOf(id) + ': NE – ' + (await errText(res)));
    log('5b) Trvalé smazání ' + id + ' ' + nameOf(id) + ': ano (SMAZÁNO)');
  }

  /** @param {string} id */
  async function removeParent(id) {
    const res = await api('/drive/v3/files/' + id + '?supportsAllDrives=true&removeParents=' + folder() + '&fields=id,parents', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    if (!res.ok) return log('5c) Odebrání ze složky (removeParents) u ' + id + ' ' + nameOf(id) + ': NE – ' + (await errText(res)));
    const j = await res.json();
    log('5c) Odebrání ze složky u ' + id + ' ' + nameOf(id) + ': ano – rodiče teď ' + JSON.stringify(j.parents || []));
  }

  // ---- stránka ----

  /** @type {HTMLSelectElement | null} */
  let targets = null;

  function renderTargets() {
    if (!targets) return;
    const others = lastList.filter((x) => !x.ownedByMe);
    targets.replaceChildren(...others.map((x) => {
      const o = document.createElement('option');
      o.value = x.id;
      o.textContent = x.name + ' (' + x.id + ')';
      return o;
    }));
    if (!others.length) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = '(ve výpisu není cizí soubor – nejdřív Výpis složky)';
      targets.append(o);
    }
  }

  /** @param {string} text @param {() => Promise<unknown>} fn @param {boolean} [danger] */
  function button(text, fn, danger) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (danger) b.className = 'danger';
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        log(text + ': chyba – ' + (e instanceof Error ? e.message : String(e)));
      } finally {
        b.disabled = false;
      }
    });
    return b;
  }

  /** @param {string} tag @param {string} text */
  function el(tag, text) {
    const e = document.createElement(tag);
    e.textContent = text;
    return e;
  }

  /** @param {...HTMLElement} kids */
  function row(...kids) {
    const d = document.createElement('p');
    d.append(...kids);
    return d;
  }

  function targetId() {
    const id = targets ? targets.value : '';
    if (!ID_RE.test(id)) throw new Error('vyber cizí soubor ze seznamu');
    return id;
  }

  async function run() {
    document.title = 'Lyricon – spike OnePick';
    const main = document.createElement('main');
    main.className = 'spike';
    out = document.createElement('pre');
    out.textContent = (load(LOG_KEY) || []).join('\n');
    targets = document.createElement('select');
    const roleSel = document.createElement('select');
    for (const [v, t] of [['?', 'Kdo jsem? (vyber)'], ['A', 'A – vlastník složky'], ['B', 'B – člen (Editor)']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      roleSel.append(o);
    }
    roleSel.value = role();
    roleSel.addEventListener('change', () => localStorage.setItem(ROLE_KEY, roleSel.value));
    const picked = document.createElement('p');
    const showPicked = () => {
      const s = load(KEY);
      picked.textContent = s && s.folder ? 'Vybraná složka: ' + s.folder + (s.picked && s.picked.length > 1 ? ' (vybráno ' + s.picked.length + ')' : '') : 'Zatím nic vybráno.';
    };
    showPicked();
    main.append(
      el('h1', 'Spike: Google OnePick (drive.file)'),
      el('p', 'Testovací stránka – NENÍ to aplikace. Tokeny se nikde neukazují; do zprávy kopíruj jen výsledky dole.'),
      row(roleSel),
      row(button('Přihlásit a vybrat složku (OnePick)', begin)),
      picked,
      row(
        button('Metadata složky', folderInfo),
        button('Výpis složky', () => list()),
        button('Přečíst všechny soubory', readAll),
        button('Zapsat nový soubor', create),
      ),
      row(
        button('Obnovit token a znovu vypsat', async () => {
          if (await refresh()) await list('4) Výpis po obnově tokenu');
        }),
      ),
      el('h2', 'Cizí soubor (vytvořil jiný účet)'),
      row(targets),
      row(
        button('Upravit obsah', () => updateOther(targetId())),
        button('Do koše', () => trash(targetId()), true),
        button('Smazat trvale', () => del(targetId()), true),
        button('Odebrat ze složky', () => removeParent(targetId()), true),
      ),
      el('h2', 'Výsledky'),
      row(
        button('Zkopírovat výsledky', async () => {
          await navigator.clipboard.writeText((load(LOG_KEY) || []).join('\n'));
        }),
        button('Vymazat výsledky', async () => {
          localStorage.removeItem(LOG_KEY);
          if (out) out.textContent = '';
        }),
        button('Zapomenout přihlášení spiku', async () => {
          localStorage.removeItem(KEY);
          log('Přihlášení spiku zapomenuto.');
        }),
      ),
      out,
    );
    document.body.replaceChildren(main);
    renderTargets();
    try {
      await finishIfReturn();
    } catch (e) {
      log('Návrat z Googlu: chyba – ' + (e instanceof Error ? e.message : String(e)));
    }
    showPicked();
  }

  const spikeOnepick = { active, run };
  LC.spikeOnepick = spikeOnepick;
  if (typeof module === 'object' && module) module.exports = spikeOnepick;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
