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

test('příkazy bez vlastní adresy: P0, P1, P3, P4 přesně podle UX', () => {
  const c = A.commands(null);
  assert.equal(c.node, 'node --version');
  assert.equal(c.code, 'claude mcp add --scope user lyricon -- npx -y github:samius/lyricon');
  assert.equal(c.list, 'claude mcp list');
  assert.deepEqual(JSON.parse(c.win), { mcpServers: { lyricon: { command: 'cmd', args: ['/c', 'npx', '-y', 'github:samius/lyricon'] } } });
  for (const t of Object.values(c)) assert.ok(!/\/cesta|tvoje-adresa|nahraď svou|<adresa|\/home\/|C:\\Users/i.test(t), t);
});

test('vlastní adresa stránky: --allow-origin doplní aplikace do všech příkazů', () => {
  const o = 'https://zpevnik.example.cz';
  const c = A.commands(o);
  assert.equal(c.code, 'claude mcp add --scope user lyricon -- npx -y github:samius/lyricon --allow-origin ' + o);
  assert.deepEqual(JSON.parse(c.win).mcpServers.lyricon.args, ['/c', 'npx', '-y', 'github:samius/lyricon', '--allow-origin', o]);
  assert.ok(c.mac.includes('"args": ["-y", "github:samius/lyricon", "--allow-origin", "' + o + '"]'));
});

test('P2 (Mac): jeden řádek; v sh vypíše platný JSON s cestou k npx a PATH, bez npx hlášku', () => {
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
        args: ['-y', 'github:samius/lyricon'].concat(origin ? ['--allow-origin', origin] : []),
        env: { PATH: bin + ':/usr/bin:/bin' },
      } } });
    }
    const none = spawnSync('/bin/sh', ['-c', A.commands(null).mac], { encoding: 'utf8', env: { PATH: path.join(dir, 'empty') } });
    assert.equal(none.stdout, 'npx nenalezeno: nainstaluj Node.js z nodejs.org\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mcp/README.md má příkazy P1–P3 doslova jako dialog a žádné placeholder cesty', () => {
  // Bloky kódu v seznamech README jsou odsazené: porovnává se bez odsazení řádků.
  const flat = (/** @type {string} */ t) => t.split('\n').map((l) => l.trim()).join('\n');
  const readme = fs.readFileSync(path.join(root, 'mcp/README.md'), 'utf8');
  const c = A.commands(null);
  for (const t of [c.node, c.code, c.mac, c.win, c.list, 'npx -y github:samius/lyricon --version']) assert.ok(flat(readme).includes(flat(t)), t);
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

test('P2 (Mac) s nebezpečnou adresou: v sh nic navíc nespustí, vypíše JSON bez ní', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-p2s-'));
  try {
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\n', { mode: 0o755 });
    const mark = path.join(dir, 'pwned');
    for (const o of ["https://a.cz'; touch " + mark + "; echo '", 'https://a.cz$(touch ' + mark + ')', 'https://a.cz;touch ' + mark]) {
      const r = spawnSync('/bin/sh', ['-c', A.commands(o).mac], { encoding: 'utf8', env: { PATH: bin + ':/usr/bin:/bin' } });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).mcpServers.lyricon.args, ['-y', 'github:samius/lyricon']);
      assert.ok(!fs.existsSync(mark), o);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
