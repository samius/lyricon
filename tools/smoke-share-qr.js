// Smoke 47 – Sdílet: QR kód a výraznější soubor (UX sdílení QR, část 2).
//  a. Počítač 1280, světlý: upozornění pro odkaz, QR kód i soubor; řádek Další způsoby sdílení (soubor,
//     QR kód), Tab v pořadí; QR za rozbalením (aria-expanded, aria-controls, fokus zůstane), kód z odkazu
//     v poli, celé pixely na modul, nejvýš 480 px, černá na bílé, popisek; Stáhnout soubor → zpráva
//     v dialogu, žádná lišta. Tmavý vzhled: kód dál černý na bílém.
//  b. Obnova za otevřeného dialogu: jiná karta změní píseň → pole i kód se vymění, „Odkaz i QR kód se
//     obnovily…“, fokus v dialogu; úprava v této kartě; přechod přes hranici QR oběma směry (věta
//     „Tahle píseň se do QR kódu nevejde“, tlačítko QR zůstane); pojistka souboru při klepnutí.
//  c. Odkaz nad 8 000 znaků: blok „Odkaz je dlouhý“ bez vlastního tlačítka, soubor primary, QR nevejde se.
//  d. Telefon 390 (DPR 3), světlý i tmavý: Poslat soubor… (podvržené canShare/share) – soubor .lyricon
//     s aktuální verzí, „Soubor odeslán přes Sdílet.“, zavřená nabídka nic, jiná chyba → stažení,
//     aria-disabled během nabídky a fokus zpět; bez canShare „Stáhnout soubor“; QR přes šířku listu,
//     posune se do zobrazení.
// Jen sekce 47: SMOKE_ONLY=47.
'use strict';

/**
 * Podvržené systémové Sdílet (jako smoke 28). window.__share: can, mode ('ok' | 'abort' | 'notallowed'),
 * delay (ms), calls. none = prohlížeč bez canShare / share.
 * @param {{ none?: boolean }} [opts]
 */
const shareStub = (opts = {}) => `(() => {
  const st = { can: true, mode: 'ok', delay: 0, calls: [] };
  window.__share = st;
  if (${!!opts.none}) {
    delete Navigator.prototype.canShare;
    delete Navigator.prototype.share;
    return;
  }
  Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: function (d) {
    return st.can && !!d.files && d.files.length > 0 && d.files.every((f) => /\\.lyricon$/.test(f.name) && f.type === 'application/json');
  } });
  Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async function (d) {
    const f = d.files || [];
    const rec = { n: f.length, name: f[0] && f[0].name, type: f[0] && f[0].type, title: d.title, content: '', url: d.url || '' };
    st.calls.push(rec);
    if (f[0]) rec.content = await f[0].text();
    if (st.delay) await new Promise((r) => setTimeout(r, st.delay));
    if (st.mode === 'abort') throw new DOMException('Share canceled', 'AbortError');
    if (st.mode === 'notallowed') throw new DOMException('Must be handling a user gesture', 'NotAllowedError');
  } });
})()`;

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeShareQr(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const base = `http://127.0.0.1:${port}/sub/dir/`;
  const origin = `http://127.0.0.1:${port}`;
  const contexts = [];
  const WARN = 'Kdo dostane odkaz, QR kód nebo soubor, uvidí celou píseň: i nepoužívané varianty, srdíčka, kombinace, poznámky (i s iniciálami) a štítky. Nic z toho není šifrované.';
  const HINT = 'Soubor .lyricon s celou písní otevře příjemce v Lyriconu přes Vložit odkaz nebo soubor.';
  const NONE = 'Tahle píseň se do QR kódu nevejde, tolik textu jeden kód neunese. Pošli ji odkazem nebo souborem.Odkaz prodlužují hlavně nepoužívané varianty a poznámky.';
  const CAPTION = 'Naskenuj ho fotoaparátem telefonu. Otevře stejnou píseň jako odkaz.';

  async function context(extra = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true, ...extra });
    contexts.push(ctx);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    return ctx;
  }
  const D = 'dialog.share-dialog';
  const msgText = (p) => p.evaluate(`(document.querySelector('${D} .share-msg') || {}).textContent || ''`);
  async function demo(p) {
    await p.evaluate(`document.querySelector('#library .demo-song').click()`);
    await waitFor(p, `LC.model.lineOrder(lyriconDebug.song()).length > 4`);
    await p.evaluate('lyriconDebug.flush()');
  }
  async function openShare(p) {
    await p.evaluate(`document.activeElement && document.activeElement.blur()`);
    await p.click('#share');
    await p.waitForSelector(`${D}[open]`);
  }
  async function closeShare(p) {
    await p.keyboard.press('Escape');
    await waitFor(p, `!document.querySelector('dialog[open]')`, 3000);
  }
  /**
   * Stav QR v dialogu: rozbalení, kód (shoda s odkazem v poli přes LC.qr), velikost a barvy, věta nevejde se.
   * `match` = cesta SVG je přesně kód odkazu v poli (verze do LC.qr.MAX_VERSION).
   */
  const qrState = (p) => p.evaluate(`(() => {
    const d = document.querySelector('${D}');
    const btn = d.querySelector('.share-qr-btn');
    const panel = document.getElementById(btn.getAttribute('aria-controls'));
    const svg = panel && panel.querySelector('svg.qr');
    const url = d.querySelector('.share-url').value;
    const code = LC.qr.encode(url, { maxVersion: LC.qr.MAX_VERSION });
    const out = { expanded: btn.getAttribute('aria-expanded'), hidden: !panel || panel.hidden, svg: !!svg, none: panel && panel.querySelector('.share-qr-none') ? panel.querySelector('.share-qr-none').textContent : '',
      focusBtn: document.activeElement === btn, focusIn: d.contains(document.activeElement) && document.activeElement !== document.body };
    if (svg) {
      const n = Number(svg.getAttribute('viewBox').split(' ')[2]);
      const r = svg.getBoundingClientRect();
      const px = (r.width * devicePixelRatio) / n;
      Object.assign(out, { match: !!code && svg.querySelector('path').getAttribute('d') === LC.qr.path(code) && n === code.size + 8,
        n, w: r.width, px, intPx: Math.abs(px - Math.round(px)) < 0.01 && Math.round(px) >= 2,
        colors: svg.querySelector('rect').getAttribute('fill') + ' ' + svg.querySelector('path').getAttribute('fill') + ' ' + getComputedStyle(svg).backgroundColor,
        fca: getComputedStyle(svg).forcedColorAdjust, role: svg.getAttribute('role'), label: svg.getAttribute('aria-label'), style: svg.hasAttribute('style'),
        caption: (panel.querySelector('figcaption') || {}).textContent, inView: r.top >= 0 && r.bottom <= innerHeight, panelW: panel.clientWidth });
    }
    return out;
  })()`);
  /** Je píseň ze souboru stejná jako v odkazu (obsah a název)? @param {string} urlExpr @param {string} fileText */
  const sameSong = (urlExpr, fileText) => `LC.codec.decode(${urlExpr}).then((u) => { const f = LC.codec.decodeFile(${JSON.stringify(fileText)}).song;
    return f.id === u.song.id && f.t === u.song.t && LC.canon.contentKey(f) === LC.canon.contentKey(u.song); })`;
  /** Poznámka písně s pseudonáhodným textem (délka odkazu); prázdná = bez poznámky. */
  const setNote = (p, len) => p.evaluate(`(async () => {
    let x = 5; const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
    const A = 'abcdefghijklmnopqrstuvwxyz ';
    lyriconDebug.act({ type: 'setSongNote', n: Array.from({ length: ${len} }, () => A[Math.floor(rnd() * A.length)]).join('') });
    await lyriconDebug.flush();
  })()`);

  try {
    // ---------- 47a. počítač 1280, světlý a tmavý ----------
    {
      const ctx = await context();
      const { page: a, errors } = await open(ctx, base);
      await demo(a);
      await openShare(a);
      const st0 = await a.evaluate(`(() => { const d = document.querySelector('${D}'); const more = d.querySelector('.share-more');
        const btn = d.querySelector('.share-qr-btn'); const panel = document.getElementById(btn.getAttribute('aria-controls'));
        return { warn: d.querySelector('.share-warn').textContent, group: more && more.getAttribute('role') + '|' + more.getAttribute('aria-label'),
          buttons: [...more.querySelectorAll('button')].map((b) => b.className + ':' + b.textContent), hint: d.querySelector('.share-file-hint').textContent,
          expanded: btn.getAttribute('aria-expanded'), hidden: panel.hidden, empty: panel.childElementCount === 0, oldRow: !!d.querySelector('.share-file-row, .share-long'),
          fileIco: !!d.querySelector('.share-file .ico-download'), title: d.querySelector('.share-file').title, native: !!d.querySelector('.share-native') }; })()`);
      check('47a: upozornění pro odkaz, QR kód i soubor', st0.warn === WARN, st0.warn);
      check('47a: řádek „Další způsoby sdílení“ (group): Stáhnout soubor (ikona stažení), QR kód; věta pod ním; bez starého řádku souboru',
        st0.group === 'group|Další způsoby sdílení' && JSON.stringify(st0.buttons) === JSON.stringify(['share-file:Stáhnout soubor', 'share-qr-btn:QR kód']) &&
        st0.hint === HINT && !st0.oldRow && st0.fileIco && /^Soubor \.lyricon s celým stavem písně/.test(st0.title) && !st0.native, JSON.stringify(st0));
      check('47a: QR zavřený – aria-expanded false, panel hidden a nic se nepočítalo', st0.expanded === 'false' && st0.hidden && st0.empty, JSON.stringify(st0));
      // Pořadí Tab: Kopírovat odkaz → Stáhnout soubor → QR kód → Stáhnout TXT → Zavřít.
      const order = [];
      for (let i = 0; i < 4; i++) {
        await a.keyboard.press('Tab');
        order.push(await a.evaluate('document.activeElement.textContent'));
      }
      check('47a: Tab: Kopírovat odkaz → Stáhnout soubor → QR kód → Stáhnout TXT → Zavřít', JSON.stringify(order) === JSON.stringify(['Stáhnout soubor', 'QR kód', 'Stáhnout TXT', 'Zavřít']), JSON.stringify(order));
      await a.focus(`${D} .share-qr-btn`);
      await a.keyboard.press('Enter');
      await a.waitForSelector(`${D} svg.qr`);
      let q = await qrState(a);
      check('47a: rozbalit Enterem – aria-expanded true, kód = odkaz v poli, fokus zůstane na tlačítku', q.expanded === 'true' && !q.hidden && q.svg && q.match && q.focusBtn, JSON.stringify(q));
      check('47a: celé pixely na modul (DPR 1 → 3 px u ukázky), nejvýš 480 px, černá na bílé, forced-color-adjust none, bez style',
        q.intPx && q.w <= 480 && q.w <= q.panelW && q.colors === '#fff #000 rgb(255, 255, 255)' && q.fca === 'none' && !q.style && Math.round(q.px) === 3, JSON.stringify(q));
      check('47a: role img, aria-label s názvem písně, popisek pod kódem', q.role === 'img' && q.label === 'QR kód s odkazem na píseň „Marešův Blues“' && q.caption === CAPTION, JSON.stringify(q));
      await shot(a, 'qr01-pocitac-svetly');
      // Soubor: zpráva v dialogu místo lišty.
      const [dl] = await Promise.all([a.waitForEvent('download'), a.click(`${D} .share-file`)]);
      const fileText = require('node:fs').readFileSync(await dl.path(), 'utf8');
      const same = await a.evaluate(sameSong(`document.querySelector('${D} .share-url').value`, fileText));
      check('47a: Stáhnout soubor – .lyricon se stejnou písní jako odkaz, „Soubor stažen: {jméno}.“, žádná lišta',
        same && dl.suggestedFilename() === 'marešův-blues.lyricon' && (await msgText(a)) === 'Soubor stažen: marešův-blues.lyricon.' && (await a.isHidden('#toast')), (await msgText(a)) + ' / ' + dl.suggestedFilename());
      await a.click(`${D} .share-qr-btn`);
      q = await qrState(a);
      check('47a: znovu klepnout – sbalí se (hidden, aria-expanded false)', q.expanded === 'false' && q.hidden, JSON.stringify(q));
      await closeShare(a);
      await a.emulateMedia({ colorScheme: 'dark' });
      await openShare(a);
      await a.click(`${D} .share-qr-btn`);
      await a.waitForSelector(`${D} svg.qr`);
      q = await qrState(a);
      const dlgBg = await a.evaluate(`getComputedStyle(document.querySelector('${D}')).backgroundColor`);
      check('47a: tmavý vzhled – kód dál černý na bílém (dialog tmavý)', q.match && q.colors === '#fff #000 rgb(255, 255, 255)' && dlgBg !== 'rgb(255, 255, 255)', JSON.stringify(q) + ' ' + dlgBg);
      await shot(a, 'qr02-pocitac-tmavy');
      // Změna velikosti okna / otočení při rozbaleném kódu: přepočítá se, nepřeteče list ani okno.
      const px0 = q.px;
      await a.setViewportSize({ width: 1280, height: 420 });
      await a.waitForTimeout(300);
      q = await qrState(a);
      check('47a: nižší okno (1280×420) – kód se zmenší na výšku okna (≤ výška − 48), celé pixely, kód = odkaz',
        q.match && q.intPx && q.px < px0 && q.w <= 420 - 48 && q.w <= q.panelW, JSON.stringify(q));
      await a.setViewportSize({ width: 360, height: 760 });
      await a.waitForTimeout(300);
      q = await qrState(a);
      const fits = await a.evaluate(`(() => { const s = document.querySelector('${D} svg.qr').getBoundingClientRect(); const d = document.querySelector('${D}').getBoundingClientRect();
        return s.left >= d.left && s.right <= d.right && document.documentElement.scrollWidth <= innerWidth; })()`);
      check('47a: úzké okno (360) – kód se vejde do panelu i listu, bez vodorovného posunu, celé pixely, kód = odkaz',
        q.match && q.intPx && q.w <= q.panelW && fits, JSON.stringify(q) + ' fits ' + fits);
      await shot(a, 'qr02c-po-zmene-sirky');
      await a.setViewportSize({ width: 1280, height: 850 });
      await a.waitForTimeout(300);
      q = await qrState(a);
      check('47a: zpět 1280×850 – kód zase 3 px na modul', q.match && Math.round(q.px) === 3, JSON.stringify(q));
      // Změna okna, která velikost kódu nemění (na telefonu schování adresního řádku): kód se nepřekreslí.
      await a.evaluate(`window.__svg0 = document.querySelector('${D} svg.qr')`);
      await a.setViewportSize({ width: 1280, height: 800 });
      await a.waitForTimeout(300);
      check('47a: nižší okno bez změny velikosti kódu (1280×800) – kód se nepřekreslí (stejný prvek)',
        await a.evaluate(`window.__svg0 === document.querySelector('${D} svg.qr') && document.querySelector('${D} svg.qr').isConnected`));
      await a.setViewportSize({ width: 1280, height: 850 });
      await closeShare(a);
      check('47a: bez chyb konzole', errors.length === 0, errors.join(' | '));
      await ctx.close();
    }

    // ---------- 47b. obnova za otevřeného dialogu, hranice QR, pojistka souboru ----------
    {
      const ctx = await context();
      const { page: a, errors: errA } = await open(ctx, base);
      await demo(a);
      const id = await a.evaluate('lyriconDebug.song().id');
      const { page: b, errors: errB } = await open(ctx, base);
      await waitFor(b, `lyriconDebug.song().id === ${JSON.stringify(id)}`);
      await a.bringToFront();
      await openShare(a);
      await a.click(`${D} .share-qr-btn`);
      await a.waitForSelector(`${D} svg.qr`);
      const url0 = await a.inputValue(`${D} .share-url`);
      // Stav panelu hned po události storage (posluchač přidaný po aplikaci běží až po ní), ještě před obnovou.
      await a.evaluate(`window.__qrH0 = document.querySelector('${D} .share-qr-panel').offsetHeight;
        window.addEventListener('storage', (e) => { if (window.__qrAfter || e.key !== LC.store.SONG_PREFIX + lyriconDebug.song().id) return;
        const p = document.querySelector('${D} .share-qr-panel');
        window.__qrAfter = { svg: !!p.querySelector('svg.qr'), text: p.textContent, url: document.querySelector('${D} .share-url').value, h0: window.__qrH0, h: p.offsetHeight }; })`);
      await b.evaluate(`(async () => { lyriconDebug.act({ type: 'setTitle', t: 'Nový název z jiné karty' }); await lyriconDebug.flush(); })()`);
      await waitFor(a, '!!window.__qrAfter', 5000);
      const after = await a.evaluate('window.__qrAfter');
      check('47b: hned po změně v jiné kartě (před obnovou) – v panelu žádný kód staré verze, jen „Obnovuji QR kód…“',
        !after.svg && after.text === 'Obnovuji QR kód…' && after.url === url0, JSON.stringify(after));
      check('47b: během obnovy se panel nezmenší (drží výšku kódu)', after.h0 > 100 && after.h >= after.h0, JSON.stringify(after));
      await waitFor(a, `document.querySelector('${D} .share-url').value !== ${JSON.stringify(url0)}`, 5000);
      let q = await qrState(a);
      check('47b: jiná karta změní píseň – kód se vymění s odkazem (aria-label s novým názvem), fokus v dialogu',
        q.svg && q.match && q.label === 'QR kód s odkazem na píseň „Nový název z jiné karty“' && q.focusIn, JSON.stringify(q));
      check('47b: zpráva „Píseň se mezitím změnila v jiné kartě. Odkaz i QR kód se obnovily na aktuální verzi. Kdo už kód naskenoval, ať ho načte znovu.“',
        (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Odkaz i QR kód se obnovily na aktuální verzi. Kdo už kód naskenoval, ať ho načte znovu.', await msgText(a));
      // Úprava v této kartě.
      const url1 = await a.inputValue(`${D} .share-url`);
      const svgAfterAct = await a.evaluate(`(async () => { const p = document.querySelector('${D} .share-qr-panel'); const h0 = p.offsetHeight;
        lyriconDebug.act({ type: 'setTitle', t: 'Název z této karty' });
        const r = { svg: !!p.querySelector('svg.qr'), text: p.textContent, h0, h: p.offsetHeight };
        await lyriconDebug.flush(); return r; })()`);
      check('47b: úprava v této kartě – hned po změně (před obnovou) žádný kód staré verze, jen „Obnovuji QR kód…“, výška panelu se nezmenší',
        !svgAfterAct.svg && svgAfterAct.text === 'Obnovuji QR kód…' && svgAfterAct.h0 > 100 && svgAfterAct.h >= svgAfterAct.h0, JSON.stringify(svgAfterAct));
      await waitFor(a, `document.querySelector('${D} .share-url').value !== ${JSON.stringify(url1)}`, 5000);
      q = await qrState(a);
      check('47b: úprava v této kartě – „Píseň se změnila, odkaz i QR kód se obnovily.“, kód = nový odkaz',
        (await msgText(a)) === 'Píseň se změnila, odkaz i QR kód se obnovily.' && q.match, (await msgText(a)) + ' ' + JSON.stringify(q));
      // Přes hranici (verze 40, víc QR neunese) a zpět.
      await a.focus(`${D} .share-qr-btn`);
      // Druhá karta nejdřív načte změnu z této karty (jinak by její zápis byl souběh → kopie).
      await b.reload();
      await b.waitForSelector('html[data-ready="1"]');
      await waitFor(b, `lyriconDebug.song().t === 'Název z této karty'`, 5000);
      await b.evaluate(`(async () => { let x = 5; const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; const A = 'abcdefghijklmnopqrstuvwxyz ';
        lyriconDebug.act({ type: 'setSongNote', n: Array.from({ length: 3600 }, () => A[Math.floor(rnd() * A.length)]).join('') }); await lyriconDebug.flush(); })()`);
      await waitFor(a, `!!document.querySelector('${D} .share-qr-none')`, 5000);
      q = await qrState(a);
      const lenOver = (await a.inputValue(`${D} .share-url`)).length;
      const cap = await a.evaluate('LC.qr.capacity(LC.qr.MAX_VERSION)');
      check('47b: odkaz přes hranici QR – místo kódu věta „Tahle píseň se do QR kódu nevejde…“, tlačítko QR zůstane rozbalené s fokusem',
        lenOver > cap && lenOver < 8000 && !q.svg && q.none === NONE && q.expanded === 'true' && q.focusBtn, lenOver + ' ' + JSON.stringify(q));
      check('47b: odkaz přes hranici QR – zpráva netvrdí, že se obnovil QR kód („Odkaz se obnovil na aktuální verzi.“)',
        (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Odkaz se obnovil na aktuální verzi.', await msgText(a));
      await shot(a, 'qr03-nevejde-se');
      // Hustý kód nad dřívější hranicí 1 952 bajtů: ukáže se, na počítači 3 px na modul, dialog se vejde do okna.
      await b.evaluate(`(async () => { let x = 5; const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; const A = 'abcdefghijklmnopqrstuvwxyz ';
        for (let len = 300; len < 3600; len += 60) {
          const s = LC.ops.apply(lyriconDebug.song(), { type: 'setSongNote', n: Array.from({ length: len }, () => A[Math.floor(rnd() * A.length)]).join('') }).song;
          if ((await LC.codec.encode(s)).length < 2760) continue;
          lyriconDebug.act({ type: 'setSongNote', n: s.n }); break;
        }
        await lyriconDebug.flush(); })()`);
      await waitFor(a, `!!document.querySelector('${D} svg.qr')`, 5000);
      q = await qrState(a);
      const lenDense = (await a.inputValue(`${D} .share-url`)).length;
      check('47b: dlouhý odkaz nad 1 952 znaků – kód se ukáže, 3 px na modul, dialog v okně, popisek radí odkaz nebo soubor',
        lenDense > 2600 && lenDense <= cap && q.match && Math.round(q.px) === 3 && q.w <= q.panelW && /hustý kód/.test(q.caption || '') &&
          (await a.evaluate(`(() => { const r = document.querySelector('${D}').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`)), lenDense + ' ' + JSON.stringify(q));
      await shot(a, 'qr03b-husty');
      await b.evaluate(`(async () => { lyriconDebug.act({ type: 'setSongNote', n: '' }); await lyriconDebug.flush(); })()`);
      await waitFor(a, `!!document.querySelector('${D} svg.qr')`, 5000);
      q = await qrState(a);
      check('47b: zpátky pod hranici – kód se vrátí a sedí s odkazem', q.match && !q.none && q.focusBtn, JSON.stringify(q));
      // Pojistka souboru: jiná karta změní píseň a klepnutí přijde dřív, než se dialog obnoví.
      let downloads = 0;
      a.on('download', () => downloads++);
      // Klepnutí hned při události storage (dřív, než se dialog sám obnoví).
      await a.evaluate(`window.addEventListener('storage', () => document.querySelector('${D} .share-file').click(), { once: true })`);
      await b.evaluate(`(async () => { lyriconDebug.act({ type: 'setTitle', t: 'Ještě novější název' }); await lyriconDebug.flush(); })()`);
      await waitFor(a, `/Ještě novější název/.test(document.querySelector('${D} h2').textContent)`, 5000);
      await a.waitForTimeout(300);
      check('47b pojistka: klepnutí na soubor starší verze nic nestáhne, „…Stáhni ho znovu, bude aktuální.“',
        downloads === 0 && (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Stáhni ho znovu, bude aktuální.', downloads + ' ' + (await msgText(a)));
      q = await qrState(a);
      check('47b pojistka: kód se obnovil s odkazem', q.match && /Ještě novější název/.test(q.label || ''), JSON.stringify(q));
      await closeShare(a);
      // Zavřený panel se nepočítá: po změně a novém rozbalení kód aktuální verze.
      await openShare(a);
      await b.evaluate(`(async () => { lyriconDebug.act({ type: 'setTitle', t: 'Název při zavřeném QR' }); await lyriconDebug.flush(); })()`);
      await waitFor(a, `/Název při zavřeném QR/.test(document.querySelector('${D} h2').textContent)`, 5000);
      check('47b: změna při zavřeném QR – zpráva jen o odkazu', (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Odkaz se obnovil na aktuální verzi.', await msgText(a));
      await a.click(`${D} .share-qr-btn`);
      await a.waitForSelector(`${D} svg.qr`);
      q = await qrState(a);
      check('47b: rozbalení po změně – kód aktuální verze', q.match && /Název při zavřeném QR/.test(q.label || ''), JSON.stringify(q));
      await closeShare(a);
      // Rozbalení během čekající obnovy (jiná karta změnila píseň, dialog se ještě neobnovil): žádný kód
      // staré verze; kód předtím vidět nebyl, takže zpráva nežádá nové naskenování.
      await openShare(a);
      const urlR = await a.inputValue(`${D} .share-url`);
      await a.evaluate(`window.__qrOpenWait = null; window.addEventListener('storage', () => { document.querySelector('${D} .share-qr-btn').click();
        const p = document.querySelector('${D} .share-qr-panel');
        window.__qrOpenWait = { svg: !!p.querySelector('svg.qr'), text: p.textContent, url: document.querySelector('${D} .share-url').value }; }, { once: true })`);
      await b.evaluate(`(async () => { lyriconDebug.act({ type: 'setTitle', t: 'Název při rozbalení' }); await lyriconDebug.flush(); })()`);
      await waitFor(a, '!!window.__qrOpenWait', 5000);
      const openWait = await a.evaluate('window.__qrOpenWait');
      check('47b: rozbalení během čekající obnovy – žádný kód staré verze, jen „Obnovuji QR kód…“',
        !openWait.svg && openWait.text === 'Obnovuji QR kód…' && openWait.url === urlR, JSON.stringify(openWait));
      await waitFor(a, `/Název při rozbalení/.test(document.querySelector('${D} h2').textContent) && !!document.querySelector('${D} svg.qr')`, 5000);
      q = await qrState(a);
      check('47b: rozbalení během čekající obnovy – po obnově kód aktuální verze', q.match && /Název při rozbalení/.test(q.label || ''), JSON.stringify(q));
      check('47b: kód před změnou nebyl vidět – zpráva bez „Kdo už kód naskenoval…“',
        (await msgText(a)) === 'Píseň se mezitím změnila v jiné kartě. Odkaz i QR kód se obnovily na aktuální verzi.', await msgText(a));
      // Změna okna během čekající obnovy (úprava v této kartě v posluchači resize, před snímkem): starý kód se nevykreslí.
      await a.evaluate(`window.__qrResizeWait = null; window.addEventListener('resize', () => { lyriconDebug.act({ type: 'setTitle', t: 'Název při změně okna' });
        requestAnimationFrame(() => requestAnimationFrame(() => { const p = document.querySelector('${D} .share-qr-panel');
          window.__qrResizeWait = { svg: !!p.querySelector('svg.qr'), text: p.textContent }; })); }, { once: true })`);
      await a.setViewportSize({ width: 1000, height: 850 });
      await waitFor(a, '!!window.__qrResizeWait', 5000);
      const resizeWait = await a.evaluate('window.__qrResizeWait');
      check('47b: změna okna během čekající obnovy – žádný kód staré verze, jen „Obnovuji QR kód…“',
        !resizeWait.svg && resizeWait.text === 'Obnovuji QR kód…', JSON.stringify(resizeWait));
      await waitFor(a, `/Název při změně okna/.test(document.querySelector('${D} h2').textContent) && !!document.querySelector('${D} svg.qr')`, 5000);
      q = await qrState(a);
      check('47b: změna okna během čekající obnovy – po obnově kód aktuální verze', q.match && /Název při změně okna/.test(q.label || ''), JSON.stringify(q));
      await a.setViewportSize({ width: 1280, height: 850 });
      await closeShare(a);
      check('47b: bez chyb konzole', errA.length === 0 && errB.length === 0, [...errA, ...errB].join(' | '));
      await ctx.close();
    }

    // ---------- 47c. odkaz nad 8 000 znaků ----------
    {
      const ctx = await context();
      const { page: a, errors } = await open(ctx, base);
      await demo(a);
      await setNote(a, 9800);
      await openShare(a);
      await a.click(`${D} .share-qr-btn`);
      await a.waitForSelector(`${D} .share-qr-none`);
      const st = await a.evaluate(`(() => { const d = document.querySelector('${D}');
        return { len: d.querySelector('.share-url').value.length, long: d.querySelector('.share-long') ? d.querySelector('.share-long').textContent : '', longBtn: !!d.querySelector('.share-long button'),
          files: d.querySelectorAll('.share-file').length, primary: d.querySelector('.share-more .share-file').classList.contains('primary'), qrBtn: !!d.querySelector('.share-qr-btn') }; })()`);
      const q = await qrState(a);
      check('47c: nad 8 000 znaků – „Odkaz je dlouhý, ne všude projde.“ bez vlastního tlačítka, jediné tlačítko souboru primary, QR nevejde se',
        st.len > 8000 && /^Odkaz je dlouhý, ne všude projde\./.test(st.long) && !st.longBtn && st.files === 1 && st.primary && st.qrBtn && q.none === NONE, JSON.stringify(st) + JSON.stringify(q));
      await shot(a, 'qr04-dlouhy-odkaz');
      // Zpátky pod 8 000 za otevřeného dialogu: blok zmizí, soubor už není primary.
      await setNote(a, 0);
      await waitFor(a, `!document.querySelector('${D} .share-long')`, 5000);
      const prim = await a.evaluate(`document.querySelector('${D} .share-file').classList.contains('primary')`);
      await waitFor(a, `!!document.querySelector('${D} svg.qr')`, 5000);
      check('47c: zkrácení za otevřeného dialogu – blok zmizí, soubor obyčejné tlačítko, kód se ukáže', !prim && (await qrState(a)).match);
      await closeShare(a);
      check('47c: bez chyb konzole', errors.length === 0, errors.join(' | '));
      await ctx.close();
    }

    // ---------- 47d. telefon 390, DPR 3: Poslat soubor…, QR přes šířku listu ----------
    for (const scheme of ['light', 'dark']) {
      const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, colorScheme: scheme });
      await ctx.addInitScript(shareStub());
      const { page: p, errors } = await open(ctx, base);
      await demo(p);
      await openShare(p);
      const st = await p.evaluate(`(() => { const d = document.querySelector('${D}'); const b = d.querySelector('.share-more .share-file'); const q = d.querySelector('.share-qr-btn');
        const rb = b.getBoundingClientRect(), rq = q.getBoundingClientRect();
        return { text: b.textContent, ico: !!b.querySelector('.ico-share'), h: Math.min(rb.height, rq.height), row: Math.abs(rb.top - rq.top) < 1, native: !!d.querySelector('.share-native') }; })()`);
      check(`47d ${scheme}: telefon s canShare – „Poslat soubor…“ (ikona sdílení) vedle „QR kód“, obě ≥ 44 px, Sdílet… zůstává`,
        st.text === 'Poslat soubor…' && st.ico && st.h >= 44 && st.row && st.native, JSON.stringify(st));
      await p.tap(`${D} .share-qr-btn`);
      await p.waitForSelector(`${D} svg.qr`);
      await p.waitForTimeout(300);
      const q = await qrState(p);
      check(`47d ${scheme}: QR přes šířku listu – 7 px na modul (DPR 3), nejvýš 360 px, celý v zobrazení, kód = odkaz`,
        q.match && q.intPx && Math.round(q.px) === 7 && q.w <= Math.min(360, q.panelW) && q.inView && q.colors === '#fff #000 rgb(255, 255, 255)', JSON.stringify(q));
      await shot(p, `qr05-telefon-${scheme}`);
      if (scheme === 'dark') {
        check('47d: bez chyb konzole (tmavý)', errors.length === 0, errors.join(' | '));
        await ctx.close();
        continue;
      }
      // Poslat soubor…: soubor .lyricon s aktuální verzí, zpráva v dialogu.
      await p.evaluate('window.__share.delay = 1500');
      await p.tap(`${D} .share-more .share-file`);
      const during = await p.evaluate(`document.querySelector('${D} .share-more .share-file').getAttribute('aria-disabled')`);
      // Playwright na aria-disabled tlačítko jinak čeká, až se povolí.
      await p.tap(`${D} .share-more .share-file`, { force: true });
      await waitFor(p, `document.querySelector('${D} .share-msg').textContent !== ''`, 5000);
      const calls = await p.evaluate('window.__share.calls');
      const same = await p.evaluate(sameSong(`document.querySelector('${D} .share-url').value`, calls[0] ? calls[0].content : '{}'));
      const after = await p.evaluate(`(() => { const b = document.querySelector('${D} .share-more .share-file'); return { dis: b.getAttribute('aria-disabled'), focus: document.activeElement === b }; })()`);
      check('47d: Poslat soubor… – jedno volání share se souborem marešův-blues.lyricon (application/json) = verze v poli, „Soubor odeslán přes Sdílet.“',
        calls.length === 1 && calls[0].n === 1 && calls[0].name === 'marešův-blues.lyricon' && calls[0].type === 'application/json' && same && (await msgText(p)) === 'Soubor odeslán přes Sdílet.', JSON.stringify(calls.map((c) => ({ ...c, content: c.content.length }))) + ' ' + (await msgText(p)));
      check('47d: během nabídky aria-disabled (druhé klepnutí nic), potom fokus zpět na tlačítko', during === 'true' && after.dis === null && after.focus, during + ' ' + JSON.stringify(after));
      await p.evaluate(`(() => { window.__share.mode = 'abort'; window.__share.delay = 0; document.querySelector('${D} .share-msg').textContent = ''; })()`);
      let downloads = 0;
      p.on('download', () => downloads++);
      await p.tap(`${D} .share-more .share-file`);
      await p.waitForTimeout(300);
      check('47d: zavřená nabídka (AbortError) – nic nehlásí, nic nestáhne, fokus na tlačítku',
        (await msgText(p)) === '' && downloads === 0 && (await p.evaluate(`document.activeElement === document.querySelector('${D} .share-more .share-file')`)), await msgText(p));
      await p.evaluate(`window.__share.mode = 'notallowed'`);
      const [dl] = await Promise.all([p.waitForEvent('download'), p.tap(`${D} .share-more .share-file`)]);
      await waitFor(p, `document.querySelector('${D} .share-msg').textContent !== ''`, 3000);
      check('47d: jiná chyba – „Sdílení se nepovedlo, soubor se místo toho stáhl.“ a stažení',
        (await msgText(p)) === 'Sdílení se nepovedlo, soubor se místo toho stáhl.' && dl.suggestedFilename() === 'marešův-blues.lyricon', await msgText(p));
      await shot(p, 'qr06-telefon-poslat-soubor');
      await closeShare(p);
      check('47d: bez chyb konzole', errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
    {
      // Telefon bez sdílení souborů: Stáhnout soubor.
      const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await ctx.addInitScript(shareStub());
      await ctx.addInitScript(`window.__share.can = false`);
      const { page: p, errors } = await open(ctx, base);
      await demo(p);
      await openShare(p);
      const text = await p.textContent(`${D} .share-more .share-file`);
      check('47d: telefon, kde canShare soubor neumí – „Stáhnout soubor“', text === 'Stáhnout soubor', text);
      await closeShare(p);
      check('47d: bez chyb konzole (bez canShare)', errors.length === 0, errors.join(' | '));
      await ctx.close();
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
};
