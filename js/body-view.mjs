import { allReadings, measurements, normalizeReading, views } from './avatar-model.mjs';
import { imageAsset } from './avatar-files.mjs';
import { button, field, node, options } from './content-view.mjs';

export function choose(parent, label, choices, current) {
  const select = field(parent, label, 'select');
  options(select, choices);
  select.value = current;
  return select;
}

export function input(parent, label, value, type = 'text') {
  const element = field(parent, label);
  element.type = type;
  element.value = value;
  return element;
}

export function filePicker(parent, label) {
  const element = field(parent, label);
  element.type = 'file';
  element.accept = 'image/png,image/jpeg,image/webp';
  return element;
}

function readingText(row) {
  return [...Object.entries(row.values).map(([key, value]) => {
    const [label, unit] = measurements[key];
    return label + ' ' + value + (unit ? ' ' + unit : '');
  }), ...row.custom.map(item => item.label + ' ' + item.value + (item.unit ? ' ' + item.unit : ''))].join(' · ');
}
export function readingDetails(parent, row) {
  node('p', readingText(row) || '測定値なし', parent);
  if (row.memo) node('p', row.memo, parent);
}

export function comparison(parent, a, b, paint) {
  const stage = node('div', undefined, parent);
  stage.className = 'image-comparison';
  const overlay = choose(parent, '比較方法', [['side', '左右並列'], ['overlay', '透過重ね合わせ']], 'side');
  function slider(label, min, max, value) {
    const control = input(parent, label, value, 'range');
    control.min = min;
    control.max = max;
    return control;
  }
  const opacity = slider('重ねる画像の透明度', 0, 100, 50);
  const zoom = slider('比較画像の拡大率', 50, 250, 100);
  const x = slider('比較画像の左右位置', -160, 160, 0);
  const y = slider('比較画像の上下位置', -160, 160, 0);
  const first = node('div', undefined, stage);
  const second = node('div', undefined, stage);
  paint(first, a);
  paint(second, b);
  function draw() {
    const stacked = overlay.value === 'overlay';
    stage.classList.toggle('overlay', stacked);
    second.style.opacity = stacked ? opacity.value / 100 : 1;
    const image = second.querySelector('img');
    if (image) image.style.transform = `translate(${x.value}px, ${y.value}px) scale(${zoom.value / 100})`;
  }
  for (const control of [overlay, opacity, zoom, x, y]) control.addEventListener('input', draw);
  draw();
}

function graph(parent, rows) {
  const metric = choose(parent, 'グラフの項目', Object.entries(measurements).map(([id, [label]]) => [id, label]), 'weight');
  const description = node('p', undefined, parent);
  const canvas = node('canvas', undefined, parent);
  canvas.width = 540;
  canvas.height = 170;
  canvas.setAttribute('role', 'img');
  function draw() {
    const series = rows.filter(row => row.values[metric.value] !== undefined).slice().reverse();
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const label = measurements[metric.value][0];
    description.textContent = label + ' · ' + series.length + '件';
    canvas.setAttribute('aria-label', label + 'の測定推移。数値は測定一覧に記載。');
    if (!series.length) return;
    const values = series.map(row => row.values[metric.value]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const start = Date.parse(series[0].date);
    const end = Date.parse(series.at(-1).date);
    const positions = series.map((row, i) => [
      42 + (end === start ? 0 : (Date.parse(row.date) - start) / (end - start) * 468),
      125 - (values[i] - min) / (max - min || 1) * 100,
    ]);
    ctx.strokeStyle = '#92cbed';
    ctx.fillStyle = '#eef4ff';
    ctx.lineWidth = 2;
    ctx.font = '14px system-ui';
    ctx.beginPath();
    positions.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
    for (const [x, y] of positions) {
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillText(String(max), 4, 25);
    ctx.fillText(String(min), 4, 125);
    ctx.fillText(series[0].date, 42, 155);
    if (end > start) ctx.fillText(series.at(-1).date, 430, 155);
  }
  metric.addEventListener('input', draw);
  draw();
}

export function measurementsPanel(parent, context) {
  const { studio, player, date, commit, run } = context;
  const rows = allReadings(studio, player);
  node('h3', '現実の身体測定', parent);
  node('p', '体脂肪率・筋肉量・骨格筋量は測定機器の推定値として扱います。', parent);
  graph(parent, rows);
  const editor = node('div', undefined, parent);
  function edit(row) {
    editor.replaceChildren();
    const day = input(editor, '測定日', row?.date ?? date, 'date');
    const fields = Object.fromEntries(Object.entries(measurements).map(([id, [label, unit]]) =>
      [id, input(editor, label + (unit ? ' ' + unit : ''), row?.values[id] ?? '', 'number')]));
    for (const element of Object.values(fields)) {
      element.min = '0';
      element.step = 'any';
    }
    const note = field(editor, '測定メモ', 'textarea');
    note.value = row?.memo ?? '';
    const custom = [];
    function add(item = {}) {
      const name = input(editor, '任意項目名', item.label ?? '');
      const value = input(editor, '任意項目の値', item.value ?? '');
      const unit = input(editor, '任意項目の単位', item.unit ?? '');
      custom.push({ name, value, unit });
    }
    for (const item of row?.custom ?? []) add(item);
    button(editor, '任意項目を追加', () => add());
    button(editor, '測定を保存', () => run(() => {
      const value = normalizeReading(Object.fromEntries(Object.entries(fields).map(([id, control]) => [id, control.value])),
        day.value, note.value, custom.map(fields => ({ label: fields.name.value, value: fields.value.value, unit: fields.unit.value }))
          .filter(item => item.label || item.value || item.unit));
      return commit(draft => {
        const id = row?.id ?? crypto.randomUUID();
        draft.readings = [...draft.readings.filter(item => item.id !== id), { ...value, id }];
      }, '測定を保存しました。');
    }));
  }
  button(parent, '測定を追加', () => edit());
  for (const row of rows) {
    const card = node('article', undefined, parent);
    node('h4', row.date, card);
    readingDetails(card, row);
    button(card, '編集', () => edit(row));
    button(card, '削除', () => run(() => {
      if (!confirm('この身体測定を一覧から削除しますか？')) return;
      return commit(draft => {
        draft.readings = draft.readings.filter(item => item.id !== row.id);
        if (row.id.startsWith('legacy-') && !draft.removedLegacy.includes(row.id)) draft.removedLegacy.push(row.id);
      }, '測定を削除しました。');
    }));
  }
}

export function photosPanel(parent, context) {
  const { studio, player, date, commit, run, paint } = context;
  node('h3', '非公開の身体写真', parent);
  node('p', '画像は端末内に保存します。同期はオフです。', parent);
  const days = input(parent, '撮影日', date, 'date');
  const shot = choose(parent, '撮影方向', Object.entries(views), 'front');
  const memo = field(parent, '写真メモ', 'textarea');
  const upload = filePicker(parent, '身体写真ファイル');
  button(parent, '写真を登録', () => run(async () => {
    const asset = await imageAsset(upload.files[0]);
    return commit(draft => {
      const id = crypto.randomUUID();
      draft.assets[id] = asset;
      draft.photos.push({ id: crypto.randomUUID(), asset: id, date: days.value, view: shot.value, memo: memo.value });
    }, '身体写真を登録しました。');
  }));
  const rows = studio.photos.slice().sort((a, b) => b.date.localeCompare(a.date));
  const readings = allReadings(studio, player);
  function photo(parent, row) {
    if (!row) return;
    paint(parent, row.asset, row.date + ' ' + views[row.view]);
    node('p', row.date + ' · ' + views[row.view], parent);
    if (row.memo) node('p', row.memo, parent);
    for (const reading of readings.filter(r => r.date === row.date)) readingDetails(parent, reading);
  }
  if (rows.length) {
    const names = rows.map(row => [row.id, row.date + ' · ' + views[row.view] + ' · ' + row.id.slice(0, 6)]);
    const first = choose(parent, '比較する写真 1', names, rows.at(-1).id);
    const second = choose(parent, '比較する写真 2', names, rows[0].id);
    const stage = node('div', undefined, parent);
    function compare() {
      stage.replaceChildren();
      comparison(stage, rows.find(row => row.id === first.value), rows.find(row => row.id === second.value), photo);
    }
    first.addEventListener('change', compare);
    second.addEventListener('change', compare);
    compare();
  }
  for (const row of rows) {
    const card = node('article', undefined, parent);
    node('h4', row.date + ' · ' + views[row.view], card);
    button(card, '写真を削除', () => run(() => {
      if (!confirm('この写真の記録を削除しますか？')) return;
      return commit(draft => { draft.photos = draft.photos.filter(item => item.id !== row.id); }, '写真の記録を削除しました。');
    }));
  }
}
