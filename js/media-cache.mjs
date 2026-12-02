const dbName = 'fitquest-preview:downloaded-media';
function use(mode, action) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('files');
      request.result.createObjectStore('metadata');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['files', 'metadata'], mode);
      const op = action(tx.objectStore('files'), tx.objectStore('metadata'));
      tx.oncomplete = () => { db.close(); resolve(op.result); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('素材キャッシュを開けません。')); };
    };
  });
}

export const listMedia = () => use('readonly', (_, metadata) => metadata.getAll());
export async function getMedia(id) {
  const row = await use('readonly', store => store.get(id));
  return row && { ...row, blob: new Blob([row.bytes], { type: row.mime }) };
}
export async function putMedia(id, blob, sha256) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return use('readwrite', (store, metadata) => {
    metadata.put({ id, size: bytes.length, mime: blob.type, sha256 }, id);
    return store.put({ id, bytes, mime: blob.type, sha256 }, id);
  });
}
export const clearMedia = () => use('readwrite', (store, metadata) => { metadata.clear(); return store.clear(); });
