// Smoke 38 – vlastnosti písně pod tlačítkem Píseň. Kontroly: v hlavičce tlačítko s textem „Píseň“ místo
// ♪ / A̲ / ? / 💬; první akord bez klávesové zkratky myší na 1280 (klik doprostřed „Praha“ → Píseň →
// Zapsat akord → am + Enter) i dotykem na 390 (Píseň → Zapsat akord → list Řádek, 1. slabika → G + Enter);
// pořadí sekcí Akordy / Důraz / Slabiky / Vzkaz; transpozice: odznak, Zapsat akord zakázané s Vrátit tóninu;
// přepínače jedním klikem i Alt+Shift+K / Alt+Shift+P v otevřeném panelu; Přepnout důraz na slabice;
// fokus (nadpis Píseň, druhý klik / Esc → řádek, Zavřít na telefonu → tlačítko, nápověda → odkaz);
// vzkaz = tečka u tlačítka, editor se sám neotevře; jednorázový tip k akordům (text podle ukazatele,
// po × ani po prvním akordu už ne, tip k důrazu má přednost); prázdná píseň; Čtení; 320 / 390 / 1280
// světlý i tmavý, 1280 forced-colors. Jen sekce 38: SMOKE_ONLY=38.
'use strict';

const LINES = ['Když Praha spí a Eva jde', 'domů přes most, kde lampy blikají do tmy', 'ticho je tu všude', '', 'kde lampy svítí'];

/** Nahradí otevřenou píseň testovací (bez akordů, bez důrazu). @param {any} page */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate((lines) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    if (D.song().n) D.act({ type: 'setSongNote', n: '' });
    if (D.song().st) D.act({ type: 'setStressMode', on: false });
    if (D.song().sy) D.act({ type: 'setSyllableMode', on: false });
    D.act({ type: 'setTitle', t: 'Noční město' });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return D.song().p[0].r;
  }, LINES);
}

/** Akordy řádku jako „pozice:akord“. @param {any} page @param {string} lid */
const chordsOf = (page, lid) => page.evaluate((lid) => {
  const s = /** @type {any} */ (globalThis).lyriconDebug.song();
  return (s.a[s.r[lid].m].k || []).map((/** @type {any} */ c) => c[0] + ':' + c[1]).join(' ');
}, lid);

/** @param {any} page */
const focusKey = (page) => page.evaluate(() => /** @type {HTMLElement | null} */ (document.activeElement)?.dataset.focus || document.activeElement?.id || '');

/** @param {any} page */
const notice = (page) => page.evaluate(() => {
  const n = /** @type {HTMLElement} */ (document.getElementById('notice'));
  return { kind: n.dataset.kind || '', hidden: n.classList.contains('hidden'), text: n.textContent || '' };
});

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeSongPanel(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const lineSel = (/** @type {string} */ lid) => `#editor [data-line="${lid}"] .text`;

  for (const scheme of ['light', 'dark']) {
    // ---------- počítač 1280, myš ----------
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });
      const { page: p, errors } = await open(ctx, fileUrl);
      const ids = await setup(p);
      const [l1, l2, l3] = ids;
      await waitFor(p, `document.getElementById('notice').dataset.kind === 'chord-tip'`);
      const tip = await notice(p);
      check(`38: ${scheme} 1280: čistý profil → tip k akordům pro myš s akcí Jak na akordy`,
        !tip.hidden && tip.text.startsWith('Akordy píšeš nad slova: klikni do řádku a stiskni Alt+K, nebo klikni na Píseň v liště nahoře.') && /Jak na akordy/.test(tip.text), JSON.stringify(tip));
      const head = await p.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.getElementById('song-btn'));
        const r = b.getBoundingClientRect();
        const redo = /** @type {HTMLElement} */ (document.getElementById('redo'));
        return {
          text: b.textContent, vis: !!b.offsetParent, after: redo.nextElementSibling === b, title: b.title, exp: b.getAttribute('aria-expanded'), controls: b.getAttribute('aria-controls'),
          old: document.querySelectorAll('#chords, #stress-view, #stress-help, #song-note').length, h: Math.round(r.height),
        };
      });
      check(`38: ${scheme} 1280: v hlavičce tlačítko s textem „Píseň“ za ↶ ↷, #chords / #stress-view / #stress-help / #song-note v DOM nejsou`,
        head.text === 'Píseň' && head.vis && head.after && head.title === 'Píseň: akordy, důraz, slabiky, vzkaz' && head.controls === 'panel' && head.old === 0, JSON.stringify(head));

      // 1. Klik doprostřed „Praha“ → Píseň → Zapsat akord → am + Enter (bez zkratky).
      const at = await p.evaluate((sel) => {
        const ta = /** @type {HTMLTextAreaElement} */ (document.querySelector(sel));
        const cs = getComputedStyle(ta);
        const ctx2 = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        ctx2.font = cs.font;
        const r = ta.getBoundingClientRect();
        return { x: r.left + parseFloat(cs.paddingLeft) + ctx2.measureText('Když Pra').width, y: r.top + r.height / 2 };
      }, lineSel(l1));
      await p.mouse.click(at.x, at.y);
      const caret = await p.evaluate(() => /** @type {HTMLTextAreaElement} */ (document.activeElement).selectionStart);
      await p.click('#song-btn');
      await waitFor(p, `!!document.querySelector('#panel .sp-write')`);
      const opened = await p.evaluate(() => ({
        exp: document.getElementById('song-btn')?.getAttribute('aria-expanded'), on: document.getElementById('song-btn')?.classList.contains('on'),
        focus: document.activeElement?.id, heads: [...document.querySelectorAll('#panel .sp-sec h3')].map((e) => e.textContent),
        secs: [...document.querySelectorAll('#panel section.sp-sec')].every((s) => { const id = s.getAttribute('aria-labelledby'); return !!id && !!document.getElementById(id); }),
        empty: document.querySelector('#panel .sp-empty')?.textContent, rows: document.querySelectorAll('#panel .cp-step, #panel .cp-capo').length,
        rhythm: [...document.querySelectorAll('#panel h3')].some((e) => /rytmus/i.test(e.textContent || '')),
        key: document.querySelector('#panel .sp-write')?.getAttribute('aria-keyshortcuts'),
      }));
      check(`38: ${scheme} 1280: Píseň otevře panel Píseň (aria-expanded, .on, fokus na nadpisu), sekce Akordy / Důraz / Slabiky / Vzkaz k písni, RYTMUS v panelu Píseň není`,
        opened.exp === 'true' && opened.on && opened.focus === 'song-title' && opened.heads.join('|') === 'Akordy|Důraz|Slabiky|Vzkaz k písni' && opened.secs && !opened.rhythm, JSON.stringify(opened));
      check(`38: ${scheme} 1280: píseň bez akordů: v sekci Akordy jen Zapsat akord (Alt+K) a věta pod ním`,
        opened.empty === 'V písni zatím nejsou akordy. Píšou se nad slova.' && opened.rows === 0 && opened.key === 'Alt+K', JSON.stringify(opened));
      await shot(p, `sp01-panel-bez-akordu-1280-${scheme}`);
      await p.click('#panel .sp-write');
      await waitFor(p, `!!document.querySelector('.chord-ed')`);
      const ed = await p.evaluate(() => ({ cap: document.querySelector('.chord-ed .ce-cap')?.textContent, focus: document.activeElement?.className, panel: document.querySelector('#panel h2')?.textContent }));
      check(`38: ${scheme} 1280: Zapsat akord → bublina nad „Praha“ (kurzor ${caret}), panel ukazuje Řádek`, ed.cap === 'Akord nad „Praha“' && ed.focus === 'ce-in' && /^Řádek 1/.test(ed.panel || ''), JSON.stringify(ed));
      await shot(p, `sp02-bublina-1280-${scheme}`);
      await p.keyboard.type('am');
      await p.keyboard.press('Enter');
      await waitFor(p, `!document.querySelector('.chord-ed')`);
      const k1 = await chordsOf(p, l1);
      check(`38: ${scheme} 1280: am + Enter → akord Am uložený u kurzoru ve slově „Praha“, fokus zpět v řádku, bez jediné zkratky`,
        /^[5-9]:Am$/.test(k1) && Number(k1.split(':')[0]) === caret && (await focusKey(p)) === 'line:' + l1, JSON.stringify({ k1, caret, f: await focusKey(p) }));
      check(`38: ${scheme} 1280: po prvním akordu tip zmizí a už se neukáže (lyricon:chord-tip)`,
        (await notice(p)).kind !== 'chord-tip' && (await p.evaluate(() => localStorage.getItem('lyricon:chord-tip'))) === '1');

      // 3. Píseň s akordy: transpozice +2 → odznak, Zapsat akord zakázané, Vrátit tóninu → fokus na Zapsat akord.
      await p.evaluate((ids) => {
        const D = /** @type {any} */ (globalThis).lyriconDebug;
        D.act({ type: 'setChords', variant: D.song().r[ids[1]].m, k: [[0, 'F'], [9, 'G']] });
      }, ids);
      await p.click('#song-btn');
      await waitFor(p, `!!document.querySelector('#panel .cp-plus')`);
      const before = await p.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent).join(' '), `#editor [data-line="${l1}"] .stress-layer .ch`);
      await p.click('#panel .cp-plus');
      await p.click('#panel .cp-plus');
      await waitFor(p, `document.querySelector('#panel .cp-t')?.textContent === '+2'`);
      const tr = await p.evaluate((sel) => ({
        badge: document.querySelector('#song-btn .badge')?.textContent, label: document.getElementById('song-btn')?.getAttribute('aria-label'),
        ch: [...document.querySelectorAll(sel)].map((e) => e.textContent).join(' '),
        dis: document.querySelector('#panel .sp-write')?.getAttribute('aria-disabled'), blocked: document.querySelector('#panel .sp-blocked')?.textContent || '',
        reset: !!document.querySelector('#panel [data-focus="sp-unblock"]'), rewrite: document.querySelector('#panel .cp-rewrite')?.textContent,
      }), `#editor [data-line="${l1}"] .stress-layer .ch`);
      check(`38: ${scheme} 1280: Transpozice + + → odznak „+2“ na tlačítku Píseň, akordy v textu posunuté (${before} → ${tr.ch})`,
        tr.badge === '+2' && tr.label === 'Píseň, transpozice +2' && before === 'Am' && tr.ch === 'Hm' && /Přepsat akordy v písni o \+2/.test(tr.rewrite || ''), JSON.stringify(tr));
      check(`38: ${scheme} 1280: při transpozici Zapsat akord aria-disabled s větou o tónině a Vrátit tóninu`,
        tr.dis === 'true' && /^Akordy jsou transponované \(\+2\)\. Pro úpravy je vrať do původní tóniny\. Vrátit tóninu$/.test(tr.blocked), JSON.stringify(tr));
      await shot(p, `sp03-transpozice-1280-${scheme}`);
      await p.click('#panel [data-focus="sp-unblock"]');
      await waitFor(p, `document.querySelector('#panel .cp-t')?.textContent === '0'`);
      const un = await p.evaluate(() => ({ f: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus, dis: document.querySelector('#panel .sp-write')?.getAttribute('aria-disabled'), badge: !!document.querySelector('#song-btn .badge') }));
      check(`38: ${scheme} 1280: Vrátit tóninu → fokus na Zapsat akord (už povolené), odznak pryč`, un.f === 'sp-write' && un.dis === null && !un.badge, JSON.stringify(un));

      // Nápověda k akordům z panelu: nadpis Akordy s fokusem, Esc → fokus zpět na odkaz.
      await p.click('#panel [data-focus="help-link:chords"]');
      await waitFor(p, `!!document.querySelector('#panel .help-body')`);
      const hc = await p.evaluate(() => ({ title: document.getElementById('help-title')?.textContent, focus: document.activeElement?.id, text: document.querySelector('#panel .help-body')?.textContent || '' }));
      check(`38: ${scheme} 1280: ? Nápověda u Akordů → nápověda „Akordy“ v panelu, fokus na nadpisu, zmiňuje Píseň → Zapsat akord`,
        hc.title === 'Akordy' && hc.focus === 'help-title' && /Píseň/.test(hc.text) && /Zapsat akord/.test(hc.text) && !/♪/.test(hc.text), JSON.stringify({ title: hc.title, focus: hc.focus }));
      await shot(p, `sp04-napoveda-akordy-1280-${scheme}`);
      await p.keyboard.press('Escape');
      await waitFor(p, `!document.querySelector('#panel .help-body')`);
      check(`38: ${scheme} 1280: Esc zavře nápovědu a vrátí fokus na odkaz Nápověda`, (await focusKey(p)) === 'help-link:chords', await focusKey(p));

      // 4. Přepínače jedním klikem; Alt+Shift+K / Alt+Shift+P překreslí přepínač v otevřeném panelu.
      const chCount = () => p.evaluate(() => document.querySelectorAll('#editor .stress-layer .ch').length);
      await p.click('#panel [data-focus="cp:show"]');
      const offCh = await chCount();
      const offSw = await p.evaluate(() => ({ sw: /** @type {HTMLInputElement} */ (document.querySelector('#panel [data-focus="cp:show"]')).checked, dis: /** @type {HTMLButtonElement} */ (document.querySelector('#panel .cp-plus')).disabled, write: document.querySelector('#panel .sp-write')?.getAttribute('aria-disabled') }));
      await p.keyboard.press('Alt+Shift+KeyK');
      await waitFor(p, `document.querySelector('#panel [data-focus="cp:show"]').checked`);
      check(`38: ${scheme} 1280: Zobrazit akordy jedním klikem skryje akordy v textu (ovládání zakázané, Zapsat akord ne), Alt+Shift+K překreslí přepínač`,
        offCh === 0 && !offSw.sw && offSw.dis && offSw.write === null && (await chCount()) > 0, JSON.stringify({ offCh, offSw }));
      await p.click('#panel [data-focus="stress-on"]');
      await waitFor(p, `!!document.querySelector('#panel [data-focus="stress-view"]')`);
      const st = await p.evaluate(() => ({
        sw: /** @type {HTMLInputElement} */ (document.querySelector('#panel [data-focus="stress-view"]')).checked, keys: document.querySelector('#panel [data-focus="stress-view"]')?.getAttribute('aria-keyshortcuts'),
        act: document.querySelector('#panel .sp-plain')?.textContent, hint: document.querySelector('#panel .rhythm-hint')?.textContent || '', song: /** @type {any} */ (globalThis).lyriconDebug.song().st,
      }));
      check(`38: ${scheme} 1280: Důrazné slabiky v této písni jedním klikem → Zobrazit důraz (Alt+Shift+P) a Přepnout důraz na slabice (Alt+P)`,
        st.song === 1 && st.sw && st.keys === 'Alt+Shift+P' && /^Přepnout důraz na slabiceAlt\+P$/.test(st.act || '') && /Zobrazení vypneš přepínačem Zobrazit důraz \(Alt\+Shift\+P\)\.$/.test(st.hint), JSON.stringify(st));
      await p.keyboard.press('Alt+Shift+P');
      await waitFor(p, `!document.querySelector('#panel [data-focus="stress-view"]').checked`);
      await p.click('#panel [data-focus="stress-view"]');
      check(`38: ${scheme} 1280: Alt+Shift+P překreslí přepínač Zobrazit důraz, klik ho vrátí`, await p.evaluate(() => /** @type {HTMLInputElement} */ (document.querySelector('#panel [data-focus="stress-view"]')).checked && localStorage.getItem('lyricon:stress-view') === '1'));
      await p.click('#panel [data-focus="syl-on"]');
      await waitFor(p, `!!document.querySelector('#editor .line .syl')`);
      check(`38: ${scheme} 1280: Počet slabik u řádků jedním klikem → čísla u řádků a Jazyk písně`, await p.evaluate(() => !!document.querySelector('#panel [data-focus="song-lang"]')));
      await shot(p, `sp05-panel-s-akordy-1280-${scheme}`);

      // Přepnout důraz na slabice z panelu: u posledního kurzoru, fokus zpět do řádku.
      await p.click(lineSel(l3));
      await p.keyboard.press('Home');
      await p.click('#song-btn');
      await waitFor(p, `!!document.querySelector('#panel .sp-plain')`);
      await p.click('#panel .sp-plain');
      await waitFor(p, `(() => { const s = lyriconDebug.song(); return s.a[s.r[${JSON.stringify(l3)}].m].x !== 'ticho je tu všude'; })()`);
      const sx = await p.evaluate((l3) => { const s = /** @type {any} */ (globalThis).lyriconDebug.song(); return s.a[s.r[l3].m].x; }, l3);
      check(`38: ${scheme} 1280: Přepnout důraz na slabice (panel) → důraz na první slabice řádku u kurzoru, fokus zpět v řádku`,
        sx !== 'ticho je tu všude' && sx.toLowerCase() === 'ticho je tu všude' && /^\S*[A-ZÁ-Ž]/.test(sx) && (await focusKey(p)) === 'line:' + l3, JSON.stringify({ sx, f: await focusKey(p) }));

      // 5. Fokus: druhý klik na Píseň → panel Řádek a fokus v řádku na místě kurzoru.
      await p.click(lineSel(l2));
      await p.keyboard.press('End');
      await p.click('#song-btn');
      await waitFor(p, `document.activeElement?.id === 'song-title'`);
      await p.click('#song-btn');
      await p.waitForTimeout(50);
      const back = await p.evaluate(() => ({ exp: document.getElementById('song-btn')?.getAttribute('aria-expanded'), f: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus, pos: /** @type {HTMLTextAreaElement} */ (document.activeElement).selectionStart, len: /** @type {HTMLTextAreaElement} */ (document.activeElement).value?.length, h2: document.querySelector('#panel h2')?.textContent }));
      check(`38: ${scheme} 1280: druhý klik na Píseň → panel Řádek, fokus v řádku na místě kurzoru`,
        back.exp === 'false' && back.f === 'line:' + l2 && back.pos === back.len && /^Řádek 2/.test(back.h2 || ''), JSON.stringify(back));

      // 6. Vzkaz: tečka u tlačítka, editor se sám neotevře.
      await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setSongNote', n: 'Zkus refrén o tón níž.' }));
      await waitFor(p, `!!document.querySelector('#song-btn .sb-dot')`);
      const dot = await p.evaluate(() => {
        const d = /** @type {HTMLElement} */ (document.querySelector('#song-btn .sb-dot'));
        const r = d.getBoundingClientRect();
        return { w: Math.round(r.width), label: document.getElementById('song-btn')?.getAttribute('aria-label'), title: document.getElementById('song-btn')?.title };
      });
      await p.click('#song-btn');
      await waitFor(p, `!!document.querySelector('#panel .sp-write')`);
      const note = await p.evaluate(() => ({ show: !!document.querySelector('#panel [data-focus="note-show:s"]'), editor: !!document.querySelector('[data-note-editor="s"]'), focus: document.activeElement?.id }));
      check(`38: ${scheme} 1280: píseň se vzkazem → tečka u tlačítka Píseň („, má vzkaz“), panel ukazuje vzkaz, editor vzkazu se neotevře`,
        dot.w === 8 && dot.label === 'Píseň, má vzkaz' && /má vzkaz/.test(dot.title || '') && note.show && !note.editor && note.focus === 'song-title', JSON.stringify({ dot, note }));
      await shot(p, `sp06-vzkaz-1280-${scheme}`);
      await p.keyboard.press('Escape');
      check(`38: ${scheme} 1280: Esc v panelu Píseň vrátí panel Řádek a fokus do řádku`, /^line:/.test(await focusKey(p)) && (await p.getAttribute('#song-btn', 'aria-expanded')) === 'false');

      // Čtení: tlačítko Píseň skryté.
      await p.click('.views button[data-view="r"]');
      await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
      check(`38: ${scheme} 1280: Čtení: tlačítko Píseň skryté`, await p.evaluate(() => document.getElementById('song-btn')?.classList.contains('hidden') && !document.getElementById('song-btn')?.offsetParent));
      await p.click('.views button[data-view="e"]');
      check(`38: ${scheme} 1280: bez chyb v konzoli`, errors.length === 0, errors.join(' | '));
      await ctx.close();
    }

    // ---------- telefon 390, dotyk ----------
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const { page: p, errors } = await open(ctx, fileUrl);
      const ids = await setup(p);
      await waitFor(p, `document.getElementById('notice').dataset.kind === 'chord-tip'`);
      const tip = await notice(p);
      check(`38: ${scheme} 390: tip k akordům pro dotyk`, tip.text.startsWith('Akordy píšeš nad slabiky: ťukni na Píseň v liště nahoře a pak na Zapsat akord.'), JSON.stringify(tip));
      await p.tap('#notice > .close');
      const head = await p.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.getElementById('song-btn')).getBoundingClientRect();
        return { w: Math.round(b.width), h: Math.round(b.height), right: b.right, title: Math.round(/** @type {HTMLElement} */ (document.getElementById('title')).getBoundingClientRect().width), hs: document.documentElement.scrollWidth > innerWidth, text: document.getElementById('song-btn')?.textContent };
      });
      check(`38: ${scheme} 390: Píseň vidět (≥ 44×44, s textem), název písně ≥ 96 px, bez vodorovného posuvu`,
        head.w >= 44 && head.h >= 44 && head.right <= 390 && head.title >= 96 && !head.hs && head.text === 'Píseň', JSON.stringify(head));
      await shot(p, `sp07-hlavicka-390-${scheme}`);
      await p.tap('#song-btn');
      await waitFor(p, `document.body.classList.contains('sheet-open') && !!document.querySelector('#panel .sp-write')`);
      const sheet = await p.evaluate(() => {
        const w = /** @type {HTMLElement} */ (document.querySelector('#panel .sp-write')).getBoundingClientRect();
        const pr = /** @type {HTMLElement} */ (document.getElementById('panel')).getBoundingClientRect();
        return { top: w.top, bottom: w.bottom, h: Math.round(w.height), ptop: pr.top, st: document.getElementById('panel')?.scrollTop, focus: document.activeElement?.id, key: getComputedStyle(/** @type {Element} */ (document.querySelector('#panel .sp-write .cp-key'))).display, exp: document.getElementById('song-btn')?.getAttribute('aria-expanded') };
      });
      check(`38: ${scheme} 390: ťuk na Píseň → list Píseň, Zapsat akord vidět bez posouvání (44 px, bez Alt+K), fokus na nadpisu`,
        sheet.st === 0 && sheet.top >= sheet.ptop && sheet.bottom <= 844 && sheet.h >= 44 && sheet.key === 'none' && sheet.focus === 'song-title' && sheet.exp === 'true', JSON.stringify(sheet));
      await shot(p, `sp08-list-pisen-390-${scheme}`);
      await p.evaluate(() => document.body.classList.add('sheet-full'));
      await p.waitForTimeout(300);
      await shot(p, `sp09-list-pisen-cely-390-${scheme}`);
      await p.evaluate(() => document.body.classList.remove('sheet-full'));
      // Zavřít → fokus na tlačítko Píseň.
      await p.tap('#panel .sheet-close');
      await p.waitForTimeout(50);
      check(`38: ${scheme} 390: Zavřít list Píseň → fokus na tlačítku Píseň`, (await focusKey(p)) === 'song-btn' && !(await p.evaluate(() => document.body.classList.contains('sheet-open'))));
      // 2. Ťuk na Píseň → Zapsat akord → list Řádek, AKORDY, 1. slabika → G + Enter.
      await p.tap('#song-btn');
      await waitFor(p, `!!document.querySelector('#panel .sp-write')`);
      await p.tap('#panel .sp-write');
      await waitFor(p, `!!document.querySelector('#panel .cband-seg[aria-current="true"]')`);
      const band = await p.evaluate(() => ({ h2: document.querySelector('#panel h2')?.textContent, cur: document.querySelector('#panel .cband-seg[aria-current="true"] .cband-t')?.textContent, f: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus, open: document.body.classList.contains('sheet-open') }));
      check(`38: ${scheme} 390: Zapsat akord → list Řádek u 1. řádku, sekce AKORDY, vybraná 1. slabika „Když“`,
        band.open && /^Řádek 1/.test(band.h2 || '') && band.cur === 'Když' && /^cband:/.test(band.f || ''), JSON.stringify(band));
      await shot(p, `sp10-list-radek-akordy-390-${scheme}`);
      await p.tap('#panel .cband-in');
      await p.keyboard.type('G');
      await p.keyboard.press('Enter');
      await waitFor(p, `(() => { const s = lyriconDebug.song(); return (s.a[s.r[${JSON.stringify(ids[0])}].m].k || []).length > 0; })()`);
      check(`38: ${scheme} 390: G + Enter → akord G nad „Když“ uložený`, (await chordsOf(p, ids[0])) === '0:G', await chordsOf(p, ids[0]));
      const hs = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      check(`38: ${scheme} 390: bez vodorovného posuvu, bez chyb v konzoli`, !hs && errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
  }

  // ---------- 320: jen ikona ----------
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, colorScheme: scheme, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, fileUrl);
    await setup(p);
    const h = await p.evaluate(() => {
      const b = /** @type {HTMLElement} */ (document.getElementById('song-btn'));
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), lbl: getComputedStyle(/** @type {Element} */ (b.querySelector('.lbl'))).display, name: b.getAttribute('aria-label'), hs: document.documentElement.scrollWidth > innerWidth, title: Math.round(/** @type {HTMLElement} */ (document.getElementById('title')).getBoundingClientRect().width) };
    });
    check(`38: ${scheme} 320: Píseň jen ikonou 44×44, aria-label „Píseň“, bez vodorovného posuvu`, h.w === 44 && h.h === 44 && h.lbl === 'none' && h.name === 'Píseň' && !h.hs && h.title >= 96, JSON.stringify(h));
    await shot(p, `sp11-hlavicka-320-${scheme}`);
    check(`38: ${scheme} 320: bez chyb v konzoli`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- tip jednou, přednost tipu k důrazu, prázdná píseň, forced-colors ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    // Prázdná píseň (čistý profil, nic napsaného): tip se neukáže, Zapsat akord → toast a fokus do 1. řádku.
    await p.waitForSelector('.line .text');
    const blank = await p.evaluate(() => { const s = /** @type {any} */ (globalThis).lyriconDebug.song(); return Object.values(s.a).every((v) => !/** @type {any} */ (v).x.trim()); });
    if (!blank) {
      await p.click('.new-song');
      await p.click('.menu button:has-text("Prázdná")');
      await waitFor(p, `document.querySelectorAll('#editor .line').length === 1`);
    }
    check('38: prázdná píseň: tip k akordům se neukáže', (await notice(p)).kind !== 'chord-tip');
    if ((await p.getAttribute('#song-btn', 'aria-expanded')) !== 'true') await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .sp-write')`);
    await p.click('#panel .sp-write');
    await p.waitForTimeout(100);
    const empty = await p.evaluate(() => ({ toast: document.getElementById('toast')?.textContent || '', f: /** @type {HTMLElement} */ (document.activeElement)?.dataset.focus || '', ed: !!document.querySelector('.chord-ed') }));
    check('38: prázdná píseň: Zapsat akord → toast „Nejdřív napiš text – akordy se píšou nad slova.“, fokus v 1. řádku',
      empty.toast.startsWith('Nejdřív napiš text – akordy se píšou nad slova.') && /^line:/.test(empty.f) && !empty.ed, JSON.stringify(empty));
    // Tip po × a obnovení stránky už není.
    await setup(p);
    await waitFor(p, `document.getElementById('notice').dataset.kind === 'chord-tip'`);
    await p.click('#notice > .close');
    await p.reload();
    await p.waitForSelector('html[data-ready="1"]');
    await p.waitForTimeout(200);
    check('38: tip k akordům po × a obnovení stránky už není', (await notice(p)).kind !== 'chord-tip' && (await p.evaluate(() => localStorage.getItem('lyricon:chord-tip'))) === '1');
    check('38: tip a prázdná píseň bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    // Ukázka s důrazem v čistém profilu: první je tip k důrazu (kotva tlačítko Píseň), tip k akordům počká.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    await p.waitForSelector('#library .demo-song', { state: 'attached' });
    await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#library .demo-song')).click());
    await waitFor(p, `document.querySelector('#title').value === 'Marešův Blues'`);
    check('38: píseň s důrazem: jako první tip k důrazu, ne k akordům', (await notice(p)).kind === 'stress-tip');
    await p.click('#notice button:has-text("Jak to funguje")');
    await waitFor(p, `!!document.querySelector('#panel .help-body')`);
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('#panel .help-body')`);
    check('38: tip k důrazu: Jak to funguje → nápověda, zavření vrátí fokus na tlačítko Píseň', (await focusKey(p)) === 'song-btn', await focusKey(p));
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setTitle', t: 'Marešův Blues!' }));
    await waitFor(p, `document.getElementById('notice').dataset.kind === 'chord-tip'`);
    check('38: po tipu k důrazu přijde na řadu tip k akordům', true);
    await p.click('#notice button:has-text("Jak na akordy")');
    await waitFor(p, `document.getElementById('help-title')?.textContent === 'Akordy'`);
    check('38: Jak na akordy → nápověda Akordy, tip pryč a už se neukáže', (await notice(p)).kind !== 'chord-tip' && (await p.evaluate(() => localStorage.getItem('lyricon:chord-tip'))) === '1');
    check('38: tipy bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, forcedColors: 'active' });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    await p.evaluate((ids) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setChords', variant: D.song().r[ids[0]].m, k: [[0, 'Am'], [5, 'G']] });
      D.act({ type: 'setSongNote', n: 'Vzkaz.' });
    }, ids);
    // Bez vybraného řádku panel Píseň už ukazuje (tlačítko .on); klik by ho zavřel.
    if ((await p.getAttribute('#song-btn', 'aria-expanded')) !== 'true') await p.click('#song-btn');
    await waitFor(p, `!!document.querySelector('#panel .cp-plus')`);
    const fc = await p.evaluate(() => {
      const b = /** @type {HTMLElement} */ (document.getElementById('song-btn'));
      const cs = getComputedStyle(b);
      const d = getComputedStyle(/** @type {Element} */ (document.querySelector('#song-btn .sb-dot')));
      return { forced: matchMedia('(forced-colors: active)').matches, outline: cs.outlineStyle, ow: cs.outlineWidth, dot: d.backgroundColor, ico: !!b.querySelector('svg.ico') };
    });
    check('38: forced-colors: otevřený panel = obrys tlačítka Píseň (ne jen podklad), tečka vzkazu systémovou barvou, ikona vidět',
      fc.forced && fc.outline === 'solid' && fc.ow === '2px' && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(fc.dot) && fc.ico, JSON.stringify(fc));
    await shot(p, 'sp12-forced-colors-1280');
    check('38: forced-colors bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
};
