import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { meets } from '../js/conditions.mjs';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { areaBlock, battleChance, claimAdventure, companions, discoverAreas, resolveAdventure,
  startAdventure, statsFor } from '../js/rpg-adventure.mjs';
import { writableRpg } from '../js/rpg-state.mjs';
import { recordRpgWorkout, rulesFor } from '../js/rpg-stats.mjs';
import { scenarioAvailable } from '../js/social.mjs';
import { newPerson, writableSocial } from '../js/social-state.mjs';
import { decode, fresh, validateState } from '../js/storage.mjs';

const packages = ['demo-v04', 'demo-v05', 'demo-v06', 'demo-v07', 'demo-v08', 'trainer-art',
  'trainer-expressions', 'official-backgrounds', 'official-cast', 'official-relationships', 'official-expeditions'];
const entries = packages.reduce((library, name) => planImport(library,
  parsePackage(readFileSync(new URL('../content/' + name + '.json', import.meta.url), 'utf8'))).next,
emptyLibrary()).entries;
const ofType = type => entries.filter(entry => entry.type === type && entry.enabled && !entry.deleted);
const byId = id => entries.find(entry => entry.id === id);
const areas = ['canal', 'ridge', 'archive', 'beacon'].map(id => byId('exp-area-' + id));
const rules = rulesFor(entries);
const now = Date.parse('2026-12-07T00:00:00Z');
const day = '2026-12-07';
const dateAtDay = offset => new Date(now + offset * 86400000).toISOString().slice(0, 10);

function recordWorkout(player, date, exercise, weight = 20) {
  const sets = Array.from({ length: 3 }, () => ({ i: exercise, w: weight, r: 8 }));
  player.history.push({ date, details: sets });
  recordRpgWorkout(writableRpg(player, rules), { sets }, rules, date);
}

function resolveRun(player, id, time = now, force = 'win') {
  assert.equal(resolveAdventure(player, id, player.rpg.active.choices[0]?.id ?? null, time, force), true);
  return player.rpg.history.at(-1);
}

test('official expedition content reaches the supported catalog targets', () => {
  assert.equal(ofType('area').length, 8);
  assert.equal(ofType('monster').filter(row => !row.data.boss).length, 20);
  assert.equal(ofType('monster').filter(row => row.data.boss).length, 4);
  assert.equal(ofType('rpgEvent').length, 30);
  assert.equal(ofType('dialogue').filter(row => row.id.startsWith('exp-')).length, 32);
  for (const slot of ['weapon', 'armor', 'accessory']) {
    assert.equal(ofType('gear').filter(row => row.data.slot === slot).length, 12);
  }
  assert.equal(ofType('item').filter(row => row.data.supply).length, 10);
  assert.equal(ofType('chest').length, 5);
  assert.equal(ofType('title').length, 30);
});

test('one to four workouts per week improve attributes and offer lasting solo access', () => {
  const finalBoss = byId(areas.at(-1).data.boss);
  const expectedWeeks = [8, 4, 3, 2];
  for (let frequency = 1; frequency <= 4; frequency++) {
    const player = fresh();
    const initial = statsFor(entries, player, day).base;
    assert.equal(areas.some(area => meets(area.unlock, player, area.id, day)), false);
    let opened = 0;
    let previousUnlocked = 0;
    for (let week = 0; week < 8; week++) {
      for (let session = 0; session < frequency; session++) {
        const date = dateAtDay(week * 7 + session * 2);
        recordWorkout(player, date, previousUnlocked % 2 ? 1 : 0);
        discoverAreas(entries, player, date);
      }
      const unlocked = areas.filter(area => player.rpg.found.includes(area.id)).length;
      assert.ok(unlocked >= previousUnlocked);
      if (unlocked === 4 && opened === 0) opened = week + 1;
      previousUnlocked = unlocked;
    }
    assert.equal(opened, expectedWeeks[frequency - 1]);
    const before = statsFor(entries, player, dateAtDay(56));
    const returned = statsFor(entries, player, dateAtDay(98));
    assert.ok(before.base.STR > initial.STR && before.base.STA > initial.STA);
    assert.deepEqual(before.base, returned.base);
    assert.equal(areaBlock(entries, areas.at(-1), player, null, dateAtDay(98)), '');
    const chance = battleChance(returned.stats, finalBoss.data.stats, areas.at(-1).data.difficulty, rules);
    assert.ok(chance >= 0.25 && chance < 1, `frequency=${frequency}, chance=${chance}`);
  }
});

test('rest-day solo path, stocked supplies, frozen boss rewards and old save decoding', () => {
  let player = fresh();
  const rpg = writableRpg(player, rules);
  rpg.clears['rpg-forest'] = 1;
  const supply = 'exp-supply-1';
  rpg.inventory[supply] = 2;
  for (const [index, area] of areas.entries()) {
    const time = now + index * 86400000;
    const date = dateAtDay(index);
    discoverAreas(entries, player, date);
    assert.equal(areaBlock(entries, area, player, null, date), '');
    const stocked = player.rpg.inventory[supply];
    assert.throws(() => startAdventure(entries, player, area.id, null, time, 1, 'locked', { boss: true, supply }));
    assert.equal(player.rpg.inventory[supply], stocked);
    startAdventure(entries, player, area.id, null, time, 1, 'normal-' + index);
    resolveRun(player, 'normal-' + index, time);
    startAdventure(entries, player, area.id, null, time, 1, 'boss-' + index,
      { boss: true, supply: index === 0 ? supply : undefined });
    assert.equal(player.rpg.active.boss, area.data.boss);
    if (index === 0) {
      assert.equal(player.rpg.active.supply, supply);
      player = decode(JSON.stringify(player));
      assert.equal(player.rpg.active.supply, supply);
      assert.equal(player.rpg.inventory[supply], 1);
    }
    const first = resolveRun(player, 'boss-' + index, time);
    assert.equal(first.first, true);
    assert.equal(meets({ op: 'bossDefeat', id: area.data.boss }, player, area.id, date), true);
    assert.equal(claimAdventure(player, first.id, date), true);
    const paid = player.pt;
    assert.equal(claimAdventure(player, first.id, date), false);
    assert.equal(player.pt, paid);
  }
  const area = areas.at(-1);
  startAdventure(entries, player, area.id, null, now, 1, 'boss-repeat', { boss: true });
  assert.equal(resolveRun(player, 'boss-repeat').first, false);
  assert.equal(validateState(player), true);
});

test('each short story needs its own encounter, affinity and expedition, regardless of romance choice', () => {
  const stories = ofType('scenario').filter(row => row.id.startsWith('exp-'));
  assert.equal(stories.length, 4);
  const player = fresh();
  const rpg = writableRpg(player, rules);
  const social = writableSocial(player);
  const lines = new Set();
  stories.forEach((story, index) => {
    const actor = story.data.character;
    const area = areas[index];
    assert.equal(scenarioAvailable(story, player), false);
    if (index > 0) assert.equal(companions(entries, player, area, day).some(job => job.data.character === actor), false);
    social.people[actor] = { ...newPerson(), met: true, affinity: 8 };
    assert.equal(scenarioAvailable(story, player), false);
    rpg.clears[area.id] = 2;
    assert.equal(scenarioAvailable(story, player), false);
    if (index === 0) rpg.clears['rpg-forest'] = 1;
    discoverAreas(entries, player, day);
    const id = 'companion-' + index;
    startAdventure(entries, player, area.id, actor, now, 1, id);
    const privateLines = player.rpg.active.logs.filter(line => line.private).map(line => line.text);
    assert.ok(privateLines.length >= 2);
    lines.add(privateLines.at(-1));
    resolveRun(player, id);
    assert.equal(scenarioAvailable(story, player), true);
  });
  assert.equal(lines.size, 4);
});
