// @ts-check
// Kodek odkazu (plán kap. 3.1, 3.3):
//   #lc1.z.<Base64URL(gzip(UTF-8(kanonický JSON)))>
//   #lc1.j.<Base64URL(UTF-8(kanonický JSON))>      ← když chybí CompressionStream
// Dekódování je nedůvěryhodný vstup: kontroly v pořadí příznak → délka → Base64URL →
// rozbalení s limitem → UTF-8 → JSON → migrace → validace.
(function (LC) {
  'use strict';
  const U = LC.util;
  const L = U.LIMITS;

  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const B64_INDEX = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) B64_INDEX[B64.charCodeAt(i)] = i;

  /** Base64URL bez `=`. @param {Uint8Array} bytes */
  function toBase64Url(bytes) {
    let out = '';
    const parts = [];
    let i = 0;
    for (; i + 2 < bytes.length; i += 3) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
      if (out.length > 8192) {
        parts.push(out);
        out = '';
      }
    }
    const rest = bytes.length - i;
    if (rest === 1) {
      const n = bytes[i] << 16;
      out += B64[n >> 18] + B64[(n >> 12) & 63];
    } else if (rest === 2) {
      const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63];
    }
    parts.push(out);
    return parts.join('');
  }

  /** Přísné dekódování Base64URL (bez paddingu, jen povolené znaky). @param {string} s */
  function fromBase64Url(s) {
    if (s.length % 4 === 1) throw new U.LcError('corrupt', 'neplatná délka Base64URL');
    const out = new Uint8Array(Math.floor((s.length * 3) / 4));
    let o = 0;
    let acc = 0;
    let bits = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      const v = c < 128 ? B64_INDEX[c] : -1;
      if (v < 0) throw new U.LcError('corrupt', 'neplatný znak v odkazu');
      acc = (acc << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = (acc >> bits) & 255;
      }
    }
    return out.subarray(0, o);
  }

  function canCompress() {
    return typeof CompressionStream === 'function';
  }
  function canDecompress() {
    return typeof DecompressionStream === 'function';
  }

  /** @param {Uint8Array} bytes */
  async function gzip(bytes) {
    const stream = new Blob([/** @type {BlobPart} */ (/** @type {unknown} */ (bytes))]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /**
   * Rozbalí gzip proudově a přeruší čtení nad `max` bajtů (ochrana proti gzip bombě).
   * @param {Uint8Array} bytes @param {number} max
   */
  async function gunzipLimited(bytes, max) {
    const stream = new Blob([/** @type {BlobPart} */ (/** @type {unknown} */ (bytes))]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader();
    /** @type {Uint8Array[]} */
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) {
          reader.cancel().catch(() => {});
          throw new U.LcError('too-large', 'obsah po rozbalení je příliš velký');
        }
        chunks.push(value);
      }
    } catch (e) {
      if (e instanceof U.LcError) throw e;
      throw new U.LcError('corrupt', 'odkaz je poškozený nebo zkrácený');
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }

  /**
   * Zakóduje píseň do fragmentu (bez `#`).
   * @param {Song} song
   * @param {{ mode?: 'z' | 'j' }} [opts] výchozí: z, když je CompressionStream
   * @returns {Promise<string>}
   */
  async function encode(song, opts = {}) {
    const mode = opts.mode || (canCompress() ? 'z' : 'j');
    const bytes = new TextEncoder().encode(LC.canon.stringify(song));
    const body = mode === 'z' ? await gzip(bytes) : bytes;
    return 'lc' + U.FORMAT_VERSION + '.' + mode + '.' + toBase64Url(body);
  }

  /**
   * Synchronní zakódování jako lc1.j (bez komprese) – pro zápis při odchodu ze stránky,
   * kdy by async gzip nedoběhl.
   * @param {Song} song
   */
  function encodeSync(song) {
    const bytes = new TextEncoder().encode(LC.canon.stringify(song));
    return 'lc' + U.FORMAT_VERSION + '.j.' + toBase64Url(bytes);
  }

  /**
   * Fragment z čehokoli, co uživatel vloží: celá URL (i cizí file:// cesta), `#…` nebo jen `lc1…`.
   * @param {string} input
   */
  function extractFragment(input) {
    const s = String(input).trim();
    const hash = s.indexOf('#');
    return hash >= 0 ? s.slice(hash + 1) : s;
  }

  const PREFIX_RE = /^lc(\d{1,4})\.([zj])\./;

  /**
   * Dekóduje odkaz. Selže s LcError (kódy not-lyricon, newer-version, corrupt, too-large, invalid).
   * @param {string} input URL nebo fragment
   * @param {{ steps?: Record<number, (o: any) => any>, current?: number }} [migrateOpts] (pro testy)
   * @returns {Promise<{ song: Song, version: number, warnings: { code: string, count: number }[] }>}
   */
  async function decode(input, migrateOpts) {
    const frag = extractFragment(input);
    const m = PREFIX_RE.exec(frag);
    if (!m) throw new U.LcError('not-lyricon', 'toto není odkaz Lyricon');
    const version = Number(m[1]);
    const current = (migrateOpts && migrateOpts.current) || U.FORMAT_VERSION;
    if (version < 1) throw new U.LcError('not-lyricon', 'neplatná verze');
    if (version > current) throw new U.LcError('newer-version', 'odkaz je z novější verze aplikace');
    if (frag.length > L.fragmentChars) throw new U.LcError('too-large', 'odkaz je příliš dlouhý');
    const body = fromBase64Url(frag.slice(m[0].length));
    let bytes;
    if (m[2] === 'z') {
      if (!canDecompress()) throw new U.LcError('unsupported', 'prohlížeč neumí rozbalit komprimovaný odkaz');
      bytes = await gunzipLimited(body, L.jsonBytes);
    } else {
      if (body.length > L.jsonBytes) throw new U.LcError('too-large', 'obsah je příliš velký');
      bytes = body;
    }
    let obj;
    try {
      obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new U.LcError('corrupt', 'odkaz je poškozený');
    }
    const migrated = LC.migrate.migrate(obj, version, migrateOpts);
    const res = LC.validate.validateSong(migrated);
    return { song: res.song, version, warnings: res.warnings };
  }

  /**
   * Celá URL písně: adresa aplikace (bez fragmentu) + `#` + fragment.
   * @param {string} base např. location.href @param {string} fragment
   */
  function withFragment(base, fragment) {
    const hash = base.indexOf('#');
    return (hash >= 0 ? base.slice(0, hash) : base) + '#' + fragment;
  }

  /**
   * Soubor s celým stavem `.lyricon` (plán kap. 6.3): čitelný JSON
   * `{"format":"lyricon","v":1,"song":{…}}`, píseň ve stejném kanonickém tvaru jako v odkazu.
   * @param {Song} song
   */
  function encodeFile(song) {
    return JSON.stringify({ format: 'lyricon', v: U.FORMAT_VERSION, song: LC.canon.canonical(song) }, null, 1) + '\n';
  }

  /**
   * Přečte soubor `.lyricon` (nedůvěryhodný vstup): stejná migrace a validace jako u odkazu.
   * Kódy chyb: bad-file (není to soubor lyricon), newer-version, too-large, invalid.
   * @param {string} text obsah souboru
   * @param {{ steps?: Record<number, (o: any) => any>, current?: number }} [migrateOpts] (pro testy)
   * @returns {{ song: Song, version: number, warnings: { code: string, count: number }[] }}
   */
  function decodeFile(text, migrateOpts) {
    if (typeof text !== 'string') throw new U.LcError('bad-file', 'soubor není text');
    if (text.length > L.fileBytes) throw new U.LcError('too-large', 'soubor je příliš velký');
    let obj;
    try {
      obj = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    } catch {
      throw new U.LcError('bad-file', 'soubor není JSON');
    }
    if (!U.isObj(obj) || obj.format !== 'lyricon' || !Number.isInteger(obj.v) || obj.v < 1) throw new U.LcError('bad-file', 'tohle není soubor s písní Lyricon');
    const current = (migrateOpts && migrateOpts.current) || U.FORMAT_VERSION;
    if (obj.v > current) throw new U.LcError('newer-version', 'soubor je z novější verze aplikace');
    if (!U.isObj(obj.song)) throw new U.LcError('bad-file', 'v souboru chybí píseň');
    if (new TextEncoder().encode(JSON.stringify(obj.song)).length > L.jsonBytes) throw new U.LcError('too-large', 'píseň v souboru je příliš velká');
    const migrated = LC.migrate.migrate(obj.song, obj.v, migrateOpts);
    const res = LC.validate.validateSong(migrated);
    return { song: res.song, version: obj.v, warnings: res.warnings };
  }

  /** Je odkaz tak dlouhý, že ho sdílení má označit (plán 3.2)? @param {string} url */
  function isLongUrl(url) {
    return url.length > U.LONG_URL;
  }

  const api = { encode, encodeSync, decode, encodeFile, decodeFile, extractFragment, withFragment, isLongUrl, toBase64Url, fromBase64Url, canCompress, canDecompress };
  LC.codec = api;
  if (typeof module === 'object' && module) module.exports = api;
})(/** @type {LCNamespace} */ (globalThis.LC || (globalThis.LC = /** @type {any} */ ({}))));
