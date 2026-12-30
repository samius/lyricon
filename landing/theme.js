// Jediný skript stránek lyricon.cz (index.html a soukromi.html): pamatuje si volbu přepínače vzhledu.
//  - Klíč localStorage `lyricon:theme` = "light" nebo "dark". Volba Podle systému klíč smaže.
//  - Načítá se v <head> bez defer/async: uloženou volbu zapíše na <html data-theme="…"> dřív, než prohlížeč
//    vykreslí první obsah, takže nic neproblikne. Barvy a snímky podle data-theme vybírá CSS stránky.
//  - Přepínač (tři nativní radio) funguje i bez tohohle skriptu přes CSS :has(), jen si volbu nepamatuje.
//    Když úložiště prohlížeče nejde číst nebo do něj nejde zapsat, skript se stáhne stranou a platí totéž.
//  - Nic neposílá do sítě, nečte ani nezapisuje nic jiného než ten jeden klíč. CSP stránek povoluje jen tento
//    soubor (script-src https://lyricon.cz/theme.js, i s www); úložiště lyricon.cz je oddělené od app.lyricon.cz.
(function () {
  'use strict';
  var KEY = 'lyricon:theme';
  var root = document.documentElement;
  // Prohlížeč bez :has() přepínač neukazuje (CSS @supports), takže by uloženou volbu neměl čím změnit.
  if (!(window.CSS && CSS.supports && CSS.supports('selector(:has(*))'))) return;
  /** Jde úložiště používat? Po první chybě už ne (do konce života stránky). */
  var usable = true;

  /** Uložená volba: "light", "dark", "" (podle systému), nebo null, když úložiště nejde číst. */
  function read() {
    if (!usable) return null;
    try {
      var v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : '';
    } catch (e) {
      usable = false;
      return null;
    }
  }

  /** Vzhled na <html>: "" nebo null atribut odebere (řídí systém, nebo samotný přepínač přes :has()). */
  function show(v) {
    if (v) root.setAttribute('data-theme', v);
    else root.removeAttribute('data-theme');
  }

  /** Stránka i přepínač podle úložiště. Vrací false, dokud přepínač v dokumentu není. */
  function sync() {
    var v = read();
    show(v);
    if (v === null) return true;
    var input = /** @type {HTMLInputElement | null} */ (document.getElementById('theme-' + (v || 'auto')));
    if (!input) return false;
    input.checked = true;
    return true;
  }

  // Před prvním vykreslením: přepínač ještě v dokumentu není, označí se hned, jak ho prohlížeč načte.
  if (!sync() && typeof MutationObserver === 'function') {
    var seen = new MutationObserver(function () {
      if (sync()) seen.disconnect();
    });
    seen.observe(root, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', function () {
      seen.disconnect();
    });
  }
  document.addEventListener('DOMContentLoaded', sync);
  // Návrat tlačítkem Zpět (stránka z paměti prohlížeče) a změna v jiné kartě: volba se mezitím mohla změnit.
  window.addEventListener('pageshow', sync);
  window.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === null) sync();
  });

  document.addEventListener('change', function (e) {
    var t = /** @type {HTMLInputElement | null} */ (e.target);
    if (!t || t.name !== 'theme' || !t.checked) return;
    var v = t.id === 'theme-light' ? 'light' : t.id === 'theme-dark' ? 'dark' : '';
    if (usable) {
      try {
        if (v) localStorage.setItem(KEY, v);
        else localStorage.removeItem(KEY);
      } catch (err) {
        usable = false;
      }
    }
    // Bez úložiště zůstane jen přepínač a :has(), atribut by po obnovení stránky neplatil.
    show(usable ? v : null);
  });
})();
