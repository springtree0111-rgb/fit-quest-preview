import { exerciseGuides } from './exercise-guides.mjs';

export const muscles = ['胸', '背中', '肩', '腕', '腹', '臀部', '脚'];
export const phases = ['動かす', '収縮保持', '戻す', '切り返し'];
const defaultTempo = [3, 2, 4, 2];
// Controlled example tempos: effort, optional contraction pause, return, optional reset.
const recommendedTempos = [
  [2, 0, 3, 0], [2, 1, 3, 0], [2, 1, 3, 0], [2, 1, 2, 0],
  [2, 0, 3, 0], [2, 1, 2, 0], [2, 0, 3, 0], [2, 1, 3, 0],
  [2, 1, 2, 0], [2, 2, 2, 0], [2, 0, 3, 0], [2, 0, 3, 0],
  [2, 1, 3, 0], [2, 1, 2, 0], [2, 1, 3, 1], [2, 0, 3, 0],
  [2, 0, 3, 0], [2, 1, 2, 0],
];
const defaultForm = '反動を避け、痛みのない範囲で動かしましょう。';
const exercises = [
  ['チェストプレス', '胸', '肩をすくめず、手首を自然な位置に保ちましょう。'],
  ['ケーブルフライ', '胸'],
  ['ラットプルダウン', '背中'],
  ['シーテッドロウ', '背中'],
  ['サイドレイズ', '肩'],
  ['フェイスプル', '肩'],
  ['トライセプスエクステンション', '腕'],
  ['バイセップスカール', '腕'],
  ['アブドミナル', '腹'],
  ['ヒップスラスト', '臀部'],
  ['レッグプレス', '脚', '腰を背もたれから浮かせず、膝とつま先の向きを合わせましょう。'],
  ['ブルガリアンスクワット', '臀部'],
  ['レッグカール', '脚'],
  ['アウターサイ', '臀部'],
  ['カーフエクステンション', '脚'],
  ['レッグエクステンション', '脚'],
  ['ショルダープレス', '肩'],
  ['インナーサイ', '脚'],
];

// 1セット当たりの部位配分。種目IDとは独立して編集できる。
const support = [
  { 肩: 3, 腕: 3 }, { 肩: 2 }, { 腕: 3 }, { 腕: 3, 肩: 2 },
  {}, { 背中: 3 }, {}, {}, {}, { 脚: 3 }, { 臀部: 4 }, { 脚: 4 }, {}, {}, {}, {},
  { 腕: 3 }, {},
];

// 配列の位置は保存済みの種目ID。追加は末尾に行う。
export const catalog = exercises.map(([name, muscle, form = defaultForm, tempo = defaultTempo], id) => ({
  name, muscle, form, tempo: exerciseGuides[id]?.tempo ?? tempo,
  recommendedTempo: exerciseGuides[id]?.tempo ?? recommendedTempos[id],
  growth: { [muscle]: 8, ...support[id] }, plannedSets: 3, initialWeight: 10, initialReps: 10,
}));
export const programs = {
  上半身: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  下半身: [9, 10, 11, 12, 13, 14, 15],
};
export const supplementalPrograms = { 上半身: [16], 下半身: [17] };

export const outfits = [
  { name: 'スポーツウェア', cost: 200 },
  { name: 'ペア衣装', cost: 400 },
];
