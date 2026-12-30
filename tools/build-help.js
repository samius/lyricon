// Nápovědy v aplikaci mají každá jediný zdroj textu v docs/:
// - „Důraz a slabiky“ docs/duraz-a-slabiky.md → src/help-stress.js (LC.helpStress) a blok v README.md mezi
//   značkami <!-- napoveda:duraz --> a <!-- /napoveda:duraz --> (nadpisy o dvě úrovně níž),
// - „Akordy“ docs/akordy.md → src/help-chords.js (LC.helpChords); README má vlastní oddíl Akordy,
// - „Knihovna kapely“ docs/knihovna-kapely.md → src/help-band.js (LC.helpBand).
//   node tools/build-help.js     přepíše vygenerované soubory (npm run help)
// test/help-stress.test.js, test/help-chords.test.js a test/help-band.test.js hlídají, že odpovídají zdrojům.
//
// Povolená syntaxe zdroje: # nadpis (v aplikaci se neukazuje – je v hlavičce panelu), ## nadpis, odstavce,
// odrážky „- “, tabulky o 2 nebo 3 sloupcích (všechny řádky stejně), **tučně**, *kurzíva*, <ins>podtržení</ins>, escape \X.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const SOURCE = path.join(root, 'docs', 'duraz-a-slabiky.md');
const JS = path.join(root, 'src', 'help-stress.js');
const CHORDS_SOURCE = path.join(root, 'docs', 'akordy.md');
const CHORDS_JS = path.join(root, 'src', 'help-chords.js');
const BAND_SOURCE = path.join(root, 'docs', 'knihovna-kapely.md');
const BAND_JS = path.join(root, 'src', 'help-band.js');
const README = path.join(root, 'README.md');
const BEGIN = '<!-- napoveda:duraz -->';
const END = '<!-- /napoveda:duraz -->';

/**
 * Úseky textu: [text, značky], značky = b (tučně), i (kurzíva), u (podtržení = důraz).
 * @param {string} s
 * @returns {[string, string][]}
 */
function inline(s) {
  /** @type {[string, string][]} */
  const out = [];
  const on = { b: false, i: false, u: false };
  let buf = '';
  const flush = () => {
    if (!buf) return;
    const f = (on.b ? 'b' : '') + (on.i ? 'i' : '') + (on.u ? 'u' : '');
    const last = out[out.length - 1];
    if (last && last[1] === f) last[0] += buf;
    else out.push([buf, f]);
    buf = '';
  };
  for (let k = 0; k < s.length; ) {
    if (s[k] === '\\' && k + 1 < s.length && /[\\*+_<>|`]/.test(s[k + 1])) {
      buf += s[k + 1];
      k += 2;
    } else if (s.startsWith('**', k)) {
      flush();
      on.b = !on.b;
      k += 2;
    } else if (s[k] === '*') {
      flush();
      on.i = !on.i;
      k += 1;
    } else if (s.startsWith('<ins>', k) || s.startsWith('</ins>', k)) {
      flush();
      on.u = s[k + 1] !== '/';
      k += s[k + 1] === '/' ? 6 : 5;
    } else {
      buf += s[k];
      k += 1;
    }
  }
  flush();
  if (on.b || on.i || on.u) throw new Error('nápověda: neuzavřené zvýraznění v „' + s + '“');
  return out;
}

/** @param {string} row */
const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/**
 * Bloky nápovědy ze zdroje.
 * @param {string} md
 */
function parse(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  /** @type {any[]} */
  const blocks = [];
  for (let k = 0; k < lines.length; ) {
    const l = lines[k];
    if (!l.trim()) {
      k++;
    } else if (l.startsWith('# ')) {
      title = l.slice(2).trim();
      k++;
    } else if (l.startsWith('## ')) {
      blocks.push({ h: l.slice(3).trim() });
      k++;
    } else if (l.startsWith('- ')) {
      const items = [];
      while (k < lines.length && lines[k].startsWith('- ')) items.push(inline(lines[k++].slice(2).trim()));
      blocks.push({ ul: items });
    } else if (l.startsWith('|')) {
      const head = cells(l);
      if (!/^\|?\s*-{3,}/.test(lines[k + 1] || '')) throw new Error('nápověda: tabulka bez oddělovače záhlaví');
      k += 2;
      const rows = [];
      while (k < lines.length && lines[k].startsWith('|')) rows.push(cells(lines[k++]).map(inline));
      if (head.length < 2 || head.length > 3 || rows.some((r) => r.length !== head.length)) throw new Error('nápověda: tabulka musí mít 2 nebo 3 sloupce, každý řádek stejně');
      blocks.push({ table: { head, rows } });
    } else {
      const par = [];
      while (k < lines.length && lines[k].trim() && !/^(#|- |\|)/.test(lines[k])) par.push(lines[k++].trim());
      blocks.push({ p: inline(par.join(' ')) });
    }
  }
  return { title, blocks };
}

/**
 * Obsah vygenerovaného souboru nápovědy.
 * @param {string} md @param {{ src: string, out: string, name: string, title: string }} t
 */
function jsFile(md, t) {
  const { title, blocks } = parse(md);
  const body = blocks.map((b) => '    ' + JSON.stringify(b) + ',').join('\n');
  return `// @ts-check
// VYGENEROVÁNO z ${t.src} (npm run help, tools/build-help.js) – ručně neupravovat.
// Nápověda „${t.title}“ pro panel v aplikaci: bloky { h } nadpis, { p } odstavec, { ul } odrážky,
// { table: { head, rows } }; text = úseky [text, značky], značky b tučně, i kurzíva, u podtržení (důraz).
(function (LC) {
  'use strict';
  /** @type {{ TITLE: string, BLOCKS: any[] }} */
  const api = {
    TITLE: ${JSON.stringify(title)},
    BLOCKS: [
${body}
    ],
  };
  LC.${t.name} = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
`;
}

const STRESS = { src: 'docs/duraz-a-slabiky.md', out: 'src/help-stress.js', name: 'helpStress', title: 'Důraz a slabiky' };
const CHORDS = { src: 'docs/akordy.md', out: 'src/help-chords.js', name: 'helpChords', title: 'Akordy' };
const BAND = { src: 'docs/knihovna-kapely.md', out: 'src/help-band.js', name: 'helpBand', title: 'Knihovna kapely' };

/** Blok pro README: zdroj s nadpisy o dvě úrovně níž (README má vlastní # a ##). @param {string} md */
function readmeBlock(md) {
  const text = md.replace(/\r\n?/g, '\n').trim().split('\n').map((l) => (/^#{1,4} /.test(l) ? '##' + l : l)).join('\n');
  return BEGIN + '\n' + text + '\n' + END;
}

/** README s aktuálním blokem nápovědy. @param {string} readme @param {string} md */
function withReadme(readme, md) {
  const a = readme.indexOf(BEGIN);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error('README.md: chybí značky ' + BEGIN + ' … ' + END);
  return readme.slice(0, a) + readmeBlock(md) + readme.slice(b + END.length);
}

/** Vygenerované obsahy souborů z aktuálních zdrojů. */
function generate() {
  const md = fs.readFileSync(SOURCE, 'utf8');
  return {
    js: jsFile(md, STRESS),
    readme: withReadme(fs.readFileSync(README, 'utf8'), md),
    chords: jsFile(fs.readFileSync(CHORDS_SOURCE, 'utf8'), CHORDS),
    band: jsFile(fs.readFileSync(BAND_SOURCE, 'utf8'), BAND),
  };
}

if (require.main === module) {
  const out = generate();
  fs.writeFileSync(JS, out.js);
  fs.writeFileSync(README, out.readme);
  fs.writeFileSync(CHORDS_JS, out.chords);
  fs.writeFileSync(BAND_JS, out.band);
  console.log('src/help-stress.js a blok nápovědy v README.md vygenerovány z docs/duraz-a-slabiky.md, src/help-chords.js z docs/akordy.md, src/help-band.js z docs/knihovna-kapely.md');
}

module.exports = { parse, inline, generate, SOURCE, JS, README, CHORDS_SOURCE, CHORDS_JS, BAND_SOURCE, BAND_JS };
