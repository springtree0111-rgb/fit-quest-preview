import { exerciseCues, voiceLines } from './voice-lines.mjs';
import { voiceTimings } from './voice-timings.mjs';

const countdownLength = 3000;
const startLength = 460;
const cueRate = 1.4;

export function createGuide(display, voice) {
  const idle = 'ガイド・休憩タイマー';
  let timer;
  let run;
  let pausedAt = null;

  function say(key, rate = 1.15, finished) {
    voice.play('trainer', key, voiceLines[key], rate, finished);
  }

  function cue(key, time) {
    voice.cue(key, voiceLines[key], cueRate, time);
  }

  function stop(message = idle) {
    clearInterval(timer);
    run = null;
    pausedAt = null;
    voice.stop();
    display(message);
  }

  function frame(label, data) {
    run.frame = { label, data };
    display(label, data);
  }

  function tick() {
    if (!run || pausedAt !== null) return;
    const elapsed = performance.now() - run.started;
    const { stage } = run;
    if (stage === 'rest') {
      const seconds = Math.ceil((run.deadline - Date.now()) / 1000);
      if (seconds > 0) display('休憩 ' + seconds + '秒');
      else {
        const { rate } = run;
        stop('休憩終了');
        say('rest', rate);
      }
      return;
    }
    if (stage === 'preparation' || stage === 'announcement') {
      if (elapsed >= run.duration || stage === 'preparation' && run.completed && elapsed >= 15000) {
        advance(stage);
        return;
      }
      const remaining = Math.max(0, Math.ceil((run.duration - elapsed) / 1000));
      const label = stage === 'preparation' ? (elapsed < 15000 ?
        '準備 ' + Math.ceil((15000 - elapsed) / 1000) + '秒 · ' + run.cue : '準備中 · ' + run.cue) : voiceLines.launch;
      frame(label, { kind: 'prepare', instruction: stage === 'preparation' ? '準備' : 'まもなく開始',
        detail: stage === 'preparation' ? run.cue : voiceLines.launch, elapsed, duration: run.duration, seconds: remaining });
      return;
    }
    if (stage === 'countdown') {
      if (elapsed >= countdownLength + startLength) {
        run.stage = 'exercise';
        run.started += countdownLength + startLength;
        run.previous = null;
        tick();
        return;
      }
      const seconds = Math.max(0, Math.ceil((countdownLength - elapsed) / 1000));
      if (run.previous !== seconds) {
        run.previous = seconds;
        cue(seconds || 'start', seconds ? countdownLength - elapsed - (seconds - 1) * 1000 : countdownLength + startLength - elapsed);
      }
      frame(seconds ? '開始まで ' + seconds + ' 秒' : voiceLines.start, { kind: 'prepare',
        instruction: seconds ? '開始まで' : voiceLines.start, seconds: seconds || '', elapsed: Math.min(elapsed, countdownLength),
        duration: countdownLength });
      return;
    }
    if (stage === 'finish') {
      if (elapsed >= 1250) stop('ガイド終了・実績を記録');
      else frame('セット終了', { kind: 'effort', instruction: 'セット終了', seconds: '', rep: run.reps,
        elapsed: 0, duration: 1250 });
      return;
    }
    const rep = Math.floor(elapsed / run.total);
    if (rep >= run.reps) {
      transition('finish');
      cue('finish', 1250);
      tick();
      return;
    }
    const offset = elapsed - rep * run.total;
    const phase = run.ends.findIndex(end => offset < end);
    const remaining = run.ends[phase] - offset;
    const seconds = Math.ceil(remaining / 1000);
    const key = rep * run.ends.length + phase;
    if (run.previous !== key) {
      run.previous = key;
      cue(run.cues[phase], remaining);
    }
    const instruction = voiceLines[run.cues[phase]];
    frame(rep + 1 + ' / ' + run.reps + ' レップ · ' + instruction + ' · 残り ' + seconds + ' 秒',
      { kind: ['effort', 'hold', 'return', 'hold'][phase], instruction, seconds, rep: rep + 1,
        elapsed: run.times[phase] - remaining, duration: run.times[phase] });
  }

  function transition(stage, duration = 0) {
    run.stage = stage;
    run.started = performance.now();
    run.duration = duration;
    run.previous = null;
    run.completed = false;
  }

  function advance(stage) {
    if (!run || run.stage !== stage) return;
    if (pausedAt !== null || stage === 'preparation' && performance.now() - run.started < 15000) {
      run.completed = true;
      return;
    }
    if (stage === 'preparation') {
      const rate = run.rate;
      transition('announcement', 6000 / rate);
      tick();
      if (voice.mode() !== 'off') say('launch', rate, () => advance('announcement'));
    } else {
      voice.stop();
      transition('countdown');
      tick();
    }
  }

  function rest(seconds, rate) {
    stop();
    run = { stage: 'rest', deadline: Date.now() + seconds * 1000, rate };
    timer = setInterval(tick, 200);
    tick();
  }

  function tempo(id, reps, durations, rate, preparation, skip = false, tip = preparation) {
    stop();
    voice.prepareCues();
    const times = durations.map(seconds => Math.round(seconds * 1000));
    let total = 0;
    const ends = times.map(duration => (total += duration));
    run = { reps, times, total, ends, rate, cue: tip, cues: exerciseCues(id) };
    timer = setInterval(tick, 32);
    if (skip) {
      transition('announcement', 6000 / rate);
      tick();
      if (voice.mode() !== 'off') say('launch', rate, () => advance('announcement'));
      else advance('announcement');
      return;
    }
    const pack = 'exercise-' + id;
    const recorded = voiceTimings[pack]?.preparation?.[1];
    const mode = voice.mode();
    const narrate = mode.startsWith('local:') || mode === 'trainer' && recorded !== undefined;
    transition('preparation', narrate ? Math.max(15000, ((recorded ?? 18) / rate + 4) * 1000) : 15000);
    tick();
    if (narrate) voice.play(pack, 'preparation', preparation, rate, () => advance('preparation'));
  }

  function skip() {
    if (!run || !['preparation', 'announcement'].includes(run.stage)) return;
    voice.stop();
    pausedAt = null;
    transition('countdown');
    tick();
  }

  function pause() {
    if (!run || run.stage === 'rest' || pausedAt !== null) return;
    pausedAt = performance.now();
    if (['preparation', 'announcement'].includes(run.stage)) voice.hold();
    else voice.stop();
    display('ガイド一時停止中', run.frame?.data);
  }

  function togglePause() {
    if (!run || run.stage === 'rest') return;
    if (pausedAt === null) { pause(); return; }
    voice.prepareCues();
    run.started += performance.now() - pausedAt;
    pausedAt = null;
    if (['preparation', 'announcement'].includes(run.stage)) {
      if (run.completed) advance(run.stage);
      else voice.resume();
    } else run.previous = null;
    tick();
  }

  return { stop, rest, tempo, skip, pause, togglePause,
    running: () => run?.stage === 'rest' ? 'rest' : run ? 'tempo' : null,
    stage: () => run?.stage, paused: () => pausedAt !== null };
}
