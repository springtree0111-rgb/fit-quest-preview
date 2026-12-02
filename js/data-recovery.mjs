// Player-only recovery checkpoints. A failed checkpoint blocks intentional replacement.
const DB = 'fitquest-preview:recovery';
function request(write, data) {
  return new Promise((resolve, reject) => {
    const opened = indexedDB.open(DB, 1);
    opened.onupgradeneeded = () => opened.result.createObjectStore('checkpoints');
    opened.onerror = () => reject(opened.error);
    opened.onsuccess = () => {
      const db = opened.result;
      const tx = db.transaction('checkpoints', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('checkpoints');
      const op = write ? store.put(data, 'player') : store.get('player');
      tx.oncomplete = () => { db.close(); resolve(op.result); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('復旧点を保存できません。')); };
    };
  });
}
export const readCheckpoint = () => request(false);
export const saveCheckpoint = raw => request(true, { raw, at: new Date().toISOString() });
