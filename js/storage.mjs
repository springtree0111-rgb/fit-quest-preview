import { advanceLineage, validLineage } from './lineage.mjs';
import { validCommerce } from './commerce-state.mjs';
import { validGameClock } from './clock-migration.mjs';
import { validRpg } from './rpg-state.mjs';
import { validGrowth } from './avatar-growth.mjs';
import { validEncounter, validSocial } from './social-state.mjs';
import { validProgress } from './conditions.mjs';
import { catalog, muscles, outfits, programs } from './catalog.mjs';

// この公開先専用。アプリのバージョンとは独立した名前空間を使う。
export const SAVE_KEY = 'fitquest-preview:save';
export const SCHEMA_VERSION = 1;
export const TEMPO_MIN = 0.5;
export const TEMPO_MAX = 30;
export const RATE_MIN = 0.5;
export const RATE_MAX = 2;

export function fresh() {
  return {
    schemaVersion: SCHEMA_VERSION, revision: 0,
    pt: 0, xp: Object.fromEntries(muscles.map(name => [name, 0])),
    aff: 0, visits: 0, rewards: [], history: [], owned: [], adventures: 0,
    mult: 1, weights: {}, memos: {}, last: {}, body: [], session: null,
    mode: 'game', intro: false, tempo: {}, voiceRate: 1,
  };
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string';
const boolean = value => typeof value === 'boolean';
const finite = (value, min = 0, max = Number.MAX_VALUE) =>
  Number.isFinite(value) && value >= min && value <= max;
const count = value => Number.isSafeInteger(value) && value >= 0;
const id = value => count(value) && value < catalog.length;
const program = value => string(value) && Object.hasOwn(programs, value);
const array = (value, check) => Array.isArray(value) && value.every(check);
const byExercise = (value, check) => object(value) && Object.entries(value)
  .every(([key, entry]) => String(Number(key)) === key && id(Number(key)) && check(entry));
const reps = value => Number.isInteger(value) && value > 0;
const set = value => object(value) && finite(value.w) && reps(value.r) &&
  Number.isFinite(value.w * (1 + value.r / 40));
const performed = value => set(value) && id(value.i);

export function validTempo(value) {
  return Array.isArray(value) && value.length === 4 &&
    value.every((part, index) => finite(part, TEMPO_MIN, TEMPO_MAX) || index % 2 === 1 && part === 0);
}

export function validRate(value) {
  return finite(value, RATE_MIN, RATE_MAX);
}

export function validateState(state) {
  if (!object(state) || state.schemaVersion !== SCHEMA_VERSION || !count(state.revision) ||
      !count(state.pt) || !object(state.xp) ||
      Object.keys(state.xp).length !== muscles.length ||
      !muscles.every(name => count(state.xp[name])) || !count(state.aff) || state.aff > 100 ||
      !count(state.visits) || !count(state.adventures) || (!state.rpg && state.adventures > state.visits) ||
      !finite(state.mult, 0.1, 3) ||
      !['game', 'real'].includes(state.mode) || !boolean(state.intro) ||
      !byExercise(state.weights, finite) || !byExercise(state.memos, string) ||
      !byExercise(state.last, value => array(value, set) && value.length > 0) ||
      !byExercise(state.tempo, validTempo) || !validRate(state.voiceRate)) return false;

  if (state.lineage !== undefined && !validLineage(state.lineage)) return false;
  if (state.restTimer !== undefined && !boolean(state.restTimer)) return false;
  if (state.weightSteps !== undefined && !byExercise(state.weightSteps, value => finite(value, 0.01, 100))) return false;
  if (state.commerce !== undefined && !validCommerce(state.commerce)) return false;
  if (state.gameClock !== undefined && !validGameClock(state.gameClock)) return false;
  if (state.rpg !== undefined && (!validRpg(state.rpg) || state.rpg.legacyClears > state.adventures)) return false;
  if (state.avatarGrowth !== undefined && !validGrowth(state.avatarGrowth)) return false;
  if (state.social !== undefined && !validSocial(state.social)) return false;
  if (state.contentProgress !== undefined && !validProgress(state.contentProgress)) return false;

  const historyIds = Array.isArray(state.history) ? state.history.filter(row => row?.id !== undefined).map(row => row.id) : [];
  if (new Set(historyIds).size !== historyIds.length || historyIds.some(id => !/^[a-z0-9-]{1,80}$/.test(id) || typeof id !== 'string')) return false;

  return array(state.owned, value => count(value) && value < outfits.length) &&
    new Set(state.owned).size === state.owned.length &&
    array(state.rewards, value => object(value) && boolean(value.open) &&
      string(value.label) && count(value.bonus)) &&
    array(state.body, value => object(value) && string(value.date) &&
      finite(value.kg) && value.kg > 0 && finite(value.fat) && value.fat > 0 && value.fat < 100) &&
    array(state.history, value => object(value) && string(value.date) && program(value.program) &&
      (value.plan === undefined || byExercise(value.plan, n => count(n) && n >= 1 && n <= 30)) &&
      string(value.note) && (value.archiveOnly === undefined || boolean(value.archiveOnly)) && (value.finishedAt === undefined || count(value.finishedAt)) && (value.rpgDate === undefined || /^\d{4}-\d{2}-\d{2}$/.test(value.rpgDate)) && array(value.details, performed) &&
      count(value.sets) && value.sets === value.details.length && value.sets > 0) &&
    (state.session === null || (object(state.session) && program(state.session.program) &&
      (state.session.startedAt === undefined || count(state.session.startedAt)) &&
      (state.session.key === undefined || typeof state.session.key === 'string' && /^[a-f0-9-]{36}$/.test(state.session.key)) &&
      array(state.session.ids, id) && new Set(state.session.ids).size === state.session.ids.length &&
      (state.session.planned === undefined || byExercise(state.session.planned, n => count(n) && n >= 1 && n <= 30)) &&
      array(state.session.sets, performed) && string(state.session.note) &&
      (state.session.encounter == null || validEncounter(state.session.encounter))));
}

export function decode(raw, allowLegacy = true) {
  const data = JSON.parse(raw);
  let state = data;
  if (allowLegacy && object(data) && !Object.hasOwn(data, 'schemaVersion')) {
    state = { ...data, schemaVersion: SCHEMA_VERSION, revision: 0, tempo: {}, voiceRate: 1 };
  }
  if (!validateState(state)) throw new Error('保存データの形式またはバージョンが正しくありません。');
  return state;
}

export function createStore(storage, locks, beforeReplace, labelDevice) {
  function read() {
    const raw = storage.getItem(SAVE_KEY);
    try {
      return { raw, state: raw === null ? fresh() : decode(raw, false) };
    } catch (error) {
      return { raw, state: null, error };
    }
  }

  function commit(expected, change, replacement) {
    if (!locks) return Promise.reject(new Error('この環境では安全に保存できません。HTTPSの対応ブラウザで開いてください。'));
    return locks.request(SAVE_KEY, async () => {
      const observed = read();
      if (observed.raw !== expected.raw) {
        return { conflict: true };
      }
      if (!observed.state && !replacement) throw observed.error;

      const state = structuredClone(replacement ?? observed.state);
      if (change && !change(state)) return { snapshot: expected, changed: false };
      if (!replacement && labelDevice) state.lineage = await advanceLineage(observed.raw === null ? null : observed.state, labelDevice());
      state.revision = (observed.state?.revision ?? 0) + 1;
      if (!validateState(state)) throw new Error('保存内容が不正なため、変更を保存できませんでした。');
      const raw = JSON.stringify(state);
      if (replacement && observed.raw !== null) await beforeReplace?.(observed.raw);
      storage.setItem(SAVE_KEY, raw);
      return { snapshot: { raw, state }, changed: true };
    });
  }

  return { read, commit };
}
