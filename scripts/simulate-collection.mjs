import { readFileSync } from 'node:fs';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { dayStart, addDays } from '../js/game-clock.mjs';
import { areaBlock, claimAdventure, discoverAreas, equipGear, openChests, randomAt,
  resolveAdventure, startAdventure, statsFor } from '../js/rpg-adventure.mjs';
import { writableRpg } from '../js/rpg-state.mjs';
import { recordRpgWorkout, rulesFor } from '../js/rpg-stats.mjs';
import { fresh } from '../js/storage.mjs';
import { meets } from '../js/conditions.mjs';

const packages = ['demo-v04', 'demo-v05', 'demo-v06', 'demo-v07', 'demo-v08', 'trainer-art', 'trainer-expressions',
  'official-backgrounds', 'official-cast', 'official-relationships', 'official-expeditions', 'official-collection'];
const { entries } = packages.reduce((lib, name) => planImport(lib,
  parsePackage(readFileSync(new URL('../content/' + name + '.json', import.meta.url), 'utf8'))).next, emptyLibrary());
const expedition = entries.filter(entry => entry.type === 'area' && entry.id.startsWith('exp-area-'));
const forest = entries.find(entry => entry.id === 'rpg-forest');
const gear = entries.filter(entry => entry.type === 'gear' && entry.id.startsWith('exp-'));
const fieldbooks = entries.filter(entry => entry.type === 'quest' && entry.id.startsWith('collection-fieldbook-'));
const rules = rulesFor(entries);
const milestones = new Set([30, 90, 180]);
const firstDay = '2027-01-01';
const median = items => items.sort((a, b) => a - b)[Math.floor(items.length / 2)];

function simulate(workouts, adventures, seed) {
  const player = fresh();
  const rpg = writableRpg(player, rules);
  let runNumber = 0, sessions = 0, finalArea = null, firstGear = null, beforeRest, afterRest;
  const snapshots = {};
  for (let d = 0; d < 180; d++) {
    const date = addDays(firstDay, d);
    const time = dayStart(date);
    const frequency = workouts === 'return' ? (d >= 28 && d < 70 ? 0 : 3) : workouts;
    if (d === 28) beforeRest = statsFor(entries, player, date).base;
    if (d === 70) afterRest = statsFor(entries, player, date).base;
    const weekday = d % 7;
    if (weekday % 2 === 0 && weekday / 2 < frequency) {
      const sets = Array.from({ length: 3 }, () => ({ i: sessions % 2 ? 5 : 0, w: 20, r: 8 }));
      sessions++;
      player.history.push({ date, details: sets });
      recordRpgWorkout(rpg, { sets }, rules, date);
    }
    discoverAreas(entries, player, date);
    if (adventures === 'daily' || weekday === 0 || weekday === 2 || weekday === 4) {
      const found = expedition.filter(area => rpg.found.includes(area.id));
      if (found.length === expedition.length && finalArea === null) finalArea = d + 1;
      const pick = found.find(area => !rpg.clears[area.data.boss]) ?? found[runNumber % found.length] ?? forest;
      const boss = Boolean(rpg.clears[pick.id] && pick.data.boss && !rpg.clears[pick.data.boss]);
      const id = 'sim-' + runNumber++;
      if (areaBlock(entries, pick, player, null, date)) throw new Error('Blocked simulation area');
      startAdventure(entries, player, pick.id, null, time, Math.floor(randomAt(seed, runNumber) * 4294967296), id, { boss });
      const active = rpg.active;
      resolveAdventure(player, id, active.choices[0]?.id ?? null, active.ready);
      const random = Math.random;
      let draw = 0;
      Math.random = () => randomAt(seed + runNumber, 1000 + draw++);
      try {
        claimAdventure(player, id, date);
      } finally {
        Math.random = random;
      }
      openChests(player, (player.commerce?.chests ?? []).filter(row => row.opened === null).map(row => row.id), time, rules);
      if (firstGear === null && gear.some(item => rpg.inventory[item.id])) firstGear = d + 1;
      for (const slot of ['weapon', 'armor', 'accessory']) {
        const sum = item => Object.values(item.data.stats).reduce((total, amount) => total + amount, 0);
        const best = gear.filter(item => item.data.slot === slot && rpg.inventory[item.id]).sort((a, b) => sum(b) - sum(a))[0];
        if (best) equipGear(entries, player, best.id);
      }
    }
    if (milestones.has(d + 1)) snapshots[d + 1] = {
      sessions, finalArea, firstGear, equipment: gear.filter(item => rpg.inventory[item.id]).length,
      bosses: expedition.filter(area => rpg.clears[area.data.boss]).length,
      fieldbookGoals: fieldbooks.filter(quest => meets(quest.data.quest.goal, player, quest.id, date)).length,
    };
  }
  return { snapshots, keepsBaseAfterRest: JSON.stringify(beforeRest) === JSON.stringify(afterRest) };
}

const seeds = Array.from({ length: 16 }, (_, i) => 1200 + i * 53);
const report = [];
for (const adventures of ['weekly-three', 'daily']) {
  for (const workouts of [0, 1, 2, 3, 4, 'return']) {
    const trajectories = seeds.map(seed => simulate(workouts, adventures, seed));
    const checkpoints = Object.fromEntries([...milestones].map(day => {
      const rows = trajectories.map(run => run.snapshots[day]);
      const summary = Object.fromEntries(Object.keys(rows[0]).map(key =>
        [key, median(rows.map(row => row[key] ?? Infinity))]));
      return [day, summary];
    }));
    report.push({ adventures, workouts, checkpoints,
      ...(workouts === 'return' ? { retainsAbilityAfter42Days: trajectories.every(run => run.keepsBaseAfterRest) } : {}) });
  }
}
console.log(JSON.stringify({ seeds: seeds.length, gearTotal: gear.length, report }, null, 2));
