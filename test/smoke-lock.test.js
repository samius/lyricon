'use strict';
// Zámek smoke (tools/smoke-lock.js): druhý čeká, zastaralý zámek po mrtvém procesu (i s PID recyklovaným
// jiným programem) se převezme, souběžné převzetí vyhraje jen jeden a cizí nový zámek se nesmaže.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { acquire, tryLock, removeStale, cleanSide, alive } = require('../tools/smoke-lock.js');

const LOCK_JS = path.join(__dirname, '..', 'tools', 'smoke-lock.js');

/** Dočasné složky testů: uklidí se i po selhání testu. @type {string[]} */
const dirs = [];
test.after(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-lock-'));
  dirs.push(dir);
  return { dir, file: path.join(dir, 'smoke.lock') };
}

/** PID procesu, který už neběží. */
function deadPid() {
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']);
  return Number(String(r.stdout));
}

test('volný zámek projde hned, bez hlášky; uvolnění soubor smaže', async () => {
  const { dir, file } = tmpFile();
  const logs = [];
  const release = await acquire({ file, log: (s) => logs.push(s) });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, process.pid);
  assert.deepEqual(logs, []);
  release();
  assert.equal(fs.existsSync(file), false);
  release(); // podruhé nic
  fs.rmSync(dir, { recursive: true });
});

test('držený zámek: druhý čeká, hlášku vypíše jednou, po uvolnění projde', async (t) => {
  const { dir, file } = tmpFile();
  const first = await acquire({ file, log: () => {} });
  // Jiný živý vlastník (proces Node): zámek přepsat na jeho PID.
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  t.after(() => other.kill());
  const pid = /** @type {number} */ (other.pid);
  fs.writeFileSync(file, JSON.stringify({ pid, cwd: '/jinde' }));
  assert.equal(tryLock(file, '{}').ok, false);
  const logs = [];
  let got = false;
  const second = acquire({ file, pollMs: 20, log: (s) => logs.push(s) }).then((r) => { got = true; return r; });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(got, false);
  assert.deepEqual(logs, [`čekám na jiný smoke (PID ${pid}, /jinde)…`]);
  fs.unlinkSync(file); // vlastník skončil
  const release = await second;
  assert.equal(logs.length, 1);
  release();
  first(); // cizí (už neexistující) zámek nesmaže
  assert.equal(fs.existsSync(file), false);
  fs.rmSync(dir, { recursive: true });
});

test('zámek mrtvého procesu se převezme bez čekání; rozbitý starý soubor taky', async () => {
  const { dir, file } = tmpFile();
  const pid = deadPid();
  assert.equal(alive(pid), false);
  fs.writeFileSync(file, JSON.stringify({ pid, cwd: '/x' }));
  const logs = [];
  const release = await acquire({ file, log: (s) => logs.push(s) });
  assert.deepEqual(logs, []);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, process.pid);
  release();
  fs.writeFileSync(file, '');
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(file, old, old);
  const r2 = await acquire({ file, log: (s) => logs.push(s) });
  assert.deepEqual(logs, []);
  r2();
  fs.rmSync(dir, { recursive: true });
});

test('živost vlastníka: na Linuxu podle /proc/<pid>/cmdline (jen proces Node), jinde process.kill(pid, 0)', () => {
  const kill = (/** @type {string | null} */ code) => () => {
    if (code) throw Object.assign(new Error(code), { code });
  };
  const linux = (/** @type {string | null} */ cmd) => ({ platform: 'linux', cmdline: () => cmd, kill: kill('ESRCH') });
  assert.equal(alive(1234, linux('/usr/bin/node\0tools/smoke.js\0')), true);
  assert.equal(alive(1234, linux('node\0--test\0')), true);
  assert.equal(alive(1234, linux('/bin/bash\0-c\0sleep 99\0')), false, 'PID recyklovaný jiným programem');
  assert.equal(alive(1234, linux('')), false, 'zombie / jádrové vlákno');
  assert.equal(alive(1234, linux(null)), false, 'proces neexistuje');
  const noProc = { platform: 'linux', cmdline: () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); } };
  assert.equal(alive(1234, { ...noProc, kill: kill(null) }), true, '/proc nejde číst → process.kill');
  assert.equal(alive(1234, { ...noProc, kill: kill('ESRCH') }), false);
  const mac = (/** @type {string | null} */ code) => ({ platform: 'darwin', cmdline: () => { throw new Error('nevolat'); }, kill: kill(code) });
  assert.equal(alive(1234, mac(null)), true);
  assert.equal(alive(1234, mac('EPERM')), true, 'proces jiného uživatele');
  assert.equal(alive(1234, mac('ESRCH')), false);
  assert.equal(alive(0), false);
  assert.equal(alive(-5), false);
  assert.equal(alive(process.pid), true);
  assert.equal(alive(deadPid()), false);
});

test('zámek s PID, který teď patří jinému programu než Node, se převezme bez čekání', { skip: process.platform !== 'linux' || !fs.existsSync('/proc/self/cmdline') }, async (t) => {
  const { dir, file } = tmpFile();
  const sleeper = spawn('sleep', ['30'], { stdio: 'ignore' });
  t.after(() => sleeper.kill());
  await new Promise((r) => sleeper.once('spawn', r));
  const pid = /** @type {number} */ (sleeper.pid);
  fs.writeFileSync(file, JSON.stringify({ pid, cwd: '/x' }));
  const logs = [];
  const release = await acquire({ file, log: (s) => logs.push(s) });
  assert.deepEqual(logs, []);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, process.pid);
  release();
  fs.rmSync(dir, { recursive: true });
});

test('převzetí zastaralého zámku: druhý čekající nesmaže nový zámek prvního', () => {
  const { dir, file } = tmpFile();
  const stale = JSON.stringify({ pid: deadPid(), cwd: '/x' });
  fs.writeFileSync(file, stale);
  // Oba čekající přečetli tentýž zastaralý obsah; první ho převezme a vytvoří svůj zámek.
  const a = JSON.stringify({ pid: process.pid, cwd: '/a' });
  assert.equal(tryLock(file, a).ok, true);
  assert.equal(fs.readFileSync(file, 'utf8'), a);
  // Druhý teprve teď maže „zastaralý“ zámek: nic nesmaže.
  assert.equal(removeStale(file, stale), false);
  assert.equal(fs.readFileSync(file, 'utf8'), a);
  // Souběh přesně mezi kontrolou obsahu a přejmenováním: cizí nový zámek se vrátí na místo.
  fs.writeFileSync(file, stale);
  assert.equal(removeStale(file, stale, () => fs.writeFileSync(file, a)), false);
  assert.equal(fs.readFileSync(file, 'utf8'), a);
  // Ve složce nezůstaly dočasné soubory.
  assert.deepEqual(fs.readdirSync(dir), ['smoke.lock']);
  fs.rmSync(dir, { recursive: true });
});

test('souběžné převzetí zastaralého zámku z víc procesů vyhraje právě jeden', async (t) => {
  const { dir, file } = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ pid: deadPid(), cwd: '/x' }));
  const go = path.join(dir, 'go');
  // Bariéra: každý proces po startu ohlásí „ready“, rodič vytvoří go až po ohlášení všech; pak každý
  // zkusí zámek jednou a drží ho, dokud ho rodič neukončí (jinak by pozdě naběhlý proces oprávněně
  // převzal zámek už skončeného vítěze).
  const code = `const fs = require('node:fs'); const { tryLock } = require(${JSON.stringify(LOCK_JS)});
    process.stdout.write('ready\\n');
    while (!fs.existsSync(${JSON.stringify(go)})) {}
    const body = JSON.stringify({ pid: process.pid, cwd: '/p' });
    process.stdout.write((tryLock(${JSON.stringify(file)}, body).ok ? 'ok' : 'no') + '\\n');
    setInterval(() => {}, 60000);`;
  const kids = Array.from({ length: 6 }, () => spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] }));
  t.after(() => {
    for (const k of kids) k.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const outs = kids.map((k) => {
    const o = { s: '' };
    k.stdout?.setEncoding('utf8');
    k.stdout?.on('data', (d) => { o.s += d; });
    return o;
  });
  /** Počká, až každý proces vypíše aspoň `n` řádků; vrátí jejich řádky. @param {number} n */
  const lines = (n) => Promise.all(kids.map((k, i) => new Promise((res, rej) => {
    const check = () => {
      const l = outs[i].s.split('\n').filter(Boolean);
      if (l.length >= n || k.stdout?.closed) {
        k.stdout?.off('data', check);
        k.off('close', check);
        if (l.length >= n) res(l);
        else rej(new Error(`proces skončil předčasně: ${outs[i].s}`));
      }
    };
    k.stdout?.on('data', check);
    k.on('close', check);
    check();
  })));
  await lines(1);
  fs.writeFileSync(go, '');
  const res = (await lines(2)).map((l) => l[1]);
  assert.equal(res.filter((s) => s === 'ok').length, 1, res.join(','));
  const winner = kids[res.indexOf('ok')].pid;
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, winner);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['go', 'smoke.lock']);
});

test('zámek jiného uživatele na sdíleném /tmp (přejmenování EPERM): nespadne, čeká se', () => {
  const { dir, file } = tmpFile();
  const stale = JSON.stringify({ pid: deadPid(), cwd: '/jinde' });
  fs.writeFileSync(file, stale);
  const orig = fs.renameSync;
  fs.renameSync = () => {
    const e = /** @type {NodeJS.ErrnoException} */ (new Error('operation not permitted'));
    e.code = 'EPERM';
    throw e;
  };
  try {
    assert.equal(removeStale(file, stale), false);
    assert.equal(tryLock(file, '{"pid":1}').ok, false);
  } finally {
    fs.renameSync = orig;
  }
  assert.equal(fs.readFileSync(file, 'utf8'), stale, 'cizí zámek zůstal');
  fs.rmSync(dir, { recursive: true });
});

test('úklid pomocných souborů po kill -9: mrtvý proces ano, živý ne, cizí jména ne', () => {
  const { dir, file } = tmpFile();
  const dead = deadPid();
  const mine = `${file}.${process.pid}.abcdef012345.tmp`;
  const left = `${file}.${dead}.0123456789ab.tmp`;
  const aside = `${file}.${dead}.0123456789ac.stale`;
  const other = path.join(dir, 'jiny.soubor');
  for (const f of [mine, left, aside, other, file]) fs.writeFileSync(f, 'x');
  const gone = cleanSide(file);
  assert.deepEqual(gone.sort(), [path.basename(left), path.basename(aside)].sort());
  for (const f of [mine, other, file]) assert.ok(fs.existsSync(f), f);
  fs.rmSync(dir, { recursive: true });
});
