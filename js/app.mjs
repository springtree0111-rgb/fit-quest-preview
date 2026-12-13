import { deviceLabelKey } from './lineage.mjs';
import { mountDistribution, mountTransfer } from './management-v09.mjs';
import { saveCheckpoint } from './data-recovery.mjs';
import { fetchIndex } from './distribution.mjs';
import { registerOffline } from './pwa.mjs';
import { mountOperations, dashboard } from './operations-view.mjs';
import { migrateClock } from './clock-migration.mjs';
import { gameDay } from './game-clock.mjs';
import { commerceOf, transact } from './commerce-state.mjs';
import { sealRewards, sealFestivals, workoutBudget } from './operations.mjs';
import { initPresentation, motionAllowed, mountPresentation, playEffect, sceneReveal, syncPresentation } from './experience.mjs';
import { creditCompanion, statsFor } from './rpg-adventure.mjs';
import { mountGuild } from './rpg-view.mjs';
import { rulesFor, recordRpgWorkout } from './rpg-stats.mjs';
import { writableRpg } from './rpg-state.mjs';
import { sealQuests } from './rpg-quests.mjs';
import { openAvatarStore, makeLab } from './avatar-store.mjs';
import { mountAvatarHome, mountHomePreview, mountStudio } from './avatar-view.mjs';
import { growthProgress, todayKey } from './avatar-growth.mjs';
import { characterRules, chooseEncounter, discoverCharacterContent, improveRelationship, migrateSocial, selectSocialDialogue } from './social.mjs';
import { socialOf, writableSocial } from './social-state.mjs';
import { createMedia, jsonDownload } from './content-view.mjs';
import { dialogueArtContext } from './character-art.mjs';
import { mountHomeSocial, publicContent } from './social-view.mjs';
import { meets, progressOf } from './conditions.mjs';
import { emptyLibrary, parsePackage, planImport } from './content-schema.mjs';
import { openContentStore } from './content-store.mjs';
import { mountManager } from './content-manager.mjs';
import { mountContentPlay } from './content-play.mjs';
import { playable, presentation } from './content-game.mjs';
import { adventure, adventureBlock } from './adventure.mjs';
import { createGuideView } from './guide-view.mjs';
import { createGuide } from './audio.mjs';
import { createTrainerVoice } from './trainer-voice.mjs';
import { formGuides } from './form-guides.mjs';
import { hasFormGuide, installFormZoom } from './form-view.mjs';
import { exerciseGuides } from './exercise-guides.mjs';
import { voiceLines } from './voice-lines.mjs';
import { catalog, outfits, phases, programs, supplementalPrograms } from './catalog.mjs';
import { buyOutfit, finishWorkout, openReward } from './progression.mjs';
import { equipmentFields, render } from './render.mjs';
import { compactWorkout, installWorkoutSwipe, openWorkoutList, openWorkoutSheet } from './workout-mobile.mjs';
import { createStore, decode, fresh, SAVE_KEY, validRate, validTempo } from './storage.mjs';
import { addExercise, changeRecordedSet, recordSet, removeExercise, setPlannedSets, startWorkout } from './workout.mjs';
import { MAX_TRANSFER_BYTES } from './transfer.mjs';

const $ = id => document.getElementById(id);
const today = () => gameDay().split('-').map(Number).join('/');
const voice = createTrainerVoice(message => {
  if (guide.running() === 'tempo') guideView.error(message);
  else notify(message);
}, syncPresentation, () => guide.pause());
const guideView = createGuideView(document, () => guide.stop('停止'), () => guide.pause());
const guide = createGuide((label, phase) => {
  guideView.draw(label, phase, guide.paused());
  updateGuideControls();
}, voice);

function updateGuideControls() {
  const pause = $('guide-pause');
  const sound = $('guide-sound');
  const playing = voice.mode() !== 'off';
  const bar = $('timerbar');
  const rest = snapshot.state?.restTimer === true;
  const active = guide.running() === 'tempo';
  const current = tab === '筋トレ' && compactWorkout.matches ? document.querySelector('[data-workout-id][data-current]') : null;
  const session = current?.closest('.workout-session');
  const resting = guide.running() === 'rest';
  if (session) {
    session.dataset.workoutMode = active ? 'guide' : resting ? 'rest' : 'record';
    const panel = current.querySelector('.mobile-rest');
    panel.hidden = !resting;
    if (resting) {
      const timer = panel.querySelector('.mobile-rest-clock');
      if (timer.textContent !== $('clock').textContent) timer.textContent = $('clock').textContent;
    }
  }
  guideView.show(active, current?.querySelector('.mobile-guide-slot'));
  bar.toggleAttribute('data-guiding', active);
  bar.toggleAttribute('data-show-rest', rest);
  const stop = bar.querySelector('[data-action=stop]');
  const endLabel = active ? 'ガイドを終了' : '停止';
  if (stop.textContent !== endLabel) stop.textContent = endLabel;
  bar.hidden = !active && (!bar.hasAttribute('data-available') || !rest && !guide.running() &&
    !['停止', 'ガイド終了・実績を記録'].includes($('clock').textContent));
  pause.hidden = guide.running() !== 'tempo';
  const pauseLabel = guide.paused() ? '再開' : '一時停止';
  if (pause.textContent !== pauseLabel) pause.textContent = pauseLabel;
  $('guide-skip').hidden = !['preparation', 'announcement'].includes(guide.stage());
  const soundLabel = playing ? '音声オン' : '音声オフ';
  if (sound.textContent !== soundLabel) sound.textContent = soundLabel;
  const pressed = String(playing);
  if (sound.getAttribute('aria-pressed') !== pressed) sound.setAttribute('aria-pressed', pressed);
}
const conflictMessage = '別のタブで保存データが変更されました。上書きを防ぐため、ページを再読み込みしてください。';
let store;
let snapshot = { state: null };
let notice = '';
let tab = 'ホーム';
let lastScreen = 'ホーム';
let returnScreen;
let workoutReceipt;
let playedReceipt;
let unmountReceipt;
initPresentation(() => Boolean(snapshot.state?.session) || tab === '筋トレ' || tab === '種目解説' || voice.playing());
let operationsPanel;
let guildPanel;
let studioPanel;
let exercisePage;
let mountOfflineInfo;
let stale = false;
let actionPending = false;
let writes = Promise.resolve();
let contentLibrary = emptyLibrary();
let unmountContent;
let unmountStudio;
let unmountGuild;
let unmountOperations;
let questStudio;
let studioReady;
const workoutInputs = new Map();
const inputStorage = 'fitquest-preview:workout-inputs';
let inputSession;
let activeExercise;
let activeSession;

function markCurrentExercise() {
  const session = snapshot.state?.session;
  const key = session && (session.key ?? snapshot.state.history.length + ':' + session.program);
  if (key !== activeSession) {
    activeSession = key;
    activeExercise = undefined;
    try {
      const remembered = JSON.parse(sessionStorage.getItem('fitquest-preview:active-exercise'));
      if (key && remembered?.key === key) activeExercise = remembered.id;
    } catch {}
  }
  if (!session?.ids.includes(activeExercise)) activeExercise = session?.ids[0];
  for (const row of document.querySelectorAll('[data-workout-id]')) {
    row.toggleAttribute('data-current', Number(row.dataset.workoutId) === activeExercise);
  }
}

function selectWorkoutExercise(id) {
  if (guide.running() === 'tempo' || !snapshot.state?.session?.ids.includes(id)) return;
  activeExercise = id;
  try { sessionStorage.setItem('fitquest-preview:active-exercise', JSON.stringify({ key: activeSession, id })); } catch {}
  if (tab !== '筋トレ') { tab = '筋トレ'; show(true); }
  else markCurrentExercise();
  $('workout-sheet').close();
  updateGuideControls();
  if (compactWorkout.matches) {
    window.scrollTo(0, 0);
    $('exercise-' + id)?.querySelector('h3')?.focus({ preventScroll: true });
  } else $('exercise-' + id)?.scrollIntoView({ block: 'start' });
}

installWorkoutSwipe(() => activeExercise, (id, delta) => {
  const ids = snapshot.state?.session?.ids ?? [];
  selectWorkoutExercise(ids[ids.indexOf(id) + delta]);
}, () => guide.running() === 'tempo' || Boolean(document.querySelector('dialog[open]')));
compactWorkout.addEventListener('change', updateGuideControls);
function writeWorkoutInputs() {
  try {
    if (inputSession && workoutInputs.size) localStorage.setItem(inputStorage,
      JSON.stringify({ session: inputSession, inputs: Object.fromEntries(workoutInputs) }));
    else localStorage.removeItem(inputStorage);
  } catch {}
}
function syncWorkoutInputs(state) {
  const session = state?.session;
  const key = session && (session.key ?? state.history.length + ':' + session.program);
  if (key === inputSession) return;
  inputSession = key;
  workoutInputs.clear();
  try {
    if (!key) { localStorage.removeItem(inputStorage); return; }
    const saved = JSON.parse(localStorage.getItem(inputStorage) ?? '{}');
    if (saved.session !== key) return;
    for (const [id, value] of Object.entries(saved.inputs ?? {})) {
      if (/^[wr]\d{1,2}$/.test(id) && session.ids.includes(Number(id.slice(1))) &&
          typeof value === 'string' && value.length <= 80) workoutInputs.set(id, value);
    }
  } catch {}
}
document.addEventListener('input', event => {
  const field = event.target;
  if (field.matches('.workout-set input')) {
    workoutInputs.set(field.id, field.value);
    writeWorkoutInputs();
  }
});
const visual = window.visualViewport;
function adjustForKeyboard() {
  const target = document.activeElement;
  const editing = visual && visual.scale === 1 && innerHeight - visual.height > 100 &&
    target?.matches('#view input:not([type=file]), #view textarea, #workout-sheet input, #workout-sheet textarea');
  document.body.toggleAttribute('data-keyboard', Boolean(editing));
  if (visual && visual.scale === 1) {
    const style = document.documentElement.style;
    style.setProperty('--workout-visible-height', Math.round(visual.height) + 'px');
    style.setProperty('--workout-keyboard-offset', (editing ? Math.max(0, innerHeight - visual.height - visual.offsetTop) : 0) + 'px');
  }
  if (editing && target.getBoundingClientRect().bottom + 16 > visual.offsetTop + visual.height) {
    target.scrollIntoView({ block: 'center' });
  }
}
visual?.addEventListener('resize', adjustForKeyboard);
document.addEventListener('focusout', () => requestAnimationFrame(adjustForKeyboard));
const avatarStore = () => studioReady ??= openAvatarStore(window.indexedDB).catch(() => {
  studioReady = undefined;
  return null;
});
let viewRevision = 0;
let workoutHistoryLimit = 40;
async function loadPackage(file) {
  const response = await fetch(new URL('../content/' + file, import.meta.url));
  if (!response.ok) throw new Error('初期コンテンツを取得できません。');
  return parsePackage(await response.text());
}
const contentReady = Promise.all([loadPackage('demo-v04.json'), loadPackage('demo-v05.json'), loadPackage('demo-v06.json'), loadPackage('demo-v07.json'), loadPackage('demo-v08.json'), loadPackage('trainer-art.json'), loadPackage('trainer-expressions.json'), loadPackage('official-backgrounds.json'), loadPackage('official-cast.json'), loadPackage('official-relationships.json'), loadPackage('official-expeditions.json'), loadPackage('official-collection.json'), loadPackage('official-usability.json'), loadPackage('official-rc.json'), loadPackage('official-shots.json')])
  .then(async ([base, social, avatar, guild, operations, art, expressions, backgrounds, cast, relationships, expeditions, collection, usability, rc, shots]) => {
    const store = await openContentStore(window.indexedDB, planImport(emptyLibrary(), base).next);
    await store.seed(social);
    await store.seed(avatar);
    await store.seed(guild);
    await store.seed(operations);
    await store.seed(art, { checkpoint: false });
    await store.seed(expressions, { checkpoint: false });
    await store.seed(backgrounds, { checkpoint: false });
    await store.seed(cast, { checkpoint: false, replaceStock: [...base.entries, ...social.entries, ...guild.entries, ...art.entries] });
    await store.seed(relationships, { checkpoint: false });
    await store.seed(expeditions, { checkpoint: false });
    await store.seed(collection, { checkpoint: false, replaceStock: expeditions.entries });
    await store.seed(usability, { checkpoint: false, replaceStock: collection.entries });
    await store.seed(rc, { checkpoint: false, replaceStock: collection.entries });
    contentLibrary = await store.seed(shots, { checkpoint: false });
    return store;
  }).catch(() => null);
// A stalled optional content import must not block recording or finishing a workout.
async function waitForWorkoutContent() {
  let timeout;
  try {
    await Promise.race([contentReady, new Promise(resolve => { timeout = setTimeout(resolve, 2000); })]);
  } finally {
    clearTimeout(timeout);
  }
}

const startupIndex = Promise.resolve().then(() =>
  navigator.onLine && localStorage.getItem('fitquest-preview:content-auto-check') !== 'off' ? fetchIndex() : null
).catch(() => null);
contentReady.then(store => {
  if (store && tab === '筋トレ' && snapshot.state?.session?.encounter?.pending) show();
});

function rememberContext(draft, character, contexts) {
  writableSocial(draft).lastEvent = null;
  if (!character) return;
  const dialogue = selectSocialDialogue(contentLibrary.entries, draft, character, contexts);
  if (dialogue) {
    const context = contexts.find(value => (dialogue.data.contexts ?? ['rest']).includes(value));
    writableSocial(draft).lastEvent = { character, context, dialogue: dialogue.id };
  }
}

function projectedPlayer() {
  const current = snapshot.state ?? fresh();
  if (socialOf(current).migrated) return current;
  const projected = structuredClone(current);
  migrateSocial(projected, contentLibrary.entries);
  return projected;
}

let homeBestDay;
function show(preserveDetails = false) {
  unmountReceipt?.();
  unmountReceipt = undefined;
  unmountContent?.();
  unmountContent = undefined;
  unmountStudio?.();
  unmountStudio = undefined;
  unmountGuild?.();
  unmountGuild = undefined;
  unmountOperations?.();
  unmountOperations = undefined;
  const revision = ++viewRevision;
  guideView.beforeRender();
  render(snapshot.state, tab, notice, preserveDetails, contentLibrary.entries, workoutHistoryLimit, exercisePage?.id,
    returnScreen, workoutReceipt);
  markCurrentExercise();
  updateGuideControls();
  syncPresentation();
  if (tab === '筋トレ') {
    for (const id of snapshot.state?.session?.ids ?? []) {
      const pack = exerciseGuides[id]?.voice?.pack;
      if (pack) voice.preloadGuide(pack);
    }
  }
  const presentationSettings = $('game-presentation');
  if (presentationSettings) mountPresentation(presentationSettings);
  const receiptArt = $('receipt-art');
  if (receiptArt && workoutReceipt.actor) {
    const media = createMedia(contentLibrary);
    const state = snapshot.state;
    const line = media.resolve(workoutReceipt.dialogue);
    const style = line?.data ?? {};
    const art = media.character(receiptArt, workoutReceipt.actor, state, 'gymAfter',
      entry => publicContent(contentLibrary.entries, entry, state), [style.expression, style.pose, style.portrait], style);
    if (!art) receiptArt.remove();
    unmountReceipt = () => media.clear();
  }
  if (workoutReceipt && workoutReceipt !== playedReceipt && tab === 'コレクション') {
    playedReceipt = workoutReceipt;
    const receipt = document.querySelector('.workout-receipt');
    if (receipt) {
      receipt.querySelector('h2')?.focus({ preventScroll: true });
      receipt.scrollIntoView({ block: 'start' });
      if (!commerceOf(snapshot.state).settings.simple) sceneReveal(receipt, workoutReceipt.highlight);
    }
    playEffect(workoutReceipt.highlight === 'level' || workoutReceipt.highlight === 'best' ? 'level' : 'finish');
  }
  const voiceSettings = $('voice-settings');
  if (voiceSettings) voice.mount(voiceSettings);
  if ($('rest-enabled') && snapshot.state?.restTimer === undefined && compactWorkout.matches) $('rest-enabled').checked = true;
  const info = $('app-update-info');
  if (info) mountOfflineInfo?.($('app-update-panel'));
  syncWorkoutInputs(snapshot.state);
  if (tab === 'ホーム' && !commerceOf(snapshot.state ?? {}).settings.simple) {
    const stage = document.querySelector('.home-stage');
    if (stage && motionAllowed()) stage.animate?.([{ opacity: .92 }, { opacity: 1 }], { duration: 450 });
  }
  if (tab === '筋トレ') {
    for (const [id, value] of workoutInputs) {
      const field = $(id);
      if (field) field.value = value;
    }
  }
  adjustForKeyboard();
  const encounterArt = $('encounter-art');
  if (encounterArt) {
    const state = projectedPlayer();
    const media = createMedia(contentLibrary);
    const meeting = state.session.encounter;
    const line = media.resolve(meeting.dialogue);
    const context = line?.data.contexts?.[0] === 'gymBefore' ? dialogueArtContext('gymBefore') : 'encounter';
    media.character(encounterArt, meeting.character, state, context,
      entry => publicContent(contentLibrary.entries, entry, state),
      [line?.data.expression, line?.data.pose, line?.data.portrait], line?.data);
    unmountContent = () => media.clear();
  }
  const transferHost = $('transfer-host');
  const distributionHost = $('distribution-host');
  const onContent = library => { contentLibrary = library; };
  if (transferHost) mountTransfer(transferHost, () => snapshot, value => save(null, value),
    () => contentReady, avatarStore, onContent, () => { $('balance').textContent = snapshot.state.pt + ' PT'; });
  if (distributionHost && snapshot.state) contentReady.then(backend => {
    if (!backend || revision !== viewRevision) return;
    const live = Object.assign(() => revision === viewRevision, { index: startupIndex });
    mountDistribution(distributionHost, backend, projectedPlayer, onContent, live);
  });
  const studioHost = $('studio-host');
  if (studioHost && snapshot.state && !socialOf(snapshot.state).privacy) {
    const isLab = tab === 'アバター検証';
    const lab = isLab ? { player: { ...fresh(), pt: 10000 } } : null;
    Promise.all([contentReady, isLab ? makeLab(todayKey()) : avatarStore()]).then(([, repo]) => {
      if (revision !== viewRevision) return;
      if (!repo) {
        studioHost.textContent = '画像保存領域を開けません。筋トレとプレイヤー保存は引き続き使えます。';
        return;
      }
      const getPlayer = lab ? () => lab.player : projectedPlayer;
      const savePlayer = lab ? async change => change(lab.player) : async (change, detail) => {
        const saved = await save(draft => !socialOf(draft).privacy && change(draft), undefined, detail);
        if (saved) $('balance').textContent = snapshot.state.pt + ' PT';
        return saved;
      };
      unmountStudio = mountStudio(studioHost, repo, getPlayer, contentLibrary, savePlayer, lab, (updated, source) => {
        if (lab) return;
        questStudio = updated;
        void save(draft => sealQuests(contentLibrary.entries, draft, todayKey(), updated) || source === 'avatar',
          undefined, { source, reason: 'アバター更新' });
      }, studioPanel);
    });
  }
  const guildHost = $('guild-host');
  if (guildHost && snapshot.state) {
    const lab = tab === 'RPG検証';
    const test = lab ? { ...fresh(), pt: 100 } : null;
    contentReady.then(async backend => {
      if (revision !== viewRevision) return;
      if (!backend) { guildHost.textContent = '冒険用コンテンツを開けません。'; return; }
      try {
        contentLibrary = await backend.read();
        let studio;
        if (!lab) {
          const repo = await avatarStore();
          studio = await repo?.read().catch(() => undefined);
          questStudio = studio ?? questStudio;
          if (revision !== viewRevision) return;
          await save(draft => sealQuests(contentLibrary.entries, draft, todayKey(), studio));
        }
        if (revision !== viewRevision) return;
        const useSave = lab ? async change => change(test) : (change, detail) => save(change, undefined, detail);
        unmountGuild = mountGuild(guildHost, contentLibrary, lab ? () => test : projectedPlayer,
          async (change, detail) => {
            const saved = await useSave(change, detail);
            if (saved && !lab) $('balance').textContent = snapshot.state.pt + ' PT';
            return saved;
          }, studio, lab, tab === 'クエスト' ? 'クエスト' : guildPanel);
      } catch {
        if (revision === viewRevision) guildHost.textContent = '冒険者ギルドを読み込めません。';
      }
    });
  }
  const home = tab === 'ホーム' && snapshot.state && !socialOf(snapshot.state).privacy;
  const homeStudio = home ? avatarStore().then(repo => repo?.read()).then(studio => {
    if (studio && revision === viewRevision) mountHomePreview(document.querySelector('.hero'), studio, snapshot.state);
    return studio;
  }).catch(() => undefined) : undefined;
  const operationsHost = $('operations-host');
  const dashboardHost = $('operations-dashboard');
  if ((operationsHost || dashboardHost) && snapshot.state) {
    contentReady.then(async backend => {
      if (revision !== viewRevision) return;
      if (!backend) { if (operationsHost) operationsHost.textContent = '運営コンテンツを読み込めません。'; return; }
      if (operationsHost) contentLibrary = await backend.read();
      if (revision !== viewRevision) return;
      if (dashboardHost) dashboard(dashboardHost, contentLibrary.entries, projectedPlayer());
      if (operationsHost) {
        const lab = tab === '運営検証';
        const test = lab ? fresh() : null;
        unmountOperations = mountOperations(operationsHost, contentLibrary.entries,
          lab ? () => test : projectedPlayer, async (change, detail) => {
            if (lab) return change(test);
            const saved = await save(change, undefined, detail);
            if (saved) $('balance').textContent = snapshot.state.pt + ' PT';
            return saved;
          }, lab, operationsPanel);
        unmountOperations.start(contentLibrary);
      }
    }).catch(() => { if (operationsHost && revision === viewRevision) operationsHost.textContent = '運営コンテンツを読み込めません。'; });
  }
  const host = $('content-host');
  if (!host) return;
  contentReady.then(async store => {
    if (revision !== viewRevision) return;
    if (!store) {
      host.textContent = 'コンテンツ領域を開けません。';
      return;
    }
    try {
      if (!home) contentLibrary = await store.read();
      if (revision !== viewRevision) return;
      const player = projectedPlayer;
      const saveContent = async (change, detail) => {
        const saved = await save(draft => {
          if (socialOf(draft).privacy) return false;
          migrateSocial(draft, contentLibrary.entries);
          return change(draft);
        }, undefined, detail);
        if (saved && snapshot.state) $('balance').textContent = snapshot.state.pt + ' PT';
        return saved;
      };
      if (tab === 'コンテンツ管理') {
        unmountContent = mountManager(host, store, player, library => { contentLibrary = library; });
      } else if (tab === '交流' || tab === 'コレクション') {
        unmountContent = mountContentPlay(host, { ...contentLibrary, memoriesOnly: tab === 'コレクション' }, player, saveContent);
      } else if (tab === '冒険') {
        const event = socialOf(player()).lastEvent;
        const line = contentLibrary.entries.find(entry => entry.id === event?.dialogue && entry.enabled && !entry.deleted);
        if (line && event.context.startsWith('adventure')) host.textContent = line.data.text;
        host.hidden = !host.textContent;
      } else if (tab === 'ホーム' && snapshot.state) {
        const message = contentLibrary.entries.find(entry => entry.type === 'encouragement' &&
          presentation(entry, player()) === 'full' && playable(entry, player()));
        if (message) host.textContent = message.data.text;
        host.hidden = false;
        const socialCleanup = mountHomeSocial(host, contentLibrary, player, saveContent, () => show(true));
        unmountContent = socialCleanup;
        const studio = await homeStudio;
        if (revision !== viewRevision) return;
        if (studio) {
          questStudio = studio;
          const avatarCleanup = mountAvatarHome(document.querySelector('.hero'), studio, player(), contentLibrary, homeBestDay === gameDay());
          unmountContent = () => { socialCleanup(); avatarCleanup(); };
        }
      }
    } catch {
      if (revision === viewRevision) host.textContent = 'コンテンツを読み込めません。';
    }
  });
}

function notify(message) {
  notice = message;
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

function conflict() {
  stale = true;
  guide.stop();
  notify(conflictMessage);
}

function save(change, replacement, detail = {}) {
  const result = writes.then(async () => {
    if (stale || !store) return false;
    try {
      const result = await store.commit(snapshot, change ? draft => {
        const now = Date.now();
        migrateClock(draft, now);
        const before = draft.pt;
        const previousTransaction = commerceOf(draft).ledger.at(-1);
        const changed = change(draft, now);
        if (changed) {
          const recordedBalance = commerceOf(draft).ledger.at(-1) !== previousTransaction ? draft.pt : before;
          transact(draft, recordedBalance, detail.reason ?? 'プレイ報酬', detail.ref ?? '', now);
          sealQuests(contentLibrary.entries, draft, gameDay(now), questStudio, now);
          const rewardBalance = draft.pt;
          sealRewards(contentLibrary.entries, draft, detail.source, now, Math.random, questStudio);
          sealFestivals(contentLibrary.entries, draft, now, questStudio);
          transact(draft, rewardBalance, '共通報酬', detail.ref ?? '', now);
        }
        return changed;
      } : null, replacement);
      if (result.conflict) {
        conflict();
        return false;
      }
      snapshot = result.snapshot;
      return result.changed;
    } catch (error) {
      notify('保存できませんでした。' + error.message);
      return false;
    }
  });
  writes = result;
  return result;
}

function backup() {
  const state = snapshot.state;
  const data = state ? JSON.stringify(state, null, 2) : snapshot.raw;
  if (data == null) return;
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  link.href = url;
  link.download = state ? 'fitquest-preview-save.json' : 'fitquest-preview-recovery.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function askRemoval() {
  const dialog = $('remove-choice');
  if (typeof dialog.showModal !== 'function') {
    if (!confirm('記録済みの種目を外しますか？')) return Promise.resolve('cancel');
    return Promise.resolve(confirm('実績を保持しますか？ キャンセルを選ぶと実績が削除されます。') ? 'keep' : 'delete');
  }
  dialog.returnValue = 'cancel';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    dialog.showModal();
  });
}

async function update(action, id) {
  const state = snapshot.state;
  const value = key => $(key).value;
  switch (action) {
    case 'diagnostics': {
      const ua = navigator.userAgent;
      const browser = /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' :
        /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'その他';
      const platform = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iOS / iPadOS' :
        /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'macOS' : 'その他';
      jsonDownload('fitquest-preview-diagnostics.json', {
        version: $('app-release').textContent, environment: 'Preview', screen: lastScreen, browser, platform,
        viewport: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
        online: navigator.onLine, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
        offlineReady: Boolean(navigator.serviceWorker?.controller && $('offline-status').textContent.includes('準備済み')),
      });
      return;
    }
    case 'openGuildGear':
      guildPanel = '装備・持ち物';
      tab = '冒険';
      show();
      window.scrollTo(0, 0);
      return;
    case 'openOperations':
      operationsPanel = id;
      returnScreen = tab;
      lastScreen = tab;
      tab = '運営メニュー';
      show();
      window.scrollTo(0, 0);
      return;
    case 'openWardrobe':
      if (socialOf(state).privacy) return;
      studioPanel = id === 'background' ? '背景変更' : '着せ替え';
      returnScreen = tab;
      lastScreen = tab;
      tab = '身体とアバター';
      show();
      window.scrollTo(0, 0);
      return;
    case 'go':
      studioPanel = undefined;
      operationsPanel = undefined;
      guildPanel = undefined;
      if (tab === '種目解説') {
        if (guide.running() !== 'tempo') voice.stop();
        exercisePage = undefined;
      }
      if (['運営メニュー', '身体とアバター'].includes(id) && tab !== id) {
        returnScreen = tab === '種目解説' ? '筋トレ' : tab;
      } else if (id === '設定' && !['設定', 'RPG検証', '運営検証', 'アバター検証', 'コンテンツ管理', '身体とアバター'].includes(tab)) {
        returnScreen = tab === '種目解説' ? '筋トレ' : tab;
      } else if (tab !== id) returnScreen = undefined;
      if (tab !== '設定') lastScreen = tab;
      if (tab === id) return;
      if (guide.running() === 'tempo' && !['筋トレ', '本日の筋トレ', '種目解説'].includes(id)) guide.stop();
      else if (tab === '設定') voice.stop();
      if (id !== 'コレクション') workoutReceipt = undefined;
      tab = id;
      show();
      window.scrollTo(0, 0);
      return;
    case 'exerciseGuide': {
      if (!hasFormGuide(id) || tab !== '筋トレ') return;
      exercisePage = { id, scroll: window.scrollY,
        opened: [...$('view').querySelectorAll('details[open][data-detail]')].map(element => element.dataset.detail) };
      tab = '種目解説';
      show();
      $('form-heading').focus({ preventScroll: true });
      window.scrollTo(0, 0);
      return;
    }
    case 'backExercise': {
      if (!exercisePage) return;
      const { id, scroll, opened } = exercisePage;
      if (guide.running() !== 'tempo') voice.stop();
      exercisePage = undefined;
      tab = '筋トレ';
      show();
      for (const element of $('view').querySelectorAll('details[data-detail]')) element.open = opened.includes(element.dataset.detail);
      [...document.querySelectorAll('button[data-action="exerciseGuide"]')].find(button =>
        Number(button.dataset.id) === id && button.getClientRects().length)?.focus({ preventScroll: true });
      window.scrollTo(0, scroll);
      return;
    }
    case 'jumpExercise':
      selectWorkoutExercise(id);
      return;
    case 'workoutList':
      if (state?.session && guide.running() !== 'tempo') openWorkoutList(state, activeExercise);
      return;
    case 'workoutSheet':
      if (!state?.session?.ids.includes(id) || guide.running() === 'tempo') return;
      openWorkoutSheet({ state, id, memoFields: equipmentFields(id), preferences: voice.workoutSettings(),
        onSave: async settings => {
          if (!validTempo(settings.tempo) || !await save(draft => {
            if (!draft.session?.ids.includes(id)) return false;
            if (settings.memo !== (draft.memos[id] ?? '')) draft.memos[id] = settings.memo;
            if (settings.tempo.some((seconds, i) => seconds !== (draft.tempo[id] ?? catalog[id].tempo)[i])) draft.tempo[id] = settings.tempo;
            if (settings.weightStep !== (draft.weightSteps?.[id] ?? 2.5)) (draft.weightSteps ??= {})[id] = settings.weightStep;
            draft.restTimer = settings.restEnabled;
            setPlannedSets(draft, id, settings.planned);
            return true;
          })) return false;
          voice.setWorkoutSettings(settings);
          if (!settings.restEnabled && guide.running() === 'rest') guide.stop();
          $('workout-sheet').close();
          show(true);
          document.querySelector('.workout-exercise[data-current] .workout-heading-actions [data-action="workoutSheet"]')?.focus({ preventScroll: true });
          return true;
        } });
      return;
    case 'adjustRest':
      guide.adjustRest(id);
      return;
    case 'pauseGuide':
      guide.togglePause();
      updateGuideControls();
      return;
    case 'skipGuide':
      guide.skip();
      return;
    case 'toggleGuideSound':
      voice.toggle();
      if (guide.running() === 'tempo') guide.prepareVoice();
      updateGuideControls();
      return;
    case 'stopPreview':
      if (guide.running() !== 'tempo') voice.stop();
      return;
    case 'voiceSample': {
      const rate = Number(value('voice-rate'));
      if (!validRate(rate)) return notify('読み上げ速度を0.5〜2で入力してください。');
      if (voice.mode() === 'off') return notify('音声を選択してから試聴してください。');
      if (guide.running() === 'tempo') return notify('テンポガイドの停止後に試聴できます。');
      voice.play('trainer', 'sample', voiceLines.sample, rate);
      return;
    }
    case 'historyMore':
      workoutHistoryLimit += 40;
      show();
      return;
    case 'backup':
      backup();
      return;
    case 'rest':
      if (guide.running() === 'tempo' || !state ||
          !(state.restTimer ?? compactWorkout.matches)) return;
      void voice.unlock().catch(() => {});
      guide.rest(id || voice.workoutSettings().restSeconds, state.voiceRate);
      return;
    case 'tempo': {
      if (tab !== '筋トレ' || !state?.session?.ids.includes(id) || guide.running() === 'tempo') return;
      if (compactWorkout.matches && id !== activeExercise) return;
      const reps = Number(value('r' + id));
      if (!Number.isInteger(reps) || reps < 1 || reps > 100) return alert('ガイドの回数は1〜100回で入力してください。');
      const skip = voice.briefing() === 'never' || voice.briefing() === 'first' && state.session.sets.some(set => set.i === id);
      const approved = exerciseGuides[id]?.voice;
      const fallback = approved ? undefined : formGuides[id];
      guideView.configure({ name: catalog[id].name, weight: value('w' + id), reps,
        set: state.session.sets.filter(set => set.i === id).length + 1,
        planned: state.session.planned?.[id] ?? catalog[id].plannedSets });
      void voice.unlock().catch(() => {});
      guide.tempo(id, reps, state.tempo[id] ?? catalog[id].tempo, state.voiceRate,
        approved?.preparation ?? fallback.preparation, skip,
        approved ? approved.preparation.split('\n')[0] : fallback.cue, approved, voice.workoutSettings().preparationSeconds);
      return;
    }
    case 'startWith':
    case 'start': {
      const single = action === 'startWith';
      const program = single ? Object.keys(programs).find(name =>
        programs[name].includes(id) || supplementalPrograms[name].includes(id)) : id;
      if (!program) return;
      await waitForWorkoutContent();
      if (await save((draft, now) => {
        if (!startWorkout(draft, program, crypto.randomUUID())) return false;
        draft.session.startedAt = now;
        if (single) draft.session.ids = [id, ...draft.session.ids.filter(item => item !== id)];
        chooseEncounter(contentLibrary.entries, draft);
        return true;
      })) guide.stop();
      break;
    }
    case 'continueWorkout':
      if (!await save(draft => {
        if (!draft.session?.encounter?.pending) return false;
        draft.session.encounter.pending = false;
        return true;
      })) return;
      break;
    case 'privacy':
      if (!await save(draft => {
        const social = writableSocial(draft);
        social.privacy = !social.privacy;
        if (social.privacy && draft.session?.encounter) draft.session.encounter.pending = false;
        return true;
      })) return;
      guide.stop();
      break;
    case 'record': {
      if (guide.running() === 'tempo' || compactWorkout.matches && guide.running() === 'rest') return;
      const weight = value('w' + id);
      const reps = value('r' + id);
      const autoRest = compactWorkout.matches && state.restTimer !== false &&
        state.session.sets.filter(set => set.i === id).length + 1 < (state.session.planned?.[id] ?? catalog[id].plannedSets);
      if (autoRest) void voice.unlock().catch(() => {});
      const recorded = await save(draft => {
        if (recordSet(draft, id, weight, reps)) return true;
        alert('重量と回数を確認してください。0 kgの場合は0を入力してください。');
        return false;
      });
      if (!recorded) return;
      workoutInputs.delete('w' + id);
      workoutInputs.delete('r' + id);
      writeWorkoutInputs();
      if (guide.running() || $('clock').textContent.startsWith('ガイド終了')) guide.stop();
      if (autoRest) {
        guide.rest(voice.workoutSettings().restSeconds, snapshot.state.voiceRate);
      }
      break;
    }
    case 'editSet': {
      const weight = value('edit-w-' + id);
      const reps = value('edit-r-' + id);
      if (!await save(draft => changeRecordedSet(draft, id, weight, reps))) {
        if (!stale) notify('重量と回数を確認してください。');
        return;
      }
      break;
    }
    case 'deleteSet':
      if (!confirm('この記録済みセットを削除しますか？') || !await save(draft => changeRecordedSet(draft, id))) return;
      break;
    case 'weightUp':
    case 'weightDown':
    case 'repsUp':
    case 'repsDown': {
      const weight = action.startsWith('weight');
      const input = $((weight ? 'w' : 'r') + id);
      const step = weight ? state.weightSteps?.[id] ?? 2.5 : 1;
      const direction = action.endsWith('Up') ? 1 : -1;
      input.value = Math.max(weight ? 0 : 1, Math.round(((Number(input.value) || 0) + direction * step) * 1000000) / 1000000);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    case 'saveWeightStep': {
      const step = Number(value('weight-step-' + id));
      if (!Number.isFinite(step) || step < 0.01 || step > 100) return notify('増減幅は0.01〜100 kgで設定してください。');
      if (!await save(draft => { (draft.weightSteps ??= {})[id] = step; return true; })) return;
      break;
    }
    case 'remove': {
      let choice = 'keep';
      if (state.session.sets.some(set => set.i === id)) choice = await askRemoval();
      if (choice === 'cancel') return;
      if (!await save(draft => removeExercise(draft, id, choice === 'keep'))) return;
      workoutInputs.delete('w' + id);
      workoutInputs.delete('r' + id);
      writeWorkoutInputs();
      break;
    }
    case 'add': {
      const exercise = Number(value('add'));
      if (!await save(draft => addExercise(draft, exercise))) return;
      break;
    }
    case 'finish': {
      await waitForWorkoutContent();
      if (!state.session.sets.length) return alert('セットを記録してください。');
      const note = value('daily');
      if (!await save((draft, now) => {
        draft.session.note = note;
        const session = draft.session;
        const character = session.encounter?.character;
        const rules = rulesFor(contentLibrary.entries);
        const rpg = writableRpg(draft, rules);
        const date = gameDay(now);
        const budget = workoutBudget(contentLibrary.entries, draft, now);
        if (!finishWorkout(draft, date.split('-').map(Number).join('/'), Math.random, date)) return false;
        draft.pt += (budget.available ? budget.pt : 0) - 100;
        if (!budget.available) draft.rewards.pop();
        recordRpgWorkout(rpg, session, rules, date);
        const plan = Object.fromEntries(session.ids.map(id => [id, session.planned?.[id] ?? catalog[id].plannedSets]));
        Object.assign(draft.history.at(-1), { id: crypto.randomUUID(), rpgDate: date, finishedAt: now, plan });
        if (character) {
          improveRelationship(contentLibrary.entries, draft, character, 'train');
          const gained = improveRelationship(contentLibrary.entries, draft, character, 'finish');
          discoverCharacterContent(contentLibrary.entries, draft, character);
          rememberContext(draft, character, ['best', 'streak', 'muscle', ...gained, 'gymAfter']);
        }
        return true;
      }, undefined, { reason: '筋トレ完了', source: 'workout' })) return;
      const after = snapshot.state;
      const row = after.history.at(-1);
      const beforeXp = state.avatarGrowth?.xp ?? state.xp;
      const gains = Object.fromEntries(Object.entries(after.avatarGrowth?.xp ?? after.xp).map(([part, xp]) =>
        [part, xp - beforeXp[part]]).filter(([, gain]) => gain > 0));
      const gainedIds = (next, prev) => Object.keys(next ?? {}).filter(id => !Object.hasOwn(prev ?? {}, id));
      const previousStats = statsFor(contentLibrary.entries, state, row.rpgDate).base;
      const nextStats = statsFor(contentLibrary.entries, after, row.rpgDate).base;
      const rpgGains = Object.fromEntries(Object.entries(nextStats).map(([stat, value]) =>
        [stat, value - previousStats[stat]]).filter(([, gain]) => gain > 0));
      const bestExercises = [...new Set(row.details.map(set => set.i))].filter(exercise => meets({ op: 'best', exercise }, after));
      const thresholds = questStudio?.thresholds ?? undefined;
      const leveled = Object.keys(gains).some(part =>
        growthProgress(beforeXp[part], thresholds).level < growthProgress(beforeXp[part] + gains[part], thresholds).level);
      const unlocked = progressOf(after).unlocked.filter(id => !progressOf(state).unlocked.includes(id));
      workoutReceipt = {
        highlight: leveled ? 'level' : bestExercises.length ? 'best' : 'quiet',
        bestExercises, rpgGains, unlocked, thresholds,
        actor: after.social?.lastEvent?.character ?? state.session.encounter?.character,
        exercises: new Set(row.details.map(set => set.i)).size,
        sets: row.sets,
        minutes: state.session.startedAt ? Math.floor(Math.max(0, row.finishedAt - state.session.startedAt) / 60000) : null,
        pt: after.pt - state.pt,
        experience: Object.values(gains).reduce((sum, gain) => sum + gain, 0),
        gains,
        best: bestExercises.length > 0,
        quests: gainedIds(after.rpg?.quests, state.rpg?.quests).map(id => after.rpg.quests[id].id),
        prizes: gainedIds(after.commerce?.acquired, state.commerce?.acquired),
        dialogue: after.social?.lastEvent?.dialogue !== state.social?.lastEvent?.dialogue ? after.social?.lastEvent?.dialogue : undefined,
      };
      if (workoutReceipt.best) {
        homeBestDay = row.rpgDate;
        notify('自己ベストを更新しました。今日の記録を保存しました。');
      }
      guide.stop();
      tab = 'コレクション';
      break;
    }
    case 'memo': {
      const memo = value('m' + id);
      if (!await save(draft => { draft.memos[id] = memo; return true; })) return;
      break;
    }
    case 'recommendTempo':
    case 'saveTempo': {
      const tempo = action === 'recommendTempo' ? catalog[id].recommendedTempo :
        phases.map((_, phase) => {
          const input = value(`tempo-${id}-${phase}`);
          return input === '' ? NaN : Number(input);
        });
      if (!validTempo(tempo)) return alert('動作と戻しは0.5〜30秒、保持は0秒または0.5〜30秒で入力してください。');
      if (!await save(draft => { draft.tempo[id] = tempo; return true; })) return;
      break;
    }
    case 'savePlan': {
      const planned = Number(value('planned-' + id));
      if (!Number.isInteger(planned) || planned < 1 || planned > 30) return alert('予定セット数は1〜30の整数を指定してください。');
      if (!await save(draft => setPlannedSets(draft, id, planned))) return;
      break;
    }
    case 'voiceRate': {
      const rate = Number(value('voice-rate'));
      if (!validRate(rate)) return alert('読み上げ速度を0.5〜2で入力してください。');
      if (!await save(draft => { draft.voiceRate = rate; return true; })) return;
      break;
    }
    case 'measure': {
      const kg = Number(value('kg'));
      const fat = Number(value('fat'));
      if (!Number.isFinite(kg) || kg <= 0 || !Number.isFinite(fat) || fat <= 0 || fat >= 100) {
        return alert('体重と体脂肪率を確認してください。');
      }
      if (!await save(draft => { draft.body.push({ date: today(), kg, fat }); return true; })) return;
      break;
    }
    case 'mult': {
      const multiplier = Number(value('mult'));
      if (!Number.isFinite(multiplier) || multiplier < 0.1 || multiplier > 3) {
        return alert('成長倍率を0.1〜3で入力してください。');
      }
      if (!await save(draft => { draft.mult = multiplier; return true; })) return;
      break;
    }
    case 'mode':
      if (!await save(draft => { draft.mode = draft.mode === 'game' ? 'real' : 'game'; return true; })) return;
      break;
    case 'openReward':
      if (!await save(draft => openReward(draft, id), undefined, { reason: '旧版宝箱開封', ref: String(id) })) return;
      break;
    case 'buy':
      if (state.pt < outfits[id].cost) return alert('ポイント不足');
      if (!await save(draft => buyOutfit(draft, id), undefined, { reason: '旧版ショップ購入', ref: String(id) })) return;
      break;
    case 'adventureBefore': {
      await contentReady;
      if (await save(draft => {
        const partner = progressOf(draft).partner;
        if (socialOf(draft).privacy || !partner) return false;
        const line = selectSocialDialogue(contentLibrary.entries, draft, partner, ['adventureBefore']);
        if (!line) return false;
        writableSocial(draft).lastEvent = { character: partner, context: 'adventureBefore', dialogue: line.id };
        return true;
      })) show();
      return;
    }
    case 'adventure': {
      const reason = adventureBlock(state);
      if (reason) return alert(reason);
      await contentReady;
      if (!await save(draft => {
        const rules = rulesFor(contentLibrary.entries);
        writableRpg(draft, rules);
        if (!adventure(draft)) return false;
        const partner = progressOf(draft).partner;
        if (!socialOf(draft).privacy && partner) {
          const role = characterRules(contentLibrary.entries, partner);
          const gains = role?.gains?.adventure;
          if (gains) creditCompanion(draft, partner, todayKey(), rules.maxBond, gains.affinity, gains.xp, role.bondStep);
          rememberContext(draft, partner, ['adventureAfter']);
        }
        return true;
      })) return;
      break;
    }
    case 'reset':
      if (!confirm('現在の試作品データを初期化しますか？')) return;
      if (!await save(null, fresh())) return;
      guide.stop();
      tab = 'ホーム';
      break;
    default:
      return;
  }
  show(true);
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, id } = button.dataset;
  if (action === 'stop') {
    guide.stop('停止');
    return;
  }
  if (['pauseGuide', 'skipGuide', 'toggleGuideSound'].includes(action)) {
    await update(action);
    return;
  }
  if (actionPending) return;
  actionPending = true;
  const anchor = action === 'record' ? button.closest('.workout-exercise') : null;
  const anchorTop = anchor?.getBoundingClientRect().top;
  try {
    const name = ['go', 'start', 'openOperations'].includes(action) ? id : Number(id);
    await update(action, name);
    if (anchor && !anchor.isConnected) {
      const next = $(anchor.id);
      if (next) window.scrollBy(0, next.getBoundingClientRect().top - anchorTop);
    }
  } finally {
    actionPending = false;
  }
});

document.addEventListener('change', async event => {
  const input = event.target;
  if (input.id === 'rest-enabled') {
    const enabled = input.checked;
    if (await save(draft => { draft.restTimer = enabled; return true; })) {
      if (!enabled && guide.running() === 'rest') guide.stop();
    } else input.checked = !enabled;
    updateGuideControls();
    return;
  }
  if (input.id === 'daily') {
    const note = input.value;
    await save(draft => {
      if (!draft.session || draft.session.note === note) return false;
      draft.session.note = note;
      return true;
    });
  }

  if (input.id !== 'restore' || !input.files[0] || actionPending) return;
  actionPending = true;
  try {
    if (snapshot.state?.session) {
      notify('トレーニングを終了してからバックアップを復元してください。記録済みのセットは保存されています。');
      return;
    }
    let incoming;
    try {
      const file = input.files[0];
      if (file.size > MAX_TRANSFER_BYTES) throw new Error('ファイル容量の上限を超えています。');
      incoming = decode(await file.text());
    } catch {
      alert('有効なFIT QUESTのJSONバックアップ（170 MiB以下）を選択してください。');
      return;
    }
    if (!confirm('バックアップでテスト環境のデータを置き換えますか？')) return;
    if (snapshot.state && socialOf(snapshot.state).privacy) writableSocial(incoming).privacy = true;
    if (await save(null, incoming)) {
      guide.stop();
      notify('バックアップを復元しました。');
      show();
    }
  } finally {
    input.value = '';
    actionPending = false;
  }
});

window.addEventListener('storage', event => {
  if (event.storageArea !== window.localStorage) return;
  if (event.key !== null && event.key !== SAVE_KEY) return;
  conflict();
  if (event.key === SAVE_KEY && event.newValue && snapshot.state && !socialOf(snapshot.state).privacy) {
    try {
      const changed = decode(event.newValue, false);
      if (socialOf(changed).privacy) {
        // 別タブで明示されたプライバシー設定を表示に直ちに反映する。
        snapshot.state = changed;
        show();
      }
    } catch {
      // 競合表示を維持し、読めない保存はそのままにする。
    }
  }
});

try {
  store = createStore(window.localStorage, navigator.locks, saveCheckpoint, () => localStorage.getItem(deviceLabelKey)?.slice(0, 40) ?? '');
  snapshot = store.read();
  if (snapshot.error) {
    tab = '設定';
    notice = '保存データを読み込めません。元のデータは保持されています。出力または有効なバックアップの復元ができます。';
  } else if (!navigator.locks) {
    notice = '安全な保存にはWeb Locks対応ブラウザが必要です。既存データはバックアップ出力できます。';
  }
} catch (error) {
  tab = '設定';
  notice = 'ブラウザの保存領域を開けません。' + error.message;
}
installFormZoom();
mountOfflineInfo = registerOffline($('offline-status'), () => snapshot.state);
show();
