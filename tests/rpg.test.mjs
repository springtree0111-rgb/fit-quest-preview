import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { areaBlock, areaPresentation, claimAdventure, discoverAreas, drawReward, equipGear,
  randomAt, resolveAdventure, startAdventure, statsFor } from '../js/rpg-adventure.mjs';
import { claimQuest, planRest, questPeriod, sealQuests } from '../js/rpg-quests.mjs';
import { rulesFor, recordRpgWorkout } from '../js/rpg-stats.mjs';
import { validRpg, writableRpg } from '../js/rpg-state.mjs';
import { fresh, decode, validateState } from '../js/storage.mjs';

const records = ['04', '05', '06', '07'].reduce((library, version) => planImport(library,
  parsePackage(readFileSync(new URL('../content/demo-v' + version + '.json', import.meta.url), 'utf8'))).next,
emptyLibrary()).entries;
const now = Date.parse('2026-12-07T00:00:00Z');
const day = '2026-12-07';
const byId = id => records.find(entry => entry.id === id);
const findSeed = (check, lane = 3) => Array.from({ length: 500 }, (_, i) => i).find(i => check(randomAt(i, lane)));

test('legacy XP seeds RPG once; future workout limits and avatar data are independent', () => {
  const player = fresh();
  const rules = rulesFor(records);
  player.xp.胸 = 160;
  player.visits = 2;
  player.adventures = 1;
  const rpg = writableRpg(player, rules);
  assert.equal(rpg.points.STR, 160);
  assert.equal(rpg.points.STA, 16);
  const exercise = { sets: Array(8).fill({ i: 0, w: 40, r: 10 }) };
  recordRpgWorkout(rpg, exercise, rules, day);
  recordRpgWorkout(rpg, exercise, rules, day);
  assert.equal(rpg.points.STR, 184);
  assert.equal(rpg.points.STA, 24);
  assert.equal(player.xp.胸, 160);
  assert.equal(player.avatarGrowth, undefined);
  assert.equal(rpg.legacyClears, 1);
  assert.deepEqual(writableRpg(decode(JSON.stringify(player)), rules), rpg);
});

test('equipment is owned and modifies effective power without editing base abilities or wardrobe', () => {
  const player = fresh();
  const rpg = writableRpg(player, rulesFor(records));
  const base = statsFor(records, player, day);
  assert.equal(equipGear(records, player, 'rpg-stick'), false);
  rpg.inventory['rpg-stick'] = 1;
  assert.equal(equipGear(records, player, 'rpg-stick'), true);
  const geared = statsFor(records, player, day);
  assert.deepEqual(geared.base, base.base);
  assert.equal(geared.stats.STR - base.stats.STR, 2);
  assert.equal(geared.power - base.power, 2.5);
  assert.deepEqual(player.owned, []);
});

test('hidden discovery, quick encounter, immutable snapshots, and idempotent rewards', () => {
  const player = fresh();
  assert.equal(areaPresentation(byId('rpg-ruins'), records, player, day), 'hidden');
  assert.throws(() => startAdventure(records, player, 'rpg-cave', null, now, 0, 'blocked'), /未解放/);
  const seed = findSeed(roll => roll < 0.01);
  assert.equal(startAdventure(records, player, 'rpg-forest', null, now, seed, 'run-a'), true);
  const frozen = structuredClone(player.rpg.active);
  assert.throws(() => startAdventure(records, player, 'rpg-forest', null, now, 1, 'other'), /進行中/);
  assert.deepEqual(player.rpg.active, frozen);
  const updated = structuredClone(records);
  updated.find(entry => entry.id === 'rpg-forest').data.base.pt = 10000;
  const reloaded = decode(JSON.stringify(player));
  assert.deepEqual(reloaded.rpg.active, frozen);
  const choice = frozen.choices[0]?.id ?? null;
  assert.equal(resolveAdventure(reloaded, 'run-a', choice, now), true);
  assert.equal(resolveAdventure(reloaded, 'run-a', choice, now), false);
  assert.equal(reloaded.rpg.history[0].won, true);
  assert.equal(reloaded.rpg.history[0].prize.pt < 10000, true);
  assert.equal(reloaded.pt, 0);
  assert.equal(areNewSitesVisible(reloaded), 'existence');
  discoverAreas(updated, reloaded, day);
  assert.equal(areNewSitesVisible(reloaded), 'full');
  assert.equal(claimAdventure(reloaded, 'run-a', day), true);
  const paid = reloaded.pt;
  assert.equal(claimAdventure(reloaded, 'run-a', day), false);
  assert.equal(reloaded.pt, paid);
  assert.ok(reloaded.rpg.inventory['rpg-stick']);
  assert.equal(reloaded.visits, 0);
  assert.equal(reloaded.adventures, 1);
  assert.equal(validateState(reloaded), true);
});
const areNewSitesVisible = state => areaPresentation(byId('rpg-ruins'), records, state, day);

test('choice conditions, forced event, timed reload and defeat retain all progression', () => {
  const entries = structuredClone(records);
  const player = fresh();
  const rpg = writableRpg(player, rulesFor(entries));
  rpg.clears['rpg-forest'] = 1;
  const area = entries.find(entry => entry.id === 'rpg-ruins');
  const event = entries.find(entry => entry.id === 'rpg-ruin-event');
  event.data.chance = 1;
  const seed = findSeed(roll => roll < 0.01);
  startAdventure(entries, player, area.id, null, now, seed, 'choice');
  assert.equal(player.rpg.active.event.id, event.id);
  assert.equal(player.rpg.active.choices.find(option => option.id === 'forward').success, false);
  assert.equal(resolveAdventure(player, 'choice', 'missing', now), false);
  assert.equal(resolveAdventure(player, 'choice', 'safe', now), true);
  assert.equal(player.rpg.events[event.id], 1);
  startAdventure(entries, player, 'rpg-camp', null, now, seed, 'timed');
  assert.equal(resolveAdventure(player, 'timed', null, now + 44000), false);
  const next = decode(JSON.stringify(player));
  assert.equal(next.rpg.active.ready, now + 45000);
  const tracked = structuredClone({ points: next.rpg.points, xp: next.xp, gear: next.rpg.inventory, social: next.social });
  assert.equal(resolveAdventure(next, 'timed', null, now + 45000, 'lose'), true);
  assert.equal(claimAdventure(next, 'timed', day), false);
  assert.deepEqual({ points: next.rpg.points, xp: next.xp, gear: next.rpg.inventory, social: next.social }, tracked);
});

test('partner is separate and companion relationship gains are limited on the activity day', () => {
  const player = fresh();
  player.contentProgress = { unlocked: [], read: [], owned: [], partner: 'sample-gym-b', lastDialogue: null, tickets: {} };
  const seed = findSeed(roll => roll < 0.01);
  for (const id of ['with-one', 'with-two']) {
    startAdventure(records, player, 'rpg-camp', 'demo-character', now, seed, id);
    assert.equal(player.rpg.active.companion, 'demo-character');
    assert.ok(player.rpg.active.logs.find(line => line.private));
    resolveAdventure(player, id, null, now + 45000, 'win');
    claimAdventure(player, id, day);
  }
  assert.equal(player.contentProgress.partner, 'sample-gym-b');
  assert.equal(player.social.people['demo-character'].xp, 14);
  assert.equal(player.social.people['demo-character'].affinity, 1);
  player.social.privacy = true;
  assert.equal(areaBlock(records, byId('rpg-camp'), player, 'demo-character', day), '参加条件を満たす同行者を選んでください。');
});

test('fixed-seed loot distribution matches weights and respects minimum and pity', () => {
  const table = byId('rpg-drop-forest').data;
  const total = 25000;
  for (const [suffix, probabilities] of [
    ['forest', { N: 0.72, R: 0.23, SR: 0.05 }],
    ['ruin', { N: 0.52, R: 0.32, SR: 0.13, SSR: 0.03 }],
    ['cave', { R: 0.50, SR: 0.35, SSR: 0.12, UR: 0.03 }],
  ]) {
    const series = byId('rpg-drop-' + suffix).data;
    const counts = Object.fromEntries(Object.keys(probabilities).map(key => [key, 0]));
    for (let seed = 0; seed < total; seed++) counts[drawReward(series, randomAt(seed, 4), 0).rarity]++;
    for (const [key, probability] of Object.entries(probabilities)) {
      assert.ok(Math.abs(counts[key] / total - probability) < 0.012, JSON.stringify(counts));
    }
  }
  assert.equal(drawReward(table, 0, 3).rarity, 'SR');
  assert.equal(drawReward({ ...table, minimum: 'R' }, 0, 0).rarity, 'R');
  assert.equal(drawReward(byId('rpg-drop-cave').data, 0.999, 0).rarity, 'UR');
});

test('UTC periods, self-reported rest, and earned rewards can be claimed after expiry', () => {
  const player = fresh();
  const rules = rulesFor(records);
  const rpg = writableRpg(player, rules);
  const quest = byId('rpg-q-day');
  assert.equal(questPeriod({ pace: 'weekly' }, '2026-12-06'), 'w-2026-11-30');
  assert.equal(questPeriod({ pace: 'weekly' }, '2026-12-07'), 'w-2026-12-07');
  assert.equal(questPeriod({ pace: 'monthly' }, '2026-12-31'), 'm-2026-12');
  assert.equal(questPeriod(byId('rpg-q-event').data.quest, '2027-01-01'), undefined);
  assert.equal(planRest(player, records, day, true, day), false);
  assert.equal(planRest(player, records, day, false, day), true);
  assert.equal(planRest(player, records, day, true, day), true);
  assert.equal(sealQuests(records, player, day), true);
  const key = quest.id + ':' + day;
  assert.equal(rpg.quests[key].claimed, null);
  assert.equal(claimQuest(player, key, '2027-01-01'), true);
  assert.equal(claimQuest(player, key, '2027-01-01'), false);
  assert.equal(player.pt, 4);
  assert.equal(sealQuests(records, player, '2026-12-08'), false);
  assert.equal(validRpg(player.rpg), true);
});
