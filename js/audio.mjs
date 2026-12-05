import { phases } from './catalog.mjs';
import { voiceLines } from './voice-lines.mjs';

const cues = ['move', 'hold', 'return', 'ready'];

export function createGuide(display, voice) {
  const idle = 'ガイド・休憩タイマー';
  let countdown;
  let preparationTimeout;
  let preparation;
  let running;

  function speak(key, rate) {
    if (Object.hasOwn(voiceLines, key)) voice.play('trainer', key, voiceLines[key], rate);
  }

  function stop(message = idle) {
    preparation = null;
    clearTimeout(preparationTimeout);
    clearInterval(countdown);
    running = null;
    voice.stop();
    display(message);
  }

  function rest(seconds, rate) {
    stop();
    running = 'rest';
    const deadline = Date.now() + seconds * 1000;
    function tick() {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (remaining) {
        display('休憩 ' + remaining + '秒');
        return;
      }
      clearInterval(countdown);
      running = null;
      display('休憩終了');
      speak('rest', rate);
    }
    countdown = setInterval(tick, 250);
    tick();
  }

  function form(id, text, rate) {
    if (running === 'tempo') return false;
    if (running !== 'rest') display(text);
    voice.play('exercise-' + id, 'cue', text, rate);
    return true;
  }

  function tempo(id, reps, durations, rate, tip) {
    stop();
    running = 'tempo';
    display(tip);

    function beginCountdown() {
      if (preparation !== beginCountdown) return;
      preparation = null;
      clearTimeout(preparationTimeout);
      const deadline = performance.now() + 3000;
      let previousSecond;
      function tick() {
        const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
        if (!seconds) {
          clearInterval(countdown);
          exercise(reps, durations, rate);
        } else if (seconds !== previousSecond) {
          previousSecond = seconds;
          display('開始まで ' + seconds + ' 秒');
          speak(seconds, rate);
        }
      }
      countdown = setInterval(tick, 40);
      tick();
    }

    preparation = beginCountdown;
    // 音声が利用できない場合も、コツを読んで姿勢を整える時間を確保する。
    preparationTimeout = setTimeout(beginCountdown, Math.max(4000, tip.length * 250 / rate));
    voice.play('exercise-' + id, 'cue', tip, rate, voice.mode() === 'off' ? undefined : beginCountdown);
  }

  function exercise(reps, durations, rate) {
    const milliseconds = durations.map(seconds => Math.round(seconds * 1000));
    let total = 0;
    const ends = milliseconds.map(duration => (total += duration));
    const started = performance.now();
    let previousStep = -1;
    let previousSecond;

    function tick() {
      const elapsed = performance.now() - started;
      const rep = Math.floor(elapsed / total);
      if (rep >= reps) {
        clearInterval(countdown);
        running = null;
        display('ガイド終了・実績を記録');
        speak('finish', rate);
        return;
      }

      const offset = elapsed - rep * total;
      const phase = ends.findIndex(end => offset < end);
      const remaining = ends[phase] - offset;
      const seconds = Math.ceil(remaining / 1000);
      const step = rep * phases.length + phase;
      if (step !== previousStep) {
        speak(step === 0 ? 'start' : cues[phase], rate);
      } else if (seconds !== previousSecond) {
        speak(String(seconds), rate);
      }
      previousStep = step;
      previousSecond = seconds;
      display(`${rep + 1} / ${reps} レップ · ${phases[phase]} · 残り ${seconds} 秒`, {
        elapsed: milliseconds[phase] - remaining, duration: milliseconds[phase],
      });
    }
    countdown = setInterval(tick, 40);
    tick();
  }

  return { stop, rest, form, tempo, running: () => running };
}
