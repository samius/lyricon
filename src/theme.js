// @ts-check
// Vzhled aplikace: Podle systému / Světlý / Tmavý (volba pro zařízení, ne pro píseň).
//  - Volba v localStorage `lyricon:theme` = 'light' | 'dark'; Podle systému = klíč chybí. Nejde do písně,
//    odkazu, souboru, synchronizace ani do Zpět. Bez úložiště platí volba do obnovení stránky.
//  - Na <html> je vždy `data-theme` = výsledný režim ('light' | 'dark'), podle něj app.css přepíná tokeny;
//    `data-theme-fixed` = uživatel zvolil režim sám (pak color-scheme jen ten režim, jinak „light dark“).
//  - Skript se načítá synchronně v <head> (ne defer), takže první vykreslený snímek je už ve zvoleném
//    režimu, včetně meta theme-color. CSP beze změny: soubor ze stejného původu, žádný inline kód ani styl.
//  - Podle systému sleduje změnu prefers-color-scheme za běhu; volba z jiné karty přijde událostí storage.
//  - Přepnutí za běhu nespustí přechody barev (třída theme-switch na dobu přepnutí).
// Bez DOM v Node testech: createTheme dostane prostředí zvenku, samo se spustí jen v prohlížeči.
(function (LC) {
  'use strict';

  const KEY = 'lyricon:theme';
  /** @typedef {'system' | 'light' | 'dark'} Choice */
  /** @typedef {'light' | 'dark'} Mode */
  /** @type {readonly Choice[]} */
  const CHOICES = Object.freeze(['system', 'light', 'dark']);
  /** theme-color podle režimu (stejné barvy jako --bar-solid). */
  const COLORS = Object.freeze({ light: '#ffffff', dark: '#0e1430' });
  const SYSTEM_DARK = '(prefers-color-scheme: dark)';

  /** @param {unknown} v @returns {v is Choice} */
  const isChoice = (v) => typeof v === 'string' && /** @type {readonly string[]} */ (CHOICES).includes(v);

  /** Uložená volba; cokoli jiného (i chyba úložiště) = Podle systému. @param {Pick<Storage, 'getItem'> | null | undefined} storage @returns {Choice} */
  function read(storage) {
    try {
      const v = storage ? storage.getItem(KEY) : null;
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch {
      return 'system';
    }
  }

  /** Uloží volbu (Podle systému = smazat klíč). Vrací false, když úložiště nejde použít. @param {Pick<Storage, 'setItem' | 'removeItem'> | null | undefined} storage @param {Choice} choice */
  function write(storage, choice) {
    try {
      if (!storage) return false;
      if (choice === 'system') storage.removeItem(KEY);
      else storage.setItem(KEY, choice);
      return true;
    } catch {
      return false;
    }
  }

  /** Výsledný režim. @param {Choice} choice @param {boolean} systemDark @returns {Mode} */
  const resolve = (choice, systemDark) => (choice === 'system' ? (systemDark ? 'dark' : 'light') : choice);

  /**
   * Obsah meta theme-color: Podle systému každá meta svou barvu podle svého media (prohlížeč vybere sám),
   * při pevné volbě všechny barvu zvoleného režimu.
   * @param {string} media @param {Choice} choice
   */
  const metaColor = (media, choice) => (choice === 'system' ? (/dark/.test(media) ? COLORS.dark : COLORS.light) : COLORS[choice]);

  /**
   * @typedef {{
   *   root: { setAttribute(n: string, v: string): void, removeAttribute(n: string): void, classList: { add(c: string): void, remove(c: string): void } },
   *   storage?: Storage | null,
   *   media?: { matches: boolean, addEventListener?: (t: 'change', fn: () => void) => void } | null,
   *   metas?: () => ArrayLike<{ media: string, content: string }>,
   *   flush?: () => void,
   *   win?: { addEventListener(t: 'storage', fn: (e: { key: string | null }) => void): void } | null,
   * }} Env
   */

  /** @param {Env} env */
  function createTheme(env) {
    const { root, storage = null, media = null } = env;
    let choice = read(storage);
    /** @type {Set<() => void>} */
    const subs = new Set();
    let applied = false;

    const mode = () => resolve(choice, !!(media && media.matches));

    function apply() {
      // Přepnutí za běhu bez přechodů: třída vypne transition, styl se přepočítá a třída zmizí.
      const quiet = applied;
      if (quiet) root.classList.add('theme-switch');
      root.setAttribute('data-theme', mode());
      if (choice === 'system') root.removeAttribute('data-theme-fixed');
      else root.setAttribute('data-theme-fixed', '');
      for (const m of Array.from(env.metas ? env.metas() : [])) {
        const c = metaColor(m.media, choice);
        if (m.content !== c) m.content = c;
      }
      if (quiet) {
        if (env.flush) env.flush();
        root.classList.remove('theme-switch');
      }
      applied = true;
    }

    const notify = () => { for (const fn of subs) fn(); };

    if (media && media.addEventListener) {
      media.addEventListener('change', () => {
        if (choice !== 'system') return;
        apply();
        notify();
      });
    }
    if (env.win) {
      env.win.addEventListener('storage', (e) => {
        if (e.key !== KEY && e.key !== null) return;
        const next = read(storage);
        if (next === choice) return;
        choice = next;
        apply();
        notify();
      });
    }
    apply();

    return {
      /** Aktuální volba. */
      choice: () => choice,
      /** Výsledný režim. */
      mode,
      /** Změní volbu a hned ji použije; uloží, když to jde. @param {Choice} next */
      set(next) {
        if (!isChoice(next) || next === choice) return;
        choice = next;
        write(storage, next);
        apply();
        notify();
      },
      /** Zavolá fn po každé změně režimu nebo volby (i z jiné karty). @param {() => void} fn */
      onChange(fn) {
        subs.add(fn);
        return () => { subs.delete(fn); };
      },
    };
  }

  /** @returns {Storage | null} */
  function localStore() {
    try {
      return globalThis.localStorage;
    } catch {
      return null;
    }
  }

  /** Spuštění v prohlížeči (hned při načtení skriptu v <head>). */
  function boot() {
    const doc = document;
    const root = doc.documentElement;
    return createTheme({
      root,
      storage: localStore(),
      media: typeof matchMedia === 'function' ? matchMedia(SYSTEM_DARK) : null,
      metas: () => /** @type {NodeListOf<HTMLMetaElement>} */ (doc.querySelectorAll('meta[name="theme-color"]')),
      // Přečtení stylu vynutí přepočet celé stránky ještě s vypnutými přechody.
      flush: () => { void getComputedStyle(doc.body || root).backgroundColor; },
      win: window,
    });
  }

  const api = {
    KEY,
    CHOICES,
    COLORS,
    read,
    write,
    resolve,
    metaColor,
    createTheme,
    /** Běžící přepínač v prohlížeči (v Node null). @type {ReturnType<typeof createTheme> | null} */
    current: /** @type {ReturnType<typeof createTheme> | null} */ (null),
  };
  if (typeof document === 'object' && document && document.documentElement) api.current = boot();

  LC.theme = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
