'use strict';
// Slug a název GitHub App (DEPLOY.md kap. 6.2): appSlug a appName v config.js k sobě patří a nikde jinde
// v repu nejsou natvrdo – po přejmenování App stačí změnit config.js (a tabulku v DEPLOY.md, kterou test
// porovnává). Skutečný GitHub kontroluje jen ručně `npm run check:app` (síť), tady falešný fetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { slugFromName, SLUG_RE, appUrl, checkApp } = require('../tools/check-app.js');

const root = path.join(__dirname, '..');
const { github } = require('../config.js');
/** Falešný slug testů (test/auth.test.js, test/login-ui.test.js) – smí být jen v test/. */
const FAKE_SLUG = 'lyricon-test';

/** Přípony textových souborů, které test prohledává. */
const TEXT_RE = /\.(m?js|json|html|css|md|webmanifest|ya?ml|txt|toml)$|(^|\/)_headers$|(^|\/)_routes\.json$/;

/**
 * Textové soubory repa (relativní cesty s „/“): jen soubory v gitu, takže netrackované výstupy
 * (out/ z tools/dist.js, .wrangler/, smoke-out/) test neruší. Bez gitu (archiv) projde složky
 * kromě skrytých a závislostí/výstupů.
 */
function repoFiles() {
  let files;
  try {
    files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0')
      .filter((p) => p && fs.existsSync(path.join(root, p)));
  } catch {
    files = undefined;
  }
  if (!files || files.length === 0) {
    const skip = new Set(['node_modules', 'dist', 'smoke-out', 'git', 'out']);
    files = [];
    const walk = (rel) => {
      for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
        const p = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) {
          if (!skip.has(e.name) && !e.name.startsWith('.')) walk(p);
        } else if (e.isFile()) files.push(p);
      }
    };
    walk('');
  }
  return files.filter((p) => TEXT_RE.test(p) && !/package-lock\.json$/.test(p));
}

test('config.js: appSlug je platný slug a odpovídá názvu appName (jak ho odvodí GitHub)', () => {
  assert.ok(github, 'config.js má přihlášení přes GitHub');
  assert.match(github.appSlug, SLUG_RE);
  assert.equal(slugFromName(github.appName), github.appSlug, 'po přejmenování App uprav appSlug i appName v config.js (DEPLOY.md kap. 6.2)');
});

test('slugFromName jako GitHub (ověřeno na skutečných App)', () => {
  assert.equal(slugFromName('Lyricon (lyricon.cz)'), 'lyricon-lyricon-cz');
  assert.equal(slugFromName('Azure Pipelines'), 'azure-pipelines');
  assert.equal(slugFromName('pre-commit ci'), 'pre-commit-ci');
  assert.equal(slugFromName('SonarQubeCloud'), 'sonarqubecloud');
  assert.equal(slugFromName('  Písně -- Žluťoučký kůň! '), 'pisne-zlutoucky-kun');
  assert.ok(!SLUG_RE.test('Velka-Pismena') && !SLUG_RE.test('-a') && !SLUG_RE.test('a--b') && SLUG_RE.test('a-1'));
});

test('odkazy na App v repu: jen slug z config.js nebo zástupný symbol, ve kódu nikde natvrdo', () => {
  const files = repoFiles();
  assert.ok(files.includes('DEPLOY.md') && files.includes('src/auth.js'), 'prohledává repo');
  const problems = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    text.split('\n').forEach((line, i) => {
      // github.com/apps/<slug>, github.com/settings/apps/<slug>: zástupné <slug>, ${…}, ' + … projdou.
      for (const m of line.matchAll(/github\.com\/(?:settings\/)?apps\/([a-z0-9][a-z0-9-]*)/g)) {
        if (m[1] !== github.appSlug && !(m[1] === FAKE_SLUG && f.startsWith('test/'))) {
          problems.push(`${f}:${i + 1}: odkaz na App se slugem „${m[1]}“ (config.js má „${github.appSlug}“)`);
        }
      }
      // Kód, styly, HTML a JSON berou slug i název jen z config.js (LC.config.github).
      // landing/soukromi.html: statická stránka bez JS smí jen název App (kontroluje ho samostatný test níže),
      // slug v ní nemá co dělat ani jako prostý text.
      if (f !== 'config.js' && !f.endsWith('.md') && f !== 'test/app-slug.test.js') {
        const values = f === 'landing/soukromi.html' ? [github.appSlug] : [github.appSlug, github.appName];
        for (const v of values) if (line.includes(v)) problems.push(`${f}:${i + 1}: natvrdo „${v}“ – ber hodnotu z config.js`);
      }
    });
  }
  assert.deepEqual(problems, []);
});

test('landing/soukromi.html: návod na odebrání App jmenuje App podle appName z config.js', () => {
  const html = fs.readFileSync(path.join(root, 'landing/soukromi.html'), 'utf8');
  assert.ok(html.includes('→ ' + github.appName + ' →'), 'po přejmenování App uprav i landing/soukromi.html (Settings → Applications → <appName> → …)');
});

test('DEPLOY.md: tabulka GitHub App a ruční kontrola B7 mají slug a název z config.js', () => {
  const deploy = fs.readFileSync(path.join(root, 'DEPLOY.md'), 'utf8');
  assert.ok(deploy.includes(`| Název | **${github.appName}**`), 'řádek Název v tabulce kap. 6.2 = appName');
  assert.ok(deploy.includes(`| Slug | **\`${github.appSlug}\`**`), 'řádek Slug v tabulce kap. 6.2 = appSlug');
  const b7 = deploy.split('\n').filter((l) => l.includes('Authorized GitHub Apps'));
  assert.ok(b7.length > 0);
  for (const l of b7) assert.ok(l.includes(`→ ${github.appName} →`), 'B7 jmenuje App podle appName: ' + l);
  assert.match(deploy, /npm run check:app/);
});

test('check:app (falešný GitHub): 200 se stejným názvem projde, 404 = přejmenovaná App, jiný stav = zkus znovu, jiný název = oprav appName, nečitelný titulek = varování', async () => {
  const cfg = { appSlug: 'lyricon-test', appName: 'Lyricon Test & spol.' };
  /** @type {string[]} */
  const asked = [];
  const page = (status, title) => async (url) => {
    asked.push(String(url));
    return new Response(title === undefined ? 'Not Found' : `<html><head><title>${title}</title></head></html>`, { status });
  };
  assert.deepEqual(await checkApp(cfg, { fetch: page(200, 'GitHub Apps - Lyricon Test &amp; spol. · GitHub') }), { ok: true, url: appUrl('lyricon-test'), problems: [], warnings: [] });
  assert.deepEqual(asked, ['https://github.com/apps/lyricon-test']);

  const gone = await checkApp(cfg, { fetch: page(404) });
  assert.equal(gone.ok, false);
  assert.match(gone.problems[0], /slug GitHub App „lyricon-test“ neexistuje – App byla přejmenována\? oprav appSlug v config\.js/);
  for (const status of [429, 500, 503, 301]) {
    const r = await checkApp(cfg, { fetch: page(status) });
    assert.equal(r.ok, false);
    assert.deepEqual(r.problems, [`GitHub odpověděl HTTP ${status}, zkus znovu`], 'jen 404 znamená přejmenovanou App');
  }

  const renamed = await checkApp(cfg, { fetch: page(200, 'GitHub Apps - Lyricon Nový · GitHub') });
  assert.equal(renamed.ok, false);
  assert.match(renamed.problems[0], /název App „Lyricon Nový“.*oprav appName/);

  // Titulek nejde přečíst (GitHub změnil stránku): slug existuje, ok zůstane, ale s varováním.
  for (const body of ['<html><head></head></html>', '<html><head><title>Lyricon Test</title></head></html>']) {
    const r = await checkApp(cfg, { fetch: async () => new Response(body, { status: 200 }) });
    assert.equal(r.ok, true);
    assert.deepEqual(r.problems, []);
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0], /název App nešlo ověřit/);
  }
  assert.deepEqual((await checkApp({ appSlug: 'lyricon-test' }, { fetch: page(200, '') })).warnings, [], 'bez appName není co ověřovat');

  const offline = await checkApp(cfg, {
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });
  assert.equal(offline.ok, false);
  assert.match(offline.problems[0], /GitHub nejde zavolat \(fetch failed\)/);

  // Časový limit: fetch dostane signal a jeho přerušení skončí stejně jako výpadek sítě.
  const slow = await checkApp(cfg, {
    fetch: async (_url, init) => {
      assert.ok(init && init.signal instanceof AbortSignal, 'fetch má časový limit');
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    },
  });
  assert.equal(slow.ok, false);
  assert.match(slow.problems[0], /GitHub nejde zavolat \(The operation was aborted due to timeout\)/);

  asked.length = 0;
  assert.equal((await checkApp({ appSlug: 'Spatny Slug' }, { fetch: page(200, '') })).ok, false);
  assert.deepEqual(asked, [], 'neplatný slug se ani nezkouší');
});
