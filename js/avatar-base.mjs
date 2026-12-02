import { extraAsset } from './avatar-visual.mjs';
import { identifier, day, record } from './conditions.mjs';

export const faceKeys = ['portrait', 'normal', 'smile', 'surprised', 'thinking', 'shy', 'motivated'];
export const viewKeys = ['front', 'side', 'back'];
export const baseKeys = ['reference', ...viewKeys, ...faceKeys];
export const BASE_FORMAT = 'fitquest-private-avatar-base';
export const BASE_LIMIT = 24 * 1024 * 1024;
export const baseAsset = (studio, view) => extraAsset(studio, view) ?? studio.base?.assets[view];
export const defaultFixed = {
  face: '成人男性。マスターに沿った目・眉・鼻・口元・輪郭と適度なデフォルメ。',
  hair: '黒色の自然な短髪。', eyes: '基準画像の色と形。', skin: '基準画像と同じ自然な肌色。',
  height: 'マスターと同じ身長・頭身。', skeleton: '身長・肩幅・骨格・脚の長さを変えない。',
  proportions: '細めの腕、上半身に対してしっかりした脚、自然な丸みの臀部。',
  features: '自然な胸の厚みと下腹部の柔らかさ。明確なシックスパック、血管、強すぎる陰影を避ける。',
  style: 'セミリアルな男性漫画調。基準と同等の線画・陰影。', stance: '自然な立ち姿、青い下着。',
};

export function validBaseIdentity(value) {
  return record(value) && identifier(value.id) && value.id.length <= 36 &&
    typeof value.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value.version);
}

export function validBase(base, asset) {
  return validBaseIdentity(base) && day(base.installed) && record(base.assets) &&
    Object.keys(base.assets).length === baseKeys.length &&
    baseKeys.every(key => base.assets[key] === assetId(base, key) && asset(base.assets[key]));
}
const assetId = (base, key) => [base.id, base.version, key].join('-');

export function applyBase(studio, pkg, date) {
  if (studio.base) throw new Error('基準デザインは登録済みです。既存の基準と履歴を維持します。');
  const assets = Object.fromEntries(baseKeys.map(key => [key, assetId(pkg, key)]));
  if (!validBase({ ...pkg, installed: date, assets }, key => !Object.hasOwn(studio.assets, key)) ||
      !baseKeys.every(key => Object.hasOwn(pkg.assets, key))) throw new Error('基準素材のIDまたは参照が不正です。');
  for (const key of baseKeys) studio.assets[assets[key]] = pkg.assets[key];
  studio.base = { id: pkg.id, version: pkg.version, installed: date, assets };
  studio.fixed = { ...pkg.fixed };
  Object.assign(studio.style, { view: 'front', pose: '基準の立ち姿', expression: '自然', background: '無地' });
}

export const regionGrowth = {
  胸: '大胸筋の自然な厚みと輪郭', 背中: '広背筋の広がりと背中の厚み', 肩: '三角筋の丸み',
  腕: '上腕二頭筋と上腕三頭筋の緩やかなボリューム', 腹: '腹筋の自然な厚みと輪郭。体脂肪や下腹部の柔らかさは維持',
  尻: '臀筋の自然な丸みとボリューム', 脚: '大腿部と下腿部の発達',
};

export function restoreBase(current, incoming) {
  const base = current.base;
  if (!incoming.visuals && current.visuals) incoming = { ...incoming, visuals: current.visuals };
  if (!base) return incoming;
  if (incoming.base && (base.id !== incoming.base.id || base.version !== incoming.base.version)) {
    throw new Error('異なる基準デザインが登録済みです。端末の基準を維持しました。');
  }
  const assets = { ...incoming.assets };
  for (const id of Object.values(base.assets)) {
    const original = current.assets[id];
    const next = assets[id];
    if (!original) continue;
    if (next && (original.mime !== next.mime || original.bytes.length !== next.bytes.length ||
        original.bytes.some((value, i) => value !== next.bytes[i]))) {
      throw new Error('登録済みの基準画像と同じIDに異なる素材があります。');
    }
    assets[id] = original;
  }
  return { ...incoming, assets, base, ...(incoming.base ? {} : { fixed: current.fixed }) };
}
