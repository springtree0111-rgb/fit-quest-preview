import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { encryptBackup, decryptBackup, encryptedFile } from '../js/backup-crypto.mjs';
import { compareLineage, legacyLineage, advanceLineage } from '../js/lineage.mjs';
import { emptyLibrary } from '../js/content-schema.mjs';
import { emptyStudio } from '../js/avatar-model.mjs';
import { fresh } from '../js/storage.mjs';
import { makeTransfer, readTransfer } from '../js/transfer.mjs';
import { practicalPayload } from '../js/practical-migration.mjs';
import { validateAuthorPackage } from '../js/author-validation.mjs';
import { meets } from '../js/conditions.mjs';
import { recordTalkDay } from '../js/commerce-state.mjs';
import { sealFestivals, claimStage, enterFestival } from '../js/operations.mjs';

const password = 'dummy-only-long-passphrase';
const selection = { photos: false, images: false, media: false };
const payload = () => ({ player: fresh(), library: emptyLibrary(),
  studio: { format: 'fitquest-avatar-backup', schema: 1, studio: emptyStudio() } });

test('暗号化形式V1・転送形式V2と従来の平文V1が復元できる', async () => {
  const state = payload();
  const archive = await makeTransfer(state, selection, undefined, { app: '0.9.1', device: 'DUMMY_DEVICE' });
  const file = await encryptBackup(archive, password);
  assert.equal(await encryptedFile(file), true);
  assert.ok(!(await file.text()).includes('DUMMY_DEVICE'));
  assert.equal((await readTransfer(await decryptBackup(file, password))).metadata.device, 'DUMMY_DEVICE');
  const legacy = new Blob([JSON.stringify(await makeTransfer(state, selection))]);
  assert.equal((await readTransfer(legacy)).metadata, null);
});

test('誤パスワード、暗号文・ヘッダーの改変、非対応版を拒否する', async () => {
  const archive = await makeTransfer(payload(), selection);
  const file = await encryptBackup(archive, password);
  await assert.rejects(decryptBackup(file, 'incorrect'), /復号できません/);
  const changed = new Uint8Array(await file.arrayBuffer());
  changed[changed.length - 1] ^= 1;
  await assert.rejects(decryptBackup(new Blob([changed]), password), /復号できません/);
  const header = new Uint8Array(await file.arrayBuffer());
  header[8] ^= 1;
  await assert.rejects(decryptBackup(new Blob([header]), password), /復号できません/);
  header[7] = 255;
  await assert.rejects(decryptBackup(new Blob([header]), password), /バージョン/);
});

test('同一の内容でもソルトとIVは独立した値になる', async () => {
  const prepare = async () => new Uint8Array(await (await encryptBackup({ dummy: 1 }, password)).arrayBuffer());
  const [first, second] = await Promise.all([prepare(), prepare()]);
  assert.notDeepEqual(first.slice(8, 24), second.slice(8, 24));
  assert.notDeepEqual(first.slice(24, 36), second.slice(24, 36));
  await assert.rejects(encryptBackup({}, 'short'), /12文字/);
});

test('最新版・旧版・同一・分岐・異系統を時刻に依存せず判定する', async () => {
  const root = await legacyLineage(fresh());
  const a = await advanceLineage({ lineage: root }, 'A', 100);
  const b = await advanceLineage({ lineage: root }, 'B', 50);
  assert.equal(compareLineage(root, b), 'newer');
  assert.equal(compareLineage(a, root), 'older');
  assert.equal(compareLineage(a, b), 'diverged');
  assert.equal(compareLineage(a, a), 'identical');
  assert.equal(compareLineage(a, await advanceLineage(null, 'C')), 'different');
  assert.equal(compareLineage(a, null), 'unknown');
});

test('実用移行の旧記録は記録として維持され、進行条件を満たさない', () => {
  const player = fresh();
  player.pt = 1000;
  player.visits = 9;
  player.history = [{ date: '2026/12/2', program: '上半身', note: 'ダミー', sets: 1, details: [{ i: 0, w: 30, r: 10 }] }];
  player.memos[0] = 'ダミー';
  const result = practicalPayload(player, emptyStudio());
  assert.equal(result.player.pt, 0);
  assert.equal(result.player.visits, 0);
  assert.equal(result.player.memos[0], 'ダミー');
  assert.equal(result.player.history[0].archiveOnly, true);
  assert.equal(meets({ op: 'exerciseVisits', exercise: 0, min: 1 }, result.player), false);
  assert.equal(result.library.entries.length, 0);
});

test('制作サンプルを取り込めて、警告と循環・偽の画像データを識別できる', async () => {
  const sample = await readFile(new URL('../content/templates/authoring-sample.json', import.meta.url), 'utf8');
  const report = validateAuthorPackage(sample, emptyLibrary());
  assert.ok(report.plan);
  assert.ok(report.warnings.some(line => line.includes('素材未同梱')));
  const pkg = JSON.parse(sample);
  const item = { id: 'dummy-loop', type: 'item', name: 'NON_DISPLAY_TEXT', enabled: true, visibility: 'hidden',
    unlock: { op: 'owned', id: 'dummy-loop' }, data: {} };
  pkg.entries.push(item);
  Object.assign(pkg.entries.find(row => row.id === 'template-media').data, { availability: 'installed', base64: 'AAAA' });
  const bad = validateAuthorPackage(JSON.stringify(pkg), emptyLibrary());
  assert.equal(bad.plan, null);
  assert.ok(bad.errors.some(line => line.includes('循環')));
  assert.ok(bad.errors.some(line => line.includes('画像形式')));
  assert.ok(bad.errors.every(line => !line.includes('NON_DISPLAY_TEXT')));
});

test('期間内の交流日とクエスト達成のみを数え、復刻回の個別報酬が再付与されない', () => {
  const start = Date.parse('2026-12-01T00:00:00Z');
  const end = Date.parse('2026-12-04T00:00:00Z');
  const stage = (id, type) => ({ id, label: id, goal: { op: 'visits', min: 0 }, activity: { type, min: 1 },
    rerun: 'new-edition', prize: { pt: 10 } });
  const event = { id: 'dummy-active', name: 'ダミー', type: 'festival', visibility: 'public', enabled: true,
    data: { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(), stages: [stage('talk', 'talk'), stage('quest', 'quest')] } };
  const player = fresh();
  assert.ok(enterFestival([event], player, event.id, start));
  recordTalkDay(player, 'dummy', '2026-11-30', start - 1);
  assert.equal(sealFestivals([event], player, start), false);
  recordTalkDay(player, 'dummy', '2026-12-01', start + 1);
  assert.equal(sealFestivals([event], player, start + 1), true);
  assert.equal(claimStage([event], player, event.id, 'quest', start + 1), false);
  assert.equal(claimStage([event], player, event.id, 'talk', start + 1), true);
  assert.equal(claimStage([event], player, event.id, 'talk', start + 1), false);
  assert.equal(player.pt, 10);
});
