const trainerViews = new Map([
  ['trainer-art-base', 'front'], ['trainer-art-front', 'front'],
  ['trainer-art-side', 'side'], ['trainer-art-back', 'back'],
]);

export function bundledArt(entry) {
  if (entry.type !== 'media' || entry.data.character !== 'demo-character') return;
  const view = trainerViews.get(entry.id);
  if (view) return new URL('../content/trainer/' + view + '.webp', import.meta.url).href;
}
