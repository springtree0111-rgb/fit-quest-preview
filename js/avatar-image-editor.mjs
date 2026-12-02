import { button, field, node, options } from './content-view.mjs';
import { imageAsset } from './avatar-files.mjs';
import { assetBlob } from './avatar-model.mjs';
import { baseAsset } from './avatar-base.mjs';
import { crops } from './avatar-base-files.mjs';
import { cropFrame, extraAsset, saveVisual, slots } from './avatar-visual.mjs';

export function assetEditor(host, studio, run, commit, registerURL) {
  const detail = node('details', undefined, host);
  node('summary', '個別画像・切り出し', detail);
  node('p', 'PNG・JPEG・WebP。8 MiB、各辺4096 px、1200万画素まで。透過のある原本は透過を保ちます。', detail);
  const role = field(detail, '差し替える素材', 'select');
  options(role, Object.entries(slots));
  const source = field(detail, '個別画像ファイル');
  source.type = 'file';
  source.accept = 'image/png,image/jpeg,image/webp';
  const area = node('div', undefined, detail);
  let generation = 0;
  let activeURL;
  const urlFor = blob => {
    if (activeURL) URL.revokeObjectURL(activeURL);
    activeURL = registerURL(blob);
    return activeURL;
  };
  const reset = () => {
    generation++;
    area.replaceChildren();
    if (activeURL) URL.revokeObjectURL(activeURL);
    activeURL = undefined;
  };
  role.onchange = reset;
  source.onchange = reset;

  function preview(candidate) {
    area.replaceChildren();
    const existing = studio.assets[extraAsset(studio, role.value) ?? baseAsset(studio, role.value)];
    const label = slots[role.value];
    const grid = node('div', undefined, area);
    grid.className = 'avatar-review';
    for (const [asset, text] of [[existing, '現在の素材'], [candidate, '差し替え候補']]) {
      if (!asset) continue;
      const figure = node('figure', undefined, grid);
      const img = node('img', undefined, figure);
      img.src = registerURL(assetBlob(asset));
      img.alt = text;
      node('figcaption', text + ' ・ ' + asset.width + '×' + asset.height + ' px', figure);
    }
    const key = role.value;
    button(area, 'この画像を適用', () => run(() =>
      commit(draft => saveVisual(draft, key, candidate), label + 'を差し替えました。')));
    button(area, 'キャンセル', reset);
  }

  button(detail, '個別画像をプレビュー', () => run(async () => {
    const current = generation;
    const candidate = await imageAsset(source.files[0]);
    if (current === generation && area.isConnected) preview(candidate);
  }));

  button(detail, '切り出し枠を調整', () => run(async () => {
    const current = generation;
    const file = source.files[0];
    const master = studio.assets[baseAsset(studio, 'reference') ?? studio.reference];
    const asset = file ? await imageAsset(file, { preserve: true }) : master;
    if (!asset) throw new Error('画像ファイルを選ぶか、先に基準資料を登録してください。');
    if (current === generation && area.isConnected) await editor(asset, !file);
  }));

  async function editor(asset, master) {
    area.replaceChildren();
    const editor = node('div', undefined, area);
    editor.className = 'crop-editor';
    const original = node('img', undefined, editor);
    original.alt = '切り出し元の画像';
    original.src = urlFor(assetBlob(asset));
    await original.decode();
    if (!editor.isConnected) return;
    const bounds = node('div', undefined, editor);
    bounds.className = 'crop-bounds';
    const grip = node('button', '拡縮', bounds);
    grip.type = 'button';
    grip.setAttribute('aria-label', '右下の切り出し枠を拡大・縮小');
    const controls = node('div', undefined, area);
    controls.className = 'crop-controls';
    const inputs = Object.fromEntries(Object.entries({ x: '切り出し 左', y: '切り出し 上', w: '切り出し 幅', h: '切り出し 高さ' })
      .map(([key, title]) => {
        const control = field(controls, title);
        control.type = 'number';
        return [key, control];
      }));
    const { width, height } = asset;
    const defaultBox = crops[role.value];
    const sameSheet = master && Math.abs(height - 853 * width / 1280) <= 2;
    let frame = cropFrame(0, 0, width, height, width, height);
    if (sameSheet && defaultBox) {
      const [x, y, right, bottom] = defaultBox.map(value => value * width / 1280);
      frame = cropFrame(x, y, right - x, bottom - y, width, height);
    }
    function draw() {
      Object.assign(bounds.style, { left: frame.x / width * 100 + '%', top: frame.y / height * 100 + '%',
        width: frame.w / width * 100 + '%', height: frame.h / height * 100 + '%' });
      for (const key of Object.keys(inputs)) inputs[key].value = frame[key];
    }
    for (const input of Object.values(inputs)) input.onchange = () => {
      frame = cropFrame(...Object.values(inputs).map(control => control.valueAsNumber), width, height);
      draw();
    };
    let drag;
    bounds.onpointerdown = event => {
      if (event.button !== 0) return;
      const dimensions = editor.getBoundingClientRect();
      drag = { x: event.clientX, y: event.clientY, dimensions, resize: event.target === grip, frame: { ...frame } };
      bounds.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    bounds.onpointermove = event => {
      if (!drag) return;
      const dx = (event.clientX - drag.x) * width / drag.dimensions.width;
      const dy = (event.clientY - drag.y) * height / drag.dimensions.height;
      const start = drag.frame;
      frame = drag.resize ? cropFrame(start.x, start.y, Math.min(width - start.x, start.w + dx),
        Math.min(height - start.y, start.h + dy), width, height) : cropFrame(start.x + dx, start.y + dy, start.w, start.h, width, height);
      draw();
    };
    bounds.onpointerup = bounds.onlostpointercapture = () => { drag = undefined; };
    draw();
    const result = node('div', undefined, area);
    button(area, '切り出し結果をプレビュー', () => run(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = frame.w;
      canvas.height = frame.h;
      canvas.getContext('2d').drawImage(original, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      const candidate = await imageAsset(blob);
      if (!result.isConnected) return;
      result.replaceChildren();
      const img = node('img', undefined, result);
      img.alt = '切り出し候補';
      img.src = registerURL(assetBlob(candidate));
      const key = role.value;
      button(result, 'この切り出しを適用', () => run(() =>
        commit(draft => saveVisual(draft, key, candidate), slots[key] + 'を差し替えました。')));
    }));
    button(area, '切り出しをキャンセル', reset);
  }
}
