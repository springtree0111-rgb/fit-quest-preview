import { catalog, programs } from './catalog.mjs';
import { gameDay } from './game-clock.mjs';

export function startWorkout(state, program, key) {
  if (state.session || !Object.hasOwn(programs, program)) return false;
  state.session = { program, ids: [...programs[program]], sets: [], note: '' };
  if (key) state.session.key = key;
  return true;
}

export function exerciseStats(state, id) {
  const exercise = catalog[id];
  const recorded = state.session?.sets.filter(set => set.i === id) ?? [];
  const matches = state.history.filter(entry => entry.details.some(set => set.i === id));
  const day = gameDay();
  const history = matches.findLast(entry => historyDay(entry) === day) ?? matches.at(-1);
  const previous = history?.details.filter(set => set.i === id).map(({ w, r }) => ({ w, r })) ?? state.last[id] ?? [];
  const { w, r } = recorded.at(-1) ?? previous.at(-1) ??
    { w: exercise.initialWeight, r: exercise.initialReps };
  let best = null;
  for (const sets of [...state.history.map(entry => entry.details), recorded]) {
    for (const set of sets) {
      if (set.i !== id) continue;
      best = Math.max(best ?? 0, set.w * (1 + set.r / 40));
    }
  }
  return { count: recorded.length, planned: state.session?.planned?.[id] ?? exercise.plannedSets, previous, next: { w, r }, best,
    recorded: state.session?.sets.flatMap((set, index) => set.i === id ? [{ ...set, index }] : []) ?? [] };
}

export const loadOf = sets => sets.reduce((total, set) => total + set.w * set.r, 0);
const historyDay = row => row.rpgDate ?? row.date.replaceAll('/', '-').split('-').map((part, i) =>
  i ? part.padStart(2, '0') : part).join('-');
const estimate = set => set.w * (1 + set.r / 40);

export function workoutDay(state, day = gameDay()) {
  const sessions = state.history.filter(row => historyDay(row) === day);
  const done = sessions.flatMap(row => row.details);
  const current = state.session?.sets ?? [];
  const baseline = new Map();
  const best = new Map();
  for (const row of state.history) {
    if (historyDay(row) >= day) continue;
    for (const set of row.details) baseline.set(set.i, Math.max(baseline.get(set.i) ?? 0, estimate(set)));
  }
  for (const set of [...done, ...current]) {
    const score = estimate(set);
    if (baseline.has(set.i) && score > baseline.get(set.i)) best.set(set.i, Math.max(best.get(set.i) ?? 0, score));
  }
  return { day, sessions, done, current, best };
}

export function setPlannedSets(state, id, planned) {
  const session = state.session;
  if (!session?.ids.includes(id) || !Number.isInteger(planned) || planned < 1 || planned > 30) return false;
  if ((session.planned?.[id] ?? catalog[id].plannedSets) === planned) return false;
  (session.planned ??= {})[id] = planned;
  return true;
}

function setValue(id, weight, reps) {
  const w = Number(weight);
  const r = Number(reps);
  if (!weight.trim() || !Number.isFinite(w) || w < 0 ||
      !Number.isInteger(r) || r < 1 || !Number.isFinite(w * (1 + r / 40)) || !Number.isFinite(w * r)) return null;
  return { i: id, w, r };
}

function syncWeight(state, id) {
  const { next } = exerciseStats(state, id);
  state.weights[id] = next.w;
}

export function recordSet(state, id, weight, reps) {
  if (!state.session?.ids.includes(id)) return false;
  const set = setValue(id, weight, reps);
  if (!set) return false;
  state.session.sets.push(set);
  state.weights[id] = set.w;
  return true;
}

export function changeRecordedSet(state, index, weight, reps) {
  const original = state.session?.sets[index];
  if (!original) return false;
  if (weight === undefined) state.session.sets.splice(index, 1);
  else {
    const next = setValue(original.i, weight, reps);
    if (!next) return false;
    state.session.sets[index] = next;
  }
  syncWeight(state, original.i);
  return true;
}

export function removeExercise(state, id, keepRecords) {
  const session = state.session;
  if (!session?.ids.includes(id)) return false;
  session.ids = session.ids.filter(item => item !== id);
  if (!keepRecords) {
    session.sets = session.sets.filter(set => set.i !== id);
    syncWeight(state, id);
  }
  return true;
}

export function addExercise(state, id) {
  const session = state.session;
  if (!session || !catalog[id] || session.ids.includes(id)) return false;
  session.ids.push(id);
  return true;
}
