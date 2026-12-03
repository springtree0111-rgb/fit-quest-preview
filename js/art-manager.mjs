import { bundledArt } from './bundled-art.mjs';
import { imageAsset } from './avatar-files.mjs';
import { cropFrame } from './avatar-visual.mjs';
import { artContexts, artRoles } from './character-art.mjs';
import { assetBlob } from './avatar-model.mjs';
import { validateAuthorPackage } from './author-validation.mjs';
import { exportPackage, MAX_PACKAGE_BYTES } from './content-schema.mjs';
import { button, field, jsonDownload, node, options } from './content-view.mjs';
import { publicContent } from './social-view.mjs';

const mib = 1048576;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const newId = () => 'art-' + crypto.randomUUID();
const installed = entry => Boolean(entry.data.base64 || bundledArt(entry));
const units = ['左', '上', '幅', '高さ'];
const recommended = role => ['icon', 'expression', 'mini'].includes(role) ? [512, 512] :
  ['event', 'pair', 'seasonal', 'gym', 'fantasy'].includes(role) ? [1536, 1024] : [1024, 1536];

async function fingerprint(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
}

function encode(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function mountArtManager(host, { library, player, author, run, commit, status }) {
  const panel = node('details', undefined, host);
  node('summary', '画像素材スタジオ', panel);
  const body = node('div', undefined, panel);
  const urls = new Set();
  const url = blob => {
    const address = URL.createObjectURL(blob);
    urls.add(address);
    return address;
  };
  const clear = () => { for (const address of urls) URL.revokeObjectURL(address); urls.clear(); };
  let generation = 0;

  function draw() {
    generation++;
    clear();
    body.replaceChildren();
    if (!panel.open || !library()) return;
    const entries = library().entries;
    const detailed = author();
    const characters = entries.filter(item => item.type === 'character' && (detailed || publicContent(entries, item, player())));
    const allowed = entry => detailed || publicContent(entries, entry, player());
    const images = entries.filter(entry => entry.type === 'media' && entry.data.mime.startsWith('image/') &&
      !entry.deleted && (allowed(entry) || entry.data.scope === 'local' && !entry.data.character) && (detailed || entry.data.art?.role !== 'source'));
    const owner = field(body, '素材の対象キャラクター', 'select');
    options(owner, [['', '共通素材'], ...characters.map(item => [item.id, item.name])]);
    const role = field(body, '素材の用途', 'select');
    const purposes = Object.entries(artRoles).filter(([key]) => key !== 'source');
    role.setAttribute('aria-label', '素材の用途');
    options(role, purposes);
    const context = field(body, '画像の表示場面', 'select');
    options(context, [['', '指定なし'], ...artContexts.map(key => [key, key])]);
    const affinity = field(body, '画像の最低親密度');
    affinity.type = 'number';
    affinity.min = '0';
    affinity.max = '100';
    const replacement = field(body, '差し替え先の素材ID', 'select');
    const list = node('div', undefined, body);
    if (characters.some(item => item.id === 'demo-character')) owner.value = 'demo-character';
    const selection = node('div', undefined, body);
    const file = field(selection, '画像を一括選択');
    file.type = 'file';
    file.multiple = true;
    file.accept = imageTypes.join(',');
    const drop = node('p', '画像をここにドロップできます。各8 MiB・4096 px・1,200万画素まで。', selection);
    drop.className = 'art-drop';
    const queue = node('div', undefined, selection);
    const filter = field(body, '素材一覧の用途', 'select');
    options(filter, [['', 'すべて'], ...Object.entries(artRoles)]);
    const stateFilter = field(body, '素材の登録状態', 'select');
    options(stateFilter, [['', 'すべて'], ['ready', '登録済み'], ['pending', '未登録'], ['unused', '参照なし']]);
    const missing = node('div', undefined, body);
    const batchInput = field(body, '画像素材JSONを取り込む');
    batchInput.type = 'file';
    batchInput.accept = '.json,application/json';
    const references = new Map();
    const imageIds = new Set(images.map(entry => entry.id));
    for (const entry of entries.filter(item => !item.deleted)) {
      function scan(value) {
        if (typeof value === 'string') {
          if (imageIds.has(value)) {
            if (!references.has(value)) references.set(value, new Set());
            references.get(value).add(entry);
          }
        } else if (value && typeof value === 'object') Object.values(value).forEach(scan);
      }
      // Do not scan embedded files or prose.
      const { base64, text, description, ...data } = entry.data;
      scan(data);
    }
    function refreshList() {
      const rows = images.filter(entry => (entry.data.character ?? '') === owner.value &&
        (!filter.value || entry.data.art?.role === filter.value) &&
        (stateFilter.value !== 'ready' || installed(entry)) &&
        (stateFilter.value !== 'pending' || !installed(entry)) &&
        (stateFilter.value !== 'unused' || !references.has(entry.id) &&
          (!entry.data.character || !entry.data.art || entry.data.art.role === 'source')));
      list.replaceChildren();
      node('p', '該当 ' + rows.length + '件（先頭100件）', list);
      for (const item of rows.slice(0, 100)) {
        const detail = node('details', undefined, list);
        node('summary', item.id + ' ・ ' + (artRoles[item.data.art?.role] ?? '画像') +
          ' ・ ' + (installed(item) ? '登録済み' : '未登録'), detail);
        const uses = [...(references.get(item.id) ?? [])].filter(allowed);
        node('p', uses.length ? '参照先 ' + uses.map(value => value.id).join('、') :
          item.data.character && item.data.art && item.data.art.role !== 'source' ? 'キャラクターの場面選択に使用' : '表示できる参照先なし', detail);
        let preview;
        detail.addEventListener('toggle', () => {
          if (detail.open && !preview && installed(item)) {
            preview = node('img', undefined, detail);
            preview.className = 'art-preview';
            preview.alt = '素材の拡大表示';
            preview.src = item.data.base64
              ? url(new Blob([Uint8Array.from(atob(item.data.base64), char => char.charCodeAt(0))], { type: item.data.mime }))
              : bundledArt(item);
          }
        });
      }
      missing.replaceChildren();
      const targets = rows.filter(entry => !installed(entry));
      if (targets.length) node('p', '不足 ' + targets.length + '件', missing);
    }
    function refreshTargets() {
      replacement.replaceChildren();
      options(replacement, [['', '新しい素材'], ...images.filter(item => (item.data.character ?? '') === owner.value &&
        item.data.art?.role !== 'source').map(item => [item.id, item.id])]);
      refreshList();
    }
    for (const input of [filter, stateFilter]) input.addEventListener('change', refreshList);
    owner.addEventListener('change', refreshTargets);
    refreshTargets();

    function requestRows(rows) {
      return rows.map(({ id, data }) => {
        const character = characters.find(item => item.id === data.character);
        const profile = entries.find(item => item.id === character?.data.profile && allowed(item));
        const art = data.art ?? {};
        return { id, role: art.role, context: art.context, characterId: character?.id,
          appearance: profile?.data.text, bodyType: profile?.data.bodyType,
          referenceIds: [character?.data.portrait, ...images.filter(item => item.data.character === character?.id &&
            installed(item) && ['standing', 'source'].includes(item.data.art?.role)).map(item => item.id)].filter(Boolean),
          outfit: art.outfit, expression: art.expression, pose: art.pose, composition: artRoles[art.role] ?? '画像',
          background: ['gym', 'fantasy', 'event', 'seasonal'].includes(art.role) ? '場面に合わせる' : '透明',
          resolution: recommended(art.role), priority: ['standing', 'rpg'].includes(art.role) ? '高' : '通常',
          fallback: images.some(item => item.data.character === data.character && installed(item) && item.data.art?.role === 'standing') };
      });
    }
    button(body, '不足素材レポートを書き出す', () => {
      const rows = images.filter(item => !installed(item));
      jsonDownload('fitquest-missing-art.json', detailed ? { count: rows.length, requests: requestRows(rows) } :
        { count: rows.length, requests: requestRows(rows.filter(item => !item.data.character ||
          characters.some(character => character.id === item.data.character))) });
    });
    button(body, '画像素材JSONを書き出す', () => run(() => {
      if (!detailed) throw new Error('原本を含む書き出しは、ネタバレ防止を解除してから行ってください。');
      if (!confirm('画像と原本を平文の非公開JSONに書き出しますか？')) return;
      const payload = exportPackage({ entries: images.filter(item => item.data.scope === 'local') }, 'art-export-' + crypto.randomUUID());
      if (new Blob([JSON.stringify(payload)]).size > MAX_PACKAGE_BYTES) {
        throw new Error('画像素材JSONの上限24 MiBを超えます。暗号化バックアップを利用してください。');
      }
      jsonDownload('fitquest-art-private.json', payload);
    }));
    batchInput.onchange = () => run(async () => {
      const input = batchInput.files[0];
      batchInput.value = '';
      if (!input) return;
      if (input.size > MAX_PACKAGE_BYTES) throw new Error('素材JSONは24 MiB以下にしてください。');
      const report = validateAuthorPackage(await input.text(), library());
      if (report.errors.length) throw new Error('素材JSONを検証できません。形式・参照先・画像寸法を確認してください。');
      const original = new Map(library().entries.map(entry => [entry.id, entry]));
      const prepared = report.plan.next.entries.filter(entry => original.get(entry.id) !== entry);
      if (prepared.some(entry => entry.type !== 'media' || !entry.data.mime.startsWith('image/') || entry.data.scope !== 'local')) {
        throw new Error('画像素材スタジオには端末内画像のみ取り込めます。');
      }
      if (confirm(`追加 ${report.plan.added}件、更新 ${report.plan.updated}件を取り込みますか？`)) await commit(report.plan.next);
    });

    function load(files) {
      const current = ++generation;
      queue.replaceChildren();
      if (!files.length) return;
      if (files.length > 30 || files.reduce((total, item) => total + item.size, 0) > 16 * mib ||
          files.some(item => item.size > 8 * mib || !item.size)) throw new Error('画像を30枚、各8 MiB、合計16 MiB以内で選んでください。');
      return stage(files, current);
    }
    file.onchange = () => run(() => load([...file.files]));
    drop.ondragover = event => event.preventDefault();
    drop.ondrop = event => {
      event.preventDefault();
      const files = [...event.dataTransfer.files];
      return run(() => load(files));
    };

    async function stage(files, current) {
      const rows = [];
      for (const item of files) {
        const image = await imageAsset(item, { preserve: true });
        if (current !== generation || !queue.isConnected) return;
        const address = url(assetBlob(image));
        const article = node('article', undefined, queue);
        const preview = node('img', undefined, article);
        preview.className = 'art-preview';
        preview.alt = '登録候補';
        preview.src = address;
        node('p', image.width + ' × ' + image.height + ' px', article);
        const crop = node('details', undefined, article);
        node('summary', '画像シートの切り出し', crop);
        const frame = units.map((key, index) => {
          const control = field(crop, '切り出し ' + key);
          control.type = 'number';
          control.value = [0, 0, image.width, image.height][index];
          return control;
        });
        const candidate = node('img', undefined, crop);
        candidate.className = 'art-preview';
        candidate.alt = '切り出し候補';
        candidate.hidden = true;
        const category = field(article, 'この画像の用途', 'select');
        options(category, [['', '一括設定を使用'], ...purposes]);
        const row = { image, crops: [], category };
        rows.push(row);
        const cutStatus = node('p', '', crop);
        button(crop, '切り出しを候補に追加', () => run(async () => {
          await preview.decode();
          const [x, y, w, h] = frame.map(input => input.valueAsNumber);
          const rect = cropFrame(x, y, w, h, image.width, image.height);
          const canvas = document.createElement('canvas');
          canvas.width = rect.w;
          canvas.height = rect.h;
          canvas.getContext('2d').drawImage(preview, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
          const asset = await imageAsset(await new Promise(resolve => canvas.toBlob(resolve)), { preserve: true });
          if (current !== generation) return;
          if (row.crops.length >= 20) throw new Error('切り出し候補は1枚につき20件までです。');
          row.crops.push(asset);
          candidate.hidden = false;
          candidate.src = url(assetBlob(asset));
          cutStatus.textContent = row.crops.length + '件の切り出し候補';
        }));
        button(crop, '切り出し候補を取り消す', () => {
          row.crops = [];
          candidate.hidden = true;
          cutStatus.textContent = '';
        });
        async function rgba() {
          await preview.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(preview, 0, 0);
          return ctx.getImageData(0, 0, image.width, image.height).data;
        }
        button(crop, '透過の輪郭から切り出し枠を推定', () => run(async () => {
          const bytes = await rgba();
          let left = image.width;
          let top = image.height;
          let right = -1;
          let bottom = -1;
          for (let i = 3; i < bytes.length; i += 4) {
            if (!bytes[i]) continue;
            const pixel = (i - 3) / 4;
            const x = pixel % image.width;
            const y = Math.floor(pixel / image.width);
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
          }
          if (right < 0 || (left === 0 && top === 0 && right === image.width - 1 && bottom === image.height - 1)) {
            cutStatus.textContent = '透過から範囲を特定できません。枠を手動で調整してください。';
            return;
          }
          [left, top, right - left + 1, bottom - top + 1].forEach((value, i) => { frame[i].value = value; });
          cutStatus.textContent = '透過ピクセルを基に枠を設定しました。';
        }));
        button(article, '透過を確認する', () => run(async () => {
          const bytes = await rgba();
          let transparent = false;
          for (let i = 3; i < bytes.length && !transparent; i += 4) transparent = bytes[i] < 255;
          node('p', transparent ? '透過ピクセルあり' : '透過ピクセルなし', article);
        }));
      }
      const compress = field(queue, '大きい画像を縮小する（長辺1600px）');
      compress.type = 'checkbox';
      button(queue, '画像候補を確認して登録', () => run(async () => {
        const replacing = images.find(entry => entry.id === replacement.value);
        const count = rows.reduce((sum, row) => sum + (row.crops.length || 1), 0);
        if (replacing && count !== 1) throw new Error('差し替え時は候補を1枚にしてください。');
        if (count > 30) throw new Error('一度に登録する画像は30枚までです。');
        if (!confirm(count + '件を端末内の画像として保存しますか？')) return;
        const result = [...library().entries];
        let addedBytes = 0;
        let skipped = 0;
        async function add(image, art, id, previous, characterId = owner.value) {
          const hash = await fingerprint(image.bytes);
          const duplicate = result.find(entry => !entry.deleted && entry.data.base64 && entry.data.art?.hash === hash &&
            (entry.data.character ?? '') === characterId && entry.data.art.role === art.role &&
            entry.data.art.context === art.context && entry.data.art.affinity === art.affinity);
          if (!previous && duplicate) { skipped++; return duplicate.id; }
          addedBytes += image.bytes.length;
          if (addedBytes > 16 * mib) throw new Error('保存候補は合計16 MiBまでです。');
          const base64 = await encode(assetBlob(image));
          const entry = { ...(previous ?? { id, type: 'media', name: id + '.' + image.mime.split('/')[1].replace('jpeg', 'jpg'),
            enabled: true, visibility: 'hidden' }), data: { ...previous?.data, scope: 'local', mime: image.mime,
              availability: 'installed', base64, ...(characterId ? { character: characterId } : {}), art: { ...art, hash } } };
          if (previous) result[result.indexOf(previous)] = entry;
          else result.push(entry);
          return id;
        }
        for (const row of rows) {
          const art = { role: row.category.value || role.value, ...(context.value ? { context: context.value } : {}),
            ...(affinity.value ? { affinity: affinity.valueAsNumber } : {}), ...replacing?.data.art };
          const staged = row.crops.length ? row.crops : [row.image];
          if (row.crops.length || replacing || compress.checked) {
            art.source = await add(row.image, { role: 'source' }, newId());
          }
          for (const image of staged) {
            const prepared = compress.checked ? await smaller(image, url) :
              row.crops.length ? image : await imageAsset(assetBlob(image));
            await add(prepared, art, replacing?.id ?? newId(), replacing);
          }
        }
        if (current !== generation) return;
        await commit({ ...library(), entries: result });
        status.textContent = '画像素材を保存しました。重複のため省略 ' + skipped + '件。';
      }));
    }
  }
  panel.addEventListener('toggle', draw);
  return { refresh: draw, dispose: () => { generation++; clear(); } };
}

async function smaller(image, url) {
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  if (scale === 1) return imageAsset(assetBlob(image));
  const preview = new Image();
  preview.src = url(assetBlob(image));
  await preview.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
  return imageAsset(await new Promise(resolve => canvas.toBlob(resolve, image.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9)), { preserve: true });
}
