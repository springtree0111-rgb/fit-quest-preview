import { day, identifier, integer, record } from './conditions.mjs';
import { rarities } from './rpg-stats.mjs';

export const commerceOf = state => state.commerce ?? {
  schema: 1, ledger: [], chests: [], purchases: {}, claims: {}, events: {}, read: [],
  favorites: [], acquired: {}, settings: { sound: true, simple: false, dashboard: true, theme: 'standard' },
};
export const commerce = state => state.commerce ??= commerceOf(state);
const str = (value, limit = 160) => typeof value === 'string' && value.length <= limit;
const list = (value, fn, max = 5000) => Array.isArray(value) && value.length <= max && value.every(fn);
const map = (value, fn) => record(value) && Object.entries(value).every(([id, item]) => str(id, 180) && fn(item));
const timestamp = integer;
export const validBirthday = value => typeof value === 'string' && /^\d{2}-\d{2}$/.test(value) && day('2000-' + value);
const prize = value => record(value) && integer(value.pt) && integer(value.xp) &&
  list(value.items, item => record(item) && identifier(item.id) && str(item.name) && str(item.type), 260);
const effects = value => record(value) && ['glow', 'instant'].includes(value.effect) &&
  [value.asset, value.sound, value.bgm].every(id => id === null || identifier(id));

export function validCommerce(value) {
  return record(value) && value.schema === 1 &&
    (value.talkDays === undefined || map(value.talkDays, days => list(days, row =>
      record(row) && /^\d{4}-\d{2}-\d{2}$/.test(row.day) && timestamp(row.at), 2000))) &&
    list(value.ledger, row => record(row) && timestamp(row.at) && (row.id === undefined || identifier(row.id)) && Number.isSafeInteger(row.delta) &&
      integer(row.balance) && str(row.reason) && str(row.ref), 10000) &&
    list(value.chests, row => record(row) && identifier(row.id) && identifier(row.definition) && str(row.name) &&
      timestamp(row.at) && (row.opened === null || timestamp(row.opened)) && rarities.includes(row.rarity) &&
      prize(row.prize) && effects(row.effects) && list(row.result, item => record(item) && str(item.label) && (item.id === undefined || identifier(item.id)) &&
        typeof item.duplicate === 'boolean', 260)) &&
    new Set(value.chests.map(row => row.id)).size === value.chests.length &&
    map(value.purchases, item => record(item) && integer(item.count) && timestamp(item.at)) &&
    map(value.claims, integer) && map(value.events, item => record(item) && timestamp(item.entered) && (item.root === undefined || identifier(item.root)) &&
      (item.until === undefined || timestamp(item.until)) && map(item.stages, stage => record(stage) &&
        timestamp(stage.earned) && (stage.claimKey === undefined || str(stage.claimKey, 180)) && (stage.claimed === null || timestamp(stage.claimed)) && prize(stage.prize) && str(stage.name))) &&
    list(value.read, identifier) && list(value.favorites, identifier) &&
    map(value.acquired, item => record(item) && timestamp(item.at) && (item.event === null || identifier(item.event))) &&
    record(value.settings) && ['sound', 'simple', 'dashboard'].every(key => typeof value.settings[key] === 'boolean') &&
    (value.settings.birthday === undefined || validBirthday(value.settings.birthday)) &&
    (value.settings.dashboardParts === undefined || record(value.settings.dashboardParts) &&
      Object.entries(value.settings.dashboardParts).every(([key, part]) => ['boxes', 'news', 'events', 'quests'].includes(key) && typeof part === 'boolean')) &&
    ['standard', 'forest', 'dusk'].includes(value.settings.theme);
}

export function transact(state, before, reason, ref = '', now = Date.now()) {
  const delta = state.pt - before;
  if (!delta) return;
  const ledger = commerce(state).ledger;
  ledger.push({ id: crypto.randomUUID(), at: now, delta, balance: state.pt, reason, ref });
  if (ledger.length > 10000) ledger.splice(0, ledger.length - 10000);
}

export function markAcquired(state, id, now = Date.now(), event = null) {
  const saved = commerce(state).acquired;
  if (!Object.hasOwn(saved, id)) saved[id] = { at: now, event };
}

export function recordTalkDay(state, character, day, at = Date.now()) {
  const days = commerce(state).talkDays ??= {};
  if (!Object.hasOwn(days, character)) days[character] = [];
  const history = days[character];
  if (history.some(row => row.day === day)) return;
  history.push({ day, at });
  if (history.length > 2000) history.shift();
}
