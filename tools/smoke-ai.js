// Smoke 20 – v1.2 krok 3: aplikace v headless Chromiu ↔ skutečný most lyricon-mcp (mcp/index.js jako
// podproces se stdio klientem MCP v testu). Stránka běží ze statického serveru na 127.0.0.1, takže
// Chromium se na místní síť neptá (tech v1.2 kap. 0). Jména a texty jsou vymyšlené (Tomáš TK).
//  - patička ✦ Připojit AI (počítač ano, telefon ne), dialog, chybný kód, kód z lyricon_pair → připojeno,
//    ukazatel ✦ AI, lyricon_status;
//  - create_song, edit_song otevřené písně (pauza psaní, ✦, jeden krok Zpět, kurzor), Rozhodnuto od AI (✦, Ctrl+Z), psaní mezi čtením
//    a zápisem → stale, úprava jiné písně (Otevřít, Vrátit, · AI), píseň otevřená v jiné kartě (kopie);
//  - smazání s potvrzením (Nechat, Smazat + Vrátit, zrušení klientem), přehled změn;
//  - obnovení stránky (resume bez kódu), jiná karta (replaced), Odpojit AI, zavřená karta (app_closed),
//    konec AI klienta (AI se odpojila), most neběží, file://;
//  - návod k instalaci (mcp-instalace): rozložení A (kroky 1–3) / B (sbalený návod), neběží → A s kódem,
//    Mac/Windows/Linux, Kopírovat (schránka), žádné placeholdery, 320/390 px, tmavý režim, telefon;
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

    // Rozložení A (v prohlížeči se AI ještě nepřipojila, UX instalace 2.2): kroky 1–3, příkaz pro Claude Code.
    await page.click('.lib-foot .lib-ai');
    await page.waitForSelector('dialog.ai-dialog[open] input.ai-code-input');
    const layoutA = await page.evaluate(`(() => {
      const d = document.querySelector('dialog.ai-dialog');
      const steps = [...d.querySelectorAll('ol.ai-setup > li')];
      return {
        steps: steps.map((li) => li.querySelector('h3').textContent),
        input: !!steps[2] && !!steps[2].querySelector('input.ai-code-input'),
        pres: [...d.querySelectorAll('pre')].map((p) => [p.getAttribute('aria-label'), p.textContent, p.tabIndex]),
        copies: [...d.querySelectorAll('.ai-code button')].map((b) => b.getAttribute('aria-label')),
        desktop: d.querySelectorAll('.ai-desktop').length,
        focus: document.activeElement === d.querySelector('h2'),
        install: !!d.querySelector('details.ai-install'),
        links: [...d.querySelectorAll('a')].map((a) => [a.href, a.target, a.rel, a.textContent]),
        text: d.textContent,
      };
    })()`);
    check('AI: rozložení A – kroky Node.js / Přidej lyricon / kód, pole kódu v kroku 3, fokus na nadpis',
      JSON.stringify(layoutA.steps) === JSON.stringify(['Zkontroluj Node.js', 'Přidej lyricon do Claude', 'Napiš Claudovi „Připoj se k Lyriconu“ a kód zadej sem']) && layoutA.input && layoutA.focus && !layoutA.install, JSON.stringify(layoutA.steps));
    check('AI: A – příkazy node --version, git --version a claude mcp add … npx -y github:samius/lyricon#v0.2.0 s aria-label a tabIndex 0',
      JSON.stringify(layoutA.pres.slice(0, 3)) === JSON.stringify([['Příkaz pro kontrolu Node.js', 'node --version', 0], ['Příkaz pro kontrolu gitu', 'git --version', 0], ['Příkaz pro Claude Code', 'claude mcp add --scope user lyricon -- npx -y github:samius/lyricon#v0.2.0', 0]]), JSON.stringify(layoutA.pres));
    check('AI: A – git „musí vypsat verzi“ (Linux: balíček git), pod Claude Code „Pak spusť claude znovu…“',
      /Ke stažení z GitHubu je potřeba i git\. Spusť:git --versionKopírovatMusí vypsat verzi \(git version 2\.…\)\.Jinak nainstaluj balíček git\./.test(layoutA.text) &&
      /Pak spusť claude znovu – konverzace, která už běží, Lyricon neuvidí\./.test(layoutA.text) && /V terminálu spusť:/.test(layoutA.text), layoutA.text.slice(0, 600));
    check('AI: A – tlačítka Kopírovat mají vlastní popisky (ne 4× jen „Kopírovat“)', layoutA.copies.length === layoutA.pres.length && new Set(layoutA.copies).size === layoutA.copies.length && layoutA.copies.every((l) => /^Kopírovat \S/.test(l)), JSON.stringify(layoutA.copies));
    check('AI: A na Linuxu – sekce Claude Desktop skryté', layoutA.desktop === 0);
    const OUTDATED_HELP = 'lyricon-mcp je zastaralý → instalace je připnutá na verzi, restart Claude ji neaktualizuje. Claude Code: spusťclaude mcp remove --scope user lyriconKopírovata pak znovu příkaz z kroku Přidej lyricon do Claude.';
    const OUTDATED_DESKTOP = ' Claude Desktop: v claude_desktop_config.json nahraď celý blok "lyricon" tím z nového návodu výše.';
    const OUTDATED_END = ' Pak Claude úplně ukonči a spusť znovu.';
    const helpOutdated = await page.evaluate(`document.querySelector('dialog.ai-dialog .ai-help li.ai-help-outdated').textContent`);
    check('AI: A na Linuxu – Řešení potíží „lyricon-mcp je zastaralý“: připnutá verze, claude mcp remove s Kopírovat, krok Přidej lyricon do Claude, bez věty o Claude Desktop',
      helpOutdated === OUTDATED_HELP + OUTDATED_END, JSON.stringify(helpOutdated));
    check('AI: A – odkazy nodejs.org a README v novém okně (noopener, ↗, popisek pro čtečku)', layoutA.links.some((l) => l[0] === 'https://nodejs.org/') && layoutA.links.some((l) => l[0] === 'https://github.com/samius/lyricon/blob/main/mcp/README.md') && layoutA.links.every((l) => l[1] === '_blank' && l[2] === 'noopener' && /↗ \(otevře se v novém okně\)$/.test(l[3])), JSON.stringify(layoutA.links));
    check('AI: A – žádné placeholder cesty ani „nahraď“', !/\/cesta|tvoje-adresa|nahraď svou|cestu nahraď|<adresa|\/home\/|C:\\\\Users/i.test(layoutA.text), (layoutA.text.match(/.{0,30}(\/cesta|tvoje-adresa|nahraď svou|cestu nahraď).{0,30}/i) || [''])[0]);
    await shot(page, 'ai00-navod-A');

    // Most neběží (v A): hláška v kroku 2 nad nadpisem, fokus na ni, kód zůstane.
    await page.type('dialog.ai-dialog input.ai-code-input', CODE);
    await waitFor(page, `!!document.querySelector('dialog.ai-dialog .ai-notrunning:not(.hidden)')`, 15000);
    const notRunning = await page.evaluate(`(() => { const e = document.querySelector('dialog.ai-dialog .ai-notrunning'); return { err: e.textContent, role: e.getAttribute('role'), inStep2: e.parentElement.classList.contains('ai-step-add') && e.nextElementSibling.tagName === 'H3', focus: document.activeElement === e, code: document.querySelector('dialog.ai-dialog input.ai-code-input').value, other: document.querySelector('dialog.ai-dialog .ai-error:not(.ai-notrunning)').classList.contains('hidden') }; })()`);
    check('AI: most neběží (A) → „lyricon-mcp na tomto počítači neběží. Je Claude spuštěný? …“ nad krokem 2, role=alert, fokus na hlášku, kód v poli',
      notRunning.err === 'lyricon-mcp na tomto počítači neběží. Je Claude spuštěný? Napiš mu „Připoj se k Lyriconu“ – spustí lyricon-mcp a dá ti nový kód. Pokud Claude lyricon nezná, přidej ho v kroku 2. Pokud se prohlížeč ptal na místní síť a dal jsi Blokovat, povol to v nastavení webu.' &&
      !/[\u200b-\u200f\u2060-\u2064\ufeff\u00ad]/.test(notRunning.err) && notRunning.role === 'alert' && notRunning.inStep2 && notRunning.focus && notRunning.code === '135 790' && notRunning.other, JSON.stringify(notRunning));
    const step2Visible = await page.evaluate(`(() => { const d = document.querySelector('dialog.ai-dialog'); const r = d.getBoundingClientRect(); const pre = d.querySelector('.ai-step-add pre').getBoundingClientRect(); const e = d.querySelector('.ai-notrunning').getBoundingClientRect(); return { ok: e.top >= r.top - 1 && pre.bottom <= r.bottom + 1, e: e.top, pre: pre.bottom, d: [r.top, r.bottom] }; })()`);
    check('AI: po chybě neběží je hláška i příkaz kroku 2 vidět bez posouvání', step2Visible.ok, JSON.stringify(step2Visible));
    const trust = await page.evaluate(`document.querySelector('dialog.ai-dialog').textContent`);
    check('AI: dialog obsahuje T-AI1–T-AI4 (T-AI3 i ve viditelném textu)', /Co AI z písní přečte, je součástí tvé konverzace s Claude/.test(await page.evaluate(`[...document.querySelectorAll('dialog.ai-dialog .ai-body > p')].map((p) => p.textContent).join(' ')`)) &&
      /Přihlášení k úložišti AI nedostane/.test(trust) && /127\.0\.0\.1/.test(trust) && /Příště je potřeba nový kód/.test(trust));
    await shot(page, 'ai01-neběží');
    // Dlouhá vlastní adresa na 320 px: adresa v hlášce se zalomí, dialog nepřeteče.
    await page.setViewportSize({ width: 320, height: 700 });
    const narrow = await page.evaluate(`(() => {
      const err = document.querySelector('dialog.ai-dialog .ai-notrunning');
      const c = document.createElement('code');
      c.className = 'origin';
      c.textContent = 'https://zpevnik.nase-kapela-na-vylete.cz';
      err.append(' Tato stránka má adresu ', c, ', příkazy v kroku 2 ji už obsahují.');
      const d = document.querySelector('dialog.ai-dialog');
      const r = err.getBoundingClientRect();
      const right = Math.max(...[...c.getClientRects()].map((x) => x.right));
      const pres = [...d.querySelectorAll('pre')].map((p) => [p.scrollWidth, p.clientWidth]);
      return { dialog: [d.scrollWidth, d.clientWidth], err: [err.scrollWidth, err.clientWidth], right, errRight: r.right, vw: innerWidth, pres };
    })()`);
    check('AI: hláška s 40znakovou adresou a příkazy na 320 px nepřetečou dialog ani okno (příkazy se zalomí, bez posuvníku)', narrow.dialog[0] <= narrow.dialog[1] && narrow.err[0] <= narrow.err[1] && narrow.right <= narrow.errRight + 0.5 && narrow.right <= narrow.vw && narrow.pres.every(([sw, cw]) => sw <= cw), JSON.stringify(narrow));
    await shot(page, 'ai01b-dlouha-adresa-320');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.keyboard.press('Escape');
    await waitFor(page, `!document.querySelector('dialog.ai-dialog')`);
    check('AI: bez úspěšného připojení se příznak nezapíše', await page.evaluate(`localStorage.getItem('lyricon:ai-paired') === null`));

    const b1 = await bridge('claude-code');
    const pair = await tool(b1, 'lyricon_pair');
    const code = (/Kód pro Lyricon: (\d{3}) (\d{3})/.exec(pair.text) || []).slice(1).join('');
    check('AI: lyricon_pair vrátí kód s pokynem (UX 3.1)', code === CODE && /dole v knihovně klikni na \*\*✦ Připojit AI\*\*/.test(pair.text), pair.text.slice(0, 120));
    const notPaired = await tool(b1, 'lyricon_list_songs');
    check('AI: bez připojení nástroj vrátí not_paired s kódem', notPaired.isError && /kód chyby: not_paired/.test(notPaired.text) && /135 790/.test(notPaired.text));

    await pairViaDialog(page, '000000');
    await waitFor(page, `!!document.querySelector('dialog.ai-dialog .ai-error:not(.hidden):not(.ai-notrunning)')`, 15000);
    const wrong = await page.evaluate(`document.querySelector('dialog.ai-dialog .ai-error:not(.ai-notrunning)').textContent`);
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
    // Jen nová varianta od AI (text řádku stejný) → řádek dostane ✦.
    st = (await tool(b1, 'lyricon_get_song', { id: created.data.id, format: 'structure' })).data;
    const addV = await tool(b1, 'lyricon_edit_song', { id: created.data.id, baseHash: st.hash, ops: [{ type: 'addVariant', line: line1.id, x: 'vítr se láme' }] });
    check('AI: přidání varianty projde', !addV.isError, addV.text.slice(0, 100));
    await waitToast(page, /^AI upravila 1 řádek \(Sloka 1\)\.$/);
    const vMarks = await page.evaluate(`[...document.querySelectorAll('#editor .line')].slice(0, 2).map((r) => r.querySelector('.ai-mark').textContent)`);
    check('AI: nová varianta od AI → ✦ u řádku, jiné řádky bez ✦', vMarks[1] === '✦' && vMarks[0] === '', JSON.stringify(vMarks));
    await shot(page, 'ai04b-varianta-od-ai');
    await page.evaluate('lyriconDebug.flush()');

    // Rozhodnuto od AI (most 0.2.0): bez potvrzení, ✦ u řádku, Ctrl+Z vrátí.
    await page.waitForTimeout(5100);
    st = (await tool(b1, 'lyricon_get_song', { id: created.data.id, format: 'structure' })).data;
    const dec = await tool(b1, 'lyricon_edit_song', { id: created.data.id, baseHash: st.hash, ops: [{ type: 'setDecided', line: line1.id, d: true }] });
    check('AI: setDecided projde bez potvrzení', !dec.isError, dec.text.slice(0, 100));
    await waitToast(page, /^AI upravila 1 řádek \(Sloka 1\)\.$/);
    const decided = await page.evaluate(`(() => { const r = document.querySelector('#editor [data-line="${line1.id}"]'); return { d: lyriconDebug.song().r['${line1.id}'].d, mark: r.querySelector('.ai-mark').textContent, label: r.querySelector('.text').getAttribute('aria-label') }; })()`);
    check('AI: Rozhodnuto od AI → d: 1, ✦ u řádku, popisek „rozhodnuto“', decided.d === 1 && decided.mark === '✦' && /rozhodnuto/.test(decided.label) && /změnila AI/.test(decided.label), JSON.stringify(decided));
    await page.click(`#editor [data-line="${line1.id}"] .text`);
    await page.keyboard.press('Control+z');
    check('AI: Ctrl+Z vrátí Rozhodnuto od AI', (await page.evaluate(`lyriconDebug.song().r['${line1.id}'].d`)) === undefined);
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
    check('AI: přehled změn – nejnovější nahoře, Vrátit jen u poslední změny každé písně (vč. Rozhodnuto od AI)',
      overview[0] === 'Upravila „Kopec“. [Vrátit]' && overview[1] === 'Upravila „Zimní“. [Otevřít,Vrátit]' && overview[2] === 'Vytvořila píseň „Zimní“. [Otevřít]' &&
      overview.filter((x) => x === 'Upravila „Kopec“ – 1 řádek (Sloka 1). []').length === 3 && overview.length === 7, overview.join(' / '));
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
    // Rozložení B (už se připojila, UX instalace 2.6): pole kódu nahoře, návod sbalený; neběží → A s kódem.
    check('AI: po prvním připojení příznak lyricon:ai-paired = 1', await page.evaluate(`localStorage.getItem('lyricon:ai-paired') === '1'`));
    await page.click('.lib-foot .lib-ai');
    await page.waitForSelector('dialog.ai-dialog[open] input.ai-code-input');
    const layoutB = await page.evaluate(`(() => {
      const d = document.querySelector('dialog.ai-dialog');
      const again = d.querySelector('details.ai-install');
      return { setup: !!d.querySelector('.ai-setup'), summary: again && again.querySelector('summary').textContent, open: again && again.open,
        steps: again ? [...again.querySelectorAll('ol.ai-steps > li > h3')].map((x) => x.textContent) : [], help: !!(again && again.querySelector('details.ai-help')),
        focus: document.activeElement === d.querySelector('input.ai-code-input'), first: d.querySelector('.ai-body').children[1].className };
    })()`);
    check('AI: rozložení B – pole kódu nahoře (fokus), sbalené „Nastavit znovu nebo na jiném počítači“ s kroky 1–2 a Řešením potíží',
      !layoutB.setup && layoutB.summary === 'Nastavit znovu nebo na jiném počítači' && layoutB.open === false && JSON.stringify(layoutB.steps) === JSON.stringify(['Zkontroluj Node.js', 'Přidej lyricon do Claude']) && layoutB.help && layoutB.focus && layoutB.first === 'ai-label', JSON.stringify(layoutB));
    await shot(page, 'ai10-navod-B');
    await page.type('dialog.ai-dialog input.ai-code-input', '246 801');
    await waitFor(page, `!!document.querySelector('dialog.ai-dialog .ai-setup .ai-notrunning:not(.hidden)')`, 15000);
    const bToA = await page.evaluate(`(() => { const d = document.querySelector('dialog.ai-dialog'); const e = d.querySelector('.ai-notrunning'); return { install: !!d.querySelector('details.ai-install'), code: d.querySelector('input.ai-code-input').value, focus: document.activeElement === e, title: d.querySelector('h2').textContent }; })()`);
    check('AI: B + most neběží → přepne do A, kód v poli zůstane, fokus na hlášku', !bToA.install && bToA.code === '246 801' && bToA.focus && bToA.title === 'Připojit AI', JSON.stringify(bToA));
    await shot(page, 'ai11-B-nebezi-A');
    await page.keyboard.press('Escape');
    await waitFor(page, `!document.querySelector('dialog.ai-dialog')`);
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

    // ---------- 20g. návod na Macu a ve Windows, kopírování, tmavý režim, úzké okno (mcp-instalace) ----------
    const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    const WIN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    for (const [os, ua, scheme] of [['mac', MAC_UA, 'light'], ['win', WIN_UA, 'dark']]) {
      const c = await newContext({ userAgent: ua, colorScheme: scheme });
      await c.addInitScript(require('./smoke-design.js').CONTRAST_JS);
      await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${port}` });
      const { page: q, errors: qe } = await open(c, base);
      await q.click('.lib-foot .lib-ai');
      await q.waitForSelector('dialog.ai-dialog[open] .ai-setup');
      const order = await q.evaluate(`[...document.querySelectorAll('dialog.ai-dialog .ai-desktop > summary')].map((x) => x.textContent)`);
      check(`AI: ${os} – sekce Claude Desktop sbalené, nahoře ta pro tento systém`,
        JSON.stringify(order) === JSON.stringify(os === 'mac' ? ['Claude Desktop na Macu', 'Claude Desktop ve Windows'] : ['Claude Desktop ve Windows', 'Claude Desktop na Macu']) &&
        (await q.evaluate(`[...document.querySelectorAll('dialog.ai-dialog .ai-desktop')].every((d) => !d.open)`)), JSON.stringify(order));
      await q.evaluate(`document.querySelectorAll('dialog.ai-dialog details').forEach((d) => (d.open = true))`);
      const all = await q.evaluate(`(() => { const d = document.querySelector('dialog.ai-dialog'); return { pres: [...d.querySelectorAll('pre')].map((p) => [p.getAttribute('aria-label'), p.textContent]), text: d.textContent }; })()`);
      const mac = all.pres.find((x) => x[0] === 'Příkaz pro Terminál na Macu');
      const win = all.pres.find((x) => x[0] === 'Nastavení pro Claude Desktop ve Windows');
      let winJson = null;
      try {
        winJson = JSON.parse(win ? win[1] : '');
      } catch {
        /* níže selže kontrola */
      }
      check(`AI: ${os} – Windows: JSON s cmd /c npx -y github:samius/lyricon#v0.2.0 (platný, bez cesty)`, !!winJson && JSON.stringify(winJson) === JSON.stringify({ mcpServers: { lyricon: { command: 'cmd', args: ['/c', 'npx', '-y', 'github:samius/lyricon#v0.2.0'] } } }), win && win[1]);
      check(`AI: ${os} – Mac: jeden řádek, vypíše JSON s cestou k npx a PATH`, !!mac && !mac[1].includes('\n') && mac[1].startsWith('N=$(command -v npx) && printf ') && /"args": \["-y", "github:samius\/lyricon#v0\.2\.0"\]/.test(mac[1]) && /"PATH": "%s:\/usr\/bin:\/bin"/.test(mac[1]), mac && mac[1]);
      const helpOutdated = await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-help li.ai-help-outdated').textContent`);
      check(`AI: ${os} – Řešení potíží „lyricon-mcp je zastaralý“: s větou o claude_desktop_config.json a bloku "lyricon"`,
        helpOutdated === OUTDATED_HELP + OUTDATED_DESKTOP + OUTDATED_END, JSON.stringify(helpOutdated));
      check(`AI: ${os} – Řešení potíží: node, nástroje lyricon_*, git, zastaralý, jiné nástroje, README`,
        /node --version hlásí „command not found“/.test(all.text) && /claude mcp list/.test(all.text) && /Chyba s gitem/.test(all.text) && /lyricon-mcp je zastaralý/.test(all.text) && /Už mám jiné nástroje v claude_desktop_config\.json/.test(all.text) && /Podrobný návod \(README\) ↗/.test(all.text));
      const settingsMenu = os === 'mac' ? 'menu Claude → Settings… (Nastavení) → Developer → Edit Config' : '☰ → File (Soubor) → Settings… (Nastavení) → Developer → Edit Config';
      const gitOs = os === 'mac' ? 'Když se Mac zeptá na instalaci nástrojů pro vývojáře, potvrď ji a počkej na dokončení.' : 'Když hlásí, že git nezná, nainstaluj ho z git-scm.com ↗ (otevře se v novém okně) a PowerShell otevři znovu.';
      const other = await q.evaluate(`[...document.querySelectorAll('dialog.ai-dialog .ai-desktop a')].filter((a) => /Už mám jiné nástroje/.test(a.textContent)).map((a) => a.href)`);
      check(`AI: ${os} – věta o gitu pro systém, menu Settings…, odkaz „Už mám jiné nástroje“ v obou Desktop sekcích` + (os === 'win' ? ', PowerShell' : ''),
        all.text.includes(gitOs) && all.text.includes(settingsMenu) && other.length === 2 && other.every((h) => h === 'https://github.com/samius/lyricon/blob/main/mcp/README.md#u%C5%BE-m%C3%A1m-jin%C3%A9-n%C3%A1stroje') &&
        (os !== 'win' || all.text.includes('V PowerShellu (Start → napiš PowerShell) spusť:')), JSON.stringify(other));
      check(`AI: ${os} – žádné placeholder cesty`, !/\/cesta|tvoje-adresa|nahraď svou|cestu nahraď|<adresa|\/home\/|C:\\Users/i.test(all.text), (all.text.match(/.{0,30}(\/cesta|tvoje-adresa|nahraď svou|cestu nahraď).{0,30}/i) || [''])[0]);
      // Kopírovat zkopíruje přesný text bez zalomení.
      for (const label of ['Kopírovat příkaz pro Claude Code', 'Kopírovat příkaz pro Terminál na Macu', 'Kopírovat nastavení pro Claude Desktop ve Windows', 'Kopírovat příkaz pro odebrání lyricon z Claude Code']) {
        await q.evaluate(`navigator.clipboard.writeText('')`);
        await q.click(`dialog.ai-dialog .ai-code button[aria-label="${label}"]`);
        await waitToast(q, /^Zkopírováno\.$/);
        const clip = await q.evaluate('navigator.clipboard.readText()');
        const src = await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-code button[aria-label="${label}"]').previousElementSibling.textContent`);
        check(`AI: ${os} – ${label} → schránka = přesný text příkazu, lišta „Zkopírováno.“`, clip === src && clip.length > 20 && (!/odebrání/.test(label) || clip === 'claude mcp remove --scope user lyricon'), JSON.stringify(clip.slice(0, 80)));
      }
      // Kontrast (audit smoke 24 bere jen text ve viewportu → dialog projet po obrazovkách), světlý i tmavý.
      const audit = await q.evaluate(`(() => {
        const d = document.querySelector('dialog.ai-dialog[open]');
        const out = { texts: 0, low: [], light: [], screens: 0 };
        for (let top = 0; ; top += d.clientHeight - 40) {
          d.scrollTop = top;
          const a = __contrast.audit('dialog.ai-dialog[open]', 4.5);
          out.texts += a.texts;
          out.low.push(...a.low);
          out.screens++;
          if (${JSON.stringify(scheme)} === 'dark') out.light.push(...a.light);
          if (top + d.clientHeight >= d.scrollHeight || out.screens > 20) break;
        }
        d.scrollTop = 0;
        return out;
      })()`);
      check(`AI: ${os} ${scheme} – rozbalený návod (kroky, příkazy, Desktop, Řešení potíží): text ≥ 4,5 : 1` + (scheme === 'dark' ? ', žádná světlá plocha' : ''),
        audit.screens > 1 && audit.texts > 30 && audit.low.length === 0 && audit.light.length === 0, JSON.stringify(audit).slice(0, 400));
      await q.evaluate(`document.querySelectorAll('dialog.ai-dialog details').forEach((d) => (d.open = false))`);
      await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-body').scrollTop = 0; document.querySelector('dialog.ai-dialog').scrollTop = 0`);
      await shot(q, `ai12-navod-A-${os}-${scheme}`);
      await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-desktop').open = true`);
      await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-desktop').scrollIntoView({ block: 'start' })`);
      await shot(q, `ai13-desktop-${os}-${scheme}`);
      await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-help').open = true`);
      await q.evaluate(`document.querySelector('dialog.ai-dialog .ai-help').scrollIntoView({ block: 'start' })`);
      await shot(q, `ai14-potize-${os}-${scheme}`);
      // Úzké okno (desktop, 390 px): nic nepřeteče.
      await q.evaluate(`document.querySelectorAll('dialog.ai-dialog details').forEach((d) => (d.open = true))`);
      await q.setViewportSize({ width: 390, height: 844 });
      const nar = await q.evaluate(`(() => { const d = document.querySelector('dialog.ai-dialog'); return { d: [d.scrollWidth, d.clientWidth], pres: [...d.querySelectorAll('pre')].map((p) => [p.scrollWidth, p.clientWidth]), vw: innerWidth, right: d.getBoundingClientRect().right }; })()`);
      check(`AI: ${os} – 390 px s rozbaleným návodem: dialog ani příkazy nepřetečou`, nar.d[0] <= nar.d[1] && nar.right <= nar.vw && nar.pres.every(([sw, cw]) => sw <= cw), JSON.stringify(nar));
      await q.evaluate(`document.querySelectorAll('dialog.ai-dialog details').forEach((d) => (d.open = false)); document.querySelector('dialog.ai-dialog').scrollTop = 0`);
      await shot(q, `ai15-navod-A-390-${os}-${scheme}`);
      check(`AI: ${os} – bez chyb stránky`, qe.filter((e) => !/ERR_CONNECTION_REFUSED|WebSocket connection to/.test(e)).length === 0, qe.join(' | ').slice(0, 300));
    }
    // Zastaralý most: most odmítne protokol → krátká hláška, Řešení potíží se rozbalí.
    const oc = await newContext();
    await oc.routeWebSocket(/^ws:\/\/127\.0\.0\.1:\d+\/$/, (ws) => {
      ws.onMessage((m) => {
        if (/"type":"hello"/.test(String(m))) ws.send(JSON.stringify({ type: 'error', code: 'protocol' }));
      });
    });
    const { page: op, errors: oe } = await open(oc, base);
    await pairViaDialog(op, '123456');
    await waitFor(op, `!!document.querySelector('dialog.ai-dialog .ai-error:not(.hidden):not(.ai-notrunning)')`, 15000);
    const outd = await op.evaluate(`(() => { const d = document.querySelector('dialog.ai-dialog'); return { err: d.querySelector('.ai-error:not(.ai-notrunning)').textContent, help: d.querySelector('details.ai-help').open }; })()`);
    check('AI: zastaralý most → „lyricon-mcp je zastaralý. Tahle verze Lyriconu potřebuje novější lyricon-mcp. Přidej lyricon do Claude znovu, postup je v Řešení potíží.“, Řešení potíží rozbalené',
      outd.err === 'lyricon-mcp je zastaralý. Tahle verze Lyriconu potřebuje novější lyricon-mcp. Přidej lyricon do Claude znovu, postup je v Řešení potíží.' && outd.help, JSON.stringify(outd));
    await shot(op, 'ai17-zastaraly');
    check('AI: zastaralý most – bez chyb stránky', oe.length === 0, oe.join(' | ').slice(0, 300));
    // Telefon (iPhone): bez kroků, jen text (beze změny, UX 3.6) – screenshot pro kontrolu.
    const iphone = await newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const { page: ip } = await open(iphone, base);
    await ip.evaluate(`document.querySelector('.lib-foot .lib-ai').click()`); // na telefonu je odkaz skrytý, dialog jde otevřít jen kódem
    await ip.waitForSelector('dialog.ai-dialog[open]');
    check('AI: telefon – „AI se připojuje přes program na počítači…“, bez kroků a pole kódu', /^AI se připojuje přes program na počítači/.test(await ip.textContent('dialog.ai-dialog .ai-unsupported')) && !(await ip.$('dialog.ai-dialog .ai-setup, dialog.ai-dialog input')));
    await shot(ip, 'ai16-telefon');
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
