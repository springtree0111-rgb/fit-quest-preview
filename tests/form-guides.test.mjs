import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { catalog, programs, supplementalPrograms } from '../js/catalog.mjs';
import { exerciseGuides } from '../js/exercise-guides.mjs';
import { guideVoiceTimings } from '../js/guide-voice-timings.mjs';
import { formGuides, formSources } from '../js/form-guides.mjs';
import { maleJapaneseVoices } from '../js/trainer-voice.mjs';
import { voiceTimings } from '../js/voice-timings.mjs';

test('each normal and supplemental exercise has a sourced guide and one offline preparation clip', () => {
  const ids = Object.values({ ...programs, extras: Object.values(supplementalPrograms).flat() }).flat();
  assert.equal(formGuides.length, catalog.length);
  const legacy = ids.filter(id => !exerciseGuides[id]);
  assert.equal(new Set(legacy.map(id => formGuides[id].effort)).size, legacy.length);
  for (const id of ids) {
    const approved = exerciseGuides[id];
    if (approved) {
      assert.equal(formGuides[id], null);
      assert.ok(approved.references.entries.every(entry => entry.urls.length));
      const pack = approved.voice.pack;
      assert.ok(readFileSync(new URL('../content/voice/' + pack + '-preparation.wav', import.meta.url)).length > 1000);
      assert.ok(guideVoiceTimings[pack].preparation > 0);
      continue;
    }
    const form = formGuides[id];
    assert.equal(form.id, id);
    for (const field of ['setup', 'start', 'effort', 'end', 'returnMotion', 'breath', 'technique', 'errors', 'safety']) {
      assert.ok(form[field].length > 12, catalog[id].name + ' ' + field);
    }
    for (const source of form.sources) assert.match(formSources[source][1], /^https:\/\//);
    assert.deepEqual(form.tempo, catalog[id].recommendedTempo);
    assert.ok(form.preparation.endsWith(form.cue));
    const pack = 'exercise-' + id;
    assert.ok(readFileSync(new URL('../content/voice/rc21-' + pack + '.mp3', import.meta.url)).length > 1000);
    assert.deepEqual(Object.keys(voiceTimings[pack]), ['preparation']);
    assert.ok(Object.values(voiceTimings[pack]).every(([offset, duration]) => offset >= 0 && duration > 0));
  }
});

test('device voices are opt-in and only known local Japanese male voices are eligible', () => {
  const voice = (name, localService = true, lang = 'ja-JP') => ({ name, localService, lang });
  assert.deepEqual(maleJapaneseVoices([voice('Microsoft Haruka'), voice('Microsoft Ichiro'), voice('Otoya Premium'),
    voice('Google 日本語', false), voice('Microsoft Keita Online', false), voice('Otoya', true, 'en-US')]),
  [voice('Microsoft Ichiro'), voice('Otoya Premium')]);
});
