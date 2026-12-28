// Zámek smoke na jednom stroji: dva smoke (i z různých klonů) by se navzájem rušily (zátěž, časování),
// proto druhý počká, až první skončí. Zámek = soubor v os.tmpdir() vytvořený exkluzivně ('wx') s PID
// vlastníka; zámek po mrtvém procesu (kill -9, pád stroje) se pozná přes process.kill(pid, 0) a převezme.
// Uvolní se při normálním konci, výjimce, process.exit i SIGINT/SIGTERM (handler 'exit').
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOCK_FILE = path.join(os.tmpdir(), 'lyricon-smoke.lock');

/** Žije proces s tímto PID? EPERM = žije, jen patří jinému uživateli. @param {number} pid */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM';
  }
}

/** @param {string} file @returns {string | null} */
function readLock(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** @param {string | null} text */
function ownerOf(text) {
  try {
    const o = JSON.parse(text || '');
    return o && typeof o === 'object' ? o : null;
  } catch {
    return null;
  }
}

/**
 * Jeden pokus: vytvořit zámek, nebo převzít zámek mrtvého vlastníka.
 * @param {string} file @param {string} body
 * @returns {{ ok: true } | { ok: false, owner: any }}
 */
function tryLock(file, body) {
  try {
    fs.writeFileSync(file, body, { flag: 'wx' });
    return { ok: true };
  } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'EEXIST') throw e;
  }
  const text = readLock(file);
  if (text === null) return tryLock(file, body); // zámek mezitím zmizel
  const owner = ownerOf(text);
  // Prázdný / rozepsaný soubor: vlastník ho právě zapisuje, pokud nežije, je zastaralý.
  if (owner && alive(owner.pid)) return { ok: false, owner };
  if (!owner) {
    // Zápis obsahu trvá zlomek ms; rozbitý soubor starší než 5 s je zastaralý.
    let age = 0;
    try { age = Date.now() - fs.statSync(file).mtimeMs; } catch { return tryLock(file, body); }
    if (age < 5000) return { ok: false, owner: null };
  }
  // Mrtvý vlastník: smazat jen pokud je tam pořád tentýž obsah (jiný čekající ho mohl převzít).
  if (readLock(file) === text) {
    try { fs.unlinkSync(file); } catch {}
  }
  return tryLock(file, body);
}

/**
 * Počká na zámek a vrátí funkci, která ho uvolní (uvolní se i sám při ukončení procesu).
 * @param {{ file?: string, pollMs?: number, log?: (s: string) => void }} [opts]
 * @returns {Promise<() => void>}
 */
async function acquire({ file = LOCK_FILE, pollMs = 1000, log = (s) => console.log(s) } = {}) {
  const body = JSON.stringify({ pid: process.pid, cwd: process.cwd(), started: new Date().toISOString() });
  let said = false;
  for (;;) {
    const r = tryLock(file, body);
    if (r.ok) break;
    if (!said) {
      said = true;
      const who = r.owner ? ` (PID ${r.owner.pid}${r.owner.cwd ? ', ' + r.owner.cwd : ''})` : '';
      log(`čekám na jiný smoke${who}…`);
    }
    await new Promise((res) => setTimeout(res, pollMs));
  }
  let held = true;
  const release = () => {
    if (!held) return;
    held = false;
    process.off('exit', release);
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    // Smazat jen vlastní zámek.
    if (readLock(file) === body) {
      try { fs.unlinkSync(file); } catch {}
    }
  };
  // SIGINT/SIGTERM bez handleru 'exit' nespustí – ukončit přes process.exit (130 / 143).
  const onSigint = () => { release(); process.exit(130); };
  const onSigterm = () => { release(); process.exit(143); };
  process.on('exit', release);
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  return release;
}

module.exports = { acquire, tryLock, alive, LOCK_FILE };
