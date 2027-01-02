// Načte moduly src/ ve stejném pořadí jako index.html a vrátí jmenný prostor LC.
'use strict';
const ORDER = ['util', 'syllables', 'stress', 'help-stress', 'help-chords', 'help-band', 'chords', 'chordui', 'tags', 'tagui', 'model', 'paste', 'canon', 'ops', 'history', 'migrate', 'validate', 'codec', 'importer', 'merge', 'store', 'text', 'songbook', 'backup', 'persist', 'qr', 'demo', 'sync', 'auth', 'gh', 'gauth', 'gdrive', 'libs', 'moveui', 'actions', 'webmcp', 'aiconnect', 'theme'];
for (const name of ORDER) require('../src/' + name + '.js');
module.exports = globalThis.LC;
module.exports.ORDER = ORDER;
