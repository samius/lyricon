// Smoke 29 – důraz a počet slabik, krok C (UX přízvuků kap. 3–7, 14; UX nápovědy kap. 8).
// Počítač 1280 a telefon 390 (dotyk), světlý i tmavý režim: přepínač Zobrazit důraz v panelu Píseň (klik i Alt+Shift+P),
// podtržení mimo editovaný řádek, tučné v editovaném řádku hned při psaní (ANo, Ano, +a, Eva), Přepnout
// důraz Alt+P (jeden krok Zpět) i pásem slabik na telefonu, počet slabik u řádku i u každé varianty
// (ukázka s pevným textem: 9 / 7, bez podbarvení; nastavení písně `sy` v odkazu, ne v localStorage), ruční oprava počtu, nápověda z editoru (? a Alt+N) i z telefonu
// (RYTMUS v listu Řádek, sekce Důraz v listu Píseň), Esc, tip jen jednou, kontrast textu nápovědy, nabídka TXT, Čtení.
// Jen sekce 29: SMOKE_ONLY=29.
'use strict';
const { decode } = require('./png-palette.js');

/** Kontrast dvou barev rgb(…) podle WCAG. */
const CONTRAST = `((fg, bg) => {
  const lum = (c) => { const m = c.match(/[\\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const a = lum(fg); const b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
})`;

/** Pozadí prvku: první neprůhledné pozadí směrem k předkům. */
const BG = `((el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (c && !/rgba\\(.*, 0\\)$/.test(c) && c !== 'transparent') return c; } return getComputedStyle(document.body).backgroundColor; })`;

/**
 * Pevný text pro kontroly důrazu a počtu slabik (dřívější ukázka, volné dílo): řádek = [první znění, ...varianty],
 * verzálky jádra = důraz. Používané znění řádků 1–8 je první varianta.
 */
const STRESS_LINES = [
  ['Kde DOmov můj,', 'Kde DOmov mám,'],
  ['kde DOmov můj?', 'to nevím sám.', 'Nepovím vám.', 'Snad někde tam.', 'to dobře znám.'],
  ['Voda hučí po lučinách,', 'Tam za vodou, za lučinou,', 'vybaven jsa mapou starou,', 'Sbalím batoh se svačinou,', 'Kdybych věděl, kde se skrývá,'],
  ['bory šumí po skalinách,', 'sbalím batoh se svačinou,', 'vydám se tam přímou čarou.', 'vydám se tam za rodinou.', 'sotva bych se tázal zpěvem.'],
  ['V sadě skví se jara květ,', 'Vidím známý hlohu květ,', 'Takových míst máme dost,', 'Kde však mám své bydliště,'],
  ['zemský ráj to na pohled!', 'tudy už jsem jednou šel!', 'jsem na místě, odkud jsem vyšel!', 'chtělo by to přesnější popis.', 'zjistím zítra na poště.'],
  ['A to je ta krásná země,', 'A tu cosi svitlo ve mně,'],
  ['země česká, domov můj!', 'Vždyť je to můj vlastní dům!'],
  ['ZEmě česká, DOmov můj!'],
];
/** Kombinace k pevnému textu ({ číslo řádku: index varianty }): list Řádek je s nimi dost dlouhý na posunutí. */
const STRESS_COMBOS = [
  { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 },
  { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1 },
  { 3: 2, 4: 2 },
  { 3: 0, 4: 0, 5: 2, 6: 3 },
  { 1: 1, 2: 1, 3: 3, 4: 3 },
  { 1: 1, 2: 1, 3: 4, 4: 4 },
  { 1: 1, 2: 4, 5: 3, 6: 4 },
];

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeStress(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const lines = (p) => p.evaluate('LC.model.lineOrder(lyriconDebug.song())');
  const row = (lid) => `#editor [data-line="${lid}"]`;
  /** Text vrstvy a vyznačené úseky. */
  const layer = (p, lid) => p.evaluate(`(() => { const l = document.querySelector('${row(lid)} .stress-layer');
    return l ? { text: l.textContent, u: [...l.querySelectorAll('.stress-u')].map((e) => e.textContent), b: [...l.querySelectorAll('.stress-b')].map((e) => e.textContent),
      spell: l.previousElementSibling.spellcheck } : null; })()`);
  const mainX = (p, lid) => p.evaluate(`(() => { const s = lyriconDebug.song(); return s.a[s.r[${JSON.stringify(lid)}].m].x; })()`);
  /** Panel Píseň tlačítkem Píseň v hlavičce (když ho panel už neukazuje). */
  const songPanel = async (p) => {
    if ((await p.getAttribute('#song-btn', 'aria-expanded')) !== 'true') await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel [data-focus="stress-on"]')`);
  };
  /**
   * Ukázka (píseň s důrazem a počtem slabik), pak její sloka nahrazená pevným textem STRESS_LINES (kontroly
   * níž počítají s jeho důrazy a počty slabik). Hlavní znění řádků 1–8 = první varianta.
   */
  const openDemo = async (p) => {
    await p.waitForSelector('#library .demo-song', { state: 'attached' });
    await p.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(p, `document.querySelector('#title').value === 'Marešův Blues' && document.querySelectorAll('#editor .line').length === 9`);
    await p.evaluate(`(() => {
      const D = lyriconDebug;
      const lines = ${JSON.stringify(STRESS_LINES)};
      const old = D.song().p.map((x) => x.i);
      D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka', lines: lines.map((l) => l[0]) }] });
      for (const pid of old) D.act({ type: 'deletePart', part: pid });
      const lids = D.song().p[0].r;
      const vids = lids.map((lid) => [D.song().r[lid].m]);
      lines.forEach((l, i) => l.slice(1).forEach((x, j) => {
        const v = D.act({ type: 'addVariant', line: lids[i], x }).created[0];
        vids[i].push(v);
        if (j === 0) D.act({ type: 'setMain', line: lids[i], variant: v });
      }));
      for (const c of ${JSON.stringify(STRESS_COMBOS)}) {
        const m = {};
        for (const [line, v] of Object.entries(c)) m[lids[Number(line) - 1]] = vids[Number(line) - 1][v];
        D.act({ type: 'addCombo', m });
      }
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    })()`);
    await waitFor(p, `document.querySelectorAll('#editor .line').length === 9 && document.querySelectorAll('#editor .line.multi').length === 8`);
  };

  // ---------- počítač 1280 ----------
  for (const scheme of ['light', 'dark']) {
    const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: scheme });
    const { page: p, errors } = await open(c, fileUrl);
    await openDemo(p);
    const ls = await lines(p);
    const head = await p.evaluate(`({ song: !!document.querySelector('#song-btn').offsetParent, old: document.querySelectorAll('#stress-view, #stress-help, #chords, #song-note').length })`);
    check(`29: ${scheme} 1280: ukázka má důraz → v hlavičce tlačítko Píseň, Zobrazit důraz ani ? v hlavičce nejsou`, head.song && head.old === 0, JSON.stringify(head));
    check(`29: ${scheme} 1280: ukázka má počet slabik zapnutý v písni (sy), v localStorage žádný seznam písní s počtem`,
      await p.evaluate(`lyriconDebug.song().sy === 1 && !!document.querySelector('#editor .line .syl') && !Object.keys(localStorage).some((k) => /syllables/.test(k))`));
    const tip = await p.evaluate(`(() => { const n = document.querySelector('#notice'); return { kind: n.dataset.kind, hidden: n.classList.contains('hidden'), text: n.textContent }; })()`);
    check(`29: ${scheme} 1280: tip při prvním setkání s důrazem (lišta, Jak to funguje)`, tip.kind === 'stress-tip' && !tip.hidden && /Jak to funguje/.test(tip.text), JSON.stringify(tip));
    await shot(p, `p29-editor-1280-${scheme}`);
    await p.click('#notice .close');
    await p.reload();
    await waitFor(p, `document.querySelectorAll('#editor .line').length === 9`);
    check(`29: ${scheme} 1280: tip po zavření a obnovení stránky už není`, await p.evaluate(`document.querySelector('#notice').dataset.kind !== 'stress-tip'`));

    // Počet slabik u řádku a v kartách variant (UX 14 bod 12): jen čísla, nic podbarvené.
    const syl6 = await p.evaluate(`document.querySelector('${row(ls[5])} .syl').textContent`);
    await p.click(`${row(ls[5])} .text`);
    await waitFor(p, `document.querySelectorAll('#panel .vsyl').length === 5`);
    const cards = await p.evaluate(`[...document.querySelectorAll('#panel .variant')].map((v) => { const s = v.querySelector('.vsyl');
      return [v.querySelector('textarea').value, s.textContent, getComputedStyle(s).backgroundColor, s.className]; })`);
    const want = { 'zemský ráj to na pohled!': '7 slabik', 'tudy už jsem jednou šel!': '7 slabik', 'jsem na místě, odkud jsem vyšel!': '9 slabik', 'chtělo by to přesnější popis.': '9 slabik', 'zjistím zítra na poště.': '7 slabik' };
    const noCompare = !(await p.evaluate(`/[+−-]\\d/.test(document.querySelector('#panel .variants').textContent)`));
    check(`29: ${scheme} 1280: sloupec u řádku 6 = 7, karty 9 / 7 jen jako text, bez podbarvení a „+2“`,
      syl6 === '7' && cards.length === 5 && cards.every(([x, n, bg, cls]) => want[x] === n && /rgba\(0, 0, 0, 0\)|transparent/.test(bg) && cls === 'vsyl') && noCompare, JSON.stringify({ syl6, cards }));
    // Ruční oprava počtu: Upravit počet → + → Hotovo = ✎8; Vrátit automatický → 7.
    await p.click('#panel .syl-edit');
    await p.click('#panel .syl-plus');
    await p.click('#panel .syl-done');
    const manual = await p.evaluate(`(() => { const s = lyriconDebug.song(); const v = s.a[s.r[${JSON.stringify(ls[5])}].m];
      return { sy: v.sy, col: document.querySelector('${row(ls[5])} .syl').textContent, pen: !!document.querySelector('${row(ls[5])} .syl svg'), card: document.querySelector('#panel .variant.main .vsyl').textContent.trim() }; })()`);
    check(`29: ${scheme} 1280: ruční oprava počtu 7 → 8 (✎8 u řádku, ✎ 8 slabik v kartě, uloženo v sy)`,
      manual.sy && manual.sy[0] === 8 && manual.col === '8' && manual.pen && manual.card === '8 slabik', JSON.stringify(manual));
    await p.click('#panel .syl-edit');
    await p.click('#panel .syl-auto-back');
    check(`29: ${scheme} 1280: Vrátit automatický → 7 bez ✎`, await p.evaluate(`document.querySelector('${row(ls[5])} .syl').textContent === '7' && !document.querySelector('${row(ls[5])} .syl svg')`));

    // Vrstva: mimo editaci malým a podtržené, v editaci 1:1 a tučně.
    await p.evaluate('document.activeElement.blur()');
    const off = await layer(p, ls[0]);
    check(`29: ${scheme} 1280: mimo editaci „Kde DOmov mám,“ → „Kde domov mám,“ s podtrženým „do“, bez kontroly pravopisu`,
      off && off.text === 'Kde domov mám,' && off.u.join('|') === 'do' && off.b.length === 0 && off.spell === false, JSON.stringify(off));
    await p.click(`${row(ls[0])} .text`);
    const on = await layer(p, ls[0]);
    check(`29: ${scheme} 1280: editovaný řádek = zápis 1:1, „DO“ tučně (text-stroke), kontrola pravopisu zapnutá`,
      on && on.text === 'Kde DOmov mám,' && on.b.join('|') === 'DO' && on.u.length === 0 && on.spell === true &&
      (await p.evaluate(`getComputedStyle(document.querySelector('${row(ls[0])} .stress-b')).webkitTextStrokeWidth !== '0px'`)), JSON.stringify(on));
    // Tučné písmo nemění šířky znaků: poslední znak vrstvy končí stejně jako bez tučného.
    const drift = await p.evaluate(`(() => { const l = document.querySelector('${row(ls[0])} .stress-layer'); const r = document.createRange();
      const last = l.lastChild; r.setStart(last, last.textContent.length - 1); r.setEnd(last, last.textContent.length); const a = r.getBoundingClientRect().right;
      l.querySelectorAll('.stress-b').forEach((e) => e.classList.remove('stress-b')); const b = r.getBoundingClientRect().right; return Math.abs(a - b); })()`);
    check(`29: ${scheme} 1280: falešné tučné neposouvá text (≤ 0,5 px)`, drift <= 0.5, String(drift));
    await shot(p, `p29-duraz-1280-${scheme}`);

    // Vysoký kontrast (forced-colors): pole s průhledným textem, vrstva čitelná, podtržení i tučné zůstanou – žádné zdvojení textu.
    await p.emulateMedia({ forcedColors: 'active' });
    await p.click(`${row(ls[5])} .text`);
    await waitFor(p, `document.querySelectorAll('#panel .variant .stress-layer').length === 5`);
    const fc = await p.evaluate(`(() => { const C = ${CONTRAST}; const B = ${BG};
      const wraps = [...document.querySelectorAll('#editor .line .stress-wrap, #panel .variant .stress-wrap')];
      const bad = wraps.map((w) => { const ta = w.querySelector('textarea'); const l = w.querySelector('.stress-layer'); const cs = getComputedStyle(ta);
        const transparent = cs.color.replace(/ /g, '').endsWith(',0)') || cs.color === 'transparent';
        const hidden = !l || getComputedStyle(l).display === 'none' || getComputedStyle(l).visibility === 'hidden';
        const ok = (transparent && !hidden && C(getComputedStyle(l).color, B(l)) >= 4.5) || (hidden && C(cs.color, B(ta)) >= 4.5);
        return ok ? null : { v: ta.value, color: cs.color, hidden }; }).filter(Boolean);
      const u = document.querySelector('#editor .stress-layer .stress-u'); const b = document.querySelector('${row(ls[5])} .stress-layer .stress-b, #panel .variant .stress-layer .stress-b');
      return { on: matchMedia('(forced-colors: active)').matches, n: wraps.length, bad, u: !!u && /underline/.test(getComputedStyle(u).textDecorationLine),
        b: !b || getComputedStyle(b).webkitTextStrokeWidth !== '0px' }; })()`);
    check(`29: ${scheme} 1280: forced-colors – pole řádků i karet variant průhledné, vrstva čitelná (≥ 4,5), podtržení a tučné vidět, bez zdvojení`,
      fc.on && fc.n >= 14 && fc.bad.length === 0 && fc.u && fc.b, JSON.stringify(fc));
    await shot(p, `p29-forced-colors-1280-${scheme}`);
    // Vrstva je tu pod polem: klik doprostřed písmene nevybraného řádku dá kurzor přesně před něj (pozice z vrstvy).
    const at = await p.evaluate(`(() => { const l = document.querySelector('${row(ls[1])} .stress-layer'); const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT);
      let n = w.nextNode(); let k = 5; while (n && k >= n.textContent.length) { k -= n.textContent.length; n = w.nextNode(); }
      const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); return { x: b.left + b.width * 0.3, y: b.top + b.height / 2, t: l.textContent }; })()`);
    await p.mouse.click(at.x, at.y);
    const caret = await p.evaluate(`({ s: document.activeElement.selectionStart, v: document.activeElement.value })`);
    check(`29: ${scheme} 1280: forced-colors – klik do nevybraného řádku s důrazem dá kurzor podle vrstvy`, caret.s === 5 && caret.v === at.t, JSON.stringify({ at, caret }));
    // Výběr v poli s důrazem: plocha Highlight, vybraný text HighlightText (ne text vrstvy v CanvasText na Highlight).
    await p.click(`${row(ls[0])} .text`);
    const sys = await p.evaluate(`(() => { const e = document.createElement('span'); e.style.forcedColorAdjust = 'none'; document.body.append(e);
      const c = (v) => { e.style.color = v; return getComputedStyle(e).color.match(/\\d+/g).slice(0, 3).map(Number); };
      const r = { hl: c('Highlight'), ht: c('HighlightText'), ct: c('CanvasText'), cv: c('Canvas') }; e.remove();
      const ta = document.activeElement; ta.setSelectionRange(0, ta.value.length); const b = ta.getBoundingClientRect();
      r.box = { x: b.x + 2, y: b.y + 2, width: Math.min(b.width, 160) - 4, height: b.height - 4 }; r.tag = ta.className; return r; })()`);
    const png = decode(await p.screenshot({ clip: sys.box }));
    const near = (px, c) => Math.abs(px[0] - c[0]) + Math.abs(px[1] - c[1]) + Math.abs(px[2] - c[2]) <= 30;
    // Chromium kreslí plochu výběru s krytím 0,8 → Highlight smíchaný s Canvas.
    const hlMix = sys.hl.map((v, i) => Math.round(v * 0.8 + sys.cv[i] * 0.2));
    const sel = { hl: 0, ht: 0, ct: 0, n: png.w * png.h };
    for (let i = 0; i < png.rgba.length; i += 4) {
      const px = [png.rgba[i], png.rgba[i + 1], png.rgba[i + 2]];
      if (near(px, sys.hl) || near(px, hlMix)) sel.hl++; else if (near(px, sys.ht)) sel.ht++; else if (near(px, sys.ct)) sel.ct++;
    }
    check(`29: ${scheme} 1280: forced-colors – výběr v poli s důrazem: plocha Highlight, text HighlightText, žádný text CanvasText`,
      sel.hl > sel.n * 0.5 && sel.ht > 20 && sel.ct === 0, JSON.stringify({ sys, sel }));
    await shot(p, `p29-forced-colors-vyber-1280-${scheme}`);
    await p.click(`${row(ls[5])} .text`);
    await waitFor(p, `document.querySelectorAll('#panel .variant .stress-layer').length === 5`);
    await p.emulateMedia({ forcedColors: 'none' });

    // Nápověda z posunutého panelu Řádek začíná nahoře (nadpis s fokusem vidět), zavření vrátí posunutí.
    await p.setViewportSize({ width: 1280, height: 560 });
    await p.evaluate(`document.querySelector('#panel .help-link').scrollIntoView({ block: 'end' })`);
    const st0 = await p.evaluate(`document.querySelector('#panel').scrollTop`);
    await p.click('#panel .help-link');
    await waitFor(p, `!!document.querySelector('#panel .help-body')`);
    const hv = await p.evaluate(`(() => { const r = document.querySelector('#help-title').getBoundingClientRect(); const pr = document.querySelector('#panel').getBoundingClientRect();
      return { st: document.querySelector('#panel').scrollTop, top: r.top, bottom: r.bottom, ptop: pr.top, focus: document.activeElement.id }; })()`);
    check(`29: ${scheme} 1280: ? Nápověda z posunutého panelu Řádek → panel nahoře, nadpis s fokusem ve viewportu`,
      st0 > 100 && hv.st === 0 && hv.top >= hv.ptop && hv.bottom <= 560 && hv.focus === 'help-title', JSON.stringify({ st0, hv }));
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('#panel .help-body')`);
    const st1 = await p.evaluate(`document.querySelector('#panel').scrollTop`);
    check(`29: ${scheme} 1280: zavření nápovědy vrátí panel Řádek na původní posunutí`, Math.abs(st1 - st0) <= 1, JSON.stringify({ st0, st1 }));
    await p.setViewportSize({ width: 1280, height: 900 });

    // Zobrazit důraz: přepínač v panelu Píseň i Alt+Shift+P, fokus zůstane v řádku.
    const viewPref = () => p.evaluate(`localStorage.getItem('lyricon:stress-view')`);
    await songPanel(p);
    await waitFor(p, `!!document.querySelector('#panel [data-focus="stress-view"]')`);
    check(`29: ${scheme} 1280: panel Píseň → Důraz: Zobrazit důraz zapnuto, Přepnout důraz na slabice`,
      await p.evaluate(`document.querySelector('#panel [data-focus="stress-view"]').checked && document.querySelector('#panel [data-focus="stress-view"]').getAttribute('aria-keyshortcuts') === 'Alt+Shift+P' && !!document.querySelector('#panel .sp-plain')`));
    await p.click('#panel [data-focus="stress-view"]');
    const hidden = { pref: await viewPref(), sw: await p.evaluate(`document.querySelector('#panel [data-focus="stress-view"]').checked`), focus: await p.evaluate(`document.activeElement.dataset.focus`), l1: await layer(p, ls[8]) };
    check(`29: ${scheme} 1280: Zobrazit důraz vypnuto (jeden klik v panelu) → mimo editaci čistý text bez podtržení, fokus na přepínači`,
      hidden.pref === '0' && !hidden.sw && hidden.focus === 'stress-view' && hidden.l1.text === 'Země česká, domov můj!' && hidden.l1.u.length === 0, JSON.stringify(hidden));
    await p.keyboard.press('Alt+Shift+P');
    await waitFor(p, `document.querySelector('#live').textContent === 'Důraz se zobrazuje.'`);
    check(`29: ${scheme} 1280: Alt+Shift+P překreslí přepínač v otevřeném panelu Píseň`, await p.evaluate(`document.querySelector('#panel [data-focus="stress-view"]').checked`));
    await p.keyboard.press('Alt+Shift+P');
    await waitFor(p, `document.querySelector('#live').textContent === 'Důraz je skrytý.'`);
    await p.click(`${row(ls[0])} .text`);
    await p.keyboard.press('Alt+Shift+P');
    await waitFor(p, `document.querySelector('#live').textContent === 'Důraz se zobrazuje.'`);
    const back = { pref: await viewPref(), focus: await p.evaluate(`document.activeElement.dataset.focus`), l: await layer(p, ls[0]) };
    check(`29: ${scheme} 1280: Alt+Shift+P zapne zobrazení, fokus zůstane v řádku, tučné zpět, #live oznámí`,
      back.pref === '1' && back.focus === 'line:' + ls[0] && back.l.b.join('|') === 'DO', JSON.stringify(back));
    check(`29: ${scheme} 1280: Zobrazit důraz přežije obnovení stránky (toto zařízení), do písně se nezapíše`,
      await p.evaluate(`localStorage.getItem('lyricon:stress-view') === '1' && !('stressView' in lyriconDebug.song())`));

    // Nápověda z panelu Píseň (? Nápověda u Důrazu), Esc vrátí fokus na odkaz; Alt+N při psaní nechá fokus v řádku.
    await songPanel(p);
    await p.click('#panel [data-focus="help-link:stress"]');
    const h1 = await p.evaluate(`({ help: !!document.querySelector('#panel .help-body'), focus: document.activeElement.id, title: document.querySelector('#help-title').textContent,
      tables: document.querySelectorAll('#panel .help-table').length, ins: [...document.querySelectorAll('#panel .help-table ins.stress-u')].length })`);
    check(`29: ${scheme} 1280: Píseň → Důraz → ? Nápověda otevře nápovědu v panelu, fokus na nadpisu, 4 tabulky s podtržením`,
      h1.help && h1.focus === 'help-title' && h1.title === 'Důraz a slabiky' && h1.tables === 4 && h1.ins >= 6, JSON.stringify(h1));
    const contrast = await p.evaluate(`(() => { const C = ${CONTRAST}; const B = ${BG}; const els = [...document.querySelectorAll('#panel .help-body p, #panel .help-body li, #panel .help-table td, #panel .help-table th, #panel .help-h')];
      return Math.min(...els.map((e) => C(getComputedStyle(e).color, B(e)))); })()`);
    check(`29: ${scheme} 1280: text nápovědy čitelný (kontrast ≥ 4,5)`, contrast >= 4.5, String(contrast));
    await shot(p, `p29-napoveda-1280-${scheme}`);
    await p.keyboard.press('Escape');
    const esc = await p.evaluate(`({ help: !!document.querySelector('#panel .help-body'), focus: document.activeElement.dataset.focus })`);
    check(`29: ${scheme} 1280: Esc v nápovědě ji zavře a vrátí fokus na odkaz Nápověda v panelu Píseň`, !esc.help && esc.focus === 'help-link:stress', JSON.stringify(esc));
    await p.click('#panel [data-focus="help-link:stress"]');
    await p.click(`${row(ls[3])} .text`);
    check(`29: ${scheme} 1280: klik do jiného řádku nápovědu nezavře`, await p.evaluate(`!!document.querySelector('#panel .help-body')`));
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('#panel .help-body')`);
    await p.click(`${row(ls[0])} .text`);
    await p.keyboard.press('Alt+N');
    const altN = await p.evaluate(`({ help: !!document.querySelector('#panel .help-body'), focus: document.activeElement.dataset.focus })`);
    await p.keyboard.press('Alt+N');
    const altN2 = await p.evaluate(`({ help: !!document.querySelector('#panel .help-body'), focus: document.activeElement.dataset.focus })`);
    check(`29: ${scheme} 1280: Alt+N při psaní otevře a zavře nápovědu, fokus zůstane v řádku`,
      altN.help && altN.focus === 'line:' + ls[0] && !altN2.help && altN2.focus === 'line:' + ls[0], JSON.stringify({ altN, altN2 }));

    // TXT v písni s důrazem: nabídka Čistý text / Se značkami důrazu.
    await p.click('#txt');
    const menu = await p.evaluate(`[...document.querySelectorAll('.menu [role="menuitem"]')].map((b) => b.textContent)`);
    await p.keyboard.press('Escape');
    check(`29: ${scheme} 1280: Stáhnout TXT nabídne Čistý text / Se značkami důrazu`, menu.join('|') === 'Čistý text|Se značkami důrazu', JSON.stringify(menu));

    if (scheme === 'light') {
      // Psaní v nové písni: zapnutí důrazu v panelu Píseň, tučné hned při psaní.
      await p.click('.new-song');
      await p.click('.menu button:has-text("Prázdná")');
      await waitFor(p, `lyriconDebug.song().t !== 'Marešův Blues' && document.querySelectorAll('#editor .line').length === 1`);
      await songPanel(p);
      check('29: nová píseň: panel Píseň – Důrazné slabiky a Počet slabik vypnuté, Zobrazit důraz není, ? Nápověda u Důrazu',
        await p.evaluate(`!document.querySelector('[data-focus="stress-view"]') && !document.querySelector('[data-focus="stress-on"]').checked && !document.querySelector('[data-focus="syl-on"]').checked && !!document.querySelector('#panel [data-focus="help-link:stress"]')`));
      await p.click('#panel [data-focus="stress-on"]');
      await p.click('#panel [data-focus="syl-on"]');
      await waitFor(p, `lyriconDebug.song().st === 1 && !!document.querySelector('#editor .line .syl')`);
      // Počet slabik u řádků je nastavení písně: v písni (sy), v odkazu, ne v localStorage zařízení.
      const sylPref = await p.evaluate(`(async () => { await lyriconDebug.flush(); const d = await LC.codec.decode(location.href);
        return { song: lyriconDebug.song().sy, link: d.song.sy, href: location.href, keys: Object.keys(localStorage).filter((k) => /syllables/.test(k)) }; })()`);
      check('29: přepínač Počet slabik u řádků zapíše sy do písně i odkazu, lyricon:syllables nevzniká',
        sylPref.song === 1 && sylPref.link === 1 && sylPref.keys.length === 0, JSON.stringify({ ...sylPref, href: undefined }));
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: p2, errors: e2 } = await open(c2, sylPref.href);
      await waitFor(p2, `document.querySelectorAll('#editor .line').length === 1`);
      check('29: odkaz v čistém prohlížeči (bez localStorage) otevře píseň s počtem slabik u řádků',
        (await p2.evaluate(`lyriconDebug.song().sy === 1 && !!document.querySelector('#editor .line .syl')`)) && e2.length === 0, e2.join('\n'));
      await c2.close();
      const nl = (await lines(p))[0];
      await p.click(`${row(nl)} .text`);
      await p.keyboard.type('AN');
      const b1 = await layer(p, nl);
      await p.keyboard.type('o');
      const b2 = await layer(p, nl);
      await p.keyboard.press('Backspace');
      await p.keyboard.press('Backspace');
      await p.keyboard.type('no');
      const b3 = await layer(p, nl);
      await p.keyboard.press('Control+a');
      await p.keyboard.type('+a');
      const b4 = await layer(p, nl);
      await p.keyboard.press('Control+a');
      await p.keyboard.type('Eva');
      const b5 = await layer(p, nl);
      check('29: psaní: „AN“ → slabika AN tučně hned, „ANo“ A tučně, „Ano“ bez tučného, „+a“ → a tučně, „Eva“ bez tučného',
        b1.b.join('|') === 'AN' && b2.b.join('|') === 'A' && b3.text === 'Ano' && b3.b.length === 0 && b4.text === '+a' && b4.b.join('|') === 'a' && b5.b.length === 0,
        JSON.stringify([b1, b2, b3, b4, b5]));
      const sylNew = await p.evaluate(`document.querySelector('${row(nl)} .syl').textContent`);
      check('29: počet slabik se přepočítá při psaní (Eva = 2)', sylNew === '2', sylNew);
      // Alt+P: kurzor ve slově → verzálky, výběr přes víc slabik, jeden krok Zpět.
      await p.keyboard.press('Control+a');
      await p.keyboard.type('praha spí');
      await p.keyboard.press('Home');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Alt+P');
      await waitFor(p, `document.activeElement && document.activeElement.value === 'PRAha spí'`);
      await waitFor(p, `document.querySelector('#live').textContent !== ''`);
      const ap = { x: await mainX(p, nl), live: await p.evaluate(`document.querySelector('#live').textContent`), sel: await p.evaluate('document.activeElement.selectionStart') };
      check('29: Alt+P na „praha“ → „PRAha spí“, kurzor na místě, #live oznámí důraz', ap.x === 'PRAha spí' && ap.sel === 1 && /Důraz na slabice pra ve slově praha/.test(ap.live), JSON.stringify(ap));
      await p.keyboard.press('Control+z');
      check('29: Alt+P = jeden krok Zpět', (await mainX(p, nl)) === 'praha spí');
      await p.keyboard.press('Control+a');
      await p.keyboard.press('Alt+P');
      await waitFor(p, `document.activeElement && document.activeElement.value !== 'praha spí'`);
      check('29: Alt+P s výběrem celého řádku → důraz na všech 3 slabikách', (await mainX(p, nl)) === 'PRAHA SPÍ', await mainX(p, nl));
      await p.keyboard.press('Control+z');
      // Vypnutí důrazu se značkami → dialog Nechat / Odstranit; Odstranit = čistý text, Ctrl+Z vrátí.
      await p.keyboard.press('End');
      await p.keyboard.press('Alt+P');
      await waitFor(p, `document.activeElement && document.activeElement.value === 'praha SPÍ'`);
      await songPanel(p);
      await p.click('#panel [data-focus="stress-on"]');
      await p.waitForSelector('dialog.stress-dialog');
      await p.click('dialog.stress-dialog button.primary');
      await waitFor(p, `lyriconDebug.song().st !== 1`);
      check('29: vypnutí důrazu s Odstranit → text bez značek, přepínač Zobrazit důraz zmizí', (await mainX(p, nl)) === 'praha spí' &&
        (await p.evaluate(`!document.querySelector('[data-focus="stress-view"]') && !document.querySelector('#editor .stress-layer')`)));
      await p.click('#editor .line .text');
      await p.keyboard.press('Alt+P');
      check('29: Alt+P v písni s vypnutým důrazem → lišta „důrazné slabiky vypnuté“ se Zapnout, text beze změny',
        /důrazné slabiky vypnuté/.test(await p.textContent('#toast')) && (await mainX(p, nl)) === 'praha spí');
      await p.keyboard.press('Control+z');
      check('29: Ctrl+Z vrátí značky i zapnutý důraz', (await mainX(p, nl)) === 'praha SPÍ' && (await p.evaluate('lyriconDebug.song().st')) === 1);
      // Čtení: podtržení, se Zobrazit důraz vypnutým čistý text.
      await p.click('.views button[data-view="r"]');
      const rd = await p.evaluate(`[...document.querySelectorAll('.reader-part p')].map((e) => [e.textContent, [...e.querySelectorAll('.stress-u')].map((u) => u.textContent).join('|')])`);
      check('29: Čtení: „praha spí“ s podtrženým „spí“, bez značek', rd.length === 1 && rd[0][0] === 'praha spí' && rd[0][1] === 'spí', JSON.stringify(rd));
      await p.keyboard.press('Alt+Shift+P');
      check('29: Čtení se Zobrazit důraz vypnutým: bez podtržení', await p.evaluate(`!document.querySelector('.reader-part .stress-u') && document.querySelector('.reader-part p').textContent === 'praha spí'`));
      await p.keyboard.press('Alt+Shift+P');
    }
    check(`29: ${scheme} 1280: bez chyb v konzoli`, errors.length === 0, errors.join('\n'));
    await c.close();
  }

  // ---------- telefon 390 ----------
  for (const scheme of ['light', 'dark']) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
    const { page: p, errors } = await open(c, fileUrl);
    await openDemo(p);
    const ls = await lines(p);
    const head = await p.evaluate(`({ song: !!document.querySelector('#song-btn').offsetParent, old: document.querySelectorAll('#stress-view, #stress-help').length })`);
    check(`29: ${scheme} 390: v hlavičce tlačítko Píseň, Zobrazit důraz ani ? v hlavičce nejsou`, head.song && head.old === 0, JSON.stringify(head));
    await shot(p, `p29-editor-390-${scheme}`);
    // Tip → Jak to funguje otevře nápovědu ve spodním listu a tip už nikdy.
    await p.tap('#notice button:has-text("Jak to funguje")');
    await waitFor(p, `document.body.classList.contains('sheet-open') && !!document.querySelector('#panel .help-body')`);
    const contrast = await p.evaluate(`(() => { const C = ${CONTRAST}; const B = ${BG}; const els = [...document.querySelectorAll('#panel .help-body p, #panel .help-body li, #panel .help-table td, #panel .help-table th')];
      return Math.min(...els.map((e) => C(getComputedStyle(e).color, B(e)))); })()`);
    const overflow = await p.evaluate(`document.querySelector('#panel').scrollWidth <= document.querySelector('#panel').clientWidth + 1`);
    check(`29: ${scheme} 390: Jak to funguje → nápověda ve spodním listu, čitelná (≥ 4,5), bez vodorovného posunu, tip pryč`,
      contrast >= 4.5 && overflow && (await p.evaluate(`localStorage.getItem('lyricon:stress-tip') === '1' && document.querySelector('#notice').dataset.kind !== 'stress-tip'`)), String(contrast));
    await shot(p, `p29-napoveda-390-${scheme}`);
    // Zavřít nápovědu = zpět na to, co bylo v listu předtím (vybraný řádek ukázky); pak zavřít i ten.
    await p.tap('#panel .sheet-close');
    await waitFor(p, `!document.querySelector('#panel .help-body')`);
    if (await p.evaluate(`document.body.classList.contains('sheet-open')`)) await p.tap('#panel .sheet-close');
    await waitFor(p, `!document.body.classList.contains('sheet-open')`);
    // Pás slabik v listu Řádek: ťuknutí přepne důraz.
    await p.evaluate(`document.querySelector('${row(ls[0])} .text').scrollIntoView({ block: 'center' })`);
    await p.tap(`${row(ls[0])} .text`);
    await p.tap(`${row(ls[0])} .more`);
    await waitFor(p, `document.body.classList.contains('sheet-open') && document.querySelectorAll('#panel .band-syl').length === 4`);
    const band = await p.evaluate(`[...document.querySelectorAll('#panel .band-syl')].map((b) => { const r = b.getBoundingClientRect(); return [b.textContent, b.getAttribute('aria-pressed'), Math.round(r.width), Math.round(r.height)]; })`);
    check(`29: ${scheme} 390: pás slabik „Kde | do mov | mám,“, „do“ stisknuté, segmenty ≥ 44×44`,
      band.map((b) => b[0]).join('|') === 'Kde|do|mov|mám,' && band[1][1] === 'true' && band.every((b) => b[2] >= 44 && b[3] >= 44), JSON.stringify(band));
    await p.evaluate(`document.querySelector('#panel .band-syl').scrollIntoView({ block: 'center' })`);
    await shot(p, `p29-pas-slabik-390-${scheme}`);
    await p.tap('#panel .band-syl >> nth=3');
    await waitFor(p, `lyriconDebug.song().a[lyriconDebug.song().r[${JSON.stringify(ls[0])}].m].x === 'Kde DOmov MÁM,'`);
    const after = await p.evaluate(`[...document.querySelectorAll('#panel .band-syl')].map((b) => b.getAttribute('aria-pressed')).join('|')`);
    check(`29: ${scheme} 390: ťuknutí na „mám“ → „Kde DOmov MÁM,“, pás ukazuje stisknuté`, after === 'false|true|false|true', after);
    await p.tap('#panel .band-syl >> nth=0');
    await waitFor(p, `lyriconDebug.song().a[lyriconDebug.song().r[${JSON.stringify(ls[0])}].m].x === '+Kde DOmov MÁM,'`);
    check(`29: ${scheme} 390: ťuknutí na „Kde“ (velké první písmeno) → „+Kde“`, true);
    // RYTMUS → ? Nápověda v listu Řádek (posunutém dolů): nápověda začíná nahoře, Zavřít vrátí list Řádek i jeho posunutí.
    await p.evaluate(`document.querySelector('#panel .help-link').scrollIntoView({ block: 'end' })`);
    const st0 = await p.evaluate(`document.querySelector('#panel').scrollTop`);
    await p.tap('#panel .help-link');
    await waitFor(p, `!!document.querySelector('#panel .help-body')`);
    const hv = await p.evaluate(`(() => { const r = document.querySelector('#help-title').getBoundingClientRect(); const c = document.querySelector('#panel .sheet-close').getBoundingClientRect();
      return { st: document.querySelector('#panel').scrollTop, top: r.top, bottom: r.bottom, ctop: c.top, cbottom: c.bottom, h: innerHeight, focus: document.activeElement.id }; })()`);
    check(`29: ${scheme} 390: ? Nápověda z posunutého listu Řádek → nadpis s fokusem a Zavřít ve viewportu`,
      st0 > 0 && hv.st === 0 && hv.top >= 0 && hv.bottom <= hv.h && hv.ctop >= 0 && hv.cbottom <= hv.h && hv.focus === 'help-title', JSON.stringify({ st0, hv }));
    await shot(p, `p29-napoveda-z-posunuteho-listu-390-${scheme}`);
    await p.tap('#panel .sheet-close');
    await waitFor(p, `!document.querySelector('#panel .help-body')`);
    const st1 = await p.evaluate(`document.querySelector('#panel').scrollTop`);
    check(`29: ${scheme} 390: ⋯ → RYTMUS → ? Nápověda otevře nápovědu, Zavřít vrátí list Řádek i jeho posunutí`,
      await p.evaluate(`document.body.classList.contains('sheet-open') && /^Řádek/.test(document.querySelector('#panel h2').textContent)`) && Math.abs(st1 - st0) <= 1, JSON.stringify({ st0, st1 }));
    await p.tap('#panel .sheet-close');
    // Píseň → Důraz → ? Nápověda; Esc zavře.
    await p.tap('#song-btn');
    await waitFor(p, `document.body.classList.contains('sheet-open') && !!document.querySelector('#panel [data-focus="help-link:stress"]')`);
    await p.tap('#panel [data-focus="help-link:stress"]');
    await waitFor(p, `!!document.querySelector('#panel .help-body')`);
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('#panel .help-body')`);
    check(`29: ${scheme} 390: Píseň → Důraz → ? Nápověda, Esc zavře a vrátí list Píseň`,
      await p.evaluate(`document.body.classList.contains('sheet-open') && document.querySelector('#panel h2').textContent === 'Píseň'`));
    check(`29: ${scheme} 390: bez chyb v konzoli`, errors.length === 0, errors.join('\n'));
    await c.close();
  }
};
