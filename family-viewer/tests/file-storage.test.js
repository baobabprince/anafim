import test from 'node:test';
import assert from 'node:assert/strict';

const LIST_KEY = 'anafim-saved-files-v1';
const SINGLE_KEY = 'anafim-gedcom-v1';
const file = { id: 'family-1', filename: 'family.ged', raw: '0 HEAD\n0 TRLR' };
const other = { id: 'family-2', filename: 'other.ged', raw: '0 HEAD\n0 TRLR' };

async function setup(t) {
  const local = new Map();
  const records = new Map();
  const faults = { open: false, delete: false, localRemove: false };
  const previousLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const previousIDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  t.after(() => {
    for (const [key, previous] of [['localStorage', previousLocal], ['indexedDB', previousIDB]]) {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    }
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => local.get(key) ?? null,
      setItem: (key, value) => local.set(key, value),
      removeItem: key => {
        if (faults.localRemove) throw new Error('localStorage removal blocked');
        local.delete(key);
      },
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open() {
        const request = {};
        queueMicrotask(() => {
          if (faults.open) {
            request.error = new Error('IndexedDB open failed');
            request.onerror();
          } else {
            request.result = {
              transaction() {
                const tx = {
                  objectStore: () => ({
                    getKey: () => {
                      const req = {};
                      queueMicrotask(() => {
                        faults.beforeMigration?.();
                        req.onsuccess();
                        queueMicrotask(() => tx.oncomplete());
                      });
                      return req;
                    },
                    put: record => queueMicrotask(() => {
                      records.set(record.id, structuredClone(record));
                      tx.oncomplete();
                    }),
                    delete: id => queueMicrotask(() => {
                      if (faults.delete) {
                        tx.error = new Error('IndexedDB deletion aborted');
                        tx.onabort();
                      } else {
                        records.delete(id);
                        tx.oncomplete();
                      }
                    }),
                    getAll: () => {
                      const req = { result: [...records.values()] };
                      queueMicrotask(() => req.onsuccess());
                      return req;
                    },
                  }),
                };
                return tx;
              },
            };
            request.onsuccess();
          }
        });
        return request;
      },
    },
  });
  return { local, records, faults, storage: await import(`../src/file-storage.js?${t.name}`) };
}

test('deletion removes both copies and keeps unrelated files through a reload', async t => {
  const { local, records, storage } = await setup(t);
  await storage.saveStoredFile(file);
  local.set(LIST_KEY, JSON.stringify([file, other]));

  assert.deepEqual((await storage.deleteStoredFile(file.id)).map(f => f.id), [other.id]);
  assert.equal(records.has(file.id), false);
  assert.equal(local.has(LIST_KEY), false);
  const reload = await import('../src/file-storage.js?reload');
  assert.deepEqual((await reload.listSavedFiles()).map(f => f.id), [other.id]);
});

test('an aborted IndexedDB deletion rejects and can be retried', async t => {
  const { local, records, faults, storage } = await setup(t);
  await storage.saveStoredFile(file);
  local.set(LIST_KEY, JSON.stringify([file]));
  faults.delete = true;
  await assert.rejects(storage.deleteStoredFile(file.id), /deletion aborted/);
  assert.equal(records.has(file.id), true);
  assert.equal(local.has(LIST_KEY), false);

  faults.delete = false;
  assert.deepEqual(await storage.deleteStoredFile(file.id), []);
});

test('a blocked localStorage removal rejects', async t => {
  const { local, faults, storage } = await setup(t);
  await storage.saveStoredFile(file);
  local.set(LIST_KEY, JSON.stringify([file]));
  faults.localRemove = true;
  await assert.rejects(storage.deleteStoredFile(file.id), /removal blocked/);
});

test('fallback writes are reconciled when IndexedDB recovers', async t => {
  const { local, records, faults, storage } = await setup(t);
  faults.open = true;
  await storage.saveStoredFile(file);
  assert.equal(records.has(file.id), false);
  assert.equal(local.has(LIST_KEY), true);
  assert.equal((await storage.listSavedFiles())[0].id, file.id);

  faults.open = false;
  assert.equal((await storage.listSavedFiles())[0].id, file.id);
  assert.equal(records.has(file.id), true);
  assert.equal(local.has(LIST_KEY), false);
});

test('an undated legacy single file can be removed with IndexedDB absent', async t => {
  const { local, storage } = await setup(t);
  delete globalThis.indexedDB;
  local.set(SINGLE_KEY, JSON.stringify({ raw: file.raw, filename: file.filename }));
  const [legacy] = await storage.listSavedFiles();
  local.set(LIST_KEY, JSON.stringify([legacy, other]));
  assert.deepEqual(await storage.deleteStoredFile(legacy.id), [other]);
  assert.equal(local.has(SINGLE_KEY), false);
});

test('a queued migration does not copy a source removed before its transaction runs', async t => {
  const { local, records, faults, storage } = await setup(t);
  local.set(LIST_KEY, JSON.stringify([file]));
  faults.beforeMigration = () => local.delete(LIST_KEY);

  assert.deepEqual(await storage.listSavedFiles(), []);
  assert.equal(records.has(file.id), false);
});
