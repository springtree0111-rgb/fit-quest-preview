import { exerciseCues, voiceLines } from './voice-lines.mjs';
import { voiceTimings } from './voice-timings.mjs';
import { guideVoiceTimings } from './guide-voice-timings.mjs';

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
    const approved = run.approved;
    const line = approved ? typeof key === 'number' ? approved.countdown[3 - key] :
      approved.lines[key] : voiceLines[key];
    voice.cue(key, line, cueRate, time, approved?.pack);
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
    if (stage === 'settle') {
      if (elapsed >= run.duration) {
        transition('countdown');
        tick();
      } else {
        const seconds = Math.ceil((run.duration - elapsed) / 1000);
        frame('姿勢を整えてください · ' + seconds + '秒', { kind: 'prepare',
          instruction: '姿勢を整えてください', seconds, elapsed, duration: run.duration });
      }
      return;
    }
    if (stage === 'preparation' || stage === 'announcement') {
      if (elapsed >= run.duration || stage === 'preparation' && run.completed && elapsed >= run.minimumPreparation) {
        advance(stage);
        return;
      }
      const remaining = Math.max(0, Math.ceil((run.duration - elapsed) / 1000));
      const label = stage === 'preparation' ? (elapsed < run.minimumPreparation ?
        '準備 ' + Math.ceil((run.minimumPreparation - elapsed) / 1000) + '秒 · ' + run.cue : '準備中 · ' + run.cue) : voiceLines.launch;
      frame(label, { kind: 'prepare', instruction: stage === 'preparation' ? '準備' : 'まもなく開始',
        detail: stage === 'preparation' ? run.cue : voiceLines.launch, elapsed, duration: run.duration, seconds: remaining });
      return;
    }
    if (stage === 'countdown') {
      const totalCountdown = countdownLength + (run.approved ? 0 : startLength);
      if (elapsed >= totalCountdown) {
        run.stage = 'exercise';
        run.started += totalCountdown;
        run.previous = null;
        tick();
        return;
      }
      const seconds = Math.max(0, Math.ceil((countdownLength - elapsed) / 1000));
      frame(seconds ? '開始まで ' + seconds + ' 秒' : voiceLines.start, { kind: 'prepare',
        instruction: seconds ? '開始まで' : voiceLines.start, seconds: seconds || '', elapsed: Math.min(elapsed, countdownLength),
        duration: countdownLength });
      if (run.previous !== seconds) {
        run.previous = seconds;
        cue(seconds || 'start', seconds ? countdownLength - elapsed - (seconds - 1) * 1000 : totalCountdown - elapsed);
      }
      return;
    }
    if (stage === 'finish') {
      if (elapsed >= run.duration) stop('ガイド終了・実績を記録');
      else frame('セット終了', { kind: 'effort', instruction: 'セット終了', seconds: '', rep: run.reps,
        elapsed: 0, duration: run.duration });
      return;
    }
    const rep = Math.floor(elapsed / run.total);
    if (rep >= run.reps) {
      const { approved, rate } = run;
      const spokenFinish = approved && voice.mode() !== 'off';
      const duration = spokenFinish ? (guideVoiceTimings[approved.pack].finish / rate + 2) * 1000 : 1250;
      transition('finish', duration);
      tick();
      if (spokenFinish) {
        voice.play(approved.pack, 'finish', approved.finish, rate, error => {
          if (!error && pausedAt === null) stop('ガイド終了・実績を記録');
        });
      } else voice.cue('finish', voiceLines.finish, cueRate, duration);
      return;
    }
    const offset = elapsed - rep * run.total;
    const phase = run.ends.findIndex(end => offset < end);
    const remaining = run.ends[phase] - offset;
    const seconds = Math.ceil(remaining / 1000);
    const key = rep * run.ends.length + phase;
    const instruction = (run.approved?.lines ?? voiceLines)[run.cues[phase]];
    frame(rep + 1 + ' / ' + run.reps + ' レップ · ' + instruction + ' · 残り ' + seconds + ' 秒',
      { kind: ['effort', 'hold', 'return', 'hold'][phase], instruction, seconds, rep: rep + 1,
        elapsed: run.times[phase] - remaining, duration: run.times[phase] });
    if (run.previous !== key) {
      run.previous = key;
      cue(run.cues[phase], remaining);
    }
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
    if (pausedAt !== null || stage === 'preparation' && performance.now() - run.started < run.minimumPreparation) {
      run.completed = true;
      return;
    }
    if (stage === 'preparation' && !run.approved) {
      const rate = run.rate;
      transition('announcement', 6000 / rate);
      tick();
      if (voice.mode() !== 'off') say('launch', rate, () => advance('announcement'));
    } else settle();
  }

  function settle() {
    voice.stop();
    transition(run.preparationSeconds ? 'settle' : 'countdown', run.preparationSeconds * 1000);
    tick();
  }

  function adjustRest(seconds) {
    if (run?.stage !== 'rest') return;
    run.deadline = Math.min(Date.now() + 600000, run.deadline + seconds * 1000);
    tick();
  }

  function rest(seconds, rate) {
    stop();
    run = { stage: 'rest', deadline: Date.now() + seconds * 1000, rate };
    timer = setInterval(tick, 200);
    tick();
  }

  function tempo(id, reps, durations, rate, preparation, skip = false, tip = preparation, approved, preparationSeconds = 5) {
    stop();
    voice.prepareCues(approved?.pack);
    const times = durations.map(seconds => Math.round(seconds * 1000));
    let total = 0;
    const ends = times.map(duration => (total += duration));
    run = { reps, times, total, ends, rate, preparationSeconds, cue: tip, cues: approved?.phaseKeys ?? exerciseCues(id), approved };
    timer = setInterval(tick, 32);
    if (skip || voice.mode() === 'off') { settle(); return; }
    const pack = approved?.pack ?? 'exercise-' + id;
    const recorded = approved ? guideVoiceTimings[pack].preparation : voiceTimings[pack]?.preparation?.[1];
    const mode = voice.mode();
    const narrate = mode.startsWith('local:') || mode === 'trainer' && recorded !== undefined;
    run.minimumPreparation = approved && narrate ? 0 : 15000;
    transition('preparation', narrate ? Math.max(run.minimumPreparation, ((recorded ?? 18) / rate + 4) * 1000) : 15000);
    tick();
    if (narrate) voice.play(pack, 'preparation', preparation, rate, () => advance('preparation'));
  }

  function skip() {
    if (!run || !['preparation', 'announcement'].includes(run.stage)) return;
    voice.stop();
    pausedAt = null;
    settle();
  }

  function pause() {
    if (!run || run.stage === 'rest' || pausedAt !== null) return;
    pausedAt = performance.now();
    if (['preparation', 'announcement'].includes(run.stage) || run.approved && run.stage === 'finish') voice.hold();
    else voice.stop();
    display('ガイド一時停止中', run.frame?.data);
  }

  function togglePause() {
    if (!run || run.stage === 'rest') return;
    if (pausedAt === null) { pause(); return; }
    voice.prepareCues(run.approved?.pack);
    run.started += performance.now() - pausedAt;
    pausedAt = null;
    if (['preparation', 'announcement'].includes(run.stage)) {
      if (run.completed) advance(run.stage);
      else voice.resume();
    } else if (run.approved && run.stage === 'finish') voice.resume();
    else run.previous = null;
    tick();
  }

  return { stop, rest, adjustRest, tempo, skip, pause, togglePause,
    prepareVoice: () => voice.prepareCues(run?.approved?.pack),
    running: () => run?.stage === 'rest' ? 'rest' : run ? 'tempo' : null,
    stage: () => run?.stage, paused: () => pausedAt !== null };
}
