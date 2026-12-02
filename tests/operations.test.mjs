import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gameDay, dayStart, weekStart } from '../js/game-clock.mjs';
import { migrateClock } from '../js/clock-migration.mjs';
import { commerceOf, validCommerce } from '../js/commerce-state.mjs';
import { emptyLibrary, parsePackage, planImport, validateLibrary } from '../js/content-schema.mjs';
import { fresh, decode, createStore, SAVE_KEY } from '../js/storage.mjs';
import { applyPrize, drawReward, freezePrize, openChests, ownsPrize, randomAt } from '../js/rpg-adventure.mjs';
import { writableRpg } from '../js/rpg-state.mjs';
import { claimQuest, questPeriod } from '../js/rpg-quests.mjs';
import { bulletins, buyOffer, claimStage, collectOffers, enterFestival, festivalPhase, sealFestivals, sealRewards, workoutBudget } from '../js/operations.mjs';

const pkg = name => parsePackage(readFileSync(new URL('../content/' + name + '.json', import.meta.url), 'utf8'));
const library = [4, 5, 6, 7, 8].reduce((lib, n) => planImport(lib, pkg('demo-v0' + n)).next, emptyLibrary());
const { entries } = library;
const winter = Date.parse('2026-11-30T15:00:00Z');
const find = id => entries.find(entry => entry.id === id);

test('JSTの日次・月曜週次・月次の境界、UTCタイムスタンプ', () => {
  assert.equal(gameDay(winter - 1), '2026-11-30');
  assert.equal(gameDay(winter), '2026-12-01');
  assert.equal(dayStart('2026-12-01'), winter);
  assert.equal(weekStart(gameDay(Date.parse('2026-11-29T14:59:59Z'))), '2026-11-23');
  assert.equal(weekStart(gameDay(Date.parse('2026-11-29T15:00:00Z'))), '2026-11-30');
  assert.equal(questPeriod({ pace: 'monthly' }, gameDay(winter - 1)), 'm-2026-11');
  assert.equal(questPeriod({ pace: 'monthly' }, gameDay(winter)), 'm-2026-12');
});

test('UTCからJSTの移行は旧報酬と残高を維持し、境界期間を重複付与しない', () => {
  const player = fresh();
  const rpg = writableRpg(player);
  const old = find('rpg-q-month');
  rpg.quests['rpg-q-month:m-2026-11'] = { id: old.id, name: old.name, date: '2026-11-30',
    claimed: null, private: false, prize: freezePrize({ pt: 10 }, entries) };
  rpg.starts['2026-11-30'] = 2;
  player.pt = 80;
  migrateClock(player, winter);
  assert.equal(player.pt, 80);
  assert.equal(rpg.starts['2026-12-01'], 2);
  assert.deepEqual(player.gameClock.blockedQuests, ['rpg-q-month:m-2026-12']);
  const serialized = JSON.stringify(player);
  migrateClock(player, winter + 86400000);
  assert.equal(JSON.stringify(player), serialized);
  assert.ok(claimQuest(player, 'rpg-q-month:m-2026-11', '2026-12-01'));
  assert.equal(claimQuest(player, 'rpg-q-month:m-2026-11', '2026-12-01'), false);
  assert.equal(player.pt, 90);
  assert.equal(decode(JSON.stringify(player)).gameClock.cutover, winter);
});

test('宝箱に抽選結果を固定し、定義変更・再起動後も一括開封は一度のみ', () => {
  const original = fresh();
  const award = freezePrize({ items: ['ops-box', 'ops-rare-box'] }, entries, 0, winter);
  applyPrize(original, award, gameDay(winter), { now: winter, roll: 0 });
  const saved = decode(JSON.stringify(original));
  const boxes = commerceOf(saved).chests;
  assert.deepEqual(boxes.map(box => box.rarity), ['N', 'R']);
  const open = openChests(saved, ['box-1', 'box-2', 'box-1'], winter + 1);
  assert.equal(open.length, 2);
  assert.equal(saved.pt, 25);
  assert.equal(saved.rpg.inventory['ops-token'], 1);
  assert.equal(openChests(saved, ['box-1'], winter + 2).length, 0);
  assert.ok(validCommerce(saved.commerce));
});

test('抽選の基礎分布・最低保証・救済を含む実効分布を固定シードで検証', () => {
  const table = find('ops-table').data;
  const n = 50000;
  let raw = 0;
  let rescued = 0;
  let misses = 0;
  for (let i = 0; i < n; i++) {
    const roll = randomAt(i, 0);
    if (['SSR', 'UR'].includes(drawReward(table, roll, 0).rarity)) raw++;
    const row = drawReward(table, roll, misses);
    if (['SSR', 'UR'].includes(row.rarity)) { rescued++; misses = 0; }
    else misses++;
    assert.ok(misses < 6);
  }
  const expected = 0.04 / (1 - 0.96 ** 6);
  assert.ok(Math.abs(raw / n - 0.04) < 0.004);
  assert.ok(Math.abs(rescued / n - expected) < 0.004);
  assert.equal(drawReward(table, 0, 5).rarity, 'SSR');
  assert.equal(drawReward({ ...table, minimum: 'R' }, 0, 0).rarity, 'R');
});

test('共通報酬と重複報酬、筋トレの上限', () => {
  const player = fresh();
  player.visits = 1;
  assert.ok(sealRewards(entries, player, 'workout', winter, () => 0));
  assert.equal(sealRewards(entries, player, 'workout', winter, () => 0), false);
  assert.equal(player.commerce.chests.length, 1);
  const item = freezePrize({ items: ['ops-pin'] }, entries);
  applyPrize(player, item, gameDay(winter), { now: winter });
  applyPrize(player, item, gameDay(winter), { now: winter });
  assert.equal(player.pt, 8);
  for (let i = 0; i < 3; i++) assert.deepEqual(workoutBudget(entries, player, winter), { available: true, pt: 100 });
  assert.equal(workoutBudget(entries, player, winter).available, false);
  assert.equal(workoutBudget(entries, player, winter + 86400000).available, true);
});

test('ショップのPT台帳、残高不足、重複、交換所の開催条件と非公開商品の除外', () => {
  const player = fresh();
  assert.equal(buyOffer(entries, player, 'ops-pin-shop', winter), false);
  assert.equal(collectOffers(entries, player, winter).some(row => row.id === 'ops-hidden-shop'), false);
  player.pt = 180;
  assert.equal(buyOffer(entries, player, 'ops-past-shop', winter), false);
  assert.ok(buyOffer(entries, player, 'ops-pin-shop', winter));
  assert.equal(player.pt, 145);
  assert.ok(ownsPrize(player, 'ops-pin'));
  assert.equal(buyOffer(entries, player, 'ops-pin-shop', winter + 1), false);
  const after = Date.parse('2027-01-06T15:00:00Z');
  assert.ok(buyOffer(entries, player, 'ops-past-shop', after));
  assert.equal(player.pt, 45);
  assert.deepEqual(player.commerce.ledger.map(({ delta, balance }) => [delta, balance]), [[-35, 145], [-100, 45]]);
});

test('イベント終了後も受領でき、復刻で旧報酬は増えず新規報酬を受け取れる', () => {
  const player = fresh();
  const event = find('ops-winter');
  const end = Date.parse(event.data.endAt);
  assert.equal(festivalPhase(event, player, winter - 1), 'upcoming');
  assert.equal(festivalPhase(event, player, winter), 'active');
  assert.equal(festivalPhase(event, player, end), 'ended');
  assert.ok(enterFestival(entries, player, event.id, winter));
  assert.ok(sealFestivals(entries, player, winter));
  assert.ok(claimStage(entries, player, event.id, 'entry', end));
  assert.equal(claimStage(entries, player, event.id, 'entry', end), false);
  const rerun = Date.parse(find('ops-winter-rerun').data.startAt);
  assert.ok(enterFestival(entries, player, 'ops-winter-rerun', rerun));
  assert.ok(sealFestivals(entries, player, rerun));
  assert.equal(claimStage(entries, player, 'ops-winter-rerun', 'entry', rerun), false);
  assert.ok(claimStage(entries, player, 'ops-winter-rerun', 'rerun', rerun));
  assert.ok(ownsPrize(player, 'ops-title'));
  applyPrize(player, freezePrize({ items: ['ops-ticket'] }, entries), gameDay(rerun), { now: rerun });
  assert.ok(enterFestival(entries, player, 'ops-spring', rerun, true));
  assert.equal(festivalPhase(find('ops-spring'), player, rerun + 86400000), 'active');
  assert.equal(festivalPhase(find('ops-spring'), player, rerun + 8 * 86400000), 'ended');
  assert.doesNotThrow(() => decode(JSON.stringify(player)));
});

test('依存不足や版の逆行でも既存カタログと取得済み宝箱は維持される', () => {
  const player = fresh();
  applyPrize(player, freezePrize({ items: ['ops-box'] }, entries), gameDay(winter), { now: winter, roll: 0 });
  const before = JSON.stringify(player);
  const update = pkg('demo-v08-update');
  assert.throws(() => planImport(emptyLibrary(), update), /依存/);
  const plan = planImport(library, update);
  assert.equal(plan.added, 2);
  assert.equal(plan.updated, 0);
  assert.equal(plan.next.entries.at(-2).data.availability, 'pending');
  assert.equal(plan.next.updates.at(-1).id, 'demo-v08-update');
  assert.throws(() => planImport(plan.next, update), /登録済み/);
  assert.doesNotThrow(() => validateLibrary(library));
  assert.equal(JSON.stringify(player), before);
  assert.ok(bulletins(plan.next.entries, player, winter).some(row => row.id === 'ops-update-note'));
});

test('保存失敗時には宝箱・残高・取引の更新を取り消す', async () => {
  const player = fresh();
  player.pt = 120;
  const data = new Map([[SAVE_KEY, JSON.stringify(player)]]);
  const locks = { request: async (_name, action) => action() };
  const store = createStore({ getItem: key => data.get(key), setItem: () => { throw new Error('quota'); } }, locks);
  const before = store.read();
  await assert.rejects(store.commit(before, draft => buyOffer(entries, draft, 'ops-box-shop', winter, 0)), /quota/);
  assert.deepEqual(store.read(), before);
  assert.equal(store.read().state.pt, 120);
});
