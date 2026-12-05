import { commerce, commerceOf, markAcquired } from './commerce-state.mjs';
import { inWindow } from './game-clock.mjs';
import { gameDay } from './game-clock.mjs';
import { meets, progressOf, writableProgress } from './conditions.mjs';
import { drawTickets } from './content-game.mjs';
import { canMeet, characterRules, migrateSocial, remember, selectSocialDialogue } from './social.mjs';
import { newPerson, socialOf, writableSocial } from './social-state.mjs';
import { statKeys, slots, rarities, rulesFor, isEnabled, baseStats, addStats, powerOf } from './rpg-stats.mjs';
import { getKey, rpgOf, writableRpg } from './rpg-state.mjs';

export const dateAt = gameDay;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const get = (entries, id, type) => entries.find(entry => entry.id === id && (!type || entry.type === type) && isEnabled(entry));
const zeroPrize = () => ({ pt: 0, xp: 0, items: [] });

export function randomAt(seed, lane) {
  let x = (seed + Math.imul(0x9e3779b9, lane + 1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}
export function weighted(rows, roll, weight = row => row.weight) {
  let value = roll * rows.reduce((sum, row) => sum + weight(row), 0);
  return rows.find(row => (value -= weight(row)) < 0);
}
export function drawReward(table, roll, misses) {
  const rescue = table.pity && misses >= table.pity.after - 1;
  const threshold = Math.max(rarities.indexOf(table.minimum), rescue ? rarities.indexOf(table.pity.rarity) : -1);
  return weighted(table.rows.filter(row => rarities.indexOf(row.rarity) >= threshold), roll);
}

export function battleChance(stats, enemy, difficulty, rules) {
  const playerPower = Math.max(1, powerOf(stats, rules.weights));
  const enemyPower = Math.max(1, powerOf(Object.fromEntries(statKeys.map(key => [key, enemy[key] ?? 0])), rules.weights) * difficulty);
  return clamp(0.5 + (playerPower - enemyPower) / (playerPower + enemyPower) * 0.85, 0.08, 0.98);
}

export function gearAllowed(entry, state, date) {
  return !entry.data.character && meets(entry.unlock, state, entry.id, date);
}
function effectiveEquip(entries, state, rpg, slot, date) {
  const item = get(entries, getKey(rpg.equipped, slot, null), 'gear');
  return item && item.data.slot === slot && getKey(rpg.inventory, item.id, 0) && gearAllowed(item, state, date) ? item : undefined;
}

export function statsFor(entries, state, date = dateAt(Date.now())) {
  const rules = rulesFor(entries);
  const rpg = rpgOf(state, rules);
  const base = baseStats(rpg.points, rules);
  const stats = { ...base };
  const gear = Object.keys(slots).map(slot => effectiveEquip(entries, state, rpg, slot, date)).filter(Boolean);
  const skills = [];
  for (const item of gear) {
    addStats(stats, item.data.stats);
    const skill = get(entries, item.data.skill, 'skill');
    if (skill && meets(skill.unlock, state, skill.id, date)) {
      addStats(stats, skill.data.stats);
      skills.push(skill);
    }
  }
  for (const key of statKeys) stats[key] = Math.max(0, stats[key]);
  return { rules, stats, base, gear, skills, power: powerOf(stats, rules.weights) };
}

export function equipGear(entries, state, id, slot) {
  const rpg = writableRpg(state, rulesFor(entries));
  if (!id) {
    if (!Object.hasOwn(slots, slot) || !Object.hasOwn(rpg.equipped, slot)) return false;
    delete rpg.equipped[slot];
    return true;
  }
  const item = get(entries, id, 'gear');
  if (!item || !getKey(rpg.inventory, id, 0) || !gearAllowed(item, state)) return false;
  rpg.equipped[item.data.slot] = item.id;
  return true;
}

export function checkRpg(entries, condition, state, key, date) {
  const rules = rulesFor(entries);
  return meets(condition, { ...state, rpgStats: baseStats(rpgOf(state, rules).points, rules) }, key, date);
}

export function discoverAreas(entries, state, date = dateAt(Date.now())) {
  const rpg = writableRpg(state, rulesFor(entries));
  let changed = drawTickets(entries, state);
  for (const area of entries) {
    if (area.type !== 'area' || !isEnabled(area) || rpg.found.includes(area.id) ||
        !checkRpg(entries, area.unlock, state, area.id, date)) continue;
    const season = area.data.season && get(entries, area.data.season, 'seasonal');
    if (area.data.season && (!season || date < season.data.start || date > season.data.end)) continue;
    rpg.found.push(area.id);
    changed = true;
  }
  return changed;
}

export function companions(entries, state, area, date) {
  if (socialOf(state).privacy) return [];
  return entries.filter(entry => entry.type === 'job' && isEnabled(entry) && meets(entry.unlock, state, entry.id, date) &&
    entries.some(person => person.id === entry.data.character && person.type === 'character' && canMeet(entries, person, state)) &&
    checkRpg(entries, area?.data.companion, { ...state, rpgCompanion: entry.data.character }, area?.id, date));
}
function published(entry, entries, state, date) {
  if (!isEnabled(entry)) return 'hidden';
  if (rpgOf(state, rulesFor(entries)).found.includes(entry.id) || entry.visibility === 'public') return 'full';
  if (!checkRpg(entries, entry.reveal, state, entry.id, date)) return 'hidden';
  return entry.visibility === 'hint' ? 'hint' : ['revealed', 'existence'].includes(entry.visibility) ? 'existence' : 'hidden';
}
export const areaPresentation = published;

export function areaBlock(entries, area, state, companion, date, details = statsFor(entries, state, date)) {
  if (!area || !isEnabled(area) || !checkRpg(entries, area.unlock, state, area.id, date)) return 'エリアは未解放です。';
  const { data } = area;
  const season = data.season && get(entries, data.season, 'seasonal');
  if (data.season && (!season || date < season.data.start || date > season.data.end)) return '開催期間外です。';
  if (!checkRpg(entries, data.retry, state, area.id, date)) return '現在は再挑戦できません。';
  if ((data.companionRequired && !companion) ||
      (companion && !companions(entries, state, area, date).some(entry => entry.data.character === companion))) {
    return '参加条件を満たす同行者を選んでください。';
  }
  if (data.blockLow && (details.power < data.recommended ||
      Object.entries(data.recommendedStats ?? {}).some(([stat, min]) => details.stats[stat] < min))) return '推奨戦力・能力値が必要です。';
  const rpg = rpgOf(state, details.rules);
  if (getKey(rpg.starts, date, 0) >= details.rules.maxRuns) return '今日の新規探索の上限に達しました。受領や筋トレの記録は続けられます。';
  if (rpg.active) return '進行中の探索を先に完了してください。';
  return '';
}

function joinPrizes(...prizes) {
  return prizes.filter(Boolean).reduce((total, prize) => ({
    pt: total.pt + prize.pt, xp: total.xp + prize.xp, items: [...total.items, ...prize.items],
  }), zeroPrize());
}

export function freezePrize(data, entries, depth = 0, now = Date.now()) {
  const items = (data?.items ?? []).flatMap(id => {
    const entry = get(entries, id);
    if (!entry) return [];
    const d = entry.data;
    const item = { id, type: entry.type, name: entry.name, character: d.character ?? null,
      duplicate: d.duplicate ?? 'ignore', convertPT: d.convertPT ?? 0, points: d.points ?? 0 };
    if (!depth && d.substitutes) item.substitutes = freezePrize({ items: d.substitutes }, entries, 1, now).items;
    if (!depth && entry.type === 'chest') {
      const table = get(entries, d.table, 'dropTable');
      if (!table || !inWindow(table.data, now)) return [];
      const minimum = rarities[Math.max(rarities.indexOf(d.minimum), rarities.indexOf(table.data.minimum))];
      item.table = { id: table.id, minimum, pity: table.data.pity,
        rows: table.data.rows.map(row => ({ weight: row.weight, rarity: row.rarity,
          prize: freezePrize(row.prize, entries, 1, now) })) };
      item.effects = { effect: d.effect ?? 'glow', asset: d.asset ?? null, sound: d.sound ?? null, bgm: d.bgm ?? null };
    }
    return [item];
  });
  return { pt: data?.pt ?? 0, xp: data?.xp ?? 0, items };
}
function withLinks(prize, data) {
  return { ...prize, items: [...(prize?.items ?? []), ...[data.scenario, data.illustration].filter(Boolean)] };
}
function freezeEvent(event, state, entries, date) {
  if (!event) return null;
  const { data } = event;
  return { id: event.id, name: event.name, text: data.text, private: Boolean(data.romantic || data.character),
    success: checkRpg(entries, data.success, state, event.id, date),
    prize: freezePrize(withLinks(data.prize, data), entries) };
}

export function startAdventure(entries, state, areaId, companion, now = Date.now(), seed = Math.floor(Math.random() * 4294967296),
  id = crypto.randomUUID(), { boss = false, supply } = {}) {
  const date = dateAt(now);
  const area = get(entries, areaId, 'area');
  if (!area) throw new Error('エリアは未解放です。');
  if (state.rpg?.active) throw new Error('進行中の探索を先に完了してください。');
  const details = statsFor(entries, state, date);
  migrateSocial(state, entries);
  let lane = 100;
  drawTickets(entries, state, () => randomAt(seed, lane++));
  const block = areaBlock(entries, area, state, companion, date, details);
  if (block) throw new Error(block);
  const { data } = area;
  const rpg = writableRpg(state, details.rules);
  const provision = supply ? get(entries, supply, 'item') : undefined;
  if (supply && (!provision?.data.supply || !getKey(rpg.inventory, supply, 0))) throw new Error('補給品の在庫を確認してください。');
  const bossEnemy = boss ? get(entries, data.boss, 'monster') : undefined;
  if (boss && (!bossEnemy?.data.boss || !getKey(rpg.clears, area.id, 0))) throw new Error('通常探索のクリア後に挑戦できます。');
  const context = { ...state, rpgCompanion: companion };
  const job = companions(entries, state, area, date).find(entry => entry.data.character === companion);
  const hero = get(entries, companion, 'character');
  const stats = { ...details.stats };
  const lines = details.skills.filter(skill => skill.data.log).map(skill => ({ text: skill.data.log, private: false }));
  if (provision) {
    addStats(stats, provision.data.supply);
    lines.push({ text: provision.name + 'を使って出発した。', private: false });
  }
  if (job) {
    const relationship = state.social?.people[companion];
    addStats(stats, job.data.stats, 1 + Math.min(0.5, (relationship?.level ?? 0) * 0.04 + (relationship?.affinity ?? 0) / 500));
    const skills = [...(job.data.skills ?? [])];
    for (const gearId of job.data.gear ?? []) {
      const gear = get(entries, gearId, 'gear');
      if (!gear || (gear.data.character && gear.data.character !== companion) ||
          !checkRpg(entries, gear.unlock, context, gear.id, date)) continue;
      addStats(stats, gear.data.stats);
      if (gear.data.skill) skills.push(gear.data.skill);
    }
    if ((relationship?.level ?? 0) >= (job.data.minBond ?? 1) && job.data.linkSkill) skills.push(job.data.linkSkill);
    for (const skillId of new Set(skills)) {
      const skill = get(entries, skillId, 'skill');
      if (skill && meets(skill.unlock, context, skill.id, date)) {
        addStats(stats, skill.data.stats);
        if (skill.data.log) lines.push({ text: skill.data.log, private: true, skill: skill.id });
      }
    }
    lines.push({ text: hero.name + 'が探索を支援した。', private: true });
    const dialogue = data.boss && selectSocialDialogue(entries, state, companion, ['expeditionStart'], () => randomAt(seed, 71));
    for (const text of [dialogue?.data.text ?? job.data.exploreLine, job.data.combatLine].filter(Boolean)) lines.push({ text, private: true });
  }
  const enemies = data.monsters.map(id => get(entries, id, 'monster'))
    .filter(item => item && checkRpg(entries, item.unlock, context, item.id, date));
  if (!enemies.length) throw new Error('この冒険で使える敵の定義がありません。');
  const enemy = bossEnemy ?? enemies[Math.floor(randomAt(seed, 0) * enemies.length)];
  lines.unshift({ text: enemy.name + 'と遭遇した。', private: false });

  const events = (data.events ?? []).map(id => get(entries, id, 'rpgEvent')).filter(item => item &&
    (!item.data.character || item.data.character === companion) &&
    (!item.once || !getKey(rpg.events, item.id, 0)) &&
    (!item.data.romantic || !socialOf(state).privacy) && checkRpg(entries, item.unlock, context, item.id, date));
  const eligible = events.filter((item, index) => randomAt(seed, 20 + index) < item.data.chance);
  const event = weighted(eligible, randomAt(seed, 2), item => item.data.weight ?? 1);
  const optionIds = new Set((data.options ?? []).map(option => option.id));
  const eventOptions = (event?.data.options ?? []).map((option, index) => {
    let serial = index;
    let id = 'event-option-' + serial;
    while (optionIds.has(id)) id = 'event-option-' + ++serial;
    optionIds.add(id);
    return { ...option, id, private: Boolean(event.data.romantic || event.data.character) };
  });
  const choices = [...(data.options ?? []), ...eventOptions]
    .filter(option => checkRpg(entries, option.when, context, area.id, date))
    .map(option => {
      const forced = get(entries, option.event, 'rpgEvent');
      const allowed = forced && (!forced.once || !getKey(rpg.events, forced.id, 0)) &&
        (!forced.data.character || forced.data.character === companion) &&
        (!forced.data.romantic || !socialOf(state).privacy) && checkRpg(entries, forced.unlock, context, forced.id, date);
      return { id: option.id, name: option.label, text: option.text ?? '', private: Boolean(option.private), modifier: option.modifier ?? 0,
        success: Object.entries(option.require ?? {}).every(([key, min]) => stats[key] >= min) &&
          checkRpg(entries, option.success, context, area.id, date),
        prize: freezePrize({ ...option.prize, pt: (option.pt ?? 0) + (option.prize?.pt ?? 0) }, entries),
        event: allowed ? freezeEvent(forced, context, entries, date) : null };
    });
  const drop = get(entries, data.drops, 'dropTable');
  const relationship = characterRules(entries, companion);
  const partnerStory = get(entries, job?.data.scenario, 'scenario');
  const earnedStory = partnerStory && (state.social?.people[companion]?.level ?? 0) >= (job?.data.minBond ?? 1) &&
    checkRpg(entries, partnerStory.unlock, context, partnerStory.id, date) ? partnerStory.id : null;
  const costume = get(entries, job?.data.armor, 'outfit');
  const portrait = costume?.data.wardrobe?.images.find(image => image.view === 'front' && image.method === 'full')?.asset ??
    costume?.data.asset ?? hero?.data.portrait ?? null;
  if (!rpg.found.includes(area.id)) rpg.found.push(area.id);
  if (provision) rpg.inventory[supply]--;
  rpg.starts[date] = getKey(rpg.starts, date, 0) + 1;
  rpg.active = {
    id, area: area.id, name: area.name, companion, mode: data.mode, date, started: now, ready: now + data.duration * 1000,
    ...(bossEnemy && { boss: bossEnemy.id }), ...(enemy.data.asset && { enemyAsset: enemy.data.asset }), ...(provision && { supply }),
    background: data.background ?? null, portrait,
    seed, chance: clamp(battleChance(stats, enemy.data.stats, data.difficulty, details.rules) +
      (2 * randomAt(seed, 1) - 1) * details.rules.variance, 0.02, 0.99), choices,
    logs: lines.slice(0, 16), event: freezeEvent(event, context, entries, date),
    base: freezePrize(data.base, entries), first: bossEnemy ? freezePrize(data.bossReward, entries) :
      freezePrize(withLinks({ ...data.first, items: [...(data.first?.items ?? []), ...[earnedStory].filter(Boolean)] }, data), entries),
    bonusFirst: !getKey(rpg.clears, bossEnemy?.id ?? area.id, 0),
    drop: drop ? { id: drop.id, rows: drop.data.rows.map(row => ({ ...row, prize: freezePrize(row.prize, entries) })),
      minimum: drop.data.minimum ?? null, pity: drop.data.pity ?? null,
      guaranteed: Boolean(drop.data.minimum) } : null,
    bondCap: details.rules.maxBond, affinity: relationship?.gains?.adventure?.affinity ?? 0,
    bondStep: relationship?.bondStep ?? 100,
  };
  return true;
}

export function resolveAdventure(state, runId, choiceId, now = Date.now(), force) {
  const rpg = state.rpg;
  const run = rpg?.active;
  if (!run || run.id !== runId || now < run.ready) return false;
  const choice = run.choices.find(item => item.id === choiceId);
  if ((run.choices.length && !choice) || (!run.choices.length && choiceId)) return false;
  if (rpg.history.length >= 5000) throw new Error('冒険履歴の保存上限に達しました。');
  const chance = clamp(run.chance + (choice?.modifier ?? 0), 0.02, 0.99);
  const won = force === 'win' || (force !== 'lose' && (choice?.success ?? true) && randomAt(run.seed, 3) < chance);
  const event = choice?.event ?? run.event;
  const success = Boolean(won && event?.success);
  const logs = [...run.logs];
  if (choice?.text) logs.push({ text: choice.text, private: choice.private });
  if (event) {
    logs.push({ text: event.text, private: event.private });
  }
  logs.push({ text: won ? '自動戦闘に勝利した。' : run.supply ? '安全に撤退した。出発時に使った補給品を消費した。' :
    '安全に撤退した。能力・持ち物は維持された。', private: false });
  const first = won && run.bonusFirst;
  let drop;
  if (won && run.drop) {
    const missed = getKey(rpg.misses, run.drop.id, 0);
    drop = drawReward(run.drop, randomAt(run.seed, 4), missed);
    const target = run.drop.pity?.rarity;
    if (target) rpg.misses[run.drop.id] = rarities.indexOf(drop.rarity) >= rarities.indexOf(target) ? 0 : missed + 1;
  }
  if (won) {
    rpg.clears[run.area] = getKey(rpg.clears, run.area, 0) + 1;
    if (run.boss) rpg.clears[run.boss] = getKey(rpg.clears, run.boss, 0) + 1;
    // 旧条件・旧記録で参照する全体累計も維持する。
    state.adventures++;
  }
  if (event) rpg.events[event.id] = getKey(rpg.events, event.id, 0) + 1;
  rpg.history.push({
    id: run.id, area: run.area, name: run.name, companion: run.companion, date: dateAt(now), finishedAt: now,
    ...(run.boss && { boss: run.boss }),
    won, first, event: Boolean(event), eventId: event?.id ?? null, claimed: null, rarity: drop?.rarity ?? null, logs,
    prize: won ? joinPrizes(run.base, first && run.first, choice?.prize, success && event.prize, drop?.prize) : zeroPrize(),
    bondCap: run.bondCap, affinity: run.affinity, bondStep: run.bondStep,
  });
  rpg.active = null;
  return true;
}

export function ownsPrize(state, id, type) {
  const progress = progressOf(state);
  return Boolean(getKey(state.rpg?.inventory ?? {}, id, 0) || progress.owned.includes(id) ||
    Object.hasOwn(commerceOf(state).acquired, id) ||
    (['scenario', 'illustration'].includes(type) && progress.unlocked.includes(id)) ||
    (id === 'legacy-outfit-0' && state.owned.includes(0)) ||
    (id === 'legacy-outfit-1' && state.owned.includes(1)));
}

export function acquireChest(state, item, now = Date.now(), roll = Math.random()) {
  if (!item.table) return false;
  const saved = commerce(state);
  if (saved.chests.length >= 5000) throw new Error('宝箱の保存上限に達しました。');
  const key = 'pity:' + item.table.id;
  const misses = getKey(saved.claims, key, 0);
  const drawn = drawReward(item.table, roll, misses);
  if (!drawn) return false;
  const pity = item.table.pity;
  if (pity) saved.claims[key] = rarities.indexOf(drawn.rarity) >= rarities.indexOf(pity.rarity) ? 0 : misses + 1;
  saved.chests.push({ id: 'box-' + (saved.chests.length + 1), definition: item.id, name: item.name,
    at: now, opened: null, rarity: drawn.rarity, prize: drawn.prize, effects: item.effects, result: [] });
  return true;
}

export function applyPrize(state, prize, date, options = {}) {
  const progress = writableProgress(state);
  const { now = Date.now(), event = null, result = [], roll, rules, unlockedIsOwned = true, nested = false } = options;
  let extra = 0;
  for (const item of prize.items) {
    if (item.type === 'chest') {
      if (acquireChest(state, item, now, roll)) result.push({ id: item.id, label: item.name, duplicate: false });
      continue;
    }
    const owned = unlockedIsOwned ? ownsPrize(state, item.id, item.type) :
      Boolean(getKey(state.rpg?.inventory ?? {}, item.id, 0) || progress.owned.includes(item.id));
    result.push({ id: item.id, label: item.name, duplicate: owned });
    if (owned && item.duplicate === 'convert') { extra += item.convertPT; continue; }
    if (owned && ['replace', 'alternate', 'bonus'].includes(item.duplicate)) {
      const candidates = item.substitutes ?? [];
      const replacement = item.duplicate === 'alternate' ? candidates.find(next => !ownsPrize(state, next.id, next.type)) : candidates[0];
      if (replacement && !nested) applyPrize(state, { ...zeroPrize(), items: [replacement] }, date,
        { ...options, now, event, result, nested: true });
      extra += item.convertPT;
      continue;
    }
    if (owned && item.duplicate !== 'stack') continue;
    if (['gear', 'item', 'title'].includes(item.type) || item.duplicate === 'stack') {
      const rpg = writableRpg(state, rules);
      rpg.inventory[item.id] = getKey(rpg.inventory, item.id, 0) + 1;
    }
    if (!progress.unlocked.includes(item.id)) progress.unlocked.push(item.id);
    if (['scenario', 'illustration'].includes(item.type)) {
      if (item.type === 'illustration') remember({ id: item.id, data: { character: item.character } }, state, date);
    } else if (!progress.owned.includes(item.id)) progress.owned.push(item.id);
    markAcquired(state, item.id, now, event);
    extra += item.points;
  }
  state.pt += prize.pt + extra;
  return result;
}

export function openChests(state, ids, now = Date.now(), rules) {
  const opened = commerce(state).chests.filter(row => row.opened === null && ids.includes(row.id));
  for (const row of opened) {
    row.result = applyPrize(state, row.prize, gameDay(now), { now, rules });
    if (row.prize.pt) row.result.unshift({ label: row.prize.pt + ' PT', duplicate: false });
    row.opened = now;
  }
  return opened;
}

export function claimAdventure(state, runId, date = dateAt(Date.now())) {
  const rpg = state.rpg;
  const result = rpg?.history.find(item => item.id === runId);
  if (!result || !result.won || result.claimed) return false;
  applyPrize(state, result.prize, date);
  creditCompanion(state, result.companion, result.date, result.bondCap, result.affinity, result.prize.xp, result.bondStep);
  result.claimed = date;
  return true;
}

export function creditCompanion(state, companion, activityDay, cap, affinity, xp, bondStep) {
  const rpg = state.rpg;
  if (companion && cap) {
    const marks = getKey(rpg.bondDays, companion, null)?.date === activityDay ? rpg.bondDays[companion].count : 0;
    // 順不同の受領では過去日の絆加算を再開しない。
    const latest = getKey(rpg.bondDays, companion, null)?.date;
    if (marks < cap && (!latest || latest <= activityDay)) {
      const people = writableSocial(state).people;
      const person = getKey(people, companion, newPerson());
      people[companion] = person;
      person.affinity = Math.min(100, person.affinity + affinity);
      person.xp = Math.min(Number.MAX_SAFE_INTEGER, person.xp + xp);
      person.level = Math.max(person.level, Math.floor(person.xp / bondStep));
      person.events = [...person.events.slice(-59), { kind: 'adventure', date: activityDay }];
      rpg.bondDays[companion] = { date: activityDay, count: marks + 1 };
    }
  }
}
