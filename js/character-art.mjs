import { identifier, integer, meets, record } from './conditions.mjs';

export const artRoles = {
  standing: '基本立ち絵', front: '正面', side: '側面', back: '背面', expression: '表情差分',
  pose: 'ポーズ差分', outfit: '衣装差分', rpg: 'RPG衣装', battle: '戦闘ポーズ',
  skill: 'スキル発動CG', event: 'イベントCG', pair: 'ツーショットCG', seasonal: '季節イベントCG',
  mini: 'ミニキャラクター', icon: 'プロフィールアイコン', gym: '現実世界の背景',
  fantasy: 'RPG世界の背景', enemy: 'モンスター', equipment: '武器・防具', item: 'アイテム',
  chest: '宝箱', ui: 'UIアイコン', status: 'ステータスアイコン', muscle: '筋肉部位アイコン',
  logo: 'ロゴ', effect: '演出エフェクト', source: '原本',
};
export const artContexts = ['home', 'profile', 'talk', 'encounter', 'train', 'instruction', 'set',
  'personalBest', 'finish', 'encouragement', 'affinity', 'date', 'story', 'adventure',
  'battle', 'attack', 'defend', 'support', 'victory', 'levelup', 'seasonal'];

export function validArt(art) {
  return record(art) && Object.hasOwn(artRoles, art.role) && (art.role !== 'source' || art.source === undefined) &&
    (art.context === undefined || artContexts.includes(art.context)) &&
    (art.affinity === undefined || integer(art.affinity) && art.affinity <= 100) &&
    ['outfit', 'expression', 'pose', 'source'].every(key => art[key] === undefined || identifier(art[key])) &&
    (art.hash === undefined || typeof art.hash === 'string' && /^[a-f0-9]{64}$/.test(art.hash));
}

const rpgContexts = new Set(['battle', 'attack', 'defend', 'support', 'victory', 'levelup']);
const styleKeys = ['outfit', 'expression', 'pose'];

export function artCandidates(entries, owner, state, context, style = {}) {
  const affinity = state.social?.people?.[owner]?.affinity ?? 0;
  return entries.filter(entry => {
    const art = entry.data.art;
    if (!art || art.role === 'source' || entry.type !== 'media' || entry.data.character !== owner) return false;
    const matchesScene = art.context === context || (!art.context && art.role === 'standing') ||
      (rpgContexts.has(context) && art.context === 'adventure');
    return entry.enabled && !entry.deleted && matchesScene &&
      (art.affinity ?? 0) <= affinity && meets(entry.unlock, state, entry.id) &&
      styleKeys.every(key => art[key] === undefined || art[key] === style[key]);
  }).sort((a, b) => score(b.data.art) - score(a.data.art));
  function score(art) {
    const scene = art.context === context ? 2000 : art.context ? 1000 : 0;
    return scene + styleKeys.filter(key => art[key]).length * 125 + (art.affinity ?? 0);
  }
}

export function artReferences(entry) {
  return [
    ...(entry.data.art?.source ? [[entry.data.art.source, ['media']]] : []),
    ...(entry.data.art?.outfit ? [[entry.data.art.outfit, ['outfit']]] : []),
  ];
}

export const dialogueArtContext = context => ({
  first: 'encounter', reunion: 'encounter', gymBefore: 'train', gymAfter: 'finish', best: 'personalBest',
  muscle: 'finish', streak: 'finish', return: 'train', rest: 'talk', affinity: 'affinity', bond: 'affinity', partner: 'date',
  outfit: 'talk', seasonal: 'seasonal', adventureBefore: 'adventure', adventureAfter: 'victory',
})[context] ?? 'talk';
