import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chooseDialogue } from '../js/content-game.mjs';
import { meets } from '../js/conditions.mjs';
import { emptyLibrary, parsePackage, planImport } from '../js/content-schema.mjs';
import { characterMet, chooseEncounter, discoverCharacterContent, finishScenario, improveRelationship, migrateSocial, partnerAllowed,
  recordDialogue, scenarioAvailable, setPartner } from '../js/social.mjs';
import { newPerson, personOf, writableSocial } from '../js/social-state.mjs';
import { publicContent } from '../js/social-view.mjs';
import { decode, fresh } from '../js/storage.mjs';
import { startWorkout } from '../js/workout.mjs';

function content() {
  return ['04', '05'].reduce((library, version) => planImport(library,
    parsePackage(readFileSync(new URL('../content/demo-v' + version + '.json', import.meta.url), 'utf8'))).next,
  emptyLibrary()).entries;
}
function start(state) {
  state.session = null;
  startWorkout(state, '上半身');
}

test('consecutive workout feedback counts distinct real days and compares real previous sets', () => {
  const state = fresh();
  const set = w => [{ i: 0, w, r: 8 }];
  state.history = [
    { date: '2026/12/1', details: set(10) },
    { date: '2026/12/2', rpgDate: '2026-12-02', details: set(12) },
    { date: '2026/12/2', details: set(12) },
    { date: '2026/12/3', details: set(99), archiveOnly: true },
  ];
  assert.equal(meets({ op: 'trainingStreak', min: 3 }, state, 'line', '2026-12-03'), false);
  assert.equal(meets({ op: 'best' }, state), false);
  state.history.push({ date: '2026/12/3', details: set(14) });
  assert.equal(meets({ op: 'trainingStreak', min: 3 }, state, 'line', '2026-12-03'), true);
  assert.equal(meets({ op: 'trainingStreak', min: 3 }, state, 'line', '2026-12-04'), false);
  assert.equal(meets({ op: 'best' }, state), true);
  state.history.push({ date: '2026/12/3', details: set(14) });
  assert.equal(meets({ op: 'best' }, state), false);
});

test('read dialogue rotates while first-meeting and milestone lines survive a single eligible fallback', () => {
  const actor = { id: 'trainer', type: 'character', enabled: true, data: {} };
  const line = (id, context) => ({ id, type: 'dialogue', enabled: true, data: { character: actor.id, contexts: [context] } });
  const lines = [line('talk-a', 'rest'), line('talk-b', 'rest'), line('talk-c', 'rest')];
  const state = fresh();
  const chosen = Array.from({length: 6}, () => recordDialogue(chooseDialogue([actor, ...lines], state, () => 0), state).id);
  assert.deepEqual(chosen, ['talk-a','talk-b','talk-c','talk-a','talk-b','talk-c']);
  const milestone = line('first-meeting', 'first');
  recordDialogue(milestone, state);
  assert.equal(chooseDialogue([actor, milestone], state, () => 0, actor.id, ['first']).id, milestone.id);
});

test('all official relationship episodes unlock in sequence and replays keep a single memory', () => {
  const files = ['demo-v04', 'demo-v05', 'demo-v06', 'demo-v07', 'demo-v08', 'trainer-art', 'trainer-expressions',
    'official-backgrounds', 'official-cast', 'official-relationships'];
  const entries = files.reduce((library, file) => planImport(library,
    parsePackage(readFileSync(new URL(`../content/${file}.json`, import.meta.url), 'utf8'))).next, emptyLibrary()).entries;
  for (const [code, actor] of [['coach','demo-character'], ['b','sample-gym-b'], ['c','sample-gym-c'], ['d','sample-gym-d']]) {
    const state = fresh();
    const person = { ...newPerson(), met: true };
    writableSocial(state).people[actor] = person;
    const [early, date, memory] = ['trust','date','memory'].map(key => entries.find(item => item.id === `bond-${code}-${key}`));
    assert.equal(scenarioAvailable(early, state), false);
    person.affinity = 100;
    assert.equal(publicContent(entries, early, state), true);
    assert.equal(publicContent(entries, date, state), false);
    assert.equal(scenarioAvailable(date, state), false);
    discoverCharacterContent(entries, state, actor);
    assert.ok(state.contentProgress.unlocked.includes(early.id));
    assert.ok(finishScenario(entries, state, early));
    assert.ok(state.contentProgress.unlocked.includes(date.id));
    assert.equal(scenarioAvailable(memory, state), false);
    assert.ok(finishScenario(entries, state, date));
    assert.ok(state.contentProgress.unlocked.includes(memory.id));
    assert.ok(finishScenario(entries, state, memory));
    const before = JSON.stringify(state.social.memories);
    assert.ok(finishScenario(entries, state, memory));
    assert.equal(JSON.stringify(state.social.memories), before);
    assert.equal(state.pt, 0);
  }
});

test('gym starts with the trainer, respects chance and pity, and never redraws a session', () => {
  const state = fresh();
  const entries = content();
  const trainer = entries.find(e => e.id === 'demo-character');
  const hidden = entries.find(e => e.id === 'sample-gym-b');
  assert.equal(characterMet(entries, trainer, state), true);
  assert.equal(characterMet(entries, hidden, state), false);
  start(state);
  chooseEncounter(entries, state, () => 0);
  assert.deepEqual([state.session.encounter.character, state.session.encounter.first], [trainer.id, true]);
  const resumed = decode(JSON.stringify(state));
  chooseEncounter(entries, resumed, () => { throw new Error('reroll'); });
  assert.deepEqual(resumed.session.encounter, state.session.encounter);
  state.visits = 1;
  for (let i = 0; i < 3; i++) {
    start(state);
    chooseEncounter(entries, state, () => 0.99);
    assert.equal(state.session.encounter.character, trainer.id);
  }
  start(state);
  chooseEncounter(entries, state, () => 0.99);
  assert.equal(state.session.encounter.character, hidden.id);
  assert.equal(characterMet(entries, hidden, state), true);
  assert.notEqual(personOf(state, trainer.id).affinity, personOf(state, hidden.id).affinity);
});

test('forced event and privacy are independent of partner selection', () => {
  const entries = content();
  const state = fresh();
  state.visits = 1;
  state.adventures = 1;
  start(state);
  chooseEncounter(entries, state, () => 0.99);
  assert.equal(state.session.encounter.character, 'sample-gym-d');
  writableSocial(state).privacy = true;
  start(state);
  chooseEncounter(entries, state, () => { throw new Error('privacy draw'); });
  assert.equal(state.session.encounter, null);
});

test('legacy migration is additive once, and game actions cap affinity but keep growing bond', () => {
  const entries = content();
  const raw = JSON.stringify({ ...fresh(), aff: 90, visits: 8, pt: 123 });
  const state = decode(raw);
  migrateSocial(state, entries);
  const trainer = personOf(state, 'demo-character');
  assert.deepEqual([trainer.affinity, trainer.xp, trainer.level, state.pt], [90, 800, 8, 123]);
  assert.equal(state.contentProgress?.owned.length ?? 0, 0);
  for (let i = 0; i < 15; i++) improveRelationship(entries, state, 'demo-character', 'finish');
  assert.equal(trainer.affinity, 100);
  assert.equal(trainer, personOf(state, 'demo-character'));
  assert.ok(trainer.level > 8);
  const before = trainer.xp;
  improveRelationship(entries, state, 'demo-character', 'talk', '2026-12-01');
  improveRelationship(entries, state, 'demo-character', 'talk', '2026-12-01');
  assert.equal(trainer.xp, before + 15);
  const saved = decode(JSON.stringify(state));
  migrateSocial(saved, entries);
  assert.deepEqual(saved, state);
  assert.equal(saved.contentProgress.owned.filter(id => id === 'sample-bond-0').length, 1);
});

test('reading awards once, preserves memories, and enables partner switching and removal', () => {
  const entries = content();
  const state = fresh();
  state.visits = 1;
  state.aff = 5;
  start(state);
  chooseEncounter(entries, state, () => 0);
  const trainer = entries.find(e => e.id === 'demo-character');
  const other = entries.find(e => e.id === 'sample-gym-b');
  const trainerStory = entries.find(e => e.id === 'sample-story-0');
  const otherStory = entries.find(e => e.id === 'sample-story-1');
  assert.equal(state.session.encounter.character, other.id);
  assert.equal(partnerAllowed(entries, state, trainer), false);
  assert.equal(finishScenario(entries, state, trainerStory), true);
  assert.equal(setPartner(entries, state, trainer.id), true);
  const before = { xp: personOf(state, trainer.id).xp, pt: state.pt };
  assert.equal(scenarioAvailable(trainerStory, state), true);
  assert.equal(finishScenario(entries, state, trainerStory), true);
  assert.deepEqual({ xp: personOf(state, trainer.id).xp, pt: state.pt }, before);
  assert.ok(state.social.memories['sample-illustration-0']);
  assert.equal(setPartner(entries, state, other.id), false);
  improveRelationship(entries, state, other.id, 'finish');
  finishScenario(entries, state, otherStory);
  assert.equal(setPartner(entries, state, other.id), true);
  assert.equal(setPartner(entries, state, null), true);
  assert.equal(personOf(state, trainer.id).xp, before.xp);
  assert.equal(state.contentProgress.partner, null);
});

test('training claims about personal bests require an actual improved record', () => {
  const state = fresh();
  state.visits = 1;
  const entries = content();
  migrateSocial(state, entries);
  assert.equal(chooseDialogue(entries, state, () => 0, 'demo-character', ['best']), undefined);
  state.history = [{ details: [{ i: 0, w: 10, r: 8 }] }, { details: [{ i: 0, w: 12, r: 8 }] }];
  assert.equal(chooseDialogue(entries, state, () => 0, 'demo-character', ['best']).id, 'sample-best-0');
});
