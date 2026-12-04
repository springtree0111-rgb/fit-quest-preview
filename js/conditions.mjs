import { gameDay } from './game-clock.mjs';
import { baseStats, defaultRules, seedPoints, statKeys } from './rpg-stats.mjs';
import { catalog, muscles } from './catalog.mjs';

export const identifier = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(value);
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const integer = value => Number.isSafeInteger(value) && value >= 0;
export const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const progressOf = state => state.contentProgress ?? { unlocked: [], read: [], owned: [], tickets: {}, lastDialogue: null, partner: null };
export const writableProgress = state => state.contentProgress ??= progressOf(state);

export function validProgress(p) {
  return record(p) && ['unlocked', 'read', 'owned'].every(key =>
    Array.isArray(p[key]) && p[key].every(identifier) && new Set(p[key]).size === p[key].length) &&
    record(p.tickets) && Object.entries(p.tickets).every(([key, value]) => identifier(key) && value >= 0 && value < 1 && typeof value === 'number') &&
    (p.lastDialogue === null || identifier(p.lastDialogue)) && (p.partner === null || identifier(p.partner));
}

export const referenceConditions = { read: ['scenario', 'dialogue'], owned: ['item', 'outfit', 'accessory', 'reward', 'gear', 'title', 'scenario', 'illustration', 'background', 'media', 'pose', 'expression', 'theme'], partner: ['character'], characterAffinity: ['character'], characterBond: ['character'], met: ['character'], wearing: ['outfit'],
  areaClear: ['area'], areaFound: ['area'], bossDefeat: ['monster'], companionClear: ['area'], eventSeen: ['rpgEvent'], companion: ['character'],
  resource: ['gear', 'item', 'title', 'outfit', 'accessory', 'reward'] };
const metrics = ['visits', 'muscleVisits', 'exerciseVisits', 'xp', 'stage', 'affinity', 'bond', 'clears', 'trainingStreak', 'trainingDays'];
const muscleMetrics = ['muscleVisits', 'xp', 'stage'];
const validExercise = n => integer(n) && n < catalog.length;

export function validCondition(c, depth = 0) {
  if (depth > 8 || !record(c) || typeof c.op !== 'string') return false;
  if (c.op === 'all' || c.op === 'any') {
    return Array.isArray(c.conditions) && c.conditions.length <= 30 && c.conditions.every(x => validCondition(x, depth + 1));
  }
  if (metrics.includes(c.op)) return integer(c.min) &&
    (!muscleMetrics.includes(c.op) || muscles.includes(c.muscle)) &&
    (c.op !== 'exerciseVisits' || validExercise(c.exercise));
  if (Object.hasOwn(referenceConditions, c.op)) return identifier(c.id) &&
    (c.op !== 'companionClear' || identifier(c.character)) &&
    (!['characterAffinity', 'characterBond'].includes(c.op) || integer(c.min)) && (c.min === undefined || integer(c.min));
  if (['rpgStat', 'avatarLevel', 'programVisits', 'bodyReadings', 'avatarUpdates', 'restPlan', 'weeklyPlan', 'longPlan', 'partnerRuns'].includes(c.op)) {
    return integer(c.min) && (c.op !== 'rpgStat' || statKeys.includes(c.stat)) &&
      (c.op !== 'avatarLevel' || muscles.includes(c.muscle)) &&
      (c.op !== 'programVisits' || ['上半身', '下半身'].includes(c.program));
  }
  if (c.op === 'best') return c.exercise === undefined || validExercise(c.exercise);
  if (c.op === 'period') return day(c.start) && day(c.end) && c.start <= c.end;
  if (c.op === 'chance') return typeof c.probability === 'number' && c.probability >= 0 && c.probability <= 1;
  return c.op === 'first';
}

function bestImproved(history, exercise) {
  const previous = history.slice(0, -1);
  const last = history.at(-1);
  if (!last || last.archiveOnly) return false;
  const estimate = set => set.w * (1 + set.r / 40);
  return last.details.some(set => {
    if (exercise !== undefined && set.i !== exercise) return false;
    let best = null;
    for (const workout of previous) {
      if (workout.archiveOnly) continue;
      for (const old of workout.details) {
        if (old.i === set.i) best = Math.max(best ?? 0, estimate(old));
      }
    }
    return best !== null && estimate(set) > best;
  });
}

export function recordedWorkoutDay(workout) {
  if (!workout?.details?.length || workout.archiveOnly) return undefined;
  if (day(workout.rpgDate)) return workout.rpgDate;
  const legacy = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(workout.date ?? '');
  const date = legacy ? `${legacy[1]}-${legacy[2].padStart(2, '0')}-${legacy[3].padStart(2, '0')}` : workout.date;
  return day(date) ? date : undefined;
}

function trainingStreak(history, date) {
  if (!day(date)) return 0;
  const dates = new Set(history.map(recordedWorkoutDay));
  let end = Date.parse(date);
  let count = 0;
  while (dates.has(new Date(end).toISOString().slice(0, 10))) {
    count++;
    end -= 86400000;
  }
  return count;
}

export function meets(c, state, entryId, date = gameDay()) {
  if (!c) return true;
  const p = progressOf(state);
  switch (c.op) {
    case 'all': return c.conditions.every(child => meets(child, state, entryId, date));
    case 'any': return c.conditions.some(child => meets(child, state, entryId, date));
    case 'visits': return state.visits >= c.min;
    case 'trainingStreak': return trainingStreak(state.history, date) >= c.min;
    case 'trainingDays': return new Set(state.history.map(recordedWorkoutDay).filter(value => value && value <= date)).size >= c.min;
    case 'muscleVisits': return state.history.filter(h => !h.archiveOnly && h.details.some(set => catalog[set.i].muscle === c.muscle)).length >= c.min;
    case 'exerciseVisits': return state.history.filter(h => !h.archiveOnly && h.details.some(set => set.i === c.exercise)).length >= c.min;
    case 'xp': return state.xp[c.muscle] >= c.min;
    case 'stage': return Math.floor(state.xp[c.muscle] / 100) >= c.min;
    case 'affinity': return state.aff >= c.min;
    case 'bond': return Math.floor(state.visits / 5) >= c.min;
    case 'clears': return state.adventures >= c.min;
    case 'rpgStat': return (state.rpgStats ?? baseStats(state.rpg?.points ?? seedPoints(state, defaultRules), defaultRules))[c.stat] >= c.min;
    case 'areaClear': return ((state.rpgScope ? state.rpgScope.clears[c.id] : state.rpg?.clears[c.id]) ?? 0) >= (c.min ?? 1);
    case 'bossDefeat': return (state.rpg?.clears[c.id] ?? 0) >= (c.min ?? 1);
    case 'companionClear': return (state.rpg?.history.filter(run => run.area === c.id && run.companion === c.character && run.won).length ?? 0) >= (c.min ?? 1);
    case 'areaFound': return state.rpg?.found.includes(c.id) === true;
    case 'eventSeen': return ((state.rpgScope ? state.rpgScope.events[c.id] : state.rpg?.events[c.id]) ?? 0) >= (c.min ?? 1);
    case 'resource': return (state.rpg?.inventory[c.id] ?? (p.owned.includes(c.id) ? 1 : 0)) >= (c.min ?? 1);
    case 'companion': return state.rpgCompanion === c.id;
    case 'programVisits': return state.history.filter(item => !item.archiveOnly && item.program === c.program).length >= c.min;
    case 'avatarLevel': return (state.rpgMetrics?.levels?.[c.muscle] ?? 0) >= c.min;
    case 'bodyReadings': return (state.rpgMetrics?.readings ?? 0) >= c.min;
    case 'avatarUpdates': return (state.rpgMetrics?.updates ?? 0) >= c.min;
    case 'restPlan': return (state.rpgMetrics?.rest ?? 0) >= c.min;
    case 'weeklyPlan': return state.rpgMetrics?.weekMet === true;
    case 'longPlan': return state.rpgMetrics?.longMet === true;
    case 'partnerRuns': return (state.rpgMetrics?.partnerRuns ?? 0) >= c.min;
    case 'best': return bestImproved(state.history, c.exercise);
    case 'read': return p.read.includes(c.id);
    case 'owned': return p.owned.includes(c.id) ||
      (c.id === 'legacy-outfit-0' && state.owned.includes(0)) ||
      (c.id === 'legacy-outfit-1' && state.owned.includes(1));
    case 'characterAffinity': return (state.social?.people[c.id]?.affinity ?? 0) >= c.min;
    case 'characterBond': return (state.social?.people[c.id]?.level ?? 0) >= c.min;
    case 'met': return state.social?.people[c.id]?.met === true;
    case 'wearing': return state.social?.worn === c.id && meets({ op: 'owned', id: c.id }, state, entryId, date);
    case 'partner': return p.partner === c.id;
    case 'period': return c.start <= date && date <= c.end;
    case 'chance': return p.tickets[entryId] < c.probability;
    case 'first': return !p.read.includes(entryId);
    default: return false;
  }
}

export function includesCondition(c, op) {
  return Boolean(c && (c.op === op ||
    (['all', 'any'].includes(c.op) && c.conditions.some(child => includesCondition(child, op)))));
}
