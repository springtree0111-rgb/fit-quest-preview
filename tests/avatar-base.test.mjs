import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyBase, baseAsset, baseKeys, defaultFixed, restoreBase } from '../js/avatar-base.mjs';
import { approveImage, displayedImage, emptyStudio, generationRequest, latestImage, restoreImage, updateStatus, validStudio } from '../js/avatar-model.mjs';
import { clearUnused } from '../js/avatar-store.mjs';
import { parsePackage } from '../js/content-schema.mjs';
import { filterStudio } from '../js/transfer.mjs';
import { fresh } from '../js/storage.mjs';
import { saveVisual } from '../js/avatar-visual.mjs';

const image = value => ({ bytes: Uint8Array.of(value), mime: 'image/png', width: 224, height: 745 });
const design = id => ({ id, version: '1.0.0', assets: Object.fromEntries(baseKeys.map(key => [key, image(1)])), fixed: defaultFixed });
const date = '2026-12-01';

test('基準は正面・側面・背面と顔を固定し、履歴・素材の掃除や旧バックアップの復元で失われない', () => {
  const player = fresh();
  const studio = emptyStudio(date);
  const old = generationRequest(studio, player, 'real', 'front', date, 'old-real', true);
  studio.requests.push({ ...old, status: 'generated', asset: 'prior-real' });
  studio.assets['prior-real'] = image(2);
  approveImage(studio, old.id, date);
  applyBase(studio, design('dummy-base'), date);
  assert.equal(studio.images.length, 1);
  assert.equal(latestImage(studio, 'real', 'front'), undefined);
  assert.ok(validStudio(studio));
  for (const view of ['front', 'side', 'back']) assert.equal(baseAsset(studio, view), 'dummy-base-1.0.0-' + view);
  assert.throws(() => applyBase(studio, design('second'), date), /登録済み/);
  assert.equal(Object.keys(clearUnused(studio).assets).length, 12);
  const next = restoreBase(studio, emptyStudio(date));
  assert.equal(next.base.id, studio.base.id);
  assert.equal(Object.keys(next.assets).length, 11);
  const conflicting = structuredClone(studio);
  conflicting.assets[baseAsset(studio, 'reference')] = image(9);
  assert.throws(() => restoreBase(studio, conflicting), /異なる素材/);
  restoreImage(studio, studio.images[0].id, date);
  assert.equal(latestImage(studio, 'real', 'front').asset, 'prior-real');
  assert.equal(latestImage(studio, 'game', 'front'), undefined);
});

test('同じレベル内の進捗で週間更新を発行し、承認時に依頼当時のXP・参照・版を保存する', () => {
  const studio = emptyStudio(date);
  const player = fresh();
  applyBase(studio, design('dummy-base'), date);
  player.xp.胸 = 12;
  assert.equal(updateStatus(studio, player, 'front', '2026-12-07').due, false);
  assert.equal(updateStatus(studio, player, 'front', '2026-12-08').due, true);
  const req = generationRequest(studio, player, 'game', 'front', '2026-12-08', 'game-a');
  assert.equal(req.current.胸, 0);
  assert.equal(req.levelProgress.胸, 20);
  assert.deepEqual(req.changedParts, ['胸']);
  assert.equal(req.reference, baseAsset(studio, 'front'));
  assert.equal(req.previous, req.reference);
  assert.equal(req.master, baseAsset(studio, 'reference'));
  assert.equal(req.designVersion, '1.0.0');
  assert.match(req.prompt, /体脂肪/);
  player.xp.胸 = 24;
  studio.assets.generated = image(3);
  studio.requests.push({ ...req, status: 'generated', asset: 'generated' });
  approveImage(studio, 'game-a', '2026-12-08');
  assert.equal(latestImage(studio, 'game', 'front').xp.胸, 12);
  assert.equal(latestImage(studio, 'real', 'front'), undefined);
  studio.progressStep = 21;
  assert.equal(updateStatus(studio, player, 'front', '2026-12-15').due, false);
  studio.progressStep = 20;
  assert.equal(updateStatus(studio, player, 'front', '2026-12-15').due, true);
  const real = generationRequest(studio, player, 'real', 'front', '2026-12-15', 'real-a', true);
  assert.equal(real.currentXp, null);
  assert.equal(real.levelProgress, null);
});

test('非公開パッケージは公開カタログ形式への取り込み不可、画像バックアップは明示選択', () => {
  const studio = emptyStudio(date);
  applyBase(studio, design('dummy-base'), date);
  assert.throws(() => parsePackage(JSON.stringify({ format: 'fitquest-private-avatar-base', scope: 'local' })));
  assert.equal(Object.keys(filterStudio(studio, { photos: false, images: false }).assets).length, 0);
  assert.equal(Object.keys(filterStudio(studio, { photos: false, images: true }).assets).length, 11);
  const saved = structuredClone(studio);
  saved.base.assets.front = 'unregistered-image';
  assert.equal(validStudio(saved), false);
});

test('初期画像の差し替えと成長画像の承認・復元は表示だけを切り替える', () => {
  const studio = emptyStudio(date);
  const player = fresh();
  applyBase(studio, design('dummy-base'), date);
  function approve(mode, id, targetDate = date) {
    const request = generationRequest(studio, player, mode, 'front', targetDate, id, true);
    studio.assets[id] = image(2);
    studio.requests.push({ ...request, status: 'generated', asset: id });
    approveImage(studio, id, date);
  }
  approve('game', 'old-game');
  approve('real', 'old-real');
  const history = structuredClone(studio.images);
  saveVisual(studio, 'front', image(3), 'replacement');
  for (const mode of ['game', 'real']) {
    assert.equal(displayedImage(studio, mode, 'front', true).asset, 'replacement');
  }
  assert.equal(latestImage(studio, 'game', 'front').asset, 'old-game');
  approve('game', 'new-game', '2026-12-02');
  restoreImage(studio, history[1].id, date);
  assert.equal(displayedImage(studio, 'game', 'front', true).asset, 'new-game');
  assert.equal(displayedImage(studio, 'real', 'front').asset, 'old-real');
  saveVisual(studio, 'front', image(4), 'next-replacement');
  assert.equal(displayedImage(studio, 'game', 'front', true).asset, 'next-replacement');
  assert.equal(displayedImage(studio, 'real', 'front').asset, 'next-replacement');
  assert.deepEqual(studio.images.slice(0, history.length), history);
  assert.deepEqual(studio.assets[studio.base.assets.front], image(1));
  assert.ok(validStudio(studio));
});
