import { progressOf } from './conditions.mjs';
import { commerceOf } from './commerce-state.mjs';
import { avatarExperience, growthProgress, growthThresholds } from './avatar-growth.mjs';
import { visibility } from './operations.mjs';
import { socialOf } from './social-state.mjs';
import { catalog, outfits, phases, programs, supplementalPrograms } from './catalog.mjs';
import { power, trainer } from './adventure.mjs';
import { exerciseStats, loadOf, workoutDay } from './workout.mjs';
import { RATE_MAX, RATE_MIN, TEMPO_MAX, TEMPO_MIN } from './storage.mjs';
import { formCardImage, hasFormGuide, renderFormGuide, workoutFormIllustrations, workoutQuickGuide } from './form-view.mjs';
import { exerciseGuides } from './exercise-guides.mjs';

const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const button = (label, action, id = '', className = '') =>
  `<button type="button" class="${className}" data-action="${action}" data-id="${escape(id)}">${escape(label)}</button>`;
const field = (label, id, value, limits = '') =>
  `<label class="field">${label}<input id="${id}" type="number" ${limits} value="${escape(value)}"></label>`;

function home(state) {
  const privacy = socialOf(state).privacy;
  const xp = Math.max(...Object.values(avatarExperience(state)));
  const growth = growthProgress(xp);
  const lower = growthThresholds[growth.level];
  const upper = growthThresholds[growth.level + 1];
  const unopened = state.rewards.filter(reward => !reward.open).length +
    commerceOf(state).chests.filter(chest => chest.opened === null).length;
  return `<div class="home-layout"${privacy ? ' data-private="true"' : ''}>
    <section class="hero">
      <div class="home-stage">
        <div class="hero-rank"><span>身体の成長</span><strong>Lv. ${growth.level}</strong>
          <progress aria-label="最も成長した部位の進捗" max="${upper ? upper - lower : 1}" value="${upper ? xp - lower : 1}"></progress>
        </div>
        <div class="stage-caption"><h2>${privacy ? 'トレーニング' : 'ホーム'}</h2></div>
        ${privacy ? '' : '<div class="avatar" aria-hidden="true"></div>'}
      </div>
    </section>
    <section class="home-entry">
      <h2>${state.session ? '記録中のトレーニング' : state.visits ? '今日のトレーニング' : '最初のトレーニング'}</h2>
      ${button(state.session ? '筋トレに戻る' : '筋トレを始める', 'go', '筋トレ', 'primary home-start')}
      <div class="home-quick home-actions">
        ${privacy ? '' : button('会話する', 'go', '交流')}
        ${button('冒険に出る', 'go', '冒険')}
        ${button(unopened ? '報酬 ' + unopened + '件' : '報酬を見る', 'go', 'コレクション')}
      </div>
      ${state.visits ? '' : '<details data-detail="tutorial"><summary>はじめての使い方</summary><p>メニューを選び、重量と回数を記録します。最後に「終了・報酬確定」を押します。</p></details>'}
    </section>
    <div class="home-controls">
      <section class="home-training"><h2>今日の目標</h2>
      <div id="operations-dashboard"></div>
      ${button('クエストを確認', 'go', 'クエスト')}
      </section>
      ${privacy ? '' : `<section class="home-display">
        ${button('着せ替え', 'openWardrobe', '', 'home-wardrobe-link')}
        <details data-detail="scene-settings" id="home-scene-settings"><summary>シーン設定</summary>
          <div class="home-scene-actions">${button('身体とアバター', 'go', '身体とアバター')}
          ${button('背景変更', 'openWardrobe', 'background')}</div>
          <div id="content-host" hidden></div>
        </details></section>`}
    </div></div>`;
}

function workoutOverview(state, limit) {
  const day = workoutDay(state);
  const allowArt = !socialOf(state).privacy;
  const cards = ids => ids.map(id => {
    const { previous } = exerciseStats(state, id);
    const last = previous.at(-1);
    const count = day.done.filter(set => set.i === id).length;
    const image = allowArt && formCardImage(id);
    const guide = exerciseGuides[id];
    return `<li class="exercise-choice">${image ? `<img src="${escape(image)}" alt="" loading="lazy" decoding="async">` : ''}
      <div><strong>${catalog[id].name}</strong><small>${guide ? escape(guide.muscles.join('・')) : catalog[id].muscle} · 本日${count}セット</small>
      ${guide ? '<small>フォームガイドあり</small>' : ''}
      <small class="program-previous">前回 ${last ? last.w + ' kg × ' + last.r + '回' : '記録なし'}</small></div>
      <div class="exercise-choice-actions">${button('詳細・フォーム', 'exerciseGuide', id)}${button('この種目から開始', 'startWith', id)}</div></li>`;
  }).join('');
  const history = state.history.slice(-limit).reverse().map(entry =>
    `<p>${escape(entry.date)} ${escape(entry.program)} — ${entry.sets}セット</p>`).join('');
  return `<section class="program-selector"><h2>プログラム選択</h2><p>鍛える部位を選ぶか、種目一覧から開始できます。</p><a href="./forms.html" target="_blank" rel="noopener noreferrer">全種目のフォームを比較する（別タブ）</a>
    <div class="program-grid">${Object.entries(programs).map(([name, ids]) => `<div class="program-card" data-program="${name}">${button(name, 'start', name, 'primary')}<small>${ids.length}種目</small>
      <details data-detail="program-${name}"><summary>${name}の種目・フォーム</summary><ul class="program-exercises">${cards(ids)}</ul></details></div>`).join('')}</div>
    <details data-detail="supplemental-machines"><summary>追加マシンの種目・フォーム</summary>
    <ul class="program-exercises">${cards(Object.values(supplementalPrograms).flat())}</ul></details>
    <div class="workout-links">${button('本日の全体一覧', 'go', '本日の筋トレ')}<a href="#workout-history">実施履歴へ</a><a href="#workout-measurements">身体測定へ</a></div></section>
    <section id="workout-history"><h2>実施履歴</h2>${history || '記録なし'}${state.history.length > limit ? button('さらに履歴を表示', 'historyMore') : ''}</section>
    <section id="workout-measurements"><h2>身体測定</h2>
    ${field('体重 kg', 'kg', '', 'step="0.1"')}
    ${field('体脂肪 %', 'fat', '', 'step="0.1"')}
    ${button('保存', 'measure')}${socialOf(state).privacy ? '' : button('詳しい身体管理', 'go', '身体とアバター')}</section>`;
}

const kilos = value => Number.isFinite(value) ? value.toLocaleString('ja-JP', { maximumFractionDigits: 2 }) : '—';
const loadLabel = sets => sets.some(set => set.w > 0) ? '総負荷量 ' + kilos(loadOf(sets)) + ' kg' : '';
const setRows = sets => sets.map(({ w, r }, i) => `<li>第${i + 1}セット · ${w} kg × ${r}回</li>`).join('');

function workoutToday(state) {
  const { day, sessions, done, current, best } = workoutDay(state);
  const ids = [...new Set([...(state.session?.ids ?? []), ...current.map(set => set.i)])];
  return `<section><h2>本日のトレーニング</h2><p>${day} · 合計 ${done.length + current.length}セット ${loadLabel([...done, ...current])}</p>
    ${button(state.session ? '筋トレ記録に戻る' : 'メニュー選択に戻る', 'go', '筋トレ')}
    <p>本日の自己ベスト　${[...best].map(([id, score]) => catalog[id].name + ' ' + kilos(score) + ' kg').join(' ／ ') || '更新なし'}${best.size ? '（推定1RM）' : ''}</p>
    <h3>現在のセッション</h3>${ids.length ? ids.map(id => {
      const { recorded, count, planned } = exerciseStats(state, id);
      const included = state.session.ids.includes(id);
      const status = !included || count >= planned ? '実施済み' : count ? '実施中' : '未実施';
      return `<article class="today-exercise"><h4>${catalog[id].name} · ${status} · ${count} / ${planned} セット</h4>
        ${recorded.length ? '<ol class="set-summary">' + setRows(recorded) + '</ol>' : ''}
        ${included ? button('この種目の記録へ', 'jumpExercise', id) : ''}</article>`;
    }).join('') : '<p>実施中のセッションはありません。</p>'}
    <h3>本日完了したセッション</h3>${sessions.length ? sessions.map((row, i) => `<details><summary>${i + 1}. ${row.program} · ${row.sets}セット ${loadLabel(row.details)}</summary>
    ${[...new Set(row.details.map(set => set.i))].map(id => {
      const sets = row.details.filter(set => set.i === id);
      return `<h4>${catalog[id].name} · ${sets.length}${row.plan?.[id] ? ' / ' + row.plan[id] : ''} セット</h4>
      <ol class="set-summary">${setRows(sets)}</ol>`;
    }).join('')}</details>`).join('') : '<p>完了したセッションはありません。</p>'}</section>`;
}

export function equipmentFields(id) {
  return exerciseGuides[id]?.memoFields ?? ({ 0: ['座面', '背もたれ'], 10: ['座面', '背もたれ'] })[id] ?? [];
}

function workoutExercise(state, id) {
  const exercise = catalog[id];
  const position = state.session.ids.indexOf(id);
  const nextId = state.session.ids[position + 1];
  const previousId = state.session.ids[position - 1];
  const { count, planned, previous, next, best, recorded } = exerciseStats(state, id);
  const savedMemo = state.memos[id] ?? '';
  const memo = escape(savedMemo);
  const approved = exerciseGuides[id];
  const memoFields = equipmentFields(id);
  const equipmentMemo = label => {
    const line = savedMemo.split(/\r?\n/).map(value => value.trim()).find(value =>
      value.startsWith(label + '：') || value.startsWith(label + ':'));
    return escape(line?.slice(label.length + 1).trim() || '未入力');
  };
  const tempo = state.tempo[id] ?? exercise.tempo;
  const tempoFields = phases.map((phase, index) => field(phase + '（秒）',
    `tempo-${id}-${index}`, tempo[index], `min="${index % 2 ? 0 : TEMPO_MIN}" max="${TEMPO_MAX}" step="any"`)).join('');
  const setting = button('種目設定', 'workoutSheet', id);
  const compactMemo = savedMemo.split(/\r?\n/).find(line => line.trim() &&
    !memoFields.some(label => line.trim().startsWith(label + '：') || line.trim().startsWith(label + ':')));
  return `<section class="workout-exercise" id="exercise-${id}" data-workout-id="${id}"><div class="workout-exercise-head">
    <div><h3 tabindex="-1">${exercise.name}</h3><small class="mobile-workout">${position + 1} / ${state.session.ids.length} 種目</small></div>
    <p>${exercise.muscle} ／ ${count} / ${planned} セット</p>
    <div class="mobile-workout workout-heading-actions">${button('種目一覧', 'workoutList')}${setting}</div></div>
    <div class="mobile-workout workout-compact-context">
      ${memoFields.length || compactMemo ? `<button type="button" class="compact-equipment" data-action="workoutSheet" data-id="${id}">
        ${memoFields.map(label => escape(label) + ' ' + equipmentMemo(label)).join(' · ')}
        ${compactMemo ? `<span>${escape(compactMemo)}</span>` : ''}</button>` : ''}
      <small>前回 ${previous.length ? previous.at(-1).w + ' kg × ' + previous.at(-1).r + '回' : '記録なし'}</small>
      <p class="compact-progress">${count} / ${planned} セット<progress aria-label="セット進捗" value="${Math.min(count, planned)}" max="${planned}"></progress></p>
    </div>
    <div class="workout-context"><small class="workout-previous">前回：${previous.map(set => set.w + 'kg×' + set.r).join(' / ') || '記録なし'}</small>
    ${memo ? `<small class="equipment-memo">器具・固定メモ　${memo}</small>` : ''}</div>
    <div class="workout-set">
    ${field('kg', 'w' + id, next.w, 'min="0" step="any" inputmode="decimal"')}
    ${field('回', 'r' + id, next.r, 'min="1" inputmode="numeric"')}
    ${button('セット記録', 'record', id, 'primary')}</div>
    <small class="workout-best">推定1RM最高：${best === null ? '記録なし' : best.toFixed(2) + ' kg'}</small>
    <div class="workout-tools">${button('音声ガイド開始', 'tempo', id, 'primary')}${button('詳細・フォーム', 'exerciseGuide', id)}
    ${state.restTimer !== false ? button('休憩', 'rest', 0, 'mobile-workout') : ''}
    ${nextId === undefined ? '' : button('次の種目へ', 'jumpExercise', nextId)}</div>
    <div class="workout-art">${socialOf(state).privacy ? '' : workoutFormIllustrations(id)}</div>
    <div class="mobile-workout workout-live">
      <div class="mobile-guide-slot"></div>
      <div class="mobile-rest" hidden><p>次は第${count + 1}セット · ${next.w} kg × ${next.r}回</p>
        <strong role="timer" class="mobile-rest-clock"></strong>
        <div>${button('−15秒', 'adjustRest', -15)}${button('＋15秒', 'adjustRest', 15)}${button('休憩終了', 'stop')}</div>
      </div>
    </div>
    <div class="mobile-workout workout-mobile-nav">
      ${previousId === undefined ? '<button type="button" disabled>前の種目</button>' : button('前の種目', 'jumpExercise', previousId)}
      ${button('詳細・フォーム', 'exerciseGuide', id)}
      ${nextId === undefined ? '<button type="button" disabled>次の種目</button>' : button('次の種目', 'jumpExercise', nextId)}
    </div>
    ${approved ? workoutQuickGuide(approved, id) : ''}
    <details class="mobile-workout workout-more"><summary>記録済みセット・調整</summary></details>
    <div class="set-adjust">
    ${button('重量 −', 'weightDown', id)}${button('重量 ＋', 'weightUp', id)}
    ${button('回数 −', 'repsDown', id)}${button('回数 ＋', 'repsUp', id)}</div>
    <div class="recorded-sets" data-sets="${id}"><h4>記録済み ${count} / ${planned} セット ${loadLabel(recorded)}</h4>
    ${recorded.length ? recorded.map(({ w, r, index }, number) => `<details data-detail="set-${index}">
      <summary>第${number + 1}セット · ${w} kg × ${r}回 · 記録済み</summary>
      ${field('重量 kg', 'edit-w-' + index, w, 'min="0" step="any" inputmode="decimal"')}
      ${field('回数', 'edit-r-' + index, r, 'min="1" step="1" inputmode="numeric"')}
      ${button('このセットを修正', 'editSet', index)}${button('このセットを削除', 'deleteSet', index)}</details>`).join('') : ''}
    ${count < planned ? '<p class="set-pending">第' + (count + 1) + 'セット · 未実施</p>' : ''}</div>
    <details data-detail="more-${id}"><summary>種目の変更</summary>${button('外す', 'remove', id)}</details>
    <details data-detail="plan-${id}"><summary>予定セット数・重量刻み</summary>
    ${field('この回の予定セット数', 'planned-' + id, planned, 'min="1" max="30" step="1" inputmode="numeric"')}
    ${button('予定を保存', 'savePlan', id)}
    ${field('重量の増減幅 kg', 'weight-step-' + id, state.weightSteps?.[id] ?? 2.5, 'min="0.01" max="100" step="any" inputmode="decimal"')}
    ${button('増減幅を保存', 'saveWeightStep', id)}</details>
    <details data-detail="tempo-${id}"><summary>テンポ設定</summary>${tempoFields}
    <p>現在 ${tempo.join(' / ')} 秒 · 推奨例 ${exercise.recommendedTempo.join(' / ')} 秒</p>
    <p>順番は動作・収縮保持・戻し・切り返し。保持は0秒で省略できます。</p>
    ${button('この種目の推奨値を適用', 'recommendTempo', id)}${button('テンポを保存', 'saveTempo', id)}</details>
    <details data-detail="memo-${id}"${approved ? ' open' : ''}><summary>${approved ? 'マシン設定・固定メモ' : '固定メモ：' + (memo || '未登録')}</summary>
    ${approved ? `<dl class="form-facts guide-equipment-memo">
      ${memoFields.map(label => `<div><dt>${escape(label)}</dt><dd>${equipmentMemo(label)}</dd></div>`).join('')}
      <div><dt>標準グリップ</dt><dd>${escape(approved.equipment)}</dd></div></dl>
      <small>設定を一覧で確認するには、固定メモに${memoFields.map(label => '「' + escape(label) + '：」').join('・')}で始まる行を追加できます。</small>` : ''}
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
    <div class="workout-jump" aria-label="種目へ移動">${session.ids.map(id =>
      button(catalog[id].name + ' ' + exerciseStats(state, id).count + '/' + exerciseStats(state, id).planned, 'jumpExercise', id)).join('')}</div>
    ${button('本日の全体一覧', 'go', '本日の筋トレ')}<a href="#workout-end">種目追加・終了へ</a></section>
    ${session.ids.map(id => workoutExercise(state, id)).join('')}
    <details class="mobile-workout mobile-session-end"><summary>種目追加・終了</summary></details>
    <section id="workout-end">${button('本日の全体一覧', 'go', '本日の筋トレ', 'mobile-workout')}<label>種目 <select id="add">${catalog.map(({ name }, id) =>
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
  return `<section class="screen-intro social-intro"><h2>キャラクターと話す</h2>
    ${state.visits || state.session ? '' : '<p>トレーニングを始めると、キャラクターと出会えます。</p>' + button('筋トレメニューを選ぶ', 'go', '筋トレ')}</section>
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

function workoutReceipt(state, info, entries) {
  if (!info) return '';
  const labels = ids => ids.map(id => entries.find(entry => entry.id === id &&
    visibility(entries, entry, state) === 'full')?.name).filter(Boolean).map(escape);
  const totals = avatarExperience(state);
  const thresholds = info.thresholds ?? growthThresholds;
  const gains = Object.entries(info.gains).map(([part, xp]) => {
    const { level, nextXp } = growthProgress(totals[part], thresholds);
    const previous = growthProgress(totals[part] - xp, thresholds).level;
    const max = nextXp ? thresholds[level + 1] - thresholds[level] : 1;
    const value = nextXp ? totals[part] - thresholds[level] : 1;
    const from = nextXp && level === previous ? Math.max(0, value - xp) : 0;
    return `<li>${escape(part)} <strong>+${xp} EXP</strong>
      ${level > previous ? `<small>レベルアップ Lv. ${level}</small>` : ''}
      <progress class="receipt-meter" aria-label="${escape(part)}の成長進捗" max="${max}" value="${value}"></progress>
      <span class="receipt-track" aria-hidden="true"><i data-exp-fill="${value ? from / value : 0}" style="width:${value * 100 / max}%"></i></span></li>`;
  }).join('');
  const quests = labels(info.quests);
  const prizes = labels(info.prizes);
  const stories = labels(info.unlocked.filter(id => entries.some(entry => entry.id === id && entry.type === 'scenario')));
  const comment = !socialOf(state).privacy && entries.find(entry => entry.id === info.dialogue &&
    visibility(entries, entry, state) === 'full')?.data.text;
  return `<section class="workout-receipt" data-celebration="${info.highlight}">
    <h2 tabindex="-1">トレーニング完了</h2>
    <div class="receipt-metrics"><span><strong>${info.exercises}</strong> 種目</span>
      <span><strong>${info.sets}</strong> セット</span><span><strong>+${info.pt}</strong> PT</span>
      <span><strong>+${info.experience}</strong> 身体EXP</span></div>
    ${info.minutes === null ? '' : `<p>所要時間 ${info.minutes < 1 ? '1分未満' : info.minutes + '分'}</p>`}
    ${info.best ? '<p class="receipt-best">自己ベスト更新 · ' + info.bestExercises.map(id => escape(catalog[id].name)).join(' ／ ') + '</p>' : ''}
    ${Object.keys(info.rpgGains).length ? '<p class="receipt-rpg"><strong>冒険の基礎能力</strong> ' + Object.entries(info.rpgGains)
      .map(([stat, gain]) => escape(stat) + ' +' + gain).join(' ／ ') + '</p>' : ''}
    ${gains ? `<ul class="receipt-gains">${gains}</ul>` : ''}
    ${quests.length ? `<p>達成クエスト　${quests.join(' ／ ')}</p>` : ''}
    ${prizes.length ? `<p>新規獲得　${prizes.join(' ／ ')}</p>` : ''}
    ${stories.length ? `<p>新しいエピソード　${stories.join(' ／ ')}</p>` : ''}
    ${!socialOf(state).privacy && info.actor ? '<div id="receipt-art" class="receipt-portrait"></div>' : ''}
    ${comment ? `<blockquote>${escape(comment)}</blockquote>` : ''}
    <div class="home-quick">${button('本日の記録を見る', 'go', '本日の筋トレ', 'primary')}
      ${button('ホームに戻る', 'go', 'ホーム')}${socialOf(state).privacy ? '' : button('交流へ', 'go', '交流')}
      <a href="#unclaimed-rewards">獲得報酬へ</a></div></section>`;
}

function collection(state, receipt, entries) {
  const rewards = state.rewards.map((reward, id) => `<p>${reward.open ?
    escape(reward.label) : '未開封の宝箱 ' + button('開封', 'openReward', id)}</p>`).join('');
  const shop = outfits.map(({ name, cost }, id) => `<p>${name} — ${state.owned.includes(id) ?
    '購入済み' : cost + ' PT ' + button('購入', 'buy', id)}</p>`).join('');
  return `${workoutReceipt(state, receipt, entries)}<section class="screen-intro"><h2>報酬とコレクション</h2><p>手に入れた宝箱、ショップ、季節イベントを確認できます。</p>
    <div class="reward-portal">
      ${button('ショップ・宝箱・イベント', 'go', '運営メニュー', 'primary')}
      ${['宝箱', 'ショップ', '所持品', 'イベント'].map(name => button(name, 'openOperations', name)).join('')}
      ${button('クエスト報酬', 'go', 'クエスト')}${button('装備', 'openGuildGear')}
      ${socialOf(state).privacy ? '' : button('衣装と着せ替え', 'go', '身体とアバター') + '<a href="#content-host">思い出・サービスショット</a>'}
    </div></section><section id="unclaimed-rewards"><h2>未確認報酬</h2>${rewards || '報酬なし'}</section>
    <details><summary>旧版ショップ</summary>${shop}<small>公式衣装は身体とアバターの着せ替えにあります。</small></details>
    <section><h2>クエスト</h2><p>初回筋トレ：${Math.min(state.visits, 1)}/1</p>
    <p>累計5回：${Math.min(state.visits, 5)}/5</p>${button('冒険者ギルドのクエスト', 'go', '冒険')}</section>${socialOf(state).privacy ? '' : '<section id="content-host"></section>'}`;
}

function soundLevels() {
  return [0, 25, 50, 75, 100].map(level => `<option value="${level}">${level ? level + '%' : 'オフ'}</option>`).join('');
}

function settings(state, backTo) {
  return `<section class="settings-page"><h2>設定</h2>
    ${state && backTo ? button(backTo + 'に戻る', 'go', backTo) : ''}
    <section id="app-update-panel"><h3>アプリ情報・更新</h3>
    <button type="button" id="app-update-check" class="primary">最新版に更新する</button>
    <p id="app-update-message" role="status"></p>
    <details data-detail="app-info"><summary>バージョン・オフライン準備</summary><dl id="app-update-info"></dl></details></section>
    ${state ? `<section><h3>筋トレ設定</h3><label class="field"><input id="rest-enabled" type="checkbox"${state.restTimer ? ' checked' : ''}>補助機能の休憩タイマーを表示</label>` : ''}
    ${state ? `<div id="voice-settings"><h4>トレーナー音声</h4>
      <label class="field">使用する音声<select id="trainer-voice"></select></label>
      <p id="voice-choices-status"></p>
      ${field('読み上げ速度', 'voice-rate', state.voiceRate, `min="${RATE_MIN}" max="${RATE_MAX}" step="0.1"`)}
      <label class="field">姿勢を整える時間（秒）<input id="voice-preparation-seconds" type="number" min="0" max="30" step="1" inputmode="numeric"></label>
      <label class="field">音量<input id="voice-volume" type="range" min="0" max="100" step="5"></label>
      <label class="field">準備説明<select id="voice-briefing"><option value="first">種目の最初のセットのみ</option>
      <option value="always">毎セット</option><option value="never">省略する</option></select></label>
      ${button('試聴', 'voiceSample')}${button('試聴を停止', 'stopPreview')}${button('速度を保存', 'voiceRate')}
      <label class="field"><input id="voice-cue-tones" type="checkbox">音声オフ時にガイドの補助音を鳴らす</label>
      <small>VOICEVOX:玄野武宏 (CV:ガロ)</small></div></section>` : ''}
    ${state && !socialOf(state).privacy ? `<details data-detail="legacy-avatar"><summary>以前のアバター画像</summary>
      <p>保存済みの画像の表示元を切り替えます。成長履歴にもアクセスできます。</p>
      ${button('以前の画像セットに切り替える', 'mode')}</details>` : ''}
    ${state ? `<section id="game-presentation"><h3>ゲームの音と演出</h3>
      <label class="field">効果音<select name="effects">${soundLevels()}</select></label>
      <label class="field">BGM<select name="music">${soundLevels()}</select></label>
      <label class="field">アニメーション<select name="motion"><option value="auto">端末設定に合わせる</option>
        <option value="still">オフ</option></select></label>
      <label class="field">戦闘演出の速度<select name="battle"><option value="normal">通常</option>
        <option value="fast">高速</option><option value="instant">即時表示</option></select></label>
      <label class="field"><input type="checkbox" name="reactions">ホームのリアクション</label>
      <label class="field"><input type="checkbox" name="idle">ホームの待機演出</label>
      <label class="field"><input type="checkbox" name="dialogue">ホームの台詞</label>
      <small>この端末の設定です。効果音・BGMは初期状態でオフです。</small></section>` : ''}
    <section><h3>一般設定</h3>
    ${state ? button(socialOf(state).privacy ? 'プライバシーモードを解除' : 'プライバシーモードを有効にする', 'privacy') : ''}
    <details data-detail="help"><summary>操作ガイド</summary><p>筋トレはプログラムを選択してから種目ごとに記録します。「詳細・フォーム」で器具の設定と動作を確認できます。</p>
    <p>交流の相手は出会うと表示されます。冒険ではギルドからエリアを選び、報酬はコレクションで確認できます。</p></details></section>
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
    <section><h3>データ管理・バックアップ</h3>
    <p>従来のバックアップ出力は第三者も読める平文JSONです。</p>
    ${button(state ? 'バックアップ出力' : '元の保存データを出力', 'backup')}
    <p><label>JSONバックアップを取り込む <input id="restore" type="file" accept=".json,application/json"></label></p>
    <div id="transfer-host"></div>
    <details><summary>診断情報</summary><p>バージョン、画面、ブラウザの種類、画面幅、通信とオフライン準備の状態をファイルにまとめます。</p>
    ${button('診断ファイルを保存', 'diagnostics')}</details></section></section>`;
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

export function render(state, tab, notice, preserveDetails = false, entries = [], historyLimit = 40, guideId, backTo, receipt) {
  const details = preserveDetails ? new Map([...$('view').querySelectorAll('details[data-detail]')]
    .map(element => [element.dataset.detail, element.open])) : new Map();
  $('notice').textContent = notice;
  $('notice').hidden = !notice;
  document.querySelector('main').dataset.screen = tab === 'ホーム' ? 'home' : ['筋トレ', '種目解説'].includes(tab) && state?.session ? 'workout' : 'other';
  document.body.dataset.theme = state ? commerceOf(state).settings.theme : 'standard';
  const encounter = state?.session?.encounter;
  const privacy = state && socialOf(state).privacy;
  const meeting = tab === '筋トレ' && encounter?.pending && !privacy;
  $('timerbar').toggleAttribute('data-available', ['筋トレ', '種目解説', '本日の筋トレ'].includes(tab) && !!state?.session && !meeting);
  $('balance').textContent = state ? state.pt + ' PT' : '';
  const pendingRewards = state && (state.rewards.some(reward => !reward.open) ||
    commerceOf(state).chests.some(row => row.opened === null) ||
    Object.values(state.rpg?.quests ?? {}).some(row => !row.claimed && (!privacy || !row.private)) ||
    state.rpg?.history?.some(row => row.won && !row.claimed));
  const root = ['種目解説', '本日の筋トレ'].includes(tab) ? '筋トレ' : tab === '運営メニュー' ? 'コレクション' : tab === 'クエスト' ? '冒険' : tab;
  $('nav').innerHTML = state ? Object.keys(pages).map((name, id) =>
    `<button type="button" class="${root === name ? 'active' : ''}" data-action="go" data-id="${name}"
    ${root === name ? 'aria-current="page"' : ''}>${navIcon(icons[id])}<span>${name === 'コレクション' ? '報酬' : name}</span>
    ${name === 'コレクション' && pendingRewards ? '<span class="reward-dot"><span class="visually-hidden">未受取あり</span></span>' : ''}</button>`).join('') : '';
  if (tab === '種目解説' && hasFormGuide(guideId)) {
    $('view').innerHTML = renderFormGuide(guideId, { active: Boolean(state?.session),
      tempo: state?.tempo[guideId] ?? catalog[guideId].tempo, memo: state?.memos[guideId] });
    return;
  }
  if (tab === '本日の筋トレ' && state) {
    $('view').innerHTML = workoutToday(state);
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
  if (tab === 'クエスト' && state) {
    $('view').innerHTML = `<section class="screen-intro"><h2>クエスト</h2>${back('冒険')}</section><div id="guild-host"></div>`;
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
    : tab === '設定' || tab === 'コンテンツ管理' || !state ? settings(state, backTo) : tab === 'コレクション' ? collection(state, receipt, entries) : pages[tab](state, historyLimit);
  if (privacy && tab === 'ホーム') $('content-host')?.remove();
  for (const element of $('view').querySelectorAll('details[data-detail]')) {
    if (details.has(element.dataset.detail)) element.open = details.get(element.dataset.detail);
  }
}
