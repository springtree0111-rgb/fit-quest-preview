import { extraAsset, validVisuals } from './avatar-visual.mjs';
import { baseAsset, regionGrowth, validBase } from './avatar-base.mjs';
import { muscles } from './catalog.mjs';
import { dateKey, levelsFor, todayKey, zeroParts } from './avatar-growth.mjs';
import { avatarExperience, growthProgress, growthThresholds } from './avatar-growth.mjs';
import { day, identifier, integer, record } from './conditions.mjs';

export const views = { front: '正面', side: '側面', back: '背面', other: 'その他' };
export const modes = { game: 'ゲーム', real: 'リアル' };
export const measurements = {
  height: ['身長', 'cm'], weight: ['体重', 'kg'], fat: ['体脂肪率（推定）', '%'],
  muscle: ['筋肉量（推定）', 'kg'], skeletal: ['骨格筋量（推定）', 'kg'], bmi: ['BMI', ''],
  chest: ['胸囲', 'cm'], waist: ['ウエスト', 'cm'], hips: ['ヒップ', 'cm'],
  upperArm: ['上腕周囲径', 'cm'], thigh: ['大腿周囲径', 'cm'],
};
export const maxImageBytes = 8 * 1024 * 1024;
export const maxSide = 4096;
export const maxPixels = 12_000_000;
export const mimeTypes = ['image/png', 'image/jpeg', 'image/webp'];
export const fixedFields = {
  face: '顔立ち', hair: '髪型・髪色', eyes: '目の色', skin: '肌の色', height: '身長',
  skeleton: '骨格', proportions: '基本プロポーション', features: '特徴', style: '画風', stance: '基準の立ち姿',
};
const avatarView = value => ['front', 'side', 'back'].includes(value);
const modeKey = value => typeof value === 'string' && Object.hasOwn(modes, value);
const short = value => typeof value === 'string' && value.length <= 300;
export const assetSize = asset => asset.bytes instanceof Uint8Array ? asset.bytes.byteLength : asset.blob?.size;
export const assetMime = asset => asset.bytes instanceof Uint8Array ? asset.mime : asset.blob?.type;
export const assetBlob = asset => asset.bytes instanceof Uint8Array
  ? new Blob([asset.bytes], { type: asset.mime }) : asset.blob;
const note = value => typeof value === 'string' && value.length <= 4000;
const optional = (value, validator) => value === null || validator(value);
const namedMap = (value, validator) => record(value) && Object.entries(value).every(([id, entry]) => identifier(id) && validator(entry));
const parts = value => record(value) && Object.keys(value).length === muscles.length &&
  muscles.every(part => integer(value[part]) && value[part] <= 100);

export function emptyStudio(date = todayKey()) {
  return {
    schema: 1, revision: 0, date, interval: 7, assets: {}, photos: [], readings: [], removedLegacy: [],
    fixed: Object.fromEntries(Object.keys(fixedFields).map(key => [key, ''])),
    initialLevels: zeroParts(), thresholds: null, reference: null, images: [], requests: [],
    style: { subject: 'self', view: 'front', pose: '基準の立ち姿', expression: '自然', background: '無地', outfit: null },
    wardrobe: {}, photoSync: false,
  };
}

export function normalizeReading(values, date, memo, custom = []) {
  if (!day(date) || !note(memo) || !Array.isArray(custom) || custom.length > 30) throw new Error('測定日とメモを確認してください。');
  const clean = {};
  for (const [key, value] of Object.entries(values)) {
    if (!Object.hasOwn(measurements, key) || value === '') continue;
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0 || number > (key === 'fat' ? 100 : 1000)) {
      throw new Error('測定値の範囲を確認してください。');
    }
    clean[key] = number;
  }
  if (!Object.keys(clean).length && !custom.length && !memo.trim()) throw new Error('測定値またはメモを入力してください。');
  if (custom.some(item => !record(item) || !short(item.label) || !item.label.trim() ||
      !short(item.unit) || !short(item.value) || !item.value.trim())) throw new Error('任意の測定項目を確認してください。');
  if (!clean.bmi && clean.height && clean.weight) {
    clean.bmi = Math.round(clean.weight / (clean.height / 100) ** 2 * 10) / 10;
    if (!Number.isFinite(clean.bmi) || clean.bmi <= 0 || clean.bmi > 1000) throw new Error('身長・体重から算出できる範囲を確認してください。');
  }
  return { date, values: clean, memo, custom };
}

export function legacyReadings(body) {
  return body.flatMap((entry, i) => {
    const parsed = entry.date.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (!parsed) return [];
    const date = parsed.slice(1).map((part, index) => part.padStart(index === 0 ? 4 : 2, '0')).join('-');
    return day(date) ? [{ id: 'legacy-' + i, date, archiveOnly: entry.archiveOnly, values: { weight: entry.kg, fat: entry.fat }, memo: '', custom: [] }] : [];
  });
}

export function allReadings(studio, state) {
  const IDs = new Set([...studio.removedLegacy, ...studio.readings.map(row => row.id)]);
  return [...legacyReadings(state.body).filter(row => !IDs.has(row.id)), ...studio.readings]
    .sort((a, b) => b.date.localeCompare(a.date));
}

const designId = studio => studio.base ? studio.base.id + '-' + studio.base.version : null;
const forDesign = (studio, image) => !studio.base || image.design === designId(studio) || image.restoredFor === designId(studio);

export function latestImage(studio, mode, view) {
  return studio.images.findLast(image => image.mode === mode && image.view === view && forDesign(studio, image));
}

export function displayedImage(studio, mode, view, preferStyle = false) {
  const replacement = extraAsset(studio, view);
  // A new baseline takes effect until this mode and view has a later approval or restore.
  const isCurrent = image => image.mode === mode && image.view === view && forDesign(studio, image) &&
    (!replacement || image.displayBase === replacement);
  const { pose, expression, background } = studio.style;
  const matched = preferStyle && studio.images.findLast(image => isCurrent(image) &&
    image.pose === pose && image.expression === expression && image.background === background);
  const entry = matched || studio.images.findLast(isCurrent);
  return { asset: entry?.asset ?? baseAsset(studio, view), styleFallback: Boolean(entry && preferStyle && !matched) };
}

export function approvedGarmentAsset(studio, view, outfit, style = studio.style) {
  if (!outfit) return undefined;
  const replacement = extraAsset(studio, view);
  const current = studio.images.filter(image => image.mode === 'game' && image.view === view && forDesign(studio, image) &&
    (!replacement || image.displayBase === replacement));
  const latest = current.at(-1);
  if (!latest) return undefined;
  return current.findLast(image => image.outfit === outfit && image.pose === style.pose &&
    image.expression === style.expression && image.background === style.background &&
    muscles.every(part => image.levels[part] === latest.levels[part] &&
      (image.xp == null && latest.xp == null || image.xp?.[part] === latest.xp?.[part])))?.asset;
}

function progressPercent(xp, thresholds) {
  const { level, nextXp } = growthProgress(xp, thresholds);
  return nextXp ? Math.floor(100 * (xp - thresholds[level]) / (thresholds[level + 1] - thresholds[level])) : 100;
}

function imageChange(studio, state, previous) {
  const thresholds = studio.thresholds ?? growthThresholds;
  const xp = avatarExperience(state);
  const before = previous?.levels ?? studio.initialLevels;
  const levels = levelsFor(state, thresholds);
  const progress = Object.fromEntries(muscles.map(part => [part, progressPercent(xp[part], thresholds)]));
  const oldProgress = previous?.levelProgress ?? (previous ? null : zeroParts());
  const changedParts = muscles.filter(part => levels[part] > before[part] ||
    (levels[part] === before[part] && oldProgress && progress[part] - oldProgress[part] >= (studio.progressStep ?? 20)));
  return { xp, before, levels, progress, changedParts, thresholds };
}

export function updateStatus(studio, state, view, date = todayKey(), timestamp = Date.now()) {
  const previous = latestImage(studio, 'game', view);
  const { levels, changedParts } = imageChange(studio, state, previous);
  const since = previous?.date ?? studio.base?.installed ?? studio.date;
  const elapsed = Math.floor((previous?.appliedAt === undefined ? Date.parse(date) - Date.parse(since) : timestamp - previous.appliedAt) / 86400000);
  const changed = changedParts.length > 0;
  return { due: elapsed >= studio.interval && changed, daysLeft: Math.max(0, studio.interval - elapsed), changed, levels, changedParts };
}

export function generationRequest(studio, state, mode, view, date = todayKey(), id = crypto.randomUUID(), manual = false, timestamp = Date.now(), clothingName) {
  if (!modeKey(mode) || !avatarView(view) || !day(date) || !identifier(id)) throw new Error('生成対象を確認してください。');
  const previous = latestImage(studio, mode, view);
  if (studio.requests.some(r => r.mode === mode && r.view === view && r.date === date)) {
    throw new Error('同じ日付・視点のリクエストがあります。履歴から再取り込みしてください。');
  }
  if (studio.requests.some(r => r.mode === mode && r.view === view &&
    ['pending', 'generated'].includes(r.status))) throw new Error('処理中のリクエストを適用か却下してください。');
  if (!manual && mode === 'game' && !updateStatus(studio, state, view, date, timestamp).due) throw new Error('現時点では週間更新の対象外です。');
  const anchor = previous?.date ?? studio.base?.installed ?? studio.date;
  const cycle = mode === 'game' && !manual
    ? anchor + '-' + studio.interval + '-' + Math.floor((Date.parse(date) - Date.parse(anchor)) / (studio.interval * 86400000))
    : null;
  if (cycle && studio.requests.some(r => r.mode === mode && r.view === view && r.cycle === cycle)) {
    throw new Error('同じ更新期間のリクエストがあります。履歴から再取り込みしてください。');
  }
  const change = imageChange(studio, state, previous);
  const game = mode === 'game';
  const current = game ? change.levels : zeroParts();
  const currentXp = game ? { ...change.xp } : null;
  const beforeXp = game ? previous?.xp ?? (previous ? null : zeroParts()) : null;
  const levelProgress = game ? change.progress : null;
  const changedParts = game ? change.changedParts : [];
  const before = previous?.levels ?? studio.initialLevels;
  const levelChange = Object.fromEntries(muscles.map(part => [part, current[part] - before[part]]));
  const cumulative = Object.fromEntries(muscles.map(part => [part, current[part] - studio.initialLevels[part]]));
  const growthDirection = mode === 'game'
    ? '基準画像と初期・現在の差を先に参照し、前回との差は変化の確認だけに使う。自然な細マッチョを上限とする。'
    : '現実の測定値から自動変形しない。許可された参照画像に沿って手動で描き直す。';
  const invariants = '顔立ち、髪型、髪色、目、肌、身長、骨格、基本プロポーション、画風を維持する。';
  const { pose, expression, background, outfit } = studio.style;
  const prompt = [
    '同じ成人男性の2D全身イラストを1枚描いてください。', invariants, growthDirection,
    `基準: ${baseAsset(studio, view) ?? studio.reference ?? '初期ダミー'}、前回: ${previous?.asset ?? baseAsset(studio, view) ?? '初期ダミー'}。`,
    `視点は${views[view]}、ポーズは${pose}、表情は${expression}、背景は${background}、衣装は${clothingName ?? outfit ?? (studio.base ? '基準の青い下着' : 'ボクサーブリーフ')}。`,
    '固定設定: ' + Object.entries(studio.fixed).filter(([, value]) => value).map(([key, value]) => fixedFields[key] + ' ' + value).join('、') + '。',
    ...(game ? [
      '変更する部位: ' + (changedParts.map(part => part + '＝' + regionGrowth[part]).join('、') || 'なし') + '。それ以外の部位の筋肉は維持。',
      '運動だけで体脂肪を減らしたりシックスパックを強調したりしない。顔、身長、骨格、脚の長さ、頭身を維持。',
      '初期からの累積: ' + JSON.stringify(cumulative) + '。前回比: ' + JSON.stringify(levelChange) + '。ゲーム内レベル進捗（％）: ' + JSON.stringify(levelProgress) + '。'] : []),
  ].join('\n');
  return {
    id, avatarId: 'self-' + mode, mode, view, date, cycle,
    createdAt: timestamp, design: designId(studio), designVersion: studio.base?.version ?? null,
    master: baseAsset(studio, 'reference') ?? studio.reference,
    reference: baseAsset(studio, view) ?? studio.reference, previous: previous?.asset ?? baseAsset(studio, view) ?? null,
    initialXp: game ? zeroParts() : null, beforeXp, currentXp,
    xpChange: beforeXp ? Object.fromEntries(muscles.map(part => [part, currentXp[part] - beforeXp[part]])) : null,
    caps: Object.fromEntries(muscles.map(part => [part, change.thresholds.length - 1])),
    changedParts, unchangedParts: muscles.filter(part => !changedParts.includes(part)),
    initial: { ...studio.initialLevels }, before: { ...before }, current, levelChange, cumulative, levelProgress,
    cap: '自然な細マッチョ体型', maxLevel: studio.thresholds?.length - 1 || 6, fixed: { ...studio.fixed },
    outfit, pose, expression, background, artStyle: studio.fixed.style || '成人男性の漫画・アニメ調',
    growthDirection, invariants, prompt, status: 'pending', asset: null,
    workout: { sessions: state.visits, lastDate: state.history.at(-1)?.date ?? null, sets: state.history.at(-1)?.sets ?? 0 },
  };
}

export function approveImage(studio, requestId, date = todayKey(), appliedAt) {
  const request = studio.requests.find(item => item.id === requestId);
  if (!request || request.status !== 'generated' || !request.asset || !studio.assets[request.asset]) throw new Error('承認対象の画像がありません。');
  studio.images.push({ id: crypto.randomUUID(), request: request.id, asset: request.asset,
    mode: request.mode, view: request.view, date, appliedAt, targetDate: request.date,
    levels: { ...request.current }, xp: request.currentXp, levelProgress: request.levelProgress, design: request.design, workout: request.workout, outfit: request.outfit,
    pose: request.pose, expression: request.expression, background: request.background,
    displayBase: extraAsset(studio, request.view) ?? null });
  request.status = 'applied';
}

export function restoreImage(studio, id, date = todayKey(), appliedAt) {
  const image = studio.images.find(item => item.id === id);
  if (!image) throw new Error('復元できる画像がありません。');
  studio.images.push({ ...image, id: crypto.randomUUID(), date, appliedAt, restoredFor: designId(studio),
    displayBase: extraAsset(studio, image.view) ?? null });
  for (const key of ['view', 'pose', 'expression', 'background']) {
    if (image[key] !== undefined) studio.style[key] = image[key];
  }
}

export function validStudio(studio, allowMissing = false) {
  if (!record(studio) || studio.schema !== 1 || !integer(studio.revision) || !day(studio.date) ||
      !integer(studio.interval) || studio.interval < 1 || studio.interval > 90 || studio.photoSync !== false ||
      !parts(studio.initialLevels) || !validThresholds(studio.thresholds) ||
      !record(studio.fixed) || !Object.keys(fixedFields).every(key => short(studio.fixed[key])) ||
      !record(studio.style) || !avatarView(studio.style.view) || !short(studio.style.subject) ||
      !['pose', 'expression', 'background'].every(key => short(studio.style[key])) ||
      !optional(studio.style.outfit, identifier) || !namedMap(studio.wardrobe, identifier) ||
      !namedMap(studio.assets, asset => record(asset) && (asset.bytes instanceof Uint8Array || asset.blob instanceof Blob) &&
        mimeTypes.includes(assetMime(asset)) && assetSize(asset) > 0 && assetSize(asset) <= maxImageBytes &&
        integer(asset.width) && integer(asset.height) && asset.width > 0 && asset.height > 0 &&
        Math.max(asset.width, asset.height) <= maxSide && asset.width * asset.height <= maxPixels)) return false;
  const asset = id => identifier(id) && (allowMissing || Object.hasOwn(studio.assets, id));
  if (studio.visuals !== undefined && !validVisuals(studio.visuals, asset)) return false;
  if (studio.base !== undefined && !validBase(studio.base, asset)) return false;
  if (studio.progressStep !== undefined && (!integer(studio.progressStep) || studio.progressStep < 1 || studio.progressStep > 100)) return false;
  const snapshot = (value, max) => value == null || (record(value) && muscles.every(part => integer(value[part]) && value[part] <= max));
  const unique = rows => Array.isArray(rows) && rows.length <= 3000 && rows.every(item => record(item) && identifier(item.id)) &&
    new Set(rows.map(item => item.id)).size === rows.length;
  if (!optional(studio.reference, asset) || !unique(studio.photos) || !unique(studio.readings) ||
      !unique(studio.images) || !unique(studio.requests) || !Array.isArray(studio.removedLegacy) ||
      !studio.removedLegacy.every(identifier)) return false;
  if (!studio.readings.every(row => day(row.date) && record(row.values) &&
      Object.entries(row.values).every(([key, value]) => Object.hasOwn(measurements, key) &&
        Number.isFinite(value) && value > 0 && value <= (key === 'fat' ? 100 : 1000)) &&
      note(row.memo) && Array.isArray(row.custom) && row.custom.length <= 30 && row.custom.every(item =>
        record(item) && short(item.label) && short(item.unit) && short(item.value)))) return false;
  const workout = value => record(value) && integer(value.sessions) && optional(value.lastDate, short) && (value.sets === undefined || integer(value.sets));
  const ids = new Set(studio.requests.map(item => item.id));
  return studio.photos.every(photo => day(photo.date) && Object.hasOwn(views, photo.view) &&
    asset(photo.asset) && note(photo.memo)) &&
    studio.images.every(image => ids.has(image.request) && asset(image.asset) && modeKey(image.mode) &&
      avatarView(image.view) && day(image.date) && (image.appliedAt === undefined || integer(image.appliedAt)) && day(image.targetDate) && parts(image.levels) &&
      snapshot(image.xp, Number.MAX_SAFE_INTEGER) && snapshot(image.levelProgress, 100) &&
      (image.design == null || identifier(image.design)) && (image.restoredFor == null || identifier(image.restoredFor)) &&
      optional(image.outfit, identifier) && (image.displayBase == null || identifier(image.displayBase)) &&
      ['pose', 'expression', 'background'].every(key => image[key] === undefined || short(image[key])) && workout(image.workout)) &&
    studio.requests.every(r => modeKey(r.mode) && r.avatarId === 'self-' + r.mode && avatarView(r.view) &&
      day(r.date) && (r.createdAt === undefined || integer(r.createdAt)) &&
      (r.master === undefined || optional(r.master, asset)) &&
      (r.design == null || identifier(r.design)) &&
      snapshot(r.currentXp, Number.MAX_SAFE_INTEGER) && snapshot(r.beforeXp, Number.MAX_SAFE_INTEGER) && snapshot(r.levelProgress, 100) &&
      (r.cycle == null || short(r.cycle)) && optional(r.reference, asset) && optional(r.previous, asset) && optional(r.asset, asset) &&
      ['pending', 'generated', 'applied', 'rejected'].includes(r.status) && parts(r.initial) && parts(r.before) &&
      parts(r.current) && record(r.levelChange) && record(r.cumulative) &&
      muscles.every(part => Number.isSafeInteger(r.levelChange[part]) && Number.isSafeInteger(r.cumulative[part])) &&
      ['cap', 'pose', 'expression', 'background', 'artStyle'].every(key => short(r[key])) && integer(r.maxLevel) &&
      optional(r.outfit, identifier) && (typeof r.prompt === 'string' && r.prompt.length <= 8000) && note(r.growthDirection) && note(r.invariants) &&
      record(r.fixed) && Object.keys(fixedFields).every(key => short(r.fixed[key])) && workout(r.workout));
}

export function validThresholds(value) {
  return value === null || (Array.isArray(value) && value.length >= 2 && value.length <= 20 && value[0] === 0 &&
    value.every((xp, i) => integer(xp) && (i === 0 || xp > value[i - 1])));
}

export function daysFrom(date, amount) {
  return dateKey(Date.parse(date) + amount * 86400000);
}
