import { progressOf } from './conditions.mjs';
import { commerceOf } from './commerce-state.mjs';
import { socialOf } from './social-state.mjs';
import { catalog, outfits, phases, programs } from './catalog.mjs';
import { power, trainer } from './adventure.mjs';
import { exerciseStats } from './workout.mjs';
import { RATE_MAX, RATE_MIN, TEMPO_MAX, TEMPO_MIN } from './storage.mjs';

const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const button = (label, action, id = '', className = '') =>
  `<button type="button" class="${className}" data-action="${action}" data-id="${escape(id)}">${escape(label)}</button>`;
const field = (label, id, value, limits = '') =>
  `<label class="field">${label}<input id="${id}" type="number" ${limits} value="${escape(value)}"></label>`;

function home(state) {
  const unopened = state.rewards.filter(reward => !reward.open).length;
  const growth = Object.entries(state.xp).map(([name, xp]) =>
    `<div class="row">${name}<small>${xp} EXP</small></div>
     <progress aria-label="${name}" max="500" value="${xp}"></progress>`).join('');
  const privacy = socialOf(state).privacy;
  return `<div class="home-layout"${privacy ? ' data-private="true"' : ''}>
    <section class="home-entry">
      <h2>${state.session ? 'トレーニングを再開' : '今日のトレーニング'}</h2>
      <div class="home-quick">
        ${button(state.session ? '筋トレに戻る' : '筋トレを始める', 'go', '筋トレ', 'primary')}
        ${unopened ? button('未確認報酬 ' + unopened + '件', 'go', 'コレクション') : ''}
      </div>
    </section>
    <section class="hero">
      <div class="home-stage">
        <div class="stage-caption"><h2>${privacy ? 'トレーニング' : state.mode === 'game' ? 'ゲーム型アバター' : '現実型アバター'}</h2></div>
        ${privacy ? '' : '<div class="avatar" aria-hidden="true"></div>'}
      </div>
    </section>
    <div class="home-controls">
      <section class="home-training"><h2>トレーナーから</h2>
      <p>${state.visits ? '今日までの積み重ね、いい調子だな。' : '初めまして。まずは普段のメニューを登録しよう。'}</p>
      <div id="operations-dashboard"></div>
      </section>
      ${privacy ? '' : `<section class="home-display"><h2>表示設定</h2>
        ${button('現実型 / ゲーム型', 'mode')}${button('身体とアバター', 'go', '身体とアバター')}
        <div id="content-host" hidden></div></section>`}
      <section class="home-growth"><h2>部位別成長</h2><small>既存のRPG用EXP</small>${growth}</section>
    </div></div>`;

}

function workoutOverview(state, limit) {
  const history = state.history.slice(-limit).reverse().map(entry =>
    `<p>${escape(entry.date)} ${escape(entry.program)} — ${entry.sets}セット</p>`).join('');
  return `<section><h2>プログラム選択</h2>
    <div class="program-grid">${Object.entries(programs).map(([name, ids]) => `<div>${button(name, 'start', name, 'primary')}<small>${ids.length}種目</small></div>`).join('')}</div>
    <div class="workout-links"><a href="#workout-history">実施履歴へ</a><a href="#workout-measurements">身体測定へ</a></div></section>
    <section id="workout-history"><h2>実施履歴</h2>${history || '記録なし'}${state.history.length > limit ? button('さらに履歴を表示', 'historyMore') : ''}</section>
    <section id="workout-measurements"><h2>身体測定</h2>
    ${field('体重 kg', 'kg', '', 'step="0.1"')}
    ${field('体脂肪 %', 'fat', '', 'step="0.1"')}
    ${button('保存', 'measure')}${socialOf(state).privacy ? '' : button('詳しい身体管理', 'go', '身体とアバター')}</section>`;
}

function workoutExercise(state, id) {
  const exercise = catalog[id];
  const { count, planned, previous, next, best } = exerciseStats(state, id);
  const memo = escape(state.memos[id] ?? '');
  const tempo = state.tempo[id] ?? exercise.tempo;
  const tempoFields = phases.map((phase, index) => field(phase + '（秒）',
    `tempo-${id}-${index}`, tempo[index], `min="${TEMPO_MIN}" max="${TEMPO_MAX}" step="any"`)).join('');
  return `<section class="workout-exercise" id="exercise-${id}"><div class="workout-exercise-head">
    <h3>${exercise.name}</h3><p>${exercise.muscle} ／ ${count} / ${planned} セット</p></div>
    <small class="workout-previous">前回：${previous.map(set => set.w + 'kg×' + set.r).join(' / ') || '記録なし'}</small>
    <div class="workout-set">
    ${field('kg', 'w' + id, next.w, 'min="0" step="any" inputmode="decimal"')}
    ${field('回', 'r' + id, next.r, 'min="1" inputmode="numeric"')}
    ${button('セット記録', 'record', id, 'primary')}</div>
    <small>推定1RM最高：${best === null ? '記録なし' : best.toFixed(2) + ' kg'}</small>
    <div class="workout-tools">${button('音声テンポ', 'tempo', id)}${button('フォームの注意', 'form', id)}
    ${button('外す', 'remove', id)}</div>
    <details data-detail="plan-${id}"><summary>予定セット数</summary>
    ${field('この回の予定セット数', 'planned-' + id, planned, 'min="1" max="30" step="1" inputmode="numeric"')}
    ${button('予定を保存', 'savePlan', id)}</details>
    <details data-detail="tempo-${id}"><summary>テンポ設定</summary>${tempoFields}
    ${button('テンポを保存', 'saveTempo', id)}</details>
    <details data-detail="memo-${id}"><summary>固定メモ：${memo || '未登録'}</summary>
    <textarea id="m${id}" rows="3" aria-label="${exercise.name}の固定メモ">
${memo}</textarea>
    ${button('メモ保存', 'memo', id)}</details></section>`;
}

function workout(state, historyLimit) {
  const session = state.session;
  if (!session) return workoutOverview(state, historyLimit);
  const retained = session.sets.filter(set => !session.ids.includes(set.i)).length;
  return `<div class="workout-session"><section class="workout-session-head">
    <h2>${escape(session.program)} — 実施中</h2>
    <a href="#workout-end">種目追加・終了へ</a></section>
    ${session.ids.map(id => workoutExercise(state, id)).join('')}
    <section id="workout-end"><label>種目 <select id="add">${catalog.map(({ name }, id) =>
      `<option value="${id}">${name}</option>`).join('')}</select></label>
    ${button('追加', 'add')}
    <p>合計 ${session.sets.length}セット${retained ? '（外した種目の実績 ' + retained + 'セットを含む）' : ''}</p>
    <label>当日メモ<textarea id="daily">
${escape(session.note)}</textarea></label>
    ${button('終了・報酬確定', 'finish', '', 'primary')}</section></div>`;
}

function exchange(state) {
  if (socialOf(state).privacy) return '<section><h2>交流</h2><p>プライバシーモードが有効です。</p></section>';
  const { bondXp, message } = trainer(state);
  return `<section><h2>専属トレーナー（仮）</h2><div class="avatar">♟</div>
    <p>親密度 ${state.aff}/100</p><progress aria-label="親密度" max="100" value="${state.aff}"></progress>
    <p>絆 EXP ${bondXp}</p><p>「${message}」</p></section>
    <section id="content-host"></section>`;
}

function forest(state) {
  return `<div id="guild-host"></div><section><h2>訓練の森</h2><small>旧版の探索</small><p>筋トレで得た能力を使う簡易冒険。</p>
    <p>戦力 ${power(state)} / 20</p>${button('冒険に出る', 'adventure', '', 'primary')}
    <p>クリア回数 ${state.adventures}</p>
    ${!socialOf(state).privacy && progressOf(state).partner ? button('冒険前の会話', 'adventureBefore') : ''}</section>
    ${socialOf(state).privacy ? '' : '<section id="content-host" hidden></section>'}`;
}

function collection(state) {
  const rewards = state.rewards.map((reward, id) => `<p>${reward.open ?
    escape(reward.label) : '未開封の宝箱 ' + button('開封', 'openReward', id)}</p>`).join('');
  const shop = outfits.map(({ name, cost }, id) => `<p>${name} — ${state.owned.includes(id) ?
    '購入済み' : cost + ' PT ' + button('購入', 'buy', id)}</p>`).join('');
  return `<section><h2>収集とイベント</h2>${button('ショップ・宝箱・イベント', 'go', '運営メニュー')}</section><section><h2>未確認報酬</h2>${rewards || '報酬なし'}</section>
    <section><h2>旧版ショップ</h2>${shop}<small>公式衣装は身体とアバターの着せ替えにあります。</small></section>
    <section><h2>クエスト</h2><p>初回筋トレ：${Math.min(state.visits, 1)}/1</p>
    <p>累計5回：${Math.min(state.visits, 5)}/5</p>${button('冒険者ギルドのクエスト', 'go', '冒険')}</section>${socialOf(state).privacy ? '' : '<section id="content-host"></section>'}`;
}

function settings(state) {
  return `<section><h2>設定</h2>
    ${state ? `<p>${field('成長倍率', 'mult', state.mult, 'min="0.1" max="3" step="any"')}
    ${button('適用', 'mult')}</p>
    <p>${field('読み上げ速度', 'voice-rate', state.voiceRate, `min="${RATE_MIN}" max="${RATE_MAX}" step="any"`)}
    ${button('適用', 'voiceRate')}</p>` : ''}
    ${state ? button(socialOf(state).privacy ? 'プライバシーモードを解除' : 'プライバシーモードを有効にする', 'privacy') : ''}
    ${state ? button('RPG検証', 'go', 'RPG検証') + button('運営検証', 'go', '運営検証') : ''}
    ${state && !socialOf(state).privacy ? button('身体とアバター', 'go', '身体とアバター') + button('アバター検証', 'go', 'アバター検証') : ''}
    ${!state || !socialOf(state).privacy ? button('コンテンツ管理', 'go', 'コンテンツ管理') : ''}
    <p>従来のバックアップ出力は第三者も読める平文JSONです。</p>
    ${button(state ? 'バックアップ出力' : '元の保存データを出力', 'backup')}
    <p><label>JSONバックアップを取り込む <input id="restore" type="file" accept=".json,application/json"></label></p>
    ${state ? button('試作品データ初期化', 'reset') : ''}
    <div id="transfer-host"></div><div id="distribution-host"></div>
    <details><summary>診断情報</summary><p>バージョン、画面、ブラウザの種類、画面幅、通信とオフライン準備の状態をファイルにまとめます。</p>
    ${button('診断ファイルを保存', 'diagnostics')}</details></section>`;
}

const pages = { ホーム: home, 筋トレ: workout, 交流: exchange, 冒険: forest, コレクション: collection };
const icons = [
  'M3 11l9-8 9 8v9h-6v-6H9v6H3z',
  'M7 5v14m10-14v14M3 8v8m18-8v8M7 12h10M1 12h2m18 0h2',
  'M12 21l-8-8c-6-6 2-12 8-6 6-6 14 0 8 6z',
  'M3 21l8-8m-3 6-3-3m16-13-5 1-6 6 4 4 6-6zM3 3l5 1 3 3m2 9 5 5m-2-6 4 4',
  'M4 8h16v13H4zM3 4h18v4H3zm7 8h4',
];
const navIcon = path => `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
const $ = id => document.getElementById(id);

export function render(state, tab, notice, preserveDetails = false, entries = [], historyLimit = 40) {
  const details = preserveDetails ?
    [...$('view').querySelectorAll('details[open]')].map(element => element.dataset.detail) : [];
  $('notice').textContent = notice;
  $('notice').hidden = !notice;
  document.querySelector('main').dataset.screen = tab === 'ホーム' ? 'home' : tab === '筋トレ' && state?.session ? 'workout' : 'other';
  document.body.dataset.theme = state ? commerceOf(state).settings.theme : 'standard';
  const encounter = state?.session?.encounter;
  const privacy = state && socialOf(state).privacy;
  const meeting = tab === '筋トレ' && encounter?.pending && !privacy;
  $('timerbar').hidden = tab !== '筋トレ' || !state?.session || Boolean(meeting);
  $('balance').textContent = state ? state.pt + ' PT' : '';
  $('nav').innerHTML = state ? Object.keys(pages).map((name, id) =>
    `<button type="button" class="${tab === name ? 'active' : ''}" data-action="go" data-id="${name}"
    ${tab === name ? 'aria-current="page"' : ''}>${navIcon(icons[id])}<span>${name}</span></button>`).join('') : '';
  if (meeting) {
    const character = entries.find(item => item.id === encounter.character && item.enabled && !item.deleted);
    const dialogue = entries.find(item => item.id === encounter.dialogue && item.enabled && !item.deleted);
    $('view').innerHTML = `<section><h2>${encounter.first ? '初対面' : '再会'}</h2>
      ${character ? `<p>${escape(character.name)}</p>` : ''}
      ${dialogue && character ? `<p>${escape(dialogue.data.text)}</p>` : ''}
      ${button('筋トレへ進む', 'continueWorkout')}${button('演出をスキップ', 'continueWorkout')}
      ${character ? '<div id="encounter-art"></div>' : ''}</section>`;
    return;
  }
  if (['運営メニュー', '運営検証'].includes(tab) && state) {
    $('view').innerHTML = `<section>${button('戻る', 'go', tab === '運営検証' ? '設定' : 'コレクション')}<div id="operations-host"></div></section>`;
    return;
  }
  if (tab === 'RPG検証' && state) {
    $('view').innerHTML = `<section>${button('設定へ戻る', 'go', '設定')}<div id="guild-host"></div></section>`;
    return;
  }
  if (tab === '身体とアバター' || tab === 'アバター検証') {
    $('view').innerHTML = `<section><h2>${tab}</h2>${button('設定へ戻る', 'go', '設定')}
      ${privacy ? '<p>プライバシーモードが有効です。</p>' : '<div id="studio-host"></div>'}</section>`;
    return;
  }
  $('view').innerHTML = tab === 'コンテンツ管理' && !privacy
    ? `<section>${button('設定へ戻る', 'go', '設定')}<div id="content-host"></div></section>`
    : tab === '設定' || tab === 'コンテンツ管理' || !state ? settings(state) : pages[tab](state, historyLimit);
  if (privacy && tab === 'ホーム') $('content-host')?.remove();
  for (const element of $('view').querySelectorAll('details')) {
    element.open = details.includes(element.dataset.detail);
  }
}
