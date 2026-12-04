import { operationsRefs } from './operations-schema.mjs';
import { inWindow } from './game-clock.mjs';
import { rpgRefs } from './rpg-schema.mjs';
import { catalog } from './catalog.mjs';
import { includesCondition, meets, progressOf, writableProgress } from './conditions.mjs';

export function unlocked(entry, state) {
  return progressOf(state).unlocked.includes(entry.id);
}

export function playable(entry, state, date) {
  if (entry.data.managed && !unlocked(entry, state)) return false;
  const retained = unlocked(entry, state) && !includesCondition(entry.unlock, 'first');
  return entry.enabled && !entry.deleted && (retained || meets(entry.unlock, state, entry.id, date)) &&
    (!entry.once || !progressOf(state).read.includes(entry.id));
}

export function presentation(entry, state) {
  if (!entry.enabled || entry.deleted) return 'hidden';
  if (unlocked(entry, state) || entry.visibility === 'public') return 'full';
  if (!meets(entry.reveal, state, entry.id)) return 'hidden';
  return { existence: 'existence', hint: 'hint', revealed: 'existence', hidden: 'hidden' }[entry.visibility];
}

export function drawTickets(entries, state, random = Math.random) {
  const p = writableProgress(state);
  let changed = false;
  for (const entry of entries) {
    if (!entry.enabled || entry.deleted || Object.hasOwn(p.tickets, entry.id)) continue;
    const conditions = [entry.unlock, entry.reveal];
    if (entry.type === 'scenario') conditions.push(...entry.data.scenes.flatMap(scene =>
      [scene.unlock, ...(scene.choices ?? []).map(choice => choice.unlock)]));
    rpgRefs(entry, () => {}, condition => conditions.push(condition));
    operationsRefs(entry, () => {}, condition => conditions.push(condition));
    if (conditions.some(condition => includesCondition(condition, 'chance'))) {
      p.tickets[entry.id] = random();
      changed = true;
    }
  }
  return changed;
}

export function markUnlocked(entry, state) {
  const progress = writableProgress(state);
  if (!progress.unlocked.includes(entry.id)) progress.unlocked.push(entry.id);
}

export function markRead(entry, state) {
  markUnlocked(entry, state);
  const progress = writableProgress(state);
  if (!progress.read.includes(entry.id)) progress.read.push(entry.id);
}

export function chooseDialogue(entries, state, random = Math.random, speaker, contexts = ['rest']) {
  const p = progressOf(state);
  let candidates = entries.filter(entry => entry.type === 'dialogue' &&
    (!speaker || entry.data.character === speaker) && enabledDialogue(entry, state, contexts, entries) &&
    entries.some(character => character.id === entry.data.character && character.enabled && !character.deleted &&
      (state.social?.people[character.id]?.met || playable(character, state))));
  const priorities = entry => Math.min(...(entry.data.contexts ?? ['rest']).map(context => {
    const index = contexts.indexOf(context);
    return index < 0 ? Infinity : index;
  }));
  if (!candidates.length) return undefined;
  const alternatives = candidates.filter(entry => entry.id !== p.lastDialogue);
  if (alternatives.length) candidates = alternatives;
  else if (!candidates.some(entry => entry.data.contexts?.some(context =>
    contexts.includes(context) && ['first', 'return', 'best', 'streak', 'partner'].includes(context)))) return undefined;
  const priority = Math.min(...candidates.map(priorities));
  candidates = candidates.filter(entry => priorities(entry) === priority);
  const order = new Map(p.read.map((id, index) => [id, index]));
  const oldest = Math.min(...candidates.map(entry => order.get(entry.id) ?? -1));
  candidates = candidates.filter(entry => (order.get(entry.id) ?? -1) === oldest);
  let draw = random() * candidates.reduce((sum, entry) => sum + (entry.data.weight ?? 1), 0);
  return candidates.find(entry => (draw -= entry.data.weight ?? 1) < 0);
}

function enabledDialogue(entry, state, contexts, entries) {
  if (!entry.enabled || entry.deleted || !(entry.data.contexts ?? ['rest']).some(context => contexts.includes(context))) return false;
  if (entry.data.partnerOnly && progressOf(state).partner !== entry.data.character) return false;
  if (entry.data.contexts?.includes('best') && !meets({ op: 'best', exercise: entry.data.exercise }, state, entry.id)) return false;
  if (entry.data.contexts?.includes('outfit') && !meets({ op: 'wearing', id: entry.data.outfit }, state, entry.id)) return false;
  if (entry.data.contexts?.includes('seasonal')) {
    const event = entries.find(candidate => candidate.id === entry.data.event && candidate.enabled && !candidate.deleted);
    if (!event || (event.type === 'festival' ? !inWindow(event.data) :
      !meets({ op: 'period', start: event.data.start, end: event.data.end }, state, entry.id))) return false;
  }
  const workout = state.history.at(-1);
  if (entry.data.muscle && (workout?.archiveOnly || !workout?.details.some(set => catalog[set.i].muscle === entry.data.muscle))) return false;
  return meets(entry.unlock, state, entry.id) && (!entry.once || !progressOf(state).read.includes(entry.id));
}
