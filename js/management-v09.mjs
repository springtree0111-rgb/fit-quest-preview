import { createMemorySync, previewMerge, withWorkoutIds } from './sync-model.mjs';
import { fresh } from './storage.mjs';
import { button, field, jsonDownload, node } from './content-view.mjs';
import { downloadBlob, exportStudio, importStudio } from './avatar-files.mjs';
import { filterLibrary, filterStudio, makeTransfer, readTransfer, restoreLibrary, restorePlayer } from './transfer.mjs';
import { readCheckpoint } from './data-recovery.mjs';
import { downloadMedia, fetchIndex, newerPackages, prepareUpdate } from './distribution.mjs';
import { clearMedia, listMedia, putMedia } from './media-cache.mjs';
import { presentation } from './content-game.mjs';
import { socialOf } from './social-state.mjs';

const mib = bytes => (bytes / 1048576).toFixed(2) + ' MiB';
const checkbox = (parent, name) => {
  const input = field(parent, name);
  input.type = 'checkbox';
  return input;
};

export function mountTransfer(host, getSnapshot, replace, getLibrary, getStudio, onContent, refresh) {
  node('h2', '端末移行・バックアップ', host);
  node('p', '転送はファイルで行います。編集する端末を切り替える前に、最新のファイルを書き出してください。', host);
  const pictures = checkbox(host, 'アバター画像を含める');
  const media = checkbox(host, 'コンテンツに同梱された素材を含める');
  const photos = checkbox(host, '非公開の身体写真を含める');
  const status = node('p', '', host); status.setAttribute('role', 'status');
  let busy = false;
  const run = async action => {
    if (busy) return;
    busy = true;
    try { await action(); }
    catch (error) { status.textContent = error instanceof SyntaxError ? '有効なバックアップJSONを選んでください。' : error.message; }
    finally { busy = false; }
  };
  async function sources() {
    const [library, studio] = await Promise.all([getLibrary(), getStudio()]);
    if (!library || !studio) throw new Error('端末内の保存領域を開けません。');
    return [library, studio];
  }
  button(host, '移行ファイルを書き出す', () => run(async () => {
    const selection = { images: pictures.checked, media: media.checked, photos: photos.checked };
    if (selection.photos && !confirm('非公開写真を含む暗号化されていないファイルを作成しますか？')) return;
    const player = getSnapshot().state;
    if (!player) throw new Error('プレイヤー保存が破損しています。元のJSONを出力してください。');
    const [content, avatar] = await sources();
    const [library, studio] = await Promise.all([content.read(), avatar.read()]);
    const payload = { player: await withWorkoutIds(player), library: filterLibrary(library, selection.media),
      studio: await exportStudio(filterStudio(studio, selection), true) };
    const archive = await makeTransfer(payload, selection);
    jsonDownload('fitquest-preview-transfer.json', archive);
    status.textContent = '移行ファイルを作成しました。 約 ' + mib(archive.bytes);
  }));
  button(host, '前回のプレイヤー復旧点を書き出す', () => run(async () => {
    const point = await readCheckpoint();
    if (!point?.raw) { status.textContent = '端末に復旧点はありません。'; return; }
    const file = new Blob([point.raw], { type: 'application/json' });
    downloadBlob('fitquest-preview-recovery-point.json', file);
    status.textContent = '互換JSONから復元できます。';
  }));
  button(host, '前回の測定・アバター復旧点に戻す', () => run(async () => {
    if (socialOf(getSnapshot().state ?? {}).privacy) throw new Error('画像と測定の復元にはプライバシーモードを解除してください。');
    if (!confirm('直前の測定・アバター復旧点に戻しますか？')) return;
    const [, repo] = await sources();
    const current = await repo.read();
    await repo.restore(current.revision);
    status.textContent = (await repo.read()).revision !== current.revision ? '復旧点に戻しました。' : '復旧点がありません。';
  }));
  mountSyncLab(host);
  const input = field(host, '移行ファイルを選ぶ');
  input.type = 'file'; input.accept = '.json,application/json';
  const restore = node('div', undefined, host);
  input.onchange = () => run(async () => {
    const file = input.files?.[0];
    input.value = '';
    restore.replaceChildren();
    if (!file) return;
    const { payload, selection, createdAt, bytes } = await readTransfer(file);
    const incomingStudio = await importStudio(new Blob([JSON.stringify(payload.studio)]));
    status.textContent = '整合性確認済み ・ ' + new Date(createdAt).toLocaleString('ja-JP') + ' ・ 約 ' + mib(bytes);
    const description = ['プレイヤー', '測定・アバターメタデータ', 'コンテンツ定義',
      selection.photos && '非公開写真', selection.images && 'アバター画像', selection.media && '同梱素材'].filter(Boolean);
    node('p', '内容 ' + description.join(' ・ '), restore);
    const existing = getSnapshot().state;
    if (getSnapshot().raw !== null && existing) {
      const here = await withWorkoutIds(existing);
      const incoming = new Map(payload.player.history.map(row => [row.id, row]));
      const differing = here.history.filter(row => JSON.stringify(incoming.get(row.id)) !== JSON.stringify(row)).length;
      if (differing || here.pt !== payload.player.pt) node('p',
        'この端末とファイルに差があります。両方で編集した場合は、それぞれのファイルを保管してから復元する側を選んでください。', restore);
    }

    button(restore, 'プレイヤーを復元', () => run(async () => {
      if (getSnapshot().state?.session) throw new Error('筋トレ終了後に復元してください。');
      if (!confirm('プレイヤー進行を移行ファイルの内容に置き換えますか？')) return;
      if (!await replace(restorePlayer(payload.player, getSnapshot().state))) throw new Error('プレイヤーを復元できませんでした。');
      status.textContent = 'プレイヤーを復元しました。';
      refresh();
    }));
    button(restore, '測定・アバターを復元', () => run(async () => {
      if (socialOf(getSnapshot().state ?? {}).privacy) throw new Error('画像と測定の復元にはプライバシーモードを解除してください。');
      if (!confirm('測定履歴とアバターを置き換えますか？ 写真を含まないファイルでは端末上の写真を維持します。')) return;
      const [, repo] = await sources();
      const current = await repo.read();
      const assets = { ...current.assets, ...incomingStudio.assets };
      if (!selection.photos) for (const photo of current.photos) {
        if (Object.hasOwn(current.assets, photo.asset)) assets[photo.asset] = current.assets[photo.asset];
      }
      await repo.commit(current.revision, () => ({ ...incomingStudio, assets,
        photos: selection.photos ? incomingStudio.photos : current.photos }), true);
      status.textContent = '測定・アバターを復元しました。';
    }));
    button(restore, 'コンテンツを復元', () => run(async () => {
      if (getSnapshot().state?.session) throw new Error('筋トレ終了後に復元してください。');
      if (!confirm('移行ファイルのコンテンツで既存の同じIDを更新しますか？')) return;
      const [store] = await sources();
      const current = await store.read();
      onContent(await store.commit(current.revision, restoreLibrary(payload.library, current)));
      status.textContent = 'コンテンツを復元しました。';
    }));
  });
}

export function mountDistribution(host, store, player, onContent, live) {
  node('h2', '公開コンテンツの更新と素材', host);
  const checkOnStart = checkbox(host, '起動時に更新を確認する');
  const preference = 'fitquest-preview:content-auto-check';
  checkOnStart.checked = localStorage.getItem(preference) !== 'off';
  checkOnStart.onchange = () => localStorage.setItem(preference, checkOnStart.checked ? 'on' : 'off');
  const status = node('p', '', host); status.setAttribute('role', 'status');
  const details = node('div', undefined, host);
  let busy = false;
  const run = async action => {
    if (busy) return;
    busy = true;
    try { await action(); }
    catch { status.textContent = '処理できませんでした。接続、配信データ、保存容量をご確認ください。'; }
    finally { busy = false; }
  };

  async function render(index) {
    if (!live()) return;
    const library = await store.read();
    const downloaded = await listMedia();
    if (!live()) return;
    details.replaceChildren();
    const updates = index ? newerPackages(index, library) : [];
    status.textContent = index ? '更新候補 ' + updates.length + '件' : '更新情報は取得されていません。';
    for (const row of updates) {
      const section = node('article', undefined, details);
      node('p', '公開パッケージ ・ ' + row.version + ' ・ ' + mib(row.bytes), section);
      button(section, '検証して取り込む', () => run(async () => {
        if (player()?.session) throw new Error();
        const current = await store.read();
        const plan = await prepareUpdate(row, current);
        if (!live() || player()?.session || !confirm('追加 ' + plan.added + '件、更新 ' + plan.updated + '件を取り込みますか？')) return;
        onContent(await store.commit(current.revision, plan.next));
        await render(index);
      }));
    }
    node('p', '取得済み素材 ' + mib(downloaded.reduce((sum, row) => sum + row.size, 0)), details);
    const visible = (index?.assets ?? []).flatMap(row => {
      const entry = library.entries.find(item => item.id === row.id && item.type === 'media' && item.data.scope === 'public');
      return entry && !socialOf(player()).privacy && presentation(entry, player()) === 'full' ? [[row, entry]] : [];
    });
    async function get(entries) {
      for (const [number, [row, entry]] of entries.entries()) {
        if (!live() || socialOf(player()).privacy) return;
        status.textContent = '取得中 ' + (number + 1) + ' / ' + entries.length;
        await putMedia(row.id, await downloadMedia(row, entry), row.sha256);
      }
      await render(index);
    }
    const needed = visible.filter(([row]) => !downloaded.some(item => item.id === row.id && item.sha256 === row.sha256));
    if (needed.length > 1) button(details, '表示中の素材を一括取得', () => run(() => get(needed)));
    for (const [row, entry] of visible) {
      const loaded = downloaded.some(item => item.id === row.id && item.sha256 === row.sha256);
      const line = node('p', entry.name + ' ・ ' + mib(row.bytes) + ' ・ ' + (loaded ? '取得済み' : '未取得'), details);
      button(line, loaded ? '再取得' : '取得', () => run(() => get([[row, entry]])));
    }
    button(details, '取得済み素材キャッシュを削除', () => run(async () => {
      if (!confirm('ダウンロードした公開素材を削除しますか？')) return;
      await clearMedia();
      await render(index);
    }));
    button(details, '端末内の保存容量を確認', () => run(async () => {
      const estimate = await navigator.storage?.estimate?.();
      status.textContent = estimate?.usage !== undefined ? 'ブラウザ推定容量 ' + mib(estimate.usage) +
        (estimate.quota ? ' / ' + mib(estimate.quota) : '') + '（同じサイトの保存領域全体）' : '端末の容量を取得できません。';
    }));
  }
  button(host, '公開コンテンツの更新を確認', () => run(async () => render(await fetchIndex())));
  void run(async () => render(await live.index));
}

function mountSyncLab(host) {
  const lab = node('details', undefined, host);
  node('summary', '同期検証（ダミーデータ）', lab);
  const status = node('p', '', lab);
  status.setAttribute('role', 'status');
  const backend = createMemorySync();
  backend.addAccount('dummy', 'demo');
  const online = checkbox(lab, '模擬接続中'); online.checked = true;
  online.onchange = () => backend.simulateOnline(online.checked);
  let tokenA = backend.authenticate('dummy', 'demo');
  const tokenB = backend.authenticate('dummy', 'demo');
  const show = action => {
    try { status.textContent = action(); }
    catch (error) { status.textContent = ({ offline: 'オフライン', auth: '認証が必要', conflict: '競合あり', quota: '容量不足' })[error.code] ?? '同期失敗'; }
  };
  button(lab, '端末Aで認証を失効', () => { backend.disconnect(tokenA); show(() => '認証が必要'); });
  button(lab, '端末Aで再認証', () => show(() => { tokenA = backend.authenticate('dummy', 'demo'); return '再認証しました。'; }));
  button(lab, '端末Aから保存', () => show(() => {
    const current = backend.read(tokenA);
    return '模擬保存 版 ' + backend.write(tokenA, current.revision, crypto.randomUUID(), fresh());
  }));
  button(lab, '2端末で同時保存', () => show(() => {
    const { revision } = backend.read(tokenA);
    backend.write(tokenA, revision, crypto.randomUUID(), fresh());
    backend.write(tokenB, revision, crypto.randomUUID(), fresh());
    return '模擬保存しました。';
  }));
  button(lab, '応答切断後の再送', () => show(() => {
    const { revision } = backend.read(tokenA);
    const key = crypto.randomUUID();
    const payload = fresh();
    backend.simulateLostResponse();
    try { backend.write(tokenA, revision, key, payload); } catch (error) { if (error.code !== 'offline') throw error; }
    return '再送後の版 ' + backend.write(tokenA, revision, key, payload);
  }));
  button(lab, 'ダミー記録の統合を確認', () => show(() => {
    const base = fresh();
    const through = (id, note) => ({ ...fresh(), history: [{ id, date: '2026/12/2', note,
      program: '上半身', sets: 1, details: [{ i: 0, w: 0, r: 10 }] }] });
    const result = previewMerge(base, through('device-a', 'A'), through('device-b', 'B'));
    return '模擬統合 ' + result.workouts + ' 件';
  }));
}
