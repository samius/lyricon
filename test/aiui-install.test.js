'use strict';
// mcp-instalace (UX instalace kap. 1): příkazy návodu v dialogu ✦ Připojit AI – jdou zkopírovat a fungují
// beze změny, bez placeholder cest; mcp/README.md má tytéž příkazy doslova (jediný zdroj textu).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const LC = require('./load.js');

// aiui.js čte LC.dom až v dialogu; pro čisté funkce stačí prázdná náhrada.
if (!LC.dom) LC.dom = /** @type {any} */ ({ h() {}, icon() {} });
require('../src/aiui.js');
const A = LC.aiui;
const root = path.join(__dirname, '..');

test('platform: Mac / Windows / jinak Linux (sekce Claude Desktop skryté)', () => {
  assert.equal(A.platform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36'), 'mac');
  assert.equal(A.platform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36'), 'win');
  assert.equal(A.platform('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36'), 'linux');
  assert.equal(A.platform('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'), 'linux');
});

test('chyba zastaralého mostu: krátká hláška, postup odkazuje na Řešení potíží', () => {
  assert.deepEqual(A.OUTDATED, ['lyricon-mcp je zastaralý.', 'Tahle verze Lyriconu potřebuje novější lyricon-mcp. Přidej lyricon do Claude znovu, postup je v Řešení potíží.']);
});

test('jiná verze nástrojů mostu a aplikace: jedna informace bez výzvy k aktualizaci', () => {
  assert.equal(A.VERSION_NOTE, 'Verze lyricon-mcp a Lyriconu se liší. Některé úpravy přes Claude nemusí jít – tu píseň pak uprav přímo v aplikaci.');
  assert.doesNotMatch(A.VERSION_NOTE, /aktualiz|obnov/i);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'aiui.js'), 'utf8');
  assert.match(src, /c\.toolsMatch\) \? h\('p', \{ className: 'ai-version', text: VERSION_NOTE \}\)/, 'obyčejný odstavec, ne .ai-warn');
});

test('příkazy bez vlastní adresy: node, Claude Code, seznam, odebrání a Windows přesně podle UX', () => {
  const c = A.commands(null);
  assert.equal(c.node, 'node --version');
  assert.equal(c.code, 'claude mcp add --scope user lyricon -- npx -y github:samius/lyricon#v0.2.0');
  assert.equal(c.list, 'claude mcp list');
  assert.equal(c.remove, 'claude mcp remove --scope user lyricon');
  assert.deepEqual(JSON.parse(c.win), { mcpServers: { lyricon: { command: 'cmd', args: ['/c', 'npx', '-y', 'github:samius/lyricon#v0.2.0'] } } });
  for (const t of Object.values(c)) assert.ok(!/\/cesta|tvoje-adresa|nahraď svou|<adresa|\/home\/|C:\\Users/i.test(t), t);
});

test('vlastní adresa stránky: --allow-origin doplní aplikace do všech příkazů', () => {
  const o = 'https://zpevnik.example.cz';
  const c = A.commands(o);
  assert.equal(c.code, 'claude mcp add --scope user lyricon -- npx -y github:samius/lyricon#v0.2.0 --allow-origin ' + o);
  assert.deepEqual(JSON.parse(c.win).mcpServers.lyricon.args, ['/c', 'npx', '-y', 'github:samius/lyricon#v0.2.0', '--allow-origin', o]);
  assert.ok(c.mac.includes('"args": ["-y", "github:samius/lyricon#v0.2.0", "--allow-origin", "' + o + '"]'));
});

test('příkaz pro Mac: jeden řádek; v sh vypíše platný JSON s cestou k npx a PATH, bez npx hlášku', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-p2-'));
  try {
    const bin = path.join(dir, 'node dir', 'bin'); // i s mezerou v cestě
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\n', { mode: 0o755 });
    for (const origin of [null, 'https://zpevnik.example.cz']) {
      const c = A.commands(origin);
      assert.ok(!c.mac.includes('\n'));
      const r = spawnSync('/bin/sh', ['-c', c.mac], { encoding: 'utf8', env: { PATH: bin + ':/usr/bin:/bin' } });
      assert.equal(r.status, 0, r.stderr);
      const j = JSON.parse(r.stdout);
      assert.deepEqual(j, { mcpServers: { lyricon: {
        command: path.join(bin, 'npx'),
        args: ['-y', 'github:samius/lyricon#v0.2.0'].concat(origin ? ['--allow-origin', origin] : []),
        env: { PATH: bin + ':/usr/bin:/bin' },
      } } });
    }
    const none = spawnSync('/bin/sh', ['-c', A.commands(null).mac], { encoding: 'utf8', env: { PATH: path.join(dir, 'empty') } });
    assert.equal(none.stdout, 'npx nenalezeno: nainstaluj Node.js z nodejs.org\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mcp/README.md má příkazy pro Claude Code, Mac a Windows doslova jako dialog a žádné placeholder cesty', () => {
  // Bloky kódu v seznamech README jsou odsazené: porovnává se bez odsazení řádků.
  const flat = (/** @type {string} */ t) => t.split('\n').map((l) => l.trim()).join('\n');
  const readme = fs.readFileSync(path.join(root, 'mcp/README.md'), 'utf8');
  const c = A.commands(null);
  for (const t of [c.node, c.code, c.mac, c.win, c.list, c.remove, 'npx -y github:samius/lyricon#v0.2.0 --version']) assert.ok(flat(readme).includes(flat(t)), t);
  assert.ok(!/\/cesta\/k|tvoje-adresa|\/home\/tomas|<adresa repa/.test(readme));
});

test('vlastní adresa se znaky pro shell (\' $( ) ;) se do příkazů nevloží (safeOrigin)', () => {
  const plain = A.commands(null);
  const bad = [
    "https://a.cz'; touch /tmp/x; echo '",
    'https://a.cz$(touch /tmp/x)',
    'https://a.cz;touch /tmp/x',
    'https://a.cz`id`',
    'https://a.cz&id',
    'https://a.cz/cesta',
    'javascript:alert(1)',
    'null',
  ];
  for (const o of bad) {
    assert.equal(A.safeOrigin(o), false, o);
    assert.deepEqual(A.commands(o), plain, o);
  }
  for (const o of ['https://zpevnik.example.cz', 'http://192.168.1.5:8080', 'https://A-B.cz:443']) {
    assert.equal(A.safeOrigin(o), true, o);
    assert.ok(A.commands(o).code.endsWith(' --allow-origin ' + o), o);
  }
  assert.equal(A.safeOrigin('https://a.cz:123456'), false);
});

test('příkaz pro Mac s nebezpečnou adresou: v sh nic navíc nespustí, vypíše JSON bez ní', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-p2s-'));
  try {
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\n', { mode: 0o755 });
    const mark = path.join(dir, 'pwned');
    for (const o of ["https://a.cz'; touch " + mark + "; echo '", 'https://a.cz$(touch ' + mark + ')', 'https://a.cz;touch ' + mark]) {
      const r = spawnSync('/bin/sh', ['-c', A.commands(o).mac], { encoding: 'utf8', env: { PATH: bin + ':/usr/bin:/bin' } });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).mcpServers.lyricon.args, ['-y', 'github:samius/lyricon#v0.2.0']);
      assert.ok(!fs.existsSync(mark), o);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Odkaz je složený, aby se testy při procházení repa samy nenašly.
const REPO = 'github:' + 'samius/lyricon';
/**
 * Verze za každým instalačním odkazem v řádku ('' = bez verze). Bez zpětných lomítek, aby se našly
 * i odkazy v regulárních výrazech (github:samius\/…). Verze je celé x.y.z, tečka za odkazem do ní nepatří.
 * @param {string} line
 */
const pinsIn = (line) => [...line.replace(/\\/g, '').matchAll(new RegExp(REPO + '(#v\\d+\\.\\d+\\.\\d+)?', 'g'))].map((m) => m[1] || '');

test('pinsIn: odkaz na konci věty s tečkou, regex s lomítkem, bez verze, neúplná verze', () => {
  assert.deepEqual(pinsIn('Spusť npx -y ' + REPO + '#v0.1.0.'), ['#v0.1.0']);
  assert.deepEqual(pinsIn('(' + REPO + '#v12.3.45), pak ' + REPO + '#v0.1.0'), ['#v12.3.45', '#v0.1.0']);
  assert.deepEqual(pinsIn('/' + REPO.replace('/', '\\/') + '#v0\\.1\\.0/'), ['#v0.1.0']);
  assert.deepEqual(pinsIn('npx -y ' + REPO + '.'), ['']);
  assert.deepEqual(pinsIn(REPO + '#v0.1 a ' + REPO + '#main'), ['', '']);
  assert.deepEqual(pinsIn('nic'), []);
});

test('instalace je připnutá na vydanou verzi: žádný instalační odkaz z GitHubu bez #v<verze>', () => {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const repo = REPO;
  const pin = repo + '#v' + version;
  const loose = new RegExp(repo + '(?!#v\\d+\\.\\d+\\.\\d+\\b)');
  // Dialog: všechny příkazy (i s vlastní adresou) nesou pin s verzí z package.json.
  for (const origin of [null, 'https://zpevnik.example.cz']) {
    const c = A.commands(origin);
    for (const k of ['code', 'mac', 'win']) assert.ok(c[k].includes(pin), k + ': ' + c[k]);
    for (const t of Object.values(c)) assert.ok(!loose.test(t), t);
  }
  // Texty v repu (návody, dialog, most, testy, smoke): žádný nepinovaný ani jinak verzovaný odkaz.
  const skip = new Set(['node_modules', '.git', 'dist', 'smoke-out', 'git']);
  /** @type {string[]} */
  const bad = [];
  let pinned = 0;
  const walk = (/** @type {string} */ dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && /\.(js|mjs|md|html|json)$/.test(e.name)) {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        lines.forEach((l, i) => {
          for (const v of pinsIn(l)) {
            if (v === '#v' + version) pinned++;
            else bad.push(path.relative(root, p) + ':' + (i + 1));
          }
        });
      }
    }
  };
  walk(root);
  assert.deepEqual(bad, []);
  for (const f of ['README.md', 'mcp/README.md', 'src/aiui.js']) {
    assert.ok(fs.readFileSync(path.join(root, f), 'utf8').includes(pin), f);
  }
  assert.ok(pinned > 10, String(pinned));
  // Návod říká, že instalace je připnutá a novější verze přijde s novým odkazem.
  for (const f of ['README.md', 'mcp/README.md']) {
    const t = fs.readFileSync(path.join(root, f), 'utf8').replace(/\s+/g, ' ');
    assert.ok(t.includes('Instalace je připnutá na vydanou verzi (`#v' + version + '` na konci odkazu); novější verze přijde s novým odkazem.'), f);
  }
});
