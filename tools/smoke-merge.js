// Smoke 27 – sloučení vráceného odkazu do mé verze (UX sloučení kap. 9): stejné id → moje píseň a
// lišta (žádná kopie), o odkazu = moje id → sloučení do písně o, cizí id bez o / stejný název → nová píseň, nic nového →
// „Všechno z odkazu už máš“, Sloučit vše (nové znění, nový řádek na správném místě, nová část, poznámka
// prázdná i připojená „TK: “, srdíčko, hlasy, kombinace, štítek) a nic z mé písně nechybí, kolize ID variant,
// spor hlavní volby (Moje / Z odkazu + zamčená položka), odškrtnutí znění zamkne kombinaci, Zpět / Znovu /
// Vrátit (kanonicky stejný JSON), 10 štítků → štítek vypnutý s důvodem, Otevřít jako kopii (lišta i dialog),
// klávesnice a čtečka (Tab, Enter, Esc, fokus na Vrátit, legend, popis vypnuté položky), 390 a 1280 px ve
// světlém i tmavém režimu (dlouhý název a verš „…“, nic nepřeteče, tlačítka vidět, kontrast), starší odkaz bez
// nb/hb/g, soubor s mou písní (lišta a toast „ze souboru“), Rozhodnuto z odkazu (položka, odškrtnutí).
// Jména a texty jsou vymyšlené (Tomáš TK, Jana JN).
// Jen sekce 27: SMOKE_ONLY=27.
'use strict';

const path = require('node:path');
const LC = require(path.join(__dirname, '..', 'test', 'load.js'));

const NOW = Date.UTC(2026, 11, 27, 10);

/** Píseň z textu (části oddělené prázdným řádkem), každý řádek jedna varianta. */
function fromText(text, t, id) {
  const base = LC.model.createSong({ id, t, now: NOW });
  let song = LC.ops.apply(base, { type: 'insertParts', index: 0, parts: LC.paste.parseText(text) }, { now: NOW }).song;
  song = LC.ops.apply(song, { type: 'deletePart', part: base.p[0].i }, { now: NOW }).song;
  return song;
}
/** Řetěz operací. */
function chain(song, ops) {
  const created = [];
  for (const op of ops) {
    const r = LC.ops.apply(song, op, { now: NOW + 1000 });
    song = r.song;
    created.push(r.created);
  }
  return { song, created };
}

const TEXT = 'Ulice prázdné jsou\nJeště je tma nad střechami\nSvítá a město ještě spí\n\nAť zůstane tma\nA ráno nás nenajde';

/** Moje píseň „Nad městem svítá“ (id pevné kvůli opakovatelnosti). */
function mine(id = 'a1b2c3d4e5f64a7b8c9d0e1f2a3b4c5d') {
  const s = fromText(TEXT, 'Nad městem svítá', id);
  return { ...s, p: [{ ...s.p[0], t: 'Sloka 1' }, { ...s.p[1], t: 'Refrén' }] };
}

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeMerge(t) {
  const { browser, fileUrl, check, open, shot, waitFor } = t;
  const link = (song) => LC.codec.withFragment(fileUrl, LC.codec.encodeSync(song));
  /** @type {any[]} */
  const contexts = [];

  /** Nový profil s mými písněmi v knihovně; vrací stránku. */
  async function profile(songs, opts = {}) {
    const ctx = await browser.newContext(opts.ctx || { viewport: { width: 1280, height: 800 } });
    contexts.push(ctx);
    if (opts.contrast) await ctx.addInitScript(opts.contrast);
    const { page, errors } = await open(ctx, fileUrl);
    await page.evaluate((list) => {
      for (const [id, url] of list) localStorage.setItem('lyricon:song:' + id, url);
    }, songs.map((s) => [s.id, link(s)]));
    return { page, errors };
  }
  /** Otevře odkaz v téže kartě (jako vložený do adresy) a počká na otevření. */
  async function openLink(page, song) {
    // Odkaz jako z chatu: nové načtení stránky (navigace jen ve fragmentu by byla popstate/Zpět,
    // která otevírá uloženou verzi).
    await page.goto('about:blank');
    await page.goto(link(song));
    try {
      await waitFor(page, `!document.querySelector('#notice').classList.contains('hidden') || !!document.querySelector('dialog[open]')`);
    } catch (e) {
      throw new Error('odkaz se neotevřel: ' + (await page.evaluate(`JSON.stringify({ id: lyriconDebug.song().id, dlg: (document.querySelector('dialog[open]') || {}).textContent, hash: location.hash.slice(0, 30) })`)));
    }
  }
  const keys = (page) => page.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('lyricon:song:')).sort()`);
  const noticeText = (page) => page.evaluate(`document.querySelector('#notice .notice-text') ? document.querySelector('#notice .notice-text').textContent : ''`);
  const songOf = (page) => page.evaluate('lyriconDebug.song()');
  const canon = (page) => page.evaluate('LC.canon.stringify({ ...lyriconDebug.song(), ui: undefined })');
  const openDialog = async (page) => {
    await page.click('#notice button.primary');
    await page.waitForSelector('dialog.merge-dialog[open]');
  };
  const items = (page) => page.evaluate(`[...document.querySelectorAll('.merge-item')].map((r) => ({
    label: r.querySelector('.merge-label').textContent, checked: r.querySelector('input').checked,
    disabled: r.querySelector('input').disabled, meta: r.querySelector('.merge-meta').textContent,
    desc: (document.getElementById(r.querySelector('input').getAttribute('aria-describedby')) || {}).textContent || '',
  }))`);
  const goLabel = (page) => page.textContent('dialog.merge-dialog .merge-go');

  try {
    // ---------- 27.1 Stejné id, nové znění → moje píseň, žádná kopie, lišta „1 věc navíc“ ----------
    const my = mine();
    const lines = LC.model.lineOrder(my);
    {
      const theirs = chain(my, [{ type: 'addVariant', line: lines[1], x: 'Svítá nad městem, ty ještě spíš' }]).song;
      const { page, errors } = await profile([my]);
      await openLink(page, theirs);
      const s = await songOf(page);
      check('27.1 stejné id: otevře se moje píseň (stejné id, beze změny)', s.id === my.id && s.u === my.u && LC.canon.contentKey(s) === LC.canon.contentKey(my), s.id);
      check('27.1 stejné id: v knihovně není kopie', JSON.stringify(await keys(page)) === JSON.stringify(['lyricon:song:' + my.id]), (await keys(page)).join());
      const nt = await noticeText(page);
      check('27.1 stejné id: lišta „Odkaz na tvoji píseň … 1 věc navíc“', nt === 'Odkaz na tvoji píseň „Nad městem svítá“. Je v něm 1 věc navíc.', nt);
      check('27.1 stejné id: tlačítka Prohlédnout a sloučit / Otevřít jako kopii', (await page.evaluate(`[...document.querySelectorAll('#notice button')].map((b) => b.textContent).join('|')`)).startsWith('Prohlédnout a sloučit|Otevřít jako kopii'));
      check('27.1 stejné id: adresa ukazuje moji píseň', LC.codec.extractFragment(await page.evaluate('location.href')) === LC.codec.extractFragment(await page.evaluate(`localStorage.getItem('lyricon:song:${my.id}')`)));
      // 27.12 klávesnice: Tab z lišty na Prohlédnout a sloučit, Enter → fokus na Vybrat vše (bez sporů), Esc → zpět.
      await page.focus('#notice .notice-text').catch(() => {});
      await page.evaluate(`document.querySelector('#notice').setAttribute('tabindex', '-1'); document.querySelector('#notice').focus()`);
      await page.keyboard.press('Tab');
      check('27.12 Tab z lišty na Prohlédnout a sloučit', (await page.evaluate('document.activeElement.textContent')) === 'Prohlédnout a sloučit');
      await page.keyboard.press('Enter');
      await page.waitForSelector('dialog.merge-dialog[open]');
      check('27.12 Enter → dialog, fokus na Vybrat vše (bez sporů)', await page.evaluate(`document.activeElement.classList.contains('merge-all-box')`));
      check('27.12 dialog: aria-labelledby a aria-describedby', await page.evaluate(`(() => { const d = document.querySelector('dialog.merge-dialog'); return document.getElementById(d.getAttribute('aria-labelledby')).textContent === 'Sloučit do mé verze' && document.getElementById(d.getAttribute('aria-describedby')).textContent.startsWith('Z odkazu se do písně „Nad městem svítá“ přidá jen to'); })()`));
      await page.keyboard.press('Escape');
      await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
      check('27.12 Esc zavře dialog a vrátí fokus na Prohlédnout a sloučit', (await page.evaluate('document.activeElement.textContent')) === 'Prohlédnout a sloučit');
      check('27.12 Zrušit/Esc: lišta zůstane', await page.isVisible('#notice button.primary'));
      check('27.1 bez chyb', errors.length === 0, errors.join(' | '));
      // × lišty: nic se nestane, odkaz se zahodí.
      await page.click('#notice .close');
      check('27.1 × lišty: nic se nezapíše, nabídka zmizí', JSON.stringify(await keys(page)) === JSON.stringify(['lyricon:song:' + my.id]) && !(await page.evaluate('lyriconDebug.merge().pending')));
    }

    // ---------- 27.2 o odkazu, 27.3 název → nová píseň, 27.4 nic nového ----------
    {
      const theirsCopy = { ...chain(my, [{ type: 'setVariantNote', variant: my.r[lines[0]].m, n: 'zkusit tišeji', b: 'TK' }]).song, id: 'f0e1d2c3b4a54968a7b6c5d4e3f2a1b0', o: my.id, t: 'Nad městem svítá (z odkazu 26. 12.)' };
      const { page, errors } = await profile([my]);
      await openLink(page, theirsCopy);
      check('27.2 o odkazu: cizí id s o = moje id → lišta sloučení s mou písní', (await songOf(page)).id === my.id && /^Odkaz na tvoji píseň „Nad městem svítá“\. Je v něm 1 věc navíc\.$/.test(await noticeText(page)), await noticeText(page));
      await openDialog(page);
      await page.click('dialog.merge-dialog .merge-go');
      await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
      const s = await songOf(page);
      check('27.2 o odkazu: sloučeno do písně o (poznámka od TK, název s příponou se nenabízí jako spor)', s.id === my.id && s.a[my.r[lines[0]].m].n === 'zkusit tišeji' && s.t === my.t, JSON.stringify(s.a[my.r[lines[0]].m]));
      const stranger = { ...theirsCopy, id: '0a1b2c3d4e5f4a6b8c7d9e0f1a2b3c4d', o: undefined };
      await openLink(page, stranger);
      const st = await songOf(page);
      check('27.2 cizí id bez o → nová píseň s f (jako dnes)', st.id === stranger.id && st.f === 1 && /otevřena z odkazu a uložena/.test(await noticeText(page)), await noticeText(page));
      const twin = { ...fromText('Jiný text\nDruhý řádek', my.t, '1a2b3c4d5e6f4a7b9c8d0e1f2a3b4c5e') };
      await openLink(page, twin);
      check('27.3 jiné id i o, stejný název → nová píseň (párování nikdy přes název)', (await songOf(page)).id === twin.id && (await keys(page)).length === 3, (await keys(page)).join());
      // Nic nového: odkaz ⊆ moje píseň.
      const mineNow = (await page.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${my.id}'))`)).song;
      const before = await keys(page);
      const storedBefore = await page.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${my.id}')).then((d) => LC.canon.stringify(d.song))`);
      await openLink(page, { ...my, u: NOW + 5 });
      const nt = await noticeText(page);
      check('27.4 nic nového → lišta „Všechno z odkazu už máš v písni …“', nt === 'Všechno z odkazu už máš v písni „Nad městem svítá“.', nt);
      // Uložená URL se může jen překódovat (lc1.j po pagehide → lc1.z), obsah ne.
      const storedNow = await page.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${my.id}')).then((d) => LC.canon.stringify(d.song))`);
      check('27.4 nic nového: knihovna beze změny, u beze změny', JSON.stringify(await keys(page)) === JSON.stringify(before) &&
        storedNow === storedBefore && (await songOf(page)).u === mineNow.u, storedNow.slice(0, 120));
      check('27.2–4 bez chyb', errors.length === 0, errors.join(' | '));
    }

    // ---------- 27.5 Sloučit vše, 27.6 kolize ID, 27.9 Zpět/Znovu/Vrátit ----------
    {
      const v = (l) => my.r[lines[l]].m;
      // Moje úpravy po odeslání: vlastní znění řádku 1 (ID z čítače), poznámka u refrénu.
      const mineEd = chain(my, [
        { type: 'addVariant', line: lines[0], x: 'moje znění' },
        { type: 'setVariantNote', variant: v(3), n: 'moje poznámka', b: 'MK' },
        { type: 'setTags', tags: ['hotovo'] },
      ]);
      const me = mineEd.song;
      // Jejich úpravy: znění se stejným ID (kolize), nový řádek, nová část, poznámky, srdíčka, kombinace, štítek.
      const th = chain(my, [
        { type: 'addVariant', line: lines[0], x: 'jejich znění' },
        { type: 'insertLine', part: my.p[1].i, index: 1, text: 'Mezi tmou a ránem' },
        { type: 'addPart', index: 2, t: 'Most', lines: ['Most přes řeku', 'Druhý břeh'] },
        { type: 'setVariantNote', variant: v(1), n: 'nádech', b: 'TK' },
        { type: 'setVariantNote', variant: v(3), n: 'tady zpomalit', b: 'TK' },
        { type: 'setHeart', variant: v(2), h: true },
        { type: 'setTags', tags: ['pro kapelu'] },
      ]);
      let theirs = th.song;
      theirs = { ...theirs, a: { ...theirs.a, [v(2)]: { ...theirs.a[v(2)], hb: ['TK', 'JN'] } } };
      theirs = LC.ops.apply(theirs, { type: 'addCombo', lines: [lines[3], th.created[1][0], lines[4]], t: 'Tichý refrén' }, { now: NOW }).song;
      check('27.6 příprava: obě strany přidaly znění se stejným ID', mineEd.created[0][0] === th.created[0][0], mineEd.created[0][0]);
      const { page, errors } = await profile([me]);
      await openLink(page, theirs);
      await openDialog(page);
      const its = await items(page);
      check('27.5 dialog: položky po částech (nové znění, poznámky, srdíčko s hlasy, nový řádek, nová část, kombinace, štítek)',
        JSON.stringify(its.map((x) => x.label)) === JSON.stringify([
          'Nové znění řádku 1', 'Poznámka od TK u „Ještě je tma nad střechami“', 'Srdíčko od TK, JN u „Svítá a město ještě spí“',
          'Poznámka od TK u „Ať zůstane tma“', 'Nový řádek za „Ať zůstane tma“', '2 řádky: „Most přes řeku“, „Druhý břeh“',
          '„Tichý refrén“ (3 řádky)', 'Štítek „pro kapelu“']), its.map((x) => x.label).join(' | '));
      check('27.5 dialog: skupiny SLOKA 1, REFRÉN, NOVÁ ČÁST, KOMBINACE, PÍSEŇ', (await page.evaluate(`[...document.querySelectorAll('.merge-group')].map((g) => g.textContent).join('|')`)) === 'Sloka 1|Refrén|Nová část „Most“|Kombinace|Píseň');
      check('27.5 dialog: připojená poznámka „· připojí se pod tvoji“', its[3].meta === '„tady zpomalit“ · připojí se pod tvoji', its[3].meta);
      check('27.5 výchozí stav: vše vybráno, Sloučit vybrané (8)', its.every((x) => x.checked) && (await goLabel(page)) === 'Sloučit vybrané (8)', await goLabel(page));
      await shot(page, 'm27-1280-dialog-light');
      const prev = await canon(page);
      await page.click('dialog.merge-dialog .merge-go');
      await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
      const s = await songOf(page);
      const texts = (lid) => s.r[lid].v.map((x) => s.a[x].x);
      check('27.6 kolize ID: obě znění v řádku, jejich má nové ID, nx roste',
        JSON.stringify(texts(lines[0])) === JSON.stringify(['Ulice prázdné jsou', 'moje znění', 'jejich znění']) && s.r[lines[0]].v[2] !== th.created[0][0] && s.nx > me.nx, texts(lines[0]).join('|'));
      const refren = s.p.find((p) => p.i === my.p[1].i).r.map((l) => s.a[s.r[l].m].x);
      check('27.5 nový řádek na správném místě (za „Ať zůstane tma“)', JSON.stringify(refren) === JSON.stringify(['Ať zůstane tma', 'Mezi tmou a ránem', 'A ráno nás nenajde']), refren.join('|'));
      check('27.5 nová část za refrénem', JSON.stringify(s.p.map((p) => p.t)) === JSON.stringify(['Sloka 1', 'Refrén', 'Most']));
      check('27.5 poznámka prázdná převzatá s TK, rozdílná připojená „TK: “', s.a[v(1)].n === 'nádech' && s.a[v(1)].nb === 'TK' && s.a[v(3)].n === 'moje poznámka\n\nTK: tady zpomalit' && s.a[v(3)].nb === 'MK');
      check('27.5 srdíčko a hlasy, kombinace, štítek', s.a[v(2)].h === 1 && JSON.stringify(s.a[v(2)].hb) === '["TK","JN"]' && (s.c || []).some((c) => c.t === 'Tichý refrén' && Object.keys(c.m).length === 3) && JSON.stringify(s.g) === '["hotovo","pro kapelu"]');
      const missing = [];
      for (const lid of Object.keys(me.r)) if (!s.r[lid]) missing.push('ř' + lid);
      for (const vid of Object.keys(me.a)) if (!s.a[vid] || s.a[vid].x !== me.a[vid].x) missing.push('v' + vid);
      for (const p of me.p) if (!s.p.some((q) => q.i === p.i && q.t === p.t)) missing.push('č' + p.i);
      check('27.5 nic z mé písně nechybí (každá entita a text)', missing.length === 0 && s.id === me.id, missing.join());
      check('27.5 výsledek projde validací bez varování', await page.evaluate(`LC.validate.validateSong(JSON.parse(LC.canon.stringify(lyriconDebug.song()))).warnings.length === 0`));
      const toastText = await page.textContent('#toast .toast-text');
      check('27.9 toast „Sloučeno do tvé verze: 8 změn z odkazu.“ + Vrátit, fokus na Vrátit', toastText === 'Sloučeno do tvé verze: 8 změn z odkazu.' &&
        (await page.evaluate(`document.activeElement === document.querySelector('#toast button') && document.activeElement.textContent === 'Vrátit'`)), toastText);
      check('27.5 změněné řádky bliknou', await page.evaluate(`document.querySelectorAll('#editor .line.flash').length >= 3`));
      check('27.5 lišta po sloučení zmizí', await page.isHidden('#notice'));
      await shot(page, 'm27-1280-toast-light');
      const after = await canon(page);
      await page.click('#toast button');
      await waitFor(page, `LC.canon.stringify({ ...lyriconDebug.song(), ui: undefined }) === ${JSON.stringify(prev)}`, 3000).catch(() => {});
      check('27.9 Vrátit vrátí přesně předchozí stav (kanonický JSON)', (await canon(page)) === prev);
      await page.click('#redo');
      check('27.9 Znovu obnoví sloučení', (await canon(page)) === after);
      await page.keyboard.press('Control+z');
      await page.click('#undo').catch(() => {});
      await waitFor(page, `LC.canon.stringify({ ...lyriconDebug.song(), ui: undefined }) === ${JSON.stringify(prev)}`, 3000).catch(() => {});
      check('27.9 Zpět po sloučení = jeden krok (kanonicky stejný JSON)', (await canon(page)) === prev);
      // Stejný odkaz znovu po sloučení všeho → nic nového.
      await page.click('#redo');
      await page.evaluate('lyriconDebug.flush()');
      await openLink(page, theirs);
      check('27.5 stejný odkaz po sloučení všeho → „Všechno z odkazu už máš…“', /^Všechno z odkazu už máš/.test(await noticeText(page)), await noticeText(page));
      check('27.5–9 bez chyb', errors.length === 0, errors.join(' | '));
    }

    // ---------- 27.7 spor, 27.8 závislost kombinace, 27.10 limit štítků, 27.14 starší odkaz ----------
    {
      const mine10 = LC.ops.apply(my, { type: 'setTags', tags: Array.from({ length: 10 }, (_, i) => 'štítek ' + (i + 1)) }, { now: NOW }).song;
      const r = chain(my, [
        { type: 'addVariant', line: lines[2], x: 'Svítá, město nespí' },
        { type: 'addVariant', line: lines[3], x: 'Ať zůstane tma, ať' },
      ]);
      let theirs = LC.ops.apply(r.song, { type: 'setMain', line: lines[2], variant: r.created[0][0] }, { now: NOW }).song;
      theirs = LC.ops.apply(theirs, { type: 'addCombo', m: { [lines[3]]: r.created[1][0], [lines[4]]: my.r[lines[4]].m }, t: 'Tichý refrén' }, { now: NOW }).song;
      theirs = LC.ops.apply(theirs, { type: 'setTags', tags: ['živě'] }, { now: NOW }).song;
      // Starší odkaz: srdíčko a poznámka bez iniciál (bez nb/hb), bez g u varianty.
      theirs = { ...theirs, a: { ...theirs.a, [my.r[lines[0]].m]: { x: 'Ulice prázdné jsou', h: 1, n: 'bez podpisu' } } };
      const { page, errors } = await profile([mine10]);
      await openLink(page, theirs);
      const nt = await noticeText(page);
      check('27.7 lišta: věci navíc a spor („… a u 1 řádku jiné používané znění.“)', /^Odkaz na tvoji píseň „Nad městem svítá“\. Je v něm \d+ věc(í|i)? navíc a u 1 řádku jiné používané znění\.$/.test(nt), nt);
      await page.focus('#notice button.primary');
      await page.keyboard.press('Enter');
      await page.waitForSelector('dialog.merge-dialog[open]');
      check('27.12 Enter → fokus na první radio sporu (Moje)', await page.evaluate(`document.activeElement.type === 'radio' && document.activeElement.value === 'mine' && document.activeElement.checked`));
      check('27.12 spor je fieldset s legend „Sloka 1 · řádek 3“', (await page.textContent('.merge-conflict legend')) === 'Sloka 1 · řádek 3');
      let its = await items(page);
      const tag = its.find((x) => x.label === 'Štítek „živě“');
      check('27.10 10 štítků → štítek z odkazu vypnutý s důvodem (aria-describedby)', tag && tag.disabled && !tag.checked && /Píseň už má 10 štítků/.test(tag.desc), JSON.stringify(tag));
      check('27.14 starší odkaz: položky bez „od …“', its.some((x) => x.label === 'Srdíčko u „Ulice prázdné jsou“') && its.some((x) => x.label === 'Poznámka u „Ulice prázdné jsou“'), its.map((x) => x.label).join(' | '));
      // 27.8 odškrtnutí znění zamkne kombinaci.
      await page.evaluate(`(() => { const rows = [...document.querySelectorAll('.merge-item')]; const r = rows.find((x) => x.querySelector('.merge-label').textContent === 'Nové znění řádku 1' && x.querySelector('.merge-text').textContent === '„Ať zůstane tma, ať“'); if (r.querySelector('input').checked) r.querySelector('input').click(); })()`);
      its = await items(page);
      const combo = its.find((x) => x.label === '„Tichý refrén“ (2 řádky)');
      check('27.8 odškrtnutí znění zamkne kombinaci, která ho potřebuje (důvod „Potřebuje: …“)', combo && combo.disabled && !combo.checked && /Potřebuje: Nové znění řádku 1/.test(combo.desc), JSON.stringify(combo));
      check('27.8 Vybrat vše je smíšené (aria-checked="mixed")', (await page.getAttribute('.merge-all-box', 'aria-checked')) === 'mixed');
      // 27.7 přepnutí sporu na Z odkazu: položka znění zaškrtnutá a zamčená.
      await page.click('.merge-conflict input[value="theirs"]');
      its = await items(page);
      const need = its.find((x) => x.label === 'Nové znění řádku 3');
      check('27.7 Z odkazu: položka znění zaškrtnutá, zamčená, „Potřebné pro volbu výš“', need && need.checked && need.disabled && /Potřebné pro volbu výš/.test(need.desc), JSON.stringify(need));
      await page.click('.merge-conflict input[value="mine"]');
      its = await items(page);
      const need2 = its.find((x) => x.label === 'Nové znění řádku 3');
      check('27.7 zpět na Moje: položka odemčená a zůstane zaškrtnutá', need2 && need2.checked && !need2.disabled);
      // Sloučit s výchozím Moje.
      await page.click('dialog.merge-dialog .merge-go');
      await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
      let s = await songOf(page);
      check('27.7 Moje: m nezměněné, jejich znění přidané jako další', s.r[lines[2]].m === my.r[lines[2]].m && s.r[lines[2]].v.map((x) => s.a[x].x).includes('Svítá, město nespí'));
      check('27.8 sloučeno bez kombinace a bez chyby validace', !(s.c || []).length && (await page.evaluate(`LC.validate.validateSong(JSON.parse(LC.canon.stringify(lyriconDebug.song()))).warnings.length === 0`)) && s.g.length === 10);
      // Znovu stejný odkaz: zbyde spor (+ kombinace a štítek nad limit), přepnout na Z odkazu.
      await page.evaluate('lyriconDebug.flush()');
      await openLink(page, theirs);
      check('27.7 znovu: lišta nabídne spor', /u 1 řádku jiné používané znění/.test(await noticeText(page)), await noticeText(page));
      await openDialog(page);
      await page.click('.merge-conflict input[value="theirs"]');
      await page.click('dialog.merge-dialog .merge-go');
      await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
      s = await songOf(page);
      check('27.7 Z odkazu: m = jejich znění', s.a[s.r[lines[2]].m].x === 'Svítá, město nespí');
      check('27.7–14 bez chyb', errors.length === 0, errors.join(' | '));
    }

    // ---------- 27.11 Otevřít jako kopii (lišta i dialog) ----------
    {
      const theirs = chain(my, [{ type: 'addVariant', line: lines[1], x: 'jiné znění' }]).song;
      const { page, errors } = await profile([my]);
      await openLink(page, theirs);
      await page.click('#notice button:has-text("Otevřít jako kopii")');
      await waitFor(page, `lyriconDebug.song().o === ${JSON.stringify(my.id)}`);
      let s = await songOf(page);
      check('27.11 lišta → Otevřít jako kopii: dnešní kopie s o a příponou názvu', s.id !== my.id && s.f === 1 && /^Nad městem svítá \(z odkazu \d+\. \d+\.\)$/.test(s.t) && /nová kopie/.test(await noticeText(page)), s.t);
      check('27.11 kopie: lišta „Otevřít moji verzi“', await page.isVisible('#notice button:has-text("Otevřít moji verzi")'));
      const theirs2 = chain(my, [{ type: 'addVariant', line: lines[1], x: 'další znění' }]).song;
      await openLink(page, theirs2);
      await openDialog(page);
      await page.click('dialog.merge-dialog .merge-copy');
      await waitFor(page, `lyriconDebug.song().o === ${JSON.stringify(my.id)} && lyriconDebug.song().r[${JSON.stringify(lines[1])}].v.length === 2 && !document.querySelector('dialog.merge-dialog')`);
      s = await songOf(page);
      check('27.11 dialog → Otevřít jako kopii: kopie, moje píseň beze změny', s.id !== my.id && /z odkazu/.test(s.t) &&
        (await page.evaluate(`LC.codec.decode(localStorage.getItem('lyricon:song:${my.id}')).then((d) => d.song.u)`)) === my.u);
      check('27.11 bez chyb', errors.length === 0, errors.join(' | '));
    }

    // ---------- 27.15 soubor s mou písní: lišta a toast „ze souboru“ ----------
    {
      const theirs = chain(my, [{ type: 'addVariant', line: lines[1], x: 'znění ze souboru' }]).song;
      const { page, errors } = await profile([my]);
      await page.evaluate((t) => {
        const dt = new DataTransfer();
        dt.items.add(new File([t], 'od-tomase.lyricon', { type: 'application/json' }));
        document.querySelector('#editor').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, LC.codec.encodeFile(theirs));
      await waitFor(page, `lyriconDebug.merge().pending`);
      const nt = await noticeText(page);
      check('27.15 soubor: lišta „Soubor s tvojí písní …“', /^Soubor s tvojí písní „Nad městem svítá“\. Je v něm 1 věc navíc\.$/.test(nt), nt);
      await openDialog(page);
      await page.click('dialog.merge-dialog .merge-go');
      await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
      const toastText = await page.textContent('#toast .toast-text');
      check('27.15 soubor: toast „Sloučeno do tvé verze: 1 změna ze souboru.“', toastText === 'Sloučeno do tvé verze: 1 změna ze souboru.', toastText);
      check('27.15 bez chyb', errors.length === 0, errors.join(' | '));
    }

    // ---------- 27.16 Rozhodnuto z odkazu: položka „Rozhodnuto u …“, odškrtnutá se nepřevezme ----------
    {
      const theirs = chain(my, [
        { type: 'setDecided', line: lines[1], d: true },
        { type: 'setTags', tags: ['pro kapelu'] },
      ]).song;
      for (const take of [true, false]) {
        const { page, errors } = await profile([my]);
        await openLink(page, theirs);
        await openDialog(page);
        const its = await items(page);
        const at = its.findIndex((x) => x.label === 'Rozhodnuto u „Ještě je tma nad střechami“');
        if (take) check('27.16 dialog: položka „Rozhodnuto u „Ještě je tma nad střechami““, vybraná', at >= 0 && its[at].checked && !its[at].disabled, its.map((x) => x.label).join(' | '));
        if (!take) {
          const off = await page.evaluate((i) => {
            const box = /** @type {HTMLInputElement} */ (document.querySelectorAll('.merge-item input')[i]);
            box.click();
            return !box.checked;
          }, at);
          check('27.16 položku Rozhodnuto jde odškrtnout', at >= 0 && off && (await goLabel(page)) === 'Sloučit vybrané (1)', await goLabel(page));
        }
        await page.click('dialog.merge-dialog .merge-go');
        await waitFor(page, `!document.querySelector('dialog.merge-dialog')`);
        const s = await songOf(page);
        if (take) check('27.16 sloučit s Rozhodnuto: řádek je rozhodnutý (d: 1), štítek přišel', s.r[lines[1]].d === 1 && JSON.stringify(s.g) === '["pro kapelu"]', JSON.stringify(s.r[lines[1]]));
        else check('27.16 odškrtnuté Rozhodnuto nepřijde (bez d), štítek ano', s.r[lines[1]].d === undefined && JSON.stringify(s.g) === '["pro kapelu"]', JSON.stringify(s.r[lines[1]]));
        check(`27.16 bez chyb (${take ? 'vybráno' : 'odškrtnuto'})`, errors.length === 0, errors.join(' | '));
      }
    }

    // ---------- 27.13 390 a 1280 px, světlý i tmavý: dlouhý název a verš, nic nepřeteče, kontrast ----------
    {
      const CONTRAST = require('./smoke-design.js').CONTRAST_JS;
      const LONGT = ('Velmi dlouhý název písně ' + 'a ještě delší '.repeat(30)).slice(0, 300);
      const LONGV = 'Dlouhý verš, který se do položky dialogu nikdy nevejde, protože je opravdu velmi dlouhý a pokračuje dál a dál';
      const base = { ...my, t: LONGT };
      const r = chain(base, [
        { type: 'addVariant', line: lines[2], x: 'Svítá, město nespí' },
        { type: 'addVariant', line: lines[1], x: LONGV },
        { type: 'insertLine', part: my.p[1].i, index: 1, text: LONGV },
        { type: 'setSongNote', n: 'Refrén bych dal dvakrát.', b: 'TK' },
      ]);
      const theirs = LC.ops.apply(r.song, { type: 'setMain', line: lines[2], variant: r.created[0][0] }, { now: NOW }).song;
      for (const scheme of ['light', 'dark']) {
        for (const [w, hgt] of [[390, 844], [1280, 800]]) {
          const phone = w < 760;
          const { page, errors } = await profile([base], {
            contrast: CONTRAST,
            ctx: { viewport: { width: w, height: hgt }, colorScheme: scheme, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) },
          });
          await openLink(page, theirs);
          const tag = `${w} ${scheme}`;
          check(`27.13 ${tag}: lišta nepřetéká`, await page.evaluate(`document.documentElement.scrollWidth <= innerWidth`));
          // Dlouhý název je v liště zkrácený jako v úvodu dialogu, tlačítka lišty jsou vidět bez rolování.
          const bar = await page.evaluate(`(() => { const n = document.querySelector('#notice'); const t = n.textContent;
            const bs = [...n.querySelectorAll('button')].filter((b) => b.textContent !== '×').map((b) => b.getBoundingClientRect());
            return { t: t.slice(0, 140), short: t.includes('„' + LC.merge.short(${JSON.stringify(LONGT)}) + '“'), full: t.includes(${JSON.stringify(LONGT)}),
              btns: bs.length >= 2 && bs.every((b) => b.top >= 0 && b.bottom <= innerHeight), h: Math.round(n.getBoundingClientRect().height) }; })()`);
          check(`27.13 ${tag}: lišta – dlouhý název zkrácený „…“, tlačítka vidět`, bar.short && !bar.full && bar.btns, JSON.stringify(bar));
          await shot(page, `m27-${w}-lista-${scheme}`);
          await openDialog(page);
          const geo = await page.evaluate(`(() => {
            const d = document.querySelector('dialog.merge-dialog'); const r = d.getBoundingClientRect();
            const go = d.querySelector('.merge-go').getBoundingClientRect(); const body = d.querySelector('.merge-body');
            const over = [...d.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > r.right + 0.5 || b.left < r.left - 0.5); }).map((e) => e.className).slice(0, 3);
            // Jeden řádek: co se nevejde, zkrátí CSS „…“ – celý text pak musí být v title.
            const cut = [...d.querySelectorAll('.merge-label, .merge-text')].filter((e) => e.scrollWidth > e.clientWidth + 1 && !e.closest('[title]')).length;
            return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, goIn: go.bottom <= innerHeight + 0.5 && go.top >= 0, over, bodyScroll: body.scrollWidth <= body.clientWidth + 1, cut,
              ell: [...d.querySelectorAll('.merge-label, .merge-text')].some((e) => e.textContent.includes('…')), title: d.querySelector('.merge-intro').textContent.length };
          })()`);
          check(`27.13 ${tag}: dialog ${phone ? 'na celou obrazovku' : '560 px'}, tlačítko Sloučit vidět, nic nepřeteče`,
            (phone ? geo.w === geo.vw && Math.abs(geo.h - geo.vh) <= 1 : geo.w <= 560.5) && geo.goIn && !geo.over.length && geo.bodyScroll, JSON.stringify(geo));
          check(`27.13 ${tag}: dlouhý název a verš zkrácené „…“ (80 znaků)`, geo.ell && geo.cut === 0, JSON.stringify(geo));
          if (scheme === 'dark') {
            const audit = await page.evaluate(`__contrast.audit('dialog.merge-dialog', 4.5)`);
            check(`27.13 ${tag}: kontrast textu v dialogu ≥ 4,5 : 1, žádná světlá plocha`, audit.texts > 5 && !audit.low.length && !audit.light.length, JSON.stringify(audit));
            const native = await page.evaluate(`(() => { const i = document.querySelector('.merge-dialog input[type="checkbox"]'); const cs = getComputedStyle(i); return cs.colorScheme + ' ' + cs.accentColor; })()`);
            check(`27.13 ${tag}: nativní checkbox/radio s color-scheme a accent-color`, /dark/.test(native) && !/auto/.test(native), native);
          }
          if (phone) {
            const order = await page.evaluate(`[...document.querySelectorAll('.merge-dialog .dialog-buttons button')].map((b) => [b.textContent, Math.round(b.getBoundingClientRect().top)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]).join('|')`);
            check(`27.13 ${tag}: tlačítka ve sloupci Sloučit / Zrušit / Otevřít jako kopii`, /^Sloučit vybrané \(\d+\)\|Zrušit\|Otevřít jako kopii$/.test(order), order);
            const small = await page.evaluate(`[...document.querySelectorAll('.merge-item, .merge-choice')].filter((e) => e.getBoundingClientRect().height < 44).length`);
            check(`27.13 ${tag}: řádky položek ≥ 44 px`, small === 0, String(small));
          }
          await shot(page, `m27-${w}-dialog-${scheme}`);
          // Klávesnice na telefonu (virtuální): tlačítka zůstanou vidět i při nižší výšce okna.
          if (phone) {
            await page.setViewportSize({ width: w, height: 500 });
            const vis = await page.evaluate(`(() => { const b = document.querySelector('.merge-go').getBoundingClientRect(); return b.bottom <= innerHeight + 0.5 && b.top >= 0; })()`);
            check(`27.13 ${tag}: s klávesnicí (výška 500) tlačítka dole vidět`, vis);
          }
          check(`27.13 ${tag}: bez chyb`, errors.length === 0, errors.join(' | '));
        }
      }
    }
  } finally {
    for (const c of contexts) await c.close();
  }
};
