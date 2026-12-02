import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { emptyLibrary, exportPackage, parsePackage, planImport, publicLibrary, validateLibrary } from '../js/content-schema.mjs';
import { chooseDialogue, drawTickets, markRead, markUnlocked, playable, presentation } from '../js/content-game.mjs';
import { meets, validCondition } from '../js/conditions.mjs';
import { decode, fresh } from '../js/storage.mjs';
import { finishWorkout } from '../js/progression.mjs';
import { recordSet, startWorkout } from '../js/workout.mjs';

const sample = parsePackage(readFileSync(new URL('../content/demo-v04.json', import.meta.url), 'utf8'));
const base = () => planImport(emptyLibrary(), sample).next;
const find = (library, id) => library.entries.find(entry => entry.id === id);

test('package export round-trips with its assets and rejects repeated, invalid or conflicting imports', () => {
  const library = base();
  const exported = parsePackage(JSON.stringify(exportPackage(library, 'export-demo')));
  assert.deepEqual(planImport(emptyLibrary(), exported).next.entries, library.entries);
  assert.throws(() => planImport(library, sample), /登録済み/);
  assert.throws(() => parsePackage(JSON.stringify({ ...sample, entries: [...sample.entries, sample.entries[0]] })), /重複/);
  assert.throws(() => parsePackage(JSON.stringify({ ...sample, app: { min: '1.0.0', max: '1.0.0' } })), /バージョン/);
  assert.throws(() => validateLibrary({ ...library, entries: library.entries.filter(entry => entry.id !== 'demo-pixel') }), /参照先/);
  const invalid = structuredClone(library);
  find(invalid, 'demo-pixel').data.mime = 'image/svg+xml';
  assert.throws(() => validateLibrary(invalid), /必須項目/);
  assert.throws(() => planImport(library, { ...sample, version: '2.0.0',
    entries: [{ ...find(library, 'demo-outfit'), type: 'item' }] }), /種類/);
  assert.throws(() => parsePackage('{"'), /JSON/);
});

test('conditions cover legacy workout history, improvement, ownership, partner, dates and logical trees', () => {
  const state = fresh();
  for (const weight of ['10', '15']) {
    startWorkout(state, '上半身');
    recordSet(state, 0, weight, '10');
    recordSet(state, 0, weight, '10');
    finishWorkout(state, '2026/12/02');
  }
  state.owned.push(0);
  state.adventures = 1;
  state.contentProgress = {
    unlocked: [], read: ['story'], owned: ['item'], tickets: {}, lastDialogue: null, partner: 'character',
  };
  const all = { op: 'all', conditions: [
    { op: 'visits', min: 2 }, { op: 'xp', muscle: '胸', min: 40 },
    { op: 'muscleVisits', muscle: '胸', min: 2 }, { op: 'exerciseVisits', exercise: 0, min: 2 },
    { op: 'stage', muscle: '胸', min: 0 }, { op: 'best', exercise: 0 },
    { op: 'affinity', min: 10 }, { op: 'bond', min: 0 }, { op: 'clears', min: 1 },
    { op: 'owned', id: 'legacy-outfit-0' }, { op: 'owned', id: 'item' }, { op: 'read', id: 'story' },
    { op: 'partner', id: 'character' }, { op: 'period', start: '2026-12-01', end: '2026-12-31' },
    { op: 'any', conditions: [{ op: 'visits', min: 4 }, { op: 'first' }] },
  ] };
  assert.equal(validCondition(all), true);
  assert.equal(meets(all, state, 'new-story', '2026-12-01'), true);
  assert.equal(meets(all, state, 'story', '2026-12-31'), false);
  assert.equal(meets(all, state, 'new-story', '2027-01-01'), false);
  assert.equal(meets({ op: 'exerciseVisits', exercise: 0, min: 3 }, state, 'test'), false);
  assert.equal(validCondition({ op: 'period', start: '2026-02-29', end: '2026-03-01' }), false);
});

test('chance is persisted by explicit draw; visibility never draws and an acquired ID survives updates', () => {
  const state = fresh();
  const library = base();
  const character = find(library, 'demo-character');
  const testEntry = { ...character, visibility: 'revealed', reveal: { op: 'visits', min: 1 },
    unlock: { op: 'chance', probability: 0.5 } };
  assert.equal(presentation(testEntry, state), 'hidden');
  assert.equal(playable(testEntry, state), false);
  assert.equal(state.contentProgress, undefined);
  state.visits = 1;
  assert.equal(presentation(testEntry, state), 'existence');
  assert.equal(drawTickets([testEntry], state, () => 0.2), true);
  assert.equal(playable(testEntry, state), true);
  assert.equal(drawTickets([testEntry], state, () => { throw new Error('unexpected draw'); }), false);
  markUnlocked(testEntry, state);
  const restored = decode(JSON.stringify(state));
  const updated = planImport(library, { ...sample, version: '1.1.0',
    entries: [{ ...testEntry, name: '更新後', unlock: { op: 'visits', min: 99 } }] }).next;
  assert.equal(presentation(find(updated, testEntry.id), restored), 'full');
  assert.equal(playable(find(updated, testEntry.id), restored), true);
  assert.equal(presentation({ ...testEntry, enabled: false }, restored), 'hidden');
  assert.equal(meets(testEntry.unlock, restored, testEntry.id), true);
});

test('dialogue selection applies weights, unread priority and no consecutive repeats', () => {
  const state = fresh();
  const { entries } = base();
  assert.equal(chooseDialogue(entries, state), undefined);
  state.visits = 1;
  const a = chooseDialogue(entries, state, () => 0.7, 'demo-character');
  const b = chooseDialogue(entries, state, () => 0.9, 'demo-character');
  assert.equal(a.id, 'demo-talk-a');
  assert.equal(b.id, 'demo-talk-b');
  markRead(a, state);
  assert.equal(chooseDialogue(entries, state, () => 0).id, b.id);
  state.contentProgress.lastDialogue = b.id;
  assert.equal(chooseDialogue(entries, state, () => 0.9).id, a.id);
  assert.equal(chooseDialogue(entries.filter(entry => entry.id !== a.id), state), undefined);
});

test('public export omits local assets and everything that references them', () => {
  const library = structuredClone(base());
  find(library, 'demo-pixel').data.scope = 'local';
  const approved = publicLibrary(library);
  for (const id of ['demo-pixel', 'demo-portrait', 'demo-character', 'demo-profile', 'demo-talk-a', 'demo-story']) {
    assert.equal(find(approved, id), undefined, id);
    assert.ok(find(library, id), id);
  }
  assert.ok(find(approved, 'demo-form-0'));
  validateLibrary(approved);
});
