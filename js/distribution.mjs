import { identifier, integer } from './conditions.mjs';
import { APP_VERSION, MAX_PACKAGE_BYTES, MIME, compareVersions, parsePackage, planImport } from './content-schema.mjs';

export const INDEX_URL = new URL('../distribution/index.json', import.meta.url);
export const MEDIA_LIMIT = 32 * 1024 * 1024;
const version = v => typeof v === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v);
const hex = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
function allowedURL(path, base) {
  if (typeof path !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,120}$/.test(path)) throw new Error('配信パスが不正です。');
  const url = new URL(path, base);
  if (url.origin !== base.origin || !url.href.startsWith(new URL('./', base).href)) throw new Error('配信パスが不正です。');
  return url;
}

async function getBytes(url, size, send) {
  const response = await send(url, { cache: 'no-store', redirect: 'error', credentials: 'omit',
    signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('配信ファイルを取得できません。');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('配信ファイルを読み取れません。');
  const bytes = new Uint8Array(size);
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > size) throw new Error('配信ファイルが表示容量を超えています。');
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally { await reader.cancel().catch(() => {}); }
  return bytes.subarray(0, offset);
}

export async function fetchIndex(base = INDEX_URL, send = fetch) {
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(await getBytes(base, 256 * 1024, send));
  const value = JSON.parse(raw);
  if (value?.format !== 'fitquest-public-index' || value.version !== 1 ||
      !Array.isArray(value.packages) || value.packages.length > 100 ||
      !Array.isArray(value.assets) || value.assets.length > 1000) throw new Error('配信一覧の形式が不正です。');
  const checked = (row, limit) => identifier(row?.id) && integer(row.bytes) && row.bytes > 0 &&
    row.bytes <= limit && hex(row.sha256) && Boolean(allowedURL(row.path, base));
  if (!value.packages.every(row => checked(row, MAX_PACKAGE_BYTES) && version(row.version) && version(row.min)) ||
      !value.assets.every(row => checked(row, MEDIA_LIMIT) && MIME.includes(row.mime)) ||
      new Set(value.assets.map(row => row.id)).size !== value.assets.length ||
      new Set(value.packages.map(row => row.id)).size !== value.packages.length) {
    throw new Error('配信一覧の参照が不正です。');
  }
  return value;
}

export const newerPackages = (index, library) => index.packages.filter(row =>
  compareVersions(APP_VERSION, row.min) >= 0 &&
  (!Object.hasOwn(library.packages, row.id) || compareVersions(row.version, library.packages[row.id]) > 0));

async function verified(row, base, send) {
  const bytes = await getBytes(allowedURL(row.path, base), row.bytes, send);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const actual = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
  if (bytes.length !== row.bytes || actual !== row.sha256) throw new Error('配信ファイルの整合性を確認できません。');
  return bytes;
}

export async function prepareUpdate(row, library, base = INDEX_URL, send = fetch) {
  const pkg = parsePackage(new TextDecoder('utf-8', { fatal: true }).decode(await verified(row, base, send)));
  if (pkg.id !== row.id || pkg.version !== row.version || pkg.app.min !== row.min ||
      pkg.entries.some(entry => entry.type === 'media' && entry.data.scope !== 'public')) {
    throw new Error('公開更新のパッケージを確認してください。');
  }
  return planImport(library, pkg);
}

export async function downloadMedia(row, entry, base = INDEX_URL, send = fetch) {
  if (entry?.id !== row.id || entry.type !== 'media' || entry.data.scope !== 'public' ||
      entry.data.availability !== 'pending' || entry.data.mime !== row.mime) throw new Error('公開素材の定義を確認してください。');
  return new Blob([await verified(row, base, send)], { type: row.mime });
}
