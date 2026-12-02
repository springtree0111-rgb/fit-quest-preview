export const muscles = ['胸', '背中', '肩', '腕', '腹', '臀部', '脚'];
export const phases = ['動かす', '収縮保持', '戻す', '切り返し'];
const defaultTempo = [3, 2, 4, 2];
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
];

// 配列の位置は保存済みの種目ID。追加は末尾に行う。
export const catalog = exercises.map(([name, muscle, form = defaultForm, tempo = defaultTempo]) => ({
  name, muscle, form, tempo, plannedSets: 3, initialWeight: 10, initialReps: 10,
}));
export const programs = {
  上半身: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  下半身: [9, 10, 11, 12, 13, 14, 15],
};
export const outfits = [
  { name: 'スポーツウェア', cost: 200 },
  { name: 'ペア衣装', cost: 400 },
];
