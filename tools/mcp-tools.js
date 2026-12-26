// Statická kopie definic nástrojů pro most lyricon-mcp (tech v1.2 kap. 1.1): mcp/tools.json se
// generuje z src/actions.js, aby AI viděla nástroje hned po spuštění klienta, i když aplikace
// ještě není otevřená.
//   node tools/mcp-tools.js     přepíše mcp/tools.json (npm run mcp:tools)
// test/actions.test.js hlídá, že soubor odpovídá akcím.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', 'mcp', 'tools.json');

/** Obsah mcp/tools.json. */
function generate() {
  const LC = require('../test/load.js');
  return JSON.stringify({ tools: LC.actions.toolList() }, null, 2) + '\n';
}

if (require.main === module) {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const after = generate();
  fs.writeFileSync(file, after);
  console.log(before === after ? 'mcp/tools.json beze změny' : 'mcp/tools.json přegenerován');
}

module.exports = { generate, file };
