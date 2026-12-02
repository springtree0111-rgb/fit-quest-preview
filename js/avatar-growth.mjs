import { catalog, muscles } from './catalog.mjs';

export const growthThresholds = [0, 60, 160, 300, 480, 700, 960];
export const dayCap = 18;
export const zeroParts = () => Object.fromEntries(muscles.map(part => [part, 0]));
export const dateKey = value => new Date(value).toISOString().slice(0, 10);
export const todayKey = () => dateKey(Date.now());

export function growthProgress(xp, thresholds = growthThresholds) {
  let level = 0;
  while (level + 1 < thresholds.length && xp >= thresholds[level + 1]) level++;
  return { xp, level, cap: thresholds.length - 1,
    nextXp: level === thresholds.length - 1 ? 0 : thresholds[level + 1] - xp };
}

export function avatarExperience(state) {
  return state.avatarGrowth?.xp ?? state.xp;
}

export function levelsFor(state, thresholds = growthThresholds) {
  const xp = avatarExperience(state);
  return Object.fromEntries(muscles.map(part => [part, growthProgress(xp[part], thresholds).level]));
}

export function addAvatarExperience(state, sets, date) {
  const data = state.avatarGrowth ??= { xp: { ...state.xp }, days: {} };
  const daily = data.days[date] ??= zeroParts();
  const counts = new Map();
  for (const { i } of sets) {
    const exercise = catalog[i];
    const count = counts.get(i) ?? 0;
    if (!exercise || count >= 4) continue;
    counts.set(i, count + 1);
    for (const [part, amount] of Object.entries(exercise.growth)) {
      const gain = Math.min(dayCap - daily[part], amount, Number.MAX_SAFE_INTEGER - data.xp[part]);
      daily[part] += gain;
      data.xp[part] += gain;
    }
  }
}

export function validGrowth(value) {
  function parts(data, cap) {
    return data && typeof data === 'object' && Object.keys(data).length === muscles.length &&
      muscles.every(part => Number.isSafeInteger(data[part]) && data[part] >= 0 && data[part] <= cap);
  }
  return value && parts(value.xp, Number.MAX_SAFE_INTEGER) && value.days && typeof value.days === 'object' &&
    !Array.isArray(value.days) && Object.entries(value.days).every(([date, xp]) =>
      /^\d{4}-\d{2}-\d{2}$/.test(date) && parts(xp, dayCap));
}
