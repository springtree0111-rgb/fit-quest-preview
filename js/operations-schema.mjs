import { identifier, integer, record, validCondition } from './conditions.mjs';
import { validInstant } from './game-clock.mjs';
import { rarities } from './rpg-stats.mjs';

export const operationsTypes = {
  chest: '宝箱', rewardRule: '共通報酬', offer: 'ショップ・交換商品',
  festival: '開催イベント', bulletin: 'お知らせ', economyRules: 'PT経済設定',
  pose: 'ポーズ', expression: '表情', theme: 'UIテーマ',
};
export const awardTypes = ['gear', 'item', 'outfit', 'accessory', 'reward', 'title', 'scenario', 'illustration',
  'chest', 'portrait', 'background', 'media', 'pose', 'expression', 'theme'];
export const categories = ['衣装', '装備', 'アイテム', '演出素材', 'シナリオ', 'その他'];
export const duplicateModes = ['ignore', 'stack', 'convert', 'replace', 'alternate', 'bonus'];
const optional = (value, validator) => value === undefined || validator(value);
const items = (v, check, max = 40) => Array.isArray(v) && v.length <= max && v.every(check);
const text = value => typeof value === 'string' && value.length <= 10000;
const amount = value => integer(value) && value <= 100000;
const probability = value => typeof value === 'number' && value >= 0 && value <= 1;
const flag = value => typeof value === 'boolean';
const listIds = value => items(value, identifier);
const condition = value => optional(value, validCondition);
const range = d => optional(d.startAt, validInstant) && optional(d.endAt, validInstant) &&
  (!d.startAt || !d.endAt || Date.parse(d.startAt) < Date.parse(d.endAt));
const prize = d => record(d) && optional(d.pt, amount) && optional(d.xp, amount) && optional(d.items, listIds);
const editions = ['carry', 'reset', 'unowned'];
const afters = ['annual', 'exchange', 'permanent', 'ticket', 'limited'];
const channels = ['new-content', 'outfit', 'event', 'ending', 'rerun', 'adventure', 'system', 'fix'];

export function validOperationsPayload(type, d) {
  if (!optional(d.duplicate, value => duplicateModes.includes(value)) ||
      !optional(d.convertPT, amount) || !optional(d.substitutes, listIds)) return false;
  if (type === 'chest') return identifier(d.table) && optional(d.minimum, value => rarities.includes(value)) &&
    optional(d.effect, value => ['glow', 'instant'].includes(value)) && optional(d.festival, identifier);
  if (type === 'offer') return identifier(d.product) && amount(d.price) && categories.includes(d.category) &&
    rarities.includes(d.rarity) && range(d) && optional(d.limit, value => amount(value) && value > 0) &&
    optional(d.channel, value => ['shop', 'exchange'].includes(value)) && optional(d.releaseAt, validInstant) &&
    optional(d.festival, identifier) && condition(d.purchase);
  if (type === 'festival') return validInstant(d.startAt) && validInstant(d.endAt) && range(d) &&
    ['real', 'fantasy'].includes(d.world) && condition(d.participation) && condition(d.permanent) &&
    optional(d.birthday, flag) && (!d.birthday || d.afterPolicy === 'annual') &&
    optional(d.characters, listIds) && optional(d.links, listIds) && optional(d.original, identifier) &&
    optional(d.edition, v => editions.includes(v)) && optional(d.afterPolicy, v => afters.includes(v)) &&
    optional(d.returnAt, validInstant) && optional(d.ticket, identifier) &&
    ((d.afterPolicy ?? 'permanent') !== 'ticket' || identifier(d.ticket)) &&
    items(d.stages, s => record(s) && identifier(s.id) && text(s.label) && validCondition(s.goal) && prize(s.prize) &&
      optional(s.rerun, value => ['retain', 'new-edition', 'original-only'].includes(value)) &&
      optional(s.activity, a => record(a) && ['talk', 'quest'].includes(a.type) &&
        integer(a.min) && a.min > 0 && optional(a.id, identifier)), 40) &&
    new Set(d.stages.map(stage => stage.id)).size === d.stages.length;
  if (type === 'bulletin') return text(d.text) && channels.includes(d.category) && range(d) &&
    optional(d.links, listIds) && optional(d.summaryOnly, flag) && optional(d.important, flag);
  if (type === 'rewardRule') return range(d) && ['condition', 'workout', 'avatar', 'interaction'].includes(d.source) &&
    ['once', 'daily', 'weekly'].includes(d.pace) && validCondition(d.goal) && prize(d.base) &&
    optional(d.table, identifier) && optional(d.probability, probability) && optional(d.limit, v => amount(v) && v > 0);
  if (type === 'economyRules') return amount(d.workoutPT) && amount(d.workoutCap) && d.workoutCap > 0;
  if (type === 'theme') return ['standard', 'forest', 'dusk'].includes(d.palette);
  if (type === 'dropTable') return range(d);
  return true;
}

export function operationsRefs(entry, ref, visit) {
  const d = entry.data;
  const check = (id, types) => { if (id) ref(id, types); };
  if (d.substitutes && awardTypes.includes(entry.type)) d.substitutes.forEach(id =>
    check(id, awardTypes.filter(type => type !== 'chest')));
  if (entry.type === 'chest') {
    const table = ref(d.table, ['dropTable']);
    if (d.minimum && !table?.data.rows.some(row => rarities.indexOf(row.rarity) >= rarities.indexOf(d.minimum))) {
      if (table) throw new Error('宝箱の最低保証を満たす抽選枠がありません。');
    }
  }
  if (entry.type === 'offer') { ref(d.product, awardTypes); visit(d.purchase); }
  if (['chest', 'offer'].includes(entry.type)) check(d.festival, ['festival']);
  if (entry.type === 'festival') {
    check(d.original, ['festival']);
    check(d.ticket, ['item']);
    d.characters?.forEach(id => ref(id, ['character']));
    d.links?.forEach(id => ref(id, Object.keys(operationsTypes).concat(['quest', 'scenario', 'outfit', 'area', 'illustration', 'dialogue'])));
    visit(d.permanent);
    for (const s of d.stages) { visit(s.goal); s.prize.items?.forEach(id => ref(id, awardTypes));
      if (s.activity?.id) ref(s.activity.id, [s.activity.type === 'talk' ? 'character' : 'quest']); }
  }
  if (entry.type === 'bulletin') d.links?.forEach(id => ref(id));
  if (entry.type === 'rewardRule') {
    visit(d.goal);
    check(d.table, ['dropTable']);
    d.base.items?.forEach(id => ref(id, awardTypes));
  }
}
