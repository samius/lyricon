// e2e s opravdovým Claude Code (v1.2 krok 3, tech kap. 15): aplikace v headless Chromiu ze statického
// serveru na 127.0.0.1, most lyricon-mcp spouští sám Claude Code (claude -p --mcp-config) a model přes
// něj vytvoří píseň se dvěma slokami, přidá variantu se srdíčkem a smaže druhou píseň (test v aplikaci
// klikne na Smazat). Výsledek se kontroluje v localStorage aplikace.
//
// Spuštění: npm run e2e (není v npm test – stojí peníze a potřebuje přihlášený `claude`).
// Proměnné: E2E_MODEL (výchozí claude-haiku-5-5), E2E_TIMEOUT_S (výchozí 300), CLAUDE_BIN (výchozí claude).
// Na čistém klonu nejdřív npm ci a npm run mcp:install.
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

const PROMPT = [
  'Pracuj jen s nástroji lyriconu (mcp__lyricon__*), na nic se neptej a nic jiného nedělej.',
  '1) Vytvoř v lyriconu píseň s názvem „E2E Kopec“ se dvěma slokami po dvou řádcích:',
  'Sloka 1: „Na kopci stojí strom“ / „vítr ho láme“. Sloka 2: „Pod kopcem teče řeka“ / „nikdo ji nezná“.',
  '2) Ke druhému řádku první sloky („vítr ho láme“) přidej variantu „vítr se opírá“ a tu variantu označ srdíčkem (♥).',
  '3) Vytvoř píseň „E2E Smazat“ s jedním řádkem „pryč s tím“ a pak ji smaž (uživatel smazání potvrdí v aplikaci).',
  'Nakonec jednou větou napiš, co jsi udělal.',
].join('\n');

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-e2e-'));
  const server = /** @type {http.Server} */ (await serve());
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  const browser = await chromium.launch();
  /** @type {import('node:child_process').ChildProcess | null} */
  let child = null;
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' – ' + detail : ''}`);
  };
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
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
    check('aplikace se spárovala s mostem, který spustil Claude Code', paired);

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
    check('stránka bez chyb', errors.length === 0, errors.join('; '));
    const cost = typeof res.total_cost_usd === 'number' ? res.total_cost_usd.toFixed(4) : '?';
    console.log(`model ${MODEL}, cena ${cost} USD, tahů ${res.num_turns ?? '?'}`);
  } finally {
    if (child && child.exitCode === null) child.kill();
    await browser.close();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(failed ? `e2e: ${failed} selhalo` : 'e2e: vše prošlo');
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
