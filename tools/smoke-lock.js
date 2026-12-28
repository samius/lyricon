// Zámek smoke na jednom stroji: dva smoke (i z různých klonů) by se navzájem rušily (zátěž, časování),
// proto druhý počká, až první skončí. Zámek = soubor v os.tmpdir() s PID vlastníka. Vzniká vždy celý
// najednou: obsah se zapíše do vlastního dočasného souboru a ten se pod jménem zámku vytvoří přes
// fs.linkSync (selže, když zámek už existuje), takže nikdo nevidí rozepsaný zámek.
// Zámek po mrtvém procesu (kill -9, pád stroje) se převezme: nejdřív se atomicky přejmenuje stranou
// (fs.renameSync uspěje jen jednomu z čekajících) a smaže se, jen když je to pořád ten zastaralý obsah,
// který čekající přečetl; jinak (mezitím ho převzal jiný čekající) se vrátí zpět. Druhý čekající tak
// nikdy nesmaže nový zámek jiného procesu. Zámek jiného uživatele na sdíleném /tmp (sticky bit) přejmenovat
// nejde (EPERM) – pak se čeká. Pomocné soubory po procesu ukončeném uprostřed zápisu uklidí cleanSide.
// Uvolní se při normálním konci, výjimce, process.exit i SIGINT/SIGTERM (handler 'exit').
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const LOCK_FILE = path.join(os.tmpdir(), 'lyricon-smoke.lock');

/**
 * @typedef {object} AliveDeps
 * @property {string} [platform] process.platform
 * @property {(pid: number) => string | null} [cmdline] obsah /proc/<pid>/cmdline, null = proces neexistuje
 * @property {(pid: number) => void} [kill] process.kill(pid, 0)
 */

/** @param {number} pid @returns {string | null} */
function procCmdline(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
  } catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === 'ENOENT' || code === 'ESRCH') return null;
    throw e;
  }
}

/**
 * Žije vlastník zámku s tímto PID? Na Linuxu podle /proc/<pid>/cmdline: žije jen proces, v jehož
 * příkazové řádce je „node“ (smoke běží v Node) – PID recyklovaný jiným programem po pádu smoke
 * tak neznamená věčné čekání. Jinde (nebo bez /proc) process.kill(pid, 0); EPERM = žije, jen patří
 * jinému uživateli.
 * @param {number} pid @param {AliveDeps} [deps]
 */
function alive(pid, deps = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  const { platform = process.platform, cmdline = procCmdline, kill = (p) => process.kill(p, 0) } = deps;
  if (platform === 'linux') {
    let cmd;
    try {
      cmd = cmdline(pid);
    } catch {
      cmd = undefined; // /proc nejde číst → jako jinde
    }
    if (cmd === null) return false;
    if (cmd !== undefined) return /node/i.test(cmd);
  }
  try {
    kill(pid);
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

/** Unikátní jméno vedle zámku (stejná složka = stejný souborový systém pro link/rename). @param {string} file @param {string} kind */
function sidePath(file, kind) {
  return `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.${kind}`;
}

/**
 * Vytvoří zámek s celým obsahem najednou; false = zámek už existuje.
 * @param {string} file @param {string} body
 */
function create(file, body) {
  const tmp = sidePath(file, 'tmp');
  fs.writeFileSync(tmp, body, { flag: 'wx' });
  try {
    fs.linkSync(tmp, file);
    return true;
  } catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === 'EEXIST') return false;
    if (code !== 'EPERM' && code !== 'ENOTSUP' && code !== 'EOPNOTSUPP') throw e;
    // Souborový systém bez pevných odkazů: aspoň exkluzivní vytvoření.
    try {
      fs.writeFileSync(file, body, { flag: 'wx' });
      return true;
    } catch (e2) {
      if (/** @type {NodeJS.ErrnoException} */ (e2).code === 'EEXIST') return false;
      throw e2;
    }
  } finally {
    try { fs.unlinkSync(tmp); } catch {}
  }
}

/**
 * Odstraní zastaralý zámek, ale jen pokud je to pořád obsah `stale`, který volající přečetl.
 * Přejmenování stranou uspěje jen jednomu; kdo přejmenuje cizí nový zámek, vrátí ho přes link.
 * @param {string} file @param {string} stale
 * @param {() => void} [beforeRename] jen pro testy: souběh mezi kontrolou a přejmenováním
 * @returns {boolean} true = zastaralý zámek je pryč
 */
function removeStale(file, stale, beforeRename) {
  if (readLock(file) !== stale) return false;
  if (beforeRename) beforeRename();
  const aside = sidePath(file, 'stale');
  try {
    fs.renameSync(file, aside);
  } catch (e) {
    const code = /** @type {NodeJS.ErrnoException} */ (e).code;
    if (code === 'ENOENT') return false; // převzal ho jiný
    // Sdílený /tmp se sticky bitem: zámek jiného uživatele přejmenovat nejde → nechat ho a čekat.
    if (code === 'EPERM' || code === 'EACCES') return false;
    throw e;
  }
  const moved = readLock(aside);
  if (moved !== stale) {
    // Mezi čtením a přejmenováním zámek převzal jiný čekající: vrátit (link selže jen tehdy, když
    // ho mezitím vytvořil zase někdo další – pak platí ten).
    try { fs.linkSync(aside, file); } catch {}
    try { fs.unlinkSync(aside); } catch {}
    return false;
  }
  try { fs.unlinkSync(aside); } catch {}
  return true;
}

/**
 * Úklid pomocných souborů vedle zámku (`<zámek>.<pid>.<náhoda>.tmp|stale`), které po sobě nechal proces
 * ukončený uprostřed zápisu (kill -9). Soubory živých procesů zůstanou; chyby (cizí soubor) se přeskočí.
 * @param {string} file @param {AliveDeps} [deps]
 * @returns {string[]} smazané soubory
 */
function cleanSide(file, deps) {
  const dir = path.dirname(file);
  const base = path.basename(file) + '.';
  /** @type {string[]} */
  const out = [];
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (!name.startsWith(base)) continue;
    const m = /^(\d+)\.[0-9a-f]+\.(tmp|stale)$/.exec(name.slice(base.length));
    if (!m || alive(Number(m[1]), deps)) continue;
    try {
      fs.unlinkSync(path.join(dir, name));
      out.push(name);
    } catch {
      /* cizí nebo už smazaný – nevadí */
    }
  }
  return out;
}

/**
 * Jeden pokus: vytvořit zámek, nebo převzít zámek mrtvého vlastníka.
 * @param {string} file @param {string} body @param {AliveDeps} [deps]
 * @returns {{ ok: true } | { ok: false, owner: any }}
 */
function tryLock(file, body, deps) {
  for (let i = 0; i < 5; i++) {
    if (create(file, body)) return { ok: true };
    const text = readLock(file);
    if (text === null) continue; // zámek mezitím zmizel
    const owner = ownerOf(text);
    if (owner && alive(owner.pid, deps)) return { ok: false, owner };
    if (!owner) {
      // Rozbitý soubor (starší verze zámku zapisovala obsah až po vytvoření): starší než 5 s je zastaralý.
      let age = 0;
      try { age = Date.now() - fs.statSync(file).mtimeMs; } catch { continue; }
      if (age < 5000) return { ok: false, owner: null };
    }
    removeStale(file, text);
  }
  return { ok: false, owner: ownerOf(readLock(file)) };
}

/**
 * Počká na zámek a vrátí funkci, která ho uvolní (uvolní se i sám při ukončení procesu).
 * @param {{ file?: string, pollMs?: number, log?: (s: string) => void }} [opts]
 * @returns {Promise<() => void>}
 */
async function acquire({ file = LOCK_FILE, pollMs = 1000, log = (s) => console.log(s) } = {}) {
  const body = JSON.stringify({ pid: process.pid, cwd: process.cwd(), started: new Date().toISOString() });
  cleanSide(file);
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

module.exports = { acquire, tryLock, removeStale, cleanSide, alive, LOCK_FILE };
