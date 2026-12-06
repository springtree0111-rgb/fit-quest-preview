import { avatarFormPairs } from './form-illustrations.mjs';
import { catalog } from './catalog.mjs';
import { formDiagram, muscleDiagram } from './form-diagrams.mjs';
import { formGuides, formReviewDate, formSources } from './form-guides.mjs';

const escape = value => String(value).replace(/[&<>"']/g, symbol =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);

const poseImage = (id, end) => avatarFormPairs[id] ?
  './content/forms/' + avatarFormPairs[id][Number(end)] + '.webp' : formDiagram(id, end);

export const formCardImage = id => poseImage(id, true);
export function formArtStatus(id) {
  if (avatarFormPairs[id]) return '主人公イラストあり';
  if (formGuides[id].status === 'モード照合待ち') return '器具モード確認待ち・方向図あり';
  return formDiagram(id, false) ? 'イラスト確認待ち・模式図あり' : '使用器具の資料待ち';
}

export function workoutFormIllustrations(id) {
  if (!avatarFormPairs[id]) return '';
  const { name } = catalog[id];
  return `<details class="workout-form-preview" data-detail="form-art-${id}">
    <summary>姿勢イラストを見る</summary>
    <div class="form-illustrations">${[false, true].map(end => figure(poseImage(id, end),
      name + 'の' + poseLabel(id, end), 'workout-' + id + (end ? '-end' : '-start'))).join('')}</div>
  </details>`;
}

const poseLabel = (id, end) => end ? id === 11 ? '下げた姿勢' : '負荷を動かした姿勢' : '開始姿勢';

function figure(url, title, id) {
  return `<figure data-form-asset="${escape(id)}">
    <button type="button" class="form-zoom" aria-label="${escape(title)}を拡大">
      <img src="${escape(url)}" alt="${escape(title)}" loading="lazy" decoding="async">
    </button><figcaption>${escape(title)}</figcaption></figure>`;
}

function section(label, content, id) {
  return `<section${id ? ' id="' + escape(id) + '"' : ''}><h3>${label}</h3>${content}</section>`;
}

const text = value => `<p>${escape(value)}</p>`;
const pictureTypes = {
  4: 'ダンベルでの動作例',
  11: '自重での動作例',
  13: '上から見た股関節の外転',
  17: '上から見た股関節の内転',
};

export function renderFormGuide(id, { active = false, tempo, memo, review = false } = {}) {
  const form = formGuides[id];
  const { name } = catalog[id];
  const target = review ? 'review-' + id : 'form-heading';
  const back = `<button type="button" data-action="backExercise">${active ? '筋トレ記録に戻る' : '種目一覧に戻る'}</button>`;
  const renderPose = (end, description) => {
    const label = poseLabel(id, end);
    const src = poseImage(id, end);
    return `<div><h4>${label}</h4>${src ? figure(src, name + 'の' + label, 'rc51-' + id + (end ? '-end' : '-start')) : ''}${text(description)}</div>`;
  };
  const phases = ['負荷を動かす', '収縮位置で止める', '戻す', '切り返しで止める'];
  const phaseList = values => `<dl class="form-tempo">${phases.map((phase, index) =>
    `<div><dt>${phase}</dt><dd>${values[index]} 秒</dd></div>`).join('')}</dl>`;
  const sources = [...new Set([...form.sources, 'anatomy', 'tempo', 'safety'])].map(key => {
    const [title, href] = formSources[key];
    return `<li><a href="${href}" target="_blank" rel="noopener noreferrer">${title}</a></li>`;
  }).join('');
  const hasPoses = Boolean(poseImage(id, false));
  const supplement = avatarFormPairs[id] && formDiagram(id, false) ? `<details class="form-mechanics">
    <summary>動作の仕組み・模式図</summary>
    <div class="form-diagrams">${[false, true].map(end => figure(formDiagram(id, end),
      name + 'の模式図・' + poseLabel(id, end), 'rc51-' + id + (end ? '-end-schematic' : '-start-schematic'))).join('')}</div>
    <small>濃い青は身体、茶色は支持面・握り・ローラー、緑の矢印は主な動きの方向です。</small>
  </details>` : '';
  const note = hasPoses ? (pictureTypes[id] ?? (avatarFormPairs[id] ?
    '参照資料の構造をもとにした主人公の姿勢例です。現地の操作図で器具の設定を確認してください。' :
    '支持面・身体の位置・負荷を動かす方向を示す模式図')) :
    '使用器具の形式を確認中です。姿勢の画像が利用可能になるまで、使う器具の表示と手順を照合してください。';
  return `<article class="form-page" data-exercise-id="${id}">
    <section class="form-intro">
      ${review ? '' : back}
      <h2 id="${target}" tabindex="-1">${escape(name)}${review ? '' : 'の詳細・フォーム'}</h2>
      <p class="form-status">${escape(form.status)}${form.model ? ' ・ ' + escape(form.model) : ''}</p>
      <p class="form-cue">${escape(form.cue)}</p>
      ${active ? '<small>セッションと入力中の値を保持しています。</small>' : ''}
    </section>
    ${section('使用器具と対象筋肉', `
      <dl class="form-facts"><div><dt>器具</dt><dd>${escape(form.equipment)}</dd></div>
      <div><dt>目的</dt><dd>${escape(form.purpose)}</dd></div>
      <div><dt>主働筋</dt><dd>${escape(form.primary)}</dd></div>
      <div><dt>補助・安定</dt><dd>${escape(form.support)}</dd></div></dl>
      <details class="form-muscles"><summary>対象筋肉の図解</summary>
      ${figure(muscleDiagram(form.mainMuscles, form.helperMuscles), name + 'の対象筋肉の正面・背面図', 'rc51-' + id + '-muscles')}
      <p class="form-legend"><span class="form-main">主働筋の領域</span><span class="form-support">補助筋の領域</span></p>
      <small>左が正面、右が背面です。深い位置にある筋肉を含む名称は上の一覧を参照してください。</small></details>`)}
    ${section('マシン・器具の調整', text(form.setup) +
      (memo ? '<p class="form-personal-note"><strong>固定メモ</strong> ' + escape(memo) + '</p>' : ''))}
    ${section('正しいフォーム', `
      <p class="form-picture-note">${escape(note)}</p>
      <p class="form-art-status">${formArtStatus(id)}</p>
      <div class="form-illustrations">${renderPose(false, form.start)}${renderPose(true, form.end)}</div>
      <dl class="form-facts"><div><dt>負荷を動かす</dt><dd>${escape(form.effort)}</dd></div>
      <div><dt>元に戻す</dt><dd>${escape(form.returnMotion)}</dd></div>
      <div><dt>呼吸</dt><dd>${escape(form.breath)}</dd></div></dl>
      ${supplement}${hasPoses && !avatarFormPairs[id] ? '<small>濃い青は身体、茶色は支持面・握り・ローラー、緑の矢印は主な動きの方向です。</small>' : ''}`)}
    ${section('動作テンポ', '<p>フォームを保ちやすいアプリの推奨例です。</p>' + phaseList(form.tempo) +
      (tempo ? '<details><summary>現在設定されているテンポ</summary>' + phaseList(tempo) + '</details>' : ''))}
    ${section('意識するポイント', text(form.technique))}
    ${section('よくある間違いと直し方', text(form.errors))}
    ${section('安全上の注意点', text(form.safety) +
      '<p>鋭い痛み、しびれ、めまい、胸の圧迫感、強い息苦しさがあれば運動を中止してください。</p>')}
    ${section('確認状況と参考資料', '<p>資料確認日 ' + formReviewDate + '</p>' +
      '<p>現地で確認する箇所　' + escape(form.photoRequest) + '</p><ul>' + sources + '</ul>' +
      (review ? '' : '<a href="./forms.html" target="_blank" rel="noopener noreferrer">全種目のフォーム比較を開く（別タブ）</a>' + back))}
  </article>`;
}

export function installFormZoom() {
  const dialog = document.createElement('dialog');
  dialog.className = 'form-image-dialog';
  const heading = document.createElement('h2');
  heading.id = 'form-image-heading';
  dialog.setAttribute('aria-labelledby', heading.id);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '閉じる';
  const picture = document.createElement('img');
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => picture.removeAttribute('src'));
  dialog.append(heading, close, picture);
  document.body.append(dialog);
  document.addEventListener('click', event => {
    const thumb = event.target.closest('button.form-zoom')?.querySelector('img');
    if (!thumb || dialog.open) return;
    picture.src = thumb.src;
    picture.alt = thumb.alt;
    heading.textContent = thumb.alt;
    dialog.showModal();
    close.focus();
  });
}
