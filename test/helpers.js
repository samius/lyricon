// Pomocné funkce testů: píseň z příkladu ze zadání a krátké volání operací.
'use strict';
const LC = require('./load.js');

const NOW = 1766750000000;

/** Provede operaci s pevným časem. */
function run(song, op) {
  return LC.ops.apply(song, op, { now: NOW });
}

/** Řetěz operací; vrací poslední píseň a všechna vytvořená ID. */
function chain(song, ops) {
  const created = [];
  for (const op of ops) {
    const res = run(song, op);
    song = res.song;
    created.push(res.created);
  }
  return { song, created };
}

/** Prázdná píseň s pevným id a časem. */
function empty(t = 'Zkouška') {
  return LC.model.createSong({ id: 'testsong01', t, now: NOW });
}

/**
 * Píseň z textu (části oddělené prázdným řádkem), každý řádek jedna varianta.
 * Vrací píseň a pole ID řádků v pořadí.
 */
function fromText(text, t = 'Zkouška') {
  const base = empty(t);
  const parts = LC.paste.parseText(text);
  let song = run(base, { type: 'insertParts', index: 0, parts }).song;
  song = run(song, { type: 'deletePart', part: base.p[0].i }).song;
  return { song, lines: LC.model.lineOrder(song) };
}

module.exports = { LC, NOW, run, chain, empty, fromText };
