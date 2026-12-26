'use strict';
// Falešný poskytovatel úložiště pro testy synchronizace (tech v1.1 kap. 8.1): repo v paměti,
// rev = sha blobu jako u gitu (stejný obsah = stejný rev), výpis „beze změny“ jako 304 na ETag,
// háčky před operací (cizí zápis mezi výpisem a zápisem, výpadek) a počítadla volání.
// Jedno repo může mít víc pohledů (provider()) = víc zařízení; každý si pamatuje svůj „ETag“.
const crypto = require('node:crypto');
const LC = require('./load.js');

const { SyncError } = LC.sync;

function blobSha(text) {
  return crypto.createHash('sha1').update('blob ' + Buffer.byteLength(text) + '\0' + text).digest('hex');
}

class FakeRepo {
  constructor() {
    /** jméno → { text, rev } */
    this.files = new Map();
    /** rev → text (bloby se nemažou, jako v gitu) */
    this.blobs = new Map();
    /** zvýší se při každé změně (ETag složky) */
    this.version = 0;
    /** commity: { op, name, message } */
    this.log = [];
    /** op → [fn] háčky před operací (jednorázové) */
    this.hooks = new Map();
  }

  /** Zápis mimo synchronizaci (jiné zařízení, ruční úprava na GitHubu). */
  put(name, text, message = 'cizí zápis') {
    const rev = blobSha(text);
    this.blobs.set(rev, text);
    this.files.set(name, { text, rev });
    this.version++;
    this.log.push({ op: 'write', name, message });
    return rev;
  }

  del(name, message = 'cizí smazání') {
    this.files.delete(name);
    this.version++;
    this.log.push({ op: 'remove', name, message });
  }

  /** Jednorázový háček před operací op ('list' | 'read' | 'write' | 'remove'); fn(name) může vyhodit. */
  before(op, fn) {
    if (!this.hooks.has(op)) this.hooks.set(op, []);
    this.hooks.get(op).push(fn);
  }

  async gate(op, name) {
    const list = this.hooks.get(op);
    if (list && list.length) await list.shift()(name);
  }

  /** Text souboru, nebo undefined. */
  text(name) {
    const f = this.files.get(name);
    return f && f.text;
  }

  /** Pohled jednoho zařízení. */
  provider(opts = {}) {
    const repo = this;
    let seen = -1;
    const calls = { list: 0, read: 0, write: 0, remove: 0, unchanged: 0 };
    let id = opts.id || 'repo-1';
    /** Zpoždění před každou operací (prokládání dvou průchodů v testech souběhu). */
    const delay = opts.delay || (async () => {});
    return {
      kind: 'fake',
      calls,
      setId(v) {
        id = v;
        seen = -1;
      },
      id: () => id,
      async check() {},
      async list(o = {}) {
        calls.list++;
        await delay();
        await repo.gate('list');
        if (!o.fresh && seen === repo.version) {
          calls.unchanged++;
          return { changed: false };
        }
        seen = repo.version;
        return { changed: true, files: [...repo.files].map(([name, f]) => ({ name, rev: f.rev, size: f.text.length })) };
      },
      async read(name, rev) {
        calls.read++;
        await delay();
        await repo.gate('read', name);
        if (!repo.blobs.has(rev)) throw new SyncError('gh-not-found', { status: 404 });
        return repo.blobs.get(rev);
      },
      async write(name, text, baseRev, message) {
        calls.write++;
        await delay();
        await repo.gate('write', name);
        const cur = repo.files.get(name);
        if (baseRev === null ? cur : !cur || cur.rev !== baseRev) throw new SyncError('conflict', { status: 409 });
        return { rev: repo.put(name, text, message) };
      },
      async remove(name, baseRev, message) {
        calls.remove++;
        await delay();
        await repo.gate('remove', name);
        const cur = repo.files.get(name);
        if (!cur) return;
        if (cur.rev !== baseRev) throw new SyncError('conflict', { status: 409 });
        repo.del(name, message);
      },
    };
  }
}

module.exports = { FakeRepo, blobSha };
