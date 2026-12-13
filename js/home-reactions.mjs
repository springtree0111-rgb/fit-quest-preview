const art = name => new URL('../content/avatar/official/official-self-' + name + '.webp', import.meta.url).href;

// These reviewed portraits match the official stage-zero protagonist in the base outfit.
export const homeReactions = [
  ['smile', '笑顔', 'expression'],
  ['shy', '照れた表情', 'expression'],
  ['surprised', '驚いた表情', 'expression'],
  ['thinking', '考え込むポーズ', 'pose'],
  ['motivated', '意気込むポーズ', 'pose'],
].map(([id, label, type]) => ({
  id, label, type, src: art(id), view: 'front', avatar: 'official-base', outfit: 'base', durationMs: 3000, weight: 1,
}));
