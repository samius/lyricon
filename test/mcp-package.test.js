'use strict';
// v1.2 krok 2: most lyricon-mcp je samostatný balíček v mcp/ se závislostí ws (rozhodnutí PM);
// aplikace dál bez závislostí a nic z mostu nenačítá. Testy samotného mostu jsou v mcp/test/.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MCP_RULES } = require('../tools/lint.js');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('aplikace bez runtime závislostí; ws jen v mcp/package.json (pin 8.23.1)', () => {
  const app = JSON.parse(read('package.json'));
  assert.equal(app.dependencies, undefined);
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
