import { recordedWorkoutDay } from './conditions.mjs';
import { commerceOf } from './commerce-state.mjs';
import { gameDay } from './game-clock.mjs';
import { homeEffects, motionAllowed, playEffect } from './experience.mjs';

const lines = {
  arrival: ['おかえり。今日もここから始めよう。'],
  ready: ['準備ができたら、今日の一歩を踏み出そう。', '今日はどこから始めようか。'],
  workout: ['今日のトレーニング、積み重ねたね。', '今日の記録を残せた。ひと息つこう。'],
  best: ['自己ベストを更新したね。今日の積み重ねが形になった。'],
  adventure: ['冒険から戻ったね。ひと息ついていこう。'],
  outfit: ['着替えたよ。気分も変わるね。'],
  reward: ['受け取った報酬は、コレクションで見返せるよ。'],
  season: ['季節の催しものぞいてみようか。'],
  idle: ['ここで、ひと息。'],
};
let previous;
let lastLine;

export function mountProtagonist({ figure, caption, menu, turn, showReaction, clearReaction, state, outfit, best, festival }) {
  const controls = new AbortController();
  const options = { signal: controls.signal };
  const trigger = figure.querySelector('button');
  const stage = figure.closest('.home-stage');
  const settings = homeEffects();
  const motion = () => motionAllowed() && !commerceOf(state).settings.simple;
  const day = gameDay();
  const today = state.history.some(result => recordedWorkoutDay(result) === day);
  const lastTrip = state.rpg?.history?.at(-1);
  const recent = time => Number.isFinite(time) && gameDay(time) === day;
  const reward = Object.values(state.commerce?.acquired ?? {}).some(item => recent(item.at)) ||
    state.commerce?.chests?.some(box => recent(box.opened));
  const event = previous && previous.outfit !== outfit ? 'outfit' : best && today ? 'best' : today ? 'workout' :
    recent(lastTrip?.finishedAt) ? 'adventure' : reward ? 'reward' : festival ? 'season' : 'ready';
  previous = { outfit };

  const say = context => {
    if (!settings.dialogue) return;
    const choices = context === 'ready' ? lines.ready : [...lines[context], ...lines.ready];
    const available = choices.filter(line => line !== lastLine);
    lastLine = available[Math.floor(Math.random() * available.length)] ?? choices[0];
    caption.textContent = lastLine;
  };
  if (settings.dialogue) caption.textContent = lines.arrival[0];
  let lastTap = -Infinity;
  let idle, press, point, suppressedUntil = 0, animation;
  const clearIdle = () => { clearTimeout(idle); delete stage.dataset.idle; };
  const scheduleIdle = () => {
    clearIdle();
    if (!settings.idle || document.hidden || !motion()) return;
    idle = setTimeout(() => {
      if (!figure.isConnected || document.hidden || !motionAllowed()) return;
      stage.dataset.idle = '';
      say('idle');
      idle = setTimeout(clearIdle, 3200);
    }, 18000);
  };
  const touch = () => {
    const now = performance.now();
    if (now - lastTap < 650 || now < suppressedUntil || !settings.reactions) return;
    lastTap = now;
    say(event);
    showReaction(motion());
    scheduleIdle();
    if (motion()) {
      animation?.cancel();
      animation = figure.querySelector('img')?.animate?.([{ opacity: .78 }, { opacity: 1 }], { duration: 250 });
    }
    playEffect('bond');
  };
  const cancelPress = () => { clearTimeout(press); point = undefined; };
  trigger.addEventListener('click', touch, options);
  trigger.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    turn(event.key === 'ArrowRight' ? 1 : -1);
    scheduleIdle();
  }, options);
  trigger.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    point = { x: event.clientX, y: event.clientY, id: event.pointerId };
    press = setTimeout(() => {
      suppressedUntil = performance.now() + 700;
      menu();
      cancelPress();
    }, 550);
  }, options);
  trigger.addEventListener('pointermove', event => {
    if (point && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 12) clearTimeout(press);
  }, options);
  trigger.addEventListener('pointerup', event => {
    if (!point || event.pointerId !== point.id) return;
    const delta = event.clientX - point.x;
    const vertical = event.clientY - point.y;
    cancelPress();
    if (Math.abs(delta) >= 35 && Math.abs(delta) > 1.4 * Math.abs(vertical)) {
      suppressedUntil = performance.now() + 400;
      turn(delta < 0 ? 1 : -1);
      scheduleIdle();
    }
  }, options);
  trigger.addEventListener('pointercancel', cancelPress, options);
  trigger.addEventListener('pointerleave', cancelPress, options);
  trigger.addEventListener('contextmenu', event => { if (point) event.preventDefault(); }, options);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelPress(); animation?.cancel(); clearReaction(); clearIdle(); }
    else scheduleIdle();
  }, options);
  scheduleIdle();
  return () => { controls.abort(); cancelPress(); animation?.cancel(); clearReaction(); clearIdle(); };
}
