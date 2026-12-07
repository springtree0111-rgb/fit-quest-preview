import assert from 'node:assert/strict';
import test from 'node:test';
import { statSync } from 'node:fs';
import { catalog } from '../js/catalog.mjs';
import { exerciseCues, voiceLines } from '../js/voice-lines.mjs';
import { voiceTimings } from '../js/voice-timings.mjs';

test('all 18 exercises have matching male voice cue segments and keep their preparation clips', () => {
  const efforts = ['press', 'move', 'pull', 'pull', 'raise', 'pull', 'press', 'raise',
    'move', 'raise', 'press', 'lower', 'pull', 'move', 'raise', 'raise', 'press', 'move'];
  assert.equal(catalog.length, 18);
  for (const [id, exercise] of catalog.entries()) {
    const cues = exerciseCues(id);
    assert.equal(cues[0], efforts[id], exercise.name);
    assert.equal(cues[1], 'pause', exercise.name);
    assert.equal(cues[3], 'pause', exercise.name);
    for (const cue of cues) {
      assert.ok(voiceLines[cue], exercise.name);
      assert.ok(voiceTimings.trainer[cue][1] > 0, exercise.name);
    }
    assert.ok(voiceTimings['exercise-' + id].preparation[1] > 0, exercise.name);
  }
  for (const cue of ['launch', 3, 2, 1, 'start', 'finish']) assert.ok(voiceTimings.trainer[cue][1] > 0, cue);
});

test('every short guide cue has an isolated file bundled for engines without decoded playback', () => {
  const keys = new Set([...catalog.flatMap((_, id) => exerciseCues(id)), '1', '2', '3', 'launch', 'start', 'finish']);
  for (const cue of keys) {
    const path = new URL('../content/voice/rc61-cue-' + cue + '.mp3', import.meta.url);
    assert.ok(statSync(path).size > 300, cue);
  }
});
