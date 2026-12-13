import { catalog, phases } from './catalog.mjs';
import { exerciseStats } from './workout.mjs';

export const compactWorkout = matchMedia('(max-width: 599px)');

function node(parent, tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function field(parent, name, label, value, limits) {
  const row = node(parent, 'label', label);
  row.className = 'field';
  const input = node(row, limits ? 'input' : 'textarea');
  input.name = name;
  if (limits) Object.assign(input, { type: 'number', inputMode: 'decimal', required: true, ...limits });
  input.value = value;
  return input;
}

const memoLine = (line, label) => {
  const trimmed = line.trimStart();
  return trimmed.startsWith(label + '：') || trimmed.startsWith(label + ':');
};

export function openWorkoutSheet({ state, id, preferences, memoFields, onSave }) {
  const dialog = document.getElementById('workout-sheet');
  dialog.replaceChildren();
  const form = node(dialog, 'form');
  const heading = node(form, 'header');
  const title = node(heading, 'h2', '種目設定');
  title.id = 'workout-sheet-title';
  node(heading, 'p', catalog[id].name);
  const close = node(heading, 'button', '閉じる');
  close.type = 'button';
  close.onclick = () => dialog.close();
  const body = node(form, 'div');
  body.className = 'workout-sheet-body';
  const memo = state.memos[id] ?? '';
  const rows = memo.split(/\r?\n/);
  const equipment = memoFields.map(label => {
    const initial = rows.find(line => memoLine(line, label))?.trimStart().slice(label.length + 1).trim() ?? '';
    const row = node(body, 'label', label);
    row.className = 'field';
    const field = node(row, 'input');
    field.maxLength = 120;
    field.value = initial;
    return { label, initial, field };
  });
  const note = field(body, 'memo', '固定メモ', rows.filter(line => !memoFields.some(label => memoLine(line, label))).join('\n'));
  note.rows = 3;
  const planned = field(body, 'planned', '今回の予定セット数', exerciseStats(state, id).planned, { min: 1, max: 30, step: 1 });
  const weightStep = field(body, 'weightStep', '重量の増減幅（kg）', state.weightSteps?.[id] ?? 2.5, { min: .01, max: 100, step: 'any' });
  const tempo = state.tempo[id] ?? catalog[id].tempo;
  const times = phases.map((label, i) => field(body, 'tempo' + i, label + '（秒）', tempo[i], { min: i % 2 ? 0 : .5, max: 30, step: 'any' }));
  const defaults = node(body, 'button', '推奨テンポを入力');
  defaults.type = 'button';
  defaults.onclick = () => times.forEach((input, i) => { input.value = catalog[id].recommendedTempo[i]; });
  node(body, 'h3', '音声・休憩の共通設定');
  const row = node(body, 'label', '準備説明');
  row.className = 'field';
  const briefing = node(row, 'select');
  for (const [value, label] of [['always', '毎セット'], ['first', '初回のみ'], ['never', '説明なし']]) {
    node(briefing, 'option', label).value = value;
  }
  briefing.value = preferences.briefing;
  const preparation = field(body, 'preparation', '姿勢を整える時間（秒）', preferences.preparationSeconds, { min: 0, max: 30, step: 1 });
  const rest = field(body, 'rest', '休憩時間（秒）', preferences.restSeconds, { min: 15, max: 600, step: 1 });
  const restRow = node(body, 'label', '休憩タイマーを使う');
  const restEnabled = node(restRow, 'input');
  restEnabled.type = 'checkbox';
  restEnabled.checked = state.restTimer ?? true;
  const status = node(body, 'p');
  status.setAttribute('role', 'status');
  const footer = node(form, 'footer');
  const submit = node(footer, 'button', '保存する');
  submit.type = 'submit';
  submit.className = 'primary';
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const tempo = times.map(input => input.valueAsNumber);
    if (tempo.some((seconds, i) => seconds < .5 && !(i % 2 && seconds === 0))) {
      status.textContent = '保持は0秒または0.5秒以上に設定してください。';
      return;
    }
    submit.disabled = true;
    close.disabled = true;
    const currentNote = rows.filter(line => !memoFields.some(label => memoLine(line, label))).join('\n');
    const text = equipment.every(({ initial, field }) => initial === field.value.trim()) && currentNote === note.value ? memo :
      [...equipment.filter(({ field }) => field.value.trim()).map(({ label, field }) => label + '：' + field.value.trim()), note.value]
        .filter(Boolean).join('\n');
    try {
      if (await onSave({ memo: text, planned: planned.valueAsNumber, weightStep: weightStep.valueAsNumber, tempo,
        restEnabled: restEnabled.checked, briefing: briefing.value, preparationSeconds: preparation.valueAsNumber,
        restSeconds: rest.valueAsNumber })) dialog.close();
      else status.textContent = '設定を保存できませんでした。';
    } finally {
      submit.disabled = false;
      close.disabled = false;
    }
  };
  dialog.showModal();
}

export function openWorkoutList(state, current) {
  const dialog = document.getElementById('workout-sheet');
  dialog.replaceChildren();
  const header = node(dialog, 'header');
  const title = node(header, 'h2', '種目一覧');
  title.id = 'workout-sheet-title';
  const close = node(header, 'button', '閉じる');
  close.type = 'button';
  close.onclick = () => dialog.close();
  const list = node(dialog, 'div');
  list.className = 'workout-sheet-body mobile-exercise-list';
  for (const id of state.session.ids) {
    const { count, planned } = exerciseStats(state, id);
    const item = node(list, 'button');
    item.type = 'button';
    item.dataset.action = 'jumpExercise';
    item.dataset.id = id;
    if (id === current) item.setAttribute('aria-current', 'true');
    node(item, 'strong', catalog[id].name);
    node(item, 'small', count + ' / ' + planned + 'セット · ' + (count >= planned ? '完了' : '未完了') + (id === current ? ' · 表示中' : ''));
  }
  dialog.showModal();
}

export function installWorkoutSwipe(current, move, busy) {
  let start;
  const safeTarget = target => !target.closest('button, input, select, textarea, a, summary, dialog, figure, .workout-live');
  document.addEventListener('touchstart', event => {
    const finger = event.touches[0];
    start = compactWorkout.matches && !busy() && event.touches.length === 1 &&
      event.target.closest('.workout-exercise[data-current]') && finger.clientX > 28 &&
      finger.clientX < innerWidth - 28 && safeTarget(event.target) ?
      { x: finger.clientX, y: finger.clientY, at: performance.now() } : undefined;
  }, { passive: true });
  document.addEventListener('touchcancel', () => { start = undefined; });
  document.addEventListener('touchend', event => {
    if (!start) return;
    const position = start;
    start = undefined;
    if (busy() || event.touches.length || performance.now() - position.at > 550) return;
    const dx = event.changedTouches[0].clientX - position.x;
    const dy = event.changedTouches[0].clientY - position.y;
    if (Math.abs(dx) >= 65 && Math.abs(dx) > Math.abs(dy) * 1.65) move(current(), dx < 0 ? 1 : -1);
  }, { passive: true });
}
