import { day, identifier, integer, record } from './conditions.mjs';

export const activities = ['encounter', 'train', 'finish', 'talk', 'story', 'adventure', 'event'];
export const dialogueContexts = ['first', 'reunion', 'gymBefore', 'gymAfter', 'muscle', 'best', 'return', 'streak', 'expeditionStart', 'expeditionWin', 'expeditionReturn',
  'rest', 'affinity', 'bond', 'partner', 'outfit', 'seasonal', 'adventureBefore', 'adventureAfter'];
export const homeModes = ['avatar', 'partner', 'pair', 'illustration'];

export const newPerson = () => ({ met: false, affinity: 0, xp: 0, level: 0, misses: 0, lastTalkDay: null,
  events: [], unlocked: [] });
export const socialOf = state => state.social ?? {
  migrated: false, people: {}, memories: {}, bookmarks: {}, notices: [], lastEvent: null,
  worn: null, homeIllustration: null, privacy: false, home: 'avatar', speed: 25, volume: 0.7,
};
export const writableSocial = state => state.social ??= socialOf(state);
export const personOf = (state, id) => Object.hasOwn(socialOf(state).people, id) ? socialOf(state).people[id] : newPerson();

const map = (value, check) => record(value) && Object.entries(value).every(([id, item]) => identifier(id) && check(item));
const idList = items => Array.isArray(items) && items.every(identifier) && new Set(items).size === items.length;
const optionalDay = value => value === null || day(value);
const event = value => record(value) && activities.includes(value.kind) && day(value.date);
const person = value => record(value) && typeof value.met === 'boolean' &&
  ['affinity', 'xp', 'level', 'misses'].every(key => integer(value[key])) && value.affinity <= 100 &&
  optionalDay(value.lastTalkDay) && idList(value.unlocked) &&
  Array.isArray(value.events) && value.events.length <= 60 && value.events.every(event);

export function validSocial(value) {
  return record(value) && typeof value.migrated === 'boolean' && typeof value.privacy === 'boolean' &&
    (value.worn == null || identifier(value.worn)) &&
    (value.homeIllustration == null || identifier(value.homeIllustration)) && homeModes.includes(value.home) && integer(value.speed) && value.speed <= 80 &&
    Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 1 &&
    map(value.people, person) && map(value.memories, item => record(item) &&
      (item.character === null || identifier(item.character)) && optionalDay(item.date)) &&
    map(value.bookmarks, identifier) && idList(value.notices) &&
    (value.lastEvent === null || (record(value.lastEvent) && identifier(value.lastEvent.character) &&
      dialogueContexts.includes(value.lastEvent.context) && identifier(value.lastEvent.dialogue)));
}

export function validEncounter(value) {
  return record(value) && identifier(value.character) && typeof value.first === 'boolean' &&
    typeof value.pending === 'boolean' && (value.dialogue === null || identifier(value.dialogue));
}
