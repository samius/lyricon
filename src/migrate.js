// @ts-check
// Migrace starších verzí schématu (plán kap. 3.5). Řetěz kroků verze N → N+1 nad
// rozbaleným JSON; odkaz `lcN` projde všemi kroky až na aktuální verzi.
// Verze 1 je první, řetěz je zatím prázdný. Nové volitelné pole verzi nezvedá
// (pravidlo neznámých polí, docs/url-format.md).
(function (LC) {
  'use strict';
  const U = LC.util;

  /**
   * MIGRATIONS[n] převede objekt verze n na verzi n+1.
   * @type {Record<number, (obj: any) => any>}
   */
  const MIGRATIONS = {};

  /**
   * @param {unknown} obj rozbalený JSON
   * @param {number} from verze odkazu
   * @param {{ steps?: Record<number, (obj: any) => any>, current?: number }} [opts] (pro testy)
   */
  function migrate(obj, from, opts = {}) {
    const steps = opts.steps || MIGRATIONS;
    const current = opts.current || U.FORMAT_VERSION;
    if (!Number.isInteger(from) || from < 1) throw new U.LcError('not-lyricon', 'neplatná verze ' + from);
    if (from > current) throw new U.LcError('newer-version', 'odkaz je z novější verze (' + from + ')');
    let out = obj;
    for (let v = from; v < current; v++) {
      const step = steps[v];
      if (!step) throw new U.LcError('invalid', 'chybí migrace ' + v + ' → ' + (v + 1));
      out = step(out);
    }
    return out;
  }

  const api = { migrate, MIGRATIONS };
  LC.migrate = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
