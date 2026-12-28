// Smoke 32 – hlasování s iniciálami a Rozhodnuto (kapela krok b). Testovací píseň (4 řádky, třetí se
// čtyřmi variantami, kombinace „Verze A“) nahradí otevřenou píseň. Kontrolní body UX hlasování kap. 10:
// sólo bez iniciál jako dřív; s iniciálami hlas a jeho vzetí zpět; cizí hlas klepnutím nezmizí; převzetí
// hlasu bez jména s Vrátit; dialog Podepiš v kapelní písni; dialog Hlasy (Odebrat → v dialogu řádek „odebrán“ s Vrátit,
// poslední hlas zavře dialog a vrátí fokus na srdíčko); limit 20 hlasů; Rozhodnuto (✓ v Psaní, sbalené
// varianty, zamčené přepínače, Alt+↓, oprava textu, zrušení); Použít kombinaci zruší rozhodnutí s Vrátit;
// Oblíbené podle hlasů (pořadí, prosté srdíčko = 1, kombinace, volba jen v kartě); starý odkaz s prostým
// srdíčkem a `hb` bez `h`. Na 390 a 1280 px ve světlém i tmavém režimu: řádek akcí se vejde, text hlasů
// nepřekrývá ⛓, žádný vodorovný posuv. Jen sekce 32: SMOKE_ONLY=32.
'use strict';

/**
 * Nahradí otevřenou píseň testovací. Vrací ID řádků, variant a kombinace.
 * @param {any} page
 */
async function setup(page) {
  await page.waitForSelector('.line .text');
  return page.evaluate(() => {
    const D = /** @type {any} */ (globalThis).lyriconDebug;
    const old = D.song().p.map((/** @type {any} */ p) => p.i);
    D.act({
      type: 'insertParts', index: 0, parts: [{ t: 'Sloka 1', lines: [
        'Ráno se město probouzí pomalu', 'tramvaje zvoní, ulice spí', 'a já jdu domů s kytarou v ruce', 'a světla zhasínají',
      ] }],
    });
    for (const pid of old) D.act({ type: 'deletePart', part: pid });
    if (D.song().n) D.act({ type: 'setSongNote', n: '' });
    D.act({ type: 'setTitle', t: 'Nad městem svítá' });
    const [l1, l2, l3, l4] = D.song().p[0].r;
    D.act({ type: 'addVariant', line: l1, x: 'Ráno se město budí pomalu' });
    D.act({ type: 'addVariant', line: l2, x: 'tramvaje zvoní a město spí' });
    for (const x of ['a já se vracím s kytarou v dlani', 'jdu sám a kytara mi tíží ruku', 's kytarou v ruce se vracím domů']) D.act({ type: 'addVariant', line: l3, x });
    const s = D.song();
    const combo = D.act({ type: 'addCombo', t: 'Verze A', m: { [l1]: s.r[l1].v[1], [l3]: s.r[l3].v[1] } }).created[0];
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    return { l1, l2, l3, l4, v1: s.r[l1].v, v3: s.r[l3].v, v4: s.r[l4].m, combo };
  });
}

/** @param {any} page */
const songOf = (page) => page.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.song());

/** Varianta v písni. @param {any} page @param {string} vid */
const variant = async (page, vid) => (await songOf(page)).a[vid];

/** Panel Řádek pro řádek `lid` (klik do textu řádku v Psaní). @param {any} page @param {string} lid */
async function panel(page, lid) {
  await page.click(`#editor [data-line="${lid}"] .text`);
  await page.waitForSelector(`#panel [data-focus="decide:${lid}"], #panel [data-focus="undecide:${lid}"]`);
}

/** @param {any} page @param {string} key */
const focused = (page, key) => page.evaluate((k) => {
  const a = document.activeElement;
  return !!a && /** @type {HTMLElement} */ (a).dataset.focus === k;
}, key);

/** Prvky řádku akcí varianty se nepřekrývají a nevyčnívají z karty; stránka bez vodorovného posuvu. @param {any} page */
const layoutOk = (page) => page.evaluate(() => {
  const bad = [];
  for (const foot of document.querySelectorAll('#panel .variant:not(.hidden) .vfoot, #panel .combo-head')) {
    const card = /** @type {HTMLElement} */ (foot.closest('.variant, .combo-card')).getBoundingClientRect();
    const items = [...foot.children].filter((e) => /** @type {HTMLElement} */ (e).offsetParent !== null && e.getBoundingClientRect().width > 0);
    for (const el of items) {
      const r = el.getBoundingClientRect();
      if (r.left < card.left - 1 || r.right > card.right + 1) bad.push('mimo kartu: ' + el.className);
    }
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i].getBoundingClientRect();
        const b = items[j].getBoundingClientRect();
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(items[i].className + ' × ' + items[j].className);
      }
    }
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('vodorovný posuv ' + document.documentElement.scrollWidth);
  return bad;
});

/** Stav otevřeného dialogu Hlasy: řádky, řádky „odebrán“, fokus (aria-label), #live, lišta. @param {any} page */
const dialogState = (page) => page.evaluate(() => {
  const dlg = document.querySelector('dialog.votes-dialog');
  const a = document.activeElement;
  return {
    open: !!dlg && /** @type {HTMLDialogElement} */ (dlg).open,
    rows: dlg ? [...dlg.querySelectorAll('.votes-row')].map((x) => x.textContent) : [],
    removed: dlg ? dlg.querySelectorAll('.votes-row.removed').length : 0,
    focus: a && dlg && dlg.contains(a) ? a.getAttribute('aria-label') : a ? a.tagName : null,
    live: /** @type {HTMLElement} */ (document.getElementById('live')).textContent,
    toastHidden: /** @type {HTMLElement} */ (document.getElementById('toast')).classList.contains('hidden'),
    hb: /** @type {any} */ (undefined),
  };
});

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeVotes(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;

  // ---------- počítač 1280: celý tok ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    const ids = await setup(p);
    const { l1, l3, l4, v3, v4 } = ids;
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.setSign(''));

    // 1. Sólo bez iniciál: ♡ → ♥ (h:1 bez hb), žádný text hlasů, žádný dialog.
    await panel(p, l4);
    await p.click(`#panel [data-focus="heart:v:${v4}"]`);
    let v = await variant(p, v4);
    const solo = { h: v.h, hb: v.hb, votes: await p.$$eval('#panel .votes', (e) => e.length), dialog: await p.$$eval('dialog[open]', (e) => e.length),
      pressed: await p.getAttribute(`#panel [data-focus="heart:v:${v4}"]`, 'aria-pressed') };
    check('32: bez iniciál v sólo písni: srdíčko jako dřív (h:1 bez hb), žádný text hlasů ani dialog',
      solo.h === 1 && solo.hb === undefined && solo.votes === 0 && solo.dialog === 0 && solo.pressed === 'true', JSON.stringify(solo));
    await p.click(`#panel [data-focus="heart:v:${v4}"]`);
    check('32: bez iniciál druhé klepnutí srdíčko vypne', !(await variant(p, v4)).h);

    // 2. Iniciály TK: hlas s iniciálami, jen můj hlas → žádný text; druhé klepnutí → h i hb pryč.
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.setSign('TK'));
    await p.click(`#panel [data-focus="heart:v:${v4}"]`);
    v = await variant(p, v4);
    const title = await p.getAttribute(`#panel [data-focus="heart:v:${v4}"]`, 'title');
    check('32: s iniciálami TK: ♡ → hb ["TK"], text hlasů se neukáže, title „Tvůj hlas (TK)“',
      v.h === 1 && JSON.stringify(v.hb) === '["TK"]' && (await p.$$eval('#panel .votes', (e) => e.length)) === 0 && title === 'Tvůj hlas (TK)', JSON.stringify({ v, title }));
    await p.click(`#panel [data-focus="heart:v:${v4}"]`);
    v = await variant(p, v4);
    check('32: druhé klepnutí vezme hlas zpět (h i hb pryč)', !v.h && v.hb === undefined, JSON.stringify(v));

    // 3. Cizí hlas JN: prázdné zlaté srdíčko, „1 · JN“; klepnutí přidá TK, znovu vezme jen TK.
    const vb = v3[1];
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setVote', variant: id, by: 'JN', on: true }), vb);
    await panel(p, l3);
    const heart = `#panel [data-focus="heart:v:${vb}"]`;
    const st3 = await p.evaluate((sel) => {
      const b = /** @type {HTMLElement} */ (document.querySelector(sel));
      const t = document.querySelector(sel.replace('heart:', 'votes:'));
      return { cls: b.className, pressed: b.getAttribute('aria-pressed'), text: t && t.textContent, color: getComputedStyle(b).color, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() };
    }, heart);
    check('32: varianta s hlasem JN (já TK): srdíčko prázdné zlaté, „1 · JN“, aria-pressed false',
      st3.cls.includes('others') && !st3.cls.includes(' on') && st3.pressed === 'false' && st3.text === '1 · JN', JSON.stringify(st3));
    await p.click(heart);
    const st3b = { hb: (await variant(p, vb)).hb, text: await p.textContent(`#panel [data-focus="votes:v:${vb}"]`), pressed: await p.getAttribute(heart, 'aria-pressed') };
    check('32: klepnutí přidá můj hlas: ["JN","TK"], „2 · ty, JN“, aria-pressed true',
      JSON.stringify(st3b.hb) === '["JN","TK"]' && st3b.text === '2 · ty, JN' && st3b.pressed === 'true', JSON.stringify(st3b));
    await shot(p, 'kh1-1280-panel-hlasy');
    await p.click(heart);
    check('32: další klepnutí vezme jen můj hlas, JN zůstane', JSON.stringify((await variant(p, vb)).hb) === '["JN"]');

    // 4. Prosté srdíčko + TK: „1 · bez jména“; klepnutí převezme hlas s Vrátit, Vrátit → prosté h.
    const vc = v3[2];
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setHeart', variant: id, h: true }), vc);
    const anonText = await p.textContent(`#panel [data-focus="votes:v:${vc}"]`);
    await p.click(`#panel [data-focus="heart:v:${vc}"]`);
    const took = { hb: (await variant(p, vc)).hb, toast: await p.textContent('#toast') };
    check('32: prosté srdíčko s iniciálami: „1 · bez jména“, klepnutí → hb ["TK"] a lišta s Vrátit',
      anonText === '1 · bez jména' && JSON.stringify(took.hb) === '["TK"]' && /Srdíčko bez jména je teď tvůj hlas \(TK\)\..*Vrátit/.test(took.toast), JSON.stringify({ anonText, took }));
    await p.click('#toast button:has-text("Vrátit")');
    v = await variant(p, vc);
    check('32: Vrátit → zase prosté srdíčko bez jména', v.h === 1 && v.hb === undefined, JSON.stringify(v));

    // 5. Kapelní píseň (hlas JN) bez iniciál: dialog Podepiš; Hlasovat až s písmenem; „tk“ → TK a hlas.
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.setSign(''));
    await panel(p, l4);
    await p.click(`#panel [data-focus="heart:v:${v4}"]`);
    await p.waitForSelector('dialog.sign-dialog[open]');
    const dlg5 = await p.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('dialog.sign-dialog'));
      const ok = /** @type {HTMLButtonElement} */ ([...d.querySelectorAll('button')].find((b) => b.textContent === 'Hlasovat'));
      return { anon: [...d.querySelectorAll('button')].some((b) => b.textContent === 'Bez jména'), disabled: ok.disabled, focus: document.activeElement === d.querySelector('input') };
    });
    check('32: kapelní píseň bez iniciál: dialog Podepiš svůj hlas, Bez jména, Hlasovat zakázané, fokus v poli',
      dlg5.anon && dlg5.disabled && dlg5.focus, JSON.stringify(dlg5));
    await shot(p, 'kh2-1280-podpis');
    await p.keyboard.type('tk');
    const enabled = await p.evaluate(() => {
      const d = /** @type {HTMLElement} */ (document.querySelector('dialog.sign-dialog'));
      return { val: /** @type {HTMLInputElement} */ (d.querySelector('input')).value, ok: !(/** @type {HTMLButtonElement} */ ([...d.querySelectorAll('button')].find((b) => b.textContent === 'Hlasovat'))).disabled };
    });
    await p.keyboard.press('Enter');
    await waitFor(p, `!document.querySelector('dialog.sign-dialog')`);
    const signed = { sign: await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.sign().sign), hb: (await variant(p, v4)).hb, stored: await p.evaluate(() => localStorage.getItem('lyricon:sign')) };
    check('32: „tk“ → TK, Enter = Hlasovat: iniciály uložené (lyricon:sign) a hlas zapsaný, fokus zpět na srdíčko',
      enabled.val === 'TK' && enabled.ok && signed.sign === 'TK' && JSON.stringify(signed.hb) === '["TK"]' && /podpis=TK$/.test(signed.stored || '') &&
      await focused(p, `heart:v:${v4}`), JSON.stringify({ enabled, signed }));
    await p.click(`#panel [data-focus="heart:v:${v4}"]`);
    check('32: s uloženými iniciálami se dialog podruhé neukáže', (await p.$$eval('dialog[open]', (e) => e.length)) === 0 && !(await variant(p, v4)).h);
    // Varianta se jmény bez iniciál: místo Bez jména Zrušit; Esc nic nezmění.
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.setSign(''));
    await panel(p, l3);
    await p.click(heart);
    await p.waitForSelector('dialog.sign-dialog[open]');
    const names = await p.evaluate(() => [...document.querySelectorAll('dialog.sign-dialog button')].map((b) => b.textContent));
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('dialog.sign-dialog')`);
    check('32: varianta s jmény bez iniciál: dialog má Zrušit místo Bez jména, Esc nic nezmění',
      names.join() === 'Zrušit,Hlasovat' && JSON.stringify((await variant(p, vb)).hb) === '["JN"]', names.join());
    // Alt+L v řádku Psaní: po dialogu Podepiš (Esc) fokus zpět do textu řádku (UX kontrola D2).
    await p.click(`#editor [data-line="${l3}"] .text`);
    await p.keyboard.press('Alt+KeyL');
    await p.waitForSelector('dialog.sign-dialog[open]');
    // Nápověda „např. TK“ se do pole vejde celá a bez verzálek (D3).
    const ph = await p.evaluate(() => {
      const i = /** @type {HTMLInputElement} */ (document.querySelector('dialog.sign-dialog .sign-input'));
      const cs = getComputedStyle(i);
      const span = document.createElement('span');
      span.style.font = cs.font;
      span.style.whiteSpace = 'pre';
      span.textContent = i.placeholder;
      document.body.appendChild(span);
      const need = span.getBoundingClientRect().width;
      span.remove();
      return { need: Math.round(need), room: Math.round(i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)), tt: getComputedStyle(i, '::placeholder').textTransform };
    });
    check('32: pole iniciál: „např. TK“ se vejde a nápověda není verzálkami', ph.need <= ph.room && ph.tt === 'none', JSON.stringify(ph));
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('dialog.sign-dialog')`);
    await waitFor(p, `document.activeElement && document.activeElement.dataset.focus === ${JSON.stringify('line:' + l3)}`, 2000).catch(() => {});
    check('32: Alt+L bez iniciál: po Esc v dialogu Podepiš fokus zpět v textu řádku', await focused(p, `line:${l3}`));
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.setSign('TK'));

    // 6. Dialog Hlasy: Odebrat JN, Vrátit na stejné místo; poslední hlas zavře dialog, fokus na srdíčko.
    await p.evaluate((id) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      for (const by of ['PM', 'TK']) D.act({ type: 'setVote', variant: id, by, on: true });
    }, vb);
    await panel(p, l3);
    await p.click(`#panel [data-focus="votes:v:${vb}"]`);
    await p.waitForSelector('dialog.votes-dialog[open]');
    const rows = await p.$$eval('dialog.votes-dialog .votes-row', (e) => e.map((x) => x.textContent));
    check('32: dialog Hlasy: TK (ty) první, pak JN a PM', rows.length === 3 && /^TK \(ty\)/.test(rows[0]) && /^JN/.test(rows[1]) && /^PM/.test(rows[2]), rows.join(' | '));
    await shot(p, 'kh3-1280-hlasy');
    // Odebrat v otevřeném dialogu: řádek „odebrán“ na stejném místě s Vrátit, fokus na něm, lišta se neukáže.
    await p.click('dialog.votes-dialog button[aria-label="Odebrat hlas JN"]');
    await waitFor(p, `document.getElementById('live').textContent === 'Hlas JN odebrán.'`, 2000).catch(() => {});
    const after6 = await dialogState(p);
    after6.hb = (await variant(p, vb)).hb;
    check('32: Odebrat JN v dialogu: na místě JN „Hlas JN odebrán.“ + Vrátit (fokus), ohlášeno, lišta se neukáže',
      JSON.stringify(after6.hb) === '["PM","TK"]' && after6.rows[1] === 'Hlas JN odebrán.Vrátit' && after6.removed === 1 &&
      after6.focus === 'Vrátit hlas JN' && after6.live === 'Hlas JN odebrán.' && after6.toastHidden, JSON.stringify(after6));
    await p.keyboard.press('Enter');
    await waitFor(p, `document.getElementById('live').textContent === 'Hlas JN vrácen.'`, 2000).catch(() => {});
    const back6 = await dialogState(p);
    back6.hb = (await variant(p, vb)).hb;
    check('32: Vrátit v dialogu: JN zpět na stejné místo, dialog zůstane otevřený, fokus na Odebrat JN, ohlášeno „Hlas JN vrácen.“',
      JSON.stringify(back6.hb) === '["JN","PM","TK"]' && back6.open && /^JN/.test(back6.rows[1]) && back6.removed === 0 && back6.focus === 'Odebrat hlas JN' &&
      back6.live === 'Hlas JN vrácen.', JSON.stringify(back6));
    await p.click('dialog.votes-dialog button[aria-label="Odebrat hlas JN"]');
    await p.click('dialog.votes-dialog button[aria-label="Odebrat hlas PM"]');
    const two6 = await dialogState(p);
    check('32: další Odebrat nahradí předchozí řádek „odebrán“ (JN platí, Vrátit jen PM)',
      two6.removed === 1 && two6.rows.length === 2 && two6.rows[1] === 'Hlas PM odebrán.Vrátit' && two6.focus === 'Vrátit hlas PM', JSON.stringify(two6));
    await p.click('dialog.votes-dialog button:has-text("Hotovo")');
    await waitFor(p, `!document.querySelector('dialog.votes-dialog')`);
    const toast6 = await p.textContent('#toast');
    await p.click('#toast button:has-text("Vrátit")');
    check('32: zavření dialogu s nevráceným odebráním → lišta „Hlas PM odebrán.“, Vrátit vrátí PM',
      /Hlas PM odebrán\./.test(toast6) && JSON.stringify((await variant(p, vb)).hb) === '["PM","TK"]', JSON.stringify({ toast6 }));
    await p.click(`#panel [data-focus="votes:v:${vb}"]`);
    await p.waitForSelector('dialog.votes-dialog[open]');
    await p.click('dialog.votes-dialog button:has-text("Odebrat můj hlas")');
    const mine6 = await dialogState(p);
    check('32: Odebrat můj hlas v dialogu: fokus na Přidat můj hlas, bez řádku „odebrán“',
      mine6.open && mine6.focus === 'Přidat můj hlas' && mine6.removed === 0 && JSON.stringify((await variant(p, vb)).hb) === '["PM"]', JSON.stringify(mine6));
    // Přidat můj hlas v dialogu: tlačítko zmizí, fokus zůstane v dialogu na Odebrat můj hlas.
    await p.keyboard.press('Enter');
    await waitFor(p, `document.getElementById('live').textContent === 'Hlas přidán, 2 hlasy.'`, 2000).catch(() => {});
    const add6 = await dialogState(p);
    check('32: Přidat můj hlas v dialogu: řádek „TK (ty)“, fokus na Odebrat můj hlas, ohlášeno „Hlas přidán, 2 hlasy.“',
      add6.open && /^TK \(ty\)/.test(add6.rows[0]) && add6.focus === 'Odebrat můj hlas' && add6.live === 'Hlas přidán, 2 hlasy.' &&
      JSON.stringify((await variant(p, vb)).hb) === '["PM","TK"]', JSON.stringify(add6));
    await p.keyboard.press('Enter');
    await p.click('dialog.votes-dialog button[aria-label="Odebrat hlas PM"]');
    await waitFor(p, `!document.querySelector('dialog.votes-dialog')`);
    await waitFor(p, `document.activeElement && document.activeElement.dataset.focus === ${JSON.stringify('heart:v:' + vb)}`, 2000).catch(() => {});
    check('32: odebrání posledního hlasu zavře dialog, lišta „Hlas PM odebrán.“, fokus na srdíčko varianty',
      !(await variant(p, vb)).h && /Hlas PM odebrán\./.test(await p.textContent('#toast')) && await focused(p, `heart:v:${vb}`));

    // Převzetí hlasu bez jména v dialogu: bez lišty, řádek bez jména zůstane jako „je teď tvůj hlas“ s Vrátit.
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setHeart', variant: id, h: true }), vb);
    await p.click(`#panel [data-focus="votes:v:${vb}"]`);
    await p.waitForSelector('dialog.votes-dialog[open]');
    await p.keyboard.press('Enter');
    const tookLive = 'Hlas přidán, 1 hlas. Srdíčko bez jména je teď tvůj hlas.';
    await waitFor(p, `document.getElementById('live').textContent === ${JSON.stringify(tookLive)}`, 2000).catch(() => {});
    const took6 = await dialogState(p);
    took6.hb = (await variant(p, vb)).hb;
    check('32: Přidat můj hlas u srdíčka bez jména v dialogu: „TK (ty)“ nahoře, pod ním „Srdíčko bez jména je teď tvůj hlas.“ + Vrátit, fokus na Odebrat můj hlas, ohlášeno, lišta se neukáže',
      took6.open && JSON.stringify(took6.hb) === '["TK"]' && took6.rows.length === 2 && /^TK \(ty\)/.test(took6.rows[0]) &&
      took6.rows[1] === 'Srdíčko bez jména je teď tvůj hlas.Vrátit' && took6.removed === 1 && took6.focus === 'Odebrat můj hlas' &&
      took6.live === tookLive && took6.toastHidden, JSON.stringify(took6));
    await p.click('dialog.votes-dialog button[aria-label="Vrátit hlas bez jména"]');
    await waitFor(p, `document.getElementById('live').textContent === 'Hlas bez jména vrácen.'`, 2000).catch(() => {});
    const untook6 = await dialogState(p);
    const vu = await variant(p, vb);
    check('32: Vrátit převzetí v dialogu: zase prosté srdíčko, řádek „bez jména · Odebrat“, fokus na Přidat můj hlas, ohlášeno „Hlas bez jména vrácen.“',
      untook6.open && vu.h === 1 && vu.hb === undefined && untook6.rows.length === 1 && /^bez jména/.test(untook6.rows[0]) &&
      untook6.removed === 0 && untook6.focus === 'Přidat můj hlas' && untook6.live === 'Hlas bez jména vrácen.', JSON.stringify({ untook6, vu }));
    await p.keyboard.press('Enter');
    await p.click('dialog.votes-dialog button:has-text("Hotovo")');
    await waitFor(p, `!document.querySelector('dialog.votes-dialog')`);
    const toastTook = await p.textContent('#toast');
    await p.click('#toast button:has-text("Vrátit")');
    const vt = await variant(p, vb);
    check('32: zavření dialogu s nevráceným převzetím → lišta „Srdíčko bez jména je teď tvůj hlas (TK).“, Vrátit vrátí prosté srdíčko',
      /Srdíčko bez jména je teď tvůj hlas \(TK\)\./.test(toastTook) && vt.h === 1 && vt.hb === undefined, JSON.stringify({ toastTook, vt }));
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setHeart', variant: id, h: false }), vb);

    // Překreslení dialogu změnou odjinud: fokus zůstane na stejném tlačítku, a když zmizí, ve stejném řádku.
    await p.evaluate((id) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      for (const by of ['JN', 'PM', 'TK']) D.act({ type: 'setVote', variant: id, by, on: true });
    }, vb);
    await p.click(`#panel [data-focus="votes:v:${vb}"]`);
    await p.waitForSelector('dialog.votes-dialog[open]');
    await p.focus('dialog.votes-dialog button[aria-label="Odebrat hlas PM"]');
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setVote', variant: id, by: 'JN', on: false }), vb);
    await waitFor(p, `document.querySelectorAll('dialog.votes-dialog .votes-row').length === 2`, 2000).catch(() => {});
    const rp1 = await dialogState(p);
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setVote', variant: id, by: 'PM', on: false }), vb);
    await waitFor(p, `document.querySelectorAll('dialog.votes-dialog .votes-row').length === 1`, 2000).catch(() => {});
    const rp2 = await dialogState(p);
    check('32: překreslení otevřeného dialogu Hlasy (JN odebrán jinde): fokus zůstane na Odebrat hlas PM; PM odebrán jinde → fokus na tlačítko ve stejném řádku (Odebrat můj hlas)',
      rp1.open && rp1.rows.length === 2 && rp1.focus === 'Odebrat hlas PM' && rp2.open && rp2.rows.length === 1 && rp2.focus === 'Odebrat můj hlas', JSON.stringify({ rp1, rp2 }));
    await p.click('dialog.votes-dialog button:has-text("Hotovo")');
    await waitFor(p, `!document.querySelector('dialog.votes-dialog')`);
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setHeart', variant: id, h: false }), vb);

    // 7. 20 hlasů: 21. klepnutí → lišta, beze změny.
    await p.evaluate((id) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      for (const l of 'ABCDEFGHIJKLMNOPQRS'.split('').concat(['ZZ'])) D.act({ type: 'setVote', variant: id, by: l + 'X', on: true });
    }, vb);
    await p.click(heart);
    check('32: 20 hlasů: 21. klepnutí → „nejvýš 20 hlasů“, beze změny',
      (await variant(p, vb)).hb.length === 20 && !(await variant(p, vb)).hb.includes('TK') && /nejvýš 20 hlasů/.test(await p.textContent('#toast')));
    const wide = await layoutOk(p);
    check('32: 1280: 20 hlasů – text hlasů zkrácený „+N“, řádek akcí se nepřekrývá', wide.length === 0 && /\+17$/.test(await p.textContent(`#panel [data-focus="votes:v:${vb}"]`)), wide.join(' | '));
    await p.evaluate((id) => /** @type {any} */ (globalThis).lyriconDebug.act({ type: 'setHeart', variant: id, h: false }), vb);

    // 8. Rozhodnuto.
    await panel(p, l3);
    const m3 = (await songOf(p)).r[l3].m;
    await p.click(`#panel [data-focus="decide:${l3}"]`);
    const st8 = await p.evaluate(({ lid }) => {
      const s = /** @type {any} */ (globalThis).lyriconDebug.song();
      const count = document.querySelector(`#editor [data-line="${lid}"] .count`);
      return {
        canon: LC.canon.stringify(s).includes(`"${lid}":{"m":"${s.r[lid].m}","v":${JSON.stringify(s.r[lid].v)},"d":1}`),
        decided: !!count && count.classList.contains('decided') && !!count.querySelector('svg'), label: count && count.getAttribute('aria-label'),
        hidden: document.querySelectorAll('#panel .variant.hidden').length, bar: (document.querySelector('#panel .decided-bar') || {}).textContent,
        focus: /** @type {HTMLElement} */ (document.activeElement).dataset.focus,
      };
    }, { lid: l3 });
    check('32: Rozhodnuto: d:1 v kanonickém JSON, ✓ v Psaní, 3 ostatní varianty sbalené, pruh, fokus na Zrušit rozhodnutí',
      st8.canon && st8.decided && /rozhodnuto, 4 varianty/.test(st8.label) && st8.hidden === 3 && /Rozhodnuto: používá se varianta 1\./.test(st8.bar) && st8.focus === 'undecide:' + l3, JSON.stringify(st8));
    await shot(p, 'kh4-1280-rozhodnuto');
    await p.click(`#panel [data-focus="others:${l3}"]`);
    const lock = await p.evaluate((vid) => {
      const r = /** @type {HTMLInputElement} */ (document.querySelector(`#panel [data-focus="main:${vid}"]`));
      const desc = document.getElementById(r.getAttribute('aria-describedby') || '-');
      // Pořadí: používaná karta, tlačítko Ostatní varianty, pak ostatní karty (UX kontrola D4).
      const order = [...document.querySelectorAll('#panel .variant, #panel .others-toggle')].map((e) => (e.classList.contains('others-toggle') ? 'T' : e.classList.contains('main') ? 'M' : 'v')).join('');
      return { dis: r.getAttribute('aria-disabled'), vis: r.offsetParent !== null, desc: desc && desc.textContent, order, focus: /** @type {HTMLElement} */ (document.activeElement).dataset.focus };
    }, v3[1]);
    check('32: rozhodnutý řádek: používaná karta, pod ní Ostatní varianty (fokus zůstane), pak ostatní; zamčený přepínač popsaný textem pruhu',
      lock.order === 'MTvvv' && lock.focus === 'others:' + l3 && /^Rozhodnuto: používá se varianta 1\.$/.test(lock.desc || ''), JSON.stringify(lock));
    await p.click(`#panel [data-variant="${v3[1]}"] .radio`, { force: true });
    const after8 = { m: (await songOf(p)).r[l3].m, toast: await p.textContent('#toast') };
    check('32: rozbalené ostatní varianty: přepínač aria-disabled, klik nic nepřepne a ukáže „Řádek je rozhodnutý.“',
      lock.dis === 'true' && lock.vis && after8.m === m3 && /Řádek je rozhodnutý\./.test(after8.toast), JSON.stringify({ lock, after8 }));
    // Rozbalení platí do změny panelu: jiný řádek a zpět → zase sbalené.
    await panel(p, l1);
    await panel(p, l3);
    const fold8 = await p.evaluate((lid) => ({
      hidden: document.querySelectorAll('#panel .variant.hidden').length,
      exp: (document.querySelector(`#panel [data-focus="others:${lid}"]`) || {}).getAttribute('aria-expanded'),
    }), l3);
    check('32: rozbalené ostatní varianty se po přepnutí na jiný řádek a zpět sbalí', fold8.hidden === 3 && fold8.exp === 'false', JSON.stringify(fold8));
    await p.click(`#editor [data-line="${l3}"] .text`);
    await p.keyboard.press('Alt+ArrowDown');
    const alt = { m: (await songOf(p)).r[l3].m, toast: await p.textContent('#toast') };
    await p.keyboard.press('End');
    await p.keyboard.type(' x');
    const edited = (await songOf(p));
    check('32: Alt+↓ na rozhodnutém řádku nic nepřepne (lišta se Zrušit rozhodnutí); oprava textu d nechá',
      alt.m === m3 && /Řádek je rozhodnutý\.Zrušit rozhodnutí/.test(alt.toast) && edited.r[l3].d === 1 && / x$/.test(edited.a[m3].x), JSON.stringify(alt));
    await p.keyboard.press('Backspace');
    await p.keyboard.press('Backspace');
    await p.click(`#panel [data-focus="undecide:${l3}"]`);
    const und = await p.evaluate(({ lid, vid }) => ({
      d: /** @type {any} */ (globalThis).lyriconDebug.song().r[lid].d,
      hidden: document.querySelectorAll('#panel .variant.hidden').length,
      focus: /** @type {HTMLElement} */ (document.activeElement).dataset.focus === 'main:' + vid,
    }), { lid: l3, vid: m3 });
    check('32: Zrušit rozhodnutí → d pryč, varianty rozbalené, fokus na přepínač používané varianty', und.d === undefined && und.hidden === 0 && und.focus, JSON.stringify(und));

    // 9. Použít kombinaci, která mění rozhodnutý řádek: d pryč, lišta s počtem, Vrátit vrátí m i d.
    await panel(p, l1);
    await p.click(`#panel [data-focus="decide:${l1}"]`);
    const before9 = (await songOf(p)).r[l1];
    await p.click(`#editor .chip[data-combo="${ids.combo}"]`);
    await waitFor(p, `!!document.querySelector('#editor .chip.on[data-combo="${ids.combo}"]')`);
    const after9 = { line: (await songOf(p)).r[l1], toast: await p.textContent('#toast'), chipFocus: await p.evaluate((c) => !!document.activeElement && document.activeElement.matches(`.chip[data-combo="${c}"]`), ids.combo) };
    await p.click('#toast button:has-text("Vrátit")');
    const back9 = (await songOf(p)).r[l1];
    check('32: Použít kombinaci měnící rozhodnutý řádek: d pryč, „Použito. Rozhodnutí zrušeno u 1 řádku.“, fokus na čipu, Vrátit vrátí m i d',
      before9.d === 1 && after9.line.d === undefined && after9.line.m !== before9.m && /Použito\. Rozhodnutí zrušeno u 1 řádku\./.test(after9.toast) && after9.chipFocus &&
      back9.d === 1 && back9.m === before9.m, JSON.stringify({ before9, after9, back9 }));

    // 10. Oblíbené podle hlasů.
    await p.evaluate(({ v1, v3, combo, l1 }) => {
      const D = /** @type {any} */ (globalThis).lyriconDebug;
      D.act({ type: 'setDecided', line: l1, d: false });
      for (const by of ['JN', 'PM', 'TK']) D.act({ type: 'setVote', variant: v3[1], by, on: true });
      for (const by of ['JN', 'PM']) D.act({ type: 'setVote', combo, by, on: true });
      D.act({ type: 'setHeart', variant: v3[3], h: true });
      for (const by of ['JN', 'TK']) D.act({ type: 'setVote', variant: v1[0], by, on: true });
    }, ids);
    await p.click('[data-view="f"]:visible');
    await p.click('[data-focus="fav-sort:v"]');
    await p.waitForSelector('#favs .fav-votes');
    const order = await p.$$eval('#favs .fav-vote', (e) => e.map((x) => /** @type {HTMLElement} */ (x).querySelector('.fav-n').textContent + ' ' + /** @type {HTMLElement} */ (x).querySelector('.fav-vote-text').textContent));
    check('32: Oblíbené podle hlasů: od nejvíc hlasů, při shodě v pořadí písně, kombinace v seznamu, prosté srdíčko = 1',
      order.join(' | ') === '3 a já se vracím s kytarou v dlani | 2 Verze A (kombinace, 2 řádky) | 2 Ráno se město probouzí pomalu | 1 jdu sám a kytara mi tíží ruku | 1 s kytarou v ruce se vracím domů', order.join(' | '));
    await shot(p, 'kh5-1280-oblibene');
    await p.click('[data-view="e"]:visible');
    await p.click('[data-view="f"]:visible');
    const kept = await p.$$eval('#favs .fav-votes', (e) => e.length);
    await p.evaluate(() => /** @type {any} */ (globalThis).lyriconDebug.flush());
    const { page: p2 } = await open(ctx, p.url());
    await p2.click('[data-view="f"]:visible');
    await waitFor(p2, `document.querySelectorAll('#favs .fav-part, #favs .fav-votes').length > 0`);
    const fresh = await p2.evaluate(() => ({ list: document.querySelectorAll('#favs .fav-votes').length, song: document.querySelectorAll('#favs .fav-part').length }));
    check('32: volba Podle hlasů přežije přepnutí pohledu, nová karta začne V písni', kept === 1 && fresh.list === 0 && fresh.song > 0, JSON.stringify({ kept, fresh }));
    await p2.close();
    await p.click('[data-focus="fav-sort:s"]');
    check('32: konzole bez chyb (1280)', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- starý odkaz s prostým srdíčkem a hb bez h ----------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const { page: p, errors } = await open(ctx, fileUrl);
    const frag = await p.evaluate(() => LC.codec.encodeSync(/** @type {any} */ ({
      id: 'k3j9x2qa7m', t: 'Starý odkaz', u: 1766700000000, nx: 7,
      p: [{ i: '1', t: 'Sloka', r: ['2'] }], r: { '2': { m: '3', v: ['3', '4'] } },
      a: { '3': { x: 'prosté srdíčko', h: 1 }, '4': { x: 'srdíčko vypnuté starší verzí', hb: ['JN'] } },
    })));
    const { page: q, errors: e2 } = await open(ctx, fileUrl.split('#')[0] + '#' + frag);
    await q.click('#editor [data-line="2"] .text');
    await q.waitForSelector('#panel [data-focus="heart:v:3"]');
    const old = await q.evaluate(() => ({
      notice: (document.getElementById('notice') || { textContent: '' }).textContent,
      pressed: document.querySelector('#panel [data-focus="heart:v:3"]').getAttribute('aria-pressed'),
      votes: document.querySelectorAll('#panel .votes').length,
      hb: /** @type {any} */ (globalThis).lyriconDebug.song().a['4'].hb,
      mark: !!document.querySelector('#editor [data-line="2"] .mark svg') && !document.querySelector('#editor [data-line="2"] .mark-n'),
    }));
    check('32: starý odkaz s prostým srdíčkem a hb bez h: otevře se bez varování, srdíčko = 1 hlas (bez iniciál moje, bez textu)',
      !/varování|neplatn|zahozen/i.test(old.notice) && old.pressed === 'true' && old.votes === 0 && old.mark && LC_canonNoHb(await q.evaluate(() => LC.canon.stringify(/** @type {any} */ (globalThis).lyriconDebug.song()))),
      JSON.stringify(old));
    check('32: konzole bez chyb (starý odkaz)', errors.length + e2.length === 0, errors.concat(e2).join(' | '));
    await ctx.close();
  }

  // ---------- 390 a 1280 × světlý / tmavý: rozložení a snímky ----------
  for (const [w, hgt, mobile] of [[390, 844, true], [1280, 900, false]]) {
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1, colorScheme: scheme });
      const { page: p, errors } = await open(ctx, fileUrl);
      const ids = await setup(p);
      await p.evaluate(({ v3, l3, combo }) => {
        const D = /** @type {any} */ (globalThis).lyriconDebug;
        D.setSign('TK');
        for (const by of ['TK', 'JN', 'PM', 'AB', 'CD']) D.act({ type: 'setVote', variant: v3[1], by, on: true });
        D.act({ type: 'setVote', variant: v3[2], by: 'JN', on: true });
        D.act({ type: 'setHeart', variant: v3[3], h: true });
        for (const by of ['JN', 'PM']) D.act({ type: 'setVote', combo, by, on: true });
        D.act({ type: 'setUi', ui: { s: l3 } });
      }, ids);
      const tag = `${w}-${scheme}`;
      if (mobile) {
        await p.tap(`#editor [data-line="${ids.l3}"] .text`);
        await p.tap(`#editor [data-line="${ids.l3}"] .more`);
        await p.waitForSelector('body.sheet-open');
      } else await panel(p, ids.l3);
      await p.waitForSelector(`#panel [data-focus="votes:v:${ids.v3[1]}"]`);
      const lay = await layoutOk(p);
      const sizes = mobile ? await p.$$eval('#panel .variant .vfoot .heart, #panel .variant .vfoot .votes, #panel .decide', (e) => e.map((x) => Math.round(x.getBoundingClientRect().height))) : [];
      check(`32: ${tag}: panel Řádek s hlasy – akce se nepřekrývají ani nevyčnívají, žádný vodorovný posuv${mobile ? ', cíle 44 px' : ''}`,
        lay.length === 0 && sizes.every((x) => x >= 44), lay.join(' | ') + ' ' + sizes.join(','));
      await shot(p, `kh6-${tag}-panel`);
      await p.click(`#panel [data-focus="decide:${ids.l3}"]`);
      await p.waitForSelector(`#panel [data-focus="undecide:${ids.l3}"]`);
      const lay2 = await layoutOk(p);
      check(`32: ${tag}: rozhodnutý řádek – pruh, ✓ Rozhodnuto u karty, bez překryvů`, lay2.length === 0 && !!(await p.$('#panel .decided-tag')), lay2.join(' | '));
      await shot(p, `kh7-${tag}-rozhodnuto`);
      // Varianta je mezi sbalenými ostatními variantami rozhodnutého řádku: nejdřív rozbalit.
      await p.click(`#panel [data-focus="others:${ids.l3}"]`);
      await p.click(`#panel [data-focus="votes:v:${ids.v3[1]}"]`);
      await p.waitForSelector('dialog.votes-dialog[open]');
      const dlg = await p.evaluate(() => {
        const r = /** @type {HTMLElement} */ (document.querySelector('dialog.votes-dialog')).getBoundingClientRect();
        return { left: r.left, right: innerWidth - r.right, scroll: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      // Telefon: spodní list přes celou šířku jako ostatní dialogy; počítač: malý dialog s okraji.
      check(`32: ${tag}: dialog Hlasy se vejde (${mobile ? 'spodní list přes šířku' : 'okraje ≥ 16 px'})`,
        (mobile ? dlg.left >= 0 && dlg.right >= 0 : dlg.left >= 15 && dlg.right >= 15) && !dlg.scroll, JSON.stringify(dlg));
      await shot(p, `kh8-${tag}-dialog`);
      // Odebrat v dialogu (UX kontrola B1): Vrátit je v dialogu, viditelné a klepnutelné, lišta pod listem není.
      await p.click('dialog.votes-dialog button[aria-label="Odebrat hlas JN"]');
      const rm = await dialogState(p);
      const hit = await p.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.querySelector('dialog.votes-dialog .votes-row.removed button'));
        const r = b.getBoundingClientRect();
        return { top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, inView: r.top >= 0 && r.bottom <= innerHeight, h: Math.round(r.height) };
      });
      await shot(p, `kh10-${tag}-odebrano`);
      await p.click('dialog.votes-dialog .votes-row.removed button');
      const rb = await dialogState(p);
      check(`32: ${tag}: Odebrat JN v dialogu → fokus na Vrátit v dialogu, viditelné${mobile ? ' (44 px)' : ''}, lišta skrytá; Vrátit vrátí JN na místo bez zavření`,
        rm.focus === 'Vrátit hlas JN' && rm.toastHidden && hit.top && hit.inView && (!mobile || hit.h >= 44) &&
        rb.open && rb.rows.indexOf(rm.rows.find((x) => /odebrán/.test(x)) || '') === -1 && /^JN/.test(rb.rows[rm.rows.findIndex((x) => /odebrán/.test(x))]) && rb.focus === 'Odebrat hlas JN',
        JSON.stringify({ rm, hit, rb }));
      await p.keyboard.press('Escape');
      await waitFor(p, `!document.querySelector('dialog.votes-dialog')`);
      // Převzetí hlasu bez jména v dialogu: Vrátit v dialogu, viditelné a klepnutelné, lišta se neukáže.
      await p.click(`#panel [data-focus="votes:v:${ids.v3[3]}"]`);
      await p.waitForSelector('dialog.votes-dialog[open]');
      await p.click('dialog.votes-dialog button[aria-label="Přidat můj hlas"]');
      const tk = await dialogState(p);
      const tkHit = await p.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.querySelector('dialog.votes-dialog .votes-row.removed button'));
        const r = b.getBoundingClientRect();
        return { top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, inView: r.top >= 0 && r.bottom <= innerHeight, h: Math.round(r.height) };
      });
      await shot(p, `kh11-${tag}-prevzeti`);
      await p.click('dialog.votes-dialog .votes-row.removed button');
      const tkb = await dialogState(p);
      check(`32: ${tag}: převzetí hlasu bez jména v dialogu → fokus na Odebrat můj hlas, Vrátit v dialogu viditelné${mobile ? ' (44 px)' : ''}, lišta skrytá; Vrátit → fokus na Přidat můj hlas`,
        tk.focus === 'Odebrat můj hlas' && tk.toastHidden && tk.removed === 1 && tkHit.top && tkHit.inView && (!mobile || tkHit.h >= 44) &&
        tkb.open && tkb.removed === 0 && tkb.focus === 'Přidat můj hlas', JSON.stringify({ tk, tkHit, tkb }));
      await p.keyboard.press('Escape');
      if (mobile) {
        // Zavření listu rozbalení zruší: po znovuotevření jsou ostatní varianty zase sbalené.
        await p.click('#panel .sheet-close');
        await waitFor(p, `!document.body.classList.contains('sheet-open')`);
        await p.tap(`#editor [data-line="${ids.l3}"] .text`);
        await p.tap(`#editor [data-line="${ids.l3}"] .more`);
        await p.waitForSelector('body.sheet-open');
        const fold = await p.evaluate(() => document.querySelectorAll('#panel .variant.hidden').length);
        check(`32: ${tag}: po zavření listu a znovuotevření jsou ostatní varianty sbalené`, fold === 3, String(fold));
      }
      // Na telefonu je list a lišta pohledů pod ním (psaní schová spodní lištu): přepnout přímo.
      await p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('[data-view="f"]')).click());
      await p.click('[data-focus="fav-sort:v"]');
      await p.waitForSelector('#favs .fav-votes');
      const favScroll = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      const favOverlap = await p.evaluate(() => {
        const bad = [];
        for (const li of document.querySelectorAll('#favs .fav-vote')) {
          const items = [...li.children].filter((e) => e.getBoundingClientRect().width > 0);
          for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
              const a = items[i].getBoundingClientRect();
              const b = items[j].getBoundingClientRect();
              if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(items[i].className + ' × ' + items[j].className);
            }
          }
        }
        return bad;
      });
      check(`32: ${tag}: Oblíbené podle hlasů bez překryvů a vodorovného posuvu`, !favScroll && favOverlap.length === 0, favOverlap.join(' | '));
      await shot(p, `kh9-${tag}-oblibene`);
      check(`32: ${tag}: konzole bez chyb`, errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
  }
};

/** Kanonický JSON bez `hb` u varianty bez srdíčka (`hb` bez `h` se nezapíše). @param {string} json */
function LC_canonNoHb(json) {
  return !json.includes('"hb"');
}
