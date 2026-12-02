import { includesCondition, meets, progressOf, writableProgress } from './conditions.mjs';

export function unlocked(entry, state) {
  return progressOf(state).unlocked.includes(entry.id);
}

export function playable(entry, state, date) {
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
    if (entry.enabled && !entry.deleted && !Object.hasOwn(p.tickets, entry.id) &&
        [entry.unlock, entry.reveal, ...(entry.type === 'scenario' ? entry.data.scenes.flatMap(scene => [scene.unlock, ...(scene.choices ?? []).map(choice => choice.unlock)]) : [])].some(condition => includesCondition(condition, 'chance'))) {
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

export function chooseDialogue(entries, state, random = Math.random, speaker) {
  const p = progressOf(state);
  let candidates = entries.filter(entry => entry.type === 'dialogue' && entry.id !== p.lastDialogue &&
    (!speaker || entry.data.character === speaker) && playable(entry, state) &&
    entries.some(character => character.id === entry.data.character && playable(character, state)));
  if (candidates.some(entry => !p.read.includes(entry.id))) {
    candidates = candidates.filter(entry => !p.read.includes(entry.id));
  }
  if (!candidates.length) return undefined;
  let draw = random() * candidates.reduce((sum, entry) => sum + (entry.data.weight ?? 1), 0);
  return candidates.find(entry => (draw -= entry.data.weight ?? 1) < 0);
}
