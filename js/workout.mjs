import { catalog, programs } from './catalog.mjs';

export function startWorkout(state, program) {
  if (state.session || !Object.hasOwn(programs, program)) return false;
  state.session = { program, ids: [...programs[program]], sets: [], note: '' };
  return true;
}

export function exerciseStats(state, id) {
  const exercise = catalog[id];
  const recorded = state.session?.sets.filter(set => set.i === id) ?? [];
  const previous = state.last[id] ?? [];
  const next = previous[Math.min(recorded.length, previous.length - 1)] ??
    { w: exercise.initialWeight, r: exercise.initialReps };
  let best = null;
  for (const sets of [...state.history.map(entry => entry.details), recorded]) {
    for (const set of sets) {
      if (set.i !== id) continue;
      best = Math.max(best ?? 0, set.w * (1 + set.r / 40));
    }
  }
  return { count: recorded.length, planned: state.session?.planned?.[id] ?? exercise.plannedSets, previous, next, best };
}

export function setPlannedSets(state, id, planned) {
  const session = state.session;
  if (!session?.ids.includes(id) || !Number.isInteger(planned) || planned < 1 || planned > 30) return false;
  if ((session.planned?.[id] ?? catalog[id].plannedSets) === planned) return false;
  (session.planned ??= {})[id] = planned;
  return true;
}

export function recordSet(state, id, weight, reps) {
  if (!state.session?.ids.includes(id)) return false;
  const w = Number(weight);
  const r = Number(reps);
  if (!weight.trim() || !Number.isFinite(w) || w < 0 ||
      !Number.isInteger(r) || r < 1 || !Number.isFinite(w * (1 + r / 40))) return false;
  state.session.sets.push({ i: id, w, r });
  state.weights[id] = w;
  return true;
}

export function removeExercise(state, id, keepRecords) {
  const session = state.session;
  if (!session?.ids.includes(id)) return false;
  session.ids = session.ids.filter(item => item !== id);
  if (!keepRecords) session.sets = session.sets.filter(set => set.i !== id);
  return true;
}

export function addExercise(state, id) {
  const session = state.session;
  if (!session || !catalog[id] || session.ids.includes(id)) return false;
  session.ids.push(id);
  return true;
}
