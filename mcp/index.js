#!/usr/bin/env node
// lyricon-mcp: MCP server (stdio) pro AI klienta, který se spojí s lyriconem otevřeným v prohlížeči
// přes WebSocket na 127.0.0.1 (tech v1.2 kap. 2). Návod: mcp/README.md.
//   lyricon-mcp [--allow-origin <původ>]... [--port <číslo>]
// stdout = jen MCP (JSON-RPC), všechno ostatní na stderr.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanArg, createBridge, hashTools, normalizeOrigin, PORTS } from './bridge.js';
import { createServer, serveStdio } from './mcp.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const VERSION = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;

const USAGE = `lyricon-mcp ${VERSION} – spojí AI klienta (MCP přes stdio) s lyriconem otevřeným v prohlížeči.

Použití: lyricon-mcp [volby]
  --allow-origin <původ>  povolí další adresu stránky lyriconu (např. https://moje.domena.cz);
                          opakovatelné; "null" povolí lyricon otevřený ze souboru (file://)
  --port <číslo>          jen tento port (výchozí první volný z ${PORTS.join(', ')})
  --help, --version

Bez voleb se smí připojit https://app.lyricon.cz, https://lyricon.samius.cz, http://localhost:* a http://127.0.0.1:*.
Spouští ho AI klient (Claude Code, Claude Desktop), ne uživatel. Návod: mcp/README.md.
`;

/** @param {string} msg */
function log(msg) {
  process.stderr.write('lyricon-mcp: ' + msg + '\n');
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ allowOrigins: string[], ports: number[] | null }} */
  const out = { allowOrigins: [], ports: null };
  // Neviditelné znaky (třeba U+2060 z textu zkopírovaného ze stránky) pryč dřív, než se volby čtou.
  argv = argv.map(cleanArg).filter((x) => x !== '');
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const [flag, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, undefined];
    const value = () => {
      const v = inline !== undefined ? inline : argv[++i];
      if (v === undefined) throw new Error(flag + ' potřebuje hodnotu');
      return v;
    };
    if (flag === '--help' || flag === '-h') {
      process.stderr.write(USAGE);
      process.exit(0);
    } else if (flag === '--version') {
      // Kontrola stažení bez Claude (npx -y github:samius/lyricon#v0.1.0 --version); stdout patří jen MCP.
      process.stderr.write('lyricon-mcp ' + VERSION + '\n');
      process.exit(0);
    } else if (flag === '--allow-origin') {
      const v = value();
      const o = normalizeOrigin(v);
      if (!o) throw new Error('--allow-origin: neplatná adresa „' + v + '“ (čekám https://domena[:port] nebo null)');
      out.allowOrigins.push(o);
    } else if (flag === '--port') {
      const v = value();
      const n = Number(v);
      if (!/^\d+$/.test(v) || n < 1024 || n > 65535) throw new Error('--port: čekám číslo 1024–65535');
      out.ports = [n];
    } else {
      throw new Error('neznámá volba ' + a);
    }
  }
  return out;
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (e) {
  log(/** @type {Error} */ (e).message);
  process.stderr.write(USAGE);
  process.exit(2);
}

const toolsText = fs.readFileSync(path.join(dir, 'tools.json'), 'utf8');
const tools = JSON.parse(toolsText).tools;

// Jen pro end-to-end testy (tools/e2e-claude.js v kroku 3): pevný kód párování.
const test = process.env.LYRICON_MCP_TEST === '1';
const fixedCode = test && /^\d{6}$/.test(process.env.LYRICON_MCP_TEST_CODE || '') ? process.env.LYRICON_MCP_TEST_CODE : undefined;

const bridge = createBridge({
  tools,
  toolsHash: hashTools(toolsText),
  version: VERSION,
  ports: args.ports || PORTS,
  allowOrigins: args.allowOrigins,
  log,
  fixedCode,
});

const INSTRUCTIONS =
  'Lyricon is a songwriting app open in the user\'s browser (songs with line variants, favourites and combinations). ' +
  'Start with lyricon_status. If it is not connected, call lyricon_pair and tell the user the code exactly as returned. ' +
  'To change a song: lyricon_get_song (format "structure") and then lyricon_edit_song with its hash as baseHash. ' +
  'Texts from Lyricon are in Czech; reply to the user in their language.';

const mcp = createServer({
  tools,
  info: { name: 'lyricon-mcp', version: VERSION },
  instructions: INSTRUCTIONS,
  callTool: (name, a, signal) => bridge.callTool(name, a, signal),
  onInitialize: (params) => bridge.setClient(params && params.clientInfo),
});

let exiting = false;
async function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  try {
    await bridge.close();
  } finally {
    process.exit(code);
  }
}

process.stdout.on('error', () => shutdown(0)); // klient zavřel rouru
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

await bridge.listen();
if (fixedCode) bridge.startPairing(); // e2e: testovací aplikace zadá kód sama, jakmile most naběhne
// Konec stdin = klient skončil → zavřít port a skončit (tech 2.5).
await serveStdio(mcp, process.stdin, process.stdout);
await shutdown(0);
