import { faceKeys } from './avatar-base.mjs';
import { imageAsset } from './avatar-files.mjs';
import { assetBlob } from './avatar-model.mjs';

export const officialAvatarKeys = ['front', 'side', 'back', ...faceKeys];
export const officialAvatar = (key, transparent = false) => officialAvatarKeys.includes(key)
  ? new URL('../content/avatar/official/official-self-' + key +
    (transparent && ['front', 'side', 'back'].includes(key) ? '-cutout' : '') + '.webp', import.meta.url).href
  : undefined;

const legacyPixels = new Map();

function pixelsOf(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

export async function isLegacyOfficialAvatar(image, view) {
  if (!['front', 'side', 'back'].includes(view)) return false;
  try {
    await image.decode();
    if (image.naturalWidth !== 400 || image.naturalHeight !== 1280) return false;
    if (!legacyPixels.has(view)) {
      const original = new Image();
      original.src = officialAvatar(view);
      legacyPixels.set(view, original.decode().then(async () => {
        const raw = pixelsOf(original);
        let source;
        try {
          let response = await fetch(original.src).catch(() => null);
          if (!response?.ok) response = await caches.match(original.src);
          const inserted = await imageAsset(await response.blob());
          const copied = new Image();
          source = URL.createObjectURL(assetBlob(inserted));
          copied.src = source;
          await copied.decode();
          return [raw, pixelsOf(copied)];
        } catch {
          return [raw];
        } finally {
          if (source) URL.revokeObjectURL(source);
        }
      }).catch(error => {
        legacyPixels.delete(view);
        throw error;
      }));
    }
    const originals = await legacyPixels.get(view);
    const stored = pixelsOf(image);
    return originals.some(original => stored.length === original.length &&
      stored.every((channel, index) => channel === original[index]));
  } catch {
    return false;
  }
}
