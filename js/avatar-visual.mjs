import { identifier, record } from './conditions.mjs';

export const slots = {
  front: '正面全身', side: '右側面全身', back: '背面全身', portrait: '顔アイコン',
  normal: '通常', smile: '笑顔', surprised: '驚き', thinking: '考え中', shy: '照れ', motivated: '意欲',
  pose: 'ポーズ差分', outfit: '衣装差分', partner: 'パートナー全身', pair: 'ツーショット',
  illustration: 'イベントイラスト', background: '背景画像',
};
export const subjects = ['avatar', 'partner', 'pair', 'illustration'];
export const defaultPlacement = { zoom: 100, x: 0, y: 0, framing: 'full' };
export const extraAsset = (studio, role) => studio.visuals?.slots[role];
export const placementFor = (studio, key) => studio.visuals?.placement[key] ?? defaultPlacement;
export const cutoutAsset = (studio, source) => (Object.hasOwn(studio.visuals?.cutouts ?? {}, source) ?
  studio.visuals.cutouts[source] : source);

export function validPlacement(value) {
  return record(value) && ['full', 'upper'].includes(value.framing) &&
    Number.isInteger(value.zoom) && value.zoom >= 70 && value.zoom <= 160 &&
    ['x', 'y'].every(key => Number.isInteger(value[key]) && Math.abs(value[key]) <= 35);
}

export function validVisuals(value, hasAsset) {
  return record(value) && record(value.slots) && Object.entries(value.slots)
    .every(([key, id]) => Object.hasOwn(slots, key) && identifier(id) && hasAsset(id)) &&
    record(value.placement) && Object.entries(value.placement)
      .every(([key, item]) => (subjects.includes(key) || key.startsWith('image-') && identifier(key.slice(6))) && validPlacement(item)) &&
    (value.backdrop == null || identifier(value.backdrop)) && (value.variant == null || ['base', 'official', 'pose', 'outfit'].includes(value.variant)) &&
    (value.cutouts == null || record(value.cutouts) && Object.entries(value.cutouts)
      .every(([source, id]) => source !== id && hasAsset(source) && hasAsset(id)));
}

export const writableVisuals = studio => studio.visuals ??= { slots: {}, placement: {}, backdrop: null, variant: null };

export function saveCutout(studio, source, image, id = crypto.randomUUID()) {
  if (!identifier(source) || !Object.hasOwn(studio.assets, source) || !identifier(id) || Object.hasOwn(studio.assets, id)) {
    throw new Error('透過差分の元画像を確認してください。');
  }
  const original = studio.assets[source];
  if (original.width !== image.width || original.height !== image.height || image.mime === 'image/jpeg') {
    throw new Error('元の画像と同じ寸法の透過PNGまたは透過WebPを選んでください。');
  }
  studio.assets[id] = image;
  const visuals = writableVisuals(studio);
  (visuals.cutouts ??= {})[source] = id;
}

export function saveVisual(studio, role, image, id = crypto.randomUUID()) {
  if (!Object.hasOwn(slots, role) || !identifier(id) || Object.hasOwn(studio.assets, id)) throw new Error('画像の登録先を確認してください。');
  studio.assets[id] = image;
  writableVisuals(studio).slots[role] = id;
}

export function positionImage(image, placement) {
  if (!image) return;
  const pos = validPlacement(placement) ? placement : defaultPlacement;
  image.classList.add('stage-sprite');
  image.dataset.framing = pos.framing;
  image.style.setProperty('--sprite-scale', pos.zoom / 100);
  image.style.setProperty('--sprite-x', pos.x + '%');
  image.style.setProperty('--sprite-y', pos.y + '%');
}

export function cropFrame(x, y, w, h, width, height) {
  const bound = (value, min, max) => Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : min;
  w = bound(w, 1, width);
  h = bound(h, 1, height);
  return { x: bound(x, 0, width - w), y: bound(y, 0, height - h), w, h };
}
