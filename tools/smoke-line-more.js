// Smoke 26 – ⋯ Možnosti řádku jen ve vybraném řádku (výkon plného překreslení).
// Telefon 390×844 a 320 px (dotyk), počítač 1440×900, světlý i tmavý režim: počet .more 0/1, místo 44 px
// drží každý řádek (výběr nezúží text ani neposune ⛓N), přesun ⋯ klepnutím i šipkou, Tab → ⋯ → Enter → Esc,
// Tab z ⋯ na číslo dalšího řádku, fokus z mizejícího ⋯ nepadá na body, smazání řádku, počítač bez ⋯,
// strom přístupnosti (jedno „Možnosti řádku“), kontrast ikony v tmavém režimu, překreslení 360 řádků,
// fokus z ⋯ při smazání řádku zvenku i Ctrl+Z, změna media query (700 ↔ 1000 px bez dotyku).
// Jen sekce 26: SMOKE_ONLY=26.
'use strict';

const LONG = 'Dlouhý řádek, který se na telefonu určitě zalomí do dvou řádků, protože je opravdu dlouhý';

/** Píseň s n řádky: 2. řádek dlouhý a ve dvou kombinacích (⛓2). Vrací pořadí řádků. */
async function setup(page, n) {
  await page.waitForSelector('.line .text');
  const lines = Array.from({ length: n }, (_, i) => (i === 1 ? LONG : 'řádek ' + (i + 1)));
  await page.focus('.line .text');
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, lines.join('\n'));
  await page.waitForTimeout(50);
  const ls = await page.evaluate('LC.model.lineOrder(lyriconDebug.song())');
  await page.evaluate(`(() => {
    lyriconDebug.act({ type: 'addCombo', lines: [${JSON.stringify(ls[1])}, ${JSON.stringify(ls[2])}] });
    lyriconDebug.act({ type: 'addCombo', lines: [${JSON.stringify(ls[1])}, ${JSON.stringify(ls[3])}] });
    document.activeElement.blur();
  })()`);
  return ls;
}

/** Text a ⛓ všech řádků vůči řádku (šířka a výška textu, poloha ⛓). */
const GEO = `[...document.querySelectorAll('#editor .line')].map((row) => {
  const r = row.getBoundingClientRect(); const t = row.querySelector('.text').getBoundingClientRect();
  const c = row.querySelector('.chain').getBoundingClientRect();
  return [t.width, t.height, r.height, c.width ? c.left - r.left : -1, c.width ? c.top - r.top : -1];
})`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeLineMore(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const sel = (lid) => `[data-line="${lid}"]`;
  const moreCount = (p) => p.evaluate(`document.querySelectorAll('.line .more').length`);
  const moreIn = (p) => p.evaluate(`(() => { const m = document.querySelectorAll('.line .more'); return m.length === 1 ? m[0].closest('.line').dataset.line : m.length; })()`);
  const active = (p) => p.evaluate(`(() => { const a = document.activeElement; const row = a && a.closest('.line');
    return { tag: a ? a.tagName : '', cls: a ? a.className : '', line: row ? row.dataset.line : null, label: a ? a.getAttribute('aria-label') : null }; })()`);

  for (const scheme of ['light', 'dark']) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme });
    const { page: p, errors } = await open(c, fileUrl);
    const ls = await setup(p, 40);
    // 3. rozložení: všechny řádky před a po výběru jiného řádku (390 a 320 px).
    for (const w of [390, 320]) {
      await p.setViewportSize({ width: w, height: 844 });
      await p.tap(`${sel(ls[5])} .text`);
      await p.evaluate('document.activeElement.blur()');
      const g0 = await p.evaluate(GEO);
      await p.evaluate(`document.querySelector('${sel(ls[1])} .text').scrollIntoView({ block: 'center' })`);
      await p.tap(`${sel(ls[1])} .text`);
      await waitFor(p, `document.querySelector('${sel(ls[1])}').classList.contains('selected')`);
      await p.evaluate('document.activeElement.blur()');
      const g1 = await p.evaluate(GEO);
      const diff = g0.map((r, i) => r.map((v, k) => Math.abs(v - g1[i][k])).reduce((a, b) => Math.max(a, b), 0)).reduce((a, b) => Math.max(a, b), 0);
      const wrapped = g1[1][1] > g1[0][1] * 1.5;
      check(`26: ${scheme} ${w} px: výběr jiného řádku nezmění šířku/výšku textu ani polohu ⛓N (dlouhý řádek zalomený, ⛓2)`,
        diff <= 0.5 && wrapped && g1[1][3] > 0, JSON.stringify({ diff, wrapped, chain: g1[1].slice(3), row1: g1[1] }));
    }
    await p.setViewportSize({ width: 390, height: 844 });
    // 2. klepnutí do 3. řádku: právě jedno ⋯, viditelné, 44×44, otevře panel 3. řádku.
    await p.evaluate(`document.querySelector('${sel(ls[2])} .text').scrollIntoView({ block: 'center' })`);
    await p.tap(`${sel(ls[2])} .text`);
    const m2 = await p.evaluate(`(() => { const m = [...document.querySelectorAll('.line .more')]; const r = m[0] && m[0].getBoundingClientRect();
      return { n: m.length, row: m[0] && m[0].closest('.line').dataset.line, sel: !!m[0] && m[0].closest('.line').classList.contains('selected'),
        w: r && r.width, h: r && r.height, vis: !!m[0] && getComputedStyle(m[0]).visibility === 'visible' && !!m[0].offsetParent,
        last: !!m[0] && m[0] === m[0].parentElement.lastElementChild, pad: getComputedStyle(m[0].closest('.line')).paddingRight }; })()`);
    check(`26: ${scheme} 390 px: klepnutí do 3. řádku → jediné ⋯ ve vybraném řádku, viditelné, ≥ 44×44, poslední v řádku`,
      m2.n === 1 && m2.row === ls[2] && m2.sel && m2.w >= 44 && m2.h >= 44 && m2.vis && m2.last && m2.pad === '0px', JSON.stringify(m2));
    await shot(p, `r1-vybrany-radek-390-${scheme}`);
    if (scheme === 'dark') {
      // 10. tmavý režim: kontrast ikony ⋯ proti --primary-tint ≥ 3:1.
      const col = await p.evaluate(`(() => { const m = document.querySelector('.line .more'); const ic = m.querySelector('svg') || m;
        return { fg: getComputedStyle(ic).color, bg: getComputedStyle(m.closest('.line')).backgroundColor }; })()`);
      const lum = (s) => { const [r, g, b] = s.match(/\d+(\.\d+)?/g).slice(0, 3).map((x) => { const v = Number(x) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const [hi, lo] = [lum(col.fg), lum(col.bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      check('26: tmavý 390 px: ikona ⋯ má kontrast ≥ 3:1 proti --primary-tint', ratio >= 3, JSON.stringify({ ...col, ratio: Math.round(ratio * 100) / 100 }));
    }
    await p.tap(`${sel(ls[2])} .more`);
    await p.waitForSelector('body.sheet-open');
    const panelLine = await p.evaluate('lyriconDebug.song().ui.s');
    check(`26: ${scheme} 390 px: klepnutí na ⋯ otevře spodní panel 3. řádku`, panelLine === ls[2], String(panelLine));
    await p.tap('#panel .sheet-close');
    await waitFor(p, `!document.body.classList.contains('sheet-open')`);
    // 4. přesun 3. → 10. klepnutím, pak šipkou dolů na konci řádku.
    await p.evaluate(`document.querySelector('${sel(ls[9])} .text').scrollIntoView({ block: 'center' })`);
    await p.tap(`${sel(ls[9])} .text`);
    const m4 = [await moreCount(p), await moreIn(p)];
    await p.keyboard.press('End');
    await p.keyboard.press('ArrowDown');
    const m4b = [await moreCount(p), await moreIn(p), (await active(p)).line];
    check(`26: ${scheme} 390 px: ⋯ se přesune 3. → 10. klepnutím a 10. → 11. šipkou (počet stále 1)`,
      m4[0] === 1 && m4[1] === ls[9] && m4b[0] === 1 && m4b[1] === ls[10] && m4b[2] === ls[10], JSON.stringify([m4, m4b]));
    // 5. klávesnice: text 5. řádku → Tab → ⋯ 5. řádku → Enter panel → Esc text 5. řádku; Tab z ⋯ na číslo 6. řádku.
    await p.evaluate(`document.querySelector('${sel(ls[4])} .text').focus()`);
    await p.keyboard.press('Tab');
    const a1 = await active(p);
    await p.keyboard.press('Enter');
    await p.waitForSelector('body.sheet-open');
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.body.classList.contains('sheet-open')`);
    const a2 = await active(p);
    await p.keyboard.press('Tab');
    await p.keyboard.press('Tab');
    const a3 = await active(p);
    check(`26: ${scheme} 390 px: Tab z textu 5. řádku na jeho ⋯, Enter otevře panel, Esc vrátí fokus na text 5. řádku, Tab z ⋯ na číslo 6. řádku`,
      a1.line === ls[4] && /\bmore\b/.test(a1.cls) && a1.label === 'Možnosti řádku' && a2.line === ls[4] && a2.tag === 'TEXTAREA' &&
      a3.line === ls[5] && /\bcount\b/.test(a3.cls), JSON.stringify([a1, a2, a3]));
    // 6. fokus na ⋯ 5. řádku, klepnutí do 8. řádku → fokus není na body; ⋯ odchází i při výběru bez klepnutí.
    await p.evaluate(`document.querySelector('${sel(ls[4])} .text').focus()`);
    await p.keyboard.press('Tab');
    await p.tap(`${sel(ls[7])} .text`);
    const a4 = await active(p);
    // Přesun ⋯ s fokusem (výběr přes stejné select jako onfocus textu, bez fokusu na text).
    await p.focus(`${sel(ls[7])} .more`);
    await p.evaluate(`document.querySelector('${sel(ls[8])} .text').dispatchEvent(new FocusEvent('focus'))`);
    const a5 = await active(p);
    check(`26: ${scheme} 390 px: když ⋯ s fokusem zmizí, fokus nespadne na body`,
      a4.tag === 'TEXTAREA' && a4.line === ls[7] && a5.tag !== 'BODY' && a5.line === ls[8] && (await moreIn(p)) === ls[8], JSON.stringify([a4, a5]));
    // Překreslení s fokusem na ⋯ fokus drží.
    await p.focus(`${sel(ls[8])} .more`);
    await p.evaluate(`lyriconDebug.act({ type: 'setText', variant: lyriconDebug.song().r[${JSON.stringify(ls[20])}].m, x: 'jinak' })`);
    const a6 = await active(p);
    check(`26: ${scheme} 390 px: plné překreslení nechá fokus na ⋯ vybraného řádku`, /\bmore\b/.test(a6.cls) && a6.line === ls[8], JSON.stringify(a6));
    // 9. strom přístupnosti: v řádcích jedno „Možnosti řádku“ bez čísla, u každého řádku „Možnosti řádku N: …“.
    const snap = await p.locator('#editor').ariaSnapshot();
    const plain = (snap.match(/button "Možnosti řádku"/g) || []).length;
    const numbered = (snap.match(/button "Možnosti řádku \d+: /g) || []).length;
    check(`26: ${scheme} 390 px: strom přístupnosti – jedno „Možnosti řádku“, u každého ze 40 řádků číslo v okraji`, plain === 1 && numbered === 40, JSON.stringify({ plain, numbered }));
    // 7. smazání vybraného řádku: Backspace v prázdném řádku a smazání zvenku (AI/synchronizace) s fokusem na ⋯.
    await p.evaluate(`document.querySelector('${sel(ls[12])} .text').focus()`);
    await p.keyboard.press('Control+a');
    await p.keyboard.press('Delete');
    await p.keyboard.press('Backspace');
    const dlg = await p.$('dialog[open] button:has-text("Smazat řádek")');
    if (dlg) await dlg.click();
    await waitFor(p, `!document.querySelector('${sel(ls[12])}')`);
    const m7 = [await moreCount(p), await moreIn(p), await p.evaluate('lyriconDebug.song().ui.s')];
    // Bez fokusu v editoru (fokus na textu jiného řádku by ho vybral).
    await p.evaluate('document.activeElement.blur()');
    await p.evaluate(`lyriconDebug.act({ type: 'deleteLine', line: ${JSON.stringify(m7[1])} })`);
    const m7b = await moreCount(p);
    // 1. žádný vybraný řádek (vybraný smazán): žádné ⋯, každý řádek drží místo 44 px.
    const n1 = await p.evaluate(`(() => { const s = lyriconDebug.song(); const rows = [...document.querySelectorAll('#editor .line')];
      return { ui: s.ui && s.ui.s && LC.util.has(s.r, s.ui.s) ? s.ui.s : null, sel: document.querySelectorAll('.line.selected').length, more: document.querySelectorAll('.line .more').length,
        spaces: rows.filter((r) => parseFloat(getComputedStyle(r).paddingRight) >= 44).length, rows: rows.length }; })()`);
    check(`26: ${scheme} 390 px: žádný vybraný řádek → žádné ⋯, každý řádek drží místo 44 px`,
      n1.ui === null && n1.sel === 0 && n1.more === 0 && n1.spaces === n1.rows, JSON.stringify(n1));
    check(`26: ${scheme} 390 px: smazání vybraného řádku – ⋯ jen u nově vybraného řádku nebo nikde, bez chyb konzole`,
      m7[0] === 1 && m7[1] === m7[2] && m7b <= 1 && errors.length === 0, JSON.stringify({ m7, m7b, errors }));
    // Smazání vybraného řádku zvenku (AI/synchronizace) s fokusem na ⋯: fokus na text řádku na stejné pozici, ne na body.
    const ls7 = await p.evaluate('LC.model.lineOrder(lyriconDebug.song())');
    await p.evaluate(`document.querySelector('${sel(ls7[10])} .text').focus()`);
    await p.focus(`${sel(ls7[10])} .more`);
    await p.evaluate(`lyriconDebug.act({ type: 'deleteLine', line: ${JSON.stringify(ls7[10])} })`);
    const a7 = await active(p);
    check(`26: ${scheme} 390 px: smazání vybraného řádku zvenku s fokusem na ⋯ – fokus na textu řádku na stejné pozici, ne na body`,
      a7.tag === 'TEXTAREA' && a7.line === ls7[11] && (await moreIn(p)) === ls7[11], JSON.stringify(a7));
    // Ctrl+Z vrací vložení vybraného řádku s fokusem na ⋯: Enter na konci řádku, text (jedním vložením), Tab na ⋯, 2× Ctrl+Z.
    const lsZ = await p.evaluate('LC.model.lineOrder(lyriconDebug.song())');
    await p.evaluate(`document.querySelector('${sel(lsZ[5])} .text').focus()`);
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('nový');
    const zNew = (await active(p)).line;
    await p.keyboard.press('Tab');
    const z0 = await active(p);
    await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+z');
    await waitFor(p, `!document.querySelector('${sel(zNew)}')`);
    const z1 = await active(p);
    check(`26: ${scheme} 390 px: 2× Ctrl+Z vrátí vložení vybraného řádku s fokusem na ⋯ – fokus na textu řádku, ne na body`,
      /\bmore\b/.test(z0.cls) && z0.line === zNew && zNew !== lsZ[5] && z1.tag === 'TEXTAREA' && !!z1.line && z1.line !== zNew, JSON.stringify({ zNew, z0, z1 }));
    // 11. plné překreslení 360 řádků vytvoří nejvýš jedno ⋯.
    const big = await setup(p, 360);
    await p.evaluate(`document.querySelector('${sel(big[2])} .text').scrollIntoView({ block: 'center' })`);
    await p.tap(`${sel(big[2])} .text`);
    const n11 = await p.evaluate(`[document.querySelectorAll('#editor .line').length, document.querySelectorAll('.line .more').length]`);
    check(`26: ${scheme} 390 px: píseň s ≥ 360 řádky má v DOM jediné ⋯`, n11[0] >= 360 && n11[1] === 1, JSON.stringify(n11));
    check(`26: ${scheme} telefon: bez chyb konzole`, errors.length === 0, errors.join(' | '));
    await c.close();
  }

  // 8. počítač 1440×900 s myší: žádné ⋯ v žádném stavu, klik do řádku i na číslo otevře pravý panel.
  {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const { page: p, errors } = await open(c, fileUrl);
    const ls = await setup(p, 40);
    const n0 = await moreCount(p);
    await p.click(`${sel(ls[2])} .text`);
    const n1 = await moreCount(p);
    const panel1 = await p.evaluate(`[lyriconDebug.song().ui.s, document.querySelectorAll('#panel .variant').length]`);
    await p.click(`${sel(ls[6])} .count`);
    const n2 = await moreCount(p);
    const panel2 = await p.evaluate(`[lyriconDebug.song().ui.s, document.querySelectorAll('#panel .variant').length, getComputedStyle(document.querySelector('.line')).paddingRight]`);
    check('26: počítač 1440 px: žádné ⋯ bez výběru, po kliku do řádku ani po kliku na číslo; panel ukáže vybraný řádek; bez místa pro ⋯',
      n0 === 0 && n1 === 0 && n2 === 0 && panel1[0] === ls[2] && panel1[1] >= 1 && panel2[0] === ls[6] && panel2[1] >= 1 && panel2[2] === '0px',
      JSON.stringify({ n0, n1, n2, panel1, panel2 }));
    check('26: počítač: bez chyb konzole', errors.length === 0, errors.join(' | '));
    await c.close();
  }

  // 12. změna media query s fokusem na ⋯: bez dotyku 700 px (⋯ je) → 1000 px (⋯ není, fokus na textu) → 700 px.
  {
    const c = await browser.newContext({ viewport: { width: 700, height: 900 } });
    const { page: p, errors } = await open(c, fileUrl);
    const ls = await setup(p, 10);
    await p.click(`${sel(ls[3])} .text`);
    await p.keyboard.press('Tab');
    const q0 = [await moreCount(p), await active(p)];
    await p.setViewportSize({ width: 1000, height: 900 });
    await waitFor(p, `document.querySelectorAll('.line .more').length === 0`);
    const q1 = [await moreCount(p), await active(p)];
    await p.setViewportSize({ width: 700, height: 900 });
    await waitFor(p, `document.querySelectorAll('.line .more').length === 1`);
    const q2 = [await moreCount(p), await moreIn(p)];
    check('26: bez dotyku 700 → 1000 → 700 px s fokusem na ⋯: ⋯ zmizí a fokus přejde na text řádku, pak se ⋯ vrátí',
      q0[0] === 1 && /\bmore\b/.test(q0[1].cls) && q0[1].line === ls[3] && q1[0] === 0 && q1[1].tag === 'TEXTAREA' && q1[1].line === ls[3] &&
      q2[0] === 1 && q2[1] === ls[3] && errors.length === 0, JSON.stringify({ q0, q1, q2, errors }));
    // Fokus z ⋯ odešel klikem do prázdna (media query pořád platí): pozdější změna šířky ho nevrací, zůstane na body.
    await p.click(`${sel(ls[3])} .text`);
    await p.keyboard.press('Tab');
    const e0 = await active(p);
    // Prázdné místo: bod, pod kterým není nic, co bere fokus, ani řádek editoru.
    const blank = await p.evaluate(`(() => { for (let y = 890; y > 0; y -= 10) for (let x = 5; x < 700; x += 15) { const e = document.elementFromPoint(x, y);
      if (e && !e.closest('button, a, input, textarea, select, summary, label, [tabindex], [contenteditable], .line')) return [x, y]; } return null; })()`);
    if (blank) await p.mouse.click(blank[0], blank[1]);
    const e1 = await active(p);
    await p.setViewportSize({ width: 1000, height: 900 });
    await waitFor(p, `document.querySelectorAll('.line .more').length === 0`);
    await p.waitForTimeout(100);
    const e2 = await active(p);
    check('26: bez dotyku 700 px, fokus z ⋯ klikem do prázdna, hned 1000 px: fokus zůstane na body',
      /\bmore\b/.test(e0.cls) && e1.tag === 'BODY' && e2.tag === 'BODY' && errors.length === 0, JSON.stringify({ blank, e0, e1, e2, errors }));
    await c.close();
  }
};
