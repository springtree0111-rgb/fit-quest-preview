import assert from 'node:assert/strict';
import test from 'node:test';
import { addAvatarExperience, growthProgress, growthThresholds } from '../js/avatar-growth.mjs';
import { allReadings, approveImage, emptyStudio, generationRequest, latestImage, normalizeReading,
  restoreImage, updateStatus, validStudio } from '../js/avatar-model.mjs';
import { clearUnused, makeLab } from '../js/avatar-store.mjs';
import { dress, garmentImage, purchaseGarment } from '../js/wardrobe.mjs';
import { fresh, decode } from '../js/storage.mjs';

const date = '2026-12-01';
const asset = { bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', width: 10, height: 10 };

test('legacy XP seeds avatar growth once; real sets distribute XP with per-day caps', () => {
  const player = fresh();
  player.xp.胸 = 60;
  const sets = Array(8).fill({ i: 0, w: 20, r: 8 });
  addAvatarExperience(player, sets, date);
  assert.deepEqual(player.avatarGrowth.xp, { 胸: 78, 背中: 0, 肩: 12, 腕: 12, 腹: 0, 臀部: 0, 脚: 0 });
  addAvatarExperience(player, sets, date);
  assert.equal(player.avatarGrowth.xp.胸, 78);
  assert.equal(player.avatarGrowth.xp.腕, 18);
  addAvatarExperience(player, sets, '2026-12-02');
  assert.equal(player.avatarGrowth.xp.胸, 96);
  assert.equal(player.xp.胸, 60);
  assert.deepEqual(decode(JSON.stringify(player)), player);
});

test('level intervals grow, the cap is configurable and elapsed time never drops XP', () => {
  const gaps = growthThresholds.slice(1).map((value, i) => value - growthThresholds[i]);
  assert.ok(gaps.every((gap, i) => i === 0 || gap > gaps[i - 1]));
  assert.equal(growthProgress(60).level, 1);
  assert.equal(growthProgress(59).nextXp, 1);
  assert.deepEqual(growthProgress(3000), { xp: 3000, level: 6, cap: 6, nextXp: 0 });
  assert.equal(growthProgress(5000, [0, 50]).cap, 1);
});

test('weekly due requires seven days and a visual change and does not duplicate a cycle', () => {
  const player = fresh();
  const studio = emptyStudio(date);
  assert.equal(updateStatus(studio, player, 'front', '2026-12-08').due, false);
  player.xp.胸 = 160;
  assert.equal(updateStatus(studio, player, 'front', '2026-12-07').due, false);
  assert.equal(updateStatus(studio, player, 'front', '2026-12-08').due, true);
  const request = generationRequest(studio, player, 'game', 'front', '2026-12-08', 'weekly-1');
  assert.equal(request.current.胸, 2);
  assert.equal(request.cumulative.胸, 2);
  assert.match(request.prompt, /初期からの累積/);
  assert.match(request.prompt, /骨格/);
  studio.requests.push({ ...request, status: 'rejected' });
  assert.throws(() => generationRequest(studio, player, 'game', 'front', '2026-12-09', 'weekly-2'), /同じ更新期間/);
  assert.equal(generationRequest(studio, player, 'game', 'side', '2026-12-08', 'weekly-side').view, 'side');
});

test('approval associates the request-time levels and leaves real and game modes independent', () => {
  const player = fresh();
  const studio = emptyStudio(date);
  player.xp.胸 = 160;
  const game = generationRequest(studio, player, 'game', 'front', date, 'game-old', true);
  const real = generationRequest(studio, player, 'real', 'front', date, 'real-new', true);
  studio.assets = { 'game-png': asset, 'real-png': asset };
  studio.requests.push({ ...game, status: 'generated', asset: 'game-png' }, { ...real, status: 'generated', asset: 'real-png' });
  player.xp.胸 = 960;
  approveImage(studio, 'game-old', date);
  approveImage(studio, 'real-new', date);
  assert.equal(latestImage(studio, 'game', 'front').levels.胸, 2);
  assert.equal(latestImage(studio, 'real', 'front').levels.胸, 0);
  assert.equal(latestImage(studio, 'game', 'side'), undefined);
  assert.throws(() => approveImage(studio, 'game-old'), /承認対象/);
  const initial = studio.images[0];
  restoreImage(studio, initial.id, '2026-12-05');
  assert.equal(latestImage(studio, 'game', 'front').asset, initial.asset);
  assert.equal(validStudio(studio), true);
  studio.assets.unused = asset;
  clearUnused(studio);
  assert.deepEqual(Object.keys(studio.assets), ['game-png', 'real-png']);
});

test('lab quota errors preserve committed data and imports can carry legacy measurements', async () => {
  const repo = makeLab(date);
  const old = await repo.read();
  repo.failNext();
  await assert.rejects(repo.commit(old.revision, draft => ({ ...draft, interval: 10 })), { name: 'QuotaExceededError' });
  assert.deepEqual(await repo.read(), old);
  const player = fresh();
  player.body.push({ date: '2026/12/1', kg: 62, fat: 19 });
  const [legacy] = allReadings(old, player);
  assert.equal(legacy.values.weight, 62);
  const updated = normalizeReading({ weight: '65', height: '172', muscle: '' }, date, '', []);
  assert.equal(updated.values.bmi, 22);
  assert.equal(Object.hasOwn(updated.values, 'muscle'), false);
  old.removedLegacy.push(legacy.id);
  assert.deepEqual(allReadings(old, player), []);
  assert.equal(player.body.length, 1);
});

test('wardrobe charges points once and only matches authored views and poses', () => {
  const player = fresh();
  player.pt = 80;
  const studio = emptyStudio(date);
  const outfit = { id: 'dummy-garment', enabled: true, visibility: 'public', type: 'outfit', data: {
    wardrobe: { target: 'self', price: 30, images: [{ view: 'front', pose: '立ち姿', asset: 'dummy-png', method: 'full' }] },
  } };
  assert.throws(() => dress(studio, outfit, player), /所持済み/);
  assert.equal(purchaseGarment(outfit, player), true);
  assert.equal(purchaseGarment(outfit, player), false);
  dress(studio, outfit, player);
  assert.equal(player.pt, 50);
  assert.equal(studio.style.outfit, outfit.id);
  assert.equal(garmentImage(outfit, { view: 'side', pose: '立ち姿' }), undefined);
  assert.equal(garmentImage(outfit, { view: 'front', pose: '立ち姿' }).asset, 'dummy-png');
});
