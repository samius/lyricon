// @ts-check
// Přihlášení ke GitHubu (tech v2.0 kap. 5.1, 5.5, 5.7). Zatím jen vlastní (fine-grained) token;
// přihlášení přes GitHub App přibude v kroku 6 se stejným rozhraním `token()` / `refresh()`.
//  - Token je jen v localStorage `lyricon:gh-auth` = {"k":"pat","at":"<token>"}. Nikdy v adrese,
//    v souboru .lyricon, v záloze knihovny, v textu chyb ani v konzoli; zná ho jen tento modul
//    a gh.js přes auth.token() (lint hlídá, že klíč a předpony tokenů jsou jen tady).
//  - Odpojení (forget) token smaže.
(function (LC) {
  'use strict';

  const KEY = 'lyricon:gh-auth';
  /** Znaky tokenu GitHubu (ghp_…, github_pat_…); jiný znak by ani nešel poslat v hlavičce. */
  const TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;

  /**
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} StorageLike
   * @typedef {{ token(): Promise<string>, refresh(): Promise<boolean> }} Auth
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

  /** @param {StorageLike} storage @returns {{ k: 'pat', at: string } | null} */
  function read(storage) {
    try {
      const o = JSON.parse(storage.getItem(KEY) || 'null');
      if (o && o.k === 'pat' && typeof o.at === 'string' && validToken(o.at)) return { k: 'pat', at: o.at };
    } catch {
      /* poškozený záznam = nepřihlášeno */
    }
    return null;
  }

  /** Uloží vlastní token (po ověření). @param {StorageLike} storage @param {string} token */
  function savePat(storage, token) {
    storage.setItem(KEY, JSON.stringify({ k: 'pat', at: token }));
  }

  /** Je uložený token? @param {StorageLike} storage */
  function has(storage) {
    return read(storage) !== null;
  }

  /** Odpojit a zapomenout token. @param {StorageLike} storage */
  function forget(storage) {
    storage.removeItem(KEY);
  }

  /**
   * Přihlášení pro gh.js. `token` = pevný token (ověření ve formuláři před uložením), jinak
   * uložený. Bez tokenu SyncError('gh-auth').
   * @param {StorageLike} storage @param {string} [token] @returns {Auth}
   */
  function createAuth(storage, token) {
    return {
      async token() {
        const t = token || (read(storage) || { at: '' }).at;
        if (!t) throw new LC.sync.SyncError('gh-auth');
        return t;
      },
      // Vlastní token obnovit nejde (krok 6: GitHub App).
      async refresh() {
        return false;
      },
    };
  }

  const api = { createAuth, clean, validToken, kind, has, savePat, forget, KEY };
  LC.auth = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
