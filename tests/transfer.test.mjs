import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createStore, fresh, SAVE_KEY } from '../js/storage.mjs';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { emptyStudio } from '../js/avatar-model.mjs';
import { filterStudio, filterLibrary, makeTransfer, readTransfer, restorePlayer, restoreLibrary } from '../js/transfer.mjs';
import { newPerson, writableSocial } from '../js/social-state.mjs';
import { decryptBackup, encryptBackup } from '../js/backup-crypto.mjs';
import { writableRpg } from '../js/rpg-state.mjs';
import { writableProgress } from '../js/conditions.mjs';
import { addAvatarExperience } from '../js/avatar-growth.mjs';
import { createMemorySync, previewMerge, withWorkoutIds } from '../js/sync-model.mjs';
import { downloadMedia, fetchIndex, newerPackages, prepareUpdate } from '../js/distribution.mjs';

const row = (id, note = '') => ({ ...(id ? { id } : {}), date: '2026/12/2', program: '上半身', note,
  sets: 1, details: [{ i: 0, w: 10, r: 8 }] });

test('旧形式の履歴へ決定的なIDを割り当て、同日・同内容の別記録は区別する', async () => {
  const old = { ...fresh(), history: [row(), row()] };
  const a = await withWorkoutIds(old);
  const b = await withWorkoutIds(old);
  assert.deepEqual(a, b);
  assert.notEqual(a.history[0].id, a.history[1].id);
  assert.equal(old.history[0].id, undefined);
});

test('共通の版からの履歴追加、項目単位のメモ、削除と編集の競合', () => {
  const base = { ...fresh(), history: [row('original'), row('kept')] };
  const a = { ...fresh(), history: [row('kept'), row('first')], memos: { 0: 'A' } };
  const b = { ...base, history: [...base.history, row('second')], memos: { 1: 'B' } };
  const merged = previewMerge(base, a, b);
  assert.deepEqual(merged.state.history.map(item => item.id), ['kept', 'first', 'second']);
  assert.deepEqual(merged.state.memos, { 0: 'A', 1: 'B' });
  const conflict = previewMerge(base, a, { ...b, history: [row('original', '編集'), row('kept')] });
  assert.ok(conflict.conflicts.includes('history:original'));
  assert.equal(conflict.state, null);
});

test('双方で報酬残高が変わった場合は自動反映を停止する', () => {
  const base = { ...fresh(), pt: 100 };
  const simultaneous = previewMerge(base, { ...base, pt: 90 }, { ...base, pt: 90 });
  assert.deepEqual(simultaneous.conflicts, ['progression']);
  assert.equal(simultaneous.state, null);
});

test('模擬サービスは他アカウント、未認証、競合、容量、通信切断と再送を区別する', () => {
  const cloud = createMemorySync({ capacity: 2048 });
  cloud.addAccount('a', 'first');
  cloud.addAccount('b', 'second');
  const a = cloud.authenticate('a', 'first');
  const b = cloud.authenticate('b', 'second');
  assert.throws(() => cloud.read(null), { code: 'auth' });
  cloud.putFile(a, 'photo', new Blob(['dummy']));
  assert.equal(cloud.getFile(b, 'photo'), null);
  assert.throws(() => cloud.putFile(a, 'large', new Blob(['0'.repeat(2048)])), { code: 'quota' });
  assert.equal(cloud.getFile(a, 'large'), null);
  cloud.simulateLostResponse();
  assert.throws(() => cloud.write(a, 0, 'r1', fresh()), { code: 'offline' });
  assert.equal(cloud.write(a, 0, 'r1', fresh()), 1);
  assert.throws(() => cloud.write(a, 0, 'r2', fresh()), { code: 'conflict' });
  assert.throws(() => cloud.write(a, 0, 'r1', { ...fresh(), pt: 10 }), { code: 'request' });
  assert.deepEqual(cloud.history(a), [1]);
  cloud.simulateOnline(false);
  assert.throws(() => cloud.read(a), { code: 'offline' });
  cloud.simulateOnline(true);
  cloud.disconnect(a);
  assert.throws(() => cloud.read(a), { code: 'auth' });
  assert.equal(cloud.read(cloud.authenticate('a', 'first')).revision, 1);
});

test('軽量バックアップは写真と素材を含めず、破損を検出する', async () => {
  const studio = { ...emptyStudio(), photos: [{ asset: 'private' }], assets: { private: {}, avatar: {} } };
  assert.deepEqual(filterStudio(studio, { photos: false, images: true }).assets, { avatar: {} });
  const selection = { photos: false, images: false, media: false };
  const payload = { player: fresh(), library: emptyLibrary(),
    studio: { format: 'fitquest-avatar-backup', schema: 1, studio: filterStudio(studio, selection) } };
  const transfer = await makeTransfer(payload, selection);
  const valid = await readTransfer(new Blob([JSON.stringify(transfer)]));
  assert.equal(valid.bytes, transfer.bytes);
  const altered = { ...transfer, selection: { ...selection, photos: true } };
  await assert.rejects(readTransfer(new Blob([JSON.stringify(altered)])), /整合性/);
  transfer.payload.player.pt = 1;
  await assert.rejects(readTransfer(new Blob([JSON.stringify(transfer)])), /整合性/);
});

test('復元前の復旧点保存に失敗すれば、プレイヤーを上書きしない', async () => {
  const old = JSON.stringify({ ...fresh(), pt: 60 });
  const map = new Map([[SAVE_KEY, old]]);
  const storage = { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) };
  const locks = { request: (_name, work) => work() };
  const store = createStore(storage, locks, async raw => {
    assert.equal(raw, old);
    throw new Error('quota');
  });
  await assert.rejects(store.commit(store.read(), null, fresh()), /quota/);
  assert.equal(map.get(SAVE_KEY), old);
  assert.equal(restorePlayer({ ...fresh(), voiceRate: 1.5 }, fresh()).voiceRate, 1);
});

test('公開素材の配信を検証し、改変・外部URL・不正な対象を拒否する', async () => {
  const base = new URL('https://example.test/preview/distribution/index.json');
  const library = await [4, 5, 6, 7, 8].reduce(async (current, n) => planImport(await current,
    parsePackage(await readFile(new URL('../content/demo-v0' + n + '.json', import.meta.url), 'utf8'))).next, emptyLibrary());
  const send = async url => new Response(await readFile(new URL('../distribution/' + url.pathname.split('/').at(-1), import.meta.url)));
  const index = await fetchIndex(base, send);
  assert.equal(newerPackages(index, library).length, 1);
  const plan = await prepareUpdate(index.packages[0], library, base, send);
  const row = index.assets[0];
  const target = plan.next.entries.find(entry => entry.id === row.id);
  const blob = await downloadMedia(row, target, base, send);
  assert.equal(blob.size, row.bytes);
  await assert.rejects(downloadMedia(row, target, base, async () => new Response('改変')), /整合性/);
  await assert.rejects(downloadMedia({ ...row, path: '//example.com/image' }, target, base, send), /パス/);
  await assert.rejects(downloadMedia(row, { ...target, data: { ...target.data, scope: 'local' } }, base, send), /公開素材/);
  assert.equal(newerPackages(index, plan.next).length, 0);
  assert.doesNotThrow(() => restoreLibrary(filterLibrary(plan.next, false), plan.next));
});
test('restoring a private save keeps privacy on new and existing devices', () => {
  const incoming = fresh();
  incoming.voiceRate = 1.5;
  writableSocial(incoming).privacy = true;
  assert.equal(restorePlayer(incoming, null).voiceRate, 1.5);
  assert.equal(restorePlayer(incoming, fresh()).social.privacy, true);
  assert.equal(restorePlayer(fresh(), incoming).social.privacy, true);
});

test('a full encrypted RC rehearsal keeps progress, equipped gear, avatar growth and appearance settings', async () => {
  const player = { ...fresh(), pt: 515, visits: 1, history: [row('rc-example')], mode: 'real' };
  writableSocial(player).people['demo-character'] = { ...newPerson(), met: true, affinity: 17 };
  writableSocial(player).privacy = true;
  const rpg = writableRpg(player);
  rpg.inventory['rpg-stick'] = 1;
  rpg.equipped.weapon = 'rpg-stick';
  writableProgress(player).owned.push('collection-self-compression');
  addAvatarExperience(player, player.history[0].details, '2026-12-02');
  const studio = emptyStudio('2026-12-02');
  studio.wardrobe.self = 'collection-self-compression';
  studio.style.outfit = studio.wardrobe.self;
  const selection = { photos: false, images: true, media: true };
  const payload = { player, library: emptyLibrary(), studio: { format: 'fitquest-avatar-backup', schema: 1, studio } };
  const password = 'fitquest-test-only-password';
  const encrypted = await encryptBackup(await makeTransfer(payload, selection), password);
  const restored = await readTransfer(await decryptBackup(encrypted, password));
  assert.deepEqual(restorePlayer(restored.payload.player, null), player);
  assert.deepEqual(restored.payload.studio.studio, studio);
});
