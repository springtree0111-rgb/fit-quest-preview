import { addAvatarExperience, todayKey } from './avatar-growth.mjs';
import { catalog, outfits } from './catalog.mjs';

export function finishWorkout(state, date, random = Math.random, growthDate = todayKey()) {
  const session = state.session;
  if (!session?.sets.length) return false;

  addAvatarExperience(state, session.sets, growthDate);
  const performed = new Map();
  for (const set of session.sets) {
    if (!performed.has(set.i)) performed.set(set.i, []);
    performed.get(set.i).push({ w: set.w, r: set.r });
    state.xp[catalog[set.i].muscle] += Math.round(10 * state.mult);
  }
  for (const [id, sets] of performed) state.last[id] = sets;

  state.pt += 100;
  state.aff = Math.min(100, state.aff + 5);
  state.visits++;
  const bonus = random() < 0.15 ? 150 : 30;
  state.rewards.push({ open: false, label: 'ボーナス ' + bonus + ' PT', bonus });
  state.history.push({
    date, program: session.program, note: session.note,
    sets: session.sets.length, details: session.sets,
  });
  state.session = null;
  return true;
}

export function openReward(state, id) {
  const reward = state.rewards[id];
  if (!reward || reward.open) return false;
  reward.open = true;
  state.pt += reward.bonus;
  return true;
}

export function buyOutfit(state, id) {
  const outfit = outfits[id];
  if (!outfit || state.pt < outfit.cost || state.owned.includes(id)) return false;
  state.pt -= outfit.cost;
  state.owned.push(id);
  return true;
}
