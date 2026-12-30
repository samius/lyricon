// Soubory, které patří na web (DEPLOY.md), a generovaná hlavička sw.js (verze cache + seznam souborů).
//   node tools/webfiles.js          vypíše soubory pro web
//   node tools/webfiles.js --sw     přepíše generovanou část sw.js (npm run sw)
// test/webfiles.test.js hlídá, že seznam odpovídá skutečným souborům aplikace a sw.js je aktuální.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');

/** Náhled pro sdílení (og:image): stahují ho jen crawlery, proto je na webu, ale ne v cache service workeru. */
const OG_IMAGE = 'og-image.png';
/** Pravidla pro roboty: na webu ano, v cache service workeru ne. */
const ROBOTS = 'robots.txt';
/** Soubory na webu, které service worker neukládá. */
const NOT_CACHED = ['sw.js', OG_IMAGE, ROBOTS];

/** Soubory aplikace pro web (relativní cesty s „/“), seřazené. */
function webFiles() {
  const out = ['index.html', 'app.css', 'config.js', 'manifest.webmanifest', 'sw.js', 'favicon.ico', OG_IMAGE, ROBOTS];
  for (const f of fs.readdirSync(path.join(root, 'src'))) if (f.endsWith('.js')) out.push('src/' + f);
  // Ikony a logo (exporty z tools/icons.js), i v podsložkách (icons/brand/).
  for (const f of fs.readdirSync(path.join(root, 'icons'), { recursive: true, encoding: 'utf8' })) {
    if (/\.(png|webp)$/.test(f)) out.push('icons/' + f.split(path.sep).join('/'));
  }
  return out.sort();
}

/** Soubory, které service worker uloží do cache: „./“ (= index.html) a vše kromě NOT_CACHED. */
function precacheFiles() {
  return ['./', ...webFiles().filter((f) => !NOT_CACHED.includes(f))];
}

/** Verze cache = otisk obsahu všech cachovaných souborů: změna kteréhokoli = nová cache. */
function version() {
  const hash = crypto.createHash('sha256');
  for (const f of webFiles()) {
    if (NOT_CACHED.includes(f)) continue;
    hash.update(f + '\0');
    hash.update(fs.readFileSync(path.join(root, f)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

const BEGIN = '// --- generováno: npm run sw (tools/webfiles.js), ručně neupravovat ---';
const END = '// --- konec generované části ---';

function swHeader() {
  const files = precacheFiles().map((f) => `  '${f}',`).join('\n');
  return `${BEGIN}\nconst VERSION = '${version()}';\nconst FILES = [\n${files}\n];\n${END}`;
}

/** sw.js s aktuální generovanou částí. @param {string} text */
function withHeader(text) {
  const a = text.indexOf(BEGIN);
  const b = text.indexOf(END);
  if (a < 0 || b < a) throw new Error('sw.js: chybí značky generované části');
  return text.slice(0, a) + swHeader() + text.slice(b + END.length);
}

if (require.main === module) {
  if (process.argv.includes('--sw')) {
    const file = path.join(root, 'sw.js');
    const before = fs.readFileSync(file, 'utf8');
    const after = withHeader(before);
    fs.writeFileSync(file, after);
    console.log(before === after ? 'sw.js beze změny' : `sw.js: verze ${version()}`);
  } else {
    console.log(webFiles().join('\n'));
  }
}

module.exports = { webFiles, precacheFiles, version, withHeader, root, OG_IMAGE };
