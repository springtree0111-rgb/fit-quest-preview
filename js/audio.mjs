import { phases } from './catalog.mjs';

const cues = ['押して', 'キープ', '戻して', '準備'];

export function createGuide(display) {
  const speech = window.speechSynthesis;
  const idle = 'ガイド・休憩タイマー';
  let countdown;
  let preparationTimeout;
  let preparation;

  function speak(text, rate, onEnd) {
    if (!speech || !window.SpeechSynthesisUtterance) return;
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;
    if (onEnd) utterance.addEventListener('end', onEnd, { once: true });
    speech.speak(utterance);
  }

  function stop(message = idle) {
    preparation = null;
    clearTimeout(preparationTimeout);
    clearInterval(countdown);
    speech?.cancel();
    display(message);
  }

  function rest(seconds, rate) {
    stop();
    const deadline = Date.now() + seconds * 1000;
    function tick() {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (remaining) {
        display('休憩 ' + remaining + '秒');
        return;
      }
      clearInterval(countdown);
      display('休憩終了');
      speak('休憩終了', rate);
    }
    countdown = setInterval(tick, 250);
    tick();
  }

  function form(text, rate) {
    stop();
    display(text);
    speak(text, rate);
  }

  function tempo(reps, durations, rate, tip) {
    stop();
    const introduction = tip + ' これを意識してください。それでは始めます。';
    display(introduction);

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
          speak(String(seconds), rate);
        }
      }
      countdown = setInterval(tick, 40);
      tick();
    }

    preparation = beginCountdown;
    // 音声が利用できない場合も、コツを読んで姿勢を整える時間を確保する。
    preparationTimeout = setTimeout(beginCountdown, Math.max(4000, introduction.length * 250 / rate));
    speak(introduction, rate, beginCountdown);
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
        display('ガイド終了・実績を記録');
        speak('終了', rate);
        return;
      }

      const offset = elapsed - rep * total;
      const phase = ends.findIndex(end => offset < end);
      const remaining = ends[phase] - offset;
      const seconds = Math.ceil(remaining / 1000);
      const step = rep * phases.length + phase;
      if (step !== previousStep) {
        speak(step === 0 ? 'スタート。' + cues[phase] : cues[phase], rate);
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

  return { stop, rest, form, tempo };
}
