import { phases } from './catalog.mjs';

export function createGuide(display) {
  const speech = window.speechSynthesis;
  const idle = 'ガイド・休憩タイマー';
  let countdown;
  let nextPhase;

  function speak(text, rate) {
    if (!speech || !window.SpeechSynthesisUtterance) return;
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ja-JP';
    utterance.rate = rate;
    speech.speak(utterance);
  }

  function stop(message = idle) {
    clearInterval(countdown);
    clearTimeout(nextPhase);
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

  function tempo(reps, durations, rate) {
    stop();
    let step = 0;
    function advance() {
      if (step === reps * phases.length) {
        display('ガイド終了・実績を記録');
        speak('終了', rate);
        return;
      }
      const phase = step % phases.length;
      const label = (Math.floor(step / phases.length) + 1) + '回目 ' + phases[phase];
      display(label);
      speak(phase === 0 ? label : phases[phase], rate);
      step++;
      nextPhase = setTimeout(advance, durations[phase] * 1000);
    }
    advance();
  }

  return { stop, rest, form, tempo };
}
