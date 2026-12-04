import { awardTypes } from './operations-schema.mjs';
import { muscles } from './catalog.mjs';
import { day, identifier, integer, record, validCondition } from './conditions.mjs';
import { rarities, slots, statKeys } from './rpg-stats.mjs';

export const rpgTypes = {
  rpgRules: 'RPG計算設定', area: '冒険エリア', monster: 'モンスター', job: 'RPG職業', skill: 'RPGスキル',
  gear: 'RPG装備', rpgEvent: '冒険イベント', dropTable: '報酬テーブル', title: '称号',
};
export const paces = ['permanent', 'daily', 'weekly', 'monthly', 'long', 'first', 'seasonal', 'character'];
export const adventureModes = { quick: '簡易探索', choice: '選択式探索', timed: '時間経過型探索' };
export const optionalRpg = (v, check) => v === undefined || check(v);
const optional = optionalRpg;
const seq = (v, check, n = 40) => Array.isArray(v) && v.length <= n && v.every(check);
const number = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const text = v => typeof v === 'string' && v.length <= 10000;
const flag = v => typeof v === 'boolean';
const ids = v => seq(v, identifier);
const points = n => integer(n) && n <= 100000;
const condition = v => optional(v, validCondition);
export const statsShape = (data, max = 100000, min = 0) => record(data) &&
  Object.entries(data).every(([key, v]) => statKeys.includes(key) && number(v, min, max));

const rewardTypes = awardTypes;
const prize = v => record(v) && optional(v.pt, points) && optional(v.xp, points) && optional(v.items, ids);
const option = v => record(v) && identifier(v.id) && text(v.label) && optional(v.text, text) &&
  condition(v.when) && optional(v.require, statsShape) && optional(v.modifier, n => number(n, -0.6, 0.6)) &&
  optional(v.pt, points) && optional(v.success, validCondition) && optional(v.prize, prize) &&
  optional(v.event, identifier);
const options = v => seq(v, option, 12) && new Set(v.map(item => item.id)).size === v.length;
const uniquePace = v => paces.includes(v);
const sceneLink = v => optional(v.scenario, identifier) && optional(v.illustration, identifier) && optional(v.character, identifier);

export function validRpgPayload(type, d) {
  if (type === 'rpgRules') return record(d.mapping) && Object.keys(d.mapping).length === muscles.length &&
    muscles.every(part => statsShape(d.mapping[part], 4)) && number(d.multiplier, 0, 10) &&
    number(d.divisor, 1, 10000) && number(d.base, 0, 100) && statsShape(d.weights, 5) &&
    statKeys.every(key => Object.hasOwn(d.weights, key)) && number(d.variance, 0, 0.5) &&
    integer(d.maxRuns) && number(d.maxRuns, 1, 30) && integer(d.maxBond) && number(d.maxBond, 0, 4);
  if (type === 'monster' || type === 'skill') return statsShape(d.stats, 300) && optional(d.log, text) &&
    (type !== 'monster' || optional(d.boss, flag));
  if (type === 'job') return identifier(d.character) && text(d.speciality) && statsShape(d.stats, 100) &&
    optional(d.skills, ids) && optional(d.gear, ids) && optional(d.linkSkill, identifier) && optional(d.minBond, points) &&
    optional(d.armor, identifier) && optional(d.exploreLine, text) && optional(d.combatLine, text) && sceneLink(d);
  if (type === 'gear') return Object.hasOwn(slots, d.slot) && rarities.includes(d.rarity) &&
    statsShape(d.stats, 100, -30) && optional(d.skill, identifier) && optional(d.character, identifier) &&
    optional(d.source, text) && optional(d.duplicate, v => ['ignore', 'stack', 'convert', 'replace', 'alternate', 'bonus'].includes(v)) &&
    optional(d.convertPT, points);
  if (type === 'item' || type === 'title') return optional(d.rarity, v => rarities.includes(v)) &&
    (type !== 'item' || optional(d.supply, value => statsShape(value, 4) && d.duplicate === 'stack')) &&
    optional(d.duplicate, v => ['ignore', 'stack', 'convert', 'replace', 'alternate', 'bonus'].includes(v)) && optional(d.convertPT, points);
  if (type === 'dropTable') return seq(d.rows, row => record(row) && number(row.weight, 0.001, 100000) &&
    rarities.includes(row.rarity) && prize(row.prize), 80) && d.rows.length > 0 &&
    optional(d.minimum, v => rarities.includes(v)) && optional(d.pity, v => record(v) && integer(v.after) &&
      number(v.after, 1, 200) && rarities.includes(v.rarity)) &&
    [d.minimum, d.pity?.rarity].filter(Boolean).every(rarity => d.rows.some(row => rarities.indexOf(row.rarity) >= rarities.indexOf(rarity)));
  if (type === 'area') return ['quick', 'choice', 'timed'].includes(d.mode) &&
    integer(d.duration) && number(d.duration, 0, 300) && (d.mode !== 'timed' || d.duration > 0) &&
    points(d.recommended) && optional(d.recommendedStats, statsShape) && optional(d.blockLow, flag) &&
    number(d.difficulty, 0.2, 5) && ids(d.monsters) && d.monsters.length > 0 && optional(d.events, ids) &&
    optional(d.options, options) && (d.mode !== 'choice' || d.options?.length > 0) &&
    optional(d.base, prize) && optional(d.first, prize) && optional(d.drops, identifier) &&
    optional(d.companionRequired, flag) && condition(d.companion) && condition(d.retry) &&
    optional(d.season, identifier) && optional(d.boss, identifier) && optional(d.bossReward, prize) && sceneLink(d);
  if (type === 'rpgEvent') return number(d.chance, 0, 1) && optional(d.weight, v => number(v, 0.001, 10000)) &&
    text(d.text) && optional(d.romantic, flag) && optional(d.options, options) &&
    condition(d.success) && optional(d.prize, prize) && sceneLink(d);
  if (type === 'quest' && d.quest !== undefined) {
    const q = d.quest;
    return record(q) && uniquePace(q.pace) && validCondition(q.goal) && optional(q.prize, prize) &&
      optional(q.start, day) && optional(q.end, day) && (q.start === undefined || q.end === undefined || q.start <= q.end) &&
      (q.pace !== 'seasonal' || (day(q.start) && day(q.end))) && optional(q.character, identifier) &&
      (q.pace !== 'character' || identifier(q.character));
  }
  return true;
}

// 同一の参照一覧を、取り込み検証と公開エクスポートの依存追跡に使う。
export function rpgRefs(entry, ref, visit) {
  const d = entry.data;
  const optionalRef = (id, types) => { if (id) ref(id, types); };
  const prizeRefs = reward => reward?.items?.forEach(id => ref(id, rewardTypes));
  const optionRefs = option => {
    optionalRef(option.event, ['rpgEvent']);
    prizeRefs(option.prize);
    visit(option.when);
    visit(option.success);
  };
  if (entry.type === 'area') {
    d.monsters.forEach(id => ref(id, ['monster']));
    const boss = d.boss && ref(d.boss, ['monster']);
    if (boss && !boss.data.boss) throw new Error('ボスの定義が正しくありません。');
    d.events?.forEach(id => ref(id, ['rpgEvent']));
    optionalRef(d.drops, ['dropTable']);
    optionalRef(d.season, ['seasonal']);
    visit(d.companion);
    visit(d.retry);
    prizeRefs(d.base);
    prizeRefs(d.first);
    prizeRefs(d.bossReward);
  }
  if (entry.type === 'job') {
    d.skills?.forEach(id => ref(id, ['skill']));
    d.gear?.forEach(id => ref(id, ['gear']));
    optionalRef(d.linkSkill, ['skill']);
    optionalRef(d.armor, ['outfit']);
  }
  if (entry.type === 'gear') optionalRef(d.skill, ['skill']);
  if (entry.type === 'dropTable') d.rows.forEach(row => prizeRefs(row.prize));
  if (entry.type === 'rpgEvent') { prizeRefs(d.prize); visit(d.success); }
  if (entry.type === 'quest' && d.quest) {
    visit(d.quest.goal);
    prizeRefs(d.quest.prize);
    optionalRef(d.quest.character, ['character']);
  }
  if (['area', 'job', 'rpgEvent'].includes(entry.type)) {
    optionalRef(d.scenario, ['scenario']);
    optionalRef(d.illustration, ['illustration']);
    d.options?.forEach(optionRefs);
  }
}
