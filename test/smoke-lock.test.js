'use strict';
// Zámek smoke (tools/smoke-lock.js): druhý čeká, zastaralý zámek po mrtvém procesu se převezme.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { acquire, tryLock, alive } = require('../tools/smoke-lock.js');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyricon-lock-'));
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

test('držený zámek: druhý čeká, hlášku vypíše jednou, po uvolnění projde', async () => {
  const { dir, file } = tmpFile();
  const first = await acquire({ file, log: () => {} });
  // Jiný živý vlastník: zámek přepsat na PID rodiče (žije), aby ho tryLock nepovažoval za vlastní.
  fs.writeFileSync(file, JSON.stringify({ pid: process.ppid, cwd: '/jinde' }));
  assert.equal(tryLock(file, '{}').ok, false);
  const logs = [];
  let got = false;
  const second = acquire({ file, pollMs: 20, log: (s) => logs.push(s) }).then((r) => { got = true; return r; });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(got, false);
  assert.deepEqual(logs, [`čekám na jiný smoke (PID ${process.ppid}, /jinde)…`]);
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
