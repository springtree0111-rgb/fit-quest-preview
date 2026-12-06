import { exerciseCues, voiceLines } from './voice-lines.mjs';
import { voiceTimings } from './voice-timings.mjs';

export function createGuide(display, voice) {
  const idle = 'ガイド・休憩タイマー';
  let timer;
  let run;
  let pausedAt = null;

  function say(key, rate = 1.15, finished) {
    voice.play('trainer', key, voiceLines[key], rate, finished);
  }

  function stop(message = idle) {
    clearInterval(timer);
    run = null;
    pausedAt = null;
    voice.stop();
    display(message);
  }

  function tick() {
    if (!run || pausedAt !== null) return;
    const now = performance.now();
    const elapsed = now - run.started;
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
      } else if (stage === 'preparation') {
        const remaining = Math.max(0, Math.ceil((15000 - elapsed) / 1000));
        display((remaining ? '準備 ' + remaining + '秒 · ' : '準備中 · ') + run.cue);
      } else display(voiceLines.launch);
      return;
    }
    if (stage === 'countdown') {
      const seconds = 3 - Math.floor(elapsed / 1000);
      if (seconds <= 0) {
        run.stage = 'exercise';
        run.started += 3000;
        run.previous = null;
        const current = run;
        say('start', 1.4, () => {
          if (run === current && pausedAt === null && performance.now() - run.started < run.times[0] - 200) {
            say(run.cues[0], 1.4);
          }
        });
        tick();
      } else if (run.previous !== seconds) {
        run.previous = seconds;
        display('開始まで ' + seconds + ' 秒');
        say(seconds);
      }
      return;
    }
    const rep = Math.floor(elapsed / run.total);
    if (rep >= run.reps) {
      stop('ガイド終了・実績を記録');
      say('finish');
      return;
    }
    const offset = elapsed - rep * run.total;
    const phase = run.ends.findIndex(end => offset < end);
    const remaining = run.ends[phase] - offset;
    const seconds = Math.ceil(remaining / 1000);
    const key = rep * run.ends.length + phase + ':' + seconds;
    if (run.previous !== key) {
      const first = !run.previous?.startsWith((rep * run.ends.length + phase) + ':');
      if (rep !== 0 || phase !== 0 || offset >= 450) {
        const cue = first ? run.cues[phase] : seconds;
        if (voiceLines[cue]) say(cue, 1.4);
      }
      run.previous = key;
    }
    display(rep + 1 + ' / ' + run.reps + ' レップ · ' + voiceLines[run.cues[phase]] + ' · 残り ' + seconds + ' 秒',
      { elapsed: run.times[phase] - remaining, duration: run.times[phase] });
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
      display(voiceLines.launch);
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

  function tempo(id, reps, durations, rate, preparation, skip = false, cue = preparation) {
    stop();
    const times = durations.map(seconds => Math.round(seconds * 1000));
    let total = 0;
    const ends = times.map(duration => (total += duration));
    run = { reps, times, total, ends, rate, cue, cues: exerciseCues(id) };
    timer = setInterval(tick, 40);
    if (skip) {
      transition('countdown');
      tick();
      return;
    }
    const pack = 'exercise-' + id;
    const recorded = voiceTimings[pack]?.preparation?.[1];
    const mode = voice.mode();
    const narrate = mode.startsWith('local:') || mode === 'trainer' && recorded !== undefined;
    transition('preparation', narrate ? Math.max(15000, ((recorded ?? 18) / rate + 4) * 1000) : 15000);
    display(cue);
    if (narrate) {
      voice.play(pack, 'preparation', preparation, rate, () => advance('preparation'));
    }
  }

  function skip() {
    if (!run || !['preparation', 'announcement'].includes(run.stage)) return;
    voice.stop();
    pausedAt = null;
    transition('countdown');
    tick();
  }

  function togglePause() {
    if (!run || run.stage === 'rest') return;
    const briefing = ['preparation', 'announcement'].includes(run.stage);
    if (pausedAt === null) {
      pausedAt = performance.now();
      if (briefing) voice.hold();
      else voice.stop();
      display('ガイド一時停止中');
    } else {
      run.started += performance.now() - pausedAt;
      pausedAt = null;
      if (briefing && run.completed) { advance(run.stage); tick(); }
      else if (briefing) { voice.resume(); tick(); }
      else { run.previous = null; tick(); }
    }
  }

  return { stop, rest, tempo, skip, togglePause, running: () => run?.stage === 'rest' ? 'rest' : run ? 'tempo' : null,
    stage: () => run?.stage, paused: () => pausedAt !== null };
}
