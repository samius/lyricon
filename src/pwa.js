// @ts-check
// PWA (plán kap. 5): manifest a service worker jen mimo file://. Na file:// aplikace běží stejně,
// jen bez instalace a offline cache (prohlížeč by manifest z file:// stejně nenačetl).
// Service worker se registruje jen v zabezpečeném kontextu (HTTPS, localhost) a cachuje jen
// statické soubory aplikace; data písní jsou v adrese a localStorage, do cache nikdy nejdou.
(function (LC) {
  'use strict';

  /** Lze tady PWA? (ne file://, jen HTTPS / localhost, prohlížeč umí service worker) */
  function supported() {
    return location.protocol !== 'file:' && globalThis.isSecureContext === true && 'serviceWorker' in navigator;
  }

  function addManifest() {
    if (location.protocol === 'file:' || document.querySelector('link[rel="manifest"]')) return;
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = './manifest.webmanifest';
    document.head.appendChild(link);
  }

  /** @returns {Promise<ServiceWorkerRegistration | null>} */
  async function register() {
    if (!supported()) return null;
    try {
      return await navigator.serviceWorker.register('./sw.js', { scope: './' });
    } catch {
      // Bez service workeru aplikace funguje, jen ne offline.
      return null;
    }
  }

  const api = { supported, addManifest, register };
  LC.pwa = api;
  if (typeof module === 'object' && module) module.exports = api;
  if (typeof document !== 'undefined') {
    addManifest();
    // Registrace až po načtení stránky, ať nezdržuje první vykreslení.
    if (document.readyState === 'complete') void register();
    else addEventListener('load', () => void register());
  }
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
