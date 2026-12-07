import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { avatarExperience, levelsFor } from '../js/avatar-growth.mjs';
import { commerceOf } from '../js/commerce-state.mjs';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { progressOf } from '../js/conditions.mjs';
import { addDays, dayStart } from '../js/game-clock.mjs';
import { sealRewards, workoutBudget } from '../js/operations.mjs';
import { finishWorkout, openReward } from '../js/progression.mjs';
import { claimAdventure, companions, discoverAreas, equipGear, openChests, randomAt, resolveAdventure,
  startAdventure, statsFor } from '../js/rpg-adventure.mjs';
import { claimQuest, sealQuests } from '../js/rpg-quests.mjs';
import { writableRpg } from '../js/rpg-state.mjs';
import { recordRpgWorkout, rulesFor } from '../js/rpg-stats.mjs';
import { chooseEncounter, discoverCharacterContent, finishScenario, improveRelationship, scenarioAvailable,
  selectSocialDialogue } from '../js/social.mjs';
import { socialOf } from '../js/social-state.mjs';
import { decode, fresh } from '../js/storage.mjs';
import { purchaseGarment } from '../js/wardrobe.mjs';
import { recordSet, startWorkout } from '../js/workout.mjs';

const packages = ['demo-v04', 'demo-v05', 'demo-v06', 'demo-v07', 'demo-v08', 'trainer-art', 'trainer-expressions',
  'official-backgrounds', 'official-cast', 'official-relationships', 'official-expeditions', 'official-collection',
  'official-usability', 'official-rc'];
const { entries } = packages.reduce((lib, name) => planImport(lib,
  parsePackage(readFileSync(new URL('../content/' + name + '.json', import.meta.url), 'utf8'))).next, emptyLibrary());
const rules = rulesFor(entries);
const areas = entries.filter(e => e.type === 'area' && e.id.startsWith('exp-area-'));
const gear = entries.filter(e => e.type === 'gear' && e.id.startsWith('exp-'));
const closet = entries.filter(e => e.type === 'outfit' && e.id.startsWith('collection-self-'));
const stories = entries.filter(e => e.type === 'scenario' &&
  /^(bond-|exp-rest-story-|collection-cast-story-|official-(?:trainer(?:-recovery)?|[b-d])-story$)/.test(e.id));
const romances = stories.filter(e => /^(bond-.*-date|collection-cast-story-)/.test(e.id));
const trainers = entries.filter(e => e.type === 'character' && ['demo-character','sample-gym-b','sample-gym-c','sample-gym-d'].includes(e.id));
const realNow = Date.now;
const realRandom = Math.random;
const firstDay = '2027-01-04';

function run(frequency, seed, rest) {
  const player = fresh(), rpg = writableRpg(player, rules);
  const stages = {};
  let completed = 0, trip = 0, voiceCount = 0, repeated = 0, earned = 0, spent = 0;
  let firstRomance = null, beforeBreak, afterBreak, firstPurchase = null, firstArea = null;
  let n = 0;
  const lastLine = new Map();
  const random = () => randomAt(seed, n++);
  Math.random = random;
  function charge(action) {
    const prior = player.pt;
    const result = action();
    earned += Math.max(0, player.pt - prior);
    spent += Math.max(0, prior - player.pt);
    return result;
  }
  for (let i = 0; i < 365; i++) {
    const date = addDays(firstDay, i);
    const time = dayStart(date) + 3 * 3600000;
    Date.now = () => time;
    const day = i % 7;
    const paused = rest && i >= 90 && i < 146;
    const snapshot = () => ({ pt: player.pt, xp: avatarExperience(player), rpg: rpg.points, affinity: Object.values(socialOf(player).people).map(x => x.affinity) });
    if (i === 90) beforeBreak = structuredClone(snapshot());
    if (i === 146) afterBreak = structuredClone(snapshot());

    if (!paused && day % 2 === 0 && day / 2 < frequency) {
      const lower = completed % 2 === 1;
      startWorkout(player, lower ? '下半身' : '上半身');
      charge(() => chooseEncounter(entries, player, random, date));
      const session = player.session;
      const ids = lower ? [9, 10, 11, 12] : [completed % 4 ? 0 : 1, 2, 4, completed % 4 ? 7 : 8];
      const load = 12 + Math.floor(completed / 12);
      for (const id of ids) for (let set = 0; set < 2; set++) recordSet(player, id, String(load), '8');
      const budget = workoutBudget(entries, player, time);
      charge(() => {
        assert.ok(finishWorkout(player, date, random, date));
        player.pt += (budget.available ? budget.pt : 0) - 100;
        if (!budget.available) player.rewards.pop();
      });
      recordRpgWorkout(rpg, session, rules, date);
      Object.assign(player.history.at(-1), { id: 'sim-session-' + completed++, rpgDate: date, finishedAt: time });
      const actor = session.encounter?.character;
      if (actor) {
        charge(() => {
          improveRelationship(entries, player, actor, 'train', date);
          improveRelationship(entries, player, actor, 'finish', date);
          discoverCharacterContent(entries, player, actor);
        });
      }
      charge(() => sealRewards(entries, player, 'workout', time, random));
      charge(() => openReward(player, player.rewards.length - 1));
    }
    if (!paused && [0, 2, 4].includes(day)) {
      const met = trainers.filter(e => socialOf(player).people[e.id]?.met);
      if (met.length) {
        const actor = met[Math.floor(random() * met.length)].id;
        const dialogue = selectSocialDialogue(entries, player, actor, ['rest'], random);
        if (dialogue) {
          voiceCount++;
          if (lastLine.get(actor) === dialogue.id) repeated++;
          lastLine.set(actor, dialogue.id);
          charge(() => improveRelationship(entries, player, actor, 'talk', date));
          discoverCharacterContent(entries, player, actor);
        }
      }
      discoverAreas(entries, player, date);
      const open = areas.filter(e => rpg.found.includes(e.id));
      if (firstArea === null && open.length === areas.length) firstArea = i + 1;
      const target = open.find(e => !rpg.clears[e.data.boss]) ?? open[trip % open.length] ?? entries.find(e => e.id === 'rpg-forest');
      const party = companions(entries, player, target, date);
      const companion = party.length ? party[Math.floor(random() * party.length)].data.character : null;
      const id = 'sim-trip-' + trip++;
      startAdventure(entries, player, target.id, companion, time, Math.floor(random() * 4294967296), id,
        { boss: Boolean(rpg.clears[target.id] && target.data.boss && !rpg.clears[target.data.boss]) });
      const active = rpg.active;
      resolveAdventure(player, id, active.choices[0]?.id ?? null, active.ready);
      charge(() => claimAdventure(player, id, date));
      charge(() => openChests(player, commerceOf(player).chests.filter(e => e.opened === null).map(e => e.id), time, rules));
      for (const slot of ['weapon', 'armor', 'accessory']) {
        const strength = e => Object.values(e.data.stats).reduce((sum, points) => sum + points, 0);
        const best = gear.filter(e => e.data.slot === slot && rpg.inventory[e.id]).sort((a, b) => strength(b) - strength(a))[0];
        if (best) equipGear(entries, player, best.id);
      }
    }
    if (!paused) {
      if (day === 0) {
        const outfit = closet.find(e => e.data.wardrobe.price <= player.pt && !progressOf(player).owned.includes(e.id));
        if (outfit && charge(() => purchaseGarment(outfit, player)) && firstPurchase === null) firstPurchase = i + 1;
      }
      if (firstRomance === null && romances.some(e => scenarioAvailable(e, player))) firstRomance = i + 1;
      const unread = stories.find(e => !progressOf(player).read.includes(e.id) && scenarioAvailable(e, player));
      if (unread) charge(() => finishScenario(entries, player, unread));
      if (day === 6) {
        sealQuests(entries, player, date, undefined, time);
        for (const [id, quest] of Object.entries(rpg.quests)) if (!quest.claimed) charge(() => claimQuest(player, id, date));
      }
    }
    if ([30, 90, 180, 365].includes(i + 1)) {
      assert.ok(decode(JSON.stringify(player)));
      stages[i + 1] = {
        visits: player.visits, xp: { ...avatarExperience(player) }, levels: levelsFor(player), abilities: statsFor(entries, player, date).base,
        earned, spent, pt: player.pt, gear: gear.filter(e => rpg.inventory[e.id]).length,
        outfits: closet.filter(e => progressOf(player).owned.includes(e.id)).length,
        met: Object.values(socialOf(player).people).filter(p => p.met).length,
        maximumAffinity: Math.max(0, ...Object.values(socialOf(player).people).map(p => p.affinity)),
        stories: stories.filter(e => progressOf(player).read.includes(e.id)).length, voiceCount, repeated,
      };
    }
  }
  if (rest) assert.deepEqual(afterBreak, beforeBreak);
  assert.equal(player.pt, earned - spent);
  return { frequency, rest, seed, firstRomance, firstPurchase, firstArea, restPreserved: rest, stages };
}

try {
  const results = [];
  for (const frequency of [1, 2, 3, 4]) for (const rest of [false, true]) {
    for (const seed of [97, 311, 481, 1243, 3967, 17297]) results.push(run(frequency, seed, rest));
  }
  console.log(JSON.stringify({ restDays: 56, storiesAvailable: stories.length, outfitTotal: closet.length,
    gearTotal: gear.length, results }, null, 2));
} finally {
  Date.now = realNow;
  Math.random = realRandom;
}
