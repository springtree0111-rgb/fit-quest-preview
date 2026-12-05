import { meets, progressOf, writableProgress } from './conditions.mjs';
import { presentation } from './content-game.mjs';

export function garmentTarget(entry) {
  const setup = entry.data.wardrobe;
  if (entry.id === 'legacy-outfit-1') return 'legacy-pair';
  if (!setup || setup.target === 'self') return 'self';
  return setup.target === 'pair' ? 'pair-' + setup.character : setup.character;
}

export function ownedGarment(entry, player) {
  return meets({ op: 'owned', id: entry.id }, player, entry.id);
}

function matchesTarget(entry, target) {
  const intended = garmentTarget(entry);
  return intended === target || (intended === 'legacy-pair' && target.startsWith('pair-'));
}

export function availableGarments(entries, player, target, visibleCharacter) {
  return entries.filter(entry => entry.type === 'outfit' && entry.enabled && !entry.deleted &&
    matchesTarget(entry, target) && (!entry.data.wardrobe?.character || visibleCharacter(entry.data.wardrobe.character)) &&
    (ownedGarment(entry, player) || (presentation(entry, player) === 'full' && meets(entry.unlock, player, entry.id))));
}

export function purchaseGarment(entry, player) {
  const wardrobe = entry.data.wardrobe;
  if (!entry.enabled || entry.deleted || !wardrobe || wardrobe.price === undefined || ownedGarment(entry, player) ||
      presentation(entry, player) !== 'full' || !meets(entry.unlock, player, entry.id) || player.pt < wardrobe.price) return false;
  player.pt -= wardrobe.price;
  const p = writableProgress(player);
  p.owned.push(entry.id);
  if (!p.unlocked.includes(entry.id)) p.unlocked.push(entry.id);
  return true;
}

export function dress(studio, entry, player, target = garmentTarget(entry)) {
  if (!entry.enabled || entry.deleted || !ownedGarment(entry, player)) throw new Error('所持済みの衣装を選んでください。');
  if (!matchesTarget(entry, target) || target === 'legacy-pair') throw new Error('対応する衣装の対象を選んでください。');
  studio.wardrobe[target] = entry.id;
  if (target === 'self') studio.style.outfit = entry.id;
}

export function garmentImage(entry, style) {
  return entry?.data.wardrobe?.images.find(item => item.view === style.view &&
    (!item.pose || item.pose === style.pose) && (!item.expression || item.expression === style.expression));
}

export function homeGarmentImage(entry, style, { mode, customImage, level }) {
  if (entry?.data.wardrobe?.gameBase && (mode !== 'game' || customImage || level > 0)) return undefined;
  return garmentImage(entry, style);
}

export function wearingForHome(studio, player, home) {
  const partnerId = progressOf(player).partner;
  const target = home === 'partner' ? partnerId : home === 'pair' && partnerId ? 'pair-' + partnerId : 'self';
  return studio.wardrobe[target] ?? null;
}
