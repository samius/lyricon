// Smoke 24 – vzhled podle redesignu (krok 1: tokeny, světlý režim, rozvržení): kontrast nebezpečné položky
// nabídky (normál, hover, fokus) a potvrzovacího tlačítka, rámeček fokusu (barva, šířka, odsazení, kontrast
// vůči ploše), nic nepřetéká na 320/360/390 px s dlouhým názvem písně (Psaní, Oblíbené, Čtení, knihovna,
// panel), ovládání jen SVG ikonami (žádné emoji), iPad 760–1099 px: TXT a Klávesové zkratky v ⋯ Další akce,
// viewport-fit=cover; kolo 2: názvy kombinací v kartě varianty se zalamují (nic se neořízne), čipy na iPadu
// s dotykem v jednom řádku, ⌄ hned za názvem části, nadpis panelu, Lyricon, Připojit GitHub na telefonu,
// ⛓ bez paddingu na telefonu, aria-label Sdílet při ukládání. Jména a texty jsou vymyšlené.
// Jen sekce 24: SMOKE_ONLY=24.
'use strict';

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
    return {
      /** Text prvku proti jeho pozadí. */
      text: (el) => { const b = bg(el); const f = over(parse(getComputedStyle(el).color), b); return { ratio: Math.round(ratio(f, b) * 100) / 100, fg: getComputedStyle(el).color, bg: 'rgb(' + b.slice(0, 3).map(Math.round).join(', ') + ')' }; },
      /** Rámeček fokusu (leží vedle prvku, odsazení) proti ploše rodiče. */
      outline: (el) => { const b = bg(el.parentElement); const f = parse(getComputedStyle(el).outlineColor); return Math.round(ratio(f, b) * 100) / 100; },
    };
  })();`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeDesign(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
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
      check('Esc zavře potvrzení a část zůstane', !(await p.$('dialog.confirm-dialog[open]')) && (await p.evaluate(`lyriconDebug.song().p.length`)) === 2);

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
      // Pole: stejný rámeček, odsazení 2 (dřív 0).
      await p.focus('#title');
      const field = await p.evaluate(`(() => { const cs = getComputedStyle(document.activeElement); return cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor + ' ' + cs.outlineOffset; })()`);
      check('fokus v poli názvu: 3 px #a5761a, odsazení 2 px', field === 'solid 3px rgb(165, 118, 26) 2px', field);
      // Lepící hlavička fokus nezakryje (scroll-padding-top ≥ výška hlavičky).
      const pad = await p.evaluate(`[parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop), document.querySelector('.top').getBoundingClientRect().height]`);
      check('scroll-padding-top ≥ výška hlavičky + 8', pad[0] >= pad[1] + 8 - 1, JSON.stringify(pad));
      // Kolo 2: Lyricon velkým L (D5), ⌄ hned za názvem části (D8), nadpis panelu „· Sloka 1“ regular tlumeně (D6).
      check('štítek značky „Lyricon“ s velkým L', (await p.textContent('.brand')) === 'Lyricon', await p.textContent('.brand'));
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
      check('nadpis panelu: „Řádek 2“ tučně, „ · Sloka 1“ regular --text-muted (#555c7c)', ph.text === 'Řádek 2 · Sloka 1' && Number(ph.w) >= 600 && ph.subW === '400' && ph.subC === 'rgb(85, 92, 124)', JSON.stringify(ph));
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
      check('1440: tokeny kola 2 (--border #7d84a1, --primary-tint-hover #dce0f4)', await p.evaluate(`(() => { const s = getComputedStyle(document.documentElement); return s.getPropertyValue('--border').trim() === '#7d84a1' && s.getPropertyValue('--primary-tint-hover').trim() === '#dce0f4'; })()`));
      // Sdílet během ukládání: přístupný název = viditelný popisek „Ukládám…“, pak zpět „Sdílet“ (review kroku 1).
      await p.evaluate(`(() => { const e = LC.codec.encode; let go; const gate = new Promise((r) => (go = r)); window.__go = () => { LC.codec.encode = e; go(); }; LC.codec.encode = async (...a) => { await gate; return e(...a); }; lyriconDebug.act({ type: 'setTitle', t: 'Ranní tramvaj!' }); })()`);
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
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
