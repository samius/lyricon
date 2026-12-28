// Smoke 34 – zobrazení akordů (kapela akordy krok B). Testovací píseň nahradí otevřenou. Kontroly:
// sólo píseň bez akordů nic navíc (tlačítko, vrstva, klíče v localStorage); štítek nad svým písmenem
// (±1 px) i v zalomeném řádku, v písni s důrazem s fokusem i bez; srážky štítků se posunou; popis pro
// čtečku (aria-describedby); nabídka Akordy: transpozice, capo, ♯/♭, zápis H/B, odznak, poznámka ve Čtení;
// Tab / Shift+Tab z kraje nabídky ji zavře, klik / ťuk dovnitř ne; Přepsat akordy a jedno Zpět;
// reload nastavení drží, adresa písně se transpozicí nemění, odkaz v novém profilu transpozici nenese;
// TXT Text s akordy / Jen text; Alt+Shift+K (jen v písni s akordy); Čtení (sloupce „akord nad textem“,
// spojovník u slova roztaženého akordem, prázdný řádek s akordy, „akord a moll:“ pro čtečku), Oblíbené
// (řádek, kombinace, prázdný řádek s akordy), karta varianty; telefon 390 px tmavý s dotykem bez
// vodorovného posuvu; forced-colors; výkon překreslení 360 řádků × 4 akordy proti stejné písni bez
// akordů na 1440 i 390 px (cíl ≤ +15 %, kontrola s rezervou pro zátěž atlasu); štítky jen u řádků
// blízko obrazovky. Jen sekce 34: SMOKE_ONLY=34.
'use strict';

const fs = require('node:fs');

const LINES = [
  'Když Praha spí a Eva jde',
  'domů přes most, kde lampy blikají do tmy a dlouhý řádek se zalomí na telefonu i jinde',
  'ticho je tu všude',
  'a já jsem sám, DJ hraje',
  '',
  'kde lampy svítí',
];

/**
 * Nahradí otevřenou píseň testovací (bez akordů). Vrací ID řádků.
 * @param {any} page
 */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate((lines) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    D.act({ type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines }] });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    if (D.song().n) D.act({ type: 'setSongNote', n: '' });
    D.act({ type: 'setTitle', t: 'Noční město' });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return D.song().p[0].r;
  }, LINES);
}

/** Akordy do testovací písně (řádek 3 bez akordů, řádek 5 prázdný s čekajícími akordy, řádek 6 široký akord uprostřed slova). @param {any} page @param {string[]} ids */
function addChords(page, ids) {
  return page.evaluate((ids) => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const [l1, l2, , l4, l5, l6] = ids;
    const k = (/** @type {string} */ l, /** @type {any[]} */ list) => D.act({ type: 'setChords', variant: D.song().r[l].m, k: list });
    k(l1, [[0, 'Am'], [5, 'G'], [15, 'C']]);
    k(l2, [[0, 'F'], [9, 'G/H'], [19, 'Esus4'], [20, 'E'], [70, 'Dm7']]);
    k(l4, [[0, 'Dm7'], [1, 'N.C.'], [15, 'Am']]);
    k(l5, [[0, 'C'], [2, 'G']]);
    k(l6, [[4, 'Esus4'], [6, 'E']]);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, ids);
}

/**
 * Štítky v poli řádku `lid` (Psaní): text štítku, znak pod ním, poloha proti znaku, řádek pole.
 * @param {any} page @param {string} sel kořen (pole řádku nebo karty)
 */
const labelsIn = (page, sel) => page.evaluate((sel) => {
  const root = document.querySelector(sel);
  if (!root) return null;
  const layer = root.querySelector('.stress-layer');
  const ta = root.querySelector('textarea');
  if (!layer || !ta) return { labels: [], layer: null };
  const lh = parseFloat(getComputedStyle(layer).lineHeight);
  const lr = layer.getBoundingClientRect();
  const tr = ta.getBoundingClientRect();
  const out = [];
  for (const at of layer.querySelectorAll('.ch-at')) {
    const end = at.classList.contains('ch-end');
    const last = at.lastChild;
    const range = document.createRange();
    if (last && last.nodeType === 3) range.selectNodeContents(last);
    else if (last) range.selectNodeContents(last);
    const rects = range.getClientRects();
    const c = rects[0] || at.getBoundingClientRect();
    let prev = null;
    for (const el of at.querySelectorAll('.ch')) {
      const r = el.getBoundingClientRect();
      out.push({
        chord: el.textContent, under: end ? '' : (last && last.textContent) || '', end,
        // výchozí odsazení −2 px; posunutý (srážka) štítek má margin-left v px
        dx: r.left - (c.left - 2), moved: /** @type {HTMLElement} */ (el).style.marginLeft !== '', first: !prev,
        top: r.top, bottom: r.bottom, left: r.left, right: r.right, charTop: c.top, charH: c.height, lh,
      });
      prev = el;
    }
  }
  return {
    labels: out,
    layer: { dl: lr.left - tr.left, dt: lr.top - tr.top, dw: lr.width - tr.width, dh: lr.height - tr.height, over: ta.scrollHeight - ta.clientHeight },
    desc: (() => { const id = ta.getAttribute('aria-describedby'); const d = id && document.getElementById(id); return d ? d.textContent : null; })(),
  };
}, sel);

/**
 * Chyby zarovnání: první štítek kotvy nad svým znakem (±1 px), štítek celý v řádku nad textem
 * (v prokladu svého řádku, nepřekrývá text), štítky stejného vizuálního řádku se nepřekrývají.
 * @param {any} res
 */
function alignBad(res) {
  if (!res || !res.layer) return ['bez vrstvy'];
  const bad = [];
  const L = res.layer;
  if (Math.abs(L.dl) > 1 || Math.abs(L.dt) > 1 || Math.abs(L.dw) > 1 || Math.abs(L.dh) > 1) bad.push('vrstva ≠ pole ' + JSON.stringify(L));
  if (L.over > 1) bad.push('pole přetéká ' + L.over);
  for (const l of res.labels) {
    if (l.first && !l.moved && !l.end && Math.abs(l.dx) > 1) bad.push(`${l.chord} nad „${l.under}“ posun ${l.dx.toFixed(1)}`);
    if (l.bottom > l.charTop + 1.5) bad.push(`${l.chord} zasahuje do textu (${(l.bottom - l.charTop).toFixed(1)})`);
    const lead = (l.lh - l.charH) / 2;
    if (l.top < l.charTop - lead - 1) bad.push(`${l.chord} vyčnívá z řádku (${(l.charTop - lead - l.top).toFixed(1)})`);
  }
  const rows = [...res.labels].sort((a, b) => a.top - b.top || a.left - b.left);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    if (Math.abs(a.top - b.top) < 2 && b.left < a.right + 3) bad.push(`${a.chord} × ${b.chord}`);
  }
  return bad;
}

/** Texty štítků v poli. @param {any} page @param {string} sel */
const chordTexts = (page, sel) => page.$$eval(sel + ' .stress-layer .ch', (els) => els.map((e) => e.textContent));

/** Klíče lyricon:chord-* v localStorage. @param {any} page */
const chordKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lyricon:chord-')).sort());

/** @param {any} page @param {string} text */
const clickMenu = (page, text) => page.evaluate((t) => {
  const b = [...document.querySelectorAll('.menu button')].find((x) => x.textContent === t);
  if (b) /** @type {HTMLElement} */ (b).click();
  return !!b;
}, text);

/** @param {any} page @param {string} v */
const view = (page, v) => page.evaluate((v) => /** @type {HTMLElement} */ (document.querySelector(`.top button[data-view="${v}"], button[data-view="${v}"]`)).click(), v);

/** Výkon překreslení: okno a nejvyšší poměr s akordy / bez akordů. */
const PERF = [
  { name: '1440', ctx: { viewport: { width: 1440, height: 900 } }, max: 1.35 },
  { name: '390', ctx: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, max: 1.25 },
];

module.exports = async function smokeChords(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const lineSel = (/** @type {string} */ lid) => `#editor [data-line="${lid}"]`;

  // ---------- počítač 1280, světlý ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    const [l1, l2, l3, l4, l5] = ids;

    // 1. Sólo píseň bez akordů: nic navíc.
    const solo = await p.evaluate(() => ({
      btn: !document.getElementById('chords')?.classList.contains('hidden'),
      wrap: document.querySelectorAll('.chord-wrap, .has-chords, .ch, .cs').length,
      layers: document.querySelectorAll('#editor .stress-layer').length,
    }));
    check('34: píseň bez akordů: žádné tlačítko Akordy, vrstva ani štítky, žádné klíče lyricon:chord-*',
      !solo.btn && solo.wrap === 0 && solo.layers === 0 && (await chordKeys(p)).length === 0, JSON.stringify(solo));
    await p.keyboard.press('Alt+Shift+KeyK');
    await p.waitForTimeout(100);
    check('34: píseň bez akordů: Alt+Shift+K nic nemění (žádný klíč lyricon:chord-*, žádné oznámení)',
      (await chordKeys(p)).length === 0 && !/Akordy/.test(await p.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((e) => e.textContent).join(' '))));

    await addChords(p, ids);
    await waitFor(p, `!document.getElementById('chords').classList.contains('hidden')`);
    check('34: s akordy se ukáže tlačítko Akordy', (await p.getAttribute('#chords', 'aria-label')) === 'Akordy');
    await shot(p, 'ch01-psani-1280');

    // 2. Zarovnání nad písmenem: běžný řádek, zalomený řádek, srážky.
    let r1 = await labelsIn(p, lineSel(l1));
    check('34: štítky Am G C nad K, P, a (±1 px), v prokladu řádku nad textem', alignBad(r1).length === 0 &&
      r1.labels.map((/** @type {any} */ l) => l.chord + l.under).join(' ') === 'AmK GP Ca', JSON.stringify({ bad: alignBad(r1), l: r1.labels.map((/** @type {any} */ l) => l.chord + l.under) }));
    const r2 = await labelsIn(p, lineSel(l2));
    const dm = r2.labels.find((/** @type {any} */ l) => l.chord === 'Dm7');
    const f = r2.labels.find((/** @type {any} */ l) => l.chord === 'F');
    check('34: zalomený řádek: Dm7 na druhém vizuálním řádku nad svým písmenem, Esus4 a E se nepřekrývají',
      alignBad(r2).length === 0 && !!dm && !!f && dm.top > f.top + dm.lh / 2 && r2.labels.some((/** @type {any} */ l) => l.chord === 'E' && l.moved),
      JSON.stringify({ bad: alignBad(r2), dm: dm && dm.top, f: f && f.top }));
    const r4 = await labelsIn(p, lineSel(l4));
    check('34: srážka Dm7 + N.C. na sousedních znacích: N.C. posunuté za Dm7', alignBad(r4).length === 0 && r4.labels.some((/** @type {any} */ l) => l.chord === 'N.C.' && l.moved), JSON.stringify(alignBad(r4)));
    const plain = await p.evaluate((l3) => ({ wrap: document.querySelectorAll(`#editor [data-line="${l3}"] .chord-wrap, #editor [data-line="${l3}"].has-chords`).length }), l3);
    check('34: řádek bez akordů bez vrstvy a bez výšky navíc', plain.wrap === 0, JSON.stringify(plain));
    check('34: popis pro čtečku (aria-describedby): „a moll nad Když“', /a moll nad Když/.test(r1.desc || '') && /G nad Praha/.test(r1.desc || ''), String(r1.desc));

    // 3. Píseň s důrazem: bez fokusu (text ke čtení) i s fokusem (zápis se značkami).
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setStressMode', on: true }));
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.waitForTimeout(100);
    r1 = await labelsIn(p, lineSel(l1));
    const stBlur = { bad: alignBad(r1), u: r1.labels.map((/** @type {any} */ l) => l.under.toLowerCase()).join('') };
    await p.click(`${lineSel(l1)} .text`);
    await p.waitForTimeout(100);
    r1 = await labelsIn(p, lineSel(l1));
    const stFocus = { bad: alignBad(r1), u: r1.labels.map((/** @type {any} */ l) => l.under.toLowerCase()).join('') };
    check('34: píseň s důrazem: štítky nad svým písmenem bez fokusu i s fokusem v řádku',
      stBlur.bad.length === 0 && stFocus.bad.length === 0 && stBlur.u === 'kpa' && stFocus.u === 'kpa', JSON.stringify({ stBlur, stFocus }));
    await shot(p, 'ch02-dura-1280');
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setStressMode', on: false }));
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());

    // 4. Karta varianty s akordy.
    await p.evaluate((l1) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const v = D.act({ type: 'addVariant', line: l1, x: 'Když Brno spí a Jana jde' }).created[0];
      D.act({ type: 'setChords', variant: v, k: [[0, 'Dm'], [5, 'A7']] });
    }, l1);
    await p.click(`${lineSel(l1)} .text`);
    await waitFor(p, `!!document.querySelector('#panel .variant .chord-wrap')`);
    const card = await p.evaluate(() => {
      const ta = [...document.querySelectorAll('#panel .variant textarea')].find((x) => /** @type {HTMLTextAreaElement} */ (x).value.startsWith('Když Brno'));
      const v = ta && ta.closest('.variant');
      if (v) v.setAttribute('data-smoke', 'card');
      return !!v;
    });
    const rc = card ? await labelsIn(p, '#panel [data-smoke="card"]') : null;
    check('34: karta varianty: Dm a A7 nad svými písmeny', !!rc && alignBad(rc).length === 0 && rc.labels.map((/** @type {any} */ l) => l.chord + l.under).join(' ') === 'DmK A7B',
      JSON.stringify(rc && { bad: alignBad(rc), l: rc.labels.map((/** @type {any} */ l) => l.chord + l.under) }));
    await shot(p, 'ch03-karta-1280');
    await p.keyboard.press('Escape');
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());

    // 5. Nabídka Akordy: transpozice +2, adresa písně beze změny.
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.flush());
    const hrefBefore = await p.evaluate(() => location.href);
    await p.click('#chords');
    await waitFor(p, `!!document.querySelector('.chord-pop:not(.hidden)')`);
    check('34: nabídka Akordy: aria-expanded, poznámka „jen na tomto zařízení“',
      (await p.getAttribute('#chords', 'aria-expanded')) === 'true' && /Transpozice a capo platí jen na tomto zařízení/.test(await p.textContent('.chord-pop')));
    await p.click('.cp-plus');
    await p.click('.cp-plus');
    await p.waitForTimeout(100);
    check('34: transpozice +2: Am G C → Hm A D, odznak +2', (await chordTexts(p, lineSel(l1))).join(' ') === 'Hm A D' &&
      /\+2/.test(await p.textContent('#chords')), JSON.stringify({ l: await chordTexts(p, lineSel(l1)), b: await p.textContent('#chords') }));
    const popText = await p.textContent('.chord-pop');
    check('34: nabídka ukazuje tóninu „→“ a Přepsat akordy v písni o +2 půltóny', /→/.test(popText) && /Přepsat akordy v písni o \+2 půltóny/.test(popText), popText);
    await p.selectOption('.cp-capo', '3');
    await p.waitForTimeout(100);
    const capoL = await chordTexts(p, lineSel(l1));
    check('34: capo 3: hmaty o 3 níž (G♯m F♯ H), v nabídce „Hraješ jako“', capoL.join(' ') === 'G#m F# H' && /Hraješ jako/.test(await p.textContent('.chord-pop')), capoL.join(' '));
    r1 = await labelsIn(p, lineSel(l1));
    check('34: po transpozici štítky dál nad svými písmeny', alignBad(r1).length === 0, JSON.stringify(alignBad(r1)));
    await shot(p, 'ch04-nabidka-1280');
    await p.keyboard.press('Escape');
    check('34: Esc zavře nabídku a vrátí fokus na tlačítko Akordy', await p.evaluate(() => document.activeElement?.id === 'chords' && !document.querySelector('.chord-pop:not(.hidden)')));
    const popClosedOnChords = () => p.evaluate(() => document.activeElement?.id === 'chords' && !document.querySelector('.chord-pop'));
    // Tab za posledním a Shift+Tab před prvním prvkem nabídku zavře a vrátí fokus na tlačítko.
    await p.keyboard.press('Enter');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    const accs = await p.evaluate(() => [...document.querySelectorAll('.chord-pop .seg-opt .acc')].map((e) => [e.textContent, parseFloat(getComputedStyle(e).fontSize) / parseFloat(getComputedStyle(/** @type {Element} */ (e.parentElement)).fontSize)]));
    check('34: nabídka: ♯ a ♭ v přepínačích ve větším písmu (1,25×)', accs.length === 3 && accs.every(([, r]) => Math.abs(Number(r) - 1.25) < 0.01), JSON.stringify(accs));
    await p.evaluate(() => {
      const els = [...document.querySelectorAll('.chord-pop input:not(:disabled), .chord-pop button:not(:disabled), .chord-pop select:not(:disabled)')];
      /** @type {HTMLElement} */ (els[els.length - 1]).focus();
    });
    const lastPk = await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.pk);
    await p.keyboard.press('Tab');
    const tabOut = await popClosedOnChords();
    await p.keyboard.press('Enter');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    const firstPk = await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.pk);
    await p.keyboard.press('Shift+Tab');
    const shiftOut = await popClosedOnChords();
    check('34: nabídka: Tab z posledního (Přepsat) i Shift+Tab z prvního prvku ji zavře, fokus na tlačítku Akordy',
      tabOut && shiftOut && lastPk === 'rewrite' && firstPk === 'show', JSON.stringify({ tabOut, shiftOut, lastPk, firstPk }));
    // Klik na neinteraktivní místo uvnitř nabídky (nadpis, číslo transpozice, popisky, poznámka) ji nezavře.
    const inside = ['.chord-pop .cp-title', '.chord-pop .cp-t', '.chord-pop .cp-row:not(.cp-switch) > span.cp-lab', '.chord-pop #cp-acc', '.chord-pop > .hint'];
    await p.keyboard.press('Enter');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    /** @type {string[]} */
    const closedBy = [];
    for (const sel of inside) {
      await p.click(sel);
      await p.waitForTimeout(50);
      if (!(await p.evaluate(() => !!document.querySelector('.chord-pop')))) {
        closedBy.push(sel);
        await p.focus('#chords');
        await p.keyboard.press('Enter');
        await waitFor(p, `!!document.querySelector('.chord-pop')`);
      }
    }
    const popFocus = await p.evaluate(() => {
      const pop = document.querySelector('.chord-pop');
      return { onPop: !!pop && document.activeElement === pop, outline: pop ? getComputedStyle(pop).outlineStyle : '' };
    });
    check('34: nabídka: klik myší na nadpis, číslo transpozice, popisky a poznámku ji nechá otevřenou (fokus na nabídce, bez rámečku)',
      closedBy.length === 0 && popFocus.onPop && popFocus.outline === 'none', JSON.stringify({ closedBy, popFocus }));
    await p.keyboard.press('Tab');
    const afterClickTab = await p.evaluate(() => {
      const a = /** @type {HTMLElement} */ (document.activeElement);
      return { pk: a.dataset.pk || a.tagName, visible: a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none' };
    });
    await p.click('.chord-pop .cp-title');
    await p.keyboard.press('Shift+Tab');
    await p.waitForTimeout(50);
    const afterClickShift = await popClosedOnChords();
    check('34: nabídka: po kliku dovnitř Tab na „Zobrazit akordy“ (rámeček fokusu vidět), Shift+Tab z nabídky ji zavře, fokus na tlačítku Akordy',
      afterClickTab.pk === 'show' && afterClickTab.visible && afterClickShift, JSON.stringify({ afterClickTab, afterClickShift }));
    // Průchod opravdu klávesou Tab / Shift+Tab od otevření až ven z nabídky: vždy zavřená, fokus na tlačítku Akordy
    // (okrajem může být skupina přepínačů – Tab se zastaví na zaškrtnutém, ne na posledním v DOM).
    /** @param {boolean} back */
    const tabRun = async (back) => {
      await p.keyboard.press('Enter');
      await waitFor(p, `!!document.querySelector('.chord-pop')`);
      /** @type {string[]} */
      const stops = [];
      for (let i = 0; i < 25 && (await p.evaluate(() => !!document.querySelector('.chord-pop'))); i++) {
        stops.push(await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.pk || document.activeElement?.tagName || ''));
        await p.keyboard.press(back ? 'Shift+Tab' : 'Tab');
      }
      await p.waitForTimeout(50);
      return { ok: await popClosedOnChords(), stops };
    };
    /** @param {string} pk */
    const popClick = async (pk) => {
      await p.keyboard.press('Enter');
      await waitFor(p, `!!document.querySelector('.chord-pop')`);
      await p.click(`.chord-pop [data-pk="${pk}"]`);
      await p.keyboard.press('Escape');
    };
    const tTrans = await tabRun(false);
    check('34: nabídka s transpozicí: Tab až ven ji zavře, fokus na tlačítku Akordy', tTrans.ok, JSON.stringify(tTrans));
    await popClick('reset');
    const tDef = await tabRun(false);
    const sDef = await tabRun(true);
    check('34: nabídka ve výchozím stavu (bez transpozice a capa, H, B): Tab i Shift+Tab z kraje ji zavře, fokus na tlačítku Akordy',
      tDef.ok && sDef.ok && tDef.stops.at(-1) === 'names:cs' && sDef.stops.length === 1, JSON.stringify({ tDef, sDef }));
    await popClick('names:en');
    const tEn = await tabRun(false);
    const sEn = await tabRun(true);
    check('34: nabídka se zápisem „B, B♭“: Tab i Shift+Tab z kraje ji zavře, fokus na tlačítku Akordy',
      tEn.ok && sEn.ok && tEn.stops.at(-1) === 'names:en', JSON.stringify({ tEn, sEn }));
    // Zpět na stav před průchodem: H, B, transpozice +2, capo 3.
    await p.keyboard.press('Enter');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    await p.click('.chord-pop [data-pk="names:cs"]');
    await p.click('.cp-plus');
    await p.click('.cp-plus');
    await p.selectOption('.cp-capo', '3');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Enter');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.line .text')).focus());
    check('34: nabídka: fokus mimo nabídku ji zavře', await p.evaluate(() => !document.querySelector('.chord-pop')));
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.flush());
    const hrefAfter = await p.evaluate(() => location.href);
    check('34: transpozice a capo adresu písně nemění', hrefAfter === hrefBefore);

    // 6. Čtení: sloupce akordů, prázdný řádek s akordy, poznámka, čtečka.
    await view(p, 'r');
    await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
    const rd = await p.evaluate(() => {
      const R = /** @type {HTMLElement} */ (document.getElementById('reader'));
      const cs = [...R.querySelectorAll('.cs')];
      const colOk = cs.every((c) => {
        const ch = c.querySelector('.c');
        const tx = c.querySelector('.t');
        if (!ch || !tx || !tx.textContent) return true;
        const a = ch.getBoundingClientRect();
        const b = tx.getBoundingClientRect();
        return a.bottom <= b.top + 1 && Math.abs(a.left - b.left) <= 1;
      });
      return {
        cols: cs.length, colOk,
        sr: cs[0] ? /** @type {HTMLElement} */ (cs[0].querySelector('.sr-only')).textContent : '',
        note: R.querySelector('.reader-note')?.textContent || '',
        empty: cs.some((c) => !(c.querySelector('.t')?.textContent || '').trim() && /C/.test(c.querySelector('.c')?.textContent || '')),
        hs: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    check('34: Čtení: akord nad textem ve sloupcích, prázdný řádek s akordy je vidět, poznámka „Capo 3 · transpozice +2“',
      rd.cols > 10 && rd.colOk && rd.empty && rd.note === 'Capo 3 · transpozice +2' && !rd.hs, JSON.stringify(rd));
    check('34: Čtení pro čtečku: „akord gis moll: “ před slovem', /^akord gis moll: $/.test(rd.sr), rd.sr);
    // Široký akord uprostřed slova (Esus4 nad „la“ v „lampy“): sloupec .cut, spojovník hned za textem.
    const cut = await p.evaluate(() => {
      const c = [...document.querySelectorAll('#reader .cs.mid')].find((x) => x.querySelector('.t')?.textContent === 'la');
      if (!c) return null;
      const t = /** @type {HTMLElement} */ (c.querySelector('.t'));
      const range = document.createRange();
      range.selectNodeContents(t);
      const text = range.getBoundingClientRect();
      const tr = t.getBoundingClientRect();
      const cr = c.getBoundingClientRect();
      return {
        cut: c.classList.contains('cut'), after: getComputedStyle(t, '::after').content,
        // spojovník = rozdíl šířky .t a samotného textu, leží vpravo od textu a uvnitř sloupce
        dash: tr.width - text.width, gapRight: cr.right - tr.right, left: Math.abs(tr.left - text.left),
      };
    });
    check('34: Čtení: slovo roztažené akordem uprostřed („la‑ mpy“): spojovník hned za textem, ne u okraje sloupce',
      !!cut && cut.cut && /\u2011|‑/.test(cut.after) && cut.dash > 2 && cut.gapRight > 4 && cut.left < 1, JSON.stringify(cut));
    await shot(p, 'ch05-cteni-1280');

    // 7. TXT: Text s akordy (transponované jako v zobrazení) / Jen text.
    const txtOf = async (/** @type {string} */ choice) => {
      await p.click('#txt');
      await waitFor(p, `[...document.querySelectorAll('.menu button')].some((b) => b.textContent === 'Text s akordy')`);
      const dl = p.waitForEvent('download');
      await clickMenu(p, choice);
      return fs.readFileSync(await (await dl).path(), 'utf8');
    };
    await view(p, 'e');
    const withC = await txtOf('Text s akordy');
    const onlyT = await txtOf('Jen text');
    check('34: TXT Text s akordy: řádek akordů G#m F# H nad textem', /^G#m\s+F#\s+H\s*\nKdyž Praha spí a Eva jde$/m.test(withC), withC.slice(0, 200));
    check('34: TXT Jen text: bez akordů', onlyT.includes('Když Praha spí a Eva jde') && !/G#m|Dm7/.test(onlyT), onlyT.slice(0, 200));

    // 8. Reload drží nastavení; odkaz v novém profilu transpozici nenese.
    await p.reload();
    await p.waitForSelector('html[data-ready="1"]');
    await waitFor(p, `document.querySelectorAll('#editor .stress-layer .ch').length > 0`);
    check('34: po reloadu zůstane transpozice +2 a capo 3', (await chordTexts(p, lineSel(l1))).join(' ') === 'G#m F# H', (await chordTexts(p, lineSel(l1))).join(' '));
    const keys = await chordKeys(p);
    check('34: nastavení jen v localStorage lyricon:chord-key', keys.includes('lyricon:chord-key'), keys.join(','));
    {
      const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const { page: q, errors: e2 } = await open(ctx2, hrefAfter);
      await waitFor(q, `document.querySelectorAll('#editor .stress-layer .ch').length > 0`);
      const l = await q.evaluate(() => [...document.querySelectorAll('#editor .stress-layer .ch')].slice(0, 3).map((e) => e.textContent).join(' '));
      check('34: odkaz v novém profilu: akordy, jak je autor napsal (Am G C), bez odznaku', l === 'Am G C' && !/\+/.test(await q.textContent('#chords')), l);
      check('34: odkaz bez chyb v konzoli', e2.length === 0, e2.join(' | '));
      await ctx2.close();
    }

    // 9. Posuvky ♭ a zápis B, B♭ (transpozice +1 bez capa).
    await p.click('#chords');
    await waitFor(p, `!!document.querySelector('.chord-pop:not(.hidden)')`);
    await p.click('.cp-reset');
    await p.click('.cp-plus');
    await p.waitForTimeout(50);
    const auto = (await chordTexts(p, lineSel(l1))).join(' ');
    await p.click('.chord-pop [data-pk="acc:sharp"]');
    await p.waitForTimeout(50);
    const sharp = (await chordTexts(p, lineSel(l1))).join(' ');
    await p.click('.chord-pop [data-pk="names:en"]');
    await p.click('.chord-pop [data-pk="acc:flat"]');
    await p.waitForTimeout(50);
    const flatEn = (await chordTexts(p, lineSel(l1))).join(' ');
    check('34: +1: podle tóniny Bm Ab Db, vždy ♯ A#m G# C#, anglicky ♭ Bbm Ab Db', auto === 'Bm Ab Db' && sharp === 'A#m G# C#' && flatEn === 'Bbm Ab Db', JSON.stringify({ auto, sharp, flatEn }));
    await p.click('.chord-pop [data-pk="names:cs"]');
    await p.click('.chord-pop [data-pk="acc:auto"]');
    await p.click('.cp-reset');
    check('34: po „Vrátit původní tóninu“ fokus na krokovači transpozice (+)', await p.evaluate(() => document.activeElement?.classList.contains('cp-plus')));

    // Přepsat akordy v písni: akordy v písni o +2, transpozice zobrazení 0, capo zůstane, toast, jedno Zpět vrátí vše.
    const kAll = () => p.evaluate(() => {
      const s = /** @type {any} */ (globalThis).lyriconDebug.song();
      return Object.keys(s.a).sort().map((v) => (s.a[v].k || []).map((/** @type {any} */ x) => x[1]).join(' ')).filter((x) => x).join(' | ');
    });
    const kBefore = await kAll();
    await p.click('.cp-plus');
    await p.click('.cp-plus');
    await p.selectOption('.cp-capo', '2');
    await p.click('.cp-rewrite');
    await p.waitForTimeout(100);
    const kAfter = await kAll();
    const rw = await p.evaluate((l1) => ({
      l1: (() => { const s = /** @type {any} */ (globalThis).lyriconDebug.song(); return (s.a[s.r[l1].m].k || []).map((/** @type {any} */ x) => x[1]).join(' '); })(),
      toast: document.getElementById('toast')?.textContent || '',
      t: document.querySelector('.cp-t')?.textContent, capo: /** @type {HTMLSelectElement | null} */ (document.querySelector('.cp-capo'))?.value,
    }), l1);
    check('34: Přepsat akordy: Am G C → Hm A D v písni, transpozice 0, capo 2 zůstane, toast s Vrátit',
      rw.l1 === 'Hm A D' && kAfter !== kBefore && rw.t === '0' && rw.capo === '2' && /Akordy jsou přepsané o \+2 půltóny\./.test(rw.toast),
      JSON.stringify({ kBefore, kAfter, rw }));
    await p.keyboard.press('Escape');
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Control+z');
    await p.waitForTimeout(100);
    check('34: Přepsat akordy: jedno Zpět vrátí všechny akordy v písni', (await kAll()) === kBefore, await kAll());
    await p.click('#chords');
    await waitFor(p, `!!document.querySelector('.chord-pop')`);
    await p.click('.cp-reset');
    await p.keyboard.press('Escape');

    // 10. Alt+Shift+K skryje a zobrazí akordy.
    await p.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    await p.keyboard.press('Alt+Shift+KeyK');
    await p.waitForTimeout(100);
    const hidden = await p.evaluate(() => ({ ch: document.querySelectorAll('.ch, .cs').length, btn: !document.getElementById('chords')?.classList.contains('hidden') }));
    await p.keyboard.press('Alt+Shift+KeyK');
    await p.waitForTimeout(100);
    const shownAgain = await p.$$eval('#editor .stress-layer .ch', (e) => e.length);
    check('34: Alt+Shift+K akordy skryje (tlačítko zůstane) a znovu zobrazí', hidden.ch === 0 && hidden.btn && shownAgain > 5, JSON.stringify({ hidden, shownAgain }));

    // 11. Oblíbené: řádek a kombinace s akordy.
    await p.evaluate(({ l1, l2, l5 }) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const s = D.song();
      D.act({ type: 'setHeart', variant: s.r[l1].m, h: true });
      D.act({ type: 'setHeart', variant: s.r[l5].m, h: true });
      const c = D.act({ type: 'addCombo', t: 'Verze A', m: { [l1]: s.r[l1].m, [l2]: s.r[l2].m } }).created[0];
      D.act({ type: 'setComboHeart', combo: c, h: true });
    }, { l1, l2, l5 });
    await view(p, 'f');
    await waitFor(p, `!document.getElementById('favs').classList.contains('hidden')`);
    const fav = await p.evaluate(() => ({
      main: document.querySelectorAll('#favs .fav-main .cs').length,
      combo: document.querySelectorAll('#favs .fav-combo-text .cs').length,
      empty: [...document.querySelectorAll('#favs .fav-main.empty')].map((b) => [b.querySelector('.cs .c')?.textContent || '', b.querySelector('.cs .t')?.textContent || '']),
    }));
    check('34: Oblíbené: řádek i kombinace s akordem nad textem', fav.main > 0 && fav.combo > 0, JSON.stringify(fav));
    check('34: Oblíbené: prázdný řádek s akordy ukáže akordy nad „(prázdný řádek)“', fav.empty.length === 1 && fav.empty[0][0] === 'C G' && fav.empty[0][1] === '(prázdný řádek)', JSON.stringify(fav.empty));
    await shot(p, 'ch06-oblibene-1280');
    await view(p, 'e');
    check('34: počítač bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- telefon 390, tmavý, dotyk ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    await addChords(p, ids);
    await waitFor(p, `document.querySelectorAll('#editor .stress-layer .ch').length > 5`);
    const bad = [];
    for (const lid of [ids[0], ids[1], ids[3]]) bad.push(...alignBad(await labelsIn(p, lineSel(lid))));
    const hs = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check('34: telefon 390: štítky nad písmeny (i zalomený řádek), bez vodorovného posuvu', bad.length === 0 && !hs, JSON.stringify({ bad, hs }));
    await shot(p, 'ch07-psani-390');
    await p.tap('#chords');
    await waitFor(p, `!!document.querySelector('.chord-pop:not(.hidden)')`);
    const pop = await p.evaluate(() => {
      const r = /** @type {HTMLElement} */ (document.querySelector('.chord-pop')).getBoundingClientRect();
      const small = [...document.querySelectorAll('.chord-pop button, .chord-pop select, .chord-pop .seg-opt')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && (b.width < 43.5 || b.height < 43.5);
      }).map((e) => e.className || e.tagName);
      return { left: r.left, right: r.right, bottom: r.bottom, small };
    });
    check('34: telefon: nabídka Akordy celá na obrazovce, ovládání aspoň 44 px', pop.left >= 0 && pop.right <= 390 && pop.small.length === 0, JSON.stringify(pop));
    await shot(p, 'ch08-nabidka-390');
    // Ťuknutí na neinteraktivní místo uvnitř nabídky a těsně vedle − a + ji nezavře.
    /** @type {string[]} */
    const tapClosed = [];
    for (const sel of ['.chord-pop .cp-title', '.chord-pop .cp-t', '.chord-pop .cp-row:not(.cp-switch) > span.cp-lab', '.chord-pop #cp-acc']) {
      await p.tap(sel);
      await p.waitForTimeout(50);
      if (!(await p.evaluate(() => !!document.querySelector('.chord-pop')))) {
        tapClosed.push(sel);
        await p.tap('#chords');
        await waitFor(p, `!!document.querySelector('.chord-pop')`);
      }
    }
    const tBefore = await p.textContent('.chord-pop .cp-t');
    for (const [sel, side] of /** @type {[string, number][]} */ ([['.cp-minus', -1], ['.cp-plus', 1]])) {
      const b = await p.evaluate((q) => {
        const r = /** @type {HTMLElement} */ (document.querySelector(q)).getBoundingClientRect();
        return { left: r.left, right: r.right, y: r.top + r.height / 2 };
      }, sel);
      await p.touchscreen.tap(side < 0 ? b.left - 3 : b.right + 3, b.y);
      await p.waitForTimeout(50);
      if (!(await p.evaluate(() => !!document.querySelector('.chord-pop')))) {
        tapClosed.push('vedle ' + sel);
        await p.tap('#chords');
        await waitFor(p, `!!document.querySelector('.chord-pop')`);
      }
    }
    const tAfter = await p.textContent('.chord-pop .cp-t');
    check('34: telefon: ťuknutí na nadpis, číslo transpozice, popisky i těsně vedle − a + nabídku nechá otevřenou (transpozice beze změny)',
      tapClosed.length === 0 && tBefore === tAfter, JSON.stringify({ tapClosed, tBefore, tAfter }));
    await p.tap('.cp-plus');
    await p.keyboard.press('Escape');
    await view(p, 'r');
    await waitFor(p, `!document.getElementById('reader').classList.contains('hidden')`);
    const rhs = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('#reader .cs')].some((c) => c.getBoundingClientRect().right > innerWidth + 1));
    check('34: telefon Čtení: sloupce akordů bez vodorovného posuvu', !rhs);
    await shot(p, 'ch09-cteni-390');
    check('34: telefon bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- forced-colors ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, forcedColors: 'active' });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    await addChords(p, ids);
    await waitFor(p, `document.querySelectorAll('#editor .stress-layer .ch').length > 5`);
    const fc = await p.evaluate((l1) => {
      const ch = /** @type {HTMLElement} */ (document.querySelector(`#editor [data-line="${l1}"] .stress-layer .ch`));
      const ta = /** @type {HTMLElement} */ (document.querySelector(`#editor [data-line="${l1}"] textarea`));
      const layer = /** @type {HTMLElement} */ (document.querySelector(`#editor [data-line="${l1}"] .stress-layer`));
      return { ch: getComputedStyle(ch).color, ta: getComputedStyle(ta).color, layer: getComputedStyle(layer).color, forced: matchMedia('(forced-colors: active)').matches };
    }, ids[0]);
    const vis = (/** @type {string} */ c) => !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(c);
    check('34: forced-colors: štítky i text řádku viditelné (systémové barvy), text vrstvy průhledný',
      fc.forced && vis(fc.ch) && vis(fc.ta) && !vis(fc.layer), JSON.stringify(fc));
    const r = alignBad(await labelsIn(p, lineSel(ids[0])));
    check('34: forced-colors: zarovnání štítků', r.length === 0, JSON.stringify(r));
    await shot(p, 'ch10-forced');
    check('34: forced-colors bez chyb v konzoli', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- výkon: 360 řádků × 4 akordy ----------
  // Počítač 1440 a telefon 390 zvlášť (na telefonu se víc řádků zalomí a štítky se posouvají častěji).
  for (const vp of PERF) {
    const ctx = await browser.newContext(vp.ctx);
    const { page: p, errors } = await open(ctx, fileUrl);
    await p.waitForSelector('.line .text');
    await p.evaluate(() => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      const old = D.song().p.map((/** @type {any} */ x) => x.i);
      const parts = [];
      for (let i = 0; i < 36; i++) parts.push({ t: 'Sloka ' + (i + 1), lines: Array.from({ length: 10 }, (_, j) => 'Když město spí a lampy svítí ' + i + ' ' + j) });
      D.act({ type: 'insertParts', index: 0, parts });
      for (const pid of old) D.act({ type: 'deletePart', part: pid });
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Performance.enable');
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((/** @type {any} */ m) => [m.name, m.value]));
    /** Medián překreslení (act + vynucený layout) a přepočtu stylu v ms. */
    const measure = async () => {
      const ms = [];
      const style = [];
      for (let i = 0; i < 9; i++) {
        const a = await metric();
        ms.push(await p.evaluate((i) => {
          const t0 = performance.now();
          /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setTitle', t: 'Výkon ' + i });
          const lines = document.querySelectorAll('#editor .line');
          void lines[lines.length - 1].getBoundingClientRect().top;
          return performance.now() - t0;
        }, i));
        await p.waitForTimeout(60);
        style.push(((await metric()).RecalcStyleDuration - a.RecalcStyleDuration) * 1000);
      }
      const med = (/** @type {number[]} */ x) => x.slice(1).sort((m, n) => m - n)[4];
      return { ms: med(ms), style: med(style) };
    };
    const without = await measure();
    // Akordy jednou operací (funkce místo op), ať příprava netrvá 360 překreslení.
    await p.evaluate(() => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act((/** @type {any} */ s) => {
        const a = { ...s.a };
        for (const part of s.p) for (const l of part.r) a[s.r[l].m] = { ...a[s.r[l].m], k: [[0, 'Am'], [5, 'G'], [12, 'C'], [22, 'E7']] };
        return { ...s, a };
      });
    });
    await waitFor(p, `document.querySelectorAll('#editor .line.has-chords').length === 360`);
    const withC = await measure();
    // Štítky jen u řádků blízko obrazovky; po posunu na konec je dostane i poslední řádek.
    const lazy = await p.evaluate(() => ({ painted: document.querySelectorAll('#editor .stress-layer').length, labels: document.querySelectorAll('#editor .stress-layer .ch').length }));
    await p.evaluate(() => /** @type {HTMLElement} */ ([...document.querySelectorAll('#editor .line')].pop()).scrollIntoView());
    await waitFor(p, `!!document.querySelector('#editor .line:last-of-type .stress-layer .ch') || [...document.querySelectorAll('#editor .line')].pop().querySelectorAll('.stress-layer .ch').length === 4`);
    check(`34: výkon ${vp.name}: štítky jen u řádků blízko obrazovky, po posunu na konec i u posledního řádku`, lazy.painted > 5 && lazy.painted < 120 && lazy.labels === lazy.painted * 4, JSON.stringify(lazy));
    const ratio = withC.ms / without.ms;
    console.log(`   výkon 360 řádků ${vp.name}: bez akordů ${without.ms.toFixed(1)} ms (styl ${without.style.toFixed(1)}), s akordy ${withC.ms.toFixed(1)} ms (styl ${withC.style.toFixed(1)}), poměr ${ratio.toFixed(2)}`);
    // Cíl +15 % platí pro klidný stroj; na sdíleném atlasu kontrola s rezervou na šum, čísla jdou do výpisu.
    check(`34: výkon ${vp.name}: překreslení 360 řádků × 4 akordy nejvýš +${Math.round((vp.max - 1) * 100)} % proti stejné písni bez akordů (cíl +15 %)`, ratio <= vp.max, `${without.ms.toFixed(1)} → ${withC.ms.toFixed(1)} ms`);
    check(`34: výkon ${vp.name} bez chyb v konzoli`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- zápis akordů (krok C) ----------
  await require('./smoke-chord-input.js')(t, { labelsIn, alignBad });
};
module.exports.labelsIn = labelsIn;
module.exports.alignBad = alignBad;
