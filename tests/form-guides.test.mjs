import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { catalog, programs } from '../js/catalog.mjs';
import { formGuides, formSections, formSources } from '../js/form-guides.mjs';
import { maleJapaneseVoices } from '../js/trainer-voice.mjs';
import { voiceTimings } from '../js/voice-timings.mjs';

test('each existing exercise has its own six sourced explanations and matching offline voice clips', () => {
  const ids = Object.values(programs).flat();
  assert.equal(formGuides.length, catalog.length);
  assert.equal(new Set(ids.map(id => formGuides[id].sections[2])).size, ids.length);
  for (const id of ids) {
    const form = formGuides[id];
    assert.equal(form.sections.length, formSections.length);
    assert.ok(form.sections.every(line => line.length > 20));
    assert.match(formSources[form.source][1], /^https:\/\//);
    const pack = 'exercise-' + id;
    assert.ok(readFileSync(new URL('../content/voice/' + pack + '.mp3', import.meta.url)).length > 1000);
    assert.equal(Object.keys(voiceTimings[pack]).length, formSections.length + 1);
    assert.ok(Object.values(voiceTimings[pack]).every(([offset, duration]) => offset >= 0 && duration > 0));
  }
});

test('device voices are opt-in and only known local Japanese male voices are eligible', () => {
  const voice = (name, localService = true, lang = 'ja-JP') => ({ name, localService, lang });
  assert.deepEqual(maleJapaneseVoices([voice('Microsoft Haruka'), voice('Microsoft Ichiro'), voice('Otoya Premium'),
    voice('Google 日本語', false), voice('Microsoft Keita Online', false), voice('Otoya', true, 'en-US')]),
  [voice('Microsoft Ichiro'), voice('Otoya Premium')]);
});
