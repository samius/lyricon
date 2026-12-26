// @ts-check
// Trvalé úložiště prohlížeče, navigator.storage.persist() (tech v1.1 kap. 7, UX kap. 8).
//  - Žádost bez ptaní jen z akce uživatele (první úprava písně v této relaci stránky, stažení zálohy),
//    nikdy při spuštění; jen když ještě není povoleno. Firefox se ptá dialogem a bez nedávné akce
//    uživatele žádost zamítne, Chromium a Safari rozhodnou samy.
//  - Výsledek se jen zobrazí (řádek v sekci Toto zařízení). Po zamítnutí nejvýš jedna lišta za život
//    prohlížeče: `lyricon:persist-tip` v localStorage (rozšíření pravidla „jen URL“ podle tech kap. 1.2).
//  - Na file:// a bez API se nic nevolá a řádek se nezobrazuje.
// Závislosti na prohlížeči jdou zvenku, modul běží i v Node testech.
(function (LC) {
  'use strict';

  const TIP_KEY = 'lyricon:persist-tip';
  /** Jednorázová lišta až od tolika vlastních písní v knihovně (UX 8). */
  const TIP_MIN_SONGS = 3;

  /**
   * @typedef {{ persist?: () => Promise<boolean>, persisted?: () => Promise<boolean> }} StorageManagerLike
   * @param {{
   *   manager: StorageManagerLike | null | undefined,
   *   protocol: string,
   *   storage: { getItem(k: string): string | null, setItem(k: string, v: string): void } | null,
   * }} env
   */
  function createPersist(env) {
    const m = env.manager;
    const ok = env.protocol !== 'file:' && !!m && typeof m.persist === 'function' && typeof m.persisted === 'function';
    /** Žádost v této relaci stránky už proběhla (první úprava). */
    let asked = false;

    /** @returns {Promise<boolean | null>} null = nepodporováno / chyba */
    async function persisted() {
      if (!ok || !m || !m.persisted) return null;
      try {
        return await m.persisted();
      } catch {
        return null;
      }
    }

    return {
      /** Lze API použít (ne file://, prohlížeč ho má)? */
      get supported() {
        return ok;
      },
      persisted,
      /**
       * Požádá o trvalé úložiště, jen když ještě není povolené. Volat z obsluhy akce uživatele.
       * @param {{ once?: boolean }} [opts] once: jen první volání v relaci stránky (úprava písně)
       * @returns {Promise<boolean | null>} výsledek (true = povoleno), null = nežádalo se
       */
      async request(opts = {}) {
        if (!ok || !m || !m.persist) return null;
        if (opts.once) {
          if (asked) return null;
          asked = true;
        }
        // persisted() je rychlé, akce uživatele (Firefox) mezitím nevyprší.
        if ((await persisted()) !== false) return null;
        try {
          return await m.persist();
        } catch {
          return null;
        }
      },
      /** Má se po zamítnutí ukázat jednorázová lišta? @param {number} ownSongs */
      tipDue(ownSongs) {
        if (!ok || ownSongs < TIP_MIN_SONGS || !env.storage) return false;
        try {
          return env.storage.getItem(TIP_KEY) === null;
        } catch {
          return false;
        }
      },
      /** Lišta už byla (zavřená nebo použitá): víc se neukáže. */
      tipDone() {
        if (!env.storage) return;
        try {
          env.storage.setItem(TIP_KEY, '1');
        } catch {
          /* plné úložiště: lišta se může ukázat znovu, nevadí */
        }
      },
    };
  }

  const api = { createPersist, TIP_KEY, TIP_MIN_SONGS };
  LC.persist = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
