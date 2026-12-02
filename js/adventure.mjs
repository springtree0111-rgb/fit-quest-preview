export function trainer(state) {
  return {
    bondXp: state.visits * 100,
    message: state.aff >= 10 ? '少しずつ距離が縮まってきたな。' : '一緒に頑張ろう。',
  };
}

export function power(state) {
  return Object.values(state.xp).reduce((total, value) => total + value, 0);
}

export function adventureBlock(state) {
  if (power(state) < 20) return '戦力不足';
  if ((state.rpg?.legacyClears ?? state.adventures) >= state.visits) return '次の筋トレ後に再挑戦できます';
  return '';
}

export function adventure(state) {
  if (adventureBlock(state)) return false;
  state.adventures++;
  if (state.rpg) state.rpg.legacyClears++;
  state.pt += 40;
  return true;
}
