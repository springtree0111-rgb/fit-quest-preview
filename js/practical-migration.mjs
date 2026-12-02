import { emptyStudio } from './avatar-model.mjs';
import { emptyLibrary } from './content-schema.mjs';
import { fresh, validateState } from './storage.mjs';

export function practicalPayload(state, studio) {
  const player = fresh();
  for (const key of ['body', 'last', 'memos', 'weights', 'tempo', 'voiceRate']) player[key] = structuredClone(state[key]);
  player.body = player.body.map(row => ({ ...row, archiveOnly: true }));
  player.history = state.history.map(row => ({ ...structuredClone(row), archiveOnly: true }));
  const archived = { ...emptyStudio(), readings: studio.readings.map(row => ({ ...structuredClone(row), archiveOnly: true })),
    removedLegacy: [...studio.removedLegacy] };
  if (!validateState(player)) throw new Error('実用データの形式を確認してください。');
  return { player, studio: archived, library: emptyLibrary() };
}
