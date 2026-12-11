import { progressOf, recordedWorkoutDay } from './conditions.mjs';
import { chooseDialogue } from './content-game.mjs';
import { gameDay } from './game-clock.mjs';
import { socialOf } from './social-state.mjs';

const key = 'fitquest-preview:presentation';
const defaults = { effects: 0, music: 0, motion: 'auto', battle: 'normal', reactions: true, idle: true, dialogue: true };
const levels = new Set([0, 25, 50, 75, 100]);
const options = { motion: ['auto', 'still'], battle: ['normal', 'fast', 'instant'] };
const scores = {
  tap: [392], travel: [294, 392], finish: [330, 440, 523], level: [392, 523, 659, 784],
  bond: [440, 554, 659], outfit: [392, 587], chest: [294, 440, 587], reward: [523, 659, 784],
  encounter: [247, 294], skill: [330, 494], victory: [330, 392, 523, 659], quest: [392, 494, 587],
};
let settings;
try { settings = JSON.parse(localStorage.getItem(key)); } catch {}
settings = {
  effects: levels.has(settings?.effects) ? settings.effects : defaults.effects,
  music: levels.has(settings?.music) ? settings.music : defaults.music,
  motion: options.motion.includes(settings?.motion) ? settings.motion : defaults.motion,
  battle: options.battle.includes(settings?.battle) ? settings.battle : defaults.battle,
  reactions: settings?.reactions !== false, idle: settings?.idle !== false, dialogue: settings?.dialogue !== false,
};

let context;
let musicTimer;
let musicStep = 0;
let sceneMusic = false;
let suppressed = () => false;
const sounding = new Set();

function unlocked() {
  if (!settings.effects && !settings.music) return;
  const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  try {
    if (Audio) {
      context ??= new Audio();
      if (context.state === 'suspended') context.resume().catch(() => {});
    }
  } catch {}
}

function tone(frequency, start, length, volume) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + .025);
  gain.gain.exponentialRampToValueAtTime(.001, start + length);
  oscillator.connect(gain);
  gain.connect(context.destination);
  sounding.add(oscillator);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
    sounding.delete(oscillator);
  };
  oscillator.start(start);
  oscillator.stop(start + length + .02);
}

function stopSound() {
  clearInterval(musicTimer);
  musicTimer = undefined;
  for (const oscillator of sounding) {
    try { oscillator.stop(); } catch {}
  }
}

export function playEffect(name) {
  if (!settings.effects || context?.state !== 'running' || suppressed() || document.hidden) return;
  for (const [index, note] of (scores[name] ?? []).entries()) {
    tone(note, context.currentTime + .01 + index * .075, name === 'tap' ? .06 : .18, settings.effects * .00055);
  }
}

export function syncPresentation() {
  document.documentElement.dataset.gameMotion = settings.motion;
  if (document.hidden || suppressed()) {
    stopSound();
    return;
  }
  if (sceneMusic || !settings.music || context?.state !== 'running') return;
  if (musicTimer) return;
  const chords = [[130.81, 196, 261.63], [110, 164.81, 261.63], [87.31, 130.81, 220], [98, 146.83, 246.94]];
  const measure = () => {
    if (document.hidden || suppressed() || context.state !== 'running') return stopSound();
    for (const [i, note] of chords[musicStep++ % chords.length].entries()) {
      tone(note, context.currentTime + .03 + i * .42, 1.15, settings.music * .0002);
    }
  };
  musicTimer = setInterval(measure, 2400);
  measure();
}

export function initPresentation(quiet) {
  suppressed = quiet;
  document.addEventListener('visibilitychange', syncPresentation);
  document.addEventListener('click', event => {
    if (event.target.closest('[data-action=voiceSample]')) { stopSound(); return; }
    if (!event.isTrusted || suppressed()) return;
    unlocked();
    if (context?.state !== 'running' && context) context.resume().then(syncPresentation, () => {});
    else syncPresentation();
    if (event.target.closest('button:not([disabled])')) {
      playEffect(event.target.closest('nav') ? 'travel' : 'tap');
    }
  }, true);
  syncPresentation();
}

export function mountPresentation(host) {
  for (const field of host.querySelectorAll('select, input[type=checkbox]')) {
    const name = field.name;
    if (field.type === 'checkbox') field.checked = settings[name];
    else field.value = String(settings[name]);
    field.onchange = event => {
      settings[name] = field.type === 'checkbox' ? field.checked :
        name === 'effects' || name === 'music' ? Number(event.target.value) : event.target.value;
      try { localStorage.setItem(key, JSON.stringify(settings)); } catch {}
      stopSound();
      if (!suppressed()) unlocked();
      if (context) context.resume().then(() => {
        syncPresentation();
        if (name === 'effects') playEffect('tap');
      }, () => {});
      syncPresentation();
    };
  }
}

export const gameVolume = kind => settings[kind] / 100;
export const homeEffects = () => ({ reactions: settings.reactions, idle: settings.idle, dialogue: settings.dialogue });

export function useSceneMusic(active) {
  if (sceneMusic === active) return;
  sceneMusic = active;
  if (active) stopSound();
  else syncPresentation();
}

export function motionAllowed() {
  return settings.motion !== 'still' && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches && !document.hidden;
}

export function battlePace() {
  return motionAllowed() ? settings.battle : 'instant';
}

export function sceneReveal(stage, kind, skipLabel = '演出をスキップ', pace = 'normal') {
  if (!stage.animate || !motionAllowed() || pace === 'instant') return;
  const frames = kind === 'quiet' ? [{ opacity: .84, translate: '0 3px' }, { opacity: 1, translate: '0 0' }] :
    [{ opacity: .72, translate: '0 8px' }, { opacity: 1, translate: '0 0' }];
  const duration = pace === 'fast' ? 240 : 550;
  const animation = stage.animate(frames, { duration, easing: 'ease-out' });
  const meters = [...stage.querySelectorAll('[data-exp-fill]')].map(fill =>
    fill.animate([{ scale: fill.dataset.expFill + ' 1' }, { scale: '1 1' }], { duration, easing: 'ease-out' }));
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'presentation-skip';
  skip.textContent = skipLabel;
  skip.onclick = () => { animation.finish(); meters.forEach(meter => meter.finish()); };
  stage.append(skip);
  const clear = () => skip.remove();
  animation.finished.then(clear, clear);
}

export function chooseReaction(entries, state, character, seen, date = gameDay()) {
  if (socialOf(state).privacy || !socialOf(state).people[character]?.met) return undefined;
  const person = socialOf(state).people[character];
  const recent = timestamp => Number.isFinite(timestamp) && date >= gameDay(timestamp) &&
    Date.parse(date) - Date.parse(gameDay(timestamp)) <= 172800000;
  const talkedToday = person.lastTalkDay === date;
  const trained = state.history.some(row => recordedWorkoutDay(row) === date);
  const adventure = state.rpg?.history?.at(-1);
  const partner = progressOf(state).partner === character;
  const contexts = [
    ...(adventure?.companion === character && recent(adventure.finishedAt) ? [adventure.won ? 'expeditionWin' : 'expeditionReturn'] : []),
    ...(trained ? ['gymAfter'] : []),
    ...(partner ? ['partner'] : []),
    ...(person.affinity >= 1 ? ['outfit'] : []),
    'seasonal', ...(talkedToday ? ['reunion'] : []), 'rest',
  ];
  return chooseDialogue(entries.filter(item => !seen.has(item.id) && (item.type !== 'dialogue' || !item.once)), state, Math.random, character, contexts);
}
