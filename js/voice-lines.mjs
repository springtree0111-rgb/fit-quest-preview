export const voiceLines = {
  sample: 'トレーニングを始めましょう。姿勢を整えて、無理のない重さから。',
  rest: '休憩終了',
  start: 'スタート',
  finish: 'お疲れさまでした。',
  launch: 'これを意識してください。それでは始めます。',
  press: '押して',
  pull: '引いて',
  raise: '上げて',
  lower: '下ろして',
  pause: '止めて',
  move: '動かして',
  hold: 'キープ',
  return: '戻して',
  ready: '準備',
  1: 'いち', 2: 'に', 3: 'さん', 4: 'よん', 5: 'ご',
  6: 'ろく', 7: 'なな', 8: 'はち', 9: 'きゅう', 10: 'じゅう',
};

const patterns = [
  'press', 'move', 'pull', 'pull', 'raise', 'pull', 'press', 'raise',
  'move', 'raise', 'press', 'lower', 'pull', 'move', 'raise', 'raise',
  'press', 'move',
];
export const exerciseCues = id => {
  const effort = patterns[id] ?? 'move';
  return [effort, 'pause', effort === 'raise' ? 'lower' : effort === 'lower' ? 'raise' : 'return', 'pause'];
};
