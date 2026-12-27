// e2e s opravdovým Claude Code (v1.2 krok 3, tech kap. 15): aplikace v headless Chromiu ze statického
// serveru na 127.0.0.1, most lyricon-mcp spouští sám Claude Code (claude -p --mcp-config) a model přes
// něj vytvoří píseň se dvěma slokami, přidá variantu se srdíčkem a smaže druhou píseň (test v aplikaci
// klikne na Smazat). Výsledek se kontroluje v localStorage aplikace.
//
// Spuštění: npm run e2e (není v npm test – stojí peníze a potřebuje přihlášený `claude`).
// Proměnné: E2E_MODEL (výchozí claude-haiku-5-5), E2E_TIMEOUT_S (výchozí 300), CLAUDE_BIN (výchozí claude),
// E2E_ATTEMPTS (výchozí 2: když první pokus selže, jeden opakovaný pokus v čisté kartě; 1 = bez opakování).
//
// Jak číst výsledek: poslední řádek „e2e: vše prošlo“ = prošel 1. pokus; „e2e: prošlo na 2. pokus“ = model
// (haiku) poprvé úkol nedotáhl (třeba skončil dřív), aplikace i most ale fungují – výpis 1. pokusu je výš;
// „e2e: selhalo i na 2. pokus“ = zkoumat (kód 1). Chyby stránky (pageerror) a nespárování nejsou chyba
// modelu: ty se neopakují a hned končí selháním.
// Na čistém klonu nejdřív npm ci (ws pro most je závislost kořene).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '..');
const CODE = '246802';
const MODEL = process.env.E2E_MODEL || 'claude-haiku-5-5';
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_S || 300) * 1000;
const CLAUDE = process.env.CLAUDE_BIN || 'claude';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

/** Statický server jen na čtení kořene repa (bez skrytých souborů a cest ven). */
function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep) || rel.split('/').some((p) => p.startsWith('.')) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Zadání pro model co nejjednoznačnější (review v1.2: haiku jednou skončil po 3 tazích – první nástroj
// zavolal dřív, než se aplikace spárovala, a dostal „řekni uživateli kód a počkej“).
const PROMPT = [
  'Jsi v automatickém testu. Pracuj jen s nástroji lyriconu (mcp__lyricon__*), na nic se neptej a nic jiného nedělej.',
  'Aplikace lyricon se k tobě připojí sama během několika sekund. lyricon_pair nevolej a žádný kód uživateli nepiš.',
  'Začni voláním lyricon_status. Když některý nástroj odpoví, že lyricon není připojený, zavolej znovu lyricon_status (klidně několikrát za sebou), dokud nebude připojený, a pak pokračuj.',
  'Úkol má tři body a skončit smíš, až budou hotové všechny tři:',
  '1) Vytvoř píseň s názvem „E2E Kopec“ (lyricon_create_song) se dvěma slokami po dvou řádcích:',
  'Sloka 1: „Na kopci stojí strom“ / „vítr ho láme“. Sloka 2: „Pod kopcem teče řeka“ / „nikdo ji nezná“.',
  '2) Ke druhému řádku první sloky („vítr ho láme“) přidej variantu „vítr se opírá“ a tu variantu označ srdíčkem (♥) – přečti si píseň (lyricon_get_song) a uprav ji (lyricon_edit_song).',
  '3) Vytvoř píseň „E2E Smazat“ s jedním řádkem „pryč s tím“ a pak ji smaž (lyricon_delete_song; uživatel smazání potvrdí v aplikaci).',
  'Když nástroj vrátí chybu, oprav vstup podle hlášky a zkus to znovu.',
  'Nakonec jednou větou napiš, co jsi udělal.',
].join('\n');

const ATTEMPTS = Math.max(1, Number(process.env.E2E_ATTEMPTS || 2));

/**
 * Jeden pokus: čistá karta (nový kontext prohlížeče, prázdné úložiště) a nový proces claude s vlastním mostem.
 * @param {import('playwright-core').Browser} browser @param {number} port @param {number} n
 * @returns {Promise<{ failed: number, retry: boolean }>} retry = selhání, které může být chybou modelu
 */
async function attempt(browser, port, n) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-e2e-'));
  /** @type {import('node:child_process').ChildProcess | null} */
  let child = null;
  let failed = 0;
  let hard = 0;
  const check = (name, ok, detail = '', isHard = false) => {
    if (!ok) {
      failed++;
      if (isHard) hard++;
    }
    console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' – ' + detail : ''}`);
  };
  console.log(`--- pokus ${n} z ${ATTEMPTS} ---`);
  /** @type {import('playwright-core').BrowserContext | null} */
  let ctx = null;
  try {
    ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    // Ven nesmí nic (jen statický server a most na 127.0.0.1).
    await ctx.route(() => true, (route) => {
      const u = route.request().url();
      return u.startsWith('http://127.0.0.1:') || u.startsWith('ws://127.0.0.1:') ? route.continue() : route.abort();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/index.html`);
    await page.waitForSelector('html[data-ready="1"]');

    const cfg = path.join(tmp, 'mcp.json');
    fs.writeFileSync(cfg, JSON.stringify({
      mcpServers: { lyricon: { command: process.execPath, args: [path.join(root, 'mcp', 'index.js')], env: { LYRICON_MCP_TEST: '1', LYRICON_MCP_TEST_CODE: CODE } } },
    }, null, 2));
    const args = ['-p', PROMPT, '--mcp-config', cfg, '--strict-mcp-config', '--allowedTools', 'mcp__lyricon__*', '--model', MODEL, '--output-format', 'json'];
    const started = Date.now();
    const proc = spawn(CLAUDE, args, { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] });
    child = proc;
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => (out += d));
    proc.stderr.on('data', (d) => (err += d));
    const exited = new Promise((resolve) => proc.on('close', (code) => resolve(code)));
    const killer = setTimeout(() => proc.kill(), TIMEOUT_MS);

    // Spárovat hned, jak most naběhne (dřív než první nástroj modelu).
    let paired = false;
    while (!paired && Date.now() - started < 60_000 && proc.exitCode === null) {
      const r = await page.evaluate(`lyriconDebug.aiConnect(${JSON.stringify(CODE)})`).catch((e) => String(e));
      paired = await page.evaluate('lyriconDebug.ai().connected');
      if (!paired) await page.waitForTimeout(300);
      else console.log(`spárováno za ${Date.now() - started} ms (${JSON.stringify(r)})`);
    }
    check('aplikace se spárovala s mostem, který spustil Claude Code', paired, '', true);

    // Potvrzení smazání: test klikne na Smazat.
    let confirmText = '';
    const confirmer = (async () => {
      while (proc.exitCode === null) {
        const d = await page.$('dialog.ai-confirm[open]');
        if (d) {
          confirmText = (await d.textContent()) || '';
          await page.click('dialog.ai-confirm .danger');
          return;
        }
        await page.waitForTimeout(200);
      }
    })();

    const code = await exited;
    clearTimeout(killer);
    await confirmer;
    let res = /** @type {any} */ ({});
    try {
      res = JSON.parse(out);
    } catch {
      console.log('výstup claude:', out.slice(0, 2000), err.slice(0, 2000));
    }
    check('claude -p skončil bez chyby', code === 0 && !res.is_error, `kód ${code}, ${Math.round((Date.now() - started) / 1000)} s`);
    console.log('odpověď modelu:', String(res.result || '').slice(0, 500));
    check('aplikace se ptala na smazání „E2E Smazat“', /chce smazat píseň „E2E Smazat“/.test(confirmText), confirmText.slice(0, 120));

    await page.evaluate('lyriconDebug.flush && lyriconDebug.flush()').catch(() => {});
    const songs = await page.evaluate(`(async () => {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k.startsWith('lyricon:song:')) continue;
        const s = (await LC.codec.decode(localStorage.getItem(k))).song;
        out.push({ t: s.t, parts: s.p.map((p) => p.r.map((l) => s.r[l].v.map((v) => s.a[v].x))), favs: Object.keys(s.a).filter((v) => s.a[v].h).map((v) => s.a[v].x) });
      }
      return out;
    })()`);
    const kopec = songs.find((s) => s.t === 'E2E Kopec');
    check('píseň „E2E Kopec“ existuje se dvěma slokami po dvou řádcích', !!kopec && kopec.parts.filter((p) => p.length === 2).length === 2, JSON.stringify(kopec));
    const line2 = kopec && kopec.parts[0] && kopec.parts[0][1];
    check('druhý řádek první sloky má variantu „vítr se opírá“', !!line2 && line2.some((x) => /vítr se opírá/.test(x)), JSON.stringify(line2));
    check('srdíčko má varianta „vítr se opírá“', !!kopec && kopec.favs.some((x) => /vítr se opírá/.test(x)), JSON.stringify(kopec && kopec.favs));
    check('píseň „E2E Smazat“ je smazaná', !songs.some((s) => s.t === 'E2E Smazat'), JSON.stringify(songs.map((s) => s.t)));
    check('stránka bez chyb', errors.length === 0, errors.join('; '), true);
    const cost = typeof res.total_cost_usd === 'number' ? res.total_cost_usd.toFixed(4) : '?';
    console.log(`model ${MODEL}, cena ${cost} USD, tahů ${res.num_turns ?? '?'}`);
  } finally {
    if (child && child.exitCode === null) child.kill();
    if (ctx) await ctx.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { failed, retry: failed > 0 && hard === 0 };
}

async function main() {
  const server = /** @type {http.Server} */ (await serve());
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  const browser = await chromium.launch();
  /** @type {number[]} */
  const results = [];
  try {
    for (let n = 1; n <= ATTEMPTS; n++) {
      const r = await attempt(browser, port, n);
      results.push(r.failed);
      if (!r.failed) break;
      if (!r.retry) {
        console.log(`pokus ${n}: selhala kontrola aplikace (spárování nebo chyba stránky) – neopakuji`);
        break;
      }
      if (n < ATTEMPTS) console.log(`pokus ${n}: ${r.failed} selhalo; model možná úkol nedotáhl – OPAKOVANÝ POKUS ${n + 1} v čisté kartě`);
    }
  } finally {
    await browser.close();
    server.close();
  }
  const last = results[results.length - 1];
  if (!last && results.length === 1) console.log('e2e: vše prošlo');
  else if (!last) console.log(`e2e: prošlo na ${results.length}. pokus (předchozí: ${results.slice(0, -1).map((f, i) => `${i + 1}. pokus ${f} selhalo`).join(', ')})`);
  else console.log(`e2e: selhalo${results.length > 1 ? ` i na ${results.length}. pokus` : ''} (${last} kontrol)`);
  process.exitCode = last ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
