import { faceKeys } from './avatar-base.mjs';

export const officialAvatarKeys = ['front', 'side', 'back', ...faceKeys];
export const officialAvatar = key => officialAvatarKeys.includes(key)
  ? new URL('../content/avatar/official/official-self-' + key + '.webp', import.meta.url).href
  : undefined;
