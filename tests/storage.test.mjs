import assert from 'node:assert/strict';
import test from 'node:test';
import { finishWorkout } from '../js/progression.mjs';
import { createStore, decode, fresh, SAVE_KEY, validateState } from '../js/storage.mjs';
import { recordSet, startWorkout } from '../js/workout.mjs';
import { practicalPayload } from '../js/practical-migration.mjs';
import { emptyStudio } from '../js/avatar-model.mjs';

const LEGACY_KEY = 'fitquest-public-demo-v02';
const PRODUCTION_KEY = 'fitquest-v03';

function fixture(entries = {}) {
  const data = new Map(Object.entries(entries));
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  let queue = Promise.resolve();
  const locks = {
    request(_name, write) {
      const result = queue.then(write);
      queue = result.catch(() => {});
      return result;
    },
  };
  return { storage, locks, store: createStore(storage, locks) };
}

function legacyFixture() {
  return {
    pt: 130, xp: { 胸: 10, 背中: 0, 肩: 0, 腕: 0, 腹: 0, 臀部: 0, 脚: 0 },
    aff: 5, visits: 1, rewards: [{ open: true, label: 'ボーナス 30 PT', bonus: 30 }],
    history: [{
      date: '2026/12/01', program: '上半身', note: 'メモ',
      sets: 1, details: [{ i: 0, w: 10, r: 10 }],
    }],
    owned: [], adventures: 0, mult: 1, weights: { 0: 11 }, memos: { 0: '固定' },
    last: { 0: [{ w: 10, r: 10 }] }, body: [{ date: '2026/12/01', kg: 62.5, fat: 18 }],
    session: { program: '上半身', ids: [], sets: [{ i: 0, w: 11, r: 9 }], note: '途中' },
    mode: 'real', intro: false,
  };
}

test('production saves are ignored and the legacy backup is copied only by explicit import', async () => {
  const old = legacyFixture();
  const raw = JSON.stringify(old);
  const production = JSON.stringify({ ...fresh(), pt: 300 });
  const { store, storage } = fixture({ [LEGACY_KEY]: raw, [PRODUCTION_KEY]: production });
  const readKeys = [];
  const getItem = storage.getItem;
  storage.getItem = key => { readKeys.push(key); return getItem(key); };
  const loaded = store.read();
  assert.deepEqual(loaded.state, fresh());
  assert.equal(loaded.raw, null);
  assert.deepEqual(readKeys, [SAVE_KEY]);

  const incoming = decode(raw);
  const { schemaVersion, revision, tempo, voiceRate, ...unchanged } = incoming;
  assert.deepEqual(unchanged, old);
  assert.deepEqual([schemaVersion, revision, tempo, voiceRate], [1, 0, {}, 1]);
  const result = await store.commit(loaded, null, incoming);
  assert.equal(result.snapshot.state.revision, 1);
  assert.equal(storage.getItem(LEGACY_KEY), raw);
  assert.equal(storage.getItem(PRODUCTION_KEY), production);
  assert.deepEqual(store.read().state, result.snapshot.state);
});

test('invalid and unsupported saves are kept until an explicit validated replacement', async () => {
  for (const raw of ['{', '{"schemaVersion":9}', JSON.stringify({ ...fresh(), tempo: { 0: [1] } })]) {
    const { store, storage } = fixture({ [SAVE_KEY]: raw, [LEGACY_KEY]: JSON.stringify(legacyFixture()) });
    const loaded = store.read();
    assert.equal(loaded.state, null);
    await assert.rejects(store.commit(loaded, () => true));
    await assert.rejects(store.commit(loaded, null, { schemaVersion: 1 }));
    assert.equal(storage.getItem(SAVE_KEY), raw);
    const result = await store.commit(loaded, null, decode(JSON.stringify(legacyFixture())));
    assert.deepEqual(result.snapshot.state.session, legacyFixture().session);
  }
  assert.equal(validateState({ ...fresh(), xp: { 胸: 1 } }), false);
  assert.equal(validateState({ ...fresh(), session: { program: '上半身', ids: [-1], note: '', sets: [] } }), false);
});

test('the 0.2 production shape can be rehearsed as record-only without consuming current rewards', () => {
  const legacy = { ...legacyFixture(), session: null };
  const old = decode(JSON.stringify(legacy));
  const rehearsal = practicalPayload(old, emptyStudio());
  assert.equal(rehearsal.player.history.length, 1);
  assert.equal(rehearsal.player.history[0].archiveOnly, true);
  assert.deepEqual(rehearsal.player.history[0].details, legacy.history[0].details);
  assert.deepEqual(rehearsal.player.last, legacy.last);
  assert.deepEqual(rehearsal.player.memos, legacy.memos);
  assert.deepEqual(rehearsal.player.body[0], { ...legacy.body[0], archiveOnly: true });
  assert.equal(rehearsal.player.pt, 0);
  assert.equal(rehearsal.player.visits, 0);
  assert.equal(old.pt, legacy.pt);
});

test('concurrent tab writes grant only one completion; stale restore cannot overwrite it', async () => {
  const state = fresh();
  startWorkout(state, '上半身');
  recordSet(state, 0, '10', '10');
  const { store, storage, locks } = fixture({ [SAVE_KEY]: JSON.stringify(state) });
  const other = createStore(storage, locks);
  const left = store.read();
  const right = other.read();
  const finish = draft => finishWorkout(draft, '2026/12/02', () => 0.5);
  const results = await Promise.all([store.commit(left, finish), other.commit(right, finish)]);
  assert.equal(results[0].changed, true);
  assert.equal(results[1].conflict, true);
  assert.equal((await other.commit(right, null, fresh())).conflict, true);
  assert.equal(store.read().state.pt, 100);
  assert.equal(store.read().state.rewards.length, 1);
  assert.equal(store.read().state.session, null);
});

test('storage failure leaves the loaded state intact; an unlocked store cannot write', async () => {
  const { storage, locks } = fixture();
  const unlocked = createStore(storage);
  await assert.rejects(unlocked.commit(unlocked.read(), () => true));
  storage.setItem = () => { throw new Error('保存容量不足'); };
  const store = createStore(storage, locks);
  const snapshot = store.read();
  await assert.rejects(store.commit(snapshot, draft => startWorkout(draft, '上半身')), /保存容量不足/);
  assert.equal(snapshot.state.session, null);
  assert.equal(store.read().state.session, null);
});
