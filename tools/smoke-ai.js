// Smoke 20 – v1.2 krok 3: aplikace v headless Chromiu ↔ skutečný most lyricon-mcp (mcp/index.js jako
// podproces se stdio klientem MCP v testu). Stránka běží ze statického serveru na 127.0.0.1, takže
// Chromium se na místní síť neptá (tech v1.2 kap. 0). Jména a texty jsou vymyšlené (Tomáš TK).
//  - patička ✦ Připojit AI (počítač ano, telefon ne), dialog, chybný kód, kód z lyricon_pair → připojeno,
//    ukazatel ✦ AI, lyricon_status;
//  - create_song, edit_song otevřené písně (pauza psaní, ✦, jeden krok Zpět, kurzor), psaní mezi čtením
//    a zápisem → stale, úprava jiné písně (Otevřít, Vrátit, · AI), píseň otevřená v jiné kartě (kopie);
//  - smazání s potvrzením (Nechat, Smazat + Vrátit, zrušení klientem), přehled změn;
//  - obnovení stránky (resume bez kódu), jiná karta (replaced), Odpojit AI, zavřená karta (app_closed),
//    konec AI klienta (AI se odpojila), most neběží, file://;
//  - Rýmy: odkaz v panelu Řádek, výběr, Alt+R (nová karta jen s jedním slovem), prázdný řádek, telefon.
// Jen sekce 20: SMOKE_ONLY=20.
'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CODE = '135790';

/** @param {any} t pomocníci ze smoke.js */
module.exports = async function smokeAi(t) {
  const { browser, port, check, open, shot, waitFor } = t;
  const { spawnBridge } = await import(pathToFileURL(path.join(__dirname, '..', 'mcp', 'test', 'helpers.js')).href);
  const base = `http://127.0.0.1:${port}/sub/dir/index.html`;
  /** @type {any[]} */
  const bridges = [];
  const contexts = [];

  async function bridge(clientName = 'claude-code') {
    const b = spawnBridge([], { LYRICON_MCP_TEST: '1', LYRICON_MCP_TEST_CODE: CODE });
    bridges.push(b);
    await b.ready();
    await b.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: clientName, version: '1' } });
    b.notify('notifications/initialized');
    return b;
  }
  /** Výsledek nástroje: { text, isError, data }. */
  async function tool(b, name, args = {}) {
    const r = await b.callTool(name, args);
    const text = r.content[0].text;
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* text chyby */
    }
    return { text, isError: !!r.isError, data };
  }
  async function newContext(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    contexts.push(ctx);
    // Nic nesmí jít ven (rymovac.cz se jen zaznamená a zablokuje).
    await ctx.route(() => true, (route) => {
      const u = route.request().url();
      if (u.startsWith('file://') || u.startsWith('http://127.0.0.1:') || u.startsWith('ws://127.0.0.1:')) return route.continue();
      outside.push(u);
      return route.abort();
    });
    return ctx;
  }
  /** @type {string[]} */
  const outside = [];
  const toastText = (page) => page.evaluate(`(() => { const t = document.querySelector('#toast:not(.hidden) .toast-text'); return t ? t.textContent : ''; })()`);
  const waitToast = (page, re, ms = 8000) => waitFor(page, `(() => { const t = document.querySelector('#toast:not(.hidden) .toast-text'); return !!t && ${re}.test(t.textContent); })()`, ms)
    .catch(async (err) => { throw new Error(err.message + ' – lišta: ' + JSON.stringify(await toastText(page))); });
  const lib = (page) => page.evaluate(`[...document.querySelectorAll('#library .song')].map((li) => li.querySelector('.song-title').textContent + ' | ' + li.querySelector('.song-meta').textContent)`);

  /** Připojit AI přes dialog s kódem. */
  async function pairViaDialog(page, code) {
    await page.click('.lib-foot .lib-ai');
    await page.waitForSelector('dialog.ai-dialog[open] input.ai-code-input');
    await page.fill('dialog.ai-dialog input.ai-code-input', '');
    await page.type('dialog.ai-dialog input.ai-code-input', code);
  }

  try {
    // ---------- 20a. patička, dialog, chybný kód, připojení ----------
    const ctx = await newContext();
    const { page, errors } = await open(ctx, base);
    const link = await page.evaluate(`(() => { const b = document.querySelector('.lib-foot .lib-ai'); return b ? { text: b.textContent, icon: !!b.querySelector('svg.ico-spark'), visible: b.offsetParent !== null } : null; })()`);
    check('AI: v patičce knihovny tichý odkaz ✦ Připojit AI (počítač, ✦ jako ikona)', !!link && link.visible && link.icon && link.text === 'Připojit AI', JSON.stringify(link));
    check('AI: bez připojení v hlavičce nic', await page.evaluate(`document.getElementById('ai-ind').classList.contains('hidden')`));

    // Most neběží: chyba „neběží“ a rozbalený návod.
    await pairViaDialog(page, CODE);
    await waitFor(page, `!!document.querySelector('dialog.ai-dialog .ai-error:not(.hidden)')`, 15000);
    const notRunning = await page.evaluate(`(() => ({ err: document.querySelector('dialog.ai-dialog .ai-error').textContent, code: [...document.querySelectorAll('dialog.ai-dialog .ai-error code')].map((c) => [c.textContent, getComputedStyle(c).whiteSpace]), install: document.querySelector('dialog.ai-dialog details.ai-install').open, role: document.querySelector('dialog.ai-dialog .ai-error').getAttribute('role'), focus: document.activeElement.className }))()`);
    check('AI: most neběží → „lyricon-mcp na tomto počítači neběží“, návod rozbalený, role=alert, fokus v poli',
      /^lyricon-mcp na tomto počítači neběží\. Napiš AI „Připoj se k Lyriconu“/.test(notRunning.err) &&
      /Na vlastní adrese Lyriconu ho spusť s --allow-origin https:\/\/tvoje-adresa\.cz \(návod, bod „Vlastní instalace“\)\.$/.test(notRunning.err) && !/[\u200b-\u200f\u2060-\u2064\ufeff\u00ad]/.test(notRunning.err) && JSON.stringify(notRunning.code) === JSON.stringify([['--allow-origin', 'nowrap'], ['https://tvoje-adresa.cz', 'normal']]) && notRunning.install && notRunning.role === 'alert' && /ai-code-input/.test(notRunning.focus), JSON.stringify(notRunning));
    const guide = await page.evaluate(`document.querySelector('dialog.ai-dialog details.ai-install').textContent`);
    check('AI: návod k instalaci – Node.js 22, Claude Code i Desktop, příkazy ke kopírování', /Node\.js 22/.test(guide) && /claude mcp add --scope user lyricon -- node \/cesta\/k\/lyricon\/mcp\/index\.js/.test(guide) && /claude_desktop_config\.json/.test(guide) && !/Node\.js 20/.test(guide), guide.slice(0, 200));
    const trust = await page.evaluate(`document.querySelector('dialog.ai-dialog').textContent`);
    check('AI: dialog obsahuje T-AI1–T-AI4 (T-AI3 i ve viditelném textu)', /Co AI z písní přečte, je součástí tvé konverzace s Claude/.test(await page.evaluate(`[...document.querySelectorAll('dialog.ai-dialog .ai-body > p')].map((p) => p.textContent).join(' ')`)) &&
      /Přihlášení ke GitHubu AI nedostane/.test(trust) && /127\.0\.0\.1/.test(trust) && /Příště je potřeba nový kód/.test(trust));
    await shot(page, 'ai01-neběží');
    // Dlouhá vlastní adresa na 320 px: --allow-origin a adresa se zalomí, dialog nepřeteče (UX kontrola štítků 4).
    await page.setViewportSize({ width: 320, height: 700 });
    const narrow = await page.evaluate(`(() => {
      const codes = document.querySelectorAll('dialog.ai-dialog .ai-error code');
      codes[1].textContent = 'https://zpevnik.nase-kapela-na-vylete.cz';
      const d = document.querySelector('dialog.ai-dialog');
      const err = d.querySelector('.ai-error');
      const r = err.getBoundingClientRect();
      const right = Math.max(...[...codes].map((c) => Math.max(...[...c.getClientRects()].map((x) => x.right))));
      return { len: codes[1].textContent.length, dialog: [d.scrollWidth, d.clientWidth], err: [err.scrollWidth, err.clientWidth], right, errRight: r.right, vw: innerWidth };
    })()`);
    check('AI: chyba s 40znakovou adresou na 320 px nepřeteče dialog ani okno', narrow.len >= 40 && narrow.dialog[0] <= narrow.dialog[1] && narrow.err[0] <= narrow.err[1] && narrow.right <= narrow.errRight + 0.5 && narrow.right <= narrow.vw, JSON.stringify(narrow));
    await shot(page, 'ai01b-dlouha-adresa-320');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.keyboard.press('Escape');
    await waitFor(page, `!document.querySelector('dialog.ai-dialog')`);

    const b1 = await bridge('claude-code');
    const pair = await tool(b1, 'lyricon_pair');
    const code = (/Kód pro Lyricon: (\d{3}) (\d{3})/.exec(pair.text) || []).slice(1).join('');
    check('AI: lyricon_pair vrátí kód s pokynem (UX 3.1)', code === CODE && /dole v knihovně klikni na \*\*✦ Připojit AI\*\*/.test(pair.text), pair.text.slice(0, 120));
    const notPaired = await tool(b1, 'lyricon_list_songs');
    check('AI: bez připojení nástroj vrátí not_paired s kódem', notPaired.isError && /kód chyby: not_paired/.test(notPaired.text) && /135 790/.test(notPaired.text));

    await pairViaDialog(page, '000000');
    await waitFor(page, `!!document.querySelector('dialog.ai-dialog .ai-error:not(.hidden)')`, 15000);
    const wrong = await page.evaluate(`document.querySelector('dialog.ai-dialog .ai-error').textContent`);
    check('AI: chybný kód → „Kód nesedí. … Zbývají 4 pokusy.“ (odešle se samo po 6. číslici)', wrong === 'Kód nesedí. Zkontroluj ho v odpovědi AI. Zbývají 4 pokusy.', wrong);
    await shot(page, 'ai02-kod-nesedi');
    // Široké číslice: celý kód se do pole vejde (bez události input, nic se neodešle).
    const fits = await page.evaluate(`(() => { const i = document.querySelector('dialog.ai-dialog input.ai-code-input'); i.value = '888 888'; return { sw: i.scrollWidth, cw: i.clientWidth }; })()`);
    check('AI: pole kódu – „888 888“ se vejde celé (nic se neusekne)', fits.sw <= fits.cw, JSON.stringify(fits));
    await shot(page, 'ai02b-kod-888');
    await page.fill('dialog.ai-dialog input.ai-code-input', '');
    await page.type('dialog.ai-dialog input.ai-code-input', '135 7');
    check('AI: pole kódu doplní mezeru po 3. číslici', (await page.inputValue('dialog.ai-dialog input.ai-code-input')) === '135 7');
    await page.type('dialog.ai-dialog input.ai-code-input', '90');
    await waitFor(page, `!!document.querySelector('dialog.ai-dialog .ai-ok')`, 15000);
    check('AI: ✓ Připojeno: Claude Code', (await page.textContent('dialog.ai-dialog .ai-ok')) === '✓ Připojeno: Claude Code');
    await shot(page, 'ai03-pripojeno');
    await waitFor(page, `!document.querySelector('dialog.ai-dialog')`, 5000);
    check('AI: dialog se po 2 s zavře sám, lišta „AI připojena.“', /^AI připojena\.$/.test(await toastText(page)));
    const ind = await page.evaluate(`(() => { const b = document.getElementById('ai-ind'); return { text: b.textContent, hidden: b.classList.contains('hidden'), label: b.getAttribute('aria-label') }; })()`);
    check('AI: ukazatel v hlavičce ✦ AI s popiskem', !ind.hidden && ind.text === '✦ AI' && ind.label === 'AI připojena – Claude Code. Zobrazit změny od AI.', JSON.stringify(ind));
    check('AI: patička „✦ AI připojena · Claude Code“ (✦ jako ikona)', (await page.textContent('.lib-foot .lib-ai')) === 'AI připojena · Claude Code' && !!(await page.$('.lib-foot .lib-ai.on svg.ico-spark')));
    const status = await tool(b1, 'lyricon_status');
    check('AI: lyricon_status přes skutečnou aplikaci (paired, storage browser, verze nástrojů sedí)',
      !status.isError && status.data.paired === true && status.data.storage === 'browser' && status.data.app.version === '1.2' && !status.data.warning && status.data.bridge.client === 'Claude Code', status.text.slice(0, 200));

    // ---------- 20b. vytvoření, úprava otevřené písně, stale, jiná píseň ----------
    const created = await tool(b1, 'lyricon_create_song', { title: 'Kopec', text: 'Na kopci stojí strom\nvítr ho ohýbá\n\nRefrén:\nhoří to' });
    check('AI: create_song', !created.isError && /^[0-9a-f]{32}$/.test(created.data.id), created.text.slice(0, 200));
    await waitToast(page, /^AI vytvořila píseň „Kopec“\.$/);
    check('AI: lišta „AI vytvořila píseň „Kopec“.“ s Otevřít', (await page.evaluate(`[...document.querySelectorAll('#toast button')].map((b) => b.textContent).join(',')`)) === 'Otevřít');
    await waitFor(page, `[...document.querySelectorAll('#library .song-meta')].some((m) => / · AI$/.test(m.textContent))`);
    check('AI: v knihovně „· AI“ u písně od AI', (await lib(page)).some((x) => /^Kopec \| .* · AI$/.test(x)), (await lib(page)).join(' / '));

    // Uživatel si otevře Kopec (aplikace nikdy nepřepne sama).
    await page.click('#toast button');
    await waitFor(page, `lyriconDebug.song().t === 'Kopec'`);
    await page.click('#editor .line .text');
    await page.keyboard.press('End');
    let st = (await tool(b1, 'lyricon_get_song', { id: created.data.id, format: 'structure' })).data;
    const line1 = st.parts[0].lines[1];
    // Uživatel mezitím napíše znak → stale, jeho text zůstane.
    await page.keyboard.type('!');
    const stale = await tool(b1, 'lyricon_edit_song', { id: created.data.id, baseHash: st.hash, ops: [{ type: 'setText', variant: line1.variants[0].id, x: 'vítr ho láme' }] });
    check('AI: psaní mezi čtením a zápisem → stale („Uživatel píseň mezitím upravil…“), text uživatele zůstal',
      stale.isError && /kód chyby: stale/.test(stale.text) && /^Uživatel píseň mezitím upravil/.test(stale.text) &&
      (await page.evaluate(`lyriconDebug.song().p[0].r.map((l) => lyriconDebug.song().a[lyriconDebug.song().r[l].m].x)[0]`)) === 'Na kopci stojí strom!', stale.text.slice(0, 120));
    // Pauza psaní: uživatel 2 s mačká šipky (bez změny textu), zápis AI přijde až potom.
    st = (await tool(b1, 'lyricon_get_song', { id: created.data.id, format: 'structure' })).data;
    // První klávesa dřív, než volání odejde (jinak může zápis proběhnout ještě před psaním).
    await page.keyboard.press('ArrowLeft');
    const typing = (async () => {
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
        await page.waitForTimeout(200);
      }
      return Date.now();
    })();
    const editP = tool(b1, 'lyricon_edit_song', { id: created.data.id, baseHash: st.hash, ops: [{ type: 'setText', variant: line1.variants[0].id, x: 'vítr ho láme' }, { type: 'addVariant', line: line1.id, x: 'vítr se opírá' }] });
    const [typedUntil, edit] = await Promise.all([typing, editP]);
    const doneAt = Date.now();
    check('AI: zápis do otevřené písně až v pauze psaní (≥ 1 s po poslední klávese)', !edit.isError && doneAt - typedUntil >= 800, `${doneAt - typedUntil} ms; ${edit.text.slice(0, 100)}`);
    await waitToast(page, /^AI upravila 1 řádek \(Sloka 1\)\.$/);
    const marks = await page.evaluate(`(() => { const rows = [...document.querySelectorAll('#editor .line')]; return rows.map((r) => ({ ai: r.classList.contains('ai'), mark: r.querySelector('.ai-mark').textContent, label: r.querySelector('.text').getAttribute('aria-label'), focus: document.activeElement === r.querySelector('.text') })); })()`);
    check('AI: změněný řádek má ✦ a popisek „změnila AI“, ostatní ne; kurzor zůstal v řádku 1',
      marks[1].ai && marks[1].mark === '✦' && /, změnila AI$/.test(marks[1].label) && !marks[0].ai && marks[0].focus, JSON.stringify(marks.slice(0, 2)));
    await shot(page, 'ai04-uprava-otevrene');
    check('AI: v panelu řádku je nová varianta od AI', (await page.evaluate(`lyriconDebug.song().r[${JSON.stringify(line1.id)}].v.length`)) === 2);
    await page.waitForTimeout(3200);
    check('AI: mátové pozadí po 3 s vybledne, ✦ zůstane', await page.evaluate(`(() => { const r = document.querySelectorAll('#editor .line')[1]; return !r.classList.contains('ai-fresh') && r.classList.contains('ai'); })()`));
    await page.keyboard.press('Control+z');
    const undone = await page.evaluate(`(() => { const s = lyriconDebug.song(); const l = s.r[${JSON.stringify(line1.id)}]; return { x: s.a[l.m].x, v: l.v.length, first: s.a[s.r[s.p[0].r[0]].m].x }; })()`);
    check('AI: Ctrl+Z vrátí celou úpravu od AI jedním krokem, text uživatele zůstane', undone.x === 'vítr ho ohýbá' && undone.v === 1 && undone.first === 'Na kopci stojí strom!', JSON.stringify(undone));
    await page.keyboard.press('Control+Shift+z');
    // Uživatel upraví řádek s ✦ → značka zmizí.
    check('AI: Ctrl+Shift+Z vrátí úpravu od AI i s ✦', (await page.evaluate(`document.querySelectorAll('#editor .line.ai').length`)) === 1);
    await page.click(`#editor [data-line="${line1.id}"] .text`);
    await page.keyboard.press('End');
    await page.keyboard.type('.');
    check('AI: úprava řádku uživatelem zruší ✦', !(await page.evaluate(`document.querySelectorAll('#editor .line.ai').length`)));
    // Jen nová varianta od AI (text řádku stejný) → řádek dostane ✦ (UX kontrola kroku 3, bod 4).
    st = (await tool(b1, 'lyricon_get_song', { id: created.data.id, format: 'structure' })).data;
    const addV = await tool(b1, 'lyricon_edit_song', { id: created.data.id, baseHash: st.hash, ops: [{ type: 'addVariant', line: line1.id, x: 'vítr se láme' }] });
    check('AI: přidání varianty projde', !addV.isError, addV.text.slice(0, 100));
    await waitToast(page, /^AI upravila 1 řádek \(Sloka 1\)\.$/);
    const vMarks = await page.evaluate(`[...document.querySelectorAll('#editor .line')].slice(0, 2).map((r) => r.querySelector('.ai-mark').textContent)`);
    check('AI: nová varianta od AI → ✦ u řádku, jiné řádky bez ✦', vMarks[1] === '✦' && vMarks[0] === '', JSON.stringify(vMarks));
    await shot(page, 'ai04b-varianta-od-ai');
    await page.evaluate('lyriconDebug.flush()');

    // Jiná (zavřená) píseň; předchozí lišty od AI mimo okno slučování (5 s).
    await page.waitForTimeout(5100);
    const other = await tool(b1, 'lyricon_create_song', { title: 'Zimní', text: 'Sníh padá\nna střechy' });
    st = (await tool(b1, 'lyricon_get_song', { id: other.data.id, format: 'structure' })).data;
    const e2 = await tool(b1, 'lyricon_edit_song', { id: other.data.id, baseHash: st.hash, ops: [{ type: 'insertLine', part: st.parts[0].id, text: 'a mráz kreslí' }] });
    check('AI: úprava jiné písně projde', !e2.isError, e2.text.slice(0, 100));
    await waitToast(page, /^AI upravila „Zimní“\.$/);
    check('AI: lišta u jiné písně [Otevřít] [Vrátit], otevřená píseň se nepřepnula',
      (await page.evaluate(`[...document.querySelectorAll('#toast button')].map((b) => b.textContent).join(',')`)) === 'Otevřít,Vrátit' && (await page.evaluate(`lyriconDebug.song().t`)) === 'Kopec');
    // Hned další změna jiné písně (otevřený Kopec) → souhrnná lišta.
    const k2 = (await tool(b1, 'lyricon_get_song', { id: created.data.id })).data;
    await tool(b1, 'lyricon_edit_song', { id: created.data.id, baseHash: k2.hash, ops: [{ type: 'setSongNote', n: 'zkusit pomaleji', b: 'TK' }] });
    await waitToast(page, /^AI upravila 2 písně\.$/);
    check('AI: víc písní během 5 s = jedna lišta „AI upravila 2 písně.“ [Zobrazit]', (await page.evaluate(`document.querySelector('#toast button').textContent`)) === 'Zobrazit');
    await page.click('#toast button');
    await page.waitForSelector('dialog.ai-dialog[open] .ai-changes');
    const overview = await page.evaluate(`[...document.querySelectorAll('dialog.ai-dialog .ai-change')].map((li) => li.querySelector('.ai-what').textContent + ' [' + [...li.querySelectorAll('button')].map((b) => b.textContent + (b.disabled ? '-' : '')).join(',') + ']')`);
    check('AI: přehled změn – nejnovější nahoře, Vrátit jen u poslední změny každé písně',
      overview[0] === 'Upravila „Kopec“. [Vrátit]' && overview[1] === 'Upravila „Zimní“. [Otevřít,Vrátit]' && overview[2] === 'Vytvořila píseň „Zimní“. [Otevřít]' &&
      overview.filter((x) => x === 'Upravila „Kopec“ – 1 řádek (Sloka 1). []').length === 2 && overview.length === 6, overview.join(' / '));
    check('AI: přehled – kdo a odkdy', /^✦ Claude Code · připojeno od \d+:\d\d · tato karta$/.test(await page.textContent('dialog.ai-dialog .ai-who')));
    const row = await page.evaluate(`(() => { const bs = [...document.querySelectorAll('dialog.ai-dialog .ai-actions button')]; const r = bs.map((b) => b.getBoundingClientRect()); const db = document.querySelector('dialog.ai-dialog .dialog-buttons'); return { labels: bs.map((b) => b.textContent), sameRow: r.length === 2 && Math.abs(r[0].top - r[1].top) < 2, leftFirst: r.length === 2 && r[0].left < r[1].left, bottomHidden: !db || db.offsetParent === null }; })()`);
    check('AI: dialog „AI připojena“ – Odpojit AI vlevo a Zavřít vpravo v jedné řadě', row.labels.join(',') === 'Odpojit AI,Zavřít' && row.sameRow && row.leftFirst && row.bottomHidden, JSON.stringify(row));
    await shot(page, 'ai05-prehled-zmen');
    // Vrátit úpravu zavřené písně z přehledu.
    await page.click('dialog.ai-dialog .ai-change:nth-child(2) button:last-child');
    await waitFor(page, `(async () => { const u = localStorage.getItem('lyricon:song:' + ${JSON.stringify(other.data.id)}); const s = (await LC.codec.decode(u)).song; return s.p[0].r.length === 2; })()`);
    check('AI: Vrátit u zavřené písně vrátí stav před AI (CAS)', true);
    await page.click('dialog.ai-dialog .ai-actions .ai-close');
    await waitFor(page, `!document.querySelector('dialog.ai-dialog')`);

    // Píseň otevřená v jiné kartě: AI ji změní, druhá karta pak píše → kopie, nic se nepřepíše.
    const { page: p2 } = await open(ctx, base);
    await p2.click(`#library .song[data-song="${other.data.id}"] .song-open`);
    await waitFor(p2, `lyriconDebug.song().t === 'Zimní'`);
    st = (await tool(b1, 'lyricon_get_song', { id: other.data.id, format: 'structure' })).data;
    await tool(b1, 'lyricon_edit_song', { id: other.data.id, baseHash: st.hash, ops: [{ type: 'setTitle', t: 'Zimní noc' }] });
    await p2.click('#editor .line .text');
    await p2.keyboard.press('End');
    await p2.keyboard.type(' tiše');
    await p2.evaluate('lyriconDebug.flush()');
    await waitFor(p2, `/souběžná úprava/.test(document.getElementById('notice').textContent)`);
    const after = await page.evaluate(`(async () => { const s = (await LC.codec.decode(localStorage.getItem('lyricon:song:' + ${JSON.stringify(other.data.id)}))).song; return s.t; })()`);
    check('AI: píseň otevřená v jiné kartě – zápis AI zůstal, psaní druhé karty je kopie (souběh)', after === 'Zimní noc', after);
    await p2.close();

    // ---------- 20c. smazání s potvrzením ----------
    const zim = (await tool(b1, 'lyricon_get_song', { id: other.data.id })).data;
    let delP = tool(b1, 'lyricon_delete_song', { id: other.data.id, baseHash: zim.hash });
    await page.waitForSelector('dialog.ai-confirm[open]');
    const conf = await page.evaluate(`(() => { const d = document.querySelector('dialog.ai-confirm'); return { role: d.getAttribute('role'), text: d.textContent, focus: document.activeElement.textContent, danger: d.querySelector('.danger').textContent, title: document.title }; })()`);
    check('AI: potvrzení smazání – alertdialog, fokus na Nechat, Smazat červeně, titulek karty (!)',
      conf.role === 'alertdialog' && conf.focus === 'Nechat' && conf.danger === 'Smazat' && /Claude Code chce smazat píseň „Zimní noc“ \(upravena \d+\. \d+\., 2 řádky\)\./.test(conf.text) && /Bez odpovědi do 45 s píseň zůstane/.test(conf.text) && conf.title === '(!) Potvrď smazání – Lyricon', JSON.stringify(conf));
    await shot(page, 'ai06-potvrzeni-smazani');
    await page.keyboard.press('Escape');
    let del = await delP;
    check('AI: Esc = Nechat → declined, píseň zůstala', del.isError && /kód chyby: declined/.test(del.text) && (await page.evaluate(`localStorage.getItem('lyricon:song:' + ${JSON.stringify(other.data.id)}) !== null`)), del.text.slice(0, 100));
    check('AI: titulek karty zpět', !/Potvrď/.test(await page.title()));
    // Zrušení klientem (notifications/cancelled) zavře dialog.
    const req = b1.request('tools/call', { name: 'lyricon_delete_song', arguments: { id: other.data.id, baseHash: zim.hash } }, 3000).catch(() => 'bez odpovědi');
    await page.waitForSelector('dialog.ai-confirm[open]');
    const lastId = await b1.request('ping').then((r) => r.id - 1);
    b1.notify('notifications/cancelled', { requestId: lastId, reason: 'test' });
    await waitFor(page, `!document.querySelector('dialog.ai-confirm')`, 5000);
    check('AI: zrušení volání klientem zavře dialog jako Nechat (most pošle cancel)', (await req) === 'bez odpovědi' && (await page.evaluate(`localStorage.getItem('lyricon:song:' + ${JSON.stringify(other.data.id)}) !== null`)));
    // Mimo 5s okno souhrnné lišty (jinak „AI upravila 2 písně.“).
    await page.waitForTimeout(5100);
    delP = tool(b1, 'lyricon_delete_song', { id: other.data.id, baseHash: zim.hash });
    await page.waitForSelector('dialog.ai-confirm[open]');
    await page.click('dialog.ai-confirm .danger');
    del = await delP;
    check('AI: Smazat → smazáno', !del.isError && del.data.deleted === true, del.text.slice(0, 100));
    await waitToast(page, /^AI smazala „Zimní noc“\.$/);
    await page.click('#toast button');
    await waitFor(page, `localStorage.getItem('lyricon:song:' + ${JSON.stringify(other.data.id)}) !== null`);
    check('AI: Vrátit v liště smazání vrátí', true);

    // ---------- 20d. obnovení stránky, jiná karta, odpojení, zavřená karta, konec klienta ----------
    await page.reload();
    await page.waitForSelector('html[data-ready="1"]');
    await waitFor(page, `lyriconDebug.ai().connected && lyriconDebug.ai().clients[0].live`, 10000);
    check('AI: obnovení stránky = znovu připojeno bez kódu a bez lišty', !(await toastText(page)) && (await tool(b1, 'lyricon_status')).data.paired === true);
    const { page: p3 } = await open(ctx, base);
    await pairViaDialog(p3, CODE);
    await waitFor(p3, `!!document.querySelector('dialog.ai-dialog .ai-error:not(.hidden), dialog.ai-dialog .ai-ok')`, 15000);
    const used = await p3.evaluate(`document.querySelector('dialog.ai-dialog .ai-error:not(.hidden), dialog.ai-dialog .ai-ok').textContent`);
    check('AI: kód je jednorázový – druhá karta stejným kódem: „Kód už neplatí.“', /^Kód už neplatí\./.test(used), used);
    await p3.keyboard.press('Escape');
    await tool(b1, 'lyricon_pair'); // nový kód (pevný v testu) pro druhou kartu
    await pairViaDialog(p3, CODE);
    await waitFor(p3, `!!document.querySelector('dialog.ai-dialog .ai-ok')`, 15000);
    await waitToast(page, /^AI se připojila k jiné kartě Lyriconu\.$/);
    check('AI: připojení v jiné kartě → stará karta: lišta, ukazatel zmizí, znovu se nepřipojí', await page.evaluate(`document.getElementById('ai-ind').classList.contains('hidden') && !lyriconDebug.ai().connected`));
    await page.waitForTimeout(1500);
    check('AI: stará karta se ani po chvíli nepřipojí (žádné střídání karet)', !(await page.evaluate(`lyriconDebug.ai().connected`)) && (await p3.evaluate(`lyriconDebug.ai().connected`)));
    await p3.close();
    await page.waitForTimeout(300);
    const closed = await tool(b1, 'lyricon_list_songs');
    check('AI: zavřená karta → app_closed s kódem', closed.isError && /kód chyby: app_closed/.test(closed.text), closed.text.slice(0, 100));
    await pairViaDialog(page, CODE);
    await waitFor(page, `lyriconDebug.ai().connected`, 15000);
    await page.waitForSelector('dialog.ai-dialog', { state: 'detached', timeout: 5000 });
    await page.click('#ai-ind');
    await page.waitForSelector('dialog.ai-dialog[open] .ai-unpair');
    await page.click('dialog.ai-dialog .ai-unpair');
    await waitToast(page, /^AI odpojena\.$/);
    const afterUnpair = await tool(b1, 'lyricon_status');
    check('AI: Odpojit AI → lišta, most zapomene kartu (status nepřipojeno)', afterUnpair.data && afterUnpair.data.paired === false && !(await page.evaluate(`sessionStorage.getItem('lyricon:ai')`)), afterUnpair.text.slice(0, 100));
    await tool(b1, 'lyricon_pair');
    await pairViaDialog(page, CODE);
    await waitFor(page, `lyriconDebug.ai().connected`, 15000);
    b1.child.stdin.end();
    await b1.exited;
    await waitToast(page, /^AI se odpojila\.$/, 20000);
    check('AI: konec AI klienta → „AI se odpojila.“ (po tichých pokusech), ukazatel zmizí', await page.evaluate(`document.getElementById('ai-ind').classList.contains('hidden')`));
    check('AI: bez chyb konzole (CSP povoluje ws://127.0.0.1:47815–47819)', errors.filter((e) => !/ERR_CONNECTION_REFUSED|WebSocket connection to 'ws:\/\/127\.0\.0\.1:4781\d\/' failed/.test(e)).length === 0, errors.join(' | ').slice(0, 300));

    // ---------- 20e. Rýmy ----------
    await page.click('#editor .line .text');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('a já jdu pryč.');
    await waitFor(page, `!!document.querySelector('#panel .rhyme-link')`);
    const rl = await page.evaluate(`(() => { const a = document.querySelector('#panel .rhyme-link'); return { text: a.textContent, href: a.href, target: a.target, rel: a.rel, label: a.getAttribute('aria-label'), why: document.getElementById('rhyme-why').textContent }; })()`);
    check('Rýmy: odkaz v panelu Řádek „Rýmy na „pryč“ ↗“, nová karta, noopener noreferrer, vysvětlení',
      rl.text === 'Rýmy na „pryč“ ↗' && rl.href === 'https://rymovac.cz/rymy/pry%C4%8D' && rl.target === '_blank' && rl.rel === 'noopener noreferrer' &&
      rl.why === 'Otevře rymovac.cz v nové kartě a pošle tam jen slovo „pryč“.' && rl.label === 'Rýmy na slovo pryč, otevře rymovac.cz v nové kartě', JSON.stringify(rl));
    await shot(page, 'ai07-rymy');
    // Výběr slova uvnitř řádku.
    await page.evaluate(`(() => { const t = document.querySelector('#editor .line .text'); t.focus(); t.setSelectionRange(2, 4); document.dispatchEvent(new Event('selectionchange')); })()`);
    await waitFor(page, `document.querySelector('#panel .rhyme-link').textContent === 'Rýmy na „já“ ↗'`);
    check('Rýmy: označené slovo má přednost (živě)', true);
    const popup = ctx.waitForEvent('page');
    await page.keyboard.press('Alt+r');
    const pop = await popup;
    await pop.waitForLoadState('domcontentloaded').catch(() => {});
    check('Rýmy: Alt+R otevře novou kartu s rymovac.cz a jen tím slovem', outside.includes('https://rymovac.cz/rymy/j%C3%A1'), outside.join(' '));
    await pop.close();
    check('Rýmy: kurzor i výběr v editoru zůstaly', await page.evaluate(`(() => { const t = document.activeElement; return t.classList.contains('text') && t.selectionStart === 2 && t.selectionEnd === 4; })()`));
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('123 …');
    await waitFor(page, `!!document.querySelector('#panel .rhyme-none')`);
    check('Rýmy: řádek bez slova → šedý text místo odkazu', (await page.textContent('#panel .rhyme-none')) === 'Napiš na řádek slovo a najdu na něj rýmy na rymovac.cz.');
    const before = outside.length;
    await page.keyboard.press('Alt+r');
    await waitFor(page, `[...document.querySelectorAll('#editor .line-hint')].some((x) => x.textContent === 'Na řádku není slovo.')`);
    check('Rýmy: Alt+R bez slova → „Na řádku není slovo.“, nic se neotevře', outside.length === before);
    await page.keyboard.press('Shift+?').catch(() => {});
    await page.click('#help');
    const help = await page.evaluate(`document.querySelector('dialog.help-dialog').textContent`);
    check('Rýmy: nápověda – Alt+R a výjimka ze slibu „nic neposíláme“', /Alt\+Rrýmy na slovo \(rymovac\.cz, nová karta\)/.test(help) && /Jediná výjimka: když klikneš na Rýmy, otevře se rymovac\.cz s tím jedním slovem\./.test(help));
    await page.keyboard.press('Escape');
    check('Rýmy a AI: nic jiného nešlo ven (jen rymovac.cz po Alt+R)', outside.every((u) => u === 'https://rymovac.cz/rymy/j%C3%A1'), outside.join(' '));

    // ---------- 20f. telefon a file:// ----------
    const phone = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const { page: ph } = await open(phone, base);
    await ph.click('#lib-toggle');
    await ph.waitForTimeout(300);
    check('AI: na telefonu odkaz ✦ Připojit AI není', await ph.evaluate(`document.querySelector('.lib-foot .lib-ai').offsetParent === null`));
    await shot(ph, 'ai08-telefon-knihovna');
    await ph.click('#lib-toggle').catch(() => {});
    await ph.keyboard.press('Escape');
    await ph.click('#editor .line .text');
    await ph.keyboard.type('Lásko');
    await ph.click('#editor .line .more');
    await waitFor(ph, `!!document.querySelector('#panel .rhyme-link')`);
    const phr = await ph.evaluate(`(() => { const a = document.querySelector('#panel .rhyme-link'); const r = a.getBoundingClientRect(); return { h: Math.round(r.height), text: a.textContent, alt: [...document.querySelectorAll('#panel .rhyme .hint')].every((x) => x.offsetParent === null) }; })()`);
    check('Rýmy: telefon – ve spodním panelu, výška ≥ 44 px, bez popisku zkratky, malá písmena', phr.h >= 44 && phr.text === 'Rýmy na „lásko“ ↗' && phr.alt, JSON.stringify(phr));
    await shot(ph, 'ai09-telefon-rymy');
    const fctx = await newContext();
    const { page: fp } = await open(fctx, t.fileUrl);
    await fp.click('.lib-foot .lib-ai');
    await fp.waitForSelector('dialog.ai-dialog[open]');
    check('AI: file:// → „Z otevřeného souboru AI připojit nejde.“ bez pole kódu', (await fp.textContent('dialog.ai-dialog .ai-unsupported')) === 'Z otevřeného souboru AI připojit nejde. Otevři Lyricon na app.lyricon.cz.' && !(await fp.$('dialog.ai-dialog input')));
  } finally {
    for (const b of bridges) {
      try {
        b.child.stdin.end();
        b.child.kill();
      } catch {
        /* už skončil */
      }
    }
    for (const c of contexts) await c.close().catch(() => {});
  }
};
