import { socialOf } from './social-state.mjs';
import { commerceOf } from './commerce-state.mjs';
import { decode, validateState } from './storage.mjs';
import { validateLibrary } from './content-schema.mjs';

export const MAX_TRANSFER_BYTES = 170 * 1024 * 1024;
const encoder = new TextEncoder();
const FORMAT = 'fitquest-preview-transfer';

async function digest(payload) {
  const bytes = encoder.encode(JSON.stringify(payload));
  if (bytes.byteLength > MAX_TRANSFER_BYTES) throw new Error('バックアップは170 MiB以下にしてください。');
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return { bytes: bytes.length, sha256: Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') };
}

export function filterStudio(studio, { photos, images }) {
  const photoIds = new Set(studio.photos.map(row => row.asset));
  const assets = Object.fromEntries(Object.entries(studio.assets).filter(([id]) => photoIds.has(id) ? photos : images));
  return { ...studio, assets, photos: photos ? studio.photos : [] };
}

export function filterLibrary(library, includeMedia) {
  if (includeMedia) return library;
  return { ...library, entries: library.entries.map(entry => {
    if (entry.type !== 'media') return entry;
    const { base64, ...data } = entry.data;
    return { ...entry, data: { ...data, availability: 'pending' } };
  }) };
}

export async function makeTransfer(payload, selection, at = new Date().toISOString(), metadata) {
  const checked = metadata ? { createdAt: at, selection, metadata, payload } : { createdAt: at, selection, payload };
  return { format: FORMAT, version: metadata ? 2 : 1, ...checked, ...(await digest(checked)) };
}

export async function readTransfer(file) {
  if (!file || file.size > MAX_TRANSFER_BYTES + 1024) throw new Error('バックアップは170 MiB以下にしてください。');
  const value = JSON.parse(await file.text());
  const { format, version, payload, selection, createdAt, metadata } = value ?? {};
  if (format !== FORMAT || ![1, 2].includes(version) || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      !selection || !['photos', 'images', 'media'].every(key => typeof selection[key] === 'boolean') ||
      !payload || !validateState(payload.player) || payload.studio?.format !== 'fitquest-avatar-backup' ||
      (!selection.photos && (!Array.isArray(payload.studio.studio?.photos) || payload.studio.studio.photos.length))) {
    throw new Error('バックアップ形式を確認してください。');
  }
  if (version === 2 && (!metadata || typeof metadata.device !== 'string' || metadata.device.length > 40 ||
      typeof metadata.app !== 'string' || !/^\d+\.\d+\.\d+$/.test(metadata.app))) throw new Error('移行情報の形式が不正です。');
  validateLibrary(payload.library);
  const verified = await digest(version === 2 ? { createdAt, selection, metadata, payload } : { createdAt, selection, payload });
  if (verified.sha256 !== value.sha256 || verified.bytes !== value.bytes) throw new Error('整合性確認に失敗しました。元のファイルを選び直してください。');
  return { payload, selection, metadata: version === 2 ? metadata : null, createdAt, bytes: verified.bytes };
}

export function restorePlayer(incoming, current) {
  const restored = decode(JSON.stringify(incoming), false);
  if (!current) return restored;
  restored.voiceRate = current.voiceRate;
  if (restored.social || current.social) {
    restored.social ??= socialOf(restored);
    for (const key of ['volume', 'speed']) restored.social[key] = socialOf(current)[key];
    restored.social.privacy = socialOf(restored).privacy || socialOf(current).privacy;
  }
  if (restored.commerce || current.commerce) {
    restored.commerce ??= commerceOf(restored);
    for (const key of ['sound', 'simple', 'theme']) restored.commerce.settings[key] = commerceOf(current).settings[key];
  }
  return restored;
}

export function restoreLibrary(incoming, current) {
  const entries = new Map(incoming.entries.map(entry => [entry.id, entry]));
  for (const item of current.entries) {
    const candidate = entries.get(item.id);
    if (candidate && candidate.type !== item.type) throw new Error('既存コンテンツIDの種類が異なります。');
    if (!candidate) entries.set(item.id, item);
    else if (candidate.type === 'media' && candidate.data.availability === 'pending' &&
             item.data.base64 && candidate.data.mime === item.data.mime && candidate.data.scope === item.data.scope) {
      entries.set(item.id, { ...candidate, data: { ...candidate.data, base64: item.data.base64, availability: 'installed' } });
    }
  }
  const packages = { ...current.packages, ...incoming.packages };
  return validateLibrary({ ...incoming, entries: [...entries.values()], packages,
    packageInfo: { ...current.packageInfo, ...incoming.packageInfo } });
}
