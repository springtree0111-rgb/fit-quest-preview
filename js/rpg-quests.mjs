import { weekStart as weekOf } from './game-clock.mjs';
import { allReadings } from './avatar-model.mjs';
import { levelsFor } from './avatar-growth.mjs';
import { day } from './conditions.mjs';
import { applyPrize, checkRpg, freezePrize } from './rpg-adventure.mjs';
import { rulesFor, isEnabled } from './rpg-stats.mjs';
import { getKey, rpgOf, writableRpg } from './rpg-state.mjs';

export function dateOfWorkout(row) {
  if (row.rpgDate) return row.rpgDate;
  const parts = row.date.split(/[/-]/);
  return parts.length === 3 ? parts.map((part, i) => part.padStart(i ? 2 : 4, '0')).join('-') : '';
}

export function questPeriod(quest, date) {
  if ((quest.start && date < quest.start) || (quest.end && date > quest.end)) return undefined;
  if (quest.pace === 'daily') return date;
  if (quest.pace === 'weekly') return 'w-' + weekOf(date);
  if (quest.pace === 'monthly') return 'm-' + date.slice(0, 7);
  if (quest.pace === 'seasonal') return 's-' + quest.start;
  return quest.pace;
}

function inPeriod(value, quest, date) {
  if (!day(value) || value > date || (quest.start && value < quest.start) || (quest.end && value > quest.end)) return false;
  if (quest.pace === 'daily') return value === date;
  if (quest.pace === 'weekly') return weekOf(value) === weekOf(date);
  if (quest.pace === 'monthly') return value.slice(0, 7) === date.slice(0, 7);
  return true;
}

function questScope(entries, entry, state, date, studio) {
  const config = entry.data.quest;
  const rpg = rpgOf(state, rulesFor(entries));
  const withinWindow = stamp => stamp === undefined ||
    ((config.from === undefined || stamp >= config.from) && (config.until === undefined || stamp < config.until));
  const workout = state.history.filter(row => !row.archiveOnly && inPeriod(dateOfWorkout(row), config, date) && withinWindow(row.finishedAt));
  const runs = rpg.history.filter(run => inPeriod(run.date, config, date) && withinWindow(run.finishedAt));
  const uniqueDays = new Set(state.history.filter(row => !row.archiveOnly).map(dateOfWorkout).filter(value => day(value) && value <= date && weekOf(value) === weekOf(date)));
  const clears = Object.fromEntries(Object.keys(rpg.clears).map(id => [id, runs.filter(row => row.area === id && row.won).length]));
  const events = Object.fromEntries(Object.keys(rpg.events).map(id => [id, runs.filter(row => row.eventId === id).length]));
  const archiveCount = studio?.images.filter(item => inPeriod(item.date, config, date)).length ?? 0;
  const readings = studio ? allReadings(studio, state).filter(row => !row.archiveOnly && inPeriod(row.date, config, date)).length : 0;
  const metrics = {
    readings, updates: archiveCount, levels: levelsFor(state, studio?.thresholds ?? undefined),
    rest: rpg.plan.rested.filter(value => inPeriod(value, config, date)).length,
    weekMet: rpg.plan.week > 0 && uniqueDays.size >= rpg.plan.week,
    longMet: state.history.filter(row => !row.archiveOnly).length >= rpg.plan.long, partnerRuns: runs.filter(row => row.won && row.companion && (!config.character || row.companion === config.character)).length,
  };
  const dated = ['daily', 'weekly', 'monthly', 'seasonal'].includes(config.pace) || Boolean(config.start || config.end);
  const scope = dated ? { history: workout, visits: workout.length, rpgScope: { clears, events } } : {};
  return { ...state, ...scope, rpgMetrics: metrics };
}

export function questCheck(entries, entry, state, date, studio) {
  return checkRpg(entries, entry.data.quest.goal, questScope(entries, entry, state, date, studio), entry.id, date);
}

export function questProgress(entries, entry, state, date, studio) {
  const scoped = questScope(entries, entry, state, date, studio);
  const goal = entry.data.quest.goal;
  const requirements = goal.op === 'all' && goal.conditions.length ? goal.conditions : [goal];
  return { total: requirements.length,
    completed: requirements.filter(requirement => checkRpg(entries, requirement, scoped, entry.id, date)).length };
}

export function sealQuests(entries, state, date, studio, now) {
  let changed = false;
  for (const entry of entries) {
    if (entry.type !== 'quest' || !entry.data.quest || !isEnabled(entry)) continue;
    const period = questPeriod(entry.data.quest, date);
    if (!period) continue;
    const key = entry.id + ':' + period;
    if (state.gameClock?.blockedQuests.includes(key) || getKey(state.rpg?.quests ?? {}, key, null)) continue;
    if (!checkRpg(entries, entry.unlock, state, entry.id, date) || !questCheck(entries, entry, state, date, studio)) continue;
    const rpg = writableRpg(state, rulesFor(entries));
    rpg.quests[key] = { id: entry.id, name: entry.name, date, ...(now === undefined ? {} : { earnedAt: now }), claimed: null, private: Boolean(entry.data.quest.character), prize: freezePrize(entry.data.quest.prize, entries) };
    changed = true;
  }
  return changed;
}

export function claimQuest(state, key, date) {
  const entry = getKey(state.rpg?.quests ?? {}, key, null);
  if (!entry || entry.claimed) return false;
  applyPrize(state, entry.prize, date);
  entry.claimed = date;
  return true;
}

export function planRest(state, entries, date, confirmed, today) {
  if (!day(date)) return false;
  const plan = writableRpg(state, rulesFor(entries)).plan;
  if (!confirmed) {
    if (plan.rest.includes(date)) return false;
    plan.rest.push(date);
    return true;
  }
  if (date > today || !plan.rest.includes(date) || plan.rested.includes(date)) return false;
  plan.rested.push(date);
  return true;
}
