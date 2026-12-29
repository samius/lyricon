// @ts-check
// Aplikace (UX krok 1 = tech kroky 1–2): knihovna, psaní jako v textovém editoru, vložení textu,
// varianty s ● Používám a ♥ Líbí se mi, Kopírovat odkaz, Čtení + TXT, telefon (vysouvací knihovna,
// spodní panel řádku, spodní lišta). Text písně se do stránky vkládá jen přes value/textContent
// (plán kap. 6.1).
(function (LC) {
  'use strict';
  const U = LC.util;
  const M = LC.model;
  const T = LC.text;
  const { $, h } = LC.dom;

  /** Chybové stavy otevření odkazu nebo souboru (UX 10.4): nadpis a vysvětlení. */
  const ERRORS = /** @type {Record<string, { title: string, text: string }>} */ ({
    corrupt: { title: 'Odkaz se nepodařilo otevřít.', text: 'Je asi zkrácený nebo poškozený. Požádej o nový odkaz nebo o soubor s písní.' },
    invalid: { title: 'Odkaz se nepodařilo otevřít.', text: 'Je asi zkrácený nebo poškozený. Požádej o nový odkaz nebo o soubor s písní.' },
    'newer-version': { title: 'Tenhle odkaz je z novější verze Lyricon.', text: 'Aktualizuj aplikaci a zkus to znovu.' },
    'too-large': { title: 'Odkaz je příliš velký na otevření.', text: 'Požádej o soubor s písní.' },
    'not-lyricon': { title: 'Tohle není odkaz Lyricon.', text: 'Zkontroluj, že je zkopírovaný celý, nebo požádej o soubor s písní.' },
    'bad-file': { title: 'Tohle není soubor s písní Lyricon.', text: '' },
    unsupported: { title: 'Odkaz se nepodařilo otevřít.', text: 'Tenhle prohlížeč neumí otevřít komprimovaný odkaz. Zkus aktuální Chrome, Firefox nebo Safari.' },
  });
  /** Soubor má vlastní texty tam, kde odkaz mluví o odkazu (UX 10.4). */
  const FILE_ERRORS = /** @type {Record<string, { title: string, text: string }>} */ ({
    corrupt: { title: 'Soubor se nepodařilo otevřít.', text: 'Je asi poškozený. Požádej o nový soubor nebo odkaz.' },
    invalid: { title: 'Soubor se nepodařilo otevřít.', text: 'Je asi poškozený. Požádej o nový soubor nebo odkaz.' },
    'newer-version': { title: 'Tenhle soubor je z novější verze Lyricon.', text: 'Aktualizuj aplikaci a zkus to znovu.' },
    'too-large': { title: 'Soubor je příliš velký na otevření.', text: '' },
    // Ani záloha knihovny, ani soubor s písní (UX v1.1 7.3).
    'not-ours': { title: 'Tohle není záloha ani soubor s písní Lyricon.', text: 'Vyber soubor, který končí na .lyricon-knihovna nebo .lyricon.' },
    // Soubor se hlásí jako záloha knihovny (format), ale chybí mu platný seznam písní.
    'bad-backup': { title: 'Záloha je poškozená a nejde obnovit.', text: '' },
  });
  /** @param {unknown} e @param {boolean} [file] */
  function errorOf(e, file) {
    const code = e instanceof U.LcError ? e.code : 'corrupt';
    return (file && FILE_ERRORS[code]) || ERRORS[code] || ERRORS.corrupt;
  }
  const QUOTA_TEXT = 'Nedaří se ukládat – úložiště prohlížeče je plné. Poslední změny zatím nejsou uložené.';
  const SHARE_WARN = 'Kdo má odkaz, uvidí celou píseň: i nepoužívané varianty, srdíčka, kombinace, poznámky (i s iniciálami) a štítky. Odkaz není šifrovaný.';
  const SIGN_TIP = 'Podepiš se iniciálami, ať spoluautor ví, od koho poznámka je.';
  const STATUS = /** @type {Record<string, string>} */ ({
    saved: 'Uloženo',
    saving: 'Ukládám…',
    quota: 'Nedaří se ukládat – úložiště prohlížeče je plné.',
    'no-storage': 'Úložiště prohlížeče není dostupné, píseň je jen v adrese.',
  });
  /** Kombinace jen z řádků s jediným zněním je vždy použitá. */
  const FIXED_HINT = 'Tyhle řádky mají jen jedno znění – kombinace se od ostatních zatím neliší. Přidej řádku další variantu.';
  const PART_NAMES = ['Sloka', 'Refrén', 'Předrefrén', 'Mezihra', 'Bridge'];
  /** Telefonní rozložení: úzké okno, nebo telefon na šířku (dotyk + malá výška, UX 2.2). */
  const NARROW = '(max-width: 759px), (pointer: coarse) and (max-height: 500px)';
  const WIDE = '(min-width: 1100px)';
  /** Kde je ⋯ Možnosti řádku vidět (stejná podmínka jako v app.css u dotykových cílů). */
  const LINE_MORE = '(max-width: 759px), (pointer: coarse)';
  /** Úprava před méně než tolika ms = uživatel právě píše (změna z jiného zařízení se nevpisuje). */
  const TYPING_MS = 3000;
  /** Firefox (persist() jen z klidných akcí). */
  const FIREFOX = /\bFirefox\//.test(navigator.userAgent);

  let history = LC.history.createHistory(M.createSong());
  /** Nová píseň se do knihovny zapíše až po první úpravě (UX kap. 9). */
  let dirty = false;
  /** Probíhá překreslení: focusout z odstraněných prvků se ignoruje. */
  let rendering = false;
  /** ⋯ ztratilo fokus bez nového cíle (prohlížeč ho schoval): co obnovit při změně LINE_MORE. */
  /** @type {{ f: { key: string, start: number | null, end: number | null, pos: number }, t: number } | null} */
  let moreLost = null;
  /** Nová varianta z Ctrl+Enter / tlačítka; nezměněná nebo prázdná se po odchodu smaže (UX 4.2). */
  /** @type {{ vid: string, x: string, after: Song } | null} */
  let fresh = null;
  /**
   * Otevřený odkaz nebo soubor s mojí písní (UX sloučení 3.1): moje píseň je otevřená beze změny,
   * lišta nabízí sloučení. Zahodí se zavřením lišty a otevřením jiné písně (loadSong).
   * @type {{ incoming: Song, file: boolean, decoded: { song: Song, warnings: { code: string, count: number }[] } } | null}
   */
  let pendingMerge = null;
  /** Stav po akci, kterou lišta nabízí vrátit (Vrátit funguje jen bez další změny). */
  /** @type {Song | null} */
  let undoable = null;
  /** Knihovna: id → přehled (dekódováno z URL v localStorage). */
  /** @type {{ id: string, t: string, u: number, f: boolean, o?: string, g: string[] }[]} */
  let library = [];
  /** Otevřené pole „+ Štítek“ (UX štítků 2.1): rozepsaný text a zvýrazněný návrh (-1 = žádný). */
  /** @type {{ text: string, active: number } | null} */
  let tagField = null;
  /** Štítek, který píseň už má a uživatel ho zadal znovu: čip na 1 s zabliká (klíč). @type {string | null} */
  let flashTag = null;
  /** Štítky otevřené písně přidané AI (klíče, ✦ u čipu, UX štítků kap. 6). @type {Set<string>} */
  let aiTags = new Set();
  /** Klíč fokusu pro prvek knihovny vytvořený jinde (✦ Připojit AI). @param {HTMLElement | null} el @param {string} key */
  function libKey(el, key) {
    if (el) el.dataset.lfocus = key;
    return el;
  }

  /**
   * Filtr knihovny podle štítků (UX štítků 4.2): rozbalený, vybrané klíče. Výběr si pamatuje jen tato
   * karta (sessionStorage), aby přežil obnovení stránky; obnoví se po prvním načtení knihovny.
   */
  const tagFilter = LC.tagui.createFilter(LC.store.browserSession());
  /** Přejmenování v knihovně: id písně, jejíž název se právě upravuje. */
  /** @type {string | null} */
  let renaming = null;
  /** Spodní panel řádku na telefonu je otevřený. */
  let sheetOpen = false;
  /** popstate už otevřel píseň; následný hashchange se přeskočí. */
  let popping = false;
  /** Adresa už patří jinému záznamu (Zpět/Vpřed, vložený odkaz) a cílová píseň se otevírá:
   * úpravy staré písně mezitím jen do úložiště (store.detach), do adresy ne. */
  let leaving = false;
  /** Nově vzniklý řádek z Enter (nastaví ho funkce předaná act). @type {string | null} */
  let newLineId = null;
  /** Pořadí načtené písně (loadSong) a písně vykreslené v DOM (render). Dokud se liší, patří
   * editor v DOM jiné písni: ID řádků a variant jsou v každé písni pořadová, takže úprava by se
   * zapsala do nové písně. Úpravy se do vykreslení zahazují. */
  let loaded = 0;
  let shown = -1;
  /** Karta kombinace v panelu (UX 5.2); do odkazu nepatří, je to otevřený panel. @type {string | null} */
  let openCombo = null;
  /** Kotva označení řádků pro Shift+klik a Shift+Alt+šipky (UX 5.1). @type {string | null} */
  let markAnchor = null;
  /**
   * Úsek od kotvy z posledního Shift+kliku / Shift+Alt+šipky: base = označení mimo úsek.
   * Další Shift krok od stejné kotvy a konce úsek nahradí (zmenší i zvětší), ostatní označené řádky zůstanou.
   * @type {{ anchor: string, end: string, base: string[] } | null}
   */
  let markSpan = null;
  /** Poslední zkopírovaný odkaz (háček pro smoke). */
  /** @type {string | null} */
  let copied = null;
  /** Otevřený editor poznámky: 'v:<varianta>', 'c:<kombinace>', 's' (vzkaz k písni). @type {string | null} */
  let noteEdit = null;
  /** Poznámky, jejichž text v této písni změnil tento prohlížeč (podpis pak jde za ním, UX 8.1). */
  /** @type {Set<string>} */
  let noteMine = new Set();
  /** Panel Píseň (vzkaz, přehled) i s vybraným řádkem – tlačítko 💬 v hlavičce. */
  let songPanel = false;
  /** Lišta „úložiště je plné“ je vidět. */
  let quotaShown = false;
  /**
   * Otevřená píseň, kterou synchronizace změnila z jiného zařízení, zatímco se v ní psalo: další
   * zápis editoru skončí kopií (CAS ve store) a lišta mluví o jiném zařízení, ne o jiné kartě.
   * @type {Set<string>}
   */
  const remoteChanged = new Set();
  /** Prohlížeč nabídl instalaci (beforeinstallprompt): tip „nainstaluj si lyricon“ dává smysl (UX v1.1 8). */
  let installable = false;
  /**
   * Řádky otevřené písně změněné AI (UX MCP 4.1): id řádku → čas změny a podpis řádku po ní. Značka ✦
   * je vidět, dokud řádek vypadá tak, jak ho AI nechala (úprava uživatelem nebo Zpět ji schová, Znovu vrátí).
   * @type {Map<string, { at: number, sig: string }>}
   */
  let aiLines = new Map();
  /** Písně změněné AI v této kartě (v knihovně „· AI“ do další úpravy uživatelem). */
  /** @type {Set<string>} */
  const aiSongs = new Set();
  /** Vrátit smazání od AI (deleteSong → lišta v aiNotify). @type {Map<string, () => void>} */
  const aiRestore = new Map();
  /** Poslední úhoz nebo vstup uživatele (zápis AI do otevřené písně až v pauze psaní, UX MCP 4.5). */
  let lastInput = 0;
  /** Poslední úprava otevřené písně (act): uživatel právě píše = změna z jiného zařízení se nevpisuje. */
  let lastEdit = 0;
  /** Probíhá skládání znaku (IME). */
  let composing = false;
  /** Výběr v řádku editoru pro Rýmy (UX Rýmy kap. 2): poslední známý, i když fokus odešel do panelu. */
  /** @type {{ lid: string, start: number, end: number } | null} */
  let rhymeSel = null;

  const store = LC.store.createStore({
    storage: LC.store.browserStorage(),
    session: LC.store.browserSession(),
    getHref: () => location.href,
    replaceUrl: (url) => globalThis.history.replaceState(null, '', url),
    onStatus: (s) => {
      showStatus(s);
      if (s === 'saved') noteSaved();
      // Offline: „N změn čeká“ v patičce hned po uložení.
      if (s === 'saved' && cloud) cloud.localSaved();
      quotaNotice(s);
    },
    onConflict: (copy, from) => conflict(copy, from),
  });
  /** Podpis u poznámek zapamatovaný v prohlížeči (UX 8.1). */
  let signState = store.readSign();
  /** Trvalé úložiště prohlížeče (tech v1.1 kap. 7). */
  const persist = LC.persist.createPersist({
    manager: globalThis.navigator && navigator.storage,
    protocol: location.protocol,
    storage: LC.store.browserStorage(),
  });
  const baseToast = LC.dom.createToast($('toast'));
  /**
   * Lišta dole; na telefonu po zobrazení posune řádek s kurzorem nad ni. Místo pod písní pro ten
   * posun (body.bottom-room, app.css) zůstává i po zmizení lišty, jinak by stránka u dna poskočila.
   */
  const toast = {
    /** @type {typeof baseToast.show} */
    show(text, actions, opts = {}) {
      // Během hraní se hlášky aplikace neukazují (UX koncertu 3.4); poslední počká na konec hraní.
      if (stage) {
        stageToast = { text, actions, opts };
        return;
      }
      const onHide = opts.onHide;
      baseToast.show(text, actions, { ...opts, onHide: () => {
        if (onHide) onHide();
        checkRoom();
      } });
      setRoom(true);
      const lid = activeLine();
      if (lid) keepLineVisible(lid);
    },
    hide: () => baseToast.hide(),
    get visible() {
      return baseToast.visible;
    },
  };
  /** @param {boolean} on */
  function setRoom(on) {
    document.body.classList.toggle('bottom-room', on);
    if (on) addEventListener('scroll', checkRoom, { passive: true });
    else removeEventListener('scroll', checkRoom);
  }
  /**
   * Místo pod písní bez lišty odebere, až je celé pod spodní hranou okna (uživatel odscrolloval
   * ode dna): obsah nad ním se nepohne a stránka je pořád delší než okno, takže se ani neposune.
   */
  function checkRoom() {
    if (!document.body.classList.contains('bottom-room') || toast.visible) return;
    const layout = document.querySelector('.layout');
    if (!isNarrow() || !layout || layout.getBoundingClientRect().bottom - ROOM >= innerHeight) setRoom(false);
  }
  /** Jiná píseň nebo jiný pohled: místo pod písní bez lišty už není k ničemu. */
  function dropRoom() {
    if (!toast.visible) setRoom(false);
  }
  /**
   * GitHub (v1.1 krok 3, src/ghui.js): připojení vlastním tokenem a ruční synchronizace. Bez
   * úložiště prohlížeče není co synchronizovat (null).
   */
  const cloudStorage = LC.store.browserStorage();
  const cloud = cloudStorage ? LC.ghui.create({
    storage: /** @type {any} */ (cloudStorage),
    protocol: location.protocol,
    // Přihlášení přes GitHub App (v1.1 kroky 5+6): config.js, původ (callback), sessionStorage pro
    // rozpracované přihlášení, přechod na GitHub ve stejné kartě.
    config: LC.config,
    origin: location.origin,
    session: /** @type {any} */ (LC.store.browserSession()),
    assign: (url) => location.assign(url),
    online: () => navigator.onLine !== false,
    visible: () => document.visibilityState !== 'hidden',
    getHref: () => location.href,
    locks: globalThis.navigator && /** @type {any} */ (navigator).locks,
    flush: async () => {
      await store.flush();
    },
    localIds: () => new Set(library.map((x) => x.id)),
    songCount: () => library.length,
    requestPersist: () => void persist.request().then(persistResult),
    toast: (text, actions, ms) => toast.show(text, actions || [], ms ? { ms } : {}),
    onSynced: (res) => synced(res),
    openSong: (id) => void switchTo(id),
    openId: () => (dirty ? song().id : null),
    txt: (s) => T.toTxt(s),
    // Podpis knihovny obsahuje patičku i syncing, takže se překreslí, jen když se něco změnilo.
    onChange: () => {
      renderLibrary();
      paintStatus(store.status);
      if (document.querySelector('.storage-dialog .persist-row')) void paintPersist();
    },
    deleteAllSongs: () => deleteAllSongs(),
    openDialog: (view) => {
      const open = document.querySelector('dialog.storage-dialog[open]');
      if (open) /** @type {HTMLDialogElement} */ (open).close();
      storageDialog(view);
    },
  }) : null;

  /**
   * Připojení AI (v1.2 krok 3): spojení s mostem lyricon-mcp (src/aiconnect.js), volání nástrojů jde
   * do LC.actions s editorem otevřené písně, UI v src/aiui.js.
   */
  const aiConnector = LC.aiconnect.createConnector({
    session: LC.store.browserSession(),
    toolsHash: () => LC.aiconnect.toolsHash(),
    handle: (name, input, o) => aiHandle(name, input, o.signal),
    readOnly: (name) => {
      const a = LC.actions.get(name);
      return !!(a && a.readOnly);
    },
    permission: () => lnaPermission(),
    onChange: () => aiChanged(),
    onEvent: (ev) => ai.onEvent(ev),
  });
  const ai = LC.aiui.create({
    connector: aiConnector,
    toast: (text, actions) => toast.show(text, actions || []),
    openSong: (id) => void switchTo(id),
    onChange: () => aiChanged(),
    retitle: () => (document.title = ai.alerting ? '(!) Potvrď smazání – Lyricon' : T.songTitle(song()) + ' – Lyricon'),
    restoreFocus: () => {
      const lid = activeLine();
      if (lid && view() === 'e') focusLine(lid);
    },
    location: { protocol: location.protocol, origin: location.origin },
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints || 0,
    copy: (text) => writeClipboard(text).then(() => true, () => false),
    storageKind: () => (cloud && cloud.connected() ? cloud.kind() : null),
  });

  /** Výška spodní lišty Psaní/Čtení na telefonu (app.css .bottom-bar, 52 px + okraj). */
  const BOTTOM_BAR = 56;
  /** Místo pod písní na telefonu, když je vidět lišta dole (body.bottom-room v app.css). */
  const ROOM = 200;

  /** @type {any} */
  let savingTimer = null;
  /** „Ukládám…“ až po ~1 s ukládání, jinak by blikalo při každém písmenu. @param {string} s */
  function showStatus(s) {
    if (s === 'saving') {
      if (savingTimer === null) savingTimer = setTimeout(() => {
        savingTimer = null;
        paintStatus('saving');
      }, 1000);
      return;
    }
    if (savingTimer !== null) clearTimeout(savingTimer);
    savingTimer = null;
    paintStatus(s);
  }
  /** Ukládání do prohlížeče trvá déle než ~1 s (ukazatel GitHubu pak ukáže „Ukládám… ☁“). */
  let localSaving = false;
  /** @param {string} s */
  function paintStatus(s) {
    const el = $('status');
    localSaving = s === 'saving';
    // S připojeným GitHubem říká Uloženo / Ukládám… ukazatel GitHubu (UX v1.0 4.1); chyby úložiště
    // prohlížeče zůstávají tady.
    const cloudOn = !!(cloud && cloud.connected());
    el.textContent = cloudOn && (s === 'saved' || s === 'saving') ? '' : STATUS[s] || '';
    el.classList.toggle('error', s === 'quota' || s === 'no-storage');
    paintCloud();
  }

  /** Poslední stav ukazatele GitHubu (oznámení čtečce jen při přechodu do chyby a z ní). */
  let cloudKind = '';
  /** Jméno úložiště v 1. pádě pro oznámení čtečce (i po odpojení, kdy cloud.names() je null). */
  let cloudNom = 'GitHub';
  /**
   * Ukazatel stavu GitHubu u názvu (UX v1.0 4.1, v2.0 5.1): desktop text, telefon jen ☁⨯ (offline)
   * a ⚠ (chyba); klik = dialog Úložiště a záloha. Bez připojeného GitHubu skrytý.
   */
  function paintCloud() {
    const el = /** @type {HTMLButtonElement | null} */ (document.getElementById('cloud'));
    if (!el) return;
    const st = cloud ? cloud.status() : null;
    const quiet = store.status === 'quota' || store.status === 'no-storage';
    el.classList.toggle('hidden', !st || quiet);
    if (!st) {
      if (cloudKind === 'error') announceCloud(cloudNom + ' odpojen.');
      cloudKind = '';
      return;
    }
    const names = cloud && cloud.names();
    if (names) cloudNom = names.nom;
    const kind = st.kind !== 'error' && localSaving ? 'saving' : st.kind;
    const text = kind === 'saving' && st.kind !== 'saving' ? 'Ukládám… ☁' : st.text;
    el.dataset.kind = kind;
    el.title = st.title;
    // Čtečka: vlastní text stavu (čekání ≠ uloženo v GitHubu), jen místní ukládání podle textu.
    const label = kind === st.kind ? st.label : text.replace(/[☁✓⚠]/g, '').trim();
    el.setAttribute('aria-label', label + (kind === 'error' ? ' – ' + st.title : '') + '. Úložiště a záloha');
    // Ikona místo znaků ☁ ✓ ⚠ (redesign kap. 2): na počítači ikona + text, na iPadu jen ikona,
    // na telefonu jen offline / chyba (CSS).
    const icon = kind === 'error' ? 'warn' : kind === 'offline' ? 'cloudoff' : kind === 'ok' ? 'cloudok' : 'cloud';
    el.dataset.ico = icon;
    el.replaceChildren(h('span', { className: 'cloud-icon', 'aria-hidden': 'true' }, [LC.dom.icon(icon)]), h('span', { className: 'cloud-text', text: iconless(text) }));
    // Z chyby do offline neříkat „zase ukládá“.
    if ((kind === 'error') !== (cloudKind === 'error') && cloudKind !== '') {
      announceCloud(kind === 'error' ? cloudNom + ' neukládá. ' + st.title : kind === 'offline'
        ? (st.transient ? cloudNom + ' teď neodpovídá, změny se odešlou samy později.' : 'Jsi offline, změny počkají v zařízení.') : cloudNom + ' zase ukládá.');
    }
    cloudKind = kind;
  }
  /**
   * Text stavu bez znaků ☁ ✓ ⚠ ⨯ – ty teď kreslí ikona vedle (redesign kap. 8). Texty stavů
   * v ghui.js zůstávají beze změny (popisky, testy logiky).
   * @param {string} text
   */
  function iconless(text) {
    return text.replace(/[☁✓⚠⨯]/g, '').replace(/\s{2,}/g, ' ').trim();
  }

  /** Oznámení čtečce (aria-live jen při přechodu do chyby a z ní). @param {string} text */
  function announceCloud(text) {
    const live = document.getElementById('cloud-live');
    if (live) live.textContent = text;
  }

  /**
   * Lišta nahoře (otevření z odkazu, chyby). Jde zavřít × (kromě trvalé lišty plného úložiště).
   * `sub` = druhý řádek lišty (vzkaz k písni, vynechané kombinace).
   * @typedef {{ label: string, run: () => void, primary?: boolean }} NoticeAction
   * @param {string} text
   * @param {{ error?: boolean, actions?: NoticeAction[], sub?: { text: string, actions?: NoticeAction[], className?: string }[], persistent?: boolean, kind?: string, onDismiss?: () => void }} [opts]
   */
  function notice(text, opts = {}) {
    const el = $('notice');
    el.classList.toggle('hidden', !text);
    el.classList.toggle('error', !!opts.error);
    el.dataset.kind = opts.kind || '';
    if (text && opts.kind !== 'quota') quotaShown = false;
    if (!text) {
      el.replaceChildren();
      return;
    }
    const btn = (/** @type {NoticeAction} */ a) => h('button', { type: 'button', className: a.primary ? 'primary' : '', text: a.label, onclick: () => a.run() });
    el.replaceChildren(
      ...(opts.error ? [LC.dom.icon('warn', 'notice-icon')] : []),
      h('span', { className: 'notice-text', text }),
      ...(opts.actions || []).map(btn),
      ...(opts.persistent ? [] : [h('button', { type: 'button', className: 'close icon', 'aria-label': 'Zavřít lištu', title: 'Zavřít', onclick: () => {
        notice('');
        if (opts.onDismiss) opts.onDismiss();
      } }, [LC.dom.icon('x')])]),
      ...(opts.sub || []).map((x) => h('div', { className: 'notice-sub ' + (x.className || '') }, [h('span', { className: 'notice-text', text: x.text }), ...(x.actions || []).map(btn)])),
    );
  }

  /** Trvalá červená lišta při plném úložišti (UX 10.4); po úspěšném uložení zmizí. @param {string} s */
  function quotaNotice(s) {
    if (s === 'quota' && !quotaShown) {
      notice(QUOTA_TEXT, { error: true, persistent: true, kind: 'quota', actions: [
        { label: 'Stáhnout soubor s písní', run: () => downloadFile() },
        { label: 'Uvolnit místo', run: () => setLibrary(true) },
      ] });
      quotaShown = true;
    } else if (s === 'saved' && quotaShown) {
      quotaShown = false;
      if ($('notice').dataset.kind === 'quota') notice('');
    }
  }

  /** Dialog s chybou otevření (UX 10.4): píseň se neotevře, nic se nezapíše. @param {{ title: string, text: string }} err */
  function errorDialog(err) {
    LC.dom.dialog(err.title, [err.text ? h('p', { text: err.text }) : null], [
      { label: 'Otevřít knihovnu', run: (close) => {
        close();
        setLibrary(true);
      } },
      { label: 'Zavřít', primary: true },
    ], { className: 'error-dialog' });
    const b = /** @type {HTMLElement | null} */ (document.querySelector('.error-dialog .dialog-buttons .primary'));
    if (b) b.focus();
  }

  /**
   * Souběh dvou karet (plán 4.3): jiná karta mezitím uložila tuto píseň, takže store stav této
   * karty uložil jako kopii. Historie se přepíše na kopii (další úpravy jdou do ní).
   * @param {Song} copy @param {string} from původní id
   */
  function conflict(copy, from) {
    if (song().id === from) {
      const when = Date.now();
      history.rebase((x) => {
        if (x.id !== from) return x;
        /** @type {Song} */
        const out = { ...x, id: copy.id, o: from, t: x === song() ? copy.t : LC.store.conflictTitle(x.t, when) };
        delete out.f;
        return out;
      });
      const title = /** @type {HTMLInputElement} */ ($('title'));
      if (document.activeElement !== title) title.value = song().t;
    }
    // Verzi pod původním id přinesla synchronizace z jiného zařízení (UX v1.0 5), ne jiná karta.
    const device = remoteChanged.delete(from);
    if (device) conflictNotice(copy.t, from);
    else notice('Píseň mezitím změnila jiná karta. Aby se nic nepřepsalo, změny z této karty jsou uložené jako kopie „' + copy.t + '“.', {
      kind: 'conflict',
      actions: [{ label: 'Otevřít verzi z jiné karty', run: () => void switchTo(from) }],
    });
    if (cloud) cloud.edited();
    void refreshLibrary();
  }

  /** Lišta souběhu s jiným zařízením u otevřené písně (UX v1.0 5). @param {string} copyTitle @param {string} from */
  function conflictNotice(copyTitle, from) {
    notice('Píseň mezitím změnilo jiné zařízení. Aby se nic nepřepsalo, změny z tohoto zařízení jsou uložené jako kopie „' + copyTitle + '“.', {
      kind: 'conflict',
      actions: [{ label: 'Otevřít verzi z jiného zařízení', run: () => void switchTo(from) }],
    });
  }

  /**
   * Otevřenou píseň smazala jiná karta (smazání v knihovně, Odpojit a smazat písně): editor ji už
   * nesmí další úpravou uložit zpět. Neuložený stav se zahodí, otevře se prázdná píseň a lišta řekne proč.
   */
  /** Kde smazaná píseň zůstala (UX Google Disk kap. 7): historie repa, nebo koš na Disku. */
  function goneWhere() {
    return cloud && cloud.kind() === 'gdrive' ? 'Na Google Disku je v koši.' : 'V historii repa na GitHubu zůstala.';
  }
  function goneElsewhere() {
    const cur = song();
    const t = T.songTitle(cur);
    // Příčina: kopie z odkazu sloučená synchronizací v jiné kartě s původní
    // písní, smazání na jiném zařízení (synchronizace v jiné kartě smazala i záznam, který píseň
    // měla), jinak smazání v jiné kartě (knihovna, Odpojit a smazat).
    const into = cur.f && cur.o && store.urlOf(cur.o) !== null ? cur.o : null;
    const seen = openRec;
    store.drop();
    globalThis.history.replaceState(null, '', location.href.split('#')[0]);
    loadSong(M.createSong(), { dirty: false });
    render();
    void refreshLibrary();
    if (into) {
      notice('Píseň „' + t + '“ už v knihovně je – synchronizace ji spojila s původní písní, proto se tady zavřela.', {
        kind: 'gone',
        actions: [{ label: 'Otevřít', run: () => void switchTo(into) }],
      });
      return;
    }
    const device = () => notice('Píseň „' + t + '“ byla smazána na jiném zařízení, proto se tady zavřela. ' + goneWhere(), { kind: 'gone' });
    const tab = () => notice('Píseň „' + t + '“ byla smazána v jiné kartě, proto se tady zavřela.', { kind: 'gone' });
    // Bez platného záznamu (nepřipojeno, Odpojit a smazat maže záznamy dřív než písně) = jiná karta.
    if (seen === null || isDeletedRec(seen)) return tab();
    // Píseň mizí dřív než záznam, a to v obou případech: synchronizace záznam smaže (jiné zařízení),
    // smazání v knihovně ho označí d (jiná karta). Změna záznamu může přijít o chvíli později.
    const id = cur.id;
    const t0 = Date.now();
    const decide = () => {
      const rec = readRec(id);
      if (rec === null) return device();
      if (rec !== seen || Date.now() - t0 > GONE_WAIT_MS) return tab();
      setTimeout(decide, 50);
    };
    decide();
  }
  /** Jak dlouho goneElsewhere čeká na změnu záznamu synchronizace smazané písně (ms). */
  const GONE_WAIT_MS = 1000;

  /**
   * Záznam synchronizace otevřené písně, jak ho tato karta naposledy viděla (goneElsewhere podle
   * něj pozná smazání na jiném zařízení: událost smazání písně přijde dřív než smazání záznamu).
   * @type {string | null}
   */
  let openRec = null;
  /** @param {string} id */
  function readRec(id) {
    return cloudStorage ? cloudStorage.getItem(LC.sync.REC_PREFIX + id) : null;
  }
  /** @param {string} rec */
  function isDeletedRec(rec) {
    try {
      return !!JSON.parse(rec).d;
    } catch {
      return false;
    }
  }

  /** Jiná karta uložila otevřenou píseň a tato nemá nic rozepsaného: nabídnout načtení. */
  function changedElsewhere() {
    const id = song().id;
    if (!dirty || !store.changedElsewhere(id)) return;
    if (!store.idle) return;
    notice('Píseň se mezitím změnila v jiné kartě.', {
      kind: 'elsewhere',
      actions: [{ label: 'Načíst změny', primary: true, run: () => void reloadFromStorage(id) }],
    });
  }

  /** Načte uloženou verzi otevřené písně (změněnou jinou kartou). @param {string} id */
  async function reloadFromStorage(id) {
    if (song().id !== id) return;
    // Mezitím rozepsaná změna v této kartě: nenačítat (přepsalo by ji). Zápis ji uloží jako kopii
    // a ukáže lištu souběhu, takže uživatel o kopii ví.
    if (!store.idle) {
      notice('');
      void store.flush();
      return;
    }
    const url = store.urlOf(id);
    if (!url) return;
    let s;
    try {
      s = (await LC.codec.decode(url)).song;
    } catch (e) {
      errorDialog(errorOf(e));
      return;
    }
    if (song().id !== id || !store.idle) return;
    store.detach();
    store.adopt(id, url);
    globalThis.history.replaceState(null, '', LC.codec.withFragment(location.href, LC.codec.extractFragment(url)));
    loadSong(s);
    notice('');
    render();
  }

  function song() {
    return history.present;
  }

  function isNarrow() {
    return matchMedia(NARROW).matches;
  }

  // ---------- změny ----------

  /**
   * Provede operaci (nebo řetěz operací jako jeden krok Zpět) a naplánuje uložení.
   * @param {{ type: string, [k: string]: any } | ((s: Song) => Song)} op
   * @param {{ merge?: string, hold?: boolean, render?: boolean }} [opts]
   * @returns {{ song: Song, created: string[] } | null}
   */
  function act(op, opts = {}) {
    if (shown !== loaded) return null;
    let res;
    try {
      res = typeof op === 'function' ? { song: op(song()), created: [] } : LC.ops.apply(song(), op);
    } catch (e) {
      if (e instanceof U.LcError && e.code === 'limit') {
        notice('Píseň by byla příliš velká – dosáhla limitu.', { error: true });
        return null;
      }
      throw e;
    }
    history.commit(res.song, opts.merge, opts.hold);
    if (aiSongs.delete(res.song.id)) librarySig = '';
    // První úprava v této relaci: požádat o trvalé úložiště (z akce uživatele, tech v1.1 kap. 7).
    // Firefox se ptá vlastním dialogem: tam jen z klidných akcí (záloha, připojení GitHubu), ne při
    // psaní (UX v2.0 kap. 9).
    if (!FIREFOX) void persist.request({ once: true }).then(persistResult);
    if (undoable) {
      undoable = null;
      toast.hide();
    }
    changed(opts.render !== false);
    return res;
  }

  /** Změna UI stavu (pohled, vybraný řádek): do URL ano, do historie Zpět ne. @param {UiState} ui */
  function setUi(ui) {
    if (shown !== loaded) return;
    history.setUi(LC.ops.apply(song(), { type: 'setUi', ui }).song);
    if (dirty) persistLater(true);
  }

  /** Naplánuje uložení otevřené písně. `ui`: jen pohled nebo výběr. @param {boolean} [ui] */
  function persistLater(ui) {
    store.schedule(song(), { ui });
    if (leaving) store.detach();
  }

  /** @param {boolean} rerender */
  function changed(rerender) {
    dirty = true;
    lastEdit = Date.now();
    persistLater();
    if (cloud) cloud.edited();
    if (rerender) render();
    else updateTools();
  }

  /**
   * Lišta s Vrátit po akci (smazání části, varianty, vložení textu). Vrátit = Zpět, jen dokud
   * nepřišla další změna.
   * @param {string} text @param {{ label: string, run: () => void }[]} [more]
   */
  function undoToast(text, more = []) {
    const after = song();
    toast.show(text, [{ label: 'Vrátit', run: () => {
      if (song() === after) undo();
    } }, ...more], { onHide: () => {
      if (undoable === after) undoable = null;
    } });
    undoable = after;
  }

  // ---------- hlasy a Rozhodnuto (UX hlasování kapely) ----------

  /** Titulek zamčeného přepínače rozhodnutého řádku. */
  const DECIDED_LOCK = 'Řádek je rozhodnutý – nejdřív zruš rozhodnutí.';
  /** Řádek, u kterého jsou v panelu rozbalené ostatní varianty rozhodnutého řádku. @type {string | null} */
  let decidedOpen = null;
  /** Co panel naposled ukázal (id písně + řádek, '' = jiný obsah): rozbalení platí do jeho změny. */
  let panelShows = '';
  /** Písně, kde uživatel v dialogu Podepiš zvolil Bez jména: do reloadu se dialog neukáže. @type {Set<string>} */
  const signSkipped = new Set();
  /** Otevřený dialog Hlasy (překreslí se s písní, i po Vrátit). @type {{ paint: () => void } | null} */
  let votesDlg = null;

  /** Moje iniciály (stejné jako podpis poznámek, lyricon:sign; může být prázdné). */
  function me() {
    return signState.sign;
  }

  /** Uloží moje iniciály (poznámky i hlasy). @param {string} sign */
  function setSign(sign) {
    signState = { sign, set: true };
    store.writeSign(sign);
  }

  /** @typedef {{ variant: string, combo?: undefined } | { combo: string, variant?: undefined }} VoteTarget */

  /** @param {VoteTarget} t */
  function targetKey(t) {
    return t.combo !== undefined ? 'c:' + t.combo : 'v:' + t.variant;
  }

  /** Varianta / kombinace, ke které hlas patří (nebo undefined, když zmizela). @param {Song} s @param {VoteTarget} t */
  function targetOf(s, t) {
    if (t.combo !== undefined) return M.combos(s).find((c) => c.i === t.combo);
    return U.has(s.a, /** @type {string} */ (t.variant)) ? s.a[/** @type {string} */ (t.variant)] : undefined;
  }

  /**
   * Srdíčko = můj hlas (UX hlasování 4.2): plné = můj hlas tam je; prázdné zlaté = hlasovali jiní.
   * `gone` se zavolá, když srdíčko po klepnutí zmizelo úplně (byl to poslední hlas).
   * @param {{ h?: number, hb?: string[] }} o @param {VoteTarget} t @param {string} label
   * @param {{ focus?: string, gone?: () => void }} [opts]
   */
  function heartButton(o, t, label, opts = {}) {
    const sign = me();
    const v = T.voteView(o, sign);
    const key = opts.focus || 'heart:' + targetKey(t);
    const title = !sign ? (v.others ? 'Přidat můj hlas' : 'Líbí se mi') : v.mine ? (v.others ? 'Odebrat můj hlas' : 'Tvůj hlas (' + sign + ')') : 'Přidat můj hlas';
    return h('button', {
      type: 'button', className: 'heart' + (v.mine ? ' on' : '') + (!v.mine && v.others ? ' others' : ''),
      'aria-pressed': String(v.mine), 'aria-label': label, title, dataset: { focus: key },
      onclick: () => {
        if (toggleVote(t, key) === 'gone' && opts.gone) opts.gone();
      },
    }, [LC.dom.icon(v.mine ? 'heartf' : 'heart')]);
  }

  /**
   * Text hlasů „3 · ty, JN, PM“ hned za srdíčkem (UX hlasování 4.2): jen když hlasoval i někdo jiný.
   * Klepnutí otevře dialog Hlasy.
   * @param {{ h?: number, hb?: string[] }} o @param {VoteTarget} t
   */
  function votesButton(o, t) {
    const v = T.voteView(o, me());
    if (!o.h || !v.others) return null;
    const key = 'votes:' + targetKey(t);
    const more = v.names.length - 3;
    /** @type {Node[]} */
    const nodes = [document.createTextNode(v.n + ' · ')];
    v.names.slice(0, 3).forEach((x, i) => {
      if (i) nodes.push(document.createTextNode(', '));
      nodes.push(x === 'ty' ? h('strong', { text: 'ty' }) : document.createTextNode(x));
    });
    if (more > 0) nodes.push(document.createTextNode(' +' + more));
    return h('button', {
      type: 'button', className: 'votes', 'aria-label': v.label + '. Zobrazit hlasy', title: v.label, dataset: { focus: key },
      onclick: () => openVotes(t, key),
    }, [h('span', { className: 'votes-text' }, nodes)]);
  }

  /**
   * Klepnutí na srdíčko (UX hlasování kap. 2): s iniciálami přidá / odebere jen můj hlas (hlas bez jména
   * převezme s lištou Vrátit); bez iniciál prosté srdíčko jako dřív, v kapelní písni nebo u varianty s
   * jmény nejdřív dialog Podepiš svůj hlas. Vrací 'gone', když srdíčko zmizelo úplně.
   * @param {VoteTarget} t @param {string} [back] klíč fokusu, kam se vrátit po dialogu
   * @param {boolean} [inVotes] z otevřeného dialogu Hlasy: převzetí bez lišty (Vrátit nabídne dialog)
   * @returns {'' | 'gone'}
   */
  function toggleVote(t, back, inVotes) {
    const s = song();
    const o = targetOf(s, t);
    if (!o) return '';
    const sign = me();
    const v = T.voteView(o, sign);
    const named = M.voters(o).length;
    const heartOp = (/** @type {boolean} */ on) => (t.combo !== undefined ? { type: 'setComboHeart', combo: t.combo, h: on } : { type: 'setHeart', variant: t.variant, h: on });
    const voteOp = (/** @type {boolean} */ on) => ({ type: 'setVote', ...(t.combo !== undefined ? { combo: t.combo } : { variant: t.variant }), by: sign, on });
    /** @param {unknown} res @param {boolean} added @param {string} [more] @returns {'' | 'gone'} */
    const done = (res, added, more = '') => {
      if (!res) return '';
      const cur = targetOf(song(), t);
      const n = cur ? M.votes(cur) : 0;
      announce((added ? 'Hlas přidán, ' : 'Hlas odebrán, ') + T.count(n, ['hlas', 'hlasy', 'hlasů']) + '.' + more);
      return n === 0 ? 'gone' : '';
    };
    if (!sign) {
      if (v.mine) return done(act(heartOp(false)), false);
      if (named || (M.isBandSong(s) && !signSkipped.has(s.id))) {
        signDialog(t, back || 'heart:' + targetKey(t), !named);
        return '';
      }
      return done(act(heartOp(true)), true);
    }
    if (v.mine) return done(act(voteOp(false)), false);
    if (!v.anon && named >= U.LIMITS.voters) {
      toast.show('U jednoho srdíčka může být nejvýš ' + U.LIMITS.voters + ' hlasů.');
      return '';
    }
    const res = act(voteOp(true));
    if (res && v.anon && !inVotes) undoToast('Srdíčko bez jména je teď tvůj hlas (' + sign + ').');
    return done(res, true, v.anon && inVotes ? ' Srdíčko bez jména je teď tvůj hlas.' : '');
  }

  /**
   * Dialog Podepiš svůj hlas (UX hlasování 4.4): bez iniciál v kapelní písni. Hlasovat uloží iniciály
   * a dá hlas; Bez jména (jen když varianta ještě nemá jména) = prosté srdíčko a v té písni už se neptá.
   * @param {VoteTarget} t @param {string} back @param {boolean} canAnon
   */
  function signDialog(t, back, canAnon) {
    const id = song().id;
    /** @type {HTMLButtonElement | null} */
    let ok = null;
    /** @param {() => void} close */
    const vote = (close) => {
      const c = U.cleanSign(input.value);
      if (!c) return;
      setSign(c);
      close();
      if (song().id === id) toggleVote(t, back);
    };
    const input = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', className: 'sign-input', placeholder: 'např. TK', size: 8, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters',
      'aria-describedby': 'sign-hint',
      oninput: () => {
        const c = U.cleanSign(input.value);
        if (input.value !== c) input.value = c;
        if (ok) ok.disabled = !c;
      },
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          vote(() => dlg.close());
        }
      },
    }));
    const dlg = LC.dom.dialog('Podepiš svůj hlas', [
      h('p', { text: 'V této písni hlasuje víc lidí. Podle iniciál pozná, kdo co vybral.' }),
      h('label', { className: 'sign-label' }, [h('span', { text: 'Tvoje iniciály' }), input]),
      h('p', { id: 'sign-hint', className: 'hint', text: '1–3 písmena. Máte v kapele stejné? Přidej třetí písmeno (JNO). Uvidí je každý, komu píseň pošleš.' }),
    ], [
      canAnon ? { label: 'Bez jména', run: (close) => {
        close();
        signSkipped.add(id);
        if (song().id !== id) return;
        const res = act(t.combo !== undefined ? { type: 'setComboHeart', combo: t.combo, h: true } : { type: 'setHeart', variant: t.variant, h: true });
        if (res) announce('Hlas přidán, 1 hlas.');
      } } : { label: 'Zrušit' },
      { label: 'Hlasovat', primary: true, run: vote },
    ], { className: 'sign-dialog', onClose: () => setTimeout(() => focusKey(back), 0) });
    ok = /** @type {HTMLButtonElement | null} */ (dlg.querySelector('.dialog-buttons .primary'));
    if (ok) ok.disabled = true;
    input.focus();
  }

  /**
   * Dialog Hlasy (UX hlasování 4.3): kdo hlasoval, odebrat cizí hlas (lišta Vrátit), můj hlas
   * přidat / odebrat, pole Tvoje iniciály. Odebráním posledního hlasu se zavře (fokus na srdíčko).
   * @param {VoteTarget} t @param {string} back
   */
  function openVotes(t, back) {
    const s0 = song();
    const o0 = targetOf(s0, t);
    if (!o0) return;
    let title = '';
    let quote = '';
    if (t.combo !== undefined) title = 'Hlasy · kombinace „' + T.comboName(/** @type {Combo} */ (o0)) + '“';
    else {
      const lid = /** @type {string} */ (M.lineOfVariant(s0).get(t.variant));
      title = 'Hlasy · varianta ' + (s0.r[lid].v.indexOf(t.variant) + 1);
      quote = '„' + (/** @type {Variant} */ (o0)).x + '“';
    }
    const top = h('div', { className: 'votes-top' });
    const list = h('ul', { className: 'votes-list' });
    const input = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', className: 'sign-input', value: me(), placeholder: 'např. TK', size: 8, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters',
      oninput: () => {
        const c = U.cleanSign(input.value);
        if (input.value !== c) input.value = c;
        setSign(c);
        render();
      },
    }));
    let gone = false;
    /**
     * Poslední odebraný hlas v otevřeném dialogu: na jeho místě řádek „odebrán“ s Vrátit.
     * `after` = píseň hned po odebrání; Vrátit platí, jen dokud nepřišla další změna. `took` = moje
     * iniciály, když jsem převzal hlas bez jména (řádek „je teď tvůj hlas“, Vrátit = zase prosté srdíčko).
     * @type {{ who: string | null, at: number, after: Song, took?: string } | null}
     */
    let removed = null;
    const heartKeys = ['heart:' + targetKey(t), t.combo !== undefined ? 'fav-combo-heart:' + t.combo : 'fav-heart:' + t.variant];
    const whoText = (/** @type {string | null} */ who) => (who === null ? 'bez jména' : who);
    const dlg = LC.dom.dialog(title, [
      quote ? h('p', { className: 'votes-quote', text: quote }) : null,
      top,
      list,
      h('label', { className: 'sign-label votes-sign' }, [h('span', { text: 'Tvoje iniciály' }), input]),
      h('p', { className: 'hint', text: 'Stejné iniciály se píšou k tvým poznámkám. Uvidí je každý, komu píseň pošleš.' }),
    ], [{ label: 'Hotovo', primary: true }], {
      className: 'votes-dialog',
      onClose: () => {
        votesDlg = null;
        // Nevrácené odebrání: po zavření lišta s Vrátit jako dřív.
        if (removed && song() === removed.after) {
          undoToast(removed.took ? 'Srdíčko bez jména je teď tvůj hlas (' + removed.took + ').' : 'Hlas ' + whoText(removed.who) + ' odebrán.');
        }
        removed = null;
        setTimeout(() => {
          const keys = gone ? heartKeys : [back, ...heartKeys];
          const key = keys.find((k) => document.querySelector('[data-focus="' + CSS.escape(k) + '"]'));
          if (key) focusKey(key);
        }, 0);
      },
    });
    /** @param {string} text @param {string} label @param {() => void} run @param {boolean} [primary] */
    const btn = (text, label, run, primary) => h('button', { type: 'button', className: primary ? 'primary' : 'votes-remove', text, 'aria-label': label, onclick: run });
    /** @param {string} sel */
    const focusIn = (sel) => {
      const el = /** @type {HTMLElement | null} */ (dlg.querySelector(sel));
      if (el) el.focus();
    };
    /**
     * Odebere cizí hlas (null = hlas bez jména). Řádek zůstane na místě jako „odebrán“ s Vrátit.
     * @param {string | null} who @param {number} at
     */
    const removeVote = (who, at) => {
      const op = who === null
        ? (t.combo !== undefined ? { type: 'setComboHeart', combo: t.combo, h: false } : { type: 'setHeart', variant: t.variant, h: false })
        : { type: 'setVote', ...(t.combo !== undefined ? { combo: t.combo } : { variant: t.variant }), by: who, on: false };
      if (!act(op)) return;
      if (!dlg.open) return;
      removed = { who, at, after: song() };
      paint();
      if (gone) return; // poslední hlas: dialog se zavře a Vrátit nabídne lišta
      const text = 'Hlas ' + whoText(who) + ' odebrán.';
      announce(text);
      focusIn('.votes-row.removed button');
    };
    const restore = () => {
      const r = removed;
      removed = null;
      if (!r || song() !== r.after) return paint();
      undo();
      paint();
      announce('Hlas ' + whoText(r.who) + ' vrácen.');
      if (r.took) focusIn('.votes-top button');
      else focusIn('.votes-row button[aria-label="' + CSS.escape('Odebrat hlas ' + whoText(r.who)) + '"]');
    };
    // Tlačítko Přidat můj hlas zmizí (už hlasuji): fokus na Odebrat můj hlas v novém řádku.
    // Převzetí hlasu bez jména: řádek bez jména zůstane pod mým jako „je teď tvůj hlas“ s Vrátit.
    const addMine = () => {
      const o = targetOf(song(), t);
      const sign = me();
      const took = !!o && T.voteView(o, sign).anon;
      const before = song();
      toggleVote(t, back, true);
      if (!dlg.open) return;
      if (took && song() !== before) {
        removed = { who: null, at: 1, after: song(), took: sign };
        paint();
      }
      focusIn('.votes-row.mine button');
    };
    const paint = () => {
      const o = targetOf(song(), t);
      if (!o || !o.h) {
        gone = true;
        if (dlg.open) queueMicrotask(() => dlg.open && dlg.close());
        return;
      }
      // Jiná změna (i jinde) odebrání potvrdí – řádek „odebrán“ zmizí.
      if (removed && song() !== removed.after) removed = null;
      const sign = me();
      const v = T.voteView(o, sign);
      const who = M.voters(o);
      // Překreslení (i změnou odjinud) nesmí shodit fokus z dialogu: stejné tlačítko podle aria-label,
      // jinak tlačítko ve stejném řádku, jinak první tlačítko dialogu.
      const active = document.activeElement;
      const keep = active instanceof HTMLElement && (top.contains(active) || list.contains(active))
        ? { el: active, label: active.getAttribute('aria-label'), row: [...list.children].indexOf(/** @type {Element} */ (active.closest('li'))) }
        : null;
      top.replaceChildren(...(sign && !v.mine ? [btn('Přidat můj hlas', 'Přidat můj hlas', addMine, true)] : []));
      /** @type {HTMLElement[]} */
      const rows = [];
      if (v.mine && sign && who.includes(sign)) {
        rows.push(h('li', { className: 'votes-row mine' }, [h('span', { className: 'votes-who' }, [h('strong', { text: sign }), document.createTextNode(' (ty)')]), btn('Odebrat můj hlas', 'Odebrat můj hlas', () => {
          toggleVote(t, back);
          // Můj hlas se vrací tlačítkem Přidat můj hlas nahoře.
          if (dlg.open) focusIn('.votes-top button');
        })]));
      }
      for (const x of who) {
        if (x === sign) continue;
        const at = rows.length;
        rows.push(h('li', { className: 'votes-row' }, [h('span', { className: 'votes-who', text: x }), btn('Odebrat', 'Odebrat hlas ' + x, () => removeVote(x, at))]));
      }
      if (v.anon) {
        const at = rows.length;
        rows.push(h('li', { className: 'votes-row anon' }, [
          h('span', { className: 'votes-who' }, [document.createTextNode('bez jména'), h('span', { className: 'hint', text: 'Srdíčko ze starší verze nebo od někoho bez iniciál.' })]),
          btn('Odebrat', 'Odebrat hlas bez jména', () => removeVote(null, at)),
        ]));
      }
      if (removed) {
        const name = whoText(removed.who);
        rows.splice(Math.min(removed.at, rows.length), 0, h('li', { className: 'votes-row removed' }, [
          h('span', { className: 'votes-who', text: removed.took ? 'Srdíčko bez jména je teď tvůj hlas.' : 'Hlas ' + name + ' odebrán.' }),
          btn('Vrátit', 'Vrátit hlas ' + name, restore),
        ]));
      }
      list.replaceChildren(...rows);
      if (keep && !keep.el.isConnected) {
        const all = /** @type {HTMLElement[]} */ ([...dlg.querySelectorAll('.votes-top button, .votes-list button')]);
        const row = keep.row >= 0 && list.children.length ? list.children[Math.min(keep.row, list.children.length - 1)] : null;
        const el = all.find((b) => b.getAttribute('aria-label') === keep.label) ||
          /** @type {HTMLElement | null} */ (row && row.querySelector('button')) || /** @type {HTMLElement | null} */ (dlg.querySelector('button'));
        if (el) el.focus();
      }
    };
    votesDlg = { paint };
    paint();
    const first = /** @type {HTMLElement | null} */ (dlg.querySelector('.votes-top button, .votes-list button'));
    if (first) first.focus();
  }

  /**
   * Rozhodnuto zapnout / zrušit (UX hlasování 4.5). Po zapnutí fokus na Zrušit rozhodnutí, po zrušení
   * na přepínač používané varianty (z Psaní zpět do řádku).
   * @param {string} lid @param {boolean} on @param {boolean} [toLine]
   */
  function decide(lid, on, toLine) {
    if (!act({ type: 'setDecided', line: lid, d: on })) return;
    decidedOpen = null;
    announce(on ? 'Rozhodnuto.' : 'Rozhodnutí zrušeno.');
    if (toLine) return focusLine(lid);
    if (on) return focusKey('undecide:' + lid);
    const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="' + CSS.escape('main:' + song().r[lid].m) + '"]'));
    if (el) el.focus();
  }

  /** Pokus přepnout znění rozhodnutého řádku: lišta s Zrušit rozhodnutí. @param {string} lid */
  function decidedToast(lid) {
    const inLine = !!document.activeElement && /** @type {HTMLElement} */ (document.activeElement).dataset.focus === 'line:' + lid;
    toast.show('Řádek je rozhodnutý.', [{ label: 'Zrušit rozhodnutí', run: () => decide(lid, false, inLine) }]);
  }

  function updateTools() {
    /** @type {HTMLButtonElement} */ ($('undo')).disabled = !history.canUndo;
    /** @type {HTMLButtonElement} */ ($('redo')).disabled = !history.canRedo;
  }

  // ---------- vykreslení ----------

  /** @returns {'e' | 'f' | 'r'} */
  function view() {
    const ui = song().ui;
    return ui && (ui.w === 'r' || ui.w === 'f') ? ui.w : 'e';
  }

  function render() {
    rendering = true;
    chordStale = false;
    try {
      const s = song();
      shown = loaded;
      const focus = rememberFocus();
      const title = /** @type {HTMLInputElement} */ ($('title'));
      if (title.value !== s.t) title.value = s.t;
      document.title = ai.alerting ? '(!) Potvrď smazání – Lyricon' : T.songTitle(s) + ' – Lyricon';
      ai.paintIndicator($('ai-ind'));
      const w = view();
      document.querySelectorAll('button[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset.view === w)));
      document.body.dataset.mode = w;
      $('editor').classList.toggle('hidden', w !== 'e');
      $('reader').classList.toggle('hidden', w !== 'r');
      $('favs').classList.toggle('hidden', w !== 'f');
      $('editor').classList.remove('previewing');
      const chipRows = chipScroll();
      $('editor').replaceChildren();
      $('reader').replaceChildren();
      $('favs').replaceChildren();
      if (w === 'e') {
        $('editor').replaceChildren(
          renderTags(s),
          ...s.p.map((part, pi) => renderPart(s, part, pi)),
          h('button', { type: 'button', className: 'add-part', onclick: () => addPart() }, [LC.dom.icon('plus'), h('span', { text: 'Přidat část' })]),
        );
      } else if (w === 'f') renderFavs(s);
      else renderReader(s);
      renderPanel(s);
      renderMarkbar(s);
      LC.dom.autosize($('editor').querySelectorAll('textarea.text'));
      LC.dom.fitWidth($('editor').querySelectorAll('input.part-title'));
      if (w === 'e') paintNear($('editor'));
      if (chordView(s).on) fixChordLabels($(w === 'e' ? 'editor' : w === 'f' ? 'favs' : 'reader'));
      restoreChipScroll(chipRows);
      renderLibrary();
      updateTools();
      updateStressTools();
      updateChordTools();
      restoreFocus(focus);
      stressTip(s);
      if (votesDlg) votesDlg.paint();
      // Bublina zápisu akordu bez svého pole (jiná píseň, pohled, smazaný řádek) zmizí bez uložení.
      if (chordEd) {
        if (chordEdField()) placeChordEd();
        else dropChordEd();
      }
    } finally {
      rendering = false;
    }
  }

  /**
   * Vodorovný posun řádků čipů (na telefonu se čipy posouvají do strany). Překreslení řádek
   * vytvoří znovu a posun by spadl na začátek – přepnutý čip by utekl z obrazovky.
   * @returns {Map<string, number>} id části → scrollLeft
   */
  function chipScroll() {
    const out = new Map();
    for (const el of $('editor').querySelectorAll('.part[data-part] .chips')) {
      const pid = /** @type {HTMLElement} */ (el.closest('.part')).dataset.part;
      if (el.scrollLeft && pid) out.set(pid, el.scrollLeft);
    }
    return out;
  }

  /** @param {Map<string, number>} rows */
  function restoreChipScroll(rows) {
    for (const [pid, left] of rows) {
      const el = $('editor').querySelector('.part[data-part="' + CSS.escape(pid) + '"] .chips');
      if (el) el.scrollLeft = left;
    }
  }

  /**
   * Přepnutí kombinace nechá čip na stejném místě obrazovky (svisle i v řádku čipů), ať se
   * přepíná z čipu, z karty kombinace nebo z panelu řádku. Bez scrollIntoView – jen posun
   * o rozdíl polohy čipu před a po změně.
   * @template T @param {string} cid @param {() => T} run @returns {T}
   */
  function keepChip(cid, run) {
    const sel = '#editor .chip[data-combo="' + CSS.escape(cid) + '"]';
    const old = document.querySelector(sel);
    const was = old && old.getClientRects().length ? old.getBoundingClientRect() : null;
    const res = run();
    const el = was && document.querySelector(sel);
    if (!was || !el || !el.getClientRects().length) return res;
    const row = /** @type {HTMLElement | null} */ (el.closest('.chips'));
    const now = el.getBoundingClientRect();
    if (row && Math.abs(now.left - was.left) > 0.5) row.scrollLeft += now.left - was.left;
    const dy = el.getBoundingClientRect().top - was.top;
    if (Math.abs(dy) > 0.5) scrollBy({ top: dy, behavior: 'instant' });
    return res;
  }

  /** @param {Song} s @param {Part} part @param {number} pi */
  function renderPart(s, part, pi) {
    const menuBtn = h('button', {
      type: 'button', className: 'part-menu icon', 'aria-label': 'Možnosti části ' + part.t,
      'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Název, přesun, duplikát, smazání',
      onclick: (/** @type {Event} */ e) => partMenu(/** @type {HTMLElement} */ (e.currentTarget), part.i),
    }, [LC.dom.icon('down')]);
    const d = marks(s);
    const allMarked = part.r.every((l) => d.includes(l));
    const chips = M.combos(s).filter((c) => M.comboHome(s, c) === part.i);
    return h('section', { className: 'part', dataset: { part: part.i } }, [
      h('div', { className: 'part-head' }, [
        h('input', {
          type: 'text', className: 'part-title', value: part.t, 'aria-label': 'Název části', spellcheck: 'false',
          dataset: { focus: 'part:' + part.i },
          oninput: (/** @type {Event} */ e) => {
            act({ type: 'renamePart', part: part.i, t: inputValue(e) }, { merge: 'part:' + part.i, render: false });
            LC.dom.fitWidth([/** @type {HTMLInputElement} */ (e.target)]);
          },
          onkeydown: (/** @type {KeyboardEvent} */ e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown') {
              e.preventDefault();
              focusLine(part.r[0], 0);
            }
          },
        }),
        menuBtn,
        chips.length ? h('div', { className: 'chips', role: 'group', 'aria-label': 'Kombinace v části ' + part.t }, chips.map((c) => renderChip(s, c))) : null,
        h('button', {
          type: 'button', className: 'select-part', text: allMarked && d.length ? 'Zrušit výběr části' : 'Vybrat část',
          title: 'Označit celou část pro kombinaci', onclick: () => markPart(part.i),
        }),
      ]),
      ...part.r.map((lid, k) => renderLine(s, part, pi, lid, k)),
    ]);
  }

  /** @param {Song} s @param {Part} part @param {number} pi @param {string} lid @param {number} k */
  function renderLine(s, part, pi, lid, k) {
    const line = s.r[lid];
    const main = s.a[line.m];
    const n = line.v.length;
    const selected = !!(s.ui && s.ui.s === lid);
    const d = marks(s);
    const marked = d.includes(lid);
    const inCombos = M.combosWithLine(s, lid);
    const used = inCombos.some((c) => M.isComboActive(s, c));
    const hasNote = line.v.some((v) => !!s.a[v].n);
    const aiRec = aiLines.get(lid);
    const aiAt = aiRec && aiRec.sig === lineSig(s, lid) ? aiRec.at : 0;
    const syl = sylOn(s) ? sylInfo(s, main) : null;
    const chords = lineChords(s, line.m, lid);
    const votes = T.voteView(main, me());
    const label = part.t + ', řádek ' + (k + 1) + (n > 1 ? ', ' + T.count(n, ['varianta', 'varianty', 'variant']) : '') + (line.d ? ', rozhodnuto' : '') +
      (inCombos.length ? ', ' + T.inCombos(inCombos.length) : '') + (hasNote ? ', poznámka' : '') +
      (main.h ? (votes.n > 1 ? ', ' + T.count(votes.n, ['hlas', 'hlasy', 'hlasů']) : ', líbí se mi') : '') + (marked ? ', označený' : '') +
      (aiAt ? ', změnila AI' : '') + sylLabel(syl);
    const margin = d.length
      // Rozpracovaný výběr: v okraji zaškrtávátka u všech řádků (UX 5.1, na telefonu 44×44 px).
      ? h('button', {
        type: 'button', className: 'count check', role: 'checkbox', 'aria-checked': String(marked), text: marked ? '✓' : '',
        title: 'Označit řádek pro kombinaci (Shift+klik = úsek)', 'aria-label': 'Označit řádek ' + (k + 1) + ' (' + part.t + ')',
        onclick: (/** @type {MouseEvent} */ e) => marginClick(e, lid),
      })
      : h('button', {
        // Rozhodnutý řádek: ✓ místo počtu variant (UX hlasování 4.1), i u řádku s jednou variantou.
        type: 'button', className: 'count' + (line.d ? ' decided' : ''), text: line.d ? '' : n > 1 ? String(n) : '1',
        title: (line.d ? 'Rozhodnuto – ' : '') + 'Možnosti řádku – varianty (Shift/Ctrl+klik označí řádky pro kombinaci)',
        'aria-label': 'Možnosti řádku ' + (k + 1) + ': ' + (line.d ? 'rozhodnuto, ' : '') + T.count(n, ['varianta', 'varianty', 'variant']),
        onclick: (/** @type {MouseEvent} */ e) => marginClick(e, lid),
      }, line.d ? [LC.dom.icon('check')] : []);
    return h('div', { className: 'line' + (selected ? ' selected' : '') + (n > 1 ? ' multi' : '') + (marked ? ' marked' : '') + (aiAt ? ' ai' + (Date.now() - aiAt < 3000 ? ' ai-fresh' : '') : '') + (chords.length || (chordEd && !chordEd.card && chordEd.lid === lid) ? ' has-chords' : ''), dataset: { line: lid } }, [
      margin,
      // ✦ = řádek změnila AI (UX MCP 4.1), do další úpravy uživatelem; text je i v popisku řádku.
      h('span', { className: 'ai-mark', text: aiAt ? '✦' : '', title: aiAt ? 'Změnila AI' : '', 'aria-hidden': 'true' }),
      stressWrap(/** @type {HTMLTextAreaElement} */ (h('textarea', {
        className: 'text', rows: 1, value: main.x, 'aria-label': label, spellcheck: 'true',
        placeholder: pi === 0 && k === 0 && s.p.length === 1 && part.r.length === 1 ? 'Začni psát… nebo vlož celý text (Ctrl+V)' : '',
        dataset: { focus: 'line:' + lid },
        onfocus: () => {
          select(lid, false);
          if (isNarrow()) keepLineVisible(lid);
        },
        oninput: (/** @type {Event} */ e) => {
          const el = /** @type {HTMLTextAreaElement} */ (e.target);
          LC.dom.singleLine(el);
          clearAiMark(lid);
          const vid = song().r[lid].m;
          act({ type: 'setText', variant: vid, x: el.value }, { merge: 'text:' + lid, render: false });
          if (!(/** @type {InputEvent} */ (e).isComposing)) syncField(el, song().a[vid].x);
          // Psaní v editoru = oprava používané varianty, hned i v kartě panelu.
          const card = /** @type {HTMLTextAreaElement | null} */ (document.querySelector('[data-focus="variant:' + vid + '"]'));
          if (card) card.value = song().a[vid].x;
          LC.dom.autosize(card ? [el, card] : [el]);
          paintLayers(card ? [el, card] : [el]);
          updateSyl(lid);
        },
        oncompositionend: (/** @type {Event} */ e) => {
          const cur = song().r[lid];
          if (cur) syncField(/** @type {HTMLTextAreaElement} */ (e.target), song().a[cur.m].x);
          paintLayer(/** @type {HTMLTextAreaElement} */ (e.target));
        },
        onkeydown: (/** @type {KeyboardEvent} */ e) => lineKey(e, lid),
        onpaste: (/** @type {ClipboardEvent} */ e) => linePaste(e, lid),
      })), 'line-wrap', chords),
      // ♥ = používaná varianta má aspoň jeden hlas, za ním počet od 2 hlasů (UX hlasování 4.1).
      h('span', {
        className: 'mark', 'aria-hidden': 'true',
        title: !main.h ? '' : votes.names.some((x) => x !== 'ty') ? 'Používaná varianta: ' + T.count(votes.n, ['hlas', 'hlasy', 'hlasů']) + ' (' + votes.names.join(', ') + ')' : 'Používaná varianta se ti líbí',
      }, main.h ? [LC.dom.icon('heartf'), ...(votes.n > 1 ? [h('span', { className: 'mark-n', text: String(votes.n) })] : [])] : []),
      // 💬 = některá varianta řádku má poznámku (UX 3.4); iniciály jen tam, kde je vidět text.
      h('span', { className: 'note-mark', title: hasNote ? 'Řádek má poznámku' : '', 'aria-hidden': 'true' }, hasNote ? [LC.dom.icon('note')] : []),
      // ⛓N = řádek je v N kombinacích, zelené, když je některá z nich použitá (UX 3.4).
      h('span', {
        className: 'chain' + (used ? ' on' : ''), 'aria-hidden': 'true',
        title: inCombos.length ? 'Řádek je ' + T.inCombos(inCombos.length) + (used ? ', některá je použitá' : '') : '',
      }, inCombos.length ? [LC.dom.chainIcon(), document.createTextNode(String(inCombos.length))] : []),
      // Počet slabik používané varianty (UX přízvuků 4.1): jen zobrazení, bez porovnání.
      ...(sylOn(s) ? [(() => {
        const el = h('span', { className: 'syl', 'aria-hidden': 'true' });
        fillSyl(el, syl);
        return el;
      })()] : []),
      // ⋯ jen ve vybraném řádku a jen tam, kde je vidět (výkon: 360 tlačítek navíc při každém překreslení).
      ...(selected && matchMedia(LINE_MORE).matches ? [lineMore(lid)] : []),
    ]);
  }

  /** ⋯ Možnosti řádku (poslední v řádku, za ⛓N). @param {string} lid */
  function lineMore(lid) {
    return h('button', {
      type: 'button', className: 'more icon', 'aria-label': 'Možnosti řádku', title: 'Možnosti řádku', dataset: { focus: 'more:' + lid },
      onclick: () => openLinePanel(lid),
      // Prohlížeč může ⋯ schovat (změna media query) a fokus shodit na body dřív, než přijde událost change.
      // V okamžiku blur už media query neplatí; když pořád platí, fokus odešel jinam (klik do prázdna) a nic se neobnovuje.
      onblur: (/** @type {FocusEvent} */ e) => {
        if (e.relatedTarget || rendering || matchMedia(LINE_MORE).matches) return;
        const f = rememberFocusOf(/** @type {HTMLElement} */ (e.target));
        moreLost = f && { f, t: performance.now() };
      },
    }, [LC.dom.icon('more')]);
  }

  /** @param {Song} s */
  function renderPanel(s) {
    const panel = $('panel');
    const lid = s.ui && s.ui.s;
    const combo = openCombo ? M.combos(s).find((c) => c.i === openCombo) : undefined;
    if (openCombo && !combo) openCombo = null;
    document.body.classList.toggle('sheet-open', sheetOpen && view() === 'e' && (helpOpen || songPanel || !!combo || (!!lid && U.has(s.r, lid))));
    // Rozbalení ostatních variant rozhodnutého řádku platí do zavření panelu (UX hlasování 4.5):
    // jiný řádek, jiný obsah panelu nebo jiná píseň ho zruší.
    const shows = view() === 'e' && !helpOpen && !combo && !songPanel && lid && U.has(s.r, lid) ? s.id + ':' + lid : '';
    if (shows !== panelShows) {
      panelShows = shows;
      if (!shows || decidedOpen !== lid) decidedOpen = null;
    }
    if (view() !== 'e') {
      panel.replaceChildren();
      return;
    }
    if (helpOpen) {
      renderHelp();
      return;
    }
    if (combo) {
      renderComboCard(s, combo);
      return;
    }
    if (songPanel || !lid || !U.has(s.r, lid)) {
      const n = M.counts(s);
      panel.replaceChildren(
        h('div', { className: 'panel-head' }, [
          h('button', { type: 'button', className: 'grip', 'aria-label': 'Zvětšit panel', title: 'Zvětšit / zmenšit', onclick: () => document.body.classList.toggle('sheet-full') }),
          h('h2', { text: 'Píseň' }),
          h('button', { type: 'button', className: 'sheet-close', text: 'Zavřít', onclick: () => closeSheet(true) }),
        ]),
        h('h3', { className: 'note-head', text: 'Vzkaz k písni' }),
        noteBlock(s, 's', s, 'Vzkaz k písni', '+ Napsat vzkaz k písni') || h('span'),
        h('p', { className: 'muted', text: T.count(n.parts, ['část', 'části', 'částí']) + ' · ' + T.lines(n.lines) + ' · ' + T.count(n.variants, ['varianta', 'varianty', 'variant']) }),
        ...songRhythm(s).filter((x) => !!x),
        ...(songPanel ? [] : [h('p', { className: 'empty-panel', text: 'Klikni do řádku a uvidíš jeho varianty. Novou variantu přidá Ctrl+Enter.' })]),
        ...comboList(s, M.combos(s), 'Kombinace'),
      );
      autosizeNotes(panel);
      return;
    }
    const line = s.r[lid];
    const n = line.v.length;
    const pid = M.partOfLine(s).get(lid);
    const part = s.p.find((p) => p.i === pid);
    const lineNo = part ? part.r.indexOf(lid) + 1 : 0;
    // Rozhodnutý řádek (UX hlasování 4.5): pruh nahoře, ostatní varianty sbalené, přepínače zamčené.
    const decided = !!line.d;
    const othersOpen = decided && decidedOpen === lid;
    /**
     * Karty variant. U rozhodnutého řádku nejdřív používaná karta, pod ní Ostatní varianty (N) a teprve
     * za tlačítkem ostatní karty – rozbalený obsah je v pořadí za tlačítkem.
     * @param {HTMLElement[]} cards
     */
    const variantCards = (cards) => {
      const group = (/** @type {HTMLElement[]} */ list) => h('div', { className: 'variants', role: 'radiogroup', 'aria-label': 'Používaná varianta' }, list);
      if (!decided || n < 2) return [group(cards)];
      const mi = line.v.indexOf(line.m);
      return [
        group([cards[mi]]),
        h('button', {
          type: 'button', className: 'others-toggle', 'aria-expanded': String(othersOpen), dataset: { focus: 'others:' + lid },
          onclick: () => {
            decidedOpen = othersOpen ? null : lid;
            render();
          },
        }, [LC.dom.icon(othersOpen ? 'up' : 'down'), h('span', { text: 'Ostatní varianty (' + (n - 1) + ')' })]),
        h('div', { className: 'variants others-list' + (othersOpen ? '' : ' hidden'), role: 'group', 'aria-label': 'Ostatní varianty' }, cards.filter((_, k) => k !== mi)),
      ];
    };
    panel.replaceChildren(
      h('div', { className: 'panel-head' }, [
        h('button', { type: 'button', className: 'grip', 'aria-label': 'Zvětšit panel', title: 'Zvětšit / zmenšit', onclick: () => document.body.classList.toggle('sheet-full') }),
        h('h2', {}, [document.createTextNode('Řádek ' + lineNo), part ? h('span', { className: 'panel-sub', text: ' · ' + part.t }) : null]),
        h('button', { type: 'button', className: 'sheet-close', text: 'Zavřít', onclick: () => closeSheet(true) }),
      ]),
      ...(decided ? [h('div', { className: 'decided-bar', role: 'status' }, [
        LC.dom.icon('check'),
        h('span', { className: 'decided-text', id: 'decided-text', text: 'Rozhodnuto: používá se varianta ' + (line.v.indexOf(line.m) + 1) + '.' }),
        h('button', { type: 'button', className: 'undecide', text: 'Zrušit rozhodnutí', dataset: { focus: 'undecide:' + lid }, onclick: () => decide(lid, false) }),
      ])] : []),
      ...variantCards(line.v.map((vid, k) => {
        const v = s.a[vid];
        const isMain = line.m === vid;
        const locked = decided && !isMain;
        const tags = M.combosWithVariant(s, vid).map((c) => T.comboName(c));
        const vchords = lineChords(s, vid, lid);
        return h('div', { className: 'variant' + (isMain ? ' main' : '') + (locked && !othersOpen ? ' hidden' : '') + (vchords.length || (chordEd && chordEd.card && chordEd.vid === vid) ? ' has-chords' : ''), dataset: { variant: vid } }, [
          h('label', { className: 'radio' + (locked ? ' locked' : ''), title: locked ? DECIDED_LOCK : 'Používám' }, [h('input', {
            type: 'radio', name: 'main-' + lid, checked: isMain,
            'aria-label': 'Používám, ' + T.variantOf(k + 1, n).toLowerCase(), dataset: { focus: 'main:' + vid },
            ...(locked ? { 'aria-disabled': 'true', 'aria-describedby': 'decided-text' } : {}),
            onclick: (/** @type {Event} */ e) => {
              if (!locked) return;
              e.preventDefault();
              decidedToast(lid);
            },
            onchange: () => act({ type: 'setMain', line: lid, variant: vid }),
          })]),
          h('div', { className: 'vbody' }, [
            stressWrap(/** @type {HTMLTextAreaElement} */ (h('textarea', {
              className: 'vtext', rows: 1, value: v.x, 'aria-label': 'Text varianty ' + (k + 1), spellcheck: 'true',
              dataset: { focus: 'variant:' + vid, lid },
              oncompositionend: (/** @type {Event} */ e) => {
                if (song().a[vid]) syncField(/** @type {HTMLTextAreaElement} */ (e.target), song().a[vid].x);
                paintLayer(/** @type {HTMLTextAreaElement} */ (e.target));
              },
              oninput: (/** @type {Event} */ e) => {
                const card = /** @type {HTMLTextAreaElement} */ (e.target);
                LC.dom.singleLine(card);
                clearAiMark(lid);
                act({ type: 'setText', variant: vid, x: card.value }, { merge: 'text:' + vid, render: false });
                if (!(/** @type {InputEvent} */ (e).isComposing)) syncField(card, song().a[vid].x);
                // Úprava používané varianty se hned ukáže i v textu písně (bez překreslení panelu).
                const cur = song();
                /** @type {HTMLTextAreaElement | null} */
                let el = null;
                if (cur.r[lid] && cur.r[lid].m === vid) {
                  el = /** @type {HTMLTextAreaElement | null} */ (document.querySelector('[data-focus="line:' + lid + '"]'));
                  if (el) el.value = cur.a[vid].x;
                }
                LC.dom.autosize(el ? [card, el] : [card]);
                paintLayers(el ? [card, el] : [card]);
                updateSyl(lid);
              },
              onkeydown: (/** @type {KeyboardEvent} */ e) => {
                const card = /** @type {HTMLTextAreaElement} */ (e.target);
                if (e.code === 'KeyP' && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
                  // Přepnout důraz v kartě varianty (UX přízvuků 3.4).
                  e.preventDefault();
                  const sel = toggleStressAt(lid, vid, card.selectionStart || 0, card.selectionEnd || 0);
                  if (sel) refocusAfterStress('variant:' + vid, sel);
                } else if (e.code === 'KeyK' && e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
                  // Akord u kurzoru v kartě varianty (UX akordů 4.6).
                  e.preventDefault();
                  chordEdFromField(card, lid, vid, true);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  dropFresh();
                  focusLine(lid);
                } else if (e.key === 'Enter' && (e.shiftKey || e.altKey) && !e.ctrlKey && !e.metaKey) {
                  // Jako v editoru: znění je jeden řádek textu, Shift/Alt+Enter nic nevloží.
                  e.preventDefault();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  dropFresh();
                  focusLine(lid);
                }
              },
              onblur: () => {
                if (!rendering) setTimeout(() => dropFresh(vid), 0);
              },
            })), 'card-wrap', vchords),
          ]),
          // Text varianty přes celou šířku karty, akce v řádku pod ním (redesign kap. 5).
          h('div', { className: 'vfoot' }, [
            sylOn(s) ? (() => {
              const el = h('span', { className: 'vsyl', dataset: { vsyl: vid } });
              fillVsyl(el, sylInfo(s, v));
              return el;
            })() : null,
            h('span', { className: 'vtags', title: tags.length ? 'Kombinace s touto variantou' : false }, tags.length ? [LC.dom.chainIcon(), h('span', { className: 'vtags-text', text: ' ' + tags.join(', ') })] : []),
            decided && isMain ? h('span', { className: 'decided-tag' }, [LC.dom.icon('check'), h('span', { text: 'Rozhodnuto' })]) : null,
            heartButton(v, { variant: vid }, 'Líbí se mi, varianta ' + (k + 1)),
            votesButton(v, { variant: vid }),
            h('button', {
              type: 'button', className: 'note-btn' + (v.n ? ' on' : ''), 'aria-label': (v.n ? 'Upravit poznámku k variantě ' : 'Poznámka k variantě ') + (k + 1),
              title: v.n ? 'Upravit poznámku' : 'Přidat poznámku', dataset: { focus: 'note-add:v:' + vid }, 'aria-expanded': String(noteEdit === 'v:' + vid),
              onclick: () => openNote('v:' + vid),
            }, [LC.dom.icon('note')]),
            n > 1 && h('button', { type: 'button', className: 'del', 'aria-label': 'Smazat variantu ' + (k + 1), title: 'Smazat variantu', onclick: () => deleteVariant(vid) }, [LC.dom.icon('x')]),
          ]),
          // Poznámka přes celou šířku karty (pod textem a tlačítky), ať se editor nemačká.
          noteEdit === 'v:' + vid || v.n ? h('div', { className: 'variant-note' }, [noteBlock(s, 'v:' + vid, v, 'Poznámka k variantě ' + (k + 1))]) : null,
        ]);
      })),
      h('p', { className: 'muted' + (n === 1 ? '' : ' hidden'), text: 'Přidej další znění tohoto řádku a porovnej je.' }),
      h('button', { type: 'button', className: 'add-variant', onclick: () => addVariant(lid) }, [LC.dom.icon('plus'), h('span', { text: 'Přidat variantu' })]),
      decided
        ? h('p', { className: 'hint', text: 'Text rozhodnutého znění jde dál opravovat. Jiné znění vybereš po zrušení rozhodnutí.' })
        : h('div', { className: 'decide-row' }, [
          h('span', { className: 'decide-text', text: 'Až se kapela shodne, zamkni používané znění.' }),
          h('button', { type: 'button', className: 'decide', 'aria-pressed': 'false', dataset: { focus: 'decide:' + lid }, onclick: () => decide(lid, true) }, [LC.dom.icon('check'), h('span', { text: 'Rozhodnuto' })]),
        ]),
      ...(decided ? [] : [h('p', { className: 'hint', text: 'Ctrl+Enter přidá variantu, Alt+↑/↓ přepne používanou.' })]),
      ...lineRhythm(s, lid, lineNo),
      ...chordSection(s, lid, lineNo),
      rhymeBlock(),
      ...comboList(s, M.combosWithLine(s, lid), 'V kombinacích'),
      h('button', { type: 'button', className: 'mark-more', text: 'Vybrat více řádků', onclick: () => startMarking(lid) }),
      h('p', { className: 'hint desk-only', text: 'Pro kombinaci označ řádky Shift/Ctrl+klikem do okraje nebo Shift+Alt+↑/↓.' }),
      // Sólo píseň bez akordů: jediný vstup do zápisu akordů dotykem (UX akordů 3.3 bod 2).
      ...(!chordView(s).has && chordAdd !== s.id + ':' + lid ? [h('button', { type: 'button', className: 'add-chords', text: 'Přidat akordy', dataset: { focus: 'add-chords' }, onclick: () => addChordsTo(lid) })] : []),
    );
    LC.dom.autosize(panel.querySelectorAll('textarea.vtext'));
    autosizeNotes(panel);
    paintRhyme();
    if (chordView(s).on) fixChordLabels(panel);
  }

  // ---------- důraz a slabiky (UX přízvuků, UX nápovědy přízvuků) ----------

  /** Zobrazit důraz (UX přízvuků 3.7): toto zařízení, všechny písně; do písně, odkazu ani Zpět nepatří. */
  const STRESS_VIEW_KEY = 'lyricon:stress-view';
  /** Tip k důrazu při prvním setkání (UX nápovědy 2.3): `1` = už se neukáže. */
  const STRESS_TIP_KEY = 'lyricon:stress-tip';
  /** Ruční počet slabik v krokovači (UX přízvuků 4.3). */
  const SYL_STEP_MAX = 99;
  const prefs = LC.store.browserStorage();

  /** @param {string} k */
  function prefGet(k) {
    try {
      return prefs ? prefs.getItem(k) : null;
    } catch {
      return null;
    }
  }

  /** @param {string} k @param {string} v */
  function prefSet(k, v) {
    try {
      if (prefs) prefs.setItem(k, v);
    } catch {
      /* bez úložiště: nastavení platí jen do obnovení stránky */
    }
  }

  let stressView = prefGet(STRESS_VIEW_KEY) !== '0';
  /** Panel nápovědy „Důraz a slabiky“ je otevřený (místo panelu Řádek / Píseň). */
  let helpOpen = false;
  /** Tlačítko, které nápovědu otevřelo (Esc a Zavřít na něj vrátí fokus). @type {HTMLElement | null} */
  let helpOpener = null;
  /** Posunutí panelu před otevřením nápovědy (zavření ho vrátí); nápověda sama začíná nahoře. @type {number | null} */
  let helpScroll = null;
  /** Rozpracovaná ruční oprava počtu slabik v panelu Řádek. @type {{ vid: string, n: number } | null} */
  let sylEdit = null;
  /** Kurzor podle znaku ve vrstvě, na který se kliklo (řádek bez fokusu, UX přízvuků 7.1). @type {{ el: HTMLTextAreaElement, pos: number } | null} */
  let layerCaret = null;

  /** @param {Song} s */
  const stressOn = (s) => s.st === 1;
  /** @param {Song} s */
  const songLang = (s) => (typeof s.lg === 'string' ? s.lg : 'cs');
  /** @param {Song} s */
  const sylOn = (s) => s.sy === 1;
  /** @param {number} n */
  const slabik = (n) => T.count(n, ['slabika', 'slabiky', 'slabik']);

  /**
   * Počet slabik varianty (UX přízvuků 6): ruční oprava `sy` má přednost; null = prázdný řádek nebo jen
   * interpunkce (číslo se neukazuje).
   * @param {Song} s @param {Variant} v
   * @returns {{ n: number, auto: number, manual: boolean, sure: boolean } | null}
   */
  function sylInfo(s, v) {
    const c = LC.syllables.count(v.x, { lg: songLang(s), st: stressOn(s) });
    const m = LC.stress.manualCount(v, stressOn(s));
    if (m === null && !c.words.length) return null;
    return { n: m === null ? c.n : m, auto: c.n, manual: m !== null, sure: c.sure };
  }

  /** Doplněk popisku řádku pro čtečku (UX přízvuků 9). @param {ReturnType<typeof sylInfo>} i */
  function sylLabel(i) {
    if (!i) return '';
    return i.manual ? ', ' + slabik(i.n) + ', upraveno ručně' : i.sure ? ', ' + slabik(i.n) : ', asi ' + slabik(i.n);
  }

  /** Číslo u řádku: ✎7 (ruční), ≈7 (přibližný), 7. @param {HTMLElement} el @param {ReturnType<typeof sylInfo>} i */
  function fillSyl(el, i) {
    el.title = !i ? '' : i.manual ? slabik(i.n) + ', upraveno ručně (automaticky ' + i.auto + ')' : i.sure ? slabik(i.n) : 'Asi ' + slabik(i.n) + ' – řádek obsahuje číslice';
    el.replaceChildren(...(!i ? [] : [i.manual ? LC.dom.icon('pen', 'syl-pen') : null, document.createTextNode((!i.manual && !i.sure ? '≈' : '') + i.n)].filter((x) => !!x)));
  }

  /** Počet v kartě varianty: „9 slabik“, „✎ 7 slabik“, „≈ 7 slabik“. @param {HTMLElement} el @param {ReturnType<typeof sylInfo>} i */
  function fillVsyl(el, i) {
    el.replaceChildren(...(!i ? [] : [i.manual ? LC.dom.icon('pen', 'syl-pen') : null, document.createTextNode((i.manual ? ' ' : !i.sure ? '≈ ' : '') + slabik(i.n))].filter((x) => !!x)));
  }

  /** Po úpravě textu varianty: číslo u řádku, v kartě a popisek řádku (bez překreslení). @param {string} lid */
  function updateSyl(lid) {
    const s = song();
    const line = s.r[lid];
    if (!line || !sylOn(s)) return;
    const row = $('editor').querySelector('[data-line="' + CSS.escape(lid) + '"]');
    const main = sylInfo(s, s.a[line.m]);
    const col = row && /** @type {HTMLElement | null} */ (row.querySelector('.syl'));
    if (col) fillSyl(col, main);
    const ta = row && row.querySelector('textarea.text');
    if (ta) ta.setAttribute('aria-label', (ta.getAttribute('aria-label') || '').replace(/, (asi )?\d+ slabik[ay]?(, upraveno ručně)?$/, '') + sylLabel(main));
    for (const vid of line.v) {
      const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-vsyl="' + CSS.escape(vid) + '"]'));
      if (el) fillVsyl(el, sylInfo(s, s.a[vid]));
    }
    const total = document.querySelector('.syl-total');
    if (total && !sylEdit) {
      const i = sylInfo(s, s.a[line.m]);
      total.textContent = i ? (i.manual ? '✎ ' : !i.sure ? '≈ ' : '') + slabik(i.n) : '';
    }
  }

  /**
   * Pole řádku nebo karty varianty ve vrstvě důrazu a akordů (UX přízvuků 7, UX akordů 6.1). Vrstva má
   * stejné písmo, odsazení a zalamování jako pole. V písni s důraznými slabikami je text pole průhledný
   * a vrstva kreslí mimo editaci text ke čtení s podtrženým důrazem, v editaci zápis 1:1 s tučným
   * důrazem. Akordy jsou štítky nad svým znakem (ve vrstvě); bez důrazu je text vrstvy průhledný a vidět
   * je jen štítky. Bez důrazu a bez zobrazených akordů zůstane pole samo.
   * @param {HTMLTextAreaElement} ta @param {string} cls @param {ChordView[]} [chords] akordy k zobrazení (předem spočítané)
   */
  function stressWrap(ta, cls, chords) {
    const st = stressOn(song());
    const its = chords || (() => {
      const tg = layerTarget(ta);
      return tg ? lineChords(song(), tg.vid, tg.lid) : [];
    })();
    const ed = chordEdHere(ta);
    if (!st && !its.length && !ed) return ta;
    if (st) {
      ta.classList.add('stressed');
      ta.spellcheck = false;
      ta.addEventListener('pointerdown', (e) => {
        layerCaret = document.activeElement === ta ? null : caretFromLayer(ta, e);
      });
      ta.addEventListener('click', () => {
        const c = layerCaret;
        layerCaret = null;
        if (c && c.el === ta && ta.selectionStart === ta.selectionEnd) ta.setSelectionRange(c.pos, c.pos);
      });
    }
    // Editovaný řádek písně s důrazem ukazuje zápis 1:1 (jiné pozice akordů), proto překreslit i při fokusu.
    ta.addEventListener('focus', () => paintLayer(ta, true));
    ta.addEventListener('blur', () => paintLayer(ta, false));
    // Řádek Psaní jen s akordy dostane štítky, až bude blízko obrazovky (paintNear / IntersectionObserver):
    // 360 řádků se štítky naráz zdvojnásobí překreslení. Výška řádku je hned správná (line-height v CSS).
    const lazy = !st && !ed && (ta.dataset.focus || '').startsWith('line:') && typeof IntersectionObserver === 'function';
    // Líný obal (jen pole) dostane vrstvu se štítky až při malování (paintLayer).
    const wrap = h('div', { className: 'stress-wrap ' + cls + (its.length || ed ? ' chord-wrap' : '') + (lazy ? ' lazy' : '') },
      lazy ? [ta] : [ta, h('div', { className: 'stress-layer' + (st ? '' : ' chord-only'), 'aria-hidden': 'true' })]);
    // Řádky, které byly blízko obrazovky při minulém překreslení, hned (jedno rozložení místo dvou).
    if (lazy && !nearLines.has((ta.dataset.focus || '').slice(5))) lazyLayers().observe(wrap);
    else paintLayer(ta, false);
    // Klik myší na štítek = úprava akordu v bublině (štítky berou myš jen při pointer: fine, CSS).
    if (its.length) wrap.addEventListener('pointerdown', (e) => chordLabelPointer(ta, e));
    return wrap;
  }

  /** @type {IntersectionObserver | null} */
  let layerObserver = null;
  /** Pozorovatel líných vrstev: vrstvy blízko obrazovky namaluje a srovná srážky štítků. */
  function lazyLayers() {
    if (!layerObserver) {
      layerObserver = new IntersectionObserver((entries) => {
        for (const e of entries) if (!e.target.isConnected) layerObserver?.unobserve(e.target);
        const near = entries.filter((e) => e.isIntersecting && e.target.classList.contains('lazy')).map((e) => e.target);
        paintLazy(near);
        if (near.length && chordView(song()).on) fixChordLabels(near);
      }, { rootMargin: LAZY_MARGIN + 'px 0px' });
    }
    return layerObserver;
  }
  /** Rezerva nad a pod obrazovkou, ve které se štítky namalují předem (px). */
  const LAZY_MARGIN = 400;
  /** Rezerva pro malování hned při překreslení (px). */
  const NEAR_MARGIN = 80;

  /** Namaluje líné obaly (bez srovnání srážek). @param {Element[]} wraps */
  function paintLazy(wraps) {
    for (const w of wraps) {
      const ta = w.firstElementChild;
      if (ta instanceof HTMLTextAreaElement) paintLayer(ta, document.activeElement === ta, false);
    }
  }

  /**
   * Po překreslení (rozložení je čerstvé z autosize): líné vrstvy na obrazovce a v rezervě hned, ať štítky
   * neproblikly. Ostatní namaluje pozorovatel při posunu.
   * @param {ParentNode} root
   */
  function paintNear(root) {
    const lazy = Array.from(root.querySelectorAll('.stress-wrap.lazy, .stress-wrap.near'));
    nearLines = new Set();
    if (!lazy.length) return;
    // Hned jen obrazovka s malou rezervou, zbytek rezervy dokreslí pozorovatel po snímku.
    const lo = -NEAR_MARGIN;
    const hi = window.innerHeight + NEAR_MARGIN;
    // Řádky jdou shora dolů: první a poslední blízko obrazovky půlením (pár čtení polohy místo stovek).
    const first = (/** @type {(r: DOMRect) => boolean} */ past) => {
      let a = 0;
      let b = lazy.length;
      while (a < b) {
        const m = (a + b) >> 1;
        if (past(lazy[m].getBoundingClientRect())) b = m;
        else a = m + 1;
      }
      return a;
    };
    const from = first((r) => r.bottom >= lo);
    const to = first((r) => r.top > hi);
    const near = lazy.slice(from, to);
    paintLazy(near.filter((l) => l.classList.contains('lazy')));
    for (const l of near) {
      const ta = l.firstElementChild;
      if (ta instanceof HTMLTextAreaElement) nearLines.add((ta.dataset.focus || '').slice(5));
    }
  }
  /** Řádky (id) blízko obrazovky při posledním překreslení Psaní. @type {Set<string>} */
  let nearLines = new Set();

  /** Pořadí pro id skrytých popisů akordů (aria-describedby). */
  let chordDescSeq = 0;

  /** Varianta a řádek pole (podle data-focus). @param {HTMLTextAreaElement} ta @returns {{ vid: string, lid: string | undefined } | null} */
  function layerTarget(ta) {
    const f = ta.dataset.focus || '';
    const s = song();
    if (f.startsWith('line:')) {
      const lid = f.slice(5);
      return s.r[lid] ? { vid: s.r[lid].m, lid } : null;
    }
    if (f.startsWith('variant:')) {
      const vid = f.slice(8);
      return s.a[vid] ? { vid, lid: ta.dataset.lid } : null;
    }
    return null;
  }

  /** @param {HTMLTextAreaElement} ta @param {boolean} [editing] @param {boolean} [fix] hned srovnat srážky štítků */
  function paintLayer(ta, editing = document.activeElement === ta, fix = true) {
    const wrap = ta.parentElement;
    if (wrap && wrap.classList.contains('lazy')) {
      wrap.classList.replace('lazy', 'near');
      layerObserver?.unobserve(wrap);
      ta.after(h('div', { className: 'stress-layer chord-only', 'aria-hidden': 'true' }));
    }
    const layer = ta.nextElementSibling;
    if (!layer || !layer.classList.contains('stress-layer')) return;
    const s = song();
    const st = stressOn(s);
    const segs = st ? LC.stress.segments(ta.value, editing ? 'edit' : 'read', songLang(s), stressView) : [{ t: ta.value, on: false }];
    const tg = layerTarget(ta);
    const its = tg ? lineChords(s, tg.vid, tg.lid, editing && st) : [];
    // Značka místa bubliny zápisu (pozice v textu vrstvy: v písni s důrazem mimo editaci text ke čtení).
    let mark = -1;
    if (tg && chordEdHere(ta) && chordEd) mark = st && !editing ? LC.stress.toPlain(LC.stress.parse(ta.value, true, songLang(s)), chordEd.at) : chordEd.at;
    layer.replaceChildren(...layerNodes(segs, its, editing ? 'stress-b' : 'stress-u', mark, mark >= 0 && chordEd ? chordEd.at : -1));
    // Kontrola pravopisu jen v editovaném řádku (vlnovky by mimo editaci ležely pod jinými písmeny).
    if (st) ta.spellcheck = editing;
    // Popis akordů pro čtečku (UX akordů 10): text ke čtení, ne zápis.
    // Skrytý popis vzniká až s prvním popisem (líná vrstva = o prvek na řádek méně při překreslení).
    const text = tg && s.a[tg.vid] ? readText(s, s.a[tg.vid].x) : '';
    const read = editing && st && tg ? lineChords(s, tg.vid, tg.lid) : its;
    const d = read.length ? LC.chordui.describe(read, text, chordView(s).opts || {}) : '';
    let desc = /** @type {HTMLElement | null} */ (layer.nextElementSibling);
    if (!desc && d) {
      desc = h('span', { className: 'sr-only', id: 'chd-' + (++chordDescSeq) });
      layer.after(desc);
    }
    if (desc) desc.textContent = d;
    if (desc && d) ta.setAttribute('aria-describedby', desc.id);
    else ta.removeAttribute('aria-describedby');
    if (fix && its.length && layer.isConnected) fixChordLabels(layer);
  }

  /** @param {Iterable<Element>} els */
  function paintLayers(els) {
    for (const el of els) if (el instanceof HTMLTextAreaElement) paintLayer(el);
  }

  /**
   * Pozice v zápisu (UTF-16 pole) podle znaku ve vrstvě pod ukazatelem: vrstva mimo editaci ukazuje jiné
   * znaky než pole (UX přízvuků 7.1).
   * @param {HTMLTextAreaElement} ta @param {PointerEvent} e
   */
  function caretFromLayer(ta, e) {
    const layer = /** @type {HTMLElement | null} */ (ta.nextElementSibling);
    if (!layer || !layer.classList.contains('stress-layer')) return null;
    const d = /** @type {any} */ (document);
    /** @type {{ node: Node, offset: number } | null} */
    let hit = null;
    layer.classList.add('hit');
    try {
      if (d.caretPositionFromPoint) {
        const r = d.caretPositionFromPoint(e.clientX, e.clientY);
        if (r) hit = { node: r.offsetNode, offset: r.offset };
      } else if (d.caretRangeFromPoint) {
        const r = d.caretRangeFromPoint(e.clientX, e.clientY);
        if (r) hit = { node: r.startContainer, offset: r.startOffset };
      }
    } finally {
      layer.classList.remove('hit');
    }
    if (!hit || !layer.contains(hit.node)) return null;
    // Text vrstvy bez štítků akordů a bez zarážky na konci (layerNodes).
    let before = '';
    const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const own = !(n.parentElement && n.parentElement.closest('.ch, .ch-end'));
      if (n === hit.node) {
        if (own) before += (n.textContent || '').slice(0, hit.offset);
        break;
      }
      if (own) before += n.textContent || '';
    }
    const readCp = Array.from(before).length;
    const p = LC.stress.parse(ta.value, true, songLang(song()));
    const raw = p.map[Math.min(readCp, p.map.length - 1)];
    return { el: ta, pos: Array.from(ta.value.normalize('NFC')).slice(0, raw).join('').length };
  }

  /** Text ke čtení s podtrženým důrazem (Čtení, Oblíbené); bez režimu důrazu text 1:1. @param {Song} s @param {string} x */
  function readNodes(s, x) {
    if (!stressOn(s)) return [document.createTextNode(x)];
    return LC.stress.segments(x, 'read', songLang(s), stressView).map((p) => (p.on ? h('span', { className: 'stress-u', text: p.t }) : document.createTextNode(p.t)));
  }

  /** Text ke čtení bez značek (popisky, prázdné řádky). @param {Song} s @param {string} x */
  function readText(s, x) {
    return stressOn(s) ? LC.stress.readText(x, true, songLang(s)) : x;
  }

  // ---------- akordy: zobrazení (UX akordů kap. 4–6, 10) ----------

  /** @typedef {ReturnType<typeof LC.chords.display>[number]} ChordView */

  /** Nastavení akordů na tomto zařízení (Zobrazit, transpozice a capo podle písně, posuvky, zápis). */
  const chordPrefs = LC.chordui.createPrefs(prefs);
  /** Změna nastavení zahodí uložené volby zobrazení písní. */
  let chordVer = 0;
  /** @type {WeakMap<Song, { ver: number, has: boolean, on: boolean, key: { t: number, c: number }, opts: ReturnType<typeof LC.chordui.viewOpts> | null }>} */
  const chordCache = new WeakMap();
  /** Zarážka na konci textu vrstvy (WORD JOINER): prázdný řádek s čekajícími akordy má řádkový box. */
  const LAYER_END = String.fromCharCode(0x2060);

  /**
   * Zobrazení akordů jinak než podle nastavení zařízení (zpěvník): `show` = akordy ano / ne,
   * `plain` = akordy, jak jsou napsané (bez transpozice a capa z tohoto zařízení).
   * @typedef {{ show: boolean, plain: boolean }} ChordMode
   */
  /** @type {WeakMap<Song, Map<string, ReturnType<typeof chordView>>>} */
  const chordModeCache = new WeakMap();

  /**
   * Akordy písně v zobrazení: má píseň akordy, jsou zobrazené, transpozice a capo, volby zobrazení.
   * Píseň je neměnná, takže se počítá jednou na verzi písně a nastavení. `mode` = zobrazení zpěvníku.
   * @param {Song} s @param {ChordMode} [mode]
   * @returns {{ ver: number, has: boolean, on: boolean, key: { t: number, c: number }, opts: ReturnType<typeof LC.chordui.viewOpts> | null }}
   */
  function chordView(s, mode) {
    if (mode) {
      let m = chordModeCache.get(s);
      if (!m) chordModeCache.set(s, (m = new Map()));
      const sig = chordVer + (mode.show ? 's' : '-') + (mode.plain ? 'p' : 'k');
      let c = m.get(sig);
      if (!c) {
        const has = LC.chordui.hasChords(s);
        const key = mode.plain ? { t: 0, c: 0 } : chordPrefs.key(s.id);
        c = { ver: chordVer, has, on: has && mode.show, key, opts: has ? LC.chordui.viewOpts(s, { ...key, names: chordPrefs.names(), acc: chordPrefs.acc() }) : null };
        m.set(sig, c);
      }
      return c;
    }
    let c = chordCache.get(s);
    if (!c || c.ver !== chordVer) {
      const has = LC.chordui.hasChords(s);
      const key = chordPrefs.key(s.id);
      c = {
        ver: chordVer, has, on: has && chordPrefs.show(), key,
        opts: has ? LC.chordui.viewOpts(s, { ...key, names: chordPrefs.names(), acc: chordPrefs.acc() }) : null,
      };
      chordCache.set(s, c);
    }
    return c;
  }

  /**
   * Akordy varianty k zobrazení (prázdné, když jsou akordy skryté). `raw` = pozice v zápisu 1:1.
   * @param {Song} s @param {string} vid @param {string | undefined} lid @param {boolean} [raw] @param {ChordMode} [mode]
   * @returns {ChordView[]}
   */
  function lineChords(s, vid, lid, raw = false, mode = undefined) {
    const cv = chordView(s, mode);
    return cv.on && cv.opts ? LC.chordui.items(s, vid, lid, cv.opts, raw) : [];
  }

  /**
   * Štítek akordu; nerozpoznaný se při transpozici nebo capu odliší (UX akordů 5.5). `s` = píseň,
   * ke které akord patří (zpěvník a hraní ukazují i jiné písně než otevřenou).
   * @param {{ chord: string, known: boolean }} it @param {Song} s @param {ChordMode} [mode]
   */
  function chordLabel(it, s, mode) {
    const unk = !it.known && !!(chordView(s, mode).opts || { shift: 0 }).shift;
    const pos = 'pos' in it ? /** @type {{ pos: number }} */ (it).pos : undefined;
    return h('span', {
      className: 'ch' + (unk ? ' unk' : ''), text: it.chord,
      title: unk ? 'Nerozpoznaný akord – transpozice ho nemění' : pos !== undefined ? 'Upravit akord (Alt+K)' : false,
      ...(pos !== undefined ? { dataset: { pos: String(pos) } } : {}),
    });
  }

  /**
   * Obsah vrstvy pole: text (s důrazem) a u znaku s akordem kotva se štítky nad ním. Akordy za koncem
   * textu stojí za posledním znakem.
   * Značka místa bubliny zápisu (`mark`, pozice v textu vrstvy) je kotva .ch-cur: svislá čárka, nebo
   * rámeček kolem akordu, který na místě už je. Za koncem textu (víc čekajících akordů na jedné kotvě)
   * dostane rámeček akord s uloženou pozicí `markPos`, jinak svislou čárku.
   * @param {{ t: string, on: boolean }[]} segs @param {ChordView[]} its @param {string} onCls @param {number} [mark]
   * @param {number} [markPos]
   * @returns {Node[]}
   */
  function layerNodes(segs, its, onCls, mark = -1, markPos = -1) {
    /** @type {Map<number, ChordView[]>} */
    const at = new Map();
    for (const it of its) {
      const list = at.get(it.at);
      if (list) list.push(it);
      else at.set(it.at, [it]);
    }
    /** @type {Node[]} */
    const out = [];
    /** @param {ChordView[]} list @param {boolean} cur @param {Node[]} tail @param {string} [cls] */
    const anchor = (list, cur, tail, cls = '') => {
      const labels = list.map((it) => chordLabel(it, song()));
      const edAt = !cur ? -1 : cls ? list.findIndex((it) => 'pos' in it && it.pos === markPos) : labels.length ? 0 : -1;
      if (edAt >= 0) labels[edAt].classList.add('ed');
      return h('span', { className: 'ch-at' + cls + (cur ? ' ch-cur' : '') }, [...(cur && edAt < 0 ? [h('span', { className: 'ch-mark' })] : []), ...labels, ...tail]);
    };
    let pos = 0;
    for (const seg of segs) {
      let buf = '';
      const text = (/** @type {string} */ t) => (seg.on ? h('span', { className: onCls, text: t }) : document.createTextNode(t));
      const flush = () => {
        if (buf) out.push(text(buf));
        buf = '';
      };
      for (const ch of seg.t) {
        const here = at.get(pos);
        if (here || pos === mark) {
          flush();
          out.push(anchor(here || [], pos === mark, [text(ch)]));
          at.delete(pos);
        } else buf += ch;
        pos++;
      }
      flush();
    }
    const rest = [...at.entries()].sort((a, b) => a[0] - b[0]).flatMap((e) => e[1]);
    if (rest.length || mark >= pos) out.push(anchor(rest, mark >= pos, [document.createTextNode(LAYER_END)], ' ch-end'));
    return out;
  }

  /**
   * Srážky štítků v polích (UX akordů 4.1): štítek, který by překryl předchozí ve stejném vizuálním
   * řádku, se posune doprava (konec předchozího + 6 px). Jedno čtení všech poloh, pak zápis. Ve
   * Čtení: spojovník u sloupce uprostřed slova, který akord roztáhl (UX akordů 4.5).
   * `scale` = zmenšení obsahu (náhled zpěvníku přes transform): rozdíl šířek se měří ve zmenšených px.
   * @param {ParentNode | ParentNode[]} root @param {number} [scale]
   */
  function fixChordLabels(root, scale = 1) {
    const roots = Array.isArray(root) ? root : [root];
    const all = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ (roots.flatMap((r) => Array.from(r.querySelectorAll(sel))));
    const labels = all('.stress-layer .ch');
    const mids = all('.cs.mid');
    if (!labels.length && !mids.length) return;
    // Zápis jen tam, kde posun je (zápis do každého štítku by vynutil nové rozložení celé stránky).
    for (const el of labels) if (el.style.marginLeft) el.style.marginLeft = '';
    const rects = labels.map((el) => el.getBoundingClientRect());
    // Šířka samotného textu přes Range (bez spojovníku v ::after), ať se .cut nepřepíná tam a zpět.
    const range = document.createRange();
    const cuts = mids.map((el) => {
      const t = el.querySelector('.t');
      if (!t) return false;
      range.selectNodeContents(t);
      return el.getBoundingClientRect().width - range.getBoundingClientRect().width > scale;
    });
    /** @type {Element | null} */
    let layer = null;
    let top = NaN;
    let right = -Infinity;
    /** @type {[HTMLElement, number][]} */
    const moves = [];
    labels.forEach((el, i) => {
      const r = rects[i];
      if (!r.width) return;
      const l = el.closest('.stress-layer');
      if (l !== layer) {
        layer = l;
        top = NaN;
        right = -Infinity;
      }
      const dx = Math.abs(r.top - top) < 2 && r.left < right + 6 ? right + 6 - r.left : 0;
      if (dx) moves.push([el, dx]);
      top = r.top;
      right = r.right + dx;
    });
    // Výchozí odsazení štítku je −2 px (padding), posun se k němu přičte.
    for (const [el, dx] of moves) el.style.marginLeft = (dx - 2) + 'px';
    mids.forEach((el, i) => el.classList.toggle('cut', cuts[i]));
  }

  /** Po změně šířky okna se zalomení (a tím srážky štítků) mění. */
  let chordFixFrame = 0;
  function refixChordLabels() {
    if (chordFixFrame) return;
    chordFixFrame = requestAnimationFrame(() => {
      chordFixFrame = 0;
      if (chordView(song()).on) for (const id of ['editor', 'panel', 'reader', 'favs']) fixChordLabels($(id));
    });
  }

  /**
   * Text řádku ke čtení s akordy nad úseky (Čtení, Oblíbené, kombinace; UX akordů 4.5–4.6): sloupec
   * „akord nad textem“, slovo s akordy se nezalomí, před sloupcem akord pro čtečku. Null = varianta
   * bez akordů (nebo skryté akordy).
   * Řádek bez textu s akordy ukáže akordy nad zástupným textem `empty` (Oblíbené).
   * `mode` = zobrazení zpěvníku (jinak nastavení zařízení).
   * @param {Song} s @param {string} vid @param {string | undefined} lid @param {string} [empty] @param {ChordMode} [mode]
   * @returns {Node[] | null}
   */
  function chordNodes(s, vid, lid, empty, mode) {
    const its = lineChords(s, vid, lid, false, mode);
    if (!its.length) return null;
    const x = s.a[vid].x;
    const text = readText(s, x);
    const names = (chordView(s, mode).opts || { names: 'cs' }).names;
    // Podtržení důrazu podle znaků textu ke čtení.
    /** @type {boolean[]} */
    const on = [];
    if (stressOn(s)) for (const seg of LC.stress.segments(x, 'read', songLang(s), stressView)) for (const _ of seg.t) on.push(seg.on);
    let pos = 0;
    const run = (/** @type {string} */ t) => {
      /** @type {Node[]} */
      const out = [];
      let buf = '';
      let cur = false;
      for (const ch of t) {
        const o = !!on[pos++];
        if (buf && o !== cur) {
          out.push(cur ? h('span', { className: 'stress-u', text: buf }) : document.createTextNode(buf));
          buf = '';
        }
        cur = o;
        buf += ch;
      }
      if (buf) out.push(cur ? h('span', { className: 'stress-u', text: buf }) : document.createTextNode(buf));
      return out;
    };
    const col = (/** @type {{ chords: { chord: string, known: boolean }[], t: string, mid: boolean }} */ c) => h('span', { className: 'cs' + (c.mid ? ' mid' : '') }, [
      h('span', { className: 'sr-only', text: 'akord ' + c.chords.map((x) => LC.chordui.speak(x.chord, names)).join(', ') + ': ' }),
      h('span', { className: 'c', 'aria-hidden': 'true' }, c.chords.flatMap((x, i) => [i ? document.createTextNode(' ') : null, chordLabel(x, s, mode)]).filter((n) => !!n)),
      h('span', { className: 't' }, run(c.t)),
    ]);
    if (empty !== undefined && !text.trim()) {
      const c = col({ chords: its.map((x) => ({ chord: x.chord, known: x.known })), t: '', mid: false });
      /** @type {HTMLElement} */ (c.lastChild).textContent = empty;
      return [c];
    }
    return LC.chordui.readPieces(text, its).flatMap((p) => (typeof p === 'string'
      ? run(p)
      : [h('span', { className: 'w' }, p.word.flatMap((u) => (typeof u === 'string' ? run(u) : [col(u)])))]));
  }

  /**
   * Text varianty ke čtení: s akordy (třída ch-line na prvku), jinak s podtrženým důrazem.
   * @param {HTMLElement} el @param {Song} s @param {string} vid @param {string | undefined} lid @param {ChordMode} [mode]
   */
  function fillLyric(el, s, vid, lid, mode) {
    const nodes = chordNodes(s, vid, lid, undefined, mode);
    el.classList.toggle('ch-line', !!nodes);
    el.replaceChildren(...(nodes || readNodes(s, s.a[vid].x)));
    return el;
  }

  /** Tlačítko Akordy v hlavičce (UX akordů 4.4): jen v písni s akordy, stav na odznaku. */
  function updateChordTools() {
    const s = song();
    const cv = chordView(s);
    const btn = $('chords');
    btn.classList.toggle('hidden', !cv.has);
    if (!cv.has) {
      if (chordPop) closeChordPop(false);
      return;
    }
    const shown = chordPrefs.show();
    const b = LC.chordui.badge(cv.key);
    btn.classList.toggle('on', shown);
    btn.classList.toggle('has-badge', !!b);
    btn.setAttribute('aria-label', LC.chordui.buttonLabel(cv.key, shown));
    const sig = (shown ? 'chord' : 'chordoff') + '|' + b;
    if (btn.dataset.sig !== sig) {
      btn.dataset.sig = sig;
      btn.replaceChildren(LC.dom.icon(shown ? 'chord' : 'chordoff'), ...(b ? [h('span', { className: 'badge', text: b, 'aria-hidden': 'true' })] : []));
    }
    if (chordPop) paintChordPop();
  }

  /** Alt+Shift+K / přepínač v nabídce: Zobrazit akordy (zařízení, všechny písně). */
  function toggleChordView() {
    chordPrefs.setShow(!chordPrefs.show());
    chordVer++;
    render();
    announce(chordPrefs.show() ? 'Akordy se zobrazují.' : 'Akordy jsou skryté.');
  }

  /** Transpozice a capo otevřené písně (jen zobrazení, toto zařízení). @param {{ t?: number, c?: number }} v */
  function setChordKey(v) {
    const s = song();
    const cur = chordPrefs.key(s.id);
    const next = { t: v.t !== undefined ? v.t : cur.t, c: v.c !== undefined ? v.c : cur.c };
    chordPrefs.setKey(s.id, next);
    chordVer++;
    render();
    if (v.t !== undefined && next.t !== cur.t) {
      const key = LC.chordui.keyName(s, next.t, { names: chordPrefs.names(), acc: chordPrefs.acc() });
      announce('Transpozice ' + LC.chordui.signed(next.t) + (key ? ', tónina ' + key : '') + '.');
    }
  }

  /** Přepsat akordy v písni o transpozici (UX akordů 3.6): trvale, Zpět, transpozice zobrazení na 0. */
  function rewriteChords() {
    const s = song();
    const key = chordPrefs.key(s.id);
    if (!key.t) return;
    const ok = act({ type: 'transposeChords', n: key.t, names: chordPrefs.names(), acc: chordPrefs.acc() }, { render: false });
    if (!ok) {
      toast.show('Akordy se nepodařilo přepsat.');
      return;
    }
    chordPrefs.setKey(song().id, { t: 0, c: key.c });
    chordVer++;
    render();
    undoToast('Akordy jsou přepsané o ' + LC.chordui.semitones(key.t) + '.');
  }

  /** Otevřená nabídka Akordy. @type {HTMLElement | null} */
  let chordPop = null;

  /** @param {Event} e */
  function chordPopOutside(e) {
    const t = /** @type {Node} */ (e.target);
    if (!chordPop || chordPop.contains(t) || $('chords').contains(t)) return;
    closeChordPop(false);
  }

  /** @param {boolean} refocus */
  function closeChordPop(refocus) {
    if (!chordPop) return false;
    chordPop.remove();
    chordPop = null;
    $('chords').setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', chordPopOutside, true);
    if (refocus) $('chords').focus();
    return true;
  }

  function openChordPop() {
    if (closeChordPop(true)) return;
    LC.dom.closeMenu();
    // tabindex -1: klik na neinteraktivní místo uvnitř přesune fokus na nabídku, ne na body (jinak by ji pojistka focusout zavřela).
    chordPop = h('div', { className: 'chord-pop', role: 'dialog', 'aria-label': 'Akordy', tabindex: '-1' });
    chordPop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeChordPop(true);
      } else if (e.key === 'Tab' && chordPop) {
        // Tab za posledním / Shift+Tab před prvním prvkem nabídku zavře a vrátí fokus na tlačítko.
        const els = Array.from(chordPop.querySelectorAll('input:not(:disabled), button:not(:disabled), select:not(:disabled)'));
        const edge = e.shiftKey ? els[0] : els[els.length - 1];
        const at = document.activeElement;
        // Skupina přepínačů je pro Tab jedna zastávka (fokus na zaškrtnutém), okrajem je tedy celá skupina.
        const radio = (/** @type {Element | null | undefined} */ x) => x instanceof HTMLInputElement && x.type === 'radio';
        // Fokus na samotné nabídce (po kliku dovnitř): Shift+Tab z ní je také kraj.
        const isEdge = at === edge || (e.shiftKey && at === chordPop) || (radio(edge) && radio(at) && /** @type {HTMLInputElement} */ (at).name === /** @type {HTMLInputElement} */ (edge).name);
        if (!els.length || isEdge) {
          e.preventDefault();
          closeChordPop(true);
        }
      }
    });
    // Pojistka: fokus mimo nabídku a mimo tlačítko Akordy nabídku zavře (bez přesunu fokusu).
    chordPop.addEventListener('focusout', (e) => {
      const to = /** @type {Node | null} */ (e.relatedTarget);
      if (to && chordPop && !chordPop.contains(to) && to !== $('chords')) closeChordPop(false);
      else if (!to) {
        // Fokus odešel „nikam“ (body): po doběhnutí události zavřít, když okno fokus má a ten je mimo nabídku i tlačítko.
        setTimeout(() => {
          const now = document.activeElement;
          if (chordPop && document.hasFocus() && !(now && (chordPop.contains(now) || now === $('chords')))) closeChordPop(false);
        }, 0);
      }
    });
    document.body.appendChild(chordPop);
    $('chords').setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', chordPopOutside, true);
    paintChordPop();
    const first = /** @type {HTMLElement | null} */ (chordPop.querySelector('input, button'));
    if (first) first.focus();
  }

  /** Obsah nabídky Akordy (UX akordů 4.4); překreslí se po každé změně, fokus zůstane na stejném prvku. */
  function paintChordPop() {
    const pop = chordPop;
    if (!pop) return;
    const s = song();
    const cv = chordView(s);
    const shown = chordPrefs.show();
    const { t, c } = cv.key;
    const names = chordPrefs.names();
    const acc = chordPrefs.acc();
    const active = document.activeElement && pop.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.pk : '';
    const from = LC.chordui.keyName(s, 0, { names, acc });
    const to = LC.chordui.keyName(s, t, { names, acc });
    const play = LC.chordui.keyName(s, t - c, { names, acc });
    const dis = shown ? false : true;
    /** @param {string} name @param {string} label @param {[string, string][]} opts @param {string} cur @param {(v: string) => void} set */
    const seg = (name, label, opts, cur, set) => h('div', { className: 'cp-row' }, [
      h('span', { className: 'cp-lab', id: 'cp-' + name, text: label }),
      h('div', { className: 'seg', role: 'radiogroup', 'aria-labelledby': 'cp-' + name }, opts.map(([v, text]) => h('label', { className: 'seg-opt' + (v === cur ? ' on' : '') }, [
        h('input', {
          type: 'radio', name: 'cp-' + name, value: v, checked: v === cur, disabled: dis, dataset: { pk: name + ':' + v },
          onchange: () => set(v),
        }),
        h('span', {}, accSpans(text)),
      ]))),
    ]);
    /** Znaky ♯ a ♭ ve větším písmu (náhradní písmo je kreslí drobně). @param {string} text */
    const accSpans = (text) => text.split(/([♯♭])/).filter((x) => x).map((x) => (/[♯♭]/.test(x) ? h('span', { className: 'acc', text: x }) : document.createTextNode(x)));
    pop.replaceChildren(
      h('h3', { className: 'cp-title', text: 'Akordy' }),
      h('label', { className: 'cp-row cp-switch' }, [
        h('span', { className: 'cp-lab', text: 'Zobrazit akordy' }),
        h('span', { className: 'hint desk-only cp-key', text: 'Alt+Shift+K' }),
        h('input', { type: 'checkbox', role: 'switch', checked: shown, dataset: { pk: 'show' }, onchange: () => toggleChordView() }),
      ]),
      h('div', { className: 'cp-row' }, [
        h('span', { className: 'cp-lab' }, [
          document.createTextNode('Transpozice'),
          h('small', { 'aria-live': 'polite', text: from && to && t ? from + ' → ' + to : '' }),
        ]),
        h('span', { className: 'cp-step' }, [
          h('button', { type: 'button', className: 'cp-minus', text: '−', 'aria-label': 'O půltón níž', disabled: dis || t <= -11, dataset: { pk: 'minus' }, onclick: () => setChordKey({ t: t - 1 }) }),
          h('output', { className: 'cp-t', text: LC.chordui.signed(t), 'aria-label': 'Transpozice' }),
          h('button', { type: 'button', className: 'cp-plus', text: '+', 'aria-label': 'O půltón výš', disabled: dis || t >= 11, dataset: { pk: 'plus' }, onclick: () => setChordKey({ t: t + 1 }) }),
        ]),
      ]),
      h('div', { className: 'cp-row' }, [
        h('label', { className: 'cp-lab', for: 'cp-capo' }, [
          document.createTextNode('Capo'),
          h('small', { text: c && play && to ? 'Hraješ jako: ' + play + ' (zní ' + to + ')' : '' }),
        ]),
        h('select', {
          id: 'cp-capo', className: 'cp-capo', disabled: dis, dataset: { pk: 'capo' },
          onchange: (/** @type {Event} */ e) => setChordKey({ c: Number(/** @type {HTMLSelectElement} */ (e.target).value) }),
        }, Array.from({ length: 12 }, (_, i) => h('option', { value: String(i), text: i ? String(i) : 'Bez capa', selected: i === c }))),
      ]),
      seg('acc', 'Posuvky', [['auto', 'Podle tóniny'], ['sharp', '♯'], ['flat', '♭']], acc, (v) => {
        chordPrefs.setAcc(/** @type {'auto' | 'sharp' | 'flat'} */ (v));
        chordVer++;
        render();
      }),
      seg('names', 'Zápis', [['cs', 'H, B'], ['en', 'B, B♭']], names, (v) => {
        chordPrefs.setNames(/** @type {'cs' | 'en'} */ (v));
        chordVer++;
        render();
      }),
      h('div', { className: 'cp-sep', role: 'separator' }),
      ...(t || c ? [h('button', { type: 'button', className: 'cp-reset', text: 'Vrátit původní tóninu', disabled: dis, dataset: { pk: 'reset' }, onclick: () => {
        setChordKey({ t: 0, c: 0 });
        // Tlačítko zmizí: fokus na krokovač transpozice, kde se pokračuje.
        const plus = /** @type {HTMLElement | null} */ (chordPop && chordPop.querySelector('.cp-plus'));
        if (plus) plus.focus();
      } })] : []),
      h('p', { className: 'hint', text: 'Transpozice a capo platí jen na tomto zařízení.' }),
      ...(t ? [h('button', { type: 'button', className: 'cp-rewrite', text: 'Přepsat akordy v písni o ' + LC.chordui.semitones(t), disabled: dis, dataset: { pk: 'rewrite' }, onclick: () => rewriteChords() })] : []),
    );
    const r = $('chords').getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    pop.style.top = r.bottom + 4 + 'px';
    if (active) {
      const el = /** @type {HTMLElement | null} */ (pop.querySelector('[data-pk="' + CSS.escape(active) + '"]'));
      if (el && !(/** @type {HTMLButtonElement} */ (el).disabled)) el.focus();
      else {
        const any = /** @type {HTMLElement | null} */ (pop.querySelector('input:not(:disabled), button:not(:disabled), select:not(:disabled)'));
        if (any) any.focus();
      }
    }
  }

  // ---------- akordy: zápis (UX akordů kap. 3.2–3.5, 4.2, 4.3, 10) ----------

  /**
   * Otevřená bublina zápisu akordu: řádek, varianta, pole (řádek Psaní / karta varianty), pozice značky
   * (kódový bod v zápisu varianty), kurzor pole při otevření (UTF-16, kam se fokus vrátí) a pořadí
   * otevření (jedno otevření = jeden krok Zpět).
   * @type {{ lid: string, vid: string, card: boolean, at: number, caret: number, seq: number, el: HTMLElement, input: HTMLInputElement } | null}
   */
  let chordEd = null;
  let chordEdSeq = 0;

  /** Pole, ve kterém je otevřená bublina (klíč data-focus). */
  function chordEdKey() {
    return chordEd ? (chordEd.card ? 'variant:' + chordEd.vid : 'line:' + chordEd.lid) : '';
  }

  /** Je bublina otevřená nad polem `ta`? @param {HTMLTextAreaElement} ta */
  function chordEdHere(ta) {
    return !!chordEd && ta.dataset.focus === chordEdKey();
  }

  /**
   * Zápis akordů jde jen v napsané tónině (UX akordů 3.5 bod 7): při transpozici nebo capu hláška
   * s Vrátit tóninu. Vrací true, když je zápis zablokovaný. Vrátit tóninu vrátí fokus tam, odkud zápis
   * přišel (pole na místo kurzoru, segment pásu), aby šlo hned psát dál.
   */
  function chordWriteBlocked() {
    const msg = LC.chordui.writeBlocked(chordPrefs.key(song().id));
    if (!msg) return false;
    const a = document.activeElement;
    const key = a instanceof HTMLElement ? a.dataset.focus : undefined;
    const pos = a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement ? a.selectionStart ?? undefined : undefined;
    const lid = activeLine();
    toast.show(msg, [{ label: 'Vrátit tóninu', run: () => {
      setChordKey({ t: 0, c: 0 });
      if (key && document.querySelector('[data-focus="' + CSS.escape(key) + '"]')) focusKey(key, pos);
      else if (lid) focusLine(lid);
    } }]);
    return true;
  }

  /** Zápis akordu zapne Zobrazit akordy, když bylo vypnuté (UX akordů 3.1 bod 2). */
  function ensureChordsShown() {
    if (chordPrefs.show()) return;
    chordPrefs.setShow(true);
    chordVer++;
    announce('Akordy se zobrazují.');
  }

  /** Místo akordu v zápisu varianty (značka důrazu a písmeno za ní = jedno místo). @param {Song} s @param {string} vid @param {number} at */
  function chordPlace(s, vid, at) {
    return LC.chordui.placeAt(s.a[vid].x, at, stressOn(s), songLang(s));
  }

  /**
   * Uložený akord varianty na místě `at` (bez transpozice): [uložená pozice, akord], jinak null. Akord
   * uložený na značce důrazu „+“ patří k písmenu za ní.
   * @param {Song} s @param {string} vid @param {string} lid @param {number} at
   * @returns {[number, string] | null}
   */
  function storedChordEntry(s, vid, lid, at) {
    const k = LC.chords.effective(s, vid, lid) || [];
    return k.find((c) => c[0] === at) || k.find((c) => chordPlace(s, vid, c[0]) === at) || null;
  }

  /** Uložený akord varianty na místě `at`, jinak ''. @param {Song} s @param {string} vid @param {string} lid @param {number} at */
  function storedChordAt(s, vid, lid, at) {
    const c = storedChordEntry(s, vid, lid, at);
    return c ? c[1] : '';
  }

  /**
   * Uloží akord varianty (op setChord). Vrátí false a ukáže důvod, když to nejde (limit 200 akordů,
   * chyba uložení). `merge` = klíč kroku Zpět (bublina = jeden krok za celé otevření), `warn` = kam
   * napsat limit, `render: false` = bez překreslení.
   * @param {string} vid @param {number} at @param {string} chord
   * @param {{ merge?: string, warn?: (text: string) => void, render?: boolean }} [opts]
   */
  function saveChord(vid, at, chord, opts = {}) {
    const { merge, warn } = opts;
    /** @type {{ song: Song }} */
    let res;
    try {
      res = LC.ops.apply(song(), { type: 'setChord', variant: vid, at, chord });
    } catch (e) {
      if (e instanceof U.LcError && e.code === 'limit') {
        if (warn) warn('Řádek už má ' + U.LIMITS.chords + ' akordů.');
        return false;
      }
      toast.show('Akord se nepodařilo uložit.');
      return false;
    }
    if (res.song === song()) return true;
    ensureChordsShown();
    return !!act(() => res.song, { ...(merge ? { merge, hold: true } : {}), render: opts.render !== false });
  }

  /**
   * Oznámení po uložení akordu (bublina i pás): slovo tak, jak je v textu.
   * @param {string} vid @param {number} at @param {string} chord
   */
  function announceChord(vid, at, chord) {
    const s = song();
    const info = s.a[vid] ? LC.chordui.placeInfo(s.a[vid].x, at, stressOn(s), songLang(s)) : { word: '' };
    announce(chord ? 'Akord ' + chord + (info.word ? ' nad ' + info.word : ' na konci řádku') + '.' : 'Akord smazán.');
  }

  /** Posune akord varianty (op moveChord); obsazené místo nebo chyba = false. @param {string} vid @param {number} from @param {number} to @param {string} [merge] */
  function moveChordTo(vid, from, to, merge) {
    /** @type {{ song: Song }} */
    let res;
    try {
      res = LC.ops.apply(song(), { type: 'moveChord', variant: vid, from, to });
    } catch {
      return false;
    }
    if (res.song === song()) return false;
    return !!act(() => res.song, merge ? { merge, hold: true } : {});
  }

  /**
   * Otevře bublinu nad znakem `at` varianty (Alt+K v řádku / kartě, klik na akord). `caret` = kurzor
   * pole, kam se po Enter / Esc vrátí fokus.
   * @param {string} lid @param {string} vid @param {boolean} card @param {number} at @param {number} caret
   */
  function openChordEd(lid, vid, card, at, caret) {
    // Jiná bublina (klik na jiný akord): rozepsané uložit jako při kliku mimo.
    if (chordEd) closeChordEd(true, false);
    if (chordEd || chordWriteBlocked()) return;
    closeChordPop(false);
    LC.dom.closeMenu();
    ensureChordsShown();
    const s = song();
    const len = LC.chords.cpLength(s.a[vid].x);
    const el = h('div', { className: 'chord-ed', role: 'dialog', 'aria-label': 'Zápis akordu', tabindex: '-1' });
    const input = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', className: 'ce-in', maxLength: U.LIMITS.chordText, autocomplete: 'off', spellcheck: false,
      autocapitalize: 'off', autocorrect: 'off', 'aria-describedby': 'ce-hint ce-warn',
    }));
    // Čekající akord za koncem textu (krok A) se upravuje na svém místě; jinak nejvýš konec řádku.
    const k = LC.chords.effective(s, vid, lid) || [];
    const place = chordPlace(s, vid, k.some((c) => c[0] === at) ? at : Math.min(at, len));
    chordEd = { lid, vid, card, at: place, caret, seq: ++chordEdSeq, el, input };
    el.append(
      h('p', { className: 'ce-cap' }),
      input,
      h('p', { className: 'ce-hint', id: 'ce-hint', text: 'Enter uloží · Mezera / Tab další slovo · Esc zavře' }),
      h('p', { className: 'ce-warn', id: 'ce-warn', 'aria-live': 'polite' }),
    );
    input.addEventListener('keydown', chordEdKeydown);
    // Fokus na samotné bublině (po kliku na místo bez ovládání): Esc zavře, Tab vrátí fokus do pole.
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeChordEd(false, true);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        input.focus();
      }
    });
    input.addEventListener('input', () => {
      if (!chordEd) return;
      const v = input.value;
      const f = LC.chords.fixCase(v);
      if (f !== v) {
        const p = input.selectionStart;
        input.value = f;
        input.setSelectionRange(p, p);
      }
      chordEdWarn();
    });
    // Klik dovnitř na místo bez ovládání dá fokus bublině (tabindex −1); fokus mimo = uložit a zavřít.
    el.addEventListener('focusout', (e) => {
      const to = /** @type {Node | null} */ (e.relatedTarget);
      const mine = chordEd && chordEd.el === el ? chordEd : null;
      if (!mine || (to && el.contains(to))) return;
      if (to) {
        closeChordEd(true, false, true);
        return;
      }
      setTimeout(() => {
        const now = document.activeElement;
        if (chordEd === mine && document.hasFocus() && !(now && el.contains(now))) closeChordEd(true, false, true);
      }, 0);
    });
    document.body.appendChild(el);
    document.addEventListener('scroll', placeChordEd, true);
    window.addEventListener('resize', placeChordEd);
    render();
    chordEdFill();
    input.focus();
  }

  /** Text pole a popisky bubliny pro aktuální pozici. */
  function chordEdFill() {
    if (!chordEd) return;
    const s = song();
    const v = s.a[chordEd.vid];
    if (!v) return;
    const info = LC.chordui.placeInfo(v.x, chordEd.at, stressOn(s), songLang(s));
    const cap = /** @type {HTMLElement} */ (chordEd.el.querySelector('.ce-cap'));
    cap.textContent = info.word ? 'Akord nad „' + info.word + '“' : 'Akord na konci řádku';
    chordEd.input.setAttribute('aria-label', info.word ? 'Akord nad slabikou ' + info.syllable + ', slovo ' + info.word : 'Akord na konci řádku');
    chordEd.input.value = storedChordAt(s, chordEd.vid, chordEd.lid, chordEd.at);
    chordEd.input.select();
    chordEdWarn();
    placeChordEd();
  }

  /** Upozornění pod polem: nerozpoznaný zápis, plný řádek (UX akordů 2, 8). */
  function chordEdWarn() {
    if (!chordEd) return;
    const warn = /** @type {HTMLElement} */ (chordEd.el.querySelector('.ce-warn'));
    const s = song();
    const v = chordEd.input.value.trim();
    const k = LC.chords.effective(s, chordEd.vid, chordEd.lid) || [];
    const full = k.length >= U.LIMITS.chords && !storedChordEntry(s, chordEd.vid, chordEd.lid, chordEd.at);
    const unknown = !!v && !LC.chords.parse(LC.chords.fixCase(v), chordPrefs.names());
    const text = full ? 'Řádek už má ' + U.LIMITS.chords + ' akordů.' : unknown ? 'Tento zápis neznám – uloží se, jak je, a transpozice ho nezmění.' : '';
    if (warn.textContent !== text) warn.textContent = text;
  }

  /** Pole (textarea), nad kterým je bublina. */
  function chordEdField() {
    return /** @type {HTMLTextAreaElement | null} */ (chordEd ? document.querySelector('[data-focus="' + CSS.escape(chordEdKey()) + '"]') : null);
  }

  /**
   * Poloha bubliny: nad značkou místa, když se nad řádek nevejde, pod řádek; vodorovně v editoru
   * (panelu) 8 px od okrajů (UX akordů 3.2).
   */
  function placeChordEd() {
    if (!chordEd) return;
    const ta = chordEdField();
    const mark = ta && ta.parentElement ? ta.parentElement.querySelector('.ch-cur') : null;
    const el = chordEd.el;
    if (!ta || !mark) {
      el.style.visibility = 'hidden';
      return;
    }
    el.style.visibility = '';
    const m = mark.getBoundingClientRect();
    const box = (chordEd.card ? $('panel') : $('editor')).getBoundingClientRect();
    const row = ta.getBoundingClientRect();
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    const lo = Math.max(8, box.left + 8);
    const hi = Math.min(innerWidth - 8, box.right - 8) - w;
    el.style.left = Math.round(Math.max(lo, Math.min(m.left - 16, hi))) + 'px';
    // Nad značkou je pás akordů (výška štítku), bublina nad ním – ale nikdy přes hlavičku (u karty
    // přes horní okraj panelu); jinak pod řádek.
    const top = document.querySelector('header.top');
    const min = (chordEd.card ? box.top : top ? top.getBoundingClientRect().bottom : 0) + 8;
    const above = m.top - 20 - 4 - hgt;
    el.style.top = Math.round(above >= Math.max(8, min) ? above : Math.min(row.bottom + 4, innerHeight - hgt - 8)) + 'px';
  }

  /**
   * Uloží rozepsaný akord bubliny na aktuální pozici. Prázdné pole na místě s akordem = smazat.
   * `render: false` = bez překreslení.
   * @param {{ render?: boolean }} [opts]
   * @returns {boolean} false = nejde uložit (bublina zůstane otevřená)
   */
  function chordEdSave(opts = {}) {
    if (!chordEd) return true;
    const ed = chordEd;
    const s = song();
    if (!s.a[ed.vid]) return true;
    const chord = LC.chords.clean(LC.chords.fixCase(ed.input.value.trim()));
    const entry = storedChordEntry(s, ed.vid, ed.lid, ed.at);
    if (chord === (entry ? entry[1] : '')) return true;
    const warn = /** @type {HTMLElement} */ (ed.el.querySelector('.ce-warn'));
    const ok = saveChord(ed.vid, entry ? entry[0] : ed.at, chord, { merge: 'chord-ed:' + ed.seq, render: opts.render, warn: (t) => {
      warn.textContent = t;
    } });
    if (!ok) return false;
    announceChord(ed.vid, ed.at, chord);
    return true;
  }

  /**
   * Zavře bublinu. `save` = nejdřív uložit rozepsaný akord (Enter, klik mimo); `refocus` = fokus zpět do
   * pole na kurzor z otevření (Enter, Esc); `later` = překreslit až po kliku, kvůli kterému fokus odešel
   * (jinak by překreslení tlačítko pod myší vyměnilo a klik by se ztratil).
   * @param {boolean} save @param {boolean} refocus @param {boolean} [later]
   */
  function closeChordEd(save, refocus, later = false) {
    if (!chordEd) return;
    if (save && !chordEdSave({ render: !later })) return;
    const ed = chordEd;
    chordEd = null;
    document.removeEventListener('scroll', placeChordEd, true);
    window.removeEventListener('resize', placeChordEd);
    const back = refocus || ed.el.contains(document.activeElement);
    ed.el.remove();
    if (later) {
      const ta = document.querySelector('[data-focus="' + CSS.escape(ed.card ? 'variant:' + ed.vid : 'line:' + ed.lid) + '"]');
      if (ta instanceof HTMLTextAreaElement) paintLayer(ta);
      renderSoon();
      return;
    }
    render();
    if (back) focusKey(ed.card ? 'variant:' + ed.vid : 'line:' + ed.lid, ed.caret);
  }

  /** Bublina bez pole (jiná píseň, pohled): zavřít bez uložení a bez překreslení. */
  function dropChordEd() {
    if (!chordEd) return;
    const ed = chordEd;
    chordEd = null;
    document.removeEventListener('scroll', placeChordEd, true);
    window.removeEventListener('resize', placeChordEd);
    ed.el.remove();
  }

  /** Přesune značku bubliny na jinou pozici (Mezera / Tab, Alt+šipky) a překreslí pole. @param {number} at */
  function chordEdMoveTo(at) {
    if (!chordEd) return;
    chordEd.at = chordPlace(song(), chordEd.vid, at);
    const ta = chordEdField();
    if (ta) paintLayer(ta, false);
    chordEdFill();
  }

  /**
   * Klávesy v bublině (UX akordů 3.2): Enter uloží a zavře, Mezera / Tab uloží a jde na další slovo,
   * Shift+Tab na předchozí, Alt+←/→ posune akord (nebo prázdnou značku) o znak, Esc zavře bez uložení.
   * Zpět / Znovu (Ctrl+Z, Ctrl+Y) jen v poli; ostatní klávesy (zkratky aplikace) jdou dál.
   * @param {KeyboardEvent} e
   */
  function chordEdKeydown(e) {
    if (!chordEd || e.isComposing) return;
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
    const arrow = (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    const undoKey = (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY');
    if (!(e.key === 'Escape' || e.key === 'Enter' || ((e.key === ' ' || e.key === 'Tab') && plain) || arrow || undoKey)) return;
    e.stopPropagation();
    const ed = chordEd;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeChordEd(false, true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      closeChordEd(true, true);
    } else if ((e.key === ' ' || e.key === 'Tab') && plain) {
      e.preventDefault();
      if (!chordEdSave()) return;
      const x = song().a[ed.vid].x;
      const next = LC.chordui.nextWord(x, ed.at, e.key === 'Tab' && e.shiftKey ? -1 : 1);
      if (next === null) closeChordEd(false, true);
      else chordEdMoveTo(next);
    } else if (arrow) {
      e.preventDefault();
      if (!chordEdSave()) return;
      const s = song();
      const len = LC.chords.cpLength(s.a[ed.vid].x);
      let to = ed.at + (e.key === 'ArrowLeft' ? -1 : 1);
      // Značku důrazu „+“ přeskočí (je jedno místo s písmenem za ní).
      if (e.key === 'ArrowLeft') while (to >= 0 && to < len && chordPlace(s, ed.vid, to) !== to) to--;
      else to = chordPlace(s, ed.vid, to);
      // Čekající akord za koncem textu jde posouvat i tam, kde stojí.
      if (to < 0 || to > Math.max(len, ed.at)) return;
      const has = storedChordEntry(s, ed.vid, ed.lid, ed.at);
      // Přes jiný akord nepřeskočí: obsazené sousední místo = stát.
      if (storedChordAt(s, ed.vid, ed.lid, to)) return;
      if (has && !moveChordTo(ed.vid, has[0], to, 'chord-ed:' + ed.seq)) return;
      chordEdMoveTo(to);
    }
  }

  /**
   * Alt+K v poli řádku nebo karty: bublina nad písmenem u kurzoru (začátek výběru).
   * @param {HTMLTextAreaElement} ta @param {string} lid @param {string} vid @param {boolean} card
   */
  function chordEdFromField(ta, lid, vid, card) {
    const s = song();
    if (!s.a[vid]) return;
    const caret = ta.selectionStart || 0;
    openChordEd(lid, vid, card, toCp(s.a[vid].x, U.cleanPos(ta.value, caret)), caret);
  }

  /**
   * Klik myší na štítek akordu v poli = úprava v bublině (UX akordů 3.2); dotyk upravuje v panelu Řádek.
   * @param {HTMLTextAreaElement} ta @param {PointerEvent} e
   */
  function chordLabelPointer(ta, e) {
    const label = e.target instanceof Element ? e.target.closest('.stress-layer .ch') : null;
    if (!label || e.pointerType !== 'mouse' || e.button !== 0) return;
    const tg = layerTarget(ta);
    const pos = Number(/** @type {HTMLElement} */ (label).dataset.pos);
    if (!tg || !tg.lid || !Number.isInteger(pos)) return;
    e.preventDefault();
    const caret = document.activeElement === ta ? ta.selectionStart || 0 : toUnits(song().a[tg.vid].x, pos);
    openChordEd(tg.lid, tg.vid, !ta.dataset.focus?.startsWith('line:'), pos, caret);
  }

  // ---------- panel Řádek: sekce AKORDY (UX akordů 3.3, 4.3) ----------

  /** Akord uložený bez překreslení (čeká se na klik, kam odešel fokus z bubliny nebo pole pásu). */
  let chordStale = false;

  /** Překreslit až po kliku, který právě probíhá (klik sám překreslí dřív, pak se nic nestane). */
  function renderSoon() {
    chordStale = true;
    setTimeout(() => {
      if (chordStale) render();
    }, 400);
  }
  /** Vybraná slabika pásu akordů (řádek, varianta, index segmentu). @type {{ lid: string, vid: string, seg: number } | null} */
  let chordSel = null;
  /** Píseň a řádek („id:řádek“), u kterého se v písni bez akordů otevřela sekce AKORDY (Přidat akordy). @type {string | null} */
  let chordAdd = null;

  /**
   * Pás slabik používané varianty řádku. `shown` = akordy tak, jak je ukazuje vrstva (transpozice, capo,
   * pravopis), jen k zobrazení při zablokovaném zápisu.
   * @param {Song} s @param {string} lid @param {boolean} [shown]
   */
  function chordBandOf(s, lid, shown = false) {
    const vid = s.r[lid].m;
    const view = shown ? chordView(s).opts || LC.chordui.viewOpts(s, { ...chordPrefs.key(s.id), names: chordPrefs.names(), acc: chordPrefs.acc() }) : null;
    return LC.chordui.band(s.a[vid].x, LC.chords.effective(s, vid, lid), stressOn(s), songLang(s), view);
  }

  /**
   * Uloží akord do vybrané slabiky (čip, Enter v poli): první akord slabiky se nahradí, jinak nový na
   * začátku slabiky; výběr jde na další slabiku. Prázdný = smazat první akord slabiky.
   * @param {string} lid @param {string} chord @param {boolean} advance
   */
  function chordBandSave(lid, chord, advance) {
    if (!chordSel || chordSel.lid !== lid || chordWriteBlocked()) return;
    const s = song();
    const sel = chordSel;
    const b = chordBandOf(s, lid);
    const seg = b.segs[sel.seg];
    if (!seg) return;
    const c = LC.chords.clean(LC.chords.fixCase(chord.trim()));
    const at = seg.chords.length ? seg.chords[0].pos : seg.at;
    const cur = seg.chords.length ? seg.chords[0].chord : '';
    if (c !== cur) {
      if (!saveChord(sel.vid, at, c, { warn: (t) => toast.show(t) })) return;
      announceChord(sel.vid, at, c);
    }
    if (advance && sel.seg + 1 < b.segs.length) chordSel = { ...sel, seg: sel.seg + 1 };
    render();
  }

  /** ◀ ▶: první akord vybrané slabiky o slabiku (přes jiný akord nepřeskočí). @param {string} lid @param {-1 | 1} dir */
  function chordBandMove(lid, dir) {
    if (!chordSel || chordSel.lid !== lid || chordWriteBlocked()) return;
    const s = song();
    const b = chordBandOf(s, lid);
    const seg = b.segs[chordSel.seg];
    const to = b.segs[chordSel.seg + dir];
    if (!seg || !seg.chords.length || !to || to.chords.length) return;
    if (!moveChordTo(chordSel.vid, seg.chords[0].pos, to.at)) return;
    chordSel = { ...chordSel, seg: chordSel.seg + dir };
    render();
  }

  /**
   * Sekce AKORDY v panelu Řádek: pás slabik používané varianty s akordy nad nimi, pole, ◀ ▶ a čipy
   * akordů písně. V písni bez akordů jen po Přidat akordy.
   * @param {Song} s @param {string} lid @param {number} lineNo
   * @returns {HTMLElement[]}
   */
  function chordSection(s, lid, lineNo) {
    const cv = chordView(s);
    if (!cv.has && chordAdd !== s.id + ':' + lid) return [];
    const vid = s.r[lid].m;
    if (chordSel && (chordSel.lid !== lid || chordSel.vid !== vid)) chordSel = null;
    const fine = matchMedia('(pointer: fine)').matches && !isNarrow();
    const out = [h('h3', { className: 'note-head chord-head', text: fine ? 'Akordy' : 'Akordy – ťukni na slabiku' })];
    const block = LC.chordui.writeBlocked(cv.key);
    if (fine && !block) out.push(h('p', { className: 'hint', text: 'Klikni na slabiku nebo použij Alt+K v řádku.' }));
    if (block) {
      out.push(h('div', { className: 'chord-block' }, [
        h('p', { className: 'hint', text: block }),
        h('button', { type: 'button', className: 'chord-unblock', text: 'Vrátit tóninu', dataset: { focus: 'chord-unblock' }, onclick: () => {
          setChordKey({ t: 0, c: 0 });
          // Tlačítko po překreslení zmizí: fokus na vybraný (jinak první) segment pásu.
          const segs = chordBandOf(song(), lid).segs.length;
          const i = chordSel && chordSel.lid === lid && chordSel.seg < segs ? chordSel.seg : 0;
          focusKey(segs ? 'cband:' + lid + ':' + i : 'line:' + lid);
        } }),
      ]));
    }
    const b = chordBandOf(s, lid, !!block);
    if (!b.segs.length) {
      out.push(h('p', { className: 'muted', text: 'Napiš řádek a pak k němu přidáš akordy.' }));
      return out;
    }
    const names = chordPrefs.names();
    /** @type {HTMLButtonElement[]} */
    const buttons = [];
    const selIdx = chordSel ? chordSel.seg : -1;
    let n = 0;
    const words = b.words.map((segs) => h('span', { className: 'cband-word' }, segs.map((seg) => {
      const i = n++;
      const chords = seg.chords.map((c) => c.chord);
      const say = chords.length ? ', akord ' + chords.map((c) => LC.chordui.speak(c, names)).join(', ') : ', bez akordu';
      const btn = /** @type {HTMLButtonElement} */ (h('button', {
        type: 'button', className: 'cband-seg' + (chords.length ? ' has' : ''), tabIndex: -1,
        'aria-label': seg.syllable + (seg.word !== seg.syllable ? ', slovo ' + seg.word : '') + say,
        'aria-current': i === selIdx ? 'true' : false, dataset: { focus: 'cband:' + lid + ':' + i },
        onclick: (/** @type {MouseEvent} */ e) => {
          if (chordWriteBlocked()) return;
          chordSel = { lid, vid, seg: i };
          render();
          // Klik myší: rovnou psát do pole (dotyk nechá fokus na segmentu bez klávesnice, klávesnice
          // Enter jen vybere a Tab jde do pole).
          const type = 'pointerType' in e ? /** @type {PointerEvent} */ (e).pointerType : '';
          if (e.detail > 0 && (type ? type === 'mouse' : matchMedia('(pointer: fine)').matches)) {
            const f = document.querySelector('[data-focus="' + CSS.escape('cband-in:' + lid) + '"]');
            if (f instanceof HTMLInputElement) {
              f.focus();
              f.select();
            }
          }
        },
        onkeydown: (/** @type {KeyboardEvent} */ e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const t = buttons[i + (e.key === 'ArrowLeft' ? -1 : 1)];
          if (t) {
            for (const o of buttons) o.tabIndex = -1;
            t.tabIndex = 0;
            t.focus();
          }
        },
      }, [
        h('span', { className: 'cband-ch', 'aria-hidden': 'true', text: chords.join(' ') }),
        h('span', { className: 'cband-t', text: seg.text }),
      ]));
      buttons.push(btn);
      return btn;
    })));
    (buttons[selIdx] || buttons[0]).tabIndex = 0;
    out.push(h('div', { className: 'cband', role: 'group', 'aria-label': 'Akordy – slabiky řádku ' + lineNo }, words));
    const seg = selIdx >= 0 ? b.segs[selIdx] : undefined;
    if (seg && !block) {
      const cur = seg.chords.length ? seg.chords[0].chord : '';
      const warn = h('p', { className: 'ce-warn', 'aria-live': 'polite' });
      const k = LC.chords.effective(s, vid, lid) || [];
      const full = !cur && k.length >= U.LIMITS.chords;
      const field = /** @type {HTMLInputElement} */ (h('input', {
        type: 'text', className: 'cband-in', value: cur, maxLength: U.LIMITS.chordText, autocomplete: 'off', spellcheck: false,
        autocapitalize: 'off', autocorrect: 'off', enterKeyHint: 'next', dataset: { focus: 'cband-in:' + lid },
        'aria-label': 'Akord nad slabikou ' + seg.syllable + ', slovo ' + seg.word,
        oninput: () => {
          const f = LC.chords.fixCase(field.value);
          if (f !== field.value) {
            const p = field.selectionStart;
            field.value = f;
            field.setSelectionRange(p, p);
          }
          const v = field.value.trim();
          const unk = !!v && !LC.chords.parse(v, names);
          warn.textContent = full ? 'Řádek už má ' + U.LIMITS.chords + ' akordů.' : unk ? 'Tento zápis neznám – uloží se, jak je, a transpozice ho nezmění.' : '';
        },
        onkeydown: (/** @type {KeyboardEvent} */ e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            chordBandSave(lid, field.value, true);
          }
        },
        // Odchod z pole uloží napsané (nic se tiše nezahodí). Překreslení až po kliku, na který fokus
        // odešel (jinak by překreslení tlačítko pod prstem vyměnilo a klik by se ztratil); čip a Smazat
        // napsané přebijí.
        onblur: (/** @type {FocusEvent} */ e) => {
          if (rendering || !field.isConnected || !chordSel) return;
          const v = LC.chords.clean(LC.chords.fixCase(field.value.trim()));
          const to = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
          if (v === cur || (to && to.matches('.cband-chip, .cband-del'))) return;
          if (!saveChord(vid, seg.chords.length ? seg.chords[0].pos : seg.at, v, { warn: (t) => toast.show(t), render: false })) return;
          announceChord(vid, seg.chords.length ? seg.chords[0].pos : seg.at, v);
          renderSoon();
        },
      }));
      const prev = b.segs[selIdx - 1];
      const next = b.segs[selIdx + 1];
      out.push(h('div', { className: 'cband-edit' }, [
        field,
        h('button', {
          type: 'button', className: 'icon cband-move', 'aria-label': 'Posunout akord doleva', title: 'Posunout akord doleva',
          disabled: !cur || !prev || prev.chords.length > 0, dataset: { focus: 'cband-left:' + lid }, onclick: () => chordBandMove(lid, -1),
        }, [LC.dom.icon('left')]),
        h('button', {
          type: 'button', className: 'icon cband-move', 'aria-label': 'Posunout akord doprava', title: 'Posunout akord doprava',
          disabled: !cur || !next || next.chords.length > 0, dataset: { focus: 'cband-right:' + lid }, onclick: () => chordBandMove(lid, 1),
        }, [LC.dom.icon('right')]),
      ]));
      if (full) warn.textContent = 'Řádek už má ' + U.LIMITS.chords + ' akordů.';
      out.push(warn);
      const chips = LC.chordui.topChords(s);
      out.push(h('div', { className: 'cband-chips', role: 'group', 'aria-label': 'Akordy písně' }, [
        ...chips.map((c, i) => h('button', {
          type: 'button', className: 'chip cband-chip', text: c, disabled: full, dataset: { focus: 'cchip:' + i },
          'aria-label': 'Akord ' + LC.chordui.speak(c, names), onclick: () => chordBandSave(lid, c, true),
        })),
        cur ? h('button', { type: 'button', className: 'chip cband-del', text: 'Smazat', dataset: { focus: 'cchip-del' }, onclick: () => chordBandSave(lid, '', false) }) : null,
      ]));
    }
    if (b.exact) out.push(h('p', { className: 'hint', text: 'Přesnou polohu na písmeno nastavíš na počítači (Alt+K v řádku).' }));
    return out;
  }

  /** Přidat akordy (UX akordů 3.3 bod 2): otevře sekci AKORDY a vybere první slabiku. @param {string} lid */
  function addChordsTo(lid) {
    if (chordWriteBlocked()) return;
    const s = song();
    chordAdd = s.id + ':' + lid;
    chordSel = chordBandOf(s, lid).segs.length ? { lid, vid: s.r[lid].m, seg: 0 } : null;
    render();
    focusKey(chordSel ? 'cband:' + lid + ':0' : 'line:' + lid);
  }

  const STRESS_FAIL = /** @type {Record<string, string>} */ ({
    'no-word': 'Kurzor není ve slově.',
    'no-syllable': 'Tady není slabika.',
    literal: 'Mezi hvězdičkami jsou skutečné verzálky.',
    cannot: 'Tady důraz nejde – před slovem je doslovné +.',
    'too-long': 'Výběr je moc dlouhý.',
  });

  /** Index v UTF-16 → index v kódových bodech. @param {string} x @param {number} i */
  const toCp = (x, i) => Array.from(x.slice(0, i)).length;
  /** Index v kódových bodech → index v UTF-16. @param {string} x @param {number} i */
  const toUnits = (x, i) => Array.from(x).slice(0, i).join('').length;

  /**
   * Přepnout důraz (UX přízvuků 5) na slabice u kurzoru nebo ve výběru [start, end) varianty `vid` řádku
   * `lid`; pozice v UTF-16 textu varianty. Vrátí nový výběr (UTF-16), nebo null.
   * @param {string} lid @param {string} vid @param {number} start @param {number} end
   * @returns {[number, number] | null}
   */
  function toggleStressAt(lid, vid, start, end) {
    const s = song();
    if (!stressOn(s)) {
      stressOffToast();
      return null;
    }
    const x = s.a[vid].x;
    const lg = songLang(s);
    /** @type {{ song: Song, cursor?: [number, number] }} */
    let res;
    try {
      res = LC.ops.apply(s, { type: 'toggleStress', variant: vid, at: toCp(x, start), end: toCp(x, end) });
    } catch (e) {
      if (e instanceof U.LcError && (e.code === 'stress' || e.code === 'limit')) {
        lineHint(lid, e.code === 'limit' ? 'Řádek by byl moc dlouhý.' : STRESS_FAIL[e.message] || STRESS_FAIL.cannot);
        return null;
      }
      throw e;
    }
    const nx = res.song.a[vid].x;
    if (!act(() => res.song, { render: false })) return null;
    announce(stressChange(x, nx, lg));
    const c = res.cursor || [0, 0];
    return [toUnits(nx, c[0]), toUnits(nx, c[1])];
  }

  /** Oznámení čtečce po přepnutí (UX přízvuků 9). @param {string} x @param {string} nx @param {string} lg */
  function stressChange(x, nx, lg) {
    const a = LC.stress.parse(x, true, lg);
    const b = LC.stress.parse(nx, true, lg);
    const was = new Set(a.syl.filter((y) => y.stress).map((y) => y.from));
    const now = b.syl.filter((y) => y.stress).map((y) => y.from);
    const added = b.syl.filter((y) => y.stress && !was.has(y.from));
    const removed = a.syl.filter((y) => y.stress && !now.includes(y.from));
    const one = added.length + removed.length === 1;
    if (!one) return added.length ? 'Důraz na ' + added.length + ' slabikách.' : 'Důraz zrušen na ' + removed.length + ' slabikách.';
    const p = added.length ? b : a;
    const y = added.length ? added[0] : removed[0];
    const ch = Array.from(p.read.toLocaleLowerCase('cs'));
    const w = p.words[y.word];
    const syl = ch.slice(y.from, y.to).join('');
    const word = ch.slice(w.from, w.to).join('');
    return added.length ? 'Důraz na slabice ' + syl + ' ve slově ' + word + '.' : 'Důraz zrušen: ' + syl + ' ve slově ' + word + '.';
  }

  /** Alt+P / Alt+Shift+P v písni bez důrazných slabik (UX přízvuků 5.4). */
  function stressOffToast() {
    toast.show('V této písni jsou důrazné slabiky vypnuté.', [{ label: 'Zapnout', run: () => setStressMode(true) }]);
  }

  /** Po přepnutí důrazu: překreslit a vrátit fokus i výběr do pole. @param {string} key @param {[number, number]} sel */
  function refocusAfterStress(key, sel) {
    render();
    const el = /** @type {HTMLTextAreaElement | null} */ (document.querySelector('[data-focus="' + CSS.escape(key) + '"]'));
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(Math.min(sel[0], el.value.length), Math.min(sel[1], el.value.length));
  }

  /** Alt+Shift+P / tlačítko v hlavičce: Zobrazit důraz (UX přízvuků 3.7). */
  function toggleStressView() {
    if (!stressOn(song())) {
      stressOffToast();
      return;
    }
    stressView = !stressView;
    prefSet(STRESS_VIEW_KEY, stressView ? '1' : '0');
    render();
    announce(stressView ? 'Důraz se zobrazuje.' : 'Důraz je skrytý.');
  }

  /** Tlačítka Zobrazit důraz a ? Nápověda v hlavičce. */
  function updateStressTools() {
    const s = song();
    const on = stressOn(s);
    const btn = $('stress-view');
    btn.classList.toggle('hidden', !on);
    btn.setAttribute('aria-pressed', String(stressView));
    btn.classList.toggle('on', stressView);
    const ico = stressView ? 'stress' : 'stressoff';
    if (btn.dataset.ico !== ico) {
      btn.dataset.ico = ico;
      btn.replaceChildren(LC.dom.icon(ico));
    }
    const help = $('stress-help');
    help.classList.toggle('hidden', !on || view() !== 'e');
    help.setAttribute('aria-expanded', String(helpOpen));
    help.classList.toggle('on', helpOpen);
  }

  /**
   * Zapnutí / vypnutí důrazných slabik v písni (UX přízvuků 3.1–3.3): v písni s verzálkami se před
   * zapnutím zeptá, při vypnutí se značkami nabídne Nechat / Odstranit.
   * @param {boolean} on
   */
  function setStressMode(on) {
    const s = song();
    const lg = songLang(s);
    if (on === stressOn(s)) return;
    const vids = M.lineOrder(s).flatMap((lid) => s.r[lid].v);
    if (on) {
      /** @type {string[]} */
      const words = [];
      let lines = 0;
      for (const vid of vids) {
        const p = LC.stress.parse(s.a[vid].x, true, lg);
        const caps = p.syl.filter((y) => y.caps);
        if (!caps.length) continue;
        lines++;
        const ch = Array.from(p.plain);
        for (const y of caps) {
          const w = p.words[y.word];
          const t = ch.slice(w.from, w.to).join('');
          const short = Array.from(t).length > 20 ? Array.from(t).slice(0, 19).join('') + '…' : t;
          if (words.length < 2 && !words.includes(short)) words.push(short);
        }
      }
      if (!lines) {
        act({ type: 'setStressMode', on: true });
        return;
      }
      LC.dom.dialog('Zapnout důrazné slabiky?', [
        h('p', { text: 'V písni jsou verzálky, které by se změnily v důraz – ' + T.count(lines, ['řádek', 'řádky', 'řádků']) + ', třeba ' + words.map((w) => '„' + w + '“').join(', ') + '.' }),
        h('p', { text: 'Skutečné verzálky piš mezi hvězdičky: *OK*.' }),
      ], [{ label: 'Zrušit' }, { label: 'Zapnout', primary: true, run: (close) => {
        close();
        act({ type: 'setStressMode', on: true });
      } }], { className: 'stress-dialog' });
      return;
    }
    let marks = 0;
    let any = false;
    for (const vid of vids) {
      const x = s.a[vid].x;
      const p = LC.stress.parse(x, true, lg);
      marks += p.syl.filter((y) => y.stress).length;
      if (p.read !== x) any = true;
    }
    if (!any) {
      act({ type: 'setStressMode', on: false });
      return;
    }
    const keep = /** @type {HTMLInputElement} */ (h('input', { type: 'radio', name: 'stress-off', value: 'keep' }));
    const drop = /** @type {HTMLInputElement} */ (h('input', { type: 'radio', name: 'stress-off', value: 'drop', checked: true }));
    LC.dom.dialog('Vypnout důrazné slabiky?', [
      h('p', { text: 'V písni je ' + T.count(marks, ['důraz', 'důrazy', 'důrazů']) + '. Co s nimi?' }),
      h('label', { className: 'radio-row' }, [keep, h('span', { text: 'Nechat v textu – verzálky a + zůstanou vidět, jak jsou napsané.' })]),
      h('label', { className: 'radio-row' }, [drop, h('span', { text: 'Odstranit – text bude jako v TXT „Čistý text“.' })]),
    ], [{ label: 'Zrušit' }, { label: 'Vypnout', primary: true, run: (close) => {
      close();
      if (keep.checked) {
        act({ type: 'setStressMode', on: false });
        return;
      }
      const res = act((cur) => {
        /** @type {Record<string, Variant>} */
        const a = {};
        for (const [k, v] of Object.entries(cur.a)) a[k] = { ...v, x: LC.stress.readText(v.x, true, songLang(cur)) };
        return LC.ops.apply({ ...cur, a }, { type: 'setStressMode', on: false }).song;
      });
      if (res) undoToast('Důrazné slabiky vypnuté.');
    } }], { className: 'stress-dialog' });
  }

  /** Nadpis sekce RYTMUS s odkazem ? Nápověda (UX nápovědy 3.2). */
  function rhythmHead() {
    return h('div', { className: 'rhythm-head' }, [
      h('h3', { className: 'note-head', text: 'Rytmus' }),
      h('button', {
        type: 'button', className: 'help-link', 'aria-label': 'Nápověda k důrazu a slabikám', dataset: { focus: 'help-link' },
        onclick: (/** @type {Event} */ e) => openHelp(/** @type {HTMLElement} */ (e.currentTarget)),
      }, [LC.dom.icon('help'), h('span', { text: 'Nápověda' })]),
    ]);
  }

  /** @param {string} label @param {boolean} on @param {string} key @param {(on: boolean) => void} change */
  function switchRow(label, on, key, change) {
    return h('label', { className: 'fav-only rhythm-switch' }, [
      h('span', { text: label }),
      h('input', {
        type: 'checkbox', role: 'switch', checked: on, dataset: { focus: key },
        onchange: (/** @type {Event} */ e) => change(/** @type {HTMLInputElement} */ (e.target).checked),
      }),
    ]);
  }

  /** Sekce RYTMUS v panelu Píseň (UX přízvuků 4.4). @param {Song} s @returns {(HTMLElement | null)[]} */
  function songRhythm(s) {
    const lg = songLang(s);
    const langs = [['cs', 'Čeština'], ['en', 'Angličtina']];
    if (!langs.some((l) => l[0] === lg)) langs.push([lg, 'Jiný (' + lg + ')']);
    return [
      rhythmHead(),
      switchRow('Počet slabik u řádků', sylOn(s), 'syl-on', (on) => {
        act({ type: 'setSyllableMode', on });
        render();
      }),
      switchRow('Důrazné slabiky v této písni', stressOn(s), 'stress-on', (on) => {
        setStressMode(on);
        render();
      }),
      stressOn(s) ? h('p', { className: 'hint rhythm-hint', text: 'Verzálky znamenají důraz: PRAha. Na začátku slova vynutíš důraz plusem: +Ano. Skutečné verzálky piš mezi hvězdičky: *DJ*. Zobrazení vypneš tlačítkem v hlavičce (Alt+Shift+P).' }) : null,
      sylOn(s) ? h('label', { className: 'lang-row' }, [
        h('span', { text: 'Jazyk písně' }),
        h('select', {
          dataset: { focus: 'song-lang' },
          onchange: (/** @type {Event} */ e) => act({ type: 'setLanguage', lg: /** @type {HTMLSelectElement} */ (e.target).value }),
        }, langs.map(([v, t]) => h('option', { value: v, text: t, selected: v === lg }))),
      ]) : null,
    ];
  }

  /** Sekce RYTMUS v panelu Řádek (UX přízvuků 4.3). @param {Song} s @param {string} lid @param {number} lineNo */
  function lineRhythm(s, lid, lineNo) {
    if (!stressOn(s) && !sylOn(s)) return [];
    const vid = s.r[lid].m;
    const v = s.a[vid];
    const out = [rhythmHead()];
    const info = sylInfo(s, v);
    if (!info) {
      out.push(h('p', { className: 'muted', text: 'Napiš řádek a spočítám slabiky.' }));
      return out;
    }
    if (sylOn(s)) {
      if (sylEdit && sylEdit.vid === vid) out.push(sylStepper(s, lid, vid, info));
      else {
        if (sylEdit) sylEdit = null;
        out.push(h('div', { className: 'syl-row' }, [
          h('span', { className: 'syl-total', text: (info.manual ? '✎ ' : !info.sure ? '≈ ' : '') + slabik(info.n) }),
          h('button', {
            type: 'button', className: 'syl-edit', text: 'Upravit počet', dataset: { focus: 'syl-edit' },
            onclick: () => {
              sylEdit = { vid, n: info.n };
              paintPanel();
              focusKey('syl-n');
            },
          }),
        ]));
      }
    }
    if (stressOn(s)) {
      out.push(
        h('p', { className: 'band-title', text: matchMedia('(pointer: fine)').matches ? 'Důraz – klikni na slabiku' : 'Důraz – ťukni na slabiku' }),
        stressBand(s, lid, vid, lineNo),
        h('p', { className: 'hint desk-only', text: 'Alt+P přepne důraz u kurzoru.' }),
      );
    }
    return out;
  }

  /** Krokovač ručního počtu slabik (UX přízvuků 4.3). @param {Song} s @param {string} lid @param {string} vid @param {NonNullable<ReturnType<typeof sylInfo>>} info */
  function sylStepper(s, lid, vid, info) {
    const edit = /** @type {{ vid: string, n: number }} */ (sylEdit);
    const field = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', inputMode: 'numeric', className: 'syl-n', value: String(edit.n), 'aria-label': 'Počet slabik', dataset: { focus: 'syl-n' },
      oninput: () => {
        const d = field.value.replace(/\D/g, '').slice(0, 2);
        if (d !== field.value) field.value = d;
        if (d) edit.n = Math.min(SYL_STEP_MAX, Number(d));
      },
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          done();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          sylEdit = null;
          paintPanel();
          focusKey('syl-edit');
        }
      },
    }));
    const step = (/** @type {number} */ d) => {
      edit.n = Math.max(0, Math.min(SYL_STEP_MAX, edit.n + d));
      field.value = String(edit.n);
    };
    const done = () => {
      sylEdit = null;
      const n = edit.n === info.auto ? null : edit.n;
      if (n === null && !info.manual) paintPanel();
      else act({ type: 'setSyllables', variant: vid, n });
      focusKey('syl-edit');
    };
    return h('div', { className: 'syl-stepper' }, [
      h('div', { className: 'syl-step' }, [
        h('span', { className: 'syl-step-label', text: 'Počet slabik' }),
        h('button', { type: 'button', className: 'syl-minus', text: '−', 'aria-label': 'Méně slabik', onclick: () => step(-1) }),
        field,
        h('button', { type: 'button', className: 'syl-plus', text: '+', 'aria-label': 'Více slabik', onclick: () => step(1) }),
        h('span', { className: 'muted syl-auto', text: 'Automaticky: ' + info.auto }),
      ]),
      h('div', { className: 'syl-step-actions' }, [
        h('button', { type: 'button', className: 'primary syl-done', text: 'Hotovo', onclick: done }),
        info.manual ? h('button', {
          type: 'button', className: 'link syl-auto-back', text: 'Vrátit automatický',
          onclick: () => {
            sylEdit = null;
            act({ type: 'setSyllables', variant: vid, n: null });
            focusKey('syl-edit');
          },
        }) : null,
      ]),
    ]);
  }

  /**
   * Pás slabik (UX přízvuků 4.3): slova jako skupiny segmentů, ťuknutí na slabiku přepne její důraz.
   * Text jako ve Čtení, interpunkce se drží slabiky; slova bez slabik (číslice, *DJ*) jsou obyčejný text.
   * @param {Song} s @param {string} lid @param {string} vid @param {number} lineNo
   */
  function stressBand(s, lid, vid, lineNo) {
    const x = s.a[vid].x;
    const p = LC.stress.parse(x, true, songLang(s));
    const ch = Array.from(p.read);
    const lower = Array.from(p.read.toLocaleLowerCase('cs'));
    /** @type {Node[]} */
    const items = [];
    /** @type {HTMLButtonElement[]} */
    const buttons = [];
    let i = 0;
    while (i < ch.length) {
      if (/\s/u.test(ch[i])) {
        i++;
        continue;
      }
      let j = i;
      while (j < ch.length && !/\s/u.test(ch[j])) j++;
      const syls = p.syl.filter((y) => y.from >= i && y.from < j);
      if (!syls.length) {
        const lit = p.lit.slice(i, j).some(Boolean);
        items.push(h('span', { className: 'band-text', text: ch.slice(i, j).join(''), title: lit ? 'Skutečné verzálky – bez důrazu' : false }));
      } else {
        items.push(h('span', { className: 'band-word' }, syls.map((y, k) => {
          const a = k === 0 ? i : y.from;
          const b = k === syls.length - 1 ? j : syls[k + 1].from;
          const w = p.words[y.word];
          const sylText = lower.slice(y.from, y.to).join('');
          const word = lower.slice(w.from, w.to).join('');
          const n = buttons.length;
          const btn = /** @type {HTMLButtonElement} */ (h('button', {
            type: 'button', className: 'band-syl', text: ch.slice(a, b).join(''), 'aria-pressed': String(y.stress),
            'aria-label': sylText + (word !== sylText ? ', ze slova ' + word : ''), tabIndex: -1, dataset: { focus: 'band:' + lid + ':' + n },
            onclick: () => {
              const at = toUnits(x, p.map[y.n0]);
              if (toggleStressAt(lid, vid, at, at)) render();
            },
            onkeydown: (/** @type {KeyboardEvent} */ e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
              e.preventDefault();
              const t = buttons[n + (e.key === 'ArrowLeft' ? -1 : 1)];
              if (t) {
                for (const o of buttons) o.tabIndex = -1;
                t.tabIndex = 0;
                t.focus();
              }
            },
          }));
          buttons.push(btn);
          return btn;
        })));
      }
      i = j;
    }
    const first = buttons.find((b) => b.getAttribute('aria-pressed') === 'true') || buttons[0];
    if (first) first.tabIndex = 0;
    return h('div', { className: 'band', role: 'group', 'aria-label': 'Důraz – slabiky řádku ' + lineNo }, items);
  }

  /** Panel nápovědy „Důraz a slabiky“ (UX nápovědy 3.3) z vygenerovaného src/help-stress.js. */
  function renderHelp() {
    const H = LC.helpStress;
    /** @param {[string, string]} r */
    const run = (r) => {
      /** @type {Node} */
      let n = document.createTextNode(r[0]);
      if (r[1].includes('u')) n = h('ins', { className: 'stress-u' }, [n]);
      if (r[1].includes('i')) n = h('em', {}, [n]);
      if (r[1].includes('b')) n = h('strong', {}, [n]);
      return n;
    };
    let caption = '';
    const blocks = H.BLOCKS.map((b) => {
      if (b.h) {
        caption = b.h;
        return h('h3', { className: 'help-h', text: b.h });
      }
      if (b.p) return h('p', {}, b.p.map(run));
      if (b.ul) return h('ul', {}, b.ul.map((/** @type {[string, string][]} */ it) => h('li', {}, it.map(run))));
      const t = b.table;
      const lyric = t.head[0] === 'Napíšeš';
      return h('table', { className: 'help-table' + (lyric ? ' lyric' : '') }, [
        h('caption', { className: 'sr-only', text: caption }),
        h('thead', {}, [h('tr', {}, t.head.map((/** @type {string} */ x) => h('th', { scope: 'col', text: x })))]),
        h('tbody', {}, t.rows.map((/** @type {[string, string][][]} */ row) => h('tr', {}, row.map((cell, k) => {
          const stressed = cell.filter((r) => r[1].includes('u')).map((r) => r[0]);
          return h('td', {}, [
            h('span', { 'aria-hidden': lyric && k === 1 && stressed.length ? 'true' : false }, cell.map(run)),
            lyric && k === 1 && stressed.length ? h('span', { className: 'sr-only', text: cell.map((r) => r[0]).join('') + ', důraz na ' + stressed.join(', ') }) : null,
          ]);
        })))),
      ]);
    });
    $('panel').replaceChildren(
      h('div', { className: 'panel-head' }, [
        h('button', { type: 'button', className: 'grip', 'aria-label': 'Zvětšit panel', title: 'Zvětšit / zmenšit', onclick: () => document.body.classList.toggle('sheet-full') }),
        h('h2', { id: 'help-title', tabIndex: -1, text: H.TITLE }),
        h('button', { type: 'button', className: 'sheet-close', text: 'Zavřít', onclick: () => closeHelp(true) }),
      ]),
      h('div', { className: 'help-body', role: 'region', 'aria-labelledby': 'help-title' }, blocks),
    );
  }

  /**
   * Otevře nápovědu v panelu (počítač) / spodním listu (telefon). `opener` = tlačítko (fokus na nadpis
   * nápovědy), bez něj (Alt+N) fokus zůstane v textu.
   * @param {HTMLElement | null} [opener]
   */
  function openHelp(opener = null) {
    if (view() !== 'e') setView('e');
    const panel = $('panel');
    if (!helpOpen) helpScroll = panel.scrollTop;
    helpOpen = true;
    helpOpener = opener;
    prefSet(STRESS_TIP_KEY, '1');
    if ($('notice').dataset.kind === 'stress-tip') notice('');
    if (isNarrow()) sheetOpen = true;
    paintPanel();
    updateStressTools();
    // Panel (list) si jinak nechá posunutí Řádku / Písně a nadpis s fokusem i Zavřít jsou mimo obrazovku.
    panel.scrollTop = 0;
    if (opener) {
      const t = document.getElementById('help-title');
      if (t) t.focus({ preventScroll: true });
    } else announce('Nápověda k důrazu je otevřená ' + (isNarrow() ? 'dole.' : 'vpravo.'));
  }

  /** @param {boolean} [refocus] @returns {boolean} */
  function closeHelp(refocus) {
    if (!helpOpen) return false;
    const inHelp = !!document.activeElement && $('panel').contains(document.activeElement);
    helpOpen = false;
    // Telefon: list se vrátí na Píseň / Řádek, odkud nápověda přišla; z hlavičky (bez listu) se zavře.
    const s = song();
    if (isNarrow() && !songPanel && !openCombo && !(s.ui && s.ui.s && U.has(s.r, s.ui.s))) closeSheet();
    paintPanel();
    updateStressTools();
    const back = helpScroll;
    helpScroll = null;
    if (!helpOpen && !inHelp && !refocus) announce('Nápověda zavřená.');
    if (refocus || inHelp) {
      const o = helpOpener;
      helpOpener = null;
      if (o && o.isConnected && o.offsetParent !== null) o.focus();
      else if (o && o.dataset.focus && hasFocusKey(o.dataset.focus)) focusKey(o.dataset.focus);
      else if (s.ui && s.ui.s) focusLine(s.ui.s);
    }
    // Panel, ze kterého nápověda přišla, zpět na jeho posunutí (i po návratu fokusu na ? Nápověda).
    if (back !== null) $('panel').scrollTop = back;
    return true;
  }

  /** Tip při prvním setkání s důrazem (UX nápovědy 2.3): jen jednou, jen když lišta nahoře nic jiného neukazuje. @param {Song} s */
  function stressTip(s) {
    const el = $('notice');
    if (el.dataset.kind === 'stress-tip' && (!stressOn(s) || view() !== 'e')) {
      notice('');
      return;
    }
    if (!stressOn(s) || view() !== 'e' || helpOpen || !el.classList.contains('hidden') || prefGet(STRESS_TIP_KEY) === '1') return;
    notice('Tahle píseň má důrazné slabiky: velké písmeno samohlásky znamená důraz (PRAha), na začátku slova plus (+Ano).', {
      kind: 'stress-tip',
      actions: [{ label: 'Jak to funguje', run: () => openHelp($('stress-view')) }],
      onDismiss: () => prefSet(STRESS_TIP_KEY, '1'),
    });
  }

  /**
   * Stáhnout TXT / Kopírovat text: v písni se zobrazenými akordy nabídka Text s akordy / Jen text / Se
   * značkami důrazu (UX akordů 4.7), v písni s důrazem Čistý text / Se značkami důrazu (UX přízvuků 8).
   * Akordy v TXT jako v zobrazení (transpozice, capo, posuvky, zápis). Bez tlačítka (odkaz v dialogu
   * Sdílet) první volba.
   * @param {HTMLElement | null} anchor @param {(opts: Parameters<typeof T.toTxt>[1]) => void} run @param {string} label
   */
  function txtChoice(anchor, run, label) {
    const s = song();
    const cv = chordView(s);
    const withChords = () => run({ chords: { ...cv.key, names: chordPrefs.names(), acc: chordPrefs.acc() } });
    if (cv.on) {
      if (!anchor) return withChords();
      LC.dom.openMenu(anchor, [
        { label: 'Text s akordy', run: withChords },
        { label: 'Jen text', run: () => run({}) },
        ...(stressOn(s) ? [{ label: 'Se značkami důrazu', run: () => run({ marks: true }) }] : []),
      ], label);
      return;
    }
    if (!stressOn(s) || !anchor) {
      run({});
      return;
    }
    LC.dom.openMenu(anchor, [
      { label: 'Čistý text', run: () => run({}) },
      { label: 'Se značkami důrazu', run: () => run({ marks: true }) },
    ], label);
  }

  // ---------- Rýmy (proklik na rymovac.cz, UX Rýmy) ----------

  /** Slovo pro rýmy: výběr v řádku s kurzorem, jinak poslední slovo používané varianty (UX Rýmy 2). */
  function rhymeTarget() {
    const s = song();
    const lid = s.ui && s.ui.s;
    if (!lid || !U.has(s.r, lid)) return null;
    const text = M.mainText(s, lid);
    const sel = rhymeSel && rhymeSel.lid === lid ? rhymeSel : null;
    return { lid, word: sel ? T.rhymeWord(text, sel.start, sel.end) : T.rhymeWord(text) };
  }

  /** Blok Rýmy v panelu Řádek (obsah doplní paintRhyme). */
  function rhymeBlock() {
    return h('div', { className: 'rhyme', id: 'rhyme' });
  }

  /** Popisek odkazu se mění živě s textem a výběrem, ať je vidět, co odejde (UX Rýmy 2, 7). */
  function paintRhyme() {
    const box = document.getElementById('rhyme');
    const t = rhymeTarget();
    if (!box || !t) return;
    const key = t.word || '';
    if (box.dataset.word === key && box.firstChild) return;
    box.dataset.word = key;
    if (!t.word) {
      box.replaceChildren(h('p', { className: 'rhyme-none', text: 'Napiš na řádek slovo a najdu na něj rýmy na rymovac.cz.' }));
      return;
    }
    box.replaceChildren(
      h('a', {
        className: 'rhyme-link', href: T.rhymeUrl(t.word), target: '_blank', rel: 'noopener noreferrer',
        'aria-label': 'Rýmy na slovo ' + t.word + ', otevře rymovac.cz v nové kartě', 'aria-describedby': 'rhyme-why',
      }, [document.createTextNode('Rýmy na „' + t.word + '“ '), h('span', { 'aria-hidden': 'true', text: '↗' })]),
      h('p', { className: 'rhyme-why', id: 'rhyme-why', text: 'Otevře rymovac.cz v nové kartě a pošle tam jen slovo „' + t.word + '“.' }),
      h('p', { className: 'hint desk-only', text: 'Alt+R' }),
    );
  }

  /** Alt+R: rýmy na slovo v nové kartě; bez slova krátké upozornění u řádku (UX Rýmy 3, 5). */
  function openRhymes() {
    const t = rhymeTarget();
    if (!t) return;
    if (!t.word) {
      lineHint(t.lid, 'Na řádku není slovo.');
      return;
    }
    globalThis.open(T.rhymeUrl(t.word), '_blank', 'noopener,noreferrer');
  }

  /** Zapamatuje výběr v řádku editoru (selectionchange). */
  function trackSelection() {
    const el = /** @type {HTMLTextAreaElement | null} */ (document.activeElement);
    if (!el || !el.dataset || !el.dataset.focus || !el.dataset.focus.startsWith('line:')) return;
    const lid = el.dataset.focus.slice(5);
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    if (rhymeSel && rhymeSel.lid === lid && rhymeSel.start === start && rhymeSel.end === end) return;
    rhymeSel = { lid, start, end };
    paintRhyme();
  }

  /**
   * Čtení: výsledné znění bez prázdných řádků; řádek bez textu s čekajícími akordy (UX akordů 3.4) se
   * ukáže, když jsou akordy zobrazené – stejně jako v TXT s akordy.
   * @param {Song} s
   */
  function renderReader(s) {
    const cv = chordView(s);
    const menu = stressOn(s) || cv.on ? 'menu' : false;
    const note = cv.on ? LC.chordui.readerNote(cv.key) : '';
    $('reader').replaceChildren(
      h('div', { className: 'reader-tools' }, [
        h('button', { type: 'button', className: 'reader-lead', 'aria-haspopup': 'dialog', dataset: { focus: 'reader-play' }, onclick: (/** @type {Event} */ e) => openPlay(/** @type {HTMLElement} */ (e.currentTarget)) }, [LC.dom.icon('play'), h('span', { text: 'Hrát' })]),
        h('button', { type: 'button', className: 'reader-book', 'aria-haspopup': 'dialog', dataset: { focus: 'reader-book' }, onclick: (/** @type {Event} */ e) => openSongbook(/** @type {HTMLElement} */ (e.currentTarget)) }, [LC.dom.icon('songbook'), h('span', { text: 'Zpěvník' })]),
        h('button', { type: 'button', 'aria-haspopup': menu, onclick: (/** @type {Event} */ e) => copyText(/** @type {HTMLElement} */ (e.currentTarget)) }, [LC.dom.icon('copy'), h('span', { text: 'Kopírovat text' })]),
        h('button', { type: 'button', 'aria-haspopup': menu, onclick: (/** @type {Event} */ e) => downloadTxt(/** @type {HTMLElement} */ (e.currentTarget)) }, [LC.dom.icon('file'), h('span', { text: 'Stáhnout TXT' })]),
      ]),
      h('h1', { className: 'reader-title' + (note ? ' with-note' : ''), text: T.songTitle(s) }),
      ...(note ? [h('p', { className: 'reader-note', text: note })] : []),
      ...songBody(s, { empty: 'Píseň je zatím prázdná. Text napíšeš v Psaní.' }),
    );
  }

  /**
   * Tělo písně ke čtení (Čtení, zpěvník, hraní): části s nadpisem a používané varianty řádků,
   * bez prázdných řádků; řádek bez textu s čekajícími akordy se ukáže, když jsou akordy zobrazené.
   * Akordy, transpozice a capo podle nastavení zařízení pro tuto píseň (ne podle otevřené písně).
   * `level` = úroveň nadpisů částí (výchozí 2), `empty` = věta pro píseň bez textu, `chords` =
   * zobrazení akordů zpěvníku (jinak podle nastavení zařízení), `line` = úprava řádku (hraní: značky
   * a poznámky nad řádkem; vrací prvky na místo řádku).
   * @param {Song} s @param {{ level?: number, empty?: string, chords?: ChordMode, line?: (el: HTMLElement, lid: string, vid: string) => HTMLElement[] }} [opts]
   * @returns {HTMLElement[]}
   */
  function songBody(s, opts = {}) {
    const tag = 'h' + Math.min(6, Math.max(1, opts.level || 2));
    const mode = opts.chords;
    const parts = s.p.map((part) => ({
      t: part.t,
      lines: part.r.map((lid) => ({ lid, vid: s.r[lid].m })).filter((l) => s.a[l.vid].x.trim() !== '' || lineChords(s, l.vid, l.lid, false, mode).length > 0),
    })).filter((p) => p.lines.length);
    if (!parts.length) return opts.empty ? [h('p', { className: 'muted', text: opts.empty })] : [];
    return parts.map((p) => h('section', { className: 'reader-part' }, [
      p.t.trim() ? h(tag, { text: p.t }) : null,
      ...p.lines.flatMap((l) => {
        const el = fillLyric(h('p'), s, l.vid, l.lid, mode);
        return opts.line ? opts.line(el, l.lid, l.vid) : [el];
      }),
    ]));
  }

  // ---------- pořadí písní štítku (UX koncertu kap. 4) ----------

  /** Pořadí a vynechané písně podle štítku na tomto zařízení (lyricon:setlists). */
  const setlists = LC.songbook.createStore(prefs);
  /** Otevřený dialog Pořadí písní (překreslí se po načtení knihovny). @type {{ paint: () => void } | null} */
  let setlistDlg = null;

  /** Písně knihovny včetně neuložených změn otevřené písně (název, štítky). */
  function libSongs() {
    const cur = song();
    const me = { id: cur.id, t: cur.t, u: cur.u, g: LC.tags.of(cur) };
    const list = library.map((x) => (x.id === cur.id ? me : x));
    if (!library.some((x) => x.id === cur.id) && me.g.length) list.push(me);
    return list;
  }

  /**
   * Komponenta Pořadí písní pro jeden štítek (UX koncertu kap. 4): zaškrtnutí = zařadit, ˄ ˅ a
   * Alt+↑/↓ = přesun, tah za úchyt myší i prstem, Seřadit (s Vrátit), Kopírovat pořadí. Změny se
   * ukládají hned. Dialog Hrát i Zpěvník ji jen vloží (`el`) a štítek mění přes `setTag`.
   * Hlášení i lišta Vrátit jsou uvnitř komponenty: v modálním dialogu je zbytek stránky netečný.
   * @param {string} tagKey @param {{ onChange?: () => void }} [opts]
   */
  function setlistEditor(tagKey, opts = {}) {
    const SB = LC.songbook;
    let key = tagKey;
    const list = h('ol', { className: 'setlist', role: 'list', 'aria-label': 'Pořadí písní' });
    const live = h('p', { className: 'sr-only', 'aria-live': 'polite' });
    const msg = h('p', { className: 'setlist-msg', role: 'status' });
    const warn = h('p', { className: 'setlist-warn hidden' }, [LC.dom.icon('warn'), h('span', { text: 'Vyber aspoň jednu píseň.' })]);
    const empty = h('p', { className: 'muted setlist-empty hidden', text: 'Žádná píseň teď tento štítek nemá.' });
    const tools = h('div', { className: 'setlist-tools' }, [
      h('span', { className: 'setlist-sort-label', text: 'Seřadit:' }),
      h('button', { type: 'button', className: 'small', text: 'Podle názvu', onclick: () => sortBy('title') }),
      h('button', { type: 'button', className: 'small', text: 'Nejnovější první', onclick: () => sortBy('new') }),
      h('button', { type: 'button', className: 'small setlist-copy', onclick: () => void copyOrder() }, [LC.dom.icon('copy'), h('span', { text: 'Kopírovat pořadí' })]),
    ]);
    const el = h('div', { className: 'setlist-editor' }, [
      list, empty, warn, tools, msg,
      h('p', { className: 'hint', text: 'Pořadí a vynechané písně si Lyricon pamatuje pro tento štítek na tomto zařízení.' }),
      live,
    ]);
    /** Probíhající tah (během něj se seznam nepřekresluje). @type {null | { cancel: () => void }} */
    let drag = null;

    const items = () => SB.order(SB.select(libSongs(), key), setlists.get(key));
    /** @param {string} text */
    const say = (text) => {
      live.textContent = '';
      setTimeout(() => (live.textContent = text), 50);
    };
    /** Krátká zpráva pod seznamem, případně s Vrátit. @param {string} text @param {(() => void) | null} [undoFn] */
    const note = (text, undoFn = null) => {
      msg.replaceChildren(h('span', { text }), ...(undoFn ? [h('button', { type: 'button', className: 'small', text: 'Vrátit', onclick: () => {
        undoFn();
        msg.replaceChildren();
        const first = /** @type {HTMLElement | null} */ (tools.querySelector('button'));
        if (first) first.focus();
      } })] : []));
    };
    /** @param {ReturnType<typeof LC.songbook.clean>} next */
    const store = (next) => {
      setlists.set(key, next);
      if (opts.onChange) opts.onChange();
    };

    /** Přesune píseň o `delta`; fokus zůstane na stejném prvku přesunuté písně. @param {string} id @param {number} delta */
    const moveSong = (id, delta) => {
      const r = SB.move(setlists.get(key), items(), id, delta, libSongs().map((x) => x.id));
      if (!r) return;
      store(r.list);
      msg.replaceChildren();
      paint();
      say(SB.moved(items(), id));
    };

    /**
     * Přesune píseň před / za jinou píseň (konec tahu): pořadí se mezitím mohlo změnit (synchronizace),
     * proto podle id cílové písně, ne podle posunu spočteného na začátku tahu.
     * @param {string} id @param {string} target @param {boolean} after
     */
    const moveNextTo = (id, target, after) => {
      const ids = items().map((it) => it.song.id);
      const from = ids.indexOf(id);
      const rest = ids.filter((x) => x !== id);
      const at = rest.indexOf(target);
      if (from < 0 || at < 0) {
        paint();
        return;
      }
      const delta = at + (after ? 1 : 0) - from;
      if (delta) moveSong(id, delta);
      else paint();
    };

    /** @param {'title' | 'new'} by */
    const sortBy = (by) => {
      const before = setlists.get(key);
      store(SB.sort(before, items(), by, libSongs().map((x) => x.id)));
      paint();
      note(by === 'new' ? 'Seřazeno od nejnovější.' : 'Seřazeno podle názvu.', () => {
        store(before);
        paint();
        say('Pořadí vráceno.');
      });
    };

    const copyOrder = async () => {
      const lib = libTags();
      const saved = setlists.get(key);
      const heading = saved.t || (lib.has(key) ? LC.tagui.display(key, lib) : '');
      const txt = SB.copyText(heading, items(), (id) => chordPrefs.key(id).c);
      try {
        await writeClipboard(txt);
        note('Pořadí je ve schránce.');
      } catch {
        manualCopy('Kopírovat pořadí', txt, 'Kopírování se nepovedlo. Text je označený, zkopíruj ho Ctrl+C (na telefonu podržením).');
      }
    };

    /**
     * Tah za úchyt (myš, prst, pero): řádek jde za ukazatelem, ostatní uhýbají, puštění uloží pořadí.
     * Esc nebo zrušení ukazatele vrátí řádek zpět. Poloha se počítá v souřadnicích obsahu seznamu,
     * takže sedí i při posunu seznamu (u kraje se seznam posouvá sám).
     * @param {PointerEvent} e @param {HTMLElement} li @param {string} id
     */
    const startDrag = (e, li, id) => {
      if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      const rows = /** @type {HTMLElement[]} */ ([...list.children]);
      const from = rows.indexOf(li);
      if (from < 0) return;
      const tops = rows.map((r) => r.offsetTop);
      const hgt = li.offsetHeight;
      const y = (/** @type {number} */ clientY) => clientY - list.getBoundingClientRect().top + list.scrollTop;
      const y0 = y(e.clientY);
      let lastY = e.clientY;
      let to = from;
      let frame = 0;
      const pointer = e.pointerId;
      li.classList.add('dragging');
      list.classList.add('dragging');
      const place = () => {
        const dy = y(lastY) - y0;
        li.style.transform = 'translateY(' + dy + 'px)';
        const mid = tops[from] + dy + hgt / 2;
        to = 0;
        for (let i = 0; i < rows.length; i++) if (i !== from && mid > tops[i] + rows[i].offsetHeight / 2) to += 1;
        rows.forEach((r, i) => {
          if (i === from) return;
          const shift = from < to && i > from && i <= to ? -hgt : from > to && i >= to && i < from ? hgt : 0;
          r.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        });
      };
      // U horního a dolního kraje seznamu se posouvá sám, dokud tam ukazatel je.
      const edge = () => {
        frame = 0;
        const r = list.getBoundingClientRect();
        const step = lastY < r.top + 24 ? -8 : lastY > r.bottom - 24 ? 8 : 0;
        if (!step || list.scrollHeight <= list.clientHeight) return;
        const before = list.scrollTop;
        list.scrollTop += step;
        if (list.scrollTop !== before) {
          place();
          frame = requestAnimationFrame(edge);
        }
      };
      const onMove = (/** @type {PointerEvent} */ ev) => {
        if (ev.pointerId !== pointer) return;
        ev.preventDefault();
        lastY = ev.clientY;
        place();
        if (!frame) frame = requestAnimationFrame(edge);
      };
      const end = (/** @type {boolean} */ commit) => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        document.removeEventListener('keydown', onKey, true);
        if (frame) cancelAnimationFrame(frame);
        drag = null;
        for (const r of rows) r.style.transform = '';
        li.classList.remove('dragging');
        list.classList.remove('dragging');
        const target = rows[to] && rows[to].dataset.id;
        if (commit && to !== from && target) moveNextTo(id, target, to > from);
        else paint();
      };
      const onUp = (/** @type {PointerEvent} */ ev) => {
        if (ev.pointerId === pointer) end(true);
      };
      const onCancel = (/** @type {PointerEvent} */ ev) => {
        if (ev.pointerId === pointer) end(false);
      };
      const onKey = (/** @type {KeyboardEvent} */ ev) => {
        if (ev.key !== 'Escape') return;
        // Esc zruší jen tah, dialog zůstane otevřený.
        ev.preventDefault();
        ev.stopPropagation();
        end(false);
      };
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
      document.addEventListener('keydown', onKey, true);
      drag = { cancel: () => end(false) };
    };

    /** @param {ReturnType<typeof LC.songbook.order>[number]} it @param {number} i @param {number} total */
    const row = (it, i, total) => {
      const id = it.song.id;
      const name = LC.songbook.title(it.song);
      const badge = LC.chordui.badge(chordPrefs.key(id));
      const box = /** @type {HTMLInputElement} */ (h('input', {
        type: 'checkbox', checked: it.on, dataset: { k: 'on:' + id },
        onchange: () => {
          store(SB.setOn(setlists.get(key), id, box.checked));
          msg.replaceChildren();
          paint();
        },
      }));
      const mv = (/** @type {number} */ d) => {
        const edgeRow = d < 0 ? i === 0 : i === total - 1;
        return h('button', {
          type: 'button', className: 'icon setlist-mv', 'aria-label': 'Posunout ' + name + (d < 0 ? ' výš' : ' níž'),
          title: d < 0 ? 'Výš (Alt+↑)' : 'Níž (Alt+↓)', 'aria-disabled': edgeRow ? 'true' : false, dataset: { k: (d < 0 ? 'up:' : 'down:') + id },
          onclick: () => {
            if (!edgeRow) moveSong(id, d);
          },
        }, [LC.dom.icon(d < 0 ? 'up' : 'down')]);
      };
      const grip = h('span', { className: 'setlist-grip', 'aria-hidden': 'true', title: 'Přesunout tahem' }, [LC.dom.icon('grip')]);
      const li = h('li', { className: 'setlist-row' + (it.on ? '' : ' off'), dataset: { id } }, [
        grip,
        h('label', { className: 'setlist-label' }, [
          box,
          h('span', { className: 'setlist-n', 'aria-hidden': 'true', text: it.on ? String(it.n) : '–' }),
          h('span', { className: 'setlist-name' }, [
            h('span', { className: 'setlist-t', text: name }),
            badge ? h('span', { className: 'setlist-key', text: badge, title: 'Transpozice a capo na tomto zařízení' }) : null,
          ]),
        ]),
        mv(-1),
        mv(1),
      ]);
      grip.addEventListener('pointerdown', (e) => startDrag(e, li, id));
      return li;
    };

    function paint() {
      if (drag) return;
      const all = items();
      // Fokus zůstane na stejném prvku stejné písně (i po přesunu nebo změně odjinud).
      const active = document.activeElement;
      const focusK = active instanceof HTMLElement && list.contains(active) ? active.dataset.k : '';
      const scroll = list.scrollTop;
      list.replaceChildren(...all.map((it, i) => row(it, i, all.length)));
      list.scrollTop = scroll;
      empty.classList.toggle('hidden', all.length > 0);
      list.classList.toggle('hidden', !all.length);
      tools.classList.toggle('hidden', !all.length);
      warn.classList.toggle('hidden', !all.length || SB.count(all) > 0);
      if (focusK) {
        const el = /** @type {HTMLElement | null} */ (list.querySelector('[data-k="' + CSS.escape(focusK) + '"]'));
        if (el) {
          el.focus();
          el.scrollIntoView({ block: 'nearest' });
        }
      }
    }

    list.addEventListener('keydown', (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      const li = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.setlist-row'));
      if (!li || !li.dataset.id) return;
      e.preventDefault();
      moveSong(li.dataset.id, e.key === 'ArrowUp' ? -1 : 1);
    });

    paint();
    return {
      el,
      paint,
      /** @param {string} k */
      setTag(k) {
        if (drag) drag.cancel();
        key = k;
        msg.replaceChildren();
        list.scrollTop = 0;
        paint();
      },
      /** Zařazené písně v pořadí. */
      songs: () => items().filter((it) => it.on).map((it) => it.song),
    };
  }

  /**
   * Výchozí štítek: filtr knihovny s jedním štítkem, jinak první štítek otevřené písně, jinak
   * nejpoužívanější štítek knihovny ('' = knihovna štítky nemá).
   * @param {Map<string, { tag: string, songs: number }>} lib
   */
  function defaultSetlistTag(lib) {
    if (tagFilter.sel.length === 1 && lib.has(tagFilter.sel[0])) return tagFilter.sel[0];
    const own = LC.tags.of(song()).map((t) => LC.tags.key(t)).find((k) => lib.has(k));
    if (own) return own;
    const first = [...lib.values()].sort((a, b) => b.songs - a.songs || a.tag.localeCompare(b.tag, 'cs'))[0];
    return first ? LC.tags.key(first.tag) : '';
  }

  // ---------- hraní: dialog Hrát (UX koncertu kap. 2.1, 3.2) ----------

  /** Nastavení hraní na tomto zařízení (lyricon:stage): velikost písma, režim z minula. */
  function stageSettings() {
    return LC.stage.settings(prefGet(LC.stage.KEY));
  }

  /** @param {Partial<ReturnType<typeof LC.stage.settings>> & { tag?: string | null }} v */
  function saveStageSettings(v) {
    let old = {};
    try {
      const raw = prefGet(LC.stage.KEY);
      const o = raw ? JSON.parse(raw) : null;
      if (o && typeof o === 'object' && !Array.isArray(o)) old = o;
    } catch {
      /* poškozené nastavení se přepíše */
    }
    prefSet(LC.stage.KEY, JSON.stringify({ ...old, ...v }));
  }

  /** Štítek z minula (klíč), nebo null. */
  function lastStageTag() {
    try {
      const o = JSON.parse(prefGet(LC.stage.KEY) || 'null');
      return o && typeof o.tag === 'string' ? o.tag : null;
    } catch {
      return null;
    }
  }

  /**
   * Požádá o celou obrazovku (koncert). Jen synchronně v obsluze kliknutí – po await by prohlížeč
   * žádost odmítl. Na iPhonu fullscreenEnabled = false (Safari ho dává jen videu), odmítnutí = nic.
   */
  function requestStageFullscreen() {
    const root = document.documentElement;
    if (!document.fullscreenEnabled || document.fullscreenElement || typeof root.requestFullscreen !== 'function') return;
    try {
      void root.requestFullscreen().catch(() => {
        /* odmítnuto: koncert běží v okně */
      });
    } catch {
      /* odmítnuto: koncert běží v okně */
    }
  }

  function exitStageFullscreen() {
    if (!document.fullscreenElement || typeof document.exitFullscreen !== 'function') return;
    try {
      void document.exitFullscreen().catch(() => {
        /* už není v celé obrazovce */
      });
    } catch {
      /* už není v celé obrazovce */
    }
  }

  /**
   * Dialog Hrát (UX 3.2): písně (jen tato / se štítkem a jejich pořadí), režim a Začít. Z nabídky Písně
   * během hraní (`cont`) se jen změní pořadí a pokračuje se písní, která hrála.
   * @param {HTMLElement | null} [anchor] @param {{ id: string, src: string, mode: 'rehearsal' | 'concert' } | null} [cont]
   */
  function openPlay(anchor = null, cont = null) {
    if (!cont && document.querySelector('dialog[open]')) return;
    const ST = LC.stage;
    const lib = libTags();
    const tags = [...lib.values()].sort((a, b) => a.tag.localeCompare(b.tag, 'cs'));
    const cur = song();
    const curId = cont ? cont.id : cur.id;
    const saved = stageSettings();
    const ownKeys = LC.tags.of(cur).map((t) => LC.tags.key(t)).filter((k) => lib.has(k));
    let src = cont ? cont.src : tags.length ? ST.defaultSource(tagFilter.sel, ownKeys, lastStageTag()) : 'one';
    if (src.startsWith('t:') && !lib.has(src.slice(2))) src = 'one';
    let mode = cont ? cont.mode : saved.mode;
    const uid = Math.random().toString(36).slice(2, 8);
    const firstTag = src.startsWith('t:') ? src.slice(2) : defaultSetlistTag(lib);

    const radio = (/** @type {string} */ value, /** @type {boolean} */ disabled) => /** @type {HTMLInputElement} */ (h('input', {
      type: 'radio', name: 'play-src-' + uid, value, checked: value === (src === 'one' ? 'one' : 'tag'), disabled,
      onchange: () => {
        src = value === 'one' ? 'one' : 't:' + select.value;
        paint();
      },
    }));
    const select = /** @type {HTMLSelectElement} */ (h('select', { className: 'setlist-tag', 'aria-label': 'Štítek', disabled: !tags.length }, tags.map((t) => h('option', {
      value: LC.tags.key(t.tag), text: LC.tagui.display(LC.tags.key(t.tag), lib) + ' · ' + t.songs, selected: LC.tags.key(t.tag) === firstTag,
    }))));
    const oneRadio = radio('one', false);
    const tagRadio = radio('tag', !tags.length);
    const editor = tags.length ? setlistEditor(firstTag || select.value, { onChange: () => paint() }) : null;
    select.addEventListener('change', () => {
      if (editor) editor.setTag(select.value);
      src = 't:' + select.value;
      tagRadio.checked = true;
      paint();
    });
    const srcBox = h('div', { className: 'play-src', role: 'radiogroup', 'aria-label': 'Písně' }, [
      h('label', { className: 'play-opt' }, [oneRadio, h('span', { text: 'Jen „' + T.songTitle(cur) + '“' })]),
      h('div', { className: 'play-opt play-opt-tag' }, [
        h('label', { className: 'play-opt-l' }, [tagRadio, h('span', { text: 'Se štítkem' })]),
        tags.length ? select : h('span', { className: 'muted play-none', text: 'Žádná píseň nemá štítek.' }),
      ]),
    ]);
    if (cont) srcBox.classList.add('hidden');
    const modeDesc = h('p', { className: 'hint play-mode-desc' });
    const modeName = 'play-mode-' + uid;
    const modeSeg = h('div', { className: 'seg play-mode', role: 'radiogroup', 'aria-label': 'Režim' });
    const paintMode = () => {
      modeSeg.replaceChildren(...[['rehearsal', 'Zkouška'], ['concert', 'Koncert']].map(([v, text]) => h('label', { className: 'seg-opt' + (v === mode ? ' on' : '') }, [
        h('input', { type: 'radio', name: modeName, value: v, checked: v === mode, onchange: () => {
          mode = v === 'concert' ? 'concert' : 'rehearsal';
          paintMode();
          const r = /** @type {HTMLInputElement | null} */ (modeSeg.querySelector('input:checked'));
          if (r) r.focus();
        } }),
        h('span', { text }),
      ])));
      modeDesc.textContent = mode === 'concert'
        ? 'Koncert: celá obrazovka, jen text a akordy, bez poznámek a hlášek.'
        : 'Zkouška: lišta s ovládáním, poznámky kapely a nerozhodnuté řádky.';
    };
    paintMode();

    const fromBtn = h('button', { type: 'button', className: 'play-from', onclick: () => start(curId) });
    const goBtn = h('button', { type: 'button', className: 'primary play-go', onclick: () => start(null) }, [LC.dom.icon('play'), h('span')]);
    const buttons = h('div', { className: 'dialog-buttons' }, [
      h('button', { type: 'button', text: 'Zrušit', onclick: () => dlg.close() }),
      fromBtn, goBtn,
    ]);
    const titleId = 'play-h-' + uid;
    const dlg = /** @type {HTMLDialogElement} */ (h('dialog', { className: 'dialog play-dialog setlist-dialog', 'aria-labelledby': titleId }, [
      h('h2', { id: titleId, text: 'Hrát' }),
      h('h3', { text: 'Písně' }),
      srcBox,
      editor ? editor.el : null,
      h('h3', { text: 'Režim' }),
      modeSeg, modeDesc,
      buttons,
    ]));

    /** Zařazené písně podle zdroje. */
    const picked = () => (src === 'one' ? [curId] : editor ? editor.songs().map((x) => x.id) : []);

    function paint() {
      const one = src === 'one';
      if (editor) editor.el.classList.toggle('hidden', one);
      const ids = picked();
      const at = ids.indexOf(curId);
      const goText = cont ? 'Pokračovat' : one ? 'Začít' : 'Začít od 1. písně';
      /** @type {HTMLElement} */ (goBtn.querySelector('span')).textContent = goText;
      goBtn.setAttribute('aria-disabled', ids.length ? 'false' : 'true');
      const showFrom = !cont && !one && at > 0;
      fromBtn.classList.toggle('hidden', !showFrom);
      fromBtn.textContent = showFrom ? 'Od „' + T.songTitle(cur) + '“' : '';
      setlistDlg = editor && !one ? { paint: editor.paint } : null;
    }

    /** Začít (synchronně v kliku: koncert žádá o celou obrazovku jen z gesta). @param {string | null} fromId */
    function start(fromId) {
      const ids = picked();
      if (!ids.length) {
        const warn = /** @type {HTMLElement | null} */ (dlg.querySelector('.setlist-warn:not(.hidden), .setlist-empty:not(.hidden)'));
        if (warn) {
          warn.tabIndex = -1;
          warn.focus();
        }
        return;
      }
      let i = fromId ? ids.indexOf(fromId) : 0;
      if (cont) i = Math.max(0, ids.indexOf(cont.id));
      if (i < 0) i = 0;
      saveStageSettings({ mode, ...(src.startsWith('t:') ? { tag: src.slice(2) } : {}) });
      if (mode === 'concert') requestStageFullscreen();
      started = true;
      dlg.close();
      const run = { src, ids, i, mode };
      if (cont && stage) stage.restart(run);
      else startStage(run, anchor);
    }

    let started = false;
    dlg.addEventListener('close', () => {
      setlistDlg = null;
      dlg.remove();
      if (started) return;
      const back = cont ? stage && stage.focusTarget() : anchor && anchor.isConnected ? anchor : /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="reader-play"]'));
      if (back) setTimeout(() => back.focus(), 0);
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    paint();
    const first = /** @type {HTMLElement | null} */ (cont ? editor && editor.el.querySelector('input, button') : dlg.querySelector('input[type=radio]:checked'));
    if (first) first.focus();
  }

  // ---------- hraní: zkouška a koncert (UX koncertu kap. 2.2, 3.3–3.6, 5, 8; tech kap. 2) ----------

  /**
   * Běžící hraní (null = nehraje se). Píseň se čte z úložiště a dekóduje, neotevírá se v editoru:
   * žádná změna adresy, `lyricon:last`, ui ani uložení.
   * @type {null | { run: { src: string, ids: string[], i: number, mode: 'rehearsal' | 'concert' }, restart: (r: { src: string, ids: string[], i: number, mode: 'rehearsal' | 'concert' }) => void, focusTarget: () => HTMLElement | null, shown: () => Song | null, libraryChanged: () => void, end: () => void }}
   */
  let stage = null;
  /** Hláška aplikace odložená do konce hraní (poslední vyhrává). @type {null | { text: string, actions: any, opts: any }} */
  let stageToast = null;

  /** @param {string | null} v */
  function sessionSet(v) {
    try {
      if (v === null) globalThis.sessionStorage.removeItem(LC.stage.RUN_KEY);
      else globalThis.sessionStorage.setItem(LC.stage.RUN_KEY, v);
    } catch {
      /* bez sessionStorage: obnovení stránky hraní neobnoví */
    }
  }

  function sessionRun() {
    try {
      return LC.stage.run(globalThis.sessionStorage.getItem(LC.stage.RUN_KEY));
    } catch {
      return null;
    }
  }

  /**
   * Spustí hraní (UX 2.1 bod 5). Fokus na plochu písně, Wake Lock, v koncertu lišta na 4 s.
   * @param {{ src: string, ids: string[], i: number, mode: 'rehearsal' | 'concert' }} startRun @param {HTMLElement | null} [anchor]
   */
  function startStage(startRun, anchor = null) {
    if (stage) return;
    const ST = LC.stage;
    let run = { ...startRun, ids: startRun.ids.slice() };
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    const uid = Math.random().toString(36).slice(2, 8);

    // --- prvky ---
    const live = h('p', { className: 'sr-only', 'aria-live': 'polite' });
    const say = (/** @type {string} */ text) => {
      live.textContent = '';
      setTimeout(() => (live.textContent = text), 50);
    };
    const iconBtn = (/** @type {string} */ name, /** @type {string} */ label, /** @type {() => void} */ run2, /** @type {string} */ cls = '') => h('button', {
      type: 'button', className: 'icon ' + cls, 'aria-label': label, title: label, onclick: run2,
    }, [LC.dom.icon(name)]);
    const closeBtn = iconBtn('x', 'Ukončit hraní', () => end(), 'stage-close');
    const prevBtn = iconBtn('left', 'Předchozí píseň', () => void goSong(-1, 'start'), 'stage-prev');
    const nextBtn = iconBtn('right', 'Další píseň', () => void goSong(1, 'start'), 'stage-next-btn');
    const posBtn = h('button', { type: 'button', className: 'stage-pos', 'aria-haspopup': 'dialog', onclick: () => togglePop('list') });
    const posText = h('span', { className: 'stage-pos-text' });
    const modeTag = h('span', { className: 'stage-mode', 'aria-hidden': 'true' });
    const aaBtn = h('button', { type: 'button', className: 'icon stage-aa', 'aria-label': 'Zobrazení', title: 'Zobrazení', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => togglePop('aa') }, [h('span', { className: 'stage-aa-t', 'aria-hidden': 'true', text: 'Aa' })]);
    const chordBtn = h('button', { type: 'button', className: 'icon chord-btn stage-chords', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => togglePop('chords') });
    const editBtn = h('button', { type: 'button', className: 'stage-edit', 'aria-label': 'Upravit v Psaní', title: 'Upravit v Psaní', onclick: () => end({ edit: true, lid: topLine() }) }, [LC.dom.icon('pen'), h('span', { className: 'stage-edit-t', text: 'Upravit' })]);
    const bar = h('header', { className: 'stage-bar', role: 'group', 'aria-label': 'Ovládání hraní' }, [
      closeBtn, prevBtn, posBtn, nextBtn, h('span', { className: 'stage-bar-gap' }), modeTag, aaBtn, chordBtn, editBtn,
    ]);
    const col = h('div', { className: 'stage-col' });
    const scroller = h('div', { className: 'stage-scroll', tabIndex: -1 }, [col]);
    const notice = h('p', { className: 'stage-notice hidden', role: 'status' });
    const dlg = /** @type {HTMLDialogElement} */ (h('dialog', { className: 'stage', 'aria-label': 'Hraní' }, [bar, scroller, notice, live]));

    // --- stav ---
    /** Dekódované písně: id → { url, song }. @type {Map<string, { url: string | null, song: Song }>} */
    const cache = new Map();
    /** Píseň na ploše. @type {Song | null} */
    let shown = null;
    let shownId = '';
    let gen = 0;
    /** @type {any} */
    let barTimer = null;
    /** @type {any} */
    let cursorTimer = null;
    /** @type {any} */
    let noticeTimer = null;
    /** Otevřená nabídka. @type {null | { kind: 'aa' | 'list' | 'chords', el: HTMLElement, btn: HTMLElement }} */
    let pop = null;
    /** @type {WakeLockSentinel | null} */
    let lock = null;
    /** Wake Lock: null = zatím nevíme, true = drží, false = prohlížeč nedá. @type {boolean | null} */
    let wakeOk = null;
    /** Cíl plynulého posunu, který ještě běží (další stisk počítá od něj). @type {null | { top: number, at: number }} */
    let goal = null;
    let ended = false;
    /** Čas posledního Esc obslouženého v onKey (cancel dialogu po něm se nepočítá). */
    let escAt = -1e9;

    const concert = () => run.mode === 'concert';
    const settings = () => stageSettings();
    const level = () => ST.sizeOf(settings(), innerWidth);
    const nameOf = (/** @type {string} */ id) => {
      if (shown && id === shownId) return T.songTitle(shown);
      const c = cache.get(id);
      if (c) return T.songTitle(c.song);
      const e = library.find((x) => x.id === id);
      return e ? LC.songbook.title(e) : 'Bez názvu';
    };
    const listName = () => {
      if (!run.src.startsWith('t:')) return '';
      const lib = libTags();
      const k = run.src.slice(2);
      return lib.has(k) ? LC.tagui.display(k, lib) : k;
    };
    const saveRun = () => sessionSet(ST.runText(run));
    /** Prvky bez prázdných míst (replaceChildren null nebere). @param {(Node | null | false | undefined)[]} list @returns {Node[]} */
    const kids = (list) => /** @type {Node[]} */ (list.filter(Boolean));

    /** Píseň podle id: otevřená z paměti, jinak z úložiště (dekódovaná jednou na verzi). null = smazaná, 'bad' = nejde přečíst. @param {string} id */
    async function load(id) {
      if (id === song().id && (dirty || store.urlOf(id) === null)) return song();
      const url = store.urlOf(id);
      if (!url) return id === song().id ? song() : null;
      const c = cache.get(id);
      if (c && c.url === url) return c.song;
      try {
        const s = (await LC.codec.decode(url)).song;
        cache.set(id, { url, song: s });
        return s;
      } catch {
        return /** @type {'bad'} */ ('bad');
      }
    }

    // --- vykreslení ---
    function applySize() {
      const sz = ST.SIZES[level() - 1];
      dlg.style.setProperty('--play-size', sz.size / 16 + 'rem');
      dlg.style.setProperty('--play-lh', sz.lh / 16 + 'rem');
    }

    function paintBar() {
      const n = run.ids.length;
      const i = run.i;
      const title = shown ? T.songTitle(shown) : nameOf(run.ids[i]);
      dlg.classList.toggle('concert', concert());
      dlg.classList.toggle('rehearsal', !concert());
      dlg.setAttribute('aria-label', concert() ? 'Hraní – koncert' : 'Hraní – zkouška');
      modeTag.textContent = concert() ? 'Koncert' : 'Zkouška';
      const multi = n > 1;
      prevBtn.classList.toggle('hidden', !multi);
      nextBtn.classList.toggle('hidden', !multi);
      prevBtn.setAttribute('aria-disabled', i === 0 ? 'true' : 'false');
      nextBtn.setAttribute('aria-disabled', i >= n - 1 ? 'true' : 'false');
      prevBtn.setAttribute('aria-label', i > 0 ? 'Předchozí píseň: ' + nameOf(run.ids[i - 1]) : 'Předchozí píseň');
      prevBtn.title = /** @type {string} */ (prevBtn.getAttribute('aria-label'));
      nextBtn.setAttribute('aria-label', i < n - 1 ? 'Další píseň: ' + nameOf(run.ids[i + 1]) : 'Další píseň');
      nextBtn.title = /** @type {string} */ (nextBtn.getAttribute('aria-label'));
      posText.textContent = title;
      if (multi) {
        posBtn.replaceChildren(h('span', { className: 'stage-pos-n', text: ST.position(i, n) }), posText, LC.dom.icon('down'));
        posBtn.setAttribute('aria-label', ST.positionLabel(i, n, title));
        posBtn.removeAttribute('aria-disabled');
        posBtn.classList.remove('single');
      } else {
        posBtn.replaceChildren(posText);
        posBtn.setAttribute('aria-label', title);
        posBtn.setAttribute('aria-disabled', 'true');
        posBtn.classList.add('single');
      }
      const has = !!shown && chordView(shown).has;
      chordBtn.classList.toggle('hidden', !has);
      if (shown && has) {
        const cv = chordView(shown);
        const on = chordPrefs.show();
        const b = LC.chordui.badge(cv.key);
        chordBtn.classList.toggle('on', on);
        chordBtn.setAttribute('aria-label', LC.chordui.buttonLabel(cv.key, on));
        chordBtn.replaceChildren(LC.dom.icon(on ? 'chord' : 'chordoff'), ...(b ? [h('span', { className: 'badge', text: b, 'aria-hidden': 'true' })] : []));
      }
      editBtn.classList.toggle('hidden', concert());
    }

    /**
     * Tělo hrané písně: název (h1), meta, ve zkoušce poznámka písně, poznámky variant a značka
     * nerozhodnutých řádků; na konci karta Další.
     * @param {Song} s
     */
    function paintSong(s) {
      const rehearsal = !concert();
      const cv = chordView(s);
      const keyNote = cv.on ? LC.chordui.readerNote(cv.key) : '';
      const meta = ST.meta(keyNote, rehearsal ? LC.tags.of(s).map((t) => LC.tagui.display(t, libTags())) : []);
      /** @type {(el: HTMLElement, lid: string, vid: string) => HTMLElement[]} */
      const line = (el, lid, vid) => {
        el.dataset.lid = lid;
        if (!rehearsal) return [el];
        const ln = s.r[lid];
        const v = s.a[vid];
        const und = ST.undecided(ln);
        if (und) el.classList.add('stage-undecided');
        if (!und && !v.n) return [el];
        return [h('div', { className: 'stage-cap' }, [
          und ? h('span', { className: 'stage-und', text: ST.undecidedText(ln.v.length) }) : null,
          v.n ? noteView(v, false) : null,
        ]), el];
      };
      col.replaceChildren(...kids([
        concert() && run.ids.length > 1 ? h('p', { className: 'stage-corner', 'aria-hidden': 'true', text: ST.position(run.i, run.ids.length) }) : null,
        h('h1', { className: 'stage-title', text: T.songTitle(s) }),
        meta ? h('p', { className: 'stage-meta', text: meta }) : null,
        rehearsal && s.n ? noteView(s, false) : null,
        ...songBody(s, { level: 2, empty: 'Píseň je zatím prázdná.', line }),
        nextCard(),
      ]));
      if (cv.on) fixChordLabels(col);
    }

    /** Karta Další na konci písně (UX 3.4); poslední píseň „Konec seznamu.“, jedna píseň nic. */
    function nextCard() {
      const n = run.ids.length;
      if (n < 2) return null;
      if (run.i >= n - 1) return h('section', { className: 'stage-next stage-end' }, [h('p', { text: 'Konec seznamu.' })]);
      const id = run.ids[run.i + 1];
      const c = cache.get(id);
      const s = c ? c.song : null;
      const key = s && chordView(s).on ? LC.chordui.keyName(s, chordView(s).key.t, { names: chordPrefs.names(), acc: chordPrefs.acc() }) : null;
      return h('section', { className: 'stage-next', 'aria-label': 'Další píseň' }, [
        h('p', { className: 'stage-next-lab', text: 'Další · ' + (run.i + 2) + '/' + n }),
        h('div', { className: 'stage-next-row' }, [
          h('div', { className: 'stage-next-info' }, [
            h('p', { className: 'stage-next-title', text: nameOf(id) }),
            key ? h('p', { className: 'stage-next-key', text: key }) : null,
          ]),
          h('button', { type: 'button', className: 'primary stage-next-go', onclick: () => void goSong(1, 'start') }, [h('span', { text: 'Další píseň' }), LC.dom.icon('right')]),
        ]),
      ]);
    }

    /** Stav místo písně (načítání, nečitelná píseň). @param {string} text @param {boolean} [skip] */
    function paintState(text, skip = false) {
      col.replaceChildren(...kids([
        h('h1', { className: 'stage-title', text: nameOf(run.ids[run.i]) }),
        h('p', { className: 'stage-state' + (skip ? ' bad' : ''), role: skip ? 'alert' : 'status', text }),
        skip ? h('button', { type: 'button', className: 'primary stage-skip', text: 'Přeskočit', onclick: () => void goSong(1, 'start') }) : null,
      ]));
    }

    /** Řádek nahoře na ploše (Upravit, zachování polohy). */
    function topLine() {
      const top = scroller.getBoundingClientRect().top;
      for (const el of /** @type {HTMLElement[]} */ ([...col.querySelectorAll('[data-lid]')])) {
        if (el.getBoundingClientRect().bottom > top + 1) return el.dataset.lid || null;
      }
      return null;
    }

    /** Překreslí hranou píseň a podrží první viditelný řádek na místě. @param {Song} s */
    function repaintKeep(s) {
      const lid = topLine();
      const el = lid ? col.querySelector('[data-lid="' + CSS.escape(lid) + '"]') : null;
      const off = el ? el.getBoundingClientRect().top - scroller.getBoundingClientRect().top : 0;
      shown = s;
      paintSong(s);
      paintBar();
      const again = lid ? col.querySelector('[data-lid="' + CSS.escape(lid) + '"]') : null;
      if (again) scroller.scrollTop += again.getBoundingClientRect().top - scroller.getBoundingClientRect().top - off;
    }

    /** Fokus, který překreslení odstranilo (karta Další, nabídka, Přeskočit), se vrátí na plochu písně. */
    function keepFocus() {
      if (!ended && !dlg.contains(document.activeElement)) scroller.focus({ preventScroll: true });
    }

    /**
     * Přejde na píseň run.ids[i] (začátek nebo konec). Smazanou píseň přeskočí ve stejném směru.
     * @param {number} i @param {'start' | 'end'} at @param {number} [dir] směr přeskakování smazaných
     */
    async function show(i, at, dir = 1) {
      const my = ++gen;
      closePop(false);
      run.i = i;
      saveRun();
      const id = run.ids[i];
      // Načítání: do 300 ms nic, pak „Načítám…“.
      const slow = setTimeout(() => {
        if (my === gen) paintState('Načítám…');
      }, 300);
      const s = await load(id);
      clearTimeout(slow);
      if (my !== gen || ended) return;
      if (s === null) {
        // Smazaná píseň: přeskočit (UX 5), v seznamu zůstane do konce hraní.
        const j = i + dir;
        if (j >= 0 && j < run.ids.length) {
          void show(j, at, dir);
          return;
        }
        paintState('Píseň „' + nameOf(id) + '“ se nepodařilo načíst.', i < run.ids.length - 1);
        paintBar();
        keepFocus();
        return;
      }
      if (s === 'bad') {
        shown = null;
        shownId = id;
        paintBar();
        paintState('Píseň „' + nameOf(id) + '“ se nepodařilo načíst.', i < run.ids.length - 1);
        keepFocus();
        return;
      }
      shown = s;
      shownId = id;
      paintSong(s);
      paintBar();
      goal = null;
      scroller.scrollTop = at === 'end' ? scroller.scrollHeight : 0;
      say(ST.announceSong(i, run.ids.length, T.songTitle(s)));
      if (concert()) peekBar();
      keepFocus();
      // Další píseň dopředu (přepnutí bez čekání; karta Další dostane tóninu).
      const next = run.ids[i + 1];
      if (next) {
        void load(next).then((n) => {
          if (my === gen && n && n !== 'bad' && !ended && shown === s) {
            const card = col.querySelector('.stage-next');
            const fresh = nextCard();
            if (card && fresh) {
              card.replaceWith(fresh);
              keepFocus();
            }
          }
        });
      }
    }

    /**
     * Přepne o `delta` písní (Přeskočit u nečitelné písně = o jednu dál).
     * @param {number} delta @param {'start' | 'end'} at
     */
    async function goSong(delta, at) {
      const j = run.i + delta;
      if (j < 0 || j >= run.ids.length) return;
      await show(j, at, delta < 0 ? -1 : 1);
    }

    // --- posun ---
    function lineHeight() {
      return parseFloat(getComputedStyle(col).lineHeight) || ST.SIZES[level() - 1].lh;
    }

    /** @param {number} top */
    function scrollToTop(top) {
      const smooth = !reduced();
      goal = smooth ? { top, at: performance.now() } : null;
      scroller.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
    }

    /** Aktuální poloha (běžící plynulý posun se počítá svým cílem). */
    function curTop() {
      if (goal && performance.now() - goal.at < 600 && Math.abs(scroller.scrollTop - goal.top) > 1) return goal.top;
      goal = null;
      return scroller.scrollTop;
    }

    function forward() {
      if (!shown) {
        void goSong(1, 'start');
        return;
      }
      const card = /** @type {HTMLElement | null} */ (col.querySelector('.stage-next'));
      const height = scroller.scrollHeight;
      const r = ST.forward({
        top: curTop(), view: scroller.clientHeight, height, cardBottom: card ? relBottom(card) : height,
        step: LC.songbook.pageStep(scroller.clientHeight, lineHeight()), last: run.i >= run.ids.length - 1,
      });
      if (r.kind === 'scroll') scrollToTop(r.top);
      else if (r.kind === 'song') void goSong(1, 'start');
    }

    /** Spodní hrana prvku v souřadnicích obsahu plochy. @param {HTMLElement} el */
    function relBottom(el) {
      return el.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop;
    }

    function backward() {
      const r = ST.backward({ top: curTop(), step: LC.songbook.pageStep(scroller.clientHeight, lineHeight()), first: run.i === 0 });
      if (r.kind === 'scroll') scrollToTop(r.top);
      else if (r.kind === 'song') void goSong(-1, 'end');
    }

    /** @param {number} delta */
    function resize(delta) {
      const next = ST.stepLevel(level(), delta);
      if (next === level()) return;
      saveStageSettings({ size: next });
      applySize();
      if (shown) repaintKeep(shown);
      if (pop && pop.kind === 'aa') paintPop();
      say(ST.sizeText(next));
    }

    /** @param {'rehearsal' | 'concert'} m */
    function setMode(m) {
      if (m === run.mode) return;
      // Zkouška → koncert je gesto (klik v nabídce): celá obrazovka; koncert → zkouška ji ukončí.
      if (m === 'concert') requestStageFullscreen();
      else exitStageFullscreen();
      run.mode = m;
      saveRun();
      saveStageSettings({ mode: m });
      if (shown) repaintKeep(shown);
      else paintBar();
      showBar(m === 'concert');
    }

    // --- lišta koncertu ---
    function showBar(auto = true) {
      dlg.classList.add('bar-on');
      if (barTimer) clearTimeout(barTimer);
      barTimer = auto && concert() ? setTimeout(hideBarSoon, ST.BAR_MS) : null;
    }
    function peekBar() {
      showBar(true);
    }
    function hideBarSoon() {
      barTimer = null;
      if (!concert()) return;
      // Lišta s fokusem nebo s otevřenou nabídkou zůstane.
      if (pop || bar.contains(document.activeElement)) {
        barTimer = setTimeout(hideBarSoon, ST.BAR_MS);
        return;
      }
      dlg.classList.remove('bar-on');
    }

    // --- nabídky (Aa, Písně, Akordy) ---
    /** @param {boolean} refocus */
    function closePop(refocus) {
      if (!pop) return false;
      const p = pop;
      pop = null;
      p.el.remove();
      p.btn.setAttribute('aria-expanded', 'false');
      if (refocus) p.btn.focus();
      if (concert()) showBar(true);
      return true;
    }

    /** @param {'aa' | 'list' | 'chords'} kind */
    function togglePop(kind) {
      if (pop && pop.kind === kind) {
        closePop(true);
        return;
      }
      if (kind === 'list' && run.ids.length < 2) return;
      closePop(false);
      const btn = kind === 'aa' ? aaBtn : kind === 'list' ? posBtn : chordBtn;
      const label = kind === 'aa' ? 'Zobrazení' : kind === 'list' ? 'Písně' : 'Akordy';
      const el = h('div', { className: 'stage-pop stage-pop-' + kind, role: 'dialog', 'aria-label': label, tabindex: '-1' });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closePop(true);
        }
      });
      el.addEventListener('focusout', (e) => {
        const to = /** @type {Node | null} */ (e.relatedTarget);
        if (to && pop && pop.el === el && !el.contains(to) && to !== btn) closePop(false);
      });
      pop = { kind, el, btn };
      btn.setAttribute('aria-expanded', 'true');
      dlg.appendChild(el);
      paintPop();
      showBar(false);
      const first = /** @type {HTMLElement | null} */ (kind === 'list' ? el.querySelector('[aria-current="true"]') : el.querySelector('input, button'));
      (first || el).focus();
      if (kind === 'list' && first) first.scrollIntoView({ block: 'nearest' });
    }

    function paintPop() {
      if (!pop) return;
      const el = pop.el;
      const active = el.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.pk : '';
      el.replaceChildren(...kids(pop.kind === 'aa' ? aaContent() : pop.kind === 'list' ? listContent() : chordContent()));
      const r = pop.btn.getBoundingClientRect();
      const w = el.offsetWidth;
      el.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
      if (pop.kind === 'list') el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
      el.style.top = r.bottom + 4 + 'px';
      if (active) {
        const again = /** @type {HTMLElement | null} */ (el.querySelector('[data-pk="' + CSS.escape(active) + '"]'));
        if (again && !(/** @type {HTMLButtonElement} */ (again).disabled)) again.focus();
      }
    }

    function aaContent() {
      const lvl = level();
      const has = !!shown && chordView(shown).has;
      return [
        h('h3', { className: 'cp-title', text: 'Zobrazení' }),
        h('div', { className: 'cp-row' }, [
          h('span', { className: 'cp-lab', text: 'Velikost písma' }),
          h('span', { className: 'cp-step' }, [
            h('button', { type: 'button', className: 'cp-minus', text: 'A−', 'aria-label': 'Menší písmo', disabled: lvl <= 1, dataset: { pk: 'minus' }, onclick: () => resize(-1) }),
            h('output', { className: 'cp-t stage-lvl', text: lvl + ' z ' + ST.SIZES.length }),
            h('button', { type: 'button', className: 'cp-plus', text: 'A+', 'aria-label': 'Větší písmo', disabled: lvl >= ST.SIZES.length, dataset: { pk: 'plus' }, onclick: () => resize(1) }),
          ]),
        ]),
        has ? h('label', { className: 'cp-row cp-switch' }, [
          h('span', { className: 'cp-lab', text: 'Zobrazit akordy' }),
          h('input', { type: 'checkbox', role: 'switch', checked: chordPrefs.show(), dataset: { pk: 'show' }, onchange: () => toggleChords() }),
        ]) : null,
        h('div', { className: 'cp-row' }, [
          h('span', { className: 'cp-lab', id: 'st-mode-' + uid, text: 'Režim' }),
          h('div', { className: 'seg', role: 'radiogroup', 'aria-labelledby': 'st-mode-' + uid }, [['rehearsal', 'Zkouška'], ['concert', 'Koncert']].map(([v, text]) => h('label', { className: 'seg-opt' + (v === run.mode ? ' on' : '') }, [
            h('input', { type: 'radio', name: 'st-mode-' + uid, value: v, checked: v === run.mode, dataset: { pk: 'mode:' + v }, onchange: () => {
              setMode(v === 'concert' ? 'concert' : 'rehearsal');
              paintPop();
            } }),
            h('span', { text }),
          ]))),
        ]),
        h('div', { className: 'cp-sep', role: 'separator' }),
        h('p', { className: 'hint stage-keys', text: 'Ovládání: pedál, mezerník, PageDown nebo šipka dolů/vpravo = dál; Shift+mezerník, PageUp nebo šipka nahoru/vlevo = zpět; N / P = další / předchozí píseň; Esc = konec.' }),
        h('p', { className: 'hint stage-wake', text: wakeOk === false
          ? 'Obrazovka může během hraní zhasnout – prohlížeč ji neumí držet rozsvícenou. Vypni uspání v nastavení zařízení.'
          : 'Obrazovka během hraní nezhasne.' }),
      ];
    }

    function listContent() {
      const n = run.ids.length;
      return [
        h('h3', { className: 'cp-title', text: ST.listHeading(listName(), n) }),
        h('ol', { className: 'stage-list' }, run.ids.map((id, i) => h('li', {}, [h('button', {
          type: 'button', className: 'stage-list-item', 'aria-current': i === run.i ? 'true' : false, dataset: { pk: 'song:' + i },
          onclick: () => void show(i, 'start'),
        }, [h('span', { className: 'stage-list-n', text: String(i + 1) }), h('span', { className: 'stage-list-t', text: nameOf(id) })])]))),
        h('div', { className: 'cp-sep', role: 'separator' }),
        h('button', { type: 'button', className: 'stage-reorder', text: 'Změnit pořadí…', dataset: { pk: 'reorder' }, onclick: () => {
          closePop(false);
          openPlay(posBtn, { id: run.ids[run.i], src: run.src, mode: run.mode });
        } }),
      ];
    }

    function chordContent() {
      const s = shown;
      if (!s) return [];
      const cv = chordView(s);
      const on = chordPrefs.show();
      const { t, c } = cv.key;
      const v = { names: chordPrefs.names(), acc: chordPrefs.acc() };
      const from = LC.chordui.keyName(s, 0, v);
      const to = LC.chordui.keyName(s, t, v);
      const play = LC.chordui.keyName(s, t - c, v);
      const setKey = (/** @type {{ t?: number, c?: number }} */ k) => {
        const cur = chordPrefs.key(s.id);
        chordPrefs.setKey(s.id, { t: k.t !== undefined ? k.t : cur.t, c: k.c !== undefined ? k.c : cur.c });
        chordVer++;
        repaintKeep(s);
        paintPop();
        if (k.t !== undefined) {
          const key = LC.chordui.keyName(s, k.t, v);
          say('Transpozice ' + LC.chordui.signed(k.t) + (key ? ', tónina ' + key : '') + '.');
        }
      };
      return [
        h('h3', { className: 'cp-title', text: 'Akordy' }),
        h('label', { className: 'cp-row cp-switch' }, [
          h('span', { className: 'cp-lab', text: 'Zobrazit akordy' }),
          h('input', { type: 'checkbox', role: 'switch', checked: on, dataset: { pk: 'show' }, onchange: () => toggleChords() }),
        ]),
        h('div', { className: 'cp-row' }, [
          h('span', { className: 'cp-lab' }, [document.createTextNode('Transpozice'), h('small', { text: from && to && t ? from + ' → ' + to : '' })]),
          h('span', { className: 'cp-step' }, [
            h('button', { type: 'button', className: 'cp-minus', text: '−', 'aria-label': 'O půltón níž', disabled: !on || t <= -11, dataset: { pk: 'minus' }, onclick: () => setKey({ t: t - 1 }) }),
            h('output', { className: 'cp-t', text: LC.chordui.signed(t), 'aria-label': 'Transpozice' }),
            h('button', { type: 'button', className: 'cp-plus', text: '+', 'aria-label': 'O půltón výš', disabled: !on || t >= 11, dataset: { pk: 'plus' }, onclick: () => setKey({ t: t + 1 }) }),
          ]),
        ]),
        h('div', { className: 'cp-row' }, [
          h('label', { className: 'cp-lab', for: 'st-capo-' + uid }, [document.createTextNode('Capo'), h('small', { text: c && play && to ? 'Hraješ jako: ' + play + ' (zní ' + to + ')' : '' })]),
          h('select', {
            id: 'st-capo-' + uid, className: 'cp-capo', disabled: !on, dataset: { pk: 'capo' },
            onchange: (/** @type {Event} */ e) => setKey({ c: Number(/** @type {HTMLSelectElement} */ (e.target).value) }),
          }, Array.from({ length: 12 }, (_, i) => h('option', { value: String(i), text: i ? String(i) : 'Bez capa', selected: i === c }))),
        ]),
        h('p', { className: 'hint', text: 'Transpozice a capo platí jen na tomto zařízení.' }),
      ];
    }

    function toggleChords() {
      chordPrefs.setShow(!chordPrefs.show());
      chordVer++;
      if (shown) repaintKeep(shown);
      paintPop();
      say(chordPrefs.show() ? 'Akordy se zobrazují.' : 'Akordy jsou skryté.');
    }

    // --- krátká věta v hraní (tip na iPhonu) ---
    /** @param {string} text @param {number} ms */
    function flash(text, ms) {
      notice.textContent = text;
      notice.classList.remove('hidden');
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => notice.classList.add('hidden'), ms);
    }

    // --- Wake Lock (tech 2.3) ---
    async function wake() {
      if (ended || document.visibilityState !== 'visible') return;
      if (lock && !lock.released) return;
      const wl = /** @type {any} */ (navigator).wakeLock;
      if (!wl || typeof wl.request !== 'function') {
        wakeOk = false;
        return;
      }
      try {
        const l = await wl.request('screen');
        if (ended) {
          void l.release();
          return;
        }
        lock = l;
        wakeOk = true;
      } catch {
        wakeOk = false;
      }
      if (pop && pop.kind === 'aa') paintPop();
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void wake();
    };
    const onFullscreen = () => {
      void wake();
      // Celá obrazovka skončila (Esc prohlížeče): koncert běží dál v okně, fokus zůstane v hraní.
      if (!document.fullscreenElement && !dlg.contains(document.activeElement)) scroller.focus({ preventScroll: true });
    };

    // --- klávesy a pedál ---
    /** @param {KeyboardEvent} e */
    function onKey(e) {
      if (ended) return;
      // Nad hraním je jiný dialog (Změnit pořadí): klávesy patří jemu.
      const top = [...document.querySelectorAll('dialog[open]')].pop();
      if (top !== dlg) return;
      const t = /** @type {HTMLElement} */ (e.target);
      if (pop && pop.el.contains(t)) return;
      if (e.key === 'Tab') {
        // Tab z plochy písně vede do lišty (v koncertu ji ukáže), ne na kartu Další pod textem.
        if (!e.shiftKey && t === scroller) {
          e.preventDefault();
          closeBtn.focus();
        }
        if (concert()) showBar(true);
        return;
      }
      const action = ST.keyAction(e);
      if (!action) return;
      // Enter a mezerník na tlačítku patří tlačítku (lišta, karta Další, Přeskočit).
      if ((e.key === 'Enter' || e.key === ' ') && t.closest('button, input, select, a')) return;
      // Nápověda zón zmizí i první akcí z klávesnice nebo pedálu; akce se přitom provede.
      if (action !== 'exit' && zonesHint) dropZonesHint();
      if (action === 'exit') {
        e.preventDefault();
        escAt = performance.now();
        if (closePop(true)) return;
        // V celé obrazovce první Esc ukončí jen ji (prohlížeč ho obvykle spolkne sám).
        if (document.fullscreenElement) {
          exitStageFullscreen();
          return;
        }
        end();
        return;
      }
      e.preventDefault();
      if (e.repeat) return;
      if (action === 'next') forward();
      else if (action === 'prev') backward();
      else if (action === 'nextSong') void goSong(1, 'start');
      else if (action === 'prevSong') void goSong(-1, 'start');
      else if (action === 'home') scrollToTop(0);
      else if (action === 'end') scrollToTop(scroller.scrollHeight - scroller.clientHeight);
      else if (action === 'bigger') resize(1);
      else if (action === 'smaller') resize(-1);
    }

    // --- ťuk (UX 3.4) ---
    /** @type {null | { x: number, y: number, t: number, id: number }} */
    let down = null;
    /** Pointer, jehož stisk zavřel nabídku: ťuk se pak nepočítá (jen zavře nabídku, neotočí stránku). @type {number | null} */
    let swallow = null;
    scroller.addEventListener('pointerdown', (e) => {
      if (zonesHint) dropZonesHint();
      if (swallow === e.pointerId) {
        down = null;
        return;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
    });
    scroller.addEventListener('pointercancel', () => (down = null));
    scroller.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId) return;
      if (/** @type {HTMLElement} */ (e.target).closest('button, a, input, select, label, .stage-next, .note')) return;
      if (!ST.isTap(d, { x: e.clientX, y: e.clientY, t: e.timeStamp })) return;
      // Označený text (myš) není ťuk.
      const sel = getSelection();
      if (sel && !sel.isCollapsed && String(sel).trim()) return;
      if (pop) {
        closePop(false);
        return;
      }
      const r = dlg.getBoundingClientRect();
      const band = concert() ? Math.max(ST.TOP_BAND, bar.offsetHeight) : 0;
      const z = ST.zone(e.clientX - r.left, e.clientY - r.top, r.width, band);
      if (z === 'controls') showBar(true);
      else if (z === 'prev') backward();
      else forward();
      scroller.focus({ preventScroll: true });
    });
    // Myš: lišta koncertu u horního okraje, kurzor se po 2 s bez pohybu schová.
    dlg.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      dlg.classList.remove('no-cursor');
      if (cursorTimer) clearTimeout(cursorTimer);
      cursorTimer = setTimeout(() => dlg.classList.add('no-cursor'), ST.CURSOR_MS);
      if (concert() && e.clientY < ST.TOP_BAND) showBar(true);
    });
    dlg.addEventListener('pointerdown', (e) => {
      swallow = null;
      if (pop && !pop.el.contains(/** @type {Node} */ (e.target)) && !pop.btn.contains(/** @type {Node} */ (e.target))) {
        closePop(false);
        swallow = e.pointerId;
      }
    }, true);
    bar.addEventListener('focusin', () => showBar(false));
    bar.addEventListener('focusout', () => {
      if (concert()) showBar(true);
    });

    // --- nápověda zón na dotyku (jednou na zařízení) ---
    /** @type {HTMLElement | null} */
    let zonesHint = null;
    function dropZonesHint() {
      if (!zonesHint) return;
      zonesHint.remove();
      zonesHint = null;
      prefSet(ST.ZONES_KEY, '1');
    }
    if (matchMedia('(pointer: coarse)').matches && prefGet(ST.ZONES_KEY) !== '1') {
      zonesHint = h('div', { className: 'stage-zones', 'aria-hidden': 'true' }, [
        h('div', { className: 'stage-zone stage-zone-prev' }, [h('div', { className: 'stage-zone-label' }, [h('p', { className: 'stage-zone-t', text: '‹ Zpět' })])]),
        h('div', { className: 'stage-zone stage-zone-next' }, [h('div', { className: 'stage-zone-label' }, [
          h('p', { className: 'stage-zone-t', text: 'Dál ›' }),
          h('p', { text: 'Ťuknutí, pedál, mezerník nebo šipky.' }),
          h('p', { text: 'Ovládání: ťukni na horní okraj.' }),
        ])]),
      ]);
      zonesHint.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dropZonesHint();
      });
      dlg.appendChild(zonesHint);
    }

    // --- konec ---
    /**
     * Konec hraní (UX 2.1 bod 6, 7): zpět do Čtení naposledy hrané písně (otevře se jako z knihovny),
     * fokus na Hrát; `edit` = Upravit (Psaní na řádku `lid`, který byl nahoře).
     * @param {{ edit?: boolean, lid?: string | null }} [opts]
     */
    function end(opts = {}) {
      if (ended) return;
      ended = true;
      gen++;
      const lastId = shownId || run.ids[run.i];
      const edit = !!opts.edit;
      if (barTimer) clearTimeout(barTimer);
      if (cursorTimer) clearTimeout(cursorTimer);
      if (noticeTimer) clearTimeout(noticeTimer);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (lock && !lock.released) void lock.release().catch(() => {
        /* zámek už uvolnil prohlížeč */
      });
      lock = null;
      exitStageFullscreen();
      sessionSet(null);
      stage = null;
      if (dlg.open) dlg.close();
      dlg.remove();
      void (async () => {
        if (lastId !== song().id && store.urlOf(lastId)) await switchTo(lastId, {});
        // Nastavení akordů se mohlo změnit (transpozice, Zobrazit akordy) – překreslit aplikaci.
        if (edit) setView('e', opts.lid || undefined);
        else if (view() !== 'r') setView('r');
        else render();
        if (!edit) {
          const back = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="reader-play"]'));
          if (back) back.focus();
          else if (anchor && anchor.isConnected) anchor.focus();
        }
        const t = stageToast;
        stageToast = null;
        if (t) toast.show(t.text, t.actions, t.opts);
      })();
    }

    dlg.addEventListener('cancel', (e) => {
      // Esc obslouží onKey (nabídka, celá obrazovka, konec); sem se dostane jen bez něj.
      e.preventDefault();
      if (pop) closePop(true);
      else if (performance.now() - escAt > 300) end();
    });
    // Dialog zavřený jinak než přes end() (prohlížeč): hraní skončí taky.
    dlg.addEventListener('close', () => end());

    stage = {
      run,
      /** Změnit pořadí… → Pokračovat: nový seznam, hraje dál píseň, která hrála. */
      restart(r) {
        const was = run.mode;
        run = { ...r, ids: r.ids.slice() };
        if (was !== run.mode && run.mode === 'rehearsal') exitStageFullscreen();
        if (stage) stage.run = run;
        saveRun();
        const id = shownId;
        const i = run.ids.indexOf(id);
        if (i >= 0 && shown) {
          run.i = i;
          saveRun();
          repaintKeep(shown);
          scroller.focus({ preventScroll: true });
        } else void show(run.i, 'start').then(() => scroller.focus({ preventScroll: true }));
      },
      focusTarget: () => (dlg.isConnected ? posBtn : null),
      /** Píseň na ploše (Ctrl+P během hraní tiskne ji). */
      shown: () => shown,
      /** Změna písní odjinud (synchronizace, jiná karta, uložení): zkouška překreslí hned, koncert až při přechodu. */
      libraryChanged() {
        if (ended || concert() || !shownId) return;
        const id = shownId;
        void load(id).then((s) => {
          if (ended || concert() || shownId !== id || !s || s === 'bad' || s === shown) return;
          repaintKeep(s);
        });
      },
      end: () => end(),
    };

    // --- start ---
    applySize();
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('fullscreenchange', onFullscreen);
    document.body.appendChild(dlg);
    dlg.showModal();
    paintBar();
    saveRun();
    scroller.focus({ preventScroll: true });
    void show(run.i, 'start').then(() => {
      if (!dlg.contains(document.activeElement)) scroller.focus({ preventScroll: true });
    });
    void wake();
    if (concert()) {
      showBar(true);
      // iPhone v Safari: celá obrazovka nejde – jednou tip na instalaci na plochu (UX 3.4).
      const standalone = matchMedia('(display-mode: standalone)').matches || !!(/** @type {any} */ (navigator).standalone);
      if (!document.fullscreenEnabled && ST.isIPhone(navigator) && !standalone && prefGet(ST.IOS_TIP_KEY) !== '1') {
        prefSet(ST.IOS_TIP_KEY, '1');
        flash('Bez lišt prohlížeče: Sdílet → Přidat na plochu a hraj z ikony.', 6000);
      }
    }
  }

  // ---------- zpěvník (UX koncertu kap. 2.3, 2.4, 3.7, 5, 6; tech kap. 4, 5) ----------

  /**
   * Otevřená obrazovka Zpěvník (překreslí se po načtení knihovny), její dokument, název PDF a jestli se
   * náhled právě staví (dekódování nebo naplánovaná stavba).
   * @type {{ paint: () => void, doc: HTMLElement, title: string, busy: () => boolean } | null}
   */
  let bookScreen = null;
  /** Tiskový výtisk (kopie náhledu nebo otevřená píseň), název stránky před tiskem a čas přípravy. @type {{ el: HTMLElement, title: string, at: number } | null} */
  let printJob = null;

  /** Možnosti zpěvníku na tomto zařízení (lyricon:songbook). */
  function bookOptions() {
    return LC.songbook.options(prefGet(LC.songbook.OPTIONS_KEY));
  }

  /** Akordy zpěvníku: S akordy / Bez (výchozí podle Zobrazit akordy), transpozice a capo ano / ne. @param {ReturnType<typeof LC.songbook.options>} o @returns {ChordMode} */
  function bookChordMode(o) {
    return { show: o.chords === null ? chordPrefs.show() : o.chords, plain: !o.key };
  }

  /**
   * Jedna píseň zpěvníku: „n. Název“ (číslo skryje třída no-num), capo a transpozice (jen s akordy a
   * ≠ 0), tělo jako Čtení s nadpisy částí h3. Prázdná píseň = jen název (číslo sedí s obsahem).
   * @param {Song} s @param {ChordMode} mode
   */
  function bookSong(s, mode) {
    const cv = chordView(s, mode);
    const note = cv.on ? LC.chordui.readerNote(cv.key) : '';
    return h('article', { className: 'sb-song' }, [
      h('h2', { className: 'sb-title' }, [h('span', { className: 'sb-n' }), h('span', { text: T.songTitle(s) })]),
      note ? h('p', { className: 'sb-meta', text: note }) : null,
      ...songBody(s, { level: 3, chords: mode }),
    ]);
  }

  /** Číslo písně do nadpisu a data-n (kotva obsahu). @param {HTMLElement} art @param {number} n */
  function numberSong(art, n) {
    art.dataset.n = String(n);
    const el = art.querySelector('.sb-n');
    if (el) el.textContent = n + '.';
  }

  /**
   * Titulní strana s obsahem (UX 3.7, 6.1): název, „9 písní · 28. 12. 2026“, obsah s čísly písní a
   * odkazy (v PDF z Chromia klikací).
   * @param {string} title @param {{ n: number, title: string }[]} toc
   */
  function bookCover(title, toc) {
    return h('section', { className: 'sb-sheet sb-cover' }, [
      h('h1', { className: 'sb-cover-title', text: title || 'Zpěvník' }),
      h('p', { className: 'sb-cover-sub', text: LC.songbook.coverLine(toc.length, new Date()) }),
      h('nav', { className: 'sb-toc', 'aria-label': 'Obsah' }, [
        h('h2', { text: 'Obsah' }),
        h('ol', {}, toc.map((it) => h('li', {}, [h('a', { href: '#sb-' + it.n, dataset: { n: String(it.n) } }, [
          h('span', { className: 'sb-n', text: String(it.n) }), h('span', { text: it.title }),
        ])]))),
      ]),
    ]);
  }

  /** Třídy dokumentu podle možností (písmo, číslování, stránky). @param {HTMLElement} doc @param {ReturnType<typeof LC.songbook.options>} o @param {boolean} num */
  function bookClasses(doc, o, num) {
    doc.className = 'sb-doc sb-font-' + o.font + (num ? '' : ' no-num') + (o.pages === 'page' ? ' per-page' : '');
  }

  /**
   * Výtisk: tiskne se vždy samostatný prvek přímo v body (tiskové CSS skryje všechno ostatní, i obrazovku
   * Zpěvník – modální dialog v top layer by se přes stránky nezalomil). Na obrazovce Zpěvník je to kopie
   * náhledu (stejné DOM včetně spočítaných spojovníků), jinak otevřená píseň vzhledem zpěvníku (Ctrl+P,
   * tisk z menu prohlížeče) bez titulní strany a čísla. Mimo tisk leží mimo obrazovku v šířce tisku,
   * ne display:none – spojovníky u akordů se měří na rozloženém DOM.
   */
  function preparePrint() {
    clearPrint();
    // V náhledu není žádná píseň (0 vybraných, Ctrl+P hned po otevření) nebo se právě přestavuje (starý
    // náhled = předchozí výběr): tiskne se otevřená píseň jako mimo Zpěvník, nikdy prázdný dokument.
    // Během hraní je otevřená píseň ta na ploše.
    const play = stage && stage.shown();
    const one = play || song();
    const book = !play && bookScreen && !bookScreen.busy() && bookScreen.doc.querySelector('.sb-song') ? bookScreen : null;
    /** @type {HTMLElement} */
    let el;
    if (book) {
      el = /** @type {HTMLElement} */ (book.doc.cloneNode(true));
      for (const a of /** @type {HTMLElement[]} */ ([...el.querySelectorAll('.sb-song[data-n]')])) a.id = 'sb-' + a.dataset.n;
    } else {
      const o = bookOptions();
      el = h('div', {}, [h('section', { className: 'sb-sheet' }, [bookSong(one, bookChordMode(o))])]);
      bookClasses(el, o, false);
    }
    el.removeAttribute('id');
    el.classList.add('sb-print');
    el.setAttribute('lang', 'cs');
    document.body.appendChild(el);
    if (!book && chordView(one).has) fixChordLabels(el);
    printJob = { el, title: document.title, at: performance.now() };
    if (book && book.title) document.title = book.title;
    for (const type of AFTER_PRINT) window.addEventListener(type, clearAfterPrint, true);
  }

  /** Události, které po tisku znamenají návrat do aplikace (na iOS afterprint nepřijde). */
  const AFTER_PRINT = ['pointerdown', 'keydown', 'visibilitychange'];

  /**
   * Úklid výtisku při prvním doteku, klávese nebo návratu na stránku po tisku – výtisk mimo obrazovku
   * by jinak zůstal ve stromu přístupnosti. Událost hned po přípravě (opakovaná klávesa, klik, který
   * tisk spustil) se nepočítá.
   * @param {Event} e
   */
  function clearAfterPrint(e) {
    if (!printJob || performance.now() - printJob.at < 1000) return;
    if (e.type === 'visibilitychange' && document.visibilityState !== 'visible') return;
    clearPrint();
  }

  /** Úklid po tisku (afterprint, první dotek / klávesa po tisku, před dalším tiskem a po zavření Zpěvníku). */
  function clearPrint() {
    for (const type of AFTER_PRINT) window.removeEventListener(type, clearAfterPrint, true);
    if (!printJob) return;
    printJob.el.remove();
    document.title = printJob.title;
    printJob = null;
  }

  /**
   * Výchozí zdroj zpěvníku (UX 2.3): štítek filtru, má-li ho filtr právě jeden, jinak první štítek
   * otevřené písně, jinak jen tato píseň.
   * @param {Map<string, { tag: string, songs: number }>} lib @returns {string} 't:<klíč>' nebo 'one'
   */
  function defaultBookSource(lib) {
    if (tagFilter.sel.length === 1 && lib.has(tagFilter.sel[0])) return 't:' + tagFilter.sel[0];
    const own = LC.tags.of(song()).map((t) => LC.tags.key(t)).find((k) => lib.has(k));
    return own ? 't:' + own : 'one';
  }

  /**
   * Obrazovka Zpěvník přes celé okno (UX 3.7): náhled na A4 (to samé DOM, které se tiskne) a možnosti
   * (na telefonu list zdola). Písně se dekódují z úložiště (otevřená píseň z paměti), hotové písně se
   * pamatují, takže změna pořadí jen přeskládá DOM. Nic se nezapisuje do písní.
   * @param {HTMLElement | null} [anchor]
   */
  function openSongbook(anchor = null) {
    if (document.querySelector('dialog[open]')) return;
    const SB = LC.songbook;
    const lib = libTags();
    const tags = [...lib.values()].sort((a, b) => a.tag.localeCompare(b.tag, 'cs'));
    const cur = song();
    let src = defaultBookSource(lib);
    let o = bookOptions();
    const saveOpts = () => prefSet(SB.OPTIONS_KEY, JSON.stringify(o));
    const canPrint = typeof window.print === 'function';
    const platform = SB.platformOf(navigator);
    const hintText = canPrint ? SB.pdfHint(platform) : 'Tento prohlížeč neumí tisknout. Otevři Lyricon v Safari, Chromu nebo Edge.';
    const uid = Math.random().toString(36).slice(2, 8);

    // --- hlavička, náhled, spodní lišta ---
    const titleEl = h('h2', { id: 'sb-h-' + uid, className: 'sb-heading' });
    const printBtn = (/** @type {string} */ label, /** @type {string} */ cls) => h('button', { type: 'button', className: 'primary sb-print-btn ' + cls, onclick: () => doPrint() }, [LC.dom.icon('print'), h('span', { text: label })]);
    const topPrint = printBtn('Vytisknout / Uložit jako PDF', 'sb-wide');
    const bottomPrint = printBtn('Tisk / PDF', '');
    const optsBtn = h('button', { type: 'button', className: 'sb-opts-btn', 'aria-haspopup': 'dialog', onclick: () => openSheet() }, [LC.dom.icon('sliders'), h('span', { text: 'Možnosti' })]);
    const top = h('header', { className: 'sb-top' }, [
      h('button', { type: 'button', className: 'icon', 'aria-label': 'Zavřít zpěvník', title: 'Zavřít (Esc)', onclick: () => dlg.close() }, [LC.dom.icon('x')]),
      titleEl,
      // Na iOS je věta dlouhá, v hlavičce by se lámala – je vždy nad náhledem.
      platform === 'ios' ? null : h('p', { className: 'sb-hint sb-hint-top' + (canPrint ? '' : ' sb-bad'), text: hintText }),
      topPrint,
    ]);
    const progress = h('p', { className: 'sb-progress', role: 'status', tabIndex: -1 });
    const broken = h('p', { className: 'sb-broken hidden', role: 'alert' });
    const doc = h('div', { className: 'sb-doc' });
    const scale = h('div', { className: 'sb-scale' }, [doc]);
    const holder = h('div', { className: 'sb-holder' }, [scale]);
    const preview = h('div', { className: 'sb-preview', role: 'region', 'aria-label': 'Náhled zpěvníku' }, [
      h('p', { className: 'sb-hint sb-hint-in' + (platform === 'ios' ? ' sb-hint-always' : '') + (canPrint ? '' : ' sb-bad'), text: hintText }),
      h('p', { className: 'sb-hint', text: 'Náhled na A4. Přesné konce stránek ukáže okno tisku.' }),
      broken, progress, holder,
    ]);
    const bottom = h('div', { className: 'sb-bottom' }, [optsBtn, bottomPrint]);

    // --- možnosti ---
    const select = /** @type {HTMLSelectElement} */ (h('select', { className: 'sb-src', 'aria-label': 'Písně' }, [
      ...tags.map((t) => h('option', { value: 't:' + LC.tags.key(t.tag), text: 'Se štítkem: ' + t.tag + ' · ' + t.songs })),
      h('option', { value: 'one', text: 'Jen „' + T.songTitle(cur) + '“' }),
      h('option', { value: 'all', text: 'Všechny písně · ' + libSongs().length }),
    ]));
    select.value = src;
    const listKey = () => (src === 'all' ? SB.ALL : src.startsWith('t:') ? src.slice(2) : null);
    const editor = setlistEditor(listKey() ?? SB.ALL, { onChange: () => schedule(150) });
    const nameIn = /** @type {HTMLInputElement} */ (h('input', { type: 'text', className: 'sb-name', id: 'sb-name-' + uid, maxLength: 200, autocomplete: 'off' }));
    /** @param {string} label @param {boolean} on @param {(v: boolean) => void} set @param {string} [cls] */
    const check = (label, on, set, cls = '') => {
      const box = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox', checked: on, onchange: () => set(box.checked) }));
      return { el: h('label', { className: 'sb-check ' + cls }, [box, h('span', { className: 'sb-check-t', text: label })]), box };
    };
    /** @param {string} label @param {[string, string][]} choices @param {() => string} get @param {(v: string) => void} set */
    const seg = (label, choices, get, set) => {
      const name = 'sb-' + label + '-' + uid;
      const el = h('div', { className: 'seg', role: 'radiogroup', 'aria-label': label });
      const paint = () => el.replaceChildren(...choices.map(([v, text]) => h('label', { className: 'seg-opt' + (v === get() ? ' on' : '') }, [
        h('input', { type: 'radio', name, value: v, checked: v === get(), onchange: () => {
          set(v);
          paint();
          const r = /** @type {HTMLInputElement | null} */ (el.querySelector('input:checked'));
          if (r) r.focus();
        } }),
        h('span', { text }),
      ])));
      paint();
      return { el, paint };
    };
    const coverChk = check('Titulní strana s obsahem', o.cover, (v) => {
      o = { ...o, cover: v };
      saveOpts();
      assemble();
    });
    const numChk = check('Očíslovat písně', o.num, (v) => {
      o = { ...o, num: v };
      saveOpts();
      assemble();
    });
    const chordSeg = seg('Akordy', [['on', 'S akordy'], ['off', 'Bez akordů']], () => (bookChordMode(o).show ? 'on' : 'off'), (v) => {
      o = { ...o, chords: v === 'on' };
      saveOpts();
      schedule(0);
    });
    const keyChk = check('Transpozice a capo z tohoto zařízení', o.key, (v) => {
      o = { ...o, key: v };
      saveOpts();
      schedule(0);
    });
    const keyHint = h('p', { className: 'hint sb-key-hint', id: 'sb-key-' + uid });
    keyChk.box.setAttribute('aria-describedby', keyHint.id);
    const pagesSeg = seg('Stránky', [['flow', 'Plynule'], ['page', 'Píseň na stránku']], () => o.pages, (v) => {
      o = { ...o, pages: v === 'page' ? 'page' : 'flow' };
      saveOpts();
      assemble();
    });
    const fontSeg = seg('Písmo', [['s', 'Menší'], ['m', 'Běžné'], ['l', 'Větší']], () => o.font, (v) => {
      o = { ...o, font: v === 's' || v === 'l' ? v : 'm' };
      saveOpts();
      assemble();
      fixChordLabels(doc, docScale());
    });
    const chordGroup = h('div', { className: 'sb-group' }, [h('h3', { text: 'Akordy' }), chordSeg.el, keyChk.el, keyHint]);
    const titleGroup = h('div', { className: 'sb-name-row' }, [h('label', { for: nameIn.id, text: 'Název' }), nameIn]);
    const contentHead = h('h3', { text: 'Obsah zpěvníku' });
    const done = h('button', { type: 'button', className: 'primary sb-done', onclick: () => closeSheet() }, [h('span', { text: 'Hotovo' })]);
    const sheetTitle = h('h2', { className: 'sb-sheet-title', id: 'sb-o-' + uid, text: 'Možnosti zpěvníku' });
    const opts = h('aside', { className: 'sb-opts', 'aria-label': 'Možnosti zpěvníku' }, [
      sheetTitle,
      h('h3', { text: 'Písně' }), select, editor.el,
      contentHead, titleGroup, coverChk.el, numChk.el,
      chordGroup,
      h('h3', { text: 'Stránky' }), pagesSeg.el, h('p', { className: 'hint', text: 'Plynule: píseň, která se vejde na stránku, se nerozdělí.' }),
      h('div', { className: 'sb-font-row' }, [h('span', { className: 'sb-font-lab', text: 'Písmo' }), fontSeg.el]),
      done,
    ]);
    const scrim = h('div', { className: 'sb-scrim hidden', 'aria-hidden': 'true', onclick: () => closeSheet() });
    const dlg = /** @type {HTMLDialogElement} */ (h('dialog', { className: 'sb-screen', 'aria-labelledby': titleEl.id }, [
      top, h('div', { className: 'sb-body' }, [preview, opts]), bottom, scrim,
    ]));

    // --- telefon: možnosti jako list zdola ---
    let sheetOpen = false;
    const openSheet = () => {
      sheetOpen = true;
      opts.classList.add('open');
      opts.setAttribute('role', 'dialog');
      opts.setAttribute('aria-labelledby', sheetTitle.id);
      opts.removeAttribute('aria-label');
      scrim.classList.remove('hidden');
      for (const el of [top, preview, bottom]) el.inert = true;
      select.focus();
    };
    const closeSheet = () => {
      if (!sheetOpen) return;
      sheetOpen = false;
      opts.classList.remove('open');
      opts.removeAttribute('role');
      opts.removeAttribute('aria-labelledby');
      opts.setAttribute('aria-label', 'Možnosti zpěvníku');
      scrim.classList.add('hidden');
      for (const el of [top, preview, bottom]) el.inert = false;
      optsBtn.focus();
    };
    const phone = window.matchMedia('(max-width: 759px)');
    const onPhone = () => {
      if (!phone.matches) closeSheet();
    };
    phone.addEventListener('change', onPhone);

    // --- stavba náhledu ---
    /** Hotové písně: id → { url, sig, el, song }. @type {Map<string, { url: string | null, sig: string, el: HTMLElement, song: Song }>} */
    const built = new Map();
    /** Dekódované písně (podle URL v úložišti). @type {Map<string, { url: string, song: Song }>} */
    const decoded = new Map();
    /** Písně v náhledu v pořadí. @type {{ id: string, title: string, el: HTMLElement, song: Song }[]} */
    let shown = [];
    let gen = 0;
    let busy = false;
    /** @type {any} */
    let timer = null;
    const docScale = () => {
      const w = doc.offsetWidth;
      return w ? doc.getBoundingClientRect().width / w : 1;
    };
    /** @param {number} ms */
    const schedule = (ms) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void rebuild();
      }, ms);
    };
    const bookName = () => {
      const k = listKey();
      const tagName = k && lib.has(k) ? LC.tagui.display(k, lib) : '';
      return SB.bookTitle(nameIn.value, tagName);
    };
    /** Název PDF (název stránky při tisku): název zpěvníku, u jedné písně její název, jinak „Zpěvník“. */
    const pdfName = () => bookName() || (src === 'one' ? T.songTitle(cur) : 'Zpěvník');
    /** Vybrané písně v pořadí (bez písní knihovny, které se mezitím smazaly). */
    const picked = () => (src === 'one' ? [{ id: cur.id, t: cur.t }] : editor.songs().map((x) => ({ id: x.id, t: x.t })));

    /** Přeskládá hotové písně do listů podle možností (bez nové stavby písní). */
    function assemble() {
      const one = src === 'one';
      const num = !one && o.num;
      bookClasses(doc, o, num);
      shown.forEach((x, i) => numberSong(x.el, i + 1));
      /** @type {HTMLElement[]} */
      const sheets = [];
      if (!one && o.cover && shown.length) sheets.push(bookCover(bookName(), shown.map((x, i) => ({ n: i + 1, title: x.title }))));
      if (o.pages === 'page') for (const x of shown) sheets.push(h('section', { className: 'sb-sheet' }, [x.el]));
      else if (shown.length) sheets.push(h('section', { className: 'sb-sheet' }, shown.map((x) => x.el)));
      doc.replaceChildren(...sheets);
      titleEl.textContent = SB.heading(shown.length);
      bookScreen = { paint: () => {
        editor.paint();
        schedule(150);
      }, doc, title: pdfName(), busy: () => busy || !!timer };
      fit();
      paintState();
    }

    /** Stav tlačítek tisku, skupiny akordů, popisku transpozice a voleb pro jednu píseň. */
    function paintState() {
      const one = src === 'one';
      editor.el.classList.toggle('hidden', one);
      // Jedna píseň: bez titulní strany a čísel, PDF se jmenuje podle písně – celá sekce Obsah pryč.
      for (const el of [contentHead, titleGroup, coverChk.el, numChk.el]) el.classList.toggle('hidden', one);
      const withChords = shown.filter((x) => LC.chordui.hasChords(x.song));
      chordGroup.classList.toggle('hidden', !withChords.length);
      keyChk.el.classList.toggle('hidden', !bookChordMode(o).show);
      keyHint.classList.toggle('hidden', !bookChordMode(o).show);
      const keys = withChords.map((x) => ({ title: x.title, ...chordPrefs.key(x.id) }));
      keyHint.textContent = SB.keyNote(keys);
      const none = !keys.some((k) => k.t || k.c);
      keyChk.box.disabled = none;
      const blocked = !canPrint || busy || !shown.length;
      for (const b of [topPrint, bottomPrint]) b.setAttribute('aria-disabled', blocked ? 'true' : 'false');
    }

    /** Dekóduje vybrané písně (s ukazatelem po 300 ms), postaví chybějící a přeskládá náhled. */
    async function rebuild() {
      const my = ++gen;
      const list = picked();
      const mode = bookChordMode(o);
      const sig = (mode.show ? 's' : '-') + (mode.plain ? 'p' : 'k') + chordVer;
      busy = true;
      paintState();
      const t0 = performance.now();
      let lastPaint = 0;
      /** @type {{ id: string, title: string, el: HTMLElement, song: Song }[]} */
      const next = [];
      /** @type {string[]} */
      const bad = [];
      /** @type {HTMLElement[]} */
      const fresh = [];
      for (let i = 0; i < list.length; i++) {
        const { id, t } = list[i];
        const now = performance.now();
        if (now - t0 > 300 && now - lastPaint > 250) {
          lastPaint = now;
          progress.textContent = 'Připravuji ' + (i + 1) + ' z ' + list.length + '…';
        }
        /** @type {Song | null} */
        let s = null;
        let url = null;
        if (id === song().id) s = song();
        else {
          url = store.urlOf(id);
          const d = url ? decoded.get(id) : undefined;
          if (d && d.url === url) s = d.song;
          else if (url) {
            try {
              s = (await LC.codec.decode(url)).song;
              decoded.set(id, { url, song: s });
            } catch {
              s = null;
            }
            if (my !== gen) return;
          }
        }
        if (!s) {
          bad.push(SB.title({ t }));
          continue;
        }
        const old = built.get(id);
        let el;
        if (old && old.song === s && old.sig === sig) el = old.el;
        else {
          el = bookSong(s, mode);
          built.set(id, { url, sig, el, song: s });
          fresh.push(el);
        }
        next.push({ id, title: T.songTitle(s), el, song: s });
      }
      if (my !== gen) return;
      busy = false;
      progress.textContent = '';
      shown = next;
      broken.textContent = SB.brokenNote(bad);
      broken.classList.toggle('hidden', !bad.length);
      assemble();
      if (fresh.length) fixChordLabels(fresh, docScale());
    }

    // --- náhled: zmenšení na šířku plochy (A4 = 794 px), výška podle zmenšení ---
    function fit() {
      const cs = getComputedStyle(preview);
      const avail = preview.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const k = avail > 0 ? Math.min(1, avail / 794) : 1;
      scale.style.transform = k < 1 ? 'scale(' + k + ')' : '';
      holder.style.width = Math.round(794 * k) + 'px';
      holder.style.height = Math.ceil(scale.offsetHeight * k) + 'px';
    }
    const ro = new ResizeObserver(() => fit());
    ro.observe(preview);
    ro.observe(scale);

    // Odkazy obsahu v náhledu jen posunou (adresa stránky nese píseň, kotva by ji přepsala).
    doc.addEventListener('click', (e) => {
      const a = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('a[data-n]'));
      if (!a) return;
      e.preventDefault();
      const target = doc.querySelector('.sb-song[data-n="' + CSS.escape(a.dataset.n || '') + '"]');
      if (!target) return;
      target.scrollIntoView({ block: 'start' });
      // Fokus na nadpis písně: čtečka ho přečte a další Tab pokračuje od písně, ne dalším odkazem obsahu.
      const head = /** @type {HTMLElement | null} */ (target.querySelector('.sb-title'));
      if (head) {
        head.tabIndex = -1;
        head.focus({ preventScroll: true });
      }
    });

    // --- obsluha možností ---
    const paintName = () => {
      const k = listKey();
      const tagName = k && lib.has(k) ? LC.tagui.display(k, lib) : '';
      nameIn.value = k !== null ? setlists.get(k).t || tagName : '';
      nameIn.placeholder = tagName || 'Zpěvník';
    };
    select.addEventListener('change', () => {
      src = select.value;
      const k = listKey();
      if (k !== null) editor.setTag(k);
      paintName();
      // Nový výběr písní se ukáže od začátku (u ostatních možností náhled zůstane na místě).
      preview.scrollTop = 0;
      if (preview.parentElement) preview.parentElement.scrollTop = 0;
      schedule(0);
    });
    nameIn.addEventListener('input', () => {
      const k = listKey();
      if (k !== null) setlists.set(k, { ...setlists.get(k), t: nameIn.value });
      const h1 = doc.querySelector('.sb-cover-title');
      if (h1) h1.textContent = bookName() || 'Zpěvník';
      if (bookScreen) bookScreen.title = pdfName();
    });

    /** Tisk (UX 2.3, 6): jen s hotovým náhledem a aspoň jednou písní. */
    function doPrint() {
      if (!canPrint) return;
      if (busy) {
        progress.focus();
        return;
      }
      if (!shown.length) {
        if (phone.matches && !sheetOpen) openSheet();
        const warn = /** @type {HTMLElement | null} */ (opts.querySelector('.setlist-warn:not(.hidden), .setlist-empty:not(.hidden)'));
        if (warn) {
          warn.tabIndex = -1;
          warn.focus();
        } else select.focus();
        return;
      }
      preparePrint();
      window.print();
    }

    dlg.addEventListener('cancel', (e) => {
      if (!sheetOpen) return;
      e.preventDefault();
      closeSheet();
    });
    dlg.addEventListener('close', () => {
      gen++;
      if (timer) clearTimeout(timer);
      ro.disconnect();
      phone.removeEventListener('change', onPhone);
      bookScreen = null;
      clearPrint();
      dlg.remove();
      const back = anchor && anchor.isConnected ? anchor : /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="reader-book"]'));
      if (back) setTimeout(() => back.focus(), 0);
    });

    paintName();
    document.body.appendChild(dlg);
    dlg.showModal();
    assemble();
    const closeBtn = /** @type {HTMLElement} */ (top.querySelector('button'));
    closeBtn.focus();
    void rebuild();
  }

  // ---------- poznámky s iniciálami (UX 8, 8.1) ----------

  /**
   * Objekt poznámky podle klíče editoru ('s' píseň, 'v:<id>' varianta, 'c:<id>' kombinace).
   * @param {Song} s @param {string} key @returns {{ n?: string, nb?: string } | null}
   */
  function noteOwner(s, key) {
    if (key === 's') return s;
    if (key.startsWith('v:')) return U.has(s.a, key.slice(2)) ? s.a[key.slice(2)] : null;
    if (key.startsWith('c:')) return M.combos(s).find((c) => c.i === key.slice(2)) || null;
    return null;
  }

  /** Operace zápisu poznámky. @param {string} key @param {string} n @param {string} b */
  function noteOp(key, n, b) {
    if (key === 's') return { type: 'setSongNote', n, b };
    if (key.startsWith('v:')) return { type: 'setVariantNote', variant: key.slice(2), n, b };
    return { type: 'setComboNote', combo: key.slice(2), n, b };
  }

  /**
   * Poznámka k zobrazení: 💬, štítek s iniciálami před textem (bez podpisu jen text), čtečka
   * „Poznámka od TK: …“. Jako tlačítko otevře editor.
   * @param {{ n?: string, nb?: string }} o @param {false | (() => void)} open @param {string} [key]
   */
  function noteView(o, open, key) {
    const n = o.n || '';
    const who = o.nb ? 'Poznámka od ' + o.nb : 'Poznámka';
    const kids = [
      h('span', { className: 'note-icon', 'aria-hidden': 'true' }, [LC.dom.icon('note')]),
      o.nb ? h('span', { className: 'sign-tag', text: o.nb, 'aria-hidden': 'true' }) : null,
      h('span', { className: 'note-text', text: n }),
      h('span', { className: 'sr-only', text: open ? ' – upravit' : '' }),
    ];
    if (!open) return h('p', { className: 'note', 'aria-label': who + ': ' + n }, kids);
    return h('button', {
      type: 'button', className: 'note', 'aria-label': who + ': ' + n + ' – upravit', title: 'Upravit poznámku',
      dataset: { focus: 'note-show:' + key }, onclick: open,
    }, kids);
  }

  /**
   * Poznámka v kartě: editor (je-li otevřený), jinak text poznámky, jinak tlačítko `empty`.
   * @param {Song} s @param {string} key @param {{ n?: string, nb?: string }} o @param {string} label @param {string} [empty]
   */
  function noteBlock(s, key, o, label, empty) {
    if (noteEdit === key) return noteEditor(key, o, label);
    if (o.n) return noteView(o, () => openNote(key), key);
    return empty ? h('button', { type: 'button', className: 'note-new', text: empty, dataset: { focus: 'note-add:' + key }, onclick: () => openNote(key) }) : null;
  }

  /**
   * Editor poznámky: víceřádkový text (ukládá se při psaní) a nepovinné pole Podpis.
   * Poznámka nese iniciály toho, kdo ji naposledy změnil; u cizí poznámky upozornění.
   * @param {string} key @param {{ n?: string, nb?: string }} o @param {string} label
   */
  function noteEditor(key, o, label) {
    const foreign = () => {
      const cur = noteOwner(song(), key);
      return cur && cur.n && cur.nb && cur.nb !== signState.sign && !noteMine.has(key) ? cur.nb : '';
    };
    const warn = h('p', { className: 'note-warn' });
    const paintWarn = () => {
      const f = foreign();
      // Bez vlastního Podpisu by úprava poznámku nepodepsala nikým.
      warn.textContent = !f ? '' : signState.sign ? 'Píše ' + f + ' – tvou úpravou se podepíšeš ty.' : 'Píše ' + f + ' – po tvé úpravě bude poznámka bez podpisu.';
      warn.classList.toggle('hidden', !f);
    };
    paintWarn();
    const area = /** @type {HTMLTextAreaElement} */ (h('textarea', {
      className: 'note-area', rows: 2, value: o.n || '', 'aria-label': label, placeholder: 'Poznámka…', spellcheck: 'true',
      dataset: { focus: 'note:' + key },
      oninput: () => {
        noteMine.add(key);
        if (!act(noteOp(key, area.value, signState.sign), { merge: 'note:' + key, render: false })) return;
        paintWarn();
        LC.dom.autosize([area]);
      },
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeNote(true);
        }
      },
    }));
    const sign = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', className: 'note-sign', value: signState.sign, size: 4, placeholder: 'např. TK',
      'aria-label': 'Tvoje iniciály (poznámky a hlasy)', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters',
      dataset: { focus: 'sign:' + key },
      oninput: () => {
        const clean = U.cleanSign(sign.value);
        if (sign.value !== clean) sign.value = clean;
        signState = { sign: clean, set: true };
        store.writeSign(clean);
        tip.classList.add('hidden');
        // Nový podpis dostane jen poznámka, kterou jsem v tomto otevření psal(a) (UX 8.1): otevřenou
        // cizí poznámku změna Podpisu bez změny textu nepřepodepíše (ani při shodných iniciálách).
        const cur = noteOwner(song(), key);
        if (cur && cur.n && noteMine.has(key)) act(noteOp(key, cur.n, clean), { merge: 'sign:' + key, render: false });
        paintWarn();
      },
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          closeNote(true);
        }
      },
    }));
    const tip = h('p', { className: 'hint note-tip' + (!signState.set && !signState.sign ? '' : ' hidden'), text: SIGN_TIP });
    return h('div', {
      className: 'note-editor', dataset: { noteEditor: key },
      onfocusout: (/** @type {FocusEvent} */ e) => {
        if (rendering) return;
        const to = /** @type {Node | null} */ (e.relatedTarget);
        const box = /** @type {HTMLElement} */ (e.currentTarget);
        if (to && box.contains(to)) return;
        // Bez překreslení (klik, kvůli kterému fokus odešel, by se ztratil); editor zůstane otevřený.
        setTimeout(() => {
          if (noteEdit === key && !box.contains(document.activeElement)) noteLeft(key);
        }, 0);
      },
    }, [
      warn,
      area,
      h('div', { className: 'note-sign-row' }, [
        h('label', { className: 'note-sign-label' }, [document.createTextNode('Podpis: '), sign]),
        h('span', { className: 'muted', text: 'nepovinné' }),
        h('button', { type: 'button', className: 'note-done', text: 'Hotovo', onclick: () => closeNote(true) }),
      ]),
      tip,
    ]);
  }

  /** Otevře editor poznámky a dá do něj kurzor. @param {string} key */
  function openNote(key) {
    if (noteEdit === key) return;
    noteEdit = key;
    history.seal();
    render();
    focusKey('note:' + key);
    const area = document.querySelector('[data-focus="note:' + key + '"]');
    if (area && isNarrow()) area.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Fokus opustil editor poznámky: konec slučování kroků Zpět, 💬 u řádku podle poznámek.
   * Uložená poznámka bez podpisu (prázdné pole Podpis) = tip už se neukáže (UX 8.1).
   * @param {string} key
   */
  function noteLeft(key) {
    history.seal();
    const s = song();
    const cur = noteOwner(s, key);
    if (!signState.set && cur && cur.n && noteMine.has(key)) {
      signState = { sign: signState.sign, set: true };
      store.writeSign(signState.sign);
    }
    if (key.startsWith('v:')) {
      const lid = M.lineOfVariant(s).get(key.slice(2));
      const mark = lid ? $('editor').querySelector('[data-line="' + lid + '"] .note-mark') : null;
      if (lid && mark) {
        const has = s.r[lid].v.some((v) => !!s.a[v].n);
        mark.textContent = has ? '💬' : '';
        mark.setAttribute('title', has ? 'Řádek má poznámku' : '');
      }
    }
  }

  /**
   * Zavře editor poznámky (Esc, Hotovo).
   * @param {boolean} refocus fokus zpět na poznámku
   */
  function closeNote(refocus) {
    const key = noteEdit;
    if (!key) return;
    noteLeft(key);
    noteEdit = null;
    render();
    if (!refocus) return;
    const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="note-show:' + key + '"], [data-focus="note-add:' + key + '"]'));
    if (el) el.focus({ preventScroll: true });
  }

  /** @param {HTMLElement} root */
  function autosizeNotes(root) {
    LC.dom.autosize(root.querySelectorAll('textarea.note-area'));
  }

  /** Panel Píseň s vzkazem (tlačítko 💬 v hlavičce, lišta vzkazu [Zobrazit]); bez vzkazu rovnou editor. */
  function openSongPanel() {
    if (view() !== 'e') setView('e');
    helpOpen = false;
    openCombo = null;
    songPanel = true;
    if (isNarrow()) sheetOpen = true;
    if (!song().n) {
      // Editor prázdného vzkazu může zůstat otevřený z dřívějška – openNote by pak panel nepřekreslil.
      if (noteEdit === 's') {
        render();
        focusKey('note:s');
      } else openNote('s');
      return;
    }
    render();
    const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="note-show:s"]'));
    if (el) el.focus({ preventScroll: true });
  }

  // ---------- Oblíbené (UX 6) ----------

  /** Přepínač „Jen řádky s ♥“: pohodlí jen pro tuto kartu (sessionStorage), do odkazu nepatří. */
  const FAV_ONLY_KEY = 'lyricon:fav-only';
  let favOnly = false;
  try {
    favOnly = globalThis.sessionStorage.getItem(FAV_ONLY_KEY) === '1';
  } catch {
    /* bez sessionStorage: přepínač jen do reloadu */
  }
  /** Řadit Oblíbené „V písni“ (výchozí) / „Podle hlasů“ (`v`), UX hlasování 4.6 A: jen tato karta, do odkazu nepatří. */
  const FAV_SORT_KEY = 'lyricon:fav-sort';
  let favByVotes = false;
  try {
    favByVotes = globalThis.sessionStorage.getItem(FAV_SORT_KEY) === 'v';
  } catch {
    /* bez sessionStorage: volba jen do reloadu */
  }
  /** Rozhodnuté řádky, u kterých jsou v Oblíbených rozbalené ostatní oblíbené varianty. */
  const favOthersOpen = new Set();

  /** Segment Řadit: V písni | Podle hlasů. */
  function favSortSwitch() {
    const pick = (/** @type {boolean} */ on) => {
      favByVotes = on;
      try {
        globalThis.sessionStorage.setItem(FAV_SORT_KEY, on ? 'v' : 's');
      } catch {
        /* nevadí */
      }
      render();
    };
    return h('div', { className: 'fav-sort segment', role: 'group', 'aria-label': 'Řadit' }, [
      h('button', { type: 'button', text: 'V písni', 'aria-pressed': String(!favByVotes), dataset: { focus: 'fav-sort:s' }, onclick: () => pick(false) }),
      h('button', { type: 'button', text: 'Podle hlasů', 'aria-pressed': String(favByVotes), dataset: { focus: 'fav-sort:v' }, onclick: () => pick(true) }),
    ]);
  }

  /**
   * Pohled Oblíbené: celá píseň v pořadí; u řádku používané znění velkým písmem, pod ním ostatní
   * oblíbené varianty menším písmem s Používat; oblíbené kombinace jako celá skupina s Použít.
   * Psát se tu nedá, klik na text přepne do Psaní na ten řádek.
   * @param {Song} s
   */
  function renderFavs(s) {
    const fav = M.favorites(s);
    const head = h('div', { className: 'favs-head' }, [
      h('h1', { className: 'favs-title' }, [h('span', { className: 'favs-label', text: 'Oblíbené' }), document.createTextNode(' · ' + T.songTitle(s))]),
      fav.empty ? null : favSortSwitch(),
      fav.empty || favByVotes ? null : h('label', { className: 'fav-only' }, [
        h('input', {
          type: 'checkbox', role: 'switch', checked: favOnly, dataset: { focus: 'fav-only' },
          onchange: (/** @type {Event} */ e) => {
            favOnly = /** @type {HTMLInputElement} */ (e.target).checked;
            try {
              globalThis.sessionStorage.setItem(FAV_ONLY_KEY, favOnly ? '1' : '0');
            } catch {
              /* nevadí */
            }
            render();
          },
        }),
        document.createTextNode(' Jen řádky s ♥'),
      ]),
    ]);
    if (fav.empty) {
      $('favs').replaceChildren(head, h('p', { className: 'favs-empty', text: 'Zatím nemáš nic oblíbeného. V Psaní označ srdíčkem ♡ varianty nebo kombinace, které se ti líbí.' }));
      return;
    }
    if (favByVotes) {
      $('favs').replaceChildren(head, renderFavVotes(s));
      return;
    }
    const combos = new Map(M.combos(s).map((c) => [c.i, c]));
    $('favs').replaceChildren(head, ...fav.parts.flatMap((fp) => {
      const part = /** @type {Part} */ (s.p.find((p) => p.i === fp.part));
      const items = fp.items.flatMap((it) => {
        if ('combo' in it) {
          const c = combos.get(it.combo);
          return c ? [renderFavCombo(s, c)] : [];
        }
        if (favOnly && !it.fav) return [];
        return [renderFavLine(s, part, it)];
      });
      if (!items.length) return [];
      return [h('section', { className: 'fav-part', dataset: { part: part.i } }, [
        part.t.trim() ? h('h2', { text: part.t }) : null,
        ...items,
      ])];
    }));
  }

  /**
   * Řádek v Oblíbených. Bez srdíček jen ztlumený text (souvislost písně).
   * @param {Song} s @param {Part} part @param {{ line: string, main: string, others: string[], fav: boolean }} it
   */
  function renderFavLine(s, part, it) {
    const line = s.r[it.line];
    const n = line.v.length;
    const k = part.r.indexOf(it.line) + 1;
    const main = s.a[it.main];
    const where = part.t + ', řádek ' + k;
    // Rozhodnutý řádek: „✓ rozhodnuto“, ostatní oblíbené varianty za tlačítkem „+N…“ (UX hlasování 4.6).
    const decided = !!line.d;
    const othersShown = !decided || favOthersOpen.has(it.line);
    return h('div', { className: 'fav-line' + (it.fav ? '' : ' dim'), dataset: { favLine: it.line } }, [
      h('div', { className: 'fav-row' }, [
        h('button', {
          type: 'button', className: 'fav-main' + (main.x.trim() ? '' : ' empty'),
          title: 'Upravit v Psaní', 'aria-label': where + ': ' + (main.x.trim() ? readText(s, main.x) : 'prázdný řádek') + ' – upravit v Psaní',
          dataset: { focus: 'fav-main:' + it.line },
          onclick: () => setView('e', it.line),
        }, main.x.trim() ? chordNodes(s, it.main, it.line) || readNodes(s, main.x) : chordNodes(s, it.main, it.line, '(prázdný řádek)') || [document.createTextNode('(prázdný řádek)')]),
        it.fav ? votesButton(main, { variant: it.main }) : null,
        it.fav ? favHeart(s, it.main, it.line, 'používané varianty, ' + where) : null,
        // Místo pro ● drží srdíčka hlavní a ostatních variant pod sebou (šířka jako Používat).
        // Na telefonu zůstane jen slovo „používám“, tečka je jen ozdoba.
        it.fav && decided ? h('span', { className: 'fav-used decided', title: 'Rozhodnuto' }, [LC.dom.icon('check'), h('span', { className: 'word', text: 'rozhodnuto' })])
          : it.fav ? h('span', n > 1 ? { className: 'fav-used', title: 'Používám' } : { className: 'fav-used', 'aria-hidden': 'true' },
            n > 1 ? [h('span', { className: 'dot', text: '●', 'aria-hidden': 'true' }), h('span', { className: 'word', text: 'používám' })] : []) : null,
      ]),
      it.others.length && !othersShown ? h('button', {
        type: 'button', className: 'fav-more', 'aria-expanded': 'false', dataset: { focus: 'fav-more:' + it.line },
        text: '+' + it.others.length + ' ' + (it.others.length === 1 ? 'další varianta s ♥' : it.others.length <= 4 ? 'další varianty s ♥' : 'dalších variant s ♥'),
        onclick: () => {
          favOthersOpen.add(it.line);
          render();
        },
      }) : null,
      it.others.length && othersShown ? h('ul', { className: 'fav-others', 'aria-label': 'Další oblíbené varianty, ' + where }, it.others.map((vid) => {
        const v = s.a[vid];
        return h('li', { className: 'fav-alt', dataset: { variant: vid } }, [
          h('span', { className: 'fav-alt-text' + (v.x.trim() ? '' : ' empty') }, v.x.trim() ? chordNodes(s, vid, it.line) || readNodes(s, v.x) : chordNodes(s, vid, it.line, '(prázdná)') || [document.createTextNode('(prázdná)')]),
          votesButton(v, { variant: vid }),
          favHeart(s, vid, it.line, 'varianty ' + (line.v.indexOf(vid) + 1) + ', ' + where),
          decided ? null : h('button', {
            type: 'button', className: 'fav-use', text: 'Používat', dataset: { focus: 'fav-use:' + vid },
            title: 'Udělat z této varianty používanou (hlavní)', 'aria-label': 'Používat variantu ' + (line.v.indexOf(vid) + 1) + ', ' + where,
            onclick: () => {
              if (!act({ type: 'setMain', line: it.line, variant: vid })) return;
              const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="fav-main:' + it.line + '"]'));
              if (el) el.focus({ preventScroll: true });
            },
          }),
        ]);
      })) : null,
    ]);
  }

  /**
   * Po odebrání ♥ v Oblíbených (prvek mohl z pohledu zmizet): fokus na text řádku `lid`, nebo
   * nejbližšího dalšího vykresleného řádku, jinak na Vrátit v liště – ne na body.
   * @param {string} lid
   */
  function focusFavFrom(lid) {
    const order = M.lineOrder(song());
    const from = Math.max(0, order.indexOf(lid));
    for (const l of order.slice(from)) {
      const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="fav-main:' + l + '"]'));
      if (el) return el.focus({ preventScroll: true });
    }
    const undoBtn = /** @type {HTMLElement | null} */ ($('toast').querySelector('button'));
    if (undoBtn) undoBtn.focus({ preventScroll: true });
  }

  /**
   * Srdíčko varianty v Oblíbených; odebrání nabídne Vrátit (položka z pohledu zmizí).
   * @param {Song} s @param {string} vid @param {string} lid řádek varianty @param {string} what
   */
  function favHeart(s, vid, lid, what) {
    return heartButton(s.a[vid], { variant: vid }, 'Líbí se mi, ' + what, {
      focus: 'fav-heart:' + vid,
      // Srdíčko zmizelo (můj byl poslední hlas): položka může z pohledu zmizet → Vrátit a fokus dál.
      gone: () => {
        undoToast('Srdíčko odebráno.');
        focusFavFrom(lid);
      },
    });
  }

  /**
   * Oblíbené podle hlasů (UX hlasování 4.6 A): jeden seznam variant a kombinací se srdíčkem od
   * nejvíc hlasů; počet, text, „část · řádek · hlasy“, Používat / používám / ✓ rozhodnuto / Použít, ♥.
   * @param {Song} s
   */
  function renderFavVotes(s) {
    const parts = M.partOfLine(s);
    const where = (/** @type {string} */ lid) => {
      const part = /** @type {Part} */ (s.p.find((p) => p.i === parts.get(lid)));
      return { part, k: part.r.indexOf(lid) + 1 };
    };
    const names = (/** @type {{ h?: number, hb?: string[] }} */ o) => {
      const v = T.voteView(o, me());
      return v.names.flatMap((x, i) => [...(i ? [document.createTextNode(', ')] : []), x === 'ty' ? h('strong', { text: 'ty' }) : document.createTextNode(x)]);
    };
    return h('ol', { className: 'fav-votes', 'aria-label': 'Oblíbené podle hlasů' }, M.byVotes(s).map((it) => {
      if ('combo' in it) {
        const c = /** @type {Combo} */ (M.combos(s).find((x) => x.i === it.combo));
        const first = M.comboLines(s, c)[0];
        const active = M.isComboActive(s, c);
        const name = T.comboName(c);
        return h('li', { className: 'fav-vote', dataset: { combo: c.i } }, [
          h('span', { className: 'fav-n', text: String(it.votes), 'aria-label': T.count(it.votes, ['hlas', 'hlasy', 'hlasů']) }),
          h('div', { className: 'fav-vote-body' }, [
            h('button', { type: 'button', className: 'fav-vote-text', title: 'Otevřít kombinaci v Psaní', onclick: () => setView('e', first) }, [
              h('strong', { text: name }), document.createTextNode(' (kombinace, ' + T.lines(Object.keys(c.m).length) + ')'),
            ]),
            h('span', { className: 'fav-vote-sub' }, [document.createTextNode(where(first).part.t + ' · '), ...names(c)]),
          ]),
          active ? h('span', { className: 'fav-used', text: 'použito' }) : h('button', {
            type: 'button', className: 'fav-use', text: 'Použít', 'aria-label': 'Použít kombinaci ' + name, dataset: { focus: 'fav-apply:' + c.i },
            onclick: () => applyCombo(c.i),
          }),
          heartButton(c, { combo: c.i }, 'Líbí se mi (kombinace ' + name + ')', { focus: 'fav-combo-heart:' + c.i, gone: () => undoToast('Kombinace „' + name + '“ odebrána z oblíbených.') }),
        ]);
      }
      const line = s.r[it.line];
      const v = s.a[it.variant];
      const w = where(it.line);
      const isMain = line.m === it.variant;
      const n = line.v.length;
      return h('li', { className: 'fav-vote', dataset: { variant: it.variant } }, [
        h('span', { className: 'fav-n', text: String(it.votes), 'aria-label': T.count(it.votes, ['hlas', 'hlasy', 'hlasů']) }),
        h('div', { className: 'fav-vote-body' }, [
          h('button', {
            type: 'button', className: 'fav-vote-text' + (v.x.trim() ? '' : ' empty'), title: 'Upravit v Psaní', onclick: () => setView('e', it.line),
          }, v.x.trim() ? chordNodes(s, it.variant, it.line) || readNodes(s, v.x) : chordNodes(s, it.variant, it.line, '(prázdná)') || [document.createTextNode('(prázdná)')]),
          h('span', { className: 'fav-vote-sub' }, [document.createTextNode(w.part.t + ' · řádek ' + w.k + ' · '), ...names(v)]),
        ]),
        line.d
          ? (isMain ? h('span', { className: 'fav-used decided' }, [LC.dom.icon('check'), h('span', { className: 'word', text: 'rozhodnuto' })]) : h('span', { className: 'fav-used' }))
          : isMain ? h('span', n > 1 ? { className: 'fav-used', text: 'používám' } : { className: 'fav-used' })
            : h('button', {
              type: 'button', className: 'fav-use', text: 'Používat', dataset: { focus: 'fav-use:' + it.variant },
              'aria-label': 'Používat variantu ' + (line.v.indexOf(it.variant) + 1) + ', ' + w.part.t + ', řádek ' + w.k,
              onclick: () => act({ type: 'setMain', line: it.line, variant: it.variant }),
            }),
        favHeart(s, it.variant, it.line, 'varianty ' + (line.v.indexOf(it.variant) + 1) + ', ' + w.part.t + ', řádek ' + w.k),
      ]);
    }));
  }

  /**
   * Oblíbená kombinace v Oblíbených: celá skupina řádků (znění z kombinace), Použít / ✓ Použito, ♥.
   * @param {Song} s @param {Combo} c
   */
  function renderFavCombo(s, c) {
    const active = M.isComboActive(s, c);
    const name = T.comboName(c);
    return h('div', { className: 'fav-combo combo-card' + (active ? ' active' : ''), dataset: { combo: c.i }, role: 'group', 'aria-label': 'Kombinace ' + name }, [
      h('div', { className: 'combo-head' }, [
        h('span', { className: 'fav-combo-name', text: name }),
        votesButton(c, { combo: c.i }),
        heartButton(c, { combo: c.i }, 'Líbí se mi (kombinace ' + name + ')', {
          focus: 'fav-combo-heart:' + c.i,
          gone: () => {
            undoToast('Kombinace „' + name + '“ odebrána z oblíbených.');
            // Karta stála v místě prvního řádku kombinace; řádky písně pokračují od něj.
            focusFavFrom(M.comboLines(song(), c)[0] || '');
          },
        }),
        active
          ? h('span', { className: 'used', text: '✓ Použito' })
          : h('button', {
            type: 'button', className: 'primary apply', text: 'Použít', dataset: { focus: 'fav-apply:' + c.i },
            title: 'Nastavit používané varianty všech řádků kombinace', 'aria-label': 'Použít kombinaci ' + name,
            onclick: () => {
              applyCombo(c.i);
              const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-focus="fav-combo-heart:' + c.i + '"]'));
              if (el) el.focus({ preventScroll: true });
            },
          }),
      ]),
      h('ul', { className: 'fav-combo-rows' }, M.comboLines(s, c).map((lid) => {
        const vid = c.m[lid];
        const x = s.a[vid].x;
        const inUse = s.r[lid].m === vid;
        // Stav řádku i jinak než barvou (UX kap. 12): ○ a text pro čtečku.
        return h('li', { className: inUse ? 'in-use' : 'other', dataset: { comboLine: lid } }, [
          h('span', { className: 'row-mark', text: inUse ? '' : '○', 'aria-hidden': 'true' }),
          h('button', {
            type: 'button', className: 'fav-combo-text' + (x.trim() ? '' : ' empty'),
            title: inUse ? 'Upravit v Psaní' : 'Teď se používá jiné znění – upravit v Psaní',
            onclick: () => setView('e', lid),
          }, [...(x.trim() ? chordNodes(s, vid, lid) || [document.createTextNode(x)] : chordNodes(s, vid, lid, '(prázdný řádek)') || [document.createTextNode('(prázdný řádek)')]), inUse ? null : h('span', { className: 'sr-only', text: ' – teď se používá jiné znění' })]),
        ]);
      })),
      c.n ? noteView(c, false) : null,
      M.isComboFixed(s, c) ? h('p', { className: 'hint', text: FIXED_HINT }) : null,
    ]);
  }

  // ---------- štítky (UX štítků kap. 2–3, 7) ----------

  /**
   * Štítky knihovny (klíč → zobrazovaný tvar a počet písní) včetně neuložených změn otevřené písně.
   * @returns {Map<string, { tag: string, songs: number }>}
   */
  function libTags() {
    return LC.tags.library(libSongs());
  }

  /** Oznámení pro čtečku (aria-live) bez lišty. @param {string} text */
  function announce(text) {
    const el = $('live');
    el.textContent = '';
    setTimeout(() => (el.textContent = text), 50);
  }

  /** Řádek štítků nad první částí v Psaní (UX 2). @param {Song} s */
  function renderTags(s) {
    const lib = libTags();
    const tags = LC.tags.of(s);
    const full = tags.length >= LC.tags.MAX_TAGS;
    if (full) tagField = null;
    const list = h('ul', { className: 'tag-list', 'aria-label': 'Štítky písně' }, tags.map((t, i) => {
      const k = LC.tags.key(t);
      const shownTag = LC.tagui.display(t, lib);
      return h('li', { className: 'tag-chip' + (aiTags.has(k) ? ' ai' : '') + (flashTag === k ? ' flash' : ''), dataset: { tag: k } }, [
        aiTags.has(k) ? h('span', { className: 'tag-ai', text: '✦', title: 'Přidala AI', 'aria-hidden': 'true' }) : null,
        h('span', { className: 'tag-text', text: shownTag }),
        // ✦ čtečka nepřečte (aria-label na span ignoruje): skrytý text.
        aiTags.has(k) ? h('span', { className: 'sr-only', text: ', přidala AI' }) : null,
        h('button', {
          type: 'button', className: 'tag-x', 'aria-label': 'Odebrat štítek ' + shownTag, title: 'Odebrat štítek',
          dataset: { focus: 'tagx:' + k }, onclick: () => removeTag(i),
        }, [LC.dom.icon('x')]),
      ]);
    }));
    /** @type {HTMLElement | null} */
    let tail;
    if (full) tail = h('span', { className: 'tag-max', text: 'Max. ' + LC.tags.MAX_TAGS + ' štítků' });
    else if (tagField) tail = tagCombo(s, lib);
    else {
      tail = h('button', {
        type: 'button', className: 'tag-add', dataset: { focus: 'tags:add' },
        onclick: () => {
          tagField = { text: '', active: -1 };
          render();
          focusKey('tags:input');
        },
      }, [LC.dom.icon('plus'), h('span', { text: 'Štítek' })]);
    }
    return h('div', {
      className: 'tags-row',
      onfocusout: (/** @type {FocusEvent} */ e) => {
        if (rendering || !tagField) return;
        const row = /** @type {HTMLElement} */ (e.currentTarget);
        const to = /** @type {Node | null} */ (e.relatedTarget);
        if (to && row.contains(to)) return;
        // Klik mimo (i jinam v editoru): pole se zavře, rozepsaný text se zahodí (UX 2.1).
        setTimeout(() => {
          if (!tagField || row.contains(document.activeElement)) return;
          tagField = null;
          if (document.contains(row)) row.replaceWith(renderTags(song()));
        }, 0);
      },
    }, [list, tail]);
  }

  /**
   * Pole s našeptávačem (combobox, UX 3 a 7). Psaní překresluje jen návrhy, ne celý editor.
   * @param {Song} s @param {Map<string, { tag: string, songs: number }>} lib
   */
  function tagCombo(s, lib) {
    const field = /** @type {{ text: string, active: number }} */ (tagField);
    const input = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', className: 'tag-input', id: 'tag-input', value: field.text, role: 'combobox',
      'aria-label': 'Přidat štítek', 'aria-autocomplete': 'list', 'aria-controls': 'tag-options', 'aria-expanded': 'false',
      autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done', dataset: { focus: 'tags:input' },
    }));
    const listbox = h('ul', { className: 'tag-options hidden', id: 'tag-options', role: 'listbox', 'aria-label': 'Návrhy štítků' });
    const count = h('span', { className: 'tag-count' });
    /** @type {{ tag: string, create: boolean }[]} */
    let options = [];
    const paint = () => {
      const r = LC.tagui.suggest(lib, LC.tags.of(song()), field.text);
      options = r.items.map((x) => ({ tag: x.tag, create: false }));
      if (r.create) options.push({ tag: r.create, create: true });
      // Při psaní je zvýrazněný první návrh (klik, dvě tři písmena a Enter, UX 0); bez textu nic.
      if (field.active >= options.length) field.active = options.length - 1;
      listbox.replaceChildren(...options.map((o, i) => {
        const x = r.items[i];
        return h('li', {
          id: 'tag-opt-' + i, role: 'option', className: 'tag-option' + (o.create ? ' create' : ''), 'aria-selected': String(i === field.active),
          onmousedown: (/** @type {Event} */ e) => e.preventDefault(),
          onclick: () => commitTag(o.tag),
        }, o.create
          ? [h('span', { text: 'Vytvořit „' + o.tag + '“' })]
          : [h('span', { className: 'tag-option-name', text: o.tag }), h('span', { className: 'tag-option-n', text: String(x.songs), 'aria-hidden': 'true' }),
            h('span', { className: 'sr-only', text: ', ' + T.count(x.songs, ['píseň', 'písně', 'písní']) })]);
      }));
      const open = options.length > 0;
      listbox.classList.toggle('hidden', !open);
      input.setAttribute('aria-expanded', String(open));
      if (field.active >= 0 && open) input.setAttribute('aria-activedescendant', 'tag-opt-' + field.active);
      else input.removeAttribute('aria-activedescendant');
      count.textContent = LC.tagui.counter(field.text);
      const act = listbox.querySelector('[aria-selected="true"]');
      if (act) /** @type {HTMLElement} */ (act).scrollIntoView({ block: 'nearest' });
    };
    input.addEventListener('input', () => {
      let v = input.value;
      // Čárka a nový řádek štítek potvrdí (UX 1, 3); vložený text s čárkami = víc štítků.
      if (/[,\n\r]/.test(v)) {
        const pieces = v.split(/[,\n\r]/);
        v = /** @type {string} */ (pieces.pop());
        for (const p of pieces) if (LC.tags.clean(p)) commitTag(p, true);
        if (!tagField) return;
      }
      const t = LC.tagui.fieldText(v);
      if (t !== input.value) {
        const pos = Math.min(input.selectionStart || t.length, t.length);
        input.value = t;
        input.setSelectionRange(pos, pos);
      }
      field.text = t;
      field.active = LC.tags.clean(t) ? 0 : -1;
      paint();
    });
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!options.length) return;
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        field.active = field.active < 0 ? (d > 0 ? 0 : options.length - 1) : (field.active + d + options.length) % options.length;
        paint();
      } else if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const o = options[field.active];
        if (o) commitTag(o.tag);
        else if (LC.tags.clean(field.text)) commitTag(field.text);
        else closeTagField(true);
      } else if (e.key === 'Tab' && !e.shiftKey) {
        // Tab přijme zvýrazněný návrh do pole (nepotvrdí, UX 3).
        const o = options[field.active];
        if (o && !o.create && o.tag !== field.text) {
          e.preventDefault();
          input.value = field.text = o.tag;
          paint();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeTagField(true);
      }
    });
    input.addEventListener('focus', () => {
      if (isNarrow()) setTimeout(() => listbox.parentElement && /** @type {HTMLElement} */ (listbox.parentElement).scrollIntoView({ block: 'start' }), 300);
    });
    paint();
    return h('div', { className: 'tag-combo' }, [input, count, listbox]);
  }

  /** Zavře pole (Esc, prázdný Enter); fokus zpět na + Štítek. @param {boolean} refocus */
  function closeTagField(refocus) {
    tagField = null;
    render();
    if (refocus) focusKey('tags:add');
  }

  /**
   * Přidá štítek z pole nebo návrhu (sjednocený s knihovnou, UX 1.1). Pole zůstane otevřené pro další.
   * @param {string} text @param {boolean} [quiet] bez překreslení pole (víc štítků z vloženého textu)
   */
  function commitTag(text, quiet) {
    const s = song();
    const tags = LC.tags.of(s);
    const t = LC.tagui.unify(text, libTags());
    if (!t) return;
    const k = LC.tags.key(t);
    if (tagField) {
      tagField.text = '';
      tagField.active = -1;
    }
    if (tags.some((x) => LC.tags.key(x) === k)) {
      // Už ho má: nepřidat podruhé, čip na 1 s zabliká (UX 3).
      flashTag = k;
      if (!quiet) {
        render();
        focusKey('tags:input');
      }
      setTimeout(() => {
        if (flashTag !== k) return;
        flashTag = null;
        const el = $('editor').querySelector('.tag-chip.flash');
        if (el) el.classList.remove('flash');
      }, 1000);
      return;
    }
    if (tags.length >= LC.tags.MAX_TAGS) return;
    act({ type: 'setTags', tags: tags.concat(t) }, { render: false });
    if (LC.tags.of(song()).length >= LC.tags.MAX_TAGS) tagField = null;
    render();
    focusKey(tagField ? 'tags:input' : 'tags:add');
    announce('Štítek ' + t + ' přidán.');
  }

  /** Odebere štítek (bez potvrzení, lišta s Vrátit, UX 2.1); fokus na další čip, u posledního na + Štítek. @param {number} i */
  function removeTag(i) {
    const tags = LC.tags.of(song());
    const t = tags[i];
    if (t === undefined) return;
    const shownTag = LC.tagui.display(t, libTags());
    aiTags.delete(LC.tags.key(t));
    act({ type: 'setTags', tags: tags.filter((_, j) => j !== i) });
    undoToast('Štítek „' + shownTag + '“ odebrán.');
    const next = LC.tags.of(song())[i];
    if (next !== undefined) focusKey('tagx:' + LC.tags.key(next));
    else focusKey('tags:add');
  }

  // ---------- knihovna ----------

  /** Podpis zobrazeného obsahu knihovny: stejný = nepřekreslovat (klik by se ztratil). */
  let librarySig = '';

  function renderLibrary() {
    if (renaming) return;
    const cur = song();
    const lib = libTags();
    // Filtr podle štítků (UX štítků 4.2): seznam z knihovny, otevřená píseň v něm vždy.
    // Výběr se tu jen čte: štítek, který v knihovně na chvíli chybí, po návratu filtruje dál.
    const filt = tagFilter.view(library.map((x) => (x.id === cur.id ? { ...x, g: LC.tags.of(cur) } : x)), lib);
    if (!lib.size) tagFilter.open = false;
    const items = library.filter((x) => !filt.active || filt.hits.has(x.id) || x.id === cur.id);
    const foot = cloud && cloud.footer();
    const loadingLib = cloud ? cloud.loading() : null;
    const sig = JSON.stringify([cur.id, cur.t, Math.floor(cur.u / 60000), LC.tags.of(cur), library, tagFilter, foot, loadingLib, cloud && cloud.syncing, ai.sig(), [...aiSongs]]);
    if (sig === librarySig && $('library').firstChild) return;
    librarySig = sig;
    // Fokus v knihovně přežije překreslení (uložení, synchronizace, AI): každé tlačítko má stálý klíč data-lfocus.
    const fa = /** @type {HTMLElement | null} */ (document.activeElement);
    const keep = fa && $('library').contains(fa) && fa.dataset.lfocus ? fa.dataset.lfocus : null;
    // Otevřené menu (⋯, Nová píseň) zůstane otevřené u nového tlačítka, nebo se zavře, když tlačítko zmizí.
    const ma = LC.dom.menuAnchor();
    const menuKey = ma && $('library').contains(ma) && ma.dataset.lfocus ? ma.dataset.lfocus : null;
    // Píseň, která zmizí (smazaná tady, od AI nebo synchronizací): fokus na sousední, jinak na Novou píseň.
    const near = libNeighbors(keep || menuKey);
    $('library').replaceChildren(
      h('div', { className: 'lib-head' }, [
        h('h2', { text: 'Knihovna' }),
        h('button', { type: 'button', className: 'icon lib-close', 'aria-label': 'Zavřít knihovnu', dataset: { lfocus: 'lib-close' }, onclick: () => setLibrary(false) }, [LC.dom.icon('x')]),
      ]),
      h('button', {
        type: 'button', className: 'new-song', 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { lfocus: 'new-song' },
        onclick: (/** @type {Event} */ e) => LC.dom.openMenu(/** @type {HTMLElement} */ (e.currentTarget), [
          { label: 'Prázdná', run: () => void newSong() },
          { label: 'Vložit text…', run: () => pasteDialog() },
          { label: 'Ukázková píseň', run: () => void openDemo() },
        ], 'Nová píseň'),
      }, [LC.dom.icon('plus'), h('span', { text: 'Nová píseň' }), LC.dom.icon('down', 'chev')]),
      h('button', { type: 'button', className: 'import-song', dataset: { lfocus: 'import-song' }, onclick: () => importDialog() }, [LC.dom.icon('download'), h('span', { text: 'Vložit odkaz nebo soubor' })]),
      ...(lib.size ? [renderTagFilter(filt)] : []),
      ...(filt.active && !filt.hits.size ? [h('div', { className: 'filter-empty' }, [
        h('p', { className: 'muted', text: 'Žádná píseň nemá všechny vybrané štítky.' }),
        h('button', { type: 'button', className: 'filter-clear', text: 'Zrušit filtr', dataset: { lfocus: 'filter-clear' }, onclick: () => setFilter(() => tagFilter.clear()) }),
      ])] : []),
      ...(items.length
        ? [h('ul', { className: 'songs' }, items.map((x) => {
          const isCur = x.id === cur.id;
          const t = isCur ? T.songTitle(cur) : x.t.trim() || 'Bez názvu';
          const date = T.libraryDate(isCur ? cur.u : x.u);
          const tags = (isCur ? LC.tags.of(cur) : x.g).map((g) => LC.tagui.display(g, lib));
          const outside = filt.active && !filt.hits.has(x.id);
          // Kopie ze zálohy: přípona jako štítek pod názvem, celý název v popisku.
          const bk = LC.backup.splitTitle(t);
          return h('li', { className: 'song' + (isCur ? ' current' : ''), dataset: { song: x.id } }, [
            h('button', {
              type: 'button', className: 'song-open', 'aria-current': isCur ? 'true' : false, dataset: { lfocus: 'open:' + x.id },
              // Čtečka: „Noční vlak, upraveno dnes 14:02, štítky Dejavu, rozepsáno“ (UX štítků 7). Kopie ze
              // zálohy vždy, s názvem bez přípony, ať se datum nečte dvakrát.
              'aria-label': tags.length || outside || bk ? (bk ? bk.base : t) + ', upraveno ' + date + (aiSongs.has(x.id) ? ', AI' : '') + (x.f ? ', z odkazu' : '') +
                (bk ? ', ' + bk.label : '') + (tags.length ? ', štítky ' + tags.join(', ') : '') + (outside ? ', mimo filtr' : '') : false,
              onclick: () => void switchTo(x.id),
            }, [
              h('span', { className: 'song-title', text: bk ? bk.base : t, title: bk ? t : false }),
              h('span', { className: 'song-meta' + (bk ? ' has-backup' : '') }, [
                h('span', { className: 'song-date', text: date + (aiSongs.has(x.id) ? ' · AI' : '') }),
                x.f ? h('span', { className: 'tag', text: 'z odkazu' }) : null,
                bk ? h('span', { className: 'tag tag-backup', text: bk.label }) : null,
                outside ? h('span', { className: 'song-outside', text: 'mimo filtr' }) : null,
                tags.length ? h('span', { className: 'song-tags', text: '· ' + tags.join(' · '), title: tags.join(', ') }) : null,
              ]),
            ]),
            h('button', {
              type: 'button', className: 'song-menu icon', 'aria-label': 'Možnosti písně ' + t, 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { lfocus: 'menu:' + x.id },
              onclick: (/** @type {Event} */ e) => LC.dom.openMenu(/** @type {HTMLElement} */ (e.currentTarget), [
                { label: 'Přejmenovat', icon: 'rename', run: () => startRename(x.id) },
                { label: 'Duplikovat', icon: 'copy', run: () => void duplicateSong(x.id) },
                null,
                { label: 'Smazat', danger: true, run: () => void deleteSong(x.id) },
              ], 'Píseň ' + t),
            }, [LC.dom.icon('more')]),
          ]);
        }))]
        // Prázdná knihovna jen bez filtru: s filtrem stačí hláška filtru.
        : filt.active ? []
          // První stahování z GitHubu: písně teprve přijdou, ne prázdný stav s ukázkou.
          : loadingLib ? [h('div', { className: 'lib-empty lib-loading' }, [h('p', { className: 'muted', text: loadingLib })])]
          : [h('div', { className: 'lib-empty' }, [
          h('p', { className: 'muted', text: 'Tady budou tvoje písně.' }),
          h('button', { type: 'button', className: 'demo-song', text: 'Otevřít ukázkovou píseň', dataset: { lfocus: 'demo-song' }, onclick: () => void openDemo() }),
        ])]),
      h('div', { className: 'lib-foot' }, [
        h('button', { type: 'button', className: 'lib-storage' + (foot && foot.error ? ' error' : ''), title: 'Úložiště a záloha (Alt+U)', dataset: { lfocus: 'lib-storage' }, onclick: () => storageDialog() }, [
          LC.dom.icon(foot && foot.error ? 'warn' : foot && /✓/.test(foot.title + (foot.sub || '')) ? 'cloudok' : 'cloud', 'lib-storage-icon'),
          // Logo služby před jejím názvem, jen připojeno (UX ikon úložišť kap. 1 bod 8); stavová ikona vlevo zůstává.
          h('span', { className: 'lib-storage-title' }, [
            foot && cloud && cloud.kind() ? LC.dom.brandIcon(cloud.kind() === 'gdrive' ? 'drive' : 'github', 16) : null,
            document.createTextNode(iconless(foot ? foot.title : '☁ Úložiště a záloha')),
          ]),
          foot ? (foot.sub ? h('span', { className: 'lib-storage-sub', text: iconless(foot.sub) }) : null)
            : h('span', { className: 'lib-storage-sub', text: 'Písně jsou jen v tomto prohlížeči.' }),
        ]),
        // Synchronizovat teď (UX v1.0 2.1, 4.2); automatika přijde v kroku 4.
        foot && cloud ? h('button', {
          type: 'button', className: 'lib-sync', dataset: { lfocus: 'lib-sync' }, text: cloud.syncing ? 'Synchronizuji…' : 'Synchronizovat teď',
          // Během synchronizace zůstane fokusovatelné (aria-disabled, klik se ignoruje), fokus nikam neskáče.
          'aria-disabled': cloud.syncing ? 'true' : false,
          disabled: navigator.onLine === false || foot.authBad,
          title: navigator.onLine === false ? 'Jsi offline' : foot.authBad ? 'Nejdřív obnov přihlášení ' + ((cloud && cloud.names()) || LC.ghui.NAMES.github).dat + ' (☁ Úložiště a záloha)' : '',
          onclick: () => {
            if (!cloud.syncing) void cloud.syncNow();
          },
        }) : null,
        // Telefon pod 360 px: 💬 z hlavičky sem.
        h('button', { type: 'button', className: 'lib-song-note', dataset: { lfocus: 'lib-song-note' }, onclick: () => {
          closeLibraryIfOverlay();
          openSongPanel();
        } }, [LC.dom.icon('note'), h('span', { text: 'Vzkaz k písni' })]),
        // ✦ Připojit AI (UX MCP 2.1): jen počítač, na telefonu a dotyku skryté v CSS.
        libKey(ai.footer(), 'ai'),
        h('button', { type: 'button', className: 'lib-help', dataset: { lfocus: 'lib-help' }, onclick: () => helpDialog() }, [LC.dom.icon('help'), h('span', { text: 'Klávesové zkratky' })]),
      ]),
    );
    const byKey = (/** @type {string} */ k) => /** @type {HTMLButtonElement | null} */ ($('library').querySelector('[data-lfocus="' + CSS.escape(k) + '"]'));
    if (menuKey) {
      const a = byKey(menuKey);
      if (a) LC.dom.moveMenu(a, $('library'));
      else LC.dom.closeMenu();
    }
    // Fokus byl v zavřeném menu, jehož tlačítko zmizelo: po odebrání menu je na body.
    const want = keep || (menuKey && document.activeElement === document.body ? menuKey : null);
    if (want) {
      const alt = want.startsWith('chip:') || want === 'filter-clear' || want === 'filter-cancel' ? ['filter-toggle']
        // Zakázané tlačítko fokus nepřijme (offline, neplatné přihlášení).
        : want === 'lib-sync' ? ['lib-storage'] : near;
      const el = [want, ...alt].map(byKey).find((x) => x && !x.disabled);
      if (el) el.focus();
    }
  }

  /** Id písně, na jejímž tlačítku v knihovně je fokus nebo otevřená nabídka (jinak null). */
  function focusedLibSong() {
    const els = [document.activeElement, LC.dom.menuAnchor()];
    for (const el of els) {
      const k = el instanceof HTMLElement && $('library').contains(el) ? el.dataset.lfocus : null;
      const m = k && /^(open|menu):(.+)$/.exec(k);
      if (m) return m[2];
    }
    return null;
  }

  /**
   * Klíče data-lfocus sousedních písní (další, pak předchozí) a nakonec Nové písně – pro případ,
   * že píseň s fokusem po překreslení zmizí. Pro jiné klíče prázdné.
   * @param {string | null} key
   */
  function libNeighbors(key) {
    const kind = key && /^(open|menu):/.exec(key);
    if (!key || !kind) return [];
    const keys = [...$('library').querySelectorAll('[data-lfocus^="' + kind[0] + '"]')].map((e) => /** @type {HTMLElement} */ (e).dataset.lfocus || '');
    const i = keys.indexOf(key);
    return [...keys.slice(i + 1), ...keys.slice(0, Math.max(i, 0)).reverse(), 'new-song'];
  }

  /**
   * Filtr knihovny podle štítků (UX štítků 4.2): rozbalovací tlačítko, přepínací čipy s počtem písní,
   * které by zůstaly, a „3 z 14 písní [Zrušit]“, dokud je filtr zapnutý.
   * @param {ReturnType<typeof LC.tagui.filter>} filt
   */
  function renderTagFilter(filt) {
    const names = filt.chips.filter((c) => c.on).map((c) => c.tag);
    const label = filt.active ? 'Filtr: ' + names.join(', ') : 'Filtr podle štítků';
    return h('div', { className: 'tag-filter' + (tagFilter.open ? ' open' : '') }, [
      h('button', {
        type: 'button', className: 'filter-toggle' + (filt.active ? ' active' : ''), 'aria-expanded': String(tagFilter.open), 'aria-controls': 'filter-chips',
        dataset: { lfocus: 'filter-toggle' }, title: filt.active ? label : '',
        onclick: () => {
          tagFilter.open = !tagFilter.open;
          renderLibrary();
        },
      }, [filt.active ? null : LC.dom.icon('tag', 'filter-icon'), h('span', { className: 'filter-label', text: label }), h('span', { className: 'filter-arrow', 'aria-hidden': 'true' }, [LC.dom.icon(tagFilter.open ? 'up' : 'down')])]),
      tagFilter.open ? h('div', { className: 'filter-chips', id: 'filter-chips', role: 'group', 'aria-label': 'Štítky ve filtru' }, filt.chips.map((c) => {
        const off = !c.on && c.n === 0;
        return h('button', {
          type: 'button', className: 'filter-chip' + (c.on ? ' on' : ''), 'aria-pressed': String(c.on), 'aria-disabled': off ? 'true' : false,
          'aria-label': c.tag + ', ' + (c.on ? 'zobrazeno ' : 'zůstane ') + T.count(c.n, ['píseň', 'písně', 'písní']),
          title: c.tag, dataset: { lfocus: 'chip:' + c.key },
          onclick: () => {
            if (off) return;
            setFilter(() => tagFilter.toggle(filt, c.key));
          },
        }, [
          c.on ? h('span', { className: 'filter-check', 'aria-hidden': 'true' }, [LC.dom.icon('check')]) : null,
          h('span', { className: 'filter-name', text: LC.tagui.short(c.tag) }),
          h('span', { className: 'filter-n', text: ' ' + c.n, 'aria-hidden': 'true' }),
        ]);
      })) : null,
      filt.active ? h('p', { className: 'filter-count' }, [
        h('span', { text: filt.hits.size + ' z ' + T.count(library.length, ['písně', 'písní', 'písní']) }),
        h('button', { type: 'button', className: 'filter-cancel linklike', text: 'Zrušit', dataset: { lfocus: 'filter-cancel' }, onclick: () => setFilter(() => tagFilter.clear()) }),
      ]) : null,
    ]);
  }

  /** Změní výběr filtru (klik na čip, Zrušit) a oznámí výsledek čtečce (UX štítků 7). @param {() => void} change */
  function setFilter(change) {
    change();
    renderLibrary();
    if (!tagFilter.sel.length) announce('Filtr zrušen, zobrazeny všechny písně.');
    else {
      const n = $('library').querySelector('.filter-count span');
      if (n) announce('Zobrazeno ' + n.textContent + '.');
    }
  }

  /** Ukázková píseň (s variantami a kombinacemi) jako nová píseň v knihovně. */
  async function openDemo() {
    await newSong(LC.demo.create());
    void refreshLibrary();
  }

  /** Zkratky z UX 12 (na Macu ⌘ a ⌥). */
  const SHORTCUTS = [
    ['Enter / Backspace', 'nový řádek / spojit s předchozím'],
    ['Ctrl+Enter', 'přidat variantu řádku'],
    ['Alt+↑ / Alt+↓', 'přepnout používanou variantu'],
    ['Alt+L', 'můj hlas (líbí se mi) u používané varianty'],
    ['Alt+R', 'rýmy na slovo (rymovac.cz, nová karta)'],
    ['Alt+P', 'přepnout důraz na slabice (píseň s důraznými slabikami)'],
    ['Alt+Shift+P', 'ukázat / schovat důraz'],
    ['Alt+K', 'akord u kurzoru'],
    ['Alt+Shift+K', 'zobrazit / skrýt akordy (píseň s akordy)'],
    ['Alt+N', 'nápověda k důrazu a slabikám'],
    ['Shift+Alt+↑ / ↓', 'označit řádky pro kombinaci'],
    ['Ctrl+K', 'uložit kombinaci z označených řádků'],
    ['Ctrl+Z / Ctrl+Shift+Z', 'zpět / znovu'],
    ['Ctrl+Shift+S', 'Sdílet'],
    ['Ctrl+\\', 'knihovna'],
    ['Alt+U', 'úložiště a záloha'],
    ['Alt+1 / 2 / 3', 'Psaní / Oblíbené / Čtení'],
    ['Esc', 'zrušit označení, zavřít panel nebo dialog'],
    ['?', 'tahle nápověda (mimo psaní textu)'],
  ];

  /** Nápověda klávesových zkratek (UX 12): `?` v hlavičce nebo klávesa ?. */
  function helpDialog() {
    if (document.querySelector('dialog[open]')) return;
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const keys = (/** @type {string} */ k) => (mac ? k.replace(/Ctrl/g, '⌘').replace(/Alt/g, '⌥') : k);
    closeLibraryIfOverlay();
    LC.dom.dialog('Klávesové zkratky', [
      h('table', { className: 'shortcuts' }, [
        h('thead', {}, [h('tr', {}, [h('th', { scope: 'col', text: 'Zkratka' }), h('th', { scope: 'col', text: 'Akce' })])]),
        h('tbody', {}, SHORTCUTS.map(([k, what]) => h('tr', {}, [
          // Každá zkratka zvlášť a nezalomená; zalomit se smí jen mezi nimi (úzký telefon).
          h('td', {}, keys(k).split(' / ').flatMap((x, i) => [i ? document.createTextNode(' / ') : null, h('kbd', { text: x })])),
          h('td', { text: what }),
        ]))),
      ]),
      h('p', { className: 'hint', text: mac ? 'Na Windows a Linuxu Ctrl místo ⌘ a Alt místo ⌥.' : 'Na Macu ⌘ místo Ctrl a ⌥ místo Alt.' }),
      // Slib „nic neposíláme“ s jedinou výjimkou (UX Rýmy kap. 7).
      // Hraní (UX koncertu kap. 7): jeden řádek a věta o pedálu (tabulka zkratek se nemění).
      h('p', { className: 'hint help-play', text: 'Hraní: mezerník / PageDown = dál, Shift+mezerník / PageUp = zpět, N / P = další / předchozí píseň, + / − = písmo, Esc = konec' }),
      h('p', { className: 'hint help-pedal', text: 'Pedál: přepni ho do režimu šipek nebo PageUp/PageDown. Mediální klávesy stránka nezachytí.' }),
      h('p', { className: 'hint help-tags', text: 'Štítky: + Štítek nad textem písně v Psaní. Enter nebo čárka štítek přidá, ↑ ↓ vybere návrh, Tab ho převezme do pole, Esc pole zavře. V knihovně je filtr podle štítků (víc štítků = písně se všemi).' }),
      h('p', { className: 'hint help-privacy', text: 'Lyricon nic neposílá na žádný server (kromě úložiště, které si připojíš – GitHubu nebo Google Disku). Jediná výjimka: když klikneš na Rýmy, otevře se rymovac.cz s tím jedním slovem.' }),
    ], [{ label: 'Zavřít', primary: true }], { className: 'help-dialog' });
  }

  /**
   * Přehled knihovny z úložiště. Víc volání rychle po sobě (synchronizace, uložení, filtr) může doběhnout
   * v opačném pořadí: uplatní se jen nejnovější, starší výsledek se zahodí.
   */
  const refreshLibrary = LC.util.latestOnly(() => store.library(), (lib) => {
    library = lib.songs.map(({ song: s }) => ({ id: s.id, t: s.t, u: s.u, f: !!s.f, o: s.o, g: LC.tags.of(s) }));
    renderLibrary();
    if (setlistDlg) setlistDlg.paint();
    if (bookScreen) bookScreen.paint();
    if (stage) stage.libraryChanged();
  });

  /** Po uložení otevřené písně: přehled knihovny z paměti (bez dekódování). */
  function noteSaved() {
    const s = song();
    if (!dirty) return;
    const entry = { id: s.id, t: s.t, u: s.u, f: !!s.f, o: s.o, g: LC.tags.of(s) };
    const i = library.findIndex((x) => x.id === s.id);
    if (i >= 0) library[i] = entry;
    else library.push(entry);
    library.sort((a, b) => b.u - a.u);
    renderLibrary();
    if (stage) stage.libraryChanged();
  }

  /** @param {boolean} open */
  function setLibrary(open) {
    document.body.classList.toggle('lib-open', open);
    $('lib-toggle').setAttribute('aria-expanded', String(open));
    if (open && !matchMedia(WIDE).matches) {
      const first = /** @type {HTMLElement | null} */ ($('library').querySelector('.song.current .song-open, .new-song'));
      if (first) first.focus();
    }
  }

  function libraryOpen() {
    return document.body.classList.contains('lib-open');
  }

  /** Na úzkém okně se knihovna po výběru zavře. */
  function closeLibraryIfOverlay() {
    if (!matchMedia(WIDE).matches) setLibrary(false);
  }

  /** @param {Song} s @param {{ dirty?: boolean }} [opts] */
  function loadSong(s, opts = {}) {
    // Odchod z uložené písně: čekající úpravy hned do GitHubu (tech 3.2). Smazaná píseň ne – Vrátit
    // by jinak znamenal smazání a nové nahrání.
    const prev = history.present;
    if (cloud && prev.id !== s.id && store.urlOf(prev.id) !== null) cloud.flushPending();
    remoteChanged.clear();
    decidedOpen = null;
    panelShows = '';
    loaded++;
    leaving = false;
    history = LC.history.createHistory(s);
    openRec = readRec(s.id);
    dirty = opts.dirty !== false;
    fresh = null;
    undoable = null;
    sheetOpen = false;
    openCombo = null;
    markAnchor = null;
    noteEdit = null;
    noteMine = new Set();
    songPanel = false;
    aiLines = new Map();
    aiTags = new Set();
    tagField = null;
    flashTag = null;
    rhymeSel = null;
    pendingMerge = null;
    toast.hide();
    dropRoom();
  }

  /**
   * Otevře píseň z knihovny (pushState: Zpět v prohlížeči vrátí předchozí; po smazání otevřené
   * písně replaceState, aby se smazaná přes Zpět nevrátila jako „z odkazu“).
   * @param {string} id @param {{ replace?: boolean }} [opts]
   */
  async function switchTo(id, opts = {}) {
    if (song().id === id && dirty) {
      closeLibraryIfOverlay();
      return;
    }
    await store.flush();
    const url = store.urlOf(id);
    if (!url) return;
    let s;
    try {
      s = (await LC.codec.decode(url)).song;
    } catch (e) {
      errorDialog(errorOf(e));
      return;
    }
    const to = LC.codec.withFragment(location.href, LC.codec.extractFragment(url));
    // Úhozy během dekódování patří staré písni: uložit je hned (jen do úložiště), jinak by je
    // store.save nové písně zahodil.
    store.detach();
    if (opts.replace) globalThis.history.replaceState(null, '', to);
    else globalThis.history.pushState(null, '', to);
    // Vykreslit hned po loadSong, před prvním await (editor v DOM musí patřit song()).
    loadSong(s);
    notice('');
    closeLibraryIfOverlay();
    render();
    focusLine(firstLine(), 0);
    store.adopt(s.id, url);
    await store.save(s);
  }

  /**
   * Nová prázdná píseň (do knihovny až po první úpravě).
   * @param {Song} [s] hotová píseň (Vložit text) @param {{ replace?: boolean }} [opts] viz switchTo
   */
  async function newSong(s, opts = {}) {
    await store.flush();
    store.detach();
    if (opts.replace) globalThis.history.replaceState(null, '', location.href.split('#')[0]);
    else globalThis.history.pushState(null, '', location.href.split('#')[0]);
    loadSong(s || M.createSong(), { dirty: !!s });
    notice('');
    closeLibraryIfOverlay();
    render();
    focusLine(firstLine(), 0);
    if (s) await store.save(s);
  }

  function pasteDialog() {
    const area = /** @type {HTMLTextAreaElement} */ (h('textarea', { className: 'paste-area', rows: 12, 'aria-label': 'Text písně', spellcheck: 'false' }));
    LC.dom.dialog('Nová píseň z textu', [
      h('p', { className: 'muted', text: 'Prázdný řádek odděluje části. Řádek jako [Refrén], Refrén: nebo 2. se stane názvem části.' }),
      area,
    ], [
      { label: 'Zrušit' },
      { label: 'Vytvořit píseň', primary: true, run: (close) => {
        const parts = LC.paste.parseText(area.value);
        if (!parts.length) {
          area.focus();
          return;
        }
        close();
        // Stejná cesta jako nástroj lyricon_create_song (src/actions.js).
        const s = LC.actions.songFromParts(parts);
        void newSong(s).then(() => toast.show(pasteSummary(parts)));
      } },
    ], { className: 'paste-dialog' });
    area.focus();
  }

  /** @param {{ lines: string[] }[]} parts */
  function pasteSummary(parts) {
    const n = parts.reduce((k, p) => k + p.lines.length, 0);
    return 'Vloženo ' + T.lines(n) + ' ' + T.inParts(parts.length) + '.';
  }

  /** @param {string} id */
  function startRename(id) {
    const li = $('library').querySelector('[data-song="' + id + '"]');
    if (!li) return;
    const entry = library.find((x) => x.id === id);
    const cur = song().id === id ? song().t : entry ? entry.t : '';
    renaming = id;
    let done = false;
    const input = /** @type {HTMLInputElement} */ (h('input', { type: 'text', className: 'rename', value: cur, 'aria-label': 'Nový název písně', placeholder: 'Bez názvu' }));
    const finish = (/** @type {boolean} */ save) => {
      if (done) return;
      done = true;
      renaming = null;
      librarySig = '';
      if (save && input.value !== cur) void renameSong(id, input.value);
      else renderLibrary();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') {
        e.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    li.replaceChildren(input);
    input.focus();
    input.select();
  }

  /**
   * Přejmenování z knihovny jde stejnou akcí jako přejmenování od AI (LC.actions.renameSong): otevřená
   * píseň přes editor (krok Zpět), jiná přes store.replace s compare-and-swap.
   * @param {string} id @param {string} t
   */
  async function renameSong(id, t) {
    const res = await LC.actions.renameSong({ store, editor: editorFor(false) }, id, t);
    if (cloud && res !== 'stale' && res !== 'failed') cloud.edited();
    await refreshLibrary();
    if (res === 'stale') toast.show('Nový název se neuložil – píseň se mezitím změnila v jiné kartě. Zkus to znovu.');
    else if (res === 'failed') toast.show('Nový název se nepodařilo uložit – ' + storageProblem() + '.');
  }

  /** @param {string} id */
  async function duplicateSong(id) {
    await store.flush();
    const url = store.urlOf(id);
    const src = song().id === id ? song() : url ? (await LC.codec.decode(url)).song : null;
    if (!src) return;
    const taken = new Set(library.map((x) => x.id));
    // Kopie má nové id a v `o` id písně, ze které vznikla (pravidlo ID písně, docs/url-format.md).
    /** @type {Song} */
    const copy = { ...src, id: U.newSongId((x) => taken.has(x)), o: src.id, t: U.cutChars(T.songTitle(src) + ' (kopie)', U.LIMITS.title), u: Date.now() };
    delete copy.f;
    delete copy.ui;
    const ok = await store.put(copy);
    if (ok && cloud) cloud.edited();
    await refreshLibrary();
    // Kopie se neotevře, lišta řekne, že vznikla.
    if (ok) toast.show('Vytvořena kopie „' + copy.t + '“.');
    else toast.show('Kopii se nepodařilo uložit – ' + storageProblem() + '.');
  }

  /** Proč se zápis do knihovny nepovedl (do hlášky). */
  function storageProblem() {
    return store.status === 'no-storage' ? 'úložiště prohlížeče není dostupné' : 'úložiště prohlížeče je plné';
  }

  /**
   * Smazání písně s Vrátit 10 s (UX 9). Stejnou cestou maže i AI po potvrzení (ctx.remove akce
   * lyricon_delete_song): pak lištu ukáže aiNotify („AI smazala…“) a Vrátit je v aiRestore.
   * `expect` (jen AI): smaže jen záznam s touto URL, u otevřené neuložené písně jen tento stav editoru;
   * jinak vrátí 'stale' a nic nesmaže.
   * @param {string} id @param {{ ai?: boolean, expect?: { url: string | null, song: Song } }} [opts]
   * @returns {Promise<'stale' | void>}
   */
  async function deleteSong(id, opts = {}) {
    const isCur = song().id === id;
    // Smazání od AI: jen stav, který akce zkontrolovala (CAS proti jiné kartě i psaní v této kartě).
    const ex = opts.expect;
    if (ex && !(ex.url === null ? isCur && song() === ex.song : store.urlOf(id) === ex.url && !(isCur && dirty))) return 'stale';
    if (isCur) await store.flush();
    const entry = library.find((x) => x.id === id);
    const t = isCur ? T.songTitle(song()) : (entry && entry.t.trim()) || 'Bez názvu';
    const removed = store.remove(id);
    // Připojený GitHub: smazat i tam při další synchronizaci (Vrátit to zruší).
    const inRepo = !!cloud && cloud.markDeleted(id, t);
    library = library.filter((x) => x.id !== id);
    if (isCur) {
      const next = library[0];
      if (next) await switchTo(next.id, { replace: true });
      else await newSong(undefined, { replace: true });
    } else renderLibrary();
    const restore = () => {
      if (store.urlOf(id) !== null) return;
      store.restore(removed);
      if (cloud) cloud.unmarkDeleted(id);
      void refreshLibrary().then(() => (isCur ? switchTo(id) : undefined));
    };
    if (opts.ai) aiRestore.set(id, restore);
    else toast.show('Píseň „' + t + '“ smazána' + (inRepo ? ' i ' + ((cloud && cloud.names()) || LC.ghui.NAMES.github).from : '') + '.', [{ label: 'Vrátit', run: restore }]);
  }

  // ---------- AI (v1.2 krok 3: UX MCP kap. 4, tech kap. 1.4) ----------

  /**
   * Editor otevřené písně pro akce (src/actions.js). Nová píseň, která ještě není v knihovně
   * (bez úpravy), pro AI neexistuje. `byAi`: zápis jako „Úprava od AI“ (značky ✦, lišta) až v pauze
   * psaní; jinak obyčejná úprava uživatele (přejmenování v knihovně).
   * @param {boolean} byAi
   */
  function editorFor(byAi) {
    return {
      songId: () => (shown === loaded && dirty ? song().id : null),
      current: () => song(),
      ready: byAi ? () => typingPause() : undefined,
      apply: (/** @type {Song} */ next) => {
        if (byAi) applyAi(next);
        else act(() => next);
      },
    };
  }

  /**
   * Počká na pauzu psaní (≥ 1 s bez klávesy, ne během IME, žádná rozepsaná varianta, poznámka,
   * přejmenování ani otevřený dialog kromě dialogů AI). Nejvýš 10 s, pak false (AI dostane stale).
   * @returns {Promise<boolean>}
   */
  function typingPause() {
    const t0 = Date.now();
    return new Promise((resolve) => {
      const tick = () => {
        const busy = composing || fresh || noteEdit || renaming || document.querySelector('dialog[open]:not(.ai-dialog):not(.ai-confirm)');
        if (!busy && Date.now() - lastInput >= 1000) resolve(true);
        else if (Date.now() - t0 >= 10000) resolve(false);
        else setTimeout(tick, 100);
      };
      tick();
    });
  }

  /** Podpis řádku (hlavní varianta, varianty s textem, ♥, poznámkami, Rozhodnuto). @param {Song} s @param {string} lid */
  function lineSig(s, lid) {
    const l = s.r[lid];
    return JSON.stringify([l.m, l.v.map((v) => [v, s.a[v]]), l.k || null, l.d || 0]);
  }

  /** Řádky, které AI změnila nebo přidala. @param {Song} a @param {Song} b */
  function diffLines(a, b) {
    /** @type {Set<string>} */
    const out = new Set();
    for (const lid of M.lineOrder(b)) if (!U.has(a.r, lid) || lineSig(a, lid) !== lineSig(b, lid)) out.add(lid);
    return out;
  }

  /**
   * Úprava otevřené písně od AI (už v pauze psaní): jeden krok Zpět, značky ✦, kurzor zůstane
   * (změnila-li AI řádek s kurzorem, jde na jeho konec), označení se zruší jen kvůli změněnému řádku.
   * @param {Song} next
   */
  function applyAi(next) {
    const before = song();
    const focus = rememberFocus();
    history.seal();
    history.commit(next);
    history.seal();
    dirty = true;
    persistLater();
    const lines = diffLines(before, next);
    for (const k of LC.tagui.addedKeys(LC.tags.of(before), LC.tags.of(next))) aiTags.add(k);
    const t = Date.now();
    for (const lid of lines) aiLines.set(lid, { at: t, sig: lineSig(next, lid) });
    const d = marks(next);
    if (d.some((lid) => lines.has(lid) || !U.has(next.r, lid))) {
      markAnchor = null;
      setUi({ d: [] });
    }
    render();
    if (focus && focus.key.startsWith('line:') && lines.has(focus.key.slice(5))) focusKey(focus.key);
    // Mátové pozadí vybledne za 3 s (CSS přechod), značka ✦ zůstane.
    setTimeout(() => {
      for (const el of document.querySelectorAll('#editor .line.ai-fresh')) el.classList.remove('ai-fresh');
    }, 3000);
  }

  /** Uživatel upravil řádek: značka ✦ zmizí. @param {string} lid */
  function clearAiMark(lid) {
    if (!aiLines.delete(lid)) return;
    const row = $('editor').querySelector('[data-line="' + lid + '"]');
    if (!row) return;
    row.classList.remove('ai', 'ai-fresh');
    const mark = row.querySelector('.ai-mark');
    if (mark) mark.textContent = '';
  }

  /** @param {string} t */
  function quoted(t) {
    return '„' + (t.trim() || 'Bez názvu') + '“';
  }

  /**
   * Texty po změně od AI: `bar` = lišta (UX MCP 4.1), `list` = řádek přehledu změn, vždy s názvem
   * písně, aby bylo jasné, co Vrátit vrátí (UX 4.3).
   * @param {string} type @param {Song} a před @param {Song} b po @param {boolean} open
   * @returns {{ bar: string, list: string }}
   */
  function describeAi(type, a, b, open) {
    const same = (/** @type {string} */ t) => ({ bar: t, list: t });
    if (type === 'tags') return same(LC.tagui.aiText(LC.tags.of(a), LC.tags.of(b), b.t));
    const lines = diffLines(a, b);
    if (a.t !== b.t && LC.canon.contentKey(a) === LC.canon.contentKey(b)) return same('AI přejmenovala ' + quoted(a.t) + ' na ' + quoted(b.t) + '.');
    const whole = 'AI upravila ' + quoted(b.t) + '.';
    if (!open) return same(whole);
    if (!lines.size) return { bar: 'AI upravila píseň.', list: whole };
    const parts = M.partOfLine(b);
    const names = [...new Set([...lines].map((lid) => parts.get(lid)))].map((pid) => {
      const p = b.p.find((x) => x.i === pid);
      return p ? p.t.trim() || 'Bez názvu' : '';
    }).filter(Boolean);
    const what = T.lines(lines.size) + (names.length ? ' (' + names.join(', ') + ')' : '') + '.';
    return { bar: 'AI upravila ' + what, list: 'AI upravila ' + quoted(b.t) + ' – ' + what };
  }

  /**
   * Změna od AI hotová (událost z akcí): knihovna, lišta, přehled změn, Vrátit.
   * @param {{ type: string, id: string, title: string, before?: Song, after?: Song, editor?: boolean }} e
   */
  function aiNotify(e) {
    const at = Date.now();
    const title = e.title;
    if (e.type === 'create') {
      aiSongs.add(e.id);
      void refreshLibrary();
      ai.record({ id: e.id, title, at, kind: 'create', text: 'AI vytvořila píseň ' + quoted(title) + '.', open: true }, [{ label: 'Otevřít', run: () => void switchTo(e.id) }]);
      return;
    }
    if (e.type === 'delete') {
      const restore = aiRestore.get(e.id) || null;
      aiRestore.delete(e.id);
      ai.record({ id: e.id, title, at, kind: 'delete', text: 'AI smazala ' + quoted(title) + '.', revert: restore, canRevert: () => store.urlOf(e.id) === null },
        restore ? [{ label: 'Vrátit', run: restore }] : []);
      return;
    }
    if (!e.before || !e.after) return;
    const before = e.before;
    const after = e.after;
    aiSongs.add(e.id);
    librarySig = '';
    if (e.editor) {
      // Vrátit = Zpět, dokud se píseň od té doby nezměnila (UX MCP 4.2).
      const can = () => song().id === e.id && history.canUndo && LC.canon.contentKey(song()) === LC.canon.contentKey(after) && song().t === after.t;
      const revert = () => {
        if (can()) undo();
      };
      const d = describeAi(e.type, before, after, true);
      ai.record({ id: e.id, title, at, kind: e.type, text: d.bar, summary: d.list, revert, canRevert: can }, [{ label: 'Vrátit', run: revert }]);
      renderLibrary();
      return;
    }
    const url = store.urlOf(e.id);
    const can = () => url !== null && store.urlOf(e.id) === url;
    const revert = async () => {
      if (!can()) return;
      /** @type {Song} */
      const back = { ...before, u: Date.now() };
      if (song().id === e.id) act(() => ({ ...back, ui: song().ui }));
      else if ((await store.replace(back, /** @type {string} */ (url))) !== 'ok') toast.show('Píseň se od té doby změnila, změnu od AI už nejde vrátit.');
      await refreshLibrary();
    };
    const d = describeAi(e.type, before, after, false);
    ai.record({ id: e.id, title, at, kind: e.type, text: d.bar, summary: d.list, open: true, revert: () => void revert(), canRevert: can },
      [{ label: 'Otevřít', run: () => void switchTo(e.id) }, { label: 'Vrátit', run: () => void revert() }]);
    void refreshLibrary();
    // Uživatel tutéž píseň otevřel, zatímco ji AI zapisovala (store.replace): načíst změnu od AI,
    // když v kartě nic nečeká; jinak ji další zápis uloží jako kopii (souběh, nic se nepřepíše).
    if (song().id === e.id && store.changedElsewhere(e.id)) void reloadFromStorage(e.id);
  }

  /** Stav aplikace pro lyricon_status. */
  function aiStatus() {
    return {
      app: { version: '1.2' },
      storage: cloud && cloud.connected() ? cloud.kind() || 'github' : 'browser',
      sync: cloud && cloud.connected() ? (cloud.syncing ? 'syncing' : 'idle') : 'none',
    };
  }

  /** Kontext akcí pro jedno volání od AI. */
  const aiBase = {
    store,
    remove: (/** @type {string} */ id, /** @type {string} */ _t, /** @type {{ url: string | null, song: Song }} */ expect) => deleteSong(id, { ai: true, expect }),
    open: (/** @type {string} */ id) => switchTo(id),
    notify: aiNotify,
    status: aiStatus,
    sign: () => signState.sign,
  };

  /**
   * Volání nástroje od AI (src/aiconnect.js): akce s editorem otevřené písně a potvrzením smazání
   * v dialogu; zrušení mostem (signal) dialog zavře jako Nechat.
   * @param {string} name @param {unknown} input @param {AbortSignal} signal
   */
  function aiHandle(name, input, signal) {
    return cloudAfter(name, LC.actions.call({ ...aiBase, editor: editorFor(true), signal, confirm: (req) => ai.confirmDelete(req, signal) }, name, input));
  }

  /**
   * Akce od AI, která píše (ne jen čte): odeslat do GitHubu po klidu jako úpravu uživatele.
   * @template T @param {string} name @param {Promise<T>} p @returns {Promise<T>}
   */
  function cloudAfter(name, p) {
    const a = LC.actions.get(name);
    if (!cloud || (a && a.readOnly)) return p;
    return p.finally(() => cloud.edited());
  }

  /** Oprávnění Chrome k místní síti (UX 3.4): 'denied' = uživatel ho zakázal. @returns {Promise<string | null>} */
  async function lnaPermission() {
    const perms = navigator.permissions;
    if (!perms) return null;
    for (const name of ['loopback-network', 'local-network-access']) {
      try {
        const st = await perms.query(/** @type {any} */ ({ name }));
        if (st.state === 'denied') return 'denied';
      } catch {
        /* prohlížeč oprávnění nezná */
      }
    }
    return null;
  }

  /** Stav připojení se změnil: patička, ukazatel. */
  function aiChanged() {
    ai.paintIndicator($('ai-ind'));
    renderLibrary();
  }

  // ---------- fokus ----------

  /**
   * Pole řádku / varianty srovná s uloženým textem (cleanLine dělá NFC: vložený NFD text by jinak zůstal
   * v poli rozložený a kurzor by ukazoval jinam než do uloženého textu – Enter by řádek rozdělil jinde).
   * Výběr i jeho směr se přepočítají na pozice ve vyčištěném textu.
   * @param {HTMLTextAreaElement} el @param {string} x
   */
  function syncField(el, x) {
    if (el.value === x) return;
    const v = el.value;
    const start = Math.min(U.cleanPos(v, el.selectionStart || 0), x.length);
    const end = Math.min(U.cleanPos(v, el.selectionEnd || 0), x.length);
    const dir = el.selectionDirection;
    el.value = x;
    el.setSelectionRange(start, end, dir);
  }

  /** @param {Event} e */
  function inputValue(e) {
    return /** @type {HTMLInputElement} */ (e.target).value;
  }

  function rememberFocus() {
    return rememberFocusOf(/** @type {HTMLElement | null} */ (document.activeElement));
  }

  /** @param {HTMLElement | null} active */
  function rememberFocusOf(active) {
    const el = /** @type {HTMLInputElement | null} */ (active);
    if (!el || !el.dataset || !el.dataset.focus) return null;
    // Pozice řádku s ⋯ v ještě nepřekresleném editoru: kdyby řádek zmizel úplně, fokus jde na řádek na jejím místě.
    const row = el.dataset.focus.startsWith('more:') ? el.closest('.line') : null;
    const pos = row ? [...$('editor').querySelectorAll('.line')].indexOf(/** @type {HTMLElement} */ (row)) : -1;
    return { key: el.dataset.focus, start: el.selectionStart, end: el.selectionEnd, pos };
  }

  /** @param {string} key */
  function hasFocusKey(key) {
    return !!document.querySelector('[data-focus="' + CSS.escape(key) + '"]');
  }

  /** @param {{ key: string, start: number | null, end: number | null, pos?: number } | null} f */
  function restoreFocus(f) {
    if (!f) return;
    const el = /** @type {HTMLInputElement | null} */ (document.querySelector('[data-focus="' + CSS.escape(f.key) + '"]'));
    if (!el) {
      if (!f.key.startsWith('more:')) return;
      // ⋯ zmizel s výběrem: fokus na text jeho řádku, ne na body (UX 2.3 bod 6).
      const lid = f.key.slice(5);
      if (hasFocusKey('line:' + lid)) return focusKey('line:' + lid);
      // Řádek zmizel úplně (smazání zvenku, Zpět vložení): vybraný řádek, jinak řádek na stejné pozici, jinak poslední.
      const ui = song().ui;
      if (ui && ui.s && hasFocusKey('line:' + ui.s)) return focusLine(ui.s);
      const rows = $('editor').querySelectorAll('.line .text');
      const target = /** @type {HTMLInputElement | undefined} */ (rows[Math.min(f.pos === undefined || f.pos < 0 ? Infinity : f.pos, rows.length - 1)]);
      if (target && target.dataset.focus) focusKey(target.dataset.focus);
      return;
    }
    el.focus({ preventScroll: true });
    // Tlačítka (Oblíbené) kurzor nemají: selectionStart je undefined.
    if (f.start !== null && f.start !== undefined && typeof el.setSelectionRange === 'function') el.setSelectionRange(Math.min(f.start, el.value.length), Math.min(f.end || f.start, el.value.length));
  }

  /** @param {string} key @param {number} [pos] kurzor (výchozí konec) */
  function focusKey(key, pos) {
    const el = /** @type {HTMLInputElement | null} */ (document.querySelector('[data-focus="' + CSS.escape(key) + '"]'));
    if (!el) return;
    el.focus();
    // Tlačítka (štítky) kurzor nemají.
    if (typeof el.setSelectionRange !== 'function') return;
    const p = pos === undefined ? el.value.length : Math.min(pos, el.value.length);
    el.setSelectionRange(p, p);
  }

  /** @param {string | undefined} lid @param {number} [pos] */
  function focusLine(lid, pos) {
    if (lid) focusKey('line:' + lid, pos);
  }

  function firstLine() {
    return M.lineOrder(song())[0];
  }

  // ---------- řádky a varianty ----------

  /** @param {string} lid @param {boolean} [rerender] */
  function select(lid, rerender = true) {
    const ui = song().ui;
    // Fokus do řádku v editoru (i do už vybraného) = jeho varianty místo karty kombinace.
    const hadCard = (openCombo !== null || songPanel) && !rendering;
    if (hadCard) {
      openCombo = null;
      songPanel = false;
    }
    if (ui && ui.s === lid) {
      if (hadCard) paintPanel();
      return;
    }
    if (noteEdit && noteEdit.startsWith('v:') && !rendering) noteEdit = null;
    history.seal();
    setUi({ s: lid });
    if (rerender) render();
    else {
      document.querySelectorAll('.line.selected').forEach((el) => el.classList.remove('selected'));
      // ⋯ se stěhuje synchronně (i v onfocus textu), aby Tab z textu skočil na ⋯ nového řádku.
      const more = $('editor').querySelector('.line .more');
      const hadFocus = !!more && more === document.activeElement;
      if (more) more.remove();
      const row = $('editor').querySelector('[data-line="' + lid + '"]');
      if (row) {
        row.classList.add('selected');
        if (matchMedia(LINE_MORE).matches) row.append(lineMore(lid));
      }
      // Fokus z odcházejícího ⋯ nesmí spadnout na body.
      if (hadFocus) focusLine(lid);
      paintPanel();
    }
  }

  /** Překreslí jen panel (fokus v editoru zůstane). */
  function paintPanel() {
    rendering = true;
    try {
      renderPanel(song());
    } finally {
      rendering = false;
    }
  }

  /** Možnosti řádku: na telefonu spodní panel (UX 2.2), na počítači pravý panel. @param {string} lid */
  function openLinePanel(lid) {
    // ⋯ u řádku přepne list z nápovědy na Řádek (UX nápovědy 2.2).
    if (helpOpen) {
      helpOpen = false;
      updateStressTools();
      renderPanel(song());
    }
    if (openCombo || songPanel) {
      openCombo = null;
      songPanel = false;
      renderPanel(song());
    }
    select(lid, false);
    if (isNarrow()) {
      sheetOpen = true;
      renderPanel(song());
      keepLineVisible(lid);
      const first = /** @type {HTMLElement | null} */ ($('panel').querySelector('.variant.main input[type="radio"]'));
      if (first) first.focus({ preventScroll: true });
    }
  }

  /** @param {boolean} [refocus] */
  function closeSheet(refocus) {
    if (!sheetOpen) return false;
    sheetOpen = false;
    helpOpen = false;
    decidedOpen = null;
    updateStressTools();
    if (openCombo || songPanel) {
      openCombo = null;
      songPanel = false;
      renderPanel(song());
    }
    document.body.classList.remove('sheet-open', 'sheet-full');
    const ui = song().ui;
    if (refocus && ui && ui.s) focusLine(ui.s);
    return true;
  }

  /**
   * Řádek s kurzorem na telefonu vždy viditelný: pod hlavičkou a nad spodním panelem, nad lištou
   * (toastem) i nad místem spodní lišty Psaní/Čtení – ta se při psaní schová a po odchodu
   * fokusu vrátí přes řádek (UX 2.2).
   * @param {string} lid
   */
  function keepLineVisible(lid) {
    requestAnimationFrame(() => {
      const row = $('editor').querySelector('[data-line="' + lid + '"]');
      if (!row || !isNarrow()) return;
      const r = row.getBoundingClientRect();
      const vv = globalThis.visualViewport;
      const top = /** @type {HTMLElement} */ (document.querySelector('.top')).getBoundingClientRect().bottom;
      let bottom = vv ? vv.offsetTop + vv.height : innerHeight;
      const sheet = document.body.classList.contains('sheet-open');
      if (sheet) bottom = Math.min(bottom, $('panel').getBoundingClientRect().top);
      else bottom -= BOTTOM_BAR;
      if (toast.visible && !sheet) bottom = Math.min(bottom, $('toast').getBoundingClientRect().top);
      if (!sheet && !$('markbar').classList.contains('hidden')) bottom = Math.min(bottom, $('markbar').getBoundingClientRect().top);
      if (sheet) {
        // Otevřený panel: spodní hrana vybraného řádku přesně na hranu panelu. Řádek je celý
        // vidět a další řádek začíná až pod panelem, takže ho hrana nepřeřízne.
        // Vysoký řádek, který se nevejde, jde nahoru pod hlavičku.
        const dy = r.height > bottom - top ? r.top - top : r.bottom - bottom;
        if (Math.abs(dy) > 1) scrollBy({ top: dy, behavior: 'instant' });
        return;
      }
      if (r.bottom > bottom - 8 || r.top < top + 8) scrollBy({ top: r.top - (top + Math.max(8, (bottom - top - r.height) / 2)), behavior: 'instant' });
    });
  }

  /** Řádek s kurzorem (na telefonu ho drží viditelný keepLineVisible). */
  function activeLine() {
    const el = /** @type {HTMLElement | null} */ (document.activeElement);
    const key = el && el.dataset ? el.dataset.focus || '' : '';
    return key.startsWith('line:') ? key.slice(5) : null;
  }

  /** @param {string} lid */
  function addVariant(lid) {
    const before = song().a[song().r[lid].m].x;
    // Nová varianta rozhodnutého řádku je mezi sbalenými: rozbalit, ať je kam psát.
    if (song().r[lid].d) decidedOpen = lid;
    const res = act({ type: 'addVariant', line: lid }, { render: false });
    if (!res) return;
    fresh = { vid: res.created[0], x: before, after: song() };
    if (isNarrow()) sheetOpen = true;
    render();
    focusKey('variant:' + res.created[0]);
    if (isNarrow()) keepLineVisible(lid);
  }

  /**
   * Nová varianta, která zůstala prázdná nebo nezměněná, se po Esc / odchodu sama smaže (UX 4.2).
   * @param {string} [vid] jen když jde o tuto variantu
   */
  function dropFresh(vid) {
    const f = fresh;
    if (!f || (vid && f.vid !== vid)) return;
    const active = /** @type {HTMLElement | null} */ (document.activeElement);
    if (vid && active && active.dataset && active.dataset.focus === 'variant:' + vid) return;
    fresh = null;
    const s = song();
    const v = s.a[f.vid];
    if (!v || (v.x.trim() !== '' && v.x !== f.x)) return;
    if (s === f.after) {
      history.revert();
      changed(true);
    } else {
      const lid = M.lineOfVariant(s).get(f.vid);
      if (lid && s.r[lid].v.length > 1) act({ type: 'deleteVariant', variant: f.vid });
    }
  }

  /**
   * Smazání, kterého se dotknou kombinace: nejdřív dialog s jejich seznamem a s tím, co se s nimi
   * stane (UX 4.3); bez dotčených kombinací rovnou. `run` dostane seznam dotčených kombinací.
   * @param {{ type: string, [k: string]: any }} op
   * @param {{ title: string, lead: string, button: string, many?: boolean }} text many = maže se víc řádků (část)
   * @param {(aff: { i: string, t: string, effect: string, left: number }[]) => void} run
   */
  function confirmDelete(op, text, run) {
    const s = song();
    const aff = LC.ops.affectedCombos(s, op);
    if (!aff.length) {
      run(aff);
      return;
    }
    const hearts = new Set(M.combos(s).filter((c) => c.h).map((c) => c.i));
    LC.dom.dialog(text.title, [
      h('p', { text: text.lead + ' ' + T.inCombos(aff.length) + ':' }),
      h('ul', { className: 'affected' }, aff.map((c) => h('li', {}, [
        h('strong', { text: T.comboName(c) + (hearts.has(c.i) ? ' ♥' : '') }),
        document.createTextNode(' – ' + (c.effect === 'deleted'
          ? (c.left === 1 ? 'zbude 1 řádek, smaže se' : 'nezbude žádný řádek, smaže se')
          : (text.many ? 'řádky z ní vypadnou' : 'řádek z ní vypadne'))),
      ]))),
    ], [
      { label: 'Zrušit' },
      { label: text.button, primary: true, danger: true, run: (close) => {
        close();
        if (song() === s) run(aff);
      } },
    ], { className: 'confirm-dialog' });
  }

  /** „, změněna 1 kombinace“ / „, změněny 2 kombinace“ / „, změněno 5 kombinací“ (UX 4.3). @param {number} n */
  function changedCombos(n) {
    if (!n) return '';
    if (n === 1) return ', změněna 1 kombinace';
    return n <= 4 ? ', změněny ' + n + ' kombinace' : ', změněno ' + n + ' kombinací';
  }

  /** @param {string} vid */
  function deleteVariant(vid) {
    const op = { type: 'deleteVariant', variant: vid };
    const x = song().a[vid].x;
    confirmDelete(op, { title: 'Smazat variantu?', lead: (x.trim() ? '„' + x + '“' : 'Prázdná varianta') + ' je', button: 'Smazat variantu' }, (aff) => {
      if (fresh && fresh.vid === vid) fresh = null;
      if (act(op)) undoToast('Varianta smazána' + changedCombos(aff.length) + '.');
    });
  }

  /** @param {string} partId */
  function deletePart(partId) {
    const part = song().p.find((p) => p.i === partId);
    if (!part) return;
    const op = { type: 'deletePart', part: partId };
    confirmDelete(op, { title: 'Smazat část?', lead: 'Řádky části „' + part.t + '“ jsou', button: 'Smazat část', many: true }, (aff) => {
      if (act(op)) undoToast('Část smazána' + changedCombos(aff.length) + '.');
    });
  }

  /** @param {HTMLElement} anchor @param {string} partId */
  function partMenu(anchor, partId) {
    const s = song();
    const pi = s.p.findIndex((p) => p.i === partId);
    const part = s.p[pi];
    const base = part.t.replace(/\s+\d+$/, '');
    /** @type {({ label: string, run: () => void, danger?: boolean, current?: boolean, icon?: string } | null)[]} */
    const items = PART_NAMES.map((name) => ({
      label: name, current: base === name,
      run: () => {
        act({ type: 'renamePart', part: partId, t: name === 'Sloka' ? LC.ops.nextVerseTitle(song(), pi) : name });
      },
    }));
    items.push(
      { label: 'Vlastní název…', icon: 'rename', run: () => focusKey('part:' + partId) },
      null,
      { label: 'Vybrat část', run: () => markPart(partId) },
      { label: 'Přidat řádek', icon: 'plus', run: () => addLine(partId, part.r.length) },
    );
    if (pi > 0) items.push({ label: 'Posunout nahoru', run: () => act({ type: 'movePart', part: partId, index: pi - 1 }) });
    if (pi < s.p.length - 1) items.push({ label: 'Posunout dolů', run: () => act({ type: 'movePart', part: partId, index: pi + 1 }) });
    items.push(
      { label: 'Duplikovat', icon: 'copy', run: () => {
        if (act({ type: 'duplicatePart', part: partId })) toast.show('Část zduplikována.');
      } },
      null,
      { label: 'Smazat část', danger: true, run: () => deletePart(partId) },
    );
    LC.dom.openMenu(anchor, items, 'Část ' + part.t);
  }

  /** @param {string} partId @param {number} index */
  function addLine(partId, index) {
    const res = act({ type: 'insertLine', part: partId, index }, { render: false });
    if (!res) return;
    setUi({ s: res.created[0] });
    render();
    focusLine(res.created[0], 0);
  }

  function addPart() {
    const res = act({ type: 'addPart' }, { render: false });
    if (!res) return;
    setUi({ s: res.created[1] });
    render();
    focusLine(res.created[1], 0);
  }

  // ---------- kombinace (UX kap. 5) ----------

  /** Rozpracovaný výběr = označené řádky (ui.d, jde do odkazu). @param {Song} s */
  function marks(s) {
    return (s.ui && s.ui.d) || [];
  }

  /**
   * Nové označení (v pořadí písně). Do historie Zpět nepatří, do odkazu ano.
   * @param {string[]} ids @param {boolean} [rerender]
   */
  function setMarks(ids, rerender = true) {
    const d = M.inSongOrder(song(), ids);
    if (!d.length) markAnchor = null;
    setUi({ d });
    if (rerender) render();
    else {
      rendering = true;
      try {
        const focus = rememberFocus();
        const s = song();
        $('editor').classList.remove('previewing');
        $('editor').replaceChildren(...s.p.map((part, pi) => renderPart(s, part, pi)), h('button', { type: 'button', className: 'add-part', text: '+ Přidat část', onclick: () => addPart() }));
        renderMarkbar(s);
        LC.dom.autosize($('editor').querySelectorAll('textarea.text'));
        LC.dom.fitWidth($('editor').querySelectorAll('input.part-title'));
        restoreFocus(focus);
      } finally {
        rendering = false;
      }
    }
  }

  function clearMarks() {
    markAnchor = null;
    setMarks([]);
  }

  /**
   * Klik do okraje řádku (UX 5.1): Shift = úsek od kotvy, Ctrl/⌘ = přidat/odebrat řádek
   * (i nesousední, z jiné části), během označování obyčejný klik přepíná; jinak otevře možnosti řádku.
   * @param {MouseEvent} e @param {string} lid
   */
  function marginClick(e, lid) {
    const s = song();
    const d = marks(s);
    const sel = s.ui && s.ui.s && U.has(s.r, s.ui.s) ? s.ui.s : null;
    if (e.shiftKey) {
      const anchor = markAnchor && U.has(s.r, markAnchor) ? markAnchor : sel || lid;
      markAnchor = anchor;
      extendMarks(s, anchor, null, lid);
    } else if (e.ctrlKey || e.metaKey || d.length) {
      // První Ctrl+klik vezme i vybraný řádek, ať jde rovnou o dva (klik do okraje + Ctrl+klik).
      const base = !d.length && sel && sel !== lid && (e.ctrlKey || e.metaKey) ? [sel] : d;
      markAnchor = lid;
      setMarks(base.includes(lid) ? base.filter((l) => l !== lid) : base.concat([lid]));
    } else {
      markAnchor = lid;
      openLinePanel(lid);
    }
  }

  /**
   * Shift+klik / Shift+Alt+šipka: k označení přidá úsek kotva–to. Když navazuje na předchozí úsek
   * (stejná kotva a konec = from), ten nahradí; nesousední označené řádky nikdy nezahodí.
   * @param {Song} s @param {string} anchor @param {string | null} from @param {string} to @param {boolean} [rerender]
   */
  function extendMarks(s, anchor, from, to, rerender = true) {
    const d = marks(s);
    const cont = markSpan && markSpan.anchor === anchor && (from === null || markSpan.end === from) &&
      d.join() === M.inSongOrder(s, markSpan.base.concat(M.lineRange(s, anchor, markSpan.end))).join();
    const base = cont && markSpan ? markSpan.base : d;
    setMarks(base.concat(M.lineRange(s, anchor, to)), rerender);
    markSpan = { anchor, end: to, base: base.filter((l) => U.has(s.r, l)) };
  }

  /** Vybrat část: celá část jedním úkonem; když už je celá označená, označení části zruší. @param {string} partId */
  function markPart(partId) {
    const s = song();
    const part = s.p.find((p) => p.i === partId);
    if (!part) return;
    const d = marks(s);
    const all = part.r.every((l) => d.includes(l));
    markAnchor = part.r[part.r.length - 1];
    setMarks(all ? d.filter((l) => !part.r.includes(l)) : d.concat(part.r));
  }

  /** Telefon: „Vybrat více řádků“ v panelu řádku – zaškrtávátka u řádků (UX 5.1). @param {string} lid */
  function startMarking(lid) {
    markAnchor = lid;
    closeSheet();
    const a = /** @type {HTMLElement | null} */ (document.activeElement);
    if (a && a.blur) a.blur();
    setMarks(marks(song()).concat([lid]));
  }

  /** Lišta dole: počet označených, Uložit kombinaci, Zrušit (UX 5.1). @param {Song} s */
  function renderMarkbar(s) {
    const bar = $('markbar');
    const d = view() === 'e' ? marks(s) : [];
    document.body.classList.toggle('marking', d.length > 0);
    bar.classList.toggle('hidden', !d.length);
    if (!d.length) {
      bar.replaceChildren();
      return;
    }
    const few = d.length < 2;
    bar.replaceChildren(
      // Na telefonu jen „3 řádky“, ať se lišta vejde na jeden řádek.
      h('span', { className: 'markbar-text' }, [
        h('span', { className: 'long', text: T.markedLines(d.length).slice(0, -T.lines(d.length).length) }),
        document.createTextNode(T.lines(d.length)),
      ]),
      h('button', {
        type: 'button', className: 'primary save-combo', text: few ? 'Označ aspoň 2 řádky' : 'Uložit kombinaci', disabled: few,
        title: 'Uložit kombinaci z používaných variant (Ctrl+K)', onclick: () => saveCombo(),
      }),
      h('button', { type: 'button', className: 'cancel-marks', title: 'Zrušit označení (Esc)', onclick: () => clearMarks() }, [
        document.createTextNode('Zrušit'), h('kbd', { text: 'Esc' }),
      ]),
    );
  }

  /** Uložit kombinaci z právě používaných variant označených řádků a otevřít její kartu (UX 5.1). */
  function saveCombo() {
    const d = marks(song());
    if (d.length < 2) return;
    const res = act({ type: 'addCombo', lines: d }, { render: false });
    if (!res) return;
    markAnchor = null;
    setUi({ d: [] });
    openCombo = res.created[0];
    if (isNarrow()) sheetOpen = true;
    render();
    const name = /** @type {HTMLInputElement | null} */ (document.querySelector('[data-focus="combo-title:' + openCombo + '"]'));
    if (name) {
      name.focus({ preventScroll: true });
      name.select();
    }
  }

  /** @param {string} cid */
  function openComboCard(cid) {
    openCombo = cid;
    if (noteEdit && noteEdit !== 'c:' + cid && noteEdit !== 's') noteEdit = null;
    if (isNarrow()) sheetOpen = true;
    render();
    const head = /** @type {HTMLElement | null} */ ($('panel').querySelector('.combo-card .apply, .combo-card .combo-title'));
    if (head && !isNarrow()) head.focus({ preventScroll: true });
  }

  function closeCombo() {
    if (!openCombo) return;
    openCombo = null;
    if (isNarrow()) closeSheet();
    render();
  }

  /** Použít kombinaci jedním klikem = jeden krok Zpět (UX 5.2). @param {string} cid */
  function applyCombo(cid) {
    const c = M.combos(song()).find((x) => x.i === cid);
    if (!c || M.isComboActive(song(), c)) return;
    // Lišta Vrátit uvnitř keepChip: act() předchozí lištu schová a s ní spodní místo stránky – na dně
    // stránky by se posun dorovnal proti kratší stránce a čip po znovuzobrazení lišty sjel dolů.
    // Rozhodnuté řádky, kterým kombinace mění znění, rozhodnutí ztratí (UX hlasování 4.5).
    const und = LC.ops.undecided(song(), cid);
    keepChip(cid, () => {
      const res = act({ type: 'applyCombo', combo: cid });
      if (res) undoToast(und ? 'Použito. Rozhodnutí zrušeno u ' + und + (und === 1 ? ' řádku.' : ' řádků.') : 'Použita kombinace „' + T.comboName(c) + '“.');
      return res;
    });
  }

  /** @param {string} cid */
  function deleteCombo(cid) {
    const c = M.combos(song()).find((x) => x.i === cid);
    if (!c) return;
    if (openCombo === cid) openCombo = null;
    if (isNarrow()) closeSheet();
    if (act({ type: 'deleteCombo', combo: cid })) undoToast('Kombinace „' + T.comboName(c) + '“ smazána.');
  }

  /** Z karty kombinace: ukázat řádek v textu a zvýraznit ho (bez psaní, karta zůstane). @param {string} lid */
  function showLine(lid) {
    setUi({ s: lid });
    render();
    const row = $('editor').querySelector('[data-line="' + lid + '"]');
    if (!row) return;
    if (isNarrow()) keepLineVisible(lid);
    else row.scrollIntoView({ block: 'nearest' });
    row.classList.add('flash');
    setTimeout(() => row.classList.remove('flash'), 1500);
  }

  /**
   * Čip kombinace nad částí (UX 5.3): stisknutý = použitá, klik = Použít (u použité otevře kartu).
   * Najetí / fokus podbarví řádky kombinace a ostatní ztlumí (náhled bez přepnutí).
   * @param {Song} s @param {Combo} c
   */
  function renderChip(s, c) {
    const active = M.isComboActive(s, c);
    const preview = (/** @type {boolean} */ on) => {
      $('editor').classList.toggle('previewing', on);
      for (const lid of Object.keys(c.m)) {
        const row = $('editor').querySelector('[data-line="' + lid + '"]');
        if (row) row.classList.toggle('in-preview', on);
      }
    };
    const el = h('button', {
      type: 'button', className: 'chip' + (active ? ' on' : ''), 'aria-pressed': String(active), dataset: { combo: c.i, focus: 'chip:' + c.i },
      onclick: () => (active ? keepChip(c.i, () => openComboCard(c.i)) : applyCombo(c.i)),
      onmouseenter: () => preview(true), onmouseleave: () => preview(false),
      // Fokus vrácený po překreslení (restoreFocus v render) náhled nezapíná: po přepnutí
      // kombinace by zbytek písně zůstal ztlumený, i když uživatel na čip nenajel.
      onfocus: () => { if (!rendering) preview(true); }, onblur: () => preview(false),
    }, [h('span', { className: 'chip-name' }), c.h ? h('span', { className: 'heart-mark', 'aria-hidden': 'true' }, [
      LC.dom.icon('heartf'),
      // Za ♥ počet hlasů od 2 („Verze A ♥3“, UX hlasování 4.2).
      ...(M.votes(c) > 1 ? [h('span', { className: 'mark-n', text: String(M.votes(c)) })] : []),
    ]) : null]);
    chipName(el, s, c);
    return el;
  }

  /**
   * Název na čipu (dlouhý zkrátí CSS výpustkou), celý název v aria-label a title.
   * @param {Element} el @param {Song} s @param {Combo} c
   */
  function chipName(el, s, c) {
    const name = T.comboName(c);
    /** @type {HTMLElement} */ (el.firstChild).textContent = name;
    el.setAttribute('aria-label', name + (c.h ? (M.votes(c) > 1 ? ', ' + T.count(M.votes(c), ['hlas', 'hlasy', 'hlasů']) : ', líbí se mi') : ''));
    el.setAttribute('title', name + ' – ' + (M.isComboActive(s, c)
      ? 'použito, klik otevře kartu kombinace'
      : 'klik použije kombinaci (' + T.lines(Object.keys(c.m).length) + ')'));
  }

  /**
   * Seznam kombinací v panelu (řádek: „V kombinacích (N)“, píseň: všechny).
   * @param {Song} s @param {Combo[]} list @param {string} title
   */
  function comboList(s, list, title) {
    if (!list.length) return [];
    return [
      h('h2', { className: 'combo-list-title', text: title + ' (' + list.length + ')' }),
      h('ul', { className: 'combo-list' }, list.map((c) => h('li', {}, [h('button', {
        type: 'button', className: 'combo-open', dataset: { combo: c.i }, onclick: () => openComboCard(c.i),
      }, [
        h('span', { className: 'combo-name', text: T.comboName(c) }),
        c.h ? h('span', { className: 'heart-mark', role: 'img', 'aria-label': 'líbí se mi' }, [LC.dom.icon('heartf')]) : null,
        M.isComboActive(s, c) ? h('span', { className: 'used', text: '✓ Použito' }) : null,
        h('span', { className: 'chev', 'aria-hidden': 'true' }, [LC.dom.icon('right')]),
      ])]))),
    ];
  }

  /**
   * Karta kombinace (UX 5.2): název, ♥, ⋯ (Přejmenovat, Smazat), řádky s výběrem varianty,
   * ✓ Použito / Použít. Poznámka ke kombinaci je v modelu, UI přijde v kroku spolupráce.
   * @param {Song} s @param {Combo} c
   */
  function renderComboCard(s, c) {
    const active = M.isComboActive(s, c);
    const parts = M.partOfLine(s);
    const menuBtn = h('button', {
      type: 'button', className: 'icon combo-menu', 'aria-label': 'Možnosti kombinace', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      onclick: (/** @type {Event} */ e) => LC.dom.openMenu(/** @type {HTMLElement} */ (e.currentTarget), [
        { label: 'Přejmenovat', icon: 'rename', run: () => {
          const el = /** @type {HTMLInputElement | null} */ (document.querySelector('[data-focus="combo-title:' + c.i + '"]'));
          if (el) {
            el.focus();
            el.select();
          }
        } },
        { label: c.n ? 'Upravit poznámku' : 'Poznámka', run: () => openNote('c:' + c.i) },
        null,
        { label: 'Smazat kombinaci', danger: true, run: () => deleteCombo(c.i) },
      ], 'Kombinace ' + T.comboName(c)),
    }, [LC.dom.icon('more')]);
    $('panel').replaceChildren(
      h('div', { className: 'panel-head' }, [
        h('button', { type: 'button', className: 'grip', 'aria-label': 'Zvětšit panel', title: 'Zvětšit / zmenšit', onclick: () => document.body.classList.toggle('sheet-full') }),
        h('h2', { text: 'Kombinace' }),
        h('button', { type: 'button', className: 'combo-close', text: 'Zavřít', title: 'Zavřít kartu kombinace (Esc)', onclick: () => closeCombo() }),
      ]),
      h('div', { className: 'combo-card' + (active ? ' active' : ''), dataset: { combo: c.i } }, [
        h('div', { className: 'combo-head' }, [
          h('input', {
            type: 'text', className: 'combo-title', value: c.t, 'aria-label': 'Název kombinace', spellcheck: 'false', placeholder: 'Bez názvu',
            dataset: { focus: 'combo-title:' + c.i },
            oninput: (/** @type {Event} */ e) => {
              act({ type: 'renameCombo', combo: c.i, t: inputValue(e) }, { merge: 'combo:' + c.i, render: false });
              // Čip nad částí hned s novým názvem (bez překreslení, fokus zůstane v názvu).
              const cur = M.combos(song()).find((x) => x.i === c.i);
              const el = document.querySelector('.chip[data-combo="' + c.i + '"]');
              if (cur && el) chipName(el, song(), cur);
            },
            onchange: () => render(),
            onkeydown: (/** @type {KeyboardEvent} */ e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                history.seal();
                render();
                const next = /** @type {HTMLElement | null} */ ($('panel').querySelector('.combo-card .apply, .combo-card .heart'));
                if (next) next.focus();
              }
            },
          }),
          heartButton(c, { combo: c.i }, 'Líbí se mi (kombinace)'),
          votesButton(c, { combo: c.i }),
          menuBtn,
        ]),
        h('ul', { className: 'combo-rows' }, M.comboLines(s, c).map((lid) => {
          const line = s.r[lid];
          const vid = c.m[lid];
          const part = s.p.find((p) => p.i === parts.get(lid));
          const where = (part ? part.t + ' · ' : '') + 'ř. ' + (part ? part.r.indexOf(lid) + 1 : '?');
          const k = line.v.indexOf(vid);
          return h('li', { className: 'combo-row' + (line.m === vid ? ' in-use' : ''), dataset: { comboLine: lid } }, [
            h('button', { type: 'button', className: 'combo-where', text: where, title: 'Ukázat řádek v textu', onclick: () => showLine(lid) }),
            s.a[vid].x.trim()
              ? (() => {
                const nodes = chordNodes(s, vid, lid);
                return h('p', { className: 'combo-text' + (nodes ? ' ch-line' : '') }, nodes || [document.createTextNode(s.a[vid].x)]);
              })()
              : h('p', { className: 'combo-text empty', text: '(prázdný řádek)' }),
            line.v.length > 1
              ? h('select', {
                className: 'combo-variant', 'aria-label': 'Varianta pro ' + where,
                onchange: (/** @type {Event} */ e) => keepChip(c.i, () => act({ type: 'setComboVariant', combo: c.i, line: lid, variant: /** @type {HTMLSelectElement} */ (e.target).value })),
              }, line.v.map((v, j) => h('option', {
                value: v, selected: v === vid,
                // Krátký popisek, ať se v otevřeném seznamu znění neusekávají.
                text: (j + 1) + ' · ' + shorten(s.a[v].x, 30) + (line.m === v ? ' (používám)' : ''),
              })))
              : h('span', { className: 'muted combo-single', text: k === 0 && line.v.length === 1 ? 'jediná varianta' : '' }),
          ]);
        })),
        noteEdit === 'c:' + c.i || c.n ? noteBlock(s, 'c:' + c.i, c, 'Poznámka ke kombinaci') : null,
        h('div', { className: 'combo-foot' }, [
          active
            ? h('span', { className: 'used', text: '✓ Použito' })
            : h('button', { type: 'button', className: 'primary apply', text: 'Použít', title: 'Nastavit používané varianty všech řádků kombinace', onclick: () => applyCombo(c.i) }),
        ]),
      ]),
      ...(M.isComboFixed(s, c) ? [h('p', { className: 'hint fixed', text: FIXED_HINT })] : []),
      h('p', { className: 'hint', text: 'Použít nastaví používané varianty těchto řádků; ostatní řádky a srdíčka se nemění.' }),
    );
    autosizeNotes($('panel'));
  }

  /** Zkrácený text do rozbalovacího seznamu (celé znění je vidět nad ním). @param {string} x @param {number} n */
  function shorten(x, n) {
    if (!x.trim()) return '(prázdná)';
    const chars = [...x];
    return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : x;
  }

  /** Krátké upozornění pod řádkem (Alt+↑/↓). @param {string} lid @param {string} text */
  function lineHint(lid, text) {
    const row = $('editor').querySelector('[data-line="' + lid + '"]');
    if (!row) return;
    const el = h('span', { className: 'line-hint', text, role: 'status' });
    row.appendChild(el);
    setTimeout(() => el.remove(), 1500);
  }

  /**
   * Klávesy v řádku editoru (UX 3.1, 4.2, 12).
   * @param {KeyboardEvent} e @param {string} lid
   */
  function lineKey(e, lid) {
    if (e.isComposing) return;
    const s = song();
    const pid = M.partOfLine(s).get(lid);
    const pi = s.p.findIndex((p) => p.i === pid);
    const part = s.p[pi];
    if (!part) return;
    const idx = part.r.indexOf(lid);
    const line = s.r[lid];
    const input = /** @type {HTMLTextAreaElement} */ (e.target);
    const start = input.selectionStart || 0;
    const end = input.selectionEnd || 0;
    const mod = e.ctrlKey || e.metaKey;
    const order = M.lineOrder(s);
    const pos = order.indexOf(lid);

    if (e.key === 'Enter' && mod && !e.altKey) {
      e.preventDefault();
      addVariant(lid);
    } else if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      const x = input.value;
      const solo = line.v.length === 1;
      if (solo && x === '' && idx > 0) {
        // Prázdný řádek = konec části: řádky od něj jdou do nové části pod (UX 3.1).
        if (act({ type: 'splitPart', part: part.i, at: idx })) focusLine(lid, 0);
        return;
      }
      if (solo && x === '' && idx === 0) return;
      const res = act((cur) => {
        let next = cur;
        let at = start;
        if (solo && start !== end) {
          // setText text vyčistí (NFC), místo rozdělení se přepočítá do vyčištěného textu.
          next = LC.ops.apply(next, { type: 'setText', variant: line.m, x: x.slice(0, start) + x.slice(end) }).song;
          at = U.cleanPos(x, start);
        }
        const r = LC.ops.apply(next, { type: 'splitLine', line: lid, at });
        newLineId = r.created[0];
        return r.song;
      });
      if (res && newLineId) {
        setUi({ s: newLineId });
        render();
        focusLine(newLineId, 0);
      }
    } else if (e.key === 'Backspace' && !mod && !e.altKey && start === 0 && end === 0) {
      if (idx > 0) {
        const prev = part.r[idx - 1];
        const prevLen = M.mainText(s, prev).length;
        // Spojený text projde cleanLine (NFC), konec předchozího řádku je v něm na pozici po vyčištění.
        const joinedLen = U.joinPos(M.mainText(s, prev), M.mainText(s, lid));
        e.preventDefault();
        if (line.v.length === 1 && s.r[prev].v.length === 1 && !LC.ops.canJoin(s, lid)) {
          // Spojený text by přesáhl limit řádku: nespojit (konec by se uřízl), jen přejít.
          focusLine(prev, prevLen);
          toast.show('Spojený řádek by byl moc dlouhý.');
          return;
        }
        if (line.v.length === 1 && s.r[prev].v.length === 1) {
          const op = { type: 'joinLine', line: lid };
          const x = M.mainText(s, lid);
          confirmDelete(op, { title: 'Spojit řádky?', lead: x.trim() ? 'Řádek „' + x + '“ je' : 'Prázdný řádek je', button: 'Spojit řádky' }, (aff) => {
            if (!act(op, { render: false })) return;
            setUi({ s: prev });
            render();
            focusLine(prev, joinedLen);
            if (aff.length) undoToast('Řádky spojeny' + changedCombos(aff.length) + '.');
          });
          return;
        }
        // Řádek s alternativami se nespojuje, kurzor jen přejde na konec předchozího.
        focusLine(prev, prevLen);
      } else if (pi > 0) {
        e.preventDefault();
        if (act({ type: 'mergePart', part: part.i })) {
          focusLine(lid, 0);
          // Název části zmizí: lišta s Vrátit, ať to není potichu.
          undoToast('Části spojeny.');
        }
      } else if (input.value === '' && line.v.length === 1 && part.r.length > 1) {
        e.preventDefault();
        const next = part.r[1];
        const op = { type: 'deleteLine', line: lid };
        confirmDelete(op, { title: 'Smazat řádek?', lead: 'Prázdný řádek je', button: 'Smazat řádek' }, (aff) => {
          if (!act(op, { render: false })) return;
          setUi({ s: next });
          render();
          focusLine(next, 0);
          if (aff.length) undoToast('Řádek smazán' + changedCombos(aff.length) + '.');
        });
      }
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && e.shiftKey && !mod) {
      // Shift+Alt+↑/↓: označit úsek řádků od kotvy (UX 5.1, 12).
      e.preventDefault();
      if (!markAnchor || !marks(s).length || !U.has(s.r, markAnchor)) markAnchor = lid;
      const target = order[pos + (e.key === 'ArrowUp' ? -1 : 1)] || lid;
      extendMarks(s, markAnchor, lid, target, false);
      focusLine(target, start);
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && !mod && !e.shiftKey) {
      e.preventDefault();
      const n = line.v.length;
      if (n < 2) {
        lineHint(lid, 'Řádek má jen jednu variantu');
        return;
      }
      const k = line.v.indexOf(line.m) + (e.key === 'ArrowUp' ? -1 : 1);
      if (k < 0 || k >= n) {
        lineHint(lid, T.variantOf(line.v.indexOf(line.m) + 1, n));
        return;
      }
      if (line.d) {
        decidedToast(lid);
        return;
      }
      act({ type: 'setMain', line: lid, variant: line.v[k] });
      focusLine(lid, start);
      lineHint(lid, T.variantOf(k + 1, n));
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !mod && !e.shiftKey) {
      // Uvnitř zalomeného řádku se šipka pohybuje po vizuálních řádcích; na první/poslední
      // přejde na sousední řádek písně.
      const up = e.key === 'ArrowUp';
      const edge = LC.dom.caretEdges(input, up ? start : end);
      if (up ? !edge.first : !edge.last) return;
      const target = order[pos + (up ? -1 : 1)];
      if (target) {
        e.preventDefault();
        const el = /** @type {HTMLTextAreaElement | null} */ (document.querySelector('[data-focus="line:' + target + '"]'));
        // Nahoru do zalomeného řádku: kurzor na jeho konec (poslední vizuální řádka); dolů ze
        // zalomeného řádku: na začátek sousedního.
        const wrapped = (/** @type {HTMLTextAreaElement} */ x) => !LC.dom.caretEdges(x, 0).last;
        if (up) focusLine(target, el && wrapped(el) ? undefined : start);
        else focusLine(target, wrapped(input) ? 0 : start);
      }
    } else if (e.code === 'KeyL' && e.altKey && !mod) {
      e.preventDefault();
      toggleVote({ variant: line.m }, 'line:' + lid);
    } else if (e.code === 'KeyK' && e.altKey && !mod && !e.shiftKey) {
      // Akord u kurzoru (UX akordů 3.1, 3.2); podle e.code, na Macu ⌥K píše ˚.
      e.preventDefault();
      chordEdFromField(input, lid, line.m, false);
    } else if (e.code === 'KeyP' && e.altKey && !mod && !e.shiftKey) {
      // Přepnout důraz na slabice u kurzoru nebo ve výběru (UX přízvuků 3.4, 5).
      e.preventDefault();
      const sel = toggleStressAt(lid, line.m, start, end);
      if (sel) refocusAfterStress('line:' + lid, sel);
    } else if (e.key === 'Escape') {
      if (closeHelp(false) || closeSheet()) e.preventDefault();
    } else if (e.key === 'Enter') {
      // Shift/Alt+Enter: řádek písně je vždy jeden řádek textu (textarea by vložila konec řádku).
      e.preventDefault();
    }
  }

  /**
   * Vložení víceřádkového textu do editoru (UX 3.2): řádky bez názvů částí a prázdných řádků
   * jdou za aktuální řádek, jinak se vloží jako nové části za aktuální část.
   * @param {ClipboardEvent} e @param {string} lid
   */
  function linePaste(e, lid) {
    const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    if (!/[\r\n]/.test(text.trim())) return;
    const parts = LC.paste.parseText(text);
    if (!parts.length) return;
    e.preventDefault();
    const input = /** @type {HTMLInputElement} */ (e.target);
    const caret = { start: input.selectionStart || 0, end: input.selectionEnd || 0, x: input.value };
    const rows = text.replace(/\r\n?/g, '\n').split('\n').map((r) => r.trim());
    const plain = parts.length === 1 && !rows.some((r) => r && LC.paste.headingOf(r) !== null);
    /** @type {string | null} */
    let focusTo = null;
    const res = act((s) => {
      const pid = /** @type {string} */ (M.partOfLine(s).get(lid));
      const pi = s.p.findIndex((p) => p.i === pid);
      const part = s.p[pi];
      const line = s.r[lid];
      const empty = s.a[line.m].x === '' && line.v.length === 1;
      if (plain) {
        let next = s;
        let lines = parts[0].lines;
        let at = part.r.indexOf(lid) + 1;
        if (empty) {
          next = LC.ops.apply(next, { type: 'setText', variant: line.m, x: lines[0] }).song;
          lines = lines.slice(1);
          focusTo = lid;
        }
        for (const x of lines) {
          const r = LC.ops.apply(next, { type: 'insertLine', part: pid, index: at++, text: x });
          next = r.song;
          focusTo = r.created[0];
        }
        return next;
      }
      const r = LC.ops.apply(s, { type: 'insertParts', index: pi + 1, parts });
      let next = r.song;
      focusTo = r.created[1] || null;
      if (part.r.length === 1 && empty) next = LC.ops.apply(next, { type: 'deletePart', part: pid }).song;
      return next;
    }, { render: false });
    if (!res) return;
    if (focusTo) setUi({ s: focusTo });
    render();
    if (focusTo) focusLine(focusTo);
    undoToast(pasteSummary(parts), [{ label: 'Vložit jako jeden řádek', run: () => {
      undo();
      const joined = parts.map((p) => p.lines.join(' ')).join(' ');
      const s = song();
      if (!U.has(s.r, lid)) return;
      act({ type: 'setText', variant: s.r[lid].m, x: caret.x.slice(0, caret.start) + joined + caret.x.slice(caret.end) });
      focusLine(lid, caret.start + joined.length);
    } }]);
  }

  function undo() {
    fresh = null;
    history.undo();
    changed(true);
  }
  function redo() {
    fresh = null;
    history.redo();
    changed(true);
  }

  /**
   * Přepnutí pohledu (ui.w jde do odkazu). Z Oblíbených klik na text = Psaní na tom řádku.
   * @param {'e' | 'f' | 'r'} w @param {string} [lid]
   */
  function setView(w, lid) {
    if (view() === w && !lid) return;
    closeSheet();
    if (view() !== w) {
      openCombo = null;
      // Rozepsané pole štítku se po návratu do Psaní neotevře znovu.
      tagField = null;
    }
    history.seal();
    setUi(lid ? { w, s: lid } : { w });
    render();
    dropRoom();
    if (w === 'e') {
      const ui = song().ui;
      const target = ui && ui.s && U.has(song().r, ui.s) ? ui.s : firstLine();
      focusLine(target);
      if (lid && target) {
        if (isNarrow()) keepLineVisible(target);
        else {
          const row = $('editor').querySelector('[data-line="' + target + '"]');
          if (row) row.scrollIntoView({ block: 'center' });
        }
      }
    } else scrollTo(0, 0);
  }

  // ---------- odkaz, schránka, TXT ----------

  /** Uloží poslední změnu a vrátí aktuální odkaz (nikdy starou verzi). */
  async function currentUrl() {
    let url = await store.flush();
    if (!dirty || !url) {
      dirty = true;
      url = await store.save(song());
    }
    return /** @type {string} */ (url);
  }

  /** @param {string} text */
  async function writeClipboard(text) {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('clipboard');
    await navigator.clipboard.writeText(text);
  }

  /** Popisek tlačítka Sdílet (na chvíli „Ukládám…“). @param {string} [text] */
  function shareLabel(text) {
    // Jen popisek vedle ikony (na iPadu a telefonu je vidět jen ikona, stav nese aria-busy).
    const lbl = $('share').querySelector('.lbl');
    if (lbl) lbl.textContent = text || 'Sdílet';
    // Přístupný název odpovídá viditelnému popisku („Ukládám…“), jinak by ho aria-label přebil.
    $('share').setAttribute('aria-label', text || 'Sdílet');
  }

  /** „3 200“ – tisíce oddělené pevnou mezerou. @param {number} n */
  function fmtNumber(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  /**
   * Dialog Sdílet (UX 10.1): počká na poslední změnu, upozorní, co držitel odkazu uvidí, ukáže
   * délku; nad LONG_URL varuje před zkrácením a výrazně nabídne soubor. Schránka, nebo ruční kopie.
   */
  async function share() {
    if (document.querySelector('dialog.share-dialog')) return;
    const btn = /** @type {HTMLButtonElement} */ ($('share'));
    shareLabel('Ukládám…');
    btn.setAttribute('aria-busy', 'true');
    let url;
    try {
      url = await currentUrl();
    } finally {
      btn.removeAttribute('aria-busy');
      shareLabel();
    }
    const s = song();
    const long = LC.codec.isLongUrl(url);
    const field = /** @type {HTMLInputElement} */ (h('input', { type: 'text', className: 'copy-field share-url', readonly: true, value: url, 'aria-label': 'Odkaz na píseň' }));
    const msg = h('p', { className: 'share-msg', role: 'status', 'aria-live': 'polite' });
    /** @type {any} */
    let copiedTimer = null;
    const copyBtn = /** @type {HTMLButtonElement} */ (h('button', {
      type: 'button', className: 'primary share-copy', text: 'Kopírovat odkaz',
      onclick: async () => {
        copied = url;
        try {
          await writeClipboard(url);
          copyBtn.textContent = 'Zkopírováno ✓';
          msg.classList.remove('error');
          msg.textContent = 'Odkaz zkopírován.';
          if (copiedTimer) clearTimeout(copiedTimer);
          copiedTimer = setTimeout(() => (copyBtn.textContent = 'Kopírovat odkaz'), 2000);
        } catch {
          msg.classList.add('error');
          msg.textContent = 'Kopírování se nepovedlo. Odkaz je označený, zkopíruj ho Ctrl+C (na telefonu podržením).';
          field.focus();
          field.select();
        }
      },
    }));
    const nav = /** @type {any} */ (navigator);
    const fileBtn = (/** @type {boolean} */ strong) => h('button', {
      type: 'button', className: strong ? 'primary share-file' : 'linklike share-file', text: strong ? 'Stáhnout soubor s písní' : 'Stáhnout jako soubor',
      title: 'Soubor .lyricon s celým stavem písně; otevře se přes Vložit odkaz nebo soubor', onclick: () => downloadFile(),
    });
    LC.dom.dialog('Sdílet „' + T.songTitle(s) + '“', [
      h('p', { className: 'share-warn' }, [h('span', { className: 'warn-icon', 'aria-hidden': 'true' }, [LC.dom.icon('warn')]), h('span', { text: SHARE_WARN })]),
      h('div', { className: 'share-row' }, [field, copyBtn]),
      msg,
      h('p', { className: 'muted share-len', text: 'Odkaz má ' + fmtNumber(url.length) + ' ' + (url.length === 1 ? 'znak' : url.length <= 4 ? 'znaky' : 'znaků') + '.' }),
      long
        ? h('div', { className: 'share-long' }, [
          h('p', {}, [h('strong', { text: 'Odkaz je dlouhý, ne všude projde.' }), document.createTextNode(' E-mail, chat nebo zkracovač odkazů ho může useknout. Pošli radši soubor s celou písní.')]),
          h('p', { className: 'share-file-row' }, [fileBtn(true), h('span', { className: 'muted', text: ' .lyricon' })]),
        ])
        : h('p', { className: 'share-file-row muted' }, [document.createTextNode('Celý stav i v souboru: '), fileBtn(false)]),
      nav.share && isNarrow() ? h('p', {}, [h('button', { type: 'button', className: 'share-native', text: 'Sdílet…', onclick: () => {
        nav.share({ title: T.songTitle(s), url }).catch(() => {});
      } })]) : null,
      h('p', { className: 'muted share-txt' }, [document.createTextNode('Jen hotový text bez variant: '), h('button', { type: 'button', className: 'linklike', text: 'Stáhnout TXT', onclick: () => downloadTxt() })]),
    ], [{ label: 'Zavřít' }], { className: 'share-dialog' + (long ? ' long' : '') });
    copyBtn.focus();
  }

  /**
   * Stáhne soubor (Blob + <a download>, funguje i z file://).
   * @param {string} name @param {string} text @param {string} type
   * @param {string} [done] text lišty po stažení ('' = bez lišty, hlásí to volající)
   */
  function download(name, text, type, done) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = /** @type {HTMLAnchorElement} */ (h('a', { download: name, className: 'hidden' }));
    a.href = url;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (done !== '') toast.show(done || 'Staženo: ' + name);
  }

  /** Soubor s celým stavem písně `.lyricon` (plán 6.3). */
  function downloadFile() {
    const s = song();
    download(T.fileName(s, '.lyricon'), LC.codec.encodeFile(s), 'application/json');
  }

  /** @param {HTMLElement | null} [anchor] */
  function copyText(anchor = null) {
    txtChoice(anchor, (opts) => void copyTxt(opts), 'Kopírovat text');
  }

  /** @param {Parameters<typeof T.toTxt>[1]} opts */
  async function copyTxt(opts) {
    const txt = T.toTxt(song(), opts);
    try {
      await writeClipboard(txt);
      toast.show('Text zkopírován.');
    } catch {
      manualCopy('Kopírovat text', txt, 'Kopírování se nepovedlo. Text je označený, zkopíruj ho Ctrl+C (na telefonu podržením).');
    }
  }

  /** @param {HTMLElement | null} [anchor] */
  function downloadTxt(anchor = null) {
    txtChoice(anchor, (opts) => {
      const s = song();
      download(T.fileName(s, '.txt'), T.toTxt(s, opts), 'text/plain;charset=utf-8');
    }, 'Stáhnout TXT');
  }

  /** Ruční kopie, když schránka není dostupná (UX 10.4). @param {string} title @param {string} value @param {string} text */
  function manualCopy(title, value, text) {
    const multi = value.includes('\n');
    const field = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (multi
      ? h('textarea', { className: 'copy-field', readonly: true, rows: 10, 'aria-label': title, value })
      : h('input', { type: 'text', className: 'copy-field', readonly: true, 'aria-label': title, value }));
    LC.dom.dialog(title, [h('p', { className: 'copy-msg', text }), field], [{ label: 'Zavřít', primary: true }], { className: 'copy-dialog' });
    field.focus();
    field.select();
  }

  // ---------- otevření písně ----------

  /**
   * Lišty po otevření písně z odkazu nebo souboru (UX 10.3): kopie / nová, pod tím vzkaz k písni
   * a vynechané kombinace.
   * @param {{ kind: string, song: Song, incoming?: Song, warnings: { code: string, count: number }[] }} res
   * @param {boolean} [file] otevřel se soubor
   * @param {boolean} [asCopy] tlačítko Otevřít jako kopii místo sloučení
   */
  function openedNotice(res, file = false, asCopy = false) {
    if (res.kind === 'merge' && res.incoming) {
      pendingMerge = { incoming: res.incoming, file, decoded: { song: res.incoming, warnings: res.warnings } };
      mergeNotice();
      return;
    }
    /** @type {{ text: string, actions?: NoticeAction[], className?: string }[]} */
    const sub = [];
    const dropped = res.warnings.find((w) => w.code === 'combo-dropped');
    if (dropped) sub.push({ text: 'Píseň otevřena, ale ' + T.count(dropped.count, ['kombinace byla poškozená a vynechala', 'kombinace byly poškozené a vynechaly', 'kombinací bylo poškozených a vynechalo']) + ' se.' });
    const n = res.song.n;
    if (n && (res.kind === 'new' || res.kind === 'copy')) {
      const one = n.replace(/\s+/g, ' ').trim();
      const short = [...one].length > 120 ? [...one].slice(0, 119).join('') + '…' : one;
      sub.push({ className: 'song-note', text: (res.song.nb ? 'Vzkaz k písni od ' + res.song.nb + ': ' : 'Vzkaz k písni: ') + short, actions: [{ label: 'Zobrazit', run: () => openSongPanel() }] });
    }
    if (res.kind === 'copy' || (asCopy && res.song.o)) {
      const mine = res.song.o;
      notice('Otevřeno z ' + (file ? 'souboru' : 'odkazu') + ' jako nová kopie „' + res.song.t + '“. Tvoje původní verze zůstala beze změny.', {
        actions: mine && store.urlOf(mine) ? [{ label: 'Otevřít moji verzi', run: () => void switchTo(mine) }] : [], sub,
      });
    } else if (res.kind === 'new') notice('Píseň otevřena z odkazu a uložena do knihovny.', { sub });
    else if (sub.length) notice(sub[0].text, { sub: sub.slice(1) });
    else notice('');
  }

  /**
   * Otevře píseň (odkaz nebo soubor) podle pravidel kap. 4.3. Chyba = dialog (UX 10.4), nic se
   * nezapíše. Nad 300 ms ukáže „Otevírám píseň…“.
   * @param {() => Promise<{ kind: string, song: Song, incoming?: Song, warnings: { code: string, count: number }[] }>} run
   * @param {boolean} [file]
   * @param {boolean} [asCopy] tlačítko Otevřít jako kopii (lišta kopie i pro novou píseň s `o`)
   * @returns {Promise<{ kind: string, song: Song } | null>}
   */
  async function openWith(run, file, asCopy = false) {
    const slow = setTimeout(() => ($('status').textContent = 'Otevírám píseň…'), 300);
    try {
      const res = await run();
      loadSong(res.song);
      openedNotice(res, file, asCopy);
      // Vykreslit hned po loadSong, knihovnu až potom (editor v DOM musí patřit song()).
      render();
      await refreshLibrary();
      return res;
    } catch (e) {
      leaving = false;
      errorDialog(errorOf(e, file));
      return null;
    } finally {
      clearTimeout(slow);
      showStatus(store.status);
    }
  }

  /**
   * Otevře odkaz z adresy (start stránky, Zpět/Vpřed, ručně změněná adresa).
   * @param {string} url @param {string | null} [resume] id písně uložené touto kartou (reload) nebo '*'
   */
  function openLink(url, resume = null) {
    return openWith(() => store.open(url, { resume }));
  }

  /**
   * Otevře ručně vloženou píseň (dialog Vložit odkaz nebo soubor): nový záznam historie, takže
   * Zpět v prohlížeči vrátí předchozí píseň.
   * @param {{ song: Song, warnings: { code: string, count: number }[] }} decoded @param {boolean} file
   */
  async function openManual(decoded, file) {
    await store.flush();
    // Jako u hashchange: úhozy během otevírání patří staré písni a jdou jen do úložiště.
    leaving = true;
    store.detach();
    globalThis.history.pushState(null, '', location.href.split('#')[0]);
    closeLibraryIfOverlay();
    const res = await openWith(() => store.openDecoded(decoded), file);
    if (res) focusLine(firstLine(), 0);
    return res;
  }

  // ---------- sloučení vráceného odkazu do mé verze (UX sloučení) ----------

  /**
   * Lišta nad mou písní po otevření odkazu nebo souboru s ní (UX sloučení 3.1, 8): kolik je v odkazu
   * věcí navíc a sporů, Prohlédnout a sloučit / Otevřít jako kopii. Nic nového → jen informace.
   */
  function mergeNotice() {
    const pm = pendingMerge;
    if (!pm) return;
    const s = song();
    const plan = LC.merge.plan(s, pm.incoming);
    // Dlouhý název zkrácený jako v úvodu dialogu, celý je v hlavičce.
    const shown = s.t.trim() ? '„' + LC.merge.short(s.t.trim()) + '“' : 'Bez názvu';
    if (!plan.items.length && !plan.conflicts.length) {
      pendingMerge = null;
      notice((pm.file ? 'Všechno ze souboru už máš v písni ' : 'Všechno z odkazu už máš v písni ') + shown + '.', { kind: 'merge' });
      return;
    }
    const n = plan.items.length + plan.conflicts.length - plan.lineConflicts;
    const m = plan.lineConflicts;
    const extra = T.count(n, ['věc navíc', 'věci navíc', 'věcí navíc']);
    const lines = T.count(m, ['řádku', 'řádků', 'řádků']);
    const head = (pm.file ? 'Soubor s tvojí písní ' : 'Odkaz na tvoji píseň ') + shown + '. ';
    const text = head + (n && m ? 'Je v něm ' + extra + ' a u ' + lines + ' jiné používané znění.'
      : n ? 'Je v něm ' + extra + '.' : 'Má u ' + lines + ' jiné používané znění.');
    /** @type {{ text: string, actions?: NoticeAction[], className?: string }[]} */
    const sub = [];
    const inc = pm.incoming;
    if (inc.n && inc.n !== s.n) {
      const one = inc.n.replace(/\s+/g, ' ').trim();
      const short = [...one].length > 120 ? [...one].slice(0, 119).join('') + '…' : one;
      sub.push({ className: 'song-note', text: (inc.nb ? 'Vzkaz k písni od ' + inc.nb + ': ' : 'Vzkaz k písni: ') + short });
    }
    const dropped = pm.decoded.warnings.find((w) => w.code === 'combo-dropped');
    if (dropped) sub.push({ text: 'V odkazu ' + T.count(dropped.count, ['kombinace byla poškozená a vynechala', 'kombinace byly poškozené a vynechaly', 'kombinací bylo poškozených a vynechalo']) + ' se.' });
    notice(text, {
      kind: 'merge',
      actions: [
        { label: 'Prohlédnout a sloučit', primary: true, run: () => mergeDialog() },
        { label: 'Otevřít jako kopii', run: () => void openAsCopy() },
      ],
      sub,
      onDismiss: () => {
        pendingMerge = null;
      },
    });
  }

  /** „Otevřít jako kopii“ (UX sloučení 3.1 bod 5): dřívější chování otevření odkazu. */
  async function openAsCopy() {
    const pm = pendingMerge;
    if (!pm) return;
    const open = /** @type {HTMLDialogElement | null} */ (document.querySelector('dialog.merge-dialog[open]'));
    if (open) open.close();
    await store.flush();
    store.detach();
    const res = await openWith(() => store.openCopy(pm.decoded), pm.file, true);
    if (res) focusLine(firstLine(), 0);
  }

  /** Fokus na tlačítko lišty (po zavření dialogu bez sloučení). */
  function focusMergeButton() {
    const b = /** @type {HTMLElement | null} */ ($('notice').querySelector('button.primary'));
    if (b) b.focus();
  }

  /**
   * Dialog „Sloučit do mé verze“ (UX sloučení 3.2, 6, 7): spory (výchozí Moje), položky po částech
   * s checkboxy, Vybrat vše, Sloučit vybrané (n).
   */
  function mergeDialog() {
    const pm = pendingMerge;
    if (!pm || document.querySelector('dialog[open]')) return;
    const s = song();
    const plan = LC.merge.plan(s, pm.incoming);
    if (!plan.items.length && !plan.conflicts.length) {
      mergeNotice();
      return;
    }
    const uid = Math.random().toString(36).slice(2, 8);
    const byId = new Map(plan.items.map((it) => [it.id, it]));
    /** Zaškrtnuté položky (bez zamčených). */
    const checked = new Set(plan.items.filter((it) => !it.disabled).map((it) => it.id));
    /** Spory přepnuté na Z odkazu. @type {Set<string>} */
    const take = new Set();
    /** @type {Map<string, { box: HTMLInputElement, row: HTMLElement, reason: HTMLElement }>} */
    const rows = new Map();
    const from = pm.file ? 'Ze souboru' : 'Z odkazu';
    const q = (/** @type {string} */ x) => '„' + LC.merge.short(x) + '“';

    const intro = h('p', { id: 'mi-' + uid, className: 'merge-intro', text: (pm.file ? 'Ze souboru' : 'Z odkazu') + ' se do písně „' + LC.merge.short(s.t.trim() || 'Bez názvu') + '“ přidá jen to, co v ní chybí. Nic se nesmaže ani nepřepíše.' });
    const fine = h('p', { className: 'merge-fine muted', text: 'Může jít i o věci, které ve tvé verzi mezitím ubyly – ty odškrtni.' });
    const body = h('div', { className: 'merge-body' }, [intro, fine]);

    // Spory.
    if (plan.conflicts.length) {
      body.append(h('h3', { text: 'Které znění používat (' + plan.conflicts.length + ')' }));
      plan.conflicts.forEach((c, k) => {
        const name = 'mc-' + uid + '-' + k;
        const lyric = c.kind === 'main';
        const choice = (/** @type {'mine' | 'theirs'} */ v, /** @type {string} */ label, /** @type {string} */ text) => h('label', { className: 'merge-choice' }, [
          h('input', {
            type: 'radio', name, value: v, checked: v === 'mine', dataset: { focus: 'merge-c:' + c.id + ':' + v },
            onchange: () => {
              if (v === 'theirs') take.add(c.id);
              else take.delete(c.id);
              sync();
            },
          }),
          h('span', { className: 'merge-choice-body' }, [
            h('span', { className: 'merge-label', text: label }),
            h('span', { className: lyric ? 'merge-text' : 'merge-plain', text: q(text), title: text }),
          ]),
        ]);
        body.append(h('fieldset', { className: 'merge-conflict' }, [
          h('legend', { text: c.legend }),
          choice('mine', 'Moje', c.mine),
          choice('theirs', from + (c.theirsNew ? ' · nové znění' : '') + (c.theirsDecided ? ' (u spoluautora rozhodnuto)' : ''), c.theirs),
        ]));
      });
    }

    // Položky.
    /** @type {HTMLInputElement | null} */
    let all = null;
    if (plan.items.length) {
      all = /** @type {HTMLInputElement} */ (h('input', { type: 'checkbox', className: 'merge-all-box', dataset: { focus: 'merge-all' }, onchange: () => toggleAll() }));
      body.append(h('div', { className: 'merge-add-head' }, [
        h('h3', { text: 'Co přidat (' + plan.items.length + ')' }),
        h('label', { className: 'merge-all' }, [all, h('span', { text: 'Vybrat vše' })]),
      ]));
      let group = '';
      for (const it of plan.items) {
        if (it.group !== group) {
          group = it.group;
          body.append(h('h4', { className: 'merge-group' + (group.startsWith('p:') || group.startsWith('np:') ? ' part' : ''), text: it.groupTitle }));
        }
        const did = 'md-' + uid + '-' + rows.size;
        const reason = h('span', { className: 'merge-reason' });
        const box = /** @type {HTMLInputElement} */ (h('input', {
          type: 'checkbox', checked: checked.has(it.id), 'aria-describedby': did, dataset: { focus: 'merge-i:' + it.id },
          onchange: () => {
            if (box.checked) checked.add(it.id);
            else checked.delete(it.id);
            sync();
          },
        }));
        const meta = h('span', { className: 'merge-meta', id: did }, [
          ...it.meta.map((x, i) => h('span', { className: x.startsWith('♥') ? 'merge-heart' : '', text: (i ? ' · ' : '') + x })),
          reason,
        ]);
        const row = h('label', { className: 'merge-item' }, [
          box,
          h('span', { className: 'merge-item-body' }, [
            h('span', { className: 'merge-label', text: it.label, title: it.full }),
            ...(it.text !== undefined ? [h('span', { className: 'merge-text', text: q(it.text), title: it.text })] : []),
            meta,
          ]),
        ]);
        rows.set(it.id, { box, row, reason });
        body.append(row);
      }
    }
    const live = h('p', { className: 'sr-only', 'aria-live': 'polite' });
    const none = h('p', { className: 'merge-none muted hidden', text: 'Nic není vybrané.' });
    body.append(live);

    let merged = false;
    const dlg = LC.dom.dialog('Sloučit do mé verze', [body, none], [
      { label: 'Otevřít jako kopii', run: () => void openAsCopy() },
      { label: 'Zrušit' },
      { label: 'Sloučit vybrané', primary: true, run: () => doMerge() },
    ], {
      className: 'merge-dialog',
      onClose: () => {
        clearTimeout(liveTimer);
        if (!merged) focusMergeButton();
      },
    });
    dlg.setAttribute('aria-describedby', intro.id);
    const h2 = /** @type {HTMLElement} */ (dlg.querySelector('h2'));
    const head = h('div', { className: 'merge-head' });
    dlg.insertBefore(head, h2);
    head.append(h2, h('button', { type: 'button', className: 'close icon', 'aria-label': 'Zavřít', title: 'Zavřít', onclick: () => dlg.close() }, [LC.dom.icon('x')]));
    const btns = /** @type {HTMLElement[]} */ ([...dlg.querySelectorAll('.dialog-buttons button')]);
    btns[0].classList.add('plain', 'merge-copy');
    const go = btns[2];
    go.classList.add('merge-go');

    let liveTimer = /** @type {any} */ (0);
    /** Zamčení podle sporů a závislostí kombinací, počet, Vybrat vše. */
    function sync() {
      const locked = new Set();
      for (const c of plan.conflicts) if (take.has(c.id) && c.needs && byId.has(c.needs)) locked.add(c.needs);
      const on = (/** @type {string} */ id) => checked.has(id) || locked.has(id);
      for (const it of plan.items) {
        const r = /** @type {{ box: HTMLInputElement, row: HTMLElement, reason: HTMLElement }} */ (rows.get(it.id));
        let why = it.disabled || '';
        if (!why && locked.has(it.id)) why = 'Potřebné pro volbu výš';
        if (!why) {
          const miss = it.needs.filter((n) => !on(n)).map((n) => /** @type {{ label: string }} */ (byId.get(n)));
          if (miss.length) {
            why = 'Potřebuje: ' + miss.map((x) => x.label).join(', ');
            checked.delete(it.id);
          }
        }
        r.box.checked = it.disabled ? false : on(it.id);
        r.box.disabled = !!why;
        r.row.classList.toggle('disabled', !!why);
        r.reason.textContent = why ? (it.meta.length ? ' · ' : '') + why : '';
      }
      if (all) {
        const free = plan.items.filter((it) => !rows.get(it.id)?.box.disabled);
        const n = free.filter((it) => checked.has(it.id)).length;
        all.checked = free.length > 0 && n === free.length;
        all.indeterminate = n > 0 && n < free.length;
        all.setAttribute('aria-checked', all.indeterminate ? 'mixed' : String(all.checked));
        all.disabled = !free.length;
      }
      const n = LC.merge.changes(plan, checked, take);
      go.textContent = 'Sloučit vybrané (' + n + ')';
      go.setAttribute('aria-disabled', String(n === 0));
      none.classList.toggle('hidden', n > 0);
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => (live.textContent = 'Vybráno ' + n), 500);
    }

    /** Vybrat vše: přepne všechny povolené položky (i ty, které se zaškrtnutím odemknou). */
    function toggleAll() {
      const free = () => plan.items.filter((it) => !rows.get(it.id)?.box.disabled);
      const allOn = free().every((it) => checked.has(it.id));
      if (allOn) for (const it of free()) checked.delete(it.id);
      else {
        for (let guard = 0; guard < 4; guard++) {
          for (const it of free()) checked.add(it.id);
          sync();
        }
      }
      sync();
    }

    function doMerge() {
      if (!pm || LC.merge.changes(plan, checked, take) === 0) return;
      const cur = song();
      const res = LC.merge.apply(cur, pm.incoming, { items: checked, take });
      const before = res.changed;
      if (!act(() => res.song)) return;
      merged = true;
      pendingMerge = null;
      dlg.close();
      notice('');
      undoToast('Sloučeno do tvé verze: ' + T.count(before, ['změna', 'změny', 'změn']) + (pm.file ? ' ze souboru.' : ' z odkazu.'));
      lastMerge = { lines: res.lines, changed: before };
      flashLines(res.lines);
      const undoBtn = /** @type {HTMLElement | null} */ ($('toast').querySelector('button'));
      if (undoBtn) undoBtn.focus({ preventScroll: true });
    }

    sync();
    live.textContent = '';
    const first = /** @type {HTMLElement | null} */ (dlg.querySelector('.merge-conflict input') || all);
    if (first) first.focus();
  }

  /** Výsledek posledního sloučení (háček pro smoke). @type {{ lines: string[], changed: number } | null} */
  let lastMerge = null;

  /** Záblesk změněných řádků po sloučení (UX sloučení 3.3 bod 5). @param {string[]} lids */
  function flashLines(lids) {
    for (const lid of lids) {
      const row = $('editor').querySelector('[data-line="' + CSS.escape(lid) + '"]');
      if (!row) continue;
      row.classList.add('flash');
      setTimeout(() => row.classList.remove('flash'), 1500);
    }
  }

  /** Vložit odkaz nebo soubor ručně (UX 10.2): celá URL (i cizí file://), část za #, nebo soubor .lyricon. */
  function importDialog() {
    const err = h('div', { className: 'import-error hidden', role: 'alert' });
    const showErr = (/** @type {{ title: string, text: string }} */ x) => {
      err.replaceChildren(h('strong', { text: x.title }), document.createTextNode(x.text ? ' ' + x.text : ''));
      err.classList.remove('hidden');
    };
    const input = /** @type {HTMLInputElement} */ (h('input', {
      type: 'text', className: 'import-link', 'aria-label': 'Odkaz na píseň', placeholder: 'https://…#lc1… nebo jen lc1…', autocomplete: 'off', spellcheck: 'false',
      onkeydown: (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void openInput();
        }
      },
      oninput: () => err.classList.add('hidden'),
    }));
    const picker = /** @type {HTMLInputElement} */ (h('input', {
      type: 'file', className: 'hidden import-file', accept: FILE_ACCEPT, 'aria-label': 'Soubor s písní',
      onchange: () => {
        const f = picker.files && picker.files[0];
        if (f) void openFile(f);
        picker.value = '';
      },
    }));
    let busy = false;
    const openInput = async () => {
      const v = input.value.trim();
      if (!v || busy) {
        input.focus();
        return;
      }
      busy = true;
      try {
        const decoded = await LC.codec.decode(v);
        dlg.close();
        await openManual(decoded, false);
      } catch (e) {
        showErr(errorOf(e));
        input.focus();
      } finally {
        busy = false;
      }
    };
    const openFile = async (/** @type {File} */ f) => {
      if (busy) return;
      busy = true;
      try {
        if (f.size > LC.backup.MAX_BYTES) throw new U.LcError('too-large');
        // Záloha knihovny vložená sem: místo chyby potvrzení obnovení (UX v1.1 7.3).
        const any = LC.backup.decodeAny(await f.text());
        dlg.close();
        if (any.kind === 'library') confirmRestore(any, true);
        else await openManual(any.decoded, true);
      } catch (e) {
        showErr(errorOf(e, true));
      } finally {
        busy = false;
      }
    };
    const drop = h('div', { className: 'drop-zone' }, [
      document.createTextNode('nebo '),
      h('button', { type: 'button', className: 'pick-file', text: 'Vybrat soubor .lyricon', onclick: () => picker.click() }),
      h('span', { className: 'muted', text: ' (lze i přetáhnout)' }),
      picker,
    ]);
    const dlg = LC.dom.dialog('Otevřít píseň z odkazu', [
      h('p', { text: 'Vlož odkaz, který ti někdo poslal:' }),
      input,
      drop,
      err,
    ], [
      { label: 'Zrušit' },
      { label: 'Otevřít', primary: true, run: () => void openInput() },
    ], { className: 'import-dialog' });
    // Přetažení souboru kamkoli do dialogu.
    dlg.addEventListener('dragover', (e) => {
      e.preventDefault();
      dlg.classList.add('dragging');
    });
    dlg.addEventListener('dragleave', (e) => {
      if (e.target === dlg) dlg.classList.remove('dragging');
    });
    dlg.addEventListener('drop', (e) => {
      e.preventDefault();
      dlg.classList.remove('dragging');
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) void openFile(f);
    });
    input.focus();
  }

  // ---------- úložiště a záloha (v1.1: UX 2.2, 7, 8; tech kap. 6, 7) ----------

  /** Oba druhy souborů (soubor s písní i záloha knihovny) ve všech vstupech; rozliší se podle `format`. */
  const FILE_ACCEPT = '.lyricon,.lyricon-knihovna,application/json,text/plain';
  /** Výsledek posledního obnovení (háček pro smoke). */
  /** @type {{ added: number, same: number, copies: number, broken: number, failed: number } | null} */
  let lastRestore = null;

  /** „26. 12. 2026“ @param {number} ms */
  function fullDate(ms) {
    const d = new Date(ms);
    return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear();
  }

  /** Počet vlastních písní (ne z odkazu) v knihovně. */
  function ownSongs() {
    return library.filter((x) => !x.f).length;
  }

  /**
   * Výsledek žádosti o trvalé úložiště: po zamítnutí nejvýš jedna lišta za život prohlížeče
   * (UX v1.1 8), a jen když nahoře zrovna nic jiného není (nepřekryje souběh ani otevření odkazu).
   * @param {boolean | null} res
   */
  function persistResult(res) {
    const row = document.querySelector('.storage-dialog .persist-row');
    if (row && res !== null) void paintPersist();
    if (res !== false || !persist.tipDue(ownSongs())) return;
    if (!$('notice').classList.contains('hidden')) return;
    if (cloud && cloud.connected()) return;
    notice('Prohlížeč může písně při nedostatku místa smazat. Ulož si je ' + (cloud && cloud.googleAvailable() ? 'na Google Disk, ' : '') + 'do GitHubu nebo do souboru.', {
      kind: 'persist-tip',
      actions: [{ label: 'Úložiště a záloha', run: () => {
        persist.tipDone();
        notice('');
        storageDialog();
      } }],
      onDismiss: () => persist.tipDone(),
    });
  }

  /** Řádek Trvalé úložiště prohlížeče v sekci Toto zařízení (UX v1.1 8). */
  async function paintPersist() {
    const on = await persist.persisted();
    const row = document.querySelector('.storage-dialog .persist-row');
    const hint = document.querySelector('.storage-dialog .persist-hint');
    if (!row || !hint) return;
    const section = /** @type {HTMLElement} */ (row.parentElement);
    section.classList.toggle('hidden', on === null);
    row.replaceChildren(
      document.createTextNode('Trvalé úložiště prohlížeče: '),
      on ? h('span', { className: 'ok', text: '✓ zapnuté' }) : h('span', { text: 'nepovolené.' }),
    );
    const standalone = matchMedia('(display-mode: standalone)').matches;
    // S GitHubem nevadí, dokud ukládá (offline není chyba); bez něj co udělat (UX v1.0 kap. 8).
    const foot = cloud && cloud.connected() ? cloud.footer() : null;
    const cn = (cloud && cloud.names()) || LC.ghui.NAMES.github;
    hint.textContent = on ? '' : foot ? (foot.error || foot.authBad ? 'Dokud ' + cn.nom + ' neukládá, jsou nové změny jen v tomto prohlížeči.' : 'Nevadí – písně jsou uložené ' + cn.loc + '.')
      : 'Prohlížeč může písně smazat, když dojde místo. ' + (!cloud ? 'Občas si stáhni zálohu knihovny.'
        // Kde je přihlášení přes GitHub, vede na něj; file:// a bez konfigurace token.
        : cloud.googleAvailable() ? 'Přihlas se přes Google nebo GitHub, nebo si občas stáhni zálohu knihovny.'
        : cloud.loginAvailable() ? 'Přihlas se přes GitHub nebo si občas stáhni zálohu knihovny.' : 'Připoj GitHub nebo si občas stáhni zálohu knihovny.') +
        (installable && !standalone ? ' Tip: nainstaluj si Lyricon jako aplikaci.' : '');
    hint.classList.toggle('hidden', !!on);
  }

  /**
   * Dialog Úložiště a záloha (UX v1.1 2.2, v2.0 5.5): GitHub (src/ghui.js), záloha do souboru,
   * Toto zařízení. @param {string} [view] pohled sekce GitHub (např. 'token' = Vyměnit token)
   */
  function storageDialog(view) {
    if (document.querySelector('dialog[open]')) return;
    closeLibraryIfOverlay();
    const err = h('div', { className: 'restore-error hidden', role: 'alert' });
    const msg = h('p', { className: 'backup-msg muted', role: 'status', 'aria-live': 'polite' });
    const showErr = (/** @type {{ title: string, text: string }} */ x) => {
      err.replaceChildren(h('strong', { text: x.title }), document.createTextNode(x.text ? ' ' + x.text : ''));
      err.classList.remove('hidden');
    };
    let busy = false;
    const restoreFile = async (/** @type {File} */ f) => {
      if (busy) return;
      busy = true;
      err.classList.add('hidden');
      try {
        if (f.size > LC.backup.MAX_BYTES) throw new U.LcError('too-large');
        const any = LC.backup.decodeAny(await f.text());
        dlg.close();
        if (any.kind === 'library') {
          confirmRestore(any, false);
          return;
        }
        // Soubor s jednou písní: otevře se jako píseň z odkazu (UX v1.1 7.3).
        const res = await openManual(any.decoded, true);
        if (!res || res.kind === 'merge') return;
        const mine = res.song.o;
        if (res.kind === 'copy') {
          notice('Byl to soubor s jednou písní, otevřela se jako nová kopie „' + res.song.t + '“. Tvoje původní verze zůstala beze změny.', {
            actions: mine && store.urlOf(mine) ? [{ label: 'Otevřít moji verzi', run: () => void switchTo(mine) }] : [],
          });
        } else if (res.kind === 'same') notice('Byl to soubor s jednou písní. Ta už v knihovně je, otevřela se.');
        else notice('Byl to soubor s jednou písní, otevřela se jako nová píseň.');
      } catch (e) {
        showErr(errorOf(e, true));
      } finally {
        busy = false;
      }
    };
    const picker = /** @type {HTMLInputElement} */ (h('input', {
      type: 'file', className: 'hidden restore-file', accept: FILE_ACCEPT, 'aria-label': 'Soubor se zálohou knihovny',
      onchange: () => {
        const f = picker.files && picker.files[0];
        if (f) void restoreFile(f);
        picker.value = '';
      },
    }));
    const ghSlot = h('div');
    // Systémové Sdílet… jen na dotykovém zařízení, kde prohlížeč soubor zálohy sdílet dovolí.
    const shareBackup = canShareBackup();
    const dlg = LC.dom.dialog('Úložiště a záloha', [
      cloud ? ghSlot : h('p', { className: 'storage-lead', text: 'Písně jsou zatím jen v tomto prohlížeči.' }),
      h('section', { className: 'backup-section' }, [
        h('h3', { text: 'Záloha do souboru' }),
        h('p', { className: 'muted', text: 'Jeden soubor se všemi písněmi. Obnovení nic nesmaže, jen přidá, co v knihovně chybí.' }),
        h('div', { className: 'backup-row' }, [
          h('button', {
            type: 'button', className: 'backup-download', text: shareBackup ? 'Uložit zálohu knihovny…' : 'Stáhnout zálohu knihovny',
            onclick: (/** @type {Event} */ e) => void downloadBackup(msg, /** @type {HTMLButtonElement} */ (e.currentTarget), shareBackup),
          }),
          h('button', { type: 'button', className: 'backup-restore', text: 'Obnovit ze zálohy…', onclick: () => picker.click() }),
          picker,
        ]),
        msg,
        err,
      ]),
      persist.supported ? h('section', { className: 'device-section hidden' }, [
        h('h3', { text: 'Toto zařízení' }),
        h('p', { className: 'persist-row' }),
        h('p', { className: 'persist-hint muted hidden' }),
      ]) : null,
      // Zavřít sekundární: nesoupeří s Přihlásit přes GitHub.
    ], [{ label: 'Zavřít' }], { className: 'storage-dialog' });
    // Záloha přetažená do dialogu (UX v1.1 7.2).
    dlg.addEventListener('dragover', (e) => {
      e.preventDefault();
      dlg.classList.add('dragging');
    });
    dlg.addEventListener('dragleave', (e) => {
      if (e.target === dlg) dlg.classList.remove('dragging');
    });
    dlg.addEventListener('drop', (e) => {
      e.preventDefault();
      dlg.classList.remove('dragging');
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) void restoreFile(f);
    });
    if (cloud) ghSlot.replaceWith(cloud.section(/** @type {HTMLDialogElement} */ (dlg), view));
    if (persist.supported) void paintPersist();
    // První fokus: hlavní tlačítko (UX v1.0 9), ve Vyměnit token pole tokenu.
    // Návrat z GitHubu: fokus na nadpis dialogu (UX v2.0 10).
    const h2 = /** @type {HTMLElement} */ (dlg.querySelector('h2'));
    if (view === 'login' && !dlg.querySelector('.gd-login, .gh-login, .gh-start')) {
      h2.tabIndex = -1;
      h2.focus();
    } else /** @type {HTMLElement} */ (dlg.querySelector('#gh-token, .gd-login, .gh-login, .gh-start, .gh-sync, .gh-change, .backup-download')).focus();
  }

  /**
   * Po synchronizaci: knihovna znovu a otevřená píseň, kterou synchronizace změnila (krok 3; lišty
   * kopií a „změněno na jiném zařízení“ přijdou v kroku 4). @param {Awaited<ReturnType<ReturnType<typeof LC.sync.createSync>['run']>>} res
   */
  async function synced(res) {
    openRec = readRec(song().id);
    // Píseň s fokusem v knihovně (nebo s otevřenou nabídkou ⋯), kterou synchronizace smazala: fokus
    // přeskočí na sousední, čtečka se jednou dozví proč. Otevřenou píseň hlásí lišta.
    const fk = focusedLibSong();
    const goneT = fk && fk !== song().id && res.deletedLocal.includes(fk) ? (library.find((x) => x.id === fk) || { t: '' }).t.trim() || 'Bez názvu' : null;
    await refreshLibrary();
    if (goneT !== null) announce('Píseň „' + goneT + '“ smazaná synchronizací.');
    if (!dirty) return;
    const id = song().id;
    const merged = res.merged.find((m) => m.id === id);
    if (merged) await switchTo(merged.into, { replace: true });
    else if (res.copies.some((c) => c.from === id)) {
      // Souběžná úprava: verze z GitHubu je pod původním id, úpravy z tohoto zařízení v kopii –
      // editor zůstane u nich a lišta nabídne verzi z jiného zařízení (UX v1.0 5).
      const c = /** @type {{ id: string }} */ (res.copies.find((x) => x.from === id));
      await switchTo(c.id, { replace: true });
      conflictNotice(song().t, id);
    } else if (res.deletedLocal.includes(id)) {
      const t = T.songTitle(song());
      const next = library[0];
      if (next) await switchTo(next.id, { replace: true });
      else await newSong(undefined, { replace: true });
      notice('Píseň „' + t + '“ byla smazána na jiném zařízení. ' + goneWhere(), { kind: 'gone' });
    } else if (res.joined.includes(id)) await remoteUpdate(id, true);
    else if (res.downloaded.includes(id) || res.restored.includes(id)) await remoteUpdate(id);
  }

  /**
   * Synchronizace přinesla novou verzi otevřené písně z jiného zařízení (UX v1.0 4.3, tech 4.2).
   * Nic rozepsaného: editor se přenačte a lišta to řekne. Uživatel právě píše: do textu se nic
   * nevpisuje – lišta nabídne Načíst změny, a když dopíše dřív, uloží se jeho stav jako kopie.
   * `joined` = synchronizace souběžné úpravy sloučila (lišta to řekne jinou větou).
   * @param {string} id @param {boolean} [joined]
   */
  async function remoteUpdate(id, joined = false) {
    remoteChanged.add(id);
    // Čekající změna obsahu (i úprava od AI, která lastEdit nenastavuje) se nesmí zahodit: stejně
    // jako při psaní lišta nabídne Načíst změny a zápis udělá kopii.
    const typing = Date.now() - lastEdit < TYPING_MS || composing || store.contentPending;
    if (typing) {
      notice('Píseň se mezitím změnila na jiném zařízení.', {
        kind: 'elsewhere',
        actions: [{ label: 'Načíst změny', primary: true, run: () => void reloadRemote(id, joined) }],
      });
      return;
    }
    // Čeká jen změna pohledu nebo výběru (změna obsahu = typing výše): zahodit, jinak by její zápis
    // udělal z písně kopii.
    if (!store.idle) store.drop();
    await reloadRemote(id, joined);
  }

  /** @param {string} id @param {boolean} [joined] */
  async function reloadRemote(id, joined = false) {
    await reloadFromStorage(id);
    if (song().id === id && !store.changedElsewhere(id)) {
      remoteChanged.delete(id);
      notice(joined ? 'Píseň byla sloučena se změnami z jiného zařízení.' : 'Píseň byla aktualizována z jiného zařízení.', { kind: 'updated' });
    }
  }

  /** Odpojit a smazat písně i z tohoto zařízení (UX v1.0 6.1): cizí nebo sdílený počítač. */
  async function deleteAllSongs() {
    await store.flush();
    const lib = await store.library();
    for (const x of lib.songs) store.remove(x.song.id);
    for (const b of lib.broken) store.remove(b.key.slice(LC.store.SONG_PREFIX.length));
    library = [];
    await newSong(undefined, { replace: true });
    await refreshLibrary();
  }

  /**
   * Stáhne zálohu celé knihovny (UX v1.1 7.1), na telefonu ji pošle přes systémové Sdílet… a
   * požádá o trvalé úložiště.
   * @param {HTMLElement} msg @param {HTMLButtonElement} btn @param {boolean} share
   */
  async function downloadBackup(msg, btn, share) {
    if (btn.getAttribute('aria-disabled') === 'true') return;
    // Žádost hned z kliknutí, ne až po čtení knihovny (Firefox bere jen čerstvou akci uživatele).
    const asked = persist.request();
    // Během čtení a systémové nabídky druhý klik nic nedělá; aria-disabled, ať fokus zůstane.
    btn.setAttribute('aria-disabled', 'true');
    try {
      await store.flush();
      const lib = await store.library();
      const songs = lib.songs.map((x) => x.song);
      if (!songs.length) {
        msg.textContent = 'Knihovna je prázdná – zatím není co zálohovat.';
      } else {
        const n = T.count(songs.length, ['píseň', 'písně', 'písní']);
        const broken = lib.broken.length ? ' ' + T.count(lib.broken.length, ['poškozený záznam', 'poškozené záznamy', 'poškozených záznamů']) + ' v ní není.' : '';
        const name = LC.backup.fileName();
        const text = LC.backup.encodeLibrary(songs);
        let how = 'Záloha knihovny stažena (' + n + ').';
        let save = true;
        if (share) {
          try {
            // Bez `text`: některé cíle by ho přidaly jako zvláštní poznámku nebo soubor.
            await navigator.share({ files: [new File([text], name, { type: 'application/json' })], title: 'Záloha knihovny Lyricon' });
            how = 'Záloha knihovny odeslána přes Sdílet (' + n + ').';
            save = false;
          } catch (e) {
            // Zavřená nabídka: nic. Jiné selhání (vypršela akce uživatele…): stáhnout.
            if (e instanceof DOMException && e.name === 'AbortError') {
              how = '';
              save = false;
            } else how = 'Sdílení se nepovedlo, záloha se místo toho stáhla (' + n + ').';
          }
        }
        if (save) download(name, text, 'application/json', '');
        if (how) msg.textContent = how + broken;
      }
    } finally {
      btn.removeAttribute('aria-disabled');
      // Po systémové nabídce fokus zpět na tlačítko, pokud je dialog pořád otevřený.
      if (share && btn.isConnected && btn.closest('dialog[open]')) btn.focus();
    }
    persistResult(await asked);
  }

  /**
   * Jde zálohu poslat přes systémové Sdílet…? Jen na dotykovém zařízení a se zkušebním souborem
   * stejného jména a typu jako skutečná záloha (příponu kvůli Androidu neměnit).
   */
  function canShareBackup() {
    try {
      return matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function' && typeof navigator.share === 'function' &&
        navigator.canShare({ files: [new File([''], LC.backup.fileName(), { type: 'application/json' })] });
    } catch {
      return false;
    }
  }

  /**
   * Potvrzení před obnovením (UX v1.1 7.2). `fromImport`: záloha přišla přes Vložit odkaz nebo
   * soubor / přetažení na stránku (UX 7.3).
   * @param {{ exported: number | null, songs: Song[], broken: number }} any @param {boolean} fromImport
   */
  function confirmRestore(any, fromImport) {
    const n = any.songs.length;
    const what = any.exported ? 'Záloha z ' + fullDate(any.exported) : 'Záloha';
    const dlg = LC.dom.dialog('Obnovit ze zálohy', [
      fromImport ? h('p', { text: 'Tohle je záloha celé knihovny, ne soubor s jednou písní.' }) : null,
      h('p', { className: 'restore-summary', text: n
        ? what + ' obsahuje ' + T.count(n, ['píseň', 'písně', 'písní']) + '. Přidají se do knihovny, nic se nesmaže.'
        : what + ' neobsahuje žádnou píseň, kterou by šlo obnovit.' }),
      any.broken ? h('p', { className: 'muted', text: T.count(any.broken, ['píseň je v záloze poškozená a vynechá se.', 'písně jsou v záloze poškozené a vynechají se.', 'písní je v záloze poškozených a vynechá se.']) }) : null,
    ], n
      ? [{ label: 'Zrušit' }, { label: 'Obnovit', primary: true, run: (close) => {
        close();
        void restore(any);
      } }]
      : [{ label: 'Zavřít', primary: true }], { className: 'restore-dialog' });
    /** @type {HTMLElement} */ (dlg.querySelector('.dialog-buttons .primary')).focus();
  }

  /**
   * Obnovení = sloučení bez přepsání (tech v1.1 kap. 6): nové písně a kopie se zapíšou vedle
   * stávajících, nic se nemaže ani nemění.
   * @param {{ exported: number | null, songs: Song[], broken: number }} any
   */
  async function restore(any) {
    await store.flush();
    const lib = await store.library();
    const plan = LC.backup.merge(lib.songs.map((x) => x.song), any.songs, {
      now: any.exported || Date.now(),
      reserved: lib.broken.map((b) => b.key.slice(LC.store.SONG_PREFIX.length)),
    });
    // Zápis jen na volné klíče: píseň, kterou mezitím uložila jiná karta, se nepřepíše.
    const res = await LC.backup.write(plan, {
      putNew: (s) => store.putNew(s),
      read: async (id) => {
        const url = store.urlOf(id);
        try {
          return url ? (await LC.codec.decode(url)).song : null;
        } catch {
          return null;
        }
      },
      now: any.exported || Date.now(),
    });
    const { added, copies, failed } = res;
    lastRestore = { added, same: plan.same + res.same, copies, broken: any.broken, failed };
    if (cloud && added + copies > 0) cloud.edited();
    await refreshLibrary();
    notice(LC.backup.summary(lastRestore), { kind: 'restore', error: failed > 0 });
  }

  /** Píše se do prvku? (tam je ? obyčejný znak) @param {Element | null} el */
  function isEditable(el) {
    return !!el && (el.matches('input, textarea, select') || /** @type {HTMLElement} */ (el).isContentEditable);
  }

  /** Klávesové zkratky celé aplikace (UX 12). @param {KeyboardEvent} e */
  function globalKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (document.querySelector('dialog[open]')) return;
    if (mod && !e.altKey && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && !e.altKey && k === 'y') {
      e.preventDefault();
      redo();
    } else if (mod && e.shiftKey && k === 's') {
      e.preventDefault();
      void share();
    } else if (mod && !e.altKey && !e.shiftKey && k === 'k') {
      e.preventDefault();
      if (view() === 'e') saveCombo();
    } else if (mod && e.key === '\\') {
      e.preventDefault();
      setLibrary(!libraryOpen());
    } else if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyR') {
      // Rýmy (UX Rýmy 5): podle e.code, na Macu ⌥R píše ®.
      e.preventDefault();
      if (view() === 'e') openRhymes();
    } else if (e.altKey && !mod && e.shiftKey && e.code === 'KeyK') {
      // Zobrazit akordy (jen v písni s akordy, UX akordů 4.4); podle e.code, na Macu ⌥⇧K píše jiný znak.
      e.preventDefault();
      if (chordView(song()).has) toggleChordView();
    } else if (e.altKey && !mod && e.shiftKey && e.code === 'KeyP') {
      // Zobrazit důraz kdekoli v aplikaci (UX přízvuků 3.7); podle e.code, na Macu ⌥⇧P píše ∏.
      e.preventDefault();
      toggleStressView();
    } else if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyN') {
      // Nápověda k důrazu a slabikám (UX nápovědy): otevře / zavře, fokus zůstane v textu.
      e.preventDefault();
      if (helpOpen && view() === 'e') closeHelp(false);
      else openHelp(null);
    } else if (e.altKey && !mod && !e.shiftKey && e.code === 'KeyU') {
      e.preventDefault();
      storageDialog();
    } else if (e.altKey && !mod && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3')) {
      e.preventDefault();
      setView(e.code === 'Digit1' ? 'e' : e.code === 'Digit2' ? 'f' : 'r');
    } else if (e.key === '?' && !mod && !e.altKey && !isEditable(/** @type {Element | null} */ (e.target))) {
      e.preventDefault();
      helpDialog();
    } else if (e.key === 'Escape') {
      if (e.defaultPrevented) return;
      if (LC.dom.closeMenu()) return;
      if (closeHelp(true)) return;
      if (closeSheet(true)) return;
      if (marks(song()).length) {
        clearMarks();
        return;
      }
      if (openCombo) {
        closeCombo();
        return;
      }
      if (libraryOpen() && !matchMedia(WIDE).matches) setLibrary(false);
    }
  }

  async function start() {
    $('undo').addEventListener('click', undo);
    $('redo').addEventListener('click', redo);
    $('share').addEventListener('click', () => void share());
    $('song-note').addEventListener('click', () => openSongPanel());
    $('txt').addEventListener('click', () => downloadTxt($('txt')));
    $('help').addEventListener('click', () => helpDialog());
    $('stress-view').addEventListener('click', () => toggleStressView());
    $('stress-help').addEventListener('click', () => (helpOpen ? closeHelp(true) : openHelp($('stress-help'))));
    $('chords').addEventListener('click', () => openChordPop());
    // iPad 760–1099 px: TXT a Klávesové zkratky v nabídce ⋯ Další akce (redesign kap. 2).
    $('more-tools').addEventListener('click', (e) => LC.dom.openMenu(/** @type {HTMLElement} */ (e.currentTarget), [
      { label: 'Stáhnout TXT', icon: 'file', run: () => setTimeout(() => downloadTxt($('more-tools')), 0) },
      { label: 'Klávesové zkratky', icon: 'keyboard', run: () => helpDialog() },
    ], 'Další akce'));
    LC.dom.hydrateIcons(document);
    $('lib-toggle').addEventListener('click', () => setLibrary(!libraryOpen()));
    $('ai-ind').addEventListener('click', () => ai.openDialog());
    // Pauza psaní pro zápis AI (UX MCP 4.5) a výběr pro Rýmy.
    document.addEventListener('keydown', () => (lastInput = Date.now()), true);
    document.addEventListener('input', () => (lastInput = Date.now()), true);
    document.addEventListener('compositionstart', () => (composing = true), true);
    document.addEventListener('compositionend', () => {
      composing = false;
      lastInput = Date.now();
    }, true);
    document.addEventListener('selectionchange', () => trackSelection());
    document.addEventListener('input', () => {
      trackSelection();
      paintRhyme();
    });
    $('backdrop').addEventListener('click', () => setLibrary(false));
    document.querySelectorAll('button[data-view]').forEach((b) => b.addEventListener('click', () => setView(/** @type {'e' | 'f' | 'r'} */ (/** @type {HTMLElement} */ (b).dataset.view))));
    $('title').addEventListener('input', (e) => act({ type: 'setTitle', t: inputValue(e) }, { merge: 'title', render: false }));
    document.addEventListener('keydown', globalKey);
    // Tisk z menu prohlížeče / Ctrl+P (UX koncertu 2.4): zpěvník, nebo otevřená píseň jeho vzhledem –
    // rozhraní aplikace se netiskne nikdy.
    window.addEventListener('beforeprint', () => {
      if (printJob && performance.now() - printJob.at < 2000) return;
      preparePrint();
    });
    window.addEventListener('afterprint', () => clearPrint());
    // Spodní lišta se při psaní na telefonu schová (otevřená klávesnice, UX 2.2).
    document.addEventListener('focusin', (e) => {
      const t = /** @type {HTMLElement} */ (e.target);
      document.body.classList.toggle('typing', t.matches('input[type="text"], textarea'));
    });
    // Lišta se vrací se zpožděním: jinak by se objevila uprostřed klepnutí u spodního okraje
    // (focusout přijde při touchstart, klik pak trefí lištu místo tlačítka).
    document.addEventListener('focusout', () => setTimeout(() => {
      const a = document.activeElement;
      if (!a || !a.matches('input[type="text"], textarea')) document.body.classList.remove('typing');
    }, 400));
    // Uložit hned při odchodu ze stránky – synchronně, async gzip by nedoběhl.
    // GitHub (tech 3.2): při odchodu ze stránky odeslat čekající úpravy (nemusí doběhnout – píseň
    // zůstane neodeslaná a pošle se příště), při návratu do karty stáhnout změny.
    addEventListener('pagehide', () => {
      store.flushSync();
      if (cloud) cloud.flushPending();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        store.flushSync();
        if (cloud) cloud.flushPending();
      } else if (cloud) cloud.pull();
    });
    // Zpět/Vpřed mezi písněmi uvnitř aplikace: uložená verze, žádná kopie. Cílová adresa se vezme
    // hned; čekající změny otevřené písně jdou jen do úložiště (detach), do adresy už ne –
    // jinak by přepsaly záznam historie, na který se právě přešlo.
    addEventListener('popstate', () => {
      popping = true;
      setTimeout(() => (popping = false), 0);
      const target = location.href;
      leaving = true;
      store.detach();
      if (location.hash.startsWith('#lc')) void openLink(target, '*');
      else {
        loadSong(M.createSong(), { dirty: false });
        render();
        void refreshLibrary();
      }
    });
    // Ručně změněná adresa (vložený odkaz do adresního řádku).
    addEventListener('hashchange', () => {
      if (popping) return;
      const target = location.href;
      const frag = LC.codec.extractFragment(target);
      const mine = store.lastUrl ? LC.codec.extractFragment(store.lastUrl) : null;
      if (frag && frag !== mine) {
        leaving = true;
        store.detach();
        void openLink(target);
      }
    });
    addEventListener('storage', (e) => {
      // GitHub připojený / odpojený / jinak nastavený v jiné kartě (nastavení, token).
      if (cloud) cloud.storageChanged(e.key);
      if (e.key === LC.sync.REC_PREFIX + song().id) openRec = e.newValue;
      if (e.key === LC.store.SIGN_KEY) signState = store.readSign();
      if (!e.key || e.key.startsWith(LC.store.SONG_PREFIX)) void refreshLibrary();
      // Otevřenou píseň smazala jiná karta: neukládat ji zpět (ani jako kopii).
      if (e.key === LC.store.SONG_PREFIX + song().id && e.newValue === null && dirty && store.urlOf(song().id) === null) goneElsewhere();
      else if (!e.key || e.key === LC.store.SONG_PREFIX + song().id) changedElsewhere();
    });
    // Soubor .lyricon přetažený kamkoli na stránku otevře dialog Vložit (prohlížeč by ho jinak otevřel sám).
    addEventListener('dragover', (e) => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
    });
    addEventListener('drop', (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      // Soubor puštěný mimo dialog, který soubory bere: prohlížeč ho nesmí otevřít sám.
      e.preventDefault();
      if (document.querySelector('dialog[open]')) return;
      importDialog();
      const f = e.dataTransfer.files[0];
      const dlg = document.querySelector('dialog.import-dialog');
      if (dlg && f) {
        const dt = new DataTransfer();
        dt.items.add(f);
        dlg.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      }
    });
    // Synchronizovat teď je offline neaktivní (UX v1.0 4.2); po návratu připojení se změny odešlou
    // a stáhnou samy.
    if (cloud) {
      addEventListener('offline', () => cloud.refresh());
      addEventListener('online', () => {
        cloud.refresh();
        cloud.pull();
      });
      $('cloud').addEventListener('click', () => storageDialog());
    }
    // Prohlížeč umí aplikaci nainstalovat (Chromium); výchozí nabídku prohlížeče nerušíme.
    addEventListener('beforeinstallprompt', () => (installable = true));
    matchMedia(WIDE).addEventListener('change', (e) => setLibrary(e.matches));
    // Jiná šířka = jiné zalomení dlouhých řádků.
    let resizing = false;
    addEventListener('resize', () => {
      if (resizing) return;
      resizing = true;
      requestAnimationFrame(() => {
        resizing = false;
        LC.dom.autosize(document.querySelectorAll('#editor textarea.text, #panel textarea.vtext'));
        refixChordLabels();
        if (chordPop) paintChordPop();
      });
    });
    matchMedia(NARROW).addEventListener('change', () => {
      sheetOpen = false;
      render();
    });
    matchMedia(LINE_MORE).addEventListener('change', () => {
      // ⋯ s fokusem schované prohlížečem těsně před touto událostí: fokus na text řádku, ne na body.
      const lost = moreLost && performance.now() - moreLost.t < 1000 && document.activeElement === document.body ? moreLost.f : null;
      moreLost = null;
      render();
      if (lost && document.activeElement === document.body) restoreFocus(lost);
    });
    showStatus(store.status);
    setLibrary(matchMedia(WIDE).matches);

    // Návrat z GitHubu (#gh-code / #gh-error od /auth/github/callback) nebo ze Setup URL (?gh=installed):
    // kód hned pryč z adresy i historie a zpět adresa písně ze začátku přihlášení.
    const ghReturn = cloud ? cloud.takeReturn(location.href) : null;
    if (ghReturn) globalThis.history.replaceState(null, '', ghReturn.url);
    let opened = false;
    if (location.hash.length > 1) {
      // Obnova uložené verze jen při obnovení stránky / Zpět-Vpřed.
      opened = !!(await openLink(location.href, LC.store.resumeFor(LC.store.navigationType(), store.tabSongId())));
    }
    if (!opened && !location.hash.startsWith('#lc')) {
      const last = store.lastOpened();
      if (last) {
        try {
          let url = last;
          let { song: s } = await LC.codec.decode(last);
          // V knihovně může být novější verze (jiná karta) – otevřít tu, ať ji CAS nepřepíše.
          const stored = store.urlOf(s.id);
          if (stored && stored !== last) {
            try {
              s = (await LC.codec.decode(stored)).song;
              url = stored;
            } catch {
              /* poškozený záznam: zůstane poslední adresa */
            }
          }
          loadSong(s);
          store.adopt(s.id, stored === null ? null : url);
          globalThis.history.replaceState(null, '', LC.codec.withFragment(location.href, LC.codec.extractFragment(url)));
          opened = true;
        } catch {
          /* poškozená poslední píseň: začne se nová */
        }
      }
    }
    await refreshLibrary();
    tagFilter.restore(libTags());
    render();
    if (!opened) focusLine(firstLine(), 0);
    // Obnovení stránky uprostřed hraní: stejná píseň ve stejném režimu (bez celé obrazovky – chybí gesto).
    const playing = sessionRun();
    if (playing) startStage(playing);
    // Obnovení stránky v připojené kartě: znovu připojit klíčem relace, bez kódu (UX MCP 3.5).
    if (aiConnector.hasSaved) void aiConnector.resumeAll();
    // GitHub: při startu stáhnout změny a odeslat, co čeká (tech 3.2, obnova po zavření karty).
    if (cloud) cloud.pull();
    paintCloud();
    // Dokončení přihlášení přes GitHub (výměna kódu, seznam rep) až s hotovým editorem.
    if (cloud && ghReturn) void cloud.resumeLogin(ghReturn);
    // WebMCP (tech v1.2 kap. 1.1): jen když prohlížeč nabízí navigator.modelContext; tytéž akce jako
    // most, volané napřímo v této kartě (lišty, ✦, potvrzení smazání jako u AI přes most).
    // Chyba adaptéru (nečekané API prohlížeče) nesmí zastavit start aplikace.
    try {
      LC.webmcp.register({
        modelContext: /** @type {any} */ (navigator).modelContext,
        call: (name, input) => cloudAfter(name, LC.actions.call({ ...aiBase, editor: editorFor(true), confirm: (req) => ai.confirmDelete(req) }, name, input)),
      });
    } catch {
      /* WebMCP v této kartě nebude; most i aplikace fungují dál (do konzole nic – lint) */
    }
    document.documentElement.dataset.ready = '1';
  }

  // Háček pro smoke testy (tools/smoke.js): čtení stavu a vynucení uložení.
  /** @type {any} */ (globalThis).lyriconDebug = {
    song: () => song(),
    flush: () => store.flush(),
    status: () => store.status,
    copied: () => copied,
    /** Operace přímo (smoke: kombinace, jejichž UI přijde v kroku 3). @param {any} op */
    act: (op) => act(op),
    library: () => library.map((x) => x.id),
    sign: () => signState,
    /** Smoke: nastaví moje iniciály (poznámky a hlasy) a překreslí. @param {string} x */
    setSign: (x) => {
      setSign(U.cleanSign(x));
      render();
    },
    /** Výsledek posledního obnovení ze zálohy (smoke). */
    restored: () => lastRestore,
    /** Sloučení odkazu (smoke): čeká nabídka? poslední výsledek. */
    merge: () => ({ pending: !!pendingMerge, last: lastMerge }),
    /** Připojené AI (smoke a e2e). */
    ai: () => ({ connected: aiConnector.connected, clients: aiConnector.clients, lines: [...aiLines.keys()], songs: [...aiSongs] }),
    /** e2e: připojení kódem bez dialogu (tools/e2e-claude.js). @param {string} code */
    aiConnect: (code) => aiConnector.connect(code),
    /** Smoke: zkrácené časování automatické synchronizace (ms). @param {any} t */
    syncTiming: (t) => cloud && cloud.setTiming(t),
    /** Smoke: hláška aplikace (během hraní se odloží do konce). @param {string} text */
    toast: (text) => toast.show(text),
    /** Smoke: stav ukazatele GitHubu a poslední výsledek synchronizace. */
    cloud: () => (cloud ? { status: cloud.status(), syncing: cloud.syncing, last: cloud.last } : null),
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => void start());
  else void start();
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
