// Smoke 24 – vzhled podle redesignu (krok 1: tokeny, světlý režim, rozvržení): kontrast nebezpečné položky
// nabídky (normál, hover, fokus) a potvrzovacího tlačítka, rámeček fokusu (barva, šířka, odsazení, kontrast
// vůči ploše), nic nepřetéká na 320/360/390 px s dlouhým názvem písně (Psaní, Oblíbené, Čtení, knihovna,
// panel), ovládání jen SVG ikonami (žádné emoji), iPad 760–1099 px: TXT a Klávesové zkratky v ⋯ Další akce,
// viewport-fit=cover. Jména a texty jsou vymyšlené.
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
      check(width + ' px: bez chyb konzole', errors.length === 0, errors.join(' | '));
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
