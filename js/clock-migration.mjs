import { muscles } from './catalog.mjs';
import { addDays, gameDay, weekStart } from './game-clock.mjs';

const own = (value, key) => Object.hasOwn(value ?? {}, key) ? value[key] : undefined;

// Calendar-only 0.7 entries have no instant. Conservatively carry overlapping buckets
// into the cutover day; cumulative XP, PT, archived entries and receipts are left intact.
export function migrateClock(state, now = Date.now()) {
  if (state.gameClock) return;
  const today = gameDay(now);
  const previous = addDays(today, -1);
  state.gameClock = { cutover: now, date: today, blockedQuests: [] };
  const avatar = state.avatarGrowth?.days;
  if (avatar && own(avatar, previous)) {
    avatar[today] = Object.fromEntries(muscles.map(key =>
      [key, Math.min(18, (own(avatar, today)?.[key] ?? 0) + avatar[previous][key])]));
  }
  const rpg = state.rpg;
  if (rpg) {
    const old = own(rpg.training, previous);
    if (old) {
      const current = own(rpg.training, today);
      rpg.training[today] = { ...Object.fromEntries(muscles.map(key => [key, Math.min(24, old[key] + (current?.[key] ?? 0))])),
        stamina: old.stamina || Boolean(current?.stamina) };
    }
    if (own(rpg.starts, previous)) rpg.starts[today] = Math.min(Number.MAX_SAFE_INTEGER,
      (own(rpg.starts, today) ?? 0) + rpg.starts[previous]);
    for (const bucket of Object.values(rpg.bondDays)) if (bucket.date === previous) bucket.date = today;
    for (const [key, receipt] of Object.entries(rpg.quests)) {
      if (receipt.date !== previous) continue;
      if (key.endsWith(':' + previous)) state.gameClock.blockedQuests.push(receipt.id + ':' + today);
      if (weekStart(today) !== weekStart(previous) && key.endsWith(':w-' + weekStart(previous))) {
        state.gameClock.blockedQuests.push(receipt.id + ':w-' + weekStart(today));
      }
      if (today.slice(0, 7) !== previous.slice(0, 7) && key.endsWith(':m-' + previous.slice(0, 7))) {
        state.gameClock.blockedQuests.push(receipt.id + ':m-' + today.slice(0, 7));
      }
    }
  }
  for (const person of Object.values(state.social?.people ?? {})) {
    if (person.lastTalkDay === previous) person.lastTalkDay = today;
  }
}

export function validGameClock(clock) {
  return clock && Number.isSafeInteger(clock.cutover) && clock.cutover >= 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(clock.date) && Array.isArray(clock.blockedQuests) &&
    clock.blockedQuests.every(key => typeof key === 'string' && key.length < 110);
}
