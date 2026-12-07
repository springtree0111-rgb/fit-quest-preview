export function createGuideView(document, stop, pause) {
  const get = id => document.getElementById(id);
  const dialog = get('workout-guide');
  const timerbar = get('timerbar');
  const anchor = get('timerbar-anchor');
  const clock = get('clock');
  const progress = get('guide-progress');
  const ring = get('guide-ring-fill');
  let wake;
  let acquiring = false;

  const write = (id, value) => {
    const node = get(id);
    const text = String(value ?? '');
    if (node.textContent !== text) node.textContent = text;
  };

  async function holdScreen() {
    if (wake || acquiring || !dialog.open || document.hidden || !navigator.wakeLock) return;
    acquiring = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!dialog.open || document.hidden) { await lock.release(); return; }
      wake = lock;
      lock.addEventListener('release', () => { if (wake === lock) wake = undefined; }, { once: true });
    } catch { /* The guide can be used with the device's existing screen settings. */ }
    finally { acquiring = false; }
  }

  function releaseScreen() {
    const lock = wake;
    wake = undefined;
    lock?.release().catch(() => {});
  }

  function suspend() {
    if (!dialog.open) return;
    pause();
    releaseScreen();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else void holdScreen();
  });
  window.addEventListener('pagehide', suspend);
  window.addEventListener('blur', () => { if (dialog.open) pause(); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); stop(); });

  function show(active) {
    if (active && !dialog.open) {
      get('guide-controls-slot').append(timerbar);
      timerbar.hidden = false;
      dialog.showModal();
      document.documentElement.classList.add('guide-open');
      void holdScreen();
    } else if (!active && dialog.open) {
      anchor.after(timerbar);
      dialog.close();
      document.documentElement.classList.remove('guide-open');
      releaseScreen();
    }
  }

  function configure({ name, weight, set, planned, reps }) {
    write('guide-title', name);
    write('guide-load', weight ? weight + ' kg' : '重量未入力');
    write('guide-set', '第' + set + 'セット' + (planned >= set ? ' / ' + planned : ''));
    write('guide-reps', '回数 0 / ' + reps);
    write('guide-audio-error', '');
    dialog.dataset.reps = reps;
  }

  function draw(label, phase, paused) {
    if (clock.textContent !== label) clock.textContent = label;
    clock.classList.toggle('is-counting', label.startsWith('休憩 ') || Boolean(phase));
    const exercise = Boolean(phase && phase.kind !== 'prepare');
    progress.hidden = !exercise;
    if (exercise) {
      if (progress.max !== phase.duration) progress.max = phase.duration;
      progress.value = phase.elapsed;
    }
    if (!phase) return;
    const fraction = Math.min(1, Math.max(0, phase.elapsed / phase.duration));
    const elapsed = fraction * 100;
    ring.style.strokeDasharray = '0 ' + elapsed + ' ' + (100 - elapsed) + ' 0';
    dialog.dataset.phase = phase.kind;
    write('guide-instruction', paused ? '一時停止中' : phase.instruction);
    write('guide-seconds', phase.seconds);
    write('guide-reps', '回数 ' + (phase.rep ?? 0) + ' / ' + dialog.dataset.reps);
    write('guide-detail', paused ? '再開すると同じ局面から続きます。' : phase.detail);
  }

  return { show, draw, configure, error: message => write('guide-audio-error', message) };
}
