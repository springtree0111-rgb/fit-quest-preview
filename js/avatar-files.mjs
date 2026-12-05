import { assetBlob, maxImageBytes, maxPixels, maxSide, mimeTypes, validStudio } from './avatar-model.mjs';
import { checkedStudio, maxStudioBytes } from './avatar-store.mjs';
import { identifier, record } from './conditions.mjs';

function signature(bytes) {
  const ascii = (start, size) => String.fromCharCode(...bytes.slice(start, start + size));
  if (bytes[0] === 137 && ascii(1, 3) === 'PNG' && bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  return '';
}

export async function imageAsset(input, { preserve = false, requireAlpha = false } = {}) {
  if (!(input instanceof Blob) || !input.size || input.size > maxImageBytes) throw new Error('画像は8 MiB以下にしてください。');
  const mime = signature(new Uint8Array(await input.slice(0, 12).arrayBuffer()));
  if (!mimeTypes.includes(mime)) throw new Error('PNG・JPEG・WebPの画像を選択してください。');
  const url = URL.createObjectURL(new Blob([input], { type: mime }));
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch { throw new Error('画像を読み込めません。'); }
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || Math.max(width, height) > maxSide || width * height > maxPixels) {
      throw new Error('画像は各辺4096px以下、合計1200万画素以下にしてください。');
    }
    if (preserve && !requireAlpha) return { bytes: new Uint8Array(await input.arrayBuffer()), mime, width, height };
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const pixels = canvas.getContext('2d', { willReadFrequently: requireAlpha });
    pixels.drawImage(image, 0, 0);
    if (requireAlpha) {
      const rgba = pixels.getImageData(0, 0, width, height).data;
      let transparent = false;
      let visible = false;
      for (let index = 3; index < rgba.length; index += 4) {
        transparent ||= rgba[index] < 255;
        visible ||= rgba[index] > 0;
        if (transparent && visible) break;
      }
      if (!transparent || !visible) throw new Error('透明部分と人物の両方があるPNGまたはWebPを選んでください。');
    }
    // プライバシー情報を含むコンテナや画像メタデータを保存しない。
    const blob = await new Promise(resolve => canvas.toBlob(resolve, mime === 'image/webp' ? 'image/png' : mime, 0.92));
    if (!blob || blob.size > maxImageBytes) throw new Error('保存用画像が8 MiBを超えています。解像度を下げてください。');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function exportStudio(studio, includeImages) {
  const assets = {};
  if (includeImages) {
    for (const [id, asset] of Object.entries(studio.assets)) assets[id] = await dataUrl(assetBlob(asset));
  }
  return { format: 'fitquest-avatar-backup', schema: 1, studio: { ...studio, assets } };
}

export async function importStudio(file) {
  if (!file) throw new Error('復元するバックアップJSONを選択してください。');
  if (file.size > Math.ceil(maxStudioBytes * 4 / 3) + 24 * 1024 * 1024) throw new Error('バックアップの容量を確認してください。');
  let wrapper;
  try { wrapper = JSON.parse(await file.text()); }
  catch { throw new Error('アバター用バックアップJSONを選択してください。'); }
  if (wrapper?.format !== 'fitquest-avatar-backup' || wrapper.schema !== 1 ||
      !record(wrapper.studio?.assets)) throw new Error('アバター用バックアップの形式が異なります。');
  const { assets: encoded, ...metadata } = wrapper.studio;
  const result = { ...metadata, assets: {} };
  if (!validStudio(result, true)) throw new Error('バックアップの記録を確認してください。');
  for (const [id, url] of Object.entries(encoded)) {
    if (!identifier(id)) throw new Error('画像バックアップのIDを確認してください。');
    result.assets[id] = await decodeImageData(url, Object.values(metadata.base?.assets ?? {}).includes(id));
  }
  return checkedStudio(result);
}

export async function decodeImageData(url, preserve = false) {
  if (typeof url !== 'string' || url.length > Math.ceil(maxImageBytes * 4 / 3) + 64) {
    throw new Error('画像バックアップの形式または容量を確認してください。');
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!match) throw new Error('画像バックアップの形式が異なります。');
  let bytes;
  try { bytes = Uint8Array.from(atob(match[2]), char => char.charCodeAt(0)); }
  catch { throw new Error('画像バックアップが破損しています。'); }
  if (signature(bytes) !== match[1]) throw new Error('画像バックアップの形式が一致しません。');
  return imageAsset(new Blob([bytes], { type: match[1] }), { preserve });
}

export function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
