import { faceKeys } from './avatar-base.mjs';

export const officialAvatarKeys = ['front', 'side', 'back', ...faceKeys];
export const officialAvatar = (key, transparent = false) => officialAvatarKeys.includes(key)
  ? new URL('../content/avatar/official/official-self-' + key +
    (transparent && ['front', 'side', 'back'].includes(key) ? '-cutout' : '') + '.webp', import.meta.url).href
  : undefined;
