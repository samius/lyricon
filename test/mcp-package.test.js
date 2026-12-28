'use strict';
// v1.2 krok 2: most lyricon-mcp je samostatný balíček v mcp/ se závislostí ws (rozhodnutí PM);
// aplikace dál bez závislostí a nic z mostu nenačítá. Testy samotného mostu jsou v mcp/test/.
// Instalace jedním příkazem (mcp-instalace a): kořenový package.json má bin lyricon-mcp → mcp/index.js
// a ws jako jedinou závislost, aby fungovalo `npx -y github:samius/lyricon#v0.2.0`; balí jen soubory mostu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MCP_RULES } = require('../tools/lint.js');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('kořen: bin lyricon-mcp → mcp/index.js, jediná závislost ws (pin jako v mcp/), balí jen most', () => {
  const app = JSON.parse(read('package.json'));
  const mcp = JSON.parse(read('mcp/package.json'));
  assert.deepEqual(app.bin, { 'lyricon-mcp': 'mcp/index.js' });
  assert.deepEqual(app.dependencies, mcp.dependencies);
  assert.deepEqual(app.dependencies, { ws: '8.23.1' });
  assert.ok(!('ws' in (app.devDependencies || {})));
  // Soubory balíčku = soubory mostu z mcp/package.json + jeho package.json (type module, verze).
  assert.deepEqual([...app.files].sort(), [...mcp.files.map((f) => 'mcp/' + f), 'mcp/package.json'].sort());
  // Instalace přes npx (github: i tgz) nesmí nic spouštět: žádné instalační skripty.
  for (const pkg of [app, mcp]) {
    for (const s of ['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'postpack', 'prepublish', 'preprepare', 'postprepare']) {
      assert.ok(!(pkg.scripts && s in pkg.scripts), pkg.name + ': skript ' + s);
    }
  }
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.packages['node_modules/ws'].version, '8.23.1');
  assert.ok(!lock.packages['node_modules/ws'].dev, 'ws je runtime závislost kořene');
  const runtime = Object.entries(lock.packages).filter(([k, v]) => k && !v.dev).map(([k]) => k);
  assert.deepEqual(runtime, ['node_modules/ws'], 'žádné další runtime balíčky');
});

test('lyricon-mcp --version vypíše „lyricon-mcp <verze>“ a skončí (kontrola stažení bez Claude)', () => {
  const { spawnSync } = require('node:child_process');
  const mcp = JSON.parse(read('mcp/package.json'));
  const r = spawnSync(process.execPath, [path.join(root, 'mcp/index.js'), '--version'], { encoding: 'utf8', input: '', timeout: 10000 });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '', 'stdout patří jen MCP');
  assert.equal(r.stderr, 'lyricon-mcp ' + mcp.version + '\n');
});

test('balíček mostu v mcp/: ws pin 8.23.1, bin, soubory', () => {
  const app = JSON.parse(read('package.json'));
  assert.ok(!('ws' in (app.devDependencies || {})));
  const mcp = JSON.parse(read('mcp/package.json'));
  assert.deepEqual(mcp.dependencies, { ws: '8.23.1' });
  assert.equal(mcp.type, 'module');
  assert.deepEqual(mcp.bin, { 'lyricon-mcp': 'index.js' });
  const lock = JSON.parse(read('mcp/package-lock.json'));
  assert.deepEqual(Object.keys(lock.packages).filter((k) => k), ['node_modules/ws'], 'žádné další balíčky');
  assert.equal(lock.packages['node_modules/ws'].version, '8.23.1');
  // Soubory balíčku existují, index.js je spustitelný.
  for (const f of mcp.files) assert.ok(fs.existsSync(path.join(root, 'mcp', f)), f);
  assert.ok(read('mcp/index.js').startsWith('#!/usr/bin/env node\n'));
  assert.ok(fs.statSync(path.join(root, 'mcp/index.js')).mode & 0o111, 'index.js musí mít příznak spustitelnosti');
});

test('src/ a index.html most nenačítají (žádné ws, nic z mcp/ kromě dokumentace)', () => {
  const files = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f);
  for (const f of [...files, 'index.html']) {
    const text = read(f);
    assert.ok(!/require\(\s*['"]ws['"]|from\s+['"]ws['"]|node_modules/.test(text), f);
    assert.ok(!/<script[^>]+src=["'][^"']*mcp\//.test(text), f);
  }
});

test('most: importuje jen node:*, ws a vlastní soubory z mcp/ (jde vydat jako samostatný balíček)', () => {
  for (const f of fs.readdirSync(path.join(root, 'mcp')).filter((f) => f.endsWith('.js'))) {
    for (const m of read('mcp/' + f).matchAll(/^import\s.*?from\s+['"]([^'"]+)['"]/gm)) {
      assert.ok(m[1].startsWith('node:') || m[1] === 'ws' || /^\.\/[\w-]+\.js$/.test(m[1]), f + ': ' + m[1]);
    }
  }
});

test('lint mostu: console.* a process.stdout.write zakázané (stdout patří MCP)', () => {
  const hit = (code) => MCP_RULES.some(([re]) => re.test(code));
  for (const code of ['console.log(x)', 'console.error(x)', 'process.stdout.write(x)']) assert.ok(hit(code), code);
  for (const code of ['process.stderr.write(x)', "process.stdout.on('error', f)", 'output.write(x)']) assert.ok(!hit(code), code);
});
