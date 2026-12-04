import { applyPrize, freezePrize } from './rpg-adventure.mjs';
import { rulesFor } from './rpg-stats.mjs';
import { gameDay } from './game-clock.mjs';
import { includesCondition, meets, progressOf, recordedWorkoutDay, writableProgress } from './conditions.mjs';
import { chooseDialogue, markRead, markUnlocked, playable, unlocked } from './content-game.mjs';
import { newPerson, personOf, socialOf, writableSocial } from './social-state.mjs';

export const utcDay = gameDay;
export const enabled = entry => entry.enabled && !entry.deleted;
export const characterRules = (entries, id) => entries.findLast(entry =>
  entry.type === 'relationship' && enabled(entry) && entry.data.character === id)?.data;
export const characterMet = (entries, character, state) => {
  const rules = characterRules(entries, character.id);
  return rules ? Boolean(rules.initial || personOf(state, character.id).met) : unlocked(character, state);
};
export const canMeet = (entries, character, state) => enabled(character) && characterMet(entries, character, state);

function person(state, id) {
  const people = writableSocial(state).people;
  if (!Object.hasOwn(people, id)) Object.defineProperty(people, id, {
    value: newPerson(), enumerable: true, writable: true, configurable: true,
  });
  return people[id];
}

export function migrateSocial(state, entries) {
  if (socialOf(state).migrated) return;
  const legacy = entries.find(entry => entry.type === 'relationship' && entry.data.legacy);
  if (!legacy) return;
  const data = legacy.data;
  const trainer = person(state, data.character);
  trainer.met ||= state.visits > 0 || state.aff > 0 || progressOf(state).unlocked.includes(data.character);
  trainer.affinity = Math.max(trainer.affinity, state.aff);
  trainer.xp = Math.max(trainer.xp, Math.min(Number.MAX_SAFE_INTEGER, state.visits * 100));
  trainer.level = Math.max(trainer.level, Math.floor(trainer.xp / data.bondStep));
  const social = writableSocial(state);
  social.migrated = true;
  for (const id of progressOf(state).read) {
    const entry = entries.find(item => item.id === id);
    if (entry && ['dialogue', 'scenario'].includes(entry.type)) remember(entry, state, null);
  }
}

export function remember(entry, state, date = utcDay()) {
  const social = writableSocial(state);
  const character = entry.data.character ?? null;
  if (!Object.hasOwn(social.memories, entry.id)) {
    Object.defineProperty(social.memories, entry.id, {
      value: { character, date }, enumerable: true, writable: true, configurable: true,
    });
  }
  if (character) {
    const progress = person(state, character);
    if (!progress.unlocked.includes(entry.id)) progress.unlocked.push(entry.id);
  }
}

export function grantRewards(ids, entries, state) {
  const progress = writableProgress(state);
  for (const id of ids ?? []) {
    const entry = entries.find(item => item.id === id && enabled(item));
    if (!entry || progress.owned.includes(id)) continue;
    const points = entry.type === 'reward' ? (entry.data.points ?? 0) : 0;
    if (!Number.isSafeInteger(state.pt + points)) continue;
    const prize = freezePrize({ items: [id] }, entries);
    for (const item of prize.items) item.points = points;
    const awarded = applyPrize(state, prize, gameDay(), { rules: rulesFor(entries), unlockedIsOwned: false });
    if (awarded.length && !socialOf(state).notices.includes(id)) writableSocial(state).notices.push(id);
  }
}

export function relationshipMilestones(entries, state, id) {
  const rules = characterRules(entries, id);
  if (!rules) return;
  const progress = person(state, id);
  progress.level = Math.max(progress.level, Math.floor(progress.xp / rules.bondStep));
  for (const stage of rules.stages ?? []) {
    if (progress.affinity >= stage.min) grantRewards(stage.rewards, entries, state);
  }
  for (const stage of rules.bondRewards ?? []) {
    if (progress.level >= stage.min) grantRewards(stage.rewards, entries, state);
  }
}

export function improveRelationship(entries, state, id, kind, date = utcDay()) {
  const rules = characterRules(entries, id);
  if (!rules) return [];
  const progress = person(state, id);
  if (kind === 'talk' && progress.lastTalkDay === date) return [];
  if (kind === 'talk') progress.lastTalkDay = date;
  const before = { affinity: progress.affinity, level: progress.level };
  const gain = rules.gains?.[kind];
  progress.affinity = Math.min(100, progress.affinity + (gain?.affinity ?? 0));
  progress.xp = Math.min(Number.MAX_SAFE_INTEGER, progress.xp + (gain?.xp ?? 0));
  progress.events = [...progress.events.slice(-59), { kind, date }];
  relationshipMilestones(entries, state, id);
  return [progress.affinity > before.affinity && 'affinity', progress.level > before.level && 'bond'].filter(Boolean);
}

export function chooseEncounter(entries, state, random = Math.random, date = utcDay()) {
  migrateSocial(state, entries);
  if (!state.session || Object.hasOwn(state.session, 'encounter')) return;
  state.session.encounter = null;
  if (socialOf(state).privacy) return;
  const candidates = entries.flatMap(character => {
    if (character.type !== 'character' || !enabled(character)) return [];
    const rules = characterRules(entries, character.id);
    if (!rules?.encounter) return [];
    const tickets = writableProgress(state).tickets;
    if ((includesCondition(rules.encounter.when, 'chance') || includesCondition(rules.encounter.force, 'chance')) &&
        !Object.hasOwn(tickets, character.id)) tickets[character.id] = random();
    if (!meets(rules.encounter.when, state, character.id, date)) return [];
    const progress = person(state, character.id);
    return [{ character, cfg: rules.encounter, progress }];
  });
  const forced = candidates.find(({ cfg, progress, character }) => !progress.met &&
    cfg.force && meets(cfg.force, state, character.id, date));
  const rescued = candidates.filter(({ cfg, progress }) => !progress.met && progress.misses >= cfg.pity)
    .sort((a, b) => b.progress.misses - a.progress.misses)[0];
  let selection = forced ?? rescued;
  if (!selection) {
    const passed = candidates.filter(({ cfg }) => random() < cfg.chance);
    const unseen = passed.filter(item => !item.progress.met);
    const pool = unseen.length ? unseen : passed;
    let draw = pool.length ? random() * pool.reduce((sum, item) => sum + item.cfg.weight, 0) : 0;
    selection = pool.find(item => (draw -= item.cfg.weight) < 0);
  }
  for (const item of candidates) {
    if (item === selection) item.progress.misses = 0;
    else if (!item.progress.met) item.progress.misses = Math.min(1000, item.progress.misses + 1);
  }
  if (!selection) return;
  const { character, progress } = selection;
  const first = !progress.met;
  progress.met = true;
  markUnlocked(character, state);
  improveRelationship(entries, state, character.id, 'encounter', date);
  discoverCharacterContent(entries, state, character.id);
  const today = Date.parse(date);
  const previousDay = state.history.reduce((latest, row) => {
    const time = Date.parse(recordedWorkoutDay(row));
    return time <= today ? Math.max(latest, time) : latest;
  }, -Infinity);
  const longBreak = Number.isFinite(previousDay) && today - previousDay >= 7 * 86400000;
  const dialogue = selectSocialDialogue(entries, state, character.id, (first ? ['first', 'gymBefore'] : [...(longBreak ? ['return'] : []), 'reunion', 'gymBefore']), random);
  state.session.encounter = { character: character.id, first, pending: true, dialogue: dialogue?.id ?? null };
}

export function selectSocialDialogue(entries, state, id, contexts, random = Math.random) {
  if (socialOf(state).privacy) return undefined;
  const picked = chooseDialogue(entries, state, random, id, contexts);
  return picked ? recordDialogue(picked, state) : undefined;
}

export function recordDialogue(entry, state) {
  markRead(entry, state);
  remember(entry, state);
  const progress = writableProgress(state);
  progress.read = [...progress.read.filter(id => id !== entry.id), entry.id];
  progress.lastDialogue = entry.id;
  return entry;
}

export function discoverCharacterContent(entries, state, character) {
  const actor = entries.find(item => item.type === 'character' && item.id === character);
  if (!actor || socialOf(state).privacy || !canMeet(entries, actor, state)) return;
  for (const entry of entries) {
    if (entry.data.character !== character || !['scenario', 'illustration'].includes(entry.type) ||
        unlocked(entry, state) || !playable(entry, state)) continue;
    markUnlocked(entry, state);
    if (entry.type === 'illustration') remember(entry, state);
    const notices = writableSocial(state).notices;
    if (!notices.includes(entry.id)) notices.push(entry.id);
  }
}

export function partnerAllowed(entries, state, character) {
  if (!canMeet(entries, character, state)) return false;
  const rules = characterRules(entries, character.id);
  return !rules || Boolean(rules.partner && meets(rules.partner, state, character.id));
}

export function setPartner(entries, state, id) {
  const progress = writableProgress(state);
  if (id === null) {
    const changed = progress.partner !== null;
    progress.partner = null;
    return changed;
  }
  const character = entries.find(entry => entry.id === id && entry.type === 'character');
  if (!character || !partnerAllowed(entries, state, character) || progress.partner === id) return false;
  progress.partner = id;
  discoverCharacterContent(entries, state, id);
  const dialogue = selectSocialDialogue(entries, state, id, ['partner']);
  writableSocial(state).lastEvent = dialogue ? { character: id, context: 'partner', dialogue: dialogue.id } : null;
  return true;
}

export function eventAvailable(entry, state, date = utcDay()) {
  return enabled(entry) && meets(entry.unlock, state, entry.id, date) &&
    meets(entry.data.participation, state, entry.id, date) &&
    meets({ op: 'period', start: entry.data.start, end: entry.data.end }, state, entry.id, date);
}

export function attendEvent(entries, state, entry) {
  if (!eventAvailable(entry, state) || progressOf(state).read.includes(entry.id)) return false;
  markRead(entry, state);
  remember(entry, state);
  grantRewards(entry.data.rewards, entries, state);
  const character = entry.data.character;
  if (character) {
    improveRelationship(entries, state, character, 'event');
    discoverCharacterContent(entries, state, character);
  }
  return true;
}

export function scenarioAvailable(entry, state) {
  if (!enabled(entry)) return false;
  if (progressOf(state).read.includes(entry.id)) return true;
  if (includesCondition(entry.unlock, 'partner') && !meets(entry.unlock, state, entry.id)) return false;
  return playable(entry, state);
}

export function finishScenario(entries, state, entry) {
  if (!scenarioAvailable(entry, state)) return false;
  const first = !progressOf(state).read.includes(entry.id);
  delete writableSocial(state).bookmarks[entry.id];
  if (!first) return true;
  markRead(entry, state);
  remember(entry, state);
  if (entry.data.character) improveRelationship(entries, state, entry.data.character, 'story');
  grantRewards(entry.data.rewards, entries, state);
  if (entry.data.character) discoverCharacterContent(entries, state, entry.data.character);
  for (const scene of entry.data.scenes) {
    if (!scene.illustration || !meets(scene.unlock, state, entry.id)) continue;
    const illustration = entries.find(item => item.id === scene.illustration && enabled(item) && playable(item, state));
    if (illustration) {
      markUnlocked(illustration, state);
      remember(illustration, state);
    }
  }
  return true;
}
