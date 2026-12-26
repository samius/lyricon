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
    t1: 'AI vidí celou knihovnu v této kartě a může psát, upravovat a přejmenovávat písně. Smazání písně vždy potvrzuješ ty. Přihlášení ke GitHubu AI nedostane – ukládá aplikace jako při tvém psaní.',
    t2: 'Claude se s lyriconem spojí přes program lyricon-mcp na tomto počítači (127.0.0.1). Přes lyricon ani jiný náš server nic nejde a připojit se může jen stránka lyriconu.',
    t3: 'Co AI z písní přečte, je součástí tvé konverzace s Claude a platí pro to stejná pravidla jako pro cokoli jiného, co do Claude napíšeš.',
    t4: 'Připojení platí jen pro tuto kartu: končí tlačítkem Odpojit AI, zavřením karty nebo ukončením Claude. Příště je potřeba nový kód.',
  };
  /** Adresy, ze kterých se most připojí bez voleb (mcp/bridge.js DEFAULT_ORIGINS). */
  const DEFAULT_ORIGINS = ['https://app.lyricon.cz', 'https://lyricon.samius.cz'];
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
   * }} Env
   */

  /** Kde AI připojit nejde (UX 3.6): text místo pole kódu, nebo null. @param {Env} env */
  function unsupported(env) {
    const ua = env.userAgent;
    if (env.location.protocol === 'file:') return 'Z otevřeného souboru AI připojit nejde. Otevři lyricon na app.lyricon.cz.';
    const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && env.maxTouchPoints > 1);
    if (ipad || /Android|CrOS|iPhone/.test(ua)) return 'AI se připojuje přes program na počítači (Windows, Mac, Linux). Otevři lyricon tam.';
    if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS|FxiOS|Edg\/|Firefox\//.test(ua)) return 'V Safari zatím AI připojit nejde. Otevři lyricon v Chromu, Edge nebo Firefoxu na tomto počítači.';
    return null;
  }

  /** Vlastní instalace (jiná adresa než app.lyricon.cz / lyricon.samius.cz / localhost): most ji musí povolit. @param {Env} env */
  function customOrigin(env) {
    const o = env.location.origin;
    if (env.location.protocol === 'file:' || DEFAULT_ORIGINS.includes(o)) return null;
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return null;
    return o;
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
          env.toast('AI připojena.');
          break;
        case 'lost':
          env.toast('AI se odpojila.');
          break;
        case 'replaced':
          env.toast('AI se připojila k jiné kartě lyriconu.');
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

    /** Blok příkazu s Kopírovat. @param {string} label @param {string} text */
    function codeBlock(label, text) {
      return h('div', { className: 'ai-code' }, [
        h('pre', { text, 'aria-label': label, tabIndex: 0 }),
        h('button', { type: 'button', text: 'Kopírovat', onclick: () => void env.copy(text).then((ok) => env.toast(ok ? 'Zkopírováno.' : 'Kopírování se nepovedlo – označ text a zkopíruj ho ručně.')) }),
      ]);
    }

    /** Návod k instalaci (UX kap. 6, totéž v mcp/README.md). @param {string | null} origin */
    function installGuide(origin) {
      const allow = origin ? ' --allow-origin ' + origin : '';
      const desktop = JSON.stringify({ mcpServers: { lyricon: { command: 'node', args: ['/cesta/k/lyricon/mcp/index.js'].concat(origin ? ['--allow-origin', origin] : []) } } }, null, 2);
      return h('details', { className: 'ai-install' }, [
        h('summary', { text: 'Ještě nemáš lyricon-mcp? Návod k instalaci' }),
        h('p', { text: 'lyricon-mcp je malý program, přes který se Claude spojí s touto kartou. Běží jen na tvém počítači, spouští ho Claude sám. Potřebuješ Node.js 22 nebo novější (nodejs.org) a kopii repa lyricon (git clone, pak ve složce mcp/ příkaz npm ci --omit=dev).' }),
        h('h3', { text: 'Claude Code' }),
        h('p', { text: '1. V terminálu spusť (cestu nahraď svou):' }),
        codeBlock('Příkaz pro Claude Code', 'claude mcp add --scope user lyricon -- node /cesta/k/lyricon/mcp/index.js' + allow),
        h('p', { text: '2. Spusť claude a napiš „Připoj se k lyriconu“.' }),
        h('h3', { text: 'Claude Desktop' }),
        h('p', { text: '1. Nastavení → Developer → Edit Config. 2. Do souboru claude_desktop_config.json přidej (když v něm už něco je, přidej jen část "lyricon" do existujícího "mcpServers"):' }),
        codeBlock('Konfigurace pro Claude Desktop', desktop),
        h('p', { text: '3. Claude Desktop úplně ukonči a spusť znovu. 4. Napiš „Připoj se k lyriconu“. Na Macu dej do "command" plnou cestu k node (příkaz which node).' }),
        h('h3', { text: 'Vlastní instalace lyriconu (jiná adresa než app.lyricon.cz)' }),
        h('p', { text: origin ? 'Tahle stránka má adresu ' + origin + ': příkazy výše už obsahují --allow-origin ' + origin + '.' : 'Přidej k příkazu --allow-origin https://tvoje-adresa.cz' }),
        h('p', { className: 'hint', text: 'Aktualizace: git pull v repu a znovu npm ci --omit=dev ve složce mcp/, pak restart Claude. Podrobně v mcp/README.md v repu lyricon.' }),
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
      const paint = (/** @type {boolean} */ force = false) => {
        const view = C.connected ? 'on' : 'off';
        if (!force && view === lastView && view === 'off') return; // rozepsaný kód nepřekreslovat
        if (!force && dlg && dlg.dataset.hold) return; // „✓ Připojeno“ zůstane, než se dialog zavře
        lastView = view;
        const nodes = view === 'on' ? connectedView(() => dlg.close()) : connectView(() => dlg.close());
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
      const input = /** @type {HTMLInputElement | null} */ (dlg.querySelector('input.ai-code-input'));
      if (input) input.focus();
    }

    /** Nepřipojeno: pole kódu (UX 3.2), chyby (3.4). @param {() => void} close */
    function connectView(close) {
      const no = unsupported(env);
      if (no) return [h('p', { className: 'ai-unsupported', text: no }), trustDetails()];
      const origin = customOrigin(env);
      const errId = 'ai-err-' + Math.random().toString(36).slice(2, 7);
      const input = /** @type {HTMLInputElement} */ (h('input', {
        type: 'text', className: 'ai-code-input', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7,
        id: 'ai-code', 'aria-describedby': errId, spellcheck: 'false', placeholder: '123 456',
      }));
      const btn = /** @type {HTMLButtonElement} */ (h('button', { type: 'button', className: 'primary ai-connect', text: 'Připojit' }));
      const status = h('p', { className: 'ai-status', role: 'status' });
      const err = h('div', { className: 'ai-error hidden', id: errId, role: 'alert' });
      const install = installGuide(origin);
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
      /** @param {string} title @param {string | Node[]} text @param {{ label: string, run: () => void }[]} [actions] */
      const showError = (title, text, actions = []) => {
        const body = typeof text === 'string' ? [document.createTextNode(' ' + text)] : [document.createTextNode(' '), ...text];
        err.replaceChildren(h('strong', { text: title }), ...body, ...actions.map((a) => h('button', { type: 'button', text: a.label, onclick: a.run })));
        err.classList.remove('hidden');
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
            showError('Kód už neplatí.', 'Napiš AI „Připoj se k lyriconu“, dá ti nový.');
            break;
          case 'blocked':
            showError('Prohlížeč lyriconu nedovolil spojení s tímto počítačem.', 'V Chromu klikni na ikonu vlevo v adresním řádku → Nastavení webu → Místní síť (Local network access) → Povolit. Pak stránku obnov a zkus to znovu.', [retry]);
            break;
          case 'outdated':
            showError('lyricon-mcp je zastaralý.', 'Aktualizuj ho (návod níže) a restartuj Claude.');
            /** @type {HTMLDetailsElement} */ (install).open = true;
            break;
          case 'no-answer':
            showError('lyricon-mcp neodpovídá.', 'Restartuj Claude (nebo konverzaci v Claude Code) a zkus to znovu.', [retry]);
            break;
          default:
            // Přepínač v <code> s white-space: nowrap (nezalomí se za spojovníkem) a bez neviditelných
            // znaků, aby šel zkopírovat a vložit do příkazu (review v1.2).
            showError('lyricon-mcp na tomto počítači neběží.', [
              document.createTextNode('Napiš AI „Připoj se k lyriconu“ – spustí ho a dá ti kód. Pokud AI lyricon nezná, nainstaluj ho podle návodu. Pokud se prohlížeč ptal na místní síť a dal jsi Zakázat, povol to v nastavení webu.' +
                ' Na vlastní adrese lyriconu ho spusť s '),
              // Přepínač a adresa ve dvou <code>: zalomí se mezi nimi a dlouhá adresa i uvnitř (UX kontrola štítků 4).
              h('code', { className: 'nowrap', text: '--allow-origin' }),
              document.createTextNode(' '),
              h('code', { className: 'nowrap origin', text: origin || 'https://tvoje-adresa.cz' }),
              document.createTextNode(' (návod, bod „Vlastní instalace“).'),
            ]);
            /** @type {HTMLDetailsElement} */ (install).open = true;
        }
        input.focus();
      }
      return [
        h('p', { text: 'Claude (Desktop nebo Code) může číst a upravovat písně v této kartě. Napiš mu „Připoj se k lyriconu“ a kód, který ti řekne, zadej sem.' }),
        h('label', { className: 'ai-label', for: 'ai-code', text: 'Kód od AI (6 číslic)' }),
        h('div', { className: 'ai-row' }, [input, btn]),
        status,
        err,
        h('p', { className: 'muted', text: 'Prohlížeč se může zeptat, jestli lyricon smí k zařízením v místní síti. Povol to – spojení vede jen do tohoto počítače.' }),
        h('p', { className: 'muted', text: 'AI uvidí celou knihovnu a může psát a upravovat písně. Smazání vždy potvrzuješ ty. Vše běží v tomto počítači, přes lyricon nic nejde. ' + TRUST.t3 }),
        trustDetails(),
        install,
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
      const warn = list.some((c) => !c.toolsMatch)
        ? h('p', { className: 'ai-warn', text: 'Verze lyricon-mcp a aplikace se liší. Aktualizuj lyricon-mcp a obnov stránku; některé úpravy nemusí fungovat.' })
        : null;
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
        const meta = '(upravena ' + when.getDate() + '. ' + (when.getMonth() + 1) + '., ' + T.lines(s.lines) + ')';
        const dlg = LC.dom.dialog('AI chce smazat píseň', [
          h('p', { text: clientNames() + ' chce smazat píseň ' + q(s.title) + ' ' + meta + '.' }),
          h('p', { className: 'muted', text: 'Smazání půjde 10 s vrátit, potom jen ze zálohy nebo z historie v GitHubu. Bez odpovědi do ' + Math.round(LC.aiconnect.CONFIRM_MS / 1000) + ' s píseň zůstane.' }),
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

  const api = { create, unsupported, customOrigin, attemptsLeft, TRUST };
  LC.aiui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
