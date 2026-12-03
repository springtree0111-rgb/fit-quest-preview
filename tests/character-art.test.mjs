import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { artCandidates } from '../js/character-art.mjs';
import { emptyLibrary, parsePackage, planImport, publicLibrary, validateLibrary } from '../js/content-schema.mjs';
import { publicContent } from '../js/social-view.mjs';
import { fresh } from '../js/storage.mjs';
import { newPerson, writableSocial } from '../js/social-state.mjs';
import { filterLibrary } from '../js/transfer.mjs';

const sample = file => parsePackage(readFileSync(new URL('../content/' + file, import.meta.url), 'utf8'));
function library() {
  return ['demo-v04.json', 'demo-v05.json', 'trainer-art.json'].reduce((lib, file) => planImport(lib, sample(file)).next, emptyLibrary());
}
const asset = (id, art, character = 'demo-character') => ({
  id, type: 'media', name: id, enabled: true, visibility: 'hidden',
  data: { scope: 'local', mime: 'image/png', availability: 'pending', character, art },
});

test('character art ranks scene, wardrobe and affinity within the same character', () => {
  const state = fresh();
  const choices = [asset('base', { role: 'standing' }), asset('rpg', { role: 'rpg', context: 'adventure' }),
    asset('battle', { role: 'battle', context: 'battle' }),
    asset('bond', { role: 'battle', context: 'battle', affinity: 30, pose: 'guard' }),
    asset('other', { role: 'battle', context: 'battle' }, 'other-character')];
  assert.deepEqual(artCandidates(choices, 'demo-character', state, 'battle').map(item => item.id), ['battle', 'rpg', 'base']);
  writableSocial(state).people['demo-character'] = { ...newPerson(), affinity: 30 };
  assert.equal(artCandidates(choices, 'demo-character', state, 'battle', { pose: 'guard' })[0].id, 'bond');
  assert.deepEqual(artCandidates(choices, 'demo-character', state, 'home').map(item => item.id), ['base']);
});

test('existing library, privacy, source validation and backup selections', () => {
  const lib = library();
  const source = asset('dummy-source', { role: 'source' });
  const portrait = asset('dummy-art', { role: 'standing', source: source.id });
  portrait.data = { ...portrait.data, availability: 'installed', base64: 'AAAA' };
  lib.entries.push(source, portrait);
  assert.equal(validateLibrary(lib), lib);
  const state = fresh();
  assert.equal(publicContent(lib.entries, portrait, state), true);
  assert.equal(publicContent(lib.entries, source, state), false);
  const hidden = lib.entries.find(entry => entry.type === 'relationship' && !entry.data.initial).data.character;
  assert.equal(publicContent(lib.entries, asset('private-art', { role: 'standing' }, hidden), state), false);
  writableSocial(state).privacy = true;
  assert.equal(publicContent(lib.entries, portrait, state), false);
  assert.equal(filterLibrary(lib, false).entries.find(item => item.id === portrait.id).data.base64, undefined);
  assert.equal(filterLibrary(lib, true).entries.find(item => item.id === portrait.id).data.base64, 'AAAA');
  assert.ok(!publicLibrary(lib).entries.some(item => [source.id, portrait.id].includes(item.id)));
  portrait.data.art.source = 'missing-source';
  assert.throws(() => validateLibrary(lib), /参照先/);
});
