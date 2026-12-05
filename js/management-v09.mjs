import { restoreBase } from './avatar-base.mjs';
import { practicalPayload } from './practical-migration.mjs';
import { encryptBackup, decryptBackup, encryptedFile } from './backup-crypto.mjs';
import { compareLineage, deviceLabelKey, lineageOf } from './lineage.mjs';
import { APP_VERSION } from './content-schema.mjs';
import { createMemorySync, previewMerge, withWorkoutIds } from './sync-model.mjs';
import { fresh } from './storage.mjs';
import { button, field, jsonDownload, node, options } from './content-view.mjs';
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
  const device = field(host, '端末名');
  device.maxLength = 40;
  device.value = localStorage.getItem(deviceLabelKey) ?? '';
  device.onchange = () => localStorage.setItem(deviceLabelKey, device.value.trim());
  const guidance = node('p', '', host);
  const tracker = 'fitquest-preview:backup-tracking';
  const track = () => { try { return JSON.parse(localStorage.getItem(tracker)) ?? {}; } catch { return {}; } };
  const interval = field(host, 'バックアップ推奨間隔（日）');
  interval.type = 'number'; interval.min = 1; interval.max = 90; interval.value = track().days ?? 7;
  const dateString = time => time ? new Date(time).toLocaleString('ja-JP') : '記録なし';
  function updateGuidance() {
    const current = track();
    const state = getSnapshot().state;
    const head = state?.lineage?.head ?? null;
    const changed = head !== current.head || state?.revision !== current.revision;
    const aging = !current.exported || Date.now() - current.exported >= (current.days ?? 7) * 86400000;
    guidance.textContent = '前回の書き出し操作 ' + dateString(current.exported) + ' ・ 最終復元 ' + dateString(current.restored) +
      ' ・ ' + (changed ? '書き出し後の変更あり、または初回' : 'プレイヤーの変更なし') +
      (aging ? ' ・ バックアップ推奨時期' : '') + '。保存先のファイルはご自身で確認してください。';
  }
  function note(data) {
    try { localStorage.setItem(tracker, JSON.stringify({ ...track(), ...data })); }
    catch { /* 書き出し・復元の結果は端末別の案内を保存できなくても有効。 */ }
    updateGuidance();
  }
  interval.onchange = () => {
    if (interval.checkValidity() && interval.valueAsNumber) note({ days: interval.valueAsNumber });
  };
  updateGuidance();
  const format = field(host, '書き出し方式', 'select');
  options(format, [['encrypted', '暗号化（既定）'], ['plain', '平文JSON（互換）']]);
  const practical = checkbox(host, '正式移行準備用：履歴・測定・種目設定だけを出力');
  const pictures = checkbox(host, 'アバター画像を含める');
  const media = checkbox(host, 'コンテンツに同梱された素材を含める');
  const photos = checkbox(host, '非公開の身体写真を含める');
  const secrets = node('div', undefined, host);
  const first = field(secrets, '書き出し用パスワード');
  const again = field(secrets, '書き出し用パスワードの再入力');
  for (const input of [first, again]) { input.type = 'password'; input.autocomplete = 'new-password'; input.maxLength = 1024; }
  const reveal = checkbox(secrets, '書き出し用パスワードを表示');
  reveal.onchange = () => { for (const input of [first, again]) input.type = reveal.checked ? 'text' : 'password'; };
  format.onchange = () => {
    secrets.hidden = format.value === 'plain';
    if (secrets.hidden) first.value = again.value = '';
  };
  node('p', 'パスワードを忘れると復号できません。平文JSONは第三者も内容を閲覧できます。', host);
  const status = node('p', '', host); status.setAttribute('role', 'status');
  let busy = false;
  const run = async action => {
    if (busy) return;
    busy = true;
    host.setAttribute('aria-busy', 'true');
    try { await action(); }
    catch (error) {
      status.textContent = error instanceof SyntaxError ? '有効なバックアップファイルを選んでください。' :
        error instanceof RangeError ? '端末で処理できる容量を超えました。素材を外すか、区分別に処理してください。' : error.message;
    } finally {
      busy = false;
      host.removeAttribute('aria-busy');
    }
  };
  async function sources() {
    const [library, studio] = await Promise.all([getLibrary(), getStudio()]);
    if (!library || !studio) throw new Error('端末内の保存領域を開けません。');
    return [library, studio];
  }
  const selected = () => ({ images: !practical.checked && pictures.checked, media: !practical.checked && media.checked, photos: !practical.checked && photos.checked });
  button(host, '推定ファイル容量を確認', () => run(async () => {
    const [content, avatar] = await sources();
    const [library, studio] = await Promise.all([content.read(), avatar.read()]);
    const filtered = filterStudio(studio, selected());
    const imageBytes = Object.values(filtered.assets).reduce((n, a) => n + (a.bytes?.length ?? a.blob?.size ?? 0), 0);
    const estimated = new TextEncoder().encode(JSON.stringify({
      library: filterLibrary(library, media.checked), studio: { ...filtered, assets: {} }, player: getSnapshot().state,
    })).length + Math.ceil(imageBytes * 4 / 3) + 1024;
    status.textContent = '推定 約 ' + mib(estimated) + '。上限170 MiB。端末によっては素材を外すか区分別の書き出しが必要です。';
  }));
  button(host, '移行ファイルを書き出す', () => run(async () => {
    const selection = selected();
    const encrypt = format.value === 'encrypted';
    const password = first.value;
    const matching = password === again.value;
    first.value = again.value = '';
    if (encrypt && (!matching || [...password].length < 12)) throw new Error('一致する12文字以上のパスワードを入力してください。');
    if (!encrypt && !confirm('第三者も閲覧できる平文JSONを作成しますか？')) return;
    if (selection.photos && !confirm('非公開の身体写真をこのファイルに含めますか？')) return;
    const player = getSnapshot().state;
    if (!player) throw new Error('プレイヤー保存が破損しています。元のJSONを出力してください。');
    status.textContent = 'バックアップデータを準備中…';
    const [content, avatar] = await sources();
    const [library, studio] = await Promise.all([content.read(), avatar.read()]);
    const source = practical.checked ? practicalPayload(player, studio) : { player, library, studio };
    const normalized = await withWorkoutIds(source.player);
    if (!practical.checked) normalized.lineage = await lineageOf(player);
    const payload = { player: normalized, library: filterLibrary(source.library, selection.media),
      studio: await exportStudio(filterStudio(source.studio, selection), true) };
    const archive = await makeTransfer(payload, selection, undefined, { app: APP_VERSION, device: device.value.trim() });
    if (encrypt) {
      status.textContent = '暗号化中…';
      const file = await encryptBackup(archive, password);
      if (!host.isConnected) return;
      downloadBlob('fitquest-preview-backup.fqbackup', file);
    } else {
      if (!host.isConnected) return;
      jsonDownload('fitquest-preview-transfer.json', archive);
    }
    if (!practical.checked) note({ exported: Date.now(), revision: player.revision, head: player.lineage?.head ?? null });
    status.textContent = '書き出しを開始しました。約 ' + mib(archive.bytes) + '。保存先のファイルを確認してください。';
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
  input.type = 'file'; input.accept = '.json,.fqbackup,application/json,application/octet-stream';
  const restore = node('div', undefined, host);
  input.onchange = () => run(async () => {
    const file = input.files?.[0];
    input.value = '';
    restore.replaceChildren();
    if (!file) return;
    if (!await encryptedFile(file)) { await stage(file, false); return; }
    const password = field(restore, '復号用パスワード');
    password.type = 'password'; password.maxLength = 1024;
    const visible = checkbox(restore, '復号用パスワードを表示');
    visible.onchange = () => { password.type = visible.checked ? 'text' : 'password'; };
    const decrypt = button(restore, '復号して確認', () => run(async () => {
      const secret = password.value;
      password.value = '';
      status.textContent = '復号と整合性を確認中…';
      password.disabled = decrypt.disabled = true;
      try { await stage(await decryptBackup(file, secret), true); }
      finally { password.disabled = decrypt.disabled = false; }
    }));
    button(restore, '取り込みをキャンセル', () => { if (!busy) { restore.replaceChildren(); status.textContent = ''; } });
    password.focus();
  });
  async function stage(file, encrypted) {
    status.textContent = 'ファイルと素材を検証中…';
    const { payload, selection, metadata, createdAt, bytes } = await readTransfer(file);
    const incomingStudio = await importStudio(new Blob([JSON.stringify(payload.studio)]));
    if (!host.isConnected) return;
    restore.replaceChildren();
    status.textContent = '整合性確認済み ・ ' + dateString(createdAt) + ' ・ 約 ' + mib(bytes);
    const info = payload.player.lineage;
    node('p', '作成端末 ' + (metadata?.device || '未設定') + ' ・ アプリ ' + (metadata?.app || '旧形式') +
      ' ・ リビジョン ' + payload.player.revision + ' ・ ' + (encrypted ? '暗号化' : '平文'), restore);
    node('p', '最終筋トレ ' + (payload.player.history.at(-1)?.date || '記録なし') +
      ' ・ 最終保存 ' + dateString(info?.savedAt) + ' ・ 最終保存端末 ' + (info?.device || '未設定'), restore);
    const description = ['プレイヤー', '測定・アバターメタデータ', 'コンテンツ定義',
      selection.photos && '非公開写真', selection.images && 'アバター画像', selection.media && '同梱素材'].filter(Boolean);
    node('p', '内容 ' + description.join(' ・ '), restore);
    const observed = getSnapshot();
    const relation = compareLineage(observed.raw !== null && observed.state ? await lineageOf(observed.state) : null, info);
    const labels = { empty: '端末に既存の進行なし', identical: '同一データ', newer: '同一系統の新しいデータ',
      older: '同一系統の古いデータ', diverged: '共通の保存状態から別々に進行', different: '異なる保存系統',
      unknown: '系統または共通祖先を確認できません' };
    node('p', 'プレイヤーの比較結果 ・ ' + labels[observed.raw !== null && !observed.state ? 'unknown' : relation], restore);
    if (!['empty', 'identical', 'newer'].includes(relation)) node('p',
      '両方を別ファイルで保管し、復元する側を選んでください。進行・報酬は自動統合されません。', restore);
    const missing = incomingStudio.photos.some(row => !Object.hasOwn(incomingStudio.assets, row.asset)) ||
      incomingStudio.images.some(row => !Object.hasOwn(incomingStudio.assets, row.asset));
    if (missing) node('p', 'ファイルには参照先が同梱されていない画像があります。端末にある対応素材は維持します。', restore);
    button(restore, '取り込みをキャンセル', () => { if (!busy) { restore.replaceChildren(); status.textContent = ''; } });

    button(restore, 'プレイヤーを復元', () => run(async () => {
      if (getSnapshot().state?.session) throw new Error('筋トレ終了後に復元してください。');
      if (getSnapshot().raw !== observed.raw) throw new Error('確認後に端末のデータが変わりました。ファイルを選び直してください。');
      if (!confirm('プレイヤー進行を移行ファイルの内容に置き換えますか？')) return;
      if (!await replace(restorePlayer(payload.player, observed.raw === null ? null : observed.state))) {
        throw new Error('プレイヤーを復元できませんでした。');
      }
      status.textContent = 'プレイヤーを復元しました。';
      note({ restored: Date.now() });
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
      await repo.commit(current.revision, () => restoreBase(current, { ...incomingStudio, assets,
        photos: selection.photos ? incomingStudio.photos : current.photos }), true);
      note({ restored: Date.now() });
      status.textContent = '測定・アバターを復元しました。';
    }));
    button(restore, 'コンテンツを復元', () => run(async () => {
      if (getSnapshot().state?.session) throw new Error('筋トレ終了後に復元してください。');
      if (!confirm('移行ファイルのコンテンツで既存の同じIDを更新しますか？')) return;
      const [store] = await sources();
      const current = await store.read();
      onContent(await store.commit(current.revision, restoreLibrary(payload.library, current)));
      note({ restored: Date.now() });
      status.textContent = 'コンテンツを復元しました。';
    }));
  }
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
  function setBusy(value) {
    busy = value;
    for (const control of host.querySelectorAll('button')) control.disabled = value;
  }
  const run = async action => {
    if (busy) return;
    setBusy(true);
    try { await action(); }
    catch { status.textContent = '処理できませんでした。接続、配信データ、保存容量をご確認ください。'; }
    finally { setBusy(false); }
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
