import { MAX_TRANSFER_BYTES } from './transfer.mjs';

const magic = new TextEncoder().encode('FITQENC');
const version = 1;
export const rounds = 600000;
const saltSize = 16;
const ivSize = 12;
const headerSize = magic.length + 1 + saltSize + ivSize;
const maxPlain = MAX_TRANSFER_BYTES + 1024;
const tagSize = 16;

async function keyFor(password, salt, usage) {
  if (typeof password !== 'string' || !password.length || password.length > 1024) throw new Error('パスワードを確認してください。');
  const passwordBytes = new TextEncoder().encode(password);
  try {
    const seed = await crypto.subtle.importKey('raw', passwordBytes, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, hash: 'SHA-256', iterations: rounds },
      seed, { name: 'AES-GCM', length: 256 }, false, [usage]);
  } finally {
    passwordBytes.fill(0);
  }
}

const operation = header => ({ name: 'AES-GCM', iv: header.slice(-ivSize), additionalData: header, tagLength: 128 });
const saltOf = header => header.slice(magic.length + 1, -ivSize);

export async function encryptedFile(file) {
  const prefix = new Uint8Array(await file.slice(0, magic.length).arrayBuffer());
  return prefix.length === magic.length && magic.every((byte, i) => prefix[i] === byte);
}

export async function encryptBackup(archive, password) {
  if (typeof password !== 'string' || [...password].length < 12) throw new Error('パスワードは12文字以上にしてください。');
  const bytes = new TextEncoder().encode(JSON.stringify(archive));
  if (bytes.length > maxPlain) throw new Error('170 MiBを超えています。素材を外すか、区分別に書き出してください。');
  const header = new Uint8Array(headerSize);
  header.set(magic);
  header[magic.length] = version;
  crypto.getRandomValues(header.subarray(magic.length + 1));
  try {
    const key = await keyFor(password, saltOf(header), 'encrypt');
    const cipher = await crypto.subtle.encrypt(operation(header), key, bytes);
    return new Blob([header, cipher], { type: 'application/octet-stream' });
  } finally {
    bytes.fill(0);
  }
}

export async function decryptBackup(file, password) {
  if (!await encryptedFile(file)) throw new Error('暗号化バックアップの形式を確認してください。');
  if (file.size < headerSize + tagSize || file.size > maxPlain + headerSize + tagSize) throw new Error('暗号化ファイルの容量が不正です。');
  const header = new Uint8Array(await file.slice(0, headerSize).arrayBuffer());
  if (header[magic.length] !== version) throw new Error('この暗号化形式のバージョンには対応していません。');
  const key = await keyFor(password, saltOf(header), 'decrypt');
  const encrypted = await file.slice(headerSize).arrayBuffer();
  let plain;
  try {
    plain = await crypto.subtle.decrypt(operation(header), key, encrypted);
    return new Blob([plain], { type: 'application/json' });
  } catch {
    throw new Error('復号できません。パスワードまたはファイルの破損・改変を確認してください。');
  } finally {
    if (plain) new Uint8Array(plain).fill(0);
  }
}
