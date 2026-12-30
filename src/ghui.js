// @ts-check
// GitHub v dialogu Úložiště a záloha (UX v2.0 kap. 4, 5, 6, 7.1, 7.3; formulář, návod a hlášky
// z UX v1.0 kap. 3.1–3.3, 4, 5, 6.1, 6.2). Krok 3: připojení vlastním tokenem, nastavení repa,
// větve a složky, ruční synchronizace (Synchronizovat teď), Vyměnit token, Upravit připojení,
// Odpojit a zapomenout token. Krok 4: automatická synchronizace (tech 3.2: odeslání 15 s po poslední
// úpravě, při souvislém psaní nejpozději po 3 min, hned při odchodu z písně a ze stránky; stahování
// při startu, návratu do karty, přechodu online a každé 2 min), stav pro ukazatel v hlavičce,
// lišty po automatické synchronizaci, průběh velké knihovny, volitelný TXT vedle písně.
// Kroky 5+6: přihlášení přes GitHub (GitHub App, UX v2.0 kap. 3, 5.5, 7.1, 7.2): Přihlásit přes GitHub,
// Vytvořit repo, návrat z GitHubu (Dokončuji přihlášení…), výběr repa z instalací, žádné repo, zrušení
// a chyby přihlášení, Změnit repo, Odhlásit z GitHubu, vypršení (Přihlásit znovu). Nabízí se jen
// s konfigurací (config.js) na zaregistrovaném původu; jinak (file://, vlastní instalace) vlastní token.
//  - Tokeny zná jen auth.js a gh.js; tady je vlastní token jen v poli formuláře (type=password)
//    a v paměti, než se ověří a uloží. Nikdy do adresy, textu chyb ani konzole.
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
  /** Google Disk: výpis složek knihovny (dvě složky → přechod na nejstarší) při startu a pak nejvýš jednou za hodinu. */
  const FOLDER_SCAN_MS = 3600000;
  /** Krátkodobé chyby (prvních 10 min „jako offline“): GitHub, limit, přihlašovací služba (UX 7.2). */
  const TRANSIENT = ['gh-server', 'gh-rate', 'gh-auth-server'];
  /** Lišta po přechodu na starší ze dvou složek Lyricon na Disku. */
  /** Jak dlouho svítí nečekaná lišta o složce na Disku (víc řádků, neobjeví se po akci uživatele). */
  const NOTICE_MS = 10000;
  /** Doba lišty podle délky textu: nejméně NOTICE_MS, jinak 300 ms na slovo (dlouhé souhrny se stihnou přečíst). @param {string} text */
  const noticeMs = (text) => Math.max(NOTICE_MS, text.split(/\s+/).filter(Boolean).length * 300);
  const UNIFIED_TEXT = 'Na Google Disku byly dvě složky Lyricon. Písně se sloučily do starší z nich a Lyricon teď používá jen ji. Nemusíš nic dělat.';
  /** Dokončení přihlášení trvá déle než obvykle (UX 3.2). */
  const LOGIN_SLOW_MS = 10000;
  /** Předvybrané repo (UX 3.3) a název repa z Vytvořit repo (UX 3.4). */
  const NEW_REPO = 'lyricon-texty';
  const NEW_REPO_URL = 'https://github.com/new?name=' + NEW_REPO + '&visibility=private&description=' + encodeURIComponent('Texty písní z Lyricon');
  /** Odinstalace aplikace na GitHubu (UX 7.1; adresa funguje, dokumentace uvádí cestu v nastavení). */
  const INSTALLATIONS_URL = 'https://github.com/settings/installations';
  const PRIVACY_URL = 'https://lyricon.cz/soukromi';
  /**
   * Přihlášení přes GitHub kvůli knihovně kapely (sessionStorage, UX kapela-repo 4.4): po návratu
   * pokračuje výběr repa kapely, ne Mých písní (bez automatické instalace aplikace), a jde i vedle
   * Mých písní na Google Disku. Tok přihlášení (auth.js, přihlašovací služba) je stejný.
   */
  const BAND_LOGIN_KEY = 'lyricon:band-login';
  /** Nad tolik repy pole Hledat repo (UX 3.3). */
  const SEARCH_OVER = 8;
  /** Složku lyricon hledat jen do tolika rep (tech 5.4). */
  const DIR_PROBE_MAX = 10;

  /** Texty o důvěře (UX 1.1, stejné věty všude). */
  const T1 = 'Lyricon čte a zapisuje jen do repa, které vybereš. K repům, které mu na GitHubu nepovolíš, ani k tvému e-mailu přístup nemá. Z tvého účtu zná jen uživatelské jméno.';
  const T2 = 'Písně jdou z tohoto prohlížeče přímo do tvého repa na GitHubu. Lyricon je u sebe neukládá a nevidí je.';
  const T3 = 'Přihlášení a jeho obnovu zprostředkuje přihlašovací služba Lyricon. Písně přes ni nejdou, tokeny si neukládá a nic nezapisuje do logů.';
  const T4 = 'Přihlášení se pamatuje jen v tomto prohlížeči. Na cizím nebo sdíleném počítači se po práci odhlas.';
  const SHORT_T1 = 'Lyricon čte a zapisuje jen do repa, které vybereš.';
  const SHORT_T2 = 'Písně jdou přímo do tvého GitHubu, u nás se písně neukládají.';

  /** Texty o důvěře pro Google Disk (UX Google Disk kap. 3). */
  const G_T1 = 'Lyricon vidí jen soubory, které sám vytvořil – složku Lyricon a písně v ní. Tvoje ostatní soubory na Disku neuvidí, nepřečte ani nezmění. K e-mailu, kontaktům ani jiným službám Google přístup nemá.';
  const G_T2 = 'Písně jdou z tohoto prohlížeče přímo na tvůj Google Disk. Lyricon je u sebe neukládá a nevidí je.';
  const G_T3 = 'Přihlášení a jeho obnovu zprostředkuje přihlašovací služba Lyricon. Nic si neukládá, nic nezapisuje do logů a písně přes ni nejdou.';
  const G_T4 = 'Přihlášení se pamatuje jen v tomto prohlížeči. Na cizím nebo sdíleném počítači se po práci odhlas.';
  const SHORT_G1 = 'Lyricon uvidí jen soubory, které sám vytvoří.';
  const SHORT_G2 = 'Písně jdou přímo na tvůj Disk, u nás se nic neukládá.';
  /** Aplikace a služby třetích stran v účtu Google (zrušení přístupu). */
  const GOOGLE_CONNECTIONS_URL = 'https://myaccount.google.com/connections';

  /**
   * Název úložiště ve tvarech pro věty (UX Google Disk kap. 7): nom „GitHub“, loc „v GitHubu“,
   * from „z GitHubu“, to „do GitHubu“, dat „k GitHubu“.
   * @typedef {'github' | 'gdrive'} Kind
   * @typedef {{ nom: string, loc: string, from: string, to: string, dat: string }} Names
   * @type {Record<Kind, Names>}
   */
  const NAMES = {
    github: { nom: 'GitHub', loc: 'v GitHubu', from: 'z GitHubu', to: 'do GitHubu', dat: 'k GitHubu' },
    gdrive: { nom: 'Google Disk', loc: 'na Google Disku', from: 'z Google Disku', to: 'na Google Disk', dat: 'ke Google Disku' },
  };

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
      case 'gh-too-many': return { field: 'form', text: 'Ve složce je přes 1 000 souborů. Tolik písní Lyricon zatím neumí – zvol jinou složku.' };
      default: return { field: 'form', text: 'GitHub teď neodpovídá. Zkus to za chvíli.' };
    }
  }

  /**
   * Hláška v provozu (UX v1.0 6.2 sloupec „V provozu“, v2.0 7.3): nadpis, věta a akce
   * ('token' = Vyměnit token, 'edit' = Upravit připojení, 'confirm' = potvrdit mazání, 'web' = Otevřít na GitHubu).
   * Offline není chyba (warn: false).
   * U přihlášení přes GitHub App (c.via = 'app', UX v2.0 7.2, 7.3): 'login' = Přihlásit znovu,
   * 'access' = Upravit přístup na GitHubu, 'change' = Změnit repo.
   * @param {string} code @param {{ owner: string, repo: string, branch: string, via?: string }} c
   * @param {{ retryAt?: number, massDelete?: number }} [x]
   * @returns {{ title: string, text: string, actions: ('token' | 'edit' | 'confirm' | 'web' | 'login' | 'access' | 'change')[], warn: boolean }}
   */
  function runError(code, c, x = {}) {
    const name = '„' + repoName(c) + '“';
    const local = 'Písně se ukládají jen do zařízení.';
    const app = c.via === 'app';
    switch (code) {
      case 'gh-login-expired': return { title: 'Přihlášení k GitHubu vypršelo.', text: local, actions: ['login'], warn: true };
      case 'gh-auth-server': return { title: 'Přihlášení k GitHubu teď nejde obnovit.', text: 'Písně se ukládají do zařízení a odešlou se později.', actions: [], warn: true };
      default:
    }
    if (app) {
      switch (code) {
        case 'gh-auth': return { title: 'Přihlášení k GitHubu vypršelo.', text: local, actions: ['login'], warn: true };
        case 'gh-not-found': return { title: 'Lyricon už nemá přístup k repu ' + name + '.', text: 'Mohlo být odebrané, přejmenované nebo smazané.', actions: ['access', 'change'], warn: true };
        case 'gh-forbidden':
        case 'gh-readonly': return { title: 'Do repa ' + name + ' nejde zapisovat.', text: 'Zkontroluj na GitHubu, jestli není archivované.', actions: ['web'], warn: true };
        case 'gh-too-many': return { title: 'Ve složce v repu je přes 1 000 souborů.', text: 'Tolik písní Lyricon zatím neumí. Zvol jiné repo.', actions: ['change'], warn: true };
        default:
      }
    }
    switch (code) {
      case 'gh-auth': return { title: 'GitHub token přestal fungovat.', text: local, actions: ['token'], warn: true };
      case 'gh-forbidden': return { title: 'Token nemá právo zapisovat.', text: 'Na GitHubu u tokenu nastav Contents: Read and write, nebo vlož nový.', actions: ['token'], warn: true };
      case 'gh-not-found': return { title: 'Repo ' + name + ' se nenašlo.', text: 'Mohlo být přejmenované nebo smazané.', actions: ['edit'], warn: true };
      case 'gh-branch': return { title: 'Větev „' + c.branch + '“ v repu není.', text: local, actions: ['edit'], warn: true };
      case 'gh-readonly': return { title: 'Do repa nejde zapisovat (archivované).', text: local, actions: ['edit'], warn: true };
      // Aplikace to zkusí sama (UX v1.0 6.2).
      case 'gh-rate': return { title: 'GitHub dočasně omezil požadavky.', text: x.retryAt ? 'Zkusím to znovu v ' + clock(x.retryAt) + '.' : 'Zkusím to znovu za pár minut.', actions: [], warn: true };
      case 'gh-offline': return { title: 'Jsi offline.', text: 'Změny počkají v zařízení, synchronizovat půjde po připojení k internetu.', actions: [], warn: false };
      case 'gh-too-many': return { title: 'Ve složce v repu je přes 1 000 souborů.', text: 'Tolik písní Lyricon zatím neumí. Zvol jinou složku.', actions: ['edit'], warn: true };
      case 'gh-mass-delete': {
        const n = x.massDelete || 0;
        return {
          title: 'V GitHubu chybí ' + songs(n) + ', které tu máš.',
          text: 'Aby se nic nesmazalo omylem, zůstaly v zařízení. Zkontroluj repo, větev a složku, nebo smazání potvrď.',
          actions: [app ? 'change' : 'edit', 'confirm'], warn: true,
        };
      }
      case 'quota': return { title: 'Úložiště prohlížeče je plné.', text: 'Písně z GitHubu se nepodařilo uložit do zařízení.', actions: [], warn: true };
      case 'busy': return { title: 'Synchronizace už běží v jiné kartě.', text: '', actions: [], warn: false };
      default: return { title: 'GitHub teď neodpovídá.', text: 'Zkus to za chvíli.', actions: [], warn: true };
    }
  }

  /**
   * Hláška v provozu pro Google Disk (UX Google Disk kap. 4, tabulka chyb): nadpis, věta a akce
   * ('login' = Přihlásit znovu, 'web' = Otevřít na Google Disku, 'confirm' = potvrdit mazání).
   * Offline není chyba (warn: false). Kódy chyb jsou společné se synchronizací (gh-*), navíc gd-scope
   * (bez přístupu k souborům) a gd-quota (plný Disk).
   * @param {string} code @param {{ retryAt?: number, massDelete?: number }} [x]
   * @returns {{ title: string, text: string, actions: ('confirm' | 'web' | 'login')[], warn: boolean }}
   */
  function driveError(code, x = {}) {
    switch (code) {
      case 'gh-auth':
      case 'gh-login-expired': return { title: 'Přihlášení ke Google Disku vypršelo.', text: 'Dokud se nepřihlásíš znovu, jsou nové změny jen v tomto zařízení.', actions: ['login'], warn: true };
      case 'gd-scope': return { title: 'Lyricon nemá přístup k souborům na Disku.', text: 'Přihlas se znovu a přístup k souborům povol.', actions: ['login'], warn: true };
      case 'gd-quota': return { title: 'Google Disk je plný.', text: 'Uvolni místo na Disku. Změny zatím počkají v zařízení.', actions: ['web'], warn: true };
      case 'gh-offline': return { title: 'Jsi offline.', text: 'Změny počkají v zařízení, synchronizovat půjde po připojení k internetu.', actions: [], warn: false };
      case 'gh-auth-server': return { title: 'Přihlášení teď nejde dokončit.', text: 'Zkus to za chvíli.', actions: [], warn: true };
      case 'gh-mass-delete': {
        const n = x.massDelete || 0;
        return {
          title: 'Na Google Disku chybí ' + songs(n) + '.',
          text: 'Aby se nic nesmazalo omylem, zůstaly v zařízení. Zkontroluj složku Lyricon na Disku, nebo smazání potvrď.',
          actions: ['confirm'], warn: true,
        };
      }
      case 'quota': return { title: 'Úložiště prohlížeče je plné.', text: 'Písně z Google Disku se nepodařilo uložit do zařízení.', actions: [], warn: true };
      case 'busy': return { title: 'Synchronizace už běží v jiné kartě.', text: '', actions: [], warn: false };
      default: return { title: 'Google Disk teď neodpovídá.', text: 'Zkus to za chvíli.', actions: [], warn: true };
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
      uploaded: res.uploaded.filter((id) => !res.copies.some((c) => c.id === id) && !joinedOf(res).includes(id)).length,
    };
  }

  /**
   * Sloučené souběžné úpravy (starší výsledek bez pole = žádné): každá píseň jednou a bez písní,
   * u kterých nakonec vznikla kopie (o té mluví jiná věta). @param {SyncResult} res @returns {string[]}
   */
  function joinedOf(res) {
    return [...new Set(res.joined || [])].filter((id) => !res.copies.some((c) => c.from === id));
  }

  /** „1 píseň se změnila na dvou zařízeních – změny jsou sloučené.“ (místo kopie). @param {number} n */
  function joinedText(n) {
    return songsDid(n, 'změnil') + ' na dvou zařízeních – změny jsou sloučené.';
  }

  /**
   * Hláška o poškozených souborech (UX v1.0 6.2): začátek (v rámečku tučně) a zbytek.
   * @param {string[]} names @param {Kind} [kind] @returns {{ title: string, text: string }}
   */
  function brokenParts(names, kind = 'github') {
    const shown = names.slice(0, 2).join(', ') + (names.length > 2 ? ', …' : '');
    return { title: count(names.length, ['soubor', 'soubory', 'souborů']) + (kind === 'gdrive' ? ' ve složce Lyricon' : ' v repu') + ' se nepodařilo přečíst', text: '(' + shown + '). Ostatní písně jsou v pořádku.' };
  }

  /** Věta o poškozených souborech. @param {string[]} names @param {Kind} [kind] */
  function brokenText(names, kind = 'github') {
    if (!names.length) return '';
    const b = brokenParts(names, kind);
    return b.title + ' ' + b.text;
  }

  /** „1 píseň se lišila“, „3 písně se lišily“, „5 písní se lišilo“. @param {number} n @param {string} stem sloveso bez koncovky */
  function songsDid(n, stem) {
    return songs(n) + ' se ' + stem + (n === 1 ? 'a' : n >= 2 && n <= 4 ? 'y' : 'o');
  }

  /**
   * Řádky výsledku první synchronizace (UX v1.0 3.2; řádky s nulou se nevypisují). Google Disk
   * (UX Google Disk kap. 4): „Načteno 12 písní z Google Disku.“, „Na Google Disk se nahrálo 5 písní.“,
   * bez písní na obou stranách „Složka Lyricon je připravená. …“.
   * @param {SyncResult} res @param {Set<string>} before @param {Kind} [kind]
   */
  function resultLines(res, before, kind = 'github') {
    const s = split(res, before);
    const out = [];
    const down = s.added + s.updated;
    if (kind === 'gdrive') {
      if (down) out.push(verb(down, 'Načten') + ' ' + songs(down) + ' z Google Disku.');
      if (s.uploaded) out.push('Na Google Disk se ' + verb(s.uploaded, 'nahrál') + ' ' + songs(s.uploaded) + '.');
    } else {
      if (down) out.push('Z GitHubu ' + verb(down, 'přidán') + ' ' + songs(down) + '.');
      if (s.uploaded) out.push('Z tohoto zařízení ' + verb(s.uploaded, 'uložen') + ' ' + songs(s.uploaded) + '.');
    }
    if (joinedOf(res).length) out.push(joinedText(joinedOf(res).length));
    if (res.copies.length) out.push(songsDid(res.copies.length, 'lišil') + ' – máš obě verze (souběžná úprava).');
    if (res.broken.length) out.push(brokenText(res.broken, kind));
    if (kind === 'gdrive' && !out.length && !res.error) out.push('Složka Lyricon je připravená. Nové písně se do ní budou ukládat samy.');
    return out;
  }

  /**
   * Lišta po Synchronizovat teď (UX v1.0 4.2): „Synchronizováno.“ / „Z GitHubu přidány 2 písně.“ /
   * „Aktualizovány 3 písně.“ + kopie, smazání a poškozené soubory.
   * @param {SyncResult} res @param {Set<string>} before @param {Kind} [kind]
   */
  function summary(res, before, kind = 'github') {
    const s = split(res, before);
    // Věty od aplikace (přesuny mezi knihovnami, které se nedokončily) první.
    const out = [...(res.notes || [])];
    if (s.added) out.push(NAMES[kind].from.replace(/^z/, 'Z') + ' ' + verb(s.added, 'přidán') + ' ' + songs(s.added) + '.');
    if (s.updated) out.push(verb(s.updated, 'Aktualizován') + ' ' + songs(s.updated) + '.');
    if (joinedOf(res).length) out.push(joinedText(joinedOf(res).length));
    if (res.copies.length) out.push(songsDid(res.copies.length, 'změnil') + ' na dvou zařízeních – máš obě verze.');
    const gone = res.deletedLocal.length;
    if (gone) out.push((gone === 1 ? '1 píseň byla smazána' : songs(gone) + (gone <= 4 ? ' byly smazány' : ' bylo smazáno')) + ' na jiném zařízení.');
    if (res.kept.length) out.push(keptText(res.kept.length));
    if (res.restored.length) out.push(restoredText(res.restored.length));
    if (res.broken.length) out.push(brokenText(res.broken, kind));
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
   * kopie ze souběhu, sloučené souběžné úpravy, smazání jinde a návraty smazaných. Otevřenou píseň (kopie, smazání) hlásí
   * lišta nahoře v aplikaci, proto se tu vynechá. `show` = píseň pro [Zobrazit].
   * @param {SyncResult} res @param {string | null} openId
   * @returns {{ text: string, show: string | null } | null}
   */
  function autoSummary(res, openId) {
    const out = [...(res.notes || [])];
    /** @type {string | null} */
    let show = null;
    const copies = res.copies.filter((c) => c.from !== openId);
    if (copies.length) {
      out.push(songsDid(copies.length, 'změnil') + ' na dvou zařízeních – máš obě verze.');
      show = copies[0].id;
    }
    const joined = joinedOf(res).filter((id) => id !== openId);
    if (joined.length) {
      out.push(joinedText(joined.length));
      if (!show && joined.length === 1) show = joined[0];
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
   *   toast: (text: string, actions?: { label: string, run: () => void }[], ms?: number) => void,
   *   onSynced: (res: SyncResult, info: { auto: boolean, before: Set<string> }) => Promise<void> | void,
   *   onChange: () => void,
   *   deleteAllSongs: (bands: boolean) => Promise<void>,
   *   bands?: () => { names: string[], pending: () => Promise<{ name: string, n: number }[]> },
   *   onBandLogin?: () => void,
   *   bandSync?: () => Promise<void>,
   *   openDialog: (view?: string) => void,
   *   openSong?: (id: string) => void,
   *   openId?: () => string | null,
   *   txt?: (song: Song) => string,
   *   now?: () => number,
   *   setTimer?: (fn: () => void, ms: number) => any,
   *   clearTimer?: (t: any) => void,
   *   config?: { github?: any, google?: any } | null,
   *   origin?: string,
   *   session?: StorageLike | null,
   *   assign?: (url: string) => void,
   * }} Deps
   *  visible = karta je vidět (stahování každé 2 min jen tehdy); openSong = [Zobrazit] v liště;
   *  openId = id otevřené písně (její kopie a smazání hlásí aplikace lištou nahoře); txt = text
   *  čitelného TXT vedle písně (zapíná se v Pokročilých). config = LC.config (přihlášení přes GitHub
   *  App), origin = location.origin, session = sessionStorage (rozpracované přihlášení), assign =
   *  přechod na GitHub ve stejné kartě (location.assign). bands = připojené knihovny kapel na GitHubu
   *  (věty v dialogu odhlášení, src/bands.js); onBandLogin = přihlášení kvůli knihovně kapely
   *  doběhlo (pokračuje výběr repa kapely, ne Mých písní).
   */

  /** @param {Deps} deps */
  function create(deps) {
    const G = LC.gh;
    const D = LC.gdrive;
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
    /** Připojený Google Disk (jedno aktivní úložiště: cfg a dcfg nejsou nikdy obě). */
    let dcfg = D.readConfig(storage);
    if (dcfg && !LC.gauth.has(storage)) dcfg = null;
    /** Aktivní připojení (GitHub nebo Google Disk), null = písně jen v prohlížeči. */
    const conn = () => cfg || dcfg;
    /** @returns {Kind} */
    const kindNow = () => (dcfg ? 'gdrive' : 'github');
    const nm = () => NAMES[kindNow()];
    const origin = deps.origin || '';
    /** Přihlášení přes Google se nabízí (konfigurace + zaregistrovaný původ), jinak null. */
    const glogin = LC.gauth.loginConfig(deps.config, { protocol: deps.protocol, origin });
    /** Konfigurace Googlu i mimo zaregistrovaný původ (obnova tokenu, věta na file://). */
    const gconf = LC.gauth.configured(deps.config);
    /** Přihlášení pro gdrive.js (obnova tokenu pod zámkem). */
    const gAuthFor = () => LC.gauth.createAuth(storage, { fetch: deps.fetch, locks: deps.locks, now, config: gconf, origin });
    /**
     * Přihlašování ke Google Disku: fáze (finishing = výměna kódu, finding = hledání složky, syncing =
     * první synchronizace, result = výsledek) a hláška v úvodním pohledu (denied = zrušeno na Googlu,
     * failed, scope = bez přístupu k souborům, server, offline).
     * @type {{ phase: 'idle' | 'finishing' | 'finding' | 'syncing' | 'result', notice: '' | 'denied' | 'failed' | 'scope' | 'server' | 'offline', slow: boolean, result: { res: SyncResult, before: Set<string> } | null }}
     */
    const gflow = { phase: 'idle', notice: '', slow: false, result: null };
    let gflowGen = 0;
    let gstarting = false;
    let gredirecting = false;
    /** Přihlášení přes GitHub App se nabízí (konfigurace + zaregistrovaný původ), jinak null. */
    const login = LC.auth.loginConfig(deps.config, { protocol: deps.protocol, origin });
    /** Konfigurace aplikace pro obnovu tokenu (i když se tu přihlášení zrovna nenabízí). */
    const appConfig = login || (deps.config && deps.config.github && typeof deps.config.github.clientId === 'string'
      ? { clientId: deps.config.github.clientId, appSlug: String(deps.config.github.appSlug || ''), appName: LC.auth.appName(deps.config.github), origins: [] } : null);
    /** Cesta ke zrušení instalace na GitHubu s názvem App z config.js (mění se při přejmenování App). */
    const uninstallPath = () => 'Settings → Applications → ' + ((appConfig && appConfig.appName) || 'Lyricon') + ' → Configure → Uninstall';
    const session = deps.session || null;
    /** Přihlášení pro gh.js (u GitHub App s obnovou tokenu pod zámkem). */
    const authFor = () => LC.auth.createAuth(storage, undefined, { fetch: deps.fetch, locks: deps.locks, now, config: appConfig, origin });
    /** Přihlášení pro tok (seznam rep, ověření repa): čekající přihlášení, jinak uložené. */
    const flowAuth = () => (pendingApp ? LC.auth.createAuth(storage, pendingApp.at) : authFor());
    /**
     * Přihlašování přes GitHub App (UX 3): fáze toku, sdílená všemi otevřeními dialogu (dokončení
     * doběhne i se zavřeným dialogem). idle = nic neběží; notice = hláška v úvodním pohledu (zrušeno,
     * nepodařilo se, služba nejde, offline, jiný účet).
     * @typedef {'idle' | 'finishing' | 'listing' | 'pick' | 'norepo' | 'public' | 'checking' | 'syncing' | 'result'} FlowPhase
     * @type {{ phase: FlowPhase,
     *   notice: '' | 'failed' | 'server' | 'offline' | 'other', slow: boolean, user: string,
     *   repos: { rid: number, owner: string, repo: string, private: boolean, inst: number }[], all: boolean,
     *   choice: number, err: string, change: boolean, result: { res: SyncResult, before: Set<string> } | null }}
     */
    const flow = { phase: 'idle', notice: '', slow: false, user: '', repos: [], all: false, choice: 0, err: '', change: false, result: null };
    /** Běh toku (nový pokus zneplatní starý). */
    let flowGen = 0;
    /**
     * Přihlášení přes aplikaci čekající na volbu repa, když je připojený vlastní token (UX 4.1):
     * jen v paměti, token se přepíše až po volbě repa; Zrušit ho zahodí a vlastní
     * token zůstane beze změny. @type {Awaited<ReturnType<typeof LC.auth.finish>> | null}
     */
    let pendingApp = null;
    /** Hlavní tlačítko po kliknutí „Přesměrovávám na GitHub…“ (UX 3.1). */
    let redirecting = false;
    /** Začátek přihlášení právě běží (dvojklik). */
    let starting = false;
    /** @type {ReturnType<typeof LC.sync.createSync> | null} */
    let syncer = null;
    let syncing = false;
    /**
     * Průchod je vidět v UI („Synchronizuji…“, tlačítka): ruční hned, automatický až po ~1 s – opakovaný
     * pokus, když synchronizaci drží jiná karta, tak nebliká každých 5 s.
     */
    let syncVisible = false;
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
    /** Přešlo se na starší složku Disku, lišta o sloučení čeká na první průchod bez chyby. */
    let unifiedPending = false;
    /** Odeslání po klidu (tech 3.2): časovač a čas první neodeslané úpravy. @type {any} */
    let pushTimer = null;
    let firstEdit = 0;
    /** Stahování každé 2 min. @type {any} */
    let pullTimer = null;
    /** Konstanty časování (smoke je zkracuje přes lyriconDebug.syncTiming). */
    const timing = { idle: PUSH_IDLE_MS, max: PUSH_MAX_MS, pull: PULL_MS, transient: TRANSIENT_MS, busy: BUSY_RETRY_MS };
    /** Změny čekající na odeslání (patička offline); -1 = ještě nespočítané. */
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
    /** Kdy naposled proběhl výpis složek knihovny na Disku (0 = od startu / nového nastavení ještě ne). */
    let folderScanAt = 0;

    /** Poskytovatel Google Disku pro aktuální připojení. */
    function driveProvider() {
      const c = /** @type {NonNullable<typeof dcfg>} */ (dcfg);
      const g = gen;
      return D.createDrive({
        fetch: deps.fetch, auth: gAuthFor(), fid: c.fid, now,
        // Složka chyběla (smazaná, v koši): nová / jiná se uloží do nastavení, jen když pořád patří tomuto připojení.
        onFolder: (fid) => {
          if (g !== gen || leaving || dcfg !== c) return;
          c.fid = fid;
          D.patchConfig(storage, { fid });
        },
        scan: {
          due: () => !folderScanAt || now() - folderScanAt >= FOLDER_SCAN_MS,
          done: () => {
            if (g === gen) folderScanAt = now();
          },
        },
      });
    }

    function provider() {
      if (dcfg) return driveProvider();
      const c = /** @type {GhConfig} */ (cfg);
      const g = gen;
      /** Nastavení v úložišti, pokud pořád patří tomuto připojení (jinak null). */
      const mine = () => {
        if (g !== gen || leaving || !LC.auth.has(storage)) return null;
        const now = G.readConfig(storage);
        if (!now || now.rid !== c.rid || now.owner !== c.owner || now.repo !== c.repo || now.branch !== c.branch || now.dir !== c.dir) return null;
        if (storage.getItem(LC.sync.OF_KEY) !== gh.kind + ':' + gh.id()) return null;
        return now;
      };
      const gh = G.createGitHub({
        fetch: deps.fetch, auth: authFor(), owner: c.owner, repo: c.repo, branch: c.branch,
        dir: c.dir, rid: c.rid,
        // ETag se čte z úložiště při každém výpisu: zápis v jiné kartě ho zahodí (nastavení je
        // společné), ETag v paměti této karty by smazání na GitHubu schoval za 304. Bez sync-of
        // tohoto připojení jde výpis stejně bez podmínky (sync.js, první průchod je fresh).
        etag: () => {
          const now = mine();
          return now ? now.etag : null;
        },
        // ETag patří jen tomuto připojení: po odpojení nebo jiném nastavení (i v jiné kartě, než
        // dorazí událost storage) by se zapsal do nového nastavení a jeho první výpis by dostal 304.
        onEtag: (etag) => {
          if (mine()) G.patchConfig(storage, { etag });
        },
      });
      return gh;
    }

    function rebuild() {
      // Starý synchronizátor (jiné nastavení / odpojení) už nesmí nic zapsat.
      if (syncer) syncer.stop();
      gen++;
      folderScanAt = 0;
      failSince = 0;
      shownErr = '';
      shownBroken = '';
      unifiedPending = false;
      clearPush();
      const drive = !!dcfg;
      syncer = conn() ? LC.sync.createSync({
        storage, provider: provider(), getHref: deps.getHref, locks: deps.locks, online: deps.online,
        // Jen Moje písně: písně knihoven kapel synchronizuje jejich vlastní řadič (src/bands.js).
        ...LC.libs.syncEnv(storage, LC.libs.MINE),
        connected: () => (drive ? LC.gauth.has(storage) : LC.auth.has(storage)),
        // Čitelný TXT vedle písně jen se zaškrtnutým nastavením (tech kap. 2, výchozí vypnuto; jen GitHub).
        txt: (song) => (!drive && cfg && cfg.txt && deps.txt ? (song ? deps.txt(song) : '') : null),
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
      if (!last || !conn()) return null;
      if (last.busy) return null;
      if (last.error) {
        if (delayed && TRANSIENT.includes(last.error.code) && (!failSince || now() - failSince < timing.transient)) return null;
        return errorFor(last.error.code, { retryAt: last.error.retryAt });
      }
      if (last.massDelete) return errorFor('gh-mass-delete', { massDelete: last.massDelete });
      return null;
    }

    /**
     * Hláška pro aktivní úložiště (GitHub: runError, Google Disk: driveError).
     * @param {string} code @param {{ retryAt?: number, massDelete?: number }} [x]
     * @returns {ReturnType<typeof runError>}
     */
    function errorFor(code, x = {}) {
      if (dcfg) return driveError(code, x);
      return runError(code, /** @type {any} */ (cfg || { owner: '', repo: '', branch: '' }), x);
    }

    /**
     * Přihlášení vypršelo / vlastní token nefunguje: Synchronizovat teď projít nemůže, „uloženo“ bez ✓.
     */
    function authBroken() {
      const code = currentError(true) && last && last.error ? last.error.code : '';
      return code === 'gh-login-expired' || code === 'gh-auth' || (!!dcfg && code === 'gd-scope');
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
      if (!conn()) return;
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
      // První synchronizace (v GitHubu ještě nic není) hned „Ukládám…“, jinak ruční hned, automatická až po ~1 s.
      const c0 = conn();
      if (!isAuto || !(c0 && c0.at)) {
        syncVisible = true;
        changed();
      }
      const slow = setTimer(() => {
        if (!syncing) return;
        syncVisible = true;
        changed();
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
              syncVisible = true;
              changed();
            },
          });
        } finally {
          syncing = false;
          progress = null;
          clearTimer(slow);
        }
      })();
      const wasVisible = () => {
        const v = syncVisible;
        syncVisible = false;
        return v;
      };
      current = p;
      /** @type {SyncResult} */
      let res;
      try {
        res = await p;
      } finally {
        if (current === p) current = null;
      }
      const shown = wasVisible();
      if (g !== gen || (res.error && res.error.code === 'stopped')) {
        // Mezitím odpojeno nebo připojeno jinam (i v jiné kartě, než dorazí událost storage):
        // výsledek starého připojení nic neznamená.
        changed();
        return null;
      }
      if (isAuto && res.busy) {
        // Synchronizaci drží jiná karta: nic se nezměnilo, jen nový pokus za chvíli (bez překreslení).
        if (shown) changed();
        schedulePull(timing.busy);
        if (again) {
          again = false;
          void auto();
        }
        return { res, before };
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
      } else if (!res.error && !res.busy && dcfg) {
        dcfg.at = now();
        D.patchConfig(storage, { at: dcfg.at });
      }
      // Otevřená píseň před tím, než ji aplikace přepne (kopie, smazání): její lištu dává aplikace.
      const openId = deps.openId ? deps.openId() : null;
      await deps.onSynced(res, { auto: isAuto, before });
      changed();
      const err = res.busy ? null : currentError(isAuto);
      const errKey = err && err.warn ? err.title : '';
      const kind = kindNow();
      if (res.unified) unifiedPending = true;
      // Složka Lyricon chyběla a založila se nová (UX Google Disk kap. 4): lišta místo souhrnu.
      if (res.recreated && !errKey) {
        // Do nové složky se nahrálo vše z tohoto zařízení: lišta o dřívějším sloučení by už neplatila.
        unifiedPending = false;
        const text = 'Složka Lyricon na Google Disku chybí. Vytvořila se nová a písně z tohoto zařízení se do ní nahrály.';
        deps.toast(text, [], noticeMs(text));
        if (!res.error) shownBroken = res.broken.join('|');
      } else if (unifiedPending && !errKey && !res.error && !res.busy) {
        // Dvě složky Lyricon (souběžné první připojení): přešlo se na starší, mladší zůstala beze změny.
        // Lišta až po průchodu bez chyby a bez varování (sloučení do starší složky doběhlo; zadržené
        // hromadné mazání má přednost a lišta o sloučení počká).
        // Souhrn průchodu (kopie, sloučené písně, poškozené soubory) se připojí, ať se neztratí.
        unifiedPending = false;
        const broken = res.broken.join('|');
        const sum = autoSummary(res, openId);
        const brokenNew = broken && broken !== shownBroken ? brokenText(res.broken, kind) : '';
        const text = [UNIFIED_TEXT, sum ? sum.text : '', brokenNew].filter(Boolean).join(' ');
        deps.toast(text, sum && sum.show && deps.openSong ? [{ label: 'Zobrazit', run: () => /** @type {any} */ (deps.openSong)(sum.show) }] : [], noticeMs(text));
        shownBroken = broken;
      } else if (isAuto) {
        // Automatika: chyba jen jednou při vzniku, stažené změny tiše, kopie a smazání lištou.
        const broken = res.broken.join('|');
        if (errKey && errKey !== shownErr) toastError(/** @type {NonNullable<typeof err>} */ (err));
        else if (!errKey) {
          const sum = autoSummary(res, openId);
          const brokenNew = broken && broken !== shownBroken ? brokenText(res.broken, kind) : '';
          const text = [sum ? sum.text : '', brokenNew].filter(Boolean).join(' ');
          if (text) deps.toast(text, sum && sum.show && deps.openSong ? [{ label: 'Zobrazit', run: () => /** @type {any} */ (deps.openSong)(sum.show) }] : []);
        }
        if (!res.error) shownBroken = broken;
      } else if (!opts.quiet) {
        const bad = res.busy ? errorFor('busy') : err;
        if (bad) toastError(bad);
        else {
          const sum = autoSummary(res, openId);
          deps.toast(summary(res, before, kind), sum && sum.show && deps.openSong ? [{ label: 'Zobrazit', run: () => /** @type {any} */ (deps.openSong)(sum.show) }] : []);
        }
        if (!res.error) shownBroken = res.broken.join('|');
      }
      if (!res.busy) shownErr = errKey;
      schedulePull();
      if (again) {
        again = false;
        void auto();
      }
      return { res, before };
    }

    /** Lišta s chybou a akcí (Vyměnit token, Smazat i tady). @param {ReturnType<typeof runError>} err */
    function toastError(err) {
      const relogin = dcfg ? (glogin ? () => void startGoogle() : null) : login ? () => void startLogin() : null;
      deps.toast(err.title + (err.text ? ' ' + err.text : ''), err.actions.includes('confirm')
        ? [{ label: 'Smazat i tady', run: () => void syncNow({ confirmMassDelete: true }) }]
        : err.actions.includes('token') ? [{ label: 'Vyměnit token', run: () => deps.openDialog('token') }]
          : err.actions.includes('login') && relogin ? [{ label: 'Přihlásit znovu', run: relogin }]
            : err.actions.includes('change') ? [{ label: 'Změnit repo', run: () => changeRepo() }] : []);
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
      // Překreslit jen při přechodu do „čeká na odeslání“, ne při každém úhozu.
      if (!was) changed();
    }

    /**
     * Píseň je uložená v prohlížeči: offline přepočítat „N změn čeká“ hned, ne až po 15 s při úpravě
     * druhé písně. Překreslí se jen při změně počtu.
     */
    function localSaved() {
      if (conn() && !leaving && isOffline()) countWaiting();
    }

    /** Odchod z písně (jiná píseň, odchod ze stránky): čekající úpravy odeslat hned. */
    function flushPending() {
      if (pushTimer !== null) void auto();
    }

    /**
     * Odpojit a zapomenout token (UX v1.0 6.1), u GitHub App Odhlásit z GitHubu (UX v2.0 7.1).
     * @param {boolean} deleteSongs
     * @param {{ quiet?: boolean, seen?: number, start?: () => void }} [opts] quiet = bez lišty (Není to tvůj účet?);
     *   seen = kolik neodeslaných změn dialog ukázal: se smazáním písní se počet ověří ještě jednou a když je
     *   jich víc, nic se nestane (vrací false, dialog je ukáže); start = volá se, až se odhlášení opravdu spustí
     * @returns {Promise<boolean>}
     */
    async function disconnect(deleteSongs, opts = {}) {
      if (leaving) return false;
      if (deleteSongs && typeof opts.seen === 'number') {
        leaving = true;
        let n = 0;
        try {
          n = await unsentCount();
        } finally {
          leaving = false;
        }
        if (n > opts.seen) return false;
      }
      if (opts.start) opts.start();
      leaving = true;
      const old = syncer;
      const wasApp = LC.auth.via(storage) === 'app';
      const wasPat = LC.auth.via(storage) === 'pat';
      const wasDrive = !!dcfg;
      flowGen++;
      gflowGen++;
      pendingApp = null;
      resetFlow();
      resetG();
      // Knihovny kapel na GitHubu (UX kapela-repo 8): odhlášení z Google Disku jim přihlášení ke GitHubu
      // nechá; odhlášení z GitHubu je nechá s místní kopií ve stavu Nepřihlášeno.
      // Se smazáním písní (cizí nebo sdílený počítač) odhlášení z Disku smaže i jejich místní kopie a
      // přihlášení ke GitHubu, jinak by v prohlížeči zůstal přístup k zápisu do repa kapely.
      const ghBands = wasDrive && LC.libs.list(storage).some((l) => l.kind === 'github');
      const keepGh = ghBands && !deleteSongs;
      const forgetLogins = () => {
        if (!keepGh) LC.auth.forget(storage);
        LC.gauth.forget(storage);
      };
      try {
        // Běžící průchod od teď nic nezapíše (stop v rebuild) a token je pryč hned. Jedno aktivní
        // úložiště: odhlášení maže přihlášení ke GitHubu i ke Googlu (kromě GitHubu knihoven kapel).
        LC.sync.forget(storage);
        forgetLogins();
        if (session) {
          LC.auth.forgetLogin(session);
          LC.gauth.forgetLogin(session);
        }
        cfg = null;
        dcfg = null;
        last = null;
        rebuild();
        changed();
        // Počkat, až průchod doběhne (požadavek s tokenem už mohl odejít), pak teprve mazat.
        if (old) await old.idle();
        if (deleteSongs) await deps.deleteAllSongs(!wasDrive || ghBands);
        // Pojistka: cokoli synchronizace i přihlášení, co by se mezitím objevilo (obnova tokenu, která
        // čekala na službu), pryč.
        LC.sync.forget(storage);
        forgetLogins();
      } finally {
        leaving = false;
      }
      changed();
      if (opts.quiet) return true;
      deps.toast(wasDrive ? (ghBands && deleteSongs && wasApp ? 'Odhlášeno z Google Disku i z GitHubu.' : ghBands && deleteSongs && wasPat ? 'Odhlášeno z Google Disku, token GitHubu zapomenut.' : 'Odhlášeno z Google Disku.') : wasApp ? 'Odhlášeno z GitHubu.' : 'GitHub odpojen, token zapomenut.');
      return true;
    }

    /** Neodeslané změny Mých písní i knihoven kapel (se smazáním písní se ztratí). */
    async function unsentCount() {
      const n = syncer ? await syncer.pending() : 0;
      const bp = deps.bands ? await deps.bands().pending() : [];
      return Math.max(n, 0) + bp.reduce((k, b) => k + b.n, 0);
    }

    /**
     * Jiná karta změnila nastavení nebo token (událost storage): přečíst znovu, při jiném připojení
     * nový synchronizátor (starý nic nezapíše), při odpojení bez synchronizace. Jen čas a ETag =
     * stejné připojení, jen se překreslí. @param {string | null} key
     */
    function storageChanged(key) {
      if (key !== null && key !== LC.sync.CONFIG_KEY && key !== LC.auth.KEY && key !== LC.gauth.KEY) return;
      if (leaving) return;
      let dnext = D.readConfig(storage);
      if (dnext && !LC.gauth.has(storage)) dnext = null;
      if (dcfg || dnext) {
        // Google Disk (připojený teď, nebo dřív): stejná složka = jen čas / obnovený token.
        if (dcfg && dnext && dcfg.fid === dnext.fid) {
          dcfg.at = dnext.at;
          if (key !== LC.sync.CONFIG_KEY) {
            last = null;
            shownErr = '';
          }
        } else {
          dcfg = dnext;
          cfg = null;
          if (!dnext) {
            let gnext = G.readConfig(storage);
            if (gnext && !LC.auth.has(storage)) gnext = null;
            cfg = gnext;
          }
          last = null;
          rebuild();
        }
        changed();
        return;
      }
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
      return 'Načítám písně ' + nm().from + '…' + (progress && progress.total > 1 ? ' ' + progress.done + ' z ' + progress.total : '');
    }

    /** První synchronizace s Diskem: „Hledám písně na Disku…“, s průběhem stahování „Načítám… 8 z 40“. */
    function gLoadingText() {
      return progress && progress.total > 1 ? loadingText() : 'Hledám písně na Disku…';
    }

    /** Ostatní části aplikace (patička knihovny, otevřený dialog) se překreslí. */
    function changed() {
      for (const fn of watchers) fn();
      deps.onChange();
      if (conn() && isOffline()) countWaiting();
    }

    /** Spočítá změny čekající na odeslání (patička offline); při změně počtu překreslí. */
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
        } else if (recountWaiting && conn() && isOffline()) countWaiting();
      };
      s.pending().then(done, () => done(null));
    }

    /** Je chyba posledního průchodu jen krátkodobá (GitHub neodpovídá, limit), ne offline? */
    function transientNow() {
      const code = last && last.error && last.error.code;
      return deps.online() && !!code && TRANSIENT.includes(code);
    }
    // ---------- Přihlášení přes GitHub App (UX v2.0 kap. 3, tech 5.2–5.6) ----------

    /** Je otevřený dialog Úložiště a záloha (v Node testech bez DOM ne)? */
    function dialogOpen() {
      return typeof document !== 'undefined' && !!document.querySelector('dialog.storage-dialog[open]');
    }

    function resetFlow() {
      Object.assign(flow, { phase: 'idle', slow: false, repos: [], all: false, choice: 0, err: '', change: false, result: null });
    }

    /** @param {FlowPhase} phase */
    function setPhase(phase) {
      flow.phase = phase;
      changed();
    }

    /**
     * Přihlášení přes GitHub App rozpracované nebo hotové bez vybraného repa (výběr repa). Přihlášení
     * kvůli knihovnám kapel výběr repa Mých písní nevynucuje.
     */
    function loggedInNoRepo() {
      return !cfg && !dcfg && LC.auth.via(storage) === 'app' && !LC.auth.expired(storage) && !bandLogin();
    }

    /** Přihlášení ke GitHubu patří knihovnám kapel (připojená knihovna, nebo rozpracované přihlášení pro kapelu). */
    function bandLogin() {
      if (LC.libs.list(storage).some((l) => l.kind === 'github')) return true;
      try {
        return !!session && session.getItem(BAND_LOGIN_KEY) === '1';
      } catch {
        return false;
      }
    }

    /**
     * Přihlásit přes GitHub (UX 3.1): rozepsaná píseň se uloží, pak ve stejné kartě na GitHub
     * (state + PKCE v sessionStorage, tech 5.2). band = kvůli knihovně kapely (BAND_LOGIN_KEY).
     * @param {{ band?: boolean }} [opts]
     */
    async function startLogin(opts = {}) {
      if (!login || !session || !deps.assign || starting || (dcfg && !opts.band)) return;
      if (!deps.online()) return;
      try {
        if (opts.band) session.setItem(BAND_LOGIN_KEY, '1');
        else session.removeItem(BAND_LOGIN_KEY);
      } catch {
        /* bez sessionStorage: přihlášení pokračuje jako u Mých písní */
      }
      starting = true;
      redirecting = true;
      flow.notice = '';
      changed();
      try {
        await deps.flush();
        const url = await LC.auth.begin({ session, config: login, origin, back: deps.getHref() });
        deps.assign(url);
        // Kdyby se stránka neodnesla (Zpět z GitHubu z bfcache), tlačítko zase ožije.
        setTimer(() => {
          redirecting = false;
          changed();
        }, 3000);
      } catch {
        redirecting = false;
        flow.notice = 'failed';
        changed();
      } finally {
        starting = false;
      }
    }

    /**
     * Start aplikace: návrat z GitHubu (fragment #gh-code / #gh-error od Pages Function) nebo ze
     * Setup URL (?gh=installed). Vrátí adresu, kterou má aplikace hned nastavit (replaceState – kód
     * nezůstane v adrese ani historii), a podnět pro resumeLogin. Jinak null.
     * Návrat z Googlu (#gd-code / #gd-error od /auth/google/callback) nese `gret`.
     * @param {string} href @returns {{ url: string, ret: ReturnType<typeof LC.auth.parseReturn>, gret: ReturnType<typeof LC.gauth.parseReturn>, installed: boolean } | null}
     */
    function takeReturn(href) {
      const gret = LC.gauth.parseReturn(href);
      if (gret) {
        const url = session ? LC.gauth.backUrl(session, origin) : origin + '/';
        return { url, ret: null, gret, installed: false };
      }
      const ret = LC.auth.parseReturn(href);
      if (ret) {
        const url = session ? LC.auth.backUrl(session, origin) : origin + '/';
        return { url, ret, gret: null, installed: false };
      }
      let u;
      try {
        u = new URL(href);
      } catch {
        return null;
      }
      if (u.searchParams.get('gh') !== 'installed') return null;
      // installation_id z adresy jde podvrhnout: jen podnět, pravda je z /user/installations (tech 5.4).
      return { url: u.origin + u.pathname + u.hash, ret: null, gret: null, installed: true };
    }

    /**
     * Pokračování po startu (takeReturn): výměna kódu, nebo po instalaci znovu seznam rep (přihlášený),
     * případně nové přihlášení (nepřihlášený, tech 5.4 Setup URL).
     * @param {NonNullable<ReturnType<typeof takeReturn>>} t
     */
    async function resumeLogin(t) {
      if (t.gret) {
        await resumeGoogle(t.gret);
        return;
      }
      if (!login || !session) return;
      let band = false;
      try {
        band = session.getItem(BAND_LOGIN_KEY) === '1' && !t.installed;
        session.removeItem(BAND_LOGIN_KEY);
      } catch {
        /* bez sessionStorage */
      }
      // Připojený Google Disk: jedno aktivní úložiště, návrat z GitHubu se zahodí (kromě knihovny kapely).
      if (dcfg && !band) {
        LC.auth.forgetLogin(session);
        return;
      }
      if (t.installed) {
        if (LC.auth.via(storage) === 'app' && !LC.auth.expired(storage)) {
          deps.openDialog('login');
          await afterToken(!!cfg);
        } else void startLogin();
        return;
      }
      const ret = /** @type {NonNullable<typeof t.ret>} */ (t.ret);
      // Kód bez rozpracovaného přihlášení v této kartě (Zpět, cizí odkaz) se jen zahodí (tech 5.3).
      if (!LC.auth.readLogin(session)) return;
      const my = ++flowGen;
      resetFlow();
      flow.notice = '';
      flow.phase = 'finishing';
      deps.openDialog('login');
      const slow = setTimer(() => {
        if (my === flowGen && flow.phase === 'finishing') {
          flow.slow = true;
          changed();
        }
      }, LOGIN_SLOW_MS);
      /** @type {Awaited<ReturnType<typeof LC.auth.finish>>} */
      let rec;
      try {
        rec = await LC.auth.finish({ session, storage, config: login, origin, ret, fetch: deps.fetch, now });
      } catch (e) {
        clearTimer(slow);
        if (my !== flowGen) return;
        const code = e instanceof LC.sync.SyncError ? e.code : 'gh-login-failed';
        resetFlow();
        if (code === 'gh-login-denied') {
          flow.notice = '';
          changed();
          deps.toast('Přihlášení přes GitHub zrušeno. Nic se nezměnilo.');
          return;
        }
        flow.notice = code === 'gh-auth-server' ? 'server' : code === 'gh-offline' ? 'offline' : 'failed';
        changed();
        return;
      }
      clearTimer(slow);
      // Zrušeno během „Dokončuji…“ (Odhlásit, nový pokus): token zahodit, nic neukládat.
      if (my !== flowGen) return;
      pendingApp = null;
      if (band && LC.auth.via(storage) !== 'pat') {
        // Knihovna kapely: přihlášení se uloží, Moje písně zůstanou, jak jsou, a pokračuje výběr repa
        // kapely (src/bands.js) – bez výběru repa Mých písní a bez automatické instalace aplikace.
        resetFlow();
        try {
          LC.auth.saveApp(storage, rec);
        } catch {
          flow.notice = 'failed';
          changed();
          return;
        }
        if (cfg) {
          last = null;
          rebuild();
        }
        changed();
        if (deps.onBandLogin) deps.onBandLogin();
        return;
      }
      // Připojeno vlastním tokenem: přihlášení jen v paměti, token se vymění až po volbě repa.
      if (LC.auth.via(storage) === 'pat') pendingApp = rec;
      else {
        try {
          LC.auth.saveApp(storage, rec);
        } catch {
          resetFlow();
          flow.notice = 'failed';
          changed();
          return;
        }
      }
      await afterToken(false, my);
    }

    /**
     * Uloží čekající přihlášení spolu s nastavením (`commit`). Bez čekajícího přihlášení jen commit.
     * @param {() => void} commit
     */
    function commitLogin(commit) {
      const rec = pendingApp;
      if (!rec) {
        commit();
        return;
      }
      LC.auth.switchToApp(storage, rec, commit);
      pendingApp = null;
    }

    /**
     * Po přihlášení: kdo je přihlášený a ke kterým repům má lyricon přístup (tech 5.4). 0 instalací =
     * jednou sám na instalaci; žádné repo = obrazovka Žádné repo; stejné repo jako dosud = jen dorovnat
     * (Přihlásit znovu, token → přihlášení); 1 repo = vybere se samo; víc = výběr.
     * @param {boolean} change Změnit repo (vždy výběr) @param {number} [my]
     */
    async function afterToken(change, my = ++flowGen) {
      flow.change = change;
      flow.err = '';
      flow.slow = false;
      setPhase('listing');
      const acct = G.createAccount({ fetch: deps.fetch, auth: flowAuth(), now });
      let insts;
      /** @type {typeof flow.repos} */
      let repos = [];
      try {
        flow.user = await acct.user();
        if (pendingApp) pendingApp.u = flow.user;
        else LC.auth.setUser(storage, flow.user);
        insts = await acct.installations();
        if (my !== flowGen) return;
        if (!insts.length && !change && session && !LC.auth.installTried(session, now())) {
          // První přihlášení: aplikace ještě není nikde nainstalovaná → rovnou instalace (výběr repa
          // na GitHubu), zpět přes Setup URL (?gh=installed).
          if (deps.assign) deps.assign(LC.auth.installUrl(/** @type {any} */ (login)));
          return;
        }
        for (const i of insts) repos.push(...(await acct.repos(i.id)));
      } catch (e) {
        if (my !== flowGen) return;
        const code = e instanceof LC.sync.SyncError ? e.code : 'gh-server';
        resetFlow();
        flow.notice = code === 'gh-offline' ? 'offline' : code === 'gh-login-expired' || code === 'gh-auth' ? 'failed' : 'server';
        changed();
        return;
      }
      if (my !== flowGen) return;
      // Stejné repo může být ve víc instalacích jen jednou.
      const seen = new Set();
      repos = repos.filter((r) => (seen.has(r.rid) ? false : (seen.add(r.rid), true)))
        .sort((a, b) => (a.owner + '/' + a.repo).localeCompare(b.owner + '/' + b.repo, 'cs'));
      flow.repos = repos;
      flow.all = insts.some((i) => i.all);
      if (!repos.length) {
        setPhase('norepo');
        return;
      }
      if (session) session.removeItem(LC.auth.INSTALL_KEY);
      const same = cfg ? repos.find((r) => r.rid === /** @type {GhConfig} */ (cfg).rid) : null;
      if (same && !change) {
        await keepSame(same, my);
        return;
      }
      if (repos.length === 1 && !change) {
        await choose(repos[0], false, my);
        return;
      }
      flow.choice = await preselect(acct, repos, my);
      if (my !== flowGen) return;
      setPhase('pick');
    }

    /**
     * Předvybrané repo (UX 3.3): lyricon-texty, jinak repo se složkou lyricon (jen do 10 rep, 4 naráz),
     * jinak první soukromé, jinak první. Vrací rid.
     * @param {ReturnType<typeof G.createAccount>} acct @param {typeof flow.repos} repos @param {number} my
     */
    async function preselect(acct, repos, my) {
      if (cfg) {
        const cur = repos.find((r) => r.rid === /** @type {GhConfig} */ (cfg).rid);
        if (cur) return cur.rid;
      }
      const named = repos.find((r) => r.repo.toLowerCase() === NEW_REPO);
      if (named) return named.rid;
      if (repos.length <= DIR_PROBE_MAX) {
        const has = new Array(repos.length).fill(false);
        let next = 0;
        const worker = async () => {
          while (next < repos.length && my === flowGen) {
            const i = next++;
            has[i] = await acct.hasDir(repos[i].owner, repos[i].repo, G.DEFAULT_DIR);
          }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        const withDir = repos.find((_, i) => has[i]);
        if (withDir) return withDir.rid;
      }
      return (repos.find((r) => r.private) || repos[0]).rid;
    }

    /**
     * Přihlášení ke stejnému repu jako dosud (Přihlásit znovu po vypršení, token → přihlášení, UX 7.2
     * a 4.1): záznamy platí dál, jen se odešlou čekající změny, bez výsledku s počty.
     * @param {typeof flow.repos[number]} r @param {number} my
     */
    async function keepSame(r, my) {
      const c = /** @type {GhConfig} */ (cfg);
      const wasPat = c.via === 'pat';
      /** @type {GhConfig} */
      const next = { ...c, via: 'app', inst: r.inst, nr: flow.repos.length };
      try {
        commitLogin(() => G.writeConfig(storage, next));
      } catch {
        if (pendingApp) {
          // Plné úložiště při přechodu z tokenu: vlastní token zůstává (nikdy pat s tokenem aplikace).
          pendingApp = null;
          resetFlow();
          changed();
          deps.toast('Úložiště prohlížeče je plné, přihlášení se nepodařilo uložit. Zůstává vlastní token.');
          return;
        }
        /* plné úložiště: platí v paměti */
      }
      cfg = next;
      last = null;
      rebuild();
      resetFlow();
      changed();
      const open = dialogOpen();
      const out = await syncNow({ quiet: true });
      if (my !== flowGen) return;
      const bad = out && out.res.error ? runError(out.res.error.code, /** @type {GhConfig} */ (cfg)) : null;
      if (bad && bad.warn) toastError(bad);
      else deps.toast(wasPat ? 'Přihlášeno přes GitHub. Vlastní token je zapomenutý – na GitHubu ho můžeš zrušit.' : 'Znovu přihlášeno. Změny jsou uložené v GitHubu.');
      if (!open) changed();
    }

    /**
     * Vybrané repo (1 repo samo, nebo Pokračovat ve výběru): ověření (veřejné = mezikrok, právo zápisu,
     * README), uložení připojení, první synchronizace a výsledek (UX 3.5).
     * @param {typeof flow.repos[number]} r @param {boolean} publicOk @param {number} [my]
     */
    async function choose(r, publicOk, my = flowGen) {
      flow.choice = r.rid;
      flow.err = '';
      setPhase('checking');
      const gh = G.createGitHub({ fetch: deps.fetch, auth: flowAuth(), owner: r.owner, repo: r.repo, dir: G.DEFAULT_DIR, now });
      let info;
      try {
        info = await gh.inspect();
        if (my !== flowGen) return;
        if (!info.private && !publicOk) {
          setPhase('public');
          return;
        }
        await gh.check(info);
      } catch (e) {
        if (my !== flowGen) return;
        const code = e instanceof LC.sync.SyncError ? e.code : 'gh-server';
        const err = code === 'gh-offline' ? runError('gh-offline', { ...r, branch: '' }) : runError(code, { ...r, branch: '', via: 'app' });
        flow.err = err.title + (err.text ? ' ' + err.text : '');
        setPhase(flow.repos.length > 1 || flow.change ? 'pick' : 'norepo');
        return;
      }
      if (my !== flowGen) return;
      const same = !!(cfg && cfg.rid === info.rid && !cfg.branch && cfg.dir === G.DEFAULT_DIR);
      try {
        /** @type {GhConfig} */
        const next = {
          p: 'github', owner: r.owner, repo: r.repo, branch: '', dir: G.DEFAULT_DIR, rid: info.rid,
          etag: same && cfg ? cfg.etag : null, at: same && cfg ? cfg.at : 0, via: 'app', txt: same && cfg && cfg.txt ? 1 : 0, inst: r.inst, nr: flow.repos.length,
        };
        cfg = next;
        commitLogin(() => G.writeConfig(storage, next));
      } catch {
        flow.err = 'Úložiště prohlížeče je plné, připojení se nepodařilo uložit.';
        cfg = G.readConfig(storage);
        setPhase('pick');
        return;
      }
      last = null;
      rebuild();
      setPhase('syncing');
      const out = await syncNow({ quiet: true });
      if (my !== flowGen) return;
      if (!cfg || !out) {
        resetFlow();
        changed();
        return;
      }
      flow.result = out;
      if (!dialogOpen()) {
        // Dialog mezitím zavřený: výsledek jako lišta (UX 3.2).
        resetFlow();
        changed();
        deps.toast(out.res.error ? 'Přihlášeno k GitHubu. ' + runError(out.res.error.code, cfg).title : 'Přihlášeno k GitHubu. Písně se ukládají do ' + repoName(cfg) + '.');
        return;
      }
      setPhase('result');
    }

    /** Změnit repo (UX 5.5): výběr z rep, ke kterým má lyricon přístup. */
    function changeRepo() {
      if (!login) return;
      deps.openDialog('login');
      void afterToken(true);
    }

    /** Zrušit výběr repa / odhlásit rozpracované přihlášení (UX 3.3: přihlášení se zahodí). */
    function dropLogin() {
      flowGen++;
      // Přechod z vlastního tokenu zrušen: token zůstává beze změny („Připojeno vlastním tokenem“).
      pendingApp = null;
      resetFlow();
      if (cfg) {
        changed();
        return;
      }
      LC.auth.forget(storage);
      if (session) LC.auth.forgetLogin(session);
      changed();
    }

    // ---------- Přihlášení ke Google Disku (UX Google Disk kap. 1, 2, 4) ----------

    function resetG() {
      Object.assign(gflow, { phase: 'idle', slow: false, result: null });
    }

    /** @param {'idle' | 'finishing' | 'finding' | 'syncing' | 'result'} phase */
    function setG(phase) {
      gflow.phase = phase;
      changed();
    }

    /**
     * Přihlásit přes Google (i Přihlásit znovu): rozepsaná píseň se uloží, pak ve stejné kartě na
     * accounts.google.com (state + PKCE v sessionStorage).
     */
    async function startGoogle() {
      if (!glogin || !session || !deps.assign || gstarting || cfg) return;
      if (!deps.online()) return;
      gstarting = true;
      gredirecting = true;
      gflow.notice = '';
      changed();
      try {
        await deps.flush();
        const url = await LC.gauth.begin({ session, config: glogin, origin, back: deps.getHref() });
        deps.assign(url);
        // Kdyby se stránka neodnesla (Zpět z Googlu z bfcache), tlačítko zase ožije.
        setTimer(() => {
          gredirecting = false;
          changed();
        }, 3000);
      } catch {
        gredirecting = false;
        gflow.notice = 'failed';
        changed();
      } finally {
        gstarting = false;
      }
    }

    /**
     * Návrat z Googlu: výměna kódu (Dokončuji přihlášení…), uložení přihlášení, složka (Hledám písně
     * na Disku…), první synchronizace a výsledek. Zrušení na Googlu = věta bez ⚠ v úvodním pohledu.
     * @param {NonNullable<ReturnType<typeof LC.gauth.parseReturn>>} ret
     */
    async function resumeGoogle(ret) {
      if (!glogin || !session) return;
      if (!LC.gauth.readLogin(session)) return;
      // Připojený GitHub: jedno aktivní úložiště, kód se zahodí.
      if (cfg) {
        LC.gauth.forgetLogin(session);
        return;
      }
      const my = ++gflowGen;
      resetG();
      gflow.notice = '';
      gflow.phase = 'finishing';
      deps.openDialog('glogin');
      const slow = setTimer(() => {
        if (my === gflowGen && gflow.phase === 'finishing') {
          gflow.slow = true;
          changed();
        }
      }, LOGIN_SLOW_MS);
      /** @type {Awaited<ReturnType<typeof LC.gauth.finish>>} */
      let rec;
      try {
        rec = await LC.gauth.finish({ session, config: glogin, origin, ret, fetch: deps.fetch, now });
      } catch (e) {
        clearTimer(slow);
        if (my !== gflowGen) return;
        const code = e instanceof LC.sync.SyncError ? e.code : 'gh-login-failed';
        resetG();
        gflow.notice = code === 'gh-login-denied' ? 'denied' : code === 'gd-scope' ? 'scope' : code === 'gh-auth-server' ? 'server' : code === 'gh-offline' ? 'offline' : 'failed';
        changed();
        return;
      }
      clearTimer(slow);
      if (my !== gflowGen) return;
      try {
        LC.gauth.save(storage, rec);
      } catch {
        resetG();
        gflow.notice = 'failed';
        changed();
        return;
      }
      await connectDrive(my);
    }

    /**
     * Po přihlášení: složka Lyricon (najít nejstarší, nebo založit; při Přihlásit znovu ověřit
     * uloženou), uložení připojení a první synchronizace. Stejná složka jako dosud = jen dorovnat.
     * @param {number} my
     */
    async function connectDrive(my) {
      setG('finding');
      const relogin = !!dcfg;
      const drive = D.createDrive({ fetch: deps.fetch, auth: gAuthFor(), fid: dcfg ? dcfg.fid : null, now });
      /** @type {string} */
      let fid;
      try {
        if (relogin) {
          await drive.prepare();
          fid = /** @type {string} */ (drive.folder());
        } else fid = (await drive.locate()).fid;
      } catch (e) {
        if (my !== gflowGen) return;
        const code = e instanceof LC.sync.SyncError ? e.code : 'gh-server';
        resetG();
        gflow.notice = code === 'gh-offline' ? 'offline' : code === 'gd-scope' ? 'scope' : code === 'gh-auth' || code === 'gh-login-expired' ? 'failed' : 'server';
        // Nepřipojeno: přihlášení bez složky nemá smysl, zahodit (Přihlásit znovu nechá vypršelé).
        if (!relogin) LC.gauth.forget(storage);
        changed();
        return;
      }
      if (my !== gflowGen) return;
      const same = !!(dcfg && dcfg.fid === fid);
      try {
        /** @type {NonNullable<typeof dcfg>} */
        const next = { p: 'gdrive', fid, at: same && dcfg ? dcfg.at : 0 };
        D.writeConfig(storage, next);
        dcfg = next;
      } catch {
        resetG();
        gflow.notice = 'failed';
        if (!relogin) LC.gauth.forget(storage);
        changed();
        return;
      }
      last = null;
      rebuild();
      if (relogin && same) {
        // Přihlásit znovu po vypršení: záznamy platí dál, jen se odešlou čekající změny.
        resetG();
        changed();
        const open = dialogOpen();
        const out = await syncNow({ quiet: true });
        if (my !== gflowGen) return;
        const bad = out && out.res.error ? driveError(out.res.error.code) : null;
        if (bad && bad.warn) toastError(bad);
        else deps.toast('Znovu přihlášeno. Změny jsou uložené na Google Disku.');
        if (!open) changed();
        return;
      }
      setG('syncing');
      const out = await syncNow({ quiet: true });
      if (my !== gflowGen) return;
      if (!dcfg || !out) {
        resetG();
        changed();
        return;
      }
      gflow.result = out;
      if (!dialogOpen()) {
        // Dialog mezitím zavřený: výsledek jako lišta.
        resetG();
        changed();
        deps.toast(out.res.error ? 'Přihlášeno ke Google Disku. ' + driveError(out.res.error.code).title : 'Přihlášeno ke Google Disku. Písně se ukládají do složky Lyricon.');
        return;
      }
      setG('result');
    }

    /** @type {Set<() => void>} */
    const watchers = new Set();

    /**
     * Sekce GitHub v dialogu Úložiště a záloha. `dlg` = dialog (nadpis a přepnutí do formuláře,
     * kdy ostatní sekce zmizí, UX v1.0 3.1). @param {HTMLDialogElement} dlg @param {string} [start]
     */
    function section(dlg, start) {
      const { h, brandIcon } = LC.dom;
      /** Nadpis sekce s logem služby (UX ikon úložišť kap. 1, 3). @param {string} text @param {'drive' | 'github'} svc */
      const svcHead = (text, svc) => h('h3', { className: 'svc-head' }, [brandIcon(svc, 16), h('span', { text })]);
      const sec = h('section', { className: 'gh-section' });
      const title = /** @type {HTMLElement} */ (dlg.querySelector('h2'));
      // Přihlášený přes GitHub App bez vybraného repa (třeba po obnovení stránky): zase výběr repa.
      if (login && flow.phase === 'idle' && loggedInNoRepo()) void afterToken(false);
      /** @type {string} */
      let view = start === 'token' && cfg ? 'form' : start === 'glogin' || gflow.phase !== 'idle' ? 'glogin'
        : start === 'login' || flow.phase !== 'idle' ? 'login' : conn() ? 'connected' : 'start';
      /** Fáze přihlašování ke Googlu, kterou pohled glogin naposledy vykreslil. */
      let gPainted = '';
      /** Fáze toku, kterou pohled login naposledy vykreslil (výběr repa se nepřekresluje pod rukama). */
      let paintedPhase = '';
      /** Hledání ve výběru repa (UX 3.3, nad 8 repy). */
      let search = '';
      /** Pokročilé: vlastní token rozbalené (služba přihlášení nejde, UX 3.6). */
      let patOpen = false;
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
      /** Neodeslané změny knihoven kapel (dialog odhlášení, UX kapela-repo 8). @type {{ name: string, n: number }[]} */
      let bandPending = [];
      /** Dialog odhlášení: neodeslané změny už jsou spočítané (do té doby se nepotvrzuje). */
      let pendingReady = false;
      /** Otevření dialogu odhlášení (výpočet z dřívějšího otevření ho neoznačí za spočítaný). */
      let disconnectGen = 0;

      const watch = () => {
        if (!sec.isConnected) {
          watchers.delete(watch);
          return;
        }
        // Průběh první synchronizace (8 z 40) jen přepíše text.
        if (view === 'syncing' || (view === 'login' && flow.phase === 'syncing' && paintedPhase === 'syncing')) {
          const busyEl = sec.querySelector('.gh-busy');
          if (busyEl) busyEl.textContent = loadingText();
          return;
        }
        if (view === 'glogin' && gflow.phase === 'syncing' && gPainted === 'syncing') {
          const busyEl = sec.querySelector('.gh-busy');
          if (busyEl) busyEl.textContent = gLoadingText();
          return;
        }
        // Přihlašování ke Googlu: pohled glogin sleduje fázi toku.
        if (view === 'glogin') {
          if (gflow.phase === 'idle') {
            view = conn() ? 'connected' : 'start';
            paint(true);
            return;
          }
          if (gflow.phase === gPainted && gflow.phase !== 'finishing') return;
          paint(gflow.phase !== gPainted);
          return;
        }
        if (gflow.phase !== 'idle' && (view === 'start' || view === 'connected')) {
          view = 'glogin';
          paint(true);
          return;
        }
        // Rozepsaný formulář se nepřekresluje (fokus a kurzor by se ztratily).
        if (view === 'form' || view === 'confirm') return;
        // Přihlašování přes GitHub App: pohled login sleduje fázi toku.
        if (view === 'login') {
          if (flow.phase === 'idle') {
            view = conn() ? 'connected' : 'start';
            paint(true);
            return;
          }
          if (flow.phase === paintedPhase && flow.phase !== 'finishing') return;
          const focus = flow.phase !== paintedPhase;
          paint(focus);
          return;
        }
        if (flow.phase !== 'idle' && (view === 'start' || view === 'connected' || view === 'create')) {
          view = 'login';
          paint(true);
          return;
        }
        // Odpojeno / připojeno (i v jiné kartě).
        if (!conn() && (view === 'connected' || view === 'disconnect' || view === 'result')) view = 'start';
        else if (conn() && view === 'start') view = 'connected';
        paint();
      };
      watchers.add(watch);

      /** @param {string} v @param {string} [m] */
      function go(v, m) {
        if (v !== 'disconnect') delSongs = false;
        else if (view !== 'disconnect') {
          pendingReady = false;
          disconnectGen++;
        }
        view = v;
        if (m) mode = m;
        formErr = null;
        paint(true);
      }

      function sub() {
        return view === 'form' || view === 'confirm' || view === 'disconnect' || view === 'result' || view === 'create' ||
          (view === 'login' && flow.phase !== 'idle') || (view === 'glogin' && gflow.phase !== 'idle');
      }

      /**
       * Tlačítko Přihlásit přes GitHub (UX 3.1, 10). Vedle Google Disku obyčejné (jediné hlavní je
       * Přihlásit přes Google, UX Google Disk kap. 1). @param {string} [cls] @param {boolean} [primary]
       */
      function loginButton(cls, primary = true) {
        const off = !deps.online();
        return h('button', {
          type: 'button', className: (primary ? 'primary ' : '') + 'gh-login' + (cls ? ' ' + cls : ''),
          'aria-label': redirecting ? 'Přesměrovávám na GitHub' : 'Přihlásit přes GitHub – přejde na stránku GitHubu',
          disabled: off || redirecting, onclick: () => void startLogin(),
        }, [brandIcon('github', 20), h('span', { text: redirecting ? 'Přesměrovávám na GitHub…' : 'Přihlásit přes GitHub' })]);
      }

      /** Rozbalovací Co lyricon na GitHubu smí? (T1–T4, jak přístup zrušit; UX 2.2). */
      function trust() {
        return h('details', { className: 'gh-trust' }, [
          h('summary', { text: 'Co Lyricon na GitHubu smí?' }),
          h('p', { text: T1 }), h('p', { text: T2 }), h('p', { text: T3 }), h('p', { text: T4 }),
          h('p', {}, [h('strong', { text: 'Jak přístup zrušit: ' }), document.createTextNode('na GitHubu ' + uninstallPath() + '. '), ext(INSTALLATIONS_URL, 'Otevřít na GitHubu')]),
          h('p', { className: 'muted' }, [ext(PRIVACY_URL, 'Zásady ochrany soukromí')]),
        ]);
      }

      /**
       * Tlačítko Přihlásit přes Google (naše tlačítko v našem stylu, UX Google Disk kap. 1, 6). Ikona je G
       * Googlu, ne logo Disku: pravidla Sign in with Google (UX ikon úložišť 2.1).
       */
      function googleButton() {
        const off = !deps.online();
        return h('button', {
          type: 'button', className: 'primary gd-login',
          'aria-label': gredirecting ? 'Přesměrovávám na Google' : 'Přihlásit přes Google – přejde na stránku Googlu',
          disabled: off || gredirecting, onclick: () => void startGoogle(),
        }, [brandIcon('google', 20), h('span', { text: gredirecting ? 'Přesměrovávám na Google…' : 'Přihlásit přes Google' })]);
      }

      /** Rozbalovací Co Lyricon na Google Disku smí? (G_T1–G_T4, jak přístup zrušit; UX Google Disk kap. 3). */
      function gtrust() {
        return h('details', { className: 'gh-trust gd-trust' }, [
          h('summary', { text: 'Co Lyricon na Google Disku smí?' }),
          h('p', { text: G_T1 }), h('p', { text: G_T2 }), h('p', { text: G_T3 }), h('p', { text: G_T4 }),
          h('p', {}, [document.createTextNode('Přístup kdykoli zrušíš ve svém účtu Google v části Aplikace a služby třetích stran. '), ext(GOOGLE_CONNECTIONS_URL, 'Otevřít účet Google')]),
          h('p', { className: 'muted' }, [ext(PRIVACY_URL, 'Zásady ochrany soukromí')]),
        ]);
      }

      /** Hláška v úvodním pohledu po nepovedeném přihlášení ke Googlu (UX Google Disk kap. 2, 4). */
      function googleNotice() {
        const n = gflow.notice;
        if (!n) return null;
        // Zrušení na Googlu není chyba: věta bez rámečku a bez ⚠.
        if (n === 'denied') return h('p', { className: 'muted gd-notice', role: 'status', text: 'Přihlášení se nepodařilo dokončit. Zkus to znovu.' });
        const text = n === 'scope' ? 'Lyricon nedostal přístup k souborům na Disku. Přihlas se znovu a přístup povol.'
          : n === 'server' ? 'Přihlášení teď nejde dokončit. Zkus to za chvíli.'
            : n === 'offline' ? 'Jsi offline. Přihlásit půjde po připojení k internetu.' : 'Přihlášení se nepodařilo dokončit. Zkus to znovu.';
        return h('div', { className: 'gh-problem gd-notice', role: 'alert' }, [h('p', { text })]);
      }

      /** Sekce Uložit na Google Disk v nepřipojeném stavu (UX Google Disk kap. 1), nebo null. */
      function driveStart() {
        if (!gconf) return null;
        const head = svcHead('Uložit na Google Disk', 'drive');
        if (!glogin) {
          // file:// oficiální verze: jen věta, bez tlačítka. Vlastní instalace jinde: Disk se nenabízí.
          if (deps.protocol !== 'file:') return null;
          const host = gconf.origins[0] ? String(gconf.origins[0]).replace(/^https?:\/\//, '') : '';
          return h('div', { className: 'gd-block' }, [head, h('p', { className: 'muted gd-file-note', text: 'Přihlášení přes Google funguje jen na webu ' + host + '.' })]);
        }
        const off = !deps.online();
        return h('div', { className: 'gd-block' }, [
          head,
          h('p', { text: 'Písně se budou ukládat do složky Lyricon na tvém Google Disku. Budeš je mít na všech zařízeních.' }),
          googleNotice(),
          googleButton(),
          off ? h('p', { className: 'muted gd-offline-note', text: 'Jsi offline. Přihlásit půjde po připojení k internetu.' }) : null,
          h('p', { className: 'muted gd-trust-short' }, [document.createTextNode(SHORT_G1), h('br'), document.createTextNode(SHORT_G2)]),
          gtrust(),
        ]);
      }

      /** Přihlašování ke Googlu podle fáze (UX Google Disk kap. 1 Připojuje se, kap. 2 bod 4). */
      function driveLoginView() {
        const ph = gflow.phase;
        if (ph === 'finishing') {
          return [
            h('p', { className: 'gh-busy gh-spin', role: 'status', text: 'Dokončuji přihlášení…' }),
            gflow.slow ? h('p', { className: 'muted' }, [document.createTextNode('Trvá to déle než obvykle… '), h('button', { type: 'button', className: 'gh-retry', text: 'Zkusit znovu', onclick: () => void startGoogle() })]) : null,
          ];
        }
        if (ph === 'finding') return [h('p', { className: 'gh-busy gh-spin', role: 'status', text: 'Hledám písně na Disku…' })];
        if (ph === 'syncing') return [h('p', { className: 'gh-busy gh-spin', role: 'status', text: gLoadingText() })];
        if (ph !== 'result') return [];
        const r = gflow.result;
        const err = r && r.res.error ? driveError(r.res.error.code, { retryAt: r.res.error.retryAt }) : null;
        return [
          h('p', { className: 'gh-ok', text: '✓ Písně se ukládají do složky Lyricon na tvém Google Disku.' }),
          ...(r ? resultLines(r.res, r.before, 'gdrive') : []).map((t) => h('p', { className: 'gh-line', text: t })),
          err ? errorBox(err) : null,
          h('p', { className: 'muted', text: 'Na dalším zařízení otevři Lyricon a zvol ☁ Úložiště a záloha → Přihlásit přes Google.' }),
          h('div', { className: 'gh-actions' }, [h('button', { type: 'button', className: 'primary gh-done gd-done', text: 'Hotovo', onclick: () => {
            // Trvalé úložiště až z klepnutí na Hotovo (návrat z Googlu není akce uživatele).
            deps.requestPersist();
            resetG();
            view = 'connected';
            dlg.close();
            changed();
          } })]),
        ];
      }

      /** Připojený Google Disk (UX Google Disk kap. 1 Připojeno). @param {NonNullable<typeof dcfg>} c */
      function driveConnected(c) {
        return [
          svcHead('Google Disk', 'drive'),
          h('p', { className: 'gd-who', text: 'Přihlášeno přes Google' }),
          h('p', { className: 'gd-where', text: 'Písně jsou ve složce Lyricon na tvém Disku.' }),
          h('div', { className: 'gh-row gd-row' }, [
            ext(D.folderUrl(c.fid), 'Otevřít na Google Disku', 'gd-web'),
            h('button', { type: 'button', className: 'gh-disconnect gd-disconnect', text: 'Odhlásit z Google Disku', disabled: syncVisible, title: syncVisible ? 'Počkej, až synchronizace doběhne' : '', onclick: () => go('disconnect') }),
          ]),
          h('p', { className: 'muted gd-switch-note', text: 'Chceš místo Google Disku GitHub? Odhlas se – písně v zařízení zůstanou.' }),
          gtrust(),
        ];
      }

      /** Odkaz Vytvořit repo ↗ (nová karta s předvyplněným repem a zároveň dvoukrokový návod, UX 3.4). */
      function createLink() {
        const a = ext(NEW_REPO_URL, 'Vytvořit repo', 'gh-create');
        a.addEventListener('click', () => go('create'));
        return a;
      }

      /** Hláška v úvodním pohledu po nepovedeném přihlášení (UX 3.3, 3.6). */
      function loginNotice() {
        const n = flow.notice;
        if (!n) return null;
        if (n === 'other') return h('p', { className: 'muted gh-notice', text: 'Odhlas se i na github.com a zkus to znovu.' });
        const text = n === 'server' ? 'Přihlášení přes GitHub teď nefunguje. Zkus to za chvíli, nebo připoj GitHub vlastním tokenem (Pokročilé).'
          : n === 'offline' ? 'Jsi offline. Přihlásit půjde po připojení k internetu.' : 'Přihlášení se nepodařilo dokončit. Zkus to znovu.';
        return h('div', { className: 'gh-problem gh-notice', role: 'alert' }, [
          h('p', { text }),
          n === 'server' ? h('div', { className: 'gh-row' }, [h('button', { type: 'button', className: 'gh-retry', text: 'Zkusit znovu', disabled: !deps.online(), onclick: () => void startLogin() })]) : null,
        ]);
      }

      /** Dvoukrokový Vytvořit repo (UX 3.4). */
      function createView() {
        return [
          h('ol', { className: 'gh-steps' }, [
            h('li', {}, [
              h('h4', { text: 'Vytvoř soukromé repo na GitHubu' }),
              h('p', { text: 'Otevře se v nové kartě s vyplněným názvem ' + NEW_REPO + ' a volbou Private. Stačí kliknout na Create repository.' }),
              ext(NEW_REPO_URL, 'Otevřít GitHub', 'gh-open-new'),
            ]),
            h('li', {}, [
              h('h4', { text: 'Vrať se sem a povol Lyricon přístup k novému repu' }),
              h('p', { text: 'Na GitHubu vyber Only select repositories → ' + NEW_REPO + '.' }),
              loginButton(),
            ]),
          ]),
          h('p', { className: 'muted' }, [document.createTextNode('Nemáš účet na GitHubu? Založ si ho zdarma na '), ext('https://github.com/signup', 'github.com/signup')]),
        ];
      }

      /** Přihlašování (UX 3.2–3.5) podle fáze toku. */
      function loginView() {
        const ph = flow.phase;
        if (ph === 'finishing' || ph === 'listing' || ph === 'checking') {
          return [
            h('p', { className: 'gh-busy gh-spin', role: 'status', text: 'Dokončuji přihlášení k GitHubu…' }),
            flow.slow ? h('p', { className: 'muted' }, [document.createTextNode('Trvá to déle než obvykle… '), h('button', { type: 'button', className: 'gh-retry', text: 'Zkusit znovu', onclick: () => void startLogin() })]) : null,
          ];
        }
        if (ph === 'syncing') return [h('p', { className: 'gh-busy gh-spin', role: 'status', text: loadingText() })];
        if (ph === 'norepo') {
          return [
            flow.err ? h('p', { className: 'gh-error', role: 'alert', text: flow.err }) : null,
            h('p', {}, [h('strong', { text: 'Lyricon zatím nemá přístup k žádnému repu.' })]),
            h('div', { className: 'gh-row' }, [h('button', { type: 'button', className: 'primary gh-install', text: 'Vybrat repo na GitHubu', onclick: () => {
              if (deps.assign && login) deps.assign(LC.auth.installUrl(login));
            } })]),
            h('p', {}, [document.createTextNode('Nemáš repo? '), createLink()]),
            h('p', { className: 'muted', text: 'Repo v organizaci musí povolit její správce.' }),
            h('p', { className: 'muted' }, [h('button', { type: 'button', className: 'linklike gh-drop', text: 'Odhlásit', onclick: () => dropLogin() })]),
          ];
        }
        const r = flow.repos.find((x) => x.rid === flow.choice) || flow.repos[0];
        if (ph === 'public' && r) {
          return [
            h('p', {}, [h('strong', { text: 'Repo „' + r.owner + '/' + r.repo + '“ je veřejné.' })]),
            h('p', { text: 'Tvoje písně, varianty i poznámky uvidí kdokoli na internetu. Doporučujeme repo přepnout na soukromé (na GitHubu: Settings → Danger Zone → Change visibility).' }),
            h('div', { className: 'gh-actions' }, [
              h('button', { type: 'button', text: 'Zpět', onclick: () => {
                if (flow.repos.length > 1 || flow.change) setPhase('pick');
                else dropLogin();
              } }),
              h('button', { type: 'button', className: 'primary gh-confirm', text: 'Přesto použít', onclick: () => void choose(r, true) }),
            ]),
          ];
        }
        if (ph === 'pick') return pickView();
        if (ph === 'result') return loginResult();
        return [];
      }

      /** Výběr repa (UX 3.3). */
      function pickView() {
        const n = flow.repos.length;
        const access = login ? ext(LC.auth.installUrl(login), 'Upravit přístup na GitHubu', 'gh-access') : null;
        const shown = search ? flow.repos.filter((r) => (r.owner + '/' + r.repo).toLowerCase().includes(search.toLowerCase())) : flow.repos;
        const list = h('div', { className: 'gh-repos' }, shown.map((r) => h('label', { className: 'gh-repo-opt' }, [
          h('input', { type: 'radio', name: 'gh-repo-pick', value: String(r.rid), checked: r.rid === flow.choice, onchange: () => (flow.choice = r.rid) }),
          h('span', { className: 'gh-repo-name', text: ' ' + r.owner + '/' + r.repo }),
          h('span', { className: 'gh-repo-vis muted', text: r.private ? ' soukromé' : ' veřejné' }),
        ])));
        return [
          h('p', { text: (flow.user ? 'Přihlášeno jako @' + flow.user + '. ' : '') + 'Lyricon má přístup ' + (n === 1 ? 'k 1 repu' : 'ke ' + count(n, ['repu', 'repům', 'repům'])) + ', písně se budou ukládat do jednoho.' }),
          flow.all ? h('div', { className: 'gh-problem gh-all' }, [h('p', { text: 'Lyricon má přístup ke všem tvým repům. Bezpečnější je povolit jen jedno.' }), access ? ext(LC.auth.installUrl(/** @type {any} */ (login)), 'Upravit přístup na GitHubu') : null]) : null,
          flow.err ? h('p', { className: 'gh-error', role: 'alert', text: flow.err }) : null,
          h('fieldset', { className: 'gh-choice gh-pick' }, [
            h('legend', { className: 'sr-only', text: 'Kam ukládat písně?' }),
            n > SEARCH_OVER ? h('div', { className: 'gh-field' }, [
              h('label', { for: 'gh-search', text: 'Hledat repo' }),
              h('input', { id: 'gh-search', className: 'gh-input', type: 'search', value: search, autocomplete: 'off', oninput: (/** @type {Event} */ e) => {
                search = /** @type {HTMLInputElement} */ (e.target).value;
                const fresh = pickView();
                const old = sec.querySelector('.gh-repos');
                const repl = /** @type {HTMLElement} */ (fresh[3]).querySelector('.gh-repos');
                if (old && repl) old.replaceWith(repl);
              } }),
            ]) : null,
            list,
          ]),
          h('p', { className: 'muted', text: 'Stačí, když Lyricon povolíš jen jedno repo.' }),
          access,
          h('div', { className: 'gh-actions' }, [
            h('button', { type: 'button', className: 'gh-cancel', text: 'Zrušit', onclick: () => dropLogin() }),
            h('button', { type: 'button', className: 'primary gh-continue', text: 'Pokračovat', onclick: () => {
              const pick = flow.repos.find((x) => x.rid === flow.choice);
              if (pick) void choose(pick, false);
            } }),
          ]),
        ];
      }

      /** Výsledek po přihlášení a první synchronizaci (UX 3.5). */
      function loginResult() {
        const c = /** @type {GhConfig} */ (cfg);
        const r = flow.result;
        const err = r && r.res.error ? runError(r.res.error.code, c, { retryAt: r.res.error.retryAt }) : null;
        const who = flow.user || LC.auth.user(storage);
        return [
          h('p', { className: 'gh-ok', text: '✓ ' + (who ? 'Přihlášeno jako @' + who + '.' : 'Přihlášeno.') }),
          h('p', { className: 'gh-line', text: 'Písně se ukládají do ' + where(c) + '.' }),
          ...(r ? resultLines(r.res, r.before) : []).map((t) => h('p', { className: 'gh-line', text: t })),
          err ? errorBox(err) : null,
          h('p', { className: 'muted', text: 'Lyricon čte a zapisuje jen do tohoto repa. ' + SHORT_T2 }),
          h('p', { className: 'muted', text: 'Na dalším zařízení otevři Lyricon a zvol ☁ Úložiště a záloha → Přihlásit přes GitHub.' }),
          h('p', { className: 'muted' }, [document.createTextNode('Není to tvůj účet? '), h('button', { type: 'button', className: 'linklike gh-not-me', text: 'Odhlásit', onclick: () => {
            resetFlow();
            flow.notice = 'other';
            void disconnect(false, { quiet: true });
          } })]),
          h('div', { className: 'gh-actions' }, [h('button', { type: 'button', className: 'primary gh-done', text: 'Hotovo', onclick: () => {
            // Trvalé úložiště až z klepnutí na Hotovo (UX 9; návrat z GitHubu není akce uživatele).
            deps.requestPersist();
            resetFlow();
            view = 'connected';
            dlg.close();
            changed();
          } })]),
        ];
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
              h('li', {}, [b('Token name:'), t(' třeba „Lyricon – telefon“ (pro každé zařízení jeden; ztracené zařízení pak zrušíš samostatně).')]),
              h('li', {}, [b('Expiration:'), t(' zvol '), b('Custom'), t(' a datum za rok. Až token vyprší, Lyricon napíše „GitHub token přestal fungovat“. Vytvoř nový a vlož ho přes Vyměnit token.')]),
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
          h('p', {}, [h('span', { 'aria-hidden': 'true', text: '⚠ ' }), h('strong', { text: 'Token je jako klíč ke všemu, k čemu má přístup.' })]),
          h('ul', {}, [
            h('li', { text: 'Uloží se jen v tomto prohlížeči. Nikdy ho neposíláme v odkazu ani v souboru s písní.' }),
            h('li', { text: 'Nepřipojuj GitHub na cizím ani sdíleném počítači.' }),
            h('li', { text: 'Používej token jen pro toto jedno repo (návod ukáže jak).' }),
            deps.protocol === 'file:' ? h('li', { text: 'Lyricon je otevřený ze souboru v počítači: token by mohl přečíst i jiný soubor otevřený v prohlížeči z disku. Bezpečnější je Lyricon na webu.' }) : null,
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
          h('button', { type: 'button', className: 'gh-cancel', text: 'Zrušit', disabled: busy, onclick: () => go(conn() ? 'connected' : 'start') }),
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
          // Chyba je pryč: patička, ukazatel a hint Toto zařízení se překreslí hned, ne až po
          // synchronizaci.
          changed();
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
          if (sec.isConnected) go(conn() ? 'connected' : 'start');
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
          h('p', { className: 'muted', text: 'Na dalším zařízení otevři Lyricon, zvol ☁ Úložiště a záloha → Připojit GitHub a připoj stejné repo (tokenem pro to zařízení).' }),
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
          web: () => (dcfg ? ext(D.folderUrl(dcfg.fid), 'Otevřít na Google Disku') : ext(G.webUrl(/** @type {any} */ (cfg)), 'Otevřít na GitHubu')),
          login: () => (dcfg
            ? h('button', { type: 'button', className: 'primary gh-relogin gd-relogin', text: 'Přihlásit znovu', disabled: !glogin || !deps.online(), onclick: () => void startGoogle() })
            : h('button', { type: 'button', className: 'primary gh-relogin', text: 'Přihlásit znovu', disabled: !login || !deps.online(), onclick: () => void startLogin() })),
          access: () => ext(login ? LC.auth.installUrl(login) : 'https://github.com/settings/installations', 'Upravit přístup na GitHubu'),
          change: () => h('button', { type: 'button', className: 'gh-change', text: 'Změnit repo', disabled: !login, onclick: () => changeRepo() }),
        };
        const actions = err.actions.filter((a) => (a !== 'login' && a !== 'change') || (dcfg ? a === 'login' && !!glogin : !!login));
        return h('div', { className: 'gh-problem' + (err.warn ? '' : ' calm'), role: err.warn ? 'alert' : 'status' }, [
          h('p', {}, [h('strong', { text: (err.warn ? '⚠ ' : '') + err.title }), document.createTextNode(err.text ? ' ' + err.text : '')]),
          actions.length ? h('div', { className: 'gh-row' }, actions.map((a) => acts[a]())) : null,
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
        const any = /** @type {{ at: number }} */ (conn());
        const names = nm();
        const n = deps.songCount();
        const when = any.at ? LC.text.libraryDate(any.at) : '';
        // Stejně jako ukazatel: GitHub neodpovídá a limit prvních 10 min jako offline.
        const err = currentError(true);
        // Přihlášení vypršelo / token nefunguje: bez ✓ a bez Synchronizovat teď, které projít nemůže
        // (rámeček s Přihlásit znovu / Vyměnit token nahrazuje „uloženo“).
        const authBad = authBroken();
        const head = syncVisible ? (progress ? loadingText() : 'Synchronizuji…')
          : pending > 0 ? '☁ ' + count(pending, ['změna ještě není', 'změny ještě nejsou', 'změn ještě není']) + ' ' + names.loc + (when ? ' · synchronizováno ' + when : '')
            : authBad ? (when ? '☁ Naposledy uloženo ' + names.loc + ' ' + when : '☁ Zatím nesynchronizováno')
              : when ? '☁✓ Uloženo ' + names.loc + ' ' + when + ' · ' + songs(n) : '☁ Zatím nesynchronizováno';
        const broken = last && !last.error && last.broken.length ? brokenText(last.broken, kindNow()) : '';
        return [
          h('div', { className: 'gh-state' }, [
            h('p', { className: 'gh-when', text: head }),
            h('button', {
              type: 'button', className: 'gh-sync', text: syncVisible ? 'Synchronizuji…' : 'Synchronizovat teď',
              disabled: syncVisible || !deps.online() || authBad,
              title: !deps.online() ? 'Jsi offline' : authBad ? (dcfg || c.via === 'app' ? 'Nejdřív se přihlas znovu' : 'Nejdřív vyměň token') : '',
              onclick: () => void syncNow(),
            }),
          ]),
          err ? errorBox(err) : null,
          broken ? errorBox({ ...brokenParts(/** @type {SyncResult} */ (last).broken, kindNow()), actions: ['web'], warn: true }) : null,
          ...(dcfg ? driveConnected(dcfg) : githubConnected(c)),
        ];
      }

      /** GitHub v připojeném stavu (vlastní token nebo GitHub App). @param {GhConfig} c */
      function githubConnected(c) {
        return [
          svcHead('GitHub', 'github'),
          ...(c.via === 'app' ? appConnected(c) : [
          h('p', { text: 'Připojeno vlastním tokenem' }),
          h('p', { className: 'gh-repo', text: 'Repo: ' + repoName(c) + ' · ' + (c.dir ? 'složka ' + c.dir : 'kořen repa') + (c.branch ? ' · větev ' + c.branch : '') + (c.txt ? ' · i čitelný TXT' : '') }),
          // Přihlášení přes GitHub místo tokenu (UX 4.1).
          login ? h('p', { className: 'muted gh-pat-switch' }, [document.createTextNode('Připojeno vlastním tokenem. '), h('button', { type: 'button', className: 'linklike gh-switch', text: 'Přihlásit přes GitHub místo tokenu', disabled: !deps.online(), onclick: () => void startLogin() })]) : null,
          h('div', { className: 'gh-row' }, [
            ext(G.webUrl(c), 'Otevřít na GitHubu', 'gh-web'),
            h('button', { type: 'button', className: 'gh-token', text: 'Vyměnit token', onclick: () => go('form', 'token') }),
            // Během synchronizace se neodpojuje (UX v1.0 6.1; odpojení by jinak čekalo na průchod).
            h('button', { type: 'button', className: 'gh-disconnect', text: 'Odpojit a zapomenout token', disabled: syncVisible, title: syncVisible ? 'Počkej, až synchronizace doběhne' : '', onclick: () => go('disconnect') }),
          ]),
          ]),
          // Jedno aktivní úložiště (UX Google Disk kap. 1): přepnutí = odhlásit a přihlásit.
          glogin ? h('p', { className: 'muted gd-switch-note', text: 'Chceš místo GitHubu Google Disk? Odhlas se – písně v zařízení zůstanou.' }) : null,
        ];
      }

      /** Připojeno přes GitHub App (UX 5.5). @param {GhConfig} c */
      function appConnected(c) {
        const who = LC.auth.user(storage);
        const many = (c.nr || 0) > 1;
        return [
          h('p', { className: 'gh-who', text: who ? 'Přihlášeno jako @' + who : 'Přihlášeno přes GitHub' }),
          h('p', { className: 'gh-repo', text: 'Repo: ' + repoName(c) + ' · ' + (c.dir ? 'složka ' + c.dir : 'kořen repa') + (c.txt ? ' · i čitelný TXT' : '') }),
          h('div', { className: 'gh-row' }, [
            ext(G.webUrl(c), 'Otevřít na GitHubu', 'gh-web'),
            many && login ? h('button', { type: 'button', className: 'gh-change', text: 'Změnit repo', disabled: syncVisible || !deps.online(), onclick: () => changeRepo() })
              : login ? ext(LC.auth.installUrl(login), 'Upravit přístup na GitHubu', 'gh-access') : null,
            h('button', { type: 'button', className: 'gh-disconnect', text: 'Odhlásit z GitHubu', disabled: syncVisible, title: syncVisible ? 'Počkej, až synchronizace doběhne' : '', onclick: () => go('disconnect') }),
          ]),
          trust(),
        ];
      }

      function disconnectView() {
        const drive = !!dcfg;
        const app = drive || (!!cfg && cfg.via === 'app');
        const verb = app ? 'Odhlásit' : 'Odpojit';
        // Knihovny kapel na GitHubu (UX kapela-repo 8): zůstanou s místní kopií; se smazáním písní
        // zmizí i jejich místní kopie a neodeslané změny se ztratí.
        // U Disku jde o knihovny kapel na GitHubu: přihlášení k němu zůstane, se smazáním písní ne.
        const bandNames = deps.bands ? deps.bands().names : [];
        const listNames = (/** @type {string[]} */ xs) => xs.join(', ');
        const one = bandNames.length === 1;
        // Přihlášení ke GitHubu jen u GitHub App; vlastní token se se smazáním písní zapomene, bez přihlášení nic.
        const ghVia = drive ? LC.auth.via(storage) : null;
        const ghApp = ghVia === 'app';
        const ghOut = ghApp ? ', a odhlásit i z GitHubu' : ghVia === 'pat' ? ', a zapomenout token GitHubu' : '';
        const lostN = (pending > 0 ? pending : 0) + bandPending.reduce((k, b) => k + b.n, 0);
        const bandLost = bandPending.some((b) => b.n > 0);
        const lostLoc = drive && bandLost ? (pending > 0 ? 'na Google Disku ani v GitHubu' : 'v GitHubu') : nm().loc;
        const lostWhere = [...(pending > 0 ? ['Moje písně'] : []), ...bandPending.filter((b) => b.n > 0).map((b) => b.name)];
        const label = (/** @type {boolean} */ del) => (del ? (bandNames.length && lostN > 0 ? verb + ' a zahodit změny' : verb + ' a smazat') : verb);
        // Dokud se neodeslané změny nespočítají, nepotvrzuje se: rychlé Smazat by je zahodilo bez rámečku.
        const btn = h('button', {
          type: 'button', className: 'primary gh-do-disconnect' + (delSongs ? ' danger' : ''), text: label(delSongs),
          disabled: syncVisible, title: syncVisible ? 'Počkej, až synchronizace doběhne' : '', 'aria-disabled': pendingReady ? null : 'true',
          onclick: async () => {
            if (syncVisible || !pendingReady || leaving) return;
            const del = delSongs;
            // Se smazáním písní disconnect počet ověří znovu; přibyly-li mezitím změny, dialog zůstane a ukáže je.
            const done = await disconnect(del, { seen: lostN, start: () => go('start') });
            if (done || view !== 'disconnect' || !sec.isConnected) return;
            await refreshPending();
            const b = /** @type {HTMLElement | null} */ (sec.querySelector('.gh-lost p, .gh-problem p'));
            if (b) {
              b.tabIndex = -1;
              b.focus();
            }
          },
        });
        /** @param {boolean} v */
        const pick = (v) => {
          delSongs = v;
          if (bandNames.length) {
            paint();
            const r = /** @type {HTMLElement | null} */ (sec.querySelector('input[name="gh-keep"][value="' + (v ? 'delete' : 'keep') + '"]'));
            if (r) r.focus();
            return;
          }
          btn.textContent = label(v);
          btn.classList.toggle('danger', v);
        };
        return [
          h('p', { text: drive ? 'Přihlášení se z tohoto prohlížeče smaže. Písně na Google Disku zůstanou.' : app ? 'Přihlášení se z tohoto prohlížeče smaže. Písně v GitHubu zůstanou.' : 'Token se z tohoto prohlížeče smaže. Písně v GitHubu zůstanou.' }),
          bandNames.length ? h('p', { className: 'gh-band-note', text: one
            ? (drive
              ? 'Knihovna kapely ' + bandNames[0] + ' je na GitHubu. Když písně v zařízení necháš, zůstane tu ' + (ghApp ? 'i s přihlášením ke GitHubu' : 'i ona') + '. Písně v repu kapely zůstanou vždy.'
              : 'Knihovna kapely ' + bandNames[0] + ' zůstane v tomto prohlížeči, ukládat začne, až se znovu přihlásíš.')
            : drive
              ? 'Knihovny kapel ' + listNames(bandNames) + ' jsou na GitHubu. Když písně v zařízení necháš, zůstanou tu ' + (ghApp ? 'i s přihlášením ke GitHubu' : 'i ony') + '. Písně v repu kapely zůstanou vždy.'
              : 'Knihovny kapel ' + listNames(bandNames) + ' zůstanou v tomto prohlížeči, ukládat začnou, až se znovu přihlásíš.' }) : null,
          h('fieldset', { className: 'gh-choice' }, [
            h('legend', { className: 'sr-only', text: 'Písně v tomto zařízení' }),
            h('label', {}, [h('input', { type: 'radio', name: 'gh-keep', value: 'keep', checked: !delSongs, onchange: () => pick(false) }), document.createTextNode(' Nechat písně v tomto zařízení')]),
            h('label', {}, [h('input', { type: 'radio', name: 'gh-keep', value: 'delete', className: 'gh-delete-songs', checked: delSongs, onchange: () => pick(true) }), document.createTextNode(' Smazat písně i z tohoto zařízení' + (bandNames.length ? (one ? ', i knihovnu kapely ' + bandNames[0] : ', i knihoven kapel ' + listNames(bandNames)) + (drive ? ghOut : '') : '') + ' (cizí nebo sdílený počítač)')]),
          ]),
          bandNames.length && delSongs && lostN > 0 ? h('div', { className: 'gh-problem gh-lost' }, [
            h('p', { text: count(lostN, ['změna ještě není', 'změny ještě nejsou', 'změn ještě není']) + ' ' + lostLoc + ' (' + listNames(lostWhere) + '). Po odhlášení se ztratí.' }),
            deps.online() && !authBroken() && LC.auth.has(storage) ? h('button', { type: 'button', className: 'gh-sync-first', text: 'Nejdřív synchronizovat', disabled: syncVisible, onclick: async () => {
              await syncNow();
              if (deps.bandSync) await deps.bandSync();
              await refreshPending();
            } }) : null,
          ]) : pending > 0 ? h('div', { className: 'gh-problem' }, [
            h('p', { text: count(pending, ['změna ještě není', 'změny ještě nejsou', 'změn ještě není']) + ' ' + nm().loc + '. Po ' + (app ? 'odhlášení' : 'odpojení') + ' zůstanou jen v tomto zařízení.' }),
            h('button', { type: 'button', className: 'gh-sync-first', text: 'Nejdřív synchronizovat', disabled: syncVisible, onclick: async () => {
              await syncNow();
              await refreshPending();
            } }),
          ]) : null,
          drive ? h('p', { className: 'muted' }, [document.createTextNode('Ostatní zařízení zůstanou přihlášená. Úplně zakázat Lyriconu přístup můžeš ve svém účtu Google: Aplikace a služby třetích stran. '), ext(GOOGLE_CONNECTIONS_URL, 'Otevřít účet Google')])
            : app ? h('p', { className: 'muted' }, [document.createTextNode('Ostatní zařízení zůstanou přihlášená. Úplně zakázat Lyriconu přístup můžeš na GitHubu: ' + uninstallPath() + '. '), ext(INSTALLATIONS_URL, 'Otevřít na GitHubu')])
            : h('p', { className: 'muted' }, [document.createTextNode('Token platí dál, dokud ho nezrušíš na GitHubu: '), ext(TOKENS_URL, 'github.com/settings/personal-access-tokens')]),
          h('div', { className: 'gh-actions' }, [h('button', { type: 'button', text: 'Zrušit', onclick: () => go('connected') }), btn]),
        ];
      }

      function startView() {
        const lead = h('p', { text: 'Písně se budou ukládat do tvého soukromého repa na GitHubu. Budeš je mít na všech zařízeních i s historií změn.' });
        if (!login) {
          // Bez přihlášení přes GitHub (UX 3.6): file:// oficiální verze s vysvětlením, vlastní instalace bez něj.
          const g = deps.config && deps.config.github;
          const host = g && Array.isArray(g.origins) && g.origins[0] ? String(g.origins[0]).replace(/^https?:\/\//, '') : '';
          return [
            lead,
            deps.protocol === 'file:' && host ? h('p', { className: 'muted gh-file-note', text: 'Přihlášení přes GitHub funguje jen na webu ' + host + '. Tady můžeš GitHub připojit vlastním tokenem.' }) : null,
            h('button', { type: 'button', className: 'primary gh-start', onclick: () => go('form', 'connect') }, [brandIcon('github', 20), h('span', { text: 'Připojit GitHub' })]),
          ];
        }
        const off = !deps.online();
        return [
          lead,
          loginNotice(),
          // Služba přihlášení nejde: jen Zkusit znovu v rámečku, ne ještě stejné hlavní tlačítko.
          // Vedle Google Disku je hlavní jen Přihlásit přes Google (UX Google Disk kap. 1).
          flow.notice === 'server' ? null : loginButton('', !glogin),
          off ? h('p', { className: 'muted gh-offline-note', text: 'Jsi offline. Přihlásit půjde po připojení k internetu.' }) : null,
          h('p', { className: 'gh-create-row' }, [document.createTextNode('Nemáš repo? '), createLink()]),
          h('p', { className: 'muted gh-trust-short' }, [document.createTextNode(SHORT_T1), h('br'), document.createTextNode(SHORT_T2)]),
          trust(),
          h('details', { className: 'gh-pat', open: patOpen || flow.notice === 'server', ontoggle: (/** @type {Event} */ e) => (patOpen = /** @type {HTMLDetailsElement} */ (e.target).open) }, [
            h('summary', { text: 'Pokročilé: vlastní token' }),
            h('p', { className: 'muted', text: 'Pro vlastní instalace, otevření ze souboru, nebo když přihlášení přes GitHub nejde. Token vytvoříš na GitHubu podle návodu.' }),
            h('button', { type: 'button', className: 'gh-start', text: 'Připojit tokenem…', onclick: () => go('form', 'connect') }),
          ]),
        ];
      }

      async function refreshPending() {
        const gen = view === 'disconnect' ? disconnectGen : -1;
        let n = pending;
        /** @type {{ name: string, n: number }[]} */
        let bp = bandPending;
        let counted = false;
        try {
          n = syncer ? await syncer.pending() : pending;
          bp = view === 'disconnect' && deps.bands ? await deps.bands().pending() : [];
          counted = true;
        } finally {
          // I když výpočet selže, potvrzení odhlášení nesmí zůstat zablokované (počty zůstanou dosavadní).
          const bpChanged = counted && JSON.stringify(bp) !== JSON.stringify(bandPending);
          if (counted) bandPending = bp;
          // Spočítané pro toto otevření dialogu odhlášení (výpočet z pohledu Připojeno kapely nezná).
          const ready = !pendingReady && gen === disconnectGen && view === 'disconnect';
          if (ready) pendingReady = true;
          if (counted && (n !== pending || bpChanged)) {
            pending = n;
            if (sec.isConnected && (view === 'connected' || view === 'disconnect')) paint();
          } else if (ready) {
            // Bez změny počtů jen povolit potvrzení (překreslení by vzalo fokus).
            const b = sec.querySelector('.gh-do-disconnect');
            if (b) b.removeAttribute('aria-disabled');
          }
        }
      }

      /** @param {boolean} [focus] přepnutí pohledu: fokus na první prvek a nahoru */
      function paint(focus) {
        dlg.classList.toggle('gh-sub', sub());
        const ph = view === 'login' ? flow.phase : '';
        title.textContent = view === 'form' ? (mode === 'token' ? 'Vyměnit token' : mode === 'edit' ? 'Upravit připojení' : 'Připojit GitHub')
          : view === 'confirm' ? 'Připojit GitHub' : view === 'disconnect' ? (dcfg ? 'Odhlásit z Google Disku?' : cfg && cfg.via === 'app' ? 'Odhlásit z GitHubu?' : 'Odpojit GitHub?')
            : view === 'glogin' && gflow.phase === 'result' ? 'Google Disk je připojený'
            : view === 'result' || ph === 'result' ? 'GitHub je připojený' : view === 'create' ? 'Vytvořit repo pro písně'
              : ph === 'pick' ? 'Kam ukládat písně?' : ph === 'public' ? 'Přihlásit přes GitHub' : 'Úložiště a záloha';
        /** @type {(Node | null)[]} */
        let body;
        if (view === 'form') body = formView();
        else if (view === 'confirm') body = confirmView();
        else if (view === 'syncing') body = [h('p', { className: 'gh-busy', role: 'status', text: loadingText() })];
        else if (view === 'result') body = resultView();
        else if (view === 'disconnect') body = disconnectView();
        else if (view === 'create') body = createView();
        else if (view === 'login') {
          body = loginView();
          paintedPhase = flow.phase;
        }
        else if (view === 'glogin') {
          body = driveLoginView();
          gPainted = gflow.phase;
        }
        else if (view === 'connected' && conn()) body = connectedView();
        else body = startView();
        const lead = !conn() && !sub() ? h('p', { className: 'storage-lead', text: 'Písně jsou zatím jen v tomto prohlížeči.' }) : null;
        // Potvrzovací dialog odhlášení / odpojení má jen Zrušit, bez ‹ Zpět.
        const back = sub() && view !== 'result' && view !== 'login' && view !== 'glogin' && view !== 'disconnect' ? h('button', { type: 'button', className: 'linklike gh-back', text: '‹ Zpět', onclick: () => go(conn() ? 'connected' : 'start') }) : null;
        const isStart = !(view === 'connected' || view === 'result' || sub());
        // Nepřipojeno: Google Disk první, pod ním GitHub (UX Google Disk kap. 1).
        const drive = isStart ? driveStart() : null;
        const heading = isStart ? svcHead('Uložit do GitHubu', 'github') : null;
        sec.replaceChildren(...[back, lead, drive, heading, ...body].filter(/** @returns {n is Node} */ (n) => !!n));
        if (focus) {
          dlg.scrollTop = 0;
          // Přihlašování (UX 10): čekání = nadpis dialogu, výběr = první volba, výsledek = Hotovo.
          const sel = view === 'login' ? (ph === 'pick' ? 'input[name="gh-repo-pick"]:checked, input[name="gh-repo-pick"]' : ph === 'result' ? '.gh-done'
            : ph === 'public' ? '.gh-confirm' : ph === 'norepo' ? '.gh-install' : '')
            : view === 'glogin' ? (gflow.phase === 'result' ? '.gd-done' : '')
            : view === 'form' ? (mode === 'token' ? '#gh-token' : '#gh-repo') : view === 'confirm' ? '.gh-confirm' : view === 'result' ? '.gh-done'
              : view === 'disconnect' ? 'input[value="keep"]' : view === 'connected' ? '.gh-sync' : view === 'create' ? '.gh-steps a' : '.gd-login:not([disabled]), .gh-login, .gh-start';
          const first = /** @type {HTMLElement | null} */ (sel ? sec.querySelector(sel) : null);
          if (first) first.focus();
          else if (view === 'login' || view === 'glogin') {
            title.tabIndex = -1;
            title.focus();
          }
        }
        // Selhaný výpočet počtů nic nehlásí: potvrzení odhlášení povolí finally v refreshPending.
        if (view === 'connected' || view === 'disconnect') refreshPending().catch(() => {});
      }

      paint();
      return sec;
    }

    return {
      /** Je připojené úložiště (GitHub nebo Google Disk, token i nastavení)? */
      connected: () => !!conn(),
      /** Druh připojeného úložiště, nebo null. @returns {Kind | null} */
      kind: () => (conn() ? kindNow() : null),
      /** Název připojeného úložiště ve tvarech pro věty (UX Google Disk kap. 7), nebo null. */
      names: () => (conn() ? nm() : null),
      /** Nabízí se přihlášení přes Google (konfigurace + zaregistrovaný původ)? */
      googleAvailable: () => !!glogin,
      /** Přihlásit přes Google (i Přihlásit znovu). */
      startGoogle,
      section,
      /** Překreslit (změna online/offline). */
      refresh: () => changed(),
      syncNow,
      disconnect,
      storageChanged,
      get syncing() {
        return syncVisible;
      },
      /** Patička knihovny (UX 2.1, v1.0 4.2): nadpis a věta. */
      footer() {
        const c = conn();
        if (!c) return null;
        const err = currentError(true);
        const name = nm().nom;
        return {
          title: '☁ ' + name + (c.at ? ' · uloženo ' + LC.text.libraryDate(c.at) : ''),
          sub: syncVisible ? (progress ? loadingText() : 'Synchronizuji…') : err && err.warn ? '⚠ ' + name + ' neukládá' : !isOffline() ? ''
            : transientNow() ? name + ' teď neodpovídá. Změny se odešlou samy později.'
              : waitingN > 0 ? count(waitingN, ['změna čeká', 'změny čekají', 'změn čeká']) + ' na připojení' : 'Offline',
          error: !!(err && err.warn),
          /** Synchronizovat teď nemá smysl (přihlášení vypršelo / token nefunguje). */
          authBad: authBroken(),
        };
      },
      /**
       * Ukazatel v hlavičce (UX v1.0 4.1, v2.0 5.1): ok = uloženo i v GitHubu, waiting = uloženo
       * v zařízení a odeslání čeká na klid (15 s), saving = synchronizace běží déle než ~1 s,
       * offline, error. null = GitHub nepřipojený (ukazatel se neukazuje).
       * `label` = text pro čtečku (bez ikon; čekání a uloženo se musí lišit).
       * `transient` = offline jen proto, že GitHub krátce neodpovídá (5xx, limit, přihlašovací služba).
       * @returns {{ kind: 'ok' | 'waiting' | 'saving' | 'offline' | 'error', text: string, title: string, label: string, transient?: boolean } | null}
       */
      status() {
        const c = conn();
        if (!c) return null;
        const n = nm();
        const err = currentError(true);
        if (err && err.warn) return { kind: 'error', text: '⚠ ' + n.nom + ' neukládá', title: err.title + (err.text ? ' ' + err.text : ''), label: n.nom + ' neukládá' };
        if (isOffline()) {
          // GitHub neodpovídá / limit (internet je): jiný popisek než offline.
          // GitHub neodpovídá ≠ offline (popisek i oznámení čtečce).
          const tr = transientNow();
          const title = tr ? n.nom + ' teď neodpovídá. Změny se odešlou samy později.' : 'Změny se uloží ' + n.to + ' po připojení k internetu.';
          return { kind: 'offline', text: 'Uloženo v zařízení · offline', title, label: tr ? 'Uloženo v zařízení, ' + n.nom + ' teď neodpovídá' : 'Uloženo v zařízení, offline', transient: tr };
        }
        // První synchronizace (v GitHubu ještě nic není): „Ukládám…“ hned, ne ☁✓.
        if (syncVisible && (!c.at || now() - syncingSince >= SAVING_AFTER_MS)) return { kind: 'saving', text: 'Ukládám… ☁', title: progress ? loadingText() : 'Ukládám ' + n.to, label: 'Ukládám ' + n.to };
        const when = c.at ? 'Uloženo ' + n.loc + ' ' + LC.text.libraryDate(c.at) : 'Zatím nesynchronizováno';
        if (pushTimer !== null) return { kind: 'waiting', text: 'Uloženo ☁', title: 'Uloženo v zařízení, ' + n.to + ' za chvíli. ' + when, label: 'Uloženo v zařízení, ' + n.to + ' se odešle za chvíli' };
        return { kind: 'ok', text: 'Uloženo ☁✓', title: when, label: c.at ? 'Uloženo ' + n.loc : 'Uloženo v zařízení, zatím nesynchronizováno' };
      },
      /**
       * Knihovna při první synchronizaci (v GitHubu ještě nebylo nic staženo): „Načítám písně
       * z GitHubu… 3 z 40“ místo prázdného stavu. null = neplatí.
       */
      loading() {
        const c = conn();
        return c && !c.at && syncVisible ? loadingText() : null;
      },
      /** Úprava písně: odeslat po klidu (tech 3.2). */
      edited,
      /** Píseň uložená v prohlížeči (offline přepočet čekajících změn). */
      localSaved,
      /** Nabízí se přihlášení přes GitHub (konfigurace + zaregistrovaný původ)? */
      loginAvailable: () => !!login,
      /** Přihlásit přes GitHub (i Přihlásit znovu). */
      startLogin,
      /** Start aplikace: návrat z GitHubu / ze Setup URL (adresa k replaceState + podnět). */
      takeReturn,
      /** Dokončení přihlášení po startu. */
      resumeLogin,
      /** Zrušit ve výběru repa / Odhlásit rozpracované přihlášení (testy; v dialogu tlačítko Zrušit). */
      cancelLogin: () => dropLogin(),
      /** Stav přihlašování (smoke). */
      get flow() {
        return { phase: flow.phase, notice: flow.notice, user: flow.user, repos: flow.repos.length, all: flow.all };
      },
      /** Stav přihlašování ke Googlu (smoke). */
      get gflow() {
        return { phase: gflow.phase, notice: gflow.notice };
      },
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

  const api = { create, formError, runError, driveError, NAMES, resultLines, summary, autoSummary, keptText, restoredText, joinedText, brokenText, brokenParts, where, PUSH_IDLE_MS, PUSH_MAX_MS, PULL_MS, TRANSIENT_MS, BUSY_RETRY_MS, FOLDER_SCAN_MS, UNIFIED_TEXT, NOTICE_MS, noticeMs };
  LC.ghui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
