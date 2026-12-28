// Smoke 24 – vzhled podle redesignu (krok 1: tokeny, světlý režim, rozvržení): kontrast nebezpečné položky
// nabídky (normál, hover, fokus) a potvrzovacího tlačítka, rámeček fokusu (barva, šířka, odsazení, kontrast
// vůči ploše), nic nepřetéká na 320/360/390 px s dlouhým názvem písně (Psaní, Oblíbené, Čtení, knihovna,
// panel), ovládání jen SVG ikonami (žádné emoji), iPad 760–1099 px: TXT a Klávesové zkratky v ⋯ Další akce,
// viewport-fit=cover; názvy kombinací v kartě varianty se zalamují (nic se neořízne), čipy na iPadu
// s dotykem v jednom řádku, ⌄ hned za názvem části, nadpis panelu, Lyricon, Připojit GitHub na telefonu,
// ⛓ bez paddingu na telefonu, aria-label Sdílet při ukládání; krok 2: tmavý režim „modrá noc“ podle systému
// (tokeny, theme-color, kontrast textu všude, kde je vidět, žádná světlá plocha, Smazat v nabídce, fokus,
// potvrzení, lišta Vrátit, výběr, Oblíbené, Čtení, dialogy Úložiště / GitHub / Sdílet / AI, telefon a iPad),
// D9 názvy kombinací na vlastním řádku karty varianty, D10 čipy v jednom řádku i na iPadu s myší; plné lišty:
// hlavička a spodní lišta bez průsvitnosti, pod nimi při scrollu nic neprosvítá (pruh lišty bajt po bajtu);
// fokus v knihovně, když tlačítko zmizí (smazaná píseň → soused, smazání synchronizací oznámené čtečce), Synchronizovat
// během synchronizace aria-disabled s fokusem, otevřená nabídka po překreslení u nového tlačítka téže písně (i po přeřazení).
// Jména a texty jsou vymyšlené.
// Jen sekce 24: SMOKE_ONLY=24.
'use strict';

const { FakeGitHub } = require('../test/fake-github.js');

const LONG_TITLE = 'Velmi dlouhý název písně, který se nikam nevejde ani na široký displej počítače';

/** Výpočet kontrastu ve stránce: barva popředí proti skutečné (složené) barvě pozadí pod prvkem. */
const CONTRAST_JS = `
  window.__contrast = (() => {
    const parse = (c) => {
      const m = /rgba?\\(([^)]+)\\)/.exec(c);
      if (!m) return [0, 0, 0, 0];
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const over = (top, bottom) => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (!a) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a);
    };
    /** Složené pozadí prvku (průsvitné vrstvy až po neprůhlednou plochu, nakonec body / bílá). */
    const bg = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      let acc = [255, 255, 255, 1];
      for (const l of layers.reverse()) acc = over(l, acc);
      return acc;
    };
    const lum = (c) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    /** Text prvku proti jeho (složenému) pozadí. */
    const text = (el) => { const pb = parse(getComputedStyle(el, '::before').backgroundColor); const b = pb[3] >= 1 ? pb : bg(el); const f = over(parse(getComputedStyle(el).color), b); return { ratio: Math.round(ratio(f, b) * 100) / 100, fg: getComputedStyle(el).color, bg: 'rgb(' + b.slice(0, 3).map(Math.round).join(', ') + ')' }; };
    /** Hodnota barevného tokenu jako rgb složky. */
    const token = (k) => { const d = document.createElement('i'); d.style.color = getComputedStyle(document.documentElement).getPropertyValue(k).trim(); document.body.appendChild(d); const c = parse(getComputedStyle(d).color); d.remove(); return c.slice(0, 3).join(); };
    return {
      text,
      /** Rámeček fokusu (leží vedle prvku, odsazení) proti ploše rodiče. */
      outline: (el) => { const b = bg(el.parentElement); const f = parse(getComputedStyle(el).outlineColor); return Math.round(ratio(f, b) * 100) / 100; },
      /**
       * Tmavý režim (krok 2): v oblastech sel (1) každý viditelný text ≥ min : 1 proti složenému pozadí,
       * (2) žádná světlá plocha kromě záměrně světlých tokenů (hlavní tlačítko, toast, zapnutý čip, potvrzení).
       */
      audit: (sel, min) => {
        const ok = ['--primary', '--primary-hover', '--inverse', '--danger', '--accent-fill', '--focus'].map(token);
        const vis = (e) => { if (!e.getClientRects().length) return false; const cs = getComputedStyle(e); if (cs.visibility !== 'visible') return false; for (let x = e; x; x = x.parentElement) { if (getComputedStyle(x).opacity === '0') return false; } const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
        const name = (e) => (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : (e.className && e.className.baseVal ? '.' + e.className.baseVal : '')) + '<' + e.tagName.toLowerCase() + '>';
        const els = [...document.querySelectorAll(sel)].flatMap((r) => [r, ...r.querySelectorAll('*')]);
        const low = [], light = [];
        let texts = 0;
        for (const e of new Set(els)) {
          if (!vis(e)) continue;
          const cs = getComputedStyle(e);
          const b = parse(cs.backgroundColor);
          if (b[3] >= 0.5 && lum(b) > 0.35 && !ok.includes(b.slice(0, 3).join())) light.push(name(e) + ' ' + cs.backgroundColor);
          if (e.closest('.sr-only, [aria-disabled="true"], :disabled')) continue;
          const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || ((e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') && e.value && e.type !== 'radio' && e.type !== 'checkbox');
          if (!own || parse(cs.color)[3] === 0) continue;
          texts++;
          const c = text(e);
          if (c.ratio < min) low.push(name(e) + ' „' + (e.value || e.textContent).trim().slice(0, 24) + '“ ' + c.ratio + ' ' + c.fg + ' na ' + c.bg);
        }
        return { texts, low: low.slice(0, 8), light: light.slice(0, 8) };
      },
    };
  })();`;

/** Platná theme-color: první meta, jejíž media odpovídá (výraz do page.evaluate). */
const THEME_JS = `([...document.querySelectorAll('meta[name="theme-color"]')].find((m) => !m.media || matchMedia(m.media).matches) || { content: '' }).content`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeDesign(t) {
  const { browser, fileUrl, check, open, shot, waitFor, typeLine } = t;
  /** @type {any[]} */
  const contexts = [];
  async function page(opts) {
    const ctx = await browser.newContext(opts);
    contexts.push(ctx);
    await ctx.addInitScript(CONTRAST_JS);
    const r = await open(ctx, fileUrl);
    // Ukázková píseň (varianty, srdíčka, kombinace, poznámka) + štítky.
    await r.page.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(r.page, `document.querySelectorAll('#editor .line').length >= 6`);
    await r.page.evaluate(`lyriconDebug.act({ type: 'setTags', tags: ['akustika', 'hotové'] })`);
    return r;
  }
  const COMBO_A = 'Rým sklo – utlumená verze pro druhou sloku';
  const COMBO_B = 'Rým kruh – varianta s delším koncem';
  /** Obě kombinace ukázkové písně dostanou dlouhý název a jedna varianta bude v obou. */
  async function longCombos(p) {
    return p.evaluate(`(() => {
      const s = lyriconDebug.song();
      const cs = LC.model.combos(s);
      lyriconDebug.act({ type: 'renameCombo', combo: cs[0].i, t: ${JSON.stringify(COMBO_A)} });
      lyriconDebug.act({ type: 'renameCombo', combo: cs[1].i, t: ${JSON.stringify(COMBO_B)} });
      // Jedna varianta v obou kombinacích: společný řádek dostane v B variantu z A (setComboVariant).
      const lid = Object.keys(cs[0].m).find((l) => l in cs[1].m);
      if (!lid) return { both: null };
      lyriconDebug.act({ type: 'setComboVariant', combo: cs[1].i, line: lid, variant: cs[0].m[lid] });
      return { both: lid };
    })()`);
  }
  /** Stav textu názvů kombinací v kartách variant panelu: nic se neořízne, celý text je vidět. */
  const vtagsState = (p) => p.evaluate(`[...document.querySelectorAll('#panel .vtags')].filter((e) => e.textContent.trim()).map((e) => {
    const t = e.querySelector('.vtags-text'); const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); const foot = e.parentElement.getBoundingClientRect();
    return { text: e.textContent.trim(), clip: !t || t.scrollWidth > t.clientWidth + 1 || e.scrollWidth > e.clientWidth + 1, nowrap: cs.whiteSpace === 'nowrap' || getComputedStyle(t || e).whiteSpace === 'nowrap', inFoot: r.right <= foot.right + 0.5, h: Math.round(r.height) };
  })`);
  try {
    // ---------- 24a. počítač 1440: nabídka ⋯, nebezpečná položka, potvrzovací dialog, fokus ----------
    {
      const { page: p, errors } = await page({ viewport: { width: 1440, height: 900 } });
      const meta = await p.evaluate(`document.querySelector('meta[name="viewport"]').content`);
      check('viewport-fit=cover v meta viewport', /viewport-fit=cover/.test(meta), meta);
      const light = await p.evaluate(`({ theme: ${THEME_JS}, scheme: getComputedStyle(document.documentElement).colorScheme })`);
      check('světlý: theme-color #ffffff, color-scheme „light dark“', light.theme === '#ffffff' && light.scheme === 'light dark', JSON.stringify(light));
      // Kontrola samotné kontroly tmavého režimu: ve světlém musí najít světlé plochy (jinak by nic nehlídala).
      const self = await p.evaluate(`__contrast.audit('body', 4.5)`);
      check('světlý: audit tmavého režimu ve světlém najde světlé plochy a změří texty (kontrola kontroly)', self.light.length > 0 && self.texts > 40 && self.low.length === 0, JSON.stringify(self));
      const tok = await p.evaluate(`(() => { const s = getComputedStyle(document.documentElement); return ['--primary', '--accent', '--focus', '--danger', '--danger-tint', '--surface-raised'].map((k) => s.getPropertyValue(k).trim()); })()`);
      check('tokeny z DESIGN.md v :root (primary, accent, focus, danger, danger-tint, surface-raised)',
        JSON.stringify(tok) === JSON.stringify(['#2b3a8f', '#8a6414', '#a5761a', '#b3261e', '#fdeceb', '#ffffff']), JSON.stringify(tok));
      const head = await p.evaluate(`[...document.querySelectorAll('.top button, .bottom-bar button')].filter((b) => b.offsetParent).map((b) => ({ id: b.id || b.dataset.view || b.className, svg: !!b.querySelector('svg.ico'), txt: b.textContent }))`);
      check('hlavička: ☰ ↶ ↷ 💬 TXT ? Sdílet jsou SVG ikony, ne znaky',
        ['lib-toggle', 'undo', 'redo', 'song-note', 'txt', 'help', 'share'].every((id) => head.some((b) => b.id === id && b.svg)) && head.every((b) => !/[☰↶↷💬⋯♥♡✕×⛓☁]/.test(b.txt)), JSON.stringify(head));
      const glyphs = await p.evaluate(`[...document.querySelectorAll('#editor button, #panel button, #library button, #editor .mark, #editor .note-mark')].filter((b) => /[☰↶↷💬⋯♥♡✕×⛓☁▾▴]/.test(b.textContent)).map((b) => b.className + ': ' + b.textContent)`);
      check('Psaní, panel a knihovna: žádné emoji ani znaky místo ikon (♥ ♡ ✕ × 💬 ⋯ ▾)', glyphs.length === 0, JSON.stringify(glyphs));
      check('počítač: ⋯ Další akce v hlavičce není (TXT a ? jsou vidět)', await p.evaluate(`!document.getElementById('more-tools').offsetParent && !!document.getElementById('txt').offsetParent && !!document.getElementById('help').offsetParent`));

      // Nabídka u písně: Smazat jen červený text na průhledném pozadí, před ní oddělovač.
      await p.click('#library .song-menu');
      await p.waitForSelector('.menu');
      const dz = await p.evaluate(`(() => { const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent === 'Smazat'); const c = __contrast.text(b); return { ...c, own: getComputedStyle(b).backgroundColor, weight: getComputedStyle(b).fontWeight, sep: !!(b.previousElementSibling && b.previousElementSibling.classList.contains('menu-sep')), icon: !!b.querySelector('svg.ico'), icolor: getComputedStyle(b.querySelector('svg')).color }; })()`);
      check('nabídka: Smazat = červený text #b3261e na průhledném pozadí, váha 400, koš, oddělovač před ní',
        dz.fg === 'rgb(179, 38, 30)' && dz.own === 'rgba(0, 0, 0, 0)' && dz.weight === '400' && dz.sep && dz.icon && dz.icolor === 'rgb(179, 38, 30)', JSON.stringify(dz));
      check('kontrast: Smazat v nabídce ≥ 4,5 : 1', dz.ratio >= 4.5, JSON.stringify(dz));
      await p.hover('.menu button.danger');
      await p.waitForTimeout(200);
      const dh = await p.evaluate(`(() => { const b = document.querySelector('.menu button.danger'); return { ...__contrast.text(b), own: getComputedStyle(b).backgroundColor }; })()`);
      check('kontrast: Smazat při hoveru (--danger-tint #fdeceb) ≥ 4,5 : 1', dh.own === 'rgb(253, 236, 235)' && dh.ratio >= 4.5, JSON.stringify(dh));
      await p.mouse.move(700, 600);
      // Fokus klávesnicí: šipka nahoru z první položky = poslední (Smazat).
      await p.keyboard.press('ArrowUp');
      const df = await p.evaluate(`(() => { const b = document.activeElement; const cs = getComputedStyle(b); return { label: b.textContent, ...__contrast.text(b), own: cs.backgroundColor, outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, ring: __contrast.outline(b) }; })()`);
      check('kontrast: Smazat s fokusem = --danger-tint, ≥ 4,5 : 1, rámeček --focus',
        df.label === 'Smazat' && df.own === 'rgb(253, 236, 235)' && df.ratio >= 4.5 && df.outline === 'solid 3px rgb(165, 118, 26)' && df.ring >= 3, JSON.stringify(df));
      await shot(p, 'r1-nabidka-danger');
      await p.keyboard.press('Escape');

      // Potvrzovací dialog (Smazat část s kombinacemi): plné červené tlačítko, bílý text ≥ 4,5 : 1.
      await p.evaluate(`document.querySelector('#editor .part-menu').click()`);
      await p.waitForSelector('.menu');
      await p.evaluate(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Smazat část').click()`);
      await p.waitForSelector('dialog.confirm-dialog[open]');
      const conf = await p.evaluate(`(() => { const b = [...document.querySelectorAll('dialog.confirm-dialog button')].find((x) => x.textContent === 'Smazat část'); return { ...__contrast.text(b), own: getComputedStyle(b).backgroundColor }; })()`);
      check('potvrzovací dialog: Smazat část plné červené (#b3261e) s bílým textem ≥ 4,5 : 1',
        conf.own === 'rgb(179, 38, 30)' && conf.fg === 'rgb(255, 255, 255)' && conf.ratio >= 4.5, JSON.stringify(conf));
      await shot(p, 'r1-dialog-smazat');
      await p.keyboard.press('Escape');
      check('Esc zavře potvrzení a část zůstane', !(await p.$('dialog.confirm-dialog[open]')) && (await p.evaluate(`lyriconDebug.song().p.length`)) === 1);

      // Fokus klávesnicí na různých plochách: barva #a5761a, 3 px, odsazení 2, kontrast ≥ 3 : 1 k ploše.
      /** @type {any[]} */
      const rings = [];
      for (const sel of ['#undo', '#share', '#library .new-song', '#library .song-open', '#panel .add-variant', '#editor .tag-add', '[data-view="f"]', '#panel .variant .heart']) {
        await p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.blur(); })()`);
        // :focus-visible jen z klávesnice: fokus na předchozí prvek a Tab.
        await p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const all = [...document.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && x.offsetParent); const i = all.indexOf(el); (all[i - 1] || document.body).focus(); })()`);
        await p.keyboard.press('Tab');
        rings.push(await p.evaluate(`(() => { const el = document.activeElement; const cs = getComputedStyle(el); return { sel: ${JSON.stringify(sel)}, hit: el === document.querySelector(${JSON.stringify(sel)}), fv: el.matches(':focus-visible'), o: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, off: cs.outlineOffset, ring: __contrast.outline(el) }; })()`));
      }
      check('fokus: 3 px #a5761a, odsazení 2 px, kontrast vůči ploše ≥ 3 : 1 (hlavička, knihovna, panel, editor)',
        rings.every((r) => r.hit && r.fv && r.o === 'solid 3px rgb(165, 118, 26)' && r.off === '2px' && r.ring >= 3), JSON.stringify(rings));
      // Fokus v knihovně přežije překreslení po uložení: uložení se zdrží, fokus klávesnicí do knihovny,
      // pak uložení doběhne a knihovna se překreslí (původní prvek zmizí z DOM), fokus je na stejném tlačítku.
      /** @type {any[]} */
      const kept = [];
      for (const sel of ['#library .new-song', '#library .song-open', '#library .song-menu', '#library .lib-storage']) {
        await p.evaluate(`(() => { const e = LC.codec.encode; let go; const gate = new Promise((r) => (go = r)); window.__go = () => { LC.codec.encode = e; go(); }; LC.codec.encode = async (...a) => { await gate; return e(...a); }; lyriconDebug.act({ type: 'setTitle', t: 'Pracovní verze ' + Date.now() }); })()`);
        await p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const all = [...document.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && x.offsetParent); (all[all.indexOf(el) - 1] || document.body).focus(); })()`);
        await p.keyboard.press('Tab');
        const was = await p.evaluate(`(() => { window.__old = document.activeElement; const was = window.__old === document.querySelector(${JSON.stringify(sel)}); window.__go(); return was; })()`);
        await waitFor(p, `!window.__old.isConnected`);
        kept.push(await p.evaluate(`(() => { const el = document.activeElement; return { sel: ${JSON.stringify(sel)}, was: ${was}, hit: el === document.querySelector(${JSON.stringify(sel)}), fv: el.matches(':focus-visible') }; })()`));
      }
      check('fokus v knihovně (Nová píseň, otevřená píseň, ⋯, Úložiště) přežije překreslení po uložení',
        kept.every((r) => r.was && r.hit && r.fv), JSON.stringify(kept));
      // Pole: stejný rámeček, odsazení 2 (dřív 0).
      await p.focus('#title');
      const field = await p.evaluate(`(() => { const cs = getComputedStyle(document.activeElement); return cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor + ' ' + cs.outlineOffset; })()`);
      check('fokus v poli názvu: 3 px #a5761a, odsazení 2 px', field === 'solid 3px rgb(165, 118, 26) 2px', field);
      // Lepící hlavička fokus nezakryje (scroll-padding-top ≥ výška hlavičky).
      const pad = await p.evaluate(`[parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop), document.querySelector('.top').getBoundingClientRect().height]`);
      check('scroll-padding-top ≥ výška hlavičky + 8', pad[0] >= pad[1] + 8 - 1, JSON.stringify(pad));
      // Lyricon velkým L, ⌄ hned za názvem části, nadpis panelu „· Sloka“ regular tlumeně.
      check('štítek značky „Lyricon“ s velkým L (krok 3: logo s alt)', (await p.getAttribute('.brand img', 'alt')) === 'Lyricon', String(await p.getAttribute('.brand img', 'alt')));
      const caretGap = () => p.evaluate(`(() => {
        const inp = document.querySelector('#editor .part-title'); const cs = getComputedStyle(inp);
        const c = document.createElement('canvas').getContext('2d'); c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; c.letterSpacing = cs.letterSpacing;
        const end = inp.getBoundingClientRect().left + parseFloat(cs.paddingLeft) + c.measureText(cs.textTransform === 'uppercase' ? inp.value.toUpperCase() : inp.value).width;
        return Math.round(document.querySelector('#editor .part-menu svg').getBoundingClientRect().left - end);
      })()`);
      const g1440 = await caretGap();
      check('1440: ⌄ hned za názvem části (mezera 2–10 px)', g1440 >= 2 && g1440 <= 10, String(g1440));
      await p.evaluate(`document.querySelectorAll('#editor .line .count')[1].click()`);
      await waitFor(p, `!!document.querySelector('#panel .panel-sub')`);
      const ph = await p.evaluate(`(() => { const h = document.querySelector('#panel .panel-head h2'); const sub = h.querySelector('.panel-sub'); return { text: h.textContent, w: getComputedStyle(h).fontWeight, subW: getComputedStyle(sub).fontWeight, subC: getComputedStyle(sub).color, muted: getComputedStyle(document.documentElement).getPropertyValue('--text-muted').trim() }; })()`);
      check('nadpis panelu: „Řádek 2“ tučně, „ · Sloka“ regular --text-muted (#555c7c)', ph.text === 'Řádek 2 · Sloka' && Number(ph.w) >= 600 && ph.subW === '400' && ph.subC === 'rgb(85, 92, 124)', JSON.stringify(ph));
      // Názvy kombinací v kartě varianty: dvě dlouhé kombinace u jedné varianty se zalomí, nic se neořízne (B1).
      const lc = await longCombos(p);
      if (lc.both) {
        await p.evaluate(`(() => { const s = lyriconDebug.song(); const lid = ${JSON.stringify(lc.both)}; const all = [...document.querySelectorAll('#editor .line')]; const el = all.find((l) => l.dataset.line === lid); el.querySelector('.count').click(); })()`);
        await p.waitForTimeout(200);
      }
      const vt1440 = await vtagsState(p);
      check('1440: názvy kombinací v kartě varianty celé (zalomené, bez ořezu), ' + (lc.both ? 'varianta ve dvou kombinacích' : 'každá kombinace zvlášť'),
        vt1440.length > 0 && vt1440.every((v) => !v.clip && !v.nowrap && v.inFoot) && vt1440.some((v) => v.text.includes(COMBO_A)) && (!lc.both || vt1440.some((v) => v.text.includes(COMBO_A) && v.text.includes(COMBO_B))), JSON.stringify({ vt1440, lc }));
      await shot(p, 'r2-1440-panel-kombinace');
      check('1440: tokeny barev (--border #7d84a1, --primary-tint-hover #dce0f4)', await p.evaluate(`(() => { const s = getComputedStyle(document.documentElement); return s.getPropertyValue('--border').trim() === '#7d84a1' && s.getPropertyValue('--primary-tint-hover').trim() === '#dce0f4'; })()`));
      // Sdílet během ukládání: přístupný název = viditelný popisek „Ukládám…“, pak zpět „Sdílet“.
      await p.evaluate(`(() => { const e = LC.codec.encode; let go; const gate = new Promise((r) => (go = r)); window.__go = () => { LC.codec.encode = e; go(); }; LC.codec.encode = async (...a) => { await gate; return e(...a); }; lyriconDebug.act({ type: 'setTitle', t: 'Pracovní verze!' }); })()`);
      await p.click('#share');
      await waitFor(p, `document.querySelector('#share .lbl').textContent === 'Ukládám…'`);
      const busy = await p.evaluate(`({ lbl: document.querySelector('#share .lbl').textContent, aria: document.getElementById('share').getAttribute('aria-label') })`);
      await p.evaluate('window.__go()');
      await p.waitForSelector('dialog.share-dialog[open]');
      const idle = await p.evaluate(`document.getElementById('share').getAttribute('aria-label')`);
      check('Sdílet při ukládání: aria-label „Ukládám…“ jako popisek, potom zase „Sdílet“', busy.lbl === 'Ukládám…' && busy.aria === 'Ukládám…' && idle === 'Sdílet', JSON.stringify({ busy, idle }));
      await p.keyboard.press('Escape');
      check('1440: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24b. iPad 768 a 1024: TXT a Klávesové zkratky v ⋯ Další akce ----------
    for (const vp of [{ width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
      const { page: p, errors } = await page({ viewport: vp, acceptDownloads: true });
      const st = await p.evaluate(`({ more: !!document.getElementById('more-tools').offsetParent, txt: !!document.getElementById('txt').offsetParent, help: !!document.getElementById('help').offsetParent, brand: !!document.querySelector('.brand').offsetParent, views: !!document.querySelector('.top .views').offsetParent, title: Math.round(document.getElementById('title').getBoundingClientRect().width), share: document.querySelector('#share .lbl').offsetParent === null })`);
      check(vp.width + ': TXT a ? schované, ⋯ Další akce vidět, přepínač pohledů v hlavičce, Sdílet jen ikona, název ≥ 80 px',
        st.more && !st.txt && !st.help && !st.brand && st.views && st.share && st.title >= 80, JSON.stringify(st));
      await p.click('#more-tools');
      await p.waitForSelector('.menu');
      const items = await p.evaluate(`[...document.querySelectorAll('.menu button')].map((b) => b.textContent)`);
      check(vp.width + ': ⋯ Další akce = Stáhnout TXT, Klávesové zkratky', JSON.stringify(items) === JSON.stringify(['Stáhnout TXT', 'Klávesové zkratky']), JSON.stringify(items));
      const dl = p.waitForEvent('download');
      await p.evaluate(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Stáhnout TXT').click()`);
      // Ukázka má důrazné slabiky → TXT se ještě zeptá Čistý text / Se značkami důrazu.
      await waitFor(p, `[...document.querySelectorAll('.menu button')].some((b) => b.textContent === 'Čistý text')`);
      await p.evaluate(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Čistý text').click()`);
      const file = await dl;
      check(vp.width + ': Stáhnout TXT z ⋯ stáhne .txt', /\.txt$/.test(file.suggestedFilename()), file.suggestedFilename());
      await p.click('#more-tools');
      await p.evaluate(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Klávesové zkratky').click()`);
      await p.waitForSelector('dialog.help-dialog[open]');
      check(vp.width + ': Klávesové zkratky z ⋯ otevřou nápovědu', true);
      await p.keyboard.press('Escape');
      check(vp.width + ': fokus se po zavření vrátí na ⋯', await p.evaluate(`document.activeElement === document.getElementById('more-tools')`));
      // Zkratka ? funguje dál.
      await p.evaluate(`document.activeElement.blur()`);
      await p.keyboard.press('?');
      await p.waitForSelector('dialog.help-dialog[open]');
      await p.keyboard.press('Escape');
      check(vp.width + ': zkratka ? dál otevře nápovědu', true);
      await shot(p, 'r1-ipad-' + vp.width);
      check(vp.width + ': bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24c. telefon 320/360/390 s dlouhým názvem: nic nepřetéká ----------
    for (const width of [320, 360, 390]) {
      const { page: p, errors } = await page({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true });
      await p.evaluate(`lyriconDebug.act({ type: 'setTitle', t: ${JSON.stringify(LONG_TITLE)} })`);
      await p.evaluate(`lyriconDebug.act({ type: 'renameCombo', combo: LC.model.combos(lyriconDebug.song())[0].i, t: 'Kombinace s opravdu velmi dlouhým názvem' })`);
      const over = (where) => p.evaluate(`(() => {
        const vw = document.documentElement.clientWidth;
        const bad = [...document.querySelectorAll('.top *, #editor *, #favs *, #reader *, #library *, #panel *, .bottom-bar *')].filter((e) => {
          if (!e.getClientRects().length) return false;
          const r = e.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          // Uvnitř vodorovně posuvného řádku čipů je přesah záměrný.
          if (e.closest('.chips')) return false;
          // Zavřená vysouvací knihovna je mimo obrazovku záměrně.
          if (e.closest('#library') && !document.body.classList.contains('lib-open')) return false;
          return r.left < -0.5 || r.right > vw + 0.5;
        }).map((e) => (e.id || e.className.baseVal || e.className) + ' ' + Math.round(e.getBoundingClientRect().right));
        return { where: ${JSON.stringify(where)}, scroll: document.documentElement.scrollWidth - vw, bad: bad.slice(0, 6) };
      })()`);
      /** @type {any[]} */
      const res = [];
      res.push(await over('Psaní'));
      const head = await p.evaluate(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { title: Math.round(r('#title').width), share: Math.round(r('#share').right), vw: innerWidth, h: Math.round(r('.top').height) }; })()`);
      await p.evaluate(`document.querySelectorAll('#editor .line .count')[1].click()`);
      await waitFor(p, `document.body.classList.contains('sheet-open')`);
      res.push(await over('panel řádku'));
      await shot(p, 'r1-' + width + '-panel');
      await p.evaluate(`document.querySelector('#panel .sheet-close').click()`);
      // Zavření panelu vrátí fokus do řádku (klávesnice = lišta schovaná); jako uživatel ho opustíme.
      await p.evaluate(`document.activeElement && document.activeElement.blur()`);
      await waitFor(p, `!document.body.classList.contains('sheet-open') && !document.body.classList.contains('typing')`);
      await p.click('.bottom-bar [data-view="f"]');
      res.push(await over('Oblíbené'));
      await p.click('.bottom-bar [data-view="r"]');
      res.push(await over('Čtení'));
      await p.click('.bottom-bar [data-view="e"]');
      await p.click('#lib-toggle');
      await waitFor(p, `document.body.classList.contains('lib-open')`);
      await p.waitForTimeout(300);
      res.push(await over('knihovna'));
      await p.evaluate(`document.getElementById('backdrop').click()`);
      await shot(p, 'r1-' + width + '-dlouhy-nazev');
      check(width + ' px, dlouhý název: nic nepřetéká (Psaní, panel, Oblíbené, Čtení, knihovna), stránka bez vodorovného posuvu',
        res.every((r) => r.scroll <= 0 && r.bad.length === 0), JSON.stringify(res));
      check(width + ' px: název písně s výpustkou má místo (≥ 100 px), Sdílet celé v okně, hlavička 56 px',
        head.title >= 100 && head.share <= head.vw && head.h === 56, JSON.stringify(head));
      const tab = await p.evaluate(`[...document.querySelectorAll('.bottom-bar button')].map((b) => { const r = b.getBoundingClientRect(); return { h: Math.round(r.height), svg: !!b.querySelector('svg.ico'), t: b.textContent }; })`);
      check(width + ' px: tab bar = ikona + popisek, výška 52', tab.length === 3 && tab.every((b) => b.svg && b.h >= 52) && tab.map((b) => b.t).join() === 'Psaní,Oblíbené,Čtení', JSON.stringify(tab));
      const chainPad = await p.evaluate(`[...document.querySelectorAll('#editor .line .chain')].filter((e) => e.textContent.trim()).map((e) => getComputedStyle(e).paddingRight)`);
      check(width + ' px: ⛓N bez paddingu vpravo (oddělení od ⋯ dělá mezera řádku)', chainPad.length > 0 && chainPad.every((x) => x === '0px'), JSON.stringify(chainPad));
      if (width === 390) {
        // Úložiště na telefonu: Připojit GitHub přes celou šířku jako ostatní tlačítka (D7).
        await p.click('#lib-toggle');
        await waitFor(p, `document.body.classList.contains('lib-open')`);
        await p.waitForTimeout(300);
        await p.click('#library .lib-storage');
        await p.waitForSelector('dialog.storage-dialog[open]');
        const gh = await p.evaluate(`(() => { const b = document.querySelector('dialog.storage-dialog .gh-start'); const ref = document.querySelector('dialog.storage-dialog .dialog-buttons button'); const r = b.getBoundingClientRect(), q = ref.getBoundingClientRect(); return { w: Math.round(r.width), ref: Math.round(q.width), h: Math.round(r.height) }; })()`);
        check('390 px Úložiště: Připojit GitHub přes celou šířku (jako Hotovo), 44 px', Math.abs(gh.w - gh.ref) <= 1 && gh.h >= 44, JSON.stringify(gh));
        await shot(p, 'r2-390-uloziste');
        await p.keyboard.press('Escape');
      }
      check(width + ' px: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24d. iPad s dotykem 768 a 1024: názvy kombinací v kartě varianty, čipy v jednom řádku ----------
    for (const vp of [{ width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
      const { page: p, errors } = await page({ viewport: vp, isMobile: true, hasTouch: true });
      const lc = await longCombos(p);
      const lid = lc.both || (await p.evaluate(`[...document.querySelectorAll('#editor .line')].find((l) => (l.querySelector('.chain') || { textContent: '' }).textContent.trim()).dataset.line`));
      await p.evaluate(`[...document.querySelectorAll('#editor .line')].find((l) => l.dataset.line === ${JSON.stringify(lid)}).querySelector('.count').click()`);
      await waitFor(p, `!!document.querySelector('#panel .vtags-text')`);
      await p.waitForTimeout(200);
      const vt = await vtagsState(p);
      check(vp.width + ' s dotykem: názvy kombinací v kartě varianty celé (zalomené, bez ořezu uprostřed slova)' + (lc.both ? ', obě kombinace jedné varianty' : ''),
        vt.length > 0 && vt.every((v) => !v.clip && !v.nowrap && v.inFoot) && vt.some((v) => v.text.includes(COMBO_A) || v.text.includes(COMBO_B)) && (!lc.both || vt.some((v) => v.text.includes(COMBO_A) && v.text.includes(COMBO_B))), JSON.stringify({ vt, lc }));
      const head = await p.evaluate(`(() => {
        const hd = document.querySelector('#editor .part-head'); const t = hd.querySelector('.part-title').getBoundingClientRect(); const chips = [...hd.querySelectorAll('.chip')].map((c) => c.getBoundingClientRect());
        const sel = hd.querySelector('.select-part'); const sr = sel && sel.offsetParent ? sel.getBoundingClientRect() : null;
        return { chips: chips.length, oneRow: chips.every((c) => Math.abs(c.top - chips[0].top) < 1), below: chips.every((c) => c.top >= t.bottom - 1), sel: sr ? Math.abs((sr.top + sr.bottom) / 2 - (t.top + t.bottom) / 2) < 4 : true, scroll: getComputedStyle(hd.querySelector('.chips')).overflowX };
      })()`);
      check(vp.width + ' s dotykem: čipy kombinací v jednom posuvném řádku pod názvem části, Vybrat část v řádku s názvem (2 řádky)',
        head.chips >= 2 && head.oneRow && head.below && head.sel && head.scroll === 'auto', JSON.stringify(head));
      const gap = await p.evaluate(`(() => {
        const inp = document.querySelector('#editor .part-title'); const cs = getComputedStyle(inp);
        const c = document.createElement('canvas').getContext('2d'); c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; c.letterSpacing = cs.letterSpacing;
        const end = inp.getBoundingClientRect().left + parseFloat(cs.paddingLeft) + c.measureText(inp.value.toUpperCase()).width;
        return Math.round(document.querySelector('#editor .part-menu svg').getBoundingClientRect().left - end);
      })()`);
      check(vp.width + ' s dotykem: ⌄ hned za názvem části (mezera 2–10 px)', gap >= 2 && gap <= 10, String(gap));
      await shot(p, 'r2-ipad-dotyk-' + vp.width);
      check(vp.width + ' s dotykem: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }
    // ---------- 24e. tmavý režim „modrá noc“ (krok 2) – počítač 1440 ----------
    // Jen podle systému (prefers-color-scheme), přepínač v aplikaci není. Kontrast textu ≥ 4,5 : 1 všude, kde je
    // text vidět, žádná světlá plocha kromě záměrně světlých tokenů (hlavní tlačítko, toast, potvrzení).
    {
      const { page: p, errors } = await page({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
      const tok = await p.evaluate(`(() => { const s = getComputedStyle(document.documentElement); return ['--bg', '--surface', '--surface-raised', '--primary', '--primary-tint-hover', '--focus', '--danger', '--danger-tint', '--on-danger', '--inverse'].map((k) => s.getPropertyValue(k).trim()); })()`);
      check('tmavý: tokeny „modrá noc“ z DESIGN.md (bg, surface, raised, primary, primary-tint-hover, focus, danger, danger-tint, on-danger, inverse)',
        JSON.stringify(tok) === JSON.stringify(['#0e1430', '#161d40', '#1f2852', '#a3b3ff', '#303b7d', '#e0c070', '#ff8a80', '#3a1f33', '#0e1430', '#eceef8']), JSON.stringify(tok));
      const base = await p.evaluate(`({ scheme: getComputedStyle(document.documentElement).colorScheme, body: getComputedStyle(document.body).backgroundColor, theme: ${THEME_JS}, metas: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.media + ' ' + m.content) })`);
      check('tmavý: color-scheme „light dark“, pozadí #0e1430, theme-color #0e1430 (dvě meta s media)',
        base.scheme === 'light dark' && base.body === 'rgb(14, 20, 48)' && base.theme === '#0e1430' && base.metas.length === 2, JSON.stringify(base));
      const ed = await p.evaluate(`__contrast.audit('body', 4.5)`);
      check('tmavý 1440 Psaní (hlavička, knihovna, editor, panel): každý text ≥ 4,5 : 1, žádná světlá plocha', ed.texts > 40 && ed.low.length === 0 && ed.light.length === 0, JSON.stringify(ed));
      const surf = await p.evaluate(`['.top', '#library', '#panel', '#editor .line .text'].map((s) => { const e = document.querySelector(s); return s + ' ' + getComputedStyle(e).backgroundColor; })`);
      check('tmavý: hlavička plná noc, knihovna --surface-2, panel tmavý (ne bílý)', surf[0].endsWith('rgb(14, 20, 48)') && surf[1].endsWith('rgb(18, 25, 54)') && !/255, 255, 255/.test(surf.join()), JSON.stringify(surf));
      await shot(p, 'r3-dark-1440-psani');

      // Nabídka: Smazat červeně (#ff8a80) na průhledném, hover/fokus --danger-tint, vše ≥ 4,5 : 1.
      await p.click('#library .song-menu');
      await p.waitForSelector('.menu');
      const dz = await p.evaluate(`(() => { const b = document.querySelector('.menu button.danger'); return { ...__contrast.text(b), own: getComputedStyle(b).backgroundColor }; })()`);
      check('tmavý: Smazat v nabídce #ff8a80 na průhledném pozadí, ≥ 4,5 : 1', dz.fg === 'rgb(255, 138, 128)' && dz.own === 'rgba(0, 0, 0, 0)' && dz.ratio >= 4.5, JSON.stringify(dz));
      const menu = await p.evaluate(`__contrast.audit('.menu', 4.5)`);
      check('tmavý: nabídka na --surface-raised, text ≥ 4,5 : 1', menu.low.length === 0 && menu.light.length === 0 && (await p.evaluate(`getComputedStyle(document.querySelector('.menu')).backgroundColor`)) === 'rgb(31, 40, 82)', JSON.stringify(menu));
      await p.hover('.menu button.danger');
      await p.waitForTimeout(200);
      const dh = await p.evaluate(`(() => { const b = document.querySelector('.menu button.danger'); return { ...__contrast.text(b), own: getComputedStyle(b).backgroundColor }; })()`);
      check('tmavý: Smazat při hoveru (--danger-tint #3a1f33) ≥ 4,5 : 1', dh.own === 'rgb(58, 31, 51)' && dh.ratio >= 4.5, JSON.stringify(dh));
      await p.mouse.move(700, 600);
      await p.keyboard.press('ArrowUp');
      const df = await p.evaluate(`(() => { const b = document.activeElement; const cs = getComputedStyle(b); return { label: b.textContent, ...__contrast.text(b), own: cs.backgroundColor, outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, ring: __contrast.outline(b) }; })()`);
      check('tmavý: Smazat s fokusem = --danger-tint, ≥ 4,5 : 1, rámeček #e0c070 ≥ 3 : 1',
        df.label === 'Smazat' && df.own === 'rgb(58, 31, 51)' && df.ratio >= 4.5 && df.outline === 'solid 3px rgb(224, 192, 112)' && df.ring >= 3, JSON.stringify(df));
      await shot(p, 'r3-dark-1440-nabidka');
      await p.keyboard.press('Escape');

      // Fokus klávesnicí na různých plochách: #e0c070, 3 px, kontrast ≥ 3 : 1.
      /** @type {any[]} */
      const rings = [];
      for (const sel of ['#undo', '#share', '#library .new-song', '#library .song-open', '#panel .add-variant', '#editor .tag-add', '[data-view="f"]', '#panel .variant .heart']) {
        await p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.blur(); const all = [...document.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && x.offsetParent); const i = all.indexOf(el); (all[i - 1] || document.body).focus(); })()`);
        await p.keyboard.press('Tab');
        rings.push(await p.evaluate(`(() => { const el = document.activeElement; const cs = getComputedStyle(el); return { sel: ${JSON.stringify(sel)}, hit: el === document.querySelector(${JSON.stringify(sel)}), o: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, ring: __contrast.outline(el) }; })()`));
      }
      check('tmavý: fokus 3 px #e0c070, kontrast vůči ploše ≥ 3 : 1 (hlavička, knihovna, panel, editor)',
        rings.every((r) => r.hit && r.o === 'solid 3px rgb(224, 192, 112)' && r.ring >= 3), JSON.stringify(rings));
      await p.evaluate(`document.activeElement.blur()`);

      // Potvrzení: plné červené #ff8a80 s tmavým textem (--on-danger) ≥ 4,5 : 1.
      await p.evaluate(`document.querySelector('#editor .part-menu').click()`);
      await p.waitForSelector('.menu');
      await p.evaluate(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Smazat část').click()`);
      await p.waitForSelector('dialog.confirm-dialog[open]');
      const conf = await p.evaluate(`(() => { const b = [...document.querySelectorAll('dialog.confirm-dialog button')].find((x) => x.textContent === 'Smazat část'); return { ...__contrast.text(b), own: getComputedStyle(b).backgroundColor, dlg: __contrast.audit('dialog[open]', 4.5) }; })()`);
      check('tmavý: potvrzení Smazat část #ff8a80 s textem #0e1430 ≥ 4,5 : 1, dialog bez světlé plochy',
        conf.own === 'rgb(255, 138, 128)' && conf.fg === 'rgb(14, 20, 48)' && conf.ratio >= 4.5 && conf.dlg.low.length === 0 && conf.dlg.light.length === 0, JSON.stringify(conf));
      await p.keyboard.press('Escape');

      // Výběr řádků (lišta označení) a lišta s Vrátit (toast) po smazání varianty.
      await p.evaluate(`document.querySelector('#editor .select-part').click()`);
      await p.waitForTimeout(200);
      const sel = await p.evaluate(`__contrast.audit('body', 4.5)`);
      check('tmavý: výběr řádků (Vybrat část, lišta označení) – text ≥ 4,5 : 1, žádná světlá plocha', sel.low.length === 0 && sel.light.length === 0, JSON.stringify(sel));
      await shot(p, 'r3-dark-1440-vyber');
      await p.keyboard.press('Escape');
      await waitFor(p, `!document.querySelector('#editor .count.check')`);
      await p.evaluate(`document.querySelector('#editor .line.multi .count').click()`);
      await waitFor(p, `!!document.querySelector('#panel .variant .del')`);
      await p.evaluate(`[...document.querySelectorAll('#panel .variant .del')].pop().click()`);
      await p.waitForTimeout(300);
      // Varianta v kombinaci: nejdřív potvrzení.
      await p.evaluate(`(() => { const b = document.querySelector('dialog.confirm-dialog[open] button.danger'); if (b) b.click(); })()`);
      await waitFor(p, `!!document.querySelector('#toast button') && !document.getElementById('toast').classList.contains('hidden')`);
      const toast = await p.evaluate(`(() => { const t = document.getElementById('toast'); const b = t.querySelector('button'); return { own: getComputedStyle(t).backgroundColor, a: __contrast.audit('#toast', 4.5), ring: getComputedStyle(b).boxShadow }; })()`);
      check('tmavý: lišta Vrátit = --inverse #eceef8 s tmavým textem ≥ 4,5 : 1, obrys tlačítka z --on-inverse (ne bílý)',
        toast.own === 'rgb(236, 238, 248)' && toast.a.low.length === 0 && toast.a.texts >= 2 && !/255, 255, 255/.test(toast.ring), JSON.stringify(toast));
      await shot(p, 'r3-dark-1440-toast');
      await p.evaluate(`document.querySelector('#toast button').click()`);

      // Oblíbené a Čtení.
      for (const [v, name] of [['f', 'Oblíbené'], ['r', 'Čtení']]) {
        await p.click(`.top [data-view="${v}"]`);
        await p.waitForTimeout(200);
        const a = await p.evaluate(`__contrast.audit('body', 4.5)`);
        check('tmavý 1440 ' + name + ': text ≥ 4,5 : 1, žádná světlá plocha', a.texts > 5 && a.low.length === 0 && a.light.length === 0, JSON.stringify(a));
        await shot(p, 'r3-dark-1440-' + (v === 'f' ? 'oblibene' : 'cteni'));
      }
      await p.click('.top [data-view="e"]');

      // Dialogy: Úložiště (i přihlášení přes GitHub), Sdílet, Připojit AI, Klávesové zkratky.
      /** @param {string} open JS, který dialog otevře @param {string} dsel @param {string} name */
      const dialog = async (open, dsel, name) => {
        await p.evaluate(open);
        await p.waitForSelector(dsel + '[open]');
        await p.waitForTimeout(150);
        const a = await p.evaluate(`({ own: getComputedStyle(document.querySelector(${JSON.stringify(dsel + '[open]')})).backgroundColor, ...__contrast.audit(${JSON.stringify(dsel + '[open]')}, 4.5) })`);
        check('tmavý: dialog ' + name + ' na --surface-raised #1f2852, text ≥ 4,5 : 1, žádná světlá plocha', a.own === 'rgb(31, 40, 82)' && a.texts > 2 && a.low.length === 0 && a.light.length === 0, JSON.stringify(a));
      };
      await dialog(`document.querySelector('#library .lib-storage').click()`, 'dialog.storage-dialog', 'Úložiště');
      await shot(p, 'r3-dark-1440-uloziste');
      await p.evaluate(`document.querySelector('dialog.storage-dialog .gh-start').click()`);
      await p.waitForTimeout(200);
      const gh = await p.evaluate(`__contrast.audit('dialog.storage-dialog[open]', 4.5)`);
      check('tmavý: Úložiště → Připojit GitHub (přihlášení přes GitHub): text ≥ 4,5 : 1, žádná světlá plocha', gh.texts > 2 && gh.low.length === 0 && gh.light.length === 0, JSON.stringify(gh));
      await shot(p, 'r3-dark-1440-github');
      await p.keyboard.press('Escape');
      await dialog(`document.getElementById('share').click()`, 'dialog.share-dialog', 'Sdílet');
      await shot(p, 'r3-dark-1440-sdilet');
      await p.keyboard.press('Escape');
      await dialog(`document.querySelector('#library .lib-ai').click()`, 'dialog.ai-dialog', 'Připojit AI');
      await shot(p, 'r3-dark-1440-ai');
      await p.keyboard.press('Escape');
      await dialog(`document.getElementById('help').click()`, 'dialog.help-dialog', 'Klávesové zkratky');
      await p.keyboard.press('Escape');
      check('tmavý 1440: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24f. tmavý režim – telefon 390 a iPad 768 ----------
    for (const vp of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
      const { page: p, errors } = await page({ viewport: vp, isMobile: true, hasTouch: true, colorScheme: 'dark' });
      const w = vp.width;
      const a = await p.evaluate(`__contrast.audit('body', 4.5)`);
      check('tmavý ' + w + ' Psaní: text ≥ 4,5 : 1, žádná světlá plocha', a.texts > 15 && a.low.length === 0 && a.light.length === 0, JSON.stringify(a));
      await shot(p, 'r3-dark-' + w + '-psani');
      await p.evaluate(`document.querySelectorAll('#editor .line .count')[2].click()`);
      await p.waitForTimeout(400);
      const pa = await p.evaluate(`({ own: getComputedStyle(document.getElementById('panel')).backgroundColor, ...__contrast.audit('#panel', 4.5) })`);
      check('tmavý ' + w + ': panel řádku (list / výsuvný panel) tmavý, text ≥ 4,5 : 1', !/255, 255, 255/.test(pa.own) && pa.texts > 3 && pa.low.length === 0 && pa.light.length === 0, JSON.stringify(pa));
      await shot(p, 'r3-dark-' + w + '-panel');
      if (w === 390) await p.evaluate(`document.querySelector('#panel .sheet-close').click()`);
      await p.evaluate(`document.activeElement && document.activeElement.blur()`);
      await p.waitForTimeout(300);
      await p.click('#lib-toggle');
      await waitFor(p, `document.body.classList.contains('lib-open')`);
      await p.waitForTimeout(350);
      const lib = await p.evaluate(`({ own: getComputedStyle(document.getElementById('library')).backgroundColor, ...__contrast.audit('#library', 4.5) })`);
      check('tmavý ' + w + ': vysunutá knihovna na --surface-raised, text ≥ 4,5 : 1', lib.own === 'rgb(31, 40, 82)' && lib.low.length === 0 && lib.light.length === 0, JSON.stringify(lib));
      await shot(p, 'r3-dark-' + w + '-knihovna');
      if (w === 390) {
        const bar = await p.evaluate(`getComputedStyle(document.querySelector('.bottom-bar')).backgroundColor`);
        check('tmavý 390: spodní lišta noc (ne bílá)', /14, 20, 48/.test(bar), bar);
      }
      check('tmavý ' + w + ': bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24g. D9: názvy kombinací v kartě varianty na vlastním řádku nad ♥ 💬 ✕ (světlý) ----------
    for (const vp of [{ width: 1440, height: 900 }, { width: 768, height: 1024, touch: true }, { width: 320, height: 740, touch: true }]) {
      const touch = !!vp.touch;
      const { page: p, errors } = await page({ viewport: { width: vp.width, height: vp.height }, isMobile: touch, hasTouch: touch });
      const lc = await longCombos(p);
      const lid = lc.both || (await p.evaluate(`[...document.querySelectorAll('#editor .line')].find((l) => (l.querySelector('.chain') || { textContent: '' }).textContent.trim()).dataset.line`));
      await p.evaluate(`[...document.querySelectorAll('#editor .line')].find((l) => l.dataset.line === ${JSON.stringify(lid)}).querySelector('.count').click()`);
      await waitFor(p, `!!document.querySelector('#panel .vtags-text')`);
      await p.waitForTimeout(400);
      const st = await p.evaluate(`[...document.querySelectorAll('#panel .vfoot')].map((f) => {
        const fr = f.getBoundingClientRect(); const t = f.querySelector('.vtags'); const bs = [...f.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
        const tr = t && t.getClientRects().length ? t.getBoundingClientRect() : null;
        return { tags: !!tr, full: tr ? tr.width >= fr.width - 1 : null, above: tr ? bs.every((b) => b.top >= tr.bottom - 1) : null, oneRow: bs.every((b) => Math.abs(b.top - bs[0].top) < 1), right: bs.length ? Math.abs(bs[bs.length - 1].right - fr.right) < 1.5 : true, h: Math.round(fr.height), wrap: t ? getComputedStyle(t.querySelector('.vtags-text') || t).overflowWrap : null };
      })`);
      const withTags = st.filter((x) => x.tags), without = st.filter((x) => !x.tags);
      check(vp.width + (touch ? ' s dotykem' : '') + ': D9 názvy kombinací přes celou šířku karty nad ♥ 💬 ✕, tlačítka vpravo v jednom řádku, overflow-wrap: break-word',
        withTags.length > 0 && withTags.every((x) => x.full && x.above && x.oneRow && x.right && x.wrap === 'break-word'), JSON.stringify(st));
      check(vp.width + (touch ? ' s dotykem' : '') + ': D9 karta bez kombinací má akce v jednom řádku (jako dřív)',
        without.every((x) => x.oneRow && x.right && x.h <= (touch ? 46 : 34)), JSON.stringify(without));
      const vt = await vtagsState(p);
      check(vp.width + ': D9 názvy kombinací celé, bez ořezu', vt.length > 0 && vt.every((v) => !v.clip && !v.nowrap && v.inFoot), JSON.stringify(vt));
      if (vp.width === 320) {
        // break-word nezalomí slovo, které se vejde na další řádek: žádné „Kombinac|e“.
        const split = await p.evaluate(`[...document.querySelectorAll('#panel .vtags-text')].some((t) => { const r = document.createRange(); const tx = t.firstChild; const words = [...tx.textContent.matchAll(/\\S+/g)]; return words.some((m) => { r.setStart(tx, m.index); r.setEnd(tx, m.index + m[0].length); return r.getClientRects().length > 1; }); })`);
        check('320: D9 žádné slovo v názvu kombinace rozlomené uprostřed', !split, String(split));
      }
      await shot(p, 'r3-d9-' + vp.width + (touch ? '-dotyk' : ''));
      check(vp.width + ' D9: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24h. D10: iPad 768 a 1024 s myší – čipy v jednom posuvném řádku pod názvem části ----------
    for (const vp of [{ width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
      const { page: p, errors } = await page({ viewport: vp });
      const lc = await longCombos(p);
      const head = await p.evaluate(`(() => {
        const hd = document.querySelector('#editor .part-head'); const t = hd.querySelector('.part-title').getBoundingClientRect(); const chips = [...hd.querySelectorAll('.chip')].map((c) => c.getBoundingClientRect());
        const sel = hd.querySelector('.select-part'); const sr = sel && sel.offsetParent ? sel.getBoundingClientRect() : null;
        return { pointer: matchMedia('(pointer: fine)').matches, chips: chips.length, oneRow: chips.every((c) => Math.abs(c.top - chips[0].top) < 1), below: chips.every((c) => c.top >= t.bottom - 1), sel: sr ? Math.abs((sr.top + sr.bottom) / 2 - (t.top + t.bottom) / 2) < 4 : true, scroll: getComputedStyle(hd.querySelector('.chips')).overflowX, h: Math.round(hd.getBoundingClientRect().height) };
      })()`);
      check(vp.width + ' s myší: D10 čipy kombinací v jednom posuvném řádku pod názvem části, Vybrat část v řádku s názvem',
        head.pointer && head.chips >= 2 && head.oneRow && head.below && head.sel && head.scroll === 'auto', JSON.stringify({ head, lc }));
      await shot(p, 'r3-d10-' + vp.width + '-mys');
      check(vp.width + ' s myší D10: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }

    // ---------- 24i. plné lišty: pod hlavičkou ani spodní lištou nic neprosvítá (světlý i tmavý) ----------
    // Lišty jsou na --bar-solid bez backdrop-filter (průsvitný materiál nechal u spodního okraje lišty text pod ní
    // čitelný). Pruh lišty při scrollY 0 a s obsahem pod lištou musí být bajt po bajtu stejný; ukazatel uložení
    // (.status, .cloud-ind) je zamaskovaný, mění se sám.
    for (const scheme of ['light', 'dark']) {
      for (const vp of [{ width: 390, height: 844, phone: true }, { width: 1280, height: 800, phone: false }]) {
        const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone, colorScheme: scheme });
        contexts.push(ctx);
        await ctx.addInitScript(CONTRAST_JS);
        const { page: p, errors } = await open(ctx, fileUrl);
        const tag = (scheme === 'dark' ? 'tmavý ' : 'světlý ') + vp.width;
        await waitFor(p, `document.activeElement && document.activeElement.matches('#editor .line .text')`);
        for (let i = 1; i <= 25; i++) {
          await typeLine(p, 'Řádek ' + i + ' jede pod hlavičku a pod spodní lištu');
          if (i < 25) await p.keyboard.press('Enter');
        }
        await waitFor(p, `document.querySelectorAll('#editor .line').length === 25`);
        await p.evaluate(`document.activeElement.blur()`);
        await p.waitForTimeout(300);
        const bars = vp.phone ? ['.top', '.bottom-bar'] : ['.top'];
        const mat = await p.evaluate(`(() => {
          const solid = getComputedStyle(document.documentElement).getPropertyValue('--bar-solid').trim();
          const d = document.createElement('i'); d.style.color = solid; document.body.appendChild(d); const want = getComputedStyle(d).color; d.remove();
          return { want, bars: ${JSON.stringify(bars)}.map((s) => { const c = getComputedStyle(document.querySelector(s)); return { s, bg: c.backgroundColor, bf: c.backdropFilter, wbf: c.webkitBackdropFilter || 'none' }; }) };
        })()`);
        check(tag + ': ' + bars.join(' a ') + ' plné --bar-solid (alfa 1), backdrop-filter none',
          mat.bars.every((b) => b.bg === mat.want && /^rgb\(/.test(b.bg) && b.bf === 'none' && b.wbf === 'none'), JSON.stringify(mat));
        const mask = [p.locator('.status'), p.locator('.cloud-ind')];
        /** Pruh lišty (hlavička u horní hrany, spodní lišta u dolní). */
        const strip = async (sel) => {
          const r = await p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { y: Math.floor(r.top), h: Math.ceil(r.bottom) - Math.floor(r.top) }; })()`);
          return p.screenshot({ clip: { x: 0, y: r.y, width: vp.width, height: r.h }, mask, animations: 'disabled', caret: 'hide' });
        };
        /** Pruh až po ustálení: 0,5 s (5 snímků po 100 ms) bajt po bajtu beze změny, nejvýš 5 s. Po přepnutí pohledu
         *  se pod zátěží přechod pozadí tlačítek přepínače (120 ms) rozběhne až se zpožděním a pruh se ještě jednou změní. */
        const settled = async (sel) => {
          let prev = await strip(sel);
          for (let same = 0, i = 0; same < 5 && i < 50; i++) {
            await p.waitForTimeout(100);
            const cur = await strip(sel);
            same = Buffer.compare(prev, cur) === 0 ? same + 1 : 0;
            prev = cur;
          }
          return prev;
        };
        const scrollTo = async (y) => { await p.evaluate(`scrollTo(0, ${y})`); await p.waitForTimeout(80); };
        await scrollTo(0);
        const top0 = await strip('.top');
        const bottom0 = vp.phone ? await strip('.bottom-bar') : null;
        const diff = [];
        for (const off of [16, 34]) {
          await p.evaluate(`scrollTo(0, scrollY + document.querySelector('.tags-row').getBoundingClientRect().top - ${off})`);
          await p.waitForTimeout(80);
          const at = await p.evaluate(`Math.round(document.querySelector('.tags-row').getBoundingClientRect().top)`);
          if (at !== off) diff.push('.tags-row ' + at + ' místo ' + off);
          if (Buffer.compare(top0, await strip('.top')) !== 0) diff.push('hlavička při .tags-row ' + off + ' px');
          if (off === 16) await shot(p, 'r4-' + scheme + '-' + vp.width + '-hlavicka-scroll');
        }
        if (vp.phone) {
          await scrollTo(240);
          if (Buffer.compare(/** @type {Buffer} */ (bottom0), await strip('.bottom-bar')) !== 0) diff.push('spodní lišta při scrollY 240');
        }
        check(tag + ' Psaní: pruh ' + (vp.phone ? 'hlavičky i spodní lišty' : 'hlavičky') + ' se při scrollu nemění (obsah neprosvítá, bajt po bajtu)', diff.length === 0, diff.join(' | '));
        if (!vp.phone) {
          await scrollTo(0);
          await p.click('.top .views [data-view="r"]');
          await waitFor(p, `document.body.dataset.mode === 'r' && document.querySelector('#reader').textContent.includes('Řádek 25')`);
          const r0 = await settled('.top');
          const tall = await p.evaluate(`document.documentElement.scrollHeight - innerHeight`);
          await scrollTo(Math.min(200, tall));
          const moved = await p.evaluate(`scrollY`);
          check(tag + ' Čtení: pruh hlavičky s dlouhou písní pod ní stejný jako bez scrollu', moved > 40 && Buffer.compare(r0, await settled('.top')) === 0, 'scrollY ' + moved);
        }
        const k = await p.evaluate(`(() => { const s = getComputedStyle(document.documentElement); const c = (n) => { const d = document.createElement('i'); d.style.color = s.getPropertyValue(n).trim(); document.body.appendChild(d); const v = getComputedStyle(d).color.match(/\\d+/g).slice(0, 3).map(Number); d.remove(); return v; };
          const lum = (v) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(v[0]) + 0.7152 * f(v[1]) + 0.0722 * f(v[2]); };
          const a = lum(c('--text-muted')), b = lum(c('--bar-solid')); return Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 100) / 100; })()`);
        if (vp.phone) check(tag + ': kontrast --text-muted na --bar-solid ≥ 4,5 : 1', k >= 4.5, String(k));
        check(tag + ' plné lišty: bez chyb konzole', errors.length === 0, errors.join(' | '));
      }
    }
    // ---------- 24j. fokus v knihovně, když tlačítko zmizí (smazaná píseň) nebo se zakáže (synchronizace) ----------
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      contexts.push(ctx);
      const { page: p, errors } = await open(ctx, fileUrl);
      for (let i = 1; i <= 9; i++) {
        if (i > 1) {
          const before = await p.evaluate('lyriconDebug.song().id');
          await p.click('#library .new-song');
          await p.click('.menu [role="menuitem"]:has-text("Prázdná")');
          await waitFor(p, `lyriconDebug.song().id !== ${JSON.stringify(before)}`);
        }
        await p.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Píseň ${i}' })`);
        await p.evaluate('lyriconDebug.flush()');
      }
      await waitFor(p, `document.querySelectorAll('#library .song-open').length === 9`);
      /** Fokus klávesnicí: na tabovatelný prvek před sel, pak Tab. */
      const kb = async (sel) => {
        await p.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); window.__old = el; const all = [...document.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && x.offsetParent); (all[all.indexOf(el) - 1] || document.body).focus(); })()`);
        await p.keyboard.press('Tab');
        return p.evaluate(`document.activeElement === window.__old`);
      };
      const at = () => p.evaluate(`(() => { const el = document.activeElement; return { k: (el && el.dataset.lfocus) || (el ? el.tagName : ''), fv: !!el && el.matches(':focus-visible') }; })()`);
      const ids = () => p.evaluate(`[...document.querySelectorAll('#library [data-lfocus^="open:"]')].map((e) => e.dataset.lfocus.slice(5))`);
      /** Jiná než otevřená píseň v seznamu a její soused (další, jinak předchozí). @param {boolean} last */
      const pick = async (last) => {
        const all = await ids();
        const cur = await p.evaluate('lyriconDebug.song().id');
        const cands = all.map((id, j) => j).filter((j) => all[j] !== cur);
        const j = last ? cands[cands.length - 1] : cands[0];
        return { id: all[j], near: all[j + 1] || all[j - 1] };
      };
      /** Smazání jinde (jiná karta, AI, synchronizace): záznam zmizí z úložiště, knihovna se načte znovu. */
      const removeElsewhere = (id) => p.evaluate(`(() => { const k = LC.store.SONG_PREFIX + ${JSON.stringify(id)}; localStorage.removeItem(k); dispatchEvent(new StorageEvent('storage', { key: k, newValue: null })); })()`);
      const sel = (k) => `#library [data-lfocus="${k}"]`;

      // 1. ⋯ → Smazat klávesnicí: fokus na ⋯ další písně.
      let t = await pick(false);
      const del = { was: await kb(sel('menu:' + t.id)) };
      await p.keyboard.press('Enter');
      await waitFor(p, `!!document.querySelector('.menu')`);
      await p.keyboard.press('ArrowUp');
      del.item = await p.evaluate('document.activeElement.textContent');
      await p.keyboard.press('Enter');
      await waitFor(p, `!document.querySelector(${JSON.stringify(sel('menu:' + t.id))})`);
      Object.assign(del, await at(), { want: 'menu:' + t.near });
      check('fokus knihovny: ⋯ → Smazat klávesnicí → fokus na ⋯ sousední písně (:focus-visible), ne na body',
        del.was && /Smazat/.test(del.item) && del.k === del.want && del.fv, JSON.stringify(del));

      // 1b. Poslední píseň s fokusem smazaná jinde: fokus na předchozí.
      t = await pick(true);
      const gone = { was: await kb(sel('open:' + t.id)) };
      await removeElsewhere(t.id);
      await waitFor(p, `!window.__old.isConnected`);
      Object.assign(gone, await at(), { want: 'open:' + t.near });
      check('fokus knihovny: píseň s fokusem smazaná jinde → fokus na sousední píseň (:focus-visible)',
        gone.was && gone.k === gone.want && gone.fv, JSON.stringify(gone));

      // 3. Otevřená nabídka (⋯, Nová píseň) a překreslení po uložení: zůstane u nového tlačítka.
      const GATE = `(() => { const e = LC.codec.encode; let go; const gate = new Promise((r) => (go = r)); window.__go = () => { LC.codec.encode = e; go(); }; LC.codec.encode = async (...a) => { await gate; return e(...a); }; lyriconDebug.act({ type: 'setTitle', t: 'Píseň ' + Date.now() }); })()`;
      /** @type {any[]} */
      const menus = [];
      for (const s of [sel('menu:' + (await pick(false)).id), '#library .new-song']) {
        await p.evaluate(GATE);
        const r = { sel: s, was: await kb(s) };
        await p.keyboard.press('Enter');
        await waitFor(p, `!!document.querySelector('.menu') && document.activeElement.matches('.menu [role="menuitem"]')`);
        await p.evaluate('window.__go()');
        await waitFor(p, `!window.__old.isConnected`);
        Object.assign(r, await p.evaluate(`(() => { const a = document.querySelector(${JSON.stringify(s)}); return { open: !!document.querySelector('.menu'), inMenu: document.activeElement.matches('.menu [role="menuitem"]'), exp: a.getAttribute('aria-expanded') }; })()`));
        await p.keyboard.press('Escape');
        Object.assign(r, await at(), await p.evaluate(`(() => { const a = document.querySelector(${JSON.stringify(s)}); return { hit: document.activeElement === a, closed: !document.querySelector('.menu'), exp2: a.getAttribute('aria-expanded') }; })()`));
        menus.push(r);
      }
      check('fokus knihovny: nabídka ⋯ / Nová píseň po překreslení zůstane otevřená u nového tlačítka (aria-expanded true), Esc vrátí fokus na něj (:focus-visible)',
        menus.every((r) => r.was && r.open && r.inMenu && r.exp === 'true' && r.hit && r.fv && r.closed && r.exp2 === 'false'), JSON.stringify(menus));

      // 3b. Otevřená nabídka ⋯ písně, kterou mezitím smazal někdo jiný: nabídka se zavře, fokus na ⋯ sousední písně.
      t = await pick(false);
      const menuGone = { was: await kb(sel('menu:' + t.id)) };
      await p.keyboard.press('Enter');
      await waitFor(p, `document.activeElement.matches('.menu [role="menuitem"]')`);
      await removeElsewhere(t.id);
      await waitFor(p, `!window.__old.isConnected`);
      Object.assign(menuGone, await at(), { closed: await p.evaluate(`!document.querySelector('.menu')`), want: 'menu:' + t.near });
      check('fokus knihovny: nabídka ⋯ smazané písně se zavře, fokus na ⋯ sousední písně (:focus-visible)',
        menuGone.was && menuGone.closed && menuGone.k === menuGone.want && menuGone.fv, JSON.stringify(menuGone));

      // 3c. Překreslení přeřadí řádky (B1): nabídka ⋯ se přesune k tlačítku téže písně a Smazat smaže tu správnou.
      /** Nabídka u tlačítka sel: kotva, popisek a vzdálenost horního okraje od tlačítka. */
      const menuAt = (s) => p.evaluate(`(() => { const a = document.querySelector(${JSON.stringify(s)}); const m = document.querySelector('.menu'); if (!a || !m) return null; const r = a.getBoundingClientRect(); const mr = m.getBoundingClientRect();
        return { exp: a.getAttribute('aria-expanded'), label: m.getAttribute('aria-label'), dTop: Math.round(mr.top - (r.bottom + 4)), above: mr.bottom <= r.top, inMenu: document.activeElement.matches('.menu [role="menuitem"]') }; })()`);
      /** ⋯ → Smazat klávesnicí v otevřené nabídce, pak co zmizelo. */
      const delFromMenu = async () => {
        await p.keyboard.press('ArrowUp');
        const item = await p.evaluate('document.activeElement.textContent');
        await p.keyboard.press('Enter');
        return item;
      };
      const stored = (id) => p.evaluate(`localStorage.getItem(LC.store.SONG_PREFIX + ${JSON.stringify(id)}) !== null`);
      const titleOf = (id) => p.evaluate(`(document.querySelector('#library [data-lfocus="open:${id}"] .song-title') || {}).textContent`);
      // a) Smazání jinde písně nad tou s otevřenou nabídkou: řádek se posune nahoru.
      {
        const all = await ids();
        const cur = await p.evaluate('lyriconDebug.song().id');
        const j = all.findIndex((id, k) => k > 0 && id !== cur && all[k - 1] !== cur);
        const tid = all[j];
        const above = all[j - 1];
        const tt = await titleOf(tid);
        const r = { was: await kb(sel('menu:' + tid)) };
        await p.keyboard.press('Enter');
        await waitFor(p, `document.activeElement.matches('.menu [role="menuitem"]')`);
        r.before = await menuAt(sel('menu:' + tid));
        await removeElsewhere(above);
        await waitFor(p, `!window.__old.isConnected`);
        r.after = await menuAt(sel('menu:' + tid));
        r.item = await delFromMenu();
        await waitFor(p, `!document.querySelector(${JSON.stringify(sel('menu:' + tid))})`);
        r.gone = !(await stored(tid));
        r.others = (await ids()).length === all.length - 2;
        check('fokus knihovny (B1): nabídka ⋯ má popisek „Píseň <název>“ (D1)', !!r.before && r.before.label === 'Píseň ' + tt, JSON.stringify(r.before));
        check('fokus knihovny (B1): smazání písně nad otevřenou nabídkou → nabídka u tlačítka téže písně (|top − (bottom + 4)| < 2), Smazat smaže tu píseň',
          r.was && !!r.after && r.after.exp === 'true' && r.after.inMenu && (Math.abs(r.after.dTop) < 2 || r.after.above) && /Smazat/.test(r.item) && r.gone && r.others, JSON.stringify(r));
      }
      // b) Přejmenování otevřené písně se zdrženým uložením (přesune se nahoru), nabídka ⋯ otevřená u horní písně.
      {
        let all = await ids();
        const cur = await p.evaluate('lyriconDebug.song().id');
        const oldest = all[all.length - 1] === cur ? all[all.length - 2] : all[all.length - 1];
        await p.click(sel('open:' + oldest));
        await waitFor(p, `lyriconDebug.song().id === ${JSON.stringify(oldest)}`);
        all = await ids();
        const top = all[0] === oldest ? all[1] : all[0];
        await p.evaluate(GATE);
        const r = { oldestAt: all.indexOf(oldest), was: await kb(sel('menu:' + top)) };
        await p.keyboard.press('Enter');
        await waitFor(p, `document.activeElement.matches('.menu [role="menuitem"]')`);
        r.before = await menuAt(sel('menu:' + top));
        await p.evaluate('window.__go()');
        await waitFor(p, `!window.__old.isConnected && document.querySelector('#library [data-lfocus^="open:"]').dataset.lfocus === ${JSON.stringify('open:' + oldest)}`);
        r.after = await menuAt(sel('menu:' + top));
        r.moved = r.before && r.after ? r.after.dTop === r.before.dTop : false;
        r.item = await delFromMenu();
        await waitFor(p, `!document.querySelector(${JSON.stringify(sel('menu:' + top))})`);
        r.gone = !(await stored(top));
        r.kept = await stored(oldest);
        check('fokus knihovny (B1): přeřazení po uložení (přejmenovaná píseň nahoru) → nabídka ⋯ u tlačítka téže písně, Smazat smaže ji, ne přejmenovanou',
          r.oldestAt > 0 && r.was && !!r.after && r.after.exp === 'true' && r.after.inMenu && (Math.abs(r.after.dTop) < 2 || r.after.above) && /Smazat/.test(r.item) && r.gone && r.kept, JSON.stringify(r));
      }
      check('fokus knihovny: bez chyb konzole', errors.length === 0, errors.join(' | '));

      // 2. Synchronizovat během synchronizace (D2): aria-disabled, fokus zůstane na něm, další klik nic nespustí.
      const fake = new FakeGitHub();
      const FULL = 'tomas-pise/lyricon-fokus';
      const repo = fake.addRepo(FULL);
      const PAT = 'github_pat_11FOKUSTOMAS0000000000000000000';
      fake.addToken(PAT, [FULL]);
      /** @type {Promise<void> | null} */
      let hold = null;
      let release = () => {};
      const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      contexts.push(ctx2);
      await ctx2.route('https://api.github.com/**', async (route) => {
        if (hold) await hold;
        const req = route.request();
        const out = fake.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
        return route.fulfill({ status: out.status, headers: out.headers, body: out.body });
      });
      const { page: g, errors: errG } = await open(ctx2, fileUrl);
      await g.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Píseň v GitHubu' })`);
      await g.evaluate('lyriconDebug.flush()');
      await g.evaluate(`(() => { localStorage.setItem('lyricon:gh-auth', JSON.stringify({ k: 'pat', at: ${JSON.stringify(PAT)} }));
        localStorage.setItem('lyricon:sync', JSON.stringify({ p: 'github', owner: 'tomas-pise', repo: 'lyricon-fokus', branch: '', dir: 'lyricon', rid: ${repo.id}, etag: null, at: 0, via: 'pat', txt: 0 })); })()`);
      // Pod zátěží stroje (souběžné procesy) načtení až do události load trvalo i přes 30 s: stačí DOMContentLoaded,
      // připravenost aplikace a první synchronizaci hlídá waitFor s delším limitem.
      await g.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitFor(g, `document.documentElement.dataset.ready === '1' && !!lyriconDebug.cloud() && !lyriconDebug.cloud().syncing && !!lyriconDebug.cloud().last`, 30000);
      await g.evaluate(`lyriconDebug.syncTiming({ idle: 1e7, max: 1e7, pull: 1e7, transient: 1e7 })`);
      const gat = () => g.evaluate(`(() => { const el = document.activeElement; return { k: (el && el.dataset.lfocus) || (el ? el.tagName : ''), fv: !!el && el.matches(':focus-visible') }; })()`);
      /** @type {any[]} */
      const syncs = [];
      const sync = () => g.evaluate(`(() => { const b = document.querySelector('#library .lib-sync'); return { aria: b.getAttribute('aria-disabled'), dis: b.disabled, text: b.textContent }; })()`);
      for (const away of [false, true]) {
        hold = new Promise((r) => (release = r));
        await g.evaluate(`(() => { const el = document.querySelector('#library .lib-sync'); const all = [...document.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && x.offsetParent); (all[all.indexOf(el) - 1] || document.body).focus(); })()`);
        await g.keyboard.press('Tab');
        const r = { away, start: await gat() };
        const runs0 = fake.requests.length;
        await g.keyboard.press('Enter');
        await waitFor(g, `lyriconDebug.cloud().syncing && document.querySelector('#library .lib-sync').getAttribute('aria-disabled') === 'true'`);
        r.during = { ...(await gat()), ...(await sync()) };
        if (!away) {
          // Opakovaný Enter i klik během synchronizace: nic dalšího se nespustí.
          await g.keyboard.press('Enter');
          await g.click('#library .lib-sync', { force: true });
          r.still = await gat();
        }
        // Uživatel fokus mezitím přesune: po synchronizaci zůstane, kde ho nechal.
        if (away) {
          await g.keyboard.press('Tab');
          r.moved = await gat();
        }
        hold = null;
        release();
        await waitFor(g, `!lyriconDebug.cloud().syncing && !document.querySelector('#library .lib-sync').hasAttribute('aria-disabled')`, 10000);
        r.after = { ...(await gat()), ...(await sync()) };
        // Po dokončení žádná druhá synchronizace (požadavky by přibývaly).
        const n1 = fake.requests.length;
        await g.waitForTimeout(400);
        r.second = !(await g.evaluate('lyriconDebug.cloud().syncing')) && fake.requests.length === n1 ? false : fake.requests.length - n1;
        r.reqs = n1 - runs0;
        syncs.push(r);
      }
      const [s1, s2] = syncs;
      check('fokus knihovny: Synchronizovat během synchronizace aria-disabled „Synchronizuji…“, fokus na něm po celou dobu (:focus-visible), po dokončení zase „Synchronizovat teď“',
        s1.start.k === 'lib-sync' && s1.during.k === 'lib-sync' && s1.during.fv && s1.during.aria === 'true' && !s1.during.dis && s1.during.text === 'Synchronizuji…' &&
        s1.still.k === 'lib-sync' && s1.after.k === 'lib-sync' && s1.after.fv && s1.after.aria === null && s1.after.text === 'Synchronizovat teď', JSON.stringify(s1));
      // Druhá synchronizace by čekala na první a proběhla hned po ní (ještě před „hotovo“), proto
      // nestačí s1.second: celý běh smí poslat jen jeden požadavek (výpis složky, nic k odeslání).
      check('fokus knihovny: opakovaný Enter a klik během synchronizace nespustí druhou synchronizaci',
        s1.second === false && s1.reqs === 1, JSON.stringify(s1));
      check('fokus knihovny: fokus přesunutý během synchronizace zůstane, kde ho uživatel nechal',
        s2.start.k === 'lib-sync' && s2.during.k === 'lib-sync' && !!s2.moved && s2.moved.k !== 'lib-sync' && s2.after.k === s2.moved.k && s2.after.fv, JSON.stringify(s2));

      // 2b. Píseň s fokusem smazaná synchronizací (D3): fokus na sousední, jednou oznámeno do #live.
      {
        const first = await g.evaluate('lyriconDebug.song().id');
        await g.click('#library .new-song');
        await g.click('.menu [role="menuitem"]:has-text("Prázdná")');
        await waitFor(g, `lyriconDebug.song().id !== ${JSON.stringify(first)}`);
        await g.evaluate(`lyriconDebug.act({ type: 'setTitle', t: 'Druhá v GitHubu' })`);
        await g.evaluate('lyriconDebug.flush()');
        const second = await g.evaluate('lyriconDebug.song().id');
        await g.click('#library .lib-sync');
        await waitFor(g, `!lyriconDebug.cloud().syncing && document.querySelectorAll('#library .song-open').length === 2`, 10000);
        await waitFor(g, `!lyriconDebug.cloud().syncing`, 10000);
        // Smaže se starší píseň (ne právě nahraná: výpis by byl stejný jako před jejím nahráním → 304).
        const path = [...fake.files(FULL).keys()].find((f) => f.includes(first));
        await g.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel('open:' + first))}); window.__old = el; el.focus(); window.__lives = []; new MutationObserver(() => { const t = document.getElementById('live').textContent; if (t) window.__lives.push(t); }).observe(document.getElementById('live'), { childList: true, characterData: true, subtree: true }); })()`);
        if (path) fake.del(FULL, path);
        await g.evaluate(`dispatchEvent(new Event('online'))`);
        await waitFor(g, `!window.__old.isConnected && !lyriconDebug.cloud().syncing`, 10000);
        await g.waitForTimeout(300);
        const r = { path: !!path, ...(await gat()), lives: await g.evaluate('window.__lives'), want: 'open:' + second };
        check('fokus knihovny (D3): píseň s fokusem smazaná synchronizací → fokus na sousední, jednou „Píseň „Píseň v GitHubu“ smazaná synchronizací.“ do #live',
          r.path && r.k === r.want && r.lives.filter((x) => x === 'Píseň „Píseň v GitHubu“ smazaná synchronizací.').length === 1, JSON.stringify(r));
      }
      const errs = errG.filter((e) => !/Failed to load resource: the server responded with a status of (304|404|409|422)/.test(e));
      check('fokus knihovny (GitHub): bez chyb konzole', errs.length === 0, errs.join(' | '));
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
// Výpočet kontrastu i pro jiné sekce (smoke 20: dialog Připojit AI přes http, tady je file://).
module.exports.CONTRAST_JS = CONTRAST_JS;
