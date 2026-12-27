// Zmenšení PNG převodem na paletu (nejvýš 256 barev) bez další závislosti (jen node:zlib; na atlasu není
// pngquant ani ImageMagick). Pro obrázky s málo barvami a plynulými přechody (og-image.png: navy přechod,
// zlaté logo, světlý text) je rozdíl okem nepostřehnutelný a soubor je zlomkem velikosti.
//   node tools/png-palette.js <vstup.png> [výstup.png …]   (bez výstupu přepíše vstup)
// Používá ho i tools/icons.js pro og-image.png.
//
// Postup: median cut nad histogramem barev (váha = počet pixelů) → několik kol k-means → každý pixel na
// nejbližší barvu palety (bez ditheringu, ten by zhoršil kompresi) → PNG s paletou (typ 3), filtry řádků
// vybrané heuristikou nejmenšího součtu, zlib úroveň 9. Průhlednost (RGBA) se zachová přes tRNS.
'use strict';
const fs = require('node:fs');
const zlib = require('node:zlib');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** @param {number} a @param {number} b @param {number} c */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Dekódování 8bitového RGB/RGBA PNG bez prokládání (to, co vyrábí Chromium).
 * @param {Buffer} buf @returns {{ w: number, h: number, rgba: Buffer }}
 */
function decode(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('není PNG');
  let o = 8;
  let w = 0;
  let h = 0;
  let ct = -1;
  /** @type {Buffer[]} */
  const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    const d = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0);
      h = d.readUInt32BE(4);
      ct = d[9];
      if (d[8] !== 8 || (ct !== 2 && ct !== 6) || d[12] !== 0) throw new Error('podporované je jen 8bitové RGB/RGBA bez prokládání');
    } else if (type === 'IDAT') idat.push(d);
    o += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0;
      const b = y ? px[row - stride + x] : 0;
      const c = x >= bpp && y ? px[row - stride + x - bpp] : 0;
      const v = raw[line + x];
      px[row + x] = f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : v + paeth(a, b, c);
    }
  }
  if (bpp === 4) return { w, h, rgba: px };
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
    rgba[j] = px[i];
    rgba[j + 1] = px[i + 1];
    rgba[j + 2] = px[i + 2];
    rgba[j + 3] = 255;
  }
  return { w, h, rgba };
}

/**
 * Paleta nejvýš `max` barev (RGBA) pro dané pixely.
 * @param {Buffer} rgba @param {number} max @returns {number[][]}
 */
function palette(rgba, max) {
  /** @type {Map<number, number>} */
  const hist = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const k = ((rgba[i] << 24) | (rgba[i + 1] << 16) | (rgba[i + 2] << 8) | rgba[i + 3]) >>> 0;
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  /** @type {number[][]} [r, g, b, a, počet] */
  const colors = [...hist].map(([k, n]) => [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255, n]);
  if (colors.length <= max) return colors.map((c) => c.slice(0, 4));
  // median cut: vždy rozdělit krabici s největším (rozsah × počet pixelů) v nejdelší ose
  /** @param {number[][]} cs */
  const box = (cs) => {
    let best = 0;
    let axis = 0;
    let n = 0;
    for (const c of cs) n += c[4];
    for (let ch = 0; ch < 4; ch++) {
      let lo = 255;
      let hi = 0;
      for (const c of cs) {
        if (c[ch] < lo) lo = c[ch];
        if (c[ch] > hi) hi = c[ch];
      }
      if (hi - lo > best) {
        best = hi - lo;
        axis = ch;
      }
    }
    return { cs, axis, score: best * Math.sqrt(n), range: best };
  };
  const boxes = [box(colors)];
  while (boxes.length < max) {
    boxes.sort((a, b) => b.score - a.score);
    const b = boxes[0];
    if (b.range === 0) break;
    b.cs.sort((x, y) => x[b.axis] - y[b.axis]);
    let total = 0;
    for (const c of b.cs) total += c[4];
    let acc = 0;
    let cut = 1;
    for (; cut < b.cs.length - 1; cut++) {
      acc += b.cs[cut - 1][4];
      if (acc >= total / 2) break;
    }
    boxes.splice(0, 1, box(b.cs.slice(0, cut)), box(b.cs.slice(cut)));
  }
  /** @param {number[][]} cs */
  const mean = (cs) => {
    const s = [0, 0, 0, 0];
    let n = 0;
    for (const c of cs) {
      for (let ch = 0; ch < 4; ch++) s[ch] += c[ch] * c[4];
      n += c[4];
    }
    return s.map((v) => v / n);
  };
  let pal = boxes.map((b) => mean(b.cs));
  // k-means nad histogramem (barvy, ne pixely – rychlé i pro tisíce barev)
  for (let it = 0; it < 8; it++) {
    const sums = pal.map(() => [0, 0, 0, 0, 0]);
    for (const c of colors) {
      const s = sums[nearest(pal, c)];
      for (let ch = 0; ch < 4; ch++) s[ch] += c[ch] * c[4];
      s[4] += c[4];
    }
    pal = pal.map((p, i) => (sums[i][4] ? sums[i].slice(0, 4).map((v) => v / sums[i][4]) : p));
  }
  return pal.map((p) => p.map((v) => Math.round(v)));
}

/** @param {number[][]} pal @param {ArrayLike<number>} c */
function nearest(pal, c) {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < pal.length; i++) {
    const p = pal[i];
    const dr = p[0] - c[0];
    const dg = p[1] - c[1];
    const db = p[2] - c[2];
    const da = p[3] - c[3];
    const d = 2 * dr * dr + 4 * dg * dg + db * db + 3 * da * da;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** @param {string} type @param {Buffer} data */
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * PNG → PNG s paletou. Vrací původní buffer, když by paletová verze nebyla menší.
 * @param {Buffer} buf @param {{ colors?: number }} [opts] @returns {Buffer}
 */
function toPalette(buf, opts = {}) {
  const { w, h, rgba } = decode(buf);
  const pal = palette(rgba, opts.colors || 256);
  /** @type {Map<number, number>} */
  const cache = new Map();
  const idx = Buffer.alloc(w * h);
  for (let i = 0, j = 0; j < idx.length; i += 4, j++) {
    const k = ((rgba[i] << 24) | (rgba[i + 1] << 16) | (rgba[i + 2] << 8) | rgba[i + 3]) >>> 0;
    let v = cache.get(k);
    if (v === undefined) {
      v = nearest(pal, rgba.subarray(i, i + 4));
      cache.set(k, v);
    }
    idx[j] = v;
  }
  // filtr řádku: 0 (žádný) nebo 1 (sub) podle menšího součtu (u palety je víc zbytečné)
  const raw = Buffer.alloc(h * (w + 1));
  for (let y = 0; y < h; y++) {
    const row = idx.subarray(y * w, (y + 1) * w);
    let s0 = 0;
    let s1 = 0;
    for (let x = 0; x < w; x++) {
      s0 += row[x] < 128 ? row[x] : 256 - row[x];
      const d = (row[x] - (x ? row[x - 1] : 0)) & 255;
      s1 += d < 128 ? d : 256 - d;
    }
    const o = y * (w + 1);
    raw[o] = s1 < s0 ? 1 : 0;
    for (let x = 0; x < w; x++) raw[o + 1 + x] = raw[o] ? (row[x] - (x ? row[x - 1] : 0)) & 255 : row[x];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  const plte = Buffer.from(pal.flatMap((p) => p.slice(0, 3)));
  const opaque = pal.every((p) => p[3] === 255);
  const out = Buffer.concat([
    SIG,
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    ...(opaque ? [] : [chunk('tRNS', Buffer.from(pal.map((p) => p[3])))]),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9, memLevel: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return out.length < buf.length ? out : buf;
}

module.exports = { toPalette, decode };

if (require.main === module) {
  const [input, ...outputs] = process.argv.slice(2);
  if (!input) {
    console.error('použití: node tools/png-palette.js <vstup.png> [výstup.png …]');
    process.exit(2);
  }
  const before = fs.readFileSync(input);
  const after = toPalette(before);
  for (const p of outputs.length ? outputs : [input]) {
    fs.writeFileSync(p, after);
    console.log(`${p}: ${before.length} B → ${after.length} B`);
  }
}
