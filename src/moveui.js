// @ts-check
// Přesunout do… / Kopírovat do… mezi knihovnami (UX kapela-repo kap. 6.2, 7; UX kroku C kap. 2):
// texty dialogu a lišt (čisté funkce, testy v Node) a dialog (DOM jen v create()). Samotný přesun
// a vrácení dělá LC.libs.transfer / LC.libs.undo, zápis a přepnutí editoru aplikace (src/app.js).
//  - Přesun smaže píseň ve zdrojové knihovně všem členům: věta o zdroji je v dialogu vždy.
//  - Řetězený přesun (píseň se ještě přesouvá) = dialog s rámečkem místo výběru knihovny.
//  - Přesun od AI potvrzuje stejný dialog se zamčeným cílem.
(function (LC) {
  'use strict';

  /**
   * Přesun mezi knihovnami (skutečné smazání ve zdroji). Jediná podmínka, která ho zapíná: menu ⋯,
   * čip i přesun od AI. Kopie jde vždy.
   */
  const MOVE = false;
  /** Lišta po přesunu / kopii s Vrátit (UX 7). */
  const DONE_MS = 8000;

  /**
   * Knihovna pro texty: Moje písně (L "") nebo knihovna kapely. kind = kde jsou písně uložené;
   * off = proč do ní teď nejde zapisovat (jen ke čtení, bez přístupu), jinak ''.
   * @typedef {{ L: string, name: string, kind: 'browser' | 'github' | 'gdrive', owner?: string, repo?: string, off: string }} LibInfo
   * @typedef {{ from: string, to: string, move: boolean, oldId: string, oldUrl: string, newId: string, newUrl: string }} Transfer
   */

  /** Repo „vlastník/repo“. @param {LibInfo} l */
  const repoOf = (l) => (l.owner || '') + '/' + (l.repo || '');
  /** @param {string} t */
  const q = (t) => '„' + t + '“';

  /** Služba do „Teď v knihovně Moje písně (GitHub)“. @param {LibInfo} l */
  function service(l) {
    return l.kind === 'github' ? 'GitHub' : l.kind === 'gdrive' ? 'Google Disk' : 'jen v tomto prohlížeči';
  }

  /** Druhý řádek možnosti v dialogu: kde knihovna je, nebo proč nejde vybrat. @param {LibInfo} l */
  function optionDetail(l) {
    if (l.off) return l.off;
    if (l.kind === 'github') return 'GitHub · ' + repoOf(l);
    return service(l);
  }

  /** Nadpis dialogu. @param {boolean} move @param {string} title @param {boolean} [ai] */
  function heading(move, title, ai = false) {
    if (ai) return 'AI chce přesunout ' + q(title);
    return (move ? 'Přesunout ' : 'Kopírovat ') + q(title);
  }

  /** „Teď v knihovně …“. @param {LibInfo} src */
  function nowIn(src) {
    return 'Teď v knihovně ' + src.name + ' (' + service(src) + ')';
  }

  /** Věta o viditelnosti podle cíle (UX 7); u Moje písně žádná. @param {LibInfo} to @returns {string | null} */
  function visibility(to) {
    if (!to.L) return null;
    if (to.kind === 'github') return 'Uvidí ji všichni, kdo mají přístup k repu ' + repoOf(to) + '.';
    return null;
  }

  /**
   * Věta o zdroji – jen Přesunout (UX C 2.2): kapela vždy „zmizí všem členům kapely“.
   * @param {LibInfo} src
   */
  function sourceText(src) {
    if (src.L) return 'Z knihovny ' + src.name + ' zmizí všem členům kapely.' + (src.kind === 'github' ? ' V historii repa ' + repoOf(src) + ' na GitHubu zůstane.' : '');
    if (src.kind === 'github') return 'Z Moje písně zmizí. V historii repa ' + repoOf(src) + ' na GitHubu zůstane.';
    if (src.kind === 'gdrive') return 'Z Moje písně zmizí. Na Google Disku půjde do koše.';
    return 'Z Moje písně zmizí.';
  }

  /**
   * Přesun z kapely do Mých písní bez úložiště (UX C 2.3): žlutý rámeček místo věty o zdroji, nebo null.
   * @param {LibInfo} src @param {LibInfo} to @returns {string | null}
   */
  function browserOnlyWarning(src, to) {
    if (!src.L || to.L || to.kind !== 'browser') return null;
    return 'Z knihovny ' + src.name + ' zmizí všem členům kapely hned při příští synchronizaci. Píseň pak bude jen v tomto prohlížeči: Moje písně nemáš uložené na GitHubu ani na Google Disku.';
  }

  /** Věta u kopie (UX 7). @param {LibInfo} src @param {LibInfo} to */
  function copyText(src, to) {
    return 'Vznikne kopie v knihovně ' + to.name + '. Původní píseň zůstane v ' + src.name + '.';
  }

  /**
   * Nová, ještě neuložená píseň (UX C 2.7a): Přesunout i Kopírovat jen změní knihovnu prvního uložení.
   * Věta v dialogu místo věty o zdroji, o kopii i rámečku 2.3. @param {string} toName
   */
  function unsavedText(toName) {
    return 'Píseň ještě není uložená. Uloží se do knihovny ' + toName + '.';
  }

  /** Lišta po akci u neuložené písně (UX C 2.7a), bez Vrátit. @param {string} toName */
  function unsavedDoneText(toName) {
    return 'Píseň se uloží do knihovny ' + toName + '.';
  }

  /** Lišta po akci (UX 7). @param {boolean} move @param {string} title @param {string} toName */
  function doneText(move, title, toName) {
    return move ? q(title) + ' je teď v knihovně ' + toName + '.' : 'Kopie je v knihovně ' + toName + '.';
  }

  /**
   * Přesun / kopie se nepovedly (kód LC.libs.transfer). pending ukazuje dialog, ne lištu.
   * @param {boolean} move @param {string} code @param {string} toName
   */
  function failText(move, code, toName) {
    const what = move ? 'Přesun se nepovedl' : 'Kopie se nepovedla';
    switch (code) {
      case 'missing': return what + ': píseň už v knihovně není.';
      case 'unknown': return what + ': knihovna ' + toName + ' už není připojená.';
      case 'read_only': return what + ': do knihovny ' + toName + ' teď nemůžeš zapisovat.';
      case 'stale': return what + ': píseň se mezitím změnila. Zkus to znovu.';
      case 'quota': return what + ': úložiště prohlížeče je plné.';
      default: return what + ': píseň nejde přečíst.';
    }
  }

  /**
   * Řetězený přesun (UX C 2.4): rámeček místo výběru knihovny. here = knihovna, do které se píseň
   * přesouvá (kde je teď), src = zdroj přesunu (null = neznámý, už odpojený).
   * @param {string} here @param {LibInfo | null} src
   * @returns {{ first: string, second: string, sync: boolean }}
   */
  function pendingText(here, src) {
    const first = 'Píseň se teprve přesouvá do knihovny ' + here + '.';
    if (src && src.L && src.off) {
      return {
        first,
        second: 'Z knihovny ' + src.name + ' ji Lyricon nemůže smazat, protože tam teď nemáš právo zápisu. Přesun se dokončí, až ti vlastník repa zápis vrátí. Když knihovnu ' + src.name + ' odpojíš, píseň v ní ostatním členům zůstane.',
        sync: false,
      };
    }
    return { first, second: 'Jinam ji přesuneš, až se dokončí synchronizace.', sync: true };
  }
  const OFFLINE_TEXT = 'Jsi offline. Přesun se dokončí po připojení k internetu.';

  /**
   * Proč LC.libs.undo vrátil false (UX C 2.5), v pořadí tabulky. u kopie jen changed / quota.
   * @param {{ getItem(k: string): string | null }} storage @param {Transfer} t
   * @param {(L: string) => { writable: boolean } | null} libOf knihovna kapely podle id, null = není připojená
   * @returns {'gone' | 'readonly' | 'changed' | 'quota'}
   */
  function undoReason(storage, t, libOf) {
    if (t.move && t.from) {
      const src = libOf(t.from);
      if (!src) return 'gone';
      if (!src.writable) return 'readonly';
    }
    if (storage.getItem(LC.store.SONG_PREFIX + t.newId) !== t.newUrl) return 'changed';
    return 'quota';
  }

  /**
   * Chybová lišta po Vrátit (UX C 2.5).
   * @param {boolean} move @param {'gone' | 'readonly' | 'changed' | 'quota'} why @param {string} fromName @param {string} toName
   */
  function undoFailText(move, why, fromName, toName) {
    if (why === 'quota') return 'Vrátit se nepovedlo: úložiště prohlížeče je plné.';
    if (!move) return 'Kopii nejde vrátit, mezitím se změnila. Smaž ji v ⋯ → Smazat.';
    if (why === 'gone') return 'Přesun nejde vrátit: knihovna ' + fromName + ' už není připojená. Píseň zůstává v knihovně ' + toName + '.';
    if (why === 'readonly') return 'Přesun nejde vrátit: do knihovny ' + fromName + ' teď nemůžeš zapisovat. Píseň zůstává v knihovně ' + toName + '.';
    return 'Píseň se mezitím změnila, proto ji Vrátit nevrátí. Zpátky ji přesuneš v ⋯ → Přesunout do…, až se přesun dokončí.';
  }

  /** Lišta po úspěšném Vrátit. @param {boolean} move @param {string} title @param {string} fromName */
  function undoOkText(move, title, fromName) {
    return move ? 'Přesun je vrácený. ' + q(title) + ' je zase v knihovně ' + fromName + '.' : 'Kopie je zrušená.';
  }

  /**
   * Lišty po synchronizaci zdroje (UX C 2.6): přesun se zrušil sám, nebo zdroj mezitím někdo upravil
   * a píseň zůstala v obou knihovnách. Vrací věty a id, které už se jako „vrácená smazaná píseň“
   * hlásit nemají (zdroj se upravil jinde).
   * @param {{ unmoved: { id: string, to: string, lib?: string }[], restored: string[] }} res
   * @param {string} srcName název knihovny, která synchronizovala (zdroje)
   * @param {(L: string) => string | null} nameOf název připojené knihovny, null = už není
   * @param {(id: string) => string} titleOf
   * @returns {{ lines: string[], ids: string[] }}
   */
  function syncNotes(res, srcName, nameOf, titleOf) {
    const lines = [];
    const ids = [];
    for (const u of res.unmoved || []) {
      const t = titleOf(u.id);
      if (res.restored.includes(u.id)) {
        lines.push(q(t) + ' mezitím někdo upravil v knihovně ' + srcName + ', takže zůstala v obou knihovnách.');
        ids.push(u.id);
      } else {
        const to = u.lib === undefined ? null : nameOf(u.lib);
        lines.push('Přesun ' + q(t) + (to ? ' do knihovny ' + to : '') + ' se nedokončil. Píseň je zase v knihovně ' + srcName + '.');
      }
    }
    return { lines, ids };
  }

  /**
   * Dialog Přesunout / Kopírovat (UX 7, C 2.3, 2.4, 2.7).
   * @param {{
   *   libraries: () => LibInfo[],
   *   online: () => boolean,
   *   syncAll: () => Promise<unknown>,
   *   pendingFrom: (id: string) => { from: string } | null,
   *   undoFor: (id: string) => Transfer | null,
   *   transfer: (id: string, to: string, move: boolean) => Promise<unknown>,
   *   undo: (t: Transfer) => Promise<unknown>,
   *   unsaved?: (id: string) => boolean,
   *   confirmMs?: number,
   * }} deps
   */
  function create(deps) {
    const { h } = LC.dom;

    /** @param {string} L */
    const info = (L) => deps.libraries().find((l) => l.L === L) || null;

    /**
     * Otevře dialog. song = { id, title, L }; move = Přesunout / Kopírovat; back = kam vrátit fokus
     * po Zrušit / Esc (⋯ nebo čip; hledá se až při zavření, knihovna se mezitím mohla překreslit).
     * ai = přesun od AI: cíl zamčený, vrací odpověď.
     * @param {{ id: string, title: string, L: string }} song @param {boolean} move @param {() => HTMLElement | null} back
     * @param {{ to: string, signal?: AbortSignal } | null} [ai]
     * @returns {Promise<'yes' | 'no' | 'timeout'>}
     */
    function open(song, move, back, ai = null) {
      return new Promise((resolve) => {
        let answer = /** @type {'yes' | 'no' | 'timeout'} */ ('no');
        let mode = /** @type {'pick' | 'pending'} */ (!ai && move && MOVE && deps.pendingFrom(song.id) ? 'pending' : 'pick');
        let isMove = move && (MOVE || !!ai);
        /** @type {string | null} */
        let choice = ai ? ai.to : null;
        let syncing = false;
        /** Kam jde fokus po zavření (akce ho řeší sama: Vrátit, nová píseň). */
        let refocus = true;
        const body = h('div', { className: 'move-body' });
        const dlg = LC.dom.dialog(heading(isMove, song.title, !!ai), [body], [], {
          className: 'move-dialog',
          onClose: () => {
            clearTimeout(timer);
            clearInterval(poll);
            if (ai && ai.signal) ai.signal.removeEventListener('abort', onAbort);
            const el = refocus ? back() : null;
            if (el && el.isConnected) el.focus();
            resolve(answer);
          },
        });
        if (ai) dlg.setAttribute('role', 'alertdialog');
        const title = /** @type {HTMLElement} */ (dlg.querySelector('h2'));
        const close = () => dlg.close();
        /** @type {any} */
        let timer = null;
        /** @type {any} */
        let poll = null;
        const onAbort = () => {
          answer = 'timeout';
          close();
        };
        if (ai) {
          timer = setTimeout(onAbort, deps.confirmMs || 45000);
          if (ai.signal) {
            if (ai.signal.aborted) setTimeout(onAbort, 0);
            else ai.signal.addEventListener('abort', onAbort, { once: true });
          }
        }

        /** Obsah dialogu (podmíněné prvky = null). @param {(Node | null)[]} nodes */
        const fill = (nodes) => body.replaceChildren(...nodes.filter(/** @returns {n is Node} */ (n) => !!n));
        /** @param {string} sel */
        const focus = (sel) => {
          const el = /** @type {HTMLElement | null} */ (body.querySelector(sel));
          if (el) el.focus();
        };

        function paint(focusSel = '') {
          title.textContent = heading(isMove, song.title, !!ai);
          const src = info(song.L);
          if (!src) {
            body.replaceChildren(h('p', { text: 'Knihovna písně už není připojená.' }), h('div', { className: 'dialog-buttons' }, [h('button', { type: 'button', className: 'move-cancel', text: 'Zavřít', onclick: close })]));
            focus('.move-cancel');
            return;
          }
          if (mode === 'pending') {
            const pf = deps.pendingFrom(song.id);
            if (!pf) {
              mode = 'pick';
              paint('input[name="move-to"]:not([disabled])');
              return;
            }
            const t = pendingText(src.name, info(pf.from));
            const online = deps.online();
            const undoT = deps.undoFor(song.id);
            fill([
              h('div', { className: 'gh-problem calm move-pending' }, [
                h('p', { className: 'move-info' }, [LC.dom.icon('info', 'move-ico'), h('span', { text: t.first + ' ' + t.second })]),
              ]),
              t.sync && !online ? h('p', { className: 'muted move-offline', text: OFFLINE_TEXT }) : null,
              h('p', { className: 'muted move-status', role: 'status', text: syncing ? 'Synchronizuji…' : '' }),
              h('div', { className: 'gh-row move-actions' }, [
                // Během synchronizace aria-disabled, ne disabled: fokus zůstane na tlačítku (UX kapela-repo krok C).
                t.sync ? h('button', { type: 'button', className: 'move-sync', text: 'Synchronizovat teď', disabled: !online, 'aria-disabled': syncing ? 'true' : null, onclick: () => {
                  if (!syncing && deps.online()) void syncNow();
                } }) : null,
                undoT ? h('button', { type: 'button', className: 'move-undo', text: 'Vrátit přesun', onclick: () => {
                  refocus = false;
                  close();
                  void deps.undo(undoT);
                } }) : null,
                h('button', { type: 'button', className: 'move-to-copy', text: 'Kopírovat do…', onclick: () => {
                  mode = 'pick';
                  isMove = false;
                  paint('input[name="move-to"]:checked');
                } }),
              ]),
              h('div', { className: 'dialog-buttons' }, [h('button', { type: 'button', className: 'move-cancel', text: 'Zavřít', onclick: close })]),
            ]);
            focus(focusSel || (t.sync && online ? '.move-sync' : '.move-to-copy'));
            return;
          }
          const all = deps.libraries().filter((l) => l.L !== song.L);
          // Moje písně první (při přesunu z kapely), pak kapely v pořadí připojení.
          const opts = ai ? all.filter((l) => l.L === ai.to) : all;
          if (choice === null || !opts.some((l) => l.L === choice && !l.off)) {
            const first = opts.find((l) => !l.off);
            choice = first ? first.L : null;
          }
          const to = choice === null ? null : info(choice);
          // Neuložená píseň (UX C 2.7a): nic se nekopíruje ani nikomu nezmizí, jen jiná knihovna pro první uložení.
          const unsaved = !ai && !!deps.unsaved && deps.unsaved(song.id);
          const warn = isMove && to && !unsaved ? browserOnlyWarning(src, to) : null;
          const vis = to ? visibility(to) : null;
          fill([
            h('p', { className: 'fine muted move-from', text: nowIn(src) }),
            opts.length ? h('fieldset', { className: 'gh-choice move-pick' }, [
              h('legend', { className: 'sr-only', text: isMove ? 'Kam přesunout' : 'Kam kopírovat' }),
              ...opts.map((l, i) => {
                const id = 'move-to-' + i;
                return h('label', { className: 'move-opt' + (l.off ? ' off' : ''), for: id }, [
                  h('input', {
                    id, type: 'radio', name: 'move-to', value: l.L, checked: l.L === choice, disabled: !!l.off || !!ai, 'aria-describedby': id + '-d',
                    onchange: () => {
                      choice = l.L;
                      paint('input[name="move-to"]:checked');
                    },
                  }),
                  h('span', { className: 'move-opt-text' }, [
                    h('span', { className: 'move-opt-name', text: l.name }),
                    h('span', { id: id + '-d', className: 'move-opt-d', text: optionDetail(l) }),
                  ]),
                ]);
              }),
            ]) : h('p', { className: 'muted', text: 'Jiná knihovna tu není.' }),
            vis ? h('p', { className: 'move-vis', text: vis }) : null,
            warn ? h('div', { className: 'gh-problem gh-all move-warn' }, [h('p', { text: warn })]) : null,
            warn && !ai ? h('p', { className: 'move-copy-hint' }, [
              document.createTextNode('Chceš, aby píseň zůstala i v kapele? Použij '),
              h('button', { type: 'button', className: 'linklike move-switch', text: 'Kopírovat', onclick: () => {
                isMove = false;
                // Odkaz v kopii zmizí (rámeček patří jen k přesunu): fokus na vybranou knihovnu.
                paint('input[name="move-to"]:checked');
              } }),
              document.createTextNode('.'),
            ]) : null,
            to && !warn ? h('p', { className: 'fine muted move-src', text: unsaved ? unsavedText(to.name) : isMove ? sourceText(src) : copyText(src, to) }) : null,
            h('div', { className: 'dialog-buttons' }, [
              h('button', { type: 'button', className: 'move-cancel', text: ai ? 'Nepřesouvat' : 'Zrušit', onclick: close }),
              h('button', {
                type: 'button', className: 'primary move-do', text: isMove ? 'Přesunout' : 'Kopírovat', disabled: !to,
                onclick: () => {
                  if (!to) return;
                  answer = 'yes';
                  refocus = false;
                  close();
                  if (!ai) void deps.transfer(song.id, to.L, isMove);
                },
              }),
            ]),
          ]);
          focus(focusSel || (ai ? '.move-cancel' : 'input[name="move-to"]:checked'));
          if (!body.contains(document.activeElement)) focus(ai ? '.move-cancel' : 'input[name="move-to"]:checked, .move-cancel');
        }

        async function syncNow() {
          syncing = true;
          // Jen text v existující živé oblasti a stav tlačítka: překreslení by fokus shodilo na body a
          // nově vložený role=status s textem čtečky nepřečtou.
          const st = body.querySelector('.move-status');
          if (st) st.textContent = 'Synchronizuji…';
          const btn = body.querySelector('.move-sync');
          if (btn) btn.setAttribute('aria-disabled', 'true');
          try {
            await deps.syncAll();
          } finally {
            syncing = false;
          }
          if (!dlg.open) return;
          // Přesun se dokončil: běžný výběr knihovny, fokus na první rádio (UX C 2.4).
          if (!deps.pendingFrom(song.id)) {
            mode = 'pick';
            choice = null;
            paint('input[name="move-to"]:not([disabled])');
          } else paint('.move-sync');
        }

        // Stav přesunu se může změnit i bez tlačítka (automatická synchronizace, jiná karta).
        if (mode === 'pending') {
          poll = setInterval(() => {
            if (mode === 'pending' && !syncing && !deps.pendingFrom(song.id)) {
              const had = body.contains(document.activeElement);
              mode = 'pick';
              paint(had ? 'input[name="move-to"]:not([disabled])' : '');
            }
          }, 1000);
        }
        paint();
      });
    }

    return { open };
  }

  const api = {
    MOVE, DONE_MS, OFFLINE_TEXT,
    service, optionDetail, heading, nowIn, visibility, sourceText, browserOnlyWarning, copyText, unsavedText, unsavedDoneText, doneText, failText,
    pendingText, undoReason, undoFailText, undoOkText, syncNotes, create,
  };
  LC.moveui = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
