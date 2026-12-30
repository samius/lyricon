// Smoke 42 – přepínač vzhledu (Podle systému / Světlý / Tmavý) v patičce knihovny.
// Počítač 1280×900: místo v patičce (pod Úložištěm, nad zkratkami), radio skupina s popiskem Vzhled, výchozí
// Podle systému. Volba proti opačnému systému (tokeny, color-scheme, theme-color, GitHub mark na obyčejném
// i hlavním tlačítku, kontrast patičky), přepnutí bez přechodů barev (s kontrolou kontroly), obnovení stránky
// = první snímek už ve zvoleném režimu (záznam z init skriptu při vložení <body> a v prvním snímku; kontrola
// kontroly se zablokovaným src/theme.js), změna systému při pevné volbě nic nemění, návrat na Podle systému
// (klíč zmizí, živé sledování systému), klávesnice (šipky, Tab ven a zpět, fokus po překreslení), druhá karta
// převezme volbu, žádné porušení CSP. Telefon 390×844 (dotyk): volba ve ☰ knihovně, segmenty ≥ 44 px;
// 320 px s písmem 200 %: segmenty celé, bez vodorovného posunu knihovny.
// Snímky (SMOKE_SHOTS): 1280 a 390 ve Světlém i Tmavém proti opačnému systému + patička s přepínačem.
// Jen sekce 42: SMOKE_ONLY=42.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { CONTRAST_JS } = require('./smoke-design.js');

/** Záznam stavu při vložení <body> a v prvním snímku s <body>, porušení CSP (init skript, běží před stránkou). */
const FIRST_JS = `
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  const rec = (when) => {
    const b = document.body;
    if (!b) return null;
    const tc = [...document.querySelectorAll('meta[name="theme-color"]')].find((m) => !m.media || matchMedia(m.media).matches);
    return { when, theme: document.documentElement.dataset.theme || '', bg: getComputedStyle(b).backgroundColor, scheme: getComputedStyle(document.documentElement).colorScheme, tc: tc ? tc.content : '' };
  };
  new MutationObserver((_, o) => { if (document.body) { o.disconnect(); window.__atBody = rec('body'); } }).observe(document, { childList: true, subtree: true });
  const raf = () => requestAnimationFrame(() => { const r = rec('frame'); if (r) window.__first = r; else raf(); });
  raf();
`;

/** Platná theme-color (meta, jejíž media odpovídá). */
const TC_JS = `([...document.querySelectorAll('meta[name="theme-color"]')].find((m) => !m.media || matchMedia(m.media).matches) || { content: '' }).content`;
const LIGHT_BG = 'rgb(245, 246, 250)';
const DARK_BG = 'rgb(14, 20, 48)';

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeTheme(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;
  const shotsDir = process.env.SMOKE_SHOTS || '';
  /** Výřez prvku do SMOKE_SHOTS. @param {any} p @param {string} sel @param {string} name */
  async function crop(p, sel, name) {
    if (!shotsDir) return;
    fs.mkdirSync(shotsDir, { recursive: true });
    await p.locator(sel).screenshot({ path: path.join(shotsDir, name + '.png') });
  }
  /** @type {any[]} */
  const contexts = [];
  async function ctxOf(opts) {
    const c = await browser.newContext({ serviceWorkers: 'block', ...opts });
    contexts.push(c);
    await c.addInitScript(FIRST_JS);
    await c.addInitScript(CONTRAST_JS);
    return c;
  }
  /** Stav vzhledu ve stránce. @param {any} p */
  const state = (p) => p.evaluate(`(() => {
    const r = document.documentElement; const on = document.querySelector('.lib-theme input:checked');
    return { choice: on ? on.value : null, theme: r.dataset.theme, fixed: r.hasAttribute('data-theme-fixed'), scheme: getComputedStyle(r).colorScheme,
      bg: getComputedStyle(document.body).backgroundColor, tokenBg: getComputedStyle(r).getPropertyValue('--bg').trim(), tc: ${TC_JS},
      key: localStorage.getItem('lyricon:theme'), labelOn: (document.querySelector('.lib-theme .seg-opt.on') || { textContent: '' }).textContent };
  })()`);
  /** Volba segmentem (myš nebo dotyk). @param {any} p @param {string} label */
  async function pick(p, label, touch = false) {
    const opt = p.locator('.lib-theme .seg-opt', { hasText: label });
    await opt.scrollIntoViewIfNeeded();
    if (touch) await opt.tap();
    else await opt.click();
    await waitFor(p, `(document.querySelector('.lib-theme .seg-opt.on') || {}).textContent === ${JSON.stringify(label)}`);
  }
  /** GitHub mark na obyčejném a hlavním tlačítku (dočasně vložené do patičky). @param {any} p */
  const marks = (p) => p.evaluate(`(() => {
    const foot = document.querySelector('#library .lib-foot');
    const a = document.createElement('button'); a.append(LC.dom.brandIcon('github', 16));
    const b = document.createElement('button'); b.className = 'primary'; b.append(LC.dom.brandIcon('github', 16));
    foot.append(a, b);
    const r = { plain: getComputedStyle(a.firstChild).fill, primary: getComputedStyle(b.firstChild).fill };
    a.remove(); b.remove(); return r;
  })()`);
  /** Běžící přechody (CSS transitions) ve stránce. @param {any} p */
  const transitions = (p) => p.evaluate(`document.getAnimations().filter((a) => a.constructor.name === 'CSSTransition').length`);
  const exp = (mode, fixed) => ({ theme: mode, fixed, scheme: fixed ? mode : 'light dark', bg: mode === 'dark' ? DARK_BG : LIGHT_BG, tc: mode === 'dark' ? '#0e1430' : '#ffffff' });
  /** @param {any} s @param {any} e */
  const matches = (s, e) => s.theme === e.theme && s.fixed === e.fixed && s.scheme === e.scheme && s.bg === e.bg && s.tc === e.tc;

  try {
    // ---------- počítač 1280×900, systém světlý ----------
    const c = await ctxOf({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    const { page: p, errors } = await open(c, base);
    await p.waitForSelector('#library .lib-theme');

    let s = await state(p);
    check('42 výchozí Podle systému (světlý systém): světlý, color-scheme „light dark“, theme-color #ffffff, nic uloženo',
      s.choice === 'system' && s.labelOn === 'Podle systému' && matches(s, exp('light', false)) && s.key === null, JSON.stringify(s));

    const place = await p.evaluate(`(() => {
      const foot = document.querySelector('#library .lib-foot');
      const kids = [...foot.children].map((e) => e.className.split(' ')[0]);
      const g = foot.querySelector('.lib-theme [role="radiogroup"]');
      const lab = g && document.getElementById(g.getAttribute('aria-labelledby'));
      return { kids, lab: lab && lab.textContent, radios: [...g.querySelectorAll('input[type="radio"]')].map((i) => i.closest('label').textContent + '=' + i.value), names: new Set([...g.querySelectorAll('input')].map((i) => i.name)).size };
    })()`);
    const iTheme = place.kids.indexOf('lib-theme');
    check('42 Vzhled v patičce knihovny pod Úložištěm a zálohou, nad zkratkami',
      iTheme > place.kids.indexOf('lib-storage') && place.kids.indexOf('lib-storage') >= 0 && iTheme < place.kids.indexOf('lib-help'), JSON.stringify(place.kids));
    check('42 radio skupina s popiskem Vzhled: Podle systému · Světlý · Tmavý',
      place.lab === 'Vzhled' && place.radios.join('|') === 'Podle systému=system|Světlý=light|Tmavý=dark' && place.names === 1, JSON.stringify(place));
    // Na počítači (patička ~255 px, segmenty odsazené 36 px) se segmenty při výchozím písmu vejdou do jednoho řádku.
    // Kalibrované na nejširší písmo DejaVu Sans na atlasu (rezerva necelý 1 px); na stroji s užším písmem kontrola projde vždy.
    const segRows = () => p.evaluate(`(() => { const opts = [...document.querySelectorAll('.lib-theme .seg-opt')];
      return { rows: new Set(opts.map((o) => Math.round(o.getBoundingClientRect().top))).size, cut: opts.filter((o) => o.scrollWidth > o.clientWidth + 1).length,
        w: opts.map((o) => Math.round(o.getBoundingClientRect().width)), foot: Math.round(document.querySelector('#library .lib-foot').getBoundingClientRect().width) }; })()`);
    for (const w of [1280, 1100]) {
      await p.setViewportSize({ width: w, height: 900 });
      const r = await segRows();
      check(`42 ${w} px: segmenty Vzhledu v jednom řádku, nic neuseknuté`, r.rows === 1 && r.cut === 0, JSON.stringify(r));
    }
    await p.setViewportSize({ width: 1280, height: 900 });
    const named = await p.getByRole('radiogroup', { name: 'Vzhled' }).count();
    check('42 přístupné jméno skupiny „Vzhled“', named === 1, String(named));
    let m = await marks(p);
    check('42 Podle systému světlý: GitHub mark černý, na hlavním tlačítku bílý', m.plain === 'rgb(0, 0, 0)' && m.primary === 'rgb(255, 255, 255)', JSON.stringify(m));
    const auL = await p.evaluate(`__contrast.audit('#library .lib-foot', 4.5)`);
    check('42 světlý: text patičky s přepínačem ≥ 4,5 : 1', auL.texts >= 5 && auL.low.length === 0, JSON.stringify(auL));
    await crop(p, '#library .lib-foot', 'vz01-paticka-1280-svetly-system');

    // Tmavý proti světlému systému: hned, bez přechodů, bez toastu, uloženo.
    await pick(p, 'Tmavý');
    const tr = await transitions(p);
    s = await state(p);
    check('42 Tmavý při světlém systému: tmavý, color-scheme dark, theme-color #0e1430, uloženo „dark“',
      s.choice === 'dark' && matches(s, exp('dark', true)) && s.tokenBg === '#0e1430' && s.key === 'dark', JSON.stringify(s));
    check('42 přepnutí bez přechodů barev a bez toastu', tr === 0 && (await p.evaluate(`document.getElementById('toast').classList.contains('hidden')`)), String(tr));
    // Kontrola kontroly: přepnutí atributu bez theme.js spustí přechody (tlačítka mají transition pozadí).
    const raw = await p.evaluate(`(() => { const r = document.documentElement; r.setAttribute('data-theme', 'light'); void getComputedStyle(document.body).color;
      const n = document.getAnimations().filter((a) => a.constructor.name === 'CSSTransition').length; r.setAttribute('data-theme', 'dark'); return n; })()`);
    check('42 kontrola kontroly: stejné přepnutí bez potlačení přechodů by přechody spustilo', raw > 0, String(raw));
    await p.waitForTimeout(400);
    m = await marks(p);
    check('42 Tmavý při světlém systému: GitHub mark bílý, na hlavním tlačítku černý', m.plain === 'rgb(255, 255, 255)' && m.primary === 'rgb(0, 0, 0)', JSON.stringify(m));
    const auD = await p.evaluate(`__contrast.audit('#library', 4.5)`);
    check('42 Tmavý: knihovna s patičkou – text ≥ 4,5 : 1, žádná světlá plocha', auD.texts >= 5 && auD.low.length === 0 && auD.light.length === 0, JSON.stringify(auD));
    const ed = await p.evaluate(`__contrast.audit('body', 4.5)`);
    check('42 Tmavý 1280: celé Psaní ≥ 4,5 : 1, žádná světlá plocha', ed.texts > 10 && ed.low.length === 0 && ed.light.length === 0, JSON.stringify(ed));
    await shot(p, 'vz02-1280-tmavy-pri-svetlem-systemu');
    await crop(p, '#library .lib-foot', 'vz03-paticka-1280-tmavy');

    // Obnovení stránky: první snímek už tmavý (i theme-color), ne světlý systém.
    await p.reload();
    await p.waitForSelector('html[data-ready="1"]');
    let f = await p.evaluate(`({ body: window.__atBody, frame: window.__first })`);
    check('42 obnovení s Tmavým při světlém systému: už při vložení <body> tmavý (pozadí, color-scheme, theme-color)',
      !!f.body && matches({ ...f.body, fixed: true }, exp('dark', true)), JSON.stringify(f.body));
    check('42 obnovení: první snímek tmavý', !!f.frame && matches({ ...f.frame, fixed: true }, exp('dark', true)), JSON.stringify(f.frame));
    s = await state(p);
    check('42 obnovení: volba Tmavý zůstala', s.choice === 'dark' && matches(s, exp('dark', true)), JSON.stringify(s));

    // Změna systému při pevné volbě nic nemění.
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.emulateMedia({ colorScheme: 'light' });
    s = await state(p);
    check('42 Tmavý: přepnutí systému tam a zpět nic nezmění', s.choice === 'dark' && matches(s, exp('dark', true)), JSON.stringify(s));

    // Klávesnice: Tab na zaškrtnutý segment, šipka mění volbu, fokus zůstane na novém segmentu po překreslení.
    await p.focus('.lib-theme input[value="dark"]');
    await p.keyboard.press('ArrowLeft');
    await waitFor(p, `document.documentElement.dataset.theme === 'light'`);
    await p.waitForTimeout(100);
    let k = await p.evaluate(`(() => { const a = document.activeElement; return { v: a && a.value, key: a && a.dataset.lfocus, in: !!a && !!a.closest('.lib-theme'), checked: !!a && a.checked,
      ring: getComputedStyle(a.closest('.seg-opt')).outlineStyle + ' ' + getComputedStyle(a.closest('.seg-opt')).outlineWidth, rc: __contrast.outline(a.closest('.seg-opt')) }; })()`);
    s = await state(p);
    check('42 ← ze Tmavý: Světlý zvolený hned, fokus na novém segmentu (theme:light), rámeček fokusu 2 px ≥ 3 : 1',
      k.v === 'light' && k.key === 'theme:light' && k.checked && s.choice === 'light' && s.key === 'light' && k.ring === 'solid 2px' && k.rc >= 3, JSON.stringify({ k, s }));
    await p.keyboard.press('Tab');
    const out = await p.evaluate(`!!document.activeElement && !document.activeElement.closest('.lib-theme')`);
    await p.keyboard.press('Shift+Tab');
    k = await p.evaluate(`(() => { const a = document.activeElement; return { v: a && a.value, in: !!a && !!a.closest('.lib-theme') }; })()`);
    check('42 Tab odejde ze skupiny, Shift+Tab se vrátí na zaškrtnutý segment', out && k.in && k.v === 'light', JSON.stringify(k));
    await p.keyboard.press('ArrowRight');
    await waitFor(p, `document.documentElement.dataset.theme === 'dark'`);
    await p.waitForTimeout(100);
    k = await p.evaluate(`(() => { const a = document.activeElement; return { v: a && a.value, key: a && a.dataset.lfocus }; })()`);
    m = await marks(p);
    check('42 → ze Světlý: zpět Tmavý, fokus na theme:dark', k.v === 'dark' && k.key === 'theme:dark' && (await state(p)).key === 'dark', JSON.stringify(k));
    const auF = await p.evaluate(`__contrast.outline(document.activeElement.closest('.seg-opt'))`);
    check('42 Tmavý: rámeček fokusu segmentu ≥ 3 : 1', auF >= 3, String(auF));
    await p.evaluate(`document.activeElement.blur()`);

    // Druhá karta převezme volbu (událost storage).
    const { page: p2 } = await open(c, base);
    await p2.waitForSelector('#library .lib-theme');
    check('42 druhá karta začne s uloženým Tmavým', (await state(p2)).theme === 'dark');
    await pick(p2, 'Světlý');
    await waitFor(p, `document.documentElement.dataset.theme === 'light' && (document.querySelector('.lib-theme .seg-opt.on') || {}).textContent === 'Světlý'`);
    check('42 volba z druhé karty se v první projeví hned (i zaškrtnutí)', matches(await state(p), exp('light', true)));
    await p2.close();

    // Návrat na Podle systému: klíč zmizí, živé sledování systému.
    await pick(p, 'Podle systému');
    s = await state(p);
    check('42 návrat na Podle systému: klíč smazaný, světlý podle systému, „light dark“, dvě meta podle media',
      s.choice === 'system' && s.key === null && matches(s, exp('light', false)) &&
      (await p.evaluate(`[...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.media + ' ' + m.content).join('|')`)) === '(prefers-color-scheme: light) #ffffff|(prefers-color-scheme: dark) #0e1430', JSON.stringify(s));
    await p.emulateMedia({ colorScheme: 'dark' });
    await waitFor(p, `document.documentElement.dataset.theme === 'dark'`);
    s = await state(p);
    m = await marks(p);
    check('42 Podle systému: systém přepnutý na tmavý → stránka tmavá hned (živě)', s.choice === 'system' && matches(s, exp('dark', false)) && m.plain === 'rgb(255, 255, 255)', JSON.stringify({ s, m }));
    await p.emulateMedia({ colorScheme: 'light' });
    await waitFor(p, `document.documentElement.dataset.theme === 'light'`);
    check('42 Podle systému: zpět světlý systém → světlá', matches(await state(p), exp('light', false)));

    const csp = await p.evaluate('window.__csp');
    check('42 1280: žádné porušení CSP (securitypolicyviolation) ani chyba v konzoli', csp.length === 0 && errors.length === 0, JSON.stringify(csp) + ' ' + errors.join(' | '));

    // ---------- Světlý proti tmavému systému, obnovení ----------
    const cd = await ctxOf({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
    const { page: d, errors: derr } = await open(cd, base);
    await d.waitForSelector('#library .lib-theme');
    check('42 výchozí Podle systému (tmavý systém): tmavý', matches(await state(d), exp('dark', false)));
    await pick(d, 'Světlý');
    s = await state(d);
    m = await marks(d);
    check('42 Světlý při tmavém systému: světlý, color-scheme light, theme-color #ffffff, GitHub mark černý / na hlavním bílý',
      matches(s, exp('light', true)) && s.tokenBg === '#f5f6fa' && s.key === 'light' && m.plain === 'rgb(0, 0, 0)' && m.primary === 'rgb(255, 255, 255)', JSON.stringify({ s, m }));
    const nat = await d.evaluate(`getComputedStyle(document.querySelector('.lib-theme input')).colorScheme`);
    check('42 Světlý: nativní prvky color-scheme light (ne dark ze systému)', nat === 'light', nat);
    await shot(d, 'vz04-1280-svetly-pri-tmavem-systemu');
    await crop(d, '#library .lib-foot', 'vz05-paticka-1280-svetly');
    await d.reload();
    await d.waitForSelector('html[data-ready="1"]');
    f = await d.evaluate(`({ body: window.__atBody, frame: window.__first })`);
    check('42 obnovení se Světlým při tmavém systému: při vložení <body> i v prvním snímku světlý',
      !!f.body && !!f.frame && matches({ ...f.body, fixed: true }, exp('light', true)) && matches({ ...f.frame, fixed: true }, exp('light', true)), JSON.stringify(f));
    check('42 Světlý/tmavý systém: žádné porušení CSP ani chyba v konzoli', (await d.evaluate('window.__csp')).length === 0 && derr.length === 0, derr.join(' | '));

    // Kontrola kontroly: bez src/theme.js by první snímek ukázal systémový režim (tmavý) – záznam to pozná.
    await cd.route('**/src/theme.js', (r) => r.abort());
    await d.reload();
    await waitFor(d, `!!window.__first`);
    f = await d.evaluate(`({ body: window.__atBody, frame: window.__first })`);
    check('42 kontrola kontroly: bez theme.js první snímek není ve zvoleném Světlém (záznam probliknutí zachytí)',
      !!f.frame && !matches({ ...f.frame, fixed: true }, exp('light', true)), JSON.stringify(f));
    await cd.unroute('**/src/theme.js');

    // ---------- telefon 390×844, dotyk ----------
    for (const [scheme, label, mode] of /** @type {const} */ ([['light', 'Tmavý', 'dark'], ['dark', 'Světlý', 'light']])) {
      const pc = await ctxOf({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
      const { page: ph, errors: perr } = await open(pc, base);
      await ph.tap('#lib-toggle');
      await ph.waitForTimeout(400);
      await pick(ph, label, true);
      s = await state(ph);
      const geo = await ph.evaluate(`(() => { const opts = [...document.querySelectorAll('.lib-theme .seg-opt')]; const lib = document.getElementById('library');
        return { h: opts.map((o) => Math.round(o.getBoundingClientRect().height)), cut: opts.filter((o) => o.scrollWidth > o.clientWidth + 1).length, libScroll: lib.scrollWidth - lib.clientWidth }; })()`);
      check(`42 telefon 390 (${scheme} systém): ${label} dotykem ve ☰ knihovně, segmenty ≥ 44 px, nic neuseknuté`,
        matches(s, exp(mode, true)) && geo.h.every((x) => x >= 44) && geo.cut === 0 && geo.libScroll <= 1, JSON.stringify({ s, geo }));
      if (mode === 'dark') {
        const au = await ph.evaluate(`__contrast.audit('#library', 4.5)`);
        check('42 telefon Tmavý: knihovna ≥ 4,5 : 1, žádná světlá plocha', au.low.length === 0 && au.light.length === 0, JSON.stringify(au));
      }
      await ph.evaluate(`document.querySelector('#library .lib-theme').scrollIntoView({ block: 'center' })`);
      await shot(ph, `vz0${mode === 'dark' ? 6 : 7}-390-${mode === 'dark' ? 'tmavy-pri-svetlem' : 'svetly-pri-tmavem'}-systemu`);
      await ph.evaluate(`document.getElementById('lib-toggle').click()`);
      await ph.waitForTimeout(400);
      await shot(ph, `vz0${mode === 'dark' ? 8 : 9}-390-${mode === 'dark' ? 'tmavy' : 'svetly'}-psani`);
      await ph.reload();
      await ph.waitForSelector('html[data-ready="1"]');
      f = await ph.evaluate(`window.__first`);
      check(`42 telefon: obnovení – první snímek ${mode === 'dark' ? 'tmavý' : 'světlý'} i s theme-color`, !!f && matches({ ...f, fixed: true }, exp(mode, true)), JSON.stringify(f));
      check(`42 telefon (${scheme} systém): bez porušení CSP a chyb konzole`, (await ph.evaluate('window.__csp')).length === 0 && perr.length === 0, perr.join(' | '));
      await pc.close();
    }

    // ---------- 320 px, písmo 200 % ----------
    {
      const nc = await ctxOf({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'light' });
      const { page: n, errors: nerr } = await open(nc, base);
      await n.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await n.tap('#lib-toggle');
      await n.waitForTimeout(400);
      await n.evaluate(`document.querySelector('#library .lib-theme').scrollIntoView({ block: 'center' })`);
      const g = await n.evaluate(`(() => { const opts = [...document.querySelectorAll('.lib-theme .seg-opt')]; const lib = document.getElementById('library'); const seg = document.querySelector('.lib-theme .seg').getBoundingClientRect();
        return { rows: new Set(opts.map((o) => Math.round(o.getBoundingClientRect().top))).size, cut: opts.filter((o) => o.scrollWidth > o.clientWidth + 1).map((o) => o.textContent),
          libScroll: lib.scrollWidth - lib.clientWidth, segRight: Math.round(seg.right), libRight: Math.round(lib.getBoundingClientRect().right), texts: opts.map((o) => o.textContent) }; })()`);
      check('42 320 px a písmo 200 %: segmenty se zalomí celé, knihovna bez vodorovného posunu',
        g.cut.length === 0 && g.libScroll <= 1 && g.segRight <= g.libRight && g.texts.join('|') === 'Podle systému|Světlý|Tmavý', JSON.stringify(g));
      await shot(n, 'vz10-320-pismo-200');
      await pick(n, 'Tmavý', true);
      check('42 320 px: volba Tmavý dotykem funguje i se zalomenými segmenty', (await state(n)).theme === 'dark');
      check('42 320 px: bez chyb konzole', nerr.length === 0, nerr.join(' | '));
      await nc.close();
    }
  } finally {
    for (const x of contexts) await x.close().catch(() => {});
  }
};
