'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const core = require('../chrome-extension-src/local-library-core.js');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function memoryIndexedDb(initial) {
  const stores = new Map(Object.entries(initial).map(([name, rows]) => [
    name,
    new Map(rows.map((row) => {
      const key = name === 'tombstones' ? row.fingerprint
        : name === 'syncBackups' ? row.backupId
          : name === 'syncMeta' ? row.key
            : row.id || row.localFileId;
      return [key, structuredClone(row)];
    })),
  ]));
  const database = {
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore(name) {
      stores.set(name, new Map());
      return { createIndex() {} };
    },
    transaction(names) {
      names = Array.isArray(names) ? names : [names];
      let pending = 0;
      let scheduled = false;
      const tx = {
        error: null,
        objectStore(name) {
          if (!names.includes(name) || !stores.has(name)) throw new Error(`missing store ${name}`);
          const rows = stores.get(name);
          const request = (operation) => {
            pending += 1;
            const req = {};
            queueMicrotask(() => {
              try {
                req.result = operation();
                req.onsuccess?.();
              } catch (error) {
                tx.error = error;
                req.onerror?.();
                tx.onerror?.();
              } finally {
                pending -= 1;
                scheduleComplete();
              }
            });
            return req;
          };
          return {
            get: (key) => request(() => structuredClone(rows.get(key))),
            getAll: () => request(() => Array.from(rows.values(), (row) => structuredClone(row))),
            put: (value) => request(() => {
              const key = name === 'tombstones' ? value.fingerprint
                : name === 'syncBackups' ? value.backupId
                  : name === 'syncMeta' ? value.key
                    : value.id || value.localFileId;
              rows.set(key, structuredClone(value));
            }),
            delete: (key) => request(() => rows.delete(key)),
          };
        },
      };
      function scheduleComplete() {
        if (scheduled || pending) return;
        scheduled = true;
        queueMicrotask(() => {
          scheduled = false;
          if (!pending && !tx.error) tx.oncomplete?.();
        });
      }
      scheduleComplete();
      return tx;
    },
  };
  return {
    stores,
    indexedDB: {
      open() {
        const request = { result: database };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    },
  };
}

function createHarness(initial) {
  const memory = memoryIndexedDb(initial);
  const document = { documentElement: { dataset: {} }, addEventListener() {} };
  const storage = new Map([['mineradio-local-data-consent-v1', 'accepted-1.2']]);
  const window = {
    MineRadioLocalLibraryCore: core,
    fetch: async () => ({ ok: true }),
    addEventListener() {},
  };
  const context = {
    Array, Blob, File, Map, Promise, Response, Set, TextEncoder, URL, WeakMap,
    chrome: { runtime: { getURL: (value) => value } },
    crypto: globalThis.crypto,
    document,
    indexedDB: memory.indexedDB,
    location: { href: 'chrome-extension://test/app/index.html', origin: 'chrome-extension://test' },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
    MutationObserver: class { observe() {} },
    navigator: { clipboard: { readText: async () => '', writeText: async () => {} } },
    queueMicrotask,
    window,
  };
  window.window = window;
  window.document = document;
  vm.runInNewContext(read('chrome-extension-src/extension-local.js'), context);
  return { api: window.MineradioLocal, desktop: window.desktopWindow, memory };
}

test('deleting B atomically removes durable references and leaves A/C', async () => {
  const fingerprint = await core.stableFingerprint({ name: 'B.mp3', size: 1, lastModified: 2 }, 'B.mp3');
  const tracks = ['a', 'b', 'c'].map((id) => ({
    id,
    name: id.toUpperCase(),
    relativePath: `${id.toUpperCase()}.mp3`,
    size: id === 'b' ? 1 : 2,
    lastModified: id === 'b' ? 2 : 3,
    fingerprint: id === 'b' ? fingerprint : `fp1:${id.repeat(64).slice(0, 64)}`,
    blob: new Blob([id]),
    importedAt: 1,
  }));
  const harness = createHarness({
    tracks,
    playlists: [{ id: 'p', name: 'Mine', trackIds: ['a', 'b', 'c'], createdAt: 1, updatedAt: 1 }],
    captions: [{ localFileId: 'b', lyric: 'caption' }],
    lyrics: [{ localFileId: 'b', lyric: 'cached provider text' }],
    tombstones: [], syncMeta: [], syncBackups: [],
  });

  const result = await harness.api.deleteTrack('local:b');

  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(harness.memory.stores.get('tracks').keys()).sort(), ['a', 'c']);
  assert.deepEqual(harness.memory.stores.get('playlists').get('p').trackIds, ['a', 'c']);
  assert.equal(harness.memory.stores.get('captions').has('b'), false);
  assert.equal(harness.memory.stores.get('lyrics').has('b'), false);
  assert.equal(harness.memory.stores.get('tombstones').get(fingerprint).reason, 'user-delete');
});

test('reconnect-style reads respect tombstones and explicit re-import clears one', async () => {
  const file = new File(['b'], 'B.mp3', { type: 'audio/mpeg', lastModified: 2 });
  const fingerprint = await core.stableFingerprint(file, 'B.mp3');
  const resurrected = { id: 'b', name: 'B', relativePath: 'B.mp3', size: file.size, lastModified: 2, fingerprint, blob: file, importedAt: 1 };
  const harness = createHarness({
    tracks: [resurrected], playlists: [], captions: [], lyrics: [], syncMeta: [], syncBackups: [],
    tombstones: [{ schemaVersion: 1, fingerprint, localFileId: 'b', deletedAt: 10, updatedAt: 10, reason: 'user-delete' }],
  });

  assert.equal((await harness.api.listTracks(false)).count, 0);
  const imported = await harness.desktop.importLocalMusicFiles([file]);
  assert.equal(imported.ok, true);
  assert.deepEqual(Array.from(imported.importedTrackIds), [imported.importedTracks[0].localFileId]);
  assert.equal(harness.memory.stores.get('tombstones').has(fingerprint), false);
  const after = await harness.api.listTracks(false);
  assert.equal(after.count, 1, JSON.stringify({
    trackKeys: Array.from(harness.memory.stores.get('tracks').keys()),
    tombstoneKeys: Array.from(harness.memory.stores.get('tombstones').keys()),
    importedCount: imported.count,
  }));
});
