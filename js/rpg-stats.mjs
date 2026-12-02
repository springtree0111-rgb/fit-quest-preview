import { muscles, catalog } from './catalog.mjs';

export const statKeys = ['STR', 'VIT', 'AGI', 'DEF', 'STA'];
export const slots = { weapon: '武器', armor: '防具', accessory: 'アクセサリー' };
export const rarities = ['N', 'R', 'SR', 'SSR', 'UR'];
export const partsToStats = {
  胸: { STR: 1 }, 背中: { STR: 0.6, DEF: 0.4 }, 肩: { STR: 0.6, DEF: 0.4 },
  腕: { STR: 1 }, 腹: { VIT: 0.5, DEF: 0.5 }, 臀部: { STR: 0.3, AGI: 0.4, VIT: 0.3 },
  脚: { AGI: 0.6, VIT: 0.4 },
};
export const defaultRules = {
  mapping: partsToStats, multiplier: 1, divisor: 8, base: 3, maxRuns: 6, maxBond: 1,
  weights: { STR: 1.25, VIT: 1, AGI: 0.9, DEF: 1, STA: 0.85 }, variance: 0.12,
};
export const isEnabled = item => item.enabled && !item.deleted;
export const rulesFor = entries => entries.findLast(item => item.type === 'rpgRules' && isEnabled(item))?.data ?? defaultRules;
export const emptyStats = () => Object.fromEntries(statKeys.map(key => [key, 0]));
const safeAdd = (a, b) => Math.min(Number.MAX_SAFE_INTEGER, a + b);

export function creditParts(points, parts, rules) {
  for (const key of statKeys) {
    const amount = muscles.reduce((sum, part) => sum + parts[part] * (rules.mapping[part]?.[key] ?? 0), 0);
    points[key] = safeAdd(points[key], Math.round(amount * rules.multiplier));
  }
}
export function seedPoints(state, rules) {
  const points = emptyStats();
  creditParts(points, state.xp, rules);
  points.STA = safeAdd(points.STA, state.visits * 8);
  return points;
}
export function recordRpgWorkout(rpg, session, rules, date) {
  const amounts = Object.fromEntries(muscles.map(part => [part, 0]));
  const previous = rpg.training[date] ??= { ...amounts, stamina: false };
  for (const set of session.sets) {
    const part = catalog[set.i].muscle;
    const gain = Math.min(24 - previous[part], 8);
    previous[part] += gain;
    amounts[part] += gain;
  }
  creditParts(rpg.points, amounts, rules);
  if (!previous.stamina) {
    rpg.points.STA = safeAdd(rpg.points.STA, 8);
    previous.stamina = true;
  }
}
export const baseStats = (points, rules) => Object.fromEntries(statKeys.map(key =>
  [key, rules.base + Math.floor(Math.sqrt(points[key] / rules.divisor))]));
export const powerOf = (stats, weights = defaultRules.weights) => statKeys.reduce((sum, key) => sum + stats[key] * weights[key], 0);

export function addStats(stats, bonus, factor = 1) {
  for (const key of statKeys) stats[key] += (bonus?.[key] ?? 0) * factor;
  return stats;
}
