// @ts-check
// Knihovny kapel v UI (UX kapela-repo kap. 4, 5, 8, 10; UX kroku B kap. 1): řadič synchronizace pro
// každou knihovnu kapely (odeslání po klidu, stahování, stav, chyby, fronta offline), stav sekce
// v knihovně, sekce Knihovny kapel v dialogu Úložiště a záloha (karty, Přejmenovat, Odpojit) a dialog
// Přidat knihovnu kapely (výběr repa na GitHubu a název). Logika knihoven je v src/libs.js, jádro
// synchronizace v src/sync.js; Moje písně dál řídí src/ghui.js.
//  - Jen GitHub a jen přihlášení přes GitHub App (vlastní token knihovny kapel neumí). Člen jen pro
//    čtení se nepřipojí (hláška), automatická instalace aplikace v tomto toku není.
//  - Texty a stavy jsou čisté funkce (testy v Node), DOM jen v section() a addDialog().
(function (LC) {
  'use strict';

  /**
   * Smazat píseň v knihovně kapely (UX B 1.5): smaže ji v repu kapely všem členům. Jediná podmínka,
   * která to zapíná (menu ⋯ i smazání od AI).
   */
  const DELETE = true;
  /** Sbalené sekce knihovny (pamatuje zařízení): pole klíčů, Moje písně = „m“. */
  const COLLAPSE_KEY = 'lyricon:lib-collapsed';
  /** Úložiště prohlížeče skoro plné (UX 4.8): odhad využití v bajtech (UTF-16) nad tuto mez. */
  const NEAR_FULL = 4 * 1024 * 1024;

  const G = () => LC.ghui;
  /** @param {number} n */
  const songs = (n) => LC.text.count(n, ['píseň', 'písně', 'písní']);
  /** @param {number} n */
  const changes = (n) => LC.text.count(n, ['změna', 'změny', 'změn']);

  /**
   * @typedef {NonNullable<ReturnType<typeof LC.libs.get>>} Lib
   * @typedef {Parameters<typeof LC.libs.list>[0]} StorageLike
   * @typedef {Awaited<ReturnType<ReturnType<typeof LC.sync.createSync>['run']>>} SyncResult
   * @typedef {'ok' | 'waiting' | 'saving' | 'offline' | 'error' | 'readonly' | 'nologin'} StateKind
   * @typedef {{ kind: StateKind, text: string, icon: string, code: string }} State
   */

  /** Repo knihovny „vlastník/repo“. @param {Lib} lib */
  function repoOf(lib) {
    return (lib.owner || '') + '/' + (lib.repo || '');
  }

  /**
   * Stav knihovny pro sekci (UX 5.2) z faktů řadiče. Pořadí: nepřihlášeno, chyba, jen ke čtení,
   * synchronizace, offline, čeká, uloženo.
   * @param {{ login: 'ok' | 'none' | 'expired', online: boolean, syncing: boolean, first: boolean, progress: { done: number, total: number } | null,
   *   error: string, transient: boolean, writable: boolean, waiting: number, pushing: boolean, at: number }} f
   * @returns {State}
   */
  function stateOf(f) {
    if (f.login === 'none') return { kind: 'nologin', text: 'Nepřihlášeno', icon: 'warn', code: 'nologin' };
    if (f.login === 'expired' || f.error === 'gh-login-expired' || f.error === 'gh-auth') return { kind: 'error', text: 'Přihlas se znovu', icon: 'warn', code: 'gh-login-expired' };
    if (f.error === 'gh-not-found') return { kind: 'error', text: 'Bez přístupu', icon: 'warn', code: f.error };
    if (!f.writable || f.error === 'gh-forbidden' || f.error === 'gh-readonly') return { kind: 'readonly', text: 'Jen ke čtení', icon: 'warn', code: 'readonly' };
    if (f.syncing) {
      const text = f.first ? 'Načítám…' + (f.progress && f.progress.total > 1 ? ' ' + f.progress.done + ' z ' + f.progress.total : '') : 'Synchronizuji…';
      return { kind: 'saving', text, icon: 'sync', code: '' };
    }
    if (!f.online || f.error === 'gh-offline') return { kind: 'offline', text: 'Offline' + (f.waiting > 0 ? ' · ' + changes(f.waiting) + (f.waiting === 1 ? ' čeká' : f.waiting <= 4 ? ' čekají' : ' čeká') : ''), icon: 'cloudoff', code: 'gh-offline' };
    if (f.transient) return { kind: 'offline', text: 'GitHub teď neodpovídá', icon: 'cloudoff', code: f.error };
    if (f.error) return { kind: 'error', text: 'Neukládá', icon: 'warn', code: f.error };
    if (f.pushing || f.waiting > 0) return { kind: 'waiting', text: 'Uloženo v zařízení', icon: 'cloud', code: '' };
    if (f.at) return { kind: 'ok', text: 'Uloženo ' + LC.text.libraryDate(f.at), icon: 'cloudok', code: '' };
    return { kind: 'waiting', text: 'Zatím nesynchronizováno', icon: 'cloud', code: '' };
  }

  /**
   * Chyba v kartě knihovny (UX 5.3, B 1.7): nadpis, věta, akce (retry = Zkusit znovu, disconnect =
   * Odpojit, login = Přihlásit znovu / Přihlásit, confirm = potvrdit hromadné mazání).
   * @param {string} code @param {Lib} lib @param {{ retryAt?: number, massDelete?: number }} [x]
   * @returns {{ title: string, text: string, actions: ('retry' | 'disconnect' | 'login' | 'confirm')[], warn: boolean } | null}
   */
  function cardError(code, lib, x = {}) {
    const repo = repoOf(lib);
    const stay = 'Písně zůstávají v tomto prohlížeči.';
    switch (code) {
      case '': return null;
      case 'nologin': return { title: 'Nejsi přihlášený ke GitHubu.', text: 'Změny počkají v tomto prohlížeči.', actions: ['login', 'disconnect'], warn: true };
      case 'gh-login-expired':
      case 'gh-auth': return { title: 'Přihlášení k GitHubu vypršelo.', text: 'Změny počkají v tomto prohlížeči.', actions: ['login'], warn: true };
      case 'gh-not-found': return { title: 'Lyricon už k repu ' + repo + ' nemá přístup.', text: 'Vlastník tě z repa odebral, nebo Lyricon pro repo zakázal. Požádej ho o přístup znovu, nebo knihovnu odpoj. ' + stay, actions: ['retry', 'disconnect'], warn: true };
      case 'readonly':
      case 'gh-forbidden':
      case 'gh-readonly': return { title: 'Do repa ' + repo + ' teď nemůžeš zapisovat.', text: 'Vlastník ti nechal jen čtení. Tvoje změny čekají v tomto prohlížeči. Požádej ho o zápis, nebo knihovnu odpoj.', actions: ['retry', 'disconnect'], warn: true };
      case 'gh-mass-delete': {
        const n = x.massDelete || 0;
        return { title: 'V repu ' + repo + ' chybí ' + songs(n) + ', které tu máš.', text: 'Aby se nic nesmazalo omylem, zůstaly v zařízení. Zkontroluj repo na GitHubu, nebo smazání potvrď.', actions: ['confirm', 'disconnect'], warn: true };
      }
      case 'gh-offline': return null;
      default: {
        const e = G().runError(code, { owner: lib.owner || '', repo: lib.repo || '', branch: '', via: 'app' }, x);
        return { title: e.title, text: e.text, actions: ['retry'], warn: e.warn };
      }
    }
  }

  /**
   * Lišta po smazání písně (UX B 1.5): v knihovně kapely „zmizí všem členům kapely“.
   * @param {string} title @param {string} libName
   */
  function deletedText(title, libName) {
    return 'Píseň „' + title + '“ smazána z knihovny ' + libName + ' – zmizí všem členům kapely.';
  }

  /** Úprava vyhrála nad smazáním (UX B 1.5). @param {string} title @param {string} libName */
  function keptText(title, libName) {
    return '„' + title + '“ mezitím někdo z kapely upravil, takže zůstala v knihovně ' + libName + '.';
  }

  /** Sloučené souběžné úpravy (UX 5.4). @param {number} n @param {string} libName */
  function joinedText(n, libName) {
    return 'V knihovně ' + libName + ' někdo ve stejnou chvíli upravil ' + songs(n) + ' – změny jsou sloučené.';
  }

  /**
   * Lišta po synchronizaci knihovny kapely (automatické i ruční). Otevřenou píseň hlásí aplikace
   * nahoře, proto se vynechá. titleOf = název písně podle id. null = nic k hlášení.
   * @param {SyncResult} res @param {string | null} openId @param {string} libName @param {(id: string) => string} titleOf
   * @returns {{ text: string, show: string | null } | null}
   */
  function summary(res, openId, libName, titleOf) {
    // Věty od aplikace (přesuny mezi knihovnami, které se nedokončily) první.
    const out = [...(res.notes || [])];
    /** @type {string | null} */
    let show = null;
    const restored = res.restored.filter((id) => id !== openId);
    for (const id of restored.slice(0, 2)) out.push(keptText(titleOf(id), libName));
    if (restored.length > 2) out.push('A ještě ' + songs(restored.length - 2) + '.');
    if (restored.length === 1) show = restored[0];
    const joined = [...new Set(res.joined || [])].filter((id) => id !== openId && !res.copies.some((c) => c.from === id));
    if (joined.length) {
      out.push(joinedText(joined.length, libName));
      if (!show && joined.length === 1) show = joined[0];
    }
    const copies = res.copies.filter((c) => c.from !== openId);
    if (copies.length) {
      out.push('V knihovně ' + libName + ' se ' + (copies.length === 1 ? 'změnila 1 píseň' : songs(copies.length) + (copies.length <= 4 ? ' změnily' : ' změnilo')) + ' na dvou místech – máš obě verze.');
      if (!show) show = copies[0].id;
    }
    const gone = res.deletedLocal.filter((id) => id !== openId).length;
    if (gone) out.push('V knihovně ' + libName + ' ' + (gone === 1 ? 'někdo smazal 1 píseň' : 'někdo smazal ' + songs(gone)) + '.');
    if (res.kept.length) out.push('V knihovně ' + libName + ': ' + G().keptText(res.kept.length));
    if (res.broken.length) out.push('Knihovna ' + libName + ': ' + G().brokenText(res.broken));
    return out.length ? { text: out.join(' '), show } : null;
  }

  /** Text k odeslání vlastníkovi repa (UX 4.7). @param {string} login @param {string} installUrl */
  function ownerMessage(login, installUrl) {
    return 'Ahoj, chci psát písně kapely v Lyriconu. Potřebuju od tebe: 1. Na GitHubu v repu kapely: Settings → Collaborators → Add people → ' +
      (login ? 'můj účet @' + login : 'můj účet na GitHubu') + '. 2. Povolit Lyricon pro repo kapely: ' + installUrl +
      '. Návod: Lyricon → Úložiště a záloha → Knihovny kapel → Jak to funguje.';
  }

  /**
   * Proč repo nejde vybrat (UX 4.4), nebo ''. @param {{ rid: number, push?: boolean }} r
   * @param {{ mineRid: number | null, libs: Lib[] }} ctx
   */
  function repoBlock(r, ctx) {
    if (ctx.mineRid !== null && r.rid === ctx.mineRid) return 'tady jsou Moje písně';
    const lib = ctx.libs.find((l) => l.rid === r.rid);
    if (lib) return 'už připojeno jako ' + lib.name;
    if (r.push === false) return 'jen ke čtení – o zápis požádej vlastníka';
    return '';
  }

  /** Odhad využití localStorage v bajtech (UTF-16). @param {StorageLike} storage */
  function usedBytes(storage) {
    let n = 0;
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k) continue;
      n += (k.length + (storage.getItem(k) || '').length) * 2;
    }
    return n;
  }

  /**
   * @typedef {{
   *   storage: StorageLike,
   *   fetch?: (url: string, init: RequestInit) => Promise<Response>,
   *   online: () => boolean,
   *   visible?: () => boolean,
   *   getHref: () => string,
   *   locks?: any,
   *   flush: () => Promise<void>,
   *   localIds: () => Set<string>,
   *   toast: (text: string, actions?: { label: string, run: () => void }[], ms?: number) => void,
   *   onSynced: (res: SyncResult, info: { auto: boolean, before: Set<string>, L: string }) => Promise<void> | void,
   *   onChange: () => void,
   *   openSong?: (id: string) => void,
   *   openId?: () => string | null,
   *   titleOf?: (id: string) => string,
   *   config?: { github?: any } | null,
   *   origin?: string,
   *   protocol?: string,
   *   ghui?: ReturnType<typeof LC.ghui.create> | null,
   *   beforeDisconnect?: (L: string) => Promise<void>,
   *   afterDisconnect?: (L: string, name: string) => Promise<void> | void,
   *   afterAdd?: (L: string) => void,
   *   openStorage?: () => void,
   *   openHelp?: () => void,
   *   copy?: (text: string) => Promise<boolean>,
   *   share?: ((text: string) => Promise<boolean>) | null,
   *   now?: () => number,
   *   setTimer?: (fn: () => void, ms: number) => any,
   *   clearTimer?: (t: any) => void,
   * }} Deps
   */

  /** @param {Deps} deps */
  function create(deps) {
    const S = LC.sync;
    const L_ = LC.libs;
    const storage = deps.storage;
    const now = deps.now || (() => Date.now());
    const setTimer = deps.setTimer || ((fn, ms) => {
      const t = /** @type {any} */ (setTimeout(fn, ms));
      if (t && typeof t.unref === 'function') t.unref();
      return t;
    });
    const clearTimer = deps.clearTimer || ((t) => clearTimeout(t));
    const visible = deps.visible || (() => true);
    const origin = deps.origin || '';
    const login = LC.auth.loginConfig(deps.config, { protocol: deps.protocol || 'https:', origin });
    const appConfig = login || (deps.config && deps.config.github && typeof deps.config.github.clientId === 'string'
      ? { clientId: deps.config.github.clientId, appSlug: String(deps.config.github.appSlug || ''), appName: LC.auth.appName(deps.config.github), origins: [] } : null);
    const authFor = () => LC.auth.createAuth(storage, undefined, { fetch: deps.fetch, locks: deps.locks, now, config: appConfig, origin });
    const timing = { idle: G().PUSH_IDLE_MS, max: G().PUSH_MAX_MS, pull: G().PULL_MS, transient: G().TRANSIENT_MS, busy: G().BUSY_RETRY_MS };
    /** @type {Map<string, ReturnType<typeof makeCtl>>} */
    const ctls = new Map();
    /** @type {Set<() => void>} */
    const watchers = new Set();
    /** Aplikace už nastartovala (první pull): nově připojená knihovna se hned stáhne. */
    let started = false;

    /** Přihlášení ke GitHubu pro knihovny kapel. @returns {'ok' | 'none' | 'expired'} */
    function loginState() {
      if (LC.auth.via(storage) !== 'app') return 'none';
      return LC.auth.expired(storage) ? 'expired' : 'ok';
    }

    function changed() {
      for (const fn of [...watchers]) fn();
      deps.onChange();
    }

    /** Řadič synchronizace jedné knihovny kapely. @param {string} L */
    function makeCtl(L) {
      const lib = () => L_.get(storage, L);
      /** @type {ReturnType<typeof LC.sync.createSync> | null} */
      let syncer = null;
      /** Přihlášení, se kterým syncer vznikl (odhlášení syncer zastaví natrvalo, nové přihlášení = nový). */
      let syncerUser = '';
      let gen = 0;
      let syncing = false;
      let syncVisible = false;
      /** @type {{ done: number, total: number } | null} */
      let progress = null;
      /** @type {Promise<unknown> | null} */
      let current = null;
      let again = false;
      /** @type {SyncResult | null} */
      let last = null;
      let failSince = 0;
      let shownErr = '';
      /** @type {any} */
      let pushTimer = null;
      let firstEdit = 0;
      /** @type {any} */
      let pullTimer = null;
      let waitingN = 0;
      let counting = false;
      let stopped = false;

      function ensure() {
        const u = loginState() === 'none' ? '' : LC.auth.user(storage) || '?';
        if (syncer && u === syncerUser) return syncer;
        if (syncer) syncer.stop();
        gen++;
        syncerUser = u;
        const cur = lib();
        if (!u || !cur) {
          syncer = null;
          return null;
        }
        const provider = L_.providerFor(storage, cur, { fetch: deps.fetch, auth: authFor(), now });
        syncer = provider ? S.createSync({
          storage, provider, getHref: deps.getHref, locks: deps.locks, online: deps.online,
          connected: () => LC.auth.via(storage) === 'app' && !!L_.get(storage, L),
          ...L_.syncEnv(storage, L),
        }) : null;
        return syncer;
      }

      function clearPush() {
        if (pushTimer !== null) clearTimer(pushTimer);
        pushTimer = null;
        firstEdit = 0;
      }

      /** @param {number} [ms] */
      function schedulePull(ms) {
        if (pullTimer !== null) clearTimer(pullTimer);
        pullTimer = null;
        if (stopped) return;
        pullTimer = setTimer(() => {
          pullTimer = null;
          if (!visible() || pushTimer !== null) schedulePull();
          else void auto();
        }, ms === undefined ? timing.pull : ms);
      }

      function transientNow() {
        const code = last && last.error ? last.error.code : '';
        return deps.online() && G().TRANSIENT_MS > 0 && ['gh-server', 'gh-rate', 'gh-auth-server'].includes(code) && (!failSince || now() - failSince < timing.transient);
      }

      function errorCode() {
        if (!last || last.busy) return '';
        if (last.error && last.error.code !== 'stopped') return last.error.code;
        if (last.massDelete) return 'gh-mass-delete';
        return '';
      }

      /** @returns {State} */
      function state() {
        const cur = lib();
        return stateOf({
          login: loginState(), online: deps.online(), syncing: syncVisible, first: !(cur && cur.at), progress,
          error: errorCode(), transient: transientNow(), writable: !cur || cur.writable, waiting: waitingN, pushing: pushTimer !== null, at: cur ? cur.at : 0,
        });
      }

      function countWaiting() {
        const s = ensure();
        if (!s || counting) return;
        counting = true;
        s.pending().then((n) => {
          counting = false;
          if (n !== waitingN) {
            waitingN = n;
            changed();
          }
        }, () => {
          counting = false;
        });
      }

      async function auto() {
        if (stopped || loginState() !== 'ok') return null;
        if (current) {
          again = true;
          return null;
        }
        if (!deps.online()) {
          countWaiting();
          changed();
          return null;
        }
        const e = last && last.error;
        if (e && e.code === 'gh-rate' && e.retryAt && e.retryAt > now()) {
          schedulePull();
          return null;
        }
        clearPush();
        return run({ auto: true });
      }

      /** @param {{ confirmMassDelete?: boolean, quiet?: boolean }} [opts] */
      async function syncNow(opts = {}) {
        if (stopped) return null;
        while (current) await current.catch(() => {});
        if (stopped || loginState() !== 'ok') return null;
        clearPush();
        return run(opts);
      }

      /**
       * Jeden průchod knihovny: flush editoru, synchronizace, stav, lišta.
       * @param {{ confirmMassDelete?: boolean, quiet?: boolean, auto?: boolean }} opts
       * @returns {Promise<{ res: SyncResult, before: Set<string> } | null>}
       */
      async function run(opts) {
        const s = ensure();
        if (!s) return null;
        const g = gen;
        const isAuto = !!opts.auto;
        syncing = true;
        progress = null;
        const first = !(lib() || { at: 0 }).at;
        if (!isAuto || first) {
          syncVisible = true;
          changed();
        }
        const slow = setTimer(() => {
          if (!syncing) return;
          syncVisible = true;
          changed();
        }, 1050);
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
        current = p;
        /** @type {SyncResult} */
        let res;
        try {
          res = await p;
        } finally {
          if (current === p) current = null;
        }
        const shown = syncVisible;
        syncVisible = false;
        if (g !== gen || stopped || (res.error && res.error.code === 'stopped')) {
          changed();
          return null;
        }
        if (isAuto && res.busy) {
          if (shown) changed();
          schedulePull(timing.busy);
          if (again) {
            again = false;
            void auto();
          }
          return { res, before };
        }
        last = res;
        const code = res.error ? res.error.code : '';
        if (['gh-server', 'gh-rate', 'gh-auth-server'].includes(code)) {
          if (!failSince) failSince = now();
        } else if (!res.busy && code !== 'gh-offline') failSince = 0;
        try {
          if (!res.error && !res.busy) L_.update(storage, L, { at: now(), writable: true });
          else if (code === 'gh-forbidden' || code === 'gh-readonly') L_.update(storage, L, { writable: false });
        } catch {
          /* plné úložiště: stav platí v paměti */
        }
        const openId = deps.openId ? deps.openId() : null;
        await deps.onSynced(res, { auto: isAuto, before, L });
        waitingN = 0;
        if (!deps.online() || code === 'gh-offline' || code) countWaiting();
        const cur = lib();
        const name = cur ? cur.name : '';
        const err = cur ? cardError(errorCode(), cur, { retryAt: res.error ? res.error.retryAt : undefined, massDelete: res.massDelete }) : null;
        const errKey = err && err.warn && !transientNow() ? err.title : '';
        if (!opts.quiet) {
          if (err && errKey && (!isAuto || errKey !== shownErr)) deps.toast(name + ': ' + err.title + (err.text ? ' ' + err.text : ''));
          else if (!errKey) {
            const titleOf = deps.titleOf || ((/** @type {string} */ id) => id);
            const sum = summary(res, openId, name, titleOf);
            if (sum) deps.toast(sum.text, sum.show && deps.openSong ? [{ label: 'Zobrazit', run: () => /** @type {any} */ (deps.openSong)(sum.show) }] : [], G().noticeMs(sum.text));
          }
        }
        if (!res.busy) shownErr = errKey;
        changed();
        schedulePull();
        if (again) {
          again = false;
          void auto();
        }
        return { res, before };
      }

      function edited() {
        if (stopped) return;
        const t = now();
        if (!firstEdit) firstEdit = t;
        const was = pushTimer !== null;
        if (was) clearTimer(pushTimer);
        pushTimer = setTimer(() => {
          pushTimer = null;
          firstEdit = 0;
          void auto();
        }, Math.max(0, Math.min(timing.idle, firstEdit + timing.max - t)));
        if (!was) changed();
      }

      async function stop() {
        stopped = true;
        clearPush();
        if (pullTimer !== null) clearTimer(pullTimer);
        pullTimer = null;
        const s = syncer;
        if (s) {
          s.stop();
          await s.idle();
        }
        syncer = null;
      }

      if (started) schedulePull(0);

      return {
        L,
        state,
        auto,
        syncNow,
        edited,
        stop,
        countWaiting,
        /**
         * Čekající změny (offline, dialog Odpojit, odhlášení z Disku). Počítají se i bez přihlášení
         * (Nepřihlášeno, vlastní token): jen ze záznamů a otisků, bez poskytovatele.
         */
        async pending() {
          const s = ensure();
          if (s) return s.pending();
          if (!lib()) return 0;
          return S.createSync({ storage, provider: /** @type {any} */ (null), getHref: deps.getHref, ...L_.syncEnv(storage, L) }).pending();
        },
        /** Smazání písně se při další synchronizaci provede i v repu kapely. Vrací, jestli tam píseň je. @param {string} id @param {string} t */
        markDeleted(id, t) {
          const inRepo = storage.getItem(S.recKey(L, id)) !== null;
          const s = ensure();
          if (s) s.markDeleted(id, t);
          else if (inRepo) {
            // Nepřihlášeno: smazání se zapíše do záznamu a odešle se po přihlášení.
            const rec = S.parseRecord(storage.getItem(S.recKey(L, id)));
            if (rec) storage.setItem(S.recKey(L, id), JSON.stringify({ r: rec.r, ...(rec.h ? { h: rec.h } : {}), d: 1, t: LC.util.cutChars(t, 80) }));
          }
          edited();
          return inRepo;
        },
        /** @param {string} id */
        unmarkDeleted(id) {
          const s = ensure();
          if (s) s.unmarkDeleted(id);
          else {
            const rec = S.parseRecord(storage.getItem(S.recKey(L, id)));
            if (rec && rec.d && !rec.m) storage.setItem(S.recKey(L, id), JSON.stringify({ r: rec.r, ...(rec.h ? { h: rec.h } : {}) }));
          }
        },
        get syncing() {
          return syncVisible;
        },
        get last() {
          return last;
        },
        get at() {
          const cur = lib();
          return cur ? cur.at : 0;
        },
        flushPending() {
          if (pushTimer !== null) void auto();
        },
        /** Jiné přihlášení (odhlášení, nový účet): syncer znovu podle něj. */
        relogin() {
          last = null;
          shownErr = '';
          ensure();
        },
      };
    }

    /** Řadiče podle `lyricon:libs` (přidané / odpojené i v jiné kartě). */
    function reconcile() {
      const libs = L_.list(storage);
      for (const [L, c] of ctls) {
        if (!libs.some((l) => l.L === L)) {
          ctls.delete(L);
          void c.stop();
        }
      }
      for (const l of libs) if (!ctls.has(l.L) && l.kind === 'github') ctls.set(l.L, makeCtl(l.L));
    }
    reconcile();

    /** Knihovna písně ("" = Moje písně). @param {string} id */
    const libOf = (id) => L_.libOf(storage, id);

    /** Spustí synchronizaci všech knihoven kapel (Synchronizovat teď). @param {{ quiet?: boolean }} [opts] */
    async function syncAll(opts = {}) {
      reconcile();
      const out = await Promise.all([...ctls.values()].map((c) => c.syncNow(opts)));
      return out;
    }

    /**
     * Nejhorší stav ze všech knihoven kapel (patička, UX 5.4): chyba > offline > synchronizace > uloženo.
     * @returns {{ kind: 'error' | 'offline' | 'saving' | 'ok' | 'waiting', name: string, waiting: number, at: number } | null}
     */
    function worst() {
      reconcile();
      const libs = L_.list(storage);
      if (!libs.length) return null;
      /** @type {{ kind: 'error' | 'offline' | 'saving' | 'ok' | 'waiting', name: string, waiting: number, at: number }} */
      const out = { kind: 'ok', name: '', waiting: 0, at: Infinity };
      const rank = { error: 4, offline: 3, saving: 2, waiting: 1, ok: 0 };
      for (const l of libs) {
        const c = ctls.get(l.L);
        if (!c) continue;
        const st = c.state();
        const k = st.kind === 'readonly' || st.kind === 'nologin' ? 'error' : st.kind;
        if (rank[k] > rank[out.kind]) {
          out.kind = k;
          out.name = l.name;
        }
        if (st.kind === 'offline') out.waiting += Math.max(0, Number((/\d+/.exec(st.text) || ['0'])[0]));
        out.at = Math.min(out.at, l.at || 0);
      }
      if (out.at === Infinity) out.at = 0;
      return out;
    }

    // ---------- Dialog Úložiště a záloha: sekce Knihovny kapel (UX 4.1, 5.3, 8) ----------

    /**
     * Sekce Knihovny kapel (UX 4.1). Bez přihlášení přes GitHub (file://, vlastní instalace) a bez
     * knihovny null. @param {HTMLDialogElement} dlg
     */
    function section(dlg) {
      const { h, icon } = LC.dom;
      reconcile();
      if (!login && !L_.list(storage).length) return null;
      const sec = h('section', { className: 'bands-section' });
      /** Přejmenovává se knihovna (pole v kartě). @type {string | null} */
      let renaming = null;
      const watch = () => {
        if (!sec.isConnected) {
          watchers.delete(watch);
          return;
        }
        if (renaming) return;
        paint();
      };
      watchers.add(watch);

      /** @param {Lib} l */
      function card(l) {
        const c = ctls.get(l.L);
        const st = c ? c.state() : null;
        const n = [...deps.localIds()].filter((id) => libOf(id) === l.L).length;
        const err = st ? cardError(st.code, l, { massDelete: c && c.last ? c.last.massDelete : 0 }) : null;
        const head = h('p', { className: 'band-name' }, [icon('people', 'band-ico'), h('strong', { text: l.name })]);
        if (renaming === l.L) {
          const input = /** @type {HTMLInputElement} */ (h('input', { type: 'text', className: 'band-rename', value: l.name, maxLength: L_.NAME_MAX, 'aria-label': 'Název knihovny', 'aria-describedby': 'band-rename-hint' }));
          const done = (/** @type {boolean} */ save) => {
            if (renaming !== l.L) return;
            renaming = null;
            if (save) {
              try {
                L_.rename(storage, l.L, input.value);
              } catch {
                deps.toast('Název se nepodařilo uložit – úložiště prohlížeče je plné.');
              }
            }
            changed();
            paint();
            const b = /** @type {HTMLElement | null} */ (sec.querySelector('[data-band="' + CSS.escape(l.L) + '"] .band-do-rename'));
            if (b) b.focus();
          };
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') done(true);
            else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              done(false);
            }
          });
          setTimeout(() => {
            input.focus();
            input.select();
          }, 0);
          return h('div', { className: 'band-card', dataset: { band: l.L } }, [
            h('label', { className: 'band-rename-label', text: 'Název knihovny' }),
            input,
            h('p', { id: 'band-rename-hint', className: 'muted fine', text: 'Uvidíš ho v knihovně jen ty. Prázdný = název repa.' }),
            h('div', { className: 'gh-row' }, [
              h('button', { type: 'button', className: 'band-rename-cancel', text: 'Zrušit', onclick: () => done(false) }),
              h('button', { type: 'button', className: 'primary band-rename-save', text: 'Uložit', onclick: () => done(true) }),
            ]),
          ]);
        }
        /** @type {Record<string, () => Node>} */
        const acts = {
          retry: () => h('button', { type: 'button', className: 'band-retry', text: 'Zkusit znovu', disabled: !deps.online() || (!!c && c.syncing), onclick: () => c && void c.syncNow() }),
          disconnect: () => h('button', { type: 'button', className: 'band-disconnect', text: 'Odpojit', onclick: () => confirmDisconnect(l, dlg) }),
          login: () => h('button', { type: 'button', className: 'primary band-login', text: loginState() === 'none' ? 'Přihlásit' : 'Přihlásit znovu', disabled: !login || !deps.online(), onclick: () => relogin() }),
          confirm: () => h('button', { type: 'button', className: 'danger band-confirm', text: 'Smazat i tady', onclick: () => c && void c.syncNow({ confirmMassDelete: true }) }),
        };
        const errActs = err ? err.actions : [];
        return h('div', { className: 'band-card' + (err && err.warn ? ' error' : ''), dataset: { band: l.L } }, [
          head,
          h('p', { className: 'fine band-where' }, [
            document.createTextNode('GitHub · repo ' + repoOf(l) + ' · '),
            st ? h('span', { className: 'band-state band-' + st.kind }, [icon(st.icon), h('span', { text: ' ' + st.text })]) : null,
            document.createTextNode(' · ' + songs(n)),
          ]),
          err ? h('div', { className: 'gh-problem band-problem', role: err.warn ? 'alert' : 'status' }, [
            h('p', {}, [h('strong', { text: err.title }), document.createTextNode(err.text ? ' ' + err.text : '')]),
            h('div', { className: 'gh-row' }, errActs.map((a) => acts[a]())),
          ]) : null,
          h('div', { className: 'gh-row band-row' }, [
            errActs.includes('retry') || errActs.includes('login') ? null : ext('https://github.com/' + repoOf(l), 'Otevřít na GitHubu', 'band-web'),
            h('button', { type: 'button', className: 'band-do-rename', text: 'Přejmenovat', onclick: () => {
              renaming = l.L;
              paint();
            } }),
            errActs.includes('disconnect') ? null : h('button', { type: 'button', className: 'band-disconnect', text: 'Odpojit', onclick: () => confirmDisconnect(l, dlg) }),
          ]),
        ]);
      }

      function paint() {
        const libs = L_.list(storage);
        const add = login ? h('button', { type: 'button', className: 'tinted band-add', onclick: () => addDialog() }, [icon('plus'), h('span', { text: 'Přidat knihovnu kapely' })]) : null;
        sec.replaceChildren(
          h('div', { className: 'bands-head' }, [
            h('h3', { text: 'Knihovny kapel' }),
            h('button', { type: 'button', className: 'linklike band-help', onclick: () => {
              if (deps.openHelp) deps.openHelp();
            } }, [icon('help'), h('span', { text: 'Jak to funguje' })]),
          ]),
          ...(libs.length ? libs.map(card) : [h('p', { className: 'muted', text: 'Psaní s kapelou: společné repo na GitHubu.' })]),
          ...(add ? [add] : []),
        );
      }

      paint();
      return sec;
    }

    /** Odkaz ven (nová karta). @param {string} href @param {string} text @param {string} [cls] */
    function ext(href, text, cls) {
      return LC.dom.h('a', { href, target: '_blank', rel: 'noopener noreferrer', className: cls || '', text: text + ' ↗', 'aria-label': text + ' (otevře se v nové kartě)' });
    }

    /** Přihlásit (znovu): vypršené přihlášení Mých písní na GitHubu jde přes ně, jinak kvůli kapele. */
    function relogin() {
      const gh = deps.ghui;
      if (!gh) return;
      const mineApp = gh.kind() === 'github' && LC.auth.via(storage) === 'app';
      void gh.startLogin(mineApp ? {} : { band: true });
    }

    /**
     * Odpojit knihovnu (UX 8): potvrzení s počtem neodeslaných změn, fokus na Zrušit.
     * @param {Lib} l @param {HTMLDialogElement} [parent]
     */
    function confirmDisconnect(l, parent) {
      const { h } = LC.dom;
      const c = ctls.get(l.L);
      const body = h('div', { className: 'band-disc-body' });
      let n = 0;
      let busy = false;
      const dlg = LC.dom.dialog('Odpojit knihovnu ' + l.name + '?', [body], [], { className: 'band-disconnect-dialog' });
      const buttons = /** @type {HTMLElement} */ (dlg.querySelector('.dialog-buttons'));
      const paintBody = () => {
        body.replaceChildren(
          h('p', { text: 'Smaže se jen kopie v tomto prohlížeči. Písně v repu ' + repoOf(l) + ' zůstanou a ostatní členové o nic nepřijdou.' }),
          ...(n > 0 ? [h('div', { className: 'gh-problem band-lost' }, [
            h('p', { text: changes(n) + (n === 1 ? ' ještě není' : n <= 4 ? ' ještě nejsou' : ' ještě není') + ' v GitHubu. Po odpojení se ztratí.' }),
            c && deps.online() && loginState() === 'ok' ? h('button', { type: 'button', className: 'band-sync-first', text: 'Nejdřív synchronizovat', onclick: async () => {
              await c.syncNow();
              n = await c.pending();
              paintBody();
            } }) : null,
          ])] : []),
          h('p', { className: 'muted', text: 'Přístup k repu ti zůstane.' }),
        );
        buttons.replaceChildren(
          h('button', { type: 'button', className: 'band-disc-cancel', text: 'Zrušit', onclick: () => dlg.close() }),
          h('button', { type: 'button', className: 'primary band-do-disconnect' + (n > 0 ? ' danger' : ''), text: n > 0 ? 'Odpojit a zahodit změny' : 'Odpojit', onclick: async () => {
            if (busy) return;
            busy = true;
            dlg.close();
            await disconnect(l.L);
            if (parent && parent.open) {
              const add = /** @type {HTMLElement | null} */ (parent.querySelector('.band-add, .backup-download'));
              if (add) add.focus();
            }
          } }),
        );
      };
      paintBody();
      /** @type {HTMLElement} */ (dlg.querySelector('.band-disc-cancel')).focus();
      if (c) void c.pending().then((k) => {
        n = k;
        if (dlg.open) {
          const had = document.activeElement && document.activeElement.classList.contains('band-disc-cancel');
          paintBody();
          if (had) /** @type {HTMLElement} */ (dlg.querySelector('.band-disc-cancel')).focus();
        }
      });
    }

    /** Odpojí knihovnu kapely (jen místní kopie). @param {string} L */
    async function disconnect(L) {
      const l = L_.get(storage, L);
      if (!l) return;
      if (deps.beforeDisconnect) await deps.beforeDisconnect(L);
      const c = ctls.get(L);
      ctls.delete(L);
      if (c) await c.stop();
      L_.disconnect(storage, L);
      changed();
      // Až po přepnutí písně (otevření jiné písně lištu schová).
      if (deps.afterDisconnect) await deps.afterDisconnect(L, l.name);
      deps.toast('Knihovna ' + l.name + ' je odpojená.');
    }

    /**
     * Smazat písně i z tohoto zařízení při odhlášení z GitHubu (UX 8): knihovny kapel zůstanou
     * připojené, ale bez místní kopie a bez záznamů synchronizace (po přihlášení se stáhnou znovu;
     * nic se nesmaže v repu).
     */
    async function wipeAll() {
      for (const l of L_.list(storage)) {
        const c = ctls.get(l.L);
        ctls.delete(l.L);
        if (c) await c.stop();
        for (const id of L_.idsIn(storage, l.L)) {
          const url = storage.getItem(LC.store.SONG_PREFIX + id);
          if (url !== null && storage.getItem(LC.store.LAST_KEY) === url) storage.removeItem(LC.store.LAST_KEY);
          storage.removeItem(LC.store.SONG_PREFIX + id);
          storage.removeItem(L_.IN_PREFIX + id);
        }
        S.forget(storage, l.L);
        try {
          L_.update(storage, l.L, { at: 0, writable: true });
        } catch {
          /* plné úložiště */
        }
      }
      reconcile();
      changed();
    }

    // ---------- Přidat knihovnu kapely (UX 4.2, 4.4–4.8) ----------

    /** @type {HTMLDialogElement | null} */
    let addOpen = null;

    /** Dialog Přidat knihovnu kapely: výběr repa na GitHubu a název. */
    function addDialog() {
      const { h, icon } = LC.dom;
      const open = document.querySelector('dialog.storage-dialog[open]');
      if (open) /** @type {HTMLDialogElement} */ (open).close();
      if (addOpen) return;
      /**
       * @type {{ phase: 'login' | 'pat' | 'listing' | 'pick' | 'public' | 'checking' | 'syncing' | 'result' | 'offline',
       *   user: string, repos: { rid: number, owner: string, repo: string, private: boolean, inst: number, push: boolean }[],
       *   choice: number, name: string, nameEdited: boolean, err: string, L: string, res: { res: SyncResult } | null }}
       */
      const st = { phase: 'listing', user: '', repos: [], choice: 0, name: '', nameEdited: false, err: '', L: '', res: null };
      let my = 0;
      const body = h('div', { className: 'band-add-body' });
      const back = h('button', { type: 'button', className: 'linklike gh-back band-back', text: '‹ Zpět', onclick: () => {
        dlg.close();
        if (deps.openStorage) deps.openStorage();
      } });
      const dlg = LC.dom.dialog('Přidat knihovnu kapely', [back, body], [], {
        className: 'storage-dialog band-add-dialog',
        onClose: () => {
          addOpen = null;
          my++;
        },
      });
      addOpen = dlg;
      const title = /** @type {HTMLElement} */ (dlg.querySelector('h2'));
      const buttons = /** @type {HTMLElement} */ (dlg.querySelector('.dialog-buttons'));
      const mineRid = () => {
        const cfg = LC.gh.readConfig(storage);
        return cfg ? cfg.rid : null;
      };
      const selectable = () => st.repos.filter((r) => !repoBlock(r, { mineRid: mineRid(), libs: L_.list(storage) }));
      const nearFull = () => usedBytes(storage) > NEAR_FULL;
      const installUrl = () => (login ? LC.auth.installUrl(login) : 'https://github.com/settings/installations');

      /** Návod „Repo kapely v seznamu chybí?“ (UX 4.6, GitHub část). @param {boolean} openIt */
      function missing(openIt) {
        const msg = ownerMessage(st.user || LC.auth.user(storage), installUrl());
        const copyBtn = h('button', { type: 'button', className: 'band-copy', text: 'Zkopírovat návod', onclick: async () => {
          const ok = deps.copy ? await deps.copy(msg) : false;
          deps.toast(ok ? 'Návod je ve schránce.' : 'Návod se nepodařilo zkopírovat. Označ ho a zkopíruj ručně.');
        } });
        const shareBtn = deps.share ? h('button', { type: 'button', className: 'band-share', text: 'Poslat návod…', onclick: () => {
          if (deps.share) void deps.share(msg);
        } }) : null;
        return h('details', { className: 'band-missing', open: openIt }, [
          h('summary', { text: 'Repo kapely v seznamu chybí?' }),
          h('h4', { text: 'Repo je moje (nebo spravuju organizaci kapely)' }),
          h('ol', {}, [
            h('li', { text: 'Klepni na Povolit Lyricon pro repo kapely.' }),
            h('li', { text: 'Na GitHubu u Only select repositories přidej repo kapely k ostatním. Svoje repo s písněmi nech vybrané.' }),
            h('li', { text: 'Vrať se sem a klepni na Načíst znovu.' }),
          ]),
          h('p', {}, [ext(installUrl(), 'Povolit Lyricon pro repo kapely', 'band-install')]),
          h('p', { className: 'muted', text: 'Repo v organizaci musí povolit její správce.' }),
          h('h4', { text: 'Repo patří někomu jinému z kapely' }),
          h('p', { text: 'Vlastník repa musí udělat dvě věci. Pošli mu tenhle návod:' }),
          h('p', { className: 'msgbox band-msg', text: msg }),
          h('div', { className: 'gh-row' }, [copyBtn, shareBtn]),
          h('p', { className: 'muted', text: 'Pozvánku od vlastníka potvrď v e-mailu nebo na github.com. Pak klepni na Načíst znovu.' }),
        ]);
      }

      function reloadBtn() {
        return h('button', { type: 'button', className: 'band-reload', text: 'Načíst znovu', disabled: !deps.online(), onclick: () => void list() });
      }

      /** @param {string} phase @param {boolean} [focus] */
      function go(phase, focus = true) {
        st.phase = /** @type {any} */ (phase);
        paint(focus);
      }

      async function list() {
        const g = ++my;
        st.err = '';
        if (!deps.online()) return go('offline');
        const ls = loginState();
        if (LC.auth.via(storage) === 'pat') return go('pat');
        if (ls !== 'ok') return go('login');
        go('listing');
        const acct = LC.gh.createAccount({ fetch: deps.fetch, auth: authFor(), now });
        /** @type {typeof st.repos} */
        let repos = [];
        try {
          st.user = await acct.user();
          try {
            LC.auth.setUser(storage, st.user);
          } catch {
            /* plné úložiště */
          }
          const insts = await acct.installations();
          for (const i of insts) repos.push(...(await acct.repos(i.id)));
        } catch (e) {
          if (g !== my) return;
          const code = e instanceof S.SyncError ? e.code : 'gh-server';
          if (code === 'gh-login-expired' || code === 'gh-auth') return go('login');
          st.err = code === 'gh-offline' ? 'Jsi offline. Přidat knihovnu půjde po připojení k internetu.' : 'GitHub teď neodpovídá. Zkus to za chvíli.';
          st.repos = [];
          return go('pick');
        }
        if (g !== my) return;
        const seen = new Set();
        repos = repos.filter((r) => (seen.has(r.rid) ? false : (seen.add(r.rid), true)))
          .sort((a, b) => (a.owner + '/' + a.repo).localeCompare(b.owner + '/' + b.repo, 'cs'));
        st.repos = repos;
        const first = selectable()[0];
        if (!selectable().some((r) => r.rid === st.choice)) st.choice = first ? first.rid : 0;
        const chosen = st.repos.find((r) => r.rid === st.choice);
        if (!st.nameEdited) st.name = chosen ? L_.cleanName(chosen.repo) : '';
        go('pick');
      }

      /** Přidat knihovnu: ověření repa, uložení, první synchronizace, výsledek (UX 4.8). @param {boolean} publicOk */
      async function addIt(publicOk) {
        const r = st.repos.find((x) => x.rid === st.choice);
        if (!r) return;
        const g = ++my;
        st.err = '';
        go('checking');
        const gh = LC.gh.createGitHub({ fetch: deps.fetch, auth: authFor(), owner: r.owner, repo: r.repo, dir: LC.gh.DEFAULT_DIR, now });
        let info;
        try {
          info = await gh.inspect();
          if (g !== my) return;
          if (!info.private && !publicOk) return go('public');
          await gh.check(info);
        } catch (e) {
          if (g !== my) return;
          const code = e instanceof S.SyncError ? e.code : 'gh-server';
          st.err = code === 'gh-forbidden' || code === 'gh-readonly'
            ? 'Do repa ' + r.owner + '/' + r.repo + ' můžeš jen číst. Knihovnu kapely jde připojit jen s právem zápisu – o zápis požádej vlastníka repa.'
            : code === 'gh-empty' ? 'Repo je úplně prázdné. Vlastník do něj musí na GitHubu přidat README.'
              : code === 'gh-offline' ? 'Jsi offline. Přidat knihovnu půjde po připojení k internetu.'
                : cardErrorText(code, r);
          return go('pick');
        }
        if (g !== my) return;
        let out;
        try {
          out = L_.add(storage, { name: st.name, kind: 'github', owner: r.owner, repo: r.repo, rid: info.rid, inst: r.inst, etag: null, at: 0 });
        } catch {
          st.err = 'Úložiště prohlížeče je plné, knihovnu se nepodařilo uložit.';
          return go('pick');
        }
        if (!out.ok) {
          st.err = out.code === 'mine' ? 'V tomhle repu jsou Moje písně. Pro kapelu vyber jiné repo.' : out.code === 'exists' ? 'Tohle repo už je připojené.' : 'Knihovnu se nepodařilo přidat.';
          return go('pick');
        }
        st.L = out.lib.L;
        reconcile();
        changed();
        go('syncing');
        const c = ctls.get(st.L);
        const done = c ? await c.syncNow({ quiet: true }) : null;
        if (!dlg.open) {
          if (deps.afterAdd) deps.afterAdd(st.L);
          return;
        }
        st.res = done;
        go('result');
      }

      /** @param {string} code @param {{ owner: string, repo: string }} r */
      function cardErrorText(code, r) {
        const e = G().runError(code, { owner: r.owner, repo: r.repo, branch: '', via: 'app' });
        return e.title + (e.text ? ' ' + e.text : '');
      }

      /** @param {boolean} focus */
      function paint(focus) {
        const ph = st.phase;
        const warnFull = nearFull() && (ph === 'pick' || ph === 'login') ? h('div', { className: 'gh-problem band-full' }, [h('p', { text: 'Úložiště prohlížeče je skoro plné. Velká knihovna kapely se do něj nemusí vejít.' })]) : null;
        /** @type {(Node | null)[]} */
        let parts = [];
        /** @type {(Node | null)[]} */
        let btns = [h('button', { type: 'button', className: 'band-cancel', text: 'Zrušit', onclick: () => dlg.close() })];
        title.textContent = ph === 'result' ? 'Knihovna kapely je připojená' : ph === 'public' ? 'Repo je veřejné' : 'Přidat knihovnu kapely';
        back.classList.toggle('hidden', ph === 'result' || ph === 'syncing' || ph === 'checking');
        if (ph === 'offline') {
          parts = [h('p', { className: 'muted band-offline', text: 'Jsi offline. Přidat knihovnu půjde po připojení k internetu.' })];
        } else if (ph === 'pat') {
          parts = [
            h('p', { text: 'Knihovna kapely potřebuje Přihlásit přes GitHub.' }),
            h('p', { className: 'muted', text: 'Moje písně máš připojené vlastním tokenem. Knihovny kapel jdou jen s přihlášením přes GitHub, vlastní token je pak zapomenutý.' }),
            h('button', { type: 'button', className: 'primary band-gh-login', text: 'Přihlásit přes GitHub', disabled: !login || !deps.online(), onclick: () => {
              if (deps.ghui) void deps.ghui.startLogin();
            } }),
          ];
        } else if (ph === 'login') {
          parts = [
            h('p', { text: 'Vyber repo kapely. Písně v něm uvidí a můžou upravovat všichni, kdo k repu mají přístup.' }),
            warnFull,
            h('p', { text: loginState() === 'expired' ? 'Přihlášení k GitHubu vypršelo. Přihlas se znovu.' : 'Nejdřív se přihlas ke GitHubu. Každý člen kapely se přihlašuje svým účtem.' }),
            h('button', { type: 'button', className: 'primary band-gh-login', disabled: !login || !deps.online(), onclick: () => relogin() }, [LC.dom.brandIcon('github', 20), h('span', { text: 'Přihlásit přes GitHub' })]),
            missing(false),
          ];
        } else if (ph === 'listing' || ph === 'checking') {
          parts = [h('p', { className: 'gh-busy gh-spin', role: 'status', text: ph === 'listing' ? 'Načítám repa z GitHubu…' : 'Ověřuji repo…' })];
        } else if (ph === 'syncing') {
          const c = ctls.get(st.L);
          const pr = c ? c.state() : null;
          parts = [h('p', { className: 'gh-busy gh-spin band-loading', role: 'status', text: 'Načítám písně z GitHubu…' + (pr && /\d/.test(pr.text) ? pr.text.replace(/^Načítám…/, '') : '') })];
          btns = [];
        } else if (ph === 'public') {
          const r = st.repos.find((x) => x.rid === st.choice);
          parts = [
            h('p', {}, [h('strong', { text: 'Repo ' + (r ? r.owner + '/' + r.repo : '') + ' je veřejné.' })]),
            h('p', { text: 'Písně kapely, varianty i poznámky uvidí kdokoli na internetu. Doporučujeme repo přepnout na soukromé (na GitHubu: Settings → Danger Zone → Change visibility).' }),
          ];
          btns = [
            h('button', { type: 'button', className: 'band-public-back', text: 'Zpět', onclick: () => go('pick') }),
            h('button', { type: 'button', className: 'primary band-public-ok', text: 'Přesto použít', onclick: () => void addIt(true) }),
          ];
        } else if (ph === 'result') {
          const l = L_.get(storage, st.L);
          const n = [...deps.localIds()].filter((id) => libOf(id) === st.L).length;
          const e = st.res && st.res.res.error && l ? cardError(st.res.res.error.code, l, { retryAt: st.res.res.error.retryAt }) : null;
          parts = [
            h('p', { className: 'gh-ok', text: '✓ ' + (l ? l.name : '') + (n ? ' · ' + songs(n) : '') }),
            n ? null : h('p', { className: 'gh-line', text: 'Zatím v ní nejsou žádné písně.' }),
            e ? h('div', { className: 'gh-problem', role: 'alert' }, [h('p', {}, [h('strong', { text: e.title }), document.createTextNode(e.text ? ' ' + e.text : '')])]) : null,
            h('p', { className: 'muted', text: 'Ostatní členové: Úložiště a záloha → Přidat knihovnu kapely a vyberou stejné repo.' }),
          ];
          btns = [h('button', { type: 'button', className: 'primary band-done', text: 'Hotovo', onclick: () => {
            dlg.close();
            if (deps.afterAdd) deps.afterAdd(st.L);
          } })];
        } else {
          // Výběr repa a název (UX 4.4, 4.5).
          const ctx = { mineRid: mineRid(), libs: L_.list(storage) };
          const ok = selectable();
          const nameInput = /** @type {HTMLInputElement} */ (h('input', {
            id: 'band-name', className: 'gh-input', type: 'text', value: st.name, maxLength: L_.NAME_MAX, autocomplete: 'off', 'aria-describedby': 'band-name-hint',
            oninput: (/** @type {Event} */ ev) => {
              st.name = /** @type {HTMLInputElement} */ (ev.target).value;
              st.nameEdited = true;
            },
          }));
          parts = [
            h('p', { text: 'Vyber repo kapely. Písně v něm uvidí a můžou upravovat všichni, kdo k repu mají přístup.' }),
            warnFull,
            st.err ? h('p', { className: 'gh-error', role: 'alert', text: st.err }) : null,
            st.repos.length ? h('fieldset', { className: 'gh-choice gh-pick band-pick' }, [
              h('legend', { className: 'sr-only', text: 'Repo kapely' }),
              h('div', { className: 'gh-repos' }, st.repos.map((r) => {
                const why = repoBlock(r, ctx);
                const id = 'band-r-' + r.rid;
                return h('label', { className: 'gh-repo-opt' + (why ? ' off' : ''), for: id }, [
                  h('input', { id, type: 'radio', name: 'band-repo', value: String(r.rid), checked: !why && r.rid === st.choice, disabled: !!why, 'aria-describedby': why ? id + '-why' : false, onchange: () => {
                    st.choice = r.rid;
                    if (!st.nameEdited) {
                      st.name = L_.cleanName(r.repo);
                      nameInput.value = st.name;
                    }
                  } }),
                  h('span', { className: 'gh-repo-name', text: ' ' + r.owner + '/' + r.repo }),
                  why ? h('span', { id: id + '-why', className: 'muted band-why', text: why }) : h('span', { className: 'gh-repo-vis muted', text: r.private ? ' soukromé' : ' veřejné' }),
                ]);
              })),
            ]) : null,
            ok.length ? h('div', { className: 'gh-field' }, [
              h('label', { for: 'band-name', text: 'Název knihovny' }),
              nameInput,
              h('p', { id: 'band-name-hint', className: 'muted gh-hint', text: 'Uvidíš ho v knihovně jen ty. Třeba jméno kapely.' }),
            ]) : h('p', {}, [h('strong', { text: 'Repo kapely tu není.' }), document.createTextNode(' Vlastník repa musí na GitHubu povolit Lyricon pro repo kapely a přidat tě do repa. V organizaci to schvaluje její správce.')]),
            missing(!ok.length),
            h('div', { className: 'gh-row' }, [reloadBtn()]),
          ];
          btns = [
            h('button', { type: 'button', className: 'band-cancel', text: 'Zrušit', onclick: () => dlg.close() }),
            h('button', { type: 'button', className: 'primary band-do-add', text: 'Přidat knihovnu', disabled: !ok.length || !deps.online(), onclick: () => void addIt(false) }),
          ];
        }
        body.replaceChildren(...parts.filter(/** @returns {n is Node} */ (n) => !!n));
        buttons.replaceChildren(...btns.filter(/** @returns {n is Node} */ (n) => !!n));
        if (focus) {
          const sel = ph === 'pick' ? 'input[name="band-repo"]:checked, .band-reload, .band-install' : ph === 'result' ? '.band-done' : ph === 'public' ? '.band-public-back'
            : ph === 'login' || ph === 'pat' ? '.band-gh-login' : '';
          const el = /** @type {HTMLElement | null} */ (sel ? dlg.querySelector(sel) : null);
          if (el) el.focus();
          else {
            title.tabIndex = -1;
            title.focus();
          }
        }
      }

      // Průběh první synchronizace (3 z 40).
      const watch = () => {
        if (!dlg.open) {
          watchers.delete(watch);
          return;
        }
        if (st.phase === 'syncing') {
          const c = ctls.get(st.L);
          const pr = c ? c.state() : null;
          const el = dlg.querySelector('.band-loading');
          if (el) el.textContent = 'Načítám písně z GitHubu…' + (pr && /\d/.test(pr.text) ? pr.text.replace(/^Načítám…/, '') : '');
        }
      };
      watchers.add(watch);
      void list();
      return dlg;
    }

    // ---------- Sbalené sekce knihovny ----------

    /** @returns {Set<string>} */
    function collapsed() {
      try {
        const v = JSON.parse(storage.getItem(COLLAPSE_KEY) || '[]');
        return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
      } catch {
        return new Set();
      }
    }
    /** @param {string} key @param {boolean} on */
    function setCollapsed(key, on) {
      const s = collapsed();
      if (on) s.add(key);
      else s.delete(key);
      try {
        if (s.size) storage.setItem(COLLAPSE_KEY, JSON.stringify([...s]));
        else storage.removeItem(COLLAPSE_KEY);
      } catch {
        /* plné úložiště: sbalení jen do překreslení */
      }
    }

    return {
      DELETE,
      /** Knihovny kapel (pořadí sekcí). */
      list: () => L_.list(storage),
      get: (/** @type {string} */ L) => L_.get(storage, L),
      libOf,
      /** Stav sekce knihovny (UX 5.2), null = neznámá. @param {string} L @returns {State | null} */
      state(L) {
        reconcile();
        const c = ctls.get(L);
        return c ? c.state() : null;
      },
      /** Probíhá viditelná synchronizace některé knihovny? */
      get syncing() {
        return [...ctls.values()].some((c) => c.syncing);
      },
      worst,
      syncAll,
      /** Úprava písně v knihovně kapely: odeslat po klidu. @param {string} L */
      edited(L) {
        const c = ctls.get(L);
        if (c) c.edited();
      },
      /** Uloženo v prohlížeči (offline přepočet čekajících). */
      localSaved() {
        if (!deps.online()) for (const c of ctls.values()) c.countWaiting();
      },
      flushPending() {
        for (const c of ctls.values()) c.flushPending();
      },
      /** Start, návrat do karty, online: stáhnout změny všech knihoven. */
      pull() {
        started = true;
        reconcile();
        for (const c of ctls.values()) void c.auto();
      },
      refresh: () => changed(),
      /** @param {string} L @param {string} id @param {string} t */
      markDeleted(L, id, t) {
        const c = ctls.get(L);
        return c ? c.markDeleted(id, t) : false;
      },
      /** @param {string} L @param {string} id */
      unmarkDeleted(L, id) {
        const c = ctls.get(L);
        if (c) c.unmarkDeleted(id);
      },
      /** Neodeslané změny knihoven kapel (dialog odhlášení). */
      async pendingAll() {
        reconcile();
        const out = [];
        for (const l of L_.list(storage)) {
          const c = ctls.get(l.L);
          out.push({ name: l.name, n: c ? await c.pending() : 0 });
        }
        return out;
      },
      /** Jiná karta změnila knihovny nebo přihlášení. @param {string | null} key */
      storageChanged(key) {
        if (key !== null && key !== L_.KEY && key !== LC.auth.KEY) return;
        reconcile();
        if (key === null || key === LC.auth.KEY) for (const c of ctls.values()) c.relogin();
        changed();
      },
      /** Přihlášení se změnilo v této kartě (přihlášení, odhlášení). */
      relogin() {
        reconcile();
        for (const c of ctls.values()) c.relogin();
        changed();
        if (started) for (const c of ctls.values()) void c.auto();
      },
      section,
      addDialog,
      disconnect,
      wipeAll,
      collapsed,
      setCollapsed,
      /** Smoke: zkrácené časování. @param {Partial<typeof timing>} t */
      setTiming(t) {
        Object.assign(timing, t);
      },
      /** Poslední výsledek knihovny (smoke). @param {string} L */
      last: (L) => {
        const c = ctls.get(L);
        return c ? c.last : null;
      },
    };
  }

  const api = { create, DELETE, COLLAPSE_KEY, stateOf, cardError, deletedText, keptText, joinedText, summary, ownerMessage, repoBlock, usedBytes, NEAR_FULL };
  LC.bands = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
