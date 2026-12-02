import { validateState } from './storage.mjs';

const encoder = new TextEncoder();
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const settingKeys = ['memos', 'tempo', 'weights'];
const deviceKeys = ['revision', 'voiceRate'];
const monetary = ['pt', 'rewards', 'xp', 'commerce', 'rpg', 'avatarGrowth', 'contentProgress', 'owned', 'aff', 'visits', 'adventures'];

export async function withWorkoutIds(player) {
  const state = structuredClone(player);
  const repeats = new Map();
  for (const row of state.history) {
    if (row.id) continue;
    const key = JSON.stringify([row.date, row.program, row.note, row.details, row.finishedAt ?? null]);
    const copy = (repeats.get(key) ?? 0) + 1;
    repeats.set(key, copy);
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(key + '\n' + copy));
    row.id = 'legacy-' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  }
  return state;
}

function mergeKeys(base, left, right, conflict) {
  const read = (value, key) => Object.hasOwn(value, key) ? value[key] : undefined;
  const entries = [];
  for (const key of new Set([...Object.keys(base), ...Object.keys(left), ...Object.keys(right)])) {
    const value = mergeValue(read(base, key), read(left, key), read(right, key), () => conflict(key));
    if (value !== undefined) entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

function mergeValue(base, left, right, conflict) {
  if (equal(left, right) || equal(right, base)) return left;
  if (equal(left, base)) return right;
  conflict();
  return left;
}

// Preview merge for a known common ancestor. Never apply an unresolved result.
export function previewMerge(base, left, right) {
  if (![base, left, right].every(validateState) || [base, left, right].some(s => s.history.some(r => !r.id))) {
    throw new Error('共通の転送元と有効な記録IDが必要です。');
  }
  const conflicts = [];
  const result = Object.create(null);
  const index = rows => Object.fromEntries(rows.map(row => [row.id, row]));
  const byId = mergeKeys(index(base.history), index(left.history), index(right.history), id => conflicts.push('history:' + id));
  result.history = Object.values(byId);
  const advances = state => monetary.some(key => !equal(state[key], base[key]));
  if (advances(left) && advances(right)) conflicts.push('progression');
  const localPrivacy = left.social?.privacy;
  for (const key of new Set([...Object.keys(base), ...Object.keys(left), ...Object.keys(right)])) {
    if (key === 'history') continue;
    if (deviceKeys.includes(key)) result[key] = left[key];
    else if (settingKeys.includes(key)) result[key] = mergeKeys(base[key], left[key], right[key], sub => conflicts.push(key + ':' + sub));
    else {
      const value = mergeValue(base[key], left[key], right[key], () => conflicts.push(key));
      if (value !== undefined) result[key] = value;
    }
  }
  if (result.social && typeof localPrivacy === 'boolean') result.social = { ...result.social, privacy: localPrivacy };
  return { conflicts, workouts: result.history.length, state: !conflicts.length && validateState(result) ? result : null };
}

export const syncError = code => Object.assign(new Error(code), { code });

// Isolated backend contract. Each account has revision-checked reads, writes and private files.
export function createMemorySync({ capacity = 1024 * 1024 } = {}) {
  const accounts = new Map();
  const sessions = new Map();
  let online = true;
  let breakAfterWrite = false;
  function authorized(token) {
    if (!online) throw syncError('offline');
    if (!sessions.has(token)) throw syncError('auth');
    return accounts.get(sessions.get(token));
  }
  function fits(account, data = account.data, files = account.files) {
    const bytes = encoder.encode(JSON.stringify(data)).byteLength +
      [...files.values()].reduce((total, blob) => total + blob.size, 0);
    if (bytes > capacity) throw syncError('quota');
  }
  return {
    addAccount(id, proof) {
      if (accounts.has(id)) throw syncError('account');
      accounts.set(id, { proof, data: null, revision: 0, requests: new Map(), files: new Map() });
    },
    authenticate(id, proof) {
      if (!online) throw syncError('offline');
      if (!accounts.has(id) || accounts.get(id).proof !== proof) throw syncError('auth');
      const token = crypto.randomUUID(); sessions.set(token, id); return token;
    },
    disconnect: token => sessions.delete(token),
    connection: token => !online ? 'offline' : sessions.has(token) ? 'ready' : 'auth',
    simulateOnline: value => { online = value; },
    simulateLostResponse: () => { breakAfterWrite = true; },
    read(token) {
      const account = authorized(token); return { revision: account.revision, data: structuredClone(account.data) };
    },
    write(token, revision, requestId, data) {
      const account = authorized(token);
      const previous = account.requests.get(requestId);
      if (previous) {
        if (previous.inputRevision !== revision || !equal(previous.payload, data)) throw syncError('request');
        return previous.revision;
      }
      if (account.revision !== revision) throw syncError('conflict');
      if (!validateState(data)) throw syncError('invalid');
      fits(account, data);
      account.data = structuredClone(data);
      const saved = ++account.revision;
      account.requests.set(requestId, { revision: saved, inputRevision: revision, payload: structuredClone(data) });
      if (breakAfterWrite) { breakAfterWrite = false; throw syncError('offline'); }
      return saved;
    },
    history(token) { return [...authorized(token).requests.values()].map(row => row.revision); },
    getFile(token, id) { return authorized(token).files.get(id) ?? null; },
    putFile(token, id, blob) {
      const account = authorized(token);
      if (!(blob instanceof Blob)) throw syncError('invalid');
      const files = new Map(account.files).set(id, blob);
      fits(account, account.data, files);
      account.files = files;
    },
    deleteFile(token, id) { return authorized(token).files.delete(id); },
    backup(token) { return this.read(token); },
    restore(token, revision, requestId, backup) { return this.write(token, revision, requestId, backup.data); },
  };
}
