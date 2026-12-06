import { faceKeys, viewKeys } from './avatar-base.mjs';
import { imageAsset } from './avatar-files.mjs';
import { assetBlob } from './avatar-model.mjs';

export const officialAvatarVersion = '2.0.0';
// Known bundled bytes are a stronger signal than a user package's editable ID.
const legacySignatures = {
  "front": [
    "fc6e65f01d3bca336ee5d340b566362c608d19fb8bb9c58af305cdf36b9fa6e5",
    "84f947174e5d2979b21bb3a2aac247d686501178ed0925c280d178b386e1d27f"
  ],
  "side": [
    "fe2b0b887489c2ef3985393aaf7f0047766cbd6e91362d0f979b7784c13b6384",
    "41fc65c08141dfe48c17bc0531d82603b90d38422d4bb841151c008e013659a6"
  ],
  "back": [
    "2201b97b41295d31a3eea295fb21e2fd54f7927ef55752ab90731b7924286b50",
    "4017347490a2d6d22e403b238c860cc3ea83e415098f3384d3db6f5e64c8d5d0"
  ]
};

export async function storedOfficialAvatar(asset, view) {
  if (!Object.hasOwn(legacySignatures, view) || typeof crypto.subtle?.digest !== 'function') return false;
  const raw = await crypto.subtle.digest('SHA-256', new Uint8Array(asset.bytes));
  const signature = Array.from(new Uint8Array(raw), value => value.toString(16).padStart(2, '0')).join('');
  return legacySignatures[view].includes(signature);
}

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
  if (!viewKeys.includes(view)) return false;
  try {
    await image.decode();
    if (image.naturalHeight !== 1280 || ![400, 640].includes(image.naturalWidth)) return false;
    if (!legacyPixels.has(view)) {
      const predecessor = new URL('../content/avatar/official/official-self-' + view + '-legacy-cutout.webp', import.meta.url).href;
      const signature = async url => {
        const original = new Image();
        original.src = url;
        await original.decode();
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
      };
      legacyPixels.set(view, Promise.allSettled([officialAvatar(view), predecessor].map(signature)).then(results =>
        results.flatMap(result => result.status === 'fulfilled' ? result.value : [])));
    }
    const originals = await legacyPixels.get(view);
    const stored = pixelsOf(image);
    return originals.some(original => stored.length === original.length &&
      stored.every((channel, index) => channel === original[index]));
  } catch {
    return false;
  }
}
