// Složka pro web (DEPLOY.md): zkopíruje jen soubory aplikace (tools/webfiles.js) do dist/
// nebo do zadané složky: `npm run dist` / `node tools/dist.js <složka>`. Bez závislostí.
// `--cloudflare` (npm run dist:cloudflare): navíc cloudflare/_headers a cloudflare/_routes.json
// pro Cloudflare Pages (DEPLOY.md kap. 5 a 6) a bez značky MARK (Pages nahraje všechno, i tečkové soubory).
// Pages Functions (přihlášení přes GitHub, /auth/*) se do výstupu nekopírují: `wrangler pages deploy dist`
// spuštěný z kořene repa si je sestaví ze složky functions/ (ta importuje server/github-auth.mjs).
// Odmítne pokračovat, když sw.js není aktuální (verze cache by neodpovídala obsahu).
// Výstupní složku smaže a vytvoří znovu, proto odmítne kořen disku, repo a složky nad ním
// a neprázdnou složku, která není předchozím výstupem dist (značka MARK) ani neobsahuje jen soubory pro web.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { webFiles, withHeader, root } = require('./webfiles.js');

/** Značka složky vyrobené tímto příkazem: do takové složky smí dist znovu zapsat. */
const MARK = '.lyricon-dist';
/** Hlavičky pro Cloudflare Pages (šablona v repu, do výstupu jen s --cloudflare). */
const CF_HEADERS = '_headers';
/** Které cesty obsluhují Pages Functions (jen /auth/*, statika jde mimo ně). */
const CF_ROUTES = '_routes.json';
/** Pages Function přihlášení; bez ní by nasazení z kořene vyšlo bez /auth/*. */
const CF_FUNCTION = 'functions/auth/github/[[path]].js';

/** Smí dist složku smazat? Chybějící, prázdná, s naší značkou, nebo jen se soubory pro web. @param {string} dir */
function checkOut(dir) {
  if (dir === path.parse(dir).root) throw new Error('výstup nesmí být kořen disku: ' + dir);
  const repo = path.resolve(root);
  if (dir === repo || repo.startsWith(dir + path.sep)) throw new Error('výstup nesmí být repo ani nad ním: ' + dir);
  let st;
  try {
    st = fs.lstatSync(dir);
  } catch {
    return; // neexistuje
  }
  if (!st.isDirectory()) throw new Error('výstup není složka: ' + dir);
  const mark = path.join(dir, MARK);
  if (fs.existsSync(mark) && fs.lstatSync(mark).isFile()) return;
  const allowed = new Set([...webFiles(), CF_HEADERS, CF_ROUTES]);
  const dirs = new Set([...allowed].flatMap((f) => f.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  /** @param {string} rel */
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory() && dirs.has(r)) walk(r);
      else if (!(e.isFile() && allowed.has(r))) {
        throw new Error(`výstupní složka není prázdná a není to předchozí výstup dist (cizí ${r}), nic jsem nesmazal: ${dir}`);
      }
    }
  };
  walk('');
}

/** @param {string} out @param {{ cloudflare?: boolean }} [opts] */
function dist(out, opts = {}) {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  if (withHeader(sw) !== sw) throw new Error('sw.js není aktuální – spusť `npm run sw` a commitni ho');
  const dir = path.resolve(out);
  checkOut(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  const files = webFiles();
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.copyFileSync(path.join(root, f), path.join(dir, f));
  }
  if (opts.cloudflare) {
    if (!fs.existsSync(path.join(root, CF_FUNCTION))) throw new Error('chybí Pages Function ' + CF_FUNCTION);
    for (const f of [CF_HEADERS, CF_ROUTES]) fs.copyFileSync(path.join(root, 'cloudflare', f), path.join(dir, f));
    return { dir, files: [...files, CF_HEADERS, CF_ROUTES] };
  }
  fs.writeFileSync(path.join(dir, MARK), 'Složka vyrobená `npm run dist` (lyricon); příští dist ji smaže a vytvoří znovu.\n');
  return { dir, files };
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const cloudflare = args.includes('--cloudflare');
    const out = args.find((a) => !a.startsWith('--'));
    const { dir, files } = dist(out || path.join(root, 'dist'), { cloudflare });
    console.log(`${files.length} souborů → ${dir}`);
  } catch (e) {
    console.error('dist: ' + (e instanceof Error ? e.message : e));
    process.exitCode = 1;
  }
}

module.exports = { dist, MARK, CF_HEADERS, CF_ROUTES };
