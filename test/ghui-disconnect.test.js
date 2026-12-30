'use strict';
// Dialog odhlášení (src/ghui.js, section): když výpočet neodeslaných změn selže (pending() vyhodí
// výjimku), potvrzení nesmí zůstat trvale aria-disabled. Malý falešný DOM jen pro tuto sekci,
// ostatní DOM dialogu ověřuje smoke.
const test = require('node:test');
const assert = require('node:assert/strict');
const LC = require('./load.js');
require('../src/dom.js');
require('../src/ghui.js');

const A = LC.auth;
const PAT = 'github_pat_11TOMASDISCONNECT0000000000000000';

class FakeNode {
  constructor() {
    /** @type {FakeElement | null} */
    this.parentNode = null;
  }
  get isConnected() {
    let n = /** @type {any} */ (this);
    while (n.parentNode) n = n.parentNode;
    return !!n.root;
  }
  remove() {
    if (!this.parentNode) return;
    const kids = this.parentNode.childNodes;
    kids.splice(kids.indexOf(this), 1);
    this.parentNode = null;
  }
}

class FakeText extends FakeNode {
  constructor(text) {
    super();
    this.data = String(text);
  }
  get textContent() {
    return this.data;
  }
}

class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    /** @type {FakeNode[]} */
    this.childNodes = [];
    this.attrs = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.value = '';
    this.checked = false;
    this.tabIndex = 0;
    this.scrollTop = 0;
    const el = this;
    this.classList = {
      contains: (c) => el.className.split(/\s+/).includes(c),
      add: (c) => {
        if (!el.classList.contains(c)) el.className = (el.className + ' ' + c).trim();
      },
      remove: (c) => {
        el.className = el.className.split(/\s+/).filter((x) => x && x !== c).join(' ');
      },
      toggle: (c, on) => {
        const want = on === undefined ? !el.classList.contains(c) : !!on;
        if (want) el.classList.add(c);
        else el.classList.remove(c);
        return want;
      },
    };
  }
  get className() {
    return this.attrs.get('class') || '';
  }
  set className(v) {
    this.attrs.set('class', String(v));
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    this.replaceChildren(new FakeText(v));
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  hasAttribute(k) {
    return this.attrs.has(k);
  }
  removeAttribute(k) {
    this.attrs.delete(k);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const l = this.listeners.get(type) || [];
    if (l.includes(fn)) l.splice(l.indexOf(fn), 1);
  }
  click() {
    if (this.attrs.has('disabled')) return;
    for (const fn of this.listeners.get('click') || []) fn({ type: 'click', target: this, preventDefault() {} });
  }
  focus() {
    fakeDocument.activeElement = this;
  }
  appendChild(c) {
    if (c.parentNode) c.remove();
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  append(...cs) {
    for (const c of cs) this.appendChild(typeof c === 'string' ? new FakeText(c) : c);
  }
  replaceChildren(...cs) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this.append(...cs);
  }
  /** @returns {FakeElement[]} */
  descendants() {
    const out = [];
    for (const c of this.childNodes) {
      if (!(c instanceof FakeElement)) continue;
      out.push(c, ...c.descendants());
    }
    return out;
  }
  querySelectorAll(sel) {
    const parts = sel.split(',').map((s) => s.trim().split(/\s+/));
    return this.descendants().filter((el) => parts.some((chain) => matchesChain(el, chain, this)));
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

/** Jednoduchý selektor: tag, .třída, [atr] / [atr="v"], :checked, :not(...). */
function matches(el, simple) {
  let rest = simple;
  const not = [];
  rest = rest.replace(/:not\(([^)]*)\)/g, (_, inner) => {
    not.push(inner);
    return '';
  });
  if (not.some((n) => matches(el, n))) return false;
  if (rest.includes(':checked')) {
    if (!el.checked) return false;
    rest = rest.replace(':checked', '');
  }
  const attrs = [];
  rest = rest.replace(/\[([\w-]+)(?:="([^"]*)")?\]/g, (_, k, v) => {
    attrs.push([k, v]);
    return '';
  });
  for (const [k, v] of attrs) {
    const has = k === 'value' ? true : el.hasAttribute(k);
    const val = k === 'value' ? String(el.value) : el.getAttribute(k);
    if (!has || (v !== undefined && val !== v)) return false;
  }
  const m = rest.match(/^([a-z0-9]*)((?:\.[\w-]+)*)$/i);
  if (!m) throw new Error('falešný DOM neumí selektor ' + simple);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  for (const c of m[2].split('.').filter(Boolean)) if (!el.classList.contains(c)) return false;
  return true;
}

function matchesChain(el, chain, scope) {
  if (!matches(el, chain[chain.length - 1])) return false;
  let i = chain.length - 2;
  let p = el.parentNode;
  while (i >= 0 && p && p !== scope) {
    if (matches(p, chain[i])) i--;
    p = p.parentNode;
  }
  return i < 0;
}

const fakeRoot = new FakeElement('html');
fakeRoot.root = true;
const fakeDocument = {
  activeElement: null,
  documentElement: fakeRoot,
  createElement: (tag) => new FakeElement(tag),
  createElementNS: (_ns, tag) => new FakeElement(tag),
  createTextNode: (t) => new FakeText(t),
  querySelector: (sel) => fakeRoot.querySelector(sel),
  querySelectorAll: (sel) => fakeRoot.querySelectorAll(sel),
  addEventListener() {},
  removeEventListener() {},
};

function memStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

async function flush() {
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
}

/** Připojený GitHub (vlastní token) a otevřený dialog odhlášení; `bands` = deps.bands. */
async function openDisconnect(bands) {
  const storage = memStorage();
  A.savePat(storage, PAT);
  LC.gh.writeConfig(storage, { p: 'github', owner: 'tomas-pise', repo: 'lyricon-texty', branch: '', dir: 'lyricon', rid: 1, etag: null, at: 0, via: 'pat', txt: 0 });
  const cloud = LC.ghui.create({
    storage, fetch: async () => {
      throw new TypeError('Failed to fetch');
    },
    protocol: 'https:', online: () => false, visible: () => true, getHref: () => 'https://lyricon.example/',
    locks: { request: (_n, o, cb) => Promise.resolve((typeof o === 'function' ? o : cb)({})) },
    flush: async () => {}, localIds: () => new Set(), songCount: () => 0, requestPersist: () => {}, toast: () => {},
    onSynced: () => {}, onChange: () => {}, deleteAllSongs: async () => {}, openDialog: () => {}, bands,
  });
  assert.ok(cloud.connected(), 'připojeno');
  const dlg = new FakeElement('dialog');
  dlg.appendChild(new FakeElement('h2'));
  fakeRoot.replaceChildren(dlg);
  const sec = cloud.section(/** @type {any} */ (dlg));
  dlg.appendChild(sec);
  await flush();
  const out = /** @type {FakeElement} */ (sec.querySelector('.gh-disconnect'));
  assert.ok(out, 'tlačítko Odhlásit / Odpojit');
  out.click();
  return sec;
}

test.before(() => {
  globalThis.document = /** @type {any} */ (fakeDocument);
});
test.after(() => {
  delete globalThis.document;
});

test('dialog odhlášení: pending() knihoven kapel vyhodí výjimku → potvrzení není trvale aria-disabled', async () => {
  let calls = 0;
  const sec = await openDisconnect(() => ({
    names: ['Modrá louka'],
    pending: async () => {
      calls++;
      throw new Error('poškozená data kapely');
    },
  }));
  await flush();
  assert.ok(calls >= 1, 'výpočet knihoven kapel proběhl');
  const btn = sec.querySelector('.gh-do-disconnect');
  assert.ok(btn, 'potvrzení odhlášení');
  assert.equal(btn.getAttribute('aria-disabled'), null, 'potvrzení po selhaném výpočtu povolené');
});

test('dialog odhlášení: výpočet projde → potvrzení povolené až po spočítání (kontrola falešného DOM)', async () => {
  /** @type {(v: any) => void} */
  let release = () => {};
  const gate = new Promise((r) => (release = r));
  const sec = await openDisconnect(() => ({ names: ['Modrá louka'], pending: () => gate }));
  await flush();
  assert.equal(sec.querySelector('.gh-do-disconnect').getAttribute('aria-disabled'), 'true', 'během výpočtu zablokované');
  release([{ name: 'Modrá louka', n: 0 }]);
  await flush();
  assert.equal(sec.querySelector('.gh-do-disconnect').getAttribute('aria-disabled'), null, 'po výpočtu povolené');
});
