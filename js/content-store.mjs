import { planImport, validateLibrary } from './content-schema.mjs';

export const CONTENT_DB = 'fitquest-preview:content';

export function openContentStore(indexedDB, initial) {
  validateLibrary(initial);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(CONTENT_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('library');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(contentStore(request.result, initial));
  });
}

function contentStore(db, initial) {
  function run(mode, work) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('library', mode);
      const store = transaction.objectStore('library');
      let result;
      let failure;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('コンテンツを保存できません。'));
      function abort(error) {
        failure = error;
        transaction.abort();
      }
      const request = store.get('current');
      request.onsuccess = () => {
        try {
          result = work(store, validateLibrary(request.result ?? initial), abort);
        } catch (error) {
          abort(error);
        }
      };
    });
  }
  return {
    seed: (pkg, { checkpoint = true, replaceStock = [] } = {}) => run('readwrite', (store, current) => {
      if (Object.hasOwn(current.packages, pkg.id)) return current;
      const existing = new Map(current.entries.map(entry => [entry.id, entry]));
      const originals = new Map(replaceStock.map(entry => [entry.id, JSON.stringify(entry)]));
      const entries = pkg.entries.filter(entry => !existing.has(entry.id) ||
        originals.get(entry.id) === JSON.stringify(existing.get(entry.id)));
      const next = planImport(current, { ...pkg, entries }).next;
      next.revision = current.revision + 1;
      if (checkpoint) store.put(current, 'backup');
      store.put(next, 'current');
      return next;
    }),
    read: () => run('readonly', (_, current) => current),
    commit: (revision, candidate) => run('readwrite', (store, current) => {
      if (current.revision !== revision) throw new Error('別の画面で更新されました。管理画面を開き直してください。');
      const next = validateLibrary({ ...candidate, revision: current.revision + 1 });
      const types = new Map(next.entries.map(entry => [entry.id, entry.type]));
      if (current.entries.some(entry => types.get(entry.id) !== entry.type)) {
        throw new Error('既存IDの削除や種類変更はできません。');
      }
      store.put(current, 'backup');
      store.put(next, 'current');
      return next;
    }),
    restore: revision => run('readwrite', (store, current, failure) => {
      if (current.revision !== revision) throw new Error('別の画面で更新されました。管理画面を開き直してください。');
      const request = store.get('backup');
      request.onsuccess = () => {
        if (!request.result) return;
        try {
          const saved = validateLibrary(request.result);
          const ids = new Set(saved.entries.map(entry => entry.id));
          const reservations = current.entries.filter(entry => !ids.has(entry.id))
            .map(entry => ({ ...entry, enabled: false, deleted: true }));
          const next = validateLibrary({ ...saved, entries: [...saved.entries, ...reservations],
            revision: current.revision + 1 });
          store.put(next, 'current');
          store.put(current, 'backup');
        } catch (error) {
          failure(error);
        }
      };
    }),
  };
}
