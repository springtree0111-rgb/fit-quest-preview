import { performance } from 'node:perf_hooks';
import { fresh, validateState, decode } from '../js/storage.mjs';
import { writableRpg } from '../js/rpg-state.mjs';
import { commerce } from '../js/commerce-state.mjs';
import { emptyLibrary, validateLibrary } from '../js/content-schema.mjs';
import { emptyStudio, validStudio } from '../js/avatar-model.mjs';

const player = fresh();
const rpg = writableRpg(player);
const studio = emptyStudio();
const library = emptyLibrary();
const entry = (type, id, data) => ({ id, type, data, name: 'ダミー', enabled: true, visibility: 'hidden' });
for (let i = 0; i < 1000; i++) player.history.push({ id: 'workout-' + i, date: '2026/12/2',
  program: '上半身', note: '', sets: 1, details: [{ i: 0, w: 10, r: 8 }] });
for (let i = 0; i < 500; i++) studio.readings.push({ id: 'reading-' + i, date: '2026-12-02', values: { weight: 60 }, memo: '', custom: [] });
for (let i = 0; i < 5000; i++) rpg.history.push({ id: 'run-' + i, area: 'dummy', name: 'ダミー', companion: null,
  date: '2026-12-02', won: false, first: false, event: false, claimed: null, rarity: null, logs: [], eventId: null,
  prize: { pt: 0, xp: 0, items: [] }, bondCap: 0, affinity: 0, bondStep: 1 });
for (let i = 0; i < 10000; i++) commerce(player).ledger.push({ id: 'ledger-' + i, at: i,
  delta: 1, balance: i + 1, reason: 'dummy', ref: '' });
for (let i = 0; i < 20; i++) library.entries.push(entry('character', 'char-' + i, {}));
for (let i = 0; i < 10000; i++) library.entries.push(entry('dialogue', 'line-' + i,
  { character: 'char-' + (i % 20), text: 'ダミーの会話' }));
for (let i = 0; i < 500; i++) library.entries.push(entry('scenario', 'scene-' + i, { scenes: [{ id: 'first', text: 'ダミーのシナリオ' }] }));
library.entries.push(entry('media', 'image', { mime: 'image/png', scope: 'public', availability: 'pending' }));
for (let i = 0; i < 1000; i++) library.entries.push(entry('illustration', 'art-' + i, { asset: 'image' }));
for (let i = 0; i < 500; i++) library.entries.push(entry('outfit', 'wear-' + i, {}));

function run(label, inspect) {
  const start = performance.now();
  const memory = process.memoryUsage().heapUsed;
  if (!inspect()) throw new Error('不正なダミーデータ ' + label);
  console.log(label, JSON.stringify({ elapsedMs: Math.round(performance.now() - start),
    heapChangeKiB: Math.round((process.memoryUsage().heapUsed - memory) / 1024) }));
}
run('プレイヤー検証', () => validateState(player));
const raw = JSON.stringify(player);
run('プレイヤー再読み込み', () => decode(raw));
run('測定500件検証', () => validStudio(studio));
run('公開素材の実体を除くカタログ定義検証', () => validateLibrary(library));
console.log('プレイヤーJSON容量', Buffer.byteLength(raw), 'bytes');
