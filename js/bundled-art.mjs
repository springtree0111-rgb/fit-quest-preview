const trainerViews = new Map([
  ['trainer-art-base', 'front'], ['trainer-art-front', 'front'],
  ['trainer-art-side', 'side'], ['trainer-art-back', 'back'],
  ['trainer-art-profile', 'profile'], ['trainer-art-rpg', 'rpg'],
  ['trainer-art-instruction', 'instruction'], ['trainer-art-finish', 'finish'],
  ['trainer-art-gym', 'welcome'], ['trainer-art-encourage', 'encourage'],
  ['trainer-art-best', 'smile'], ['trainer-art-affinity', 'affection'],
  ['trainer-art-battle', 'rpg'], ['trainer-art-skill', 'support'], ['trainer-art-victory', 'victory'],
  ['trainer-art-recovery', 'recovery'],
  ['trainer-art-expression-normal', 'normal'], ['trainer-art-expression-smile', 'smile'], ['trainer-art-expression-encourage', 'encourage'], ['trainer-art-expression-serious', 'serious'], ['trainer-art-expression-surprised', 'surprised'], ['trainer-art-expression-shy', 'shy'], ['trainer-art-expression-affection', 'affection'], ['trainer-art-expression-tired', 'tired'], ['trainer-art-expression-cooldown', 'cooldown'], ['trainer-art-expression-relaxed', 'relaxed'],
]);

const backgrounds = new Map(['gym', 'room', 'locker', 'cafe', 'guild']
  .map(key => ['official-background-media-' + key, key]));
const castImage = /^cast-([b-d])-(base|profile|gesture|adventure|victory|event)$/;

import { officialAvatar } from './official-avatar.mjs';

export function bundledArt(entry) {
  if (entry.type !== 'media') return;
  const expedition = /^exp-art-(canal|ridge|archive|beacon|guardian|wyrm|construct|wisp|chest|staff|coat|charm|scout)$/.exec(entry.id);
  if (expedition) return new URL('../content/expedition/' + expedition[1] + '.webp', import.meta.url).href;
  const collection = /^collection-art-((?:gym|compression)(?:-side|-back)?|casual|date|armor|winter|swim|lantern|picnic|slime|supply|pair|lounge|light|boxer|heavy|trainer-gym)$/.exec(entry.id);
  if (collection) return new URL('../content/collection/' + collection[1] + '.webp', import.meta.url).href;
  if (entry.id === 'collection-art-self-base') return officialAvatar('front', true);
  if (/^shot-art-(?:self(?:-[a-z0-9-]+)?|trainer|[b-d](?:-[a-z]+)?)$/.test(entry.id))
    return new URL('../content/shots/' + entry.id.slice(9) + '.webp', import.meta.url).href;
  const background = backgrounds.get(entry.id);
  if (background) return new URL('../content/backgrounds/' + background + '.webp', import.meta.url).href;
  const cast = castImage.exec(entry.id);
  if (cast && entry.data.character === 'sample-gym-' + cast[1]) {
    return new URL('../content/cast/' + entry.id + '.webp', import.meta.url).href;
  }
  if (entry.data.character !== 'demo-character') return;
  const view = trainerViews.get(entry.id);
  if (view) return new URL('../content/trainer/' + view + '.webp', import.meta.url).href;
}
