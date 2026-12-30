// @ts-check
// Připojení AI v aplikaci (UX MCP kap. 2–9, tech v1.2 kap. 2.6): odkaz ✦ Připojit AI v patičce
// knihovny, dialog s kódem, chyby párování, ukazatel ✦ AI v hlavičce, lišty po změnách od AI,
// přehled změn, potvrzení smazání, návod k instalaci a texty o důvěře T-AI1–T-AI4.
// Spojení s mostem je v src/aiconnect.js, úpravy písní v src/actions.js a src/app.js (editor).
(function (LC) {
  'use strict';
  const T = LC.text;
  const { h } = LC.dom;

  /** Texty o důvěře (UX MCP kap. 7); T-AI3 je povinná všude, kde je T-AI2. */
  const TRUST = {
    t1: 'AI vidí celou knihovnu v této kartě a může psát, upravovat a přejmenovávat písně. Smazání písně vždy potvrzuješ ty. Přihlášení k úložišti AI nedostane – ukládá aplikace jako při tvém psaní.',
    t2: 'Claude se s Lyriconem spojí přes program lyricon-mcp na tomto počítači (127.0.0.1). Přes Lyricon ani jiný náš server nic nejde a připojit se může jen stránka Lyriconu.',
    t3: 'Co AI z písní přečte, je součástí tvé konverzace s Claude a platí pro to stejná pravidla jako pro cokoli jiného, co do Claude napíšeš.',
    t4: 'Připojení platí jen pro tuto kartu: končí tlačítkem Odpojit AI, zavřením karty nebo ukončením Claude. Příště je potřeba nový kód.',
  };
  /** Adresy, ze kterých se most připojí bez voleb (mcp/bridge.js DEFAULT_ORIGINS). */
  const DEFAULT_ORIGINS = ['https://app.lyricon.cz'];
  /** Balíček mostu pro npx (mcp-instalace a); po vydání na npm jen „lyricon-mcp“. */
  const PKG = 'github:samius/lyricon#v0.2.0';
  const README_URL = 'https://github.com/samius/lyricon/blob/main/mcp/README.md';
  /** Kotva README „Už mám jiné nástroje“ (nadpis kap. Claude Desktop). */
  const README_OTHER_TOOLS = README_URL + '#u%C5%BE-m%C3%A1m-jin%C3%A9-n%C3%A1stroje';
  /** Příznak „AI se v tomto prohlížeči už připojila“ (UX instalace 2.1): rozložení B místo A. */
  const PAIRED_KEY = 'lyricon:ai-paired';
  const MAX_CHANGES = 50;
  /** Lišty od AI během 5 s se slučují do jedné (UX 4.1). */
  const BURST_MS = 5000;

  /**
   * `text` = lišta, `summary` = řádek přehledu změn (vždy s názvem písně, UX 4.3); bez něj text.
   * @typedef {{ id: string, title: string, at: number, text: string, summary?: string, kind: string,
   *   open?: boolean, revert?: (() => void) | null, canRevert?: () => boolean }} Change
   * @typedef {{
   *   connector: ReturnType<typeof LC.aiconnect.createConnector>,
   *   toast: (text: string, actions?: { label: string, run: () => void }[]) => void,
   *   openSong: (id: string) => void,
   *   onChange: () => void,
   *   retitle: () => void,
   *   restoreFocus?: () => void,
   *   location: { protocol: string, origin: string },
   *   userAgent: string,
   *   maxTouchPoints: number,
   *   copy: (text: string) => Promise<boolean>,
   *   storageKind?: () => string | null,
   *   bandOf?: (id: string) => string | null,
   *   hasBands?: () => boolean,
   * }} Env
   */

  /** Kde AI připojit nejde (UX 3.6): text místo pole kódu, nebo null. @param {Env} env */
  function unsupported(env) {
    const ua = env.userAgent;
    if (env.location.protocol === 'file:') return 'Z otevřeného souboru AI připojit nejde. Otevři Lyricon na app.lyricon.cz.';
    const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && env.maxTouchPoints > 1);
    if (ipad || /Android|CrOS|iPhone/.test(ua)) return 'AI se připojuje přes program na počítači (Windows, Mac, Linux). Otevři Lyricon tam.';
    if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS|FxiOS|Edg\/|Firefox\//.test(ua)) return 'V Safari zatím AI připojit nejde. Otevři Lyricon v Chromu, Edge nebo Firefoxu na tomto počítači.';
    return null;
  }

  /** Vlastní instalace (jiná adresa než app.lyricon.cz / localhost): most ji musí povolit. @param {Env} env */
  function customOrigin(env) {
    const o = env.location.origin;
    if (env.location.protocol === 'file:' || DEFAULT_ORIGINS.includes(o)) return null;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return null;
    return o;
  }

  /**
   * Adresa, kterou smí aplikace vložit do příkazů pro shell a JSON: jen schéma, písmena, číslice, tečky,
   * pomlčky a port. Cokoli jiného (' $ ( ) ; & ` …) by se ve zkopírovaném příkazu mohlo spustit.
   */
  const SAFE_ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/i;

  /** @param {string | null} o */
  function safeOrigin(o) {
    return typeof o === 'string' && SAFE_ORIGIN.test(o);
  }

  /** Chyba „zastaralý most“ v dialogu: nadpis a text. */
  const OUTDATED = ['lyricon-mcp je zastaralý.', 'Tahle verze Lyriconu potřebuje novější lyricon-mcp. Přidej lyricon do Claude znovu, postup je v Řešení potíží.'];

  /**
   * Připojeno, ale most a aplikace mají jiné nástroje (toolsMatch false): starý most bez nových nástrojů
   * i nekompatibilní rozdíl se dnes poznat nedají, proto jedna informace bez výzvy k aktualizaci.
   */
  const VERSION_NOTE = 'Verze lyricon-mcp a Lyriconu se liší. Některé úpravy přes Claude nemusí jít – tu píseň pak uprav přímo v aplikaci.';

  /** Systém pro pořadí návodů Claude Desktop (Linux = Desktop neexistuje). @param {string} ua @returns {'mac' | 'win' | 'linux'} */
  function platform(ua) {
    if (/Mac/.test(ua)) return 'mac';
    if (/Win/.test(ua)) return 'win';
    return 'linux';
  }

  /**
   * Příkazy návodu (UX instalace kap. 1, totéž v mcp/README.md): každý jde zkopírovat a funguje beze
   * změny; vlastní adresu stránky doplní aplikace sama, jen když projde safeOrigin (jinak ji vynechá
   * a dialog místo ní ukáže text, viz stepAdd).
   * @param {string | null} origin
   */
  function commands(origin) {
    if (!safeOrigin(origin)) origin = null;
    const args = ['-y', PKG].concat(origin ? ['--allow-origin', origin] : []);
    const json = args.map((a) => JSON.stringify(a)).join(', ');
    return {
      node: 'node --version',
      git: 'git --version',
      code: 'claude mcp add --scope user lyricon -- npx ' + args.join(' '),
      // Mac: Claude Desktop nevidí PATH z terminálu → příkaz vypíše hotové nastavení s cestou k npx
      // a PATH se složkou node (npx je skript #!/usr/bin/env node) a /usr/bin (git pro stažení z GitHubu).
      mac: 'N=$(command -v npx) && printf \'{\\n  "mcpServers": {\\n    "lyricon": {\\n      "command": "%s",\\n      "args": [' + json +
        '],\\n      "env": { "PATH": "%s:/usr/bin:/bin" }\\n    }\\n  }\\n}\\n\' "$N" "${N%/npx}" || echo \'npx nenalezeno: nainstaluj Node.js z nodejs.org\'',
      // Windows: npx je npx.cmd, přímé spuštění z Claude Desktop končí spawn npx ENOENT → přes cmd /c.
      win: '{\n  "mcpServers": {\n    "lyricon": {\n      "command": "cmd",\n      "args": [' + ['/c', 'npx'].concat(args).map((a) => JSON.stringify(a)).join(', ') + ']\n    }\n  }\n}',
      list: 'claude mcp list',
      remove: 'claude mcp remove --scope user lyricon',
    };
  }

  /** @returns {boolean} */
  function pairedBefore() {
    try {
      return globalThis.localStorage.getItem(PAIRED_KEY) === '1';
    } catch {
      return false; // bez úložiště vždy rozložení A
    }
  }

  function markPaired() {
    try {
      globalThis.localStorage.setItem(PAIRED_KEY, '1');
    } catch {
      // bez úložiště se příznak nezapíše, dialog zůstane v rozložení A
    }
  }

  /** „Zbývají 3 pokusy.“ @param {number} n */
  function attemptsLeft(n) {
    return (n >= 2 && n <= 4 ? 'Zbývají ' : 'Zbývá ') + T.count(n, ['pokus', 'pokusy', 'pokusů']) + '.';
  }

  /** @param {number} ms */
  function hhmm(ms) {
    const d = new Date(ms);
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /** @param {string} t */
  function q(t) {
    return '„' + (t.trim() || 'Bez názvu') + '“';
  }

  /** @param {Env} env */
  function create(env) {
    const C = env.connector;
    /** @type {Change[]} */
    let changes = [];
    /** Nedávné změny (pro souhrnnou lištu). @type {{ id: string, at: number, ch: Change }[]} */
    let burst = [];
    /** Běžící zápisy AI (ukazatel „AI upravuje…“ až po 300 ms). */
    let writing = 0;
    /** @type {any} */
    let writingTimer = null;
    let busyShown = false;
    /** Čeká potvrzení smazání (titulek karty). */
    let alerting = false;
    /** Otevřený dialog Připojit AI (pro překreslení po změně stavu). @type {(() => void) | null} */
    let repaintDialog = null;

    // --- lišty a přehled změn ----------------------------------------------------------------

    /**
     * Zapíše změnu od AI do přehledu a ukáže lištu (UX 4.1). Víc různých písní během 5 s = jedna
     * souhrnná lišta.
     * @param {Change} ch @param {{ label: string, run: () => void }[]} actions
     */
    function record(ch, actions) {
      changes.unshift(ch);
      if (changes.length > MAX_CHANGES) changes = changes.slice(0, MAX_CHANGES);
      const t = ch.at;
      burst = burst.filter((b) => t - b.at < BURST_MS).concat({ id: ch.id, at: t, ch });
      const songs = new Set(burst.map((b) => b.id));
      if (songs.size > 1 && burst.every((b) => b.ch.kind === 'tags')) {
        // Štítky víc písní najednou (UX štítků kap. 6): souhrn s Vrátit všech těchto změn.
        const group = burst.map((b) => b.ch);
        env.toast('AI změnila štítky u ' + T.count(songs.size, ['písně', 'písní', 'písní']) + '.', [
          { label: 'Zobrazit', run: () => openDialog() },
          { label: 'Vrátit', run: () => {
            for (const c of group.slice().reverse()) if (c.revert && (!c.canRevert || c.canRevert())) c.revert();
          } },
        ]);
      } else if (songs.size > 1) env.toast('AI upravila ' + T.count(songs.size, ['píseň', 'písně', 'písní']) + '.', [{ label: 'Zobrazit', run: () => openDialog() }]);
      else env.toast(ch.text, actions);
      if (repaintDialog) repaintDialog();
    }

    /** Ukazatel v hlavičce: ✦ AI, během zápisu delšího než 300 ms ✦ AI upravuje… */
    function busy() {
      return busyShown;
    }

    /** @param {{ type: string, client?: string, write?: boolean }} ev */
    function onEvent(ev) {
      switch (ev.type) {
        case 'paired':
          markPaired();
          env.toast('AI připojena.');
          break;
        case 'lost':
          env.toast('AI se odpojila.');
          break;
        case 'replaced':
          env.toast('AI se připojila k jiné kartě Lyriconu.');
          break;
        case 'call-start':
          if (!ev.write) return;
          writing++;
          if (writingTimer === null && !busyShown) {
            writingTimer = setTimeout(() => {
              writingTimer = null;
              if (writing > 0) {
                busyShown = true;
                env.onChange();
              }
            }, 300);
          }
          return;
        case 'call-end':
          if (!ev.write) return;
          writing = Math.max(0, writing - 1);
          if (writing === 0) {
            if (writingTimer !== null) clearTimeout(writingTimer);
            writingTimer = null;
            if (busyShown) {
              busyShown = false;
              env.onChange();
            }
          }
          return;
        default:
          return;
      }
      env.onChange();
      if (repaintDialog) repaintDialog();
    }

    // --- patička a hlavička ------------------------------------------------------------------

    /** Popisek připojených AI („Claude Code“, víc = čárkou). */
    function clientNames() {
      // Bez klienta mostu (AI přes WebMCP v prohlížeči) obecné „AI“.
      return [...new Set(C.clients.map((c) => c.client))].join(', ') || 'AI';
    }

    /** Řádek patičky knihovny (UX 2.1); na telefonu a dotyku skrytý v CSS. */
    function footer() {
      // ✦ jako ikona sady (redesign kap. 8), text beze změny.
      return h('button', {
        type: 'button', className: 'lib-ai' + (C.connected ? ' on' : ''),
        onclick: () => openDialog(),
      }, [LC.dom.icon('spark'), h('span', { text: C.connected ? 'AI připojena · ' + clientNames() : 'Připojit AI' })]);
    }

    /** Podpis stavu pro překreslení knihovny. */
    function sig() {
      return JSON.stringify([C.connected, clientNames(), C.connecting]);
    }

    /** Ukazatel v hlavičce (UX 2.2). @param {HTMLElement} el */
    function paintIndicator(el) {
      const on = C.connected;
      el.classList.toggle('hidden', !on);
      if (!on) return;
      el.textContent = busyShown ? '✦ AI upravuje…' : '✦ AI';
      el.setAttribute('aria-label', 'AI připojena – ' + clientNames() + '. Zobrazit změny od AI.');
      el.title = 'AI připojena – ' + clientNames();
    }

    // --- dialog Připojit AI ------------------------------------------------------------------

    /** Rozbalovací texty o důvěře. */
    function trustDetails() {
      return h('details', { className: 'ai-more' }, [
        h('summary', { text: 'Co AI smí a kudy jdou data' }),
        h('p', { text: TRUST.t1 }),
        h('p', { text: TRUST.t2 }),
        h('p', { text: TRUST.t3 }),
        h('p', { text: TRUST.t4 }),
      ]);
    }

    /**
     * Blok příkazu s Kopírovat (UX instalace 2.9: pre s aria-label a tabIndex, tlačítko s vlastním popiskem).
     * @param {string} label @param {string} copyLabel @param {string} text
     */
    function codeBlock(label, copyLabel, text) {
      return h('div', { className: 'ai-code' }, [
        h('pre', { text, 'aria-label': label, tabIndex: 0 }),
        h('button', {
          type: 'button', text: 'Kopírovat', 'aria-label': copyLabel,
          onclick: () => void env.copy(text).then((ok) => env.toast(ok ? 'Zkopírováno.' : 'Kopírování se nepovedlo – označ text a zkopíruj ho ručně.')),
        }),
      ]);
    }

    /** Odkaz ven do nového okna (↗ + popisek pro čtečku). @param {string} text @param {string} href */
    function outLink(text, href) {
      return h('a', { href, target: '_blank', rel: 'noopener' }, [
        document.createTextNode(text + ' ↗'),
        h('span', { className: 'sr-only', text: ' (otevře se v novém okně)' }),
      ]);
    }

    /** Odstavec z textů a uzlů. @param {(string | Node)[]} parts @param {string} [className] */
    function para(parts, className) {
      return h('p', { className }, parts.map((x) => (typeof x === 'string' ? document.createTextNode(x) : x)));
    }

    /** @param {string} text */
    function code(text) {
      return h('code', { text });
    }

    /** Krok návodu: <li> s nadpisem <h3>. @param {string} title @param {(Node | null)[]} body @param {string} [className] */
    function step(title, body, className) {
      return h('li', { className: 'ai-step' + (className ? ' ' + className : '') }, [h('h3', { text: title }), ...body]);
    }

    /** Krok 1: Node.js a git (stažení z GitHubu) podle systému. @param {'mac' | 'win' | 'linux'} os */
    function stepNode(os) {
      const C2 = commands(null);
      const gitOs = os === 'mac'
        ? para(['Když se Mac zeptá na instalaci nástrojů pro vývojáře, potvrď ji a počkej na dokončení.'], 'muted')
        : os === 'win'
          ? para(['Když hlásí, že git nezná, nainstaluj ho z ', outLink('git-scm.com', 'https://git-scm.com/download/win'), ' a PowerShell otevři znovu.'], 'muted')
          : para(['Jinak nainstaluj balíček ', code('git'), '.'], 'muted');
      const term = os === 'win' ? 'PowerShell' : 'terminál';
      return step('Zkontroluj Node.js', [
        h('p', { text: os === 'win' ? 'V PowerShellu (Start → napiš PowerShell) spusť:' : 'V terminálu spusť:' }),
        codeBlock('Příkaz pro kontrolu Node.js', 'Kopírovat příkaz pro kontrolu Node.js', C2.node),
        para(['Musí vypsat v22 nebo vyšší. Jinak nainstaluj Node.js (LTS) z ', outLink('nodejs.org', 'https://nodejs.org'), ' a ' + term + ' otevři znovu.']),
        h('p', { text: 'Ke stažení z GitHubu je potřeba i git. Spusť:' }),
        codeBlock('Příkaz pro kontrolu gitu', 'Kopírovat příkaz pro kontrolu gitu', C2.git),
        h('p', { text: 'Musí vypsat verzi (git version 2.…).' }),
        gitOs,
      ]);
    }

    /** Odkaz na README „Už mám jiné nástroje“. */
    function otherTools() {
      return para(['Je v něm už ', code('"mcpServers"'), '? Viz ', outLink('Už mám jiné nástroje', README_OTHER_TOOLS), '.']);
    }

    /** Claude Desktop na Macu (UX instalace 2.3). @param {ReturnType<typeof commands>} c */
    function desktopMac(c) {
      return h('details', { className: 'ai-desktop ai-desktop-mac' }, [
        h('summary', { text: 'Claude Desktop na Macu' }),
        h('ol', { className: 'ai-sub' }, [
          h('li', {}, [
            h('p', { text: 'Otevři Terminál (⌘ + mezerník, napiš Terminál) a spusť:' }),
            codeBlock('Příkaz pro Terminál na Macu', 'Kopírovat příkaz pro Terminál na Macu', c.mac),
            h('p', { text: 'Vypíše nastavení s cestami pro tento Mac. Označ celý výpis od { do } a zkopíruj ho (⌘C).' }),
          ]),
          h('li', {}, [para(['V Claude: menu Claude → Settings… (Nastavení) → Developer → Edit Config. Otevři soubor ', code('claude_desktop_config.json'), ' (TextEdit stačí).'])]),
          h('li', {}, [para(['Je soubor prázdný nebo v něm je jen ', code('{}'), '? Nahraď celý obsah výpisem.']), otherTools()]),
          h('li', {}, [h('p', { text: 'Ulož (⌘S), Claude úplně ukonči (⌘Q – zavřít okno nestačí) a spusť znovu.' })]),
        ]),
      ]);
    }

    /** Claude Desktop ve Windows (UX instalace 2.4). @param {ReturnType<typeof commands>} c */
    function desktopWin(c) {
      return h('details', { className: 'ai-desktop ai-desktop-win' }, [
        h('summary', { text: 'Claude Desktop ve Windows' }),
        h('ol', { className: 'ai-sub' }, [
          h('li', {}, [para(['V Claude: ☰ → File (Soubor) → Settings… (Nastavení) → Developer → Edit Config. Otevři soubor ', code('claude_desktop_config.json'), ' (Poznámkový blok).'])]),
          h('li', {}, [
            para(['Je soubor prázdný nebo v něm je jen ', code('{}'), '? Nahraď celý obsah:']),
            codeBlock('Nastavení pro Claude Desktop ve Windows', 'Kopírovat nastavení pro Claude Desktop ve Windows', c.win),
            otherTools(),
          ]),
          h('li', {}, [h('p', { text: 'Ulož (Ctrl+S). Claude úplně ukonči: pravým na ikonu Claude vpravo dole u hodin → Quit (zavřít okno nestačí). Spusť znovu.' })]),
        ]),
      ]);
    }

    /** Krok 2: přidat lyricon do Claude. @param {'mac' | 'win' | 'linux'} os @param {string | null} origin */
    function stepAdd(os, origin) {
      const c = commands(origin);
      const desktop = os === 'mac' ? [desktopMac(c), desktopWin(c)] : os === 'win' ? [desktopWin(c), desktopMac(c)] : [];
      // Adresa, kterou do příkazů vložit nejde (safeOrigin): příkazy bez ní a jen slovní pokyn.
      const odd = origin && !safeOrigin(origin)
        ? para(['Tuto adresu stránky aplikace do příkazů nevloží: na konec příkazu (v Claude Desktop na konec ', code('"args"'), ') přidej ', code('--allow-origin'), ' s adresou stránky.'], 'ai-odd-origin')
        : null;
      return step('Přidej lyricon do Claude', [
        odd,
        h('p', { text: 'Claude Code – v terminálu spusť:' }),
        codeBlock('Příkaz pro Claude Code', 'Kopírovat příkaz pro Claude Code', c.code),
        para(['Pak spusť ', code('claude'), ' znovu – konverzace, která už běží, Lyricon neuvidí.'], 'muted'),
        ...desktop,
      ], 'ai-step-add');
    }

    /** Řešení potíží (UX instalace 2.5; plné znění v mcp/README.md). @param {'mac' | 'win' | 'linux'} os */
    function help(os) {
      const c = commands(null);
      const desktop = os !== 'linux';
      const item = (/** @type {(string | Node)[]} */ parts) => h('li', {}, [para(parts)]);
      const gitFix = os === 'win'
        ? [' → nainstaluj Git z ', outLink('git-scm.com', 'https://git-scm.com/download/win'), ', pak Claude spusť znovu.']
        : os === 'mac'
          ? [' → v Terminálu spusť ', code('xcode-select --install'), ', pak Claude spusť znovu.']
          : [' → nainstaluj balíček ', code('git'), ', pak Claude spusť znovu.'];
      return h('details', { className: 'ai-help' }, [
        h('summary', { text: 'Nefunguje to? Řešení potíží' }),
        h('ul', {}, [
          item([h('strong', { text: 'node --version hlásí „command not found“ nebo v20 a nižší' }), ' → nainstaluj Node.js LTS z ', outLink('nodejs.org', 'https://nodejs.org'), ', terminál zavři a otevři znovu.']),
          h('li', {}, [
            para([h('strong', { text: 'Claude lyricon nezná (nemá nástroje lyricon_*)' }), ' → Claude Code: spusť']),
            codeBlock('Příkaz pro kontrolu nástrojů v Claude Code', 'Kopírovat příkaz pro kontrolu nástrojů v Claude Code', c.list),
            para(['u lyricon má být ✓ Connected.' + (desktop ? ' Claude Desktop: zkontroluj claude_desktop_config.json podle návodu výše a Claude úplně ukonči.' : '')]),
          ]),
          item([h('strong', { text: 'Poprvé to trvá dlouho nebo Claude hlásí chybu lyricon' }), ' → první spuštění stahuje z GitHubu (do minuty). Spusť Claude znovu.']),
          item([h('strong', { text: 'Chyba s gitem (spawn git ENOENT, An unknown git error occurred)' }), ...gitFix]),
          h('li', { className: 'ai-help-outdated' }, [
            para([h('strong', { text: 'lyricon-mcp je zastaralý' }), ' → instalace je připnutá na verzi, restart Claude ji neaktualizuje. Claude Code: spusť']),
            codeBlock('Příkaz pro odebrání lyricon z Claude Code', 'Kopírovat příkaz pro odebrání lyricon z Claude Code', c.remove),
            para([
              'a pak znovu příkaz z kroku Přidej lyricon do Claude.',
              ...(desktop ? [' Claude Desktop: v ', code('claude_desktop_config.json'), ' nahraď celý blok ', code('"lyricon"'), ' tím z nového návodu výše.'] : []),
              ' Pak Claude úplně ukonči a spusť znovu.',
            ]),
          ]),
          desktop ? item([h('strong', { text: 'Už mám jiné nástroje v claude_desktop_config.json' }), ' → jak lyricon přidat k nim: ', outLink('README, kap. Už mám jiné nástroje', README_OTHER_TOOLS), '.']) : null,
          item(['Další potíže: ', outLink('Podrobný návod (README)', README_URL), '.']),
        ]),
      ]);
    }

    /** Dialog podle stavu: připojit (kód) / připojeno (přehled změn) / nejde (UX 3.6). */
    function openDialog() {
      if (document.querySelector('dialog.ai-dialog[open]')) return;
      const before = /** @type {HTMLElement | null} */ (document.activeElement);
      /** @type {HTMLDialogElement} */
      let dlg;
      const body = h('div', { className: 'ai-body' });
      let lastView = '';
      const close = () => dlg.close();
      /** Přepnutí rozložení nepřipojeného dialogu (chyba „neběží“ v B → A). @param {{ layout: 'A' | 'B', code?: string, notRunning?: boolean }} state */
      const relayout = (state) => body.replaceChildren(.../** @type {Node[]} */ (connectView(close, relayout, state).filter(Boolean)));
      const paint = (/** @type {boolean} */ force = false) => {
        const view = C.connected ? 'on' : 'off';
        if (!force && view === lastView && view === 'off') return; // rozepsaný kód nepřekreslovat
        if (!force && dlg && dlg.dataset.hold) return; // „✓ Připojeno“ zůstane, než se dialog zavře
        lastView = view;
        const nodes = view === 'on' ? connectedView(close) : connectView(close, relayout);
        body.replaceChildren(.../** @type {Node[]} */ (nodes.filter(Boolean)));
        if (dlg) dlg.classList.toggle('ai-on', view === 'on');
        const title = dlg && dlg.querySelector('h2');
        if (title) title.textContent = view === 'on' ? 'AI připojena' : 'Připojit AI';
      };
      dlg = LC.dom.dialog(C.connected ? 'AI připojena' : 'Připojit AI', [body], [{ label: 'Zavřít' }], {
        className: 'ai-dialog',
        onClose: () => {
          repaintDialog = null;
          C.abort();
          if (before && before.isConnected) before.focus();
          else if (env.restoreFocus) env.restoreFocus();
        },
      });
      repaintDialog = () => paint();
      paint(true);
      // Rozložení A (nastavení): fokus na nadpis, uživatel nejdřív instaluje; B: do pole kódu (UX instalace 2.2).
      const title = /** @type {HTMLElement | null} */ (dlg.querySelector('h2'));
      const input = /** @type {HTMLInputElement | null} */ (dlg.querySelector('input.ai-code-input'));
      if (dlg.querySelector('.ai-setup') && title) {
        title.tabIndex = -1;
        title.focus();
      } else if (input) input.focus();
    }

    /**
     * Nepřipojeno: rozložení A (nastavení: kroky 1–3, příkaz pro Claude Code nahoře) nebo B (jen kód,
     * návod sbalený) podle toho, jestli se AI v tomto prohlížeči už připojila (UX instalace 2.1).
     * Chyba „neběží“ přepne B do A (kód v poli zůstane). Chyby kódu: UX MCP 3.4.
     * @param {() => void} close
     * @param {(state: { layout: 'A' | 'B', code?: string, notRunning?: boolean }) => void} relayout
     * @param {{ layout?: 'A' | 'B', code?: string, notRunning?: boolean }} [state]
     */
    function connectView(close, relayout, state = {}) {
      const no = unsupported(env);
      if (no) return [h('p', { className: 'ai-unsupported', text: no }), trustDetails()];
      const origin = customOrigin(env);
      const os = platform(env.userAgent);
      const layout = state.layout || (pairedBefore() ? 'B' : 'A');
      const errId = 'ai-err-' + Math.random().toString(36).slice(2, 7);
      const input = /** @type {HTMLInputElement} */ (h('input', {
        type: 'text', className: 'ai-code-input', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7,
        id: 'ai-code', 'aria-describedby': errId, spellcheck: 'false', placeholder: '123 456', value: state.code || '',
      }));
      const btn = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', className: 'primary ai-connect', text: 'Připojit' }));
      const status = h('p', { className: 'ai-status', role: 'status' });
      const err = h('div', { className: 'ai-error hidden', id: errId, role: 'alert' });
      // Hláška „neběží“ v rozložení A nad krokem 2 (fokus na ni, krok 2 hned pod ní).
      const notRunning = h('div', { className: 'ai-error ai-notrunning hidden', role: 'alert', tabIndex: -1 });
      const helpBox = /** @type {HTMLDetailsElement} */ (help(os));
      const steps12 = [stepNode(os), stepAdd(os, origin)];
      if (layout === 'A') steps12[1].prepend(notRunning);
      /** Návod v rozložení B (sbalený). */
      const again = layout === 'B'
        ? /** @type {HTMLDetailsElement} */ (h('details', { className: 'ai-install' }, [
          h('summary', { text: 'Nastavit znovu nebo na jiném počítači' }),
          h('ol', { className: 'ai-steps' }, steps12),
          helpBox,
        ]))
        : null;
      /** @type {any} */
      let slow = null;
      let busyNow = false;
      const digits = () => input.value.replace(/\D/g, '').slice(0, 6);
      input.addEventListener('input', () => {
        const d = digits();
        const v = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
        if (input.value !== v) input.value = v;
        input.classList.remove('bad');
        if (d.length === 6 && !busyNow) void submit();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void submit();
        }
      });
      btn.addEventListener('click', () => void submit());
      /** @param {string} title @param {string | Node[]} text @param {{ label: string, run: () => void }[]} [actions] @param {HTMLElement} [box] */
      const showError = (title, text, actions = [], box = err) => {
        const body = typeof text === 'string' ? [document.createTextNode(' ' + text)] : [document.createTextNode(' '), ...text];
        box.replaceChildren(h('strong', { text: title }), ...body, ...actions.map((a) => h('button', { type: 'button', text: a.label, onclick: a.run })));
        box.classList.remove('hidden');
      };
      /** Chyba „neběží“ (UX instalace 2.7): v A nad krokem 2, fokus na hlášku, krok 2 vidět. */
      const showNotRunning = () => {
        // Adresu i přepínač ve <code>: zalomí se mezi nimi a dlouhá adresa i uvnitř.
        const own = origin
          ? [document.createTextNode(' Tato stránka má adresu '), h('code', { className: 'origin', text: origin }),
            document.createTextNode(safeOrigin(origin) ? ', příkazy v kroku 2 ji už obsahují.' : ', přidej ji k příkazu v kroku 2 přes --allow-origin.')]
          : [];
        showError('lyricon-mcp na tomto počítači neběží.', [
          document.createTextNode('Je Claude spuštěný? Napiš mu „Připoj se k Lyriconu“ – spustí lyricon-mcp a dá ti nový kód. Pokud Claude lyricon nezná, přidej ho v kroku 2. Pokud se prohlížeč ptal na místní síť a dal jsi Blokovat, povol to v nastavení webu.'),
          ...own,
        ], [], notRunning);
        notRunning.focus({ preventScroll: true });
        if (typeof notRunning.scrollIntoView === 'function') notRunning.scrollIntoView({ block: 'start' });
      };
      async function submit() {
        const d = digits();
        if (busyNow) return;
        if (d.length !== 6) {
          input.classList.add('bad');
          showError('Kód má 6 číslic.', 'Opiš ho z odpovědi AI.');
          input.focus();
          return;
        }
        busyNow = true;
        err.classList.add('hidden');
        notRunning.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = 'Připojuji…';
        input.readOnly = true;
        status.textContent = 'Připojuji…';
        slow = setTimeout(() => (status.textContent = 'Čekám na povolení v prohlížeči…'), 3000);
        const r = await C.connect(d);
        clearTimeout(slow);
        busyNow = false;
        btn.disabled = false;
        btn.textContent = 'Připojit';
        input.readOnly = false;
        status.textContent = '';
        if (r.ok) {
          success(close, r.client);
          return;
        }
        const retry = { label: 'Zkusit znovu', run: () => void submit() };
        switch (r.reason) {
          case 'aborted':
            return;
          case 'wrong':
            input.classList.add('bad');
            showError('Kód nesedí.', 'Zkontroluj ho v odpovědi AI.' + (r.attemptsLeft ? ' ' + attemptsLeft(r.attemptsLeft) : ''));
            break;
          case 'expired':
            input.value = '';
            showError('Kód už neplatí.', 'Napiš AI „Připoj se k Lyriconu“, dá ti nový.');
            break;
          case 'blocked':
            showError('Prohlížeč Lyriconu nedovolil spojení s tímto počítačem.', 'V Chromu klikni na ikonu vlevo v adresním řádku → Nastavení webu → Místní síť (Local network access) → Povolit. Pak stránku obnov a zkus to znovu.', [retry]);
            break;
          case 'outdated':
            showError(OUTDATED[0], OUTDATED[1]);
            if (again) again.open = true;
            helpBox.open = true;
            break;
          case 'no-answer':
            showError('lyricon-mcp neodpovídá.', 'Restartuj Claude (nebo konverzaci v Claude Code) a zkus to znovu.', [retry]);
            break;
          default:
            if (layout === 'B') {
              relayout({ layout: 'A', code: input.value, notRunning: true });
              return;
            }
            showNotRunning();
            return;
        }
        input.focus();
      }
      if (state.notRunning) queueMicrotask(showNotRunning);
      const codeRow = [
        h('label', { className: 'ai-label', for: 'ai-code', text: 'Kód od AI (6 číslic)' }),
        h('div', { className: 'ai-row' }, [input, btn]),
        status,
        err,
        h('p', { className: 'muted', text: 'Prohlížeč se může zeptat, jestli Lyricon smí k zařízením v místní síti. Povol to – spojení vede jen do tohoto počítače.' }),
      ];
      const trust = h('p', { className: 'muted', text: 'AI uvidí celou knihovnu a může psát a upravovat písně. Smazání vždy potvrzuješ ty. Vše běží v tomto počítači, přes Lyricon nic nejde. ' + TRUST.t3 });
      // Knihovny kapel (UX kapela-repo krok C 2.7).
      const bands = env.hasBands && env.hasBands() ? h('p', { className: 'muted ai-bands', text: 'AI vidí i písně knihoven kapel.' }) : null;
      if (layout === 'A') {
        return [
          h('p', { className: 'ai-intro', text: 'Claude může číst a upravovat písně v této kartě. Nastavíš to jednou, příště stačí kód.' }),
          h('ol', { className: 'ai-steps ai-setup' }, [...steps12, step('Napiš Claudovi „Připoj se k Lyriconu“ a kód zadej sem', codeRow, 'ai-step-code')]),
          trust,
          bands,
          trustDetails(),
          helpBox,
        ];
      }
      return [
        h('p', { className: 'ai-intro', text: 'Claude (Desktop nebo Code) může číst a upravovat písně v této kartě. Napiš mu „Připoj se k Lyriconu“ a kód, který ti řekne, zadej sem.' }),
        ...codeRow,
        trust,
        bands,
        trustDetails(),
        again,
      ];
    }

    /** Úspěch (UX 3.3): dialog se po 2 s zavře sám, když se uživatel nehne. @param {() => void} close @param {string} client */
    function success(close, client) {
      const dlg = document.querySelector('dialog.ai-dialog[open]');
      const body = dlg && dlg.querySelector('.ai-body');
      if (!dlg || !body) return;
      /** @type {HTMLElement} */ (dlg).dataset.hold = '1';
      body.replaceChildren(
        h('p', { className: 'ai-ok', text: '✓ Připojeno: ' + client }),
        h('p', { text: 'AI teď pracuje s písněmi v této kartě. Pokračuj v rozhovoru s Claude.' }),
      );
      const title = dlg.querySelector('h2');
      if (title) title.textContent = 'Připojit AI';
      let touched = false;
      const touch = () => (touched = true);
      dlg.addEventListener('mousemove', touch);
      dlg.addEventListener('keydown', touch);
      markPaired();
      const b = /** @type {HTMLElement | null} */ (dlg.querySelector('.dialog-buttons button'));
      if (b) b.focus();
      setTimeout(() => {
        if (!touched && dlg.isConnected) close();
      }, 2000);
    }

    /** Připojeno: kdo, odkdy, přehled změn, Odpojit (UX 4.3). @param {() => void} close */
    function connectedView(close) {
      const list = C.clients;
      const head = list.map((c) => '✦ ' + c.client + ' · připojeno od ' + hhmm(c.since) + ' · tato karta' + (c.live ? '' : ' (obnovuji spojení…)')).join('\n');
      // Jiný toolsHash mostu a aplikace: jen informace (novější most nemusí existovat), bez výzvy k aktualizaci.
      const warn = list.some((c) => !c.toolsMatch) ? h('p', { className: 'ai-version', text: VERSION_NOTE }) : null;
      /** Vrátit jen u poslední změny každé písně. */
      const seen = new Set();
      const rows = changes.map((ch) => {
        const first = !seen.has(ch.id);
        seen.add(ch.id);
        const can = first && ch.revert && ch.canRevert ? ch.canRevert() : false;
        return h('li', { className: 'ai-change' }, [
          h('span', { className: 'ai-when', text: hhmm(ch.at) }),
          h('span', { className: 'ai-what', text: (ch.summary || ch.text).replace(/^AI /, '').replace(/^./, (x) => x.toUpperCase()) }),
          ch.open ? h('button', { type: 'button', text: 'Otevřít', onclick: () => {
            close();
            env.openSong(ch.id);
          } }) : null,
          first && ch.revert ? h('button', {
            type: 'button', text: 'Vrátit', disabled: !can, title: can ? '' : 'Píseň se od té doby změnila',
            onclick: () => {
              if (ch.revert) ch.revert();
              if (repaintDialog) repaintDialog();
            },
          }) : null,
        ]);
      });
      return [
        h('p', { className: 'ai-who', text: head }),
        warn,
        h('h3', { className: 'ai-changes-head', text: 'Změny od AI' }),
        rows.length ? h('ul', { className: 'ai-changes' }, rows) : h('p', { className: 'muted', text: 'AI zatím nic nezměnila.' }),
        trustDetails(),
        // Odpojit AI vlevo, Zavřít vpravo v jedné řadě (spodní Zavřít dialogu je v tomto pohledu skryté).
        h('div', { className: 'ai-actions' }, [h('button', { type: 'button', className: 'ai-unpair', text: 'Odpojit AI', onclick: () => {
          C.disconnect();
          changes = [];
          close();
          env.toast('AI odpojena.');
          env.onChange();
        } }), h('button', { type: 'button', className: 'ai-close', text: 'Zavřít', onclick: () => close() })]),
      ];
    }

    // --- potvrzení smazání (UX 4.6) ----------------------------------------------------------

    /**
     * Dialog „AI chce smazat píseň“: fokus na Nechat, Esc = Nechat, po CONFIRM_MS bez odpovědi =
     * timeout (pod limitem klienta MCP). Zrušení mostem (signal) zavře dialog jako Nechat.
     * @param {{ songs: { id: string, title: string, updated: string, lines: number }[] }} req
     * @param {AbortSignal} [signal]
     * @returns {Promise<'yes' | 'no' | 'timeout'>}
     */
    function confirmDelete(req, signal) {
      return new Promise((resolve) => {
        const s = req.songs[0];
        let answer = /** @type {'yes' | 'no' | 'timeout'} */ ('no');
        const when = new Date(s.updated);
        const band = env.bandOf ? env.bandOf(s.id) : null;
        const meta = '(upravena ' + when.getDate() + '. ' + (when.getMonth() + 1) + '., ' + T.lines(s.lines) + ')';
        const dlg = LC.dom.dialog('AI chce smazat píseň', [
          h('p', { text: clientNames() + ' chce smazat píseň ' + q(s.title) + ' ' + meta + '.' }),
          // Píseň knihovny kapely (UX kapela-repo krok B 1.5): zmizí všem členům.
          band ? h('p', { className: 'ai-band', text: 'Z knihovny ' + band + ' zmizí všem členům kapely.' }) : null,
          h('p', { className: 'muted', text: 'Smazání půjde 10 s vrátit, potom jen ze zálohy nebo ' + (!band && env.storageKind && env.storageKind() === 'gdrive' ? 'z koše na Google Disku' : 'z historie v GitHubu') + '. Bez odpovědi do ' + Math.round(LC.aiconnect.CONFIRM_MS / 1000) + ' s píseň zůstane.' }),
        ], [
          { label: 'Nechat', run: (close) => close() },
          { label: 'Smazat', run: (close) => {
            answer = 'yes';
            close();
          } },
        ], {
          className: 'ai-confirm',
          onClose: () => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            alerting = false;
            env.retitle();
            if (env.restoreFocus) env.restoreFocus();
            resolve(answer);
          },
        });
        dlg.setAttribute('role', 'alertdialog');
        const [keep, del] = /** @type {HTMLButtonElement[]} */ ([...dlg.querySelectorAll('.dialog-buttons button')]);
        if (del) del.classList.add('danger');
        if (keep) keep.focus();
        alerting = true;
        env.retitle();
        const timer = setTimeout(() => {
          answer = 'timeout';
          dlg.close();
        }, LC.aiconnect.CONFIRM_MS);
        const onAbort = () => {
          answer = 'timeout';
          dlg.close();
        };
        if (signal) {
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        }
      });
    }

    return {
      footer,
      sig,
      paintIndicator,
      openDialog,
      onEvent,
      record,
      confirmDelete,
      busy,
      /** Titulek karty při čekání na potvrzení smazání. */
      get alerting() {
        return alerting;
      },
      get connected() {
        return C.connected;
      },
    };
  }

  const api = { create, unsupported, customOrigin, safeOrigin, attemptsLeft, platform, commands, OUTDATED, VERSION_NOTE, TRUST, PAIRED_KEY };
  LC.aiui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
