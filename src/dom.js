// @ts-check
// Pomocné prvky rozhraní: vytváření prvků, menu, dialog, lišty. Jen v prohlížeči.
// Text se do stránky vkládá výhradně přes textContent/value (plán kap. 6.1).
(function (LC) {
  'use strict';

  /** @param {string} id */
  function $(id) {
    return /** @type {HTMLElement} */ (document.getElementById(id));
  }

  /**
   * Vytvoří prvek. Text jde jen přes textContent, nikdy jako HTML.
   * @param {string} tag
   * @param {Record<string, any>} [props] className, text, value, dataset, on*, atributy
   * @param {(Node | null | false | undefined)[]} [children]
   */
  function h(tag, props = {}, children = []) {
    const el = document.createElement(tag);
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'className') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'value') /** @type {HTMLInputElement} */ (el).value = v;
      else if (k === 'checked') /** @type {HTMLInputElement} */ (el).checked = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children) if (c) el.appendChild(c);
    return el;
  }

  /** @typedef {{ label: string, run: () => void, danger?: boolean, current?: boolean, icon?: string } | null} MenuItem null = oddělovač */

  /** @type {{ el: HTMLElement, anchor: HTMLElement } | null} */
  let openMenuState = null;

  function closeMenu() {
    if (!openMenuState) return false;
    const { el, anchor } = openMenuState;
    openMenuState = null;
    el.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    return true;
  }

  /** @param {Event} e */
  function outside(e) {
    if (!openMenuState) return;
    const t = /** @type {Node} */ (e.target);
    if (openMenuState.el.contains(t) || openMenuState.anchor.contains(t)) return;
    closeMenu();
  }

  /** Tlačítko, u kterého je otevřené menu (nebo null). */
  function menuAnchor() {
    return openMenuState ? openMenuState.anchor : null;
  }

  /**
   * Překreslení nahradilo tlačítko otevřeného menu novým: menu zůstane otevřené u nového tlačítka
   * (aria-expanded, návrat fokusu, opakované klepnutí zavře, pozice u tlačítka).
   * @param {HTMLElement} anchor @param {HTMLElement} [clip] posuvný seznam s tlačítkem (mimo jeho viditelnou část = zavřít)
   */
  function moveMenu(anchor, clip) {
    if (!openMenuState) return;
    // Tlačítko se po překreslení mohlo posunout (knihovna řazená podle úpravy): menu přesunout k němu.
    // Když není vidět (skryté, mimo viditelnou část seznamu), menu zavřít a fokus dát na tlačítko.
    const r = anchor.getBoundingClientRect();
    const c = clip ? clip.getBoundingClientRect() : null;
    if (!anchor.offsetParent || (c && (r.bottom <= c.top || r.top >= c.bottom))) {
      const inMenu = openMenuState.el.contains(document.activeElement);
      closeMenu();
      if (inMenu) anchor.focus();
      return;
    }
    openMenuState.anchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    place(openMenuState.el, anchor);
  }

  /** Menu pod tlačítko (u spodního okraje okna nad ně). @param {HTMLElement} el @param {HTMLElement} anchor */
  function place(el, anchor) {
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    const left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
    const top = r.bottom + 4 + hgt > innerHeight - 8 ? Math.max(8, r.top - hgt - 4) : r.bottom + 4;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }

  /**
   * Rozbalovací menu u tlačítka. Šipky přecházejí mezi položkami, Esc zavře a vrátí fokus.
   * @param {HTMLElement} anchor @param {MenuItem[]} items @param {string} label
   */
  function openMenu(anchor, items, label) {
    const again = openMenuState && openMenuState.anchor === anchor;
    closeMenu();
    if (again) return;
    /** @type {HTMLButtonElement[]} */
    const buttons = [];
    const el = h('div', { className: 'menu', role: 'menu', 'aria-label': label }, items.map((it) => {
      if (!it) return h('div', { className: 'menu-sep', role: 'separator' });
      const b = /** @type {HTMLButtonElement} */ (h('button', {
        type: 'button', role: 'menuitem', className: (it.danger ? 'danger' : '') + (it.current ? ' current' : ''),
        onclick: () => {
          closeMenu();
          state.anchor.focus();
          it.run();
        },
      }, [it.icon || it.danger ? icon(it.icon || 'trash') : null, h('span', { className: 'menu-label', text: it.label })]));
      buttons.push(b);
      return b;
    }));
    el.addEventListener('keydown', (e) => {
      const i = buttons.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = buttons.length;
        buttons[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n].focus();
      } else if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        state.anchor.focus();
      }
    });
    // Kotvu může překreslení vyměnit (moveMenu), položky a Esc proto vrací fokus na aktuální.
    const state = { el, anchor };
    document.body.appendChild(el);
    place(el, anchor);
    anchor.setAttribute('aria-expanded', 'true');
    openMenuState = state;
    document.addEventListener('pointerdown', outside, true);
    if (buttons[0]) buttons[0].focus();
  }

  /**
   * Modální dialog (<dialog>): drží fokus, Esc zavře. Vrací prvek dialogu.
   * @param {string} title @param {(Node | null | false)[]} body
   * @param {{ label: string, run?: (close: () => void) => void, primary?: boolean, danger?: boolean }[]} buttons
   * @param {{ className?: string, onClose?: () => void }} [opts]
   */
  function dialog(title, body, buttons, opts = {}) {
    const titleId = 'dlg-' + Math.random().toString(36).slice(2, 8);
    const dlg = /** @type {HTMLDialogElement} */ (h('dialog', { className: 'dialog ' + (opts.className || ''), 'aria-labelledby': titleId }));
    const close = () => dlg.close();
    dlg.append(
      h('h2', { id: titleId, text: title }),
      ...body.filter(/** @returns {b is Node} */ (b) => !!b),
      h('div', { className: 'dialog-buttons' }, buttons.map((b) => h('button', {
        type: 'button', className: (b.primary ? 'primary' : '') + (b.danger ? ' danger' : ''), text: b.label,
        onclick: () => (b.run ? b.run(close) : close()),
      }))),
    );
    dlg.addEventListener('close', () => {
      dlg.remove();
      if (opts.onClose) opts.onClose();
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    return dlg;
  }

  /**
   * Lišta dole vlevo (UX 11): vždy jen jedna, novější nahradí starší, oznamuje se čtečce.
   * @param {HTMLElement} el
   */
  function createToast(el) {
    /** @type {any} */
    let timer = null;
    /** @type {(() => void) | null} */
    let onHide = null;
    function hide() {
      if (timer) clearTimeout(timer);
      timer = null;
      el.classList.add('hidden');
      el.replaceChildren();
      const fn = onHide;
      onHide = null;
      if (fn) fn();
    }
    return {
      /**
       * @param {string} text
       * @param {{ label: string, run: () => void }[]} [actions]
       * @param {{ ms?: number, onHide?: () => void }} [opts]
       */
      show(text, actions = [], opts = {}) {
        hide();
        el.replaceChildren(
          h('span', { className: 'toast-text', text }),
          ...actions.map((a) => h('button', {
            type: 'button', text: a.label,
            onclick: () => {
              hide();
              a.run();
            },
          })),
        );
        el.classList.remove('hidden');
        onHide = opts.onHide || null;
        // Lišta s fokusem (Vrátit po smazání nebo sloučení) se nezavře, dokud fokus neodejde.
        const done = () => {
          if (typeof document !== 'undefined' && el.contains(document.activeElement)) timer = setTimeout(done, 1000);
          else hide();
        };
        timer = setTimeout(done, opts.ms || (actions.length ? 10000 : 5000));
      },
      hide,
      get visible() {
        return !el.classList.contains('hidden');
      },
    };
  }

  /**
   * Víceřádkové pole s textem jednoho řádku (textarea rows=1): výška podle obsahu, aby se
   * dlouhý řádek zalamoval a nikdy neusekl (UX 3.4, 4.2). Zápisy a čtení po dávkách – pár
   * přepočítání rozložení i pro celou píseň. Šířka se zaznamená až po nastavení výšky:
   * když nová výška přidá stránce posuvník a pole se zúží, výška se hned
   * dopočítá pro novou šířku (synchronně, žádný snímek se starou výškou) a ResizeObserver už
   * kvůli tomu nic dalšího nespouští.
   * @param {Iterable<Element>} els
   */
  function autosize(els, again = true) {
    const list = /** @type {HTMLTextAreaElement[]} */ ([...els]);
    for (const el of list) el.style.height = 'auto';
    const heights = list.map((el) => el.scrollHeight);
    const before = list.map((el) => el.clientWidth);
    list.forEach((el, i) => {
      if (heights[i]) el.style.height = heights[i] + 'px';
    });
    const cw = list.map((el) => el.clientWidth);
    list.forEach((el, i) => watchWidth(el, cw[i]));
    const moved = list.filter((el, i) => cw[i] !== before[i]);
    if (again && moved.length) autosize(moved, false);
  }

  /** Poslední známá šířka sledovaných polí. @type {WeakMap<Element, number>} */
  const widths = new WeakMap();
  /** @type {ResizeObserver | null} */
  let widthObserver = null;

  /**
   * Jiná šířka pole = jiné zalomení, takže výšku přepočítat (výběr řádku s ⋯, panel, otočení).
   * Reaguje jen na změnu šířky, vlastní změna výšky smyčku nespustí.
   * @param {HTMLTextAreaElement} el @param {number} width šířka, při které se výška spočítala
   */
  function watchWidth(el, width) {
    if (typeof ResizeObserver !== 'function') return;
    if (!widthObserver) {
      widthObserver = new ResizeObserver((entries) => {
        /** @type {Element[]} */
        const changed = [];
        for (const e of entries) {
          const t = e.target;
          if (!t.isConnected) {
            widthObserver?.unobserve(t);
            widths.delete(t);
            continue;
          }
          const w = t.clientWidth;
          if (w && w !== widths.get(t)) changed.push(t);
        }
        if (changed.length) autosize(changed);
      });
    }
    const seen = widths.has(el);
    widths.set(el, width);
    if (!seen) widthObserver.observe(el);
  }

  /** Konce řádků v poli → mezera (Shift+Enter, vložení, přetažení); kurzor zůstane. @param {HTMLTextAreaElement} el */
  function singleLine(el) {
    if (!/[\r\n]/.test(el.value)) return false;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    el.value = el.value.replace(/\r\n?|\n/g, ' ');
    el.setSelectionRange(start, end);
    return true;
  }

  /** @type {HTMLDivElement | null} */
  let mirror = null;

  /**
   * Je kurzor na první / poslední vizuální řádce zalomeného pole? Šipka nahoru/dolů pak přejde
   * na sousední řádek písně, jinak se pohybuje uvnitř pole.
   * @param {HTMLTextAreaElement} el @param {number} pos
   * @returns {{ first: boolean, last: boolean }}
   */
  function caretEdges(el, pos) {
    const cs = getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    if (el.scrollHeight - pad < lh * 1.5) return { first: true, last: true };
    if (!mirror) {
      mirror = /** @type {HTMLDivElement} */ (h('div', { className: 'caret-mirror', 'aria-hidden': 'true' }));
      document.body.appendChild(mirror);
    }
    const st = mirror.style;
    for (const k of /** @type {const} */ (['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'boxSizing', 'textTransform', 'wordSpacing', 'tabSize'])) {
      st[k] = cs[k];
    }
    st.width = el.getBoundingClientRect().width + 'px';
    const marker = h('span', { text: el.value.slice(pos) || '​' });
    mirror.replaceChildren(document.createTextNode(el.value.slice(0, pos)), marker);
    const top = marker.offsetTop - parseFloat(cs.paddingTop) - parseFloat(cs.borderTopWidth);
    const total = mirror.clientHeight - pad;
    const caretLine = Math.round(top / lh);
    const lines = Math.max(1, Math.round(total / lh));
    mirror.replaceChildren();
    return { first: caretLine <= 0, last: caretLine >= lines - 1 };
  }

  const SVG = 'http://www.w3.org/2000/svg';

  /**
   * Jednotná sada čárových ikon 24×24 (redesign kap. 8, DESIGN.md Ikony): inline SVG v barvě textu,
   * pro čtečky skryté (popisek nese tlačítko). Tvary jsou konstanty, žádný text od uživatele.
   * @type {Record<string, string>}
   */
  const ICONS = {
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    note: '<path d="M20 11.5a8 8 0 0 1-11.7 7.1L4 20l1.3-4A8 8 0 1 1 20 11.5z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.5"/><path d="M12 17h.01"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    heartf: '<path fill="currentColor" d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L11.8 5.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    cloud: '<path d="M17.5 19H8a6 6 0 1 1 5.7-7.9h.3a4.4 4.4 0 0 1 3.5 7.9z"/>',
    cloudok: '<path d="M17.5 19H8a6 6 0 1 1 5.7-7.9h.3a4.4 4.4 0 0 1 3.5 7.9z"/><path d="m9 14 2 2 3.5-3.5"/>',
    cloudoff: '<path d="M17.5 19H8a6 6 0 1 1 5.7-7.9h.3a4.4 4.4 0 0 1 3.5 7.9z"/><path d="m10 12 4 4M14 12l-4 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    sync: '<path d="M20 12a8 8 0 0 1-14 5.3"/><path d="M4 12a8 8 0 0 1 14-5.3"/><path d="M18 3v4h-4"/><path d="M6 21v-4h4"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>',
    left: '<path d="m15 6-6 6 6 6"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
    share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16v4M17 18h4"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM21 14v.01M14 21h.01M17 21h4v-4"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><path d="M7 7h.01"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
    rename: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    ext: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    // Důraz (UX přízvuků 4.7): A s čarou pod ním.
    stress: '<path d="M6.5 16 12 4l5.5 12"/><path d="M8.6 11.5h6.8"/><path d="M4 20h16"/>',
    // Akordy (UX akordů 4.4): nota.
    chord: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    // Pořadí písní (UX koncertu kap. 4): očíslovaný seznam; úchyt pro přesun tahem = dva sloupce teček.
    order: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    // Zpěvník (UX koncertu 3.1, 3.7): kniha, tiskárna, posuvníky možností.
    songbook: '<path d="M5 4.5h11a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2zM5 17.5a2 2 0 0 1 2-2h11M9 8h5"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4.5v5M8 14.5v5"/>',
    grip: '<circle cx="9" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.4" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.4" fill="currentColor" stroke="none"/>',
  };

  /**
   * Ikona ze sady jako SVG prvek (třída ico + volitelné další). Tvary se skládají přes
   * createElementNS z konstant výše, ne přes HTML.
   * @param {string} name @param {string} [cls]
   * @returns {SVGSVGElement}
   */
  function icon(name, cls) {
    // Naparsovaná ikona se drží jako šablona a vrací se její kopie: překreslení písně se stovkami
    // řádků jinak parsovalo tytéž tvary znovu u každého řádku.
    const key = name + ' ' + (cls || '');
    let tpl = iconCache.get(key);
    if (!tpl) iconCache.set(key, (tpl = buildIcon(name, cls)));
    return /** @type {SVGSVGElement} */ (tpl.cloneNode(true));
  }

  /** @type {Map<string, SVGSVGElement>} */
  const iconCache = new Map();

  /** @param {string} name @param {string} [cls] @returns {SVGSVGElement} */
  function buildIcon(name, cls) {
    const svg = /** @type {SVGSVGElement} */ (document.createElementNS(SVG, 'svg'));
    svg.setAttribute('class', 'ico' + (cls ? ' ' + cls : '') + ' ico-' + name);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const re = /<(\w+)\s([^>]*?)\/>/g;
    let m;
    while ((m = re.exec(ICONS[name] || ''))) {
      const el = document.createElementNS(SVG, m[1]);
      const attr = /([\w-]+)="([^"]*)"/g;
      let a;
      while ((a = attr.exec(m[2]))) el.setAttribute(a[1], a[2]);
      svg.appendChild(el);
    }
    return svg;
  }

  /**
   * Prvky s data-icon v hlavičce a spodní liště (index.html) dostanou ikonu na začátek.
   * @param {ParentNode} root
   */
  function hydrateIcons(root) {
    for (const el of root.querySelectorAll('[data-icon]')) {
      const name = /** @type {HTMLElement} */ (el).dataset.icon || '';
      if (!el.querySelector('svg.ico')) el.prepend(icon(name));
    }
  }

  /**
   * Ikona článků řetězu (⛓): emoji font ji kreslí jako šedé „88“ a „⛓2“ se pak čte jako „882“.
   * Teď ikona link ze sady, pro čtečky skrytá.
   * @returns {SVGSVGElement}
   */
  function chainIcon() {
    return icon('link', 'chain-icon');
  }

  /**
   * GitHub mark (Invertocat) z oficiálního balíčku značky (icons/brand/README.md), cesta beze změny.
   * Barvu (jen černá, nebo bílá v tmavém režimu) dává CSS .svc-gh.
   */
  const GITHUB_MARK = 'M41.4395 69.3848C28.8066 67.8535 19.9062 58.7617 19.9062 46.9902C19.9062 42.2051 21.6289 37.0371 24.5 33.5918C23.2559 30.4336 23.4473 23.7344 24.8828 20.959C28.7109 20.4805 33.8789 22.4902 36.9414 25.2656C40.5781 24.1172 44.4062 23.543 49.0957 23.543C53.7852 23.543 57.6133 24.1172 61.0586 25.1699C64.0254 22.4902 69.2891 20.4805 73.1172 20.959C74.457 23.543 74.6484 30.2422 73.4043 33.4961C76.4668 37.1328 78.0937 42.0137 78.0937 46.9902C78.0937 58.7617 69.1934 67.6621 56.3691 69.2891C59.623 71.3945 61.8242 75.9883 61.8242 81.252L61.8242 91.2051C61.8242 94.0762 64.2168 95.7031 67.0879 94.5547C84.4102 87.9512 98 70.6289 98 49.1914C98 22.1074 75.9883 6.69539e-07 48.9043 4.309e-07C21.8203 1.92261e-07 -1.9479e-07 22.1074 -4.3343e-07 49.1914C-6.20631e-07 70.4375 13.4941 88.0469 31.6777 94.6504C34.2617 95.6074 36.75 93.8848 36.75 91.3008L36.75 83.6445C35.4102 84.2188 33.6875 84.6016 32.1562 84.6016C25.8398 84.6016 22.1074 81.1563 19.4277 74.7441C18.375 72.1602 17.2266 70.6289 15.0254 70.3418C13.877 70.2461 13.4941 69.7676 13.4941 69.1934C13.4941 68.0449 15.4082 67.1836 17.3223 67.1836C20.0977 67.1836 22.4902 68.9063 24.9785 72.4473C26.8926 75.2227 28.9023 76.4668 31.2949 76.4668C33.6875 76.4668 35.2187 75.6055 37.4199 73.4043C39.0469 71.7773 40.291 70.3418 41.4395 69.3848Z';

  /**
   * Logo služby úložiště vedle jejího názvu (UX ikon úložišť kap. 1–4): google = barevné G
   * (jen tlačítko přihlášení), drive = logo Google Disku, github = GitHub mark. Pro čtečky
   * skryté, název nese text vedle. Obrázky jsou v repu (CSP img-src 'self').
   * @param {'google' | 'drive' | 'github'} name @param {number} size px (20 tlačítka, 16 nadpisy a patička)
   * @returns {Element}
   */
  function brandIcon(name, size) {
    if (name === 'github') {
      const svg = document.createElementNS(SVG, 'svg');
      svg.setAttribute('class', 'svc-ico svc-gh');
      svg.setAttribute('viewBox', '0 0 98 96');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', GITHUB_MARK);
      svg.appendChild(p);
      return svg;
    }
    const g = name === 'google';
    return h('img', {
      src: g ? './icons/brand/google-g.png' : './icons/brand/google-drive.png', alt: '', 'aria-hidden': 'true',
      width: size, height: size, className: 'svc-ico ' + (g ? 'svc-g' : 'svc-drive'),
    });
  }

  /** Šířka pole jen podle textu (náhrada CSS field-sizing: content ve Firefoxu a starším Safari). */
  const fieldSizing = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');
  /** @type {HTMLSpanElement | null} */
  let widthMirror = null;

  /**
   * Bez field-sizing nastaví poli šířku podle jeho textu (nebo placeholderu), ať název části nezabere
   * celý řádek a ▾ zůstane hned za ním; s field-sizing nedělá nic. min/max šířka zůstává na CSS.
   * @param {Iterable<HTMLInputElement>} els
   */
  function fitWidth(els) {
    if (fieldSizing) return;
    if (!widthMirror) {
      widthMirror = /** @type {HTMLSpanElement} */ (h('span', { className: 'width-mirror', 'aria-hidden': 'true' }));
      document.body.appendChild(widthMirror);
    }
    const st = widthMirror.style;
    // Nejdřív změřit všechna pole, pak zapsat šířky: střídání čtení a zápisu by vynutilo
    // přepočet rozložení u každého pole.
    /** @type {[HTMLInputElement, number][]} */
    const widths = [];
    for (const el of els) {
      const cs = getComputedStyle(el);
      for (const k of /** @type {const} */ (['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'textTransform', 'wordSpacing', 'paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth', 'boxSizing'])) {
        st[k] = cs[k];
      }
      widthMirror.textContent = el.value || el.placeholder || ' ';
      // +2 px na kurzor na konci textu.
      widths.push([el, Math.ceil(widthMirror.getBoundingClientRect().width) + 2]);
    }
    for (const [el, w] of widths) el.style.width = w + 'px';
    widthMirror.textContent = '';
  }

  const api = { $, h, openMenu, closeMenu, menuAnchor, moveMenu, dialog, createToast, autosize, singleLine, caretEdges, chainIcon, icon, brandIcon, hydrateIcons, fitWidth };
  LC.dom = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
