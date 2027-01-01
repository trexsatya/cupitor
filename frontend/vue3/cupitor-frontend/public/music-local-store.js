// public/music-local-store.js
// Thin promisified IndexedDB wrapper for the Music Manager's offline-first cache.
// Two object stores keyed `${system}:${id}`:
//   entries  { _key, system, id, entry, synced }
//   details  { _key, system, id, detail }
// `synced` is false when written during a Rebuild; flipped true only after the
// push carrying this content succeeds. The `system` index isolates western/sargam.

const DB_NAME = 'cupitor-music';
const DB_VERSION = 4;

const keyOf = (system, id) => `${system}:${id}`;

// Reject with a real Error: an aborted tx can have a null `.error`, and callers
// consume failures as `e.message`, which would otherwise throw on null.
function reqDone(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export function createMusicStore({ indexedDB } = {}) {
  const idb = indexedDB || (typeof globalThis !== 'undefined' ? globalThis.indexedDB : undefined);
  if (!idb) throw new Error('IndexedDB is not available');
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of ['entries', 'details']) {
          if (!db.objectStoreNames.contains(name)) {
            const s = db.createObjectStore(name, { keyPath: '_key' });
            s.createIndex('system', 'system', { unique: false });
          }
        }
        // v2: per-system vocabulary snapshot, keyed by system (one row per system).
        if (!db.objectStoreNames.contains('vocab')) {
          db.createObjectStore('vocab', { keyPath: 'system' });
        }
        // v3: per-system pattern-tag registry snapshot (the global tag list), keyed by system.
        if (!db.objectStoreNames.contains('tags')) {
          db.createObjectStore('tags', { keyPath: 'system' });
        }
        // v4: per-system weekly practice log — one row per system holding { entries, fields }.
        // Local-only: never pushed to the shared library. `fields` is the global custom-field-name list.
        if (!db.objectStoreNames.contains('practice')) {
          db.createObjectStore('practice', { keyPath: 'system' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function getAllBySystem(storeName, system) {
    const db = await open();
    const tx = db.transaction(storeName, 'readonly');
    return reqDone(tx.objectStore(storeName).index('system').getAll(system));
  }

  return {
    async putPieces(system, items) {
      const db = await open();
      const tx = db.transaction(['entries', 'details'], 'readwrite');
      const entries = tx.objectStore('entries');
      const details = tx.objectStore('details');
      for (const { entry, detail } of items) {
        const _key = keyOf(system, entry.id);
        if (detail != null) details.put({ _key, system, id: entry.id, detail });
        else {
          // An edit of the ENTRY alone (tags, a folder, a practice note). The detail held here stays only when
          // it is this device's own latest: not pushed yet, or pushed while the site still lags. A copy kept
          // from an edit published earlier may be older than what another device published since, and the
          // piece is "unpushed" now, so it would be opened in place of the published one and pushed over it.
          const prev = await reqDone(entries.get(_key));
          const own = !!prev && (prev.synced === false || !!(prev.awaiting && 'detailWas' in prev.awaiting));
          if (!own) details.delete(_key);
        }
        entries.put({ _key, system, id: entry.id, entry, synced: false });
      }
      await txDone(tx);
    },

    async getEntries(system) {
      const rows = await getAllBySystem('entries', system);
      return rows.map(r => ({ entry: r.entry, synced: r.synced, ...(r.awaiting ? { awaiting: r.awaiting } : {}) }));
    },

    // What the published site served for a pushed piece just before the push ({ entryWas, detailWas }
    // fingerprints), or null. Held until the site is seen to serve something else.
    async getAwaiting(system, id) {
      const db = await open();
      const row = await reqDone(db.transaction('entries', 'readonly').objectStore('entries').get(keyOf(system, id)));
      return (row && row.synced && row.awaiting) || null;
    },

    // The site no longer serves the old `part` ('entryWas' | 'detailWas') of these pieces: forget it.
    async settleAwaiting(system, ids, part) {
      const idSet = new Set(ids);
      const rows = (await getAllBySystem('entries', system)).filter(r => idSet.has(r.id) && r.awaiting && part in r.awaiting);
      if (!rows.length) return;
      const db = await open();
      const tx = db.transaction('entries', 'readwrite');
      for (const row of rows) {
        delete row.awaiting[part];
        if (!Object.keys(row.awaiting).length) delete row.awaiting;
        tx.objectStore('entries').put(row);
      }
      await txDone(tx);
    },

    // The copy of a piece held here, with what is known about it: { detail, unpushed, awaiting } or null.
    // Held does not mean current: only an unpushed copy, or a pushed one the site still lags behind
    // (awaiting.detailWas), is this device's own latest. latestDetail() in music-index.js decides.
    async getHeld(system, id) {
      const db = await open();
      const tx = db.transaction(['entries', 'details'], 'readonly');
      const [entryRow, detailRow] = await Promise.all([
        reqDone(tx.objectStore('entries').get(keyOf(system, id))),
        reqDone(tx.objectStore('details').get(keyOf(system, id))),
      ]);
      if (!entryRow && !detailRow) return null;
      return { detail: detailRow ? detailRow.detail : null, unpushed: !!entryRow && entryRow.synced === false,
        awaiting: (entryRow && entryRow.synced && entryRow.awaiting) || null };
    },

    // The held copy as it is, current or not. For reading back what was just written.
    async getDetail(system, id) {
      const db = await open();
      const tx = db.transaction('details', 'readonly');
      const row = await reqDone(tx.objectStore('details').get(keyOf(system, id)));
      return row ? row.detail : null;
    },

    // The ids of every piece with a detail held here. A piece that carries motifs was written here when
    // they were made, so this is where a sweep of the library starts without reading every published piece.
    async getHeldIds(system) {
      const rows = await getAllBySystem('details', system);
      return rows.filter(r => r.detail).map(r => r.id);
    },

    // Remove a piece entirely from the local cache (entry + detail). Deleting a missing
    // key is a harmless no-op in IndexedDB.
    async deletePiece(system, id) {
      const db = await open();
      const tx = db.transaction(['entries', 'details'], 'readwrite');
      tx.objectStore('entries').delete(keyOf(system, id));
      tx.objectStore('details').delete(keyOf(system, id));
      await txDone(tx);
    },

    // `awaiting` maps a pushed id to what the site served before the push (see getAwaiting).
    async markSynced(system, ids, awaiting = {}) {
      const idSet = new Set(ids);
      const rows = await getAllBySystem('entries', system);  // readonly tx completes first
      const toUpdate = rows.filter(r => idSet.has(r.id));
      if (!toUpdate.length) return;
      const db = await open();
      const tx = db.transaction('entries', 'readwrite');
      const store = tx.objectStore('entries');
      for (const row of toUpdate) {   // no await between puts
        row.synced = true;
        if (awaiting[row.id]) row.awaiting = awaiting[row.id]; else delete row.awaiting;
        store.put(row);
      }
      await txDone(tx);
    },

    async getUnpushed(system) {
      const [entryRows, detailRows] = await Promise.all([
        getAllBySystem('entries', system),
        getAllBySystem('details', system),
      ]);
      const detailById = new Map(detailRows.map(r => [r.id, r.detail]));
      return entryRows
        .filter(r => r.synced === false)
        .map(r => ({ entry: r.entry, detail: detailById.get(r.id) || null }));
    },

    // Store the full per-system vocab array so captures survive reload even if the push fails.
    async putVocab(system, vocab) {
      const db = await open();
      const tx = db.transaction('vocab', 'readwrite');
      tx.objectStore('vocab').put({ system, vocab: vocab || [] });
      await txDone(tx);
    },

    async getVocab(system) {
      const db = await open();
      const tx = db.transaction('vocab', 'readonly');
      const row = await reqDone(tx.objectStore('vocab').get(system));
      return row ? row.vocab : [];
    },

    async putTags(system, tags) {
      const db = await open();
      const tx = db.transaction('tags', 'readwrite');
      tx.objectStore('tags').put({ system, tags: tags || [] });
      await txDone(tx);
    },

    async getTags(system) {
      const db = await open();
      const tx = db.transaction('tags', 'readonly');
      const row = await reqDone(tx.objectStore('tags').get(system));
      return row ? row.tags : [];
    },

    // Weekly practice log (local-only). Stored as one row per system: { entries, fields }.
    async putPractice(system, { entries, fields } = {}) {
      const db = await open();
      const tx = db.transaction('practice', 'readwrite');
      tx.objectStore('practice').put({ system, entries: entries || [], fields: fields || [] });
      await txDone(tx);
    },

    async getPractice(system) {
      const db = await open();
      const tx = db.transaction('practice', 'readonly');
      const row = await reqDone(tx.objectStore('practice').get(system));
      return { entries: (row && row.entries) || [], fields: (row && row.fields) || [] };
    },
  };
}
