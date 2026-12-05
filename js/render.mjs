import { progressOf } from './conditions.mjs';
import { commerceOf } from './commerce-state.mjs';
import { socialOf } from './social-state.mjs';
import { catalog, outfits, phases, programs } from './catalog.mjs';
import { power, trainer } from './adventure.mjs';
import { exerciseStats } from './workout.mjs';
import { RATE_MAX, RATE_MIN, TEMPO_MAX, TEMPO_MIN } from './storage.mjs';
import { formGuides, formIllustrations, formSections, formSources } from './form-guides.mjs';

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
  const next = state.session ? '記録中のセッションに戻れます。' : state.visits ?
    '上半身か下半身のメニューを選べます。' : 'メニューを選んで重量と回数を記録します。';
  return `<div class="home-layout"${privacy ? ' data-private="true"' : ''}>
    <section class="home-entry">
      <h2>${state.session ? 'トレーニングを再開' : '今日やること'}</h2>
      <p>${next}</p>
      <div class="home-quick home-actions">
        ${button(state.session ? '筋トレに戻る' : '筋トレを始める', 'go', '筋トレ', 'primary')}
        ${privacy ? '' : button('会話する', 'go', '交流')}
        ${button('冒険に出る', 'go', '冒険')}
        ${button(unopened ? '報酬 ' + unopened + '件' : '報酬を見る', 'go', '運営メニュー')}
      </div>
      ${state.visits ? '' : '<details data-detail="tutorial"><summary>はじめての使い方</summary><ol><li>上半身か下半身を選び、必要なら種目のフォームを確認します。</li><li>各セットの重量と回数を記録します。休憩タイマーは記録後に始まります。</li><li>最後に「終了・報酬確定」を押します。冒険・報酬はホームから開けます。</li></ol></details>'}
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
  return `<section><h2>プログラム選択</h2><p>今日鍛える部位を選んでください。開始後も種目を追加・変更できます。</p>
    <div class="program-grid">${Object.entries(programs).map(([name, ids]) => `<div>${button(name, 'start', name, 'primary')}<small>${ids.length}種目</small>
      <details data-detail="program-${name}"><summary>${name}の種目・フォーム</summary><ul class="program-exercises">${ids.map(id =>
        `<li><span>${catalog[id].name}</span>${button('詳細・フォーム', 'exerciseGuide', id)}</li>`).join('')}</ul></details></div>`).join('')}</div>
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
    <div class="workout-tools">${button('詳細・フォーム', 'exerciseGuide', id)}${button('音声テンポ', 'tempo', id)}${button('コツを聞く', 'form', id)}</div>
    <details data-detail="more-${id}"><summary>種目の変更</summary>${button('外す', 'remove', id)}</details>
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
  return `<section class="screen-intro"><h2>キャラクターと話す</h2>
    <p>${state.visits || state.session ? '出会った相手との会話や、解放されたエピソードを選べます。' : 'トレーニングを始めると、キャラクターと出会えます。'}</p>
    ${state.visits || state.session ? '' : button('筋トレメニューを選ぶ', 'go', '筋トレ')}</section>
    <section id="content-host"></section><details><summary>これまでのトレーナー記録</summary>
    <p>親密度 ${state.aff}/100</p><progress aria-label="親密度" max="100" value="${state.aff}"></progress>
    <p>絆 EXP ${bondXp}</p><p>「${message}」</p></details>`;
}

function forest(state) {
  return `<section class="screen-intro"><h2>冒険に出る</h2><p>行き先を選んで探索を開始。戦闘や探索のあとに報酬を確認できます。</p></section><div id="guild-host"></div><details><summary>訓練の森（旧版の探索）</summary><p>筋トレで得た能力を使う簡易冒険。</p>
    <p>戦力 ${power(state)} / 20</p>${button('冒険に出る', 'adventure', '', 'primary')}
    <p>クリア回数 ${state.adventures}</p>
    ${!socialOf(state).privacy && progressOf(state).partner ? button('冒険前の会話', 'adventureBefore') : ''}</details>
    ${socialOf(state).privacy ? '' : '<section id="content-host" hidden></section>'}`;
}

function collection(state) {
  const rewards = state.rewards.map((reward, id) => `<p>${reward.open ?
    escape(reward.label) : '未開封の宝箱 ' + button('開封', 'openReward', id)}</p>`).join('');
  const shop = outfits.map(({ name, cost }, id) => `<p>${name} — ${state.owned.includes(id) ?
    '購入済み' : cost + ' PT ' + button('購入', 'buy', id)}</p>`).join('');
  return `<section><h2>報酬とコレクション</h2><p>手に入れた宝箱、ショップ、季節イベントを確認できます。</p>
    ${button('ショップ・宝箱・イベント', 'go', '運営メニュー', 'primary')}${socialOf(state).privacy ? '' : button('衣装と着せ替え', 'go', '身体とアバター')}</section><section><h2>未確認報酬</h2>${rewards || '報酬なし'}</section>
    <details><summary>旧版ショップ</summary>${shop}<small>公式衣装は身体とアバターの着せ替えにあります。</small></details>
    <section><h2>クエスト</h2><p>初回筋トレ：${Math.min(state.visits, 1)}/1</p>
    <p>累計5回：${Math.min(state.visits, 5)}/5</p>${button('冒険者ギルドのクエスト', 'go', '冒険')}</section>${socialOf(state).privacy ? '' : '<section id="content-host"></section>'}`;
}

function settings(state, backTo) {
  return `<section><h2>設定</h2>
    ${state && backTo ? button(backTo + 'に戻る', 'go', backTo) : ''}
    ${state ? `<section id="voice-settings"><h3>トレーナー音声</h3>
      <label class="field">使用する音声<select id="trainer-voice"></select></label>
      <p id="voice-choices-status"></p>
      ${field('読み上げ速度', 'voice-rate', state.voiceRate, `min="${RATE_MIN}" max="${RATE_MAX}" step="0.1"`)}
      ${button('試聴', 'voiceSample')}${button('試聴を停止', 'stopPreview')}${button('速度を保存', 'voiceRate')}
      <small>VOICEVOX:玄野武宏 (CV:ガロ)</small></section>` : ''}
    ${state ? button(socialOf(state).privacy ? 'プライバシーモードを解除' : 'プライバシーモードを有効にする', 'privacy') : ''}
    <details data-detail="help"><summary>操作ガイド</summary><p>筋トレはプログラムを選択してから種目ごとに記録します。「詳細・フォーム」で器具の設定と動作を確認できます。</p>
    <p>交流の相手は出会うと表示されます。冒険ではギルドからエリアを選び、報酬はコレクションで確認できます。</p></details>
    <details data-detail="developer"><summary>開発・素材管理（Preview）</summary>
    ${state ? `<p>${field('成長倍率', 'mult', state.mult, 'min="0.1" max="3" step="any"')}
    ${button('適用', 'mult')}</p>
    ` : ''}
    ${state ? button('RPG検証', 'go', 'RPG検証') + button('運営検証', 'go', '運営検証') : ''}
    ${state && !socialOf(state).privacy ? button('アバター検証', 'go', 'アバター検証') : ''}
    ${!state || !socialOf(state).privacy ? button('コンテンツ管理', 'go', 'コンテンツ管理') : ''}
    ${state ? button('試作品データ初期化', 'reset') : ''}</details>
    <details data-detail="public-update"><summary>公開コンテンツの更新</summary><div id="distribution-host"></div></details>
    ${state && !socialOf(state).privacy ? button('身体とアバター', 'go', '身体とアバター') : ''}
    <h3>バックアップ</h3>
    <p>従来のバックアップ出力は第三者も読める平文JSONです。</p>
    ${button(state ? 'バックアップ出力' : '元の保存データを出力', 'backup')}
    <p><label>JSONバックアップを取り込む <input id="restore" type="file" accept=".json,application/json"></label></p>
    <div id="transfer-host"></div>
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

function formPage(id, active, voiceOff) {
  const { sections, source, cue } = formGuides[id];
  const illustration = formIllustrations[id]?.map(([asset, label]) =>
    `<figure><img loading="lazy" decoding="async" src="./content/forms/${asset}.webp" alt="${escape(label)}">
      <figcaption>${escape(label)}</figcaption></figure>`).join('');
  const detail = formSections.map((title, index) => `<section aria-labelledby="form-section-${index}"><h3 id="form-section-${index}">${title}</h3>
    <p>${escape(sections[index])}</p>${index === 2 && illustration ? '<div class="form-illustrations">' + illustration + '</div>' : ''}
    ${button(title + 'を聞く', 'playSection', index)}</section>`).join('');
  const sources = [...new Set([source, 'safety'])].map(key => {
    const [label, url] = formSources[key];
    return `<li><a href="${url}" target="_blank" rel="noopener noreferrer">${escape(label)}</a></li>`;
  }).join('');
  return `<article class="form-page"><section>
    ${button(active ? '筋トレ記録に戻る' : '種目一覧に戻る', 'backExercise')}
    <h2 id="form-heading" tabindex="-1">${catalog[id].name}の詳細・フォーム</h2>
    <p class="form-cue">${escape(cue)}</p>
    <p>${active ? 'セッションと休憩タイマーは継続中です。' : 'このページは筋トレ開始前にも確認できます。'}</p>
    ${voiceOff ? '<p>音声はオフです。設定から変更できます。</p>' : ''}
    ${button('読み上げを停止', 'stopPreview')}
    </section>${detail}<section><h3>参考資料</h3><p>器具の型式と調整機構はジムの本体表示を確認してください。</p>
    <ul>${sources}</ul>${button(active ? '筋トレ記録に戻る' : '種目一覧に戻る', 'backExercise')}</section></article>`;
}

export function render(state, tab, notice, preserveDetails = false, entries = [], historyLimit = 40, guideId, backTo, voiceOff) {
  const details = preserveDetails ?
    [...$('view').querySelectorAll('details[open][data-detail]')].map(element => element.dataset.detail) : [];
  $('notice').textContent = notice;
  $('notice').hidden = !notice;
  document.querySelector('main').dataset.screen = tab === 'ホーム' ? 'home' : ['筋トレ', '種目解説'].includes(tab) && state?.session ? 'workout' : 'other';
  document.body.dataset.theme = state ? commerceOf(state).settings.theme : 'standard';
  const encounter = state?.session?.encounter;
  const privacy = state && socialOf(state).privacy;
  const meeting = tab === '筋トレ' && encounter?.pending && !privacy;
  $('timerbar').hidden = !['筋トレ', '種目解説'].includes(tab) || !state?.session || Boolean(meeting);
  $('balance').textContent = state ? state.pt + ' PT' : '';
  const root = tab === '種目解説' ? '筋トレ' : tab === '運営メニュー' ? 'コレクション' : tab;
  $('nav').innerHTML = state ? Object.keys(pages).map((name, id) =>
    `<button type="button" class="${root === name ? 'active' : ''}" data-action="go" data-id="${name}"
    ${root === name ? 'aria-current="page"' : ''}>${navIcon(icons[id])}<span>${name === 'コレクション' ? '報酬' : name}</span></button>`).join('') : '';
  if (tab === '種目解説' && formGuides[guideId]) {
    $('view').innerHTML = formPage(guideId, Boolean(state?.session), voiceOff);
    return;
  }
  const back = fallback => button((backTo || fallback) + 'に戻る', 'go', backTo || fallback);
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
    $('view').innerHTML = `<section>${back(tab === '運営検証' ? '設定' : 'コレクション')}<div id="operations-host"></div></section>`;
    return;
  }
  if (tab === 'RPG検証' && state) {
    $('view').innerHTML = `<section>${back('設定')}<div id="guild-host"></div></section>`;
    return;
  }
  if (tab === '身体とアバター' || tab === 'アバター検証') {
    $('view').innerHTML = `<section><h2>${tab}</h2>${back('設定')}
      ${privacy ? '<p>プライバシーモードが有効です。</p>' : '<div id="studio-host"></div>'}</section>`;
    return;
  }
  $('view').innerHTML = tab === 'コンテンツ管理' && !privacy
    ? `<section>${back('設定')}<div id="content-host"></div></section>`
    : tab === '設定' || tab === 'コンテンツ管理' || !state ? settings(state, backTo) : pages[tab](state, historyLimit);
  if (privacy && tab === 'ホーム') $('content-host')?.remove();
  for (const element of $('view').querySelectorAll('details[data-detail]')) {
    element.open = details.includes(element.dataset.detail);
  }
}
