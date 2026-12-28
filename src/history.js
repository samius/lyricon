// @ts-check
// Zpět/Znovu (plán kap. 2.4): zásobník celých předchozích stavů v paměti, max 200 kroků.
// Psaní do jednoho řádku se slučuje do jednoho kroku, dokud nepřijde pauza 1 s.
// UI stav (pohled, vybraný řádek) se do historie nepočítá – nese se ze současného stavu.
// Undo nepatří do URL ani do úložiště; reload ho zahodí.
(function (LC) {
  'use strict';

  /**
   * @param {Song} initial
   * @param {{ limit?: number, mergeMs?: number, now?: () => number }} [opts]
   */
  function createHistory(initial, opts = {}) {
    const limit = opts.limit || 200;
    const mergeMs = opts.mergeMs === undefined ? 1000 : opts.mergeMs;
    const now = opts.now || (() => Date.now());
    /** @type {Song[]} */
    let past = [];
    /** @type {Song[]} */
    let future = [];
    let present = initial;
    /** @type {string | null} */
    let lastKey = null;
    let lastTime = 0;

    /** Přenese aktuální UI stav do stavu z historie. @param {Song} s */
    function withUi(s) {
      const out = { ...s };
      if (present.ui) {
        // Vybraný/označené řádky, které ve vráceném stavu neexistují, se zahodí.
        const ui = { ...present.ui };
        const exists = (/** @type {string} */ l) => Object.prototype.hasOwnProperty.call(s.r, l);
        if (ui.s && !exists(ui.s)) delete ui.s;
        if (ui.d) ui.d = ui.d.filter(exists);
        out.ui = ui;
      } else delete out.ui;
      return out;
    }

    return {
      get present() {
        return present;
      },
      get canUndo() {
        return past.length > 0;
      },
      get canRedo() {
        return future.length > 0;
      },
      /**
       * Zapíše nový stav. Se stejným `mergeKey` jako minulý zápis (a do `mergeMs` od něj)
       * se kroky sloučí – Zpět pak vrátí stav před prvním z nich. `hold` = sloučit bez ohledu na pauzu
       * (jedno otevření bubliny akordů = jeden krok, dokud ho nic jiného nepřeruší).
       * @param {Song} next @param {string} [mergeKey] @param {boolean} [hold]
       */
      commit(next, mergeKey, hold = false) {
        const t = now();
        const merge = mergeKey && mergeKey === lastKey && (hold || t - lastTime < mergeMs) && past.length > 0;
        if (!merge) {
          past.push(present);
          if (past.length > limit) past = past.slice(past.length - limit);
        }
        present = next;
        future = [];
        lastKey = mergeKey || null;
        lastTime = t;
      },
      /** Změna UI stavu: nový krok nevzniká. @param {Song} next */
      setUi(next) {
        present = next;
      },
      /** Ukončí slučování (např. při opuštění řádku). */
      seal() {
        lastKey = null;
      },
      undo() {
        if (!past.length) return present;
        future.push(present);
        present = withUi(/** @type {Song} */ (past.pop()));
        lastKey = null;
        return present;
      },
      redo() {
        if (!future.length) return present;
        past.push(present);
        present = withUi(/** @type {Song} */ (future.pop()));
        lastKey = null;
        return present;
      },
      /**
       * Zahodí poslední krok bez možnosti Znovu (např. nezměněná nová varianta po Esc).
       * UI stav zůstane současný.
       */
      revert() {
        if (!past.length) return present;
        present = withUi(/** @type {Song} */ (past.pop()));
        lastKey = null;
        return present;
      },
      /**
       * Přepíše všechny stavy historie (Zpět i Znovu) – např. když se píseň kvůli souběžné úpravě
       * v jiné kartě uložila jako kopie s novým id. Kroky zůstanou. @param {(s: Song) => Song} fn
       */
      rebase(fn) {
        past = past.map(fn);
        future = future.map(fn);
        present = fn(present);
      },
      /** Úplně nový stav (jiná píseň): historie se zahodí. @param {Song} s */
      reset(s) {
        past = [];
        future = [];
        present = s;
        lastKey = null;
      },
    };
  }

  const api = { createHistory };
  LC.history = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
