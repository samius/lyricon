// „Lint“ zakázaných API (plán kap. 6.1): text písně se nesmí dostat do HTML ani do kódu.
// Projde src/*.js a index.html; při nálezu skončí s chybou.
// v1.1 (tech v2.0 kap. 5.9, 10.1): token GitHubu (klíč lyricon:gh-auth, předpony tokenů) jen
// v auth.js, síť (fetch) jen v gh.js, žádné console.* v src/.
// v1.2 krok 3: WebSocket (spojení s mostem lyricon-mcp) jen v aiconnect.js.
// Google Disk: token (lyricon:gd-auth) jen v gauth.js, Drive API jen v gdrive.js, fetch i v gdrive.js a gauth.js.
// v1.1 kroky 5+6: fetch i v auth.js (jen /auth/github/* na vlastním původu); přihlašovací služba
// (server/, functions/) bez console.*.
// Odchod od otevřené písně (store.detach) v src/app.js jen v leaveSong (a ve výjimkách DETACH_IN).
// ⋯ jen ve vybraném řádku: LINE_MORE v src/app.js musí být doslova media query bloku s `.line .more` v app.css.
// v1.2 (tech v1.2 kap. 2.1): v mostu mcp/*.js patří stdout jen MCP – žádné console.* ani
// process.stdout.write (logy přes process.stderr, odpovědi jen serveStdio v mcp.js).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

const JS_RULES = [
  [/\.innerHTML\b/, 'innerHTML'],
  [/\.outerHTML\b/, 'outerHTML'],
  [/\binsertAdjacentHTML\b/, 'insertAdjacentHTML'],
  [/\bdocument\.write(ln)?\s*\(/, 'document.write'],
  [/(^|[^.\w])eval\s*\(/, 'eval'],
  [/\bnew\s+Function\b/, 'new Function'],
  [/\bset(Timeout|Interval)\s*\(\s*['"`]/, 'setTimeout/setInterval s řetězcem'],
  [/\bcreateContextualFragment\b/, 'createContextualFragment'],
  [/\bDOMParser\b/, 'DOMParser'],
  [/\.srcdoc\b/, 'srcdoc'],
  [/\bconsole\s*\./, 'console.* (nic do konzole, ani token, ani text písně)'],
];

/** Pravidla jen pro některé soubory: [vzor, název, soubory, kde je to dovolené]. */
const ONLY_IN = [
  [/lyricon:gh-auth|github_pat_|\bghp_|\bgh[ousr]_/, 'token GitHubu mimo auth.js', ['auth.js']],
  // Google Disk: token (klíč lyricon:gd-auth) jen v gauth.js, Drive API (www.googleapis.com) jen v gdrive.js.
  [/lyricon:gd-auth/, 'token Googlu mimo gauth.js', ['gauth.js']],
  [/googleapis\.com\/(drive|upload)|\bAPI = 'https:\/\/www\.googleapis\.com'/, 'Drive API mimo gdrive.js', ['gdrive.js']],
  // auth.js, gauth.js: jen přihlašovací služba na vlastním původu (/auth/github/*, /auth/google/*, tech 10.1).
  [/\bfetch\s*\(/, 'fetch mimo gh.js, gdrive.js, auth.js a gauth.js', ['gh.js', 'gdrive.js', 'auth.js', 'gauth.js']],
  // v1.2 krok 3: spojení s lyricon-mcp jen v aiconnect.js (a jen na 127.0.0.1).
  [/\bWebSocket\b/, 'WebSocket mimo aiconnect.js', ['aiconnect.js']],
];

const MCP_RULES = [
  [/\bconsole\s*\./, 'console.* v mostu (stdout patří MCP, logy na stderr)'],
  [/\bprocess\.stdout\.write\b/, 'process.stdout.write v mostu (odpovědi jen přes serveStdio)'],
];

/** Přihlašovací služba (server/, functions/): nic do logu – ani kód, ani token (tech 6.3). */
const SERVER_RULES = [
  [/\bconsole\s*\./, 'console.* v přihlašovací službě (nic se neloguje)'],
  [/\beval\s*\(|\bnew\s+Function\b/, 'eval / new Function'],
];

const HTML_RULES = [
  [/<script(?![^>]*\bsrc=)[^>]*>/i, 'inline <script>'],
  [/\sstyle\s*=/i, 'atribut style='],
  [/\son[a-z]+\s*=/i, 'atribut on…='],
  [/<style\b/i, 'inline <style>'],
  [/(src|href)\s*=\s*["']?(https?:)?\/\//i, 'odkaz na cizí zdroj (CDN)'],
];

/**
 * LINE_MORE (kdy app.js vykreslí ⋯) se musí shodovat s media query, ve kterém app.css ⋯ ukáže a drží pro něj místo.
 * @param {string} js obsah src/app.js @param {string} css obsah app.css
 * @returns {{ file: string, line: number, rule: string }[]}
 */
function lineMoreQuery(js, css) {
  const m = js.match(/const LINE_MORE = '([^']*)';/);
  if (!m) return [{ file: 'src/app.js', line: 1, rule: 'LINE_MORE nenalezena' }];
  const lines = css.split('\n');
  let media = null;
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].match(/^@media (.*?)\s*\{\s*$/);
    if (head) media = head[1];
    else if (/^\}/.test(lines[i])) media = null;
    else if (media !== null && /^\s+\.line \.more\s*\{/.test(lines[i])) {
      return media === m[1] ? [] : [{ file: 'app.css', line: i + 1, rule: `media query „${media}“ ≠ LINE_MORE „${m[1]}“ v src/app.js` }];
    }
  }
  return [{ file: 'app.css', line: 1, rule: 'pravidlo .line .more v @media pro LINE_MORE nenalezeno' }];
}

/**
 * Odchod od otevřené písně (store.detach) jen přes leaveSong v src/app.js: při plném úložišti by
 * jinak rozepsaný text zmizel (detach nepovedený zápis zahodí). Výjimky s vlastní pojistkou:
 * goneElsewhere (smazaná píseň, kopii si hlídá sama) a persistLater (úhozy během už povoleného
 * odchodu, `leaving`).
 */
const DETACH_IN = ['leaveSong', 'goneElsewhere', 'persistLater'];

/**
 * Každé volání store.detach() v src/app.js musí být uvnitř funkce z DETACH_IN (nejbližší
 * obklopující deklarace `function jméno(` s menším odsazením).
 * @param {string} js obsah src/app.js
 * @returns {{ file: string, line: number, rule: string }[]}
 */
function detachOnlyIn(js) {
  const lines = js.split('\n');
  /** @type {{ file: string, line: number, rule: string }[]} */
  const out = [];
  lines.forEach((text, i) => {
    const code = text.replace(/\/\/.*$/, '');
    if (/^\s*(\*|\/\*)/.test(code) || !/\bstore\s*\.\s*detach\s*\(/.test(code)) return;
    const indent = text.search(/\S/);
    let fn = null;
    for (let j = i - 1; j >= 0; j--) {
      const m = lines[j].match(/^(\s*)(?:async\s+)?function\s+(\w+)\s*\(/);
      if (m && m[1].length < indent) {
        fn = m[2];
        break;
      }
    }
    if (!fn || !DETACH_IN.includes(fn)) out.push({ file: 'src/app.js', line: i + 1, rule: `store.detach() mimo leaveSong (v ${fn || 'kódu mimo funkci'}): odchod od písně jen přes leaveSong, jinak se při plném úložišti ztratí rozepsaný text` });
  });
  return out;
}

/** @returns {{ file: string, line: number, rule: string }[]} */
function check() {
  const problems = [];
  const scan = (file, rules, stripComments) => {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((text, i) => {
      const code = stripComments ? text.replace(/\/\/.*$/, '') : text;
      for (const [re, rule] of rules) {
        if (re.test(code)) problems.push({ file: path.relative(root, file), line: i + 1, rule });
      }
    });
  };
  const src = path.join(root, 'src');
  for (const f of fs.readdirSync(src).filter((f) => f.endsWith('.js'))) {
    scan(path.join(src, f), JS_RULES, true);
    // I v komentářích: token ani síť nemají v cizím souboru co dělat.
    scan(path.join(src, f), ONLY_IN.filter((r) => !r[2].includes(f)).map((r) => [r[0], r[1]]), false);
  }
  const mcp = path.join(root, 'mcp');
  for (const f of fs.readdirSync(mcp).filter((f) => f.endsWith('.js'))) scan(path.join(mcp, f), MCP_RULES, true);
  scan(path.join(root, 'index.html'), HTML_RULES, false);
  scan(path.join(root, 'config.js'), JS_RULES, true);
  for (const f of fs.readdirSync(path.join(root, 'server')).filter((f) => /\.m?js$/.test(f))) scan(path.join(root, 'server', f), SERVER_RULES, true);
  /** @param {string} dir */
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.m?js$/.test(e.name)) scan(p, SERVER_RULES, true);
    }
  };
  walk(path.join(root, 'functions'));
  problems.push(...detachOnlyIn(fs.readFileSync(path.join(src, 'app.js'), 'utf8')));
  problems.push(...lineMoreQuery(fs.readFileSync(path.join(src, 'app.js'), 'utf8'), fs.readFileSync(path.join(root, 'app.css'), 'utf8')));
  return problems;
}

if (require.main === module) {
  const problems = check();
  for (const p of problems) console.error(`${p.file}:${p.line}: ${/^(media|LINE_MORE|pravidlo|store\.detach)/.test(p.rule) ? '' : 'zakázané '}${p.rule}`);
  if (problems.length) process.exit(1);
  console.log('lint: zakázaná API nenalezena (src/*.js, mcp/*.js, index.html, config.js, server/, functions/)');
}

module.exports = { check, lineMoreQuery, detachOnlyIn, DETACH_IN, JS_RULES, HTML_RULES, MCP_RULES, SERVER_RULES, ONLY_IN };
