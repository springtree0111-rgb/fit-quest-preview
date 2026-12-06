import { node } from './content-view.mjs';
import { displayedImage, assetBlob } from './avatar-model.mjs';
import { cutoutAsset } from './avatar-visual.mjs';
import { isLegacyOfficialAvatar, officialAvatar, officialAvatarVersion, storedOfficialAvatar } from './official-avatar.mjs';

export function avatarSprites(studio) {
  const urls = new Map();
  function clear() {
    urls.forEach(url => URL.revokeObjectURL(url));
    urls.clear();
  }
  function paint(parent, id, label, view, sprite = false) {
    const model = studio();
    const chosen = sprite && model ? cutoutAsset(model, id) : id;
    const assets = model?.assets ?? {};
    const asset = Object.hasOwn(assets, chosen) ? assets[chosen] : undefined;
    if (!asset && (id || !view)) {
      node('p', '画像が端末にありません。', parent);
      return undefined;
    }
    if (asset && !urls.has(chosen)) urls.set(chosen, URL.createObjectURL(assetBlob(asset)));
    const img = node('img', undefined, parent);
    img.src = asset ? urls.get(chosen) : officialAvatar(view, sprite) ??
      new URL('../content/avatar/' + view + '.png', import.meta.url).href;
    img.decoding = 'async';
    img.alt = label;
    img.className = 'studio-image';
    img.dataset.avatarOrigin = asset ? chosen === id ? '端末内素材' : '端末内の透過差分' : '公式素材 v' + officialAvatarVersion;
    if (asset && chosen === id && sprite && asset.height === 1280) {
      const source = img.src;
      void storedOfficialAvatar(asset, view).catch(() => false).then(known => known || isLegacyOfficialAvatar(img, view)).then(match => {
        if (match && img.isConnected && img.src === source) {
          img.src = officialAvatar(view, true);
          img.dataset.avatarOrigin = '旧公式素材に対応する透過版 v' + officialAvatarVersion;
        }
      });
    }
    return img;
  }
  function body(parent, mode, view, label) {
    const model = studio();
    const id = model && displayedImage(model, mode, view, true).asset;
    return paint(parent, model?.visuals?.variant === 'official' ? undefined : id, label, view, true);
  }
  return { clear, paint, body };
}
