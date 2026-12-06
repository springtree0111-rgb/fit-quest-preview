import { shotCategories } from './shot-categories.mjs';
import { artReferences, validArt } from './character-art.mjs';
import { validPlacement } from './avatar-visual.mjs';
import { validInstant } from './game-clock.mjs';
import { operationsTypes, operationsRefs, validOperationsPayload } from './operations-schema.mjs';
import { rpgTypes, validRpgPayload, rpgRefs } from './rpg-schema.mjs';
import { activities, dialogueContexts } from './social-state.mjs';
import { catalog, muscles } from './catalog.mjs';
import { day, identifier, integer, record, referenceConditions, validCondition } from './conditions.mjs';

export const APP_VERSION = '1.0.0';
export const MAX_PACKAGE_BYTES = 24 * 1024 * 1024;
export const TYPES = {
  ...rpgTypes, ...operationsTypes,
  character: 'キャラクター', profile: 'プロフィール', portrait: '立ち絵・表情・ポーズ',
  dialogue: '会話', encouragement: '応援', scenario: 'シナリオ', illustration: 'イベントイラスト',
  outfit: '衣装', accessory: 'アクセサリー', background: '背景', media: '音声・動画・画像素材',
  quest: 'クエスト', adventure: '冒険イベント', item: 'アイテム', reward: '報酬',
  seasonal: '季節イベント', form: 'フォーム解説', relationship: 'キャラクター進行設定',
};
export const VISIBILITY = {
  public: '常時公開', existence: '存在のみ公開', hint: 'ヒントのみ公開',
  revealed: '条件達成後に存在を公開', hidden: '解放まで完全非表示',
};
export const MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/mp4',
  'audio/ogg', 'audio/wav', 'video/mp4', 'video/webm'];

const text = value => typeof value === 'string' && value.length <= 10000;
const name = value => text(value) && value.trim().length > 0 && value.length <= 160;
const list = (value, check, limit = 500) => Array.isArray(value) && value.length <= limit && value.every(check);
const optional = (value, check) => value === undefined || check(value);
const boolean = value => typeof value === 'boolean';
const version = value => typeof value === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value);
export function compareVersions(a, b) {
  const parts = b.split('.').map(Number);
  return a.split('.').map((part, i) => Number(part) - parts[i]).find(Boolean) ?? 0;
}

const visual = ['portrait', 'illustration', 'background'];
const mediaFields = { portrait: ['portrait'], illustration: ['illustration'], background: ['background'], bgm: ['media'], sound: ['media'], voice: ['media'] };
const references = {
  character: ['character'], outfit: ['outfit'], event: ['seasonal', 'festival'], speaker: ['character'], profile: ['profile'], asset: ['media'],
  expression: ['portrait'], pose: ['portrait'], ...mediaFields,
};
const audioSlots = new Set(['bgm', 'sound', 'voice']);
const typedRefs = data => Object.entries(references).every(([key]) => optional(data[key], identifier));
const rewards = value => list(value, identifier, 100);
const condition = value => optional(value, validCondition);
const scene = value => record(value) && identifier(value.id) && text(value.text) && typedRefs(value) &&
  condition(value.unlock) && optional(value.transition, mode => ['none', 'fade'].includes(mode)) &&
  optional(value.cast, cast => list(cast, sprite => record(sprite) &&
    identifier(sprite.character) && typedRefs(sprite) && ['left', 'center', 'right'].includes(sprite.position), 6)) &&
  optional(value.rewards, rewards) && optional(value.choices, choices => list(choices, choice =>
    record(choice) && name(choice.label) && identifier(choice.next) && condition(choice.unlock), 20));
const asset = data => optional(data.linkedOnly, boolean) &&
  optional(data.art, art => typeof data.mime === 'string' && data.mime.startsWith('image/') && validArt(art)) && MIME.includes(data.mime) && ['public', 'local'].includes(data.scope) &&
  (data.availability === 'pending' ? data.base64 === undefined :
    optional(data.availability, value => value === 'installed') &&
    typeof data.base64 === 'string' && data.base64.length >= 4 && data.base64.length <= 16 * 1024 * 1024 &&
    data.base64.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(data.base64));
const manifest = value => record(value) && optional(value.publishedAt, validInstant) &&
  optional(value.notes, text) && optional(value.dependencies, deps =>
    list(deps, d => record(d) && identifier(d.id) && version(d.min), 40) &&
    new Set(deps.map(d => d.id)).size === deps.length) &&
  optional(value.assets, ids => list(ids, identifier, 500)) &&
  optional(value.notices, ids => list(ids, identifier, 100));
const packageInfo = value => record(value) && version(value.version) && version(value.appMin) && manifest(value);
const updateRecord = value => record(value) && identifier(value.id) && version(value.version) &&
  integer(value.added) && integer(value.updated);


const rate = n => Number.isFinite(n) && n >= 0 && n <= 1;
const weight = n => Number.isFinite(n) && n > 0 && n <= 10000;
const thresholds = items => list(items, item => record(item) && integer(item.min) &&
  optional(item.label, name) && optional(item.rewards, rewards), 100);
function validRelationship(data) {
  return identifier(data.character) && optional(data.initial, boolean) && optional(data.legacy, boolean) &&
    integer(data.bondStep) && data.bondStep > 0 && condition(data.partner) &&
    optional(data.home, home => record(home) && typedRefs(home) && optional(home.greeting, text)) &&
    optional(data.gains, gains => record(gains) && Object.entries(gains).every(([key, gain]) =>
      activities.includes(key) && record(gain) && integer(gain.affinity) && gain.affinity <= 100 &&
      integer(gain.xp) && gain.xp <= 10000)) &&
    optional(data.stages, stages => thresholds(stages) && stages.every(stage => stage.min <= 100 && name(stage.label))) &&
    optional(data.bondRewards, thresholds) &&
    optional(data.encounter, encounter => record(encounter) && condition(encounter.when) &&
      condition(encounter.force) && rate(encounter.chance) && weight(encounter.weight) &&
      integer(encounter.pity) && encounter.pity > 0 && encounter.pity <= 1000);
}

function validPayload(type, data) {
  if (!record(data) || !typedRefs(data) || !optional(data.description, text) ||
      !optional(data.text, text) || !optional(data.managed, boolean) || !condition(data.participation) || !optional(data.rewards, rewards)) return false;
  if (!validRpgPayload(type, data) || !validOperationsPayload(type, data)) return false;
  if (type === 'relationship') return validRelationship(data);
  if (type === 'media') return asset(data);
  if (type === 'dialogue') return identifier(data.character) && nameOrLong(data.text) &&
    optional(data.weight, weight) && optional(data.partnerOnly, boolean) &&
    optional(data.contexts, contexts => list(contexts, key => dialogueContexts.includes(key), 16) && contexts.length > 0) &&
    optional(data.muscle, value => muscles.includes(value)) &&
    optional(data.exercise, value => integer(value) && value < catalog.length) &&
    (!data.contexts?.includes('outfit') || identifier(data.outfit)) &&
    (!data.contexts?.includes('seasonal') || identifier(data.event));
  if (type === 'profile') return nameOrLong(data.text) && optional(data.age, age => integer(age) && age >= 18) &&
    ['bodyType', 'temperament', 'speechStyle', 'romanceStyle', 'occupation', 'fantasyRole']
      .every(key => optional(data[key], text));
  if (type === 'encouragement') return nameOrLong(data.text);
  if (type === 'illustration') return identifier(data.asset) && optional(data.shotCategory, value => shotCategories.includes(value));
  if (visual.includes(type)) return identifier(data.asset);
  if (type === 'form') return integer(data.exercise) && data.exercise < catalog.length && nameOrLong(data.text);
  if (type === 'scenario') return optional(data.autoDiscover, boolean) && list(data.scenes, scene, 200) && data.scenes.length > 0 &&
    new Set(data.scenes.map(item => item.id)).size === data.scenes.length;
  if (type === 'seasonal') return day(data.start) && day(data.end) && data.start <= data.end &&
    condition(data.participation) && ['archive', 'rerun', 'exchange', 'permanent', 'limited'].includes(data.after) &&
    optional(data.annual, boolean) && optional(data.exchangePoints, integer);
  if (type === 'outfit' && data.wardrobe !== undefined) {
    const w = data.wardrobe;
    return record(w) && ['self', 'character', 'pair'].includes(w.target) && name(w.category) &&
      optional(w.character, identifier) && (w.target === 'self' || identifier(w.character)) &&
      optional(w.price, integer) && optional(w.paired, identifier) && optional(w.event, identifier) &&
      optional(w.gameBase, boolean) && (!w.gameBase || w.target === 'self') &&
      list(w.images, image => record(image) && ['front', 'side', 'back'].includes(image.view) &&
        ['full', 'layer'].includes(image.method) && identifier(image.asset) &&
        optional(image.pose, text) && optional(image.expression, text) && optional(image.level, integer), 80);
  }
  if (type === 'reward') return optional(data.points, integer);
  return true;
}

const nameOrLong = value => text(value) && value.trim().length > 0;
export function validEntry(entry) {
  return record(entry) && identifier(entry.id) && typeof entry.type === 'string' && Object.hasOwn(TYPES, entry.type) &&
    name(entry.name) && boolean(entry.enabled) && optional(entry.data?.stage, validPlacement) && optional(entry.deleted, boolean) &&
    typeof entry.visibility === 'string' && Object.hasOwn(VISIBILITY, entry.visibility) && optional(entry.hint, text) &&
    optional(entry.once, boolean) && condition(entry.reveal) && condition(entry.unlock) &&
    (entry.visibility !== 'revealed' || Boolean(entry.reveal)) && validPayload(entry.type, entry.data);
}

export function emptyLibrary() {
  return { schemaVersion: 1, revision: 0, entries: [], packages: {} };
}

export function validateLibrary(library) {
  if (!record(library) || library.schemaVersion !== 1 || !integer(library.revision) ||
      !list(library.entries, validEntry, 16000) || !record(library.packages) ||
      !Object.entries(library.packages).every(([id, v]) => identifier(id) && version(v)) ||
      !optional(library.packageInfo, items => record(items) &&
        Object.entries(items).every(([id, info]) => identifier(id) && packageInfo(info) && library.packages[id] === info.version)) ||
      !optional(library.updates, items => list(items, updateRecord, 200))) {
    throw new Error('コンテンツの形式または必須項目が正しくありません。');
  }
  const byId = new Map(library.entries.map(entry => [entry.id, entry]));
  if (byId.size !== library.entries.length) throw new Error('コンテンツIDが重複しています。');
  function checkRef(id, types) {
    const item = byId.get(id);
    if (!item || (types && !types.includes(item.type))) throw new Error('参照先が存在しないか、種類が一致しません。');
    return item;
  }
  function checkCondition(c) {
    if (!c) return;
    if (Object.hasOwn(referenceConditions, c.op)) checkRef(c.id, referenceConditions[c.op]);
    if (c.op === 'companionClear') checkRef(c.character, ['character']);
    if (c.op === 'all' || c.op === 'any') c.conditions.forEach(checkCondition);
  }
  function checkFields(data, visualAsset = false) {
    for (const [key, types] of Object.entries(references)) {
      if (data[key] === undefined) continue;
      const item = checkRef(data[key], types);
      if ((audioSlots.has(key) && !item.data.mime.startsWith('audio/')) ||
          (visualAsset && key === 'asset' && !item.data.mime.startsWith('image/'))) {
        throw new Error('素材形式が用途と一致しません。');
      }
    }
    data.rewards?.forEach(id => checkRef(id, ['reward', 'item', 'outfit', 'accessory', 'illustration']));
    checkCondition(data.participation);
  }
  const metadata = library.packageInfo ?? {};
  const visited = new Set();
  const visiting = new Set();
  function visitPackage(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error('パッケージの依存関係が循環しています。');
    visiting.add(id);
    const info = Object.hasOwn(metadata, id) ? metadata[id] : undefined;
    for (const dependency of info?.dependencies ?? []) {
      if (!Object.hasOwn(library.packages, dependency.id) || compareVersions(library.packages[dependency.id], dependency.min) < 0) {
        throw new Error('必要な依存パッケージまたはバージョンがありません。');
      }
      visitPackage(dependency.id);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const [id, info] of Object.entries(metadata)) {
    visitPackage(id);
    info.assets?.forEach(id => checkRef(id, ['media']));
    info.notices?.forEach(id => checkRef(id, ['bulletin']));
  }
  for (const entry of library.entries) {
    checkCondition(entry.unlock);
    checkCondition(entry.reveal);
    checkFields(entry.data, visual.includes(entry.type));
    for (const [id, types] of artReferences(entry)) checkRef(id, types);
    if (entry.data.art?.source && byId.get(entry.data.art.source)?.data.art?.role !== 'source') {
      throw new Error('切り出し原本の指定が正しくありません。');
    }
    rpgRefs(entry, checkRef, checkCondition);
    operationsRefs(entry, checkRef, checkCondition);
    if (entry.type === 'chest') {
      const table = byId.get(entry.data.table);
      if (table.data.rows.some(row => row.prize.items?.some(id => byId.get(id)?.type === 'chest'))) {
        throw new Error('宝箱の抽選に別の宝箱は設定できません。');
      }
    }
    if (entry.type === 'festival' && entry.data.original) {
      const original = byId.get(entry.data.original);
      if (original?.data.original || original?.id === entry.id) throw new Error('復刻元は元のイベントを指定してください。');
    }
    if (entry.type === 'relationship') {
      checkCondition(entry.data.partner);
      checkCondition(entry.data.encounter?.when);
      checkCondition(entry.data.encounter?.force);
      if (entry.data.home) checkFields(entry.data.home);
      for (const stage of [...(entry.data.stages ?? []), ...(entry.data.bondRewards ?? [])]) checkFields(stage);
    }
    if (entry.type === 'outfit' && entry.data.wardrobe) {
      const w = entry.data.wardrobe;
      if (w.character) checkRef(w.character, ['character']);
      if (w.paired) checkRef(w.paired, ['outfit']);
      if (w.event) checkRef(w.event, ['seasonal', 'festival']);
      w.images.forEach(image => checkFields(image, true));
    }
    if (entry.type !== 'scenario') continue;
    const ids = new Set(entry.data.scenes.map(item => item.id));
    for (const item of entry.data.scenes) {
      checkFields(item);
      item.cast?.forEach(sprite => checkFields(sprite));
      checkCondition(item.unlock);
      for (const choice of item.choices ?? []) {
        if (!ids.has(choice.next)) throw new Error('分岐先のシーンが存在しません。');
        checkCondition(choice.unlock);
      }
    }
  }
  if (new TextEncoder().encode(JSON.stringify(library.entries)).length > MAX_PACKAGE_BYTES - 4096) {
    throw new Error('コンテンツ領域の上限を超えています。');
  }
  return library;
}

export function parsePackage(raw) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > MAX_PACKAGE_BYTES) {
    throw new Error('パッケージは24 MiB以下にしてください。');
  }
  let pkg;
  try { pkg = JSON.parse(raw); } catch { throw new Error('JSONを読み取れません。'); }
  if (!record(pkg) || pkg.format !== 'fitquest-content' || pkg.schemaVersion !== 1 ||
      !identifier(pkg.id) || !version(pkg.version) || !record(pkg.app) ||
      !version(pkg.app.min) || !version(pkg.app.max) ||
      compareVersions(pkg.app.min, pkg.app.max) > 0 || compareVersions(APP_VERSION, pkg.app.min) < 0 ||
      (compareVersions(APP_VERSION, pkg.app.max) > 0 && !['0.4.0', '0.5.0', '0.6.0', '0.7.0', '0.8.0', '0.9.0', '0.9.1'].includes(pkg.app.max)) ||
      !list(pkg.entries, validEntry, 2000) || !optional(pkg.manifest, manifest)) throw new Error('パッケージ形式、対応バージョン、必須項目を確認してください。');
  if (new Set(pkg.entries.map(entry => entry.id)).size !== pkg.entries.length) throw new Error('コンテンツIDが重複しています。');
  return pkg;
}

export function planImport(library, pkg) {
  if (Object.hasOwn(library.packages, pkg.id) && compareVersions(pkg.version, library.packages[pkg.id]) <= 0) {
    throw new Error('登録済みのパッケージと同じか、過去のバージョンです。');
  }
  let added = 0;
  let updated = 0;
  const entries = new Map(library.entries.map(entry => [entry.id, entry]));
  for (const item of pkg.entries) {
    const previous = entries.get(item.id);
    if (previous && previous.type !== item.type) throw new Error('既存IDの種類は変更できません。');
    if (previous) updated++; else added++;
    entries.set(item.id, item);
  }
  const next = validateLibrary({ ...library, entries: [...entries.values()],
    packages: { ...library.packages, [pkg.id]: pkg.version },
    packageInfo: { ...library.packageInfo, [pkg.id]: { ...pkg.manifest, version: pkg.version, appMin: pkg.app.min } },
    updates: [...(library.updates ?? []), { id: pkg.id, version: pkg.version, added, updated }].slice(-200),
  });
  return { next, added, updated };
}

export function exportPackage(library, id) {
  return { format: 'fitquest-content', schemaVersion: 1, id, version: '1.0.0',
    app: { min: APP_VERSION, max: APP_VERSION }, entries: library.entries };
}

export function publicLibrary(library) {
  const omitted = new Set(library.entries.filter(entry => entry.type === 'media' && entry.data.scope === 'local').map(entry => entry.id));
  const related = entry => {
    const ids = [];
    function fromCondition(c) {
      if (!c) return;
      if (Object.hasOwn(referenceConditions, c.op)) ids.push(c.id);
      if (c.op === 'companionClear') ids.push(c.character);
      if (c.op === 'all' || c.op === 'any') c.conditions.forEach(fromCondition);
    }
    function fromFields(data) {
      for (const slot of Object.keys(references)) if (data[slot]) ids.push(data[slot]);
      ids.push(...(data.rewards ?? []));
    }
    fromCondition(entry.reveal);
    fromCondition(entry.unlock);
    fromCondition(entry.data.participation);
    fromFields(entry.data);
    for (const [id] of artReferences(entry)) ids.push(id);
    rpgRefs(entry, id => ids.push(id), fromCondition);
    operationsRefs(entry, id => { ids.push(id); }, fromCondition);
    if (entry.type === 'relationship') {
      fromCondition(entry.data.partner);
      fromCondition(entry.data.encounter?.when);
      fromCondition(entry.data.encounter?.force);
      if (entry.data.home) fromFields(entry.data.home);
      for (const stage of [...(entry.data.stages ?? []), ...(entry.data.bondRewards ?? [])]) fromFields(stage);
    }
    if (entry.type === 'outfit' && entry.data.wardrobe) {
      const w = entry.data.wardrobe;
      ids.push(...[w.character, w.paired, w.event, ...w.images.map(image => image.asset)].filter(Boolean));
    }
    if (entry.type === 'scenario') {
      for (const scene of entry.data.scenes) {
        fromFields(scene);
        scene.cast?.forEach(fromFields);
        fromCondition(scene.unlock);
        for (const choice of scene.choices ?? []) fromCondition(choice.unlock);
      }
    }
    return ids;
  };
  let previous;
  const relationships = library.entries.map(entry => [entry.id, related(entry)]);
  do {
    previous = omitted.size;
    for (const [id, ids] of relationships) {
      if (ids.some(target => omitted.has(target))) omitted.add(id);
    }
  } while (omitted.size !== previous);
  return validateLibrary({ ...library, entries: library.entries.filter(entry => !omitted.has(entry.id)) });
}
