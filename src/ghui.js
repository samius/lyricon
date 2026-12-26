// @ts-check
// GitHub v dialogu Úložiště a záloha (UX v2.0 kap. 4, 5, 6, 7.1, 7.3; formulář, návod a hlášky
// z UX v1.0 kap. 3.1–3.3, 4, 5, 6.1, 6.2). Krok 3: připojení vlastním tokenem, nastavení repa,
// větve a složky, ruční synchronizace (Synchronizovat teď), Vyměnit token, Upravit připojení,
// Odpojit a zapomenout token. Krok 4: automatická synchronizace (tech 3.2: odeslání 15 s po poslední
// úpravě, při souvislém psaní nejpozději po 3 min, hned při odchodu z písně a ze stránky; stahování
// při startu, návratu do karty, přechodu online a každé 2 min), stav pro ukazatel v hlavičce,
// lišty po automatické synchronizaci, průběh velké knihovny, volitelný TXT vedle písně.
// Přihlášení přes GitHub (GitHub App) je krok 6 – bez konfigurace se nabízí jen vlastní token.
//  - Token zná jen auth.js a gh.js; tady je jen v poli formuláře (type=password) a v paměti, než se
//    ověří a uloží. Nikdy do adresy, textu chyb ani konzole.
//  - Texty a souhrny jsou čisté funkce (testy v Node), DOM jen v create().
(function (LC) {
  'use strict';

  /**
   * @typedef {Awaited<ReturnType<ReturnType<typeof LC.sync.createSync>['run']>>} SyncResult
   * @typedef {NonNullable<ReturnType<typeof LC.gh.readConfig>>} GhConfig
   */

  /** Odeslání po klidu, nejpozději při souvislém psaní, stahování (tech 3.2; vratné konstanty). */
  const PUSH_IDLE_MS = 15000;
  const PUSH_MAX_MS = 180000;
  const PULL_MS = 120000;
  /** GitHub neodpovídá / limit: do té doby „jako offline“, potom ⚠ (UX v1.0 6.2). */
  const TRANSIENT_MS = 600000;
  /** „Ukládám… ☁“ až po ~1 s (UX v1.0 4.1, jako dnes u ukládání do prohlížeče). */
  const SAVING_AFTER_MS = 1000;
  /** Synchronizaci drží jiná karta (Web Locks): krátký opakovaný pokus, ne až za 2 min. */
  const BUSY_RETRY_MS = 5000;
  const TRANSIENT = ['gh-server', 'gh-rate'];

  const GUIDE_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
  const TOKENS_URL = 'https://github.com/settings/personal-access-tokens';

  /** @param {number} n @param {[string, string, string]} forms */
  function count(n, forms) {
    return LC.text.count(n, forms);
  }
  /** Sloveso v čísle podle počtu („přidána 1 píseň“, „přidány 2 písně“, „přidáno 5 písní“). @param {number} n @param {string} stem */
  function verb(n, stem) {
    return stem + (n === 1 ? 'a' : n >= 2 && n <= 4 ? 'y' : 'o');
  }
  /** @param {number} n */
  function songs(n) {
    return count(n, ['píseň', 'písně', 'písní']);
  }

  /** Repo pro texty: vlastník/repo. @param {{ owner: string, repo: string }} c */
  function repoName(c) {
    return c.owner + '/' + c.repo;
  }

  /** Kde se ukládá: „tomas/lyricon-texty (složka lyricon)“. @param {{ owner: string, repo: string, branch: string, dir: string }} c */
  function where(c) {
    const extra = [c.dir ? 'složka ' + c.dir : 'kořen repa'];
    if (c.branch) extra.push('větev ' + c.branch);
    return repoName(c) + ' (' + extra.join(', ') + ')';
  }

  /** Čas pro „zkus to v 14:35“. @param {number} ms */
  function clock(ms) {
    const d = new Date(ms);
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /**
   * Hláška při připojování (UX v1.0 6.2, sloupec „Při připojování“): pole, kam patří, a text.
   * @param {string} code @param {{ owner: string, repo: string, branch: string }} c @param {number} [retryAt] @param {number} [now]
   * @returns {{ field: 'repo' | 'token' | 'branch' | 'dir' | 'form', text: string }}
   */
  function formError(code, c, retryAt, now = Date.now()) {
    const name = '„' + repoName(c) + '“';
    switch (code) {
      case 'gh-auth': return { field: 'token', text: 'Token nefunguje. Zkontroluj, že jsi ho vložil(a) celý, nebo vytvoř nový.' };
      case 'gh-not-found': return { field: 'repo', text: 'Repo ' + name + ' se nenašlo. Zkontroluj název, nebo jestli má token k repu přístup (Repository access).' };
      case 'gh-forbidden': return { field: 'token', text: 'Token nemá právo zapisovat. Na GitHubu u tokenu nastav Contents: Read and write.' };
      case 'gh-branch': return { field: 'branch', text: 'Větev „' + c.branch + '“ v repu není. Nech pole prázdné pro výchozí větev.' };
      case 'gh-empty': return { field: 'repo', text: 'Repo je úplně prázdné. Na GitHubu do něj přidej README (návod, krok 2).' };
      case 'gh-readonly': return { field: 'form', text: 'Repo je archivované, nejde do něj zapisovat.' };
      case 'gh-rate': {
        const min = retryAt ? Math.max(1, Math.ceil((retryAt - now) / 60000)) : 5;
        return { field: 'form', text: 'GitHub teď dostává od tebe moc požadavků. Zkus to za ' + count(min, ['minutu', 'minuty', 'minut']) + '.' };
      }
      case 'gh-offline': return { field: 'form', text: 'Jsi offline. Připojit GitHub půjde po připojení k internetu.' };
      case 'gh-too-many': return { field: 'form', text: 'Ve složce je přes 1 000 souborů. Tolik písní lyricon zatím neumí – zvol jinou složku.' };
      default: return { field: 'form', text: 'GitHub teď neodpovídá. Zkus to za chvíli.' };
    }
  }

  /**
   * Hláška v provozu (UX v1.0 6.2 sloupec „V provozu“, v2.0 7.3): nadpis, věta a akce
   * ('token' = Vyměnit token, 'edit' = Upravit připojení, 'confirm' = potvrdit mazání, 'web' = Otevřít na GitHubu).
   * Offline není chyba (warn: false).
   * @param {string} code @param {{ owner: string, repo: string, branch: string }} c
   * @param {{ retryAt?: number, massDelete?: number }} [x]
   * @returns {{ title: string, text: string, actions: ('token' | 'edit' | 'confirm' | 'web')[], warn: boolean }}
   */
  function runError(code, c, x = {}) {
    const name = '„' + repoName(c) + '“';
    const local = 'Písně se ukládají jen do zařízení.';
    switch (code) {
      case 'gh-auth': return { title: 'GitHub token přestal fungovat.', text: local, actions: ['token'], warn: true };
      case 'gh-forbidden': return { title: 'Token nemá právo zapisovat.', text: 'Na GitHubu u tokenu nastav Contents: Read and write, nebo vlož nový.', actions: ['token'], warn: true };
      case 'gh-not-found': return { title: 'Repo ' + name + ' se nenašlo.', text: 'Mohlo být přejmenované nebo smazané.', actions: ['edit'], warn: true };
      case 'gh-branch': return { title: 'Větev „' + c.branch + '“ v repu není.', text: local, actions: ['edit'], warn: true };
      case 'gh-readonly': return { title: 'Do repa nejde zapisovat (archivované).', text: local, actions: ['edit'], warn: true };
      // Aplikace to zkusí sama (UX v1.0 6.2, kontrola kroku 4 D8).
      case 'gh-rate': return { title: 'GitHub dočasně omezil požadavky.', text: x.retryAt ? 'Zkusím to znovu v ' + clock(x.retryAt) + '.' : 'Zkusím to znovu za pár minut.', actions: [], warn: true };
      case 'gh-offline': return { title: 'Jsi offline.', text: 'Změny počkají v zařízení, synchronizovat půjde po připojení k internetu.', actions: [], warn: false };
      case 'gh-too-many': return { title: 'Ve složce v repu je přes 1 000 souborů.', text: 'Tolik písní lyricon zatím neumí. Zvol jinou složku.', actions: ['edit'], warn: true };
      case 'gh-mass-delete': {
        const n = x.massDelete || 0;
        return {
          title: 'V GitHubu chybí ' + songs(n) + ', které tu máš.',
          text: 'Aby se nic nesmazalo omylem, zůstaly v zařízení. Zkontroluj repo, větev a složku, nebo smazání potvrď.',
          actions: ['edit', 'confirm'], warn: true,
        };
      }
      case 'quota': return { title: 'Úložiště prohlížeče je plné.', text: 'Písně z GitHubu se nepodařilo uložit do zařízení.', actions: [], warn: true };
      case 'busy': return { title: 'Synchronizace už běží v jiné kartě.', text: '', actions: [], warn: false };
      default: return { title: 'GitHub teď neodpovídá.', text: 'Zkus to za chvíli.', actions: [], warn: true };
    }
  }

  /**
   * Rozdělení stažených písní na nové a aktualizované (podle písní v knihovně před synchronizací).
   * @param {SyncResult} res @param {Set<string>} before
   */
  function split(res, before) {
    const down = [...res.downloaded];
    return {
      added: down.filter((id) => !before.has(id)).length,
      updated: down.filter((id) => before.has(id)).length,
      uploaded: res.uploaded.filter((id) => !res.copies.some((c) => c.id === id)).length,
    };
  }

  /**
   * Hláška o poškozených souborech (UX v1.0 6.2): začátek (v rámečku tučně) a zbytek.
   * @param {string[]} names @returns {{ title: string, text: string }}
   */
  function brokenParts(names) {
    const shown = names.slice(0, 2).join(', ') + (names.length > 2 ? ', …' : '');
    return { title: count(names.length, ['soubor', 'soubory', 'souborů']) + ' v repu se nepodařilo přečíst', text: '(' + shown + '). Ostatní písně jsou v pořádku.' };
  }

  /** Věta o poškozených souborech. @param {string[]} names */
  function brokenText(names) {
    if (!names.length) return '';
    const b = brokenParts(names);
    return b.title + ' ' + b.text;
  }

  /** „1 píseň se lišila“, „3 písně se lišily“, „5 písní se lišilo“. @param {number} n @param {string} stem sloveso bez koncovky */
  function songsDid(n, stem) {
    return songs(n) + ' se ' + stem + (n === 1 ? 'a' : n >= 2 && n <= 4 ? 'y' : 'o');
  }

  /**
   * Řádky výsledku první synchronizace (UX v1.0 3.2; řádky s nulou se nevypisují).
   * @param {SyncResult} res @param {Set<string>} before
   */
  function resultLines(res, before) {
    const s = split(res, before);
    const out = [];
    if (s.added + s.updated) out.push('Z GitHubu ' + verb(s.added + s.updated, 'přidán') + ' ' + songs(s.added + s.updated) + '.');
    if (s.uploaded) out.push('Z tohoto zařízení ' + verb(s.uploaded, 'uložen') + ' ' + songs(s.uploaded) + '.');
    if (res.copies.length) out.push(songsDid(res.copies.length, 'lišil') + ' – máš obě verze (souběžná úprava).');
    if (res.broken.length) out.push(brokenText(res.broken));
    return out;
  }

  /**
   * Lišta po Synchronizovat teď (UX v1.0 4.2): „Synchronizováno.“ / „Z GitHubu přidány 2 písně.“ /
   * „Aktualizovány 3 písně.“ + kopie, smazání a poškozené soubory.
   * @param {SyncResult} res @param {Set<string>} before
   */
  function summary(res, before) {
    const s = split(res, before);
    const out = [];
    if (s.added) out.push('Z GitHubu ' + verb(s.added, 'přidán') + ' ' + songs(s.added) + '.');
    if (s.updated) out.push(verb(s.updated, 'Aktualizován') + ' ' + songs(s.updated) + '.');
    if (res.copies.length) out.push(songsDid(res.copies.length, 'změnil') + ' na dvou zařízeních – máš obě verze.');
    const gone = res.deletedLocal.length;
    if (gone) out.push((gone === 1 ? '1 píseň byla smazána' : songs(gone) + (gone <= 4 ? ' byly smazány' : ' bylo smazáno')) + ' na jiném zařízení.');
    if (res.kept.length) out.push(keptText(res.kept.length));
    if (res.restored.length) out.push(restoredText(res.restored.length));
    if (res.broken.length) out.push(brokenText(res.broken));
    return out.length ? out.join(' ') : 'Synchronizováno.';
  }

  /** Smazané jinde, tady změněné (zůstaly): 1 / 2–4 / 5+. @param {number} n */
  function keptText(n) {
    if (n === 1) return '1 píseň byla smazána na jiném zařízení, ale tady se mezitím změnila, takže zůstala.';
    return n <= 4 ? n + ' písně smazané jinde tu zůstaly, protože se tady změnily.' : n + ' písní smazaných jinde tu zůstalo, protože se tady změnily.';
  }
  /** Smazané tady, jinde změněné (vrátily se): 1 / 2–4 / 5+. @param {number} n */
  function restoredText(n) {
    if (n === 1) return '1 smazaná píseň se vrátila – na jiném zařízení se mezitím změnila.';
    return n <= 4 ? n + ' smazané písně se vrátily – na jiném zařízení se mezitím změnily.' : n + ' smazaných písní se vrátilo – na jiném zařízení se mezitím změnily.';
  }

  /**
   * Lišta po automatické synchronizaci (UX v1.0 4.3, 5): stažené změny jsou tiché, hlásí se jen
   * kopie ze souběhu, smazání jinde a návraty smazaných. Otevřenou píseň (kopie, smazání) hlásí
   * lišta nahoře v aplikaci, proto se tu vynechá. `show` = píseň pro [Zobrazit].
   * @param {SyncResult} res @param {string | null} openId
   * @returns {{ text: string, show: string | null } | null}
   */
  function autoSummary(res, openId) {
    const out = [];
    /** @type {string | null} */
    let show = null;
    const copies = res.copies.filter((c) => c.from !== openId);
    if (copies.length) {
      out.push(songsDid(copies.length, 'změnil') + ' na dvou zařízeních – máš obě verze.');
      show = copies[0].id;
    }
    const gone = res.deletedLocal.filter((id) => id !== openId).length;
    if (gone) out.push((gone === 1 ? '1 píseň byla smazána' : songs(gone) + (gone <= 4 ? ' byly smazány' : ' bylo smazáno')) + ' na jiném zařízení.');
    if (res.kept.length) {
      out.push(keptText(res.kept.length));
      if (!show && res.kept.length === 1 && res.kept[0] !== openId) show = res.kept[0];
    }
    if (res.restored.length) {
      out.push(restoredText(res.restored.length));
      if (!show && res.restored.length === 1) show = res.restored[0];
    }
    return out.length ? { text: out.join(' '), show } : null;
  }

  /**
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void,
   *   key(i: number): string | null, readonly length: number }} StorageLike
   * @typedef {{
   *   storage: StorageLike,
   *   fetch?: (url: string, init: RequestInit) => Promise<Response>,
   *   protocol: string,
   *   online: () => boolean,
   *   visible?: () => boolean,
   *   getHref: () => string,
   *   locks?: any,
   *   flush: () => Promise<void>,
   *   localIds: () => Set<string>,
   *   songCount: () => number,
   *   requestPersist: () => void,
   *   toast: (text: string, actions?: { label: string, run: () => void }[]) => void,
   *   onSynced: (res: SyncResult, info: { auto: boolean, before: Set<string> }) => Promise<void> | void,
   *   onChange: () => void,
   *   deleteAllSongs: () => Promise<void>,
   *   openDialog: (view?: string) => void,
   *   openSong?: (id: string) => void,
   *   openId?: () => string | null,
   *   txt?: (song: Song) => string,
   *   now?: () => number,
   *   setTimer?: (fn: () => void, ms: number) => any,
   *   clearTimer?: (t: any) => void,
   * }} Deps
   *  visible = karta je vidět (stahování každé 2 min jen tehdy); openSong = [Zobrazit] v liště;
   *  openId = id otevřené písně (její kopie a smazání hlásí aplikace lištou nahoře); txt = text
   *  čitelného TXT vedle písně (zapíná se v Pokročilých).
   */

  /** @param {Deps} deps */
  function create(deps) {
    const G = LC.gh;
    const storage = deps.storage;
    const now = deps.now || (() => Date.now());
    // Časovače synchronizace nesmí držet naživu proces v Node testech (unref); v prohlížeči nic.
    const setTimer = deps.setTimer || ((fn, ms) => {
      const t = /** @type {any} */ (setTimeout(fn, ms));
      if (t && typeof t.unref === 'function') t.unref();
      return t;
    });
    const clearTimer = deps.clearTimer || ((t) => clearTimeout(t));
    const visible = deps.visible || (() => true);
    let cfg = G.readConfig(storage);
    if (cfg && !LC.auth.has(storage)) cfg = null;
    /** @type {ReturnType<typeof LC.sync.createSync> | null} */
    let syncer = null;
    let syncing = false;
    /** Začátek běžícího průchodu (ukazatel „Ukládám… ☁“ až po ~1 s). */
    let syncingSince = 0;
    /** Průběh stahování běžícího průchodu (8 z 40). @type {{ done: number, total: number } | null} */
    let progress = null;
    /** Běžící průchod této karty. @type {Promise<unknown> | null} */
    let current = null;
    /** Během průchodu přišla úprava nebo podnět: po něm ještě jeden automatický. */
    let again = false;
    /** Poslední výsledek v této relaci (chyba, poškozené soubory, pojistka mazání). @type {SyncResult | null} */
    let last = null;
    /** Od kdy GitHub neodpovídá / omezuje požadavky (0 = poslední průchod prošel). */
    let failSince = 0;
    /** Chyba, kterou už lišta ohlásila (lišta jen jednou při vzniku, UX v1.0 6.2). */
    let shownErr = '';
    /** Poškozené soubory, které už lišta ohlásila. */
    let shownBroken = '';
    /** Odeslání po klidu (tech 3.2): časovač a čas první neodeslané úpravy. @type {any} */
    let pushTimer = null;
    let firstEdit = 0;
    /** Stahování každé 2 min. @type {any} */
    let pullTimer = null;
    /** Konstanty časování (smoke je zkracuje přes lyriconDebug.syncTiming). */
    const timing = { idle: PUSH_IDLE_MS, max: PUSH_MAX_MS, pull: PULL_MS, transient: TRANSIENT_MS, busy: BUSY_RETRY_MS };
    /** Změny čekající na odeslání (patička offline, D5); -1 = ještě nespočítané. */
    let waitingN = -1;
    let countingWaiting = false;
    let recountWaiting = false;
    /**
     * Generace připojení: odpojení nebo jiné nastavení (i z jiné karty) ji zvýší. Průchod spuštěný
     * ve staré generaci po doběhnutí nic nezapíše (čas synchronizace, onSynced, lišta).
     */
    let gen = 0;
    /** Probíhá odpojení (čeká na doběhnutí průchodu a mazání písní). */
    let leaving = false;

    function provider() {
      const c = /** @type {GhConfig} */ (cfg);
      const g = gen;
      const gh = G.createGitHub({
        fetch: deps.fetch, auth: LC.auth.createAuth(storage), owner: c.owner, repo: c.repo, branch: c.branch,
        dir: c.dir, rid: c.rid, etag: c.etag,
        // ETag patří jen tomuto připojení: po odpojení nebo jiném nastavení (i v jiné kartě, než
        // dorazí událost storage) by se zapsal do nového nastavení a jeho první výpis by dostal 304.
        onEtag: (etag) => {
          if (g !== gen || leaving || !LC.auth.has(storage)) return;
          const now = G.readConfig(storage);
          if (!now || now.rid !== c.rid || now.owner !== c.owner || now.repo !== c.repo || now.branch !== c.branch || now.dir !== c.dir) return;
          if (storage.getItem(LC.sync.OF_KEY) !== gh.kind + ':' + gh.id()) return;
          G.patchConfig(storage, { etag });
        },
      });
      return gh;
    }

    function rebuild() {
      // Starý synchronizátor (jiné nastavení / odpojení) už nesmí nic zapsat.
      if (syncer) syncer.stop();
      gen++;
      failSince = 0;
      shownErr = '';
      shownBroken = '';
      clearPush();
      syncer = cfg ? LC.sync.createSync({
        storage, provider: provider(), getHref: deps.getHref, locks: deps.locks, online: deps.online,
        connected: () => LC.auth.has(storage),
        // Čitelný TXT vedle písně jen se zaškrtnutým nastavením (tech kap. 2, výchozí vypnuto).
        txt: (song) => (cfg && cfg.txt && deps.txt ? (song ? deps.txt(song) : '') : null),
      }) : null;
      schedulePull();
    }
    rebuild();

    /**
     * Chyba posledního průchodu k zobrazení. `delayed`: GitHub neodpovídá a limit požadavků jsou
     * prvních 10 min jen „jako offline“ (ukazatel, patička, automatická lišta, UX v1.0 6.2).
     * @param {boolean} [delayed]
     */
    function currentError(delayed) {
      if (!last || !cfg) return null;
      if (last.busy) return null;
      if (last.error) {
        if (delayed && TRANSIENT.includes(last.error.code) && (!failSince || now() - failSince < timing.transient)) return null;
        return runError(last.error.code, cfg, { retryAt: last.error.retryAt });
      }
      if (last.massDelete) return runError('gh-mass-delete', cfg, { massDelete: last.massDelete });
      return null;
    }

    /** Odpojeno od internetu, nebo GitHub krátce neodpovídá (= jako offline). */
    function isOffline() {
      if (!deps.online()) return true;
      const code = last && last.error && last.error.code;
      return code === 'gh-offline' || (!!code && TRANSIENT.includes(code) && !currentError(true));
    }

    function clearPush() {
      if (pushTimer !== null) clearTimer(pushTimer);
      pushTimer = null;
      firstEdit = 0;
    }

    /**
     * Další stahování za 2 min (odkládá se po každém průchodu); `ms` = dřív (jiná karta drží
     * synchronizaci). @param {number} [ms]
     */
    function schedulePull(ms) {
      if (pullTimer !== null) clearTimer(pullTimer);
      pullTimer = null;
      if (!cfg) return;
      pullTimer = setTimer(() => {
        pullTimer = null;
        // Neviditelná karta nestahuje (návrat do karty stáhne hned); čekající odeslání proběhne samo
        // a stáhne zároveň, takže se při souvislém psaní necommituje častěji než po 3 min.
        if (!visible() || pushTimer !== null) schedulePull();
        else void auto();
      }, ms === undefined ? timing.pull : ms);
    }

    /**
     * Automatický průchod (tichý): jen když nic neběží, je připojení k internetu a neplatí
     * omezení požadavků GitHubu. Běží-li průchod, proběhne další hned po něm.
     */
    async function auto() {
      if (!syncer || leaving) return null;
      if (current) {
        again = true;
        return null;
      }
      if (!deps.online()) {
        changed();
        return null;
      }
      const e = last && last.error;
      if (e && e.code === 'gh-rate' && e.retryAt && e.retryAt > now()) {
        schedulePull();
        return null;
      }
      clearPush();
      return runPass({ auto: true });
    }

    /**
     * Ruční synchronizace (Synchronizovat teď a první synchronizace po připojení). Běží-li
     * automatický průchod, počká na něj a spustí vlastní.
     * @param {{ confirmMassDelete?: boolean, quiet?: boolean }} [opts]
     */
    async function syncNow(opts = {}) {
      if (!syncer || leaving) return null;
      while (current) await current.catch(() => {});
      if (!syncer || leaving) return null;
      clearPush();
      return runPass(opts);
    }

    /**
     * Jeden průchod: flush editoru, synchronizace, výsledek do stavu, lišta.
     * @param {{ confirmMassDelete?: boolean, quiet?: boolean, auto?: boolean }} opts
     * @returns {Promise<{ res: SyncResult, before: Set<string> } | null>}
     */
    async function runPass(opts) {
      const s = /** @type {NonNullable<typeof syncer>} */ (syncer);
      const g = gen;
      const isAuto = !!opts.auto;
      syncing = true;
      syncingSince = now();
      progress = null;
      changed();
      const slow = setTimer(() => {
        if (syncing) changed();
      }, SAVING_AFTER_MS + 50);
      const before = deps.localIds();
      const p = (async () => {
        try {
          await deps.flush();
          return await s.run({
            confirmMassDelete: opts.confirmMassDelete,
            onProgress: (done, total) => {
              if (g !== gen) return;
              progress = { done, total };
              changed();
            },
          });
        } finally {
          syncing = false;
          progress = null;
          clearTimer(slow);
        }
      })();
      current = p;
      /** @type {SyncResult} */
      let res;
      try {
        res = await p;
      } finally {
        if (current === p) current = null;
      }
      if (g !== gen || (res.error && res.error.code === 'stopped')) {
        // Mezitím odpojeno nebo připojeno jinam (i v jiné kartě, než dorazí událost storage):
        // výsledek starého připojení nic neznamená.
        changed();
        return null;
      }
      // Jiná karta synchronizuje (Web Locks): stav z minula platí dál.
      if (!(isAuto && res.busy)) last = res;
      const code = res.error ? res.error.code : '';
      if (TRANSIENT.includes(code)) {
        if (!failSince) failSince = now();
      } else if (!res.busy && code !== 'gh-offline') failSince = 0;
      if (!res.error && !res.busy && cfg) {
        cfg.at = now();
        G.patchConfig(storage, { at: cfg.at });
      }
      // Otevřená píseň před tím, než ji aplikace přepne (kopie, smazání): její lištu dává aplikace.
      const openId = deps.openId ? deps.openId() : null;
      await deps.onSynced(res, { auto: isAuto, before });
      changed();
      const err = res.busy ? null : currentError(isAuto);
      const errKey = err && err.warn ? err.title : '';
      if (isAuto) {
        // Automatika: chyba jen jednou při vzniku, stažené změny tiše, kopie a smazání lištou.
        const broken = res.broken.join('|');
        if (errKey && errKey !== shownErr) toastError(/** @type {NonNullable<typeof err>} */ (err));
        else if (!errKey) {
          const sum = autoSummary(res, openId);
          const brokenNew = broken && broken !== shownBroken ? brokenText(res.broken) : '';
          const text = [sum ? sum.text : '', brokenNew].filter(Boolean).join(' ');
          if (text) deps.toast(text, sum && sum.show && deps.openSong ? [{ label: 'Zobrazit', run: () => /** @type {any} */ (deps.openSong)(sum.show) }] : []);
        }
        if (!res.error) shownBroken = broken;
      } else if (!opts.quiet) {
        const shown = res.busy ? runError('busy', /** @type {any} */ (cfg)) : err;
        if (shown) toastError(shown);
        else {
          const sum = autoSummary(res, openId);
          deps.toast(summary(res, before), sum && sum.show && deps.openSong ? [{ label: 'Zobrazit', run: () => /** @type {any} */ (deps.openSong)(sum.show) }] : []);
        }
        if (!res.error) shownBroken = res.broken.join('|');
      }
      if (!res.busy) shownErr = errKey;
      // Jiná karta drží synchronizaci: zkusit znovu za chvíli (review kroku 4, bod 4).
      schedulePull(res.busy && isAuto ? timing.busy : undefined);
      if (again) {
        again = false;
        void auto();
      }
      return { res, before };
    }

    /** Lišta s chybou a akcí (Vyměnit token, Smazat i tady). @param {ReturnType<typeof runError>} err */
    function toastError(err) {
      deps.toast(err.title + (err.text ? ' ' + err.text : ''), err.actions.includes('confirm')
        ? [{ label: 'Smazat i tady', run: () => void syncNow({ confirmMassDelete: true }) }]
        : err.actions.includes('token') ? [{ label: 'Vyměnit token', run: () => deps.openDialog('token') }] : []);
    }

    /**
     * Úprava písně (editor, knihovna, AI): odeslat 15 s po poslední, při souvislém psaní nejpozději
     * 3 min po první neodeslané (tech 3.2).
     */
    function edited() {
      if (!syncer || leaving) return;
      const t = now();
      if (!firstEdit) firstEdit = t;
      const was = pushTimer !== null;
      if (was) clearTimer(pushTimer);
      pushTimer = setTimer(() => {
        pushTimer = null;
        firstEdit = 0;
        void auto();
      }, Math.max(0, Math.min(timing.idle, firstEdit + timing.max - t)));
      // Překreslit jen při přechodu do „čeká na odeslání“, ne při každém úhozu (review kroku 4, bod 1).
      if (!was) changed();
    }

    /** Odchod z písně (jiná píseň, odchod ze stránky): čekající úpravy odeslat hned. */
    function flushPending() {
      if (pushTimer !== null) void auto();
    }

    /** Odpojit a zapomenout token (UX v1.0 6.1). @param {boolean} deleteSongs */
    async function disconnect(deleteSongs) {
      if (leaving) return;
      leaving = true;
      const old = syncer;
      try {
        // Běžící průchod od teď nic nezapíše (stop v rebuild) a token je pryč hned.
        LC.sync.forget(storage);
        LC.auth.forget(storage);
        cfg = null;
        last = null;
        rebuild();
        changed();
        // Počkat, až průchod doběhne (požadavek s tokenem už mohl odejít), pak teprve mazat.
        if (old) await old.idle();
        if (deleteSongs) await deps.deleteAllSongs();
        // Pojistka: cokoli synchronizace, co by se mezitím objevilo, pryč.
        LC.sync.forget(storage);
      } finally {
        leaving = false;
      }
      changed();
      deps.toast('GitHub odpojen, token zapomenut.');
    }

    /**
     * Jiná karta změnila nastavení nebo token (událost storage): přečíst znovu, při jiném připojení
     * nový synchronizátor (starý nic nezapíše), při odpojení bez synchronizace. Jen čas a ETag =
     * stejné připojení, jen se překreslí. @param {string | null} key
     */
    function storageChanged(key) {
      if (key !== null && key !== LC.sync.CONFIG_KEY && key !== LC.auth.KEY) return;
      if (leaving) return;
      let next = G.readConfig(storage);
      if (next && !LC.auth.has(storage)) next = null;
      const same = !!(cfg && next && cfg.rid === next.rid && cfg.owner === next.owner && cfg.repo === next.repo &&
        cfg.branch === next.branch && cfg.dir === next.dir);
      if (same) {
        // Stejné připojení: jen čas synchronizace, ETag, TXT, nebo vyměněný token (chyba tokenu pryč).
        const c = /** @type {GhConfig} */ (cfg);
        const n = /** @type {GhConfig} */ (next);
        c.at = n.at;
        c.etag = n.etag;
        c.txt = n.txt;
        if (key !== LC.sync.CONFIG_KEY) {
          last = null;
          shownErr = '';
        }
      } else if (cfg || next) {
        cfg = next;
        last = null;
        rebuild();
      }
      changed();
    }

    /** „Načítám písně z GitHubu… 8 z 40“ (UX 3.5; průběh jen u víc než jedné písně). */
    function loadingText() {
      return 'Načítám písně z GitHubu…' + (progress && progress.total > 1 ? ' ' + progress.done + ' z ' + progress.total : '');
    }

    /** Ostatní části aplikace (patička knihovny, otevřený dialog) se překreslí. */
    function changed() {
      for (const fn of watchers) fn();
      deps.onChange();
      if (cfg && isOffline()) countWaiting();
    }

    /** Spočítá změny čekající na odeslání (patička offline, D5); při změně počtu překreslí. */
    function countWaiting() {
      if (!syncer) return;
      // Počítá se právě teď: po doběhnutí ještě jednou (stav se mezitím mohl změnit).
      if (countingWaiting) {
        recountWaiting = true;
        return;
      }
      const s = syncer;
      countingWaiting = true;
      recountWaiting = false;
      const done = (/** @type {number | null} */ n) => {
        countingWaiting = false;
        if (s === syncer && n !== null && n !== waitingN) {
          waitingN = n;
          changed();
        } else if (recountWaiting && cfg && isOffline()) countWaiting();
      };
      s.pending().then(done, () => done(null));
    }

    /** Je chyba posledního průchodu jen krátkodobá (GitHub neodpovídá, limit), ne offline? */
    function transientNow() {
      const code = last && last.error && last.error.code;
      return deps.online() && !!code && TRANSIENT.includes(code);
    }
    /** @type {Set<() => void>} */
    const watchers = new Set();

    /**
     * Sekce GitHub v dialogu Úložiště a záloha. `dlg` = dialog (nadpis a přepnutí do formuláře,
     * kdy ostatní sekce zmizí, UX v1.0 3.1). @param {HTMLDialogElement} dlg @param {string} [start]
     */
    function section(dlg, start) {
      const { h } = LC.dom;
      const sec = h('section', { className: 'gh-section' });
      const title = /** @type {HTMLElement} */ (dlg.querySelector('h2'));
      /** @type {string} */
      let view = start === 'token' && cfg ? 'form' : cfg ? 'connected' : 'start';
      /** Rozepsaný formulář (jen v paměti, dokud je dialog otevřený). */
      const draft = { repo: '', token: '', branch: '', dir: G.DEFAULT_DIR, txt: false, classicOk: false, publicOk: false, showToken: false };
      /** Odpojit: smazat písně i z tohoto zařízení (volba přežije překreslení). */
      let delSongs = false;
      /** @type {{ res: SyncResult, before: Set<string> } | null} */
      let result = null;
      let busy = false;
      /** @type {{ field: string, text: string } | null} */
      let formErr = null;
      /** Druh formuláře: connect = nové připojení, edit = Upravit připojení, token = Vyměnit token. */
      let mode = start === 'token' && cfg ? 'token' : 'connect';
      /** Mezikrok (UX v1.0 3.2): 'classic' | 'public'. */
      let confirmKind = '';
      let pending = -1;

      const watch = () => {
        if (!sec.isConnected) {
          watchers.delete(watch);
          return;
        }
        // Průběh první synchronizace (8 z 40) jen přepíše text.
        if (view === 'syncing') {
          const busyEl = sec.querySelector('.gh-busy');
          if (busyEl) busyEl.textContent = loadingText();
          return;
        }
        // Rozepsaný formulář se nepřekresluje (fokus a kurzor by se ztratily).
        if (view === 'form' || view === 'confirm') return;
        // Odpojeno / připojeno (i v jiné kartě).
        if (!cfg && (view === 'connected' || view === 'disconnect' || view === 'result')) view = 'start';
        else if (cfg && view === 'start') view = 'connected';
        paint();
      };
      watchers.add(watch);

      /** @param {string} v @param {string} [m] */
      function go(v, m) {
        if (v !== 'disconnect') delSongs = false;
        view = v;
        if (m) mode = m;
        formErr = null;
        paint(true);
      }

      function sub() {
        return view === 'form' || view === 'confirm' || view === 'disconnect' || view === 'result';
      }

      /** Odkaz ven (nová karta). @param {string} href @param {string} text @param {string} [cls] */
      function ext(href, text, cls) {
        return h('a', { href, target: '_blank', rel: 'noopener noreferrer', className: cls || '', text: text + ' ↗', 'aria-label': text + ' (otevře se v nové kartě)' });
      }

      /** Návod krok za krokem (UX v1.0 3.3 se změnami z v2.0 kap. 4). @param {boolean} onlyToken */
      function guide(onlyToken) {
        const step = (/** @type {string} */ head, /** @type {(Node | null)[]} */ body) => h('li', {}, [h('strong', { text: head }), document.createTextNode(' '), ...body]);
        const t = (/** @type {string} */ s) => document.createTextNode(s);
        const b = (/** @type {string} */ s) => h('strong', { text: s });
        const steps = [
          onlyToken ? null : step('Účet na GitHubu.', [t('Nemáš ho? Založ si ho zdarma na '), ext('https://github.com/signup', 'github.com/signup'), t('.')]),
          onlyToken ? null : step('Založ soukromé repo.', [t('Otevři '), ext('https://github.com/new', 'github.com/new'), t('. Do '), b('Repository name'), t(' napiš třeba lyricon-texty. Zvol '), b('Private'), t('. Zaškrtni '), b('Add a README file'), t('. Klikni '), b('Create repository'), t('.')]),
          step('Vytvoř token jen pro toto repo.', [t('Otevři '), ext(GUIDE_TOKEN_URL, 'github.com/settings/personal-access-tokens/new'), t('.'),
            h('ul', {}, [
              h('li', {}, [b('Token name:'), t(' třeba „lyricon – telefon“ (pro každé zařízení jeden; ztracené zařízení pak zrušíš samostatně).')]),
              h('li', {}, [b('Expiration:'), t(' zvol '), b('Custom'), t(' a datum za rok. Až token vyprší, lyricon napíše „GitHub token přestal fungovat“. Vytvoř nový a vlož ho přes Vyměnit token.')]),
              h('li', {}, [b('Repository access:'), t(' '), b('Only select repositories'), t(' a vyber repo lyricon-texty.')]),
              h('li', {}, [b('Permissions → Repository permissions → Contents:'), t(' '), b('Read and write'), t('. Nic dalšího nepřidávej.')]),
              h('li', {}, [t('Klikni '), b('Generate token'), t(' a token zkopíruj. GitHub ho ukáže jen jednou.')]),
            ])]),
          step('Vlož ho sem.', onlyToken
            ? [t('Vlož token do pole Token a klikni '), b('Uložit'), t('.')]
            : [t('Do pole Repo napiš tvoje-jméno/lyricon-texty, do pole Token vlož token a klikni '), b('Připojit tokenem'), t('. Token si nikam neukládej do zpráv ani poznámek a nikomu ho neposílej. Kdyby unikl, zruš ho na '), ext(TOKENS_URL, 'github.com/settings/personal-access-tokens'), t('.')]),
        ];
        return h('details', { className: 'gh-guide' }, [
          h('summary', { text: onlyToken ? 'Jak vytvořit nový token' : 'Nemáš ještě repo a token? Návod krok za krokem (3 minuty)' }),
          h('ol', {}, steps),
        ]);
      }

      /** Varování o tokenu (UX v1.0 3.1, tech v1.1 kap. 5: věta navíc na file://). */
      function warning() {
        return h('div', { className: 'token-warn', role: 'note' }, [
          h('p', {}, [h('span', { 'aria-hidden': 'true', text: '⚠ ' }), h('strong', { text: 'Token je jako klíč od toho repa.' })]),
          h('ul', {}, [
            h('li', { text: 'Uloží se jen v tomto prohlížeči. Nikdy ho neposíláme v odkazu ani v souboru s písní.' }),
            h('li', { text: 'Nepřipojuj GitHub na cizím ani sdíleném počítači.' }),
            h('li', { text: 'Používej token jen pro toto jedno repo (návod ukáže jak).' }),
            deps.protocol === 'file:' ? h('li', { text: 'lyricon je otevřený ze souboru v počítači: token by mohl přečíst i jiný soubor otevřený v prohlížeči z disku. Bezpečnější je lyricon na webu.' }) : null,
          ]),
        ]);
      }

      /**
       * Pole formuláře s popiskem, nápovědou a chybou (aria-describedby, aria-invalid, UX v1.0 9).
       * @param {string} key @param {string} label @param {Record<string, any>} props @param {string} [hint] @param {Node | null} [after]
       */
      function field(key, label, props, hint, after) {
        const id = 'gh-' + key;
        const hintId = id + '-hint';
        const errId = id + '-err';
        const bad = formErr && formErr.field === key;
        const input = h('input', {
          id, className: 'gh-input', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
          'aria-describedby': [hint ? hintId : '', bad ? errId : ''].filter(Boolean).join(' ') || false,
          'aria-invalid': bad ? 'true' : false, disabled: busy, ...props,
        });
        return h('div', { className: 'gh-field' + (bad ? ' bad' : '') }, [
          h('label', { for: id, text: label }),
          h('div', { className: 'gh-input-row' }, [input, after || null]),
          hint ? h('p', { id: hintId, className: 'muted gh-hint', text: hint }) : null,
          bad ? h('p', { id: errId, className: 'gh-error', role: 'alert', text: /** @type {any} */ (formErr).text }) : null,
        ]);
      }

      function formView() {
        const isToken = mode === 'token';
        const isEdit = mode === 'edit';
        const parts = [];
        if (!isToken) parts.push(guide(false));
        else parts.push(h('p', { text: 'Repo, větev a složka zůstanou, písně se nebudou synchronizovat znovu od začátku.' }), guide(true));
        const fill = () => {
          const ok = (isToken || draft.repo.trim() !== '') && (isEdit || draft.token.trim() !== '');
          const btn = /** @type {HTMLButtonElement | null} */ (sec.querySelector('.gh-submit'));
          if (btn && !busy) btn.disabled = !ok;
        };
        if (!isToken) {
          parts.push(field('repo', 'Repo', {
            type: 'text', value: draft.repo, placeholder: 'tomas-pise/lyricon-texty', inputmode: 'url',
            oninput: (/** @type {Event} */ e) => {
              draft.repo = /** @type {HTMLInputElement} */ (e.target).value;
              // Souhlas s veřejným repem platí jen pro repo, ke kterému byl dán.
              draft.publicOk = false;
              fill();
            },
          }, 'vlastník/repo nebo adresa https://github.com/…'));
        }
        const toggle = h('button', {
          type: 'button', className: 'gh-show', text: draft.showToken ? 'Skrýt' : 'Zobrazit', 'aria-pressed': draft.showToken ? 'true' : 'false',
          'aria-label': draft.showToken ? 'Skrýt token' : 'Zobrazit token', disabled: busy,
          onclick: () => {
            draft.showToken = !draft.showToken;
            const inp = /** @type {HTMLInputElement} */ (sec.querySelector('#gh-token'));
            inp.type = draft.showToken ? 'text' : 'password';
            toggle.textContent = draft.showToken ? 'Skrýt' : 'Zobrazit';
            toggle.setAttribute('aria-pressed', String(draft.showToken));
            toggle.setAttribute('aria-label', draft.showToken ? 'Skrýt token' : 'Zobrazit token');
            status.textContent = draft.showToken ? 'Token je vidět.' : 'Token je skrytý.';
          },
        });
        const status = h('span', { className: 'sr-only', role: 'status' });
        parts.push(field('token', isEdit ? 'Token (prázdné = dosavadní)' : 'Token', {
          type: draft.showToken ? 'text' : 'password', value: draft.token,
          oninput: (/** @type {Event} */ e) => {
            draft.token = /** @type {HTMLInputElement} */ (e.target).value;
            // Souhlas s klasickým tokenem platí jen pro token, ke kterému byl dán.
            draft.classicOk = false;
            fill();
          },
        }, '', h('span', {}, [toggle, status])));
        parts.push(warning());
        if (!isToken) {
          const adv = h('details', { className: 'gh-adv', open: !!(draft.branch || draft.dir !== G.DEFAULT_DIR || draft.txt || (formErr && (formErr.field === 'branch' || formErr.field === 'dir'))) }, [
            h('summary', { text: 'Pokročilé (větev, složka, TXT)' }),
            field('branch', 'Větev', { type: 'text', value: draft.branch, placeholder: 'výchozí větev repa', oninput: (/** @type {Event} */ e) => (draft.branch = /** @type {HTMLInputElement} */ (e.target).value) }, 'Prázdné = výchozí větev repa.'),
            field('dir', 'Složka', { type: 'text', value: draft.dir, oninput: (/** @type {Event} */ e) => (draft.dir = /** @type {HTMLInputElement} */ (e.target).value) }, 'Výchozí lyricon; prázdné = kořen repa.'),
            // Čitelný TXT vedle písně (tech kap. 2): výchozí vypnutý, každá změna je pak druhý commit.
            h('div', { className: 'gh-field gh-check' }, [
              h('label', { for: 'gh-txt' }, [
                h('input', { type: 'checkbox', id: 'gh-txt', checked: draft.txt, disabled: busy, 'aria-describedby': 'gh-txt-hint', onchange: (/** @type {Event} */ e) => (draft.txt = /** @type {HTMLInputElement} */ (e.target).checked) }),
                document.createTextNode(' Ukládat vedle písně i čitelný TXT'),
              ]),
              h('p', { id: 'gh-txt-hint', className: 'muted gh-hint', text: 'Text písně jako obyčejný soubor ve složce txt, čitelný přímo na GitHubu. Každá úprava je pak o jeden commit navíc. Písně, které už v repu jsou, dostanou TXT při své další úpravě.' }),
            ]),
          ]);
          parts.push(adv);
        }
        if (formErr && formErr.field === 'form') parts.push(h('p', { className: 'gh-error gh-form-error', role: 'alert', text: formErr.text }));
        const label = isToken || isEdit ? 'Uložit' : 'Připojit tokenem';
        parts.push(h('div', { className: 'gh-actions' }, [
          h('button', { type: 'button', className: 'gh-cancel', text: 'Zrušit', disabled: busy, onclick: () => go(cfg ? 'connected' : 'start') }),
          h('button', { type: 'button', className: 'primary gh-submit', text: busy ? 'Ověřuji…' : label, disabled: true, onclick: () => void submit() }),
        ]));
        setTimeout(fill, 0);
        return parts;
      }

      /** Ověření a uložení (UX v1.0 3.2). */
      async function submit() {
        if (busy) return;
        formErr = null;
        // Trvalé úložiště: z kliknutí na Připojit tokenem (UX v2.0 9; Firefox bere jen čerstvou akci).
        if (mode === 'connect') deps.requestPersist();
        const repo = mode === 'token' && cfg ? { owner: cfg.owner, repo: cfg.repo } : G.parseRepo(draft.repo);
        const branch = mode === 'token' && cfg ? cfg.branch : G.normBranch(draft.branch);
        const dir = mode === 'token' && cfg ? cfg.dir : G.normDir(draft.dir);
        const token = LC.auth.clean(draft.token);
        const fail = (/** @type {{ field: string, text: string }} */ e) => {
          formErr = e;
          busy = false;
          paint();
          const target = /** @type {HTMLElement | null} */ (sec.querySelector(e.field === 'form' ? '.gh-submit' : '#gh-' + e.field));
          if (target) target.focus();
        };
        if (!repo) return fail({ field: 'repo', text: 'Napiš repo jako vlastník/repo, třeba tomas-pise/lyricon-texty, nebo vlož jeho adresu z GitHubu.' });
        if (token === '' && mode !== 'edit') return fail({ field: 'token', text: 'Vlož token.' });
        if (token !== '' && !LC.auth.validToken(token)) return fail({ field: 'token', text: 'Token nefunguje. Zkontroluj, že jsi ho vložil(a) celý, nebo vytvoř nový.' });
        if (branch === null) return fail({ field: 'branch', text: 'Tohle není platný název větve. Nech pole prázdné pro výchozí větev.' });
        if (dir === null) return fail({ field: 'dir', text: 'Složka smí obsahovat jen písmena bez diakritiky, číslice, tečku, pomlčku, podtržítko a lomítko (bez ..).' });
        const c = { owner: repo.owner, repo: repo.repo, branch, dir };
        if (!deps.online()) return fail(formError('gh-offline', c));
        if (token !== '' && LC.auth.kind(token) === 'classic' && !draft.classicOk) {
          confirmKind = 'classic';
          go('confirm');
          return;
        }
        busy = true;
        paint();
        const gh = G.createGitHub({ fetch: deps.fetch, auth: LC.auth.createAuth(storage, token || undefined), owner: c.owner, repo: c.repo, branch, dir });
        let info;
        try {
          info = await gh.inspect();
          if (!info.private && !draft.publicOk) {
            busy = false;
            confirmKind = 'public';
            go('confirm');
            return;
          }
          await gh.check(info);
        } catch (e) {
          const se = e instanceof LC.sync.SyncError ? e : new LC.sync.SyncError('gh-server');
          return fail(formError(se.code, c, se.retryAt));
        }
        // Ověřeno: uložit token a nastavení. Stejné repo (rid), větev a složka = záznamy platí dál.
        try {
          if (token) LC.auth.savePat(storage, token);
          const keepEtag = cfg && cfg.rid === info.rid && cfg.branch === branch && cfg.dir === dir ? cfg.etag : null;
          const txt = mode === 'token' && cfg ? (cfg.txt ? 1 : 0) : draft.txt ? 1 : 0;
          cfg = { p: 'github', owner: c.owner, repo: c.repo, branch, dir, rid: info.rid, etag: keepEtag, at: cfg ? cfg.at : 0, via: 'pat', txt };
          G.writeConfig(storage, cfg);
        } catch {
          return fail({ field: 'form', text: 'Úložiště prohlížeče je plné, připojení se nepodařilo uložit.' });
        }
        draft.token = '';
        busy = false;
        last = null;
        rebuild();
        if (mode === 'token') {
          go('connected');
          deps.toast('Token vyměněn.');
          return;
        }
        view = 'syncing';
        paint(true);
        const out = await syncNow({ quiet: true });
        result = out;
        if (!cfg || !out) {
          // Mezitím odpojeno (i v jiné kartě), nebo synchronizace nedoběhla: stav místo výsledku.
          if (sec.isConnected) go(cfg ? 'connected' : 'start');
          return;
        }
        if (!sec.isConnected) {
          // Dialog mezitím zavřený: výsledek jako lišta (UX v1.0 3.2).
          deps.toast('GitHub je připojený. ' + (out.res.error ? runError(out.res.error.code, cfg).title : summary(out.res, out.before)));
          return;
        }
        go('result');
      }

      function confirmView() {
        const name = '„' + (G.parseRepo(draft.repo) ? repoName(/** @type {any} */ (G.parseRepo(draft.repo))) : '') + '“';
        if (confirmKind === 'public') {
          return [
            h('p', {}, [h('strong', { text: 'Repo ' + name + ' je veřejné.' })]),
            h('p', { text: 'Tvoje písně, varianty i poznámky uvidí kdokoli na internetu. Doporučujeme repo přepnout na soukromé (na GitHubu: Settings → Danger Zone → Change visibility).' }),
            h('div', { className: 'gh-actions' }, [
              h('button', { type: 'button', text: 'Zrušit', onclick: () => go('form') }),
              h('button', { type: 'button', className: 'primary gh-confirm', text: 'Přesto připojit', onclick: () => {
                draft.publicOk = true;
                go('form');
                void submit();
              } }),
            ]),
          ];
        }
        return [
          h('p', {}, [h('strong', { text: 'Tohle je klasický token.' })]),
          h('p', { text: 'Obvykle má přístup ke všem tvým repům. Bezpečnější je fine-grained token jen pro toto repo (návod, krok 3).' }),
          h('div', { className: 'gh-actions' }, [
            h('button', { type: 'button', text: 'Zpět', onclick: () => go('form') }),
            h('button', { type: 'button', className: 'primary gh-confirm', text: 'Přesto použít', onclick: () => {
              draft.classicOk = true;
              go('form');
              void submit();
            } }),
          ]),
        ];
      }

      function resultView() {
        const c = /** @type {GhConfig} */ (cfg);
        const r = result;
        const err = r && r.res.error ? runError(r.res.error.code, c, { retryAt: r.res.error.retryAt }) : null;
        return [
          h('p', { className: 'gh-ok', text: '✓ Písně se ukládají do ' + where(c) + '.' }),
          ...(r ? resultLines(r.res, r.before) : []).map((t) => h('p', { className: 'gh-line', text: t })),
          err ? errorBox(err) : null,
          h('p', { className: 'muted', text: 'Na dalším zařízení otevři lyricon, zvol ☁ Úložiště a záloha → Připojit GitHub a připoj stejné repo (tokenem pro to zařízení).' }),
          // Výsledek nahradí obsah dialogu, jediné tlačítko Hotovo dialog zavře (UX v1.0 3.2).
          h('div', { className: 'gh-actions' }, [h('button', { type: 'button', className: 'primary gh-done', text: 'Hotovo', onclick: () => {
            view = 'connected';
            dlg.close();
          } })]),
        ];
      }

      /** Oranžový rámeček s hláškou a akcí (UX v1.0 4.5). @param {ReturnType<typeof runError>} err */
      function errorBox(err) {
        /** @type {Record<string, () => Node>} */
        const acts = {
          token: () => h('button', { type: 'button', text: 'Vyměnit token', onclick: () => go('form', 'token') }),
          edit: () => h('button', { type: 'button', text: 'Upravit připojení', onclick: () => editForm() }),
          confirm: () => h('button', { type: 'button', className: 'danger', text: 'Smazat i tady', onclick: () => void syncNow({ confirmMassDelete: true }) }),
          web: () => ext(G.webUrl(/** @type {any} */ (cfg)), 'Otevřít na GitHubu'),
        };
        return h('div', { className: 'gh-problem' + (err.warn ? '' : ' calm'), role: err.warn ? 'alert' : 'status' }, [
          h('p', {}, [h('strong', { text: (err.warn ? '⚠ ' : '') + err.title }), document.createTextNode(err.text ? ' ' + err.text : '')]),
          err.actions.length ? h('div', { className: 'gh-row' }, err.actions.map((a) => acts[a]())) : null,
        ]);
      }

      function editForm() {
        const c = /** @type {GhConfig} */ (cfg);
        draft.repo = repoName(c);
        draft.branch = c.branch;
        draft.dir = c.dir;
        draft.txt = !!c.txt;
        draft.token = '';
        go('form', 'edit');
      }

      function connectedView() {
        const c = /** @type {GhConfig} */ (cfg);
        const n = deps.songCount();
        const when = c.at ? LC.text.libraryDate(c.at) : '';
        const head = syncing ? (progress ? loadingText() : 'Synchronizuji…')
          : pending > 0 ? '☁ ' + count(pending, ['změna ještě není', 'změny ještě nejsou', 'změn ještě není']) + ' v GitHubu' + (when ? ' · synchronizováno ' + when : '')
            : when ? '☁✓ Uloženo v GitHubu ' + when + ' · ' + songs(n) : '☁ Zatím nesynchronizováno';
        // Stejně jako ukazatel: GitHub neodpovídá a limit prvních 10 min jako offline (review, bod 7).
        const err = currentError(true);
        const broken = last && !last.error && last.broken.length ? brokenText(last.broken) : '';
        return [
          h('div', { className: 'gh-state' }, [
            h('p', { className: 'gh-when', text: head }),
            h('button', {
              type: 'button', className: 'gh-sync', text: syncing ? 'Synchronizuji…' : 'Synchronizovat teď',
              disabled: syncing || !deps.online(), title: deps.online() ? '' : 'Jsi offline',
              onclick: () => void syncNow(),
            }),
          ]),
          err ? errorBox(err) : null,
          broken ? errorBox({ ...brokenParts(/** @type {SyncResult} */ (last).broken), actions: ['web'], warn: true }) : null,
          h('h3', { text: 'GitHub' }),
          h('p', { text: 'Připojeno vlastním tokenem' }),
          h('p', { className: 'gh-repo', text: 'Repo: ' + repoName(c) + ' · ' + (c.dir ? 'složka ' + c.dir : 'kořen repa') + (c.branch ? ' · větev ' + c.branch : '') + (c.txt ? ' · i čitelný TXT' : '') }),
          h('div', { className: 'gh-row' }, [
            ext(G.webUrl(c), 'Otevřít na GitHubu', 'gh-web'),
            h('button', { type: 'button', className: 'gh-token', text: 'Vyměnit token', onclick: () => go('form', 'token') }),
            // Během synchronizace se neodpojuje (UX v1.0 6.1; odpojení by jinak čekalo na průchod).
            h('button', { type: 'button', className: 'gh-disconnect', text: 'Odpojit a zapomenout token', disabled: syncing, title: syncing ? 'Počkej, až synchronizace doběhne' : '', onclick: () => go('disconnect') }),
          ]),
        ];
      }

      function disconnectView() {
        const btn = h('button', {
          type: 'button', className: 'primary gh-do-disconnect' + (delSongs ? ' danger' : ''), text: delSongs ? 'Odpojit a smazat' : 'Odpojit',
          disabled: syncing, title: syncing ? 'Počkej, až synchronizace doběhne' : '',
          onclick: () => {
            if (syncing) return;
            const del = delSongs;
            go('start');
            void disconnect(del);
          },
        });
        /** @param {boolean} v */
        const pick = (v) => {
          delSongs = v;
          btn.textContent = v ? 'Odpojit a smazat' : 'Odpojit';
          btn.classList.toggle('danger', v);
        };
        return [
          h('p', { text: 'Token se z tohoto prohlížeče smaže. Písně v GitHubu zůstanou.' }),
          h('fieldset', { className: 'gh-choice' }, [
            h('legend', { className: 'sr-only', text: 'Písně v tomto zařízení' }),
            h('label', {}, [h('input', { type: 'radio', name: 'gh-keep', value: 'keep', checked: !delSongs, onchange: () => pick(false) }), document.createTextNode(' Nechat písně v tomto zařízení')]),
            h('label', {}, [h('input', { type: 'radio', name: 'gh-keep', value: 'delete', className: 'gh-delete-songs', checked: delSongs, onchange: () => pick(true) }), document.createTextNode(' Smazat písně i z tohoto zařízení (cizí nebo sdílený počítač)')]),
          ]),
          pending > 0 ? h('div', { className: 'gh-problem' }, [
            h('p', { text: count(pending, ['změna ještě není', 'změny ještě nejsou', 'změn ještě není']) + ' v GitHubu. Po odpojení zůstanou jen v tomto zařízení.' }),
            h('button', { type: 'button', className: 'gh-sync-first', text: 'Nejdřív synchronizovat', disabled: syncing, onclick: async () => {
              await syncNow();
              await refreshPending();
            } }),
          ]) : null,
          h('p', { className: 'muted' }, [document.createTextNode('Token platí dál, dokud ho nezrušíš na GitHubu: '), ext(TOKENS_URL, 'github.com/settings/personal-access-tokens')]),
          h('div', { className: 'gh-actions' }, [h('button', { type: 'button', text: 'Zrušit', onclick: () => go('connected') }), btn]),
        ];
      }

      function startView() {
        return [
          h('p', { text: 'Písně se budou ukládat do tvého soukromého repa na GitHubu. Budeš je mít na všech zařízeních i s historií změn.' }),
          h('button', { type: 'button', className: 'primary gh-start', text: 'Připojit GitHub', onclick: () => go('form', 'connect') }),
        ];
      }

      async function refreshPending() {
        if (!syncer) return;
        const n = await syncer.pending();
        if (n !== pending) {
          pending = n;
          if (sec.isConnected && (view === 'connected' || view === 'disconnect')) paint();
        }
      }

      /** @param {boolean} [focus] přepnutí pohledu: fokus na první prvek a nahoru */
      function paint(focus) {
        dlg.classList.toggle('gh-sub', sub());
        title.textContent = view === 'form' ? (mode === 'token' ? 'Vyměnit token' : mode === 'edit' ? 'Upravit připojení' : 'Připojit GitHub')
          : view === 'confirm' ? 'Připojit GitHub' : view === 'disconnect' ? 'Odpojit GitHub?' : view === 'result' ? 'GitHub je připojený' : 'Úložiště a záloha';
        /** @type {(Node | null)[]} */
        let body;
        if (view === 'form') body = formView();
        else if (view === 'confirm') body = confirmView();
        else if (view === 'syncing') body = [h('p', { className: 'gh-busy', role: 'status', text: loadingText() })];
        else if (view === 'result') body = resultView();
        else if (view === 'disconnect') body = disconnectView();
        else if (view === 'connected' && cfg) body = connectedView();
        else body = startView();
        const lead = !cfg && !sub() ? h('p', { className: 'storage-lead', text: 'Písně jsou zatím jen v tomto prohlížeči.' }) : null;
        const back = sub() && view !== 'result' ? h('button', { type: 'button', className: 'linklike gh-back', text: '‹ Zpět', onclick: () => go(cfg ? 'connected' : 'start') }) : null;
        const heading = view === 'connected' || view === 'result' || sub() ? null : h('h3', { text: 'Uložit do GitHubu' });
        sec.replaceChildren(...[back, lead, heading, ...body].filter(/** @returns {n is Node} */ (n) => !!n));
        if (focus) {
          dlg.scrollTop = 0;
          const first = /** @type {HTMLElement | null} */ (sec.querySelector(
            view === 'form' ? (mode === 'token' ? '#gh-token' : '#gh-repo') : view === 'confirm' ? '.gh-confirm' : view === 'result' ? '.gh-done' : view === 'disconnect' ? 'input[value="keep"]' : view === 'connected' ? '.gh-sync' : '.gh-start'));
          if (first) first.focus();
        }
        if (view === 'connected' || view === 'disconnect') void refreshPending();
      }

      paint();
      return sec;
    }

    return {
      /** Je GitHub připojený (token i nastavení)? */
      connected: () => !!cfg,
      section,
      /** Překreslit (změna online/offline). */
      refresh: () => changed(),
      syncNow,
      disconnect,
      storageChanged,
      get syncing() {
        return syncing;
      },
      /** Patička knihovny (UX 2.1, v1.0 4.2): nadpis a věta. */
      footer() {
        if (!cfg) return null;
        const err = currentError(true);
        return {
          title: '☁ GitHub' + (cfg.at ? ' · uloženo ' + LC.text.libraryDate(cfg.at) : ''),
          sub: syncing ? (progress ? loadingText() : 'Synchronizuji…') : err && err.warn ? '⚠ GitHub neukládá' : !isOffline() ? ''
            : transientNow() ? 'GitHub teď neodpovídá. Změny se odešlou samy později.'
              : waitingN > 0 ? count(waitingN, ['změna čeká', 'změny čekají', 'změn čeká']) + ' na připojení' : 'Offline',
          error: !!(err && err.warn),
        };
      },
      /**
       * Ukazatel v hlavičce (UX v1.0 4.1, v2.0 5.1): ok = uloženo i v GitHubu, waiting = uloženo
       * v zařízení a odeslání čeká na klid (15 s), saving = synchronizace běží déle než ~1 s,
       * offline, error. null = GitHub nepřipojený (ukazatel se neukazuje).
       * `label` = text pro čtečku (bez ikon; čekání a uloženo se musí lišit, D1).
       * @returns {{ kind: 'ok' | 'waiting' | 'saving' | 'offline' | 'error', text: string, title: string, label: string } | null}
       */
      status() {
        if (!cfg) return null;
        const err = currentError(true);
        if (err && err.warn) return { kind: 'error', text: '⚠ GitHub neukládá', title: err.title + (err.text ? ' ' + err.text : ''), label: 'GitHub neukládá' };
        if (isOffline()) {
          // GitHub neodpovídá / limit (internet je): jiný popisek než offline (D6).
          const title = transientNow() ? 'GitHub teď neodpovídá. Změny se odešlou samy později.' : 'Změny se uloží do GitHubu po připojení k internetu.';
          return { kind: 'offline', text: 'Uloženo v zařízení · offline', title, label: 'Uloženo v zařízení, offline' };
        }
        // První synchronizace (v GitHubu ještě nic není): „Ukládám…“ hned, ne ☁✓ (D2).
        if (syncing && (!cfg.at || now() - syncingSince >= SAVING_AFTER_MS)) return { kind: 'saving', text: 'Ukládám… ☁', title: progress ? loadingText() : 'Ukládám do GitHubu', label: 'Ukládám do GitHubu' };
        const when = cfg.at ? 'Uloženo v GitHubu ' + LC.text.libraryDate(cfg.at) : 'Zatím nesynchronizováno';
        if (pushTimer !== null) return { kind: 'waiting', text: 'Uloženo ☁', title: 'Uloženo v zařízení, do GitHubu za chvíli. ' + when, label: 'Uloženo v zařízení, do GitHubu se odešle za chvíli' };
        return { kind: 'ok', text: 'Uloženo ☁✓', title: when, label: cfg.at ? 'Uloženo v GitHubu' : 'Uloženo v zařízení, zatím nesynchronizováno' };
      },
      /**
       * Knihovna při první synchronizaci (v GitHubu ještě nebylo nic staženo): „Načítám písně
       * z GitHubu… 3 z 40“ místo prázdného stavu (D3). null = neplatí.
       */
      loading() {
        return cfg && !cfg.at && syncing ? loadingText() : null;
      },
      /** Úprava písně: odeslat po klidu (tech 3.2). */
      edited,
      /** Odchod z písně nebo ze stránky: čekající úpravy odeslat hned. */
      flushPending,
      /** Start aplikace, návrat do karty, přechod online: stáhnout změny (a odeslat čekající). */
      pull: () => void auto(),
      /** Smoke: zkrácené časování. @param {Partial<typeof timing>} t */
      setTiming(t) {
        Object.assign(timing, t);
        schedulePull();
      },
      /** Smazání písně v knihovně se při další synchronizaci provede i v GitHubu. Vrací, jestli píseň v GitHubu je. @param {string} id @param {string} t */
      markDeleted(id, t) {
        if (!syncer) return false;
        const inRepo = storage.getItem(LC.sync.REC_PREFIX + id) !== null;
        syncer.markDeleted(id, t);
        edited();
        return inRepo;
      },
      /** Vrátit smazání. @param {string} id */
      unmarkDeleted(id) {
        if (syncer) syncer.unmarkDeleted(id);
      },
      /** Poslední výsledek (smoke). */
      get last() {
        return last;
      },
    };
  }

  const api = { create, formError, runError, resultLines, summary, autoSummary, keptText, restoredText, brokenText, brokenParts, where, PUSH_IDLE_MS, PUSH_MAX_MS, PULL_MS, TRANSIENT_MS, BUSY_RETRY_MS };
  LC.ghui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
