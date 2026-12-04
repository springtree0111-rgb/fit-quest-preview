import { bundledArt } from './bundled-art.mjs';
import { mountArtManager } from './art-manager.mjs';
import { validateAuthorPackage } from './author-validation.mjs';
import { APP_VERSION, MIME, exportPackage, MAX_PACKAGE_BYTES, publicLibrary, TYPES, validateLibrary, VISIBILITY } from './content-schema.mjs';
import { button, createMedia, field, jsonDownload, node, options } from './content-view.mjs';
import { unlocked } from './content-game.mjs';
import { meets } from './conditions.mjs';

export function mountManager(host, libraryStore, player, onChange) {
  let library;
  let media;
  let author = false;
  let busy = false;
  let staged;
  let limit = 60;
  node('h2', 'コンテンツ管理', host);
  const status = node('p', '読み込み中…', host);
  status.setAttribute('role', 'status');
  const tools = node('div', undefined, host);
  const filters = node('div', undefined, host);
  const results = node('div', undefined, host);
  const editor = node('div', undefined, host);

  async function run(operation) {
    if (busy) return;
    busy = true;
    try { await operation(); }
    catch (error) { status.textContent = error.message || 'コンテンツを処理できませんでした。'; }
    finally { busy = false; }
  }
  function reload(next) {
    library = next;
    onChange(next);
    staged = undefined;
    confirmImport.hidden = true;
    media?.clear();
    media = createMedia(next);
    editor.replaceChildren();
    renderList();
    art.refresh();
  }
  async function commit(next) {
    reload(await libraryStore.commit(library.revision, next));
    status.textContent = 'コンテンツを保存しました。';
  }

  const mode = button(tools, 'ネタバレ防止を解除', () => {
    if (!author && !confirm('未解放の名前、台詞、画像などを表示しますか？')) return;
    author = !author;
    mode.textContent = author ? 'ネタバレ防止を有効にする' : 'ネタバレ防止を解除';
    editor.replaceChildren();
    renderList();
    art.refresh();
  });
  const art = mountArtManager(tools, { library: () => library, player, author: () => author, run, commit, status });
  button(tools, '新規作成', () => edit({
    id: 'new-' + crypto.randomUUID(), type: 'item', name: '新しいコンテンツ',
    enabled: true, visibility: 'hidden', unlock: { op: 'any', conditions: [] }, data: {},
  }));
  button(tools, '全体を検証', () => run(() => {
    validateLibrary(library);
    status.textContent = '検証成功 · ' + library.entries.length + '件';
  }));
  button(tools, 'パッケージを出力', () => {
    if (confirm('非公開素材を含む場合があります。ファイルを端末に保存しますか？')) {
      jsonDownload('fitquest-content.json', exportPackage(library, 'export-' + crypto.randomUUID()));
    }
  });
  button(tools, '公開用JSONを出力', () => run(() => {
    const approved = publicLibrary(library);
    if (confirm('公開用 ' + approved.entries.length + '件を出力しますか？')) {
      jsonDownload('fitquest-content-public.json', exportPackage(approved, 'export-' + crypto.randomUUID()));
    }
  }));
  button(tools, '更新前の状態に復元', () => run(async () => {
    if (!confirm('直前のコンテンツ更新を取り消しますか？')) return;
    await libraryStore.restore(library.revision);
    const restored = await libraryStore.read();
    status.textContent = restored.revision === library.revision ? '更新前のバックアップはありません。' : 'コンテンツを復元しました。';
    reload(restored);
  }));
  const mediaBatch = field(tools, '画像・音声・動画を一括登録');
  mediaBatch.type = 'file';
  mediaBatch.multiple = true;
  mediaBatch.accept = MIME.join(',');
  mediaBatch.onchange = () => run(async () => {
    const files = [...mediaBatch.files];
    mediaBatch.value = '';
    if (!files.length) return;
    if (files.length > 30 || files.reduce((size, item) => size + item.size, 0) > 16 * 1048576 ||
        files.some(item => !MIME.includes(item.type) || item.size > 8 * 1048576 || item.size === 0)) {
      throw new Error('対応する素材を30件、各8 MiB、合計16 MiB以下で選択してください。');
    }
    if (!confirm(files.length + '件を端末内の非公開素材として登録しますか？')) return;
    const entries = [];
    for (const file of files) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(new Error('素材を読み取れません。'));
        reader.readAsDataURL(file);
      });
      entries.push({ id: 'local-' + crypto.randomUUID(), type: 'media', name: file.name.slice(0, 160),
        enabled: true, visibility: 'hidden', data: { scope: 'local', mime: file.type, base64: data } });
    }
    await commit({ ...library, entries: [...library.entries, ...entries] });
  });
  const file = field(tools, 'JSONパッケージ', 'input');
  file.type = 'file';
  file.accept = '.json,application/json';
  const confirmImport = button(tools, '件数を確認して取り込む', () => run(async () => {
    const plan = staged;
    if (!plan || !confirm(`追加 ${plan.added}件、更新 ${plan.updated}件を取り込みますか？`)) return;
    await commit(plan.next);
    confirmImport.hidden = true;
  }));
  confirmImport.hidden = true;
  file.addEventListener('change', () => run(async () => {
    staged = undefined;
    confirmImport.hidden = true;
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    if (selected.size > MAX_PACKAGE_BYTES) throw new Error('パッケージは24 MiB以下にしてください。');
    const report = validateAuthorPackage(await selected.text(), library);
    if (report.errors.length) {
      status.textContent = 'エラー ' + report.errors.join(' ・ ');
      return;
    }
    staged = report.plan;
    status.textContent = '検証成功 · ' + report.information.join(' ・ ') +
      (report.warnings.length ? ' ・ 警告 ' + report.warnings.join(' ・ ') : '');
    confirmImport.hidden = false;
  }));
  const search = field(filters, '検索');
  search.type = 'search';
  const type = field(filters, '種類', 'select');
  options(type, [['', 'すべて'], ...Object.entries(TYPES)]);
  const enabled = field(filters, '状態', 'select');
  options(enabled, [['', 'すべて'], ['enabled', '有効'], ['disabled', '無効'], ['deleted', '削除済み']]);
  for (const input of [search, type, enabled]) input.addEventListener('input', () => { limit = 60; renderList(); });

  function renderList() {
    if (!library) return;
    results.replaceChildren();
    const information = node('details', undefined, results);
    node('summary', 'コンテンツ更新情報', information);
    node('p', 'アプリ ' + APP_VERSION, information);
    const assets = library.entries.filter(entry => entry.type === 'media' && !entry.deleted);
    const bytes = assets.reduce((size, item) => size + Math.floor((item.data.base64?.length ?? 0) * 3 / 4), 0);
    node('p', '素材 約 ' + (bytes / 1024).toFixed(1) + ' KiB ・ 未取得 ' +
      assets.filter(item => item.data.scope === 'public' && item.data.availability === 'pending' && !bundledArt(item)).length + '件', information);
    for (const [id, version] of Object.entries(library.packages)) {
      const info = library.packageInfo?.[id];
      const details = [author ? id : '導入済みパッケージ', '版 ' + version, info && '最低対応 ' + info.appMin].filter(Boolean);
      node('p', details.join(' ・ '), information);
    }
    for (const update of [...(library.updates ?? [])].reverse()) node('p',
      '更新履歴 ・ 版 ' + update.version + ' ・ 追加 ' + update.added + '件 ・ 更新 ' + update.updated + '件', information);
    node('p', '登録 ' + library.entries.filter(entry => !entry.deleted).length + '件', results);
    let hidden = 0;
    let displayed = 0;
    let hasMore = false;
    for (const entry of library.entries) {
      const visible = unlocked(entry, player()) && entry.enabled && !entry.deleted;
      if (!author && !visible) { hidden++; continue; }
      const state = entry.deleted ? 'deleted' : entry.enabled ? 'enabled' : 'disabled';
      if ((type.value && type.value !== entry.type) || (enabled.value && enabled.value !== state) ||
          (search.value && !entry.name.toLowerCase().includes(search.value.trim().toLowerCase()))) continue;
      if (displayed++ >= limit) { hasMore = true; break; }
      const card = node('article', undefined, results);
      node('h3', entry.name, card);
      node('p', TYPES[entry.type] + (state === 'enabled' ? '' : ' · ' + (entry.deleted ? '削除済み' : '無効')), card);
      button(card, 'プレビュー', () => preview(entry));
      if (!author) continue;
      button(card, '編集', () => edit(entry, entry.id));
      button(card, '複製', () => {
        const duplicate = structuredClone(entry);
        duplicate.id = 'copy-' + crypto.randomUUID();
        duplicate.name = ('複製 ' + duplicate.name).slice(0, 160);
        duplicate.deleted = false;
        edit(duplicate);
      });
      button(card, entry.enabled && !entry.deleted ? '無効化' : '有効化', () => run(() =>
        replace({ ...entry, enabled: !entry.enabled || Boolean(entry.deleted), deleted: false }, entry.id)));
      if (!entry.deleted) button(card, '削除', () => run(() => {
        if (confirm('この項目を一覧とゲームから削除しますか？')) {
          return replace({ ...entry, enabled: false, deleted: true }, entry.id);
        }
      }));
    }
    if (hidden) node('p', 'ネタバレ防止で一部の項目を非表示にしています。', results);
    if (hasMore) button(results, 'さらに表示', () => { limit += 60; renderList(); });
  }

  async function replace(entry, original) {
    if (!entry || (original && (entry.id !== original || entry.type !== library.entries.find(item => item.id === original)?.type))) {
      throw new Error('編集中の項目のIDや種類は変更できません。');
    }
    if (!original && library.entries.some(item => item.id === entry.id)) throw new Error('コンテンツIDが重複しています。');
    await commit({ ...library, entries: original ? library.entries.map(item => item.id === original ? entry : item) : [...library.entries, entry] });
  }

  function edit(entry, original) {
    editor.replaceChildren();
    node('h3', original ? 'コンテンツを編集' : '新規コンテンツ', editor);
    const input = field(editor, 'コンテンツJSON', 'textarea');
    input.rows = 16;
    input.spellcheck = false;
    input.value = JSON.stringify(entry, null, 2);
    button(editor, '保存', () => run(() => {
      let parsed;
      try { parsed = JSON.parse(input.value); }
      catch { throw new Error('編集内容は有効なJSONにしてください。'); }
      return replace(parsed, original);
    }));
    button(editor, '閉じる', () => editor.replaceChildren());
    input.focus();
  }

  function preview(entry) {
    media.clear();
    editor.replaceChildren();
    node('h3', entry.name, editor);
    const allow = item => author || unlocked(item, player());
    const content = node('div', undefined, editor);
    function scene(index) {
      content.replaceChildren();
      const page = entry.type === 'scenario' ? entry.data.scenes[index] : entry.data;
      if (!author && !meets(page.unlock, player(), entry.id)) {
        node('p', 'このシーンは未解放です。', content);
        return;
      }
      node('p', page.text ?? page.description ?? VISIBILITY[entry.visibility], content);
      for (const key of ['asset', 'background', 'portrait', 'expression', 'pose', 'illustration', 'bgm', 'sound', 'voice']) {
        media.show(content, page[key], allow);
      }
      if (entry.type === 'media') media.show(content, entry.id, allow);
      if (entry.type === 'scenario' && entry.data.scenes[index + 1]) button(content, '次のシーン', () => scene(index + 1));
    }
    scene(0);
    button(editor, '閉じる', () => editor.replaceChildren());
    editor.scrollIntoView({ block: 'nearest' });
  }

  tools.inert = true;
  run(async () => {
    reload(await libraryStore.read());
    tools.inert = false;
    status.textContent = 'アプリ ' + APP_VERSION;
  });
  return () => { media?.clear(); art.dispose(); };
}
