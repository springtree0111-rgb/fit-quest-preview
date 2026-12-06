import { commerce, commerceOf, transact } from './commerce-state.mjs';
import { day, progressOf } from './conditions.mjs';
import { addDays, dayStart, gameDay, inWindow, weekStart } from './game-clock.mjs';
import { applyPrize, checkRpg, drawReward, freezePrize, ownsPrize } from './rpg-adventure.mjs';
import { questCheck } from './rpg-quests.mjs';
import { getKey, writableRpg } from './rpg-state.mjs';
import { isEnabled, rarities, rulesFor } from './rpg-stats.mjs';
import { personOf, socialOf } from './social-state.mjs';

export const lookup = (entries, id) => entries.find(entry => entry.id === id && isEnabled(entry));

export function visibility(entries, entry, state, now = Date.now()) {
  if (!entry || !isEnabled(entry)) return 'hidden';
  if (entry.type === 'festival' && entry.data.birthday &&
      (socialOf(state).privacy || !commerceOf(state).settings.birthday)) return 'hidden';
  const character = entry.type === 'character' ? entry.id : entry.data.character ?? entry.data.wardrobe?.character;
  if (character && !personOf(state, character).met) return 'hidden';
  if (socialOf(state).privacy && (character || entry.data.romantic ||
      ['portrait', 'illustration', 'scenario', 'dialogue'].includes(entry.type))) return 'hidden';
  const progress = progressOf(state);
  if (progress.unlocked.includes(entry.id) || progress.owned.includes(entry.id)) return 'full';
  const date = gameDay(now);
  if (entry.visibility === 'public') return 'full';
  if (entry.visibility === 'hidden' || !checkRpg(entries, entry.reveal, state, entry.id, date)) return 'hidden';
  return entry.visibility === 'hint' ? 'hint' : 'existence';
}

export function collectOffers(entries, state, now = Date.now()) {
  return entries.filter(entry => {
    if (entry.type !== 'offer' || visibility(entries, entry, state, now) === 'hidden' || !inWindow(entry.data, now)) return false;
    const product = lookup(entries, entry.data.product);
    if (visibility(entries, product, state, now) === 'hidden') return false;
    const event = lookup(entries, entry.data.festival);
    return !entry.data.festival || Boolean(event && visibility(entries, event, state, now) !== 'hidden' &&
      (entry.data.channel === 'exchange' ? now >= Date.parse(event.data.returnAt ?? event.data.endAt) :
        festivalPhase(event, state, now) === 'active'));
  });
}

export function offerBlock(entries, state, offer, now = Date.now()) {
  if (!offer || !collectOffers(entries, state, now).includes(offer) ||
      visibility(entries, offer, state, now) !== 'full') return '現在は購入できません。';
  const product = lookup(entries, offer.data.product);
  if (visibility(entries, product, state, now) !== 'full') return '現在は購入できません。';
  if (product.type !== 'chest' && product.data.duplicate !== 'stack' && ownsPrize(state, product.id, product.type)) return '所持済みです。';
  if ((getKey(commerceOf(state).purchases, offer.id, null)?.count ?? 0) >= (offer.data.limit ?? 1)) return '購入上限に達しました。';
  const date = gameDay(now);
  if (![offer.unlock, offer.data.purchase].every(goal => checkRpg(entries, goal, state, offer.id, date))) return '購入条件を満たしていません。';
  if (state.pt < offer.data.price) return 'PTが不足しています。';
  return '';
}

export function buyOffer(entries, state, id, now = Date.now(), roll) {
  const offer = lookup(entries, id);
  if (offerBlock(entries, state, offer, now)) return false;
  const prize = freezePrize({ items: [offer.data.product] }, entries, 0, now);
  if (!prize.items.length) return false;
  const before = state.pt;
  state.pt -= offer.data.price;
  const afterPrice = state.pt;
  transact(state, before, offer.data.channel === 'exchange' ? '交換所' : 'ショップ購入', id, now);
  applyPrize(state, prize, gameDay(now), { now, roll, rules: rulesFor(entries), event: offer.data.festival ?? null });
  const saved = commerce(state);
  saved.purchases[id] = { count: (getKey(saved.purchases, id, null)?.count ?? 0) + 1, at: now };
  transact(state, afterPrice, '商品付随の報酬', id, now);
  return true;
}

export function sealRewards(entries, state, source, now = Date.now(), roll = Math.random, studio) {
  const date = gameDay(now);
  let changed = false;
  for (const entry of entries) {
    if (entry.type !== 'rewardRule' || !isEnabled(entry)) continue;
    const d = entry.data;
    if ((d.source !== 'condition' && d.source !== source) || !inWindow(d, now)) continue;
    const suffix = d.pace === 'daily' ? date : d.pace === 'weekly' ? weekStart(date) : 'once';
    const key = entry.id + ':' + suffix;
    const current = commerceOf(state).claims;
    const count = getKey(current, key, 0);
    if (count >= (d.limit ?? 1) || (d.source === 'condition' && count)) continue;
    if (!checkRpg(entries, entry.unlock, state, entry.id, date) ||
        !questCheck(entries, { ...entry, data: { quest: { goal: d.goal, pace: 'permanent' } } }, state, date, studio)) continue;
    applyPrize(state, freezePrize(d.base, entries, 0, now), date, { now, roll: roll(), rules: rulesFor(entries) });
    const table = lookup(entries, d.table);
    if (table && inWindow(table.data, now) && (d.probability === undefined || roll() < d.probability)) {
      const pityKey = 'pity:' + table.id;
      const misses = getKey(current, pityKey, 0);
      const row = drawReward(table.data, roll(), misses);
      if (row) {
        applyPrize(state, freezePrize(row.prize, entries, 0, now), date, { now, roll: roll(), rules: rulesFor(entries) });
        if (table.data.pity) commerce(state).claims[pityKey] =
          rarities.indexOf(row.rarity) >= rarities.indexOf(table.data.pity.rarity) ? 0 : misses + 1;
      }
    }
    commerce(state).claims[key] = count + 1;
    changed = true;
  }
  return changed;
}

export function festivalWindow(event, now, state) {
  const d = event.data;
  const birthday = d.birthday && state && commerceOf(state).settings.birthday;
  if (birthday) {
    const year = Number(gameDay(now).slice(0, 4));
    const windowAt = y => {
      const date = day(y + '-' + birthday) ? y + '-' + birthday : y + '-02-28';
      return { startAt: new Date(dayStart(date)).toISOString(), endAt: new Date(dayStart(addDays(date, 7))).toISOString() };
    };
    const last = windowAt(year - 1);
    return inWindow(last, now) ? last : windowAt(year);
  }
  if (d.afterPolicy !== 'annual' || now < Date.parse(d.endAt)) return d;
  const base = Date.parse(d.startAt);
  const end = Date.parse(d.endAt);
  const year = Number(gameDay(now).slice(0, 4));
  const startYear = Number(gameDay(base).slice(0, 4));
  const offset = Math.max(0, year - startYear);
  const shifted = (ms, years) => {
    const value = new Date(ms);
    value.setUTCFullYear(value.getUTCFullYear() + years);
    return value.toISOString();
  };
  const prior = { startAt: shifted(base, Math.max(0, offset - 1)), endAt: shifted(end, Math.max(0, offset - 1)) };
  return inWindow(prior, now) ? prior : { startAt: shifted(base, offset), endAt: shifted(end, offset) };
}

export function festivalPhase(event, state, now = Date.now()) {
  const saved = getKey(commerceOf(state).events, event.id, null);
  if (saved?.until > now) return 'active';
  const window = festivalWindow(event, now, state);
  if (now < Date.parse(window.startAt)) return 'upcoming';
  if (inWindow(window, now)) return 'active';
  return (event.data.afterPolicy ?? 'permanent') === 'permanent' ? 'permanent' : 'ended';
}

export function enterFestival(entries, state, id, now = Date.now(), restore = false) {
  const event = lookup(entries, id);
  if (event?.type !== 'festival' || visibility(entries, event, state, now) !== 'full') return false;
  const phase = festivalPhase(event, state, now);
  if (phase !== 'active' && phase !== 'permanent' &&
      !(restore && phase === 'ended' && event.data.afterPolicy === 'ticket')) return false;
  if (!checkRpg(entries, event.data.participation, state, id, gameDay(now))) return false;
  const saved = commerce(state).events;
  const prior = getKey(saved, id, null);
  if (restore && phase === 'ended') {
    const ticket = event.data.ticket;
    if (getKey(state.rpg?.inventory ?? {}, ticket, 0) < 1) return false;
    const inventory = writableRpg(state).inventory;
    if (inventory[ticket] === 1) delete inventory[ticket];
    else inventory[ticket]--;
    saved[id] = { root: rootFor(event), entered: now, until: now + 7 * 86400000, stages: prior?.stages ?? {} };
    return true;
  }
  if (prior) return false;
  saved[id] = { root: rootFor(event), entered: now, stages: {} };
  return true;
}

function rootFor(event) { return event.data.original ?? event.id; }

export function sealFestivals(entries, state, now = Date.now(), studio) {
  let changed = false;
  const date = gameDay(now);
  const saved = commerceOf(state);
  for (const event of entries) {
    if (event.type !== 'festival' || !isEnabled(event)) continue;
    const progress = getKey(saved.events, event.id, null);
    const phase = festivalPhase(event, state, now);
    if (!progress || !['active', 'permanent'].includes(phase)) continue;
    const d = event.data;
    const window = festivalWindow(event, now, state);
    const start = progress.until > now ? progress.entered : Date.parse(window.startAt);
    const end = progress.until > now ? progress.until : Date.parse(window.endAt);
    for (const stage of d.stages) {
      if (d.original && stage.rerun === 'original-only') continue;
      const key = 'event:' + (stage.rerun === 'new-edition' ? event.id : rootFor(event)) + ':' + stage.id;
      if (getKey(progress.stages, stage.id, null) || getKey(saved.claims, key, 0)) continue;
      const activity = stage.activity;
      if (activity) {
        const rows = activity.type === 'talk'
          ? Object.entries(saved.talkDays ?? {}).flatMap(([id, days]) =>
            (!activity.id || activity.id === id) ? days.map(row => ({ at: row.at })) : [])
          : Object.values(state.rpg?.quests ?? {}).filter(row => !activity.id || activity.id === row.id).map(row => ({ at: row.earnedAt }));
        if (rows.filter(row => row.at >= start && row.at < end && row.at <= now).length < activity.min) continue;
      }
      const archived = d.original ? getKey(getKey(saved.events, d.original, null)?.stages ?? {}, stage.id, null) : null;
      const carried = !activity && stage.rerun !== 'new-edition' && archived && (d.edition ?? 'carry') === 'carry';
      const filtered = phase !== 'permanent' && questCheck(entries, { id: event.id, data: { quest: {
        goal: stage.goal, pace: 'seasonal', start: gameDay(progress.until > now ? progress.entered : Date.parse(window.startAt)),
        end: gameDay((progress.until > now ? progress.until : Date.parse(window.endAt)) - 1),
        from: progress.until > now ? progress.entered : Date.parse(window.startAt),
        until: progress.until > now ? progress.until : Date.parse(window.endAt),
      } } }, state, date, studio);
      const permanent = phase === 'permanent' && checkRpg(entries, d.permanent, state, event.id, date) &&
        questCheck(entries, { id: event.id, data: { quest: { goal: stage.goal, pace: 'permanent' } } }, state, date, studio);
      if (!filtered && !permanent && !carried) continue;
      const prize = carried ? archived.prize : freezePrize(stage.prize, entries, 0, now);
      if (d.edition === 'unowned' && prize.items.length && prize.items.every(item => ownsPrize(state, item.id, item.type))) continue;
      progress.stages[stage.id] = { earned: now, claimed: null, prize, name: stage.label, claimKey: key };
      changed = true;
    }
  }
  return changed;
}

export function claimStage(entries, state, id, stage, now = Date.now()) {
  const event = lookup(entries, id);
  const saved = commerceOf(state);
  const pending = getKey(getKey(saved.events, id, null)?.stages ?? {}, stage, null);
  if (!pending || pending.claimed !== null) return false;
  const key = pending.claimKey ?? ('event:' + (getKey(saved.events, id, null)?.root ?? (event ? rootFor(event) : id)) + ':' + stage);
  if (getKey(saved.claims, key, 0)) return false;
  const before = state.pt;
  applyPrize(state, pending.prize, gameDay(now), { now, event: id, rules: rulesFor(entries) });
  pending.claimed = now;
  saved.claims[key] = 1;
  transact(state, before, 'イベント報酬', id, now);
  return true;
}

export function bulletins(entries, state, now = Date.now()) {
  return entries.filter(entry => entry.type === 'bulletin' && inWindow(entry.data, now) &&
    visibility(entries, entry, state, now) !== 'hidden').sort((a, b) => +Boolean(b.data.important) - +Boolean(a.data.important));
}

export function bulletinDetails(entries, bulletin, state, now = Date.now()) {
  return visibility(entries, bulletin, state, now) === 'full' && !bulletin.data.summaryOnly &&
    (bulletin.data.links ?? []).every(id => visibility(entries, lookup(entries, id), state, now) === 'full');
}

export function workoutBudget(entries, state, now = Date.now()) {
  const date = gameDay(now);
  const config = entries.find(entry => entry.type === 'economyRules' && isEnabled(entry))?.data;
  const key = 'workout:' + date;
  const saved = commerce(state).claims;
  const counted = getKey(saved, key, null);
  const existing = counted ?? state.history.filter(row => !row.archiveOnly && (row.finishedAt ? row.finishedAt >= dayStart(date) :
    row.rpgDate === date || (state.gameClock?.date === date && row.rpgDate === gameDay(dayStart(date) - 1)))).length;
  // Splitting a training day must not multiply its base currency or legacy box.
  const available = existing < Math.min(config?.workoutCap ?? 1, 1);
  if (available) saved[key] = existing + 1;
  return { available, pt: config?.workoutPT ?? 100 };
}
