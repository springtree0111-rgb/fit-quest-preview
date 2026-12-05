import { awardTypes, duplicateModes } from './operations-schema.mjs';
import { muscles } from './catalog.mjs';
import { day, identifier, integer, record } from './conditions.mjs';
import { rarities, defaultRules, seedPoints, slots, statKeys } from './rpg-stats.mjs';

export const getKey = (map, key, fallback) => Object.hasOwn(map, key) ? map[key] : fallback;
export const rpgOf = (state, rules = defaultRules) => state.rpg ?? {
  schema: 1, points: seedPoints(state, rules), legacyClears: state.adventures, training: {},
  inventory: {}, equipped: {}, found: [], clears: {}, events: {}, misses: {}, starts: {},
  bondDays: {}, active: null, history: [], quests: {}, plan: { week: 2, long: 12, rest: [], rested: [] },
};
export const writableRpg = (state, rules) => state.rpg ??= rpgOf(state, rules);
const map = (value, check) => record(value) && Object.entries(value).every(([id, item]) => identifier(id) && check(item));
const checkedDate = value => value === null || day(value);
const str = value => typeof value === 'string' && value.length <= 10000;
const time = value => integer(value) && value <= 8640000000000000;
const idOrNull = value => value === null || identifier(value);
const pool = (v, check, cap) => Array.isArray(v) && v.length <= cap && v.every(check);
const rewardTypes = awardTypes;
const reward = v => record(v) && identifier(v.id) && str(v.name) && rewardTypes.includes(v.type) &&
  duplicateModes.includes(v.duplicate) && idOrNull(v.character) &&
  integer(v.convertPT) && integer(v.points);
const prize = v => record(v) && integer(v.pt) && integer(v.xp) && pool(v.items, reward, 260);
const line = value => record(value) && str(value.text) && typeof value.private === 'boolean' &&
  (value.skill === undefined || (value.private && identifier(value.skill)));
const choice = value => record(value) && identifier(value.id) && str(value.name) && str(value.text) &&
  Number.isFinite(value.modifier) && value.modifier >= -0.6 && value.modifier <= 0.6 &&
  typeof value.success === 'boolean' && typeof value.private === 'boolean' && prize(value.prize) &&
  (value.event === null || (record(value.event) && identifier(value.event.id) && str(value.event.name) &&
    str(value.event.text) && typeof value.event.private === 'boolean' && typeof value.event.success === 'boolean' && prize(value.event.prize)));
const resolved = value => record(value) && identifier(value.id) && identifier(value.area) && str(value.name) &&
  idOrNull(value.companion) && day(value.date) && (value.finishedAt === undefined || time(value.finishedAt)) && typeof value.won === 'boolean' &&
  typeof value.first === 'boolean' && typeof value.event === 'boolean' && checkedDate(value.claimed) &&
  (value.boss === undefined || identifier(value.boss)) &&
  (value.rarity === null || rarities.includes(value.rarity)) && prize(value.prize) &&
  pool(value.logs, line, 24) && idOrNull(value.eventId) && integer(value.bondCap) && integer(value.affinity) &&
  integer(value.bondStep) && value.bondStep > 0;

function activeRun(value) {
  return record(value) && identifier(value.id) && identifier(value.area) && str(value.name) &&
    ['boss', 'enemyAsset', 'supply'].every(key => value[key] === undefined || identifier(value[key])) &&
    idOrNull(value.companion) && idOrNull(value.background) && idOrNull(value.portrait) &&
    ['quick', 'choice', 'timed'].includes(value.mode) && time(value.started) && time(value.ready) &&
    value.ready >= value.started && day(value.date) &&
    Number.isInteger(value.seed) && value.seed >= 0 && value.seed <= 0xffffffff &&
    Number.isFinite(value.chance) && value.chance >= 0 && value.chance <= 1 &&
    pool(value.choices, choice, 24) && pool(value.logs, line, 24) &&
    prize(value.base) && prize(value.first) && typeof value.bonusFirst === 'boolean' &&
    (value.event === null || (record(value.event) && identifier(value.event.id) && str(value.event.name) &&
      str(value.event.text) && typeof value.event.private === 'boolean' && typeof value.event.success === 'boolean' && prize(value.event.prize))) &&
    (value.drop === null || (record(value.drop) && identifier(value.drop.id) &&
      (value.drop.minimum === null || rarities.includes(value.drop.minimum)) &&
      (value.drop.pity === null || (record(value.drop.pity) && integer(value.drop.pity.after) &&
        value.drop.pity.after > 0 && rarities.includes(value.drop.pity.rarity))) &&
      typeof value.drop.guaranteed === 'boolean' && pool(value.drop.rows, row => record(row) && rarities.includes(row.rarity) &&
        Number.isFinite(row.weight) && row.weight > 0 && prize(row.prize), 80) && value.drop.rows.length > 0 &&
      [value.drop.minimum, value.drop.pity?.rarity].filter(Boolean)
        .every(rarity => value.drop.rows.some(row => rarities.indexOf(row.rarity) >= rarities.indexOf(rarity))))) &&
    integer(value.bondCap) && integer(value.affinity) && integer(value.bondStep) && value.bondStep > 0;
}

export function validRpg(value) {
  return record(value) && value.schema === 1 && record(value.points) &&
    Object.keys(value.points).length === statKeys.length && statKeys.every(key => integer(value.points[key])) &&
    integer(value.legacyClears) && record(value.training) &&
    Object.entries(value.training).every(([date, entry]) => day(date) && record(entry) &&
      typeof entry.stamina === 'boolean' && muscles.every(part => integer(entry[part]) && entry[part] <= 24)) && map(value.inventory, count => integer(count) && count > 0) &&
    record(value.equipped) && Object.entries(value.equipped).every(([slot, id]) => Object.hasOwn(slots, slot) && identifier(id)) &&
    pool(value.found, identifier, 2000) && map(value.clears, integer) && map(value.events, integer) &&
    map(value.misses, integer) && record(value.starts) && Object.entries(value.starts).every(([date, n]) => day(date) && integer(n)) &&
    map(value.bondDays, data => record(data) && day(data.date) && integer(data.count)) &&
    (value.active === null || activeRun(value.active)) && pool(value.history, resolved, 5000) &&
    new Set(value.history.map(result => result.id)).size === value.history.length &&
    (!value.active || !value.history.some(result => result.id === value.active.id)) &&
    record(value.quests) && Object.entries(value.quests).every(([key, item]) =>
      key.length < 110 && record(item) && identifier(item.id) && str(item.name) && day(item.date) &&
      (item.earnedAt === undefined || time(item.earnedAt)) && checkedDate(item.claimed) && typeof item.private === 'boolean' && prize(item.prize)) &&
    record(value.plan) && integer(value.plan.week) && value.plan.week <= 7 && integer(value.plan.long) &&
    value.plan.long >= 1 && value.plan.long <= 365 && pool(value.plan.rest, day, 5000) && pool(value.plan.rested, day, 5000);
}
