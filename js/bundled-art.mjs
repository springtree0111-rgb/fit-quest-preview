const trainerViews = new Map([
  ['trainer-art-base', 'front'], ['trainer-art-front', 'front'],
  ['trainer-art-side', 'side'], ['trainer-art-back', 'back'],
  ['trainer-art-profile', 'profile'], ['trainer-art-rpg', 'rpg'],
  ['trainer-art-instruction', 'instruction'], ['trainer-art-finish', 'finish'],
  ['trainer-art-expression-normal', 'normal'], ['trainer-art-expression-smile', 'smile'], ['trainer-art-expression-encourage', 'encourage'], ['trainer-art-expression-serious', 'serious'], ['trainer-art-expression-surprised', 'surprised'], ['trainer-art-expression-shy', 'shy'], ['trainer-art-expression-affection', 'affection'], ['trainer-art-expression-tired', 'tired'], ['trainer-art-expression-cooldown', 'cooldown'], ['trainer-art-expression-relaxed', 'relaxed'],
]);

const backgrounds = new Map(['gym', 'room', 'locker', 'cafe', 'guild']
  .map(key => ['official-background-media-' + key, key]));

export function bundledArt(entry) {
  if (entry.type !== 'media') return;
  const background = backgrounds.get(entry.id);
  if (background) return new URL('../content/backgrounds/' + background + '.webp', import.meta.url).href;
  if (entry.data.character !== 'demo-character') return;
  const view = trainerViews.get(entry.id);
  if (view) return new URL('../content/trainer/' + view + '.webp', import.meta.url).href;
}
