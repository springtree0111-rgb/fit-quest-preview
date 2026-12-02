import assert from 'node:assert/strict';
import test from 'node:test';
import { adventure, power } from '../js/adventure.mjs';
import { finishWorkout, openReward } from '../js/progression.mjs';
import { fresh } from '../js/storage.mjs';
import { exerciseStats, recordSet, removeExercise, startWorkout } from '../js/workout.mjs';

test('planned sets stay fixed and previous sets supply weight and reps', () => {
  const state = fresh();
  startWorkout(state, '上半身');
  recordSet(state, 0, '21.5', '8');
  finishWorkout(state, '2026/12/02', () => 0.5);
  startWorkout(state, '上半身');
  assert.deepEqual(exerciseStats(state, 0), {
    count: 0, planned: 3, previous: [{ w: 21.5, r: 8 }],
    next: { w: 21.5, r: 8 }, best: 25.8,
  });
  for (let index = 0; index < 4; index++) assert.equal(recordSet(state, 0, '20', '8'), true);
  assert.equal(exerciseStats(state, 0).count, 4);
  assert.deepEqual(exerciseStats(state, 0).next, { w: 21.5, r: 8 });
});

test('individual previous sets are carried forward; current sets count toward real 1RM', () => {
  const state = fresh();
  state.last[0] = [{ w: 7, r: 7 }, { w: 10, r: 5 }];
  startWorkout(state, '上半身');
  assert.equal(exerciseStats(state, 0).best, null);
  assert.deepEqual(exerciseStats(state, 0).next, { w: 7, r: 7 });
  assert.equal(recordSet(state, 0, '', '10'), false);
  assert.equal(recordSet(state, 0, '0', '10'), true);
  assert.equal(exerciseStats(state, 0).best, 0);
  assert.deepEqual(exerciseStats(state, 0).next, { w: 10, r: 5 });
  assert.equal(recordSet(state, 0, '4', '10'), true);
  assert.equal(exerciseStats(state, 0).best, 5);
});

test('removal keeps or deletes recorded sets consistently; rewards can only be granted once', () => {
  const state = fresh();
  state.memos[0] = '固定メモ';
  state.mult = 1.5;
  startWorkout(state, '上半身');
  recordSet(state, 0, '12', '11');
  recordSet(state, 0, '13', '5');
  recordSet(state, 1, '18', '9');
  removeExercise(state, 0, true);
  removeExercise(state, 1, false);
  assert.equal(finishWorkout(state, '2026/12/02', () => 0), true);
  assert.equal(finishWorkout(state, '2026/12/02'), false);
  assert.equal(state.history[0].sets, 2);
  assert.deepEqual(state.last[0], [{ w: 12, r: 11 }, { w: 13, r: 5 }]);
  assert.equal(state.last[1], undefined);
  assert.equal(state.memos[0], '固定メモ');
  assert.equal(state.aff, 5);
  assert.equal(power(state), 30);
  assert.equal(openReward(state, 0), true);
  assert.equal(openReward(state, 0), false);
  assert.equal(adventure(state), true);
  assert.equal(adventure(state), false);
  assert.equal(state.pt, 290);
});
