import { baseKeys, BASE_FORMAT, BASE_LIMIT, defaultFixed, validBaseIdentity } from './avatar-base.mjs';
import { assetBlob } from './avatar-model.mjs';
import { decodeImageData, imageAsset } from './avatar-files.mjs';
import { record } from './conditions.mjs';

// Presets for the 1280×853 sheet. Confirm the actual edges in the adjustable editor.
export const crops = {
  front: [281, 46, 493, 791], side: [502, 46, 647, 791], back: [651, 46, 873, 791],
  portrait: [17, 104, 276, 379],
  normal: [887, 45, 1011, 195], smile: [1015, 45, 1141, 195], surprised: [1145, 45, 1270, 195],
  thinking: [887, 216, 1011, 370], shy: [1015, 216, 1141, 370], motivated: [1145, 216, 1270, 370],
};

function encoded(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('画像を読み出せません。'));
    reader.readAsDataURL(blob);
  });
}

export async function buildBasePackage(file) {
  const source = await imageAsset(file, { preserve: true });
  const scale = source.width / 1280;
  if (Math.abs(source.height - 853 * scale) > 2) throw new Error('1280×853と同じ縦横比・配置の基準デザイン資料を選んでください。');
  const url = URL.createObjectURL(assetBlob(source));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const assets = { reference: await encoded(assetBlob(source)) };
    for (const [key, bounds] of Object.entries(crops)) {
      const [left, top, right, bottom] = bounds.map(value => Math.round(value * scale));
      const canvas = document.createElement('canvas');
      const width = right - left;
      canvas.width = ['front', 'side', 'back'].includes(key) ? Math.ceil(224 * scale) : width;
      canvas.height = bottom - top;
      canvas.getContext('2d').drawImage(img, left, top, width, canvas.height,
        Math.floor((canvas.width - width) / 2), 0, width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('素材を切り出せませんでした。');
      assets[key] = await encoded(blob);
    }
    const pkg = { format: BASE_FORMAT, schemaVersion: 1, id: 'self-base', version: '1.0.0',
      scope: 'local', fixed: { ...defaultFixed }, assets };
    if (new Blob([JSON.stringify(pkg)]).size > BASE_LIMIT) throw new Error('画像パッケージは24 MiB以下にしてください。');
    return pkg;
  } finally { URL.revokeObjectURL(url); }
}

export async function readBasePackage(file) {
  if (!file || file.size > BASE_LIMIT) throw new Error('非公開アバターパッケージは24 MiB以下にしてください。');
  let pkg;
  try { pkg = JSON.parse(await file.text()); }
  catch { throw new Error('非公開アバターパッケージJSONを選んでください。'); }
  if (pkg?.format !== BASE_FORMAT || pkg.schemaVersion !== 1 || pkg.scope !== 'local' ||
      !validBaseIdentity(pkg) || !record(pkg.assets) || Object.keys(pkg.assets).length !== baseKeys.length ||
      !record(pkg.fixed) || !Object.keys(defaultFixed).every(key => typeof pkg.fixed[key] === 'string' && pkg.fixed[key].length <= 300)) {
    throw new Error('非公開アバターパッケージの定義を確認してください。');
  }
  const assets = {};
  for (const key of baseKeys) assets[key] = await decodeImageData(pkg.assets[key], true);
  const front = assets.front;
  if (['side', 'back'].some(view => assets[view].width !== front.width || assets[view].height !== front.height)) {
    throw new Error('3方向の全身画像は同じキャンバス寸法にそろえてください。');
  }
  return { id: pkg.id, version: pkg.version, assets, fixed: Object.fromEntries(Object.keys(defaultFixed).map(key => [key, pkg.fixed[key]])) };
}
