// @ts-check
// GitHub v dialogu Úložiště a záloha (UX v2.0 kap. 4, 5.5, 6, 7.1, 7.3; formulář, návod a hlášky
// z UX v1.0 kap. 3.1–3.3, 4.2, 6.1, 6.2). Krok 3: připojení vlastním tokenem, nastavení repa,
// větve a složky, ruční synchronizace (Synchronizovat teď), Vyměnit token, Upravit připojení,
// Odpojit a zapomenout token. Automatická synchronizace, ukazatel v hlavičce a lišty kopií jsou
// krok 4; přihlášení přes GitHub (GitHub App) krok 6 – bez konfigurace se nabízí jen vlastní token.
//  - Token zná jen auth.js a gh.js; tady je jen v poli formuláře (type=password) a v paměti, než se
//    ověří a uloží. Nikdy do adresy, textu chyb ani konzole.
//  - Texty a souhrny jsou čisté funkce (testy v Node), DOM jen v create().
(function (LC) {
  'use strict';

  /**
   * @typedef {Awaited<ReturnType<ReturnType<typeof LC.sync.createSync>['run']>>} SyncResult
   * @typedef {NonNullable<ReturnType<typeof LC.gh.readConfig>>} GhConfig
   */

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
      case 'gh-rate': return { title: 'GitHub dočasně omezil požadavky.', text: x.retryAt ? 'Zkus to znovu v ' + clock(x.retryAt) + '.' : 'Zkus to znovu za pár minut.', actions: [], warn: true };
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
    if (res.kept.length) out.push(res.kept.length === 1 ? '1 píseň byla smazána na jiném zařízení, ale tady se mezitím změnila, takže zůstala.' : songs(res.kept.length) + ' smazaných jinde tu zůstalo, protože se tady změnily.');
    if (res.restored.length) out.push(res.restored.length === 1 ? '1 smazaná píseň se vrátila – na jiném zařízení se mezitím změnila.' : songs(res.restored.length) + ' smazaných se vrátilo – na jiném zařízení se mezitím změnily.');
    if (res.broken.length) out.push(brokenText(res.broken));
    return out.length ? out.join(' ') : 'Synchronizováno.';
  }

  /**
   * @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void,
   *   key(i: number): string | null, readonly length: number }} StorageLike
   * @typedef {{
   *   storage: StorageLike,
   *   fetch?: (url: string, init: RequestInit) => Promise<Response>,
   *   protocol: string,
   *   online: () => boolean,
   *   getHref: () => string,
   *   locks?: any,
   *   flush: () => Promise<void>,
   *   localIds: () => Set<string>,
   *   songCount: () => number,
   *   requestPersist: () => void,
   *   toast: (text: string, actions?: { label: string, run: () => void }[]) => void,
   *   onSynced: (res: SyncResult) => Promise<void> | void,
   *   onChange: () => void,
   *   deleteAllSongs: () => Promise<void>,
   *   openDialog: (view?: string) => void,
   * }} Deps
   */

  /** @param {Deps} deps */
  function create(deps) {
    const G = LC.gh;
    const storage = deps.storage;
    let cfg = G.readConfig(storage);
    if (cfg && !LC.auth.has(storage)) cfg = null;
    /** @type {ReturnType<typeof LC.sync.createSync> | null} */
    let syncer = null;
    let syncing = false;
    /** Poslední výsledek v této relaci (chyba, poškozené soubory, pojistka mazání). @type {SyncResult | null} */
    let last = null;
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
      syncer = cfg ? LC.sync.createSync({
        storage, provider: provider(), getHref: deps.getHref, locks: deps.locks, online: deps.online,
        connected: () => LC.auth.has(storage),
      }) : null;
    }
    rebuild();

    /** Aktuální chyba k zobrazení (z posledního průchodu). */
    function currentError() {
      if (!last || !cfg) return null;
      if (last.busy) return null;
      if (last.error) return runError(last.error.code, cfg, { retryAt: last.error.retryAt });
      if (last.massDelete) return runError('gh-mass-delete', cfg, { massDelete: last.massDelete });
      return null;
    }

    /**
     * Ruční synchronizace (Synchronizovat teď a první synchronizace po připojení).
     * @param {{ confirmMassDelete?: boolean, quiet?: boolean }} [opts]
     */
    async function syncNow(opts = {}) {
      if (!syncer || syncing || leaving) return null;
      const s = syncer;
      const g = gen;
      syncing = true;
      changed();
      let res;
      const before = deps.localIds();
      try {
        await deps.flush();
        res = await s.run({ confirmMassDelete: opts.confirmMassDelete });
      } finally {
        syncing = false;
      }
      if (g !== gen || (res.error && res.error.code === 'stopped')) {
        // Mezitím odpojeno nebo připojeno jinam (i v jiné kartě, než dorazí událost storage):
        // výsledek starého připojení nic neznamená.
        changed();
        return null;
      }
      last = res;
      if (!res.error && !res.busy && cfg) {
        cfg.at = Date.now();
        G.patchConfig(storage, { at: cfg.at });
      }
      await deps.onSynced(res);
      changed();
      if (!opts.quiet) {
        const err = res.busy ? runError('busy', /** @type {any} */ (cfg)) : currentError();
        if (err) deps.toast(err.title + (err.text ? ' ' + err.text : ''), err.actions.includes('confirm')
          ? [{ label: 'Smazat i tady', run: () => void syncNow({ confirmMassDelete: true }) }]
          : err.actions.includes('token') ? [{ label: 'Vyměnit token', run: () => deps.openDialog('token') }] : []);
        else deps.toast(summary(res, before));
      }
      return { res, before };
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
        // Stejné připojení: jen čas synchronizace, ETag, nebo vyměněný token (chyba tokenu pryč).
        /** @type {GhConfig} */ (cfg).at = /** @type {GhConfig} */ (next).at;
        /** @type {GhConfig} */ (cfg).etag = /** @type {GhConfig} */ (next).etag;
        if (key !== LC.sync.CONFIG_KEY) last = null;
      } else if (cfg || next) {
        cfg = next;
        last = null;
        rebuild();
      }
      changed();
    }

    /** Ostatní části aplikace (patička knihovny, otevřený dialog) se překreslí. */
    function changed() {
      for (const fn of watchers) fn();
      deps.onChange();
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
      const draft = { repo: '', token: '', branch: '', dir: G.DEFAULT_DIR, classicOk: false, publicOk: false, showToken: false };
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
        // Rozepsaný formulář se nepřekresluje (fokus a kurzor by se ztratily).
        if (view === 'form' || view === 'confirm' || view === 'syncing') return;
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
          const adv = h('details', { className: 'gh-adv', open: !!(draft.branch || draft.dir !== G.DEFAULT_DIR || (formErr && (formErr.field === 'branch' || formErr.field === 'dir'))) }, [
            h('summary', { text: 'Pokročilé (větev, složka)' }),
            field('branch', 'Větev', { type: 'text', value: draft.branch, placeholder: 'výchozí větev repa', oninput: (/** @type {Event} */ e) => (draft.branch = /** @type {HTMLInputElement} */ (e.target).value) }, 'Prázdné = výchozí větev repa.'),
            field('dir', 'Složka', { type: 'text', value: draft.dir, oninput: (/** @type {Event} */ e) => (draft.dir = /** @type {HTMLInputElement} */ (e.target).value) }, 'Výchozí lyricon; prázdné = kořen repa.'),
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
          cfg = { p: 'github', owner: c.owner, repo: c.repo, branch, dir, rid: info.rid, etag: keepEtag, at: cfg ? cfg.at : 0, via: 'pat' };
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
        draft.token = '';
        go('form', 'edit');
      }

      function connectedView() {
        const c = /** @type {GhConfig} */ (cfg);
        const n = deps.songCount();
        const when = c.at ? LC.text.libraryDate(c.at) : '';
        const head = syncing ? 'Synchronizuji…'
          : pending > 0 ? '☁ ' + count(pending, ['změna ještě není', 'změny ještě nejsou', 'změn ještě není']) + ' v GitHubu' + (when ? ' · synchronizováno ' + when : '')
            : when ? '☁✓ Uloženo v GitHubu ' + when + ' · ' + songs(n) : '☁ Zatím nesynchronizováno';
        const err = currentError();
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
          h('p', { className: 'gh-repo', text: 'Repo: ' + repoName(c) + ' · ' + (c.dir ? 'složka ' + c.dir : 'kořen repa') + (c.branch ? ' · větev ' + c.branch : '') }),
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
        else if (view === 'syncing') body = [h('p', { className: 'gh-busy', role: 'status', text: 'Načítám písně z GitHubu…' })];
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
      /** Patička knihovny (UX 2.1): nadpis a věta. */
      footer() {
        if (!cfg) return null;
        const err = currentError();
        return {
          title: '☁ GitHub' + (cfg.at ? ' · uloženo ' + LC.text.libraryDate(cfg.at) : ''),
          sub: syncing ? 'Synchronizuji…' : err && err.warn ? '⚠ GitHub neukládá' : '',
          error: !!(err && err.warn),
        };
      },
      /** Smazání písně v knihovně se při další synchronizaci provede i v GitHubu. @param {string} id @param {string} t */
      markDeleted(id, t) {
        if (syncer) syncer.markDeleted(id, t);
      },
      /** Vrátit smazání. @param {string} id */
      unmarkDeleted(id) {
        if (syncer) syncer.unmarkDeleted(id);
      },
    };
  }

  const api = { create, formError, runError, resultLines, summary, brokenText, brokenParts, where };
  LC.ghui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
