export const shotCategories = ['トレーニング', '身体の成長', 'スポーツ・水辺', 'リラックス',
  '日常', 'デート', '冒険', '勝利', '季節', 'ツーショット'];

const previous = {
  'official-b-event': 'リラックス', 'official-c-event': '日常', 'official-d-event': '冒険',
  'official-trainer-event': 'トレーニング', 'official-trainer-recovery-illustration': 'リラックス',
  'collection-cg-pair': 'ツーショット', 'collection-cg-spring': '季節', 'collection-cg-christmas': '季節',
};
export const shotCategory = entry => entry.type === 'illustration' &&
  (entry.data.shotCategory ?? (Object.hasOwn(previous, entry.id) ? previous[entry.id] : undefined));
