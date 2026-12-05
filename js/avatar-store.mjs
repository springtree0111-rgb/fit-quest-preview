import { assetSize, emptyStudio, validStudio } from './avatar-model.mjs';

export const STUDIO_DB = 'fitquest-preview:avatar';
export const maxStudioBytes = 96 * 1024 * 1024;

export function checkedStudio(value) {
  if (!validStudio(value, true)) throw new Error('アバター保存の内容を確認してください。');
  const total = Object.values(value.assets).reduce((sum, asset) => sum + assetSize(asset), 0);
  if (total > maxStudioBytes) throw new Error('画像の保存上限（96 MiB）を超えています。');
  return value;
}

export function openAvatarStore(indexedDB) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(STUDIO_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const initial = emptyStudio();
      const repo = {
        read: async () => {
          const studio = await transaction((store, current, created) => {
            if (created) store.put(current, 'studio');
            return current;
          });
          for (const [id, asset] of Object.entries(studio.assets)) {
            // 以前のプレビューで保存したBlobも、次の保存時に互換形式へ移す。
            if (asset.blob instanceof Blob) {
              const { blob, width, height } = asset;
              studio.assets[id] = { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type, width, height };
            }
          }
          return studio;
        },
        commit: async (revision, update, checkpoint = false) => {
          const current = await repo.read();
          if (revision !== current.revision) throw new Error('別のタブで更新されました。画面を開き直してください。');
          const next = checkedStudio({ ...update(current), revision: revision + 1 });
          return transaction((store, observed) => {
            if (observed.revision !== revision) throw new Error('別のタブで更新されました。画面を開き直してください。');
            if (checkpoint) store.put(observed, 'backup');
            store.put(next, 'studio');
            return next;
          });
        },
        restore: revision => transaction((store, observed) => {
          if (observed.revision !== revision) throw new Error('別のタブで更新されました。');
          const point = store.get('backup');
          point.onsuccess = () => {
            if (!point.result) return;
            store.put({ ...point.result, revision: revision + 1 }, 'studio');
            store.put(observed, 'backup');
          };
        }),
      };
      function transaction(work) {
        return new Promise((complete, fail) => {
          const tx = db.transaction('data', 'readwrite');
          const store = tx.objectStore('data');
          const request = store.get('studio');
          let outcome;
          let failure;
          tx.oncomplete = () => complete(outcome);
          tx.onabort = () => fail(failure ?? tx.error ?? new Error('保存に失敗しました。以前の画像は維持されます。'));
          request.onsuccess = () => {
            try { outcome = work(store, checkedStudio(request.result ?? initial), !request.result); }
            catch (error) { failure = error; tx.abort(); }
          };
        });
      }
      resolve(repo);
    };
  });
}

export function makeLab(date) {
  let snapshot = emptyStudio(date);
  let quota = false;
  return {
    read: async () => structuredClone(snapshot),
    commit: async (revision, update, checkpoint = false) => {
      if (revision !== snapshot.revision) throw new Error('検証データが更新されました。');
      if (quota) {
        quota = false;
        throw new DOMException('テスト用の保存容量不足です。', 'QuotaExceededError');
      }
      const next = checkedStudio({ ...update(structuredClone(snapshot)), revision: revision + 1 });
      snapshot = next;
      return structuredClone(next);
    },
    failNext: () => { quota = true; },
  };
}

export function referencedAssets(studio) {
  return new Set([studio.reference, ...Object.values(studio.base?.assets ?? {}), ...Object.values(studio.visuals?.slots ?? {}),
    ...Object.entries(studio.visuals?.cutouts ?? {}).flat(), ...studio.photos.map(item => item.asset),
    ...studio.images.map(item => item.asset),
    ...studio.requests.flatMap(item => [item.asset, item.reference, item.previous, item.master])].filter(Boolean));
}

export function clearUnused(studio) {
  const keep = referencedAssets(studio);
  studio.assets = Object.fromEntries(Object.entries(studio.assets).filter(([id]) => keep.has(id)));
  return studio;
}
