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

  /** @typedef {{ label: string, run: () => void, danger?: boolean, current?: boolean } | null} MenuItem null = oddělovač */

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
        text: it.label,
        onclick: () => {
          closeMenu();
          anchor.focus();
          it.run();
        },
      }));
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
        anchor.focus();
      }
    });
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const hgt = el.offsetHeight;
    const left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
    const top = r.bottom + 4 + hgt > innerHeight - 8 ? Math.max(8, r.top - hgt - 4) : r.bottom + 4;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    anchor.setAttribute('aria-expanded', 'true');
    openMenuState = { el, anchor };
    document.addEventListener('pointerdown', outside, true);
    if (buttons[0]) buttons[0].focus();
  }

  /**
   * Modální dialog (<dialog>): drží fokus, Esc zavře. Vrací prvek dialogu.
   * @param {string} title @param {(Node | null | false)[]} body
   * @param {{ label: string, run?: (close: () => void) => void, primary?: boolean }[]} buttons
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
        type: 'button', className: b.primary ? 'primary' : '', text: b.label,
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
        timer = setTimeout(hide, opts.ms || (actions.length ? 10000 : 5000));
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
   * přepočítání rozložení i pro celou píseň. Šířka se zaznamená až po nastavení výšky
   * (kontrola kroku 2): když nová výška přidá stránce posuvník a pole se zúží, výška se hned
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
   * Jiná šířka pole = jiné zalomení, takže výšku přepočítat (výběr řádku s ⋯, panel, otočení;
   * UX kontrola kroku 2, kolo 2). Reaguje jen na změnu šířky, vlastní změna výšky smyčku nespustí.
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
   * na sousední řádek písně, jinak se pohybuje uvnitř pole (UX kontrola kroku 2).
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
   * Ikona článků řetězu (⛓) jako inline SVG v barvě textu: emoji font ji kreslí jako šedé „88“
   * a „⛓2“ se pak čte jako „882“ (UX kontrola kroku 3). Pro čtečky je skrytá.
   * @returns {SVGSVGElement}
   */
  function chainIcon() {
    const svg = /** @type {SVGSVGElement} */ (document.createElementNS(SVG, 'svg'));
    svg.setAttribute('class', 'chain-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (const d of ['M6.6 9.4l2.8-2.8', 'M7.3 4.7l1.4-1.4a2.6 2.6 0 0 1 3.7 3.7L11 8.4', 'M8.7 11.3l-1.4 1.4a2.6 2.6 0 0 1-3.7-3.7L5 7.6']) {
      const p = document.createElementNS(SVG, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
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
    // přepočet rozložení u každého pole (kontrola kroku 3).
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

  const api = { $, h, openMenu, closeMenu, dialog, createToast, autosize, singleLine, caretEdges, chainIcon, fitWidth };
  LC.dom = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
