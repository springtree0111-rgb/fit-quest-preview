import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { commerce } from '../js/commerce-state.mjs';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { dayStart } from '../js/game-clock.mjs';
import { claimStage, enterFestival, festivalPhase, festivalWindow, sealFestivals, visibility } from '../js/operations.mjs';
import { finishScenario, scenarioAvailable } from '../js/social.mjs';
import { newPerson, writableSocial } from '../js/social-state.mjs';
import { decode, fresh, validateState } from '../js/storage.mjs';
import { homeGarmentImage, purchaseGarment } from '../js/wardrobe.mjs';

const files = ['demo-v04', 'demo-v05', 'demo-v06', 'demo-v07', 'demo-v08', 'trainer-art', 'trainer-expressions',
  'official-backgrounds', 'official-cast', 'official-relationships', 'official-expeditions', 'official-collection'];
const { entries } = files.reduce((lib, name) => planImport(lib,
  parsePackage(readFileSync(new URL('../content/' + name + '.json', import.meta.url), 'utf8'))).next, emptyLibrary());
const get = id => entries.find(entry => entry.id === id);

test('birthday uses an optional private calendar day, leap-year fallback and stable rewards', () => {
  let player = fresh();
  const event = get('collection-festival-birthday');
  const before = dayStart('2027-02-27');
  const starts = dayStart('2027-02-28');
  assert.equal(visibility(entries, event, player, starts), 'hidden');
  commerce(player).settings.birthday = '02-29';
  assert.equal(festivalWindow(event, starts, player).startAt, new Date(starts).toISOString());
  assert.equal(festivalPhase(event, player, before), 'upcoming');
  assert.equal(festivalPhase(event, player, starts), 'active');
  assert.equal(festivalPhase(event, player, dayStart('2027-03-07')), 'ended');
  assert.equal(enterFestival(entries, player, event.id, starts), true);
  assert.equal(sealFestivals(entries, player, starts), true);
  assert.equal(claimStage(entries, player, event.id, 'visit', starts), true);
  player = decode(JSON.stringify(player));
  assert.equal(player.commerce.settings.birthday, '02-29');
  assert.equal(claimStage(entries, player, event.id, 'visit', dayStart('2028-02-29')), false);
  writableSocial(player).privacy = true;
  assert.equal(visibility(entries, event, player, starts), 'hidden');
  assert.equal(validateState(player), true);
});

test('official artwork never replaces uploaded, real-mode or grown game avatars', () => {
  const player = fresh();
  const outfit = get('collection-self-gym');
  assert.equal(purchaseGarment(outfit, player), true);
  assert.equal(purchaseGarment(outfit, player), false);
  assert.ok(homeGarmentImage(outfit, { view: 'front' }, { mode: 'game', level: 0 }));
  assert.equal(homeGarmentImage(outfit, { view: 'side' }, { mode: 'game', level: 0 }), undefined);
  assert.equal(homeGarmentImage(outfit, { view: 'front' }, { mode: 'real', level: 0 }), undefined);
  assert.equal(homeGarmentImage(outfit, { view: 'front' }, { mode: 'game', level: 1 }), undefined);
  assert.equal(homeGarmentImage(outfit, { view: 'front' }, { mode: 'game', customImage: 'local', level: 0 }), undefined);
});

test('a recalled seasonal story grants its illustration once and stories protect undiscovered cast', () => {
  const player = fresh();
  const spring = get('collection-festival-spring');
  const story = get('collection-festival-story-spring');
  const image = get('collection-cg-spring');
  const now = dayStart('2028-03-26');
  assert.equal(scenarioAvailable(story, player), false);
  assert.equal(enterFestival(entries, player, spring.id, now), true);
  assert.equal(sealFestivals(entries, player, now), true);
  assert.equal(claimStage(entries, player, spring.id, 'visit', now), true);
  assert.equal(scenarioAvailable(story, player), true);
  assert.equal(visibility(entries, image, player, now), 'hidden');
  assert.equal(finishScenario(entries, player, story), true);
  assert.equal(finishScenario(entries, player, story), true);
  assert.equal(visibility(entries, image, player, now), 'full');
  assert.ok(player.social.memories[image.id]);
  const hiddenStory = get('collection-cast-story-2');
  assert.equal(scenarioAvailable(hiddenStory, player), false);
  writableSocial(player).people[hiddenStory.data.character] = { ...newPerson(), met: true, affinity: 12 };
  assert.equal(scenarioAvailable(hiddenStory, player), false);
});
