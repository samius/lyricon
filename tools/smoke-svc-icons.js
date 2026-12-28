// Smoke 30 (část): loga služeb úložiště (UX ikon úložišť kap. 5, body 1–6; bod 7 hlídá test/webfiles.test.js).
// Volá ho tools/smoke-drive.js se svým serverem a falešným Googlem/GitHubem:
//  - nepřipojeno 1280 světlý, tmavý, vysoký kontrast: G na Přihlásit přes Google (obrázek načtený, 20 × 20,
//    skrytý pro čtečky), GitHub mark na Přihlásit přes GitHub (20 × 20, černý / bílý / barva textu tlačítka;
//    na hlavním tlačítku bílý / černý / barva textu),
//    loga 16 × 16 v nadpisech, texty a přístupná jména beze změny, žádná chyba CSP;
//  - připojený Disk a GitHub: logo služby 16 × 16 v patičce knihovny a v nadpisu, v hlavičce žádné logo;
//  - telefon 390: Přihlásit přes Google i přes GitHub na jednom řádku; 320: ikona 20 px svisle na středu.
'use strict';

/**
 * @param {any} t pomocníci ze smoke.js (check, open, shot, waitFor)
 * @param {{ driveContext: (o?: any) => Promise<any>, openDialog: (pg: any, tap?: boolean) => Promise<void>, idle: (pg: any) => Promise<void>,
 *   origin: string, seeds: { drive: string, github: string }, errorsOf: (e: string[]) => string[] }} d pomocníci ze smoke-drive.js
 */
module.exports = async function smokeSvcIcons(t, d) {
  const { check, open, shot, waitFor } = t;
  const { driveContext, openDialog, idle, origin, seeds, errorsOf } = d;
  const allErrors = [];

  /** Ikony v dialogu a patičce: rozměry, atributy, barva GitHubu, texty. */
  const measure = (pg) => pg.evaluate(`(() => {
    const d = document.querySelector('dialog.storage-dialog[open]');
    const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; };
    const icoIn = (el) => el && el.querySelector('.svc-ico');
    const g = d.querySelector('button.gd-login'), gh = d.querySelector('button.gh-login');
    const gi = icoIn(g), ghi = icoIn(gh);
    const heads = [...d.querySelectorAll('h3')].map((x) => { const i = icoIn(x); return { text: x.textContent, ico: i ? i.getAttribute('class') : '', box: box(i), hidden: i ? i.getAttribute('aria-hidden') : null }; });
    return {
      g: g && { text: g.textContent, label: g.getAttribute('aria-label'), tag: gi && gi.tagName, cls: gi && gi.getAttribute('class'), alt: gi && gi.getAttribute('alt'), hidden: gi && gi.getAttribute('aria-hidden'),
        loaded: !!gi && gi.complete && gi.naturalWidth > 0, src: gi && gi.getAttribute('src'), box: box(gi), first: !!gi && g.firstElementChild === gi },
      gh: gh && { text: gh.textContent, label: gh.getAttribute('aria-label'), tag: ghi && ghi.tagName, cls: ghi && ghi.getAttribute('class'), hidden: ghi && ghi.getAttribute('aria-hidden'), focusable: ghi && ghi.getAttribute('focusable'),
        title: !!ghi && !!ghi.querySelector('title'), box: box(ghi), fill: ghi && getComputedStyle(ghi).fill, color: getComputedStyle(gh).color, first: !!ghi && gh.firstElementChild === ghi },
      heads,
      foot: (() => { const t = document.querySelector('#library .lib-storage-title'); const i = icoIn(t); return t && { text: t.textContent, ico: i ? i.getAttribute('class') : '', box: box(i), hidden: i ? i.getAttribute('aria-hidden') : null }; })(),
      header: document.querySelectorAll('header .svc-ico, .top .svc-ico, #cloud .svc-ico').length,
    };
  })()`);
  const near = (b, w, h) => !!b && Math.abs(b.w - w) <= 0.5 && Math.abs(b.h - h) <= 0.5;

  // ---------- nepřipojeno: světlý, tmavý, vysoký kontrast ----------
  for (const mode of ['light', 'dark', 'forced']) {
    const ctx = await driveContext({ viewport: { width: 1280, height: 900 }, colorScheme: mode === 'dark' ? 'dark' : 'light', ...(mode === 'forced' ? { forcedColors: 'active' } : {}) });
    const { page: p, errors } = await open(ctx, origin + '/');
    await openDialog(p);
    await waitFor(p, `(() => { const i = document.querySelector('button.gd-login img.svc-g'); return !!i && i.complete; })()`, 5000);
    const m = await measure(p);
    const tag = mode === 'light' ? 'světlý' : mode === 'dark' ? 'tmavý' : 'vysoký kontrast';
    check(`ikony ${tag}: Přihlásit přes Google má G (img, alt "", aria-hidden, načtené z ./icons/brand, 20 × 20, první v tlačítku)`,
      !!m.g && m.g.tag === 'IMG' && /\bsvc-g\b/.test(m.g.cls || '') && m.g.alt === '' && m.g.hidden === 'true' && m.g.loaded && m.g.src === './icons/brand/google-g.png' && near(m.g.box, 20, 20) && m.g.first, JSON.stringify(m.g));
    const fill = mode === 'light' ? 'rgb(0, 0, 0)' : mode === 'dark' ? 'rgb(255, 255, 255)' : m.gh && m.gh.color;
    check(`ikony ${tag}: Přihlásit přes GitHub má GitHub mark (svg aria-hidden, focusable=false, bez title, 20 × 20, fill ${mode === 'forced' ? '= barva textu tlačítka' : fill})`,
      !!m.gh && m.gh.tag === 'svg' && /\bsvc-gh\b/.test(m.gh.cls || '') && m.gh.hidden === 'true' && m.gh.focusable === 'false' && !m.gh.title && Math.abs(m.gh.box.w - 20) <= 0.5 && m.gh.box.h >= 19.5 && m.gh.box.h <= 20.5 && m.gh.fill === fill && m.gh.first,
      JSON.stringify(m.gh));
    // Hlavní (modré) tlačítko s markem: Přihlásit přes GitHub je hlavní, když Google Disk není nastavený (a Připojit GitHub
    // bez přihlášení přes GitHub). Tady je vedle Googlu vedlejší, proto se mu třída primary přidá jen na dobu měření.
    const prim = await p.evaluate(`(() => { const b = document.querySelector('dialog.storage-dialog[open] button.gh-login'); if (!b) return null;
      const had = b.classList.contains('primary'); b.classList.add('primary'); const i = b.querySelector('.svc-gh');
      const r = { fill: i && getComputedStyle(i).fill, color: getComputedStyle(b).color, bg: getComputedStyle(b).backgroundColor };
      if (${JSON.stringify(mode === 'forced')}) { b.style.forcedColorAdjust = 'none'; b.style.color = 'rgb(1, 2, 3)'; r.probe = i && getComputedStyle(i).fill; b.style.removeProperty('color'); b.style.removeProperty('forced-color-adjust'); }
      if (!had) b.classList.remove('primary'); return r; })()`);
    const pfill = mode === 'light' ? 'rgb(255, 255, 255)' : mode === 'dark' ? 'rgb(0, 0, 0)' : prim && prim.color;
    check(`ikony ${tag}: GitHub mark na hlavním tlačítku ${mode === 'light' ? 'bílý' : mode === 'dark' ? 'černý' : '= barva textu tlačítka'}`,
      !!prim && prim.fill === pfill && (mode !== 'forced' || prim.probe === 'rgb(1, 2, 3)'), JSON.stringify(prim));
    const hd = m.heads.filter((x) => x.text === 'Uložit na Google Disk' || x.text === 'Uložit do GitHubu');
    check(`ikony ${tag}: nadpisy „Uložit na Google Disk“ (logo Disku) a „Uložit do GitHubu“ (GitHub) s ikonou 16 × 16, skrytou, text beze změny`,
      hd.length === 2 && /svc-drive/.test(hd[0].ico) && /svc-gh/.test(hd[1].ico) && hd.every((x) => near(x.box, 16, 16) || (/svc-gh/.test(x.ico) && Math.abs(x.box.w - 16) <= 0.5 && x.box.h >= 15.5)) && hd.every((x) => x.hidden === 'true'),
      JSON.stringify(m.heads));
    if (mode === 'light') {
      check('ikony: texty tlačítek beze změny (ikona nepřidá text)', m.g.text === 'Přihlásit přes Google' && m.gh.text === 'Přihlásit přes GitHub', JSON.stringify([m.g.text, m.gh.text]));
      check('ikony: aria-label tlačítek beze změny', m.g.label === 'Přihlásit přes Google – přejde na stránku Googlu' && m.gh.label === 'Přihlásit přes GitHub – přejde na stránku GitHubu', JSON.stringify([m.g.label, m.gh.label]));
      const named = await Promise.all([p.getByRole('button', { name: 'Přihlásit přes Google – přejde na stránku Googlu', exact: true }).count(), p.getByRole('button', { name: 'Přihlásit přes GitHub – přejde na stránku GitHubu', exact: true }).count()]);
      check('ikony: přístupné jméno tlačítek je dál jejich aria-label', named[0] === 1 && named[1] === 1, JSON.stringify(named));
      check('ikony: nepřipojená patička knihovny bez loga služby', !!m.foot && m.foot.ico === '' && m.foot.text === 'Úložiště a záloha', JSON.stringify(m.foot));
    }
    await shot(p, `ikony-1280-${mode === 'light' ? 'svetly' : mode === 'dark' ? 'tmavy' : 'kontrast'}-nepripojeno`);
    if (mode === 'forced') {
      // Systémová barva tlačítka je tu černá jako výchozí fill, proto zkouška: jiná barva textu tlačítka = jiná barva marku.
      const probe = await p.evaluate(`(() => { const b = document.querySelector('button.gh-login'); b.style.forcedColorAdjust = 'none'; b.style.color = 'rgb(1, 2, 3)';
        const f = getComputedStyle(b.querySelector('.svc-gh')).fill; b.style.removeProperty('color'); b.style.removeProperty('forced-color-adjust'); return f; })()`);
      check('ikony vysoký kontrast: GitHub mark bere barvu textu tlačítka (currentColor)', probe === 'rgb(1, 2, 3)', probe);
    }
    const csp = errors.filter((e) => /Content Security Policy|Refused to/i.test(e));
    check(`ikony ${tag}: žádné hlášení CSP v konzoli`, csp.length === 0, csp.join(' | '));
    allErrors.push(...errorsOf(errors));
    await ctx.close();
  }

  // ---------- připojeno: Disk a GitHub ----------
  for (const [svc, seed] of /** @type {const} */ ([['drive', seeds.drive], ['github', seeds.github]])) {
    for (const scheme of ['light', 'dark']) {
      const ctx = await driveContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme });
      await ctx.addInitScript(`if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); ${seed} }`);
      const { page: p, errors } = await open(ctx, origin + '/');
      await idle(p).catch(() => {});
      await waitFor(p, `!!document.querySelector('#library .lib-storage-title .svc-ico')`, 8000);
      const name = svc === 'drive' ? 'Google Disk' : 'GitHub';
      await openDialog(p);
      await waitFor(p, `[...document.querySelectorAll('dialog.storage-dialog[open] h3')].some((x) => x.textContent === ${JSON.stringify(name)})`, 8000);
      const m = await measure(p);
      const cls = svc === 'drive' ? 'svc-drive' : 'svc-gh';
      const tag = scheme === 'light' ? 'světlý' : 'tmavý';
      const footBox = m.foot && m.foot.box;
      check(`ikony připojeno ${name} (${tag}): patička knihovny „${name} · …“ s logem 16 × 16 před názvem`,
        !!m.foot && m.foot.text.startsWith(name + ' · ') && m.foot.ico.includes(cls) && m.foot.hidden === 'true' && !!footBox && Math.abs(footBox.w - 16) <= 0.5 && footBox.h >= 15.5 && footBox.h <= 16.5, JSON.stringify(m.foot));
      const head = m.heads.find((x) => x.text === name);
      check(`ikony připojeno ${name} (${tag}): nadpis „${name}“ s logem 16 × 16, v hlavičce žádné logo`,
        !!head && head.ico.includes(cls) && !!head.box && Math.abs(head.box.w - 16) <= 0.5 && m.header === 0, JSON.stringify({ head, header: m.header }));
      if (svc === 'github') {
        const fill = await p.evaluate(`getComputedStyle(document.querySelector('#library .lib-storage-title .svc-gh')).fill`);
        check(`ikony připojeno GitHub (${tag}): mark v patičce ${scheme === 'light' ? 'černý' : 'bílý'}`, fill === (scheme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)'), fill);
      }
      await shot(p, `ikony-1280-${scheme === 'light' ? 'svetly' : 'tmavy'}-${svc}`);
      allErrors.push(...errorsOf(errors));
      await ctx.close();
    }
  }

  // ---------- telefon 390 a 320 ----------
  for (const w of [390, 320]) {
    const ctx = await driveContext({ viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, origin + '/');
    await openDialog(p, true);
    await waitFor(p, `(() => { const i = document.querySelector('button.gd-login img.svc-g'); return !!i && i.complete; })()`, 5000);
    const r = await p.evaluate(`(() => {
      const one = (sel) => { const b = document.querySelector(sel); const i = b.querySelector('.svc-ico'); const s = b.querySelector('span');
        const rb = b.getBoundingClientRect(), ri = i.getBoundingClientRect(), rs = s.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(s).lineHeight) || 20;
        return { h: Math.round(rb.height), lines: Math.round(rs.height / lh), ico: Math.round(ri.width * 10) / 10, mid: Math.round(Math.abs((ri.top + ri.bottom) / 2 - (rb.top + rb.bottom) / 2) * 10) / 10, inside: ri.left >= rb.left && ri.right <= rb.right }; };
      return { g: one('button.gd-login'), gh: one('button.gh-login') };
    })()`);
    if (w === 390) {
      check('ikony telefon 390: Přihlásit přes Google i přes GitHub na jednom řádku (výška ≤ 44 px)', r.g.h <= 44 && r.g.lines === 1 && r.gh.h <= 44 && r.gh.lines === 1, JSON.stringify(r));
    }
    check(`ikony telefon ${w}: ikona 20 px, nezmenšená, svisle na středu tlačítka`, r.g.ico === 20 && r.gh.ico === 20 && r.g.mid <= 1 && r.gh.mid <= 1 && r.g.inside && r.gh.inside, JSON.stringify(r));
    await shot(p, `ikony-${w}-nepripojeno`);
    allErrors.push(...errorsOf(errors));
    await ctx.close();
  }
  check('ikony: bez chyb konzole', allErrors.length === 0, allErrors.join(' | '));
};
